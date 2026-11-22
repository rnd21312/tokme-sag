import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { db } from '../db/index.ts';
import { customPages, customRecords, receivablePayments } from '../db/schema.ts';
import type * as schema from '../db/schema.ts';
import type { WorkspaceDefinition, WorkspacePage, WorkspaceRecord, WorkspaceValues } from '../types/workspace.ts';
import { getTehranTodayGregorian } from '../utils/jalali.ts';
import { positiveToman, safePageRevision, workspaceDefinition, workspaceTitle, workspaceValues } from '../utils/workspaceValidation.ts';

type WorkspaceDatabase = Pick<PgDatabase<PgQueryResultHKT, typeof schema>, 'select' | 'insert' | 'update' | 'transaction'>;
type WorkspaceWriter = Pick<WorkspaceDatabase, 'select' | 'insert' | 'update'>;

function toPage({ id, version, definition }: typeof customPages.$inferSelect): WorkspacePage {
  return { ...definition, id, version };
}

function toRecord(row: { id: number; values: WorkspaceValues; paid: number }, kind: WorkspaceDefinition['kind'], today: string): WorkspaceRecord {
  const total = kind === 'receivables' && typeof row.values.amount === 'number' ? row.values.amount : null;
  const remaining = total === null ? null : total - row.paid;
  return {
    ...row,
    remaining,
    status: remaining === null ? null : remaining === 0 ? 'paid' : row.paid > 0 ? 'partial' : 'open',
    overdue: remaining !== null && remaining > 0 && typeof row.values.due_date === 'string' && row.values.due_date < today,
  };
}

const paidAmount = sql<number>`coalesce((select sum(${receivablePayments.amountToman})
  from ${receivablePayments}
  where ${receivablePayments.recordId} = ${sql.identifier('custom_records')}.${sql.identifier('id')}), 0)`.mapWith(Number);

export async function listWorkspaces(userId: number, database: Pick<WorkspaceDatabase, 'select'> = db, limit?: number) {
  const query = database.select().from(customPages).where(eq(customPages.userId, userId)).orderBy(desc(customPages.id));
  return (await (limit ? query.limit(limit) : query)).map(toPage);
}

export async function getWorkspace(userId: number, pageId: number, database: Pick<WorkspaceDatabase, 'select'> = db, recordLimit?: number) {
  const [row] = await database.select().from(customPages)
    .where(and(eq(customPages.id, pageId), eq(customPages.userId, userId)));
  if (!row) return null;
  const today = getTehranTodayGregorian();
  const query = database.select({ id: customRecords.id, values: customRecords.values, paid: paidAmount })
    .from(customRecords).where(eq(customRecords.pageId, pageId)).orderBy(desc(customRecords.id));
  const records = (await (recordLimit ? query.limit(recordLimit) : query)).map((record) => toRecord(record, row.definition.kind, today));
  return { page: toPage(row), records, today };
}

export async function createWorkspace(tx: WorkspaceWriter, userId: number, input: unknown) {
  const definition = workspaceDefinition(input);
  if (!definition) return null;
  const [page] = await tx.insert(customPages).values({ userId, definition }).returning();
  return toPage(page);
}

export async function reviseWorkspace(tx: WorkspaceWriter, userId: number, pageId: number, version: number, input: unknown) {
  const filter = and(eq(customPages.id, pageId), eq(customPages.userId, userId));
  const [current] = await tx.select().from(customPages).where(filter).for('update');
  if (!current) return { status: 'missing' } as const;
  if (version !== current.version) return { status: 'conflict' } as const;
  const definition = typeof input === 'string'
    ? workspaceDefinition({ ...current.definition, title: workspaceTitle(input) })
    : workspaceDefinition(input);
  if (!definition || !safePageRevision(current.definition, definition)) return { status: 'invalid' } as const;
  const [page] = await tx.update(customPages).set({ definition, version: version + 1 }).where(filter).returning();
  return { status: 'ok', page: toPage(page) } as const;
}

export async function renameWorkspace(userId: number, pageId: number, version: number, title: string, database: WorkspaceDatabase = db) {
  return database.transaction((tx) => reviseWorkspace(tx, userId, pageId, version, title));
}

export async function addWorkspaceRecord(userId: number, pageId: number, input: unknown, database: WorkspaceDatabase = db) {
  return database.transaction(async (tx) => {
    const [page] = await tx.select().from(customPages)
      .where(and(eq(customPages.id, pageId), eq(customPages.userId, userId))).for('update');
    if (!page) return { status: 'missing' } as const;
    const values = workspaceValues(page.definition, input);
    if (!values) return { status: 'invalid' } as const;
    const [record] = await tx.insert(customRecords).values({ pageId, values }).returning();
    return { status: 'ok', record: toRecord({ ...record, paid: 0 }, page.definition.kind, getTehranTodayGregorian()) } as const;
  });
}

export async function applyReceivablePayment(tx: WorkspaceWriter, userId: number, pageId: number, recordId: number, payment: {
  amount: number; requestKey: string; expectedRemaining: number;
}) {
  const [page] = await tx.select({ definition: customPages.definition }).from(customPages)
    .where(and(eq(customPages.id, pageId), eq(customPages.userId, userId)));
  if (!page || page.definition.kind !== 'receivables') return { status: 'missing' } as const;
  const [record] = await tx.select().from(customRecords)
    .where(and(eq(customRecords.id, recordId), eq(customRecords.pageId, pageId))).for('update');
  if (!record) return { status: 'missing' } as const;
  if (!positiveToman(payment.amount) || !positiveToman(record.values.amount)) return { status: 'invalid' } as const;
  const [repeat] = await tx.select({ amount: receivablePayments.amountToman }).from(receivablePayments)
    .where(and(eq(receivablePayments.recordId, recordId), eq(receivablePayments.requestKey, payment.requestKey)));
  const [total] = await tx.select({
    paid: sql<number>`coalesce(sum(${receivablePayments.amountToman}), 0)`.mapWith(Number),
  }).from(receivablePayments).where(eq(receivablePayments.recordId, recordId));
  const remaining = record.values.amount - total.paid;
  if (repeat) return repeat.amount === payment.amount ? { status: 'ok', remaining } as const : { status: 'conflict' } as const;
  if (remaining !== payment.expectedRemaining || payment.amount > remaining) return { status: 'conflict' } as const;
  await tx.insert(receivablePayments).values({ recordId, amountToman: payment.amount, requestKey: payment.requestKey });
  return { status: 'ok', remaining: remaining - payment.amount } as const;
}

export function addReceivablePayment(
  userId: number, pageId: number, recordId: number, payment: Parameters<typeof applyReceivablePayment>[4], database: WorkspaceDatabase = db,
) {
  return database.transaction((tx) => applyReceivablePayment(tx, userId, pageId, recordId, payment));
}

export async function receivableTotals(userId: number, database: Pick<WorkspaceDatabase, 'select'> = db) {
  const rows = await database.select({
    pageId: customPages.id, definition: customPages.definition,
    total: sql<number>`coalesce(sum((${customRecords.values}->>'amount')::int), 0)`.mapWith(Number),
    paid: sql<number>`coalesce(sum(${paidAmount}), 0)`.mapWith(Number),
  }).from(customPages).leftJoin(customRecords, eq(customRecords.pageId, customPages.id))
    .where(and(eq(customPages.userId, userId), sql`${customPages.definition}->>'kind' = 'receivables'`))
    .groupBy(customPages.id).orderBy(asc(customPages.id));
  return rows.map(({ pageId, definition, total, paid }) => ({ pageId, title: definition.title, paid, remaining: total - paid }));
}
