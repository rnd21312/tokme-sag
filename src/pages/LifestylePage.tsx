import React, { useCallback, useEffect, useState } from 'react';
import { Moon, Plus, Sparkles } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatJalaliShort, getTehranTodayGregorian, toPersianDigits } from '../utils/jalali';
import { ErrorBanner, PageLoader } from '../components/SectionState';

interface LifestyleResponse {
  logs: Array<{
    id: number;
    dateGregorian: string;
    sleepTime: string | null;
    wakeTime: string | null;
    sleepQuality: number | null;
    energyLevel: number | null;
    mood: string | null;
    physicalActivityMinutes: number | null;
    walked: boolean | null;
    cigarettesCount: number | null;
    note: string | null;
  }>;
  sleepAnalysis: {
    status: string;
    avgWakeMinutes: number | null;
    lateNightsCount: number;
    advice: string;
  };
}

export const LifestylePage: React.FC<{ refreshKey: number }> = ({
  refreshKey,
}) => {
  const [data, setData] = useState<LifestyleResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [showManual, setShowManual] = useState(false);
  const [wakeStatus, setWakeStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  const [sleepTime, setSleepTime] = useState('00:00');
  const [wakeTime, setWakeTime] = useState('07:30');
  const [energyLevel, setEnergyLevel] = useState('4');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<LifestyleResponse>('/api/lifestyle');
      setData(res);
    } catch (err: unknown) {
      setError((err as Error).message || 'خطا در دریافت اطلاعات سبک زندگی');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const quickLog = async (payload: Record<string, unknown>, label: string) => {
    setSavedMsg(null);
    await apiFetch('/api/lifestyle', {
      method: 'POST',
      body: JSON.stringify({
        dateGregorian: getTehranTodayGregorian(),
        ...payload,
      }),
    });
    setSavedMsg(`${label} ثبت شد.`);
    load();
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavedMsg(null);
    await apiFetch('/api/lifestyle', {
      method: 'POST',
      body: JSON.stringify({
        dateGregorian: getTehranTodayGregorian(),
        sleepTime,
        wakeTime,
        energyLevel: Number(energyLevel),
      }),
    });
    setSavedMsg('وضعیت خواب و انرژی ثبت شد.');
    setShowManual(false);
    load();
  };

  const checkInWake = async () => {
    setWakeStatus('saving');
    try {
      await apiFetch('/api/lifestyle/wake', { method: 'POST' });
      setWakeStatus('saved');
      void apiFetch('/api/push/process-mine', { method: 'POST' }).catch(() => {});
    } catch {
      setWakeStatus('error');
    }
  };

  if (loading) return <PageLoader label="در حال بارگذاری وضعیت روزانه..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;
  if (!data) return null;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[19px] font-extrabold text-[#0E1116]">سلامت و خواب</h2>
          <p className="text-xs text-[#5B6475] mt-0.5">
            پایش نظم خواب و سطح انرژی
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowManual(!showManual)}
          aria-label="ثبت دستی خواب"
          className="w-9 h-9 icon-well-dark flex items-center justify-center shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <button type="button" className="btn-dark w-full rounded-[18px] px-4 py-3 text-sm"
        disabled={wakeStatus === 'saving' || wakeStatus === 'saved'} onClick={() => void checkInWake()}>
        {wakeStatus === 'saved' ? 'بیداری امروز ثبت شد' : wakeStatus === 'saving' ? 'در حال ثبت…' : 'الان بیدار شدم'}
      </button>
      {wakeStatus === 'error' && <p role="alert" className="text-xs text-red-700">ثبت بیداری انجام نشد. دوباره تلاش کن.</p>}

      {/* Sleep Trend Insight */}
      <div className="card-dark rounded-[24px] p-4 space-y-1.5">
        <p className="text-xs font-extrabold text-[#22D3EE] flex items-center gap-1.5">
          <Moon className="w-4 h-4" aria-hidden="true" />
          <span>تحلیل روند خواب</span>
        </p>
        <p className="text-xs text-white/85 leading-6">
          {data.sleepAnalysis.advice}
        </p>
      </div>

      {savedMsg && (
        <div className="card-surface bg-[#ECFEFF] text-xs font-bold text-[#0891B2] rounded-[18px] p-3.5">
          {savedMsg}
        </div>
      )}

      {/* Zero-Form 1-Tap Presets */}
      <div className="card-surface rounded-[22px] p-3.5 space-y-2">
        <p className="text-xs font-extrabold text-[#0E1116] flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-[#0891B2]" aria-hidden="true" />
          <span>ثبت ۱ لمسی امروز</span>
        </p>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() =>
              quickLog(
                { sleepTime: '23:30', wakeTime: '07:00', sleepQuality: 4, energyLevel: 4 },
                'خواب منظم ۲۳:۳۰ تا ۷'
              )
            }
            className="min-h-[38px] px-3 rounded-[14px] bg-[#F6F8FA] text-xs font-bold text-[#0E1116]"
          >
            خواب منظم (۲۳:۳۰ تا ۷)
          </button>
          <button
            type="button"
            onClick={() =>
              quickLog({ walked: true, physicalActivityMinutes: 30 }, '۳۰ دقیقه پیاده‌روی')
            }
            className="min-h-[38px] px-3 rounded-[14px] bg-[#F6F8FA] text-xs font-bold text-[#0E1116]"
          >
            + ۳۰ دقیقه پیاده‌روی
          </button>
        </div>
      </div>

      {showManual && (
        <form
          onSubmit={handleSave}
          className="card-surface rounded-[22px] p-4 space-y-2.5"
        >
          <div className="grid grid-cols-3 gap-2">
            <input
              type="time"
              value={sleepTime}
              onChange={(e) => setSleepTime(e.target.value)}
              aria-label="ساعت خواب"
              className="input-surface w-full min-h-[40px] rounded-xl px-2 text-xs font-mono-nums"
            />
            <input
              type="time"
              value={wakeTime}
              onChange={(e) => setWakeTime(e.target.value)}
              aria-label="ساعت بیداری"
              className="input-surface w-full min-h-[40px] rounded-xl px-2 text-xs font-mono-nums"
            />
            <select
              value={energyLevel}
              onChange={(e) => setEnergyLevel(e.target.value)}
              className="input-surface w-full min-h-[40px] rounded-xl px-2 text-xs"
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  انرژی {toPersianDigits(n)}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            className="w-full min-h-[42px] rounded-[16px] btn-dark text-xs font-bold"
          >
            ثبت وضعیت
          </button>
        </form>
      )}

      {data.logs.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-bold text-[#5B6475] px-1">سوابق ثبت‌شده</h3>
          {data.logs.map((l) => (
            <div
              key={l.id}
              className="card-surface rounded-[20px] p-4 space-y-1 text-xs"
            >
              <div className="flex justify-between text-[#0E1116] font-extrabold">
                <span>{formatJalaliShort(l.dateGregorian)}</span>
                <span className="font-mono-nums text-[#0891B2]">
                  خواب {l.sleepTime ? toPersianDigits(l.sleepTime) : '—'} · بیداری{' '}
                  {l.wakeTime ? toPersianDigits(l.wakeTime) : '—'}
                </span>
              </div>
              <p className="text-[#5B6475]">
                انرژی {l.energyLevel ? toPersianDigits(l.energyLevel) : '—'}
                {l.walked ? ' · پیاده‌روی داشته' : ''}
                {l.mood ? ` · ${l.mood}` : ''}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
