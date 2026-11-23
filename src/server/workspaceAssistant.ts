import type { WorkspaceDefinition, WorkspacePage } from '../types/workspace.ts';
import { formatToman } from '../utils/jalali.ts';
import type { ProposedAssistantAction } from '../utils/lifeLogic.ts';
import { positiveToman, safePageRevision, workspaceDefinition, workspaceId, workspaceValues } from '../utils/workspaceValidation.ts';
import { getWorkspace, listWorkspaces } from './workspaces.ts';

export const workspaceActions = new Set(['create_workspace', 'revise_workspace', 'add_workspace_records', 'record_receivable_payment']);

export function workspaceIntent(message: string, activePage?: string) {
  return /^workspace-\d+$/.test(activePage ?? '') ||
    /(?:صفحه|جدول|فیلد|بانک اطلاعاتی|دیتابیس|دیتا بیس|فضای اختصاصی|دریافتی|طلب|بدهکار|تسویه|پرداخت.*مشتری|مشتری.*پرداخت)/u.test(message);
}

export async function readWorkspaceContext(userId: number, message: string, activePage?: string) {
  const pages = await listWorkspaces(userId, undefined, 12);
  const active = workspaceId(Number(activePage?.match(/^workspace-(\d+)$/)?.[1]));
  if (active && !pages.some(({ id }) => id === active)) {
    const detail = await getWorkspace(userId, active, undefined, 1);
    if (detail) pages.unshift(detail.page);
  }
  const selected = active ? pages.filter(({ id }) => id === active)
    : /(?:طلب|تسویه|پرداخت|دریافتی|بدهکار)/u.test(message) ? pages.filter(({ kind }) => kind === 'receivables').slice(0, 3) : [];
  const paymentTargets = (await Promise.all(selected.map(async ({ id, kind }) => {
    if (kind !== 'receivables') return [];
    const detail = await getWorkspace(userId, id, undefined, 30);
    return detail?.records.filter((row) => row.remaining !== null && row.remaining > 0).map((row) => ({
      pageId: id, recordId: row.id, customer: String(row.values.customer), dueDate: String(row.values.due_date),
      remaining: row.remaining!,
    })) ?? [];
  }))).flat();
  return { pages, paymentTargets };
}

function describePage(definition: WorkspaceDefinition) {
  return `«${definition.title}» با فیلدهای ${definition.fields.map(({ label }) => label).join('، ')}` +
    (definition.kind === 'receivables' ? '، ماندهٔ پرداخت و نمای سررسید' : '');
}

export function sampleWorkspace(message: string): ProposedAssistantAction | null {
  const plain = message.replace(/[ٔ.!؟،]/gu, '').replace(/\u200c/g, ' ').replace(/\s+/g, ' ').trim();
  if (!/^(?:یک )?صفحه(?: ی)? (?:برای )?طلب مشتری ها (?:بساز|ایجاد کن)$/u.test(plain)) return null;
  const definition = workspaceDefinition({ title: 'طلب مشتری‌ها', kind: 'receivables', fields: [] });
  return definition && { type: 'create_workspace', summary: describePage(definition), payload: { definition } };
}

export function workspaceProposal(parsed: Record<string, unknown>, context: Awaited<ReturnType<typeof readWorkspaceContext>>): ProposedAssistantAction | null {
  if (parsed.hasProposedAction !== true) return null;
  if (parsed.actionType === 'create_workspace') {
    const definition = workspaceDefinition(parsed.pageDefinition);
    if (!definition) return null;
    const rows = parsed.workspaceRows == null ? [] : workspaceRows(definition, parsed.workspaceRows);
    return rows && { type: 'create_workspace', summary: describePage(definition) + rowSummary(rows.length), payload: { definition, rows } };
  }
  if (parsed.actionType === 'revise_workspace') {
    const page = context.pages.find(({ id }) => id === workspaceId(parsed.workspacePageId));
    const definition = workspaceDefinition(parsed.pageDefinition);
    if (!page || !definition || !safePageRevision(page, definition)) return null;
    const next = { ...page, ...definition };
    return { type: 'revise_workspace', summary: describePage(next), payload: {
      pageId: page.id, version: page.version, definition: next,
    } };
  }
  if (parsed.actionType === 'add_workspace_records') {
    const page = context.pages.find(({ id }) => id === workspaceId(parsed.workspacePageId));
    const rows = page && workspaceRows(page, parsed.workspaceRows);
    return page && rows?.length ? { type: 'add_workspace_records', summary: `«${page.title}»${rowSummary(rows.length)}`,
      payload: { pageId: page.id, version: page.version, rows } } : null;
  }
  if (parsed.actionType === 'record_receivable_payment') {
    const recordId = workspaceId(parsed.workspaceRecordId);
    const target = context.paymentTargets.find((row) => row.recordId === recordId);
    const amount = parsed.amountToman;
    if (!target || !positiveToman(amount) || amount > target.remaining) return null;
    return { type: 'record_receivable_payment',
      summary: `ثبت ${formatToman(amount)} برای طلب «${target.customer}» (ردیف ${target.recordId})؛ مانده ${formatToman(target.remaining - amount)}`,
      payload: { pageId: target.pageId, recordId: target.recordId, amount, expectedRemaining: target.remaining },
    };
  }
  return null;
}

function rowSummary(count: number) {
  return count ? ` · ${count} ردیف` : '';
}

export function workspaceRows(definition: WorkspaceDefinition, raw: unknown) {
  if (!Array.isArray(raw) || raw.length > 12) return null;
  const rows = [];
  for (const row of raw) {
    let values: unknown = row;
    if (Array.isArray(row?.cells)) {
      const cells: unknown[] = row.cells;
      const isCell = (cell: unknown): cell is { key: string; numberValue?: unknown; textValue?: unknown } =>
        !!cell && typeof cell === 'object' && 'key' in cell && typeof cell.key === 'string';
      if (!cells.every(isCell) || new Set(cells.map((cell) => cell.key)).size !== cells.length) return null;
      values = Object.fromEntries(cells.map((cell) => [cell.key, cell.numberValue ?? cell.textValue]));
    }
    const normalized = workspaceValues(definition, values);
    if (!normalized) return null;
    rows.push(normalized);
  }
  return rows;
}
