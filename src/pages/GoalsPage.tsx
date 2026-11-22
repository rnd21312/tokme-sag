import React, { useCallback, useEffect, useState } from 'react';
import { FolderPlus, Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { toPersianDigits } from '../utils/jalali';
import { GoalItem } from '../types/life';
import { ErrorBanner, PageLoader } from '../components/SectionState';

const GOAL_CAT_LABELS: Record<string, string> = {
  all: 'همه',
  academic: 'تحصیلی',
  career: 'شغلی',
  personal: 'شخصی',
  financial: 'مالی',
  long_term: 'بلندمدت',
};

export const GoalsPage: React.FC<{ refreshKey: number }> = ({ refreshKey }) => {
  const [goals, setGoals] = useState<GoalItem[]>([]);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('academic');
  const [importance, setImportance] = useState('high');
  const [milestoneInputs, setMilestoneInputs] = useState<Record<number, string>>({});
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<GoalItem[]>('/api/goals');
      setGoals(res);
    } catch (err: unknown) {
      setError((err as Error).message || 'خطا در دریافت اهداف');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await apiFetch('/api/goals', {
      method: 'POST',
      body: JSON.stringify({ title: title.trim(), category, importance, timeframe: 'medium' }),
    });
    setTitle('');
    setShowAdd(false);
    load();
  };

  const handleAddMilestone = async (goalId: number) => {
    const text = (milestoneInputs[goalId] || '').trim();
    if (!text) return;
    await apiFetch(`/api/goals/${goalId}/milestones`, {
      method: 'POST',
      body: JSON.stringify({ title: text }),
    });
    setMilestoneInputs((prev) => ({ ...prev, [goalId]: '' }));
    load();
  };

  const toggleMilestone = async (mid: number, isCompleted: boolean) => {
    await apiFetch(`/api/goals/milestones/${mid}`, {
      method: 'PATCH',
      body: JSON.stringify({ isCompleted }),
    });
    load();
  };

  const convertToProject = async (goalId: number) => {
    await apiFetch(`/api/goals/${goalId}/convert-to-project`, { method: 'POST' });
    setFeedback('هدف با موفقیت به پروژه تبدیل شد.');
  };

  const deleteGoal = async (id: number) => {
    await apiFetch(`/api/goals/${id}`, { method: 'DELETE' });
    load();
  };

  if (loading) return <PageLoader label="در حال بارگذاری اهداف..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;

  const filtered =
    categoryFilter === 'all'
      ? goals
      : goals.filter((g) => g.category === categoryFilter);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[19px] font-extrabold text-[#0E1116]">مدیریت اهداف</h2>
          <p className="text-xs text-[#5B6475] mt-0.5">
            {toPersianDigits(goals.length)} هدف تعریف‌شده
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd(!showAdd)}
          aria-label="افزودن هدف جدید"
          className="w-9 h-9 icon-well-dark flex items-center justify-center shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {feedback && (
        <div className="card-surface bg-[#ECFEFF] text-xs font-bold text-[#0891B2] rounded-[18px] p-3.5">
          {feedback}
        </div>
      )}

      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {Object.entries(GOAL_CAT_LABELS).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setCategoryFilter(k)}
            className={`min-h-[34px] px-3 rounded-[14px] text-xs font-semibold whitespace-nowrap shrink-0 transition-all ${
              categoryFilter === k
                ? 'bg-[#0E1116] text-white font-bold'
                : 'bg-white border border-[#E5EBF1] text-[#5B6475]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {showAdd && (
        <form
          onSubmit={handleCreate}
          className="card-surface rounded-[22px] p-4 space-y-2.5"
        >
          <input
            type="text"
            placeholder="عنوان هدف..."
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="input-surface w-full min-h-[42px] rounded-2xl px-3.5 text-sm"
          />
          <div className="flex gap-2">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="input-surface flex-1 min-h-[40px] rounded-xl px-3 text-xs"
            >
              <option value="academic">تحصیلی</option>
              <option value="career">شغلی</option>
              <option value="personal">شخصی</option>
              <option value="financial">مالی</option>
              <option value="long_term">بلندمدت</option>
            </select>
            <select
              value={importance}
              onChange={(e) => setImportance(e.target.value)}
              className="input-surface flex-1 min-h-[40px] rounded-xl px-3 text-xs"
            >
              <option value="critical">حیاتی</option>
              <option value="high">بالا</option>
              <option value="medium">متوسط</option>
            </select>
            <button
              type="submit"
              className="min-h-[40px] px-4 rounded-[14px] btn-dark text-xs font-bold shrink-0"
            >
              ثبت
            </button>
          </div>
        </form>
      )}

      <div className="space-y-3">
        {filtered.map((g) => (
          <div
            key={g.id}
            className="card-surface rounded-[22px] p-4 space-y-3"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-extrabold text-[#0E1116] break-words">
                  {g.title}
                </p>
                <p className="text-[11px] text-[#5B6475] mt-0.5">
                  {GOAL_CAT_LABELS[g.category] || g.category} ·{' '}
                  {g.realProgress !== null
                    ? `${toPersianDigits(g.realProgress)}٪ تکمیل`
                    : 'بدون مرحله ثبت‌شده'}
                </p>
              </div>
              <span className="text-sm font-extrabold text-[#0891B2] tabular-nums shrink-0">
                {g.realProgress !== null ? `${toPersianDigits(g.realProgress)}٪` : '—'}
              </span>
            </div>

            {g.realProgress !== null && (
              <div className="h-1.5 w-full bg-[#EDF1F5] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#0891B2] rounded-full transition-all"
                  style={{ width: `${g.realProgress}%` }}
                />
              </div>
            )}

            {g.description && (
              <p className="text-xs text-[#5B6475] leading-5">{g.description}</p>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => convertToProject(g.id)}
                aria-label={`تبدیل ${g.title} به پروژه`}
                className="min-h-[34px] px-3 rounded-[12px] bg-[#F6F8FA] text-[11px] font-bold text-[#0E1116] flex items-center gap-1"
              >
                <FolderPlus className="w-3.5 h-3.5 text-[#0891B2]" />
                <span>تبدیل به پروژه</span>
              </button>
              <button
                type="button"
                onClick={() => deleteGoal(g.id)}
                aria-label={`حذف هدف ${g.title}`}
                className="w-8 h-8 rounded-[10px] bg-[#F6F8FA] flex items-center justify-center text-[#5B6475] hover:text-[#DC2626]"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 border-t border-[#EDF1F5] pt-2.5">
              {g.milestones.map((m) => (
                <label
                  key={m.id}
                  className="flex items-center gap-2 text-xs text-[#0E1116] min-h-[30px]"
                >
                  <input
                    type="checkbox"
                    checked={m.isCompleted}
                    onChange={() => toggleMilestone(m.id, !m.isCompleted)}
                    className="w-4 h-4 accent-[#0891B2] shrink-0"
                  />
                  <span className={m.isCompleted ? 'line-through text-[#8C96A6]' : ''}>
                    {m.title}
                  </span>
                </label>
              ))}
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="افزودن مرحله..."
                  value={milestoneInputs[g.id] || ''}
                  onChange={(e) =>
                    setMilestoneInputs((prev) => ({
                      ...prev,
                      [g.id]: e.target.value,
                    }))
                  }
                  className="input-surface flex-1 min-h-[38px] rounded-xl px-3 text-xs"
                />
                <button
                  type="button"
                  onClick={() => handleAddMilestone(g.id)}
                  className="min-h-[38px] px-3.5 rounded-[12px] bg-[#0E1116] text-white text-xs font-bold shrink-0"
                >
                  افزودن
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
