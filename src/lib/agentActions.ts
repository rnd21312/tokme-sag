import { apiFetch } from './api';
import { getTehranTodayGregorian } from '../utils/jalali';
import { AppPageId } from '../types/life';
import { requiresAssistantDecision } from '../types/assistant';
import { AssistantActionType, ProposedAssistantAction } from '../utils/lifeLogic';

export const ACTION_TARGET_PAGE: Record<AssistantActionType, AppPageId> = {
  create_task: 'tasks',
  complete_task: 'tasks',
  reschedule_task: 'tasks',
  create_event: 'calendar',
  add_schedule_block: 'daily',
  toggle_habit: 'habits',
  create_habit: 'habits',
  create_goal: 'goals',
  log_transaction: 'finance',
  log_sleep: 'lifestyle',
  create_journal: 'journal',
  remember_fact: 'settings',
  record_wake: 'lifestyle',
  create_workspace: 'workspace',
  revise_workspace: 'workspace',
  record_receivable_payment: 'workspace',
};

export const ACTION_LABEL: Record<AssistantActionType, string> = {
  create_task: 'ایجاد وظیفه جدید',
  complete_task: 'تکمیل وظیفه',
  reschedule_task: 'تغییر زمان وظیفه',
  create_event: 'ثبت رویداد در تقویم',
  add_schedule_block: 'افزودن به برنامه هفتگی',
  toggle_habit: 'ثبت انجام عادت',
  create_habit: 'ساخت عادت جدید',
  create_goal: 'تعریف هدف جدید',
  log_transaction: 'ثبت تراکنش مالی',
  log_sleep: 'ثبت خواب و بیداری',
  create_journal: 'ثبت در ژورنال',
  remember_fact: 'ذخیره در حافظه',
  record_wake: 'ثبت بیداری',
  create_workspace: 'ساخت صفحهٔ اختصاصی',
  revise_workspace: 'اصلاح صفحه',
  record_receivable_payment: 'ثبت پرداخت مشتری',
};

export async function executeProposedAction(
  action: ProposedAssistantAction
): Promise<{ targetPage: AppPageId }> {
  if (requiresAssistantDecision(action.type)) {
    throw new Error('پیشنهاد ذخیره‌شده را در گفتگو تأیید کن.');
  }
  const today = getTehranTodayGregorian();
  const p = action.payload;

  if (action.type === 'create_task') {
    await apiFetch('/api/tasks', {
      method: 'POST',
      body: JSON.stringify({
        title: p.title || action.summary,
        dueDateGregorian: p.dueDateGregorian || today,
        scheduledTime: p.scheduledTime || null,
        priority: p.priority || 'medium',
        category: p.category || 'personal',
      }),
    });
  } else if (action.type === 'complete_task' && p.taskId) {
    await apiFetch(`/api/tasks/${p.taskId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'done' }),
    });
  } else if (action.type === 'create_event') {
    await apiFetch('/api/calendar', {
      method: 'POST',
      body: JSON.stringify({
        title: p.title || action.summary,
        dateGregorian: p.dueDateGregorian || today,
        startTime: p.scheduledTime || '10:00',
      }),
    });
  } else if (action.type === 'add_schedule_block') {
    await apiFetch('/api/schedule', {
      method: 'POST',
      body: JSON.stringify({
        title: p.title || action.summary,
        dayOfWeek: typeof p.dayOfWeek === 'number' ? p.dayOfWeek : 0,
        startTime: p.startTime || '09:00',
        endTime: p.endTime || null,
        category: p.category || 'personal',
        isOnline: Boolean(p.isOnline),
      }),
    });
  } else if (action.type === 'toggle_habit' && p.habitId) {
    await apiFetch(`/api/habits/${p.habitId}/toggle`, {
      method: 'POST',
      body: JSON.stringify({
        dateGregorian: p.dateGregorian || today,
      }),
    });
  } else if (action.type === 'create_goal') {
    await apiFetch('/api/goals', {
      method: 'POST',
      body: JSON.stringify({
        title: p.title || action.summary,
        category: p.category || 'personal',
        importance: p.importance || 'high',
        timeframe: p.timeframe || 'medium',
      }),
    });
  } else if (action.type === 'log_transaction') {
    await apiFetch('/api/finance/transactions', {
      method: 'POST',
      body: JSON.stringify({
        txType: p.txType || 'expense',
        amountToman: Number(p.amountToman || 0),
        category: p.category || 'سایر',
        description: p.description || null,
        dateGregorian: p.dateGregorian || today,
        isUnnecessary: false,
      }),
    });
  } else if (action.type === 'log_sleep') {
    await apiFetch('/api/lifestyle', {
      method: 'POST',
      body: JSON.stringify({
        dateGregorian: p.dateGregorian || today,
        sleepTime: p.sleepTime || null,
        wakeTime: p.wakeTime || null,
        sleepQuality: p.sleepQuality || null,
      }),
    });
  } else if (action.type === 'create_journal') {
    await apiFetch('/api/journal', {
      method: 'POST',
      body: JSON.stringify({
        title: p.title || null,
        content: p.content || action.summary,
        category: p.category || 'daily',
        dateGregorian: p.dateGregorian || today,
      }),
    });
  }

  return { targetPage: ACTION_TARGET_PAGE[action.type] };
}
