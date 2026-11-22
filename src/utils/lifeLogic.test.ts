import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatJalaliFull,
  gregorianToJalali,
  isJalaliLeapYear,
  jalaliToGregorian,
  toPersianDigits,
  formatToman,
} from './jalali';
import {
  analyzeSleepTrend,
  buildWeeklyReviewSummary,
  calculateCourseCurrentAverage,
  calculateGPA,
  calculateHabitStats,
  isInsideQuietHours,
  isMobileUserAgentOrViewport,
  isTaskOverdue,
  normalizeAssistantWidgets,
  normalizeProposedAssistantAction,
  requiredFinalScoreToPass,
  suggestRealisticReschedule,
} from './lifeLogic';

test('Jalali <-> Gregorian round-trip conversion and leap year check', () => {
  const j = gregorianToJalali(2026, 3, 21); // 1 Farvardin 1405
  assert.deepEqual(j, { jy: 1405, jm: 1, jd: 1 });

  const g = jalaliToGregorian(1405, 1, 1);
  assert.deepEqual(g, { gy: 2026, gm: 3, gd: 21 });

  assert.equal(isJalaliLeapYear(1403), true);
  assert.equal(isJalaliLeapYear(1404), false);

  const label = formatJalaliFull('2026-03-21');
  assert.ok(label.includes('فروردین'));
  assert.ok(label.includes('۱۴۰۵'));
});

test('Persian digits and Toman formatting preserve unknown nulls', () => {
  assert.equal(toPersianDigits('08:30'), '۰۸:۳۰');
  assert.equal(formatToman(null), 'نامشخص');
  assert.equal(formatToman(250000), '۲۵۰,۰۰۰ تومان');
});

test('University GPA and Physics 1 required passing score', () => {
  const reqPass = requiredFinalScoreToPass({
    midtermScore: 7.5,
    midtermWeight: 35,
    passingThreshold: 10,
  });
  assert.equal(reqPass.isAchievable, true);
  assert.equal(reqPass.requiredScore, 11.35);

  const noDataGpa = calculateGPA([
    {
      courseId: 1,
      courseName: 'فیزیک ۱',
      credits: null,
      status: 'retake_priority',
      previousGrade: 7.5,
      grades: [],
      absencesCount: 0,
    },
  ]);
  assert.equal(noDataGpa.gpa, null);

  const avg = calculateCourseCurrentAverage([
    { examType: 'midterm', score: 12, maxScore: 20, weight: 0.4 },
    { examType: 'final', score: 15, maxScore: 20, weight: 0.6 },
  ]);
  assert.equal(avg, 13.8);
});

test('Overdue detection and realistic rescheduling distributes load across days', () => {
  const tasks = [
    { id: 1, title: 'فیزیک ۱', dueDateGregorian: '2026-11-20', scheduledTime: '10:00', estimatedMinutes: 90, priority: 'urgent', status: 'scheduled' },
    { id: 2, title: 'رسم فنی', dueDateGregorian: '2026-11-21', scheduledTime: '08:00', estimatedMinutes: 90, priority: 'high', status: 'scheduled' },
    { id: 3, title: 'وبلاگ Plato', dueDateGregorian: '2026-11-21', scheduledTime: '14:00', estimatedMinutes: 90, priority: 'medium', status: 'scheduled' },
    { id: 4, title: 'تمرین شطرنج', dueDateGregorian: '2026-11-21', scheduledTime: '18:00', estimatedMinutes: 60, priority: 'low', status: 'scheduled' },
  ];

  assert.equal(isTaskOverdue(tasks[0], '2026-11-22', '13:00'), true);

  const plan = suggestRealisticReschedule(tasks, '2026-11-22', 150, 2);
  assert.equal(plan.length, 4);
  const firstDayCount = plan.filter((p) => p.suggestedDate === '2026-11-22').length;
  assert.ok(firstDayCount <= 2);
});

test('Habit streaks never fabricate adherence without logs', () => {
  const empty = calculateHabitStats([], '2026-11-22');
  assert.equal(empty.adherencePercent, null);
  assert.equal(empty.currentStreak, 0);

  const stats = calculateHabitStats(
    [
      { dateGregorian: '2026-11-22', completed: true },
      { dateGregorian: '2026-11-21', completed: true },
      { dateGregorian: '2026-11-20', completed: false },
    ],
    '2026-11-22',
    10
  );
  assert.equal(stats.currentStreak, 2);
  assert.equal(stats.adherencePercent, 20);
});

test('Quiet hours handles overnight span accurately', () => {
  assert.equal(isInsideQuietHours('01:15', '23:30', '07:00'), true);
  assert.equal(isInsideQuietHours('23:45', '23:30', '07:00'), true);
  assert.equal(isInsideQuietHours('09:00', '23:30', '07:00'), false);
});

test('Sleep analysis and weekly review handle insufficient data honestly', () => {
  const sleep = analyzeSleepTrend([
    { dateGregorian: '2026-11-22', sleepTime: '02:30', wakeTime: '09:30', sleepQuality: 2 },
  ]);
  assert.equal(sleep.status, 'insufficient_data');

  const review = buildWeeklyReviewSummary({
    tasksDone: 0,
    tasksOverdue: 0,
    tasksScheduledTotal: 0,
    attendancePresent: 0,
    attendanceAbsent: 0,
    habitLogsDone: 0,
    habitLogsPossible: 0,
    weeklyExpenseToman: null,
    sleepLogs: [],
    activeProjectsCount: 2,
    overdueCarryoverTitles: [],
  });
  assert.equal(review.hasEnoughData, false);
  assert.equal(review.topPriorities.length, 3);
});

test('Mobile-only guard blocks desktop viewports and non-mobile UA', () => {
  assert.equal(
    isMobileUserAgentOrViewport({ viewportWidth: 1440, userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' }),
    false
  );
  assert.equal(
    isMobileUserAgentOrViewport({ viewportWidth: 390, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)' }),
    true
  );
});

test('Assistant action normalizer validates 11 agent actions and widget list cleanly', () => {
  assert.equal(normalizeProposedAssistantAction({ hasProposedAction: false, actionType: 'create_task' }, '2026-11-22'), null);
  assert.equal(normalizeProposedAssistantAction({ hasProposedAction: true, actionType: 'unknown_op' }, '2026-11-22'), null);

  const tx = normalizeProposedAssistantAction(
    {
      hasProposedAction: true,
      actionType: 'log_transaction',
      actionSummary: 'ثبت هزینه قهوه',
      txType: 'expense',
      amountToman: 85000,
      txCategory: 'خوراک',
      txDescription: 'قهوه',
    },
    '2026-11-22'
  );
  assert.equal(tx?.type, 'log_transaction');
  assert.equal(tx?.payload.amountToman, 85000);
  assert.equal(tx?.payload.dateGregorian, '2026-11-22');

  const sched = normalizeProposedAssistantAction(
    {
      hasProposedAction: true,
      actionType: 'add_schedule_block',
      actionSummary: 'کلاس حل تمرین فیزیک دوشنبه ۱۰ صبح',
      taskTitle: 'حل تمرین فیزیک ۱',
      scheduleDayOfWeek: 2,
      taskTime: '10:00',
      taskCategory: 'university',
    },
    '2026-11-22'
  );
  assert.equal(sched?.type, 'add_schedule_block');
  assert.equal(sched?.payload.dayOfWeek, 2);
  assert.equal(sched?.payload.startTime, '10:00');

  const habit = normalizeProposedAssistantAction(
    { hasProposedAction: true, actionType: 'create_habit', actionSummary: 'ایجاد عادت مطالعه روزانه', taskTitle: 'مطالعه ۲۰ دقیقه‌ای' },
    '2026-11-22'
  );
  assert.equal(habit?.type, 'create_habit');
  assert.equal(habit?.payload.frequency, 'daily');

  const widgets = normalizeAssistantWidgets(['today_tasks', 'invalid_widget', 'finance_summary', 'habits_today']);
  assert.deepEqual(widgets, ['today_tasks', 'finance_summary']);
});

