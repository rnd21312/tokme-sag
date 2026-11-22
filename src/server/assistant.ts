import { GoogleGenAI, Type } from '@google/genai';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  attendances,
  classSchedules,
  courses,
  dailyLogs,
  goals,
  habits,
  habitLogs,
  learningResources,
  projects,
  skills,
  tasks,
  transactions,
  userProfiles,
} from '../db/schema.ts';
import {
  formatJalaliFull,
  getCurrentJalaliMonthKey,
  getPersianDayOfWeek,
  getTehranNowTime,
  getTehranTodayGregorian,
  PERSIAN_WEEKDAYS,
} from '../utils/jalali.ts';
import {
  analyzeSleepTrend,
  AssistantWidgetType,
  isTaskOverdue,
  normalizeAssistantWidgets,
  normalizeProposedAssistantAction,
  ProposedAssistantAction,
} from '../utils/lifeLogic.ts';

export type { ProposedAssistantAction, AssistantWidgetType };

export interface AssistantReply {
  reply: string;
  proposedAction: ProposedAssistantAction | null;
  widgets: AssistantWidgetType[];
  provider: string;
}

export async function gatherUserContextSnapshot(userId: number) {
  const today = getTehranTodayGregorian();
  const nowTime = getTehranNowTime();
  const dow = getPersianDayOfWeek(today);

  const [
    profileRows,
    courseRows,
    scheduleRows,
    attendanceRows,
    taskRows,
    goalRows,
    projectRows,
    habitRows,
    habitLogRows,
    skillRows,
    resourceRows,
    txRows,
    sleepRows,
  ] = await Promise.all([
    db.select().from(userProfiles).where(eq(userProfiles.userId, userId)),
    db.select().from(courses).where(eq(courses.userId, userId)),
    db.select().from(classSchedules).where(eq(classSchedules.userId, userId)),
    db.select().from(attendances).where(eq(attendances.userId, userId)),
    db.select().from(tasks).where(eq(tasks.userId, userId)),
    db.select().from(goals).where(eq(goals.userId, userId)),
    db.select().from(projects).where(eq(projects.userId, userId)),
    db.select().from(habits).where(eq(habits.userId, userId)),
    db.select().from(habitLogs).where(eq(habitLogs.userId, userId)),
    db.select().from(skills).where(eq(skills.userId, userId)),
    db.select().from(learningResources).where(eq(learningResources.userId, userId)),
    db.select().from(transactions).where(eq(transactions.userId, userId)),
    db.select().from(dailyLogs).where(eq(dailyLogs.userId, userId)),
  ]);

  const overdueTasks = taskRows.filter((t) => isTaskOverdue(t, today, nowTime));
  const todayTasks = taskRows.filter((t) => t.dueDateGregorian === today);
  const activeTasks = taskRows
    .filter((t) => t.status !== 'done' && t.status !== 'cancelled')
    .slice(0, 20)
    .map((t) => ({
      id: t.id,
      title: t.title,
      dueDateGregorian: t.dueDateGregorian,
      scheduledTime: t.scheduledTime,
      priority: t.priority,
      status: t.status,
      category: t.category,
    }));

  const currentJalaliMonth = getCurrentJalaliMonthKey(today);
  const completedTodayHabitIds = new Set(
    habitLogRows
      .filter((l) => l.dateGregorian === today && l.completed)
      .map((l) => l.habitId)
  );

  const monthExpenses = txRows
    .filter((t) => t.txType === 'expense')
    .reduce((sum, t) => sum + t.amountToman, 0);
  const monthIncome = txRows
    .filter((t) => t.txType === 'income')
    .reduce((sum, t) => sum + t.amountToman, 0);

  const sleepAnalysis = analyzeSleepTrend(sleepRows);

  return {
    todayGregorian: today,
    todayJalali: formatJalaliFull(today),
    todayDayOfWeekIndex: dow,
    todayWeekday: PERSIAN_WEEKDAYS[dow],
    nowTimeTehran: nowTime,
    currentJalaliMonth,
    profile: profileRows[0] || null,
    courses: courseRows,
    todaySchedule: scheduleRows.filter((s) => s.dayOfWeek === dow && s.isActive),
    allSchedules: scheduleRows.filter((s) => s.isActive),
    attendanceSummary: {
      totalRecorded: attendanceRows.length,
      absentCount: attendanceRows.filter((a) => a.status === 'absent').length,
      presentCount: attendanceRows.filter((a) => a.status === 'present').length,
    },
    tasks: {
      total: taskRows.length,
      today: todayTasks,
      overdue: overdueTasks,
      activeTasks,
      doneCount: taskRows.filter((t) => t.status === 'done').length,
    },
    goals: goalRows,
    projects: projectRows,
    habits: habitRows.map((h) => ({
      id: h.id,
      title: h.title,
      isPaused: h.isPaused,
      completedToday: completedTodayHabitIds.has(h.id),
    })),
    skills: skillRows,
    learningResources: resourceRows,
    finance: {
      totalRecordedTransactions: txRows.length,
      totalExpenseToman: txRows.length > 0 ? monthExpenses : null,
      totalIncomeToman: txRows.length > 0 ? monthIncome : null,
      recentTransactions: txRows.slice(-5),
    },
    sleepAnalysis,
  };
}

export async function runSmartAssistant(params: {
  userId: number;
  message: string;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  activePage?: string;
}): Promise<AssistantReply> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'کلید GEMINI_API_KEY در تنظیمات سرور پیکربندی نشده است. لطفاً آن را در بخش Secrets تنظیم کنید.'
    );
  }

  const snapshot = await gatherUserContextSnapshot(params.userId);

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const pageContextHint = params.activePage
    ? `صفحه فعلی کاربر: ${params.activePage}`
    : 'صفحه فعلی کاربر: assistant';

  const systemInstruction = `تو ایجنت هوشمند مدیریت زندگی شخصی inside اپلیکیشن «تخم سگ زندگیتو درست کنه» هستی.
${pageContextHint}
قوانین قطعی تو:
1. فقط به زبان فارسی، با لحن مستقیم، صریح، مسئولیت‌پذیر و بدون کلیشه‌های انگیزشی صحبت کن.
2. پاسخ‌ها کوتاه، کاربردی و بدون پرگویی باشند؛ برای نمایش داده‌های زنده به جای لیست متنی طولانی، ویجت مناسب را در فیلد widgets پیشنهاد بده تا کارت تعاملی در چت رندر شود.
3. فقط و فقط بر اساس داده‌های واقعی موجود در JSON زیر تحلیل بده. هیچ نمره، تاریخ، مبلغ، ساعت خواب یا پیشرفتی را از خودت نساز.
4. اگر کاربر قصد ثبت، تغییر یا تیک زدن موردی را دارد (وظیفه، بلوک برنامه هفتگی، رویداد تقویم، عادت، هدف، هزینه/درآمد به تومان، خواب، ژورنال)، حتماً hasProposedAction=true و actionType و فیلدهای ساختاری را دقیق پر کن.

اقدامات مجاز (actionType):
- create_task: ساخت وظیفه جدید (taskTitle, taskDateGregorian, taskTime, taskPriority, taskCategory)
- complete_task: تکمیل وظیفه موجود از activeTasks (targetTaskId)
- reschedule_task: تغییر زمان وظیفه موجود از activeTasks (targetTaskId, taskDateGregorian, taskTime)
- create_event: ثبت رویداد تقویم (taskTitle, taskDateGregorian, taskTime)
- add_schedule_block: افزودن بلوک ثابت به برنامه روزانه/هفتگی (taskTitle, scheduleDayOfWeek 0..6 که 0=شنبه و 6=جمعه, taskTime, scheduleEndTime, taskCategory, isOnline)
- toggle_habit: ثبت انجام عادت امروز از لیست habits (targetHabitId)
- create_habit: ایجاد عادت جدید (taskTitle, habitFrequency: daily|weekly, taskTime)
- create_goal: ایجاد هدف جدید (taskTitle, taskCategory, taskPriority)
- log_transaction: ثبت هزینه/درآمد به تومان (txType: expense|income|debt|saving, amountToman, txCategory, txDescription)
- log_sleep: ثبت ساعت خواب و بیداری (sleepTime, wakeTime, sleepQuality 1..5)
- create_journal: ثبت یادداشت ژورنال (journalTitle, journalContent, journalCategory)

ویجت‌های زنده قابل نمایش داخل چت (widgets، حداکثر ۲ مورد مرتبط):
- today_tasks (لیست تعاملی کارهای امروز و عقب‌افتاده)
- habits_today (کارت تیک عادت‌های امروز)
- finance_summary (وضعیت درآمد و هزینه به تومان)
- schedule_today (بلوک‌های کلاس و برنامه امروز)
- physics_status (وضعیت درس فیزیک ۱)
- weekly_summary (خلاصه عملکرد هفته)

داده‌های واقعی فعلی کاربر در دیتابیس:
${JSON.stringify(snapshot)}`;

  const contents = [
    ...params.history.slice(-10).map((m) => ({
      role: m.role === 'assistant' ? ('model' as const) : ('user' as const),
      parts: [{ text: m.text }],
    })),
    {
      role: 'user' as const,
      parts: [{ text: params.message }],
    },
  ];

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          reply: {
            type: Type.STRING,
            description: 'پاسخ کوتاه، صریح و مکالمه‌محور به فارسی بر اساس داده‌های واقعی.',
          },
          widgets: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'حداکثر ۲ ویجت تعاملی از میان: today_tasks, habits_today, finance_summary, schedule_today, physics_status, weekly_summary',
          },
          hasProposedAction: {
            type: Type.BOOLEAN,
            description: 'آیا اقدامی برای تأیید یا اجرای سریع پیشنهاد می‌شود؟',
          },
          actionType: {
            type: Type.STRING,
            description:
              'create_task | complete_task | reschedule_task | create_event | add_schedule_block | toggle_habit | create_habit | create_goal | log_transaction | log_sleep | create_journal | none',
          },
          actionSummary: {
            type: Type.STRING,
            description: 'خلاصه یک‌خطی فارسی برای کارت اقدام.',
          },
          taskTitle: { type: Type.STRING },
          taskDateGregorian: { type: Type.STRING, description: 'YYYY-MM-DD' },
          taskTime: { type: Type.STRING, description: 'HH:mm' },
          scheduleEndTime: { type: Type.STRING, description: 'HH:mm' },
          scheduleDayOfWeek: { type: Type.INTEGER, description: '0=شنبه تا 6=جمعه' },
          isOnline: { type: Type.BOOLEAN },
          habitFrequency: { type: Type.STRING, description: 'daily | weekly' },
          taskPriority: { type: Type.STRING, description: 'urgent | high | medium | low' },
          taskCategory: {
            type: Type.STRING,
            description: 'university | work | project | personal | health | finance',
          },
          targetTaskId: { type: Type.INTEGER },
          targetHabitId: { type: Type.INTEGER },
          txType: {
            type: Type.STRING,
            description: 'expense | income | debt | receivable | saving | investment',
          },
          amountToman: { type: Type.NUMBER },
          txCategory: { type: Type.STRING },
          txDescription: { type: Type.STRING },
          sleepTime: { type: Type.STRING, description: 'HH:mm' },
          wakeTime: { type: Type.STRING, description: 'HH:mm' },
          sleepQuality: { type: Type.INTEGER },
          journalTitle: { type: Type.STRING },
          journalContent: { type: Type.STRING },
          journalCategory: {
            type: Type.STRING,
            description: 'daily | feelings | event | problem | success | free',
          },
        },
        required: ['reply', 'hasProposedAction'],
      },
    },
  });

  const rawText = response.text?.trim() || '{}';
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(rawText);
  } catch {
    parsed = { reply: rawText, hasProposedAction: false };
  }

  const proposedAction = normalizeProposedAssistantAction(parsed, snapshot.todayGregorian);
  const widgets = normalizeAssistantWidgets(parsed.widgets);

  return {
    reply: String(parsed.reply || 'پاسخی دریافت نشد.'),
    proposedAction,
    widgets,
    provider: 'gemini-4-hydrogen',
  };
}
