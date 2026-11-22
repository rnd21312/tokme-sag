import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  primaryKey,
  integer,
  jsonb,
  pgTable,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type { AssistantTurnContent } from '../types/assistant.ts';
import type { WorkspaceDefinition, WorkspaceValues } from '../types/workspace.ts';

// 1. Users
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  bootstrapped: boolean('bootstrapped').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const assistantTurns = pgTable('assistant_turns', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  message: text('message').notNull(),
  content: jsonb('content').$type<AssistantTurnContent>().notNull(),
  decision: text('decision', { enum: ['applied', 'dismissed'] }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [index('assistant_turns_user_id_id_idx').on(table.userId, table.id)]);

export const assistantMemories = pgTable('assistant_memories', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  topic: text('topic').notNull(),
  content: text('content').notNull(),
  sourceTurnId: integer('source_turn_id').references(() => assistantTurns.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [index('assistant_memories_user_id_idx').on(table.userId, table.id)]);

export const customPages = pgTable('custom_pages', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  definition: jsonb('definition').$type<WorkspaceDefinition>().notNull(),
  version: integer('version').default(1).notNull(),
}, (table) => [index('custom_pages_user_id_idx').on(table.userId, table.id)]);

export const customRecords = pgTable('custom_records', {
  id: serial('id').primaryKey(),
  pageId: integer('page_id').references(() => customPages.id, { onDelete: 'cascade' }).notNull(),
  values: jsonb('values').$type<WorkspaceValues>().notNull(),
}, (table) => [index('custom_records_page_id_idx').on(table.pageId, table.id)]);

export const receivablePayments = pgTable('receivable_payments', {
  id: serial('id').primaryKey(),
  recordId: integer('record_id').references(() => customRecords.id, { onDelete: 'cascade' }).notNull(),
  amountToman: integer('amount_toman').notNull(),
  requestKey: text('request_key').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [uniqueIndex('receivable_payments_record_request_idx').on(table.recordId, table.requestKey)]);

// 2. UserProfile
export const userProfiles = pgTable('user_profiles', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  age: integer('age'),
  city: text('city'),
  jobTitle: text('job_title'),
  major: text('major'),
  university: text('university'),
  degree: text('degree'),
  currentTerm: text('current_term'),
  targetCareerPath: text('target_career_path'),
  experienceTags: jsonb('experience_tags').$type<string[]>().default([]).notNull(),
  longTermVision: text('long_term_vision'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 3. Course
export const courses = pgTable('courses', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  credits: integer('credits'),
  professor: text('professor'),
  status: text('status').notNull().default('active'), // active | retake_priority | passed | failed
  previousGrade: real('previous_grade'),
  isHighPriority: boolean('is_high_priority').notNull().default(false),
  riskLevel: text('risk_level').notNull().default('unknown'), // high | medium | low | unknown
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 4. ClassSchedule (also holds weekly fixed recurring blocks: university, work, free)
export const classSchedules = pgTable('class_schedules', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  courseId: integer('course_id').references(() => courses.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  category: text('category').notNull().default('university'), // university | work | personal | free
  dayOfWeek: integer('day_of_week').notNull(), // 0=شنبه .. 6=جمعه
  startTime: text('start_time').notNull(), // HH:mm
  endTime: text('end_time'), // HH:mm
  location: text('location'),
  isOnline: boolean('is_online').notNull().default(false),
  note: text('note'),
  isActive: boolean('is_active').notNull().default(true),
});

// 5. Attendance
export const attendances = pgTable('attendances', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  courseId: integer('course_id')
    .references(() => courses.id, { onDelete: 'cascade' })
    .notNull(),
  dateGregorian: text('date_gregorian').notNull(), // YYYY-MM-DD
  status: text('status').notNull(), // present | absent | excused
  note: text('note'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 6. Assignment
export const assignments = pgTable('assignments', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  courseId: integer('course_id')
    .references(() => courses.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  description: text('description'),
  dueDateGregorian: text('due_date_gregorian'),
  status: text('status').notNull().default('pending'), // pending | in_progress | done
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 7. Exam
export const exams = pgTable('exams', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  courseId: integer('course_id')
    .references(() => courses.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  examType: text('exam_type').notNull().default('final'), // midterm | final | quiz
  examDateGregorian: text('exam_date_gregorian'),
  examTime: text('exam_time'),
  location: text('location'),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 8. Grade
export const grades = pgTable('grades', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  courseId: integer('course_id')
    .references(() => courses.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  examType: text('exam_type').notNull().default('midterm'), // midterm | final | assignment | overall
  score: real('score'),
  maxScore: real('max_score').notNull().default(20),
  weight: real('weight'),
  recordedAt: timestamp('recorded_at').defaultNow().notNull(),
});

// Course resources / lecture notes
export const courseResources = pgTable('course_resources', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  courseId: integer('course_id')
    .references(() => courses.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  resourceType: text('resource_type').notNull().default('notes'), // notes | book | link
  contentOrUrl: text('content_or_url').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 9. Goal
export const goals = pgTable('goals', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  description: text('description'),
  category: text('category').notNull(), // academic | career | personal | financial | long_term
  importance: text('importance').notNull().default('high'), // critical | high | medium | low
  timeframe: text('timeframe').notNull().default('medium'), // short | medium | long
  deadlineGregorian: text('deadline_gregorian'),
  status: text('status').notNull().default('active'), // active | paused | completed
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 10. GoalMilestone
export const goalMilestones = pgTable('goal_milestones', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  goalId: integer('goal_id')
    .references(() => goals.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  isCompleted: boolean('is_completed').notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 11. Project
export const projects = pgTable('projects', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  goalId: integer('goal_id').references(() => goals.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  description: text('description'),
  objective: text('objective'),
  status: text('status').notNull().default('active'), // idea | planning | active | testing | paused | completed
  priority: text('priority').notNull().default('medium'), // urgent | high | medium | low
  startDateGregorian: text('start_date_gregorian'),
  deadlineGregorian: text('deadline_gregorian'),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 12. ProjectTask
export const projectTasks = pgTable('project_tasks', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  projectId: integer('project_id')
    .references(() => projects.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  status: text('status').notNull().default('todo'), // todo | in_progress | done
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 13. Task
export const tasks = pgTable('tasks', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  description: text('description'),
  dueDateGregorian: text('due_date_gregorian'), // YYYY-MM-DD
  scheduledTime: text('scheduled_time'), // HH:mm
  estimatedMinutes: integer('estimated_minutes'),
  priority: text('priority').notNull().default('medium'), // urgent | high | medium | low
  category: text('category').notNull().default('personal'), // university | work | project | personal | health | finance
  status: text('status').notNull().default('scheduled'), // scheduled | in_progress | done | overdue | cancelled
  recurrence: text('recurrence').notNull().default('none'), // none | daily | weekly
  goalId: integer('goal_id').references(() => goals.id, { onDelete: 'set null' }),
  projectId: integer('project_id').references(() => projects.id, { onDelete: 'set null' }),
  courseId: integer('course_id').references(() => courses.id, { onDelete: 'set null' }),
  activeFollowUp: boolean('active_follow_up').notNull().default(false),
  snoozedUntil: timestamp('snoozed_until'),
  failureReason: text('failure_reason'),
  completedAt: timestamp('completed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 14. TaskReminder
export const taskReminders = pgTable('task_reminders', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  taskId: integer('task_id')
    .references(() => tasks.id, { onDelete: 'cascade' })
    .notNull(),
  minutesBefore: integer('minutes_before').notNull().default(15),
  repeatIntervalMinutes: integer('repeat_interval_minutes').default(10),
  maxRepeats: integer('max_repeats').notNull().default(3),
  sentCount: integer('sent_count').notNull().default(0),
  nextTriggerAt: timestamp('next_trigger_at'),
  isActive: boolean('is_active').notNull().default(true),
});

// 15. TaskHistory
export const taskHistory = pgTable('task_history', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  taskId: integer('task_id')
    .references(() => tasks.id, { onDelete: 'cascade' })
    .notNull(),
  action: text('action').notNull(),
  fromStatus: text('from_status'),
  toStatus: text('to_status'),
  note: text('note'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 16. Habit
export const habits = pgTable('habits', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  frequency: text('frequency').notNull().default('daily'), // daily | weekly
  targetPerWeek: integer('target_per_week').notNull().default(7),
  reminderTime: text('reminder_time'),
  isPaused: boolean('is_paused').notNull().default(false),
  category: text('category').notNull().default('personal'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const habitReminderPlans = pgTable('habit_reminder_plans', {
  habitId: integer('habit_id').primaryKey().references(() => habits.id, { onDelete: 'cascade' }),
  trigger: text('trigger', { enum: ['fixed', 'wake'] }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const wakeCheckIns = pgTable('wake_check_ins', {
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  day: text('day').notNull(),
  recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [primaryKey({ columns: [table.userId, table.day] })]);

export const habitReminderDeliveries = pgTable('habit_reminder_deliveries', {
  habitId: integer('habit_id').references(() => habitReminderPlans.habitId, { onDelete: 'cascade' }).notNull(),
  day: text('day').notNull(),
  status: text('status', { enum: ['claimed', 'sent', 'failed'] }).notNull().default('claimed'),
}, (table) => [primaryKey({ columns: [table.habitId, table.day] })]);

// 17. HabitLog
export const habitLogs = pgTable('habit_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  habitId: integer('habit_id')
    .references(() => habits.id, { onDelete: 'cascade' })
    .notNull(),
  dateGregorian: text('date_gregorian').notNull(), // YYYY-MM-DD
  completed: boolean('completed').notNull().default(true),
  note: text('note'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 18. CalendarEvent
export const calendarEvents = pgTable('calendar_events', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  description: text('description'),
  eventType: text('event_type').notNull().default('personal'), // class | task | meeting | deadline | exam | personal
  dateGregorian: text('date_gregorian').notNull(),
  startTime: text('start_time').notNull(),
  endTime: text('end_time'),
  recurrence: text('recurrence').notNull().default('none'), // none | weekly | daily
  relatedId: integer('related_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 19. Skill
export const skills = pgTable('skills', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  category: text('category').notNull().default('frontend'),
  selfAssessedLevel: integer('self_assessed_level'), // NULL by default — never guessed
  targetLevel: integer('target_level'),
  notes: text('notes'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 20. LearningResource
export const learningResources = pgTable('learning_resources', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  skillId: integer('skill_id').references(() => skills.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  track: text('track').notNull().default('react'), // react | nextjs | frontend | general
  resourceType: text('resource_type').notNull().default('practice'), // course | doc | video | practice
  url: text('url'),
  status: text('status').notNull().default('planned'), // planned | in_progress | completed
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 21. JobApplication
export const jobApplications = pgTable('job_applications', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  company: text('company').notNull(),
  role: text('role').notNull(),
  status: text('status').notNull().default('saved'), // saved | applied | interview | offer | rejected
  salaryRangeToman: text('salary_range_toman'),
  interviewDateGregorian: text('interview_date_gregorian'),
  portfolioUrl: text('portfolio_url'),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 22. Transaction
export const transactions = pgTable('transactions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  txType: text('tx_type').notNull(), // income | expense | receivable | debt | saving | investment
  amountToman: integer('amount_toman').notNull(),
  category: text('category').notNull(),
  description: text('description'),
  dateGregorian: text('date_gregorian').notNull(),
  projectId: integer('project_id').references(() => projects.id, { onDelete: 'set null' }),
  isUnnecessary: boolean('is_unnecessary').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 23. Budget
export const budgets = pgTable('budgets', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  monthJalali: text('month_jalali').notNull(), // e.g. '1405-09'
  category: text('category').notNull(),
  limitToman: integer('limit_toman').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 24. DailyLog (Health & Lifestyle)
export const dailyLogs = pgTable('daily_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  dateGregorian: text('date_gregorian').notNull(),
  sleepTime: text('sleep_time'),
  wakeTime: text('wake_time'),
  sleepQuality: integer('sleep_quality'), // 1..5
  energyLevel: integer('energy_level'), // 1..5
  mood: text('mood'),
  physicalActivityMinutes: integer('physical_activity_minutes'),
  walked: boolean('walked'),
  cigarettesCount: integer('cigarettes_count'),
  note: text('note'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 25. JournalEntry
export const journalEntries = pgTable('journal_entries', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title'),
  content: text('content').notNull(),
  category: text('category').notNull().default('daily'), // daily | feelings | event | problem | success | free
  moodTag: text('mood_tag'),
  dateGregorian: text('date_gregorian').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 26. WeeklyReview
export const weeklyReviews = pgTable('weekly_reviews', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  weekStartGregorian: text('week_start_gregorian').notNull(),
  weekEndGregorian: text('week_end_gregorian').notNull(),
  summaryJson: jsonb('summary_json').$type<Record<string, unknown>>().notNull(),
  topPriorities: jsonb('top_priorities').$type<string[]>().default([]).notNull(),
  reflectionNote: text('reflection_note'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 27. NotificationPreference
export const notificationPreferences = pgTable('notification_preferences', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  pushEnabled: boolean('push_enabled').notNull().default(false),
  quietHoursStart: text('quiet_hours_start'), // HH:mm
  quietHoursEnd: text('quiet_hours_end'), // HH:mm
  defaultLeadMinutes: integer('default_lead_minutes').notNull().default(15),
  maxFollowUpRepeats: integer('max_follow_up_repeats').notNull().default(3),
  followUpIntervalMinutes: integer('follow_up_interval_minutes').notNull().default(10),
  dailyReviewTime: text('daily_review_time').notNull().default('21:30'),
  nextDayPreviewTime: text('next_day_preview_time').notNull().default('22:00'),
  soundEnabled: boolean('sound_enabled').notNull().default(true),
  vibrationEnabled: boolean('vibration_enabled').notNull().default(true),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 28. PushSubscription
export const pushSubscriptions = pgTable('push_subscriptions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  endpoint: text('endpoint').notNull().unique(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  userAgent: text('user_agent'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Relations
export const usersRelations = relations(users, ({ one, many }) => ({
  profile: one(userProfiles, {
    fields: [users.id],
    references: [userProfiles.userId],
  }),
  courses: many(courses),
  tasks: many(tasks),
  goals: many(goals),
  projects: many(projects),
  habits: many(habits),
  transactions: many(transactions),
}));

export const coursesRelations = relations(courses, ({ many }) => ({
  schedules: many(classSchedules),
  attendances: many(attendances),
  assignments: many(assignments),
  exams: many(exams),
  grades: many(grades),
  resources: many(courseResources),
}));

export const goalsRelations = relations(goals, ({ many }) => ({
  milestones: many(goalMilestones),
  projects: many(projects),
  tasks: many(tasks),
}));

export const projectsRelations = relations(projects, ({ many }) => ({
  projectTasks: many(projectTasks),
  tasks: many(tasks),
  transactions: many(transactions),
}));

export const habitsRelations = relations(habits, ({ many }) => ({
  logs: many(habitLogs),
}));

export const tasksRelations = relations(tasks, ({ many }) => ({
  reminders: many(taskReminders),
  history: many(taskHistory),
}));
