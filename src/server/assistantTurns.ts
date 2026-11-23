import { and, desc, eq, isNotNull, sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { db } from '../db/index.ts';
import { assistantMemories, assistantTurns, customPages, customRecords, habitReminderPlans, habits, taskHistory, taskReminders, tasks, users } from '../db/schema.ts';
import type * as schema from '../db/schema.ts';
import type { AssistantTurn, AssistantTurnContent, TaskScheduleState } from '../types/assistant.ts';
import { getTehranTodayGregorian } from '../utils/jalali.ts';
import { runSmartAssistant } from './assistant.ts';
import { memoryInput } from './assistantMemory.ts';
import { isReminderTime, recordWake } from './habitReminders.ts';
import type { ProposedAssistantAction } from '../utils/lifeLogic.ts';
import { positiveToman, workspaceId } from '../utils/workspaceValidation.ts';
import { applyReceivablePayment, createWorkspace, reviseWorkspace } from './workspaces.ts';
import { applyPersonalEntry, cleanNames } from './personalActions.ts';
import { readHomePreferences } from './personalization.ts';
import { workspaceRows } from './workspaceAssistant.ts';
import { workspaceDefinition } from '../utils/workspaceValidation.ts';
import { applyWeeklyDraft, readWeeklyDraft } from './weeklyDraft.ts';
import { visibleChatTurn } from './chatHistory.ts';
import { applyRecordChange } from './recordChanges.ts';
import { changeFinanceSettings } from './financeOverview.ts';
import { applyWeeklyRepair } from './weeklyRepair.ts';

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
  const rows = await database.select().from(assistantTurns).where(and(eq(assistantTurns.userId, userId), visibleChatTurn))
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
  const personalAction = action && action.type !== 'reschedule_task' ? action : undefined;
  const reply = action?.type === 'reschedule_task' && !reschedule
    ? 'برای جابه‌جایی، وظیفه و تاریخ جدید را مشخص کن.'
    : response.reply;
  const [row] = await database.insert(assistantTurns).values({
    userId, message, content: { reply, widgets: response.widgets, reschedule, personalAction },
  }).returning();

  return toTurn(row);
}

type AppliedDetail = Pick<AssistantTurnContent, 'workspacePageId' | 'homePreferences' | 'weeklyDraft' | 'suggestedHabits'>;
const stalePlan = new Error('Stale assistant plan');

async function applyPersonalAction(tx: AssistantTransaction, userId: number, requestKey: string, turnId: number,
  action: ProposedAssistantAction): Promise<boolean | AppliedDetail> {
  if (action.type === 'edit_record' || action.type === 'delete_record') return applyRecordChange(tx, userId, action);
  if (action.type === 'repair_weekly_plan') return applyWeeklyRepair(tx, userId, action.payload);
  if (action.type === 'configure_finance') {
    const financeSettings = await changeFinanceSettings(tx, userId, action.payload);
    return Boolean(financeSettings);
  }
  if (action.type === 'apply_plan') {
    const actions = action.payload.actions as ProposedAssistantAction[] | undefined;
    if (!Array.isArray(actions) || actions.length < 2 || actions.length > 24 ||
      actions.some((item) => !item || item.type === 'apply_plan' || item.type === 'reschedule_task')) return false;
    try {
      return await tx.transaction(async (nested) => {
        let changes: AppliedDetail = {};
        for (const [index, item] of actions.entries()) {
          const result = await applyPersonalAction(nested, userId, `${requestKey}:${index}`, turnId, item);
          if (!result) throw stalePlan;
          if (typeof result === 'object') changes = { ...changes, ...result };
        }
        return changes;
      });
    } catch (error) {
      if (error === stalePlan) return false;
      throw error;
    }
  }
  if (action.type === 'customize_home') {
    const next = readHomePreferences(action.payload);
    if (!next) return false;
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
    const [previous] = await tx.select({ content: assistantTurns.content }).from(assistantTurns)
      .where(and(eq(assistantTurns.userId, userId), eq(assistantTurns.decision, 'applied'),
        isNotNull(sql`${assistantTurns.content}->'homePreferences'`))).orderBy(desc(assistantTurns.id)).limit(1);
    const home = previous?.content.homePreferences;
    return { homePreferences: {
      title: next.title ?? home?.title, description: next.description ?? home?.description,
      sections: [...new Set([...(home?.sections ?? []), ...next.sections])],
      hiddenSections: [...new Set([...(home?.hiddenSections ?? []).filter((section) => !next.sections.includes(section)), ...(next.hiddenSections ?? [])])],
      metrics: next.metrics ?? home?.metrics, financeBaselineMonth: next.financeBaselineMonth ?? home?.financeBaselineMonth,
    } };
  }
  if (action.type === 'save_weekly_plan') {
    const weeklyDraft = readWeeklyDraft(action.payload);
    if (!weeklyDraft) return false;
    await applyWeeklyDraft(tx, userId, weeklyDraft);
    return { weeklyDraft };
  }
  if (action.type === 'save_suggested_habits') {
    const suggestions = cleanNames(action.payload.suggestions, 14);
    return suggestions.length ? { suggestedHabits: suggestions } : false;
  }
  if (action.type === 'create_workspace') {
    const definition = workspaceDefinition(action.payload.definition);
    const rows = definition && workspaceRows(definition, action.payload.rows ?? []);
    if (!definition || !rows) return false;
    const page = await createWorkspace(tx, userId, definition);
    if (!page) return false;
    if (rows.length) await tx.insert(customRecords).values(rows.map((values) => ({ pageId: page.id, values })));
    return { workspacePageId: page.id };
  }
  if (action.type === 'add_workspace_records') {
    const pageId = workspaceId(action.payload.pageId);
    if (!pageId) return false;
    const [page] = await tx.select().from(customPages)
      .where(and(eq(customPages.id, pageId), eq(customPages.userId, userId))).for('update');
    if (!page || page.version !== action.payload.version) return false;
    const rows = workspaceRows(page.definition, action.payload.rows);
    if (!rows?.length) return false;
    await tx.insert(customRecords).values(rows.map((values) => ({ pageId, values })));
    return { workspacePageId: pageId };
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
      amount, expectedRemaining, requestKey,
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
  return applyPersonalEntry(tx, userId, action);
}

export async function decideAssistantAction(
  userId: number, turnId: number, decision: 'applied' | 'dismissed', database: AssistantDatabase = db,
) {
  return database.transaction(async (tx) => {
    const [row] = await tx.select().from(assistantTurns)
      .where(and(eq(assistantTurns.id, turnId), eq(assistantTurns.userId, userId), visibleChatTurn)).for('update');
    if (!row || (!row.content.reschedule && !row.content.personalAction)) return { status: 'missing' } as const;
    if (row.decision === decision) return { status: 'ok', turn: toTurn(row) } as const;
    if (row.decision || Date.now() - row.createdAt.getTime() >= proposalLifetimeMs) {
      return { status: 'stale' } as const;
    }

    let content = row.content;
    if (decision === 'applied' && row.content.personalAction) {
      const result = await applyPersonalAction(tx, userId, `assistant:${row.id}`, row.id, row.content.personalAction);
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
