import React from 'react';
import { Bot, Check, Github, LogIn, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { PWAInstallButton } from './PWAInstallButton';
import { PasswordLoginForm } from './PasswordLoginForm';

export const AuthScreen: React.FC = () => {
  const { signInWithGoogle, signInWithGithub, signingIn, passwordEnabled, authError } = useAuth();

  return (
    <main className="min-h-screen w-full overflow-x-hidden bg-[#F6F8FA] text-[#0E1116] flex flex-col justify-between px-5 py-6 pb-safe pt-safe">
      <div className="pt-8 space-y-4 text-center">
        <div className="mx-auto w-20 h-20 rounded-[26px] icon-well-dark flex items-center justify-center">
          <Bot className="w-9 h-9 text-[#22D3EE]" strokeWidth={2.1} aria-hidden="true" />
        </div>
        <div className="space-y-1.5 pt-2">
          <p className="text-[11px] font-bold text-[#0891B2]">
            دستیار و ایجنت هوشمند مدیریت زندگی
          </p>
          <h1 className="text-2xl font-extrabold text-[#0E1116] leading-snug">
            تخم سگ زندگیتو درست کنه
          </h1>
        </div>
        <p className="text-xs text-[#5B6475] leading-6 max-w-xs mx-auto">
          همه کارها، دانشگاه، عادت‌ها، تقویم شمسی و مخارج به تومان را مستقیماً در گفتگو با ایجنت شخصی خودت مدیریت کن.
        </p>
      </div>

      <div className="space-y-3 my-6">
        <div className="card-surface rounded-[22px] px-4 py-3.5 flex items-center gap-3.5">
          <div className="w-10 h-10 icon-well-dark flex items-center justify-center shrink-0">
            <Check className="w-5 h-5 text-[#22D3EE]" strokeWidth={2.2} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1 text-right">
            <p className="text-xs font-bold text-[#0E1116]">
              ایجنت متصل به زندگی واقعی شما
            </p>
            <p className="text-[11px] text-[#5B6475] leading-5 mt-0.5">
              ثبت کار، هزینه، خواب، عادت و بررسی وضعیت دانشگاه تنها با یک پیام فارسی
            </p>
          </div>
        </div>

        <div className="card-surface rounded-[22px] px-4 py-3.5 flex items-center gap-3.5">
          <div className="w-10 h-10 icon-well-cyan flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" strokeWidth={2.1} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1 text-right">
            <p className="text-xs font-bold text-[#0E1116]">
              حساب خصوصی با دیتابیس پایدار
            </p>
            <p className="text-[11px] text-[#5B6475] leading-5 mt-0.5">
              تقویم شمسی دقیق، یادآوری پیگیرانه و هماهنگی کامل در تمام بخش‌ها
            </p>
          </div>
        </div>

        {authError && (
          <div
            role="alert"
            className="card-surface rounded-[20px] p-3.5 bg-[#FEF2F2] text-xs text-[#B91C1C]"
          >
            {authError}
          </div>
        )}
      </div>

      {passwordEnabled && <PasswordLoginForm />}

      <div className="space-y-2.5 pb-2 w-full max-w-md mx-auto">
        <button
          type="button"
          onClick={signInWithGoogle}
          disabled={signingIn}
          className="w-full min-h-[52px] rounded-[22px] btn-dark text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <LogIn className="w-4 h-4 text-[#22D3EE]" aria-hidden="true" />
          <span>ورود با حساب گوگل</span>
        </button>
        <button
          type="button"
          onClick={signInWithGithub}
          disabled={signingIn}
          className="w-full min-h-[52px] rounded-[22px] card-surface text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <Github className="w-4 h-4" aria-hidden="true" />
          <span>ورود با GitHub</span>
        </button>
        <PWAInstallButton variant="full" />
      </div>
    </main>
  );
};
