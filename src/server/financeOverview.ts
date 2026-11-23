import { and, desc, eq, isNotNull, lte, sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { db } from '../db/index.ts';
import * as schema from '../db/schema.ts';
import type { FinanceSettings } from '../types/finance.ts';
import { addDaysGregorian, getCurrentJalaliMonthKey, getTehranTodayGregorian, jalaliToGregorianStr } from '../utils/jalali.ts';
import { positiveToman, validGregorianDate, workspaceId } from '../utils/workspaceValidation.ts';
import { receivableTotals } from './workspaces.ts';

type Database = PgDatabase<PgQueryResultHKT, typeof schema>;
const { assistantTurns, transactions, budgets, customPages } = schema;
export const transactionTypes = ['income', 'expense', 'receivable', 'debt', 'saving', 'investment'] as const;

export function validBalance(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && Math.abs(value) <= 1_000_000_000_000;
}

export async function getFinanceSettings(userId: number, database: Pick<Database, 'select'> = db) {
  const [row] = await database.select({ content: assistantTurns.content }).from(assistantTurns)
    .where(and(eq(assistantTurns.userId, userId), eq(assistantTurns.decision, 'applied'),
      isNotNull(sql`${assistantTurns.content}->'financeSettings'`)))
    .orderBy(desc(assistantTurns.id)).limit(1);
  return row?.content.financeSettings ?? null;
}

export async function changeFinanceSettings(tx: Pick<Database, 'select' | 'insert' | 'update'>, userId: number, input: Record<string, unknown>): Promise<FinanceSettings | null> {
  await tx.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, userId)).for('update');
  const current = await getFinanceSettings(userId, tx);
  const next: FinanceSettings = { ...current, enabled: true };
  if (Object.hasOwn(input, 'workspacePageId')) {
    const pageId = workspaceId(input.workspacePageId);
    if (!pageId) return null;
    const [page] = await tx.select({ id: customPages.id }).from(customPages)
      .where(and(eq(customPages.id, pageId), eq(customPages.userId, userId)));
    if (!page) return null;
    next.workspacePageId = page.id;
    if (current?.workspacePageId !== page.id) delete next.legacyImportedIds;
  }
  if (Array.isArray(input.importedIds)) {
    next.legacyImportedIds = [...new Set([...(current?.legacyImportedIds ?? []), ...input.importedIds.filter((id) => workspaceId(id))])];
  }
  if (next.opening && Array.isArray(input.excludedIds)) {
    next.opening = { ...next.opening, excludedIds: [...new Set([...(next.opening.excludedIds ?? []),
      ...input.excludedIds.filter((id) => workspaceId(id))])] };
  }
  if (Object.hasOwn(input, 'openingAmount')) {
    if (!validBalance(input.openingAmount)) return null;
    const date = getTehranTodayGregorian();
    const [existing] = await tx.select({ id: transactions.id }).from(transactions)
      .where(and(eq(transactions.userId, userId), eq(transactions.dateGregorian, date)))
      .orderBy(desc(transactions.id)).limit(1);
    next.opening = { amount: input.openingAmount, date, throughId: existing?.id ?? 0 };
  }
  if (Object.hasOwn(input, 'targetAmount')) {
    if (!positiveToman(input.targetAmount) || typeof input.targetTitle !== 'string' ||
      !input.targetTitle.trim() || input.targetTitle.length > 120) return null;
    next.savingTarget = { title: input.targetTitle.trim(), amount: input.targetAmount };
  }
  const [record] = await tx.select({ id: assistantTurns.id }).from(assistantTurns)
    .where(and(eq(assistantTurns.userId, userId), isNotNull(sql`${assistantTurns.content}->'financeSettings'`))).limit(1);
  const content = { reply: '', widgets: [], reschedule: null, chatHidden: true as const, financeSettings: next };
  if (record) await tx.update(assistantTurns).set({ content }).where(eq(assistantTurns.id, record.id));
  else await tx.insert(assistantTurns).values({ userId, message: '', decision: 'applied', content });
  return next;
}

export function financeRange(today: string, from?: unknown, to?: unknown) {
  if (from !== undefined || to !== undefined) {
    return validGregorianDate(from) && validGregorianDate(to) && from <= to && to <= today &&
      addDaysGregorian(from, 366) >= to ? { from, to } : null;
  }
  const [year, month] = getCurrentJalaliMonthKey(today).split('-').map(Number);
  return { from: jalaliToGregorianStr(year, month, 1), to: today };
}

type LedgerRow = Pick<typeof transactions.$inferSelect, 'id' | 'txType' | 'amountToman' | 'category' | 'dateGregorian' | 'isUnnecessary'>;
type Range = { from: string; to: string };

export function calculateFinance(rows: LedgerRow[], range: Range, today: string, settings: FinanceSettings | null) {
  const inRange = rows.filter(({ dateGregorian }) => dateGregorian >= range.from && dateGregorian <= range.to);
  const sum = (type: string) => inRange.filter(({ txType }) => txType === type).reduce((total, row) => total + row.amountToman, 0);
  const categories = new Map<string, { income: number; expense: number; avoidable: number }>();
  const series = new Map<string, { income: number; expense: number }>();
  for (const row of inRange) {
    if (row.txType !== 'income' && row.txType !== 'expense') continue;
    const group = categories.get(row.category) ?? { income: 0, expense: 0, avoidable: 0 };
    group[row.txType] += row.amountToman;
    if (row.txType === 'expense' && row.isUnnecessary) group.avoidable += row.amountToman;
    categories.set(row.category, group);
    const day = range.to > addDaysGregorian(range.from, 45) ? getCurrentJalaliMonthKey(row.dateGregorian) : row.dateGregorian;
    const bucket = series.get(day) ?? { income: 0, expense: 0 };
    bucket[row.txType] += row.amountToman;
    series.set(day, bucket);
  }
  const opening = settings?.opening;
  const excluded = new Set(opening?.excludedIds ?? []);
  const balance = opening ? rows.reduce((total, row) => {
    const after = row.dateGregorian > opening.date || (row.dateGregorian === opening.date && row.id > opening.throughId);
    if (!after || row.dateGregorian > today || excluded.has(row.id)) return total;
    return total + (row.txType === 'income' ? row.amountToman : row.txType === 'expense' ? -row.amountToman : 0);
  }, opening.amount) : null;
  const income = sum('income');
  const expense = sum('expense');
  const groups = [...categories].map(([category, values]) => ({ category, ...values }))
    .sort((a, b) => b.expense - a.expense || b.income - a.income);
  const avoidable = groups.filter((group) => group.avoidable > 0).sort((a, b) => b.avoidable - a.avoidable);
  return {
    summary: { balance, totalIncome: income, totalExpense: expense, netFlow: income - expense,
      unnecessaryExpense: avoidable.reduce((total, group) => total + group.avoidable, 0),
      totalReceivable: sum('receivable'), totalDebt: sum('debt'), totalSaving: sum('saving'), totalInvestment: sum('investment') },
    categoryBreakdown: Object.fromEntries(groups.filter((item) => item.expense > 0).map(({ category, expense }) => [category, expense])),
    series: [...series].map(([period, totals]) => ({ period, ...totals })).sort((a, b) => a.period.localeCompare(b.period)),
    avoidable,
  };
}

export async function readFinanceOverview(userId: number, range: Range, today: string) {
  const monthJalali = getCurrentJalaliMonthKey(today);
  const [rows, budgetRows, workspaceReceivables, settings] = await Promise.all([
    db.select().from(transactions).where(and(eq(transactions.userId, userId), lte(transactions.dateGregorian, today)))
      .orderBy(desc(transactions.dateGregorian), desc(transactions.id)),
    db.select().from(budgets).where(and(eq(budgets.userId, userId), eq(budgets.monthJalali, monthJalali))),
    receivableTotals(userId),
    getFinanceSettings(userId),
  ]);
  const inRange = rows.filter(({ dateGregorian }) => dateGregorian >= range.from && dateGregorian <= range.to);
  const totals = calculateFinance(rows, range, today, settings);
  const baselineRange = financeRange(today)!;
  const monthExpenses = range.from === baselineRange.from && range.to === baselineRange.to
    ? totals.categoryBreakdown : calculateFinance(rows, baselineRange, today, null).categoryBreakdown;
  const overBudget = budgetRows.flatMap(({ category, limitToman }) => {
    const actual = Object.hasOwn(monthExpenses, category) ? monthExpenses[category] : 0;
    return actual > limitToman ? [{ category, excess: actual - limitToman }] : [];
  });
  const linkedId = settings?.workspacePageId;
  const [linked] = linkedId ? await db.select({ id: customPages.id, definition: customPages.definition }).from(customPages)
    .where(and(eq(customPages.userId, userId), eq(customPages.id, linkedId))) : [];
  return { monthJalali, range, hasData: inRange.length > 0, settings, ...totals, overBudget, workspaceReceivables,
    legacyWorkspace: linked ? { id: linked.id, title: linked.definition.title } : null,
    transactions: inRange, budgets: budgetRows };
}
