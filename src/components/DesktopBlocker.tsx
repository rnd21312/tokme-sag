import React from 'react';
import { Smartphone } from 'lucide-react';

export const DesktopBlocker: React.FC = () => {
  return (
    <main
      dir="rtl"
      className="min-h-screen w-full overflow-x-hidden bg-[#F6F8FA] text-[#0E1116] flex items-center justify-center p-6"
    >
      <div className="w-full max-w-md card-surface rounded-[28px] p-8 text-center space-y-5">
        <div className="mx-auto w-16 h-16 rounded-[22px] icon-well-dark flex items-center justify-center">
          <Smartphone className="w-7 h-7 text-[#22D3EE]" strokeWidth={2.1} aria-hidden="true" />
        </div>
        <div className="space-y-2">
          <h1 className="text-xl font-extrabold text-[#0E1116] leading-relaxed">
            این برنامه فقط برای موبایل طراحی شده است.
          </h1>
          <p className="text-base font-bold text-[#0891B2]">
            لطفاً با گوشی موبایل وارد شوید.
          </p>
        </div>
        <p className="text-xs text-[#5B6475] leading-6">
          اپلیکیشن «تخم سگ زندگیتو درست کنه» نسخه دسکتاپ ندارد و دسترسی به بخش‌های اصلی روی نمایشگرهای بزرگ مسدود است. آدرس همین صفحه را در مرورگر گوشی (Android یا iOS) باز کنید و روی صفحه اصلی نصب نمایید.
        </p>
      </div>
    </main>
  );
};
