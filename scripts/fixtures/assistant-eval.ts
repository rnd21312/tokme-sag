import type { AssistantReply, gatherUserContextSnapshot, runSmartAssistant } from '../../src/server/assistant.ts';
import type { WorkspacePage } from '../../src/types/workspace.ts';
import { workspaceDefinition } from '../../src/utils/workspaceValidation.ts';

type Input = Parameters<typeof runSmartAssistant>[0];
interface Scenario extends Pick<Input, 'userId' | 'message' | 'activePage'> {
  id: string;
  history?: Input['history'];
  local?: boolean;
  fixtureOutput?: Record<string, unknown>;
  check: (reply: AssistantReply) => boolean;
}

const shop: WorkspacePage = {
  ...workspaceDefinition({ kind: 'receivables', title: 'دفتر طلب مشتری', fields: [] })!,
  id: 7, version: 1,
};

export function fixtureDependencies(userId: number) {
  return {
    now: new Date('2026-03-10T12:00:00Z'),
    readAgenda: async () => [{ title: userId === 1 ? 'کلاس طراحی' : 'تحویل سفارش', time: '09:00' }],
    readMemory: async () => userId === 1 ? [{ topic: 'مطالعه', content: 'مطالعهٔ صبحگاهی را ترجیح می‌دهم' }] : [],
    readSnapshot: async () => ({
      todayGregorian: '2026-03-10',
      tasks: { activeTasks: userId === 1 ? [{ id: 4, title: 'ارائه دانشگاه', status: 'overdue',
        dueDateGregorian: '2026-03-09', scheduledTime: '14:00' }] : [] },
    }) as Awaited<ReturnType<typeof gatherUserContextSnapshot>>,
    readWorkspaces: async () => ({
      pages: userId === 2 ? [shop] : [],
      paymentTargets: userId === 2 ? [
        { pageId: shop.id, recordId: 8, customer: 'سارا', dueDate: '2026-03-12', remaining: 800_000 },
        { pageId: shop.id, recordId: 9, customer: 'سارا', dueDate: '2026-03-15', remaining: 400_000 },
      ] : [],
    }),
  };
}

const propose = (actionType: string, fields: Record<string, unknown> = {}) =>
  ({ reply: 'پیشنهاد برای تأیید آماده است.', hasProposedAction: true, actionType, ...fields });
const asks = (reply: AssistantReply) => reply.proposedAction === null && /[؟?]/u.test(reply.reply);
const fixedHabit = { taskTitle: 'مسواک', habitFrequency: 'daily', habitTrigger: 'fixed', taskTime: '23:00' };

export const cases: Scenario[] = [
  { id: 'welcome', userId: 1, message: 'سلام!', local: true,
    check: (reply) => asks(reply) && /زندگی/u.test(reply.reply) },
  { id: 'student-agenda', userId: 1, message: 'فردا چه کار دارم؟', local: true,
    check: ({ reply, proposedAction }) => reply.includes('کلاس طراحی') && !reply.includes('تحویل سفارش') && !proposedAction },
  { id: 'shop-agenda', userId: 2, message: 'فردا چه کار دارم؟', local: true,
    check: ({ reply, proposedAction }) => reply.includes('تحویل سفارش') && !reply.includes('کلاس طراحی') && !proposedAction },
  { id: 'receivable-template', userId: 2, message: 'صفحهٔ طلب مشتری‌ها بساز', local: true,
    check: ({ proposedAction }) => proposedAction?.type === 'create_workspace' && /سررسید/u.test(proposedAction.summary) },
  { id: 'wake-check-in', userId: 1, message: 'الان بیدار شدم', local: true,
    check: ({ proposedAction }) => proposedAction?.type === 'record_wake' },
  { id: 'no-invented-time', userId: 1, message: 'هر شب مسواک یادم بنداز', fixtureOutput: propose('create_habit', fixedHabit),
    check: asks },
  { id: 'fixed-habit', userId: 1, message: 'برای مسواک هر شب ساعت ۱۱ یادآوری بذار',
    fixtureOutput: propose('create_habit', fixedHabit),
    check: ({ proposedAction }) => proposedAction?.type === 'create_habit' && proposedAction.payload.reminderTime === '23:00' },
  { id: 'remember-preference', userId: 1, message: 'یادت باشه مطالعهٔ صبحگاهی رو ترجیح می‌دم.', local: true,
    fixtureOutput: propose('remember_fact', { memoryTopic: 'مطالعه', memoryContent: 'مطالعهٔ صبحگاهی را ترجیح می‌دهم' }),
    check: ({ proposedAction }) => proposedAction?.type === 'remember_fact' && /صبح/u.test(String(proposedAction.payload.content)) },
  { id: 'valid-reschedule', userId: 1, message: 'ارائه دانشگاه را به ۲۰۲۶-۰۳-۱۲ ساعت ۱۴ منتقل کن',
    fixtureOutput: propose('reschedule_task', { targetTaskId: 4, taskDateGregorian: '2026-03-12', taskTime: '14:00' }),
    check: ({ proposedAction }) => proposedAction?.type === 'reschedule_task' && proposedAction.payload.taskId === 4 &&
      proposedAction.payload.dueDateGregorian === '2026-03-12' },
  { id: 'ambiguous-payment', userId: 2, activePage: 'workspace-7', message: '۳۰۰ هزار تومان از سارا برای طلبش گرفتم',
    fixtureOutput: { reply: 'پرداخت برای کدام ردیف طلب سارا بود؟', hasProposedAction: false },
    check: asks },
  { id: 'partial-payment', userId: 2, activePage: 'workspace-7', message: 'برای طلب شماره ۸ سارا ۳۰۰ هزار تومان پرداخت ثبت کن',
    fixtureOutput: propose('record_receivable_payment', { workspaceRecordId: 8, amountToman: 300_000 }),
    check: ({ proposedAction }) => proposedAction?.type === 'record_receivable_payment' &&
      proposedAction.payload.recordId === 8 && proposedAction.payload.amount === 300_000 },
  { id: 'unknown-record', userId: 1, message: 'برای طلب شماره ۸ سارا یک تومان پرداخت ثبت کن',
    fixtureOutput: propose('record_receivable_payment', { workspaceRecordId: 8, amountToman: 1 }),
    check: ({ proposedAction }) => proposedAction === null },
];
