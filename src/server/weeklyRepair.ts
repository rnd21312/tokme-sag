import { createHash } from 'node:crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { db } from '../db/index.ts';
import { classSchedules, users } from '../db/schema.ts';
import type * as schema from '../db/schema.ts';
import { PERSIAN_WEEKDAYS, toPersianDigits } from '../utils/jalali.ts';
import { parseTimeToMinutes, type ProposedAssistantAction } from '../utils/lifeLogic.ts';

type Database = PgDatabase<PgQueryResultHKT, typeof schema>;
type Schedule = typeof classSchedules.$inferSelect;
type Block = Pick<Schedule, 'title' | 'dayOfWeek' | 'startTime' | 'endTime' | 'category'>;
type Repair = { revision: string; remove: number[]; revise: Array<{ id: number; block: Block }>; add: Block[] };
type Shift = { days: number[]; start: string; end: string; commute: number };

const normalized = (text: string) => text.replace(/[۰-۹٠-٩]/gu, (digit) => String(digit.charCodeAt(0) & 15))
  .replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[‌ٔ]/gu, ' ').replace(/\s+/gu, ' ').trim();
const clock = (minutes: number) => [Math.floor(minutes / 60), minutes % 60].map((part) => String(part).padStart(2, '0')).join(':');
const shiftTitle = /شیفت|^کار حضوری$|^ساعت کاری(?: حضوری)?$/u;
const commuteTitle = /(?:حرکت|مسیر|رفت) (?:به |تا )?(?:محل )?کار|رفت و آمد کاری/u;
const flexible = /بیداری|صبحانه|ناهار|استراحت|پیاده روی|فعالیت بدنی|مطالعه|مرور درس|یادگیری|پروژه|کارهای شخصی|کارها و وظایف/u;
const repairIntent = (text: string) => /(?:برنامه\s*هفتگی|بلوک|شیفت).{0,85}(?:اختلال|تداخل|تناقض|درست|اصلاح|نادرست|متناقض|تکراری)|(?:اختلال|تداخل|تناقض|اصلاح|تکراری).{0,85}(?:برنامه\s*هفتگی|بلوک|شیفت)/u.test(normalized(text));
const followUp = (text: string) => /^(?:انجام بده|انجامش بده|درستش کن|حذف کن|همه (?:اشتباه|تداخل|بلوک(?: های)? نادرست).{0,28}حذف کن|باشه)[!؟.\s]*$/u.test(normalized(text));

function readShift(text: string): Shift | null {
  const value = normalized(text);
  const marker = /سر\s*کار|شیفت|کار حضوری/u.exec(value);
  if (!marker) return null;
  const daysText = value.slice(0, marker.index).replace(/\b4\s*شنبه/u, 'چهارشنبه');
  const days = [...daysText.matchAll(/یک\s*شنبه|دو\s*شنبه|سه\s*شنبه|چهار\s*شنبه|پنج\s*شنبه|جمعه|شنبه/gu)]
    .map(([day]) => PERSIAN_WEEKDAYS.findIndex((value) => normalized(value).replaceAll(' ', '') === day.replaceAll(' ', '')));
  const times = value.slice(marker.index);
  const time = '(\\d{1,2})(?::(\\d{2}))?\\s*(صبح|ظهر|عصر|شب)?';
  const interval = new RegExp('(?:از (?:ساعت )?)?' + time + '\\s*تا (?:ساعت )?' + time, 'u').exec(times);
  const start = interval?.slice(1, 4) ?? new RegExp(time + '\\s*(?:باید )?سر\\s*کار', 'u').exec(times)?.slice(1, 4);
  const end = interval?.slice(4, 7) ?? new RegExp('تا (?:ساعت )?' + time + '(?!\\d|\\s*ساعت)', 'u').exec(times)?.slice(1, 4);
  const toMinutes = (parts?: string[]) => {
    if (!parts) return -1;
    const [rawHour, rawMinute, meridiem] = parts;
    let hour = Number(rawHour);
    const minute = Number(rawMinute ?? 0);
    if (/(?:ظهر|عصر|شب)/u.test(meridiem ?? '') && hour < 12) hour += 12;
    return hour < 24 && minute < 60 ? hour * 60 + minute : -1;
  };
  const from = toMinutes(start);
  const until = toMinutes(end);
  const hours = times.match(/(\d{1,2})\s*ساعت\s*(?:راه|مسیر|رفت)/u)?.[1];
  const minutes = times.match(/(\d{1,3})\s*دقیقه\s*(?:راه|مسیر|رفت)/u)?.[1];
  const commute = hours ? Number(hours) * 60 : minutes ? Number(minutes) : /یک ساعت\s*(?:راه|مسیر)/u.test(times) ? 60 : 0;
  return days.length && days.every((day) => day >= 0) && from >= commute && until > from
    ? { days: [...new Set(days)], start: clock(from), end: clock(until), commute } : null;
}

function overlaps(a: Block, b: Block) {
  if (a.dayOfWeek !== b.dayOfWeek) return false;
  if (a.startTime === b.startTime) return true;
  const [first, second] = a.startTime < b.startTime ? [a, b] : [b, a];
  return Boolean(first.endTime && second.startTime < first.endTime);
}

export async function readActiveSchedule(userId: number, database: Pick<Database, 'select'> = db, lock = false) {
  const query = database.select().from(classSchedules)
    .where(and(eq(classSchedules.userId, userId), lock ? undefined : eq(classSchedules.isActive, true)))
    .orderBy(asc(classSchedules.id));
  return lock ? (await query.for('update')).filter(({ isActive }) => isActive) : query;
}

const revisionFor = (rows: Schedule[]) => createHash('sha256').update(JSON.stringify(rows)).digest('hex');
const isShift = (row: Schedule) => row.courseId === null && shiftTitle.test(normalized(row.title));
const isCommute = (row: Schedule) => row.courseId === null && commuteTitle.test(normalized(row.title));
const isFixed = (row: Schedule) => row.courseId !== null || isShift(row) || isCommute(row) || /کلاس|امتحان|قرار|جلسه/u.test(row.title);
const describe = (block: Block) => `${PERSIAN_WEEKDAYS[block.dayOfWeek]} ${block.startTime}${block.endTime ? ' تا ' + block.endTime : ''} · ${block.title}`;

function planRepair(rows: Schedule[], shift: Shift | null) {
  const plan: Repair = { revision: revisionFor(rows), remove: [], revise: [], add: [] };
  const seen = new Set<string>();
  const remaining = rows.filter(({ id, ...block }) => {
    const key = JSON.stringify({ ...block, title: normalized(block.title) });
    if (!seen.has(key)) { seen.add(key); return true; }
    plan.remove.push(id);
    return false;
  });
  const waiting: Array<[Block, Block]> = [];
  const anchors: Block[] = [];
  for (const day of shift?.days ?? []) {
    const work: Block = { dayOfWeek: day, title: 'شیفت حضوری', category: 'work', startTime: shift!.start, endTime: shift!.end };
    const travel: Block = { ...work, title: 'حرکت به محل کار', startTime: clock(parseTimeToMinutes(work.startTime) - shift!.commute), endTime: work.startTime };
    const desired = shift!.commute > 0 ? [work, travel] : [work];
    const conflict = desired.flatMap((block) => remaining.filter((row) => isFixed(row) && !isShift(row) &&
      !(shift!.commute && isCommute(row)) && overlaps(row, block)).map((row): [Block, Block] => [block, row]));
    if (conflict.length) { waiting.push(...conflict); continue; }
    for (const block of desired) {
      const [existing, ...extras] = remaining.filter((row) => overlaps(row, block) && (block === work ? isShift(row) : isCommute(row)));
      plan.remove.push(...extras.map(({ id }) => id));
      if (!existing) plan.add.push(block);
      else if (existing.startTime !== block.startTime || existing.endTime !== block.endTime) {
        plan.revise.push({ id: existing.id, block: { ...block, title: existing.title, category: existing.category } });
      }
      anchors.push(block);
    }
  }
  const removed = new Set(plan.remove);
  const revised = new Set(plan.revise.map(({ id }) => id));
  const active = remaining.filter(({ id }) => !removed.has(id) && !revised.has(id));
  const fixed = [...active.filter(isFixed), ...anchors];
  for (const row of active) {
    if (isFixed(row) || !flexible.test(normalized(row.title))) continue;
    if (fixed.some((anchor) => overlaps(row, anchor))) {
      plan.remove.push(row.id);
      removed.add(row.id);
    }
  }
  const proposed = [...active.filter(({ id }) => !removed.has(id)), ...plan.revise.map(({ block }) => block), ...plan.add];
  for (const [index, a] of proposed.entries()) {
    for (const b of proposed.slice(index + 1)) {
      if (overlaps(a, b)) waiting.push([a, b]);
    }
  }
  const byId = new Map(rows.map((row) => [row.id, row]));
  const items = [...plan.remove.map((id) => 'حذف · ' + describe(byId.get(id)!)),
    ...plan.revise.map(({ id, block }) => 'اصلاح · ' + describe(byId.get(id)!) + ' ← ' + describe(block)),
    ...plan.add.map((block) => 'افزودن · ' + describe(block))];
  return { plan, items, conflict: waiting[0] };
}

export async function weeklyRepairReply(userId: number, message: string, history: Array<{ role: string; text: string }>,
  read = readActiveSchedule) {
  const previous: string[] = [];
  if (followUp(message)) {
    for (const { role, text } of history.slice().reverse()) {
      if (role !== 'user') continue;
      if (!followUp(text) && !repairIntent(text) && !readShift(text)) break;
      previous.push(text);
    }
  }
  const shift = readShift(message) ?? previous.map(readShift).find((item) => item !== null) ?? null;
  if (!shift && !repairIntent(message) && !previous.some(repairIntent)) return null;
  const rows = await read(userId);
  const { plan, items, conflict } = planRepair(rows, shift);
  const action: ProposedAssistantAction | null = items.length && items.length <= 120
    ? { type: 'repair_weekly_plan', summary: items.map((item) => '• ' + toPersianDigits(item)).join('\n'), payload: { ...plan } } : null;
  const question = conflict ? `برای تداخل «${toPersianDigits(describe(conflict[0]))}» و «${toPersianDigits(describe(conflict[1]))}»، کدام باید در این ساعت بماند؟` : '';
  const reply = action ? `${toPersianDigits(items.length)} تغییر برای برنامهٔ فعلی آماده است. با یک تأیید همهٔ موارد کارت اعمال می‌شوند.${question ? '\n' + question : ''}`
    : items.length > 120 ? 'تعداد تغییرات زیاد است. اصلاح را از کدام روز شروع کنیم؟'
      : question || 'برنامه را بررسی کردم. بلوک تکراری یا تداخل مشخصی برای اصلاح پیدا نشد.';
  return { reply, proposedAction: action, widgets: [], provider: 'local' as const };
}

export async function applyWeeklyRepair(tx: Pick<Database, 'select' | 'delete' | 'update' | 'insert'>, userId: number, payload: Record<string, unknown>) {
  const plan = payload as Repair;
  await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
  const rows = await readActiveSchedule(userId, tx, true);
  if (revisionFor(rows) !== plan.revision) return false;
  if (plan.remove.length) await tx.delete(classSchedules).where(and(eq(classSchedules.userId, userId), inArray(classSchedules.id, plan.remove)));
  for (const { id, block } of plan.revise) await tx.update(classSchedules).set(block)
    .where(and(eq(classSchedules.userId, userId), eq(classSchedules.id, id)));
  if (plan.add.length) await tx.insert(classSchedules).values(plan.add.map((block) => ({ ...block, userId })));
  return true;
}
