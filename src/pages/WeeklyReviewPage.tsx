import React, { useCallback, useEffect, useState } from 'react';
import { BookmarkCheck, Bot, Zap } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatJalaliShort, formatToman, toPersianDigits } from '../utils/jalali';
import { ErrorBanner, PageLoader } from '../components/SectionState';

interface WeeklyReviewResponse {
  currentWeek: {
    startGregorian: string;
    endGregorian: string;
    startJalali: string;
    endJalali: string;
    tasksDone: number;
    tasksOverdue: number;
    tasksScheduledTotal: number;
    adherenceRate: number | null;
    attendancePresent: number;
    attendanceAbsent: number;
    habitLogsDone: number;
    weeklyExpenseToman: number | null;
    sleepStatus: string;
    bestPerformance: string;
    mainBottleneck: string;
    overdueCarryoverTitles: string[];
    topPriorities: string[];
    hasEnoughData: boolean;
  };
  pastReviews: Array<{
    id: number;
    weekStartGregorian: string;
    weekEndGregorian: string;
    topPriorities: string[];
    reflectionNote: string | null;
  }>;
}

export const WeeklyReviewPage: React.FC<{
  refreshKey: number;
  onOpenChatWithPrompt?: (prompt: string) => void;
}> = ({ refreshKey, onOpenChatWithPrompt }) => {
  const [data, setData] = useState<WeeklyReviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reflectionNote, setReflectionNote] = useState('');
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<WeeklyReviewResponse>('/api/reviews/weekly');
      setData(res);
    } catch (err: unknown) {
      setError((err as Error).message || 'خطا در محاسبه گزارش هفتگی');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const handleSaveReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    await apiFetch('/api/reviews/weekly', {
      method: 'POST',
      body: JSON.stringify({
        weekStartGregorian: data.currentWeek.startGregorian,
        weekEndGregorian: data.currentWeek.endGregorian,
        summaryJson: data.currentWeek,
        topPriorities: data.currentWeek.topPriorities,
        reflectionNote: reflectionNote || null,
      }),
    });
    setReflectionNote('');
    setSavedMsg('گزارش این هفته در تاریخچه ذخیره شد.');
    load();
  };

  if (loading) return <PageLoader label="در حال محاسبه گزارش هفتگی..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;
  if (!data) return null;

  const w = data.currentWeek;

  return (
    <div className="space-y-4">
      {/* Dark Hero Summary Card */}
      <div className="card-dark rounded-[24px] p-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-[14px] bg-[#0891B2] text-white flex items-center justify-center shrink-0">
            <Zap className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="text-[16px] font-extrabold text-white truncate">
              گزارش هفتگی
            </h2>
            <p className="text-[11px] text-white/70 mt-0.5 truncate">
              {w.startJalali} تا {w.endJalali}
              {w.adherenceRate !== null ? ` · پایبندی ${toPersianDigits(w.adherenceRate)}٪` : ''}
            </p>
          </div>
        </div>
        {onOpenChatWithPrompt && (
          <button
            type="button"
            onClick={() =>
              onOpenChatWithPrompt('عملکرد این هفته‌ام رو تحلیل کن و ۳ اولویت هفته بعد رو بچین')
            }
            className="h-9 px-3 rounded-[12px] bg-white text-[#0E1116] text-[11px] font-extrabold flex items-center gap-1 shrink-0"
          >
            <Bot className="w-3.5 h-3.5 text-[#0891B2]" aria-hidden="true" />
            <span>تحلیل ایجنت</span>
          </button>
        )}
      </div>

      {!w.hasEnoughData && (
        <div className="card-surface bg-[#ECFEFF] rounded-[20px] p-4 text-xs text-[#0E1116] leading-6">
          اطلاعات کافی برای تحلیل کامل این هفته ثبت نشده است. مقادیر زیر صرفاً بر اساس داده‌های واقعی موجود محاسبه شده‌اند.
        </div>
      )}

      {savedMsg && (
        <div className="card-surface bg-[#ECFEFF] text-xs text-[#0891B2] font-bold rounded-[18px] p-3.5">
          {savedMsg}
        </div>
      )}

      {/* 2-Column Editorial Metric Cards */}
      <div className="grid grid-cols-2 gap-3">
        <div className="card-surface rounded-[20px] p-3.5">
          <p className="text-[11px] font-medium text-[#5B6475]">وظایف انجام‌شده</p>
          <p className="text-base font-extrabold text-[#0E1116] mt-1 tabular-nums">
            {toPersianDigits(w.tasksDone)} از {toPersianDigits(w.tasksScheduledTotal)}
          </p>
        </div>
        <div className="card-surface rounded-[20px] p-3.5">
          <p className="text-[11px] font-medium text-[#5B6475]">حضور دانشگاه</p>
          <p className="text-sm font-extrabold text-[#0891B2] mt-1 tabular-nums">
            حاضر {toPersianDigits(w.attendancePresent)} · غایب {toPersianDigits(w.attendanceAbsent)}
          </p>
        </div>
        <div className="card-surface rounded-[20px] p-3.5">
          <p className="text-[11px] font-medium text-[#5B6475]">عادت‌های ثبت‌شده</p>
          <p className="text-sm font-extrabold text-[#0E1116] mt-1 tabular-nums">
            {toPersianDigits(w.habitLogsDone)} مورد
          </p>
        </div>
        <div className="card-surface rounded-[20px] p-3.5">
          <p className="text-[11px] font-medium text-[#5B6475]">هزینه هفته</p>
          <p className="text-sm font-extrabold text-[#0E1116] mt-1 tabular-nums">
            {formatToman(w.weeklyExpenseToman)}
          </p>
        </div>
      </div>

      <div className="card-surface rounded-[22px] p-4 space-y-3 text-xs leading-6">
        <div>
          <p className="text-[#5B6475]">بهترین عملکرد هفته</p>
          <p className="text-[#0E1116] font-bold">{w.bestPerformance}</p>
        </div>
        <div className="pt-2 border-t border-[#EDF1F5]">
          <p className="text-[#5B6475]">مهم‌ترین گلوگاه هفته</p>
          <p className="text-[#0E1116] font-bold">{w.mainBottleneck}</p>
        </div>
        <div className="pt-2 border-t border-[#EDF1F5]">
          <p className="text-[#5B6475]">وضعیت خواب</p>
          <p className="text-[#0E1116] font-medium">{w.sleepStatus}</p>
        </div>
      </div>

      <div className="card-surface rounded-[22px] p-4 space-y-2.5">
        <h3 className="text-sm font-extrabold text-[#0E1116]">
          سه اولویت اصلی هفته آینده
        </h3>
        <ol className="space-y-1.5 text-xs text-[#0E1116] list-decimal list-inside leading-6">
          {w.topPriorities.map((p, i) => (
            <li key={i}>{p}</li>
          ))}
        </ol>
      </div>

      <form onSubmit={handleSaveReview} className="space-y-2.5">
        <input
          type="text"
          placeholder="یک خط جمع‌بندی شخصی از این هفته (اختیاری)..."
          value={reflectionNote}
          onChange={(e) => setReflectionNote(e.target.value)}
          className="input-surface w-full min-h-[46px] rounded-[18px] px-4 text-xs text-[#0E1116]"
        />
        <button
          type="submit"
          className="w-full min-h-[46px] rounded-[18px] btn-dark text-xs font-bold flex items-center justify-center gap-1.5"
        >
          <BookmarkCheck className="w-4 h-4 text-[#22D3EE]" aria-hidden="true" />
          <span>بایگانی گزارش این هفته</span>
        </button>
      </form>

      {data.pastReviews.length > 0 && (
        <div className="space-y-2 pt-1">
          <h3 className="text-xs font-bold text-[#5B6475] px-1">
            گزارش‌های بایگانی‌شده
          </h3>
          {data.pastReviews.map((rev) => (
            <div
              key={rev.id}
              className="card-surface rounded-[20px] p-3.5 text-xs space-y-1"
            >
              <p className="text-[#0E1116] font-bold">
                {formatJalaliShort(rev.weekStartGregorian)} تا{' '}
                {formatJalaliShort(rev.weekEndGregorian)}
              </p>
              {rev.reflectionNote && (
                <p className="text-[#5B6475]">{rev.reflectionNote}</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
