export type AppPageId =
  | 'dashboard'
  | 'daily'
  | 'calendar'
  | 'tasks'
  | 'goals'
  | 'habits'
  | 'university'
  | 'career'
  | 'projects'
  | 'finance'
  | 'lifestyle'
  | 'journal'
  | 'weekly'
  | 'assistant'
  | 'workspace'
  | 'settings';

export interface UserProfile {
  id: number;
  age: number | null;
  city: string | null;
  jobTitle: string | null;
  major: string | null;
  university: string | null;
  degree: string | null;
  currentTerm: string | null;
  targetCareerPath: string | null;
  experienceTags: string[];
  longTermVision: string | null;
}

export interface TaskItem {
  id: number;
  title: string;
  description: string | null;
  dueDateGregorian: string | null;
  scheduledTime: string | null;
  estimatedMinutes: number | null;
  priority: 'urgent' | 'high' | 'medium' | 'low';
  category: string;
  status: 'scheduled' | 'in_progress' | 'done' | 'overdue' | 'cancelled';
  recurrence: string;
  goalId: number | null;
  projectId: number | null;
  courseId: number | null;
  activeFollowUp: boolean;
  snoozedUntil: string | null;
  failureReason: string | null;
  isOverdueNow?: boolean;
}

export interface ScheduleBlock {
  id: number;
  courseId: number | null;
  title: string;
  category: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string | null;
  location: string | null;
  isOnline: boolean;
  note: string | null;
  isActive: boolean;
}

export interface CourseItem {
  id: number;
  name: string;
  credits: number | null;
  professor: string | null;
  status: string;
  previousGrade: number | null;
  isHighPriority: boolean;
  riskLevel: string;
  notes: string | null;
  absencesCount: number;
  presentsCount: number;
  currentAverage: number | null;
  passCalculation: {
    requiredScore: number | null;
    isAchievable: boolean;
    reason: string;
  };
  schedules: ScheduleBlock[];
  attendances: Array<{
    id: number;
    dateGregorian: string;
    status: string;
    note: string | null;
  }>;
  assignments: Array<{
    id: number;
    title: string;
    description: string | null;
    dueDateGregorian: string | null;
    status: string;
  }>;
  exams: Array<{
    id: number;
    title: string;
    examType: string;
    examDateGregorian: string | null;
    examTime: string | null;
    location: string | null;
  }>;
  grades: Array<{
    id: number;
    title: string;
    examType: string;
    score: number | null;
    maxScore: number;
    weight: number | null;
  }>;
  resources: Array<{
    id: number;
    title: string;
    resourceType: string;
    contentOrUrl: string;
  }>;
}

export interface GoalItem {
  id: number;
  title: string;
  description: string | null;
  category: string;
  importance: string;
  timeframe: string;
  deadlineGregorian: string | null;
  status: string;
  realProgress: number | null;
  linkedTasksCount: number;
  milestones: Array<{
    id: number;
    goalId: number;
    title: string;
    isCompleted: boolean;
  }>;
}

export interface ProjectItem {
  id: number;
  goalId: number | null;
  name: string;
  description: string | null;
  objective: string | null;
  status: string;
  priority: string;
  startDateGregorian: string | null;
  deadlineGregorian: string | null;
  notes: string | null;
  progressPercent: number | null;
  totalExpenseToman: number | null;
  totalIncomeToman: number | null;
  tasks: Array<{
    id: number;
    projectId: number;
    title: string;
    status: string;
  }>;
}

export interface HabitItem {
  id: number;
  title: string;
  frequency: string;
  targetPerWeek: number;
  reminderTime: string | null;
  reminderTrigger?: 'fixed' | 'wake' | null;
  isPaused: boolean;
  category: string;
  currentStreak: number;
  adherencePercent: number | null;
  completedToday: boolean;
  last14Days: Array<{ dateGregorian: string; completed: boolean }>;
}

export const PRIORITY_LABELS: Record<string, string> = {
  urgent: 'فوری',
  high: 'بالا',
  medium: 'متوسط',
  low: 'پایین',
};

export const STATUS_LABELS: Record<string, string> = {
  scheduled: 'برنامه‌ریزی‌شده',
  in_progress: 'در حال انجام',
  done: 'انجام‌شده',
  overdue: 'عقب‌افتاده',
  cancelled: 'لغوشده',
};

export const CATEGORY_LABELS: Record<string, string> = {
  university: 'دانشگاه',
  work: 'کار',
  project: 'پروژه',
  personal: 'شخصی',
  health: 'سلامت',
  finance: 'مالی',
};
