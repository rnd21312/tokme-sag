import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import * as schema from '../db/schema.ts';
import { getTehranTodayGregorian } from '../utils/jalali.ts';
import { runSmartAssistant } from './assistant.ts';
import { addAssistantTurn, decideAssistantAction } from './assistantTurns.ts';
import { deleteChatHistory } from './chatHistory.ts';
import { applyLegacyImport, readLegacyImport } from './financeImport.ts';
import { calculateFinance, changeFinanceSettings, financeRange, getFinanceSettings } from './financeOverview.ts';
import { listWorkspaces } from './workspaces.ts';

test('range totals and the current balance use different boundaries', () => {
  const today = '2026-11-24';
  const row = (id: number, dateGregorian: string, txType: string, amountToman: number, isUnnecessary = false) =>
    ({ id, dateGregorian, txType, amountToman, isUnnecessary, category: 'نمونه' });
  const rows = [
    row(1, '2026-10-28', 'income', 6_000),
    row(2, '2026-11-23', 'expense', 100),
    row(3, '2026-11-23', 'income', 500),
    row(4, today, 'expense', 200, true),
    row(5, today, 'receivable', 900),
    row(6, '2026-11-25', 'expense', 1_000),
  ];
  const period = financeRange(today)!;
  assert.deepEqual(period, { from: '2026-11-22', to: today });
  assert.equal(financeRange(today, today, '2026-11-25'), null);
  const settings = { enabled: true as const, opening: { amount: 2_000, date: '2026-11-23', throughId: 2 } };
  const result = calculateFinance(rows, period, today, settings);
  assert.equal(result.summary.balance, 2_300);
  assert.equal(result.summary.totalIncome, 500);
  assert.equal(result.summary.totalExpense, 300);
  assert.equal(result.summary.totalReceivable, 900);
  assert.deepEqual(result.avoidable, [{ category: 'نمونه', income: 500, expense: 300, avoidable: 200 }]);
  assert.equal(calculateFinance(rows, { from: today, to: today }, today, settings).summary.balance, 2_300);
  assert.equal(calculateFinance([], period, today, null).summary.balance, null);
});

test('finance chat connects an owned table, imports with confirmation, and survives chat deletion', async () => {
  const pg = await PGlite.create();
  try {
    await pg.exec((await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema))).join('\n'));
    await pg.exec("insert into users (id, uid, email) values (1, 'owner', 'owner@example.test'), (2, 'other', 'other@example.test')");
    const database = drizzle(pg, { schema });
    const [page] = await database.insert(schema.customPages).values({
      userId: 1,
      definition: { title: 'درآمد و هزینه', formTitle: 'ثبت تراکنش', kind: 'records', fields: [
        { key: 'type', label: 'نوع', type: 'select', choices: ['درآمد', 'هزینه'], required: true },
        { key: 'amount', label: 'مبلغ', type: 'money', required: true },
        { key: 'date', label: 'تاریخ', type: 'date', required: true },
        { key: 'necessary', label: 'ضروری؟', type: 'text', required: false },
      ] },
    }).returning();
    const today = getTehranTodayGregorian();
    const [legacyExpense] = await database.insert(schema.customRecords).values([
      { pageId: page.id, values: { type: 'هزینه', amount: 8_000, date: today, necessary: 'خیر' } },
      { pageId: page.id, values: { type: 'درآمد', amount: 12_000, date: today } },
      { pageId: page.id, values: { type: 'نامشخص' } },
    ]).returning();
    await database.insert(schema.transactions).values({
      userId: 1, txType: 'income', category: 'سایر', amountToman: 12_000, dateGregorian: today,
    });
    const assistant = (message: string) => runSmartAssistant({ userId: 1, message, history: [] }, {
      model: async () => assert.fail('Finance setup should use the native finance page'),
      readFinanceSettings: (id) => getFinanceSettings(id, database),
      listFinancePages: (id) => listWorkspaces(id, database),
    });
    for (const prompt of ['مدیریت مالی نیاز دارم', 'یه صفحه میخوام که بگم چقدر در میارم',
      'صفحه درآمد و هزینه باید مقدار موجودی الانم هم توش باشه',
      'موجودی هم باید آپدیت بشه و همیشه نشون داده بشه و آمار هزینه و درآمد داشته باشم']) {
      const reply = await assistant(prompt);
      assert.equal(reply.proposedAction?.type, 'configure_finance');
      assert.equal(reply.proposedAction?.payload.workspacePageId, page.id);
    }
    const turn = await addAssistantTurn(1, 'مدیریت مالی نیاز دارم', undefined, database, ({ message }) => assistant(message));
    assert.equal((await decideAssistantAction(1, turn.id, 'applied', database)).status, 'ok');
    await database.transaction(async (tx) => {
      assert.equal(await changeFinanceSettings(tx, 2, { workspacePageId: page.id }), null);
      await changeFinanceSettings(tx, 1, { openingAmount: 50_000, targetTitle: 'خرید لپ‌تاپ', targetAmount: 100_000 });
    });
    assert.equal(await readLegacyImport(2, database), null);
    const firstPreview = (await readLegacyImport(1, database))!;
    assert.equal(firstPreview.count, 1);
    assert.equal(firstPreview.invalid, 1);
    assert.equal(firstPreview.duplicates, 1);
    await database.update(schema.customRecords).set({
      values: { ...legacyExpense.values, amount: 9_000 },
    }).where(eq(schema.customRecords.id, legacyExpense.id));
    assert.equal(await applyLegacyImport(1, firstPreview.revision!, database), null);
    const confirmed = (await readLegacyImport(1, database))!;
    assert.equal(await applyLegacyImport(1, confirmed.revision!, database), 1);
    assert.equal(await applyLegacyImport(1, confirmed.revision!, database), null);
    await deleteChatHistory(1, undefined, database);
    const settings = await getFinanceSettings(1, database);
    assert.equal(settings?.savingTarget?.amount, 100_000);
    const rows = await database.select().from(schema.transactions);
    const report = calculateFinance(rows, financeRange(today)!, today, settings);
    assert.equal(report.summary.balance, 50_000);
    assert.equal(report.summary.totalIncome, 12_000);
    assert.equal(report.summary.totalExpense, 9_000);
    assert.equal(report.summary.unnecessaryExpense, 9_000);
    assert.equal((await database.select().from(schema.customRecords)).length, 3);
  } finally { await pg.close(); }
});
