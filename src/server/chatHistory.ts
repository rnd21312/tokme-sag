import { and, eq, exists, lt, sql, type SQL } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '../db/index.ts';
import { assistantTurns, users } from '../db/schema.ts';
import type * as schema from '../db/schema.ts';
import { isChatRetentionDays, type ChatRetentionDays } from '../types/assistant.ts';

type Database = Pick<PgDatabase<PgQueryResultHKT, typeof schema>, 'select' | 'transaction'>;

export const visibleChatTurn = sql<boolean>`not (${assistantTurns.content} ? 'chatHidden')`;
const retentionSettings = sql<boolean>`${assistantTurns.content} ? 'chatRetentionDays'`;

export async function getChatRetention(userId: number, database: Database = db): Promise<ChatRetentionDays> {
  const [row] = await database.select({ content: assistantTurns.content }).from(assistantTurns)
    .where(and(eq(assistantTurns.userId, userId), retentionSettings)).limit(1);
  const days = row?.content.chatRetentionDays;
  return isChatRetentionDays(days) ? days : null;
}

export async function setChatRetention(userId: number, days: ChatRetentionDays, database: Database = db) {
  await database.transaction(async (tx) => {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
    const filter = and(eq(assistantTurns.userId, userId), retentionSettings);
    const [existing] = await tx.select({ id: assistantTurns.id }).from(assistantTurns).where(filter).limit(1);
    const content = { reply: '', widgets: [], reschedule: null, chatHidden: true as const, chatRetentionDays: days };
    if (existing) await tx.update(assistantTurns).set({ content }).where(eq(assistantTurns.id, existing.id));
    else await tx.insert(assistantTurns).values({ userId, message: '', content });
  });
}

async function removeChatText(scope: SQL, database: Database) {
  return database.transaction(async (tx) => {
    // Applied draft and appearance data are part of the product state and still use the turn's ID.
    const protectedState = sql<boolean>`coalesce(${assistantTurns.decision} = 'applied', false)
      and (${assistantTurns.content} ?| array['weeklyDraft', 'suggestedHabits', 'homePreferences'])`;
    const filter = and(scope, visibleChatTurn);
    const deleted = await tx.delete(assistantTurns).where(and(filter, sql`not (${protectedState})`))
      .returning({ id: assistantTurns.id });
    const retained = await tx.update(assistantTurns).set({
      message: '',
      content: sql`jsonb_build_object('reply', '', 'widgets', '[]'::jsonb, 'reschedule', null, 'chatHidden', true)
        || jsonb_strip_nulls(jsonb_build_object(
          'weeklyDraft', ${assistantTurns.content}->'weeklyDraft',
          'suggestedHabits', ${assistantTurns.content}->'suggestedHabits',
          'homePreferences', ${assistantTurns.content}->'homePreferences'))`,
    }).where(and(filter, protectedState)).returning({ id: assistantTurns.id });
    return deleted.length + retained.length;
  });
}

export function deleteChatHistory(userId: number, turnId?: number, database: Database = db) {
  return removeChatText(and(eq(assistantTurns.userId, userId),
    turnId === undefined ? undefined : eq(assistantTurns.id, turnId))!, database);
}

export function expireChatHistory(database: Database = db, now = new Date(), userId?: number) {
  const setting = alias(assistantTurns, 'chat_settings');
  const days = sql`case ${setting.content}->>'chatRetentionDays' when '7' then 7 when '30' then 30 when '90' then 90 end`;
  const matching = database.select({ id: setting.id }).from(setting).where(and(
    eq(setting.userId, assistantTurns.userId),
    lt(assistantTurns.createdAt, sql`${now.toISOString()}::timestamptz - (${days} * interval '1 day')`),
  ));
  const scope = and(userId === undefined ? undefined : eq(assistantTurns.userId, userId), exists(matching))!;
  return removeChatText(scope, database);
}
