import express from 'express';
import { and, desc, eq, gte, lte } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  assignments,
  attendances,
  budgets,
  calendarEvents,
  classSchedules,
  courseResources,
  courses,
  dailyLogs,
  exams,
  goalMilestones,
  goals,
  grades,
  habitLogs,
  habitReminderPlans,
  habits,
  jobApplications,
  journalEntries,
  learningResources,
  notificationPreferences,
  projects,
  projectTasks,
  pushSubscriptions,
  skills,
  taskHistory,
  taskReminders,
  tasks,
  transactions,
  userProfiles,
  weeklyReviews,
} from '../db/schema.ts';
import { deleteUserAccount } from '../db/users.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  addDaysGregorian,
  formatJalaliFull,
  getCurrentJalaliMonthKey,
  getPersianDayOfWeek,
  getPersianWeekRange,
  getTehranNowTime,
  getTehranTodayGregorian,
  PERSIAN_WEEKDAYS,
} from '../utils/jalali.ts';
import {
  analyzeSleepTrend,
  buildWeeklyReviewSummary,
  calculateCourseCurrentAverage,
  calculateGPA,
  calculateHabitStats,
  isTaskOverdue,
  parseTimeToMinutes,
  requiredFinalScoreToPass,
  suggestRealisticReschedule,
} from '../utils/lifeLogic.ts';
import { addAssistantTurn, decideAssistantAction, listAssistantTurns } from './assistantTurns.ts';
import { deleteMemory, editMemory, listMemories, memoryInput } from './assistantMemory.ts';
import { processDueHabitReminders, recordWake } from './habitReminders.ts';
import { registerWorkspaceRoutes } from './workspaceRoutes.ts';
import { changeFinanceSettings, financeRange, readFinanceOverview, transactionTypes } from './financeOverview.ts';
import { applyLegacyImport, readLegacyImport } from './financeImport.ts';
import { positiveToman, validGregorianDate } from '../utils/workspaceValidation.ts';
import { getVapidConfig, processDueReminders, sendPushToUser } from './push.ts';
import { toNodeHandler } from 'better-auth/node';
import { passwordAuth, passwordAuthEnabled } from './passwordAuth.ts';
import { getPersonalization } from './personalization.ts';
import { confirmWeeklyBlock, getWeeklyDraft } from './weeklyDraft.ts';
import { deleteChatHistory, expireChatHistory, getChatRetention, setChatRetention } from './chatHistory.ts';
import { isChatRetentionDays } from '../types/assistant.ts';

export function createApiApp() {
  const app = express();
  app.get('/api/auth-options', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ password: passwordAuthEnabled() });
  });
  app.all('/api/auth/*', (req, res) => {
    const auth = passwordAuth();
    if (!auth) return res.status(503).json({ error: 'ورود مستقیم هنوز تنظیم نشده است.' });
    return toNodeHandler(auth)(req, res);
  });
  app.use(express.json({ limit: '1mb' }));

  // Health endpoint (public, zero DB probing)
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, status: 'ready' });
  });

  // Public VAPID key for push subscription setup
  app.get('/api/push/vapid-public-key', (_req, res) => {
    const cfg = getVapidConfig();
    res.json({ publicKey: cfg.publicKey, isPersistent: cfg.isPersistent });
  });

  // Cron job endpoint (Vercel Cron or external scheduler) protected by CRON_SECRET
  app.get('/api/cron/chat-history', async (req, res) => {
    const secret = process.env.CRON_SECRET?.trim();
    if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.sendStatus(401);
    try {
      res.json({ ok: true, removed: await expireChatHistory() });
    } catch (error) {
      console.error('Chat history expiry failed:', error);
      res.sendStatus(500);
    }
  });

  app.all('/api/cron/reminders', async (req, res) => {
    const cronSecret = process.env.CRON_SECRET?.trim();
    const authHeader = req.headers.authorization;
    if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
      return res.status(401).json({ error: 'Unauthorized cron trigger' });
    }
    try {
      const [summary, habitReminders] = await Promise.all([processDueReminders(), processDueHabitReminders()]);
      res.json({ ok: true, ...summary, habitReminders });
    } catch (error) {
      console.error('Cron reminder processing failed:', error);
      res.status(500).json({ error: 'خطا در پردازش یادآوری‌ها.' });
    }
  });

  // Protected user-scoped routes
  app.use('/api', requireAuth);
  registerWorkspaceRoutes(app);

  app.get('/api/personalization', async (req: AuthRequest, res) => {
    try {
      res.set('Cache-Control', 'no-store').json(await getPersonalization(req.dbUser!.id));
    } catch (error) {
      console.error('Personalization unavailable:', error);
      res.status(500).json({ error: 'بخش‌های شخصی در دسترس نیستند.' });
    }
  });

  app.get('/api/schedule/draft', async (req: AuthRequest, res) => {
    try {
      res.set('Cache-Control', 'no-store').json(await getWeeklyDraft(req.dbUser!.id));
    } catch (error) {
      console.error('Weekly draft unavailable:', error);
      res.status(500).json({ error: 'پیش‌نویس برنامه در دسترس نیست.' });
    }
  });
  app.post('/api/schedule/draft/:turnId/blocks/:index/confirm', async (req: AuthRequest, res) => {
    const turnId = Number(req.params.turnId);
    const index = Number(req.params.index);
    if (!Number.isInteger(turnId) || turnId < 1 || turnId > 2_147_483_647 || !Number.isInteger(index) || index < 0 || index >= 60) {
      return res.status(400).json({ error: 'بلوک برنامه معتبر نیست.' });
    }
    try {
      if (!await confirmWeeklyBlock(req.dbUser!.id, turnId, index, req.body ?? {})) {
        return res.status(409).json({ error: 'روز و ساعت معتبر لازم است یا بلوک قبلاً تغییر کرده است.' });
      }
      res.json({ ok: true });
    } catch (error) {
      console.error('Weekly block confirmation failed:', error);
      res.status(500).json({ error: 'ثبت بلوک برنامه انجام نشد.' });
    }
  });

  app.post('/api/lifestyle/wake', async (req: AuthRequest, res) => {
    try {
      res.json({ day: await recordWake(req.dbUser!.id) });
    } catch {
      res.status(500).json({ error: 'ثبت بیداری انجام نشد.' });
    }
  });

  // ---------------- DASHBOARD ----------------
  app.get('/api/dashboard', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const today = getTehranTodayGregorian();
      const nowTime = getTehranNowTime();
      const dow = getPersianDayOfWeek(today);

      const [
        profileRows,
        scheduleRows,
        taskRows,
        courseRows,
        goalRows,
        reminderRows,
      ] = await Promise.all([
        db.select().from(userProfiles).where(eq(userProfiles.userId, userId)),
        db
          .select()
          .from(classSchedules)
          .where(
            and(
              eq(classSchedules.userId, userId),
              eq(classSchedules.dayOfWeek, dow),
              eq(classSchedules.isActive, true)
            )
          ),
        db.select().from(tasks).where(eq(tasks.userId, userId)),
        db.select().from(courses).where(eq(courses.userId, userId)),
        db.select().from(goals).where(eq(goals.userId, userId)),
        db
          .select()
          .from(taskReminders)
          .where(
            and(eq(taskReminders.userId, userId), eq(taskReminders.isActive, true))
          ),
      ]);

      const todayTasks = taskRows
        .filter((t) => t.dueDateGregorian === today && t.status !== 'cancelled')
        .sort((a, b) =>
          (a.scheduledTime || '99:99').localeCompare(b.scheduledTime || '99:99')
        );

      const overdueTasks = taskRows.filter((t) =>
        isTaskOverdue(t, today, nowTime)
      );

      const urgentTasks = taskRows.filter(
        (t) =>
          (t.priority === 'urgent' || t.priority === 'high') &&
          t.status !== 'done' &&
          t.status !== 'cancelled'
      );

      const pendingToday = todayTasks.filter((t) => t.status !== 'done');
      const doneTodayCount = todayTasks.filter((t) => t.status === 'done').length;
      const todayProgressPercent =
        todayTasks.length > 0
          ? Math.round((doneTodayCount / todayTasks.length) * 100)
          : null;

      // Next upcoming task (today after now, or first pending today)
      const nowMinutes = parseTimeToMinutes(nowTime);
      const nextTask =
        pendingToday.find(
          (t) => !t.scheduledTime || parseTimeToMinutes(t.scheduledTime) >= nowMinutes
        ) ||
        pendingToday[0] ||
        null;

      let minutesUntilNextTask: number | null = null;
      if (nextTask?.scheduledTime) {
        const diff = parseTimeToMinutes(nextTask.scheduledTime) - nowMinutes;
        if (diff >= 0) minutesUntilNextTask = diff;
      }

      const sortedSchedules = [...scheduleRows].sort((a, b) =>
        a.startTime.localeCompare(b.startTime)
      );

      const physicsCourse =
        courseRows.find((c) => c.name.includes('فیزیک ۱')) || null;

      const upcomingReminders = reminderRows
        .filter((r) => r.nextTriggerAt !== null)
        .sort(
          (a, b) =>
            new Date(a.nextTriggerAt!).getTime() -
            new Date(b.nextTriggerAt!).getTime()
        );

      // Direct honest status message (Section 20 + Section 1 tone)
      let directMessage =
        'امروز برنامه ثبت‌شده‌ای ندارید؛ اولین کار ضروری را مشخص و ثبت کنید.';
      if (overdueTasks.length >= 3) {
        directMessage = `${overdueTasks.length} وظیفه عقب‌افتاده دارید. به جای انباشتن کارها، وضعیت هرکدام را همین الان مشخص یا جابه‌جا کنید.`;
      } else if (overdueTasks.length > 0) {
        directMessage = `${overdueTasks.length} کار عقب‌افتاده منتظر تصمیم شماست. قبل از افزودن کارهای جدید تکلیف آن‌ها را روشن کنید.`;
      } else if (todayTasks.length > 0 && doneTodayCount === todayTasks.length) {
        directMessage = 'تمام وظایف ثبت‌شده امروز انجام شده است.';
      } else if (pendingToday.length > 0) {
        directMessage = `${pendingToday.length} وظیفه باقی‌مانده برای امروز دارید. تمرکز روی «${pendingToday[0].title}» است.`;
      } else if (sortedSchedules.length > 0) {
        directMessage = `برنامه ثابت ${PERSIAN_WEEKDAYS[dow]} فعال است؛ در صورت نیاز وظایف دقیق امروز را اضافه کنید.`;
      }

      res.json({
        todayGregorian: today,
        todayJalaliFull: formatJalaliFull(today),
        todayWeekday: PERSIAN_WEEKDAYS[dow],
        nowTimeTehran: nowTime,
        profile: profileRows[0] || null,
        todaySchedules: sortedSchedules,
        todayTasks,
        overdueTasks,
        urgentTasks: urgentTasks.slice(0, 5),
        nextTask,
        minutesUntilNextTask,
        todayDoneCount: doneTodayCount,
        todayRemainingCount: pendingToday.length,
        todayProgressPercent,
        nextReminder: upcomingReminders[0] || null,
        keyGoals: goalRows.filter((g) => g.status === 'active').slice(0, 4),
        physicsCourse,
        directMessage,
      });
    } catch (error) {
      console.error('Error loading dashboard:', error);
      res.status(500).json({ error: 'خطا در بارگذاری داشبورد.' });
    }
  });

  // ---------------- PROFILE & ACCOUNT ----------------
  app.get('/api/profile', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const rows = await db
        .select()
        .from(userProfiles)
        .where(eq(userProfiles.userId, userId));
      res.json({
        user: {
          email: req.dbUser!.email,
          displayName: req.dbUser!.displayName,
        },
        profile: rows[0] || null,
      });
    } catch (error) {
      console.error('Error fetching profile:', error);
      res.status(500).json({ error: 'خطا در دریافت پروفایل.' });
    }
  });

  app.patch('/api/profile', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const body = req.body || {};
      const [updated] = await db
        .update(userProfiles)
        .set({
          age: body.age !== undefined ? Number(body.age) || null : undefined,
          city: typeof body.city === 'string' ? body.city.trim() : undefined,
          jobTitle:
            typeof body.jobTitle === 'string' ? body.jobTitle.trim() : undefined,
          major: typeof body.major === 'string' ? body.major.trim() : undefined,
          university:
            typeof body.university === 'string'
              ? body.university.trim()
              : undefined,
          degree:
            typeof body.degree === 'string' ? body.degree.trim() : undefined,
          currentTerm:
            typeof body.currentTerm === 'string'
              ? body.currentTerm.trim()
              : undefined,
          targetCareerPath:
            typeof body.targetCareerPath === 'string'
              ? body.targetCareerPath.trim()
              : undefined,
          longTermVision:
            typeof body.longTermVision === 'string'
              ? body.longTermVision.trim()
              : undefined,
          updatedAt: new Date(),
        })
        .where(eq(userProfiles.userId, userId))
        .returning();
      res.json(updated);
    } catch (error) {
      console.error('Error updating profile:', error);
      res.status(500).json({ error: 'خطا در بروزرسانی پروفایل.' });
    }
  });

  app.delete('/api/account', async (req: AuthRequest, res) => {
    try {
      const { confirmText } = req.body || {};
      if (confirmText !== 'حذف حساب') {
        return res
          .status(400)
          .json({ error: 'برای حذف دائمی حساب، عبارت «حذف حساب» را دقیق وارد کنید.' });
      }
      await deleteUserAccount(req.dbUser!.id, req.passwordUserId);
      res.json({ ok: true });
    } catch (error) {
      console.error('Error deleting account:', error);
      res.status(500).json({ error: 'خطا در حذف حساب کاربری.' });
    }
  });

  // ---------------- WEEKLY FIXED SCHEDULE ----------------
  app.get('/api/schedule', async (req: AuthRequest, res) => {
    try {
      const rows = await db
        .select()
        .from(classSchedules)
        .where(eq(classSchedules.userId, req.dbUser!.id));
      res.json(rows);
    } catch (error) {
      console.error('Error fetching schedule:', error);
      res.status(500).json({ error: 'خطا در دریافت برنامه هفتگی.' });
    }
  });

  app.post('/api/schedule', async (req: AuthRequest, res) => {
    try {
      const { title, category, dayOfWeek, startTime, endTime, location, isOnline, note, courseId } =
        req.body || {};
      if (!title || typeof title !== 'string' || !startTime) {
        return res.status(400).json({ error: 'عنوان و ساعت شروع الزامی است.' });
      }
      const [created] = await db
        .insert(classSchedules)
        .values({
          userId: req.dbUser!.id,
          courseId: courseId ? Number(courseId) : null,
          title: title.trim(),
          category: category || 'personal',
          dayOfWeek: Number(dayOfWeek ?? 0),
          startTime: String(startTime),
          endTime: endTime ? String(endTime) : null,
          location: location ? String(location).trim() : null,
          isOnline: Boolean(isOnline),
          note: note ? String(note).trim() : null,
          isActive: true,
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      console.error('Error creating schedule:', error);
      res.status(500).json({ error: 'خطا در ثبت رویداد هفتگی.' });
    }
  });

  app.patch('/api/schedule/:id', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const body = req.body || {};
      const [updated] = await db
        .update(classSchedules)
        .set({
          title: typeof body.title === 'string' ? body.title.trim() : undefined,
          category: body.category ?? undefined,
          dayOfWeek:
            body.dayOfWeek !== undefined ? Number(body.dayOfWeek) : undefined,
          startTime: body.startTime ?? undefined,
          endTime: body.endTime !== undefined ? body.endTime : undefined,
          location: body.location !== undefined ? body.location : undefined,
          isOnline:
            body.isOnline !== undefined ? Boolean(body.isOnline) : undefined,
          note: body.note !== undefined ? body.note : undefined,
          isActive:
            body.isActive !== undefined ? Boolean(body.isActive) : undefined,
        })
        .where(
          and(
            eq(classSchedules.id, id),
            eq(classSchedules.userId, req.dbUser!.id)
          )
        )
        .returning();
      if (!updated) {
        return res.status(404).json({ error: 'آیتم برنامه یافت نشد.' });
      }
      res.json(updated);
    } catch (error) {
      console.error('Error updating schedule:', error);
      res.status(500).json({ error: 'خطا در ویرایش برنامه هفتگی.' });
    }
  });

  app.delete('/api/schedule/:id', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const deleted = await db
        .delete(classSchedules)
        .where(
          and(
            eq(classSchedules.id, id),
            eq(classSchedules.userId, req.dbUser!.id)
          )
        )
        .returning();
      if (!deleted[0]) {
        return res.status(404).json({ error: 'آیتم برنامه یافت نشد.' });
      }
      res.json({ ok: true });
    } catch (error) {
      console.error('Error deleting schedule:', error);
      res.status(500).json({ error: 'خطا در حذف برنامه هفتگی.' });
    }
  });

  // ---------------- TASKS & REMINDERS ----------------
  app.get('/api/tasks', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const today = getTehranTodayGregorian();
      const nowTime = getTehranNowTime();
      const [rows, reminders] = await Promise.all([
        db
          .select()
          .from(tasks)
          .where(eq(tasks.userId, userId))
          .orderBy(desc(tasks.createdAt)),
        db.select().from(taskReminders).where(eq(taskReminders.userId, userId)),
      ]);

      const enriched = rows.map((t) => ({
        ...t,
        isOverdueNow: isTaskOverdue(t, today, nowTime),
        reminders: reminders.filter((r) => r.taskId === t.id),
      }));

      res.json(enriched);
    } catch (error) {
      console.error('Error listing tasks:', error);
      res.status(500).json({ error: 'خطا در دریافت لیست وظایف.' });
    }
  });

  app.post('/api/tasks', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const body = req.body || {};
      if (!body.title || typeof body.title !== 'string' || !body.title.trim()) {
        return res.status(400).json({ error: 'عنوان وظیفه الزامی است.' });
      }

      const dueDate = body.dueDateGregorian || getTehranTodayGregorian();
      const scheduledTime = body.scheduledTime || null;
      const activeFollowUp = Boolean(body.activeFollowUp);
      const reminderMinutesBefore = Number(body.reminderMinutesBefore ?? 15);

      const [created] = await db
        .insert(tasks)
        .values({
          userId,
          title: body.title.trim(),
          description: body.description ? String(body.description).trim() : null,
          dueDateGregorian: dueDate,
          scheduledTime,
          estimatedMinutes: body.estimatedMinutes
            ? Number(body.estimatedMinutes)
            : null,
          priority: body.priority || 'medium',
          category: body.category || 'personal',
          status: 'scheduled',
          recurrence: body.recurrence || 'none',
          goalId: body.goalId ? Number(body.goalId) : null,
          projectId: body.projectId ? Number(body.projectId) : null,
          courseId: body.courseId ? Number(body.courseId) : null,
          activeFollowUp,
        })
        .returning();

      await db.insert(taskHistory).values({
        userId,
        taskId: created.id,
        action: 'created',
        fromStatus: null,
        toStatus: 'scheduled',
      });

      if (scheduledTime && (activeFollowUp || body.enableReminder)) {
        const triggerIso = `${dueDate}T${scheduledTime}:00+03:30`;
        const triggerDate = new Date(
          new Date(triggerIso).getTime() - reminderMinutesBefore * 60 * 1000
        );
        if (!Number.isNaN(triggerDate.getTime())) {
          await db.insert(taskReminders).values({
            userId,
            taskId: created.id,
            minutesBefore: reminderMinutesBefore,
            repeatIntervalMinutes: Number(body.repeatIntervalMinutes ?? 10),
            maxRepeats: activeFollowUp ? Number(body.maxRepeats ?? 3) : 1,
            nextTriggerAt: triggerDate,
            isActive: true,
          });
        }
      }

      res.status(201).json(created);
    } catch (error) {
      console.error('Error creating task:', error);
      res.status(500).json({ error: 'خطا در ثبت وظیفه جدید.' });
    }
  });

  app.patch('/api/tasks/:id', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const id = Number(req.params.id);
      const body = req.body || {};

      const existingRows = await db
        .select()
        .from(tasks)
        .where(and(eq(tasks.id, id), eq(tasks.userId, userId)));
      const existing = existingRows[0];
      if (!existing) {
        return res.status(404).json({ error: 'وظیفه یافت نشد.' });
      }

      const nextStatus = body.status ?? existing.status;
      const [updated] = await db
        .update(tasks)
        .set({
          title: typeof body.title === 'string' ? body.title.trim() : undefined,
          description:
            body.description !== undefined ? body.description : undefined,
          dueDateGregorian:
            body.dueDateGregorian !== undefined
              ? body.dueDateGregorian
              : undefined,
          scheduledTime:
            body.scheduledTime !== undefined ? body.scheduledTime : undefined,
          estimatedMinutes:
            body.estimatedMinutes !== undefined
              ? body.estimatedMinutes
                ? Number(body.estimatedMinutes)
                : null
              : undefined,
          priority: body.priority ?? undefined,
          category: body.category ?? undefined,
          status: nextStatus,
          recurrence: body.recurrence ?? undefined,
          goalId:
            body.goalId !== undefined
              ? body.goalId
                ? Number(body.goalId)
                : null
              : undefined,
          projectId:
            body.projectId !== undefined
              ? body.projectId
                ? Number(body.projectId)
                : null
              : undefined,
          courseId:
            body.courseId !== undefined
              ? body.courseId
                ? Number(body.courseId)
                : null
              : undefined,
          failureReason:
            body.failureReason !== undefined ? body.failureReason : undefined,
          completedAt:
            nextStatus === 'done' && existing.status !== 'done'
              ? new Date()
              : nextStatus !== 'done'
                ? null
                : existing.completedAt,
        })
        .where(and(eq(tasks.id, id), eq(tasks.userId, userId)))
        .returning();

      if (nextStatus !== existing.status) {
        await db.insert(taskHistory).values({
          userId,
          taskId: id,
          action: 'status_changed',
          fromStatus: existing.status,
          toStatus: nextStatus,
          note: body.failureReason || null,
        });
        if (nextStatus === 'done' || nextStatus === 'cancelled') {
          await db
            .update(taskReminders)
            .set({ isActive: false })
            .where(
              and(eq(taskReminders.taskId, id), eq(taskReminders.userId, userId))
            );
        }
      }

      res.json(updated);
    } catch (error) {
      console.error('Error updating task:', error);
      res.status(500).json({ error: 'خطا در ویرایش وظیفه.' });
    }
  });

  app.post('/api/tasks/:id/snooze', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const id = Number(req.params.id);
      const minutes = Number(req.body?.minutes ?? 10);
      if (![5, 10, 15, 30, 60].includes(minutes)) {
        return res.status(400).json({ error: 'مدت تعویق نامعتبر است.' });
      }
      const snoozedUntil = new Date(Date.now() + minutes * 60 * 1000);
      const [updated] = await db
        .update(tasks)
        .set({ snoozedUntil })
        .where(and(eq(tasks.id, id), eq(tasks.userId, userId)))
        .returning();
      if (!updated) {
        return res.status(404).json({ error: 'وظیفه یافت نشد.' });
      }

      await db
        .update(taskReminders)
        .set({ nextTriggerAt: snoozedUntil, isActive: true })
        .where(and(eq(taskReminders.taskId, id), eq(taskReminders.userId, userId)));

      await db.insert(taskHistory).values({
        userId,
        taskId: id,
        action: 'snoozed',
        note: `تعویق ${minutes} دقیقه‌ای`,
      });

      res.json(updated);
    } catch (error) {
      console.error('Error snoozing task:', error);
      res.status(500).json({ error: 'خطا در ثبت تعویق وظیفه.' });
    }
  });

  app.post('/api/tasks/:id/fail', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const id = Number(req.params.id);
      const reason = String(req.body?.reason || '').trim();
      if (!reason) {
        return res
          .status(400)
          .json({ error: 'لطفاً دلیل انجام نشدن وظیفه را بنویسید.' });
      }
      const [updated] = await db
        .update(tasks)
        .set({ status: 'overdue', failureReason: reason })
        .where(and(eq(tasks.id, id), eq(tasks.userId, userId)))
        .returning();
      if (!updated) {
        return res.status(404).json({ error: 'وظیفه یافت نشد.' });
      }
      await db.insert(taskHistory).values({
        userId,
        taskId: id,
        action: 'marked_incomplete',
        toStatus: 'overdue',
        note: reason,
      });
      res.json(updated);
    } catch (error) {
      console.error('Error recording task failure reason:', error);
      res.status(500).json({ error: 'خطا در ثبت دلیل.' });
    }
  });

  app.post('/api/tasks/reschedule-overdue', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const apply = Boolean(req.body?.apply);
      const today = getTehranTodayGregorian();
      const nowTime = getTehranNowTime();

      const allTasks = await db
        .select()
        .from(tasks)
        .where(eq(tasks.userId, userId));
      const overdue = allTasks.filter((t) => isTaskOverdue(t, today, nowTime));
      const suggestions = suggestRealisticReschedule(overdue, today);

      if (apply) {
        for (const s of suggestions) {
          await db
            .update(tasks)
            .set({
              dueDateGregorian: s.suggestedDate,
              status: 'scheduled',
            })
            .where(and(eq(tasks.id, s.taskId), eq(tasks.userId, userId)));
          await db.insert(taskHistory).values({
            userId,
            taskId: s.taskId,
            action: 'rescheduled',
            toStatus: 'scheduled',
            note: `انتقال به ${s.suggestedDate}: ${s.reason}`,
          });
        }
      }

      res.json({
        applied: apply,
        overdueCount: overdue.length,
        suggestions: suggestions.map((s) => ({
          ...s,
          taskTitle: overdue.find((t) => t.id === s.taskId)?.title || '',
          suggestedJalali: formatJalaliFull(s.suggestedDate),
        })),
      });
    } catch (error) {
      console.error('Error rescheduling overdue tasks:', error);
      res.status(500).json({ error: 'خطا در برنامه‌ریزی مجدد وظایف.' });
    }
  });

  app.delete('/api/tasks/:id', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const deleted = await db
        .delete(tasks)
        .where(and(eq(tasks.id, id), eq(tasks.userId, req.dbUser!.id)))
        .returning();
      if (!deleted[0]) {
        return res.status(404).json({ error: 'وظیفه یافت نشد.' });
      }
      res.json({ ok: true });
    } catch (error) {
      console.error('Error deleting task:', error);
      res.status(500).json({ error: 'خطا در حذف وظیفه.' });
    }
  });

  // ---------------- UNIVERSITY ----------------
  app.get('/api/university', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const [
        courseRows,
        scheduleRows,
        attendanceRows,
        assignmentRows,
        examRows,
        gradeRows,
        resourceRows,
      ] = await Promise.all([
        db.select().from(courses).where(eq(courses.userId, userId)),
        db.select().from(classSchedules).where(eq(classSchedules.userId, userId)),
        db
          .select()
          .from(attendances)
          .where(eq(attendances.userId, userId))
          .orderBy(desc(attendances.dateGregorian)),
        db.select().from(assignments).where(eq(assignments.userId, userId)),
        db.select().from(exams).where(eq(exams.userId, userId)),
        db.select().from(grades).where(eq(grades.userId, userId)),
        db.select().from(courseResources).where(eq(courseResources.userId, userId)),
      ]);

      const gpaInput = courseRows.map((c) => {
        const cGrades = gradeRows.filter((g) => g.courseId === c.id);
        const cAbsences = attendanceRows.filter(
          (a) => a.courseId === c.id && a.status === 'absent'
        ).length;
        return {
          courseId: c.id,
          courseName: c.name,
          credits: c.credits,
          status: c.status,
          previousGrade: c.previousGrade,
          grades: cGrades,
          absencesCount: cAbsences,
        };
      });

      const gpaSummary = calculateGPA(gpaInput);

      const enrichedCourses = courseRows
        .map((c) => {
          const cGrades = gradeRows.filter((g) => g.courseId === c.id);
          const cAtt = attendanceRows.filter((a) => a.courseId === c.id);
          const absences = cAtt.filter((a) => a.status === 'absent').length;
          const presents = cAtt.filter((a) => a.status === 'present').length;
          const currentAvg = calculateCourseCurrentAverage(cGrades);
          const midterm = cGrades.find((g) => g.examType === 'midterm');
          const passCalc = requiredFinalScoreToPass({
            midtermScore: midterm?.score ?? null,
            midtermWeight: midterm?.weight ?? null,
          });
          return {
            ...c,
            schedules: scheduleRows.filter((s) => s.courseId === c.id),
            attendances: cAtt,
            absencesCount: absences,
            presentsCount: presents,
            assignments: assignmentRows.filter((a) => a.courseId === c.id),
            exams: examRows.filter((e) => e.courseId === c.id),
            grades: cGrades,
            resources: resourceRows.filter((r) => r.courseId === c.id),
            currentAverage: currentAvg,
            passCalculation: passCalc,
          };
        })
        .sort((a, b) => Number(b.isHighPriority) - Number(a.isHighPriority));

      res.json({ courses: enrichedCourses, gpaSummary });
    } catch (error) {
      console.error('Error loading university module:', error);
      res.status(500).json({ error: 'خطا در دریافت اطلاعات دانشگاه.' });
    }
  });

  app.post('/api/university/courses', async (req: AuthRequest, res) => {
    try {
      const { name, credits, professor, status, previousGrade, isHighPriority, riskLevel, notes } =
        req.body || {};
      if (!name || typeof name !== 'string') {
        return res.status(400).json({ error: 'نام درس الزامی است.' });
      }
      const [created] = await db
        .insert(courses)
        .values({
          userId: req.dbUser!.id,
          name: name.trim(),
          credits: credits ? Number(credits) : null,
          professor: professor ? String(professor).trim() : null,
          status: status || 'active',
          previousGrade:
            previousGrade !== undefined && previousGrade !== null && previousGrade !== ''
              ? Number(previousGrade)
              : null,
          isHighPriority: Boolean(isHighPriority),
          riskLevel: riskLevel || 'unknown',
          notes: notes ? String(notes).trim() : null,
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      console.error('Error creating course:', error);
      res.status(500).json({ error: 'خطا در ثبت درس.' });
    }
  });

  app.patch('/api/university/courses/:id', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const b = req.body || {};
      const [updated] = await db
        .update(courses)
        .set({
          name: typeof b.name === 'string' ? b.name.trim() : undefined,
          credits: b.credits !== undefined ? (b.credits ? Number(b.credits) : null) : undefined,
          professor: b.professor !== undefined ? b.professor : undefined,
          status: b.status ?? undefined,
          isHighPriority: b.isHighPriority !== undefined ? Boolean(b.isHighPriority) : undefined,
          riskLevel: b.riskLevel ?? undefined,
          notes: b.notes !== undefined ? b.notes : undefined,
        })
        .where(and(eq(courses.id, id), eq(courses.userId, req.dbUser!.id)))
        .returning();
      if (!updated) return res.status(404).json({ error: 'درس یافت نشد.' });
      res.json(updated);
    } catch (error) {
      console.error('Error updating course:', error);
      res.status(500).json({ error: 'خطا در ویرایش درس.' });
    }
  });

  app.post('/api/university/attendance', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const { courseId, dateGregorian, status, note } = req.body || {};
      if (!courseId || !status) {
        return res.status(400).json({ error: 'درس و وضعیت حضور الزامی است.' });
      }
      const ownedCourse = await db
        .select({ id: courses.id })
        .from(courses)
        .where(and(eq(courses.id, Number(courseId)), eq(courses.userId, userId)));
      if (!ownedCourse[0]) {
        return res.status(404).json({ error: 'درس یافت نشد.' });
      }
      const [created] = await db
        .insert(attendances)
        .values({
          userId,
          courseId: Number(courseId),
          dateGregorian: dateGregorian || getTehranTodayGregorian(),
          status,
          note: note ? String(note).trim() : null,
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      console.error('Error recording attendance:', error);
      res.status(500).json({ error: 'خطا در ثبت حضور و غیاب.' });
    }
  });

  app.post('/api/university/grades', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const { courseId, title, examType, score, maxScore, weight } = req.body || {};
      if (!courseId || !title) {
        return res.status(400).json({ error: 'درس و عنوان نمره الزامی است.' });
      }
      const ownedCourse = await db
        .select({ id: courses.id })
        .from(courses)
        .where(and(eq(courses.id, Number(courseId)), eq(courses.userId, userId)));
      if (!ownedCourse[0]) {
        return res.status(404).json({ error: 'درس یافت نشد.' });
      }
      const [created] = await db
        .insert(grades)
        .values({
          userId,
          courseId: Number(courseId),
          title: String(title).trim(),
          examType: examType || 'midterm',
          score: score !== undefined && score !== '' && score !== null ? Number(score) : null,
          maxScore: maxScore ? Number(maxScore) : 20,
          weight: weight !== undefined && weight !== '' && weight !== null ? Number(weight) : null,
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      console.error('Error recording grade:', error);
      res.status(500).json({ error: 'خطا در ثبت نمره.' });
    }
  });

  app.post('/api/university/assignments', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const { courseId, title, description, dueDateGregorian } = req.body || {};
      if (!courseId || !title) {
        return res.status(400).json({ error: 'درس و عنوان تکلیف الزامی است.' });
      }
      const ownedCourse = await db
        .select({ id: courses.id })
        .from(courses)
        .where(and(eq(courses.id, Number(courseId)), eq(courses.userId, userId)));
      if (!ownedCourse[0]) {
        return res.status(404).json({ error: 'درس یافت نشد.' });
      }
      const [created] = await db
        .insert(assignments)
        .values({
          userId,
          courseId: Number(courseId),
          title: String(title).trim(),
          description: description ? String(description).trim() : null,
          dueDateGregorian: dueDateGregorian || null,
          status: 'pending',
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      console.error('Error creating assignment:', error);
      res.status(500).json({ error: 'خطا در ثبت تکلیف.' });
    }
  });

  app.patch('/api/university/assignments/:id', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const [updated] = await db
        .update(assignments)
        .set({ status: req.body?.status })
        .where(and(eq(assignments.id, id), eq(assignments.userId, req.dbUser!.id)))
        .returning();
      if (!updated) return res.status(404).json({ error: 'تکلیف یافت نشد.' });
      res.json(updated);
    } catch (error) {
      console.error('Error updating assignment:', error);
      res.status(500).json({ error: 'خطا در بروزرسانی تکلیف.' });
    }
  });

  app.post('/api/university/exams', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const { courseId, title, examType, examDateGregorian, examTime, location, notes } =
        req.body || {};
      if (!courseId || !title) {
        return res.status(400).json({ error: 'درس و عنوان امتحان الزامی است.' });
      }
      const ownedCourse = await db
        .select({ id: courses.id })
        .from(courses)
        .where(and(eq(courses.id, Number(courseId)), eq(courses.userId, userId)));
      if (!ownedCourse[0]) {
        return res.status(404).json({ error: 'درس یافت نشد.' });
      }
      const [created] = await db
        .insert(exams)
        .values({
          userId,
          courseId: Number(courseId),
          title: String(title).trim(),
          examType: examType || 'final',
          examDateGregorian: examDateGregorian || null,
          examTime: examTime || null,
          location: location || null,
          notes: notes || null,
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      console.error('Error creating exam:', error);
      res.status(500).json({ error: 'خطا در ثبت امتحان.' });
    }
  });

  app.post('/api/university/resources', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const { courseId, title, resourceType, contentOrUrl } = req.body || {};
      if (!courseId || !title || !contentOrUrl) {
        return res.status(400).json({ error: 'تمام فیلدهای منبع درسی الزامی است.' });
      }
      const ownedCourse = await db
        .select({ id: courses.id })
        .from(courses)
        .where(and(eq(courses.id, Number(courseId)), eq(courses.userId, userId)));
      if (!ownedCourse[0]) {
        return res.status(404).json({ error: 'درس یافت نشد.' });
      }
      const [created] = await db
        .insert(courseResources)
        .values({
          userId,
          courseId: Number(courseId),
          title: String(title).trim(),
          resourceType: resourceType || 'notes',
          contentOrUrl: String(contentOrUrl).trim(),
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      console.error('Error creating resource:', error);
      res.status(500).json({ error: 'خطا در ثبت جزوه/منبع.' });
    }
  });

  // ---------------- GOALS ----------------
  app.get('/api/goals', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const [goalRows, milestoneRows, taskRows] = await Promise.all([
        db.select().from(goals).where(eq(goals.userId, userId)),
        db.select().from(goalMilestones).where(eq(goalMilestones.userId, userId)),
        db.select().from(tasks).where(eq(tasks.userId, userId)),
      ]);

      const enriched = goalRows.map((g) => {
        const ms = milestoneRows.filter((m) => m.goalId === g.id);
        const linkedTasks = taskRows.filter((t) => t.goalId === g.id);
        const totalUnits = ms.length + linkedTasks.length;
        const doneUnits =
          ms.filter((m) => m.isCompleted).length +
          linkedTasks.filter((t) => t.status === 'done').length;
        const realProgress =
          totalUnits > 0 ? Math.round((doneUnits / totalUnits) * 100) : null;
        return {
          ...g,
          milestones: ms,
          linkedTasksCount: linkedTasks.length,
          realProgress,
        };
      });

      res.json(enriched);
    } catch (error) {
      console.error('Error fetching goals:', error);
      res.status(500).json({ error: 'خطا در دریافت اهداف.' });
    }
  });

  app.post('/api/goals', async (req: AuthRequest, res) => {
    try {
      const { title, description, category, importance, timeframe, deadlineGregorian } =
        req.body || {};
      if (!title || !category) {
        return res.status(400).json({ error: 'عنوان و دسته‌بندی هدف الزامی است.' });
      }
      const [created] = await db
        .insert(goals)
        .values({
          userId: req.dbUser!.id,
          title: String(title).trim(),
          description: description ? String(description).trim() : null,
          category,
          importance: importance || 'high',
          timeframe: timeframe || 'medium',
          deadlineGregorian: deadlineGregorian || null,
          status: 'active',
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      console.error('Error creating goal:', error);
      res.status(500).json({ error: 'خطا در ثبت هدف.' });
    }
  });

  app.patch('/api/goals/:id', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const b = req.body || {};
      const [updated] = await db
        .update(goals)
        .set({
          title: typeof b.title === 'string' ? b.title.trim() : undefined,
          description: b.description !== undefined ? b.description : undefined,
          status: b.status ?? undefined,
          importance: b.importance ?? undefined,
        })
        .where(and(eq(goals.id, id), eq(goals.userId, req.dbUser!.id)))
        .returning();
      if (!updated) return res.status(404).json({ error: 'هدف یافت نشد.' });
      res.json(updated);
    } catch (error) {
      console.error('Error updating goal:', error);
      res.status(500).json({ error: 'خطا در ویرایش هدف.' });
    }
  });

  app.post('/api/goals/:id/milestones', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const goalId = Number(req.params.id);
      const { title } = req.body || {};
      if (!title) return res.status(400).json({ error: 'عنوان مرحله الزامی است.' });
      const ownedGoal = await db
        .select({ id: goals.id })
        .from(goals)
        .where(and(eq(goals.id, goalId), eq(goals.userId, userId)));
      if (!ownedGoal[0]) {
        return res.status(404).json({ error: 'هدف یافت نشد.' });
      }
      const [created] = await db
        .insert(goalMilestones)
        .values({
          userId,
          goalId,
          title: String(title).trim(),
          isCompleted: false,
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      console.error('Error adding milestone:', error);
      res.status(500).json({ error: 'خطا در ثبت مرحله اجرایی.' });
    }
  });

  app.patch('/api/goals/milestones/:mid', async (req: AuthRequest, res) => {
    try {
      const mid = Number(req.params.mid);
      const [updated] = await db
        .update(goalMilestones)
        .set({ isCompleted: Boolean(req.body?.isCompleted) })
        .where(
          and(
            eq(goalMilestones.id, mid),
            eq(goalMilestones.userId, req.dbUser!.id)
          )
        )
        .returning();
      if (!updated) return res.status(404).json({ error: 'مرحله یافت نشد.' });
      res.json(updated);
    } catch (error) {
      console.error('Error toggling milestone:', error);
      res.status(500).json({ error: 'خطا در تغییر وضعیت مرحله.' });
    }
  });

  app.post('/api/goals/:id/convert-to-project', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const goalId = Number(req.params.id);
      const goalRows = await db
        .select()
        .from(goals)
        .where(and(eq(goals.id, goalId), eq(goals.userId, userId)));
      const goal = goalRows[0];
      if (!goal) return res.status(404).json({ error: 'هدف یافت نشد.' });

      const [project] = await db
        .insert(projects)
        .values({
          userId,
          goalId: goal.id,
          name: goal.title,
          description: goal.description,
          objective: `تحقق هدف: ${goal.title}`,
          status: 'planning',
          priority: goal.importance === 'critical' ? 'urgent' : 'high',
          deadlineGregorian: goal.deadlineGregorian,
        })
        .returning();

      const ms = await db
        .select()
        .from(goalMilestones)
        .where(
          and(eq(goalMilestones.goalId, goal.id), eq(goalMilestones.userId, userId))
        );
      for (const m of ms) {
        await db.insert(projectTasks).values({
          userId,
          projectId: project.id,
          title: m.title,
          status: m.isCompleted ? 'done' : 'todo',
        });
      }

      res.status(201).json(project);
    } catch (error) {
      console.error('Error converting goal to project:', error);
      res.status(500).json({ error: 'خطا در تبدیل هدف به پروژه.' });
    }
  });

  app.delete('/api/goals/:id', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      await db
        .delete(goals)
        .where(and(eq(goals.id, id), eq(goals.userId, req.dbUser!.id)));
      res.json({ ok: true });
    } catch (error) {
      console.error('Error deleting goal:', error);
      res.status(500).json({ error: 'خطا در حذف هدف.' });
    }
  });

  // ---------------- PROJECTS ----------------
  app.get('/api/projects', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const [projectRows, pTaskRows, txRows] = await Promise.all([
        db.select().from(projects).where(eq(projects.userId, userId)),
        db.select().from(projectTasks).where(eq(projectTasks.userId, userId)),
        db.select().from(transactions).where(eq(transactions.userId, userId)),
      ]);

      const enriched = projectRows.map((p) => {
        const pts = pTaskRows.filter((t) => t.projectId === p.id);
        const doneCount = pts.filter((t) => t.status === 'done').length;
        const progressPercent =
          pts.length > 0 ? Math.round((doneCount / pts.length) * 100) : null;
        const pTx = txRows.filter((t) => t.projectId === p.id);
        const totalExpense = pTx
          .filter((t) => t.txType === 'expense')
          .reduce((s, t) => s + t.amountToman, 0);
        const totalIncome = pTx
          .filter((t) => t.txType === 'income')
          .reduce((s, t) => s + t.amountToman, 0);
        return {
          ...p,
          tasks: pts,
          progressPercent,
          totalExpenseToman: pTx.length > 0 ? totalExpense : null,
          totalIncomeToman: pTx.length > 0 ? totalIncome : null,
        };
      });

      res.json(enriched);
    } catch (error) {
      console.error('Error fetching projects:', error);
      res.status(500).json({ error: 'خطا در دریافت پروژه‌ها.' });
    }
  });

  app.post('/api/projects', async (req: AuthRequest, res) => {
    try {
      const { name, description, objective, status, priority, startDateGregorian, deadlineGregorian, notes, goalId } =
        req.body || {};
      if (!name) return res.status(400).json({ error: 'نام پروژه الزامی است.' });
      const [created] = await db
        .insert(projects)
        .values({
          userId: req.dbUser!.id,
          goalId: goalId ? Number(goalId) : null,
          name: String(name).trim(),
          description: description ? String(description).trim() : null,
          objective: objective ? String(objective).trim() : null,
          status: status || 'planning',
          priority: priority || 'medium',
          startDateGregorian: startDateGregorian || null,
          deadlineGregorian: deadlineGregorian || null,
          notes: notes ? String(notes).trim() : null,
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      console.error('Error creating project:', error);
      res.status(500).json({ error: 'خطا در ایجاد پروژه.' });
    }
  });

  app.patch('/api/projects/:id', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const b = req.body || {};
      const [updated] = await db
        .update(projects)
        .set({
          name: typeof b.name === 'string' ? b.name.trim() : undefined,
          description: b.description !== undefined ? b.description : undefined,
          objective: b.objective !== undefined ? b.objective : undefined,
          status: b.status ?? undefined,
          priority: b.priority ?? undefined,
          notes: b.notes !== undefined ? b.notes : undefined,
          deadlineGregorian:
            b.deadlineGregorian !== undefined ? b.deadlineGregorian : undefined,
        })
        .where(and(eq(projects.id, id), eq(projects.userId, req.dbUser!.id)))
        .returning();
      if (!updated) return res.status(404).json({ error: 'پروژه یافت نشد.' });
      res.json(updated);
    } catch (error) {
      console.error('Error updating project:', error);
      res.status(500).json({ error: 'خطا در ویرایش پروژه.' });
    }
  });

  app.post('/api/projects/:id/tasks', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const projectId = Number(req.params.id);
      const { title } = req.body || {};
      if (!title) return res.status(400).json({ error: 'عنوان وظیفه پروژه الزامی است.' });
      const ownedProject = await db
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.id, projectId), eq(projects.userId, userId)));
      if (!ownedProject[0]) {
        return res.status(404).json({ error: 'پروژه یافت نشد.' });
      }
      const [created] = await db
        .insert(projectTasks)
        .values({
          userId,
          projectId,
          title: String(title).trim(),
          status: 'todo',
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      console.error('Error adding project task:', error);
      res.status(500).json({ error: 'خطا در افزودن وظیفه پروژه.' });
    }
  });

  app.patch('/api/projects/tasks/:tid', async (req: AuthRequest, res) => {
    try {
      const tid = Number(req.params.tid);
      const [updated] = await db
        .update(projectTasks)
        .set({ status: req.body?.status })
        .where(
          and(eq(projectTasks.id, tid), eq(projectTasks.userId, req.dbUser!.id))
        )
        .returning();
      if (!updated) return res.status(404).json({ error: 'وظیفه یافت نشد.' });
      res.json(updated);
    } catch (error) {
      console.error('Error updating project task:', error);
      res.status(500).json({ error: 'خطا در تغییر وضعیت وظیفه پروژه.' });
    }
  });

  app.delete('/api/projects/:id', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      await db
        .delete(projects)
        .where(and(eq(projects.id, id), eq(projects.userId, req.dbUser!.id)));
      res.json({ ok: true });
    } catch (error) {
      console.error('Error deleting project:', error);
      res.status(500).json({ error: 'خطا در حذف پروژه.' });
    }
  });

  // ---------------- HABITS ----------------
  app.get('/api/habits', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const today = getTehranTodayGregorian();
      const [habitRows, logRows] = await Promise.all([
        db.select({ habit: habits, reminderTrigger: habitReminderPlans.trigger }).from(habits)
          .leftJoin(habitReminderPlans, eq(habitReminderPlans.habitId, habits.id)).where(eq(habits.userId, userId)),
        db.select().from(habitLogs).where(eq(habitLogs.userId, userId)),
      ]);

      const enriched = habitRows.map(({ habit: h, reminderTrigger }) => {
        const hLogs = logRows.filter((l) => l.habitId === h.id);
        const stats = calculateHabitStats(hLogs, today, 30);
        const completedToday = hLogs.some(
          (l) => l.dateGregorian === today && l.completed
        );
        // Last 14 days map for tracker calendar
        const last14Days = Array.from({ length: 14 }, (_, idx) => {
          const d = addDaysGregorian(today, -(13 - idx));
          return {
            dateGregorian: d,
            completed: hLogs.some((l) => l.dateGregorian === d && l.completed),
          };
        });
        return {
          ...h,
          reminderTrigger,
          ...stats,
          completedToday,
          last14Days,
        };
      });

      res.json({ todayGregorian: today, habits: enriched });
    } catch (error) {
      console.error('Error fetching habits:', error);
      res.status(500).json({ error: 'خطا در دریافت عادت‌ها.' });
    }
  });

  app.post('/api/habits', async (req: AuthRequest, res) => {
    try {
      const { title, frequency, targetPerWeek, reminderTime, category } =
        req.body || {};
      if (!title) return res.status(400).json({ error: 'عنوان عادت الزامی است.' });
      const [created] = await db
        .insert(habits)
        .values({
          userId: req.dbUser!.id,
          title: String(title).trim(),
          frequency: frequency || 'daily',
          targetPerWeek: Number(targetPerWeek ?? 7),
          reminderTime: reminderTime || null,
          category: category || 'personal',
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      console.error('Error creating habit:', error);
      res.status(500).json({ error: 'خطا در ثبت عادت.' });
    }
  });

  app.patch('/api/habits/:id', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const b = req.body || {};
      const [updated] = await db
        .update(habits)
        .set({
          title: typeof b.title === 'string' ? b.title.trim() : undefined,
          isPaused: b.isPaused !== undefined ? Boolean(b.isPaused) : undefined,
          reminderTime:
            b.reminderTime !== undefined ? b.reminderTime : undefined,
          targetPerWeek:
            b.targetPerWeek !== undefined ? Number(b.targetPerWeek) : undefined,
        })
        .where(and(eq(habits.id, id), eq(habits.userId, req.dbUser!.id)))
        .returning();
      if (!updated) return res.status(404).json({ error: 'عادت یافت نشد.' });
      res.json(updated);
    } catch (error) {
      console.error('Error updating habit:', error);
      res.status(500).json({ error: 'خطا در ویرایش عادت.' });
    }
  });

  app.post('/api/habits/:id/toggle', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const habitId = Number(req.params.id);
      const dateGregorian =
        req.body?.dateGregorian || getTehranTodayGregorian();

      const ownedHabit = await db
        .select({ id: habits.id })
        .from(habits)
        .where(and(eq(habits.id, habitId), eq(habits.userId, userId)));
      if (!ownedHabit[0]) {
        return res.status(404).json({ error: 'عادت یافت نشد.' });
      }

      const existing = await db
        .select()
        .from(habitLogs)
        .where(
          and(
            eq(habitLogs.userId, userId),
            eq(habitLogs.habitId, habitId),
            eq(habitLogs.dateGregorian, dateGregorian)
          )
        );

      if (existing[0]) {
        const nextVal = !existing[0].completed;
        const [updated] = await db
          .update(habitLogs)
          .set({ completed: nextVal })
          .where(eq(habitLogs.id, existing[0].id))
          .returning();
        return res.json(updated);
      }

      const [created] = await db
        .insert(habitLogs)
        .values({
          userId,
          habitId,
          dateGregorian,
          completed: true,
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      console.error('Error toggling habit:', error);
      res.status(500).json({ error: 'خطا در ثبت وضعیت عادت.' });
    }
  });

  app.delete('/api/habits/:id', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      await db
        .delete(habits)
        .where(and(eq(habits.id, id), eq(habits.userId, req.dbUser!.id)));
      res.json({ ok: true });
    } catch (error) {
      console.error('Error deleting habit:', error);
      res.status(500).json({ error: 'خطا در حذف عادت.' });
    }
  });

  // ---------------- CAREER & LEARNING ----------------
  app.get('/api/career', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const [skillRows, resourceRows, jobRows] = await Promise.all([
        db.select().from(skills).where(eq(skills.userId, userId)),
        db
          .select()
          .from(learningResources)
          .where(eq(learningResources.userId, userId)),
        db.select().from(jobApplications).where(eq(jobApplications.userId, userId)),
      ]);
      res.json({
        skills: skillRows,
        learningResources: resourceRows.sort((a, b) => a.sortOrder - b.sortOrder),
        jobApplications: jobRows,
      });
    } catch (error) {
      console.error('Error fetching career data:', error);
      res.status(500).json({ error: 'خطا در دریافت اطلاعات مسیر شغلی.' });
    }
  });

  app.post('/api/career/skills', async (req: AuthRequest, res) => {
    try {
      const { name, category, selfAssessedLevel, targetLevel, notes } =
        req.body || {};
      if (!name) return res.status(400).json({ error: 'نام مهارت الزامی است.' });
      const [created] = await db
        .insert(skills)
        .values({
          userId: req.dbUser!.id,
          name: String(name).trim(),
          category: category || 'frontend',
          selfAssessedLevel:
            selfAssessedLevel !== undefined && selfAssessedLevel !== null && selfAssessedLevel !== ''
              ? Number(selfAssessedLevel)
              : null,
          targetLevel: targetLevel ? Number(targetLevel) : null,
          notes: notes || null,
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      console.error('Error adding skill:', error);
      res.status(500).json({ error: 'خطا در ثبت مهارت.' });
    }
  });

  app.patch('/api/career/skills/:id', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const b = req.body || {};
      const [updated] = await db
        .update(skills)
        .set({
          selfAssessedLevel:
            b.selfAssessedLevel !== undefined
              ? b.selfAssessedLevel === null || b.selfAssessedLevel === ''
                ? null
                : Number(b.selfAssessedLevel)
              : undefined,
          targetLevel:
            b.targetLevel !== undefined
              ? b.targetLevel
                ? Number(b.targetLevel)
                : null
              : undefined,
          notes: b.notes !== undefined ? b.notes : undefined,
          updatedAt: new Date(),
        })
        .where(and(eq(skills.id, id), eq(skills.userId, req.dbUser!.id)))
        .returning();
      if (!updated) return res.status(404).json({ error: 'مهارت یافت نشد.' });
      res.json(updated);
    } catch (error) {
      console.error('Error updating skill:', error);
      res.status(500).json({ error: 'خطا در بروزرسانی مهارت.' });
    }
  });

  app.post('/api/career/resources', async (req: AuthRequest, res) => {
    try {
      const { title, track, resourceType, url, skillId } = req.body || {};
      if (!title) return res.status(400).json({ error: 'عنوان منبع الزامی است.' });
      const [created] = await db
        .insert(learningResources)
        .values({
          userId: req.dbUser!.id,
          skillId: skillId ? Number(skillId) : null,
          title: String(title).trim(),
          track: track || 'react',
          resourceType: resourceType || 'practice',
          url: url || null,
          status: 'planned',
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      console.error('Error creating learning resource:', error);
      res.status(500).json({ error: 'خطا در ثبت منبع یادگیری.' });
    }
  });

  app.patch('/api/career/resources/:id', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const [updated] = await db
        .update(learningResources)
        .set({ status: req.body?.status })
        .where(
          and(
            eq(learningResources.id, id),
            eq(learningResources.userId, req.dbUser!.id)
          )
        )
        .returning();
      if (!updated) return res.status(404).json({ error: 'منبع یافت نشد.' });
      res.json(updated);
    } catch (error) {
      console.error('Error updating resource:', error);
      res.status(500).json({ error: 'خطا در بروزرسانی منبع.' });
    }
  });

  app.post('/api/career/jobs', async (req: AuthRequest, res) => {
    try {
      const { company, role, status, salaryRangeToman, interviewDateGregorian, portfolioUrl, notes } =
        req.body || {};
      if (!company || !role) {
        return res.status(400).json({ error: 'نام شرکت و عنوان شغلی الزامی است.' });
      }
      const [created] = await db
        .insert(jobApplications)
        .values({
          userId: req.dbUser!.id,
          company: String(company).trim(),
          role: String(role).trim(),
          status: status || 'saved',
          salaryRangeToman: salaryRangeToman || null,
          interviewDateGregorian: interviewDateGregorian || null,
          portfolioUrl: portfolioUrl || null,
          notes: notes || null,
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      console.error('Error creating job application:', error);
      res.status(500).json({ error: 'خطا در ثبت موقعیت شغلی.' });
    }
  });

  app.patch('/api/career/jobs/:id', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const b = req.body || {};
      const [updated] = await db
        .update(jobApplications)
        .set({
          status: b.status ?? undefined,
          notes: b.notes !== undefined ? b.notes : undefined,
          interviewDateGregorian:
            b.interviewDateGregorian !== undefined
              ? b.interviewDateGregorian
              : undefined,
        })
        .where(
          and(
            eq(jobApplications.id, id),
            eq(jobApplications.userId, req.dbUser!.id)
          )
        )
        .returning();
      if (!updated) return res.status(404).json({ error: 'درخواست یافت نشد.' });
      res.json(updated);
    } catch (error) {
      console.error('Error updating job application:', error);
      res.status(500).json({ error: 'خطا در بروزرسانی درخواست شغلی.' });
    }
  });

  // ---------------- FINANCE ----------------
  app.get('/api/finance', async (req: AuthRequest, res) => {
    const today = getTehranTodayGregorian();
    const range = financeRange(today, req.query.from, req.query.to);
    if (!range) return res.status(400).json({ error: 'بازه باید بین دو تاریخ معتبر و حداکثر یک‌ساله باشد.' });
    try {
      res.set('Cache-Control', 'no-store').json(await readFinanceOverview(req.dbUser!.id, range, today));
    } catch (error) {
      console.error('Error fetching finance data:', error);
      res.status(500).json({ error: 'خطا در دریافت اطلاعات مالی.' });
    }
  });

  app.patch('/api/finance/settings', async (req: AuthRequest, res) => {
    const { openingAmount, targetAmount, targetTitle } = req.body ?? {};
    const input = {
      ...(openingAmount !== undefined ? { openingAmount } : {}),
      ...(targetAmount !== undefined ? { targetAmount, targetTitle } : {}),
    };
    if (!Object.keys(input).length) return res.status(400).json({ error: 'موجودی یا هدف را مشخص کن.' });
    try {
      const settings = await db.transaction((tx) => changeFinanceSettings(tx, req.dbUser!.id, input));
      if (!settings) return res.status(400).json({ error: 'مبلغ یا عنوان هدف معتبر نیست.' });
      res.json(settings);
    } catch (error) {
      console.error('Error saving finance settings:', error);
      res.status(500).json({ error: 'ذخیرهٔ تنظیمات مالی انجام نشد.' });
    }
  });

  app.get('/api/finance/import', async (req: AuthRequest, res) => {
    try {
      res.set('Cache-Control', 'no-store').json(await readLegacyImport(req.dbUser!.id));
    } catch (error) {
      console.error('Finance import preview failed:', error);
      res.status(500).json({ error: 'پیش‌نمایش انتقال در دسترس نیست.' });
    }
  });

  app.post('/api/finance/import', async (req: AuthRequest, res) => {
    const revision = req.body?.revision;
    if (typeof revision !== 'string' || !/^[a-f0-9]{64}$/.test(revision)) {
      return res.status(400).json({ error: 'پیش‌نمایش انتقال نامعتبر است.' });
    }
    try {
      const imported = await applyLegacyImport(req.dbUser!.id, revision);
      if (!imported) return res.status(409).json({ error: 'جدول تغییر کرده است. دوباره پیش‌نمایش بگیر.' });
      res.json({ imported });
    } catch (error) {
      console.error('Finance import failed:', error);
      res.status(500).json({ error: 'انتقال تراکنش‌ها انجام نشد.' });
    }
  });

  app.post('/api/finance/transactions', async (req: AuthRequest, res) => {
    try {
      const { txType, amountToman, category, description, dateGregorian, projectId, isUnnecessary } =
        req.body || {};
      const amount = Number(amountToman);
      if (!transactionTypes.some((type) => type === txType) || typeof category !== 'string' || !category.trim() ||
        !positiveToman(amount) || (dateGregorian != null && !validGregorianDate(dateGregorian))) {
        return res
          .status(400)
          .json({ error: 'نوع تراکنش، دسته‌بندی و مبلغ معتبر به تومان الزامی است.' });
      }
      const [created] = await db
        .insert(transactions)
        .values({
          userId: req.dbUser!.id,
          txType,
          amountToman: Math.round(amount),
          category: String(category).trim(),
          description: description ? String(description).trim() : null,
          dateGregorian: dateGregorian || getTehranTodayGregorian(),
          projectId: projectId ? Number(projectId) : null,
          isUnnecessary: Boolean(isUnnecessary),
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      console.error('Error creating transaction:', error);
      res.status(500).json({ error: 'خطا در ثبت تراکنش.' });
    }
  });

  app.delete('/api/finance/transactions/:id', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      await db
        .delete(transactions)
        .where(
          and(eq(transactions.id, id), eq(transactions.userId, req.dbUser!.id))
        );
      res.json({ ok: true });
    } catch (error) {
      console.error('Error deleting transaction:', error);
      res.status(500).json({ error: 'خطا در حذف تراکنش.' });
    }
  });

  app.patch('/api/finance/transactions/:id/avoidable', async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const value = req.body?.isUnnecessary;
    if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647 || typeof value !== 'boolean') {
      return res.status(400).json({ error: 'هزینه یا نشان آن معتبر نیست.' });
    }
    try {
      const [updated] = await db.update(transactions).set({ isUnnecessary: value }).where(and(
        eq(transactions.id, id), eq(transactions.userId, req.dbUser!.id), eq(transactions.txType, 'expense'),
      )).returning({ id: transactions.id });
      if (!updated) return res.status(404).json({ error: 'هزینه پیدا نشد.' });
      res.json({ ok: true });
    } catch (error) {
      console.error('Expense flag update failed:', error);
      res.status(500).json({ error: 'علامت‌گذاری هزینه انجام نشد.' });
    }
  });

  app.post('/api/finance/budgets', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const { category, limitToman, monthJalali } = req.body || {};
      const limit = Number(limitToman);
      if (!category || Number.isNaN(limit) || limit <= 0) {
        return res.status(400).json({ error: 'دسته‌بندی و سقف بودجه معتبر الزامی است.' });
      }
      const month = monthJalali || getCurrentJalaliMonthKey(getTehranTodayGregorian());
      const [created] = await db
        .insert(budgets)
        .values({
          userId,
          monthJalali: month,
          category: String(category).trim(),
          limitToman: Math.round(limit),
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      console.error('Error saving budget:', error);
      res.status(500).json({ error: 'خطا در ثبت بودجه ماهانه.' });
    }
  });

  // ---------------- HEALTH & LIFESTYLE ----------------
  app.get('/api/lifestyle', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const rows = await db
        .select()
        .from(dailyLogs)
        .where(eq(dailyLogs.userId, userId))
        .orderBy(desc(dailyLogs.dateGregorian));
      const sleepAnalysis = analyzeSleepTrend(rows);
      res.json({ logs: rows, sleepAnalysis });
    } catch (error) {
      console.error('Error fetching lifestyle logs:', error);
      res.status(500).json({ error: 'خطا در دریافت گزارش سبک زندگی.' });
    }
  });

  app.post('/api/lifestyle', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const b = req.body || {};
      const dateGregorian = b.dateGregorian || getTehranTodayGregorian();

      const existing = await db
        .select()
        .from(dailyLogs)
        .where(
          and(
            eq(dailyLogs.userId, userId),
            eq(dailyLogs.dateGregorian, dateGregorian)
          )
        );

      const values = {
        sleepTime: b.sleepTime || null,
        wakeTime: b.wakeTime || null,
        sleepQuality: b.sleepQuality ? Number(b.sleepQuality) : null,
        energyLevel: b.energyLevel ? Number(b.energyLevel) : null,
        mood: b.mood ? String(b.mood).trim() : null,
        physicalActivityMinutes:
          b.physicalActivityMinutes !== undefined &&
          b.physicalActivityMinutes !== '' &&
          b.physicalActivityMinutes !== null
            ? Number(b.physicalActivityMinutes)
            : null,
        walked: b.walked !== undefined ? Boolean(b.walked) : null,
        cigarettesCount:
          b.cigarettesCount !== undefined &&
          b.cigarettesCount !== '' &&
          b.cigarettesCount !== null
            ? Number(b.cigarettesCount)
            : null,
        note: b.note ? String(b.note).trim() : null,
        updatedAt: new Date(),
      };

      if (existing[0]) {
        const [updated] = await db
          .update(dailyLogs)
          .set(values)
          .where(eq(dailyLogs.id, existing[0].id))
          .returning();
        return res.json(updated);
      }

      const [created] = await db
        .insert(dailyLogs)
        .values({
          userId,
          dateGregorian,
          ...values,
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      console.error('Error saving lifestyle log:', error);
      res.status(500).json({ error: 'خطا در ثبت وضعیت روزانه.' });
    }
  });

  // ---------------- JOURNAL ----------------
  app.get('/api/journal', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const q = String(req.query.q || '').trim().toLowerCase();
      const cat = String(req.query.category || '').trim();
      const rows = await db
        .select()
        .from(journalEntries)
        .where(eq(journalEntries.userId, userId))
        .orderBy(desc(journalEntries.dateGregorian), desc(journalEntries.createdAt));

      const filtered = rows.filter((entry) => {
        if (cat && cat !== 'all' && entry.category !== cat) return false;
        if (q) {
          const haystack = `${entry.title || ''} ${entry.content}`.toLowerCase();
          return haystack.includes(q);
        }
        return true;
      });
      res.json(filtered);
    } catch (error) {
      console.error('Error fetching journal:', error);
      res.status(500).json({ error: 'خطا در دریافت یادداشت‌ها.' });
    }
  });

  app.post('/api/journal', async (req: AuthRequest, res) => {
    try {
      const { title, content, category, moodTag, dateGregorian } =
        req.body || {};
      if (!content || !String(content).trim()) {
        return res.status(400).json({ error: 'متن یادداشت نمی‌تواند خالی باشد.' });
      }
      const [created] = await db
        .insert(journalEntries)
        .values({
          userId: req.dbUser!.id,
          title: title ? String(title).trim() : null,
          content: String(content).trim(),
          category: category || 'daily',
          moodTag: moodTag || null,
          dateGregorian: dateGregorian || getTehranTodayGregorian(),
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      console.error('Error creating journal entry:', error);
      res.status(500).json({ error: 'خطا در ذخیره یادداشت.' });
    }
  });

  app.delete('/api/journal/:id', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      await db
        .delete(journalEntries)
        .where(
          and(eq(journalEntries.id, id), eq(journalEntries.userId, req.dbUser!.id))
        );
      res.json({ ok: true });
    } catch (error) {
      console.error('Error deleting journal entry:', error);
      res.status(500).json({ error: 'خطا در حذف یادداشت.' });
    }
  });

  // ---------------- CALENDAR ----------------
  app.get('/api/calendar', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const [events, schedules, taskRows, examRows, projectRows] =
        await Promise.all([
          db
            .select()
            .from(calendarEvents)
            .where(eq(calendarEvents.userId, userId)),
          db
            .select()
            .from(classSchedules)
            .where(
              and(
                eq(classSchedules.userId, userId),
                eq(classSchedules.isActive, true)
              )
            ),
          db.select().from(tasks).where(eq(tasks.userId, userId)),
          db.select().from(exams).where(eq(exams.userId, userId)),
          db.select().from(projects).where(eq(projects.userId, userId)),
        ]);

      res.json({
        events,
        schedules,
        tasks: taskRows,
        exams: examRows,
        projectDeadlines: projectRows.filter((p) => p.deadlineGregorian),
      });
    } catch (error) {
      console.error('Error loading calendar:', error);
      res.status(500).json({ error: 'خطا در دریافت تقویم.' });
    }
  });

  app.post('/api/calendar', async (req: AuthRequest, res) => {
    try {
      const { title, description, eventType, dateGregorian, startTime, endTime, recurrence } =
        req.body || {};
      if (!title || !dateGregorian || !startTime) {
        return res
          .status(400)
          .json({ error: 'عنوان، تاریخ و ساعت شروع رویداد الزامی است.' });
      }
      const [created] = await db
        .insert(calendarEvents)
        .values({
          userId: req.dbUser!.id,
          title: String(title).trim(),
          description: description ? String(description).trim() : null,
          eventType: eventType || 'personal',
          dateGregorian,
          startTime,
          endTime: endTime || null,
          recurrence: recurrence || 'none',
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      console.error('Error creating calendar event:', error);
      res.status(500).json({ error: 'خطا در ثبت رویداد.' });
    }
  });

  app.delete('/api/calendar/:id', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      await db
        .delete(calendarEvents)
        .where(
          and(eq(calendarEvents.id, id), eq(calendarEvents.userId, req.dbUser!.id))
        );
      res.json({ ok: true });
    } catch (error) {
      console.error('Error deleting calendar event:', error);
      res.status(500).json({ error: 'خطا در حذف رویداد.' });
    }
  });

  // ---------------- WEEKLY REVIEW ----------------
  app.get('/api/reviews/weekly', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const today = getTehranTodayGregorian();
      const nowTime = getTehranNowTime();
      const weekRange = getPersianWeekRange(today);

      const [
        pastReviews,
        taskRows,
        attRows,
        habitRows,
        habitLogRows,
        txRows,
        sleepRows,
        projectRows,
      ] = await Promise.all([
        db
          .select()
          .from(weeklyReviews)
          .where(eq(weeklyReviews.userId, userId))
          .orderBy(desc(weeklyReviews.createdAt)),
        db.select().from(tasks).where(eq(tasks.userId, userId)),
        db
          .select()
          .from(attendances)
          .where(
            and(
              eq(attendances.userId, userId),
              gte(attendances.dateGregorian, weekRange.startGregorian),
              lte(attendances.dateGregorian, weekRange.endGregorian)
            )
          ),
        db.select().from(habits).where(eq(habits.userId, userId)),
        db
          .select()
          .from(habitLogs)
          .where(
            and(
              eq(habitLogs.userId, userId),
              gte(habitLogs.dateGregorian, weekRange.startGregorian),
              lte(habitLogs.dateGregorian, weekRange.endGregorian)
            )
          ),
        db
          .select()
          .from(transactions)
          .where(
            and(
              eq(transactions.userId, userId),
              gte(transactions.dateGregorian, weekRange.startGregorian),
              lte(transactions.dateGregorian, weekRange.endGregorian)
            )
          ),
        db
          .select()
          .from(dailyLogs)
          .where(
            and(
              eq(dailyLogs.userId, userId),
              gte(dailyLogs.dateGregorian, weekRange.startGregorian),
              lte(dailyLogs.dateGregorian, weekRange.endGregorian)
            )
          ),
        db.select().from(projects).where(eq(projects.userId, userId)),
      ]);

      const weekTasks = taskRows.filter(
        (t) =>
          t.dueDateGregorian &&
          t.dueDateGregorian >= weekRange.startGregorian &&
          t.dueDateGregorian <= weekRange.endGregorian
      );
      const tasksDone = weekTasks.filter((t) => t.status === 'done').length;
      const overdue = taskRows.filter((t) => isTaskOverdue(t, today, nowTime));
      const weekExpenseTx = txRows.filter((t) => t.txType === 'expense');
      const weeklyExpenseToman =
        txRows.length > 0
          ? weekExpenseTx.reduce((s, t) => s + t.amountToman, 0)
          : null;

      const summary = buildWeeklyReviewSummary({
        tasksDone,
        tasksOverdue: overdue.length,
        tasksScheduledTotal: weekTasks.length,
        attendancePresent: attRows.filter((a) => a.status === 'present').length,
        attendanceAbsent: attRows.filter((a) => a.status === 'absent').length,
        habitLogsDone: habitLogRows.filter((h) => h.completed).length,
        habitLogsPossible: habitRows.length * 7,
        weeklyExpenseToman,
        sleepLogs: sleepRows,
        activeProjectsCount: projectRows.filter((p) => p.status === 'active')
          .length,
        overdueCarryoverTitles: overdue.map((t) => t.title),
      });

      res.json({
        currentWeek: {
          ...weekRange,
          startJalali: formatJalaliFull(weekRange.startGregorian),
          endJalali: formatJalaliFull(weekRange.endGregorian),
          tasksDone,
          tasksOverdue: overdue.length,
          tasksScheduledTotal: weekTasks.length,
          attendancePresent: attRows.filter((a) => a.status === 'present').length,
          attendanceAbsent: attRows.filter((a) => a.status === 'absent').length,
          habitLogsDone: habitLogRows.filter((h) => h.completed).length,
          weeklyExpenseToman,
          overdueCarryoverTitles: overdue.map((t) => t.title),
          ...summary,
        },
        pastReviews,
      });
    } catch (error) {
      console.error('Error building weekly review:', error);
      res.status(500).json({ error: 'خطا در محاسبه گزارش هفتگی.' });
    }
  });

  app.post('/api/reviews/weekly', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const { weekStartGregorian, weekEndGregorian, summaryJson, topPriorities, reflectionNote } =
        req.body || {};
      const [created] = await db
        .insert(weeklyReviews)
        .values({
          userId,
          weekStartGregorian:
            weekStartGregorian ||
            getPersianWeekRange(getTehranTodayGregorian()).startGregorian,
          weekEndGregorian:
            weekEndGregorian ||
            getPersianWeekRange(getTehranTodayGregorian()).endGregorian,
          summaryJson: summaryJson || {},
          topPriorities: Array.isArray(topPriorities) ? topPriorities : [],
          reflectionNote: reflectionNote ? String(reflectionNote).trim() : null,
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      console.error('Error saving weekly review:', error);
      res.status(500).json({ error: 'خطا در ذخیره مرور هفتگی.' });
    }
  });

  // ---------------- NOTIFICATIONS & PUSH ----------------
  app.get('/api/notifications/preferences', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const [prefs, subs] = await Promise.all([
        db
          .select()
          .from(notificationPreferences)
          .where(eq(notificationPreferences.userId, userId)),
        db
          .select()
          .from(pushSubscriptions)
          .where(eq(pushSubscriptions.userId, userId)),
      ]);
      res.json({
        preferences: prefs[0] || null,
        subscriptionsCount: subs.length,
      });
    } catch (error) {
      console.error('Error loading notification preferences:', error);
      res.status(500).json({ error: 'خطا در دریافت تنظیمات اعلان.' });
    }
  });

  app.patch('/api/notifications/preferences', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const b = req.body || {};
      const [updated] = await db
        .update(notificationPreferences)
        .set({
          pushEnabled:
            b.pushEnabled !== undefined ? Boolean(b.pushEnabled) : undefined,
          quietHoursStart:
            b.quietHoursStart !== undefined ? b.quietHoursStart : undefined,
          quietHoursEnd:
            b.quietHoursEnd !== undefined ? b.quietHoursEnd : undefined,
          defaultLeadMinutes:
            b.defaultLeadMinutes !== undefined
              ? Number(b.defaultLeadMinutes)
              : undefined,
          maxFollowUpRepeats:
            b.maxFollowUpRepeats !== undefined
              ? Number(b.maxFollowUpRepeats)
              : undefined,
          followUpIntervalMinutes:
            b.followUpIntervalMinutes !== undefined
              ? Number(b.followUpIntervalMinutes)
              : undefined,
          dailyReviewTime: b.dailyReviewTime ?? undefined,
          nextDayPreviewTime: b.nextDayPreviewTime ?? undefined,
          soundEnabled:
            b.soundEnabled !== undefined ? Boolean(b.soundEnabled) : undefined,
          vibrationEnabled:
            b.vibrationEnabled !== undefined
              ? Boolean(b.vibrationEnabled)
              : undefined,
          updatedAt: new Date(),
        })
        .where(eq(notificationPreferences.userId, userId))
        .returning();
      res.json(updated);
    } catch (error) {
      console.error('Error updating notification preferences:', error);
      res.status(500).json({ error: 'خطا در بروزرسانی تنظیمات اعلان.' });
    }
  });

  app.post('/api/push/subscribe', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const { endpoint, keys } = req.body || {};
      if (!endpoint || !keys?.p256dh || !keys?.auth) {
        return res.status(400).json({ error: 'اطلاعات اشتراک Push کامل نیست.' });
      }
      await db
        .insert(pushSubscriptions)
        .values({
          userId,
          endpoint,
          p256dh: keys.p256dh,
          auth: keys.auth,
          userAgent: req.headers['user-agent'] || null,
        })
        .onConflictDoUpdate({
          target: pushSubscriptions.endpoint,
          set: {
            userId,
            p256dh: keys.p256dh,
            auth: keys.auth,
          },
        });
      await db
        .insert(notificationPreferences)
        .values({ userId, pushEnabled: true })
        .onConflictDoUpdate({
          target: notificationPreferences.userId,
          set: { pushEnabled: true, updatedAt: new Date() },
        });
      res.json({ ok: true });
    } catch (error) {
      console.error('Error subscribing push:', error);
      res.status(500).json({ error: 'خطا در ثبت اشتراک اعلان.' });
    }
  });

  app.post('/api/push/unsubscribe', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const { endpoint } = req.body || {};
      if (endpoint) {
        await db
          .delete(pushSubscriptions)
          .where(
            and(
              eq(pushSubscriptions.endpoint, endpoint),
              eq(pushSubscriptions.userId, userId)
            )
          );
      }
      res.json({ ok: true });
    } catch (error) {
      console.error('Error unsubscribing push:', error);
      res.status(500).json({ error: 'خطا در لغو اشتراک اعلان.' });
    }
  });

  app.post('/api/push/test', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const result = await sendPushToUser(userId, {
        title: 'آزمایش اعلان سیستم',
        body: 'سیستم اعلان Push با موفقیت متصل است و آماده یادآوری وظایف شماست.',
        url: '/',
      });
      res.json(result);
    } catch (error) {
      console.error('Error testing push:', error);
      res.status(500).json({ error: 'خطا در ارسال اعلان آزمایشی.' });
    }
  });

  app.post('/api/push/process-mine', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const [summary, habitReminders] = await Promise.all([processDueReminders(userId), processDueHabitReminders(userId)]);
      res.json({ ...summary, habitReminders });
    } catch (error) {
      console.error('Error processing user reminders:', error);
      res.status(500).json({ error: 'خطا در بررسی یادآوری‌های سررسید.' });
    }
  });

  // ---------------- SMART ASSISTANT ----------------
  app.get('/api/assistant/memory', async (req: AuthRequest, res) => {
    try {
      res.json({ memories: await listMemories(req.dbUser!.id) });
    } catch {
      res.status(500).json({ error: 'حافظهٔ ایجنت در دسترس نیست.' });
    }
  });

  app.patch('/api/assistant/memory/:id', async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const value = memoryInput(req.body?.topic, req.body?.content);
    if (!Number.isInteger(id) || id <= 0 || id > 2_147_483_647 || !value) {
      return res.status(400).json({ error: 'موضوع یا متن حافظه نامعتبر است.' });
    }
    try {
      const memory = await editMemory(req.dbUser!.id, id, value);
      if (!memory) return res.status(404).json({ error: 'مورد پیدا نشد.' });
      return res.json(memory);
    } catch {
      return res.status(500).json({ error: 'ویرایش حافظه انجام نشد.' });
    }
  });

  app.delete('/api/assistant/memory/:id', async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0 || id > 2_147_483_647) {
      return res.status(400).json({ error: 'شناسه نامعتبر است.' });
    }
    try {
      if (!await deleteMemory(req.dbUser!.id, id)) return res.status(404).json({ error: 'مورد پیدا نشد.' });
      return res.status(204).end();
    } catch {
      return res.status(500).json({ error: 'حذف حافظه انجام نشد.' });
    }
  });

  app.get('/api/assistant/chat', async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUser!.id;
      const [turns, retentionDays] = await Promise.all([listAssistantTurns(userId), getChatRetention(userId)]);
      res.set('Cache-Control', 'no-store').json({ turns, retentionDays });
    } catch (error) {
      console.error('Assistant history unavailable:', error);
      res.status(500).json({ error: 'تاریخچهٔ گفتگو در دسترس نیست.' });
    }
  });

  app.patch('/api/assistant/chat/retention', async (req: AuthRequest, res) => {
    const days = req.body?.retentionDays;
    if (!isChatRetentionDays(days)) return res.status(400).json({ error: 'مدت نگهداری گفتگو معتبر نیست.' });
    try {
      await setChatRetention(req.dbUser!.id, days);
      res.json({ retentionDays: days });
    } catch (error) {
      console.error('Could not set chat retention:', error);
      res.status(500).json({ error: 'تنظیم مدت نگهداری ذخیره نشد.' });
    }
  });

  app.delete(['/api/assistant/chat', '/api/assistant/chat/:id'], async (req: AuthRequest, res) => {
    const id = req.params.id === undefined ? undefined : Number(req.params.id);
    if (id !== undefined && (!Number.isInteger(id) || id <= 0 || id > 2_147_483_647)) {
      return res.status(400).json({ error: 'شناسهٔ پیام معتبر نیست.' });
    }
    try {
      const removed = await deleteChatHistory(req.dbUser!.id, id);
      if (id !== undefined && !removed) return res.status(404).json({ error: 'این پیام پیدا نشد.' });
      res.json({ ok: true, removed });
    } catch (error) {
      console.error('Could not delete chat history:', error);
      res.status(500).json({ error: 'حذف تاریخچه انجام نشد.' });
    }
  });

  app.post('/api/assistant/chat', async (req: AuthRequest, res) => {
    try {
      const body = req.body || {};
      if (Object.hasOwn(body, 'history')) {
        return res.status(409).json({ error: 'اپ به‌روز شده است. صفحه را دوباره باز کن.' });
      }
      const { message, activePage } = body;
      if (typeof message !== 'string' || !message.trim() || message.length > 12_000) {
        return res.status(400).json({ error: 'متن پیام باید بین ۱ تا ۱۲٬۰۰۰ نویسه باشد.' });
      }
      const page = typeof activePage === 'string' && /^(?:[a-z-]{1,24}|workspace-\d{1,10})$/.test(activePage) ? activePage : undefined;
      res.json(await addAssistantTurn(req.dbUser!.id, message.trim(), page));
    } catch (error) {
      console.error('Smart assistant error:', error);
      res.status(500).json({ error: 'ارسال پیام انجام نشد. دوباره امتحان کن.' });
    }
  });

  app.post('/api/assistant/chat/:id/decision', async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const decision = req.body?.decision;
    if (!Number.isInteger(id) || id <= 0 || id > 2_147_483_647 || (decision !== 'applied' && decision !== 'dismissed')) {
      return res.status(400).json({ error: 'درخواست تأیید نامعتبر است.' });
    }
    try {
      const result = await decideAssistantAction(req.dbUser!.id, id, decision);
      if (result.status === 'missing') return res.status(404).json({ error: 'پیشنهاد پیدا نشد.' });
      if (result.status === 'stale') return res.status(409).json({ error: 'پیشنهاد دیگر معتبر نیست. دوباره درخواست بده.' });
      return res.json(result.turn);
    } catch (error) {
      console.error('Assistant decision failed:', error);
      return res.status(500).json({ error: 'ثبت تصمیم انجام نشد. دوباره امتحان کن.' });
    }
  });

  return app;
}
