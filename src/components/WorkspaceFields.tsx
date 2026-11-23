import { useState, type FormEvent } from 'react';
import type { WorkspaceDefinition, WorkspaceField, WorkspaceRecord, WorkspaceValues } from '../types/workspace';
import { formatJalaliShort, formatToman, toPersianDigits } from '../utils/jalali';
import { positiveToman } from '../utils/workspaceValidation';

const fieldClass = 'w-full min-h-11 rounded-xl border bg-white px-3 py-2 text-sm';

export function enteredToman(value: string) {
  const normalized = value.trim().replace(/[۰-۹٠-٩]/gu, (digit) => String(digit.charCodeAt(0) & 0x0f))
    .replace(/[٬,\s]/gu, '');
  const amount = /^\d+$/.test(normalized) ? Number(normalized) : null;
  return positiveToman(amount) ? amount : null;
}

export function WorkspaceRecordForm({ definition, busy, onSave }: {
  definition: WorkspaceDefinition;
  busy: boolean;
  onSave: (values: WorkspaceValues) => Promise<boolean>;
}) {
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values: WorkspaceValues = {};
    const entries = new FormData(form);
    setError('');
    for (const field of definition.fields) {
      const raw = String(entries.get(field.key) ?? '').trim();
      if (!raw && !field.required) continue;
      if (field.type === 'money') {
        const value = enteredToman(raw);
        if (value === null) {
          setError(`«${field.label}» باید مبلغ مثبت به تومان باشد.`);
          return;
        }
        values[field.key] = value;
      } else if (field.type === 'number') {
        const value = Number(raw);
        if (!raw || !Number.isFinite(value) || Math.abs(value) > 1_000_000_000) {
          setError(`«${field.label}» باید عدد معتبر باشد.`);
          return;
        }
        values[field.key] = value;
      } else values[field.key] = raw;
    }
    if (await onSave(values)) HTMLFormElement.prototype.reset.call(form);
  }

  return (
    <form className="space-y-3" onSubmit={(event) => void submit(event)}>
      {definition.fields.map((field) => (
        <label key={field.key} className="block space-y-1 text-sm">
          <span>{field.label}{!field.required && <span className="text-xs text-slate-600"> · اختیاری</span>}</span>
          {field.type === 'select' ? (
            <select className={fieldClass} required={field.required} name={field.key} defaultValue="">
              <option value="">انتخاب کن</option>
              {field.choices?.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
            </select>
          ) : (
            <input className={fieldClass} type={field.type === 'date' || field.type === 'number' ? field.type : 'text'} name={field.key}
              step={field.type === 'number' ? 'any' : undefined}
              dir={field.type === 'date' ? 'ltr' : undefined} inputMode={field.type === 'money' ? 'numeric' : undefined}
              maxLength={field.type === 'money' ? 20 : 250} required={field.required} />
          )}
        </label>
      ))}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <button type="submit" disabled={busy} className="btn-dark min-h-11 w-full rounded-xl text-sm disabled:opacity-50">{definition.submitLabel ?? 'ثبت مورد'}</button>
    </form>
  );
}

function fieldValue(field: WorkspaceField, value: unknown) {
  if (value == null) return '—';
  if (field.type === 'money' && typeof value === 'number') return formatToman(value);
  if (field.type === 'date' && typeof value === 'string') return formatJalaliShort(value);
  return String(value);
}

export function WorkspaceRecordTable({ definition, records, onChoosePayment }: {
  definition: WorkspaceDefinition;
  records: WorkspaceRecord[];
  onChoosePayment: (record: WorkspaceRecord) => void;
}) {
  const receivable = definition.kind === 'receivables';
  return (
    <div tabIndex={0} role="region" aria-label={`جدول ${definition.title}`} className="overflow-x-auto">
      <table className="w-full min-w-max text-right text-sm">
        <caption className="sr-only">{definition.title}</caption>
        <thead>
          <tr className="border-b text-slate-700">
            {receivable && <th scope="col" className="p-2">ردیف</th>}
            {definition.fields.map((field) => <th scope="col" className="p-2" key={field.key}>{field.label}</th>)}
            {receivable && <><th scope="col" className="p-2">مانده</th><th scope="col" className="p-2">وضعیت</th><th scope="col" className="p-2">پرداخت</th></>}
          </tr>
        </thead>
        <tbody>
          {records.map((record) => (
            <tr className="border-b last:border-0" key={record.id}>
              {receivable && <td className="p-2">{toPersianDigits(record.id)}</td>}
              {definition.fields.map((field) => (
                <td className="max-w-48 break-words p-2" key={field.key}>{fieldValue(field, record.values[field.key])}</td>
              ))}
              {receivable && <>
                <td className="p-2">{formatToman(record.remaining)}</td>
                <td className="p-2">{record.status === 'paid' ? 'تسویه‌شده' :
                  record.overdue ? 'سررسید گذشته' : record.status === 'partial' ? 'پرداخت جزئی' : 'باز'}</td>
                <td className="p-2">
                  {record.remaining && record.remaining > 0 ? (
                    <button type="button" className="min-h-11 font-bold text-[#0E6575]"
                      aria-label={`ثبت پرداخت ${record.values.customer} ردیف ${toPersianDigits(record.id)}`}
                      onClick={() => onChoosePayment(record)}>ثبت پرداخت</button>
                  ) : '—'}
                </td>
              </>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
