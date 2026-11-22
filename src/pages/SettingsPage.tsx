import React, { useCallback, useEffect, useState } from 'react';
import { Bell, LogOut, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../lib/api';
import { toPersianDigits } from '../utils/jalali';
import { UserProfile } from '../types/life';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { ErrorBanner, PageLoader } from '../components/SectionState';
import { AssistantMemorySettings } from '../components/AssistantMemorySettings';

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export const SettingsPage: React.FC = () => {
  const { signOut } = useAuth();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [userEmail, setUserEmail] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [quietStart, setQuietStart] = useState('23:30');
  const [quietEnd, setQuietEnd] = useState('07:00');
  const [leadMinutes, setLeadMinutes] = useState('15');
  const [maxRepeats, setMaxRepeats] = useState('3');
  const [repeatInterval, setRepeatInterval] = useState('10');
  const [subsCount, setSubsCount] = useState(0);
  const [notifPermission, setNotifPermission] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  const [deleteText, setDeleteText] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [profRes, notifRes] = await Promise.all([
        apiFetch<{ user: { email: string }; profile: UserProfile }>('/api/profile'),
        apiFetch<{
          preferences: {
            quietHoursStart: string | null;
            quietHoursEnd: string | null;
            defaultLeadMinutes: number;
            maxFollowUpRepeats: number;
            followUpIntervalMinutes: number;
          } | null;
          subscriptionsCount: number;
        }>('/api/notifications/preferences'),
      ]);
      setProfile(profRes.profile);
      setUserEmail(profRes.user.email);
      setSubsCount(notifRes.subscriptionsCount);
      if (notifRes.preferences) {
        setQuietStart(notifRes.preferences.quietHoursStart || '23:30');
        setQuietEnd(notifRes.preferences.quietHoursEnd || '07:00');
        setLeadMinutes(String(notifRes.preferences.defaultLeadMinutes));
        setMaxRepeats(String(notifRes.preferences.maxFollowUpRepeats));
        setRepeatInterval(String(notifRes.preferences.followUpIntervalMinutes));
      }
    } catch (err: unknown) {
      setError((err as Error).message || 'خطا در دریافت تنظیمات');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setActionError(null);
    setStatusMsg(null);
    try {
      await apiFetch('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify(profile),
      });
      setStatusMsg('مشخصات کاربری ذخیره شد.');
    } catch (err: unknown) {
      setActionError((err as Error).message || 'خطا در ذخیره مشخصات.');
    }
  };

  const saveNotificationPrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    setStatusMsg(null);
    try {
      await apiFetch('/api/notifications/preferences', {
        method: 'PATCH',
        body: JSON.stringify({
          quietHoursStart: quietStart,
          quietHoursEnd: quietEnd,
          defaultLeadMinutes: Number(leadMinutes),
          maxFollowUpRepeats: Number(maxRepeats),
          followUpIntervalMinutes: Number(repeatInterval),
        }),
      });
      setStatusMsg('تنظیمات یادآوری و ساعات سکوت ذخیره شد.');
    } catch (err: unknown) {
      setActionError((err as Error).message || 'خطا در ذخیره تنظیمات اعلان.');
    }
  };

  const enableWebPush = async () => {
    setActionError(null);
    setStatusMsg(null);
    if (typeof Notification === 'undefined' || !('serviceWorker' in navigator)) {
      setStatusMsg('این مرورگر از Web Push پشتیبانی نمی‌کند.');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      setNotifPermission(perm);
      if (perm !== 'granted') {
        setStatusMsg('مجوز اعلان داده نشد. از تنظیمات مرورگر یا گوشی مجوز را فعال کنید.');
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const { publicKey } = await apiFetch<{ publicKey: string }>(
        '/api/push/vapid-public-key'
      );
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
      const json = sub.toJSON();
      await apiFetch('/api/push/subscribe', {
        method: 'POST',
        body: JSON.stringify(json),
      });
      setStatusMsg('اشتراک Web Push با موفقیت ثبت شد.');
      load();
    } catch (err: unknown) {
      setActionError((err as Error).message || 'خطا در فعال‌سازی Web Push.');
    }
  };

  const sendTestPush = async () => {
    setActionError(null);
    setStatusMsg(null);
    try {
      const res = await apiFetch<{ sent: number; failed: number }>('/api/push/test', {
        method: 'POST',
      });
      setStatusMsg(
        res.sent > 0
          ? 'اعلان آزمایشی ارسال شد.'
          : 'دستگاه فعالی برای دریافت Push ثبت نشده است.'
      );
    } catch (err: unknown) {
      setActionError((err as Error).message || 'خطا در ارسال اعلان آزمایشی.');
    }
  };

  const handleDeleteAccount = async () => {
    setActionError(null);
    setStatusMsg(null);
    try {
      await apiFetch('/api/account', {
        method: 'DELETE',
        body: JSON.stringify({ confirmText: deleteText }),
      });
      await signOut();
    } catch (err: unknown) {
      setActionError((err as Error).message || 'خطا در حذف حساب کاربری.');
    }
  };

  if (loading) return <PageLoader label="در حال بارگذاری تنظیمات..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[19px] font-extrabold text-[#0E1116]">
          تنظیمات و حساب کاربری
        </h2>
        <p className="text-xs text-[#5B6475] mt-0.5">{userEmail}</p>
      </div>

      {actionError && (
        <div
          role="alert"
          className="card-surface bg-[#FEF2F2] text-xs text-[#DC2626] rounded-[18px] p-3.5"
        >
          {actionError}
        </div>
      )}

      {statusMsg && (
        <div className="card-surface bg-[#ECFEFF] text-xs font-bold text-[#0891B2] rounded-[18px] p-3.5">
          {statusMsg}
        </div>
      )}

      <section className="card-surface rounded-[22px] p-4 space-y-2.5">
        <h3 className="text-sm font-extrabold text-[#0E1116]">
          نصب اپلیکیشن موبایل (PWA)
        </h3>
        <PWAInstallButton variant="full" />
      </section>

      <section className="card-surface rounded-[22px] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-[#0E1116] flex items-center gap-1.5">
            <Bell className="w-4 h-4 text-[#0891B2]" aria-hidden="true" />
            <span>سیستم اعلان و ساعات سکوت</span>
          </h3>
          <span className="text-[11px] font-semibold text-[#5B6475] shrink-0">
            مجوز:{' '}
            {notifPermission === 'granted'
              ? 'فعال'
              : notifPermission === 'denied'
                ? 'مسدود'
                : 'در انتظار'}
          </span>
        </div>

        <p className="text-xs text-[#5B6475] leading-5">
          در iOS برای فعال شدن Push برنامه را با Add to Home Screen نصب کنید. دستگاه‌های متصل:{' '}
          {toPersianDigits(subsCount)}
        </p>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={enableWebPush}
            className="min-h-[42px] rounded-[14px] btn-dark text-xs font-bold"
          >
            فعالسازی Push
          </button>
          <button
            type="button"
            onClick={sendTestPush}
            className="min-h-[42px] rounded-[14px] bg-[#F6F8FA] text-xs font-bold text-[#0E1116]"
          >
            اعلان آزمایشی
          </button>
        </div>

        <form
          onSubmit={saveNotificationPrefs}
          className="space-y-2.5 pt-2.5 border-t border-[#EDF1F5]"
        >
          <div className="grid grid-cols-2 gap-2.5">
            <div className="min-w-0">
              <label className="block text-[11px] font-semibold text-[#5B6475] mb-1">
                شروع سکوت
              </label>
              <input
                type="time"
                value={quietStart}
                onChange={(e) => setQuietStart(e.target.value)}
                className="input-surface w-full min-h-[40px] rounded-xl px-3 text-xs font-mono-nums"
              />
            </div>
            <div className="min-w-0">
              <label className="block text-[11px] font-semibold text-[#5B6475] mb-1">
                پایان سکوت
              </label>
              <input
                type="time"
                value={quietEnd}
                onChange={(e) => setQuietEnd(e.target.value)}
                className="input-surface w-full min-h-[40px] rounded-xl px-3 text-xs font-mono-nums"
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[10px] font-semibold text-[#5B6475] mb-1">
                پیش‌اعلان (د)
              </label>
              <input
                type="number"
                value={leadMinutes}
                onChange={(e) => setLeadMinutes(e.target.value)}
                className="input-surface w-full min-h-[38px] rounded-xl px-2 text-xs font-mono-nums"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-[#5B6475] mb-1">
                تکرار
              </label>
              <input
                type="number"
                value={maxRepeats}
                onChange={(e) => setMaxRepeats(e.target.value)}
                className="input-surface w-full min-h-[38px] rounded-xl px-2 text-xs font-mono-nums"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-[#5B6475] mb-1">
                فاصله (د)
              </label>
              <input
                type="number"
                value={repeatInterval}
                onChange={(e) => setRepeatInterval(e.target.value)}
                className="input-surface w-full min-h-[38px] rounded-xl px-2 text-xs font-mono-nums"
              />
            </div>
          </div>
          <button
            type="submit"
            className="w-full min-h-[40px] rounded-[14px] bg-[#0E1116] text-white text-xs font-bold"
          >
            ذخیره تنظیمات اعلان
          </button>
        </form>
      </section>

      {profile && (
        <form
          onSubmit={saveProfile}
          className="card-surface rounded-[22px] p-4 space-y-2.5"
        >
          <h3 className="text-sm font-extrabold text-[#0E1116]">
            مشخصات فردی و تحصیلی
          </h3>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              placeholder="شهر"
              value={profile.city || ''}
              onChange={(e) => setProfile({ ...profile, city: e.target.value })}
              className="input-surface w-full min-h-[40px] rounded-xl px-3 text-xs"
            />
            <input
              type="text"
              placeholder="شغل"
              value={profile.jobTitle || ''}
              onChange={(e) => setProfile({ ...profile, jobTitle: e.target.value })}
              className="input-surface w-full min-h-[40px] rounded-xl px-3 text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              placeholder="رشته"
              value={profile.major || ''}
              onChange={(e) => setProfile({ ...profile, major: e.target.value })}
              className="input-surface w-full min-h-[40px] rounded-xl px-3 text-xs"
            />
            <input
              type="text"
              placeholder="ترم فعلی"
              value={profile.currentTerm || ''}
              onChange={(e) =>
                setProfile({ ...profile, currentTerm: e.target.value })
              }
              className="input-surface w-full min-h-[40px] rounded-xl px-3 text-xs"
            />
          </div>
          <input
            type="text"
            placeholder="دانشگاه"
            value={profile.university || ''}
            onChange={(e) =>
              setProfile({ ...profile, university: e.target.value })
            }
            className="input-surface w-full min-h-[40px] rounded-xl px-3 text-xs"
          />
          <input
            type="text"
            placeholder="مسیر شغلی هدف"
            value={profile.targetCareerPath || ''}
            onChange={(e) =>
              setProfile({ ...profile, targetCareerPath: e.target.value })
            }
            className="input-surface w-full min-h-[40px] rounded-xl px-3 text-xs"
          />
          <button
            type="submit"
            className="w-full min-h-[40px] rounded-[14px] bg-[#0E1116] text-white text-xs font-bold"
          >
            ذخیره مشخصات
          </button>
        </form>
      )}

      <AssistantMemorySettings />

      <section className="space-y-2.5 pt-1">
        <button
          type="button"
          onClick={signOut}
          className="w-full min-h-[46px] rounded-[18px] card-surface text-[#0E1116] text-xs font-bold flex items-center justify-center gap-2"
        >
          <LogOut className="w-4 h-4" aria-hidden="true" />
          <span>خروج از حساب کاربری</span>
        </button>

        <button
          type="button"
          onClick={() => setShowDeleteConfirm(!showDeleteConfirm)}
          className="w-full min-h-[46px] rounded-[18px] bg-[#FEF2F2] text-[#DC2626] text-xs font-bold flex items-center justify-center gap-2"
        >
          <Trash2 className="w-4 h-4" aria-hidden="true" />
          <span>حذف دائمی حساب و داده‌ها</span>
        </button>

        {showDeleteConfirm && (
          <div className="bg-[#FEF2F2] rounded-[22px] p-4 space-y-2.5">
            <p className="text-xs text-[#B91C1C] leading-5">
              این عمل تمام اطلاعات شما را از دیتابیس پاک می‌کند. برای تأیید عبارت «حذف حساب» را بنویسید:
            </p>
            <input
              type="text"
              value={deleteText}
              onChange={(e) => setDeleteText(e.target.value)}
              placeholder="حذف حساب"
              className="input-surface w-full min-h-[40px] rounded-xl px-3 text-xs"
            />
            <button
              type="button"
              onClick={handleDeleteAccount}
              className="w-full min-h-[42px] rounded-[14px] bg-[#DC2626] text-white text-xs font-bold"
            >
              تأیید و حذف دائمی
            </button>
          </div>
        )}
      </section>
    </div>
  );
};
