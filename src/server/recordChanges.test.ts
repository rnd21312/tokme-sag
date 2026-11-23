import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import * as schema from '../db/schema.ts';
import { prepareRecordChange } from './recordChanges.ts';
import { addAssistantTurn, decideAssistantAction } from './assistantTurns.ts';
import type { ProposedAssistantAction } from '../utils/lifeLogic.ts';

test('record proposals are scoped, resolve duplicate names, and refuse stale edits', async () => {
  const pg = await PGlite.create();
  try {
    await pg.exec((await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema))).join('\n'));
    const db = drizzle(pg, { schema });
    await db.insert(schema.users).values([
      { id: 1, uid: 'one', email: 'one@example.test' }, { id: 2, uid: 'two', email: 'two@example.test' },
    ]);
    const [first, duplicate, foreign] = await db.insert(schema.tasks).values([
      { userId: 1, title: 'ارسال فایل' }, { userId: 1, title: 'ارسال فایل' }, { userId: 2, title: 'ارسال فایل' },
    ]).returning();
    const prepare = (userId: number, input: object, message: string, activePage?: string) =>
      prepareRecordChange(userId, { hasProposedAction: true, ...input }, message, activePage, db);
    const bind = (action: ProposedAssistantAction) => addAssistantTurn(1, 'پیشنهاد آزمایشی', undefined, db,
      async () => ({ provider: 'test', reply: 'بررسی', widgets: [], proposedAction: action }));
    const ask = { actionType: 'edit_record', recordKind: 'task', recordName: 'ارسال فايل',
      recordChanges: [{ field: 'title', textValue: 'ارسال گزارش' }] };
    const several = await prepare(1, ask, 'عنوان ارسال فایل را تغییر بده');
    assert.equal(several.action, null);
    assert.match(several.clarification!, /چند مورد/u);
    assert.ok(!several.clarification!.includes('شمارهٔ ' + foreign.id + ':'));
    assert.equal((await prepare(1, { ...ask, recordId: foreign.id }, 'ویرایش شمارهٔ ' + foreign.id)).action, null);
    assert.equal((await prepare(1, { actionType: 'delete_record', recordKind: 'task', recordName: 'ارسال فایل' }, 'چه کارهایی دارم؟')).action, null);
    const specific = await prepare(1, ask, 'عنوان وظیفه شمارهٔ ' + first.id + ' را به ارسال گزارش تغییر بده');
    assert.ok(specific.action);
    assert.match(specific.action.summary, /ارسال فایل ← ارسال گزارش/u);
    const edit = await bind(specific.action);
    await db.update(schema.tasks).set({ description: 'از دستگاه دیگر عوض شد' }).where(eq(schema.tasks.id, first.id));
    assert.equal((await decideAssistantAction(1, edit.id, 'applied', db)).status, 'stale');
    const fresh = (await prepare(1, ask, 'ویرایش شناسه ' + first.id)).action!;
    const newTurn = await bind(fresh);
    assert.equal((await decideAssistantAction(2, newTurn.id, 'applied', db)).status, 'missing');
    assert.equal((await decideAssistantAction(1, newTurn.id, 'applied', db)).status, 'ok');
    assert.equal((await db.select().from(schema.tasks).where(eq(schema.tasks.id, first.id)))[0].title, 'ارسال گزارش');
    const deletion = (await prepare(1, { actionType: 'delete_record', recordKind: 'task', recordName: 'ارسال فایل' },
      'وظیفه ارسال فایل را حذف کن')).action!;
    assert.equal(deletion.payload.id, duplicate.id);
    const deleteTurn = await bind(deletion);
    assert.equal((await decideAssistantAction(1, deleteTurn.id, 'applied', db)).status, 'ok');
    assert.deepEqual((await db.select().from(schema.tasks)).map(({ id }) => id).sort(), [first.id, foreign.id].sort());

    const [page] = await db.insert(schema.customPages).values({ userId: 1, definition: { title: 'انبار', kind: 'records', fields: [
      { key: 'item', label: 'کالا', type: 'text', required: true },
      { key: 'stock', label: 'موجودی', type: 'number', required: true },
    ] } }).returning();
    const [item] = await db.insert(schema.customRecords).values({ pageId: page.id, values: { item: 'دفتر', stock: 2 } }).returning();
    const stockChange = { actionType: 'edit_record', recordKind: 'workspace_row', recordName: 'دفتر', recordPage: 'انبار',
      recordChanges: [{ field: 'موجودی', numberValue: 4 }] };
    assert.equal((await prepare(2, stockChange, 'موجودی دفتر را ۴ کن')).action, null);
    const stock = await bind((await prepare(1, stockChange, 'موجودی دفتر را ۴ کن')).action!);
    const outcome = await decideAssistantAction(1, stock.id, 'applied', db);
    assert.equal(outcome.status, 'ok');
    assert.equal(outcome.status === 'ok' && outcome.turn.workspacePageId, page.id);
    assert.deepEqual((await db.select().from(schema.customRecords).where(eq(schema.customRecords.id, item.id)))[0].values,
      { item: 'دفتر', stock: 4 });
    const budget = await db.insert(schema.budgets).values({ userId: 1, category: 'خوراک', monthJalali: '1405-09', limitToman: 100_000 }).returning();
    const changeBudget = { actionType: 'edit_record', recordKind: 'budget', recordName: 'خوراک',
      recordChanges: [{ field: 'limitToman', numberValue: 150_000 }] };
    const change = await bind((await prepare(1, changeBudget, 'بودجه خوراک را ۱۵۰ هزار کن')).action!);
    assert.equal((await decideAssistantAction(1, change.id, 'applied', db)).status, 'ok');
    assert.equal((await db.select().from(schema.budgets).where(eq(schema.budgets.id, budget[0].id)))[0].limitToman, 150_000);
  } finally { await pg.close(); }
});
