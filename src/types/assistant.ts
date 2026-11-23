import type { AssistantWidgetType, ProposedAssistantAction } from '../utils/lifeLogic.ts';
import type { HomePreferences, WeeklyDraft } from './personalization.ts';
import type { FinanceSettings } from './finance.ts';

export type ChatRetentionDays = 7 | 30 | 90 | null;

export function isChatRetentionDays(value: unknown): value is ChatRetentionDays {
  return value === null || value === 7 || value === 30 || value === 90;
}

export interface TaskScheduleState {
  id: number;
  title: string;
  status: string;
  dueDateGregorian: string | null;
  scheduledTime: string | null;
}

export interface AssistantTurnContent {
  reply: string;
  widgets: AssistantWidgetType[];
  reschedule: { action: ProposedAssistantAction; before: TaskScheduleState } | null;
  personalAction?: ProposedAssistantAction;
  workspacePageId?: number;
  homePreferences?: HomePreferences;
  financeSettings?: FinanceSettings;
  weeklyDraft?: WeeklyDraft;
  suggestedHabits?: string[];
  chatHidden?: true;
  chatRetentionDays?: ChatRetentionDays;
}

export interface AssistantMemory {
  id: number;
  topic: string;
  content: string;
  sourceTurnId: number | null;
  updatedAt: string;
}

export interface AssistantTurn {
  id: number;
  message: string;
  reply: string;
  widgets: AssistantWidgetType[];
  proposedAction: ProposedAssistantAction | null;
  decision: 'applied' | 'dismissed' | null;
  workspacePageId?: number;
}
