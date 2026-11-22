import * as webpush from 'web-push';
import { and, eq, lte } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  notificationPreferences,
  pushSubscriptions,
  taskReminders,
  tasks,
} from '../db/schema.ts';
import { getTehranNowTime } from '../utils/jalali.ts';
import { isInsideQuietHours } from '../utils/lifeLogic.ts';

let ephemeralVapidKeys: { publicKey: string; privateKey: string } | null = null;

export function getVapidConfig() {
  const pub = process.env.VAPID_PUBLIC_KEY?.trim();
  const priv = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@example.com';

  if (pub && priv) {
    return { publicKey: pub, privateKey: priv, subject, isPersistent: true };
  }

  if (!ephemeralVapidKeys) {
    ephemeralVapidKeys = webpush.generateVAPIDKeys();
  }
  return {
    publicKey: ephemeralVapidKeys.publicKey,
    privateKey: ephemeralVapidKeys.privateKey,
    subject,
    isPersistent: false,
  };
}

export async function sendPushToUser(
  userId: number,
  payload: {
    title: string;
    body: string;
    url?: string;
    taskId?: number | null;
    tag?: string;
  }
): Promise<{ sent: number; failed: number; errors: string[] }> {
  const { publicKey, privateKey, subject } = getVapidConfig();
  webpush.setVapidDetails(subject, publicKey, privateKey);

  const subs = await db
    .select()
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId));

  let sent = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const sub of subs) {
    try {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: {
            p256dh: sub.p256dh,
            auth: sub.auth,
          },
        },
        JSON.stringify(payload)
      );
      sent += 1;
    } catch (err: unknown) {
      failed += 1;
      const statusCode = (err as { statusCode?: number })?.statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await db
          .delete(pushSubscriptions)
          .where(eq(pushSubscriptions.id, sub.id));
      }
      errors.push((err as Error)?.message || 'Push delivery failed');
    }
  }

  return { sent, failed, errors };
}

export async function processDueReminders(targetUserId?: number) {
  const now = new Date();
  const nowTimeTehran = getTehranNowTime(now);

  const due = await db
    .select({
      reminder: taskReminders,
      task: tasks,
    })
    .from(taskReminders)
    .innerJoin(tasks, eq(taskReminders.taskId, tasks.id))
    .where(
      targetUserId
        ? and(
            eq(taskReminders.isActive, true),
            eq(taskReminders.userId, targetUserId),
            lte(taskReminders.nextTriggerAt, now)
          )
        : and(
            eq(taskReminders.isActive, true),
            lte(taskReminders.nextTriggerAt, now)
          )
    );

  let dispatched = 0;
  let skippedQuietHours = 0;

  for (const row of due) {
    const { reminder, task } = row;
    if (task.status === 'done' || task.status === 'cancelled') {
      await db
        .update(taskReminders)
        .set({ isActive: false })
        .where(eq(taskReminders.id, reminder.id));
      continue;
    }

    if (task.snoozedUntil && task.snoozedUntil > now) {
      continue;
    }

    const prefs = await db
      .select()
      .from(notificationPreferences)
      .where(eq(notificationPreferences.userId, reminder.userId));

    const pref = prefs[0];
    if (
      pref &&
      isInsideQuietHours(nowTimeTehran, pref.quietHoursStart, pref.quietHoursEnd) &&
      task.priority !== 'urgent'
    ) {
      skippedQuietHours += 1;
      continue;
    }

    const result = await sendPushToUser(reminder.userId, {
      title:
        task.priority === 'urgent'
          ? `فوری: ${task.title}`
          : `یادآوری وظیفه: ${task.title}`,
      body: task.scheduledTime
        ? `ساعت برنامه‌ریزی‌شده: ${task.scheduledTime} — وضعیت را مشخص کنید.`
        : 'این وظیفه در انتظار پیگیری شماست.',
      url: '/?tab=tasks',
      taskId: task.id,
      tag: `task-${task.id}`,
    });

    const nextCount = reminder.sentCount + 1;
    const intervalMins = reminder.repeatIntervalMinutes ?? 10;
    const shouldDeactivate = nextCount >= reminder.maxRepeats;

    await db
      .update(taskReminders)
      .set({
        sentCount: nextCount,
        isActive: !shouldDeactivate,
        nextTriggerAt: shouldDeactivate
          ? null
          : new Date(now.getTime() + intervalMins * 60 * 1000),
      })
      .where(eq(taskReminders.id, reminder.id));

    if (result.sent > 0) {
      dispatched += 1;
    }
  }

  return { checked: due.length, dispatched, skippedQuietHours };
}
