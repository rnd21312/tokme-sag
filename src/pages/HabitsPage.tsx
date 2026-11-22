import React, { useCallback, useEffect, useState } from 'react';
import { Check, Pause, Play, Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { toPersianDigits } from '../utils/jalali';
import { HabitItem } from '../types/life';
import { EmptyState, ErrorBanner, PageLoader } from '../components/SectionState';

export const HabitsPage: React.FC<{ refreshKey: number }> = ({
  refreshKey,
}) => {
  const [habits, setHabits] = useState<HabitItem[]>([]);
  const [todayGregorian, setTodayGregorian] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  const [title, setTitle] = useState('');
  const [frequency, setFrequency] = useState('daily');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ todayGregorian: string; habits: HabitItem[] }>(
        '/api/habits'
      );
      setTodayGregorian(res.todayGregorian);
      setHabits(res.habits);
    } catch (err: unknown) {
      setError((err as Error).message || 'خطا در دریافت عادت‌ها');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const toggleHabit = async (habitId: number) => {
    await apiFetch(`/api/habits/${habitId}/toggle`, {
      method: 'POST',
      body: JSON.stringify({ dateGregorian: todayGregorian }),
    });
    load();
  };

  const addHabit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await apiFetch('/api/habits', {
      method: 'POST',
      body: JSON.stringify({
        title: title.trim(),
        frequency,
        targetPerWeek: frequency === 'daily' ? 7 : 3,
      }),
    });
    setTitle('');
    setShowAdd(false);
    load();
  };

  const togglePause = async (h: HabitItem) => {
    await apiFetch(`/api/habits/${h.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isPaused: !h.isPaused }),
    });
    load();
  };

  const deleteHabit = async (id: number) => {
    await apiFetch(`/api/habits/${id}`, { method: 'DELETE' });
    load();
  };

  if (loading) return <PageLoader label="در حال بارگذاری عادت‌ها..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;

  const doneToday = habits.filter((h) => h.completedToday).length;
  const activeCount = habits.filter((h) => !h.isPaused).length;
  const todayPercent =
    activeCount > 0 ? Math.round((doneToday / activeCount) * 100) : 0;

  return (
    <div className="space-y-4">
      <div className="card-dark rounded-[24px] p-4 flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[17px] font-extrabold text-white">عادت‌های روزانه</h2>
            <span className="text-xs font-extrabold text-[#22D3EE] tabular-nums">
              {toPersianDigits(todayPercent)}٪
            </span>
          </div>
          <p className="text-[11px] text-white/70">
            ثبت‌شده امروز: {toPersianDigits(doneToday)} از {toPersianDigits(habits.length)}
          </p>
          <div className="h-1.5 w-full bg-white/15 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#06B6D4] rounded-full transition-all"
              style={{ width: `${todayPercent}%` }}
            />
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd(!showAdd)}
          aria-label="افزودن عادت جدید"
          className="w-10 h-10 rounded-[14px] bg-white text-[#0E1116] flex items-center justify-center shrink-0"
        >
          <Plus className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>

      {showAdd && (
        <form
          onSubmit={addHabit}
          className="card-surface rounded-[22px] p-4 space-y-2.5"
        >
          <input
            type="text"
            placeholder="عنوان عادت..."
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="input-surface w-full min-h-[42px] rounded-2xl px-3.5 text-sm"
          />
          <div className="flex gap-2">
            <select
              value={frequency}
              onChange={(e) => setFrequency(e.target.value)}
              className="input-surface flex-1 min-h-[40px] rounded-xl px-3 text-xs"
            >
              <option value="daily">روزانه</option>
              <option value="weekly">هفتگی</option>
            </select>
            <button
              type="submit"
              className="min-h-[40px] px-5 rounded-[14px] btn-dark text-xs font-bold"
            >
              ثبت عادت
            </button>
          </div>
        </form>
      )}

      {habits.length === 0 ? (
        <EmptyState
          title="عادتی تعریف نشده است"
          description="از کادر پایین صفحه برای ساخت عادت جدید استفاده کن."
        />
      ) : (
        <div className="space-y-2.5">
          {habits.map((h) => (
            <div
              key={h.id}
              className={`card-surface rounded-[22px] p-4 space-y-3 transition-opacity ${
                h.isPaused ? 'opacity-60' : ''
              }`}
            >
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={h.isPaused}
                  onClick={() => toggleHabit(h.id)}
                  aria-label={`ثبت انجام ${h.title}`}
                  className={`w-10 h-10 rounded-[14px] flex items-center justify-center shrink-0 transition-all ${
                    h.completedToday
                      ? 'bg-[#0E1116] text-[#22D3EE]'
                      : 'bg-[#F0F4F8] text-[#8C96A6]'
                  }`}
                >
                  <Check className="w-5 h-5" aria-hidden="true" />
                </button>

                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-extrabold text-[#0E1116] truncate">
                    {h.title}
                  </p>
                  <p className="text-[11px] text-[#5B6475] truncate mt-0.5">
                    {h.reminderTrigger === 'wake' ? 'یادآور پس از ثبت بیداری' : h.reminderTime
                      ? `یادآور ${toPersianDigits(h.reminderTime)}`
                      : 'بدون یادآور'}
                    {' · '}
                    {h.adherencePercent !== null
                      ? `پایبندی ${toPersianDigits(h.adherencePercent)}٪`
                      : 'بدون سابقه ۳۰ روزه'}
                  </p>
                </div>

                <div className="shrink-0 text-center pl-1">
                  <p className="text-lg font-extrabold leading-none tabular-nums text-[#0891B2]">
                    {toPersianDigits(h.currentStreak)}
                  </p>
                  <p className="text-[10px] text-[#8C96A6] mt-1">پیاپی</p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#EDF1F5]">
                <div className="flex-1 min-w-0 grid grid-cols-14 gap-1">
                  {h.last14Days.map((day) => (
                    <div
                      key={day.dateGregorian}
                      title={day.dateGregorian}
                      className={`h-2 rounded-full ${
                        day.completed ? 'bg-[#0891B2]' : 'bg-[#EDF1F5]'
                      }`}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => togglePause(h)}
                    aria-label={h.isPaused ? `ادامه ${h.title}` : `توقف ${h.title}`}
                    className="w-8 h-8 flex items-center justify-center rounded-[10px] bg-[#F6F8FA] text-[#5B6475]"
                  >
                    {h.isPaused ? (
                      <Play className="w-3.5 h-3.5" />
                    ) : (
                      <Pause className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteHabit(h.id)}
                    aria-label={`حذف ${h.title}`}
                    className="w-8 h-8 flex items-center justify-center rounded-[10px] bg-[#F6F8FA] text-[#5B6475] hover:text-[#DC2626]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
