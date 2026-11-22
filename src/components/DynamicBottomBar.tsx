import React, { useState } from 'react';
import { ArrowUp, Bot, Check, ExternalLink, Sparkles, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { ACTION_TARGET_PAGE, executeProposedAction } from '../lib/agentActions';
import { AppPageId } from '../types/life';
import { ProposedAssistantAction } from '../utils/lifeLogic';

interface PageBarConfig {
  placeholder: string;
  quickLabel: string;
  quickPrompt: string;
}

const PAGE_BAR_CONFIG: Record<AppPageId, PageBarConfig> = {
  assistant: {
    placeholder: 'به ایجنت بگو چیکار کنه یا بپرس...',
    quickLabel: 'برنامه امروز',
    quickPrompt: 'برنامه امروز و کارهای عقب‌افتاده‌ام رو بچین',
  },
  daily: {
    placeholder: 'مثلاً فردا ۱۰ تا ۱۲ مطالعه فیزیک بذار...',
    quickLabel: 'چیدن هوشمند',
    quickPrompt: 'با توجه به کلاس‌ها و کارهای عقب‌افتاده، برنامه امروز و فردام رو بچین',
  },
  tasks: {
    placeholder: 'مثلاً فردا ۵ عصر حل تمرین فیزیک ثبت کن...',
    quickLabel: 'توزیع عقب‌افتاده',
    quickPrompt: 'کارهای عقب‌افتاده‌ام رو واقع‌بینانه روی روزهای آینده پخش کن',
  },
  habits: {
    placeholder: 'مثلاً عادت مطالعه روزانه بساز یا تیک بزن...',
    quickLabel: 'تحلیل عادت‌ها',
    quickPrompt: 'وضعیت پایبندی به عادت‌هام چطوره و چی رو باید بهتر کنم؟',
  },
  finance: {
    placeholder: 'مثلاً ۸۵ هزار تومن ناهار ثبت کن...',
    quickLabel: 'گزارش خرج',
    quickPrompt: 'جمع هزینه‌های این ماهم چقدره و کجاها بیشتر خرج کردم؟',
  },
  calendar: {
    placeholder: 'مثلاً دوشنبه ساعت ۱۴ جلسه تیم ثبت کن...',
    quickLabel: 'مرور هفته',
    quickPrompt: 'رویدادها و امتحان‌های پیش روم توی تقویم چی هستن؟',
  },
  university: {
    placeholder: 'مثلاً وضعیت فیزیک ۱ چطوره؟ یا تکلیف جدید...',
    quickLabel: 'وضعیت فیزیک ۱',
    quickPrompt: 'وضعیت درس فیزیک ۱، غیبت‌ها و تکالیف دانشگاهم چطوره؟',
  },
  goals: {
    placeholder: 'مثلاً هدف قبولی فیزیک ۱ با نمره بالای ۱۴ بذار...',
    quickLabel: 'اولویت اهداف',
    quickPrompt: 'روی کدوم هدفم الان باید بیشتر تمرکز کنم؟',
  },
  projects: {
    placeholder: 'مثلاً تسک جدید برای Plato Store اضافه کن...',
    quickLabel: 'مرور پروژه‌ها',
    quickPrompt: 'وضعیت پروژه‌های فعالم چطوره و گام بعدی چیه؟',
  },
  career: {
    placeholder: 'مثلاً یادگیری Server Actions در Next.js اضافه کن...',
    quickLabel: 'مسیر فرانت‌اند',
    quickPrompt: 'برای تبدیل شدن به فرانت‌اند کار حرفه‌ای قدم بعدی چیه؟',
  },
  lifestyle: {
    placeholder: 'مثلاً دیشب ۱ شب خوابیدم و ۸ بیدار شدم...',
    quickLabel: 'تحلیل خواب',
    quickPrompt: 'روند خواب و انرژیم در روزهای اخیر چطور بوده؟',
  },
  journal: {
    placeholder: 'یک خط بنویس تا تو ژورنال امروز ثبت بشه...',
    quickLabel: 'جمع‌بندی روز',
    quickPrompt: 'امروز چطور گذشت و نکته مهمش چی بود؟',
  },
  weekly: {
    placeholder: 'از ایجنت درباره عملکرد این هفته‌ات بپرس...',
    quickLabel: 'تحلیل هفته',
    quickPrompt: 'عملکرد این هفته‌ام رو صادقانه نقد کن و ۳ اولویت هفته بعد رو بگو',
  },
  dashboard: {
    placeholder: 'هر کاری داری به ایجنت بگو تا ثبت یا بررسی کنه...',
    quickLabel: 'چیدن امروز',
    quickPrompt: 'امروز دقیقاً چیکار کنم که عقب نمونم؟',
  },
  settings: {
    placeholder: 'سوالی درباره برنامه یا یادآورها داری بنویس...',
    quickLabel: 'گفتگو با ایجنت',
    quickPrompt: 'تنظیمات یادآوری و ساعت خوابم چطور هماهنگ بشن؟',
  },
};

export const DynamicBottomBar: React.FC<{
  activePage: AppPageId;
  onDataMutated: () => void;
  onNavigate: (page: AppPageId) => void;
  onOpenChatWithPrompt: (prompt: string) => void;
}> = ({ activePage, onDataMutated, onNavigate, onOpenChatWithPrompt }) => {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: 'applied' | 'reply' | 'error';
    message: string;
    targetPage?: AppPageId;
    originalPrompt?: string;
  } | null>(null);

  const cfg = PAGE_BAR_CONFIG[activePage] || PAGE_BAR_CONFIG.dashboard;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || busy) return;

    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{
        reply: string;
        proposedAction: ProposedAssistantAction | null;
      }>('/api/assistant/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: trimmed,
          history: [],
          activePage,
        }),
      });

      if (res.proposedAction) {
        const { targetPage } = await executeProposedAction(res.proposedAction);
        setText('');
        onDataMutated();
        setFeedback({
          kind: 'applied',
          message: res.proposedAction.summary,
          targetPage: targetPage || ACTION_TARGET_PAGE[res.proposedAction.type],
        });
      } else {
        setText('');
        setFeedback({
          kind: 'reply',
          message: res.reply,
          originalPrompt: trimmed,
        });
      }
    } catch (err: unknown) {
      setFeedback({
        kind: 'error',
        message: (err as Error).message || 'خطا در ارتباط با ایجنت.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex-none w-full max-w-md mx-auto px-3.5 pb-2.5 pt-1 pb-safe z-40 space-y-2">
      {/* Contextual feedback toast / compact AI answer banner */}
      {feedback && (
        <div
          className={`rounded-[20px] px-3.5 py-2.5 text-xs flex items-start justify-between gap-2.5 shadow-lg ${
            feedback.kind === 'error'
              ? 'bg-[#DC2626] text-white'
              : feedback.kind === 'applied'
                ? 'bg-[#0E1116] text-white'
                : 'bg-white text-[#0E1116] border border-[#E5EBF1]'
          }`}
        >
          <div className="min-w-0 flex-1 flex items-start gap-2">
            {feedback.kind === 'applied' ? (
              <span className="w-5 h-5 rounded-md bg-[#0891B2] text-white flex items-center justify-center shrink-0 mt-0.5">
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
            ) : (
              <span className="w-5 h-5 rounded-md bg-[#ECFEFF] text-[#0891B2] flex items-center justify-center shrink-0 mt-0.5">
                <Bot className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
            )}
            <div className="min-w-0 flex-1 space-y-1">
              <p className="leading-5 line-clamp-3 font-medium">
                {feedback.kind === 'applied' ? `ثبت شد: ${feedback.message}` : feedback.message}
              </p>
              {feedback.kind === 'applied' && feedback.targetPage && feedback.targetPage !== activePage && (
                <button
                  type="button"
                  onClick={() => {
                    const target = feedback.targetPage!;
                    setFeedback(null);
                    onNavigate(target);
                  }}
                  className="text-[11px] font-bold text-[#22D3EE] inline-flex items-center gap-1"
                >
                  <span>مشاهده در بخش مربوطه</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
              {feedback.kind === 'reply' && (
                <button
                  type="button"
                  onClick={() => {
                    const p = feedback.originalPrompt || cfg.quickPrompt;
                    setFeedback(null);
                    onOpenChatWithPrompt(p);
                  }}
                  className="text-[11px] font-bold text-[#0891B2] inline-flex items-center gap-1"
                >
                  <span>ادامه گفتگو با ایجنت</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="بستن پیام"
            className="w-6 h-6 rounded-lg flex items-center justify-center opacity-70 hover:opacity-100 shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Dynamic Contextual Action Bar (Replaces static bottom nav) */}
      <form
        onSubmit={handleSubmit}
        aria-label="نوار هوشمند متناسب با صفحه"
        className="floating-dock h-[56px] px-1.5 flex items-center gap-1.5"
      >
        <button
          type="button"
          onClick={() => onOpenChatWithPrompt(cfg.quickPrompt)}
          className="h-10 px-2.5 rounded-[18px] bg-[#ECFEFF] text-[#0891B2] text-[11px] font-extrabold flex items-center gap-1 shrink-0 active:scale-95 transition-transform"
        >
          <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="whitespace-nowrap">{cfg.quickLabel}</span>
        </button>

        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={cfg.placeholder}
          className="flex-1 min-w-0 bg-transparent h-10 px-1.5 text-xs text-[#0E1116] placeholder:text-[#8C96A6] focus:outline-none"
        />

        <button
          type="submit"
          disabled={busy || !text.trim()}
          aria-label="اجرا توسط ایجنت"
          className="w-10 h-10 rounded-[18px] bg-[#0E1116] text-white flex items-center justify-center shrink-0 disabled:opacity-35 active:scale-95 transition-transform"
        >
          <ArrowUp className="w-4 h-4" strokeWidth={2.5} aria-hidden="true" />
        </button>
      </form>
    </div>
  );
};
