import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatJalaliShort, formatToman, toPersianDigits } from '../utils/jalali';
import { PRIORITY_LABELS, ProjectItem } from '../types/life';
import { ErrorBanner, PageLoader } from '../components/SectionState';

const PROJECT_STATUS_LABELS: Record<string, string> = {
  needs_review: 'نیازمند تأیید',
  idea: 'ایده',
  planning: 'برنامه‌ریزی',
  active: 'در حال اجرا',
  testing: 'تست',
  paused: 'متوقف',
  completed: 'تکمیل‌شده',
};

export const ProjectsPage: React.FC<{ refreshKey: number }> = ({
  refreshKey,
}) => {
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  const [name, setName] = useState('');
  const [objective, setObjective] = useState('');
  const [priority, setPriority] = useState('high');
  const [taskInputs, setTaskInputs] = useState<Record<number, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<ProjectItem[]>('/api/projects');
      setProjects(res);
    } catch (err: unknown) {
      setError((err as Error).message || 'خطا در دریافت پروژه‌ها');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await apiFetch('/api/projects', {
      method: 'POST',
      body: JSON.stringify({
        name: name.trim(),
        objective: objective || null,
        priority,
      }),
    });
    setName('');
    setObjective('');
    setShowAdd(false);
    load();
  };

  const addTask = async (projectId: number) => {
    const title = (taskInputs[projectId] || '').trim();
    if (!title) return;
    await apiFetch(`/api/projects/${projectId}/tasks`, {
      method: 'POST',
      body: JSON.stringify({ title }),
    });
    setTaskInputs((p) => ({ ...p, [projectId]: '' }));
    load();
  };

  const toggleProjectTask = async (tid: number, cur: string) => {
    await apiFetch(`/api/projects/tasks/${tid}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: cur === 'done' ? 'todo' : 'done' }),
    });
    load();
  };

  const updateProjectStatus = async (projectId: number, status: string) => {
    await apiFetch(`/api/projects/${projectId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    load();
  };

  const deleteProject = async (id: number) => {
    await apiFetch(`/api/projects/${id}`, { method: 'DELETE' });
    load();
  };

  if (loading) return <PageLoader label="در حال بارگذاری پروژه‌ها..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[19px] font-extrabold text-[#0E1116]">پروژه‌های شخصی</h2>
          <p className="text-xs text-[#5B6475] mt-0.5 truncate">
            Plato Store، Karexa و محصولات نرم‌افزاری مستقل
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd(!showAdd)}
          aria-label="ایجاد پروژه جدید"
          className="w-9 h-9 icon-well-dark flex items-center justify-center shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {showAdd && (
        <form
          onSubmit={handleCreate}
          className="card-surface rounded-[22px] p-4 space-y-2.5"
        >
          <input
            type="text"
            placeholder="نام پروژه..."
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="input-surface w-full min-h-[42px] rounded-2xl px-3.5 text-sm"
          />
          <input
            type="text"
            placeholder="هدف کوتاه پروژه (اختیاری)"
            value={objective}
            onChange={(e) => setObjective(e.target.value)}
            className="input-surface w-full min-h-[40px] rounded-xl px-3.5 text-xs"
          />
          <div className="flex gap-2">
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
              className="input-surface flex-1 min-h-[40px] rounded-xl px-3 text-xs"
            >
              <option value="urgent">فوری</option>
              <option value="high">بالا</option>
              <option value="medium">متوسط</option>
              <option value="low">پایین</option>
            </select>
            <button
              type="submit"
              className="min-h-[40px] px-5 rounded-[14px] btn-dark text-xs font-bold"
            >
              ایجاد پروژه
            </button>
          </div>
        </form>
      )}

      <div className="space-y-3">
        {projects.map((p) => (
          <div
            key={p.id}
            className="card-surface rounded-[22px] p-4 space-y-3"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-extrabold text-[#0E1116] truncate">
                  {p.name}
                </h3>
                <p className="text-[11px] text-[#5B6475] mt-0.5">
                  اولویت {PRIORITY_LABELS[p.priority] || p.priority}
                  {p.deadlineGregorian
                    ? ` · مهلت: ${formatJalaliShort(p.deadlineGregorian)}`
                    : ''}
                </p>
              </div>
              <span className="text-sm font-extrabold text-[#0891B2] tabular-nums shrink-0">
                {p.progressPercent !== null ? `${toPersianDigits(p.progressPercent)}٪` : '—'}
              </span>
            </div>

            {p.progressPercent !== null && (
              <div className="h-1.5 w-full bg-[#EDF1F5] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#0891B2] rounded-full transition-all"
                  style={{ width: `${p.progressPercent}%` }}
                />
              </div>
            )}

            {p.description && (
              <p className="text-xs text-[#0E1116] leading-5">{p.description}</p>
            )}
            {p.objective && (
              <p className="text-xs text-[#5B6475] leading-5">هدف: {p.objective}</p>
            )}

            <div className="flex items-center justify-between gap-2 text-xs border-y border-[#EDF1F5] py-2.5">
              <span className="text-[#5B6475] min-w-0 truncate">
                هزینه: {formatToman(p.totalExpenseToman)} · درآمد:{' '}
                {formatToman(p.totalIncomeToman)}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <select
                  value={p.status}
                  onChange={(e) => updateProjectStatus(p.id, e.target.value)}
                  className="input-surface rounded-xl px-2.5 py-1.5 text-xs font-medium"
                >
                  {Object.entries(PROJECT_STATUS_LABELS).map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => deleteProject(p.id)}
                  aria-label={`حذف پروژه ${p.name}`}
                  className="w-8 h-8 rounded-[10px] bg-[#F6F8FA] flex items-center justify-center text-[#5B6475] hover:text-[#DC2626]"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {p.tasks.map((t) => (
                <label
                  key={t.id}
                  className="flex items-center gap-2 text-xs text-[#0E1116] min-h-[30px]"
                >
                  <input
                    type="checkbox"
                    checked={t.status === 'done'}
                    onChange={() => toggleProjectTask(t.id, t.status)}
                    className="w-4 h-4 accent-[#0891B2] shrink-0"
                  />
                  <span className={t.status === 'done' ? 'line-through text-[#8C96A6]' : ''}>
                    {t.title}
                  </span>
                </label>
              ))}
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="افزودن کار به پروژه..."
                  value={taskInputs[p.id] || ''}
                  onChange={(e) =>
                    setTaskInputs((prev) => ({ ...prev, [p.id]: e.target.value }))
                  }
                  className="input-surface flex-1 min-h-[38px] rounded-xl px-3 text-xs"
                />
                <button
                  type="button"
                  onClick={() => addTask(p.id)}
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
