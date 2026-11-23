import { createHash } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { db } from '../db/index.ts';
import * as schema from '../db/schema.ts';
import type { WorkspaceDefinition, WorkspaceValues } from '../types/workspace.ts';
import { getTehranTodayGregorian } from '../utils/jalali.ts';
import { positiveToman, validGregorianDate } from '../utils/workspaceValidation.ts';
import { changeFinanceSettings, getFinanceSettings } from './financeOverview.ts';

type Database = PgDatabase<PgQueryResultHKT, typeof schema>;
type Reader = Pick<Database, 'select'>;
const normalize = (value: string) => value.replace(/ي/g, 'ی').replace(/ك/g, 'ک').trim().toLowerCase();

function toLedger(definition: WorkspaceDefinition, values: WorkspaceValues, today: string) {
  const find = (matches: RegExp) => definition.fields.find(({ key, label }) => matches.test(normalize(key)) || matches.test(normalize(label)));
  const matches = {
    type: find(/^type$|^tx_type$|نوع|درآمد\s*\/\s*هزینه/u),
    date: find(/^date$|^date_gregorian$|تاریخ/u),
    amount: find(/^amount$|^amount_toman$|مبلغ/u) ?? definition.fields.find(({ type }) => type === 'money'),
    category: find(/^category$|دسته|منبع/u),
    description: find(/^description$|^note$|توضیح|شرح/u),
    necessity: find(/^necessary$|^is_necessary$|ضروری/u),
  };
  const get = (field: keyof typeof matches) => values[matches[field]?.key ?? ''];
  const kind = normalize(String(get('type') ?? ''));
  const txType = ['income','درآمد'].includes(kind) ? 'income' : ['expense','هزینه','خرج'].includes(kind) ? 'expense' : null;
  const amountToman = get('amount');
  const dateGregorian = get('date');
  const category = get('category');
  const description = get('description');
  const isUnnecessary = txType === 'expense' && /^(?:نه|خیر|غیرضروری|غیر ضروری|no|false)$/iu.test(String(get('necessity') ?? ''));
  if (!txType || !positiveToman(amountToman) || !validGregorianDate(dateGregorian) || dateGregorian > today) return null;
  return { txType, amountToman, dateGregorian, category: typeof category === 'string' && category.trim() ? category.trim() : 'سایر',
    description: typeof description === 'string' ? description.trim() || null : null, isUnnecessary };
}

async function preview(reader: Reader, userId: number, pageId: number, imported: number[], lock = false) {
  const pageQuery = reader.select().from(schema.customPages)
    .where(and(eq(schema.customPages.userId, userId), eq(schema.customPages.id, pageId)));
  const [page] = await (lock ? pageQuery.for('update') : pageQuery);
  if (!page) return null;
  const rowsQuery = reader.select().from(schema.customRecords).where(eq(schema.customRecords.pageId, pageId))
    .orderBy(asc(schema.customRecords.id)).limit(501);
  const rows = await (lock ? rowsQuery.for('update') : rowsQuery);
  if (rows.length > 500) return { rows: [], invalid: 0, duplicates: 0, tooMany: true, revision: null };
  const already = new Set(imported);
  const existing = await reader.select().from(schema.transactions).where(eq(schema.transactions.userId, userId));
  const key = (record: Pick<typeof schema.transactions.$inferSelect, 'txType' | 'amountToman' | 'dateGregorian' | 'category' | 'description'>) =>
    JSON.stringify([record.txType, record.amountToman, record.dateGregorian, record.category, record.description]);
  const existingKeys = new Set(existing.map(key));
  const ready = [];
  let invalid = 0;
  let duplicates = 0;
  const today = getTehranTodayGregorian();
  for (const row of rows) {
    if (already.has(row.id)) continue;
    const txn = toLedger(page.definition, row.values, today);
    if (!txn) invalid++;
    else if (existingKeys.has(key(txn))) duplicates++;
    else ready.push({ rowId: row.id, txn });
  }
  const revision = createHash('sha256').update(JSON.stringify([page.id, page.version, ready])).digest('hex');
  return { rows: ready, invalid, duplicates, tooMany: false, revision };
}

export async function readLegacyImport(userId: number, database: Reader = db) {
  const settings = await getFinanceSettings(userId, database);
  if (!settings?.workspacePageId) return null;
  const result = await preview(database, userId, settings.workspacePageId, settings.legacyImportedIds ?? []);
  return result ? { count: result.rows.length, invalid: result.invalid, duplicates: result.duplicates, tooMany: result.tooMany,
    revision: result.revision } : null;
}

export async function applyLegacyImport(userId: number, revision: string, database: Pick<Database, 'transaction'> = db) {
  return database.transaction(async (tx) => {
    await tx.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, userId)).for('update');
    const settings = await getFinanceSettings(userId, tx);
    if (!settings?.workspacePageId) return null;
    const result = await preview(tx, userId, settings.workspacePageId, settings.legacyImportedIds ?? [], true);
    if (!result || result.tooMany || !result.rows.length || result.revision !== revision) return null;
    const inserted = await tx.insert(schema.transactions).values(result.rows.map(({ txn }) => ({ ...txn, userId })))
      .returning({ id: schema.transactions.id, date: schema.transactions.dateGregorian });
    await changeFinanceSettings(tx, userId, { importedIds: result.rows.map(({ rowId }) => rowId),
      excludedIds: inserted.filter(({ date }) => date === settings.opening?.date).map(({ id }) => id) });
    return result.rows.length;
  });
}
