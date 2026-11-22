import assert from 'node:assert/strict';
import test from 'node:test';
import { gatherUserContextSnapshot, runSmartAssistant } from './assistant.ts';

test('the first greeting invites conversation without reading personal data or calling a model', async () => {
  const result = await runSmartAssistant({ userId: 1, message: 'سلام!', history: [] });
  assert.match(result.reply, /دوست داری زندگیت چه شکلی باشه/);
  assert.equal(result.proposedAction, null);
  assert.deepEqual(result.widgets, []);
  assert.equal(result.provider, 'local');
});

test('tomorrow agenda uses only the scoped reader and Tehran date', async () => {
  const result = await runSmartAssistant({
    userId: 91, message: 'فردا چه کار دارم؟', history: [],
  }, {
    now: new Date('2026-01-10T21:30:00Z'),
    readAgenda: async (userId, date) => {
      assert.equal(userId, 91);
      assert.equal(date, '2026-01-12');
      return [{ title: 'قرار مشتری', time: '09:00' }];
    },
    readSnapshot: async () => assert.fail('Unrelated context must not be read'),
    readMemory: async () => assert.fail('Agenda must not read memory'),
    model: async () => assert.fail('A date-scoped agenda must not call the model'),
  });
  assert.match(result.reply, /09:00 — قرار مشتری/);
});

test('model proposals require a valid date and a task from the account context', async () => {
  const knownTask = { id: 12, title: 'تحویل طرح', status: 'overdue', dueDateGregorian: '2026-01-09',
    scheduledTime: '14:00', priority: 'medium', category: 'work' };
  const readSnapshot = async () => ({
    todayGregorian: '2026-01-10', tasks: { activeTasks: [knownTask] },
  }) as Awaited<ReturnType<typeof gatherUserContextSnapshot>>;
  const propose = (taskId: number, date?: string) => runSmartAssistant({
    userId: 3, message: 'تحویل طرح را منتقل کن', history: [],
  }, {
    readSnapshot,
    readMemory: async () => [],
    model: async () => ({ model: 'test-model', text: JSON.stringify({
      reply: 'پیشنهاد آماده است', actionSummary: 'جابه‌جایی', hasProposedAction: true,
      actionType: 'reschedule_task', targetTaskId: taskId, taskDateGregorian: date,
    }) }),
  });
  assert.equal((await propose(99, '2026-01-12')).proposedAction, null);
  assert.equal((await propose(12)).proposedAction, null);
  assert.equal((await propose(12, '2026-02-30')).proposedAction, null);
  const result = await propose(12, '2026-01-12');
  assert.equal(result.provider, 'test-model');
  assert.equal(result.rescheduleBefore?.id, 12);
  assert.equal(result.proposedAction?.payload.scheduledTime, '14:00');
});

test('a nightly habit must name a time and the model cannot invent one', async () => {
  const run = (message: string, trigger: string, time?: string) => runSmartAssistant({ userId: 3, message, history: [] }, {
    readSnapshot: async () => ({ todayGregorian: '2026-01-10' }) as Awaited<ReturnType<typeof gatherUserContextSnapshot>>,
    readMemory: async () => [{ topic: 'مسواک', content: 'شب‌ها وقت دارم' }],
    model: async ({ config }) => {
      assert.match(String(config?.systemInstruction), /شب‌ها وقت دارم/);
      return { model: 'test', text: JSON.stringify({
        reply: 'پیشنهاد', hasProposedAction: true, actionType: 'create_habit', taskTitle: 'مسواک',
        habitFrequency: 'daily', habitTrigger: trigger, taskTime: time,
      }) };
    },
  });
  assert.equal((await run('هر شب مسواک یادم بنداز', 'fixed', '23:00')).proposedAction, null);
  assert.equal((await run('هر شب ساعت ۱۱ یادم بنداز', 'fixed', '23:00')).proposedAction?.payload.reminderTime, '23:00');
  assert.equal((await run('بعد از بیداری مسواک یادم بنداز', 'wake')).proposedAction?.payload.trigger, 'wake');
  const wake = await runSmartAssistant({ userId: 3, message: 'الان بیدار شدم', history: [] });
  assert.equal(wake.proposedAction?.type, 'record_wake');
});
