import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Search, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatJalaliFull, getTehranTodayGregorian } from '../utils/jalali';
import { EmptyState, ErrorBanner, PageLoader } from '../components/SectionState';

const JOURNAL_CATS: Record<string, string> = {
  all: 'همه',
  daily: 'روزانه',
  feelings: 'احساسات',
  event: 'اتفاق مهم',
  problem: 'مشکل',
  success: 'موفقیت',
  free: 'یادداشت آزاد',
};

interface JournalEntry {
  id: number;
  title: string | null;
  content: string;
  category: string;
  moodTag: string | null;
  dateGregorian: string;
}

export const JournalPage: React.FC<{ refreshKey: number }> = ({
  refreshKey,
}) => {
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  const [content, setContent] = useState('');
  const [category, setCategory] = useState('daily');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('q', search.trim());
      if (categoryFilter !== 'all') qs.set('category', categoryFilter);
      const res = await apiFetch<JournalEntry[]>(`/api/journal?${qs.toString()}`);
      setEntries(res);
    } catch (err: unknown) {
      setError((err as Error).message || 'خطا در دریافت یادداشت‌ها');
    } finally {
      setLoading(false);
    }
  }, [search, categoryFilter]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim()) return;
    await apiFetch('/api/journal', {
      method: 'POST',
      body: JSON.stringify({
        content: content.trim(),
        category,
        dateGregorian: getTehranTodayGregorian(),
      }),
    });
    setContent('');
    setShowAdd(false);
    load();
  };

  const handleDelete = async (id: number) => {
    await apiFetch(`/api/journal/${id}`, { method: 'DELETE' });
    load();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[19px] font-extrabold text-[#0E1116]">ژورنال شخصی</h2>
          <p className="text-xs text-[#5B6475] mt-0.5">
            یادداشت‌های سریع از طریق کادر پایین هم ثبت می‌شوند
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd(!showAdd)}
          aria-label="افزودن نوشته جدید"
          className="w-9 h-9 icon-well-dark flex items-center justify-center shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-2.5">
        <div className="relative">
          <Search
            className="w-4 h-4 text-[#8C96A6] absolute right-3.5 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="search"
            placeholder="جستجو در نوشته‌ها..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="card-surface w-full min-h-[44px] rounded-[18px] pr-10 pl-4 text-xs text-[#0E1116] focus:outline-none"
          />
        </div>
        <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {Object.entries(JOURNAL_CATS).map(([k, l]) => (
            <button
              key={k}
              type="button"
              onClick={() => setCategoryFilter(k)}
              className={`min-h-[34px] px-3 rounded-[14px] text-xs whitespace-nowrap shrink-0 transition-all ${
                categoryFilter === k
                  ? 'bg-[#0E1116] text-white font-bold'
                  : 'bg-white border border-[#E5EBF1] text-[#5B6475] font-semibold'
              }`}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      {showAdd && (
        <form
          onSubmit={handleAdd}
          className="card-surface rounded-[22px] p-4 space-y-2.5"
        >
          <textarea
            rows={3}
            placeholder="متن یادداشت..."
            value={content}
            onChange={(e) => setContent(e.target.value)}
            className="input-surface w-full rounded-2xl p-3 text-sm leading-6"
          />
          <div className="flex gap-2">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="input-surface flex-1 min-h-[40px] rounded-xl px-3 text-xs"
            >
              {Object.entries(JOURNAL_CATS)
                .filter(([k]) => k !== 'all')
                .map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
            </select>
            <button
              type="submit"
              className="min-h-[40px] px-5 rounded-[14px] btn-dark text-xs font-bold"
            >
              ذخیره
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <PageLoader label="در حال بارگذاری..." />
      ) : error ? (
        <ErrorBanner message={error} onRetry={load} />
      ) : entries.length === 0 ? (
        <EmptyState
          title="نوشته‌ای یافت نشد"
          description="یک خط در نوار پایین بنویس تا سریع ثبت شود."
        />
      ) : (
        <div className="space-y-2.5">
          {entries.map((entry) => (
            <article
              key={entry.id}
              className="card-surface rounded-[22px] p-4 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  {entry.title && (
                    <h3 className="text-sm font-extrabold text-[#0E1116] break-words">
                      {entry.title}
                    </h3>
                  )}
                  <p className="text-[11px] text-[#0891B2] font-semibold mt-0.5">
                    {formatJalaliFull(entry.dateGregorian)} ·{' '}
                    {JOURNAL_CATS[entry.category] || entry.category}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDelete(entry.id)}
                  aria-label="حذف یادداشت"
                  className="w-8 h-8 rounded-[10px] bg-[#F6F8FA] flex items-center justify-center text-[#5B6475] hover:text-[#DC2626] shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-[#0E1116] leading-6 whitespace-pre-line">
                {entry.content}
              </p>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
