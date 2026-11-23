import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Sparkles, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatJalaliShort, formatToman, getTehranTodayGregorian, toPersianDigits } from '../utils/jalali';
import { EmptyState, ErrorBanner, PageLoader } from '../components/SectionState';

const EXPENSE_CATEGORIES = [
  'خوراک',
  'رفت‌وآمد',
  'دانشگاه',
  'خرید شخصی',
  'سیگار',
  'تفریحات و بیرون رفتن',
  'پروژه‌ها',
  'خانواده',
  'سایر',
];

const TX_TYPE_LABELS: Record<string, string> = {
  expense: 'هزینه',
  income: 'درآمد',
  receivable: 'طلب',
  debt: 'بدهی',
  saving: 'پس‌انداز',
  investment: 'سرمایه‌گذاری',
};

const transactionCategories: Record<string, string[]> = {
  expense: EXPENSE_CATEGORIES,
  income: ['حقوق', 'پروژه', 'فروش', 'سایر'],
  receivable: ['مطالبات مشتری', 'قرض داده‌شده', 'سایر'],
  debt: ['قرض', 'اقساط', 'سایر'],
  saving: ['صندوق اضطراری', 'هدف مالی', 'سایر'],
  investment: ['سرمایه‌گذاری', 'سایر'],
};

interface FinanceResponse {
  monthJalali: string;
  hasData: boolean;
  summary: {
    totalIncome: number | null;
    totalExpense: number | null;
    balance: number | null;
    totalReceivable: number | null;
    totalDebt: number | null;
    totalSaving: number | null;
    totalInvestment: number | null;
    unnecessaryExpense: number | null;
  };
  categoryBreakdown: Record<string, number>;
  transactions: Array<{
    id: number;
    txType: string;
    amountToman: number;
    category: string;
    description: string | null;
    dateGregorian: string;
    isUnnecessary: boolean;
  }>;
  budgets: Array<{
    id: number;
    category: string;
    limitToman: number;
  }>;
  workspaceReceivables?: Array<{ pageId: number; title: string; paid: number; remaining: number }>;
}

export const FinancePage: React.FC<{ refreshKey: number; baselineMonth?: string; onOpenWorkspace: (id: number) => void }> = ({
  refreshKey,
  baselineMonth,
  onOpenWorkspace,
}) => {
  const [data, setData] = useState<FinanceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showManual, setShowManual] = useState(false);

  const [txType, setTxType] = useState('expense');
  const [amountToman, setAmountToman] = useState('');
  const [category, setCategory] = useState('خوراک');
  const [description, setDescription] = useState('');
  const categories = [...new Set([...(transactionCategories[txType] ?? EXPENSE_CATEGORIES),
    ...(data?.transactions.filter((item) => item.txType === txType).map(({ category }) => category) ?? [])])];

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<FinanceResponse>('/api/finance');
      setData(res);
    } catch (err: unknown) {
      setError((err as Error).message || 'خطا در دریافت اطلاعات مالی');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const quickExpense = async (amount: number, cat: string, desc: string) => {
    await apiFetch('/api/finance/transactions', {
      method: 'POST',
      body: JSON.stringify({
        txType: 'expense',
        amountToman: amount,
        category: cat,
        description: desc,
        dateGregorian: getTehranTodayGregorian(),
        isUnnecessary: false,
      }),
    });
    load();
  };

  const addTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amountToman);
    if (!num || num <= 0) return;
    await apiFetch('/api/finance/transactions', {
      method: 'POST',
      body: JSON.stringify({
        txType,
        amountToman: num,
        category,
        description: description || null,
        dateGregorian: getTehranTodayGregorian(),
        isUnnecessary: false,
      }),
    });
    setAmountToman('');
    setDescription('');
    setShowManual(false);
    load();
  };

  const deleteTransaction = async (id: number) => {
    await apiFetch(`/api/finance/transactions/${id}`, { method: 'DELETE' });
    load();
  };

  if (loading) return <PageLoader label="در حال بارگذاری امور مالی..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;
  if (!data) return null;

  const maxCatValue = Math.max(1, ...Object.values(data.categoryBreakdown));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[19px] font-extrabold text-[#0E1116]">مدیریت مالی</h2>
          <p className="text-xs text-[#5B6475] mt-0.5">
            واحد: تومان · ماه {toPersianDigits(data.monthJalali)}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowManual(!showManual)}
          aria-label="ثبت دستی تراکنش"
          className="w-9 h-9 icon-well-dark flex items-center justify-center shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {data.workspaceReceivables && data.workspaceReceivables.length > 0 && (
        <section className="card-surface rounded-xl p-3 space-y-2">
          <h3 className="text-sm font-bold">دفترهای طلب مشتری</h3>
          {data.workspaceReceivables.map(({ pageId, title, paid, remaining }) => (
            <button key={pageId} type="button" onClick={() => onOpenWorkspace(pageId)}
              className="block min-h-11 w-full border-t py-2 text-right">
              <span className="block break-words text-sm font-bold text-[#0E6575]">{title}</span>
              <span className="block text-xs">مانده {formatToman(remaining)} · وصول‌شده {formatToman(paid)}</span>
            </button>
          ))}
        </section>
      )}

      {/* 2-Column Editorial Balance Grid */}
      <div className="grid grid-cols-2 gap-3">
        <div className="card-dark rounded-[22px] p-4">
          <p className="text-[11px] text-white/70">مانده حساب</p>
          <p className="text-sm font-extrabold text-[#22D3EE] mt-1 tabular-nums">
            {formatToman(data.summary.balance ?? (data.monthJalali === baselineMonth ? 0 : null))}
          </p>
        </div>
        <div className="card-surface rounded-[22px] p-4">
          <p className="text-[11px] text-[#5B6475]">هزینه کل</p>
          <p className="text-sm font-extrabold text-[#0E1116] mt-1 tabular-nums">
            {formatToman(data.summary.totalExpense ?? (data.monthJalali === baselineMonth ? 0 : null))}
          </p>
        </div>
        <div className="card-surface rounded-[22px] p-3.5">
          <p className="text-[11px] text-[#5B6475]">درآمد کل</p>
          <p className="text-sm font-extrabold text-[#0891B2] mt-1 tabular-nums">
            {formatToman(data.summary.totalIncome ?? (data.monthJalali === baselineMonth ? 0 : null))}
          </p>
        </div>
        <div className="card-surface rounded-[22px] p-3.5">
          <p className="text-[11px] text-[#5B6475]">غیرضروری</p>
          <p className="text-sm font-extrabold text-[#0E1116] mt-1 tabular-nums">
            {formatToman(data.summary.unnecessaryExpense)}
          </p>
        </div>
      </div>

      {/* Zero-Form 1-Tap Expense Presets */}
      <div className="card-surface rounded-[22px] p-3.5 space-y-2">
        <p className="text-xs font-extrabold text-[#0E1116] flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-[#0891B2]" aria-hidden="true" />
          <span>ثبت ۱ لمسی هزینه پرتکرار</span>
        </p>
        <div className="flex gap-2 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => quickExpense(50000, 'رفت‌وآمد', 'کرایه / رفت‌وآمد')}
            className="min-h-[34px] px-3 rounded-[12px] bg-[#F6F8FA] text-[11px] font-bold text-[#0E1116] whitespace-nowrap shrink-0"
          >
            + ۵۰ هزار رفت‌وآمد
          </button>
          <button
            type="button"
            onClick={() => quickExpense(120000, 'خوراک', 'ناهار / غذا')}
            className="min-h-[34px] px-3 rounded-[12px] bg-[#F6F8FA] text-[11px] font-bold text-[#0E1116] whitespace-nowrap shrink-0"
          >
            + ۱۲۰ هزار خوراک
          </button>
          <button
            type="button"
            onClick={() => quickExpense(80000, 'تفریحات و بیرون رفتن', 'کافه / قهوه')}
            className="min-h-[34px] px-3 rounded-[12px] bg-[#F6F8FA] text-[11px] font-bold text-[#0E1116] whitespace-nowrap shrink-0"
          >
            + ۸۰ هزار کافه
          </button>
        </div>
      </div>

      {showManual && (
        <form
          onSubmit={addTransaction}
          className="card-surface rounded-[22px] p-4 space-y-2.5"
        >
          <div className="grid grid-cols-2 gap-2">
            <select
              value={txType}
              onChange={(e) => {
                const nextType = e.target.value;
                setTxType(nextType);
                setCategory(transactionCategories[nextType]?.[0] ?? 'سایر');
              }}
              className="input-surface w-full min-h-[40px] rounded-xl px-3 text-xs"
            >
              {Object.entries(TX_TYPE_LABELS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="input-surface w-full min-h-[40px] rounded-xl px-3 text-xs"
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              placeholder="مبلغ (تومان)"
              value={amountToman}
              onChange={(e) => setAmountToman(e.target.value)}
              className="input-surface w-full min-h-[40px] rounded-xl px-3 text-xs font-mono-nums"
            />
            <input
              type="text"
              placeholder="توضیح (اختیاری)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="input-surface w-full min-h-[40px] rounded-xl px-3 text-xs"
            />
          </div>
          <button
            type="submit"
            className="w-full min-h-[42px] rounded-[16px] btn-dark text-xs font-bold"
          >
            ثبت تراکنش
          </button>
        </form>
      )}

      {Object.keys(data.categoryBreakdown).length > 0 && (
        <section className="card-surface rounded-[22px] p-4 space-y-3">
          <h3 className="text-xs font-extrabold text-[#0E1116]">
            تفکیک هزینه‌ها بر اساس دسته
          </h3>
          <div className="space-y-2.5">
            {Object.entries(data.categoryBreakdown).map(([cat, amount]) => (
              <div key={cat} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[#5B6475] font-medium">{cat}</span>
                  <span className="text-[#0E1116] font-bold tabular-nums">
                    {formatToman(amount)}
                  </span>
                </div>
                <div className="h-1.5 bg-[#EDF1F5] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#0891B2] rounded-full"
                    style={{ width: `${Math.round((amount / maxCatValue) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {data.transactions.length === 0 ? (
        <EmptyState
          title="تراکنشی ثبت نشده است"
          description="در کادر پایین مثلاً بنویس «۸۰ تومن ناهار خوردم» تا بلافاصله ثبت شود."
        />
      ) : (
        <div className="space-y-2">
          {data.transactions.map((tx) => (
            <div
              key={tx.id}
              className="card-surface rounded-[20px] px-4 py-3 flex items-center justify-between gap-3"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-extrabold text-[#0E1116] tabular-nums truncate">
                  {TX_TYPE_LABELS[tx.txType] || tx.txType}: {formatToman(tx.amountToman)}
                </p>
                <p className="text-[11px] text-[#5B6475] truncate mt-0.5">
                  {tx.category} · {formatJalaliShort(tx.dateGregorian)}
                  {tx.description ? ` · ${tx.description}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => deleteTransaction(tx.id)}
                aria-label="حذف تراکنش"
                className="w-8 h-8 rounded-[10px] bg-[#F6F8FA] flex items-center justify-center text-[#5B6475] hover:text-[#DC2626] shrink-0"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
