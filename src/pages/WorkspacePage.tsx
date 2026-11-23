import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ErrorBanner, PageLoader } from '../components/SectionState';
import { enteredToman, WorkspaceRecordForm, WorkspaceRecordTable } from '../components/WorkspaceFields';
import { apiFetch } from '../lib/api';
import type { WorkspaceDetail, WorkspacePage as Page, WorkspaceRecord, WorkspaceValues } from '../types/workspace';
import { formatToman } from '../utils/jalali';

interface Props {
  pageId: number | null;
  refreshKey: number;
  onOpenWorkspace: (id: number) => void;
  onBack: () => void;
  onOpenChat: () => void;
  onDataMutated: () => void;
}

export function WorkspacePage({ pageId, refreshKey, onOpenWorkspace, onBack, onOpenChat, onDataMutated }: Props) {
  const [data, setData] = useState<WorkspaceDetail | null>(null);
  const [pages, setPages] = useState<Page[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [title, setTitle] = useState<string | null>(null);
  const [payment, setPayment] = useState<WorkspaceRecord | null>(null);
  const attempt = useRef<{ recordId: number; amount: number; key: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoadError('');
    const load = async () => {
      try {
        if (pageId === null) {
          const result = await apiFetch<{ pages: Page[] }>('/api/workspaces', { signal: controller.signal });
          if (!controller.signal.aborted) setPages(result.pages);
        } else {
          const result = await apiFetch<WorkspaceDetail>(`/api/workspaces/${pageId}`, { signal: controller.signal });
          if (!controller.signal.aborted) setData(result);
        }
      } catch (err) {
        if (!controller.signal.aborted) setLoadError(err instanceof Error ? err.message : 'فضا در دسترس نیست.');
      }
    };
    void load();
    return () => controller.abort();
  }, [pageId, refreshKey, retry]);

  async function mutate(operation: () => Promise<unknown>, success: string) {
    if (busy) return false;
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      await operation();
      setFeedback(success);
      onDataMutated();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ثبت انجام نشد.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function recordPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!payment || payment.remaining === null) return;
    const amount = enteredToman(String(new FormData(event.currentTarget).get('amount') ?? ''));
    if (!amount || amount > payment.remaining) {
      setError('مبلغ باید مثبت و حداکثر برابر ماندهٔ طلب باشد.');
      return;
    }
    if (attempt.current?.recordId !== payment.id || attempt.current.amount !== amount) {
      attempt.current = { recordId: payment.id, amount, key: crypto.randomUUID() };
    }
    const requestKey = attempt.current.key;
    if (await mutate(() => apiFetch(`/api/workspaces/${pageId}/records/${payment.id}/payments`, {
      method: 'POST', body: JSON.stringify({ amount, expectedRemaining: payment.remaining, requestKey }),
    }), 'پرداخت ثبت شد و مانده به‌روز شد.')) {
      setPayment(null);
      attempt.current = null;
    }
  }

  if (loadError) return (
    <div className="space-y-3">
      {pageId !== null && <button type="button" onClick={onBack} className="min-h-11 text-sm">فضاهای من</button>}
      <ErrorBanner message={loadError} onRetry={() => setRetry((value) => value + 1)} />
    </div>
  );
  if (pageId === null) {
    if (!pages) return <PageLoader label="در حال دریافت فضاها…" />;
    return (
      <section className="space-y-3" aria-label="صفحه‌های شخصی">
        {pages.length ? pages.map((page) => (
          <button key={page.id} type="button" className="card-surface min-h-12 w-full rounded-xl px-3 text-right font-bold"
            onClick={() => onOpenWorkspace(page.id)}>{page.title}</button>
        )) : <p className="text-sm">هنوز صفحه‌ای نساخته‌ای. در چت بگو چه صفحه‌ای لازم داری.</p>}
        <button type="button" className="btn-dark min-h-11 w-full rounded-xl text-sm" onClick={onOpenChat}>ساخت صفحه در چت</button>
      </section>
    );
  }
  if (!data) return <PageLoader label="در حال دریافت صفحه…" />;

  const visible = overdueOnly ? data.records.filter((record) => record.overdue) : data.records;
  const addRecord = (values: WorkspaceValues) => mutate(() => apiFetch(`/api/workspaces/${pageId}/records`, {
    method: 'POST', body: JSON.stringify({ values }),
  }), 'مورد ثبت شد.');

  return (
    <div className="space-y-4">
      <header>
        <button type="button" onClick={onBack} className="min-h-11 text-sm text-[#0E6575]">فضاهای من</button>
        <h2 className="break-words text-lg font-extrabold">{data.page.title}</h2>
        {data.page.description && <p className="mt-1 whitespace-pre-line break-words text-sm text-slate-600">{data.page.description}</p>}
        {title === null ? (
          <button type="button" className="min-h-11 text-sm" onClick={() => setTitle(data.page.title)}>ویرایش نام صفحه</button>
        ) : (
          <form className="flex flex-wrap items-end gap-2" onSubmit={async (event) => {
            event.preventDefault();
            if (await mutate(() => apiFetch(`/api/workspaces/${pageId}`, {
              method: 'PATCH', body: JSON.stringify({ title, version: data.page.version }),
            }), 'نام صفحه ذخیره شد.')) setTitle(null);
          }}>
            <label className="min-w-0 flex-1 text-sm">نام صفحه
              <input required maxLength={80} className="min-h-11 w-full rounded-xl border px-2" value={title}
                onChange={(event) => setTitle(event.target.value)} />
            </label>
            <button type="submit" className="min-h-11 px-2 text-sm font-bold" disabled={busy}>ذخیره</button>
            <button type="button" className="min-h-11 px-2 text-sm" disabled={busy} onClick={() => setTitle(null)}>لغو</button>
          </form>
        )}
      </header>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {feedback && <p role="status" className="text-sm text-[#0E6575]">{feedback}</p>}
      {payment && (
        <form className="card-surface space-y-3 rounded-xl p-3" onSubmit={(event) => void recordPayment(event)} key={payment.id}>
          <h3 className="break-words text-sm font-bold">پرداخت {payment.values.customer}</h3>
          <p className="text-sm">ماندهٔ پیش از پرداخت {formatToman(payment.remaining)}</p>
          <label className="block text-sm">مبلغ دریافتی (تومان)
            <input required name="amount" maxLength={20} inputMode="numeric" className="min-h-11 w-full rounded-xl border px-2" />
          </label>
          <button type="submit" className="btn-dark min-h-11 rounded-xl px-3 text-sm" disabled={busy}>تأیید پرداخت</button>
          <button type="button" className="min-h-11 px-3 text-sm" disabled={busy} onClick={() => setPayment(null)}>لغو</button>
        </form>
      )}
      <section className="card-surface space-y-3 rounded-xl p-3">
        <h3 className="text-sm font-bold">موارد ثبت‌شده</h3>
        {data.page.kind === 'receivables' && (
          <div className="flex gap-3">
            <button type="button" className="min-h-11 text-sm aria-pressed:font-bold" aria-pressed={!overdueOnly}
              onClick={() => setOverdueOnly(false)}>همه</button>
            <button type="button" className="min-h-11 text-sm aria-pressed:font-bold" aria-pressed={overdueOnly}
              onClick={() => setOverdueOnly(true)}>سررسید گذشته</button>
          </div>
        )}
        {visible.length ? <WorkspaceRecordTable definition={data.page} records={visible}
          onChoosePayment={(record) => { setError(''); setPayment(record); }} /> :
          <p className="text-sm">{overdueOnly ? 'طلب سررسیدگذشته‌ای نیست.' : 'هنوز موردی ثبت نشده است.'}</p>}
      </section>
      <section className="card-surface space-y-3 rounded-xl p-3">
        <h3 className="text-sm font-bold">{data.page.formTitle ?? (data.page.kind === 'receivables' ? 'ثبت طلب' : 'مورد جدید')}</h3>
        <WorkspaceRecordForm key={data.page.version} definition={data.page} busy={busy} onSave={addRecord} />
      </section>
    </div>
  );
}
