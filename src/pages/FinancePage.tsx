import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { addDaysGregorian, formatJalaliShort, formatToman, getTehranTodayGregorian, toPersianDigits } from '../utils/jalali';
import { EmptyState, ErrorBanner, PageLoader } from '../components/SectionState';
import type { FinanceSettings } from '../types/finance';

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
  range: { from: string; to: string };
  settings: FinanceSettings | null;
  summary: {
    totalIncome: number | null;
    totalExpense: number | null;
    balance: number | null;
    totalReceivable: number | null;
    totalDebt: number | null;
    totalSaving: number | null;
    totalInvestment: number | null;
    unnecessaryExpense: number | null;
    netFlow: number;
  };
  categoryBreakdown: Record<string, number>;
  series: Array<{ period: string; income: number; expense: number }>;
  avoidable: Array<{ category: string; avoidable: number }>;
  overBudget: Array<{ category: string; excess: number }>;
  legacyWorkspace: { id: number; title: string } | null;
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

const parseAmount = (raw: string) => {
  const input = raw.trim().replace(/[۰-۹٠-٩]/gu, (digit) => String(digit.charCodeAt(0) & 15)).replace(/[٬,\s]/gu, '');
  return /^-?\d+$/.test(input) && Number.isSafeInteger(Number(input)) ? Number(input) : null;
};

export const FinancePage: React.FC<{ refreshKey: number; title?: string; onOpenWorkspace: (id: number) => void; onRefresh?: () => void }> = ({
  refreshKey,
  title = 'مدیریت مالی',
  onOpenWorkspace,
  onRefresh,
}) => {
  const [data, setData] = useState<FinanceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showManual, setShowManual] = useState(false);

  const [txType, setTxType] = useState('expense');
  const [amountToman, setAmountToman] = useState('');
  const [category, setCategory] = useState('خوراک');
  const [description, setDescription] = useState('');
  const today = getTehranTodayGregorian();
  const [transactionDate, setTransactionDate] = useState(today);
  const [avoidable, setAvoidable] = useState(false);
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [customFrom, setCustomFrom] = useState(addDaysGregorian(today, -29));
  const [customTo, setCustomTo] = useState(today);
  const [settingsForm, setSettingsForm] = useState<'balance' | 'target' | null>(null);
  const [settingsAmount, setSettingsAmount] = useState('');
  const [goalTitle, setGoalTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [importPreview, setImportPreview] = useState<{ count: number; invalid: number; duplicates: number; tooMany: boolean; revision: string | null } | null>(null);
  const [notice, setNotice] = useState('');
  const categories = [...new Set([...(transactionCategories[txType] ?? EXPENSE_CATEGORIES),
    ...(data?.transactions.filter((item) => item.txType === txType).map(({ category }) => category) ?? [])])];

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const query = range ? `?${new URLSearchParams(range)}` : '';
      const res = await apiFetch<FinanceResponse>('/api/finance' + query);
      setData(res);
    } catch (err: unknown) {
      setError((err as Error).message || 'خطا در دریافت اطلاعات مالی');
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const reload = () => { if (onRefresh) onRefresh(); else void load(); };

  const addTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseAmount(amountToman);
    if (!num || num <= 0 || saving) return;
    setSaving(true); setFormError('');
    try { await apiFetch('/api/finance/transactions', {
      method: 'POST',
      body: JSON.stringify({
        txType,
        amountToman: num,
        category,
        description: description || null,
        dateGregorian: transactionDate,
        isUnnecessary: txType === 'expense' && avoidable,
      }),
    });
    setAmountToman('');
    setDescription('');
    setAvoidable(false);
    setShowManual(false);
    reload();
    } catch (error) { setFormError((error as Error).message); }
    finally { setSaving(false); }
  };

  const saveSettings = async (event: React.FormEvent) => {
    event.preventDefault();
    const amount = parseAmount(settingsAmount);
    if (saving) return;
    if (amount === null || (settingsForm === 'target' && amount <= 0)) { setFormError('مبلغ معتبر به تومان وارد کن.'); return; }
    setSaving(true); setFormError('');
    try {
      await apiFetch('/api/finance/settings', { method: 'PATCH', body: JSON.stringify(settingsForm === 'balance'
        ? { openingAmount: amount } : { targetTitle: goalTitle, targetAmount: amount }) });
      setSettingsForm(null);
      reload();
    } catch (error) { setFormError((error as Error).message); }
    finally { setSaving(false); }
  };

  const deleteTransaction = async (id: number) => {
    await apiFetch(`/api/finance/transactions/${id}`, { method: 'DELETE' });
    reload();
  };

  const importLegacy = async (apply: boolean) => {
    if (saving) return;
    setSaving(true); setFormError(''); setNotice('');
    try {
      if (!apply) setImportPreview(await apiFetch('/api/finance/import'));
      else {
        const result = await apiFetch<{ imported: number }>('/api/finance/import', {
          method: 'POST', body: JSON.stringify({ revision: importPreview?.revision }),
        });
        setImportPreview(null);
        setNotice(`${toPersianDigits(result.imported)} تراکنش منتقل شد.`);
        reload();
      }
    } catch (error) { setFormError((error as Error).message); }
    finally { setSaving(false); }
  };

  const flagExpense = async (id: number, isUnnecessary: boolean) => {
    if (saving) return;
    setSaving(true); setFormError('');
    try {
      await apiFetch(`/api/finance/transactions/${id}/avoidable`, { method: 'PATCH', body: JSON.stringify({ isUnnecessary }) });
      reload();
    } catch (error) { setFormError((error as Error).message); }
    finally { setSaving(false); }
  };

  if (loading) return <PageLoader label="در حال بارگذاری امور مالی..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;
  if (!data) return null;

  const maxCatValue = Math.max(1, ...Object.values(data.categoryBreakdown));
  const maxPeriod = Math.max(1, ...data.series.map(({ income, expense }) => Math.max(income, expense)));
  const target = data.settings?.savingTarget;
  const targetRemaining = target && data.summary.balance !== null ? Math.max(0, target.amount - Math.max(0, data.summary.balance)) : null;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[19px] font-extrabold text-[#0E1116]">{title}</h2>
          <p className="text-xs text-[#5B6475] mt-0.5">
            واحد: تومان · ماه {toPersianDigits(data.monthJalali)}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowManual(!showManual)}
          aria-label="ثبت دستی تراکنش"
          aria-expanded={showManual}
          className="w-9 h-9 icon-well-dark flex items-center justify-center shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
        </button>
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
              type="text" inputMode="numeric" aria-label="مبلغ تراکنش به تومان"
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
          <label className="block text-xs">تاریخ تراکنش <input required type="date" max={today} value={transactionDate}
            onChange={(event) => setTransactionDate(event.target.value)} className="input-surface block min-h-11 w-full rounded-xl px-2" /></label>
          {txType === 'expense' && <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" checked={avoidable} onChange={(event) => setAvoidable(event.target.checked)} /> این هزینه قابل‌کاهش است
          </label>}
          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[42px] rounded-[16px] btn-dark text-xs font-bold"
          >
            ثبت تراکنش
          </button>
        </form>
      )}

      {data.legacyWorkspace && <section className="card-surface space-y-1 rounded-xl p-3 text-sm">
        <p>جدول قبلی: «{data.legacyWorkspace.title}»</p>
        <button type="button" disabled={saving} onClick={() => void importLegacy(false)} className="min-h-11 font-bold text-[#0E6575]">پیش‌نمایش انتقال تراکنش‌های قدیمی</button>
        {importPreview && <div className="space-y-1">
          <p className="text-xs">{importPreview.tooMany ? 'جدول برای انتقال یک‌جا بیش از ۵۰۰ ردیف دارد.' :
            `${toPersianDigits(importPreview.count)} آمادهٔ انتقال · ${toPersianDigits(importPreview.invalid)} ناقص یا نامعتبر · ${toPersianDigits(importPreview.duplicates)} مشابه تراکنش ثبت‌شده`}</p>
          {importPreview.count > 0 && <button type="button" disabled={saving} onClick={() => void importLegacy(true)}
            className="btn-dark min-h-11 rounded-xl px-3 text-sm">تأیید انتقال</button>}
        </div>}
        {notice && <p role="status" className="text-xs text-[#0E6575]">{notice}</p>}
      </section>}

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
          <p className="text-[11px] text-white/70">موجودی فعلی</p>
          <p className="text-sm font-extrabold text-[#22D3EE] mt-1 tabular-nums">
            {formatToman(data.summary.balance)}
          </p>
        </div>
        <div className="card-surface rounded-[22px] p-4">
          <p className="text-[11px] text-[#5B6475]">هزینهٔ بازه</p>
          <p className="text-sm font-extrabold text-[#0E1116] mt-1 tabular-nums">
            {formatToman(data.summary.totalExpense)}
          </p>
        </div>
        <div className="card-surface rounded-[22px] p-3.5">
          <p className="text-[11px] text-[#5B6475]">درآمد بازه</p>
          <p className="text-sm font-extrabold text-[#0891B2] mt-1 tabular-nums">
            {formatToman(data.summary.totalIncome)}
          </p>
        </div>
        <div className="card-surface rounded-[22px] p-3.5">
          <p className="text-[11px] text-[#5B6475]">قابل‌کاهش در بازه</p>
          <p className="text-sm font-extrabold text-[#0E1116] mt-1 tabular-nums">
            {formatToman(data.summary.unnecessaryExpense)}
          </p>
        </div>
      </div>

      <section className="card-surface space-y-3 rounded-[22px] p-4">
        <div className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={!range} className="min-h-10 rounded-lg px-2 text-xs aria-pressed:bg-cyan-100" onClick={() => setRange(null)}>این ماه</button>
          {[7, 30, 90].map((days) => {
            const from = addDaysGregorian(today, 1 - days);
            return <button key={days} type="button" aria-pressed={range?.from === from && range?.to === today}
              className="min-h-10 rounded-lg px-2 text-xs aria-pressed:bg-cyan-100"
              onClick={() => setRange({ from, to: today })}>{toPersianDigits(days)} روز اخیر</button>;
          })}
        </div>
        <details>
          <summary className="cursor-pointer text-sm font-bold">انتخاب بازهٔ دلخواه</summary>
          <form className="mt-2 grid grid-cols-2 gap-2" onSubmit={(event) => {
            event.preventDefault();
            if (customFrom <= customTo && addDaysGregorian(customFrom, 366) >= customTo) {
              setFormError(''); setRange({ from: customFrom, to: customTo });
            } else setFormError('بازه باید حداکثر یک سال باشد و تاریخ شروع از پایان جلوتر نباشد.');
          }}>
            <label className="min-w-0 text-xs">از تاریخ
              <input required type="date" max={customTo} value={customFrom} onChange={(e) => setCustomFrom(e.target.value)}
                className="input-surface block min-h-11 w-full rounded-lg px-1" />
            </label>
            <label className="min-w-0 text-xs">تا تاریخ
              <input required type="date" min={customFrom} max={today} value={customTo} onChange={(e) => setCustomTo(e.target.value)}
                className="input-surface block min-h-11 w-full rounded-lg px-1" />
            </label>
            <button className="btn-dark col-span-2 min-h-11 rounded-xl text-sm" type="submit">نمایش بازه</button>
          </form>
        </details>
        <p className="text-xs text-slate-600">بازهٔ گزارش {formatJalaliShort(data.range.from)} تا {formatJalaliShort(data.range.to)} · خالص {formatToman(data.summary.netFlow)}</p>
      </section>

      <section className="card-surface space-y-3 rounded-[22px] p-4">
        <div className="flex flex-wrap gap-2">
          <button className="min-h-11 rounded-xl bg-cyan-50 px-3 text-sm font-bold" type="button"
            onClick={() => { setSettingsForm('balance'); setSettingsAmount(''); setFormError(''); }}>
            {data.settings?.opening ? 'اصلاح موجودی فعلی' : 'ثبت موجودی فعلی'}
          </button>
          <button className="min-h-11 rounded-xl bg-slate-100 px-3 text-sm font-bold" type="button"
            onClick={() => { setSettingsForm('target'); setSettingsAmount(String(target?.amount ?? '')); setGoalTitle(target?.title ?? ''); setFormError(''); }}>
            {target ? 'ویرایش هدف پس‌انداز' : 'افزودن هدف پس‌انداز'}
          </button>
        </div>
        {settingsForm && <form className="space-y-2" onSubmit={(event) => void saveSettings(event)}>
          {settingsForm === 'balance' ? <p className="text-xs text-slate-600">مبلغ موجودی همین حالا را وارد کن. درآمد و هزینه‌های بعدی خودکار روی آن اعمال می‌شوند.</p>
            : <label className="block text-xs">عنوان هدف
              <input value={goalTitle} onChange={(event) => setGoalTitle(event.target.value)} required maxLength={120}
                className="input-surface block min-h-11 w-full rounded-lg px-2" />
            </label>}
          <label className="block text-xs">{settingsForm === 'balance' ? 'موجودی فعلی به تومان' : 'مبلغ هدف به تومان'}
            <input value={settingsAmount} onChange={(event) => setSettingsAmount(event.target.value)} required inputMode="decimal"
              className="input-surface block min-h-11 w-full rounded-lg px-2" />
          </label>
          <div className="flex gap-2">
            <button disabled={saving} className="btn-dark min-h-11 rounded-xl px-3 text-sm" type="submit">ذخیره</button>
            <button disabled={saving} className="min-h-11 px-3 text-sm" type="button" onClick={() => setSettingsForm(null)}>لغو</button>
          </div>
        </form>}
        {target && <div className="space-y-1 border-t pt-2 text-sm">
          <h3 className="font-bold">{target.title} · {formatToman(target.amount)}</h3>
          <p className="text-xs text-slate-600">{targetRemaining === null ? 'برای مقایسه با هدف، موجودی فعلی را ثبت کن.'
            : targetRemaining === 0 ? 'موجودی فعلی به مبلغ هدف رسیده است.'
              : 'فاصلهٔ موجودی تا هدف: ' + formatToman(targetRemaining)}</p>
          {targetRemaining !== null && <progress className="block h-2 w-full accent-cyan-700" aria-label="پیشرفت هدف نسبت به موجودی"
            max={target.amount} value={target.amount - targetRemaining} />}
        </div>}
      </section>
      {formError && <p role="alert" className="text-xs text-red-700">{formError}</p>}
      {data.series.length > 0 && <section className="card-surface space-y-3 rounded-[22px] p-4">
        <h3 className="text-sm font-bold">نمودار درآمد و هزینه</h3>
        <p className="text-xs text-slate-600">سبز: درآمد · نارنجی: هزینه</p>
        <ul className="max-h-64 space-y-3 overflow-auto">
          {data.series.map(({ period, income, expense }) => <li key={period} className="space-y-1">
            <p className="text-xs">{period.length === 10 ? formatJalaliShort(period) : toPersianDigits(period)} · {formatToman(income)} / {formatToman(expense)}</p>
            <div aria-hidden="true" className="h-1.5 rounded bg-emerald-600" style={{ width: (income / maxPeriod * 100) + '%' }} />
            <div aria-hidden="true" className="h-1.5 rounded bg-orange-500" style={{ width: (expense / maxPeriod * 100) + '%' }} />
          </li>)}
        </ul>
      </section>}
      <section className="card-surface space-y-2 rounded-[22px] p-4">
        <h3 className="text-sm font-bold">پیشنهاد کنترل هزینه</h3>
        {data.avoidable.length === 0 && data.overBudget.length === 0
          ? <p className="text-xs text-slate-600">{Object.entries(data.categoryBreakdown)[0]
            ? `بیشترین هزینهٔ این بازه در «${Object.keys(data.categoryBreakdown)[0]}» بوده. برای پیدا کردن موارد قابل‌کاهش از مرور همین دسته شروع کن.`
            : 'با ثبت هزینه‌ها و علامت‌گذاری موارد قابل‌کاهش، پیشنهاد از روی داده‌های خودت نمایش داده می‌شود.'}</p>
          : <ul className="space-y-1 text-sm">
            {data.avoidable.slice(0, 3).map(({ category, avoidable }) => <li key={'flag:' + category}>از «{category}» شروع کن · {formatToman(avoidable)} علامت‌خورده در این بازه</li>)}
            {data.overBudget.slice(0, 3).map(({ category, excess }) => <li key={'budget:' + category}>بودجهٔ ماه «{category}» · {formatToman(excess)} بالاتر از سقف</li>)}
          </ul>}
      </section>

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
          description="در این بازه تراکنشی نیست. می‌توانی از دکمهٔ افزودن یا از گفتگو تراکنش ثبت کنی."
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
                {tx.txType === 'expense' && <button type="button" aria-pressed={tx.isUnnecessary} disabled={saving}
                  onClick={() => void flagExpense(tx.id, !tx.isUnnecessary)} className="min-h-11 text-xs font-bold text-[#0E6575]">
                  {tx.isUnnecessary ? 'قابل‌کاهش · برداشتن علامت' : 'علامت به‌عنوان قابل‌کاهش'}
                </button>}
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
