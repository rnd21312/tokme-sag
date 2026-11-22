import { and, eq, exists } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { db } from '../db/index.ts';
import {
  habitReminderDeliveries, habitReminderPlans, habits, notificationPreferences, pushSubscriptions, wakeCheckIns,
} from '../db/schema.ts';
import type * as schema from '../db/schema.ts';
import { getTehranNowTime, getTehranTodayGregorian } from '../utils/jalali.ts';
import { isInsideQuietHours } from '../utils/lifeLogic.ts';
import { getVapidConfig, sendPushToUser } from './push.ts';

export function isReminderTime(time: unknown): time is string {
  return typeof time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time);
}

type ReminderDatabase = Pick<PgDatabase<PgQueryResultHKT, typeof schema>, 'select' | 'insert' | 'update'>;

export async function recordWake(userId: number, database: Pick<ReminderDatabase, 'insert'> = db, now = new Date()) {
  const day = getTehranTodayGregorian(now);
  await database.insert(wakeCheckIns).values({ userId, day, recordedAt: now }).onConflictDoNothing();
  return day;
}

type Delivery = (userId: number, payload: Parameters<typeof sendPushToUser>[1]) => Promise<{ sent: number }>;

export async function processDueHabitReminders(targetUserId?: number, options: {
  database?: ReminderDatabase;
  deliver?: Delivery;
  now?: Date;
} = {}) {
  if (!options.deliver && !getVapidConfig().isPersistent) return { sent: 0, failed: 0 };
  const database = options.database ?? db;
  const deliver = options.deliver ?? sendPushToUser;
  const now = options.now ?? new Date();
  const day = getTehranTodayGregorian(now);
  const time = getTehranNowTime(now);
  const rows = await database.select({
    habitId: habits.id,
    userId: habits.userId,
    title: habits.title,
    fixedTime: habits.reminderTime,
    trigger: habitReminderPlans.trigger,
    createdAt: habitReminderPlans.createdAt,
    wakeAt: wakeCheckIns.recordedAt,
    quietStart: notificationPreferences.quietHoursStart,
    quietEnd: notificationPreferences.quietHoursEnd,
  }).from(habitReminderPlans)
    .innerJoin(habits, eq(habits.id, habitReminderPlans.habitId))
    .innerJoin(notificationPreferences, eq(notificationPreferences.userId, habits.userId))
    .leftJoin(wakeCheckIns, and(eq(wakeCheckIns.userId, habits.userId), eq(wakeCheckIns.day, day)))
    .where(and(
      targetUserId === undefined ? undefined : eq(habits.userId, targetUserId),
      eq(habits.isPaused, false),
      eq(notificationPreferences.pushEnabled, true),
      exists(database.select({ id: pushSubscriptions.id }).from(pushSubscriptions)
        .where(eq(pushSubscriptions.userId, habits.userId))),
    ));

  let sent = 0;
  let failed = 0;
  for (const row of rows) {
    if (isInsideQuietHours(time, row.quietStart, row.quietEnd)) continue;
    const due = row.trigger === 'wake'
      ? row.wakeAt && row.wakeAt >= row.createdAt && row.wakeAt <= now
      : isReminderTime(row.fixedTime) && row.fixedTime <= time &&
        (getTehranTodayGregorian(row.createdAt) < day ||
          (getTehranTodayGregorian(row.createdAt) === day && getTehranNowTime(row.createdAt) <= row.fixedTime));
    if (!due) continue;

    const [claim] = await database.insert(habitReminderDeliveries).values({ habitId: row.habitId, day })
      .onConflictDoNothing().returning({ habitId: habitReminderDeliveries.habitId });
    if (!claim) continue;

    let delivered = false;
    try {
      const result = await deliver(row.userId, {
        title: 'یادآوری عادت', body: row.title, url: '/habits', tag: `habit-${row.habitId}-${day}`,
      });
      delivered = result.sent > 0;
    } catch {
      // A transport error may occur after delivery. Keep the day claimed.
    }
    await database.update(habitReminderDeliveries).set({ status: delivered ? 'sent' : 'failed' })
      .where(and(eq(habitReminderDeliveries.habitId, row.habitId), eq(habitReminderDeliveries.day, day)));
    if (delivered) sent++;
    else failed++;
  }
  return { sent, failed };
}
