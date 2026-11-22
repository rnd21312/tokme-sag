import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';
import type { AssistantMemory } from '../types/assistant';

export function AssistantMemorySettings() {
  const [items, setItems] = useState<AssistantMemory[] | null>(null);
  const [draft, setDraft] = useState<AssistantMemory | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    void apiFetch<{ memories: AssistantMemory[] }>('/api/assistant/memory', { signal: controller.signal })
      .then(({ memories }) => { if (!controller.signal.aborted) setItems(memories); })
      .catch(() => { if (!controller.signal.aborted) setError('حافظه در دسترس نیست.'); });
    return () => controller.abort();
  }, [retry]);

  async function save(item: AssistantMemory) {
    setBusy(true);
    setError('');
    try {
      const updated = await apiFetch<AssistantMemory>(`/api/assistant/memory/${item.id}`, {
        method: 'PATCH', body: JSON.stringify({ topic: item.topic, content: item.content }),
      });
      setItems((previous) => previous?.map((memory) => memory.id === updated.id ? updated : memory) ?? []);
      setDraft(null);
    } catch {
      setError('ویرایش حافظه انجام نشد.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: number) {
    setBusy(true);
    setError('');
    try {
      await apiFetch(`/api/assistant/memory/${id}`, { method: 'DELETE' });
      setItems((previous) => previous?.filter((item) => item.id !== id) ?? []);
      setRemoving(null);
    } catch {
      setError('حذف حافظه انجام نشد.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card-surface rounded-[22px] p-4 space-y-3">
      <h3 className="text-sm font-extrabold text-[#0E1116]">حافظهٔ ایجنت</h3>
      <p className="text-xs text-[#5B6475]">ترجیح‌ها و واقعیت‌هایی که ذخیره‌شان را در چت تأیید کرده‌ای. حذف از حافظه، پیام اصلی چت را پاک نمی‌کند.</p>
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      {!items && (error
        ? <button type="button" className="text-sm text-[#0891B2]" onClick={() => setRetry((n) => n + 1)}>تلاش دوباره</button>
        : <p className="text-xs text-[#5B6475]">در حال دریافت…</p>)}
      {items?.length === 0 && <p className="text-xs text-[#5B6475]">حافظه هنوز خالی است.</p>}
      {items?.map((item) => (
        <div key={item.id} className="border-t border-[#E5EBF1] pt-3 space-y-2">
          {draft?.id === item.id ? (
            <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); void save(draft); }}>
              <label className="block text-xs">موضوع
                <input className="w-full rounded-lg border p-2" required maxLength={80} value={draft.topic}
                  onChange={(event) => setDraft({ ...draft, topic: event.target.value })} />
              </label>
              <label className="block text-xs">متن حافظه
                <textarea className="w-full rounded-lg border p-2" required maxLength={500} value={draft.content}
                  onChange={(event) => setDraft({ ...draft, content: event.target.value })} />
              </label>
              <button type="submit" className="btn-dark rounded-lg px-3 py-2 text-xs" disabled={busy}>ذخیره</button>
              <button type="button" className="px-3 py-2 text-xs" disabled={busy} onClick={() => setDraft(null)}>لغو</button>
            </form>
          ) : (
            <>
              <p className="text-sm font-bold">{item.topic}</p>
              <p className="text-xs whitespace-pre-wrap break-words">{item.content}</p>
              {removing === item.id ? (
                <>
                  <button type="button" className="py-2 text-xs text-red-700" disabled={busy} onClick={() => void remove(item.id)}>تأیید حذف</button>
                  <button type="button" className="px-3 py-2 text-xs" disabled={busy} onClick={() => setRemoving(null)}>لغو</button>
                </>
              ) : (
                <>
                  <button type="button" className="py-2 text-xs text-[#0891B2]" disabled={busy}
                    onClick={() => { setRemoving(null); setDraft(item); }}>ویرایش</button>
                  <button type="button" className="px-3 py-2 text-xs text-red-700" disabled={busy}
                    onClick={() => { setDraft(null); setRemoving(item.id); }}>حذف</button>
                </>
              )}
            </>
          )}
        </div>
      ))}
    </section>
  );
}
