import type { AppPageId } from './life.ts';

export const corePages: AppPageId[] = ['assistant', 'calendar', 'journal', 'settings'];
export const adaptablePages = ['daily', 'tasks', 'habits', 'finance', 'goals', 'projects', 'career',
  'university', 'lifestyle', 'weekly', 'workspace', 'dashboard'] as const;
export type AdaptablePage = typeof adaptablePages[number];
export const homeMetrics = ['tasks', 'finance', 'goals', 'projects', 'habits', 'daily', 'workspace'] as const;
export type HomeMetric = typeof homeMetrics[number];

export interface HomePreferences {
  title?: string;
  description?: string;
  sections: AdaptablePage[];
  hiddenSections?: AdaptablePage[];
  metrics?: HomeMetric[];
  financeBaselineMonth?: string;
}

export interface Personalization {
  sections: AppPageId[];
  home: HomePreferences | null;
  metrics: Partial<Record<HomeMetric, number>>;
  financePageId?: number;
}

export interface WeeklyDraftBlock {
  title: string;
  dayOfWeek: number | null;
  startTime: string | null;
  endTime: string | null;
  category: 'university' | 'work' | 'personal' | 'free';
  tentative: boolean;
}

export interface WeeklyDraft {
  blocks: WeeklyDraftBlock[];
  habits: string[];
  goals: string[];
}
