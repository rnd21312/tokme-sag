import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import * as schema from '../db/schema.ts';
import { runSmartAssistant } from './assistant.ts';
import { addAssistantTurn, decideAssistantAction } from './assistantTurns.ts';
import { readActiveSchedule } from './weeklyRepair.ts';

test('the Persian shift conversation repairs existing blocks in one guarded approval', async () => {
  const pg = await PGlite.create();
  try {
    await pg.exec((await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema))).join('\n'));
    await pg.exec("insert into users (id, uid, email) values (1, 'owner', 'owner@example.test'), (2, 'other', 'other@example.test')");
    const database = drizzle(pg, { schema });
    const block = (title: string, startTime: string, endTime: string, dayOfWeek = 3) =>
      ({ userId: 1, title, startTime, endTime, dayOfWeek, category: 'personal' });
    const rows = await database.insert(schema.classSchedules).values([
      block('بیداری و صبحانه', '07:00', '08:00'),
      block('حرکت به محل کار', '08:00', '08:40'),
      block('شیفت حضوری', '09:00', '18:00'),
      block('بیداری و صبحانه', '09:00', '10:00'),
      block('توسعه پروژه مشتری', '14:00', '17:00'),
      block('مطالعهٔ فیزیک و معادلات', '18:00', '20:00'),
      block('مطالعهٔ فیزیک و معادلات', '18:00', '20:00'),
      block('کلاس فیزیک', '12:00', '13:00', 4),
      { ...block('توسعه پروژه مشتری', '14:00', '17:00'), userId: 2 },
    ]).returning();
    const ask = (message: string) => addAssistantTurn(1, message, undefined, database, (params) =>
      runSmartAssistant(params, {
        model: async () => assert.fail('Schedule conflict repair should use the current schedule'),
        readActiveSchedule: (id) => readActiveSchedule(id, database),
      }));
    const first = await ask('اختلالات برنامه هفتگیمو درست کن');
    assert.equal(first.proposedAction?.type, 'repair_weekly_plan');
    assert.match(first.proposedAction!.summary, /حذف.*توسعه پروژه مشتری/u);
    const shift = 'یکشنبه سه شنبه ۴ شنبه و پنجشنبه سرکارم ۹ باید سرکار باشم و تا کارم ۱ ساعت راهه صبحانه هم باید بخورم و تا ساعت ۶ عصر به صورت حضوری سرکارم';
    const proposed = await ask(shift);
    assert.equal(proposed.proposedAction?.type, 'repair_weekly_plan');
    assert.match(proposed.reply, /کلاس فیزیک/u);
    assert.match(proposed.proposedAction!.summary, /۰۸:۰۰ تا ۰۹:۰۰/u);
    assert.equal((await readActiveSchedule(1, database)).length, 8);
    assert.equal((await decideAssistantAction(2, proposed.id, 'applied', database)).status, 'missing');
    await database.update(schema.classSchedules).set({ note: 'updated after preview' }).where(eq(schema.classSchedules.id, rows[4].id));
    assert.equal((await decideAssistantAction(1, proposed.id, 'applied', database)).status, 'stale');
    assert.equal((await readActiveSchedule(1, database)).length, 8);

    const retry = await ask('انجام بده');
    assert.equal(retry.proposedAction?.type, 'repair_weekly_plan');
    assert.equal((await decideAssistantAction(1, retry.id, 'applied', database)).status, 'ok');
    assert.equal((await decideAssistantAction(1, retry.id, 'applied', database)).status, 'ok');
    const saved = await readActiveSchedule(1, database);
    assert.deepEqual(saved.filter(({ title }) => title === 'شیفت حضوری').map(({ dayOfWeek }) => dayOfWeek), [3, 1, 5]);
    assert.equal(saved.find(({ id }) => id === rows[1].id)?.endTime, '09:00');
    assert.ok(saved.some(({ id }) => id === rows[5].id), 'a block starting at the end of the shift stays');
    assert.ok(saved.some(({ id }) => id === rows[7].id), 'a conflicting class stays for clarification');
    assert.ok(!saved.some(({ id }) => [rows[3].id, rows[4].id, rows[6].id].includes(id)));
    assert.equal((await readActiveSchedule(2, database)).length, 1);
    const followUp = await ask('همه اشتباه ها رو حذف کن');
    assert.equal(followUp.proposedAction, null);
    assert.match(followUp.reply, /کلاس فیزیک/u);
  } finally { await pg.close(); }
});
