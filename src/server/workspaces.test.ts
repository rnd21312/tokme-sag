import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { enteredToman, WorkspaceRecordForm, WorkspaceRecordTable } from '../components/WorkspaceFields.tsx';
import * as schema from '../db/schema.ts';
import { workspaceIdFromLocation, pageFromLocation, workspacePath } from '../utils/appRoutes.ts';
import { workspaceDefinition, workspaceValues } from '../utils/workspaceValidation.ts';
import { runSmartAssistant } from './assistant.ts';
import { addAssistantTurn, decideAssistantAction, listAssistantTurns } from './assistantTurns.ts';
import { addReceivablePayment, addWorkspaceRecord, getWorkspace, listWorkspaces, receivableTotals, renameWorkspace } from './workspaces.ts';

test('workspace definitions reject unknown field types, relationships, and invalid record values', () => {
  const field = { key: 'code', label: 'کد', required: true };
  assert.equal(workspaceDefinition({ title: 'انبار', kind: 'records', fields: [{ ...field, type: 'relation' }] }), null);
  assert.equal(workspaceDefinition({ title: 'انبار', kind: 'records', fields: [{ ...field, key: 'constructor', type: 'text' }] }), null);
  const definition = workspaceDefinition({ title: 'دفتر طلب', kind: 'receivables', fields: [] })!;
  assert.deepEqual(definition.fields.map(({ key }) => key), ['customer', 'amount', 'due_date']);
  assert.equal(workspaceValues(definition, { customer: 'سارا', amount: 50, due_date: '2026-02-30' }), null);
  assert.equal(workspaceValues(definition, { customer: 'سارا', amount: '500', due_date: '2026-02-20' }), null);
  assert.equal(workspaceValues(definition, { customer: 'سارا', amount: 50, due_date: '2026-02-20', pageId: 81 }), null);
  const location = { pathname: workspacePath(13), search: '' };
  assert.equal(pageFromLocation(location), 'workspace');
  assert.equal(workspaceIdFromLocation(location), 13);
  assert.equal(workspaceIdFromLocation({ pathname: '/spaces/0' }), null);
  assert.equal(enteredToman('۱٬۲۰۰'), 1200);
  assert.equal(enteredToman('۲۰٫۵'), null);
  const form = renderToStaticMarkup(createElement(WorkspaceRecordForm, { definition, busy: false, onSave: async () => true }));
  assert.match(form, /نام مشتری/);
  assert.match(form, /inputMode="numeric"/i);
  assert.match(form, /type="date"/);
});

test('confirmed custom pages and payments share the same owned records and financial totals', async () => {
  const pg = await PGlite.create();
  try {
    await pg.exec('CREATE TABLE users (id integer PRIMARY KEY); INSERT INTO users VALUES (1), (2);');
    for (const migration of ['001_assistant_turns.sql', '003_custom_pages.sql']) {
      const sql = await readFile(new URL(`../../drizzle/manual/${migration}`, import.meta.url), 'utf8');
      await pg.exec(sql);
      await pg.exec(sql);
    }
    const database = drizzle(pg, { schema });
    const confirm = (id: number, userId = 1) => decideAssistantAction(userId, id, 'applied', database);
    const preview = await addAssistantTurn(1, 'صفحهٔ طلب مشتری‌ها بساز', 'assistant', database);
    assert.equal(preview.proposedAction?.type, 'create_workspace');
    assert.deepEqual(await listWorkspaces(1, database), []);
    assert.equal((await confirm(preview.id, 2)).status, 'missing');
    const [first, replay] = await Promise.all([confirm(preview.id), confirm(preview.id)]);
    assert.equal(first.status, 'ok');
    assert.deepEqual(replay, first);
    if (first.status !== 'ok' || !first.turn.workspacePageId) assert.fail('No published page ID');
    const id = first.turn.workspacePageId;
    assert.equal((await listAssistantTurns(1, database))[0].workspacePageId, id);
    assert.deepEqual(await listWorkspaces(2, database), []);
    assert.equal(await getWorkspace(2, id, database), null);
    assert.equal((await addWorkspaceRecord(2, id, {}, database)).status, 'missing');

    const page = (await getWorkspace(1, id, database))!.page;
    const revised = { ...page, title: 'طلب‌های فروشگاه', fields: [...page.fields, {
      key: 'invoice', type: 'text', label: 'شماره فاکتور', required: false,
    }] };
    const askWithModel = (message: string, modelResponse: Record<string, unknown>) => addAssistantTurn(
      1, message, `workspace-${id}`, database, (params) => runSmartAssistant(params, {
        readSnapshot: async () => assert.fail('Unrelated personal data was read'),
        readMemory: async () => [],
        readWorkspaces: async (userId) => {
          const detail = await getWorkspace(userId, id, database);
          assert.ok(detail);
          return { pages: [detail.page], paymentTargets: detail.records.map((record) => ({
            pageId: id, recordId: record.id, customer: String(record.values.customer),
            dueDate: String(record.values.due_date), remaining: record.remaining!,
          })) };
        },
        model: async () => ({ model: 'test', text: JSON.stringify({ reply: 'پیش‌نمایش', hasProposedAction: true, ...modelResponse }) }),
      }),
    );
    const edit = await askWithModel('به صفحه شماره فاکتور اضافه کن', {
      actionType: 'revise_workspace', workspacePageId: id, pageDefinition: revised,
    });
    assert.equal(edit.proposedAction?.type, 'revise_workspace');
    assert.equal((await confirm(edit.id)).status, 'ok');
    assert.equal((await renameWorkspace(1, id, page.version, 'قدیمی', database)).status, 'conflict');
    assert.equal((await getWorkspace(1, id, database))?.page.fields.at(-1)?.key, 'invoice');
    assert.equal((await addWorkspaceRecord(1, id, { customer: 'سارا', amount: 1000, due_date: '2020-02-02' }, database)).status, 'ok');
    const [record] = (await getWorkspace(1, id, database))!.records;
    assert.equal(record.overdue, true);
    const proposePayment = (amount: number) => askWithModel(`برای طلب سارا ${amount} تومان پرداخت ثبت کن`, {
      actionType: 'record_receivable_payment', workspaceRecordId: record.id, amountToman: amount,
    });
    const stale = await proposePayment(250);
    const manual = { amount: 300, expectedRemaining: 1000, requestKey: 'manual:1' };
    assert.equal((await addReceivablePayment(2, id, record.id, manual, database)).status, 'missing');
    const other = await addAssistantTurn(1, 'صفحه طلب مشتری‌ها بساز', 'assistant', database);
    const otherDecision = await confirm(other.id);
    assert.equal(otherDecision.status, 'ok');
    if (otherDecision.status !== 'ok') assert.fail();
    assert.equal((await addReceivablePayment(1, otherDecision.turn.workspacePageId!, record.id, manual, database)).status, 'missing');
    assert.deepEqual(await Promise.all([
      addReceivablePayment(1, id, record.id, manual, database), addReceivablePayment(1, id, record.id, manual, database),
    ]), [{ status: 'ok', remaining: 700 }, { status: 'ok', remaining: 700 }]);
    assert.equal((await confirm(stale.id)).status, 'stale');
    assert.equal((await getWorkspace(1, id, database))?.records[0].status, 'partial');
    assert.equal((await proposePayment(701)).proposedAction, null);
    const final = await proposePayment(700);
    assert.equal((await confirm(final.id)).status, 'ok');
    assert.equal((await confirm(final.id)).status, 'ok');
    assert.deepEqual((await pg.query('SELECT amount_toman FROM receivable_payments ORDER BY id')).rows,
      [{ amount_toman: 300 }, { amount_toman: 700 }]);
    const [settled] = (await getWorkspace(1, id, database))!.records;
    assert.deepEqual({ remaining: settled.remaining, overdue: settled.overdue, status: settled.status },
      { remaining: 0, overdue: false, status: 'paid' });
    const table = renderToStaticMarkup(createElement(WorkspaceRecordTable, {
      definition: page, records: [settled], onChoosePayment: () => assert.fail(),
    }));
    assert.match(table, /تسویه‌شده/);
    assert.doesNotMatch(table, /<button/);
    const generic = await askWithModel('یک صفحه برای انبار می‌خوام', {
      actionType: 'create_workspace',
      pageDefinition: { kind: 'records', title: 'انبار', fields: [
        { key: 'amount', type: 'text', label: 'بسته‌بندی', required: true },
        { key: 'condition', type: 'select', label: 'وضعیت', required: true, choices: ['موجود', 'ناموجود'] },
      ] },
    });
    const genericResult = await confirm(generic.id);
    if (genericResult.status !== 'ok' || !genericResult.turn.workspacePageId) assert.fail('No inventory page');
    const inventory = genericResult.turn.workspacePageId;
    assert.equal((await addWorkspaceRecord(1, inventory, { amount: 'یک کارتن', condition: 'موجود' }, database)).status, 'ok');
    assert.equal((await addWorkspaceRecord(1, inventory, { amount: 'یک کارتن', condition: 'لغو' }, database)).status, 'invalid');
    assert.equal((await addReceivablePayment(1, inventory, record.id, manual, database)).status, 'missing');
    assert.deepEqual((await receivableTotals(1, database))[0],
      { pageId: id, title: 'طلب‌های فروشگاه', paid: 1000, remaining: 0 });
    assert.deepEqual(await receivableTotals(2, database), []);
  } finally {
    await pg.close();
  }
});
