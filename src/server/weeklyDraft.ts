import { and, desc, eq, isNotNull, sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { db } from '../db/index.ts';
import { assistantTurns, classSchedules, users } from '../db/schema.ts';
import type * as schema from '../db/schema.ts';
import type { WeeklyDraft, WeeklyDraftBlock } from '../types/personalization.ts';
import { PERSIAN_WEEKDAYS } from '../utils/jalali.ts';
import { isReminderTime } from './habitReminders.ts';

type Database = PgDatabase<PgQueryResultHKT, typeof schema>;
const categoryOf = (title: string): WeeklyDraftBlock['category'] =>
  /دانشگاه|کلاس|درس|مطالعه|تکالیف/u.test(title) ? 'university' :
    /کار|پروژه|درآمد|مالی/u.test(title) ? 'work' :
      /استراحت|تفریح|زمان آزاد/u.test(title) ? 'free' : 'personal';

export function readWeeklyDraft(raw: unknown): WeeklyDraft | null {
  if (!raw || typeof raw !== 'object' || !('blocks' in raw) || !Array.isArray(raw.blocks) ||
    !raw.blocks.length || raw.blocks.length > 60) return null;
  const blocks: WeeklyDraftBlock[] = [];
  for (const item of raw.blocks) {
    if (!item || typeof item !== 'object' || typeof item.title !== 'string' || !item.title.trim()) return null;
    const title = item.title.trim().slice(0, 160);
    const day = item.dayOfWeek;
    if (day != null && (!Number.isInteger(day) || day < 0 || day > 6)) return null;
    const startTime = item.startTime;
    const endTime = item.endTime;
    if (startTime != null && !isReminderTime(startTime) ||
      endTime != null && (!isReminderTime(endTime) || !startTime || endTime <= startTime)) return null;
    if (!startTime && endTime) return null;
    blocks.push({ title, dayOfWeek: day ?? null, startTime: startTime ?? null, endTime: endTime ?? null,
      category: categoryOf(title), tentative: item.tentative === true });
  }
  const list = (key: 'habits' | 'goals') => {
    const entries = (raw as Record<string, unknown>)[key];
    return Array.isArray(entries) ? entries.filter((title): title is string => typeof title === 'string' && !!title.trim())
      .slice(0, 14).map((title) => title.trim().slice(0, 160)) : [];
  };
  return { blocks, habits: list('habits'), goals: list('goals') };
}

export function parsePastedWeeklyPlan(message: string): WeeklyDraft | null {
  const text = message.replace(/\\(?=\n)/g, '').replace(/\u200c/g, ' ').replace(/[۰-۹٠-٩]/gu, (digit) => String(digit.charCodeAt(0) & 15));
  let dayOfWeek: number | null = null;
  let list: 'habits' | 'goals' | null = null;
  const draft: WeeklyDraft = { blocks: [], habits: [], goals: [] };
  for (const line of text.split('\n')) {
    const heading = line.trim().replace(/^\\?#+\s*/u, '').trim();
    const day = PERSIAN_WEEKDAYS.findIndex((name) => name.replace(/\u200c/g, ' ') === heading || name.replace(/\u200c/g, '') === heading.replace(/ /g, ''));
    if (day !== -1) { dayOfWeek = day; list = null; continue; }
    if (/^\\?#+/u.test(line.trim())) {
      dayOfWeek = null;
      list = /عادت/u.test(heading) ? 'habits' : /اهداف/u.test(heading) ? 'goals' : null;
      continue;
    }
    const bullet = line.trim().match(/^\\?[-*]\s*(.+)$/u)?.[1];
    if (!bullet) continue;
    if (list) { draft[list].push(bullet); continue; }
    if (dayOfWeek === null) continue;
    const match = bullet.match(/^(\d{1,2}:\d{2})\s*(?:(?:تا|[-–])\s*(\d{1,2}:\d{2})|به بعد)?\s*\|\s*(.+)$/u);
    if (!match) continue;
    const [, start, end, title] = match;
    const tentative = /نیازمند تأیید|نیازمند تایید|بر اساس برنامه قبلی|نامطمئن/u.test(title);
    draft.blocks.push({ dayOfWeek, startTime: start.padStart(5, '0'), endTime: end?.padStart(5, '0') ?? null,
      title, category: categoryOf(title), tentative });
  }
  return draft.blocks.length >= 2 ? readWeeklyDraft(draft) : null;
}

export function weeklyDraftSummary(draft: WeeklyDraft) {
  const fixed = draft.blocks.filter((item) => !item.tentative && item.dayOfWeek !== null && item.startTime).length;
  return [
    fixed ? fixed + ' بلوک زمان‌دار' : '',
    draft.blocks.length > fixed ? (draft.blocks.length - fixed) + ' بلوک شناور یا نیازمند تأیید' : '',
    draft.habits.length ? draft.habits.length + ' عادت پیشنهادی' : '',
    draft.goals.length ? draft.goals.length + ' هدف پیشنهادی' : '',
  ].filter(Boolean).join(' · ');
}

export async function applyWeeklyDraft(tx: Pick<Database, 'select' | 'insert'>, userId: number, draft: WeeklyDraft) {
  await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
  const existing = await tx.select({ dayOfWeek: classSchedules.dayOfWeek, title: classSchedules.title,
    startTime: classSchedules.startTime, endTime: classSchedules.endTime }).from(classSchedules)
    .where(and(eq(classSchedules.userId, userId), eq(classSchedules.isActive, true)));
  const key = (row: { dayOfWeek: number | null; title: string; startTime: string | null; endTime: string | null }) =>
    JSON.stringify([row.dayOfWeek, row.title, row.startTime, row.endTime]);
  const used = new Set(existing.map(key));
  const rows = draft.blocks.flatMap((item) => {
    if (item.tentative || item.dayOfWeek === null || !item.startTime || used.has(key(item))) return [];
    used.add(key(item));
    return [{ title: item.title, category: item.category, userId, dayOfWeek: item.dayOfWeek, startTime: item.startTime, endTime: item.endTime }];
  });
  if (rows.length) await tx.insert(classSchedules).values(rows);
}

export async function getWeeklyDraft(userId: number) {
  const latest = async (key: 'weeklyDraft' | 'suggestedHabits') => {
    const [turn] = await db.select({ id: assistantTurns.id, content: assistantTurns.content }).from(assistantTurns)
      .where(and(eq(assistantTurns.userId, userId), eq(assistantTurns.decision, 'applied'),
        isNotNull(sql`${assistantTurns.content}->(${key}::text)`)))
      .orderBy(desc(assistantTurns.id)).limit(1);
    return turn;
  };
  const [draft, suggestions] = await Promise.all([latest('weeklyDraft'), latest('suggestedHabits')]);
  const weekly = draft?.content.weeklyDraft;
  if (!weekly && !suggestions) return null;
  return { turnId: draft?.id ?? null, blocks: weekly?.blocks ?? [], goals: weekly?.goals ?? [],
    habits: [...new Set([...(weekly?.habits ?? []), ...(suggestions?.content.suggestedHabits ?? [])])] };
}

export async function confirmWeeklyBlock(userId: number, turnId: number, index: number, input: Record<string, unknown>) {
  return db.transaction(async (tx) => {
    const filter = and(eq(assistantTurns.id, turnId), eq(assistantTurns.userId, userId), eq(assistantTurns.decision, 'applied'));
    const [turn] = await tx.select().from(assistantTurns).where(filter).for('update');
    const draft = turn?.content.weeklyDraft;
    const current = draft?.blocks[index];
    if (!draft || !current || (!current.tentative && current.dayOfWeek !== null && current.startTime)) return false;
    const normalized = readWeeklyDraft({ blocks: [{ title: current.title, dayOfWeek: input.dayOfWeek,
      startTime: input.startTime, endTime: input.endTime || null, tentative: false }] });
    const next = normalized?.blocks[0];
    if (!normalized || !next || next.dayOfWeek === null || !next.startTime) return false;
    await applyWeeklyDraft(tx, userId, normalized);
    const blocks = draft.blocks.map((block, position) => position === index ? next : block);
    await tx.update(assistantTurns).set({ content: { ...turn.content, weeklyDraft: { ...draft, blocks } } }).where(filter);
    return true;
  });
}
