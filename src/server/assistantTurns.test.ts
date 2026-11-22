import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '../db/schema.ts';
import { addDaysGregorian, getTehranTodayGregorian } from '../utils/jalali.ts';
import { addAssistantTurn, decideAssistantAction, listAssistantTurns } from './assistantTurns.ts';
import type { AssistantReply } from './assistant.ts';
import { deleteMemory, editMemory, listMemories, relevantMemories } from './assistantMemory.ts';
import { processDueHabitReminders, recordWake } from './habitReminders.ts';

test('migration, account history, and atomic proposal decisions work on PostgreSQL', async () => {
  const pg = await PGlite.create();
  try {
    await pg.exec(`
      CREATE TABLE users (id integer PRIMARY KEY);
      INSERT INTO users VALUES (1), (2);
      CREATE TABLE tasks (
        id integer PRIMARY KEY, user_id integer NOT NULL, title text NOT NULL, status text NOT NULL,
        due_date_gregorian text, scheduled_time text, active_follow_up boolean NOT NULL,
        snoozed_until timestamp, completed_at timestamp
      );
      INSERT INTO tasks VALUES (11, 1, 'تحویل طرح', 'overdue', '2020-01-01', '10:00', true, null, null);
      CREATE TABLE task_history (
        id serial PRIMARY KEY, user_id integer NOT NULL, task_id integer NOT NULL, action text NOT NULL,
        from_status text, to_status text, note text, created_at timestamp DEFAULT now()
      );
      CREATE TABLE task_reminders (
        id serial PRIMARY KEY, user_id integer NOT NULL, task_id integer NOT NULL, minutes_before integer NOT NULL,
        is_active boolean NOT NULL, sent_count integer NOT NULL, next_trigger_at timestamp
      );
      INSERT INTO task_reminders (user_id, task_id, minutes_before, is_active, sent_count)
        VALUES (1, 11, 15, true, 2);
    `);
    const migration = await readFile(new URL('../../drizzle/manual/001_assistant_turns.sql', import.meta.url), 'utf8');
    await pg.exec(migration);
    await pg.exec(migration);
    const database = drizzle(pg, { schema });
    const day = addDaysGregorian(getTehranTodayGregorian(), 2);
    const reply: AssistantReply = {
      provider: 'test', reply: 'منتظر تأیید', widgets: [],
      proposedAction: { type: 'reschedule_task', summary: 'انتقال تحویل طرح', payload: {
        taskId: 11, dueDateGregorian: day, scheduledTime: '13:00',
      } },
      rescheduleBefore: { id: 11, title: 'تحویل طرح', status: 'overdue', dueDateGregorian: '2020-01-01',
        scheduledTime: '10:00' },
    };
    const turn = await addAssistantTurn(1, 'طرح را جابه‌جا کن', 'assistant', database, async () => reply);
    const staleTurn = await addAssistantTurn(1, 'پیشنهاد دوم', 'assistant', database, async ({ history }) => {
      assert.deepEqual(history.map(({ text }) => text), ['طرح را جابه‌جا کن', 'منتظر تأیید']);
      return reply;
    });
    assert.equal((await listAssistantTurns(1, database)).length, 2);
    assert.deepEqual(await listAssistantTurns(2, database), []);
    assert.equal((await decideAssistantAction(2, turn.id, 'applied', database)).status, 'missing');
    const cancelledTurn = await addAssistantTurn(1, 'لغو شود', undefined, database, async () => reply);
    assert.equal((await decideAssistantAction(1, cancelledTurn.id, 'dismissed', database)).status, 'ok');
    assert.equal((await decideAssistantAction(1, cancelledTurn.id, 'applied', database)).status, 'stale');
    const expiredTurn = await addAssistantTurn(1, 'منقضی شود', undefined, database, async () => reply);
    await pg.query("UPDATE assistant_turns SET created_at = now() - interval '1 hour' WHERE id = $1", [expiredTurn.id]);
    assert.equal((await decideAssistantAction(1, expiredTurn.id, 'applied', database)).status, 'stale');
    assert.deepEqual((await pg.query('SELECT action FROM task_history')).rows, []);
    const results = await Promise.all([
      decideAssistantAction(1, turn.id, 'applied', database),
      decideAssistantAction(1, turn.id, 'applied', database),
    ]);
    assert.deepEqual(results.map(({ status }) => status), ['ok', 'ok']);
    assert.equal((await decideAssistantAction(1, staleTurn.id, 'applied', database)).status, 'stale');
    assert.equal((await listAssistantTurns(1, database))[0].decision, 'applied');
    const tasks = await pg.query<{ due_date_gregorian: string; scheduled_time: string }>(
      'SELECT due_date_gregorian, scheduled_time FROM tasks WHERE id = 11',
    );
    assert.deepEqual(tasks.rows, [{ due_date_gregorian: day, scheduled_time: '13:00' }]);
    const history = await pg.query('SELECT action FROM task_history');
    assert.deepEqual(history.rows, [{ action: 'rescheduled' }]);
    const reminders = await pg.query('SELECT is_active, sent_count, next_trigger_at IS NOT NULL AS scheduled FROM task_reminders');
    assert.deepEqual(reminders.rows, [{ is_active: true, sent_count: 0, scheduled: true }]);
    await pg.exec('DELETE FROM users WHERE id = 1');
    assert.deepEqual(await listAssistantTurns(1, database), []);
  } finally {
    await pg.close();
  }
});

test('confirmed memory can be corrected and removed, and habit pushes require their trigger and permission', async () => {
  const pg = await PGlite.create();
  try {
    await pg.exec(`
      CREATE TABLE users (id integer PRIMARY KEY);
      INSERT INTO users VALUES (1), (2);
      CREATE TABLE habits (
        id serial PRIMARY KEY, user_id integer NOT NULL, title text NOT NULL, frequency text DEFAULT 'daily',
        target_per_week integer DEFAULT 7, reminder_time text, is_paused boolean DEFAULT false,
        category text DEFAULT 'personal', created_at timestamp DEFAULT now()
      );
      CREATE TABLE notification_preferences (
        user_id integer PRIMARY KEY, push_enabled boolean, quiet_hours_start text, quiet_hours_end text
      );
      INSERT INTO notification_preferences VALUES (1, false, null, null);
      CREATE TABLE push_subscriptions (id serial PRIMARY KEY, user_id integer NOT NULL);
    `);
    for (const file of ['001_assistant_turns.sql', '002_memory_and_habit_reminders.sql']) {
      const migration = await readFile(new URL(`../../drizzle/manual/${file}`, import.meta.url), 'utf8');
      await pg.exec(migration);
      await pg.exec(migration);
    }
    const database = drizzle(pg, { schema });
    const propose = (type: NonNullable<AssistantReply['proposedAction']>['type'], payload: Record<string, unknown>) =>
      addAssistantTurn(1, 'درخواست من', 'assistant', database, async () => ({
        provider: 'test', reply: 'پیشنهاد', widgets: [], proposedAction: { type, summary: 'پیش‌نمایش', payload },
      }));
    const confirm = (id: number) => decideAssistantAction(1, id, 'applied', database);
    const memoryTurn = await propose('remember_fact', { topic: 'دانشگاه', content: 'عصرها درس می‌خوانم' });
    assert.deepEqual(await listMemories(1, database), []);
    assert.equal((await confirm(memoryTurn.id)).status, 'ok');
    assert.equal((await confirm(memoryTurn.id)).status, 'ok');
    const [memory] = await listMemories(1, database);
    assert.equal(memory.sourceTurnId, memoryTurn.id);
    assert.equal((await listMemories(1, database)).length, 1);
    assert.deepEqual(await listMemories(2, database), []);
    assert.equal(await editMemory(2, memory.id, { topic: 'بیگانه', content: 'تغییر' }, database), undefined);
    assert.equal(await deleteMemory(2, memory.id, database), false);
    await editMemory(1, memory.id, { topic: 'دانشگاه', content: 'صبح‌ها درس می‌خوانم' }, database);
    assert.deepEqual(relevantMemories('برنامه دانشگاه', await listMemories(1, database)), [
      { topic: 'دانشگاه', content: 'صبح‌ها درس می‌خوانم' },
    ]);
    assert.deepEqual(relevantMemories('وضعیت مغازه', await listMemories(1, database)), []);
    assert.equal(await deleteMemory(1, memory.id, database), true);
    assert.deepEqual(await listMemories(1, database), []);

    const fixed = await propose('create_habit', { title: 'مسواک شب', frequency: 'daily', trigger: 'fixed', reminderTime: '23:00' });
    const wake = await propose('create_habit', { title: 'مسواک صبح', frequency: 'daily', trigger: 'wake' });
    const cancelled = await propose('create_habit', { title: 'لغوشده', frequency: 'daily', trigger: 'wake' });
    await decideAssistantAction(1, cancelled.id, 'dismissed', database);
    assert.equal((await confirm(cancelled.id)).status, 'stale');
    assert.deepEqual((await pg.query('SELECT id FROM habits')).rows, []);
    await Promise.all([confirm(fixed.id), confirm(fixed.id)]);
    await confirm(wake.id);
    assert.deepEqual((await pg.query('SELECT trigger FROM habit_reminder_plans ORDER BY habit_id')).rows,
      [{ trigger: 'fixed' }, { trigger: 'wake' }]);
    await pg.exec("UPDATE habit_reminder_plans SET created_at = '2026-01-10T12:00Z'");

    const sent: string[] = [];
    const process = (timestamp: string, userId = 1) => processDueHabitReminders(userId, {
      database, now: new Date(timestamp), deliver: async (to, payload) => {
        assert.equal(to, 1);
        sent.push(payload.body);
        return { sent: 1 };
      },
    });
    await process('2026-01-10T19:35:00Z');
    assert.deepEqual(sent, []);
    await pg.exec('UPDATE notification_preferences SET push_enabled = true WHERE user_id = 1');
    await process('2026-01-10T19:35:00Z');
    assert.deepEqual(sent, []);
    await pg.exec('INSERT INTO push_subscriptions (user_id) VALUES (1)');
    await process('2026-01-10T19:25:00Z');
    assert.deepEqual(sent, []);
    await pg.exec("UPDATE notification_preferences SET quiet_hours_start = '22:30', quiet_hours_end = '23:15'");
    await process('2026-01-10T19:35:00Z');
    assert.deepEqual(sent, []);
    await Promise.all([process('2026-01-10T19:50:00Z'), process('2026-01-10T19:50:00Z')]);
    assert.deepEqual(sent, ['مسواک شب']);
    await process('2026-01-11T03:40:00Z');
    assert.deepEqual(sent, ['مسواک شب']);
    assert.equal(await recordWake(2, database, new Date('2026-01-11T03:45:00Z')), '2026-01-11');
    await process('2026-01-11T03:46:00Z');
    assert.deepEqual(sent, ['مسواک شب']);
    await recordWake(1, database, new Date('2026-01-11T03:50:00Z'));
    await recordWake(1, database, new Date('2026-01-11T03:55:00Z'));
    await process('2026-01-11T03:56:00Z', 2);
    await process('2026-01-11T03:56:00Z');
    await process('2026-01-11T04:00:00Z');
    assert.deepEqual(sent, ['مسواک شب', 'مسواک صبح']);
    await pg.exec("UPDATE habits SET is_paused = true WHERE title = 'مسواک شب'");
    await process('2026-01-11T19:50:00Z');
    assert.deepEqual(sent, ['مسواک شب', 'مسواک صبح']);
  } finally {
    await pg.close();
  }
});
