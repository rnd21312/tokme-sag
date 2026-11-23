import { and, desc, eq, isNotNull, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { db } from '../db/index.ts';
import * as schema from '../db/schema.ts';
import { adaptablePages, corePages, homeMetrics, type HomePreferences, type Personalization } from '../types/personalization.ts';
import { getFinanceSettings } from './financeOverview.ts';

export function readHomePreferences(value: unknown): HomePreferences | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const title = typeof input.title === 'string' ? input.title.trim().slice(0, 70) : '';
  const description = typeof input.description === 'string' ? input.description.trim().slice(0, 260) : '';
  const sections = Array.isArray(input.sections) ? input.sections : [];
  const metrics = Array.isArray(input.metrics) ? input.metrics : undefined;
  const selected = adaptablePages.filter((page) => sections.includes(page) && page !== 'dashboard');
  const hidden = Array.isArray(input.hiddenSections) ? input.hiddenSections : undefined;
  const hiddenSections = hidden && adaptablePages.filter((page) => hidden.includes(page) && page !== 'dashboard');
  const cards = metrics && homeMetrics.filter((metric) => metrics.includes(metric));
  const financeBaselineMonth = typeof input.financeBaselineMonth === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(input.financeBaselineMonth)
    ? input.financeBaselineMonth : undefined;
  if (!title && !description && !selected.length && !hiddenSections && !cards && !financeBaselineMonth) return null;
  return { title: title || undefined, description: description || undefined, sections: selected, hiddenSections, metrics: cards, financeBaselineMonth };
}

export async function getPersonalization(userId: number, database: Pick<typeof db, 'select' | 'execute'> = db): Promise<Personalization> {
  const owned = (table: { userId: AnyPgColumn }) =>
    eq(table.userId, userId);
  const [result, [config], finance] = await Promise.all([
    database.execute<Record<string, number>>(sql`select
      (select count(*)::int from ${schema.tasks} where ${owned(schema.tasks)} and ${schema.tasks.status} not in ('done', 'cancelled')) as tasks,
      (select count(*)::int from ${schema.tasks} where ${owned(schema.tasks)}) as all_tasks,
      (select count(*)::int from ${schema.habits} where ${owned(schema.habits)}) as habits,
      (select count(*)::int from ${schema.transactions} where ${owned(schema.transactions)}) as finance,
      (select count(*)::int from ${schema.budgets} where ${owned(schema.budgets)}) as budgets,
      (select count(*)::int from ${schema.goals} where ${owned(schema.goals)}) as goals,
      (select count(*)::int from ${schema.projects} where ${owned(schema.projects)}) as projects,
      (select count(*)::int from ${schema.customPages} where ${owned(schema.customPages)}) as workspace,
      (select count(*)::int from ${schema.customPages} where ${owned(schema.customPages)} and ${schema.customPages.definition}->>'kind' = 'receivables') as receivables,
      (select count(*)::int from ${schema.classSchedules} where ${owned(schema.classSchedules)} and ${schema.classSchedules.isActive}) as daily,
      (select count(*)::int from ${schema.jobApplications} where ${owned(schema.jobApplications)}) as jobs,
      (select count(*)::int from ${schema.skills} where ${owned(schema.skills)}) as skills,
      (select count(*)::int from ${schema.learningResources} where ${owned(schema.learningResources)}) as learning,
      (select count(*)::int from ${schema.courses} where ${owned(schema.courses)}) as university,
      (select count(*)::int from ${schema.dailyLogs} where ${owned(schema.dailyLogs)}) as lifestyle,
      (select count(*)::int from ${schema.wakeCheckIns} where ${owned(schema.wakeCheckIns)}) as wakes,
      (select count(*)::int from ${schema.weeklyReviews} where ${owned(schema.weeklyReviews)}) as weekly,
      (select count(*)::int from ${schema.assistantTurns} where ${owned(schema.assistantTurns)} and ${schema.assistantTurns.decision} = 'applied'
        and (${schema.assistantTurns.content} ? 'weeklyDraft' or ${schema.assistantTurns.content} ? 'suggestedHabits')) as drafts,
      (select count(*)::int from ${schema.assistantTurns} where ${owned(schema.assistantTurns)} and ${schema.assistantTurns.decision} = 'applied'
        and ${schema.assistantTurns.content} ? 'financeSettings') as finance_setup`),
    database.select({ content: schema.assistantTurns.content }).from(schema.assistantTurns)
      .where(and(eq(schema.assistantTurns.userId, userId), eq(schema.assistantTurns.decision, 'applied'),
        isNotNull(sql`${schema.assistantTurns.content}->'homePreferences'`)))
      .orderBy(desc(schema.assistantTurns.id)).limit(1),
    getFinanceSettings(userId, database),
  ]);
  const row = result.rows[0];
  const home = config?.content.homePreferences ?? null;
  const activity = {
    daily: row.daily + row.drafts, tasks: row.all_tasks, habits: row.habits, finance: row.finance + row.budgets + row.receivables + row.finance_setup,
    goals: row.goals, projects: row.projects, career: row.jobs + row.skills + row.learning,
    university: row.university, lifestyle: row.lifestyle + row.wakes, workspace: row.workspace,
    weekly: row.weekly + row.all_tasks + row.habits + row.daily, dashboard: 0,
  };
  const available = adaptablePages.filter((page) => !home?.hiddenSections?.includes(page) && (activity[page] || home?.sections.includes(page)));
  const sections = [...corePages, ...available];
  if (home || available.length) sections.push('dashboard');
  const metrics = Object.fromEntries((home?.metrics ?? homeMetrics.filter((metric) => available.includes(metric)))
    .map((metric) => [metric, row[metric]]));
  return { sections, home, metrics, financePageId: finance?.workspacePageId };
}
