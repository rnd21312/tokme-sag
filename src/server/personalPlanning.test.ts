import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import * as schema from '../db/schema.ts';
import { runSmartAssistant } from './assistant.ts';
import { addAssistantTurn, decideAssistantAction, listAssistantTurns } from './assistantTurns.ts';
import { extractKnownSetup } from './setupAssistant.ts';
import { preparePersonalEntry } from './personalActions.ts';
import { PERSIAN_WEEKDAYS } from '../utils/jalali.ts';
import type { ProposedAssistantAction } from '../utils/lifeLogic.ts';
import { deleteChatHistory, expireChatHistory, getChatRetention, setChatRetention } from './chatHistory.ts';

test('an imported 49-block week persists at once and keeps uncertain classes out of the active schedule', async () => {
  const pg = await PGlite.create();
  try {
    const ddl = await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema));
    await pg.exec(ddl.join('\n'));
    await pg.exec("insert into users (id, uid, email) values (1, 'first', 'first@example.test'), (2, 'second', 'second@example.test')");
    const database = drizzle(pg, { schema });
    const week = PERSIAN_WEEKDAYS.map((day, index) => [
      '## ' + day,
      '- 08:00 تا 09:00 | بیداری و صبحانه',
      '- 09:00 تا 10:00 | درس' + (index < 2 ? ' (نیازمند تأیید)' : ''),
      '- 10:00 تا 12:00 | مطالعه',
      '- 12:00 تا 13:00 | ناهار',
      '- 13:00 تا 15:00 | کار',
      '- 16:00 تا 18:00 | پروژه',
      '- 20:00 به بعد | استراحت',
    ].join('\n')).join('\n\n') + '\n## عادت‌های پیشنهادی روزانه\n- مرور کارها\n## اهداف هفتگی\n- مرور هفته\n';
    const proposed = await addAssistantTurn(1, week, undefined, database, (input) =>
      runSmartAssistant(input, { model: async () => assert.fail('An explicit week is parsed without the model') }));
    assert.equal(proposed.proposedAction?.type, 'save_weekly_plan');
    assert.deepEqual(await database.select().from(schema.classSchedules), []);
    assert.equal((await decideAssistantAction(2, proposed.id, 'applied', database)).status, 'missing');
    assert.equal((await decideAssistantAction(1, proposed.id, 'applied', database)).status, 'ok');
    assert.equal((await decideAssistantAction(1, proposed.id, 'applied', database)).status, 'ok');
    const saved = await database.select().from(schema.classSchedules);
    assert.equal(saved.length, 47);
    assert.equal(saved.filter(({ startTime, endTime }) => startTime === '20:00' && endTime === null).length, 7);
    const [turn] = await database.select().from(schema.assistantTurns);
    assert.equal(turn.content.weeklyDraft?.blocks.filter(({ tentative }) => tentative).length, 2);
    assert.deepEqual(turn.content.weeklyDraft?.habits, ['مرور کارها']);
    assert.deepEqual(turn.content.weeklyDraft?.goals, ['مرور هفته']);
  } finally { await pg.close(); }
});

test('one confirmed setup stores owned data across sections and rolls back a stale multi-action plan', async () => {
  const pg = await PGlite.create();
  try {
    await pg.exec((await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema))).join('\n'));
    await pg.exec("insert into users (id, uid, email) values (1, 'first', 'first@example.test')");
    const database = drizzle(pg, { schema });
    const today = '2026-11-24';
    const known = extractKnownSetup('مقداردهی اولیه\n- محل زندگی: تهران\n- دانشجو: مهندسی، دانشگاه نمونه، ترم ۳\n- درس‌های ترم: فیزیک ۱، معادلات و زبان\nبخش مالی با درآمد و هزینه صفر، هیچ تراکنشی اختراع نکن.', today);
    assert.equal(known.length, 3);
    const entries = [
      { actionType: 'create_task', taskTitle: 'تمرین' },
      { actionType: 'create_goal', taskTitle: 'پیشرفت', goalTimeframe: 'long' },
      { actionType: 'create_project', taskTitle: 'نمونه فروشگاه' },
      { actionType: 'create_event', taskTitle: 'جلسه', taskDateGregorian: today, taskTime: '13:00' },
      { actionType: 'create_journal', journalContent: 'یادداشت آزمایشی' },
    ].map((raw) => preparePersonalEntry({ ...raw, hasProposedAction: true }, today)!);
    const workspace: ProposedAssistantAction = { type: 'create_workspace', summary: 'موجودی', payload: {
      definition: { title: 'موجودی', formTitle: 'ثبت کالا', kind: 'records', fields: [
        { key: 'stock', label: 'تعداد', type: 'number', required: true },
      ] }, rows: [{ stock: 4 }],
    } };
    const save = (actions: ProposedAssistantAction[]) => addAssistantTurn(1, 'راه‌اندازی', undefined, database,
      async () => ({ reply: 'پیشنهاد', provider: 'test', widgets: [], proposedAction: {
        type: 'apply_plan', summary: 'برنامه', payload: { actions },
      } }));
    const invalid = await save([entries[0], { type: 'add_workspace_records', summary: 'نامعتبر', payload: { pageId: 222 } }]);
    assert.equal((await decideAssistantAction(1, invalid.id, 'applied', database)).status, 'stale');
    assert.equal((await database.select().from(schema.tasks)).length, 0);
    const turn = await save([...known, ...entries, workspace]);
    assert.equal((await listAssistantTurns(1, database)).at(-1)?.proposedAction?.type, 'apply_plan');
    assert.equal((await decideAssistantAction(1, turn.id, 'applied', database)).status, 'ok');
    assert.equal((await decideAssistantAction(1, turn.id, 'applied', database)).status, 'ok');
    assert.deepEqual((await database.select().from(schema.courses)).map(({ name }) => name), ['فیزیک ۱', 'معادلات', 'زبان']);
    assert.equal((await database.select().from(schema.userProfiles))[0].major, 'مهندسی');
    assert.equal((await database.select().from(schema.tasks)).length, 1);
    assert.equal((await database.select().from(schema.goals))[0].timeframe, 'long');
    assert.equal((await database.select().from(schema.projects))[0].status, 'needs_review');
    assert.equal((await database.select().from(schema.journalEntries)).length, 1);
    assert.equal((await database.select().from(schema.calendarEvents)).length, 1);
    assert.deepEqual((await database.select().from(schema.customRecords))[0].values, { stock: 4 });
    assert.deepEqual(await database.select().from(schema.transactions), []);
  } finally { await pg.close(); }
});

test('chat deletion and automatic retention remove text and preserve the applied plan and other accounts', async () => {
  const pg = await PGlite.create();
  try {
    await pg.exec((await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema))).join('\n'));
    await pg.exec("insert into users (id, uid, email) values (1, 'first', 'first@example.test'), (2, 'second', 'second@example.test')");
    const database = drizzle(pg, { schema });
    const [protectedTurn, oldMessage, otherAccount, recentMessage] = await database.insert(schema.assistantTurns).values([
      { userId: 1, message: 'متن برنامهٔ خصوصی', decision: 'applied', createdAt: new Date('2026-10-01'), content: {
        reply: 'پاسخ خصوصی', widgets: [], reschedule: null, homePreferences: { title: 'نمای کار', sections: ['tasks'] },
        personalAction: { type: 'customize_home', summary: 'پیشنهاد خصوصی', payload: { sections: ['tasks'] } },
      } },
      { userId: 1, message: 'متن قدیمی', createdAt: new Date('2026-10-01'), content: { reply: 'جواب', widgets: [], reschedule: null } },
      { userId: 2, message: 'حساب دیگر', createdAt: new Date('2026-10-01'), content: { reply: 'جواب', widgets: [], reschedule: null } },
      { userId: 1, message: 'متن تازه', createdAt: new Date('2026-11-29'), content: { reply: 'جواب', widgets: [], reschedule: null } },
    ]).returning();
    const now = new Date('2026-12-01T12:00:00Z');
    assert.equal(await expireChatHistory(database, now), 0);
    assert.equal(await deleteChatHistory(2, oldMessage.id, database), 0);
    await setChatRetention(1, 7, database);
    assert.equal(await expireChatHistory(database, now), 2);
    assert.equal(await expireChatHistory(database, now), 0);
    const rows = await database.select().from(schema.assistantTurns);
    const savedPlan = rows.find(({ id }) => id === protectedTurn.id);
    assert.equal(savedPlan?.decision, 'applied');
    assert.equal(savedPlan?.message, '');
    assert.equal(savedPlan?.content.reply, '');
    assert.equal(savedPlan?.content.personalAction, undefined);
    assert.equal(savedPlan?.content.homePreferences?.title, 'نمای کار');
    assert.deepEqual((await listAssistantTurns(1, database)).map(({ id }) => id), [recentMessage.id]);
    assert.deepEqual((await listAssistantTurns(2, database)).map(({ id }) => id), [otherAccount.id]);
    let modelHistory: unknown;
    await deleteChatHistory(1, undefined, database);
    await addAssistantTurn(1, 'شروع جدید', undefined, database, async ({ history }) => {
      modelHistory = history;
      return { reply: 'سلام', widgets: [], proposedAction: null, provider: 'test' };
    });
    assert.deepEqual(modelHistory, []);
    assert.equal(await getChatRetention(1, database), 7);
    await setChatRetention(1, null, database);
    assert.equal(await getChatRetention(1, database), null);
  } finally { await pg.close(); }
});
