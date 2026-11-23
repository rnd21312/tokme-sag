import { addDaysGregorian, getPersianDayOfWeek } from './jalali.ts';

export interface CourseGradeInput {
  courseId: number;
  courseName: string;
  credits: number | null;
  status: string;
  previousGrade: number | null;
  grades: Array<{
    examType: string;
    score: number | null;
    maxScore: number;
    weight: number | null;
  }>;
  absencesCount: number;
}

export function calculateCourseCurrentAverage(
  grades: CourseGradeInput['grades']
): number | null {
  const valid = grades.filter((g) => g.score !== null && g.maxScore > 0);
  if (valid.length === 0) return null;

  const hasWeights = valid.every((g) => g.weight !== null && g.weight > 0);
  if (hasWeights) {
    const totalWeight = valid.reduce((acc, g) => acc + (g.weight ?? 0), 0);
    if (totalWeight <= 0) return null;
    const weightedSum = valid.reduce(
      (acc, g) => acc + ((g.score ?? 0) / g.maxScore) * 20 * (g.weight ?? 0),
      0
    );
    return Number((weightedSum / totalWeight).toFixed(2));
  }

  const avg =
    valid.reduce((acc, g) => acc + ((g.score ?? 0) / g.maxScore) * 20, 0) /
    valid.length;
  return Number(avg.toFixed(2));
}

export function calculateGPA(courses: CourseGradeInput[]): {
  gpa: number | null;
  countedCredits: number;
  hasMissingData: boolean;
} {
  let weightedSum = 0;
  let countedCredits = 0;
  let hasMissingData = false;

  for (const c of courses) {
    const avg = calculateCourseCurrentAverage(c.grades);
    if (avg === null || c.credits === null || c.credits <= 0) {
      hasMissingData = true;
      continue;
    }
    weightedSum += avg * c.credits;
    countedCredits += c.credits;
  }

  if (countedCredits === 0) {
    return { gpa: null, countedCredits: 0, hasMissingData: true };
  }

  return {
    gpa: Number((weightedSum / countedCredits).toFixed(2)),
    countedCredits,
    hasMissingData,
  };
}

/**
 * Calculates required final exam score out of 20 to reach passing grade (default 10/20).
 * Returns null if midterm score or weight is missing.
 */
export function requiredFinalScoreToPass(params: {
  midtermScore: number | null;
  midtermWeight: number | null; // e.g., 0.35 or 35
  passingThreshold?: number;
}): {
  requiredScore: number | null;
  isAchievable: boolean;
  reason: string;
} {
  const threshold = params.passingThreshold ?? 10;
  if (params.midtermScore === null || params.midtermWeight === null) {
    return {
      requiredScore: null,
      isAchievable: true,
      reason: 'برای محاسبه دقیق نمره مورد نیاز پایانترم، نمره و وزن میانترم باید ثبت شود.',
    };
  }
  const wMid =
    params.midtermWeight > 1 ? params.midtermWeight / 100 : params.midtermWeight;
  const wFinal = 1 - wMid;
  if (wFinal <= 0) {
    return {
      requiredScore: null,
      isAchievable: false,
      reason: 'وزن نمره میانترم نامعتبر است.',
    };
  }
  const required = (threshold - params.midtermScore * wMid) / wFinal;
  const rounded = Number(Math.max(0, required).toFixed(2));
  return {
    requiredScore: rounded,
    isAchievable: rounded <= 20,
    reason:
      rounded > 20
        ? `حتی با نمره ۲۰ در پایانترم به حداقل ${threshold} نمی‌رسد.`
        : `برای قبولی با نمره ${threshold}، حداقل نمره ${rounded} از ۲۰ در پایانترم نیاز است.`,
  };
}

export interface SchedulableTask {
  id: number;
  title: string;
  dueDateGregorian: string | null;
  scheduledTime: string | null;
  estimatedMinutes: number | null;
  priority: 'urgent' | 'high' | 'medium' | 'low' | string;
  status: string;
}

export function isTaskOverdue(
  task: SchedulableTask,
  todayGregorian: string,
  nowTime: string
): boolean {
  if (task.status === 'done' || task.status === 'cancelled') return false;
  if (!task.dueDateGregorian) return false;
  if (task.dueDateGregorian < todayGregorian) return true;
  if (
    task.dueDateGregorian === todayGregorian &&
    task.scheduledTime &&
    task.scheduledTime < nowTime &&
    task.status === 'scheduled'
  ) {
    return true;
  }
  return false;
}

const PRIORITY_RANK: Record<string, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

/**
 * Realistic overdue rescheduler (Section 25):
 * Never dumps all overdue tasks onto a single day.
 * Spreads tasks starting from `todayGregorian` respecting max daily minutes/count.
 */
export function suggestRealisticReschedule(
  overdueTasks: SchedulableTask[],
  todayGregorian: string,
  maxMinutesPerDay = 150,
  maxTasksPerDay = 3
): Array<{ taskId: number; suggestedDate: string; reason: string }> {
  const sorted = [...overdueTasks].sort(
    (a, b) => (PRIORITY_RANK[b.priority] ?? 1) - (PRIORITY_RANK[a.priority] ?? 1)
  );

  const dayLoads = new Map<string, { minutes: number; count: number }>();
  const suggestions: Array<{
    taskId: number;
    suggestedDate: string;
    reason: string;
  }> = [];

  for (const task of sorted) {
    const est = task.estimatedMinutes ?? 45;
    let dayOffset = 0;
    while (dayOffset < 14) {
      const candidate = addDaysGregorian(todayGregorian, dayOffset);
      const dow = getPersianDayOfWeek(candidate);
      // Respect work days (Sun, Tue, Wed, Thu) slightly tighter cap unless urgent
      const dayCapMinutes =
        [1, 3, 4, 5].includes(dow) && task.priority !== 'urgent'
          ? Math.min(maxMinutesPerDay, 120)
          : maxMinutesPerDay;
      const load = dayLoads.get(candidate) ?? { minutes: 0, count: 0 };

      if (
        load.count < maxTasksPerDay &&
        (load.minutes + est <= dayCapMinutes || load.count === 0)
      ) {
        dayLoads.set(candidate, {
          minutes: load.minutes + est,
          count: load.count + 1,
        });
        suggestions.push({
          taskId: task.id,
          suggestedDate: candidate,
          reason:
            dayOffset === 0
              ? 'اولویت بالا برای انجام امروز با حفظ ظرفیت واقعی روز'
              : `توزیع متعادل برای ${dayOffset} روز آینده جهت جلوگیری از شلوغی`,
        });
        break;
      }
      dayOffset += 1;
    }
  }

  return suggestions;
}

export function calculateHabitStats(
  logs: Array<{ dateGregorian: string; completed: boolean }>,
  todayGregorian: string,
  windowDays = 30
): {
  currentStreak: number;
  adherencePercent: number | null;
  completedCount: number;
} {
  const completedDates = new Set(
    logs.filter((l) => l.completed).map((l) => l.dateGregorian)
  );

  if (logs.length === 0) {
    return { currentStreak: 0, adherencePercent: null, completedCount: 0 };
  }

  let streak = 0;
  let cursor = completedDates.has(todayGregorian)
    ? todayGregorian
    : addDaysGregorian(todayGregorian, -1);

  while (completedDates.has(cursor)) {
    streak += 1;
    cursor = addDaysGregorian(cursor, -1);
  }

  let windowCompleted = 0;
  for (let i = 0; i < windowDays; i++) {
    const d = addDaysGregorian(todayGregorian, -i);
    if (completedDates.has(d)) windowCompleted += 1;
  }

  const adherencePercent = Math.round((windowCompleted / windowDays) * 100);
  return {
    currentStreak: streak,
    adherencePercent,
    completedCount: completedDates.size,
  };
}

export function parseTimeToMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

export function isInsideQuietHours(
  nowTime: string,
  quietStart: string | null,
  quietEnd: string | null
): boolean {
  if (!quietStart || !quietEnd) return false;
  const now = parseTimeToMinutes(nowTime);
  const start = parseTimeToMinutes(quietStart);
  const end = parseTimeToMinutes(quietEnd);
  if (start === end) return false;
  if (start < end) {
    return now >= start && now < end;
  }
  // Overnight quiet window (e.g., 23:30 to 07:00)
  return now >= start || now < end;
}

export interface SleepLogSample {
  dateGregorian: string;
  sleepTime: string | null;
  wakeTime: string | null;
  sleepQuality: number | null;
}

export function analyzeSleepTrend(logs: SleepLogSample[]): {
  status: 'insufficient_data' | 'regular' | 'late_or_irregular';
  avgWakeMinutes: number | null;
  lateNightsCount: number;
  advice: string;
} {
  const withTimes = logs.filter((l) => l.sleepTime && l.wakeTime);
  if (withTimes.length < 3) {
    return {
      status: 'insufficient_data',
      avgWakeMinutes: null,
      lateNightsCount: 0,
      advice:
        'حداقل ۳ روز ثبت ساعت خواب و بیداری نیاز است تا روند واقعی خواب شما بررسی شود.',
    };
  }

  let lateNightsCount = 0;
  let wakeSum = 0;

  for (const log of withTimes) {
    const sleepMin = parseTimeToMinutes(log.sleepTime!);
    const wakeMin = parseTimeToMinutes(log.wakeTime!);
    // Late sleep: after 00:30 (0..300) or between 00:30 and 05:00
    if (sleepMin >= 30 && sleepMin < 360) {
      lateNightsCount += 1;
    }
    wakeSum += wakeMin;
  }

  const avgWakeMinutes = Math.round(wakeSum / withTimes.length);
  const wakeVariances = withTimes.map((l) =>
    Math.abs(parseTimeToMinutes(l.wakeTime!) - avgWakeMinutes)
  );
  const maxDrift = Math.max(...wakeVariances);

  if (lateNightsCount >= Math.ceil(withTimes.length / 2) || maxDrift > 90) {
    return {
      status: 'late_or_irregular',
      avgWakeMinutes,
      lateNightsCount,
      advice:
        'ساعت خواب شما نامنظم یا دیر است. به جای تغییر ناگهانی، هر ۲ روز ساعت خواب و بیداری را ۱۵ تا ۲۰ دقیقه جلو بیاورید تا رسیدن به کلاس‌های ۸ صبح شدنی شود.',
    };
  }

  return {
    status: 'regular',
    avgWakeMinutes,
    lateNightsCount,
    advice:
      'روند خواب شما در روزهای ثبت‌شده نسبتاً باثبات است؛ ثبات ساعت بیداری را حفظ کنید.',
  };
}

export interface WeeklyReviewInputs {
  tasksDone: number;
  tasksOverdue: number;
  tasksScheduledTotal: number;
  attendancePresent: number;
  attendanceAbsent: number;
  habitLogsDone: number;
  habitLogsPossible: number;
  weeklyExpenseToman: number | null;
  sleepLogs: SleepLogSample[];
  activeProjectsCount: number;
  overdueCarryoverTitles: string[];
}

export function buildWeeklyReviewSummary(input: WeeklyReviewInputs) {
  const adherenceRate =
    input.tasksScheduledTotal > 0
      ? Math.round((input.tasksDone / input.tasksScheduledTotal) * 100)
      : null;

  const hasEnoughData =
    input.tasksScheduledTotal > 0 ||
    input.attendancePresent + input.attendanceAbsent > 0 ||
    input.habitLogsDone > 0 ||
    input.weeklyExpenseToman !== null ||
    input.sleepLogs.length > 0;

  const sleepAnalysis = analyzeSleepTrend(input.sleepLogs);

  const suggestedPriorities: string[] = [];
  if (input.tasksOverdue > 0) {
    suggestedPriorities.push(
      `تعیین تکلیف ${input.tasksOverdue} کار عقب‌افتاده و زمان‌بندی مجدد واقع‌بینانه`
    );
  } else {
    suggestedPriorities.push('ثبت دقیق برنامه روزانه و پایبندی به زمان‌بندی صبحگاهی');
  }
  suggestedPriorities.push('پیگیری منظم درس فیزیک ۱ و مرور مباحث پایه قبل از امتحان');
  if (sleepAnalysis.status === 'late_or_irregular') {
    suggestedPriorities.push('اصلاح تدریجی ساعت خواب برای حضور در کلاس‌های ۸ صبح');
  } else {
    suggestedPriorities.push('پیشرفت مستمر در مسیر یادگیری React / Next.js و پروژه‌های فعال');
  }

  return {
    hasEnoughData,
    adherenceRate,
    sleepStatus: sleepAnalysis.advice,
    bestPerformance:
      input.tasksDone > 0
        ? `تکمیل ${input.tasksDone} وظیفه در طول هفته`
        : 'اطلاعات کافی از وظایف انجام‌شده ثبت نشده است.',
    mainBottleneck:
      input.tasksOverdue > 0
        ? `${input.tasksOverdue} وظیفه عقب‌افتاده بدون تعیین تکلیف باقی مانده است.`
        : input.attendanceAbsent > 0
          ? `${input.attendanceAbsent} غیبت کلاسی در این هفته ثبت شده است.`
          : 'مورد بحرانی ثبت‌شده‌ای وجود ندارد یا داده‌ها هنوز کامل نیستند.',
    topPriorities: suggestedPriorities.slice(0, 3),
  };
}

export function isMobileUserAgentOrViewport(params: {
  viewportWidth: number;
  userAgent: string;
}): boolean {
  if (params.viewportWidth <= 768) return true;
  const ua = params.userAgent.toLowerCase();
  return /android|iphone|ipod|ipad|mobile|blackberry|iemobile|opera mini/.test(ua);
}

export type AssistantActionType =
  | 'create_task'
  | 'complete_task'
  | 'reschedule_task'
  | 'create_event'
  | 'add_schedule_block'
  | 'toggle_habit'
  | 'create_habit'
  | 'create_goal'
  | 'create_project'
  | 'create_job_application'
  | 'set_budget'
  | 'configure_finance'
  | 'create_courses'
  | 'update_profile'
  | 'save_weekly_plan'
  | 'repair_weekly_plan'
  | 'save_suggested_habits'
  | 'log_transaction'
  | 'log_sleep'
  | 'create_journal'
  | 'remember_fact'
  | 'record_wake'
  | 'create_workspace'
  | 'revise_workspace'
  | 'add_workspace_records'
  | 'customize_home'
  | 'apply_plan'
  | 'edit_record'
  | 'delete_record'
  | 'record_receivable_payment';

export type AssistantWidgetType =
  | 'today_tasks'
  | 'habits_today'
  | 'finance_summary'
  | 'schedule_today'
  | 'physics_status'
  | 'weekly_summary';

export interface ProposedAssistantAction {
  type: AssistantActionType;
  summary: string;
  payload: Record<string, unknown>;
}

const VALID_ASSISTANT_ACTIONS = new Set<string>([
  'create_task',
  'complete_task',
  'reschedule_task',
  'create_event',
  'add_schedule_block',
  'toggle_habit',
  'create_habit',
  'create_goal',
  'log_transaction',
  'log_sleep',
  'create_journal',
]);

const VALID_ASSISTANT_WIDGETS = new Set<string>([
  'today_tasks',
  'habits_today',
  'finance_summary',
  'schedule_today',
  'physics_status',
  'weekly_summary',
]);

export function normalizeAssistantWidgets(raw: unknown): AssistantWidgetType[] {
  if (!Array.isArray(raw)) return [];
  const out: AssistantWidgetType[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && VALID_ASSISTANT_WIDGETS.has(item) && !out.includes(item as AssistantWidgetType)) {
      out.push(item as AssistantWidgetType);
    }
    if (out.length >= 2) break;
  }
  return out;
}

export function normalizeProposedAssistantAction(
  parsed: Record<string, unknown>,
  todayGregorian: string
): ProposedAssistantAction | null {
  if (!parsed.hasProposedAction) return null;
  const actionType = typeof parsed.actionType === 'string' ? parsed.actionType.trim() : '';
  if (!VALID_ASSISTANT_ACTIONS.has(actionType)) return null;

  const summary = String(parsed.actionSummary || 'اجرای اقدام پیشنهادی').trim();
  const dateStr =
    typeof parsed.taskDateGregorian === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.taskDateGregorian)
      ? parsed.taskDateGregorian
      : todayGregorian;

  if (actionType === 'log_transaction') {
    const amount = Number(parsed.amountToman);
    if (!Number.isFinite(amount) || amount <= 0) return null;
    const txType =
      typeof parsed.txType === 'string' &&
      ['expense', 'income', 'debt', 'receivable', 'saving', 'investment'].includes(parsed.txType)
        ? parsed.txType
        : 'expense';
    return {
      type: 'log_transaction',
      summary,
      payload: {
        txType,
        amountToman: Math.round(amount),
        category: String(parsed.txCategory || 'سایر'),
        description: parsed.txDescription ? String(parsed.txDescription) : null,
        dateGregorian: dateStr,
      },
    };
  }

  if (actionType === 'toggle_habit') {
    const habitId = Number(parsed.targetHabitId);
    if (!Number.isInteger(habitId) || habitId <= 0) return null;
    return {
      type: 'toggle_habit',
      summary,
      payload: {
        habitId,
        dateGregorian: dateStr,
      },
    };
  }

  if (actionType === 'create_habit') {
    const title = String(parsed.taskTitle || summary).trim();
    if (!title) return null;
    return {
      type: 'create_habit',
      summary,
      payload: {
        title,
        frequency: parsed.habitFrequency === 'weekly' ? 'weekly' : 'daily',
        targetPerWeek: parsed.habitFrequency === 'weekly' ? 3 : 7,
        reminderTime: typeof parsed.taskTime === 'string' ? parsed.taskTime : null,
      },
    };
  }

  if (actionType === 'create_goal') {
    const title = String(parsed.taskTitle || summary).trim();
    if (!title) return null;
    return {
      type: 'create_goal',
      summary,
      payload: {
        title,
        category: typeof parsed.taskCategory === 'string' ? parsed.taskCategory : 'personal',
        importance: parsed.taskPriority === 'urgent' ? 'critical' : 'high',
        timeframe: 'medium',
      },
    };
  }

  if (actionType === 'add_schedule_block') {
    const title = String(parsed.taskTitle || summary).trim();
    if (!title) return null;
    const rawDow = Number(parsed.scheduleDayOfWeek);
    const dayOfWeek = Number.isInteger(rawDow) && rawDow >= 0 && rawDow <= 6 ? rawDow : 0;
    return {
      type: 'add_schedule_block',
      summary,
      payload: {
        title,
        dayOfWeek,
        startTime: typeof parsed.taskTime === 'string' && /^\d{2}:\d{2}$/.test(parsed.taskTime) ? parsed.taskTime : '09:00',
        endTime: typeof parsed.scheduleEndTime === 'string' && /^\d{2}:\d{2}$/.test(parsed.scheduleEndTime) ? parsed.scheduleEndTime : null,
        category: typeof parsed.taskCategory === 'string' ? parsed.taskCategory : 'personal',
        isOnline: Boolean(parsed.isOnline),
      },
    };
  }

  if (actionType === 'complete_task' || actionType === 'reschedule_task') {
    const taskId = Number(parsed.targetTaskId);
    if (!Number.isInteger(taskId) || taskId <= 0) return null;
    return {
      type: actionType,
      summary,
      payload: {
        taskId,
        dueDateGregorian: dateStr,
        scheduledTime: typeof parsed.taskTime === 'string' ? parsed.taskTime : null,
      },
    };
  }

  if (actionType === 'log_sleep') {
    return {
      type: 'log_sleep',
      summary,
      payload: {
        dateGregorian: dateStr,
        sleepTime: typeof parsed.sleepTime === 'string' ? parsed.sleepTime : null,
        wakeTime: typeof parsed.wakeTime === 'string' ? parsed.wakeTime : null,
        sleepQuality:
          typeof parsed.sleepQuality === 'number' && parsed.sleepQuality >= 1 && parsed.sleepQuality <= 5
            ? Math.round(parsed.sleepQuality)
            : null,
      },
    };
  }

  if (actionType === 'create_journal') {
    const content = String(parsed.journalContent || parsed.taskTitle || summary).trim();
    if (!content) return null;
    return {
      type: 'create_journal',
      summary,
      payload: {
        title: parsed.journalTitle ? String(parsed.journalTitle) : null,
        content,
        category: typeof parsed.journalCategory === 'string' ? parsed.journalCategory : 'daily',
        dateGregorian: dateStr,
      },
    };
  }

  return {
    type: actionType as 'create_task' | 'create_event',
    summary,
    payload: {
      title: String(parsed.taskTitle || summary),
      dueDateGregorian: dateStr,
      scheduledTime: typeof parsed.taskTime === 'string' ? parsed.taskTime : null,
      priority: typeof parsed.taskPriority === 'string' ? parsed.taskPriority : 'medium',
      category: typeof parsed.taskCategory === 'string' ? parsed.taskCategory : 'personal',
    },
  };
}

