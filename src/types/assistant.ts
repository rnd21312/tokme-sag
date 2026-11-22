import type { AssistantActionType, AssistantWidgetType, ProposedAssistantAction } from '../utils/lifeLogic.ts';

export function requiresAssistantDecision(action: AssistantActionType) {
  return action === 'reschedule_task' || action === 'create_habit' ||
    action === 'remember_fact' || action === 'record_wake' || action === 'create_workspace' ||
    action === 'revise_workspace' || action === 'record_receivable_payment';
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
