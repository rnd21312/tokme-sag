import { and, eq } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import * as schema from '../db/schema.ts';
import type { ProposedAssistantAction } from '../utils/lifeLogic.ts';
import { formatToman, getCurrentJalaliMonthKey } from '../utils/jalali.ts';
import { positiveToman, validGregorianDate, workspaceId } from '../utils/workspaceValidation.ts';
import { isReminderTime } from './habitReminders.ts';

type Database = PgDatabase<PgQueryResultHKT, typeof schema>;
type Writer = Pick<Database, 'select' | 'insert' | 'update'>;

const text = (value: unknown, max = 180) => typeof value === 'string' && value.trim()
  ? value.trim().slice(0, max) : undefined;
const option = <T extends string>(value: unknown, options: readonly T[], fallback: T) =>
  options.find((item) => item === value) ?? fallback;
const priorities = ['urgent', 'high', 'medium', 'low'] as const;
const categories = ['university', 'work', 'project', 'personal', 'health', 'finance'] as const;
const transactionTypes = ['expense', 'income', 'debt', 'receivable', 'saving', 'investment'] as const;
const transactionLabels = { expense: 'هزینه', income: 'درآمد', debt: 'بدهی', receivable: 'طلب', saving: 'پس‌انداز', investment: 'سرمایه‌گذاری' };

export function preparePersonalEntry(raw: Record<string, unknown>, today: string): ProposedAssistantAction | null {
  if (raw.hasProposedAction !== true) return null;
  const title = text(raw.taskTitle);
  const note = text(raw.entryDescription, 2000);
  const time = isReminderTime(raw.taskTime) ? raw.taskTime : null;
  const date = validGregorianDate(raw.taskDateGregorian) ? raw.taskDateGregorian : null;
  const priority = option(raw.taskPriority, priorities, 'medium');
  const category = option(raw.taskCategory, categories, 'personal');

  switch (raw.actionType) {
    case 'create_task':
      return title ? { type: 'create_task', summary: [title, date, time].filter(Boolean).join(' · '),
        payload: { title, description: note, dueDateGregorian: date, scheduledTime: time, priority, category } } : null;
    case 'create_event': {
      const endTime = isReminderTime(raw.scheduleEndTime) && time && raw.scheduleEndTime > time ? raw.scheduleEndTime : null;
      return title && date && time ? { type: 'create_event', summary: [title, date, time].join(' · '),
        payload: { title, description: note, dateGregorian: date, startTime: time, endTime } } : null;
    }
    case 'add_schedule_block': {
      const days = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'];
      const dayOfWeek = typeof raw.scheduleDayOfWeek === 'number' && Number.isInteger(raw.scheduleDayOfWeek) ? raw.scheduleDayOfWeek : -1;
      const endTime = isReminderTime(raw.scheduleEndTime) && time && raw.scheduleEndTime > time ? raw.scheduleEndTime : null;
      return title && time && days[dayOfWeek] ? { type: 'add_schedule_block',
        summary: [title, days[dayOfWeek], time, endTime].filter(Boolean).join(' · '),
        payload: { title, dayOfWeek, startTime: time, endTime, category: option(raw.taskCategory, ['university', 'work', 'personal', 'free'], 'personal'), isOnline: raw.isOnline === true } } : null;
    }
    case 'create_goal': {
      const goalCategory = { university: 'academic', work: 'career', project: 'personal', personal: 'personal', health: 'personal', finance: 'financial' }[category];
      return title ? { type: 'create_goal', summary: [title, date].filter(Boolean).join(' · '),
        payload: { title, description: note, category: goalCategory, importance: priority === 'urgent' ? 'critical' : priority, timeframe: option(raw.goalTimeframe, ['short', 'medium', 'long'], 'medium'), deadlineGregorian: date } } : null;
    }
    case 'create_project':
      return title ? { type: 'create_project', summary: [title, date].filter(Boolean).join(' · '),
        payload: { name: title, description: note, priority, deadlineGregorian: date,
          status: option(raw.projectStatus, ['needs_review', 'idea', 'planning', 'active', 'paused', 'completed'], 'needs_review') } } : null;
    case 'create_courses': {
      const names = cleanNames(raw.courseNames);
      return names.length ? { type: 'create_courses', summary: names.join('، '), payload: { names } } : null;
    }
    case 'update_profile': {
      const values = profileValues(raw.profile);
      return Object.keys(values).length ? { type: 'update_profile', summary: Object.values(values).flat().join(' · '), payload: values } : null;
    }
    case 'create_job_application': {
      const company = text(raw.company);
      return title && company ? { type: 'create_job_application', summary: title + ' · ' + company,
        payload: { company, role: title, notes: note, status: option(raw.jobStatus, ['saved', 'applied', 'interview', 'offer', 'rejected'], 'saved') } } : null;
    }
    case 'log_transaction': {
      const txType = transactionTypes.find((type) => type === raw.txType);
      const amount = raw.amountToman;
      if (!txType || !positiveToman(amount)) return null;
      const transactionCategory = text(raw.txCategory) ?? 'سایر';
      return { type: 'log_transaction', summary: [transactionLabels[txType], transactionCategory, formatToman(amount)].join(' · '),
        payload: { txType, amountToman: amount, category: transactionCategory, description: text(raw.txDescription, 2000),
          dateGregorian: date ?? today, isUnnecessary: txType === 'expense' && raw.isUnnecessary === true } };
    }
    case 'set_budget': {
      const budgetCategory = text(raw.txCategory);
      const limitToman = raw.amountToman;
      return budgetCategory && positiveToman(limitToman) ? { type: 'set_budget', summary: 'بودجهٔ ' + budgetCategory + ' · ' + formatToman(limitToman),
        payload: { category: budgetCategory, limitToman, monthJalali: getCurrentJalaliMonthKey(date ?? today) } } : null;
    }
    case 'create_journal': {
      const content = text(raw.journalContent, 4000);
      return content ? { type: 'create_journal', summary: text(raw.journalTitle) ?? content.slice(0, 120),
        payload: { title: text(raw.journalTitle), content, category: option(raw.journalCategory, ['daily', 'feelings', 'event', 'problem', 'success', 'free'], 'daily'), dateGregorian: date ?? today } } : null;
    }
    default:
      return null;
  }
}

export async function applyPersonalEntry(tx: Writer, userId: number, action: ProposedAssistantAction) {
  const p = action.payload;
  const title = text(p.title);
  const date = validGregorianDate(p.dateGregorian) ? p.dateGregorian : null;
  switch (action.type) {
    case 'create_task': {
      if (!title) return false;
      const [task] = await tx.insert(schema.tasks).values({ userId, title, description: text(p.description, 2000),
        dueDateGregorian: validGregorianDate(p.dueDateGregorian) ? p.dueDateGregorian : null,
        scheduledTime: isReminderTime(p.scheduledTime) ? p.scheduledTime : null,
        priority: option(p.priority, priorities, 'medium'), category: option(p.category, categories, 'personal'),
      }).returning({ id: schema.tasks.id });
      await tx.insert(schema.taskHistory).values({ userId, taskId: task.id, action: 'created', toStatus: 'scheduled' });
      return true;
    }
    case 'complete_task': {
      const taskId = workspaceId(p.taskId);
      if (!taskId) return false;
      const filter = and(eq(schema.tasks.id, taskId), eq(schema.tasks.userId, userId));
      const [task] = await tx.select({ status: schema.tasks.status }).from(schema.tasks).where(filter).for('update');
      if (!task || task.status === 'cancelled') return false;
      if (task.status === 'done') return true;
      await tx.update(schema.tasks).set({ status: 'done', completedAt: new Date(), snoozedUntil: null }).where(filter);
      await tx.insert(schema.taskHistory).values({ userId, taskId, action: 'status_changed', fromStatus: task.status, toStatus: 'done' });
      await tx.update(schema.taskReminders).set({ isActive: false, nextTriggerAt: null })
        .where(and(eq(schema.taskReminders.userId, userId), eq(schema.taskReminders.taskId, taskId)));
      return true;
    }
    case 'create_event':
      if (!title || !date || !isReminderTime(p.startTime)) return false;
      await tx.insert(schema.calendarEvents).values({ userId, title, dateGregorian: date, startTime: p.startTime,
        description: text(p.description, 2000), endTime: isReminderTime(p.endTime) ? p.endTime : null });
      return true;
    case 'add_schedule_block':
      if (!title || !isReminderTime(p.startTime) || typeof p.dayOfWeek !== 'number' ||
        !Number.isInteger(p.dayOfWeek) || p.dayOfWeek < 0 || p.dayOfWeek > 6) return false;
      await tx.insert(schema.classSchedules).values({ userId, title, dayOfWeek: p.dayOfWeek, startTime: p.startTime,
        endTime: isReminderTime(p.endTime) ? p.endTime : null, isOnline: p.isOnline === true,
        category: option(p.category, ['university', 'work', 'personal', 'free'], 'personal') });
      return true;
    case 'create_goal':
      if (!title) return false;
      await tx.insert(schema.goals).values({ userId, title, description: text(p.description, 2000),
        deadlineGregorian: validGregorianDate(p.deadlineGregorian) ? p.deadlineGregorian : null,
        category: option(p.category, ['academic', 'career', 'personal', 'financial', 'long_term'], 'personal'),
        timeframe: option(p.timeframe, ['short', 'medium', 'long'], 'medium'),
        importance: option(p.importance, ['critical', 'high', 'medium', 'low'], 'medium') });
      return true;
    case 'create_project': {
      const name = text(p.name);
      if (!name) return false;
      await tx.insert(schema.projects).values({ userId, name, description: text(p.description, 2000),
        deadlineGregorian: validGregorianDate(p.deadlineGregorian) ? p.deadlineGregorian : null,
        priority: option(p.priority, priorities, 'medium'),
        status: option(p.status, ['needs_review', 'idea', 'planning', 'active', 'paused', 'completed'], 'needs_review') });
      return true;
    }
    case 'create_courses': {
      const names = cleanNames(p.names);
      if (!names.length) return false;
      await tx.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, userId)).for('update');
      const rows = await tx.select({ name: schema.courses.name }).from(schema.courses).where(eq(schema.courses.userId, userId));
      const existing = new Set(rows.map(({ name }) => name.trim()));
      const newCourses = names.filter((name) => !existing.has(name));
      if (newCourses.length) await tx.insert(schema.courses).values(newCourses.map((name) => ({ userId, name })));
      return true;
    }
    case 'update_profile': {
      const values = profileValues(p);
      if (!Object.keys(values).length) return false;
      await tx.insert(schema.userProfiles).values({ ...values, userId }).onConflictDoUpdate({
        target: schema.userProfiles.userId, set: { ...values, updatedAt: new Date() },
      });
      return true;
    }
    case 'create_job_application': {
      const company = text(p.company);
      const role = text(p.role);
      if (!company || !role) return false;
      await tx.insert(schema.jobApplications).values({ userId, company, role, notes: text(p.notes, 2000),
        status: option(p.status, ['saved', 'applied', 'interview', 'offer', 'rejected'], 'saved') });
      return true;
    }
    case 'log_transaction': {
      const category = text(p.category);
      const txType = transactionTypes.find((type) => type === p.txType);
      if (!date || !txType || !category || !positiveToman(p.amountToman)) return false;
      await tx.insert(schema.transactions).values({ userId, txType, category, amountToman: p.amountToman,
        dateGregorian: date, description: text(p.description, 2000), isUnnecessary: txType === 'expense' && p.isUnnecessary === true });
      return true;
    }
    case 'set_budget': {
      const category = text(p.category);
      const { monthJalali, limitToman } = p;
      if (!category || typeof monthJalali !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(monthJalali) ||
        !positiveToman(limitToman)) return false;
      // Serialize budget updates by account so simultaneous confirmations cannot create duplicate categories.
      await tx.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, userId)).for('update');
      const filter = and(eq(schema.budgets.userId, userId), eq(schema.budgets.monthJalali, monthJalali), eq(schema.budgets.category, category));
      const updated = await tx.update(schema.budgets).set({ limitToman }).where(filter).returning({ id: schema.budgets.id });
      if (!updated.length) await tx.insert(schema.budgets).values({ userId, category, monthJalali, limitToman });
      return true;
    }
    case 'create_journal': {
      const content = text(p.content, 4000);
      if (!date || !content) return false;
      await tx.insert(schema.journalEntries).values({ userId, title, content, dateGregorian: date,
        category: option(p.category, ['daily', 'feelings', 'event', 'problem', 'success', 'free'], 'daily') });
      return true;
    }
    case 'toggle_habit': {
      const habitId = workspaceId(p.habitId);
      if (!habitId || !date) return false;
      const [habit] = await tx.select({ id: schema.habits.id }).from(schema.habits)
        .where(and(eq(schema.habits.id, habitId), eq(schema.habits.userId, userId))).for('update');
      if (!habit) return false;
      const logs = schema.habitLogs;
      const filter = and(eq(logs.userId, userId), eq(logs.habitId, habitId), eq(logs.dateGregorian, date));
      const updated = await tx.update(logs).set({ completed: true }).where(filter).returning({ id: logs.id });
      if (!updated.length) await tx.insert(logs).values({ userId, habitId, dateGregorian: date, completed: true });
      return true;
    }
    case 'log_sleep': {
      const sleepTime = isReminderTime(p.sleepTime) ? p.sleepTime : undefined;
      const wakeTime = isReminderTime(p.wakeTime) ? p.wakeTime : undefined;
      const sleepQuality = typeof p.sleepQuality === 'number' && Number.isInteger(p.sleepQuality) &&
        p.sleepQuality >= 1 && p.sleepQuality <= 5 ? p.sleepQuality : undefined;
      if (!date || (!sleepTime && !wakeTime && !sleepQuality)) return false;
      const logs = schema.dailyLogs;
      await tx.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, userId)).for('update');
      const values = { sleepTime, wakeTime, sleepQuality, updatedAt: new Date() };
      const updated = await tx.update(logs).set(values).where(and(eq(logs.userId, userId), eq(logs.dateGregorian, date)))
        .returning({ id: logs.id });
      if (!updated.length) await tx.insert(logs).values({ userId, dateGregorian: date, ...values });
      return true;
    }
    default:
      return false;
  }
}

export function cleanNames(value: unknown, max = 20) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => text(item, 120)).filter((item): item is string => !!item))].slice(0, max);
}

const profileFields = ['city', 'jobTitle', 'major', 'university', 'degree', 'currentTerm', 'targetCareerPath', 'longTermVision'] as const;

function profileValues(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const raw = input as Record<string, unknown>;
  const values: Partial<Record<typeof profileFields[number], string>> & { experienceTags?: string[] } = {};
  for (const field of profileFields) {
    const value = text(raw[field], field === 'longTermVision' ? 600 : 120);
    if (value) values[field] = value;
  }
  const tags = cleanNames(raw.experienceTags);
  if (tags.length) values.experienceTags = tags;
  return values;
}
