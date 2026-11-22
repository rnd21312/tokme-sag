import type { AppPageId } from '../types/life.ts';
import { workspaceId } from './workspaceValidation.ts';

const paths: Record<AppPageId, string> = {
  assistant: '/',
  dashboard: '/overview',
  daily: '/schedule',
  calendar: '/calendar',
  tasks: '/tasks',
  goals: '/goals',
  habits: '/habits',
  university: '/university',
  career: '/career',
  projects: '/projects',
  finance: '/finance',
  lifestyle: '/lifestyle',
  journal: '/notes',
  weekly: '/weekly',
  settings: '/settings',
  workspace: '/spaces',
};

export function pagePath(page: AppPageId): string {
  return paths[page];
}

export function workspacePath(id?: number) {
  return id ? `/spaces/${id}` : paths.workspace;
}

export function workspaceIdFromLocation({ pathname }: Pick<Location, 'pathname'>) {
  return workspaceId(Number(pathname.match(/^\/spaces\/(\d+)\/?$/)?.[1]));
}

export function pageFromLocation({ pathname, search }: Pick<Location, 'pathname' | 'search'>): AppPageId {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (workspaceIdFromLocation({ pathname })) return 'workspace';
  const pageIds = Object.keys(paths) as AppPageId[];
  if (path === '/') {
    const legacyTab = new URLSearchParams(search).get('tab');
    return pageIds.find((page) => page === legacyTab) ?? 'assistant';
  }

  return pageIds.find((page) => paths[page] === path) ?? 'assistant';
}
