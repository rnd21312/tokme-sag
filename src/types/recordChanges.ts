import type { AppPageId } from './life.ts';

export const recordKinds = ['task', 'event', 'schedule', 'habit', 'goal', 'project', 'transaction', 'budget',
  'note', 'course', 'job', 'memory', 'workspace', 'workspace_row'] as const;
export type RecordKind = typeof recordKinds[number];

export const recordPages: Record<RecordKind, AppPageId> = {
  task: 'tasks', event: 'calendar', schedule: 'daily', habit: 'habits', goal: 'goals', project: 'projects',
  transaction: 'finance', budget: 'finance', note: 'journal', course: 'university', job: 'career', memory: 'settings',
  workspace: 'workspace', workspace_row: 'workspace',
};
