import React from 'react';
import { AlertCircle, Inbox, RefreshCw } from 'lucide-react';

export const PageLoader: React.FC<{ label?: string }> = ({
  label = 'در حال بارگذاری...',
}) => (
  <div
    className="py-16 flex flex-col items-center justify-center gap-3 text-xs text-[#5B6475]"
    role="status"
  >
    <div className="w-10 h-10 rounded-[14px] bg-[#0E1116] flex items-center justify-center">
      <div className="w-4 h-4 rounded-full border-2 border-[#06B6D4] border-t-transparent animate-spin" />
    </div>
    <span>{label}</span>
  </div>
);

export const ErrorBanner: React.FC<{
  message: string;
  onRetry?: () => void;
}> = ({ message, onRetry }) => (
  <div
    role="alert"
    className="card-surface rounded-[22px] p-4 flex items-center justify-between gap-3 bg-[#FEF2F2]"
  >
    <div className="flex items-center gap-3 min-w-0">
      <span className="w-9 h-9 rounded-[12px] bg-[#FEE2E2] text-[#DC2626] flex items-center justify-center shrink-0">
        <AlertCircle className="w-4 h-4" aria-hidden="true" />
      </span>
      <span className="text-xs text-[#0E1116] leading-5 break-words">{message}</span>
    </div>
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="min-h-[38px] px-3.5 rounded-[14px] bg-[#0E1116] text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
      >
        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
        <span>تلاش مجدد</span>
      </button>
    )}
  </div>
);

export const EmptyState: React.FC<{
  title: string;
  description?: string;
}> = ({ title, description }) => (
  <div className="card-surface rounded-[24px] p-6 text-center space-y-2.5">
    <div className="mx-auto w-12 h-12 icon-well-cyan flex items-center justify-center">
      <Inbox className="w-5 h-5" aria-hidden="true" />
    </div>
    <p className="text-sm font-bold text-[#0E1116]">{title}</p>
    {description && (
      <p className="text-xs text-[#5B6475] leading-6">{description}</p>
    )}
  </div>
);
