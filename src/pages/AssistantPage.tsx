import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  Bot,
  CalendarDays,
  Check,
  CheckSquare,
  ChevronLeft,
  Clock,
  Compass,
  FileBarChart,
  GraduationCap,
  Moon,
  Plus,
  Repeat,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  ACTION_LABEL,
  ACTION_TARGET_PAGE,
} from '../lib/agentActions';
import { formatToman, toPersianDigits } from '../utils/jalali';
import { AppPageId, HabitItem, ScheduleBlock, TaskItem } from '../types/life';
import { isChatRetentionDays, type AssistantTurn, type ChatRetentionDays } from '../types/assistant';
import { recordKinds, recordPages } from '../types/recordChanges';
import {
  AssistantActionType,
  AssistantWidgetType,
  ProposedAssistantAction,
} from '../utils/lifeLogic';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  widgets?: AssistantWidgetType[];
  turnId?: number;
  workspacePageId?: number;
  proposedAction?: (ProposedAssistantAction & {
    applied?: boolean;
    dismissed?: boolean;
  }) | null;
}

const welcomeMessage: ChatMessage = {
  id: 'init',
  role: 'assistant',
  text: 'سلام، اینجا می‌تونی از هر چیزی که ذهنت رو درگیر کرده شروع کنی.',
};

function turnMessages(turn: AssistantTurn): ChatMessage[] {
  return [
    { id: `user-${turn.id}`, role: 'user', text: turn.message },
    {
      id: `assistant-${turn.id}`,
      role: 'assistant',
      turnId: turn.id,
      workspacePageId: turn.workspacePageId,
      text: turn.reply,
      widgets: turn.widgets,
      proposedAction: turn.proposedAction && {
        ...turn.proposedAction,
        applied: turn.decision === 'applied',
        dismissed: turn.decision === 'dismissed',
      },
    },
  ];
}

interface LiveContextData {
  todayJalaliFull: string;
  todayWeekday: string;
  todayRemainingCount: number;
  todayDoneCount: number;
  todayTasks: TaskItem[];
  overdueTasks: TaskItem[];
  todaySchedules: ScheduleBlock[];
  physicsCourse: {
    id: number;
    name: string;
    previousGrade: number | null;
    notes: string | null;
  } | null;
  directMessage: string;
  habits?: HabitItem[];
  todayGregorian?: string;
  financeSummary?: {
    totalExpense: number | null;
    totalIncome: number | null;
    balance: number | null;
  };
  weeklySummary?: {
    adherenceRate: number | null;
    tasksDone: number;
    tasksScheduledTotal: number;
    mainBottleneck: string;
  };
}

const ACTION_ICONS: Partial<Record<
  AssistantActionType,
  React.ComponentType<{ className?: string }>
>> = {
  create_task: CheckSquare,
  complete_task: Check,
  reschedule_task: Clock,
  create_event: CalendarDays,
  add_schedule_block: Clock,
  toggle_habit: Repeat,
  create_habit: Repeat,
  create_goal: Compass,
  log_transaction: Wallet,
  log_sleep: Moon,
  create_journal: FileBarChart,
  remember_fact: FileBarChart,
  record_wake: Moon,
  create_workspace: FileBarChart,
  revise_workspace: FileBarChart,
  record_receivable_payment: Wallet,
};

const QUICK_PROMPTS = [
  'امروز چه کارهایی دارم؟',
  'عقب‌افتاده‌ها رو بچین',
  'یک یادداشت برای امروز ثبت کن',
  'این ماه چقدر خرج کردم؟',
  'عادت‌های امروز رو نشون بده',
];

export const AssistantPage: React.FC<{
  active: boolean;
  refreshKey?: number;
  onDataMutated: () => void;
  onOpenQuickTask?: () => void;
  onNavigate?: (page: AppPageId) => void;
  onOpenWorkspace?: (id: number) => void;
  pendingPrompt?: { text: string; page: string } | null;
  onClearPendingPrompt?: () => void;
}> = ({
  active,
  refreshKey = 0,
  onDataMutated,
  onOpenQuickTask,
  onNavigate,
  onOpenWorkspace,
  pendingPrompt,
  onClearPendingPrompt,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([welcomeMessage]);
  const [historyReady, setHistoryReady] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const [historyRetry, setHistoryRetry] = useState(0);
  const [manageHistory, setManageHistory] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<number | 'all' | null>(null);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [historyNotice, setHistoryNotice] = useState('');
  const [historyMutationError, setHistoryMutationError] = useState('');
  const [retentionDays, setRetentionDays] = useState<ChatRetentionDays>(null);
  const [retentionDraft, setRetentionDraft] = useState<ChatRetentionDays>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [liveData, setLiveData] = useState<LiveContextData | null>(null);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [trayOpen, setTrayOpen] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);
  const consumedPromptRef = useRef<typeof pendingPrompt>(null);

  useEffect(() => {
    if (!active || historyReady) return;
    const controller = new AbortController();
    setHistoryError(false);
    void apiFetch<{ turns: AssistantTurn[]; retentionDays: ChatRetentionDays }>('/api/assistant/chat', { signal: controller.signal })
      .then(({ turns, retentionDays }) => {
        if (controller.signal.aborted) return;
        setMessages([welcomeMessage, ...turns.flatMap(turnMessages)]);
        setRetentionDays(retentionDays ?? null);
        setRetentionDraft(retentionDays ?? null);
        setHistoryReady(true);
      })
      .catch(() => {
        if (!controller.signal.aborted) setHistoryError(true);
      });
    return () => controller.abort();
  }, [active, historyReady, historyRetry]);

  async function confirmHistoryDelete() {
    if (deleteTarget === null || historyBusy || loading || applyingId) return;
    const target = deleteTarget;
    setHistoryBusy(true);
    setHistoryMutationError('');
    setHistoryNotice('');
    try {
      await apiFetch(target === 'all' ? '/api/assistant/chat' : `/api/assistant/chat/${target}`, { method: 'DELETE' });
      setMessages((prev) => target === 'all' ? [welcomeMessage] : prev.filter(({ id }) => id !== `user-${target}` && id !== `assistant-${target}`));
      setDeleteTarget(null);
      setHistoryNotice(target === 'all' ? 'تاریخچه پاک شد.' : 'پیام و پاسخ حذف شدند.');
    } catch (error) {
      setHistoryMutationError(error instanceof Error ? error.message : 'حذف انجام نشد.');
    } finally { setHistoryBusy(false); }
  }

  async function saveChatRetention() {
    if (historyBusy || retentionDays === retentionDraft) return;
    setHistoryBusy(true);
    setHistoryMutationError('');
    setHistoryNotice('');
    try {
      const result = await apiFetch<{ retentionDays: ChatRetentionDays }>('/api/assistant/chat/retention', {
        method: 'PATCH', body: JSON.stringify({ retentionDays: retentionDraft }),
      });
      setRetentionDays(result.retentionDays);
      setHistoryNotice('مدت نگهداری ذخیره شد.');
    } catch (error) {
      setHistoryMutationError(error instanceof Error ? error.message : 'تنظیم ذخیره نشد.');
    } finally { setHistoryBusy(false); }
  }

  const loadLiveContext = useCallback(async () => {
    try {
      const [dash, habitsRes, finRes, weeklyRes] = await Promise.all([
        apiFetch<LiveContextData>('/api/dashboard'),
        apiFetch<{ todayGregorian: string; habits: HabitItem[] }>('/api/habits').catch(
          () => null
        ),
        apiFetch<{
          summary: {
            totalExpense: number | null;
            totalIncome: number | null;
            balance: number | null;
          };
        }>('/api/finance').catch(() => null),
        apiFetch<{
          currentWeek: {
            adherenceRate: number | null;
            tasksDone: number;
            tasksScheduledTotal: number;
            mainBottleneck: string;
          };
        }>('/api/reviews/weekly').catch(() => null),
      ]);
      setLiveData({
        ...dash,
        habits: habitsRes?.habits,
        todayGregorian: habitsRes?.todayGregorian,
        financeSummary: finRes?.summary,
        weeklySummary: weeklyRes?.currentWeek,
      });
    } catch {
      // Quietly omit context if offline or unauthenticated
    }
  }, []);

  useEffect(() => {
    if (active) void loadLiveContext();
  }, [active, loadLiveContext, refreshKey]);

  useEffect(() => {
    if (active) endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [active, messages, loading]);

  const sendMessage = useCallback(
    async (textToSend: string, activePage: string = 'assistant') => {
      const trimmed = textToSend.trim();
      if (!trimmed || loading || !historyReady || historyBusy || deleteTarget !== null) return;

      setTrayOpen(false);
      const userMsg: ChatMessage = {
        id: String(Date.now()),
        role: 'user',
        text: trimmed,
      };
      setMessages((prev) => [...prev, userMsg]);
      setInput('');
      setLoading(true);

      try {
        const res = await apiFetch<AssistantTurn>('/api/assistant/chat', {
          method: 'POST',
          body: JSON.stringify({
            message: trimmed,
            activePage,
          }),
        });
        setMessages((prev) => [...prev.filter((m) => m.id !== userMsg.id), ...turnMessages(res)]);
      } catch (err: unknown) {
        setMessages((prev) => [
          ...prev,
          {
            id: `${Date.now()}-err`,
            role: 'assistant',
            text: (err as Error).message || 'خطا در ارتباط با ایجنت هوشمند.',
          },
        ]);
      } finally {
        setLoading(false);
      }
    },
    [historyReady, loading, historyBusy, deleteTarget]
  );

  useEffect(() => {
    if (pendingPrompt && consumedPromptRef.current !== pendingPrompt && !loading && historyReady && !historyBusy && deleteTarget === null) {
      consumedPromptRef.current = pendingPrompt;
      const prompt = pendingPrompt;
      onClearPendingPrompt?.();
      void sendMessage(prompt.text, prompt.page);
    }
  }, [pendingPrompt, loading, historyReady, historyBusy, deleteTarget, onClearPendingPrompt, sendMessage]);

  const decideAction = async (message: ChatMessage, decision: 'applied' | 'dismissed') => {
    const action = message.proposedAction;
    if (!action || applyingId) return;
    setApplyingId(message.id);
    setDecisionError(null);
    try {
      if (!message.turnId) throw new Error('این پیشنهاد دیگر معتبر نیست.');
      const turn = await apiFetch<AssistantTurn>(`/api/assistant/chat/${message.turnId}/decision`, {
        method: 'POST', body: JSON.stringify({ decision }),
      });
      setMessages((prev) => prev.map((m) => m.id === message.id ? turnMessages(turn)[1] : m));
      if (action.type === 'record_wake' && decision === 'applied') {
        void apiFetch('/api/push/process-mine', { method: 'POST' }).catch(() => {});
      }
      if (decision === 'applied') onDataMutated();
    } catch (error) {
      setDecisionError(error instanceof Error ? error.message : 'ثبت تصمیم انجام نشد.');
    } finally {
      setApplyingId(null);
    }
  };

  const toggleTaskInline = async (task: TaskItem) => {
    const nextStatus = task.status === 'done' ? 'scheduled' : 'done';
    await apiFetch(`/api/tasks/${task.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus }),
    });
    onDataMutated();
    loadLiveContext();
  };

  const toggleHabitInline = async (habitId: number) => {
    if (!liveData?.todayGregorian) return;
    await apiFetch(`/api/habits/${habitId}/toggle`, {
      method: 'POST',
      body: JSON.stringify({ dateGregorian: liveData.todayGregorian }),
    });
    onDataMutated();
    loadLiveContext();
  };

  const renderWidget = (widget: AssistantWidgetType) => {
    if (!liveData) return null;

    if (widget === 'today_tasks') {
      const list = [...liveData.overdueTasks.slice(0, 2), ...liveData.todayTasks.slice(0, 3)];
      return (
        <div
          key={widget}
          className="mt-2.5 rounded-[18px] bg-[#F6F8FA] p-3 space-y-2"
        >
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-extrabold text-[#0E1116]">کارهای امروز و عقب‌افتاده</span>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('tasks')}
                className="font-bold text-[#0891B2] inline-flex items-center gap-0.5"
              >
                <span>همه وظایف</span>
                <ChevronLeft className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
          </div>
          {list.length === 0 ? (
            <p className="text-[11px] text-[#5B6475]">کاری برای امروز ثبت نشده است.</p>
          ) : (
            <div className="space-y-1.5">
              {list.map((t) => {
                const isDone = t.status === 'done';
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => toggleTaskInline(t)}
                    className="w-full min-h-[36px] rounded-[12px] bg-white px-2.5 py-1.5 flex items-center gap-2 text-right active:scale-[0.99] transition-transform"
                  >
                    <span
                      className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${
                        isDone ? 'bg-[#0E1116] text-white' : 'bg-[#EDF1F5] text-transparent'
                      }`}
                    >
                      <Check className="w-3 h-3" aria-hidden="true" />
                    </span>
                    <span
                      className={`flex-1 min-w-0 truncate text-xs font-semibold ${
                        isDone ? 'line-through text-[#8C96A6]' : 'text-[#0E1116]'
                      }`}
                    >
                      {t.title}
                    </span>
                    {t.scheduledTime && (
                      <span className="text-[10px] font-mono-nums text-[#0891B2] shrink-0">
                        {toPersianDigits(t.scheduledTime)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    if (widget === 'habits_today' && liveData.habits) {
      const active = liveData.habits.filter((h) => !h.isPaused).slice(0, 4);
      return (
        <div
          key={widget}
          className="mt-2.5 rounded-[18px] bg-[#F6F8FA] p-3 space-y-2"
        >
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-extrabold text-[#0E1116]">تیک عادت‌های امروز</span>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('habits')}
                className="font-bold text-[#0891B2] inline-flex items-center gap-0.5"
              >
                <span>بخش عادت‌ها</span>
                <ChevronLeft className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {active.map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => toggleHabitInline(h.id)}
                className={`min-h-[38px] rounded-[12px] px-2.5 py-1.5 flex items-center gap-1.5 text-right text-[11px] font-bold transition-colors ${
                  h.completedToday
                    ? 'bg-[#0E1116] text-white'
                    : 'bg-white text-[#0E1116]'
                }`}
              >
                <Check
                  className={`w-3.5 h-3.5 shrink-0 ${
                    h.completedToday ? 'text-[#22D3EE]' : 'text-[#8C96A6]'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">{h.title}</span>
              </button>
            ))}
          </div>
        </div>
      );
    }

    if (widget === 'finance_summary' && liveData.financeSummary) {
      return (
        <div
          key={widget}
          className="mt-2.5 rounded-[18px] bg-[#F6F8FA] p-3 space-y-2"
        >
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-extrabold text-[#0E1116]">خلاصه مالی این ماه</span>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('finance')}
                className="font-bold text-[#0891B2] inline-flex items-center gap-0.5"
              >
                <span>جزئیات مالی</span>
                <ChevronLeft className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="col-span-2 rounded-[12px] bg-white p-2.5">
              <p className="text-[10px] text-[#5B6475]">موجودی فعلی</p>
              <p className="text-xs font-extrabold text-[#0891B2] mt-0.5 tabular-nums">
                {liveData.financeSummary.balance === null ? 'موجودی مبنا ثبت نشده' : formatToman(liveData.financeSummary.balance)}
              </p>
            </div>
            <div className="rounded-[12px] bg-white p-2.5">
              <p className="text-[10px] text-[#5B6475]">هزینهٔ این ماه</p>
              <p className="text-xs font-extrabold text-[#0E1116] mt-0.5 tabular-nums">
                {formatToman(liveData.financeSummary.totalExpense)}
              </p>
            </div>
            <div className="rounded-[12px] bg-white p-2.5">
              <p className="text-[10px] text-[#5B6475]">درآمد این ماه</p>
              <p className="text-xs font-extrabold text-[#0891B2] mt-0.5 tabular-nums">
                {formatToman(liveData.financeSummary.totalIncome)}
              </p>
            </div>
          </div>
        </div>
      );
    }

    if (widget === 'schedule_today') {
      return (
        <div
          key={widget}
          className="mt-2.5 rounded-[18px] bg-[#F6F8FA] p-3 space-y-2"
        >
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-extrabold text-[#0E1116]">
              برنامه {liveData.todayWeekday}
            </span>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('daily')}
                className="font-bold text-[#0891B2] inline-flex items-center gap-0.5"
              >
                <span>برنامه هفتگی</span>
                <ChevronLeft className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
          </div>
          {liveData.todaySchedules.length === 0 ? (
            <p className="text-[11px] text-[#5B6475]">کلاس یا برنامه ثابتی برای امروز نیست.</p>
          ) : (
            <div className="space-y-1.5">
              {liveData.todaySchedules.slice(0, 3).map((s) => (
                <div
                  key={s.id}
                  className="rounded-[12px] bg-white px-2.5 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <span className="font-bold text-[#0E1116] truncate">{s.title}</span>
                  <span className="font-mono-nums text-[11px] text-[#0891B2] shrink-0">
                    {toPersianDigits(s.startTime)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      );
    }

    if (widget === 'physics_status' && liveData.physicsCourse) {
      return (
        <div
          key={widget}
          className="mt-2.5 rounded-[18px] bg-[#ECFEFF] p-3 space-y-1.5"
        >
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-extrabold text-[#0E1116] flex items-center gap-1">
              <GraduationCap className="w-3.5 h-3.5 text-[#0891B2]" aria-hidden="true" />
              <span>{liveData.physicsCourse.name}</span>
            </span>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('university')}
                className="font-bold text-[#0891B2] inline-flex items-center gap-0.5"
              >
                <span>بخش دانشگاه</span>
                <ChevronLeft className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
          </div>
          <p className="text-[11px] text-[#0E1116]/80 leading-5">
            {liveData.physicsCourse.previousGrade != null
              ? `سابقه قبلی: نمره ${toPersianDigits(liveData.physicsCourse.previousGrade)} — مرور هفتگی ضروری است.`
              : liveData.physicsCourse.notes || 'درس اولویت‌دار ترم جاری.'}
          </p>
        </div>
      );
    }

    if (widget === 'weekly_summary' && liveData.weeklySummary) {
      return (
        <div
          key={widget}
          className="mt-2.5 rounded-[18px] bg-[#F6F8FA] p-3 space-y-1.5"
        >
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-extrabold text-[#0E1116]">جمع‌بندی هفته</span>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('weekly')}
                className="font-bold text-[#0891B2] inline-flex items-center gap-0.5"
              >
                <span>گزارش کامل</span>
                <ChevronLeft className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
          </div>
          <p className="text-[11px] text-[#0E1116] font-semibold">
            {toPersianDigits(liveData.weeklySummary.tasksDone)} از{' '}
            {toPersianDigits(liveData.weeklySummary.tasksScheduledTotal)} کار انجام شده
            {liveData.weeklySummary.adherenceRate !== null
              ? ` · پایبندی ${toPersianDigits(liveData.weeklySummary.adherenceRate)}٪`
              : ''}
          </p>
          <p className="text-[11px] text-[#5B6475] leading-5">
            {liveData.weeklySummary.mainBottleneck}
          </p>
        </div>
      );
    }

    return null;
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="flex-none px-4 pt-1">
        <button type="button" aria-expanded={manageHistory} disabled={!historyReady}
          className="min-h-11 text-xs font-bold text-[#0E6575] disabled:opacity-50"
          onClick={() => { setManageHistory(!manageHistory); setHistoryNotice(''); }}>
          مدیریت گفتگو
        </button>
        {manageHistory && <section aria-label="تنظیمات تاریخچه" className="card-surface space-y-2 rounded-2xl p-3 text-sm">
          <div className="flex items-end gap-2">
            <label className="min-w-0 flex-1">پاک‌سازی خودکار
              <select className="input-surface block min-h-11 w-full rounded-lg px-2" disabled={historyBusy}
                value={retentionDraft ?? 'off'} onChange={(event) => {
                  const value = event.target.value === 'off' ? null : Number(event.target.value);
                  if (isChatRetentionDays(value)) setRetentionDraft(value);
                }}>
                <option value="off">خاموش</option>
                <option value="7">بعد از ۷ روز</option>
                <option value="30">بعد از ۳۰ روز</option>
                <option value="90">بعد از ۹۰ روز</option>
              </select>
            </label>
            <button className="btn-dark min-h-11 rounded-xl px-3 disabled:opacity-50" type="button"
              disabled={historyBusy || retentionDays === retentionDraft} onClick={() => void saveChatRetention()}>ذخیره</button>
          </div>
          <p className="text-xs text-slate-600">پاک‌سازی روزانه است. کارها، اطلاعات تأییدشده و حافظهٔ جداگانهٔ ایجنت باقی می‌مانند.</p>
          <button type="button" className="flex min-h-11 items-center gap-1.5 font-bold text-red-700 disabled:opacity-50"
            disabled={historyBusy || loading || applyingId !== null || !messages.some(({ turnId }) => turnId)}
            onClick={() => { setHistoryMutationError(''); setDeleteTarget('all'); }}>
            <Trash2 className="h-4 w-4" aria-hidden="true" /> پاک‌کردن کل تاریخچه
          </button>
        </section>}
        {deleteTarget !== null && <section aria-label="تأیید حذف گفتگو" className="card-surface space-y-2 rounded-2xl p-3 text-sm">
          <p>{deleteTarget === 'all' ? 'تمام پیام‌ها و پاسخ‌های این گفتگو برای همیشه پاک شوند؟' : 'این پیام و پاسخ ایجنت برای همیشه پاک شوند؟'}</p>
          <div className="flex gap-2">
            <button type="button" className="min-h-11 rounded-lg bg-red-700 px-3 font-bold text-white disabled:opacity-50"
              disabled={historyBusy} onClick={() => void confirmHistoryDelete()}>تأیید حذف</button>
            <button type="button" className="min-h-11 px-3" disabled={historyBusy} onClick={() => setDeleteTarget(null)}>لغو</button>
          </div>
        </section>}
        {historyMutationError && <p role="alert" className="text-xs text-red-700">{historyMutationError}</p>}
        {historyNotice && <p role="status" className="text-xs text-[#0E6575]">{historyNotice}</p>}
      </div>
      {/* Scrollable AI Conversation Stream */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-2 pb-3 space-y-3.5">
        {/* Compact Calm Live Context Strip */}
        {liveData && (
          <div className="card-surface rounded-[22px] p-3.5 flex items-center gap-3">
            <div className="w-10 h-10 icon-well-dark flex items-center justify-center shrink-0">
              <Compass className="w-5 h-5 text-[#22D3EE]" strokeWidth={2.1} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold text-[#0E1116] truncate">
                  {liveData.todayJalaliFull || 'امروز'}
                </span>
                <span className="text-[11px] text-[#5B6475] shrink-0">
                  {toPersianDigits(liveData.todayRemainingCount ?? 0)} کار ·{' '}
                  {toPersianDigits(liveData.overdueTasks?.length ?? 0)} عقب‌افتاده
                </span>
              </div>
              <p className="text-[11px] text-[#5B6475] truncate mt-0.5">
                {liveData.directMessage || 'همه بخش‌ها متصل هستند؛ فرمان بده تا اجرا کنم.'}
              </p>
            </div>
          </div>
        )}

        {/* Messages */}
        <div className="flex flex-col gap-3">
          {messages.map((m) => {
            const ActionIcon = m.proposedAction
              ? ACTION_ICONS[m.proposedAction.type] || CheckSquare
              : null;
            const actionLabel = m.proposedAction
              ? ACTION_LABEL[m.proposedAction.type] || 'اقدام پیشنهادی'
              : '';
            const recordKind = recordKinds.find((kind) => kind === m.proposedAction?.payload.kind);
            const targetPage = m.proposedAction ? (recordKind && ['edit_record', 'delete_record'].includes(m.proposedAction.type)
              ? recordPages[recordKind] : ACTION_TARGET_PAGE[m.proposedAction.type]) : null;

            return (
              <div
                key={m.id}
                className={`max-w-[92%] rounded-[22px] px-4 py-3 text-sm leading-6 ${
                  m.role === 'user'
                    ? 'self-start bg-[#0E1116] text-white rounded-br-[6px] shadow-md'
                    : 'self-end card-surface text-[#0E1116] rounded-bl-[6px]'
                }`}
              >
                {m.role === 'assistant' && (
                  <div className="flex items-center gap-2 mb-1.5">
                    <span className="w-6 h-6 rounded-[8px] icon-well-cyan flex items-center justify-center shrink-0">
                      <Bot className="w-3.5 h-3.5" strokeWidth={2.2} aria-hidden="true" />
                    </span>
                    <span className="flex-1 text-[11px] font-bold text-[#5B6475]">
                      ایجنت هوشمند
                    </span>
                    {m.turnId && <button type="button" className="flex min-h-11 min-w-11 items-center justify-center text-[#5B6475] disabled:opacity-50"
                      aria-label="حذف این پیام و پاسخ" disabled={historyBusy || loading || applyingId !== null || deleteTarget !== null}
                      onClick={() => { setHistoryMutationError(''); setDeleteTarget(m.turnId!); }}>
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>}
                  </div>
                )}

                <p className="whitespace-pre-line break-words">{m.text}</p>

                {/* Live Interactive Domain Widgets */}
                {m.role === 'assistant' &&
                  m.widgets &&
                  m.widgets.length > 0 &&
                  m.widgets.map((w) => renderWidget(w))}

                {/* Proposed Action Execution Card */}
                {m.proposedAction && !m.proposedAction.dismissed && (
                  <div className="mt-3 bg-[#F6F8FA] rounded-[18px] p-3 space-y-2.5">
                    <div className="flex items-center gap-2.5">
                      {ActionIcon && (
                        <span className="w-8 h-8 rounded-[10px] icon-well-cyan flex items-center justify-center shrink-0">
                          <ActionIcon className="w-4 h-4" aria-hidden="true" />
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-[10px] font-bold text-[#0891B2]">
                          {actionLabel}
                        </p>
                        <p className="whitespace-pre-line break-words text-xs font-bold text-[#0E1116] leading-5">
                          {m.proposedAction.summary}
                        </p>
                      </div>
                    </div>

                    {m.proposedAction.applied ? (
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-[#059669] flex items-center gap-1">
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>ذخیره و اعمال شد.</span>
                        </span>
                        {targetPage && onNavigate && (
                          <button
                            type="button"
                            onClick={() => m.workspacePageId && onOpenWorkspace
                              ? onOpenWorkspace(m.workspacePageId) : onNavigate(targetPage)}
                            className="text-[11px] font-bold text-[#0891B2] inline-flex items-center gap-0.5"
                          >
                            <span>مشاهده</span>
                            <ChevronLeft className="w-3 h-3" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={applyingId !== null}
                          onClick={() => void decideAction(m, 'applied')}
                          className="flex-1 min-h-[40px] px-3 rounded-[14px] btn-dark text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
                        >
                          <Check className="w-3.5 h-3.5 text-[#22D3EE]" aria-hidden="true" />
                          <span>
                            {applyingId === m.id ? 'در حال اجرا...' : m.proposedAction.type === 'delete_record' ? 'تأیید و حذف' : 'تأیید و اجرا'}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={applyingId !== null}
                          onClick={() => void decideAction(m, 'dismissed')}
                          aria-label="رد کردن اقدام پیشنهادی"
                          className="min-h-[40px] px-3 rounded-[14px] bg-white text-[#5B6475] text-xs font-semibold flex items-center justify-center gap-1"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>لغو</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {loading && (
            <div className="self-end card-surface rounded-[22px] rounded-bl-[6px] px-4 py-3 flex items-center gap-2 text-xs text-[#5B6475]">
              <span className="w-2 h-2 rounded-full bg-[#0E1116] animate-bounce" />
              <span className="w-2 h-2 rounded-full bg-[#0891B2] animate-bounce [animation-delay:120ms]" />
              <span className="w-2 h-2 rounded-full bg-[#06B6D4] animate-bounce [animation-delay:240ms]" />
              <span className="mr-1">در حال بررسی اطلاعات...</span>
            </div>
          )}
          <div ref={endRef} />
          {decisionError && <p role="alert" className="text-sm text-red-700">{decisionError}</p>}
          {historyError && (
            <button type="button" className="text-sm text-red-700" onClick={() => setHistoryRetry((n) => n + 1)}>
              تاریخچه در دسترس نیست. تلاش دوباره
            </button>
          )}
        </div>
      </div>

      {/* Bottom-Pinned Composer (Owns entire bottom dock on chat mode) */}
      <div className="flex-none px-3.5 pt-1 pb-2.5 pb-safe space-y-2 bg-gradient-to-t from-[#F6F8FA] via-[#F6F8FA]/95 to-transparent">
        {trayOpen && (
          <div className="card-surface rounded-[22px] p-2.5 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setTrayOpen(false);
                onOpenQuickTask?.();
              }}
              className="min-h-[42px] px-3 rounded-[14px] bg-[#F6F8FA] text-xs font-bold text-[#0E1116] flex items-center gap-2"
            >
              <CheckSquare className="w-4 h-4 text-[#0891B2]" aria-hidden="true" />
              <span>کار سریع</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTrayOpen(false);
                setInput('امروز ... هزار تومن بابت ... خرج کردم');
              }}
              className="min-h-[42px] px-3 rounded-[14px] bg-[#F6F8FA] text-xs font-bold text-[#0E1116] flex items-center gap-2"
            >
              <Wallet className="w-4 h-4 text-[#0891B2]" aria-hidden="true" />
              <span>ثبت هزینه</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTrayOpen(false);
                setInput('امروز عادت ... رو انجام دادم، تیک بزن');
              }}
              className="min-h-[42px] px-3 rounded-[14px] bg-[#F6F8FA] text-xs font-bold text-[#0E1116] flex items-center gap-2"
            >
              <Repeat className="w-4 h-4 text-[#0891B2]" aria-hidden="true" />
              <span>تیک عادت</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTrayOpen(false);
                setInput('دیشب ساعت ... خوابیدم و ساعت ... بیدار شدم');
              }}
              className="min-h-[42px] px-3 rounded-[14px] bg-[#F6F8FA] text-xs font-bold text-[#0E1116] flex items-center gap-2"
            >
              <Moon className="w-4 h-4 text-[#0891B2]" aria-hidden="true" />
              <span>ثبت خواب</span>
            </button>
          </div>
        )}

        {/* Quick Prompt Chips */}
        <div className="flex gap-1.5 overflow-x-auto pb-0.5 pl-4 no-scrollbar [mask-image:linear-gradient(to_right,transparent_0%,black_10%)]">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={loading || !historyReady}
              onClick={() => sendMessage(q)}
              className="min-h-[34px] px-3 rounded-[14px] bg-white border border-[#E5EBF1] text-[11px] font-bold text-[#0E1116] whitespace-nowrap shrink-0 active:scale-[0.97] transition-transform"
            >
              {q}
            </button>
          ))}
        </div>

        {/* Sticky Bottom Chat Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
          className="floating-dock p-1.5 flex items-end gap-1.5"
        >
          <button
            type="button"
            onClick={() => setTrayOpen(!trayOpen)}
            aria-label="ابزارهای سریع ایجنت"
            aria-expanded={trayOpen}
            className={`w-10 h-10 flex items-center justify-center shrink-0 transition-transform ${
              trayOpen ? 'icon-well-dark rotate-45' : 'icon-well-soft text-[#5B6475]'
            }`}
          >
            <Plus className="w-4 h-4" strokeWidth={2.3} />
          </button>

          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendMessage(input);
              }
            }}
            placeholder="به ایجنت بگو چیکار کنه یا بپرس..."
            className="flex-1 bg-transparent min-h-[40px] max-h-[100px] py-2 px-2 text-sm text-[#0E1116] placeholder:text-[#8C96A6] resize-none focus:outline-none leading-5"
          />

          <button
            type="submit"
            disabled={loading || !historyReady || historyBusy || deleteTarget !== null || !input.trim()}
            aria-label="ارسال پیام به دستیار"
            className="w-10 h-10 icon-well-dark flex items-center justify-center shrink-0 disabled:opacity-35 active:scale-95 transition-transform"
          >
            <ArrowUp className="w-4 h-4" strokeWidth={2.5} />
          </button>
        </form>
      </div>
    </div>
  );
};
