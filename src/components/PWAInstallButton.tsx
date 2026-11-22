import React, { useState } from 'react';
import { Download, Share, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ variant?: 'compact' | 'full' }> = ({
  variant = 'full',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={
          variant === 'compact'
            ? 'min-h-[42px] px-3.5 py-2 rounded-[18px] card-surface text-[#0E1116] text-xs font-semibold flex items-center gap-2 active:scale-[0.98] transition-transform'
            : 'w-full min-h-[48px] px-4 py-2.5 rounded-[22px] card-surface text-[#0E1116] text-sm font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform'
        }
      >
        <Download className="w-4 h-4 text-[#0891B2]" aria-hidden="true" />
        <span>نصب نسخه موبایل (PWA)</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className={
          variant === 'compact'
            ? 'min-h-[42px] px-3.5 py-2 rounded-[18px] card-surface text-[#5B6475] text-xs font-medium flex items-center gap-2'
            : 'w-full min-h-[48px] px-4 py-2.5 rounded-[22px] card-surface text-[#5B6475] text-xs font-semibold flex items-center justify-center gap-2'
        }
      >
        <Share className="w-4 h-4 text-[#0891B2]" aria-hidden="true" />
        <span>
          {isIOS ? 'راهنمای نصب در آیفون (iOS)' : 'راهنمای نصب روی صفحه اصلی'}
        </span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 bg-[#0E1116]/35 backdrop-blur-xs flex items-end justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="راهنمای نصب اپلیکیشن"
        >
          <div className="w-full max-w-md max-h-[85dvh] overflow-y-auto bg-white rounded-[28px] shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-extrabold text-[#0E1116]">
                نصب روی صفحه اصلی موبایل
              </h2>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="بستن راهنمای نصب"
                className="min-h-[40px] min-w-[40px] icon-well-soft flex items-center justify-center text-[#5B6475]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {isIOS ? (
              <ol className="text-xs text-[#5B6475] space-y-2.5 list-decimal list-inside leading-6">
                <li>در مرورگر Safari دکمه اشتراک‌گذاری (Share) را لمس کنید.</li>
                <li>گزینه «Add to Home Screen» را انتخاب نمایید.</li>
                <li>
                  پس از نصب، اپلیکیشن را از آیکون صفحه اصلی باز کنید تا اعلان‌های iOS فعال شوند.
                </li>
              </ol>
            ) : (
              <ol className="text-xs text-[#5B6475] space-y-2.5 list-decimal list-inside leading-6">
                <li>منوی سه‌نقطه مرورگر Chrome را باز کنید.</li>
                <li>گزینه «Add to Home screen» یا «Install app» را انتخاب کنید.</li>
              </ol>
            )}
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[46px] rounded-[20px] btn-dark text-sm font-bold"
            >
              متوجه شدم
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed top-14 left-4 right-4 z-40 card-surface bg-[#ECFEFF] text-[#0E1116] px-3.5 py-2.5 rounded-[18px] text-xs flex items-center gap-2"
    >
      <WifiOff className="w-4 h-4 shrink-0 text-[#0891B2]" aria-hidden="true" />
      <span>اتصال اینترنت قطع است. در حال نمایش داده‌های کش‌شده.</span>
    </div>
  );
};
