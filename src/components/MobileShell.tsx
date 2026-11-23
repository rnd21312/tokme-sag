import React, { lazy, Suspense, useEffect, useState } from 'react';
import {
  Activity,
  BookOpen,
  Bot,
  Briefcase,
  CalendarDays,
  CheckSquare,
  Clock,
  Compass,
  FileBarChart,
  FolderKanban,
  GraduationCap,
  LayoutGrid,
  Plus,
  Repeat,
  Settings,
  Target,
  Wallet,
  X,
} from 'lucide-react';
import { AppPageId } from '../types/life';
import { apiFetch } from '../lib/api';
import { pageFromLocation, pagePath, workspaceIdFromLocation, workspacePath } from '../utils/appRoutes';
import { DynamicBottomBar } from './DynamicBottomBar';
import { QuickTaskModal } from './QuickTaskModal';
import { OfflineIndicator } from './PWAInstallButton';
import { DashboardPage } from '../pages/DashboardPage';
import { DailyPlanPage } from '../pages/DailyPlanPage';
import { CalendarPage } from '../pages/CalendarPage';
import { TasksPage } from '../pages/TasksPage';
import { UniversityPage } from '../pages/UniversityPage';
import { GoalsPage } from '../pages/GoalsPage';
import { HabitsPage } from '../pages/HabitsPage';
import { ProjectsPage } from '../pages/ProjectsPage';
import { CareerPage } from '../pages/CareerPage';
import { FinancePage } from '../pages/FinancePage';
import { LifestylePage } from '../pages/LifestylePage';
import { JournalPage } from '../pages/JournalPage';
import { WeeklyReviewPage } from '../pages/WeeklyReviewPage';
import { AssistantPage } from '../pages/AssistantPage';
import { PageLoader } from './SectionState';
import { corePages, type Personalization } from '../types/personalization';

const SettingsPage = lazy(() => import('../pages/SettingsPage').then(({ SettingsPage }) => ({ default: SettingsPage })));
const WorkspacePage = lazy(() => import('../pages/WorkspacePage').then(({ WorkspacePage }) => ({ default: WorkspacePage })));

const PAGE_TITLES: Record<AppPageId, string> = {
  assistant: 'دستیار هوشمند',
  daily: 'برنامه روزانه و هفتگی',
  tasks: 'وظایف',
  habits: 'عادت‌ها',
  finance: 'مدیریت مالی',
  calendar: 'تقویم شمسی',
  university: 'دانشگاه',
  goals: 'اهداف',
  projects: 'پروژه‌ها',
  career: 'کار و یادگیری',
  lifestyle: 'سلامت و خواب',
  journal: 'یادداشت‌ها',
  weekly: 'گزارش هفتگی',
  dashboard: 'نمای کلی',
  settings: 'تنظیمات',
  workspace: 'فضاهای من',
};

const MENU_ITEMS: Array<{
  id: AppPageId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'assistant', label: 'دستیار هوشمند', icon: Bot },
  { id: 'calendar', label: 'تقویم شمسی', icon: CalendarDays },
  { id: 'journal', label: 'یادداشت‌ها', icon: BookOpen },
  { id: 'workspace', label: 'فضاهای من', icon: LayoutGrid },
  { id: 'daily', label: 'برنامه هفتگی', icon: Clock },
  { id: 'tasks', label: 'وظایف', icon: CheckSquare },
  { id: 'habits', label: 'عادت‌ها', icon: Repeat },
  { id: 'university', label: 'دانشگاه', icon: GraduationCap },
  { id: 'finance', label: 'مدیریت مالی', icon: Wallet },
  { id: 'goals', label: 'اهداف', icon: Target },
  { id: 'projects', label: 'پروژه‌ها', icon: FolderKanban },
  { id: 'career', label: 'کار و یادگیری', icon: Briefcase },
  { id: 'lifestyle', label: 'سلامت و خواب', icon: Activity },
  { id: 'weekly', label: 'گزارش هفتگی', icon: FileBarChart },
  { id: 'dashboard', label: 'نمای کلی', icon: Compass },
  { id: 'settings', label: 'تنظیمات', icon: Settings },
];

export const MobileShell: React.FC = () => {
  const [activePage, setActivePage] = useState(() => pageFromLocation(window.location));
  const [workspaceId, setWorkspaceId] = useState(() => workspaceIdFromLocation(window.location));
  const [menuOpen, setMenuOpen] = useState(false);
  const [quickTaskOpen, setQuickTaskOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [personalization, setPersonalization] = useState<Personalization | null>(null);
  const [legacyWorkspaceId, setLegacyWorkspaceId] = useState<number | null>(null);
  const [pendingAgentPrompt, setPendingAgentPrompt] = useState<{ text: string; page: string } | null>(null);

  const triggerRefresh = () => setRefreshKey((k) => k + 1);

  useEffect(() => {
    const controller = new AbortController();
    void apiFetch<Personalization>('/api/personalization', { signal: controller.signal })
      .then(setPersonalization).catch(() => {});
    return () => controller.abort();
  }, [refreshKey, activePage, menuOpen]);

  useEffect(() => {
    const syncPage = () => {
      setActivePage(pageFromLocation(window.location));
      setWorkspaceId(workspaceIdFromLocation(window.location));
      setMenuOpen(false);
    };

    window.addEventListener('popstate', syncPage);
    return () => window.removeEventListener('popstate', syncPage);
  }, []);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const handler = async (event: MessageEvent) => {
      if (event.data?.type === 'NOTIFICATION_TASK_ACTION' && event.data.taskId) {
        if (event.data.action === 'done') {
          await apiFetch(`/api/tasks/${event.data.taskId}`, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'done' }),
          });
        } else if (event.data.action === 'snooze10') {
          await apiFetch(`/api/tasks/${event.data.taskId}/snooze`, {
            method: 'POST',
            body: JSON.stringify({ minutes: 10 }),
          });
        }
        triggerRefresh();
      }
    };
    navigator.serviceWorker.addEventListener('message', handler);
    return () => navigator.serviceWorker.removeEventListener('message', handler);
  }, []);

  useEffect(() => {
    const checkDue = () => {
      apiFetch('/api/push/process-mine', { method: 'POST' }).catch(() => {});
    };
    checkDue();
    const timer = window.setInterval(checkDue, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const navigate = (page: AppPageId, id?: number) => {
    setLegacyWorkspaceId(null);
    const path = page === 'workspace' ? workspacePath(id) : pagePath(page);
    if (window.location.pathname !== path) window.history.pushState(null, '', path);
    setActivePage(page);
    setWorkspaceId(page === 'workspace' ? id ?? null : null);
    setMenuOpen(false);
  };

  const openChatWithPrompt = (prompt: string) => {
    setPendingAgentPrompt({ text: prompt, page: activePage === 'workspace' && workspaceId ? `workspace-${workspaceId}` : activePage });
    navigate('assistant');
  };

  const isChatMode = activePage === 'assistant';

  return (
    <div className="h-[100dvh] w-full overflow-hidden bg-[#F6F8FA] text-[#0E1116] flex flex-col">
      {/* Compact 48px 3-Zone Editorial Top Bar */}
      <header className="flex-none z-30 h-12 bg-[#F6F8FA]/95 backdrop-blur-md px-3.5 grid grid-cols-[1fr_auto_1fr] items-center pt-safe">
        <div className="justify-self-start">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="باز کردن فهرست بخش‌ها"
            className="h-9 px-2.5 icon-well-soft flex items-center gap-1.5 text-[#0E1116] text-xs font-bold active:scale-95 transition-transform"
          >
            <LayoutGrid className="w-4 h-4 text-[#0891B2]" strokeWidth={2.2} aria-hidden="true" />
            <span>بخش‌ها</span>
          </button>
        </div>

        <h1 className="text-[14px] font-extrabold text-[#0E1116] truncate px-2 text-center">
          {(activePage === 'dashboard' && personalization?.home?.title) || PAGE_TITLES[activePage]}
        </h1>

        <div className="justify-self-end">
          {isChatMode ? (
            <button
              type="button"
              onClick={() => setQuickTaskOpen(true)}
              aria-label="ثبت سریع وظیفه جدید"
              className="w-9 h-9 icon-well-dark flex items-center justify-center active:scale-95 transition-transform"
            >
              <Plus className="w-4 h-4" strokeWidth={2.5} aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => navigate('assistant')}
              aria-label="بازگشت به دستیار هوشمند"
              className="h-9 px-2.5 icon-well-dark flex items-center gap-1.5 text-xs font-bold active:scale-95 transition-transform"
            >
              <Bot className="w-3.5 h-3.5 text-[#22D3EE]" strokeWidth={2.2} aria-hidden="true" />
              <span>ایجنت</span>
            </button>
          )}
        </div>
      </header>

      <OfflineIndicator />

      {/* Main Content Workspace */}
        <main hidden={!isChatMode} className={isChatMode ? 'flex-1 min-h-0 w-full max-w-md mx-auto flex flex-col' : 'hidden'}>
          <AssistantPage
          active={isChatMode}
            refreshKey={refreshKey}
            onDataMutated={triggerRefresh}
            onOpenQuickTask={() => setQuickTaskOpen(true)}
            onNavigate={navigate}
          onOpenWorkspace={(id) => navigate('workspace', id)}
            pendingPrompt={pendingAgentPrompt}
            onClearPendingPrompt={() => setPendingAgentPrompt(null)}
          />
        </main>
      {!isChatMode && (
        <>
          <main className="flex-1 min-h-0 overflow-y-auto w-full max-w-md mx-auto px-4 py-3 pb-4">
            {activePage === 'dashboard' && (
              <DashboardPage
                refreshKey={refreshKey}
                onNavigate={navigate}
                onRefresh={triggerRefresh}
                onOpenQuickTask={() => setQuickTaskOpen(true)}
                onOpenChatWithPrompt={openChatWithPrompt}
                personalization={personalization}
              />
            )}
            {activePage === 'daily' && (
              <DailyPlanPage
                refreshKey={refreshKey}
                onRefresh={triggerRefresh}
                onOpenChatWithPrompt={openChatWithPrompt}
              />
            )}
            {activePage === 'calendar' && <CalendarPage refreshKey={refreshKey} />}
            {activePage === 'tasks' && (
              <TasksPage refreshKey={refreshKey} onRefresh={triggerRefresh} />
            )}
            {activePage === 'university' && <UniversityPage refreshKey={refreshKey} />}
            {activePage === 'goals' && <GoalsPage refreshKey={refreshKey} />}
            {activePage === 'habits' && <HabitsPage refreshKey={refreshKey} />}
            {activePage === 'projects' && <ProjectsPage refreshKey={refreshKey} />}
            {activePage === 'career' && <CareerPage refreshKey={refreshKey} />}
            {activePage === 'finance' && <FinancePage refreshKey={refreshKey}
              onRefresh={triggerRefresh} onOpenWorkspace={(id) => navigate('workspace', id)} />}
            {activePage === 'workspace' && (
              <Suspense fallback={<PageLoader label="در حال بارگذاری فضا…" />}>
                {workspaceId && workspaceId === personalization?.financePageId && legacyWorkspaceId !== workspaceId ? (
                  <>
                    <button className="min-h-11 text-sm text-[#0E6575]" type="button" onClick={() => setLegacyWorkspaceId(workspaceId)}>مشاهده جدول قبلی</button>
                    <FinancePage title="درآمد و هزینه" refreshKey={refreshKey} onRefresh={triggerRefresh} onOpenWorkspace={(id) => navigate('workspace', id)} />
                  </>
                ) : <>
                  {legacyWorkspaceId === workspaceId && workspaceId !== null && <button className="min-h-11 text-sm text-[#0E6575]"
                    type="button" onClick={() => setLegacyWorkspaceId(null)}>بازگشت به گزارش مالی</button>}
                  <WorkspacePage key={workspaceId ?? 'list'} pageId={workspaceId} refreshKey={refreshKey}
                  onOpenWorkspace={(id) => navigate('workspace', id)} onBack={() => navigate('workspace')}
                  onOpenChat={() => navigate('assistant')} onDataMutated={triggerRefresh} />
                </>}
              </Suspense>
            )}
            {activePage === 'lifestyle' && <LifestylePage refreshKey={refreshKey} />}
            {activePage === 'journal' && <JournalPage refreshKey={refreshKey} />}
            {activePage === 'weekly' && (
              <WeeklyReviewPage
                refreshKey={refreshKey}
                onOpenChatWithPrompt={openChatWithPrompt}
              />
            )}
            {activePage === 'settings' && (
              <Suspense fallback={<PageLoader label="در حال بارگذاری تنظیمات…" />}>
                <SettingsPage />
              </Suspense>
            )}
          </main>

          <DynamicBottomBar
            onOpenChatWithPrompt={openChatWithPrompt}
          />
        </>
      )}

      {/* Clean Page Switcher Bottom Sheet (Moves navigation cleanly out of bottom dock) */}
      {menuOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#0E1116]/35 backdrop-blur-xs flex items-end justify-center"
          role="dialog"
          aria-modal="true"
          aria-label="فهرست بخش‌های اپلیکیشن"
        >
          <div className="w-full max-w-md max-h-[88dvh] overflow-y-auto overscroll-contain bg-white rounded-t-[28px] shadow-2xl p-5 pb-8 space-y-4">
            <div className="mx-auto w-10 h-1 rounded-full bg-[#E5EBF1]" />
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-extrabold text-[#0E1116]">
                  بخش‌های زندگی من
                </h2>
                <p className="text-[11px] text-[#5B6475] mt-0.5">
                  بخش‌های تازه از گفتگو یا با ثبت داده اضافه می‌شوند.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label="بستن منو"
                className="w-10 h-10 icon-well-soft flex items-center justify-center text-[#5B6475]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              {MENU_ITEMS.filter(({ id }) => (personalization?.sections ?? corePages).includes(id)).map((item) => {
                const Icon = item.icon;
                const active = activePage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className={`min-h-[76px] rounded-[20px] p-2.5 flex flex-col items-center justify-center gap-2 text-center transition-all ${
                      active
                        ? 'bg-[#0E1116] text-white font-bold shadow-lg'
                        : 'bg-[#F6F8FA] text-[#0E1116] hover:bg-[#EDF1F5]'
                    }`}
                  >
                    <span
                      className={`w-9 h-9 flex items-center justify-center ${
                        active
                          ? 'rounded-[12px] bg-[#0891B2] text-white'
                          : 'icon-well-soft text-[#0E1116]'
                      }`}
                    >
                      <Icon className="w-[17px] h-[17px]" aria-hidden="true" />
                    </span>
                    <span className="text-[11px] leading-tight font-semibold">
                      {(item.id === 'dashboard' && personalization?.home?.title) || item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <QuickTaskModal
        open={quickTaskOpen}
        onClose={() => setQuickTaskOpen(false)}
        onCreated={triggerRefresh}
      />
    </div>
  );
};
