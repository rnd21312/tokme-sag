import React, { useMemo, useRef, useState } from 'react';
import { toPersianDigits } from '../utils/jalali';

interface CircularTimePickerProps {
  value: string; // "HH:mm" or ""
  onChange: (value: string) => void;
  label?: string;
}

export const CircularTimePicker: React.FC<CircularTimePickerProps> = ({
  value,
  onChange,
  label = 'ساعت یادآور',
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [mode, setMode] = useState<'hour' | 'minute'>('hour');

  const parsed = useMemo(() => {
    const raw = value && /^\d{2}:\d{2}$/.test(value) ? value : '17:00';
    const [hStr, mStr] = raw.split(':');
    const h24 = Math.min(23, Math.max(0, Number(hStr)));
    const min = Math.min(59, Math.max(0, Number(mStr)));
    const isPM = h24 >= 12;
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return { h24, min, isPM, h12, raw };
  }, [value]);

  const updateTime = (nextH24: number, nextMin: number) => {
    const hh = String(nextH24).padStart(2, '0');
    const mm = String(nextMin).padStart(2, '0');
    onChange(`${hh}:${mm}`);
  };

  const togglePeriod = (pm: boolean) => {
    const base = parsed.h24 % 12;
    const nextH24 = pm ? base + 12 : base;
    updateTime(nextH24, parsed.min);
  };

  const handleDialPointer = (clientX: number, clientY: number) => {
    if (!svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    let deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
    if (deg < 0) deg += 360;

    if (mode === 'hour') {
      let h12 = Math.round(deg / 30) % 12;
      if (h12 === 0) h12 = 12;
      const nextH24 = parsed.isPM
        ? h12 === 12
          ? 12
          : h12 + 12
        : h12 === 12
          ? 0
          : h12;
      updateTime(nextH24, parsed.min);
    } else {
      const m = Math.round(deg / 6) % 60;
      const snapped = Math.round(m / 5) * 5;
      updateTime(parsed.h24, snapped === 60 ? 0 : snapped);
    }
  };

  const activeDeg =
    mode === 'hour' ? (parsed.h12 % 12) * 30 : parsed.min * 6;
  const activeRad = ((activeDeg - 90) * Math.PI) / 180;
  const handRadius = 70;
  const hx = 110 + Math.cos(activeRad) * handRadius;
  const hy = 110 + Math.sin(activeRad) * handRadius;

  const minuteDeg = parsed.min * 6;
  const minRad = ((minuteDeg - 90) * Math.PI) / 180;
  const mx = 110 + Math.cos(minRad) * 64;
  const my = 110 + Math.sin(minRad) * 64;

  const dialNumbers =
    mode === 'hour'
      ? [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
      : [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

  return (
    <div className="space-y-2" dir="ltr">
      <div className="text-center space-y-1">
        <p className="text-[11px] font-medium text-[#5B6475]" dir="rtl">
          {label}
        </p>
        <div className="flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => setMode('hour')}
            className={`px-2 py-0.5 rounded-xl text-2xl font-bold font-mono-nums transition-colors ${
              mode === 'hour'
                ? 'bg-[#ECFEFF] text-[#0891B2]'
                : 'text-[#5B6475]'
            }`}
            aria-label="انتخاب ساعت"
          >
            {toPersianDigits(String(parsed.h12).padStart(2, '0'))}
          </button>
          <span className="text-2xl font-bold text-[#0E1116]">:</span>
          <button
            type="button"
            onClick={() => setMode('minute')}
            className={`px-2 py-0.5 rounded-xl text-2xl font-bold font-mono-nums transition-colors ${
              mode === 'minute'
                ? 'bg-[#ECFEFF] text-[#0891B2]'
                : 'text-[#5B6475]'
            }`}
            aria-label="انتخاب دقیقه"
          >
            {toPersianDigits(String(parsed.min).padStart(2, '0'))}
          </button>

          <div className="flex flex-col gap-1 ml-2" dir="rtl">
            <button
              type="button"
              onClick={() => togglePeriod(false)}
              className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition-colors ${
                !parsed.isPM
                  ? 'bg-[#0E1116] text-white'
                  : 'bg-[#EDF1F5] text-[#5B6475]'
              }`}
            >
              ق.ظ
            </button>
            <button
              type="button"
              onClick={() => togglePeriod(true)}
              className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition-colors ${
                parsed.isPM
                  ? 'bg-[#0E1116] text-white'
                  : 'bg-[#EDF1F5] text-[#5B6475]'
              }`}
            >
              ب.ظ
            </button>
          </div>
        </div>
      </div>

      <div className="flex justify-center">
        <svg
          ref={svgRef}
          viewBox="0 0 220 220"
          className="w-[172px] h-[172px] touch-none select-none cursor-pointer"
          onClick={(e) => handleDialPointer(e.clientX, e.clientY)}
          role="group"
          aria-label="صفحه ساعت دایره‌ای"
        >
          {dialNumbers.map((num, idx) => {
            const angle = ((idx * 30 - 90) * Math.PI) / 180;
            const nx = 110 + Math.cos(angle) * 94;
            const ny = 110 + Math.sin(angle) * 94;
            const isSelected =
              mode === 'hour' ? num === parsed.h12 : num === parsed.min;
            return (
              <text
                key={num}
                x={nx}
                y={ny}
                textAnchor="middle"
                dominantBaseline="central"
                className={`text-[11px] font-semibold font-mono-nums ${
                  isSelected ? 'fill-[#0891B2] font-extrabold' : 'fill-[#5B6475]'
                }`}
              >
                {toPersianDigits(mode === 'minute' ? String(num).padStart(2, '0') : num)}
              </text>
            );
          })}

          <circle cx="110" cy="110" r="76" fill="#EDF1F5" />
          <circle cx="110" cy="110" r="48" fill="#F6F8FA" />

          {mode === 'hour' && (
            <line
              x1="110"
              y1="110"
              x2={mx}
              y2={my}
              stroke="#5B6475"
              strokeWidth="1.2"
              strokeLinecap="round"
              opacity="0.55"
            />
          )}

          <line
            x1="110"
            y1="110"
            x2={hx}
            y2={hy}
            stroke="#0E1116"
            strokeWidth="3"
            strokeLinecap="round"
          />

          <circle cx="110" cy="110" r="4.5" fill="#06B6D4" stroke="#FFFFFF" strokeWidth="1.5" />

          <circle
            cx={hx}
            cy={hy}
            r="7.5"
            fill="#0891B2"
            stroke="#FFFFFF"
            strokeWidth="2"
          />
        </svg>
      </div>

      <div className="flex items-center justify-center gap-2" dir="rtl">
        <label htmlFor="exact-time-fallback" className="text-[11px] text-[#5B6475]">
          تنظیم دقیق:
        </label>
        <input
          id="exact-time-fallback"
          type="time"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="input-surface rounded-xl px-2.5 py-1.5 text-xs font-mono-nums min-h-[36px]"
        />
        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            className="text-[11px] text-[#5B6475] hover:text-[#0E1116] px-2 py-1"
          >
            حذف ساعت
          </button>
        )}
      </div>
    </div>
  );
};
