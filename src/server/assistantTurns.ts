import { and, desc, eq } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { db } from '../db/index.ts';
import { assistantMemories, assistantTurns, habitReminderPlans, habits, taskHistory, taskReminders, tasks } from '../db/schema.ts';
import type * as schema from '../db/schema.ts';
import { requiresAssistantDecision, type AssistantTurn, type TaskScheduleState } from '../types/assistant.ts';
import { getTehranTodayGregorian } from '../utils/jalali.ts';
import { runSmartAssistant } from './assistant.ts';
import { memoryInput } from './assistantMemory.ts';
import { isReminderTime, recordWake } from './habitReminders.ts';
import type { ProposedAssistantAction } from '../utils/lifeLogic.ts';
import { positiveToman, workspaceId } from '../utils/workspaceValidation.ts';
import { applyReceivablePayment, createWorkspace, reviseWorkspace } from './workspaces.ts';

type TurnRow = typeof assistantTurns.$inferSelect;
type AssistantDatabase = Pick<PgDatabase<PgQueryResultHKT, typeof schema>, 'select' | 'insert' | 'transaction'>;
type AssistantTransaction = Parameters<Parameters<AssistantDatabase['transaction']>[0]>[0];
const proposalLifetimeMs = 30 * 60 * 1000;

export function sameSchedule(before: TaskScheduleState, current: TaskScheduleState) {
  return before.id === current.id && before.title === current.title &&
    before.status === current.status && before.dueDateGregorian === current.dueDateGregorian &&
    before.scheduledTime === current.scheduledTime;
}

function toTurn(row: TurnRow): AssistantTurn {
  const expired = !row.decision && Date.now() - row.createdAt.getTime() >= proposalLifetimeMs;
  return {
    id: row.id,
    message: row.message,
    reply: row.content.reply,
    widgets: row.content.widgets,
    proposedAction: expired ? null : row.content.reschedule?.action ?? row.content.personalAction ?? null,
    decision: row.decision,
    workspacePageId: row.content.workspacePageId,
  };
}

async function recentTurns(userId: number, limit: number, database: AssistantDatabase) {
  const rows = await database.select().from(assistantTurns).where(eq(assistantTurns.userId, userId))
    .orderBy(desc(assistantTurns.id)).limit(limit);
  return rows.reverse();
}

export async function listAssistantTurns(userId: number, database: AssistantDatabase = db) {
  return (await recentTurns(userId, 50, database)).map(toTurn);
}

export async function addAssistantTurn(
  userId: number, message: string, activePage?: string,
  database: AssistantDatabase = db, runAssistant = runSmartAssistant,
) {
  const history = (await recentTurns(userId, 5, database)).flatMap((turn) => [
    { role: 'user' as const, text: turn.message },
    { role: 'assistant' as const, text: turn.content.reply },
  ]);
  const response = await runAssistant({ userId, message, activePage, history });
  const action = response.proposedAction;
  const before = response.rescheduleBefore;
  const reschedule = action?.type === 'reschedule_task' && before ? { action, before } : null;
  const personalAction = action && action.type !== 'reschedule_task' && requiresAssistantDecision(action.type) ? action : undefined;
  const reply = action?.type === 'reschedule_task' && !reschedule
    ? 'برای جابه‌جایی، وظیفه و تاریخ جدید را مشخص کن.'
    : response.reply;
  const [row] = await database.insert(assistantTurns).values({
    userId, message, content: { reply, widgets: response.widgets, reschedule, personalAction },
  }).returning();

  return { ...toTurn(row), proposedAction: action?.type === 'reschedule_task' ? reschedule?.action ?? null : action };
}

async function applyPersonalAction(tx: AssistantTransaction, userId: number, turnId: number, action: ProposedAssistantAction) {
  if (action.type === 'create_workspace') {
    const page = await createWorkspace(tx, userId, action.payload.definition);
    return page ? { workspacePageId: page.id } : false;
  }
  if (action.type === 'revise_workspace') {
    const pageId = workspaceId(action.payload.pageId);
    const version = workspaceId(action.payload.version);
    if (!pageId || !version) return false;
    const result = await reviseWorkspace(tx, userId, pageId, version, action.payload.definition);
    return result.status === 'ok' ? { workspacePageId: pageId } : false;
  }
  if (action.type === 'record_receivable_payment') {
    const pageId = workspaceId(action.payload.pageId);
    const recordId = workspaceId(action.payload.recordId);
    const { amount, expectedRemaining } = action.payload;
    if (!pageId || !recordId || !positiveToman(amount) || !positiveToman(expectedRemaining)) return false;
    const result = await applyReceivablePayment(tx, userId, pageId, recordId, {
      amount, expectedRemaining, requestKey: `assistant:${turnId}`,
    });
    return result.status === 'ok' ? { workspacePageId: pageId } : false;
  }
  if (action.type === 'record_wake') {
    await recordWake(userId, tx);
    return true;
  }
  if (action.type === 'remember_fact') {
    const value = memoryInput(action.payload.topic, action.payload.content);
    if (!value) return false;
    await tx.insert(assistantMemories).values({ ...value, userId, sourceTurnId: turnId });
    return true;
  }
  if (action.type === 'create_habit') {
    const { title, frequency, trigger, reminderTime } = action.payload;
    if (typeof title !== 'string' || !title.trim() || title.length > 120 ||
      (frequency !== 'daily' && frequency !== 'weekly') ||
      (trigger !== 'none' && (frequency !== 'daily' ||
        (trigger !== 'wake' && (trigger !== 'fixed' || !isReminderTime(reminderTime)))))) return false;

    const [habit] = await tx.insert(habits).values({
      userId, title, frequency, targetPerWeek: frequency === 'daily' ? 7 : 3,
      reminderTime: trigger === 'fixed' && isReminderTime(reminderTime) ? reminderTime : null,
    }).returning({ id: habits.id });
    if (trigger === 'fixed' || trigger === 'wake') {
      await tx.insert(habitReminderPlans).values({ habitId: habit.id, trigger });
    }
    return true;
  }
  return false;
}

export async function decideAssistantAction(
  userId: number, turnId: number, decision: 'applied' | 'dismissed', database: AssistantDatabase = db,
) {
  return database.transaction(async (tx) => {
    const [row] = await tx.select().from(assistantTurns)
      .where(and(eq(assistantTurns.id, turnId), eq(assistantTurns.userId, userId))).for('update');
    if (!row || (!row.content.reschedule && !row.content.personalAction)) return { status: 'missing' } as const;
    if (row.decision === decision) return { status: 'ok', turn: toTurn(row) } as const;
    if (row.decision || Date.now() - row.createdAt.getTime() >= proposalLifetimeMs) {
      return { status: 'stale' } as const;
    }

    let content = row.content;
    if (decision === 'applied' && row.content.personalAction) {
      const result = await applyPersonalAction(tx, userId, row.id, row.content.personalAction);
      if (!result) {
        return { status: 'stale' } as const;
      }
      if (typeof result === 'object') content = { ...content, ...result };
    } else if (decision === 'applied' && row.content.reschedule) {
      const { before, action } = row.content.reschedule;
      const date = action.payload.dueDateGregorian;
      const time = typeof action.payload.scheduledTime === 'string' ? action.payload.scheduledTime : null;
      if (typeof date !== 'string' || date < getTehranTodayGregorian()) return { status: 'stale' } as const;

      const taskFilter = and(eq(tasks.id, before.id), eq(tasks.userId, userId));
      const [task] = await tx.select({
        id: tasks.id, title: tasks.title, status: tasks.status, dueDateGregorian: tasks.dueDateGregorian,
        scheduledTime: tasks.scheduledTime, activeFollowUp: tasks.activeFollowUp,
      }).from(tasks).where(taskFilter).for('update');
      if (!task || !sameSchedule(before, task)) return { status: 'stale' } as const;
      await tx.update(tasks).set({
        dueDateGregorian: date, scheduledTime: time, status: 'scheduled', snoozedUntil: null,
        completedAt: null,
      }).where(taskFilter);
      await tx.insert(taskHistory).values({
        userId, taskId: task.id, action: 'rescheduled', fromStatus: task.status, toStatus: 'scheduled',
      });

      const reminderFilter = and(eq(taskReminders.taskId, task.id), eq(taskReminders.userId, userId));
      const reminders = await tx.select({
        id: taskReminders.id, minutesBefore: taskReminders.minutesBefore, isActive: taskReminders.isActive,
      }).from(taskReminders).where(reminderFilter).for('update');
      for (const reminder of reminders) {
        const start = time ? new Date(`${date}T${time}:00+03:30`).getTime() : NaN;
        const trigger = start - reminder.minutesBefore * 60_000;
        const active = reminder.isActive && task.activeFollowUp && Number.isFinite(trigger) && start > Date.now();
        await tx.update(taskReminders).set({
          sentCount: 0,
          isActive: active,
          nextTriggerAt: active ? new Date(Math.max(Date.now(), trigger)) : null,
        }).where(and(eq(taskReminders.id, reminder.id), reminderFilter));
      }
    }

    const [updated] = await tx.update(assistantTurns).set({ decision, content })
      .where(and(eq(assistantTurns.id, turnId), eq(assistantTurns.userId, userId))).returning();
    return { status: 'ok', turn: toTurn(updated) } as const;
  });
}
