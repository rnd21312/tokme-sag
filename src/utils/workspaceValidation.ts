import type { FieldKind, WorkspaceDefinition, WorkspaceField, WorkspaceValues } from '../types/workspace.ts';

const fieldKinds = new Set<FieldKind>(['text', 'number', 'money', 'date', 'select']);
const receivableFields: WorkspaceField[] = [
  { key: 'customer', label: 'نام مشتری', type: 'text', required: true },
  { key: 'amount', label: 'مبلغ طلب (تومان)', type: 'money', required: true },
  { key: 'due_date', label: 'سررسید', type: 'date', required: true },
];

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

export function workspaceTitle(value: unknown) {
  const title = typeof value === 'string' ? value.trim() : '';
  return title.length > 0 && title.length <= 80 ? title : null;
}

export function workspaceDefinition(value: unknown): WorkspaceDefinition | null {
  const input = object(value);
  if (!input || (input.kind !== 'records' && input.kind !== 'receivables')) return null;
  const title = workspaceTitle(input.title);
  if (!title || !Array.isArray(input.fields) || input.fields.length > 8) return null;
  const copy = { description: typeof input.description === 'string' ? input.description.trim().slice(0, 240) || undefined : undefined,
    formTitle: workspaceTitle(input.formTitle) ?? undefined, submitLabel: workspaceTitle(input.submitLabel) ?? undefined };
  const presentation = Object.fromEntries(Object.entries(copy).filter(([, value]) => value !== undefined));
  const fields = new Map<string, WorkspaceField>();
  for (const raw of input.fields) {
    const field = object(raw);
    if (!field) return null;
    const { key, type, choices } = field;
    const label = workspaceTitle(field.label);
    if (typeof key !== 'string' || !/^[a-z][a-z0-9_]{0,31}$/.test(key) ||
      ['constructor', 'prototype'].includes(key) || fields.has(key) ||
      !fieldKinds.has(type as FieldKind) || !label || typeof field.required !== 'boolean') return null;
    const result: WorkspaceField = { key, label, type: type as FieldKind, required: field.required };
    if (type === 'select') {
      if (!Array.isArray(choices) || choices.length < 2 || choices.length > 10 ||
        !choices.every((item) => typeof item === 'string' && workspaceTitle(item))) return null;
      result.choices = [...new Set(choices.map((item: string) => item.trim()))];
      if (result.choices.length < 2) return null;
    }
    fields.set(key, result);
  }
  if (input.kind === 'receivables') {
    const base: WorkspaceField[] = [];
    for (const core of receivableFields) {
      const defined = fields.get(core.key);
      if (defined && (defined.type !== core.type || !defined.required)) return null;
      base.push(defined ?? core);
      fields.delete(core.key);
    }
    if (fields.size + receivableFields.length > 8) return null;
    return { title, kind: input.kind, fields: [...base, ...fields.values()], ...presentation };
  }
  return fields.size ? { title, kind: input.kind, fields: [...fields.values()], ...presentation } : null;
}

export function validGregorianDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function positiveToman(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 2_147_483_647;
}

export function workspaceId(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 2_147_483_647
    ? value : null;
}

export function workspaceValues(definition: WorkspaceDefinition, value: unknown): WorkspaceValues | null {
  const input = object(value);
  if (!input || Object.keys(input).some((key) => !definition.fields.some((field) => field.key === key))) return null;
  const entries: [string, string | number][] = [];
  for (const field of definition.fields) {
    const item = Object.hasOwn(input, field.key) ? input[field.key] : undefined;
    if (item === '' || item == null) {
      if (field.required) return null;
      continue;
    }
    if (field.type === 'money') {
      if (!positiveToman(item)) return null;
      entries.push([field.key, item]);
    } else if (field.type === 'number') {
      if (typeof item !== 'number' || !Number.isFinite(item) || Math.abs(item) > 1_000_000_000) return null;
      entries.push([field.key, item]);
    } else if (typeof item !== 'string' || !item.trim() || item.length > 250 ||
      (field.type === 'date' && !validGregorianDate(item)) ||
      (field.type === 'select' && !field.choices?.includes(item))) return null;
    else entries.push([field.key, item.trim()]);
  }
  return Object.fromEntries(entries);
}

export function safePageRevision(before: WorkspaceDefinition, next: WorkspaceDefinition) {
  return before.kind === next.kind && before.fields.every((field) => {
    const updated = next.fields.find(({ key }) => key === field.key);
    return updated && updated.type === field.type && (!updated.required || field.required) &&
      (!field.choices || field.choices.every((choice) => updated.choices?.includes(choice)));
  }) && next.fields.every((field) => !field.required || before.fields.some(({ key }) => key === field.key));
}
