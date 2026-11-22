import React, { useState } from 'react';
import { Clock, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { addDaysGregorian, formatJalaliFull, getTehranTodayGregorian } from '../utils/jalali';
import { CircularTimePicker } from './CircularTimePicker';

interface QuickTaskModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}

export const QuickTaskModal: React.FC<QuickTaskModalProps> = ({
  open,
  onClose,
  onCreated,
}) => {
  const today = getTehranTodayGregorian();
  const [title, setTitle] = useState('');
  const [dueDateGregorian, setDueDateGregorian] = useState(today);
  const [scheduledTime, setScheduledTime] = useState('');
  const [showClock, setShowClock] = useState(false);
  const [priority, setPriority] = useState<'urgent' | 'high' | 'medium'>('high');
  const [category, setCategory] = useState('university');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const dayChips = [
    { label: 'امروز', value: today },
    { label: 'فردا', value: addDaysGregorian(today, 1) },
    { label: 'پس‌فردا', value: addDaysGregorian(today, 2) },
  ];

  const categoryChips = [
    { id: 'university', label: 'دانشگاه' },
    { id: 'work', label: 'کار' },
    { id: 'project', label: 'پروژه' },
    { id: 'personal', label: 'شخصی' },
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('عنوان کار را بنویسید.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const effectiveTime = showClock && scheduledTime ? scheduledTime : null;
      await apiFetch('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          dueDateGregorian,
          scheduledTime: effectiveTime,
          estimatedMinutes: 45,
          priority,
          category,
          activeFollowUp: true,
          enableReminder: Boolean(effectiveTime),
        }),
      });
      setTitle('');
      setScheduledTime('');
      setShowClock(false);
      onCreated();
      onClose();
    } catch (err: unknown) {
      setError((err as Error).message || 'خطا در ثبت وظیفه');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0E1116]/40 backdrop-blur-xs flex items-end justify-center"
      role="dialog"
      aria-modal="true"
      aria-label="ثبت سریع کار جدید"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md max-h-[88dvh] overflow-y-auto overscroll-contain bg-white rounded-t-[28px] shadow-2xl px-5 pt-4 pb-6 space-y-4"
      >
        <div className="mx-auto w-10 h-1 rounded-full bg-[#E5EBF1]" />
        <div className="flex items-center justify-between">
          <h2 className="text-base font-extrabold text-[#0E1116]">
            ثبت سریع با یک خط
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="w-9 h-9 icon-well-soft flex items-center justify-center text-[#5B6475]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="text-xs text-[#B91C1C] bg-[#FEF2F2] rounded-[16px] p-3">
            {error}
          </div>
        )}

        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="مثلاً: مرور فصل ۲ فیزیک ۱..."
          className="input-surface w-full min-h-[48px] rounded-[18px] px-4 text-sm text-[#0E1116]"
          autoFocus
        />

        {/* Zero-friction 1-tap chips: Day + Priority + Category */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {dayChips.map((chip) => (
              <button
                key={chip.value}
                type="button"
                onClick={() => setDueDateGregorian(chip.value)}
                className={`min-h-[36px] px-3.5 rounded-[14px] text-xs font-bold shrink-0 transition-all ${
                  dueDateGregorian === chip.value
                    ? 'bg-[#0E1116] text-white'
                    : 'bg-[#F6F8FA] text-[#5B6475]'
                }`}
              >
                {chip.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                if (!scheduledTime) setScheduledTime('17:00');
                setShowClock(!showClock);
              }}
              className={`min-h-[36px] px-3.5 rounded-[14px] text-xs font-bold flex items-center gap-1.5 shrink-0 mr-auto transition-all ${
                showClock
                  ? 'bg-[#0891B2] text-white'
                  : 'bg-[#ECFEFF] text-[#0891B2]'
              }`}
            >
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{showClock && scheduledTime ? scheduledTime : 'ساعت یادآور'}</span>
            </button>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {categoryChips.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategory(c.id)}
                  className={`min-h-[34px] px-3 rounded-[12px] text-[11px] font-bold shrink-0 transition-all ${
                    category === c.id
                      ? 'bg-[#0E1116] text-white'
                      : 'bg-[#F6F8FA] text-[#5B6475]'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setPriority(priority === 'urgent' ? 'high' : 'urgent')}
              className={`min-h-[34px] px-3 rounded-[12px] text-[11px] font-bold shrink-0 transition-all ${
                priority === 'urgent'
                  ? 'bg-[#0891B2] text-white'
                  : 'bg-[#F6F8FA] text-[#5B6475]'
              }`}
            >
              {priority === 'urgent' ? 'فوری' : 'عادی'}
            </button>
          </div>
        </div>

        {showClock && (
          <div className="rounded-[22px] bg-[#F6F8FA] p-3">
            <CircularTimePicker
              value={scheduledTime || '17:00'}
              onChange={(val) => setScheduledTime(val)}
              label={formatJalaliFull(dueDateGregorian)}
            />
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full min-h-[48px] rounded-[20px] btn-dark text-sm font-bold disabled:opacity-50"
        >
          {submitting ? 'در حال ثبت...' : 'ثبت سریع'}
        </button>
      </form>
    </div>
  );
};
