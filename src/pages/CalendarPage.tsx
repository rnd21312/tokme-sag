import React, { useCallback, useEffect, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  addDaysGregorian,
  formatJalaliFull,
  getPersianDayOfWeek,
  getPersianWeekRange,
  getTehranTodayGregorian,
  gregorianStrToJalali,
  jalaliMonthLength,
  jalaliToGregorianStr,
  PERSIAN_MONTHS,
  PERSIAN_WEEKDAYS,
  toPersianDigits,
} from '../utils/jalali';
import { ScheduleBlock, TaskItem } from '../types/life';
import { ErrorBanner, PageLoader } from '../components/SectionState';

interface CalendarResponse {
  events: Array<{
    id: number;
    title: string;
    description: string | null;
    eventType: string;
    dateGregorian: string;
    startTime: string;
    endTime: string | null;
    recurrence: string;
  }>;
  schedules: ScheduleBlock[];
  tasks: TaskItem[];
  exams: Array<{
    id: number;
    title: string;
    examType: string;
    examDateGregorian: string | null;
    examTime: string | null;
  }>;
  projectDeadlines: Array<{
    id: number;
    name: string;
    deadlineGregorian: string | null;
  }>;
}

export const CalendarPage: React.FC<{ refreshKey: number }> = ({
  refreshKey,
}) => {
  const [data, setData] = useState<CalendarResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'daily' | 'weekly' | 'monthly'>('monthly');
  const [selectedDate, setSelectedDate] = useState(getTehranTodayGregorian());
  const [showAdd, setShowAdd] = useState(false);

  const [title, setTitle] = useState('');
  const [startTime, setStartTime] = useState('10:00');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<CalendarResponse>('/api/calendar');
      setData(res);
    } catch (err: unknown) {
      setError((err as Error).message || 'خطا در دریافت تقویم');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await apiFetch('/api/calendar', {
      method: 'POST',
      body: JSON.stringify({
        title: title.trim(),
        eventType: 'meeting',
        dateGregorian: selectedDate,
        startTime,
        recurrence: 'none',
      }),
    });
    setTitle('');
    setShowAdd(false);
    load();
  };

  const handleDeleteEvent = async (id: number) => {
    await apiFetch(`/api/calendar/${id}`, { method: 'DELETE' });
    load();
  };

  if (loading) return <PageLoader label="در حال بارگذاری تقویم شمسی..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;
  if (!data) return null;

  const getItemsForDate = (dateStr: string) => {
    const dow = getPersianDayOfWeek(dateStr);
    const items: Array<{
      key: string;
      time: string;
      title: string;
      kind: string;
      eventId?: number;
    }> = [];

    for (const s of data.schedules) {
      if (s.dayOfWeek === dow) {
        items.push({
          key: `sched-${s.id}`,
          time: s.startTime,
          title: s.title,
          kind: s.category === 'university' ? 'کلاس' : s.category === 'work' ? 'کار' : 'برنامه',
        });
      }
    }

    for (const ev of data.events) {
      const matches =
        ev.dateGregorian === dateStr ||
        ev.recurrence === 'daily' ||
        (ev.recurrence === 'weekly' && getPersianDayOfWeek(ev.dateGregorian) === dow);
      if (matches) {
        items.push({
          key: `ev-${ev.id}`,
          time: ev.startTime,
          title: ev.title,
          kind: 'رویداد',
          eventId: ev.id,
        });
      }
    }

    for (const t of data.tasks) {
      if (t.dueDateGregorian === dateStr && t.status !== 'cancelled') {
        items.push({
          key: `task-${t.id}`,
          time: t.scheduledTime || 'بدون ساعت',
          title: t.title,
          kind: 'وظیفه',
        });
      }
    }

    for (const ex of data.exams) {
      if (ex.examDateGregorian === dateStr) {
        items.push({
          key: `exam-${ex.id}`,
          time: ex.examTime || 'امتحان',
          title: ex.title,
          kind: 'امتحان',
        });
      }
    }

    for (const pr of data.projectDeadlines) {
      if (pr.deadlineGregorian === dateStr) {
        items.push({
          key: `proj-${pr.id}`,
          time: 'مهلت',
          title: `مهلت تحویل پروژه: ${pr.name}`,
          kind: 'پروژه',
        });
      }
    }

    return items.sort((a, b) => a.time.localeCompare(b.time));
  };

  const jalaliSelected = gregorianStrToJalali(selectedDate);
  const weekRange = getPersianWeekRange(selectedDate);
  const monthDaysCount = jalaliMonthLength(jalaliSelected.jy, jalaliSelected.jm);
  const firstDayOfMonthGreg = jalaliToGregorianStr(
    jalaliSelected.jy,
    jalaliSelected.jm,
    1
  );
  const firstMonthDow = getPersianDayOfWeek(firstDayOfMonthGreg);
  const selectedDayItems = getItemsForDate(selectedDate);

  return (
    <div className="space-y-4">
      <div className="card-surface rounded-[22px] p-4 flex items-center gap-3">
        <div className="w-10 h-10 icon-well-cyan flex items-center justify-center shrink-0">
          <CalendarDays className="w-5 h-5" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-extrabold text-[#0E1116] truncate">
            {formatJalaliFull(selectedDate)}
          </h2>
          <p className="text-[11px] text-[#5B6475]">
            {toPersianDigits(selectedDayItems.length)} برنامه ·{' '}
            {toPersianDigits(data.events.length)} رویداد ·{' '}
            {toPersianDigits(data.exams.length)} امتحان
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <div className="flex-1 grid grid-cols-3 gap-1 tabs-track">
          {(
            [
              ['daily', 'روزانه'],
              ['weekly', 'هفتگی'],
              ['monthly', 'ماهانه'],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => setViewMode(mode)}
              className={`min-h-[36px] text-xs font-semibold transition-all ${
                viewMode === mode ? 'tab-pill-active' : 'tab-pill-idle'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setShowAdd(!showAdd)}
          aria-label="افزودن رویداد جدید"
          className="w-10 h-10 icon-well-dark flex items-center justify-center shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {showAdd && (
        <form
          onSubmit={handleCreateEvent}
          className="card-surface rounded-[22px] p-4 space-y-2.5"
        >
          <input
            type="text"
            placeholder="عنوان رویداد یا جلسه..."
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="input-surface w-full min-h-[42px] rounded-2xl px-3.5 text-sm"
          />
          <div className="flex gap-2">
            <input
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              aria-label="ساعت شروع"
              className="input-surface flex-1 min-h-[40px] rounded-xl px-3 text-xs font-mono-nums"
            />
            <button
              type="submit"
              className="min-h-[40px] px-5 rounded-[14px] btn-dark text-xs font-bold"
            >
              ثبت
            </button>
          </div>
        </form>
      )}

      {viewMode === 'monthly' && (
        <div className="card-surface rounded-[24px] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <button
              type="button"
              aria-label="ماه قبل"
              onClick={() => {
                const prevJm = jalaliSelected.jm === 1 ? 12 : jalaliSelected.jm - 1;
                const prevJy = jalaliSelected.jm === 1 ? jalaliSelected.jy - 1 : jalaliSelected.jy;
                setSelectedDate(jalaliToGregorianStr(prevJy, prevJm, 1));
              }}
              className="w-9 h-9 flex items-center justify-center rounded-[12px] bg-[#F6F8FA] text-[#0E1116]"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <span className="text-sm font-extrabold text-[#0E1116]">
              {PERSIAN_MONTHS[jalaliSelected.jm - 1]} {toPersianDigits(jalaliSelected.jy)}
            </span>
            <button
              type="button"
              aria-label="ماه بعد"
              onClick={() => {
                const nextJm = jalaliSelected.jm === 12 ? 1 : jalaliSelected.jm + 1;
                const nextJy = jalaliSelected.jm === 12 ? jalaliSelected.jy + 1 : jalaliSelected.jy;
                setSelectedDate(jalaliToGregorianStr(nextJy, nextJm, 1));
              }}
              className="w-9 h-9 flex items-center justify-center rounded-[12px] bg-[#F6F8FA] text-[#0E1116]"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-[#8C96A6] pt-1">
            {['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'].map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-y-1.5 gap-x-1">
            {Array.from({ length: firstMonthDow }).map((_, i) => (
              <div key={`empty-${i}`} />
            ))}
            {Array.from({ length: monthDaysCount }, (_, idx) => {
              const day = idx + 1;
              const greg = jalaliToGregorianStr(jalaliSelected.jy, jalaliSelected.jm, day);
              const items = getItemsForDate(greg);
              const isSelected = greg === selectedDate;
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => setSelectedDate(greg)}
                  className="min-h-[42px] flex flex-col items-center justify-center gap-0.5"
                >
                  <span
                    className={`w-8 h-8 rounded-[12px] flex items-center justify-center text-xs tabular-nums transition-all ${
                      isSelected
                        ? 'bg-[#0E1116] text-white font-bold shadow-sm'
                        : 'text-[#0E1116] font-medium hover:bg-[#F6F8FA]'
                    }`}
                  >
                    {toPersianDigits(day)}
                  </span>
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      items.length > 0
                        ? isSelected
                          ? 'bg-[#06B6D4]'
                          : 'bg-[#0891B2]'
                        : 'bg-transparent'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {viewMode === 'weekly' && (
        <div className="card-surface rounded-[22px] p-2.5 grid grid-cols-7 gap-1">
          {weekRange.days.map((d, i) => {
            const j = gregorianStrToJalali(d);
            const isSelected = d === selectedDate;
            return (
              <button
                key={d}
                type="button"
                onClick={() => setSelectedDate(d)}
                className={`min-h-[58px] rounded-[14px] p-1 flex flex-col items-center justify-center gap-1 text-[11px] transition-all ${
                  isSelected
                    ? 'bg-[#0E1116] text-white font-bold'
                    : 'text-[#5B6475] hover:bg-[#F6F8FA]'
                }`}
              >
                <span>{PERSIAN_WEEKDAYS[i].slice(0, 1)}</span>
                <span className="tabular-nums font-bold">{toPersianDigits(j.jd)}</span>
              </button>
            );
          })}
        </div>
      )}

      {viewMode === 'daily' && (
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSelectedDate(addDaysGregorian(selectedDate, -1))}
            className="min-h-[40px] px-4 rounded-[14px] card-surface text-xs font-bold text-[#0E1116]"
          >
            روز قبل
          </button>
          <button
            type="button"
            onClick={() => setSelectedDate(getTehranTodayGregorian())}
            className="min-h-[40px] px-5 rounded-[14px] btn-dark text-xs font-bold"
          >
            امروز
          </button>
          <button
            type="button"
            onClick={() => setSelectedDate(addDaysGregorian(selectedDate, 1))}
            className="min-h-[40px] px-4 rounded-[14px] card-surface text-xs font-bold text-[#0E1116]"
          >
            روز بعد
          </button>
        </div>
      )}

      <div className="space-y-2">
        <h3 className="text-xs font-bold text-[#5B6475] px-1">
          برنامه‌های {formatJalaliFull(selectedDate)}
        </h3>
        {selectedDayItems.length === 0 ? (
          <div className="card-surface rounded-[20px] p-5 text-center text-xs text-[#5B6475]">
            موردی برای این روز ثبت نشده است.
          </div>
        ) : (
          <div className="space-y-2">
            {selectedDayItems.map((item) => (
              <div
                key={item.key}
                className="card-surface rounded-[20px] px-4 py-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-extrabold text-[#0E1116] truncate">
                    {item.title}
                  </p>
                  <p className="text-[11px] text-[#5B6475] mt-0.5">
                    {item.kind} · {toPersianDigits(item.time)}
                  </p>
                </div>
                {item.eventId && (
                  <button
                    type="button"
                    aria-label={`حذف ${item.title}`}
                    onClick={() => handleDeleteEvent(item.eventId!)}
                    className="w-8 h-8 rounded-[10px] bg-[#F6F8FA] flex items-center justify-center text-[#5B6475] hover:text-[#DC2626] shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
