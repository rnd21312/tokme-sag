import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Bot, Check, ChevronLeft, Clock, Plus, RefreshCw, Target } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatJalaliShort, toPersianDigits } from '../utils/jalali';
import {
  AppPageId,
  CATEGORY_LABELS,
  PRIORITY_LABELS,
  ScheduleBlock,
  TaskItem,
} from '../types/life';
import { ErrorBanner, PageLoader } from '../components/SectionState';
import type { HomeMetric, Personalization } from '../types/personalization';

const metricLabels: Record<HomeMetric, string> = {
  tasks: 'وظایف باز', finance: 'تراکنش‌ها', goals: 'اهداف', projects: 'پروژه‌ها',
  habits: 'عادت‌ها', daily: 'بلوک‌های هفتگی', workspace: 'صفحات شخصی',
};

interface DashboardData {
  todayGregorian: string;
  todayJalaliFull: string;
  todayWeekday: string;
  nowTimeTehran: string;
  todaySchedules: ScheduleBlock[];
  todayTasks: TaskItem[];
  overdueTasks: TaskItem[];
  urgentTasks: TaskItem[];
  nextTask: TaskItem | null;
  minutesUntilNextTask: number | null;
  todayDoneCount: number;
  todayRemainingCount: number;
  todayProgressPercent: number | null;
  nextReminder: { id: number; nextTriggerAt: string } | null;
  keyGoals: Array<{ id: number; title: string; category: string; importance: string }>;
  physicsCourse: {
    id: number;
    name: string;
    previousGrade: number | null;
    notes: string | null;
  } | null;
  directMessage: string;
}

export const DashboardPage: React.FC<{
  refreshKey: number;
  onNavigate: (page: AppPageId) => void;
  onRefresh: () => void;
  onOpenQuickTask?: () => void;
  onOpenChatWithPrompt?: (prompt: string) => void;
  personalization: Personalization | null;
}> = ({ refreshKey, onNavigate, onRefresh, onOpenQuickTask, onOpenChatWithPrompt, personalization }) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rescheduling, setRescheduling] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<DashboardData>('/api/dashboard');
      setData(res);
    } catch (err: unknown) {
      setError((err as Error).message || 'خطا در دریافت نمای کلی');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const markTaskDone = async (taskId: number) => {
    await apiFetch(`/api/tasks/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'done' }),
    });
    onRefresh();
    load();
  };

  const toggleTodayTask = async (task: TaskItem) => {
    const nextStatus = task.status === 'done' ? 'scheduled' : 'done';
    await apiFetch(`/api/tasks/${task.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus }),
    });
    onRefresh();
    load();
  };

  const snoozeTask = async (taskId: number, minutes: number) => {
    await apiFetch(`/api/tasks/${taskId}/snooze`, {
      method: 'POST',
      body: JSON.stringify({ minutes }),
    });
    load();
  };

  const handleRealisticReschedule = async () => {
    setRescheduling(true);
    try {
      await apiFetch('/api/tasks/reschedule-overdue', {
        method: 'POST',
        body: JSON.stringify({ apply: true }),
      });
      onRefresh();
      load();
    } finally {
      setRescheduling(false);
    }
  };

  if (loading) return <PageLoader label="در حال بارگذاری وضعیت امروز..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;
  if (!data) return null;

  return (
    <div className="space-y-4">
      {/* 1. Dark Editorial Overview Card */}
      <section className="card-dark rounded-[24px] p-4 space-y-3.5">
        <div className="flex items-center justify-between text-[11px] text-white/70">
          <span>{data.todayJalaliFull}</span>
          <span className="font-mono-nums text-[#22D3EE] font-bold">
            {toPersianDigits(data.nowTimeTehran)}
          </span>
        </div>

        <div className="space-y-1">
          <p className="text-sm font-extrabold text-white leading-6">
            {personalization?.home?.description ?? data.directMessage}
          </p>
          {(!personalization || 'tasks' in personalization.metrics) && <p className="text-xs text-white/70">
            انجام‌شده امروز: {toPersianDigits(data.todayDoneCount)} · باقی‌مانده:{' '}
            {toPersianDigits(data.todayRemainingCount)}
          </p>}
        </div>

        <button
          type="button"
          onClick={() =>
            onOpenChatWithPrompt
              ? onOpenChatWithPrompt('وضعیت امروز و کارهای مهمم رو بگو و اولویت‌بندی کن')
              : onNavigate('assistant')
          }
          className="w-full min-h-[42px] rounded-[14px] bg-white text-[#0E1116] text-xs font-extrabold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
        >
          <Bot className="w-4 h-4 text-[#0891B2]" aria-hidden="true" />
          <span>برنامه‌ریزی امروز با ایجنت</span>
        </button>
      </section>

      {personalization && Object.keys(personalization.metrics).length > 0 && (
        <div className="grid grid-cols-2 gap-2" aria-label="آمار نمای کلی">
          {(Object.entries(personalization.metrics) as [HomeMetric, number][]).map(([metric, count]) => (
            <button type="button" key={metric} onClick={() => onNavigate(metric)}
              className="card-surface min-h-14 rounded-xl p-3 text-start text-sm">
              {metricLabels[metric]} <strong className="block">{toPersianDigits(count)}</strong>
            </button>
          ))}
        </div>
      )}

      {/* 2. Physics 1 Priority Card */}
      {data.physicsCourse && (!personalization || personalization.sections.includes('university')) && (
        <section className="card-surface rounded-[22px] p-4 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#0E1116] min-w-0">
              <span className="w-7 h-7 rounded-[10px] icon-well-cyan flex items-center justify-center shrink-0">
                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
              <span className="truncate">اولویت تحصیلی: {data.physicsCourse.name}</span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('university')}
              className="text-[11px] font-bold text-[#0891B2] flex items-center gap-0.5 shrink-0 min-h-[32px]"
            >
              <span>مدیریت</span>
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          <p className="text-xs text-[#5B6475] leading-5">
            {data.physicsCourse.previousGrade != null
              ? `سابقه مردودی با نمره ${toPersianDigits(data.physicsCourse.previousGrade)} — پیگیری هفتگی برای قبولی ضروری است.`
              : data.physicsCourse.notes || 'پیگیری هفتگی برای قبولی ضروری است.'}
          </p>
        </section>
      )}

      {/* 3. Next Task */}
      {(!personalization || 'tasks' in personalization.metrics) && <section className="card-surface rounded-[22px] p-4 space-y-3">
        <div className="flex items-center justify-between text-xs text-[#5B6475]">
          <span className="font-bold">اولین وظیفه پیش رو</span>
          {data.minutesUntilNextTask !== null && (
            <span className="flex items-center gap-1 text-[#0891B2] font-bold font-mono-nums">
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{toPersianDigits(data.minutesUntilNextTask)} دقیقه دیگر</span>
            </span>
          )}
        </div>

        {data.nextTask ? (
          <div className="space-y-3">
            <div className="min-w-0">
              <p className="text-[15px] font-extrabold text-[#0E1116] truncate">
                {data.nextTask.title}
              </p>
              <p className="text-xs text-[#5B6475] mt-0.5 truncate">
                {data.nextTask.scheduledTime
                  ? `ساعت ${toPersianDigits(data.nextTask.scheduledTime)}`
                  : 'بدون ساعت مشخص'}
                {data.nextTask.category
                  ? ` · ${CATEGORY_LABELS[data.nextTask.category] || data.nextTask.category}`
                  : ''}
                {data.nextTask.priority
                  ? ` · اولویت ${PRIORITY_LABELS[data.nextTask.priority] || data.nextTask.priority}`
                  : ''}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => markTaskDone(data.nextTask!.id)}
                className="flex-1 min-h-[42px] rounded-[14px] btn-dark text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Check className="w-4 h-4 text-[#22D3EE]" aria-hidden="true" />
                <span>انجام شد</span>
              </button>
              <button
                type="button"
                onClick={() => snoozeTask(data.nextTask!.id, 10)}
                className="min-h-[42px] px-4 rounded-[14px] bg-[#F6F8FA] text-[#0E1116] text-xs font-bold shrink-0"
              >
                ۱۰د تعویق
              </button>
            </div>
          </div>
        ) : (
          <p className="text-xs text-[#5B6475]">
            وظیفه برنامه‌ریزی‌شده‌ای برای امروز در صف نیست.
          </p>
        )}
      </section>}

      {/* 4. Overdue Tasks */}
      {data.overdueTasks.length > 0 && (!personalization || 'tasks' in personalization.metrics) && (
        <section className="card-surface rounded-[22px] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-[#0E1116]">
              عقب‌افتاده‌ها ({toPersianDigits(data.overdueTasks.length)})
            </h3>
            <button
              type="button"
              onClick={handleRealisticReschedule}
              disabled={rescheduling}
              className="min-h-[34px] px-3 rounded-[12px] bg-[#ECFEFF] text-[#0891B2] text-xs font-bold flex items-center gap-1.5 shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{rescheduling ? 'در حال توزیع...' : 'توزیع هوشمند'}</span>
            </button>
          </div>
          <div className="space-y-2">
            {data.overdueTasks.slice(0, 4).map((t) => (
              <div
                key={t.id}
                className="rounded-[16px] bg-[#F6F8FA] p-3 flex items-center gap-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-[#0E1116] truncate">{t.title}</p>
                  <p className="text-[11px] text-[#5B6475] mt-0.5">
                    سررسید: {formatJalaliShort(t.dueDateGregorian)}
                    {t.scheduledTime ? ` · ${toPersianDigits(t.scheduledTime)}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => markTaskDone(t.id)}
                  className="min-h-[34px] px-3 rounded-[12px] bg-[#0E1116] text-white text-xs font-bold shrink-0"
                >
                  انجام شد
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 5. Today's Schedule & Tasks */}
      {(!personalization || 'tasks' in personalization.metrics || 'daily' in personalization.metrics || 'goals' in personalization.metrics) && <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-[16px] font-extrabold text-[#0E1116]">
              برنامه {data.todayWeekday}
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('daily')}
              className="text-[11px] font-bold text-[#0891B2]"
            >
              مشاهده برنامه هفتگی ←
            </button>
          </div>
          {onOpenQuickTask && (
            <button
              type="button"
              onClick={onOpenQuickTask}
              aria-label="ثبت وظیفه سریع"
              className="w-9 h-9 icon-well-dark flex items-center justify-center shrink-0"
            >
              <Plus className="w-4 h-4" />
            </button>
          )}
        </div>

        {data.todaySchedules.length === 0 && data.todayTasks.length === 0 ? (
          <div className="card-surface rounded-[20px] p-5 text-center text-xs text-[#5B6475]">
            برنامه زمانی ثابتی برای امروز ثبت نشده است.
          </div>
        ) : (
          <div className="space-y-2">
            {data.todaySchedules.map((s) => (
              <div
                key={`sched-${s.id}`}
                className="card-surface rounded-[20px] px-4 py-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-[#0E1116] truncate">{s.title}</p>
                  <p className="text-[11px] text-[#5B6475] truncate mt-0.5">
                    {s.isOnline ? 'آنلاین' : s.location || 'برنامه ثابت هفتگی'}
                    {s.note ? ` · ${s.note}` : ''}
                  </p>
                </div>
                <span className="text-xs font-extrabold text-[#0891B2] font-mono-nums shrink-0">
                  {toPersianDigits(s.startTime)}
                </span>
              </div>
            ))}

            {data.todayTasks.map((t) => {
              const isDone = t.status === 'done';
              return (
                <div
                  key={`task-${t.id}`}
                  className="card-surface rounded-[20px] px-4 py-3 flex items-center gap-3"
                >
                  <button
                    type="button"
                    onClick={() => toggleTodayTask(t)}
                    aria-label={`تغییر وضعیت ${t.title}`}
                    className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 transition-all ${
                      isDone
                        ? 'bg-[#0E1116] text-[#22D3EE]'
                        : 'bg-[#EDF1F5] text-[#8C96A6]'
                    }`}
                  >
                    <Check className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-sm font-bold truncate ${
                        isDone ? 'line-through text-[#8C96A6]' : 'text-[#0E1116]'
                      }`}
                    >
                      {t.title}
                    </p>
                    <p className="text-[11px] text-[#5B6475] truncate mt-0.5">
                      {CATEGORY_LABELS[t.category] || t.category} ·{' '}
                      {PRIORITY_LABELS[t.priority]}
                    </p>
                  </div>
                  <span className="text-xs font-bold text-[#0891B2] font-mono-nums shrink-0">
                    {t.scheduledTime ? toPersianDigits(t.scheduledTime) : 'امروز'}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>}

      {/* 6. Key Goals */}
      <div className="card-surface rounded-[22px] p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-[#0E1116] flex items-center gap-1.5">
            <Target className="w-4 h-4 text-[#0891B2]" aria-hidden="true" />
            <span>اهداف اصلی فعال</span>
          </h3>
          <button
            type="button"
            onClick={() => onNavigate('goals')}
            className="text-xs font-bold text-[#0891B2]"
          >
            همه اهداف
          </button>
        </div>
        <div className="space-y-2">
          {data.keyGoals.map((g) => (
            <div
              key={g.id}
              className="flex items-center justify-between gap-2 text-xs py-1"
            >
              <span className="font-semibold text-[#0E1116] truncate">{g.title}</span>
              <span className="text-[11px] font-bold text-[#5B6475] shrink-0">
                {g.importance === 'critical' ? 'حیاتی' : 'مهم'}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
