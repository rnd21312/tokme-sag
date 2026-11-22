import type { WorkspaceDefinition, WorkspacePage } from '../types/workspace.ts';
import { formatToman } from '../utils/jalali.ts';
import type { ProposedAssistantAction } from '../utils/lifeLogic.ts';
import { positiveToman, safePageRevision, workspaceDefinition, workspaceId } from '../utils/workspaceValidation.ts';
import { getWorkspace, listWorkspaces } from './workspaces.ts';

export const workspaceActions = new Set(['create_workspace', 'revise_workspace', 'record_receivable_payment']);

export function workspaceIntent(message: string, activePage?: string) {
  return /^workspace-\d+$/.test(activePage ?? '') ||
    /(?:صفحه|جدول|فیلد|فضای اختصاصی|دریافتی|طلب|بدهکار|تسویه|پرداخت.*مشتری|مشتری.*پرداخت)/u.test(message);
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
    return definition && { type: 'create_workspace', summary: describePage(definition), payload: { definition } };
  }
  if (parsed.actionType === 'revise_workspace') {
    const page = context.pages.find(({ id }) => id === workspaceId(parsed.workspacePageId));
    const definition = workspaceDefinition(parsed.pageDefinition);
    if (!page || !definition || !safePageRevision(page, definition)) return null;
    return { type: 'revise_workspace', summary: describePage(definition), payload: {
      pageId: page.id, version: page.version, definition,
    } };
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
