import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Bot,
  Briefcase,
  Check,
  Clock,
  GraduationCap,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  formatJalaliFull,
  getPersianDayOfWeek,
  getTehranTodayGregorian,
  PERSIAN_WEEKDAYS,
  toPersianDigits,
} from '../utils/jalali';
import { ScheduleBlock, TaskItem } from '../types/life';
import { ErrorBanner, PageLoader } from '../components/SectionState';
import type { WeeklyDraft } from '../types/personalization';

const CATEGORY_ICON: Record<
  string,
  React.ComponentType<{ className?: string; strokeWidth?: number }>
> = {
  university: GraduationCap,
  work: Briefcase,
  personal: BookOpen,
  free: Clock,
};

const CATEGORY_LABEL: Record<string, string> = {
  university: 'دانشگاه',
  work: 'کار',
  personal: 'شخصی',
  free: 'زمان آزاد',
};

export const DailyPlanPage: React.FC<{
  refreshKey: number;
  onRefresh?: () => void;
  onOpenChatWithPrompt?: (prompt: string) => void;
}> = ({ refreshKey, onRefresh, onOpenChatWithPrompt }) => {
  const [schedules, setSchedules] = useState<ScheduleBlock[]>([]);
  const [draft, setDraft] = useState<(WeeklyDraft & { turnId: number | null }) | null>(null);
  const [draftError, setDraftError] = useState('');
  const [editingDraft, setEditingDraft] = useState<number | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [selectedDay, setSelectedDay] = useState<number>(() =>
    getPersianDayOfWeek(getTehranTodayGregorian())
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [movingBlockId, setMovingBlockId] = useState<number | null>(null);
  const [showManual, setShowManual] = useState(false);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('university');
  const [startTime, setStartTime] = useState('08:00');
  const [endTime, setEndTime] = useState('');
  const [isOnline, setIsOnline] = useState(false);

  const today = getTehranTodayGregorian();
  const todayDow = getPersianDayOfWeek(today);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [schedRes, taskRes, draftRes] = await Promise.all([
        apiFetch<ScheduleBlock[]>('/api/schedule'),
        apiFetch<TaskItem[]>('/api/tasks'),
        apiFetch<(WeeklyDraft & { turnId: number | null }) | null>('/api/schedule/draft'),
      ]);
      setDraft(draftRes);
      setSchedules(Array.isArray(schedRes) ? schedRes : []);
      setTasks(Array.isArray(taskRes) ? taskRes : []);
    } catch (err: unknown) {
      setError((err as Error).message || 'خطا در دریافت برنامه روزانه');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const handleQuickPreset = async (
    presetTitle: string,
    presetCat: string,
    presetStart: string,
    presetEnd: string
  ) => {
    await apiFetch('/api/schedule', {
      method: 'POST',
      body: JSON.stringify({
        title: presetTitle,
        category: presetCat,
        dayOfWeek: selectedDay,
        startTime: presetStart,
        endTime: presetEnd,
        isOnline: false,
      }),
    });
    onRefresh?.();
    load();
  };

  const handleAddBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await apiFetch('/api/schedule', {
      method: 'POST',
      body: JSON.stringify({
        title: title.trim(),
        category,
        dayOfWeek: selectedDay,
        startTime,
        endTime: endTime || null,
        isOnline,
      }),
    });
    setTitle('');
    setEndTime('');
    setShowManual(false);
    onRefresh?.();
    load();
  };

  const handleDeleteBlock = async (id: number) => {
    await apiFetch(`/api/schedule/${id}`, { method: 'DELETE' });
    onRefresh?.();
    load();
  };

  const handleMoveDay = async (blockId: number, nextDay: number) => {
    await apiFetch(`/api/schedule/${blockId}`, {
      method: 'PATCH',
      body: JSON.stringify({ dayOfWeek: nextDay }),
    });
    setMovingBlockId(null);
    onRefresh?.();
    load();
  };

  const toggleDayTask = async (task: TaskItem) => {
    await apiFetch(`/api/tasks/${task.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: task.status === 'done' ? 'scheduled' : 'done' }),
    });
    onRefresh?.();
    load();
  };

  if (loading) return <PageLoader label="در حال بارگذاری برنامه هفتگی..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;

  const daySchedules = schedules
    .filter((s) => s.dayOfWeek === selectedDay && s.isActive)
    .sort((a, b) => a.startTime.localeCompare(b.startTime));

  const dayTasks =
    selectedDay === todayDow
      ? tasks
          .filter((t) => t.dueDateGregorian === today && t.status !== 'cancelled')
          .sort((a, b) =>
            (a.scheduledTime || '99:99').localeCompare(b.scheduledTime || '99:99')
          )
      : [];

  const countsByDay = PERSIAN_WEEKDAYS.map(
    (_, idx) => schedules.filter((s) => s.dayOfWeek === idx && s.isActive).length
  );
  const maxDayCount = Math.max(1, ...countsByDay);
  const firstUpcoming = daySchedules[0];
  const draftBlocks = draft?.blocks.map((block, index) => ({ ...block, index })).filter((block) =>
    (block.dayOfWeek === null || block.dayOfWeek === selectedDay) && (block.tentative || block.dayOfWeek === null || !block.startTime)) ?? [];

  return (
    <div className="space-y-4">
      {draft && (draftBlocks.length > 0 || draft.habits.length > 0 || draft.goals.length > 0) && (
        <details className="card-surface rounded-[22px] p-4 text-sm" open={draftBlocks.length > 0}>
          <summary className="cursor-pointer font-bold">پیش‌نویس و پیشنهادهای هفتگی</summary>
          <ul className="mt-3 space-y-2">
            {draftBlocks.map((block) => (
              <li className="space-y-1 break-words" key={block.index}>
                {block.title} · {block.tentative ? 'نیازمند تأیید' : 'شناور'}
                {block.startTime && ` · ${toPersianDigits(block.startTime)}${block.endTime ? ` تا ${toPersianDigits(block.endTime)}` : ' به بعد'}`}
                {draft.turnId && editingDraft !== block.index && <button type="button" className="block min-h-11 font-bold text-[#0E6575]"
                  onClick={() => { setDraftError(''); setEditingDraft(block.index); }}>تعیین زمان و ثبت</button>}
                {editingDraft === block.index && <form className="grid grid-cols-2 gap-2" onSubmit={async (event) => {
                  event.preventDefault();
                  if (savingDraft) return;
                  const values = new FormData(event.currentTarget);
                  setSavingDraft(true);
                  setDraftError('');
                  try {
                    await apiFetch(`/api/schedule/draft/${draft.turnId}/blocks/${block.index}/confirm`, {
                      method: 'POST', body: JSON.stringify({ dayOfWeek: Number(values.get('day')),
                        startTime: values.get('start'), endTime: values.get('end') }),
                    });
                    setEditingDraft(null);
                    if (onRefresh) onRefresh(); else void load();
                  } catch (error) {
                    setDraftError(error instanceof Error ? error.message : 'ثبت بلوک انجام نشد.');
                  } finally { setSavingDraft(false); }
                }}>
                  <label className="col-span-2">روز <select name="day" defaultValue={block.dayOfWeek ?? selectedDay} className="input-surface min-h-11 w-full rounded-lg px-2">
                    {PERSIAN_WEEKDAYS.map((name, day) => <option key={name} value={day}>{name}</option>)}
                  </select></label>
                  <label>شروع <input required type="time" name="start" defaultValue={block.startTime ?? ''} className="input-surface min-h-11 w-full rounded-lg px-2" /></label>
                  <label>پایان اختیاری <input type="time" name="end" defaultValue={block.endTime ?? ''} className="input-surface min-h-11 w-full rounded-lg px-2" /></label>
                  {draftError && <p role="alert" className="col-span-2 text-red-700">{draftError}</p>}
                  <button type="submit" disabled={savingDraft} className="btn-dark min-h-11 rounded-lg">ثبت در برنامه</button>
                  <button type="button" disabled={savingDraft} onClick={() => setEditingDraft(null)} className="min-h-11">لغو</button>
                </form>}
              </li>
            ))}
            {draft.habits.map((habit) => <li key={`habit:${habit}`} className="break-words">عادت پیشنهادی · {habit}</li>)}
            {draft.goals.map((goal) => <li key={`goal:${goal}`} className="break-words">هدف هفتگی پیشنهادی · {goal}</li>)}
          </ul>
        </details>
      )}
      {/* Editorial Top Header */}
      <div className="flex items-end justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[20px] font-extrabold text-[#0E1116] tracking-tight">
            برنامه {PERSIAN_WEEKDAYS[selectedDay]}
          </h2>
          <p className="text-xs text-[#5B6475] mt-0.5">{formatJalaliFull(today)}</p>
        </div>
        <button
          type="button"
          onClick={() => setShowManual(!showManual)}
          className="h-9 px-3 rounded-[14px] bg-white border border-[#E5EBF1] text-[#0E1116] text-[11px] font-bold flex items-center gap-1 shrink-0"
        >
          <Plus className="w-3.5 h-3.5 text-[#0891B2]" aria-hidden="true" />
          <span>بلوک دستی</span>
        </button>
      </div>

      {/* Horizontal Weekday Chips */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {PERSIAN_WEEKDAYS.map((name, idx) => {
          const active = selectedDay === idx;
          const isToday = idx === todayDow;
          return (
            <button
              key={name}
              type="button"
              onClick={() => setSelectedDay(idx)}
              className={`min-h-[38px] px-3.5 rounded-[14px] text-xs font-bold whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-all ${
                active
                  ? 'bg-[#0E1116] text-white shadow-sm'
                  : 'bg-white text-[#5B6475] border border-[#E5EBF1]'
              }`}
            >
              {isToday && (
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    active ? 'bg-[#22D3EE]' : 'bg-[#0891B2]'
                  }`}
                />
              )}
              <span>{name}</span>
            </button>
          );
        })}
      </div>

      {/* Featured Split Hero Card (Matches reference split card composition) */}
      <section className="card-surface rounded-[24px] overflow-hidden grid grid-cols-[1.3fr_1fr] min-h-[144px]">
        <div className="p-4 flex flex-col justify-between gap-2.5 min-w-0">
          <div className="space-y-1">
            <p className="text-[15px] font-extrabold text-[#0E1116] truncate">
              {selectedDay === todayDow ? 'تمرکز امروز شما' : `نمای ${PERSIAN_WEEKDAYS[selectedDay]}`}
            </p>
            <ul className="space-y-0.5 text-[11px] text-[#5B6475]">
              <li>
                • {toPersianDigits(daySchedules.length)} بلوک ثابت
                {dayTasks.length > 0 ? ` · ${toPersianDigits(dayTasks.length)} کار امروز` : ''}
              </li>
              <li className="truncate">
                •{' '}
                {firstUpcoming
                  ? `شروع از ${toPersianDigits(firstUpcoming.startTime)} (${firstUpcoming.title})`
                  : 'روز سبک و مناسب مطالعه یا پروژه'}
              </li>
            </ul>
          </div>

          <button
            type="button"
            onClick={() =>
              onOpenChatWithPrompt?.(
                `برنامه روز ${PERSIAN_WEEKDAYS[selectedDay]} من رو با توجه به کلاس‌ها و اولویت‌ها بچین`
              )
            }
            className="h-9 px-3.5 rounded-[12px] bg-[#0E1116] text-white text-[11px] font-bold inline-flex items-center justify-center gap-1.5 self-start active:scale-95 transition-transform"
          >
            <Bot className="w-3.5 h-3.5 text-[#22D3EE]" aria-hidden="true" />
            <span>چیدن با ایجنت</span>
          </button>
        </div>

        {/* Soft Cyan-Ice Editorial Geometric Artwork */}
        <div className="relative bg-gradient-to-br from-[#ECFEFF] via-[#CFFAFE]/70 to-white flex items-center justify-center overflow-hidden">
          <svg
            viewBox="0 0 160 150"
            className="w-full h-full object-cover"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="skyFade" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#ECFEFF" />
                <stop offset="100%" stopColor="#A5F3FC" stopOpacity="0.45" />
              </linearGradient>
            </defs>
            <rect width="160" height="150" fill="url(#skyFade)" />
            <circle cx="110" cy="42" r="26" fill="#FFFFFF" fillOpacity="0.85" />
            <path
              d="M0 118 Q 48 82, 92 106 T 160 90 L 160 150 L 0 150 Z"
              fill="#0891B2"
              fillOpacity="0.16"
            />
            <path
              d="M16 150 L 58 64 L 102 150 Z"
              fill="#0E1116"
              fillOpacity="0.82"
            />
            <path
              d="M72 150 L 114 82 L 154 150 Z"
              fill="#0891B2"
              fillOpacity="0.65"
            />
          </svg>
        </div>
      </section>

      {/* 2-Column Editorial Card Grid: Weekly Load + 1-Tap Quick Add */}
      <section className="grid grid-cols-2 gap-3">
        {/* Card 1: Interactive 7-Day Load Bars */}
        <div className="card-surface rounded-[22px] p-3.5 flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-[#0E1116]">تراکم هفته</span>
            <span className="text-[11px] font-bold text-[#0891B2] tabular-nums">
              {toPersianDigits(schedules.filter((s) => s.isActive).length)} بلوک
            </span>
          </div>
          <div className="grid grid-cols-7 gap-1 items-end h-12 pt-1">
            {PERSIAN_WEEKDAYS.map((d, idx) => {
              const count = countsByDay[idx];
              const pct = count === 0 ? 14 : Math.max(28, Math.round((count / maxDayCount) * 100));
              const active = idx === selectedDay;
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => setSelectedDay(idx)}
                  aria-label={`انتخاب ${d}`}
                  className="flex flex-col items-center justify-end gap-1 h-full"
                >
                  <span
                    className={`w-full rounded-[6px] transition-all ${
                      active
                        ? 'bg-[#0E1116]'
                        : idx === todayDow
                          ? 'bg-[#06B6D4]'
                          : 'bg-[#DCE4EC]'
                    }`}
                    style={{ height: `${pct}%` }}
                  />
                  <span className="text-[9px] font-bold text-[#5B6475]">
                    {d.slice(0, 1)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Card 2: Zero-Form 1-Tap Quick Block Presets */}
        <div className="card-surface rounded-[22px] p-3.5 flex flex-col justify-between gap-2">
          <span className="text-xs font-extrabold text-[#0E1116] flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5 text-[#0891B2]" aria-hidden="true" />
            <span>افزودن ۱ لمسی</span>
          </span>
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => handleQuickPreset('مرور فیزیک ۱', 'university', '16:00', '17:30')}
              className="w-full min-h-[30px] px-2.5 rounded-[10px] bg-[#F6F8FA] text-[11px] font-bold text-[#0E1116] text-right truncate hover:bg-[#ECFEFF]"
            >
              + مرور فیزیک ۱
            </button>
            <button
              type="button"
              onClick={() => handleQuickPreset('تمرین Next.js و پروژه', 'work', '19:00', '20:30')}
              className="w-full min-h-[30px] px-2.5 rounded-[10px] bg-[#F6F8FA] text-[11px] font-bold text-[#0E1116] text-right truncate hover:bg-[#ECFEFF]"
            >
              + کدنویسی Next.js
            </button>
          </div>
        </div>
      </section>

      {/* Optional Manual Add Disclosure (Zero forced form upfront) */}
      {showManual && (
        <form
          onSubmit={handleAddBlock}
          className="card-surface rounded-[22px] p-4 space-y-2.5"
        >
          <p className="text-xs font-extrabold text-[#0E1116]">
            افزودن بلوک برای {PERSIAN_WEEKDAYS[selectedDay]}
          </p>
          <input
            type="text"
            placeholder="عنوان کلاس یا مطالعه..."
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="input-surface w-full min-h-[42px] rounded-2xl px-3.5 text-sm"
          />
          <div className="grid grid-cols-3 gap-2">
            <input
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              aria-label="ساعت شروع"
              className="input-surface w-full min-h-[40px] rounded-xl px-2 text-xs font-mono-nums"
            />
            <input
              type="time"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              aria-label="ساعت پایان"
              className="input-surface w-full min-h-[40px] rounded-xl px-2 text-xs font-mono-nums"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              aria-label="دسته"
              className="input-surface w-full min-h-[40px] rounded-xl px-2 text-xs"
            >
              <option value="university">دانشگاه</option>
              <option value="work">کار</option>
              <option value="personal">شخصی</option>
              <option value="free">آزاد</option>
            </select>
          </div>
          <div className="flex items-center justify-between gap-2 pt-1">
            <label className="flex items-center gap-1.5 text-xs text-[#0E1116]">
              <input
                type="checkbox"
                checked={isOnline}
                onChange={(e) => setIsOnline(e.target.checked)}
                className="w-4 h-4 accent-[#0891B2]"
              />
              <span>آنلاین</span>
            </label>
            <button
              type="submit"
              className="min-h-[40px] px-5 rounded-[14px] btn-dark text-xs font-bold"
            >
              ذخیره
            </button>
          </div>
        </form>
      )}

      {/* Clean 56x56 Squircle-Thumbnail Timeline Cards (Reference List Pattern) */}
      <section className="space-y-2.5">
        <h3 className="text-xs font-extrabold text-[#5B6475] px-1">
          برنامه زمانی {PERSIAN_WEEKDAYS[selectedDay]}
        </h3>

        {daySchedules.length === 0 && dayTasks.length === 0 ? (
          <div className="card-surface rounded-[22px] p-5 text-center text-xs text-[#5B6475]">
            بلوک ثابتی برای {PERSIAN_WEEKDAYS[selectedDay]} نیست. از کادر پایین بنویس تا ایجنت اضافه کند.
          </div>
        ) : (
          <div className="space-y-2.5">
            {daySchedules.map((block) => {
              const Icon = CATEGORY_ICON[block.category] || Clock;
              const isMoving = movingBlockId === block.id;
              return (
                <div
                  key={block.id}
                  className="card-surface rounded-[22px] p-3 space-y-2.5"
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-14 h-14 rounded-[16px] flex items-center justify-center shrink-0 ${
                        block.category === 'university'
                          ? 'bg-[#ECFEFF] text-[#0891B2]'
                          : block.category === 'work'
                            ? 'bg-[#0E1116] text-white'
                            : 'bg-[#F0F4F8] text-[#0E1116]'
                      }`}
                    >
                      <Icon className="w-6 h-6" strokeWidth={1.9} aria-hidden="true" />
                    </div>

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-sm font-extrabold text-[#0E1116] truncate">
                        {block.title}
                      </p>
                      <p className="text-[11px] text-[#5B6475] truncate">
                        • {toPersianDigits(block.startTime)}
                        {block.endTime ? ` تا ${toPersianDigits(block.endTime)}` : ''} ·{' '}
                        {block.isOnline ? 'آنلاین' : block.location || CATEGORY_LABEL[block.category] || 'ثابت'}
                      </p>
                      {block.note && (
                        <p className="text-[11px] text-[#8C96A6] truncate">
                          • {block.note}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleDeleteBlock(block.id)}
                        aria-label={`حذف ${block.title}`}
                        className="w-8 h-8 rounded-[10px] bg-[#F6F8FA] text-[#5B6475] hover:text-[#DC2626] flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setMovingBlockId(isMoving ? null : block.id)}
                        className="text-[10px] font-bold text-[#0891B2] px-1.5 py-0.5"
                      >
                        {isMoving ? 'بستن' : 'تغییر روز'}
                      </button>
                    </div>
                  </div>

                  {isMoving && (
                    <div className="flex gap-1 overflow-x-auto pt-1 border-t border-[#EDF1F5] no-scrollbar">
                      {PERSIAN_WEEKDAYS.map((d, i) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => handleMoveDay(block.id, i)}
                          className={`min-h-[30px] px-2.5 rounded-[10px] text-[10px] font-bold shrink-0 ${
                            i === block.dayOfWeek
                              ? 'bg-[#0E1116] text-white'
                              : 'bg-[#F6F8FA] text-[#5B6475]'
                          }`}
                        >
                          {d}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {dayTasks.map((t) => {
              const isDone = t.status === 'done';
              return (
                <div
                  key={t.id}
                  className="card-surface rounded-[22px] p-3 flex items-center gap-3"
                >
                  <button
                    type="button"
                    onClick={() => toggleDayTask(t)}
                    aria-label={`تغییر وضعیت ${t.title}`}
                    className={`w-14 h-14 rounded-[16px] flex items-center justify-center shrink-0 transition-all ${
                      isDone
                        ? 'bg-[#0E1116] text-[#22D3EE]'
                        : 'bg-[#F0F4F8] text-[#8C96A6]'
                    }`}
                  >
                    <Check className="w-6 h-6" strokeWidth={2.3} aria-hidden="true" />
                  </button>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p
                      className={`text-sm font-extrabold truncate ${
                        isDone ? 'line-through text-[#8C96A6]' : 'text-[#0E1116]'
                      }`}
                    >
                      {t.title}
                    </p>
                    <p className="text-[11px] text-[#5B6475]">
                      • وظیفه امروز ·{' '}
                      {t.scheduledTime ? toPersianDigits(t.scheduledTime) : 'بدون ساعت'}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
