import type { AssistantWidgetType, ProposedAssistantAction } from '../utils/lifeLogic.ts';
import type { HomePreferences, WeeklyDraft } from './personalization.ts';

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
  weeklyDraft?: WeeklyDraft;
  suggestedHabits?: string[];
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
