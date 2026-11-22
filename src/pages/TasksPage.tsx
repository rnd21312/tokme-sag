import React, { useCallback, useEffect, useState } from 'react';
import { Check, Clock, Plus, RefreshCw, Trash2, XCircle } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatJalaliShort, getTehranTodayGregorian, toPersianDigits } from '../utils/jalali';
import {
  CATEGORY_LABELS,
  PRIORITY_LABELS,
  STATUS_LABELS,
  TaskItem,
} from '../types/life';
import { EmptyState, ErrorBanner, PageLoader } from '../components/SectionState';

export const TasksPage: React.FC<{ refreshKey: number; onRefresh: () => void }> = ({
  refreshKey,
  onRefresh,
}) => {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [filter, setFilter] = useState<'active' | 'overdue' | 'done' | 'all'>('active');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showManual, setShowManual] = useState(false);

  const [failModalTaskId, setFailModalTaskId] = useState<number | null>(null);
  const [failReason, setFailReason] = useState('');
  const [reschedulePreview, setReschedulePreview] = useState<
    Array<{ taskId: number; taskTitle: string; suggestedJalali: string; reason: string }>
  >([]);

  const [title, setTitle] = useState('');
  const [dueDateGregorian, setDueDateGregorian] = useState(getTehranTodayGregorian());
  const [priority, setPriority] = useState<'urgent' | 'high' | 'medium' | 'low'>('high');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const tRes = await apiFetch<TaskItem[]>('/api/tasks');
      setTasks(Array.isArray(tRes) ? tRes : []);
    } catch (err: unknown) {
      setError((err as Error).message || 'خطا در دریافت وظایف');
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
    await apiFetch('/api/tasks', {
      method: 'POST',
      body: JSON.stringify({
        title: title.trim(),
        dueDateGregorian,
        priority,
        category: 'personal',
        activeFollowUp: true,
      }),
    });
    setTitle('');
    setShowManual(false);
    onRefresh();
    load();
  };

  const updateStatus = async (id: number, status: TaskItem['status']) => {
    await apiFetch(`/api/tasks/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    onRefresh();
    load();
  };

  const snooze = async (id: number, minutes: number) => {
    await apiFetch(`/api/tasks/${id}/snooze`, {
      method: 'POST',
      body: JSON.stringify({ minutes }),
    });
    load();
  };

  const submitFailReason = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!failModalTaskId || !failReason.trim()) return;
    await apiFetch(`/api/tasks/${failModalTaskId}/fail`, {
      method: 'POST',
      body: JSON.stringify({ reason: failReason.trim() }),
    });
    setFailModalTaskId(null);
    setFailReason('');
    onRefresh();
    load();
  };

  const previewReschedule = async () => {
    const res = await apiFetch<{
      suggestions: Array<{
        taskId: number;
        taskTitle: string;
        suggestedJalali: string;
        reason: string;
      }>;
    }>('/api/tasks/reschedule-overdue', {
      method: 'POST',
      body: JSON.stringify({ apply: false }),
    });
    setReschedulePreview(res.suggestions);
  };

  const applyReschedule = async () => {
    await apiFetch('/api/tasks/reschedule-overdue', {
      method: 'POST',
      body: JSON.stringify({ apply: true }),
    });
    setReschedulePreview([]);
    onRefresh();
    load();
  };

  const deleteTask = async (id: number) => {
    await apiFetch(`/api/tasks/${id}`, { method: 'DELETE' });
    onRefresh();
    load();
  };

  if (loading) return <PageLoader label="در حال بارگذاری وظایف..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;

  const filtered = tasks.filter((t) => {
    if (filter === 'active') return t.status !== 'done' && t.status !== 'cancelled';
    if (filter === 'overdue') return t.isOverdueNow || t.status === 'overdue';
    if (filter === 'done') return t.status === 'done';
    return true;
  });

  const overdueCount = tasks.filter((t) => t.isOverdueNow || t.status === 'overdue').length;
  const doneCount = tasks.filter((t) => t.status === 'done').length;

  return (
    <div className="space-y-4">
      <div className="card-surface rounded-[22px] p-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-extrabold text-[#0E1116]">وظایف</h2>
          <p className="text-xs text-[#5B6475] mt-0.5">
            کل {toPersianDigits(tasks.length)} · انجام‌شده {toPersianDigits(doneCount)} · عقب‌افتاده {toPersianDigits(overdueCount)}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowManual(!showManual)}
          aria-label="ثبت دستی وظیفه"
          className="w-9 h-9 icon-well-dark flex items-center justify-center shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Filter Tabs */}
      <div className="grid grid-cols-4 gap-1 tabs-track">
        {(
          [
            ['active', 'فعال'],
            ['overdue', 'عقب‌افتاده'],
            ['done', 'انجام‌شده'],
            ['all', 'همه'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setFilter(k)}
            className={`min-h-[36px] text-[11px] font-semibold transition-all ${
              filter === k ? 'tab-pill-active' : 'tab-pill-idle'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {overdueCount > 0 && (
        <div className="card-surface rounded-[22px] p-4 space-y-3 bg-[#ECFEFF]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#0E1116] leading-5">
              {toPersianDigits(overdueCount)} وظیفه عقب‌افتاده منتظر زمان‌بندی است.
            </span>
            <button
              type="button"
              onClick={previewReschedule}
              className="min-h-[34px] px-3 rounded-[12px] bg-[#0E1116] text-white text-[11px] font-bold flex items-center gap-1.5 shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[#22D3EE]" aria-hidden="true" />
              <span>پیشنهاد زمان‌بندی</span>
            </button>
          </div>
          {reschedulePreview.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-[#BAE6FD]">
              {reschedulePreview.map((s) => (
                <div key={s.taskId} className="text-xs text-[#5B6475]">
                  <strong className="text-[#0E1116]">{s.taskTitle}</strong> ←{' '}
                  {s.suggestedJalali} ({s.reason})
                </div>
              ))}
              <button
                type="button"
                onClick={applyReschedule}
                className="w-full min-h-[40px] rounded-[14px] btn-dark text-xs font-bold"
              >
                اعمال برنامه پیشنهادی
              </button>
            </div>
          )}
        </div>
      )}

      {showManual && (
        <form
          onSubmit={handleCreate}
          className="card-surface rounded-[22px] p-4 space-y-2.5"
        >
          <input
            type="text"
            placeholder="عنوان وظیفه..."
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="input-surface w-full min-h-[42px] rounded-2xl px-3.5 text-sm"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              value={dueDateGregorian}
              onChange={(e) => setDueDateGregorian(e.target.value)}
              className="input-surface w-full min-h-[40px] rounded-xl px-3 text-xs font-mono-nums"
            />
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as TaskItem['priority'])}
              className="input-surface w-full min-h-[40px] rounded-xl px-3 text-xs"
            >
              <option value="urgent">فوری</option>
              <option value="high">بالا</option>
              <option value="medium">متوسط</option>
              <option value="low">پایین</option>
            </select>
          </div>
          <button
            type="submit"
            className="w-full min-h-[42px] rounded-[16px] btn-dark text-xs font-bold"
          >
            ثبت وظیفه
          </button>
        </form>
      )}

      {filtered.length === 0 ? (
        <EmptyState
          title="وظیفه‌ای در این بخش نیست"
          description="از کادر پایین صفحه برای ثبت سریع وظیفه به زبان فارسی استفاده کن."
        />
      ) : (
        <div className="space-y-2.5">
          {filtered.map((t) => {
            const isDone = t.status === 'done';
            return (
              <div
                key={t.id}
                className="card-surface rounded-[22px] p-4 space-y-3"
              >
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => updateStatus(t.id, isDone ? 'scheduled' : 'done')}
                    aria-label={`تغییر وضعیت ${t.title}`}
                    className={`w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0 mt-0.5 transition-all ${
                      isDone
                        ? 'bg-[#0E1116] text-[#22D3EE]'
                        : 'bg-[#F0F4F8] text-[#8C96A6]'
                    }`}
                  >
                    <Check className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <div className="min-w-0 flex-1 space-y-1">
                    <p
                      className={`text-sm font-extrabold break-words ${
                        isDone ? 'line-through text-[#8C96A6]' : 'text-[#0E1116]'
                      }`}
                    >
                      {t.title}
                    </p>
                    <p className="text-[11px] text-[#5B6475] leading-5">
                      {formatJalaliShort(t.dueDateGregorian)}
                      {t.scheduledTime ? ` · ${toPersianDigits(t.scheduledTime)}` : ''}
                      {' · '}
                      {PRIORITY_LABELS[t.priority]}
                      {' · '}
                      {CATEGORY_LABELS[t.category] || t.category}
                      {' · '}
                      {t.isOverdueNow && !isDone
                        ? 'عقب‌افتاده'
                        : STATUS_LABELS[t.status]}
                    </p>
                    {t.failureReason && (
                      <p className="text-xs text-[#DC2626]">
                        دلیل ثبت‌شده: {t.failureReason}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteTask(t.id)}
                    aria-label={`حذف ${t.title}`}
                    className="w-8 h-8 rounded-[10px] bg-[#F6F8FA] flex items-center justify-center text-[#5B6475] hover:text-[#DC2626] shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {!isDone && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#EDF1F5]">
                    <button
                      type="button"
                      onClick={() => snooze(t.id, 5)}
                      className="min-h-[34px] px-2.5 rounded-[12px] bg-[#F6F8FA] text-[11px] font-semibold text-[#0E1116] flex items-center gap-1"
                    >
                      <Clock className="w-3.5 h-3.5 text-[#5B6475]" aria-hidden="true" />
                      <span>۵د تعویق</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => snooze(t.id, 10)}
                      className="min-h-[34px] px-2.5 rounded-[12px] bg-[#F6F8FA] text-[11px] font-semibold text-[#0E1116]"
                    >
                      ۱۰د
                    </button>
                    <button
                      type="button"
                      onClick={() => snooze(t.id, 15)}
                      className="min-h-[34px] px-2.5 rounded-[12px] bg-[#F6F8FA] text-[11px] font-semibold text-[#0E1116]"
                    >
                      ۱۵د
                    </button>
                    <button
                      type="button"
                      onClick={() => setFailModalTaskId(t.id)}
                      className="min-h-[34px] px-3 rounded-[12px] bg-[#FEF2F2] text-[11px] font-bold text-[#DC2626] flex items-center gap-1 mr-auto"
                    >
                      <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>انجام نشد</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {failModalTaskId !== null && (
        <div
          className="fixed inset-0 z-50 bg-[#0E1116]/35 backdrop-blur-xs flex items-end justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={submitFailReason}
            className="w-full max-w-md max-h-[85dvh] overflow-y-auto bg-white rounded-[26px] shadow-2xl p-5 space-y-3"
          >
            <h3 className="text-sm font-extrabold text-[#0E1116]">
              ثبت دلیل انجام نشدن وظیفه
            </h3>
            <textarea
              rows={3}
              value={failReason}
              onChange={(e) => setFailReason(e.target.value)}
              placeholder="چرا انجام نشد؟ (خستگی، تداخل با کار، کمبود زمان...)"
              className="input-surface w-full rounded-2xl p-3 text-xs"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                className="flex-1 min-h-[44px] rounded-[16px] btn-dark text-xs font-bold"
              >
                ثبت دلیل
              </button>
              <button
                type="button"
                onClick={() => setFailModalTaskId(null)}
                className="min-h-[44px] px-5 rounded-[16px] bg-[#F6F8FA] text-xs font-bold text-[#0E1116]"
              >
                انصراف
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
