import { eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  classSchedules,
  courses,
  goalMilestones,
  goals,
  habits,
  learningResources,
  notificationPreferences,
  projects,
  projectTasks,
  skills,
  userProfiles,
  users,
} from './schema.ts';

/**
 * Bootstraps ONLY the known factual life data of the user (Sections 5–14 & 24).
 * Strict rule: Never invent grades, exam dates, attendance logs, sleep times,
 * financial figures, skill percentages, or habit completions. Leave unknowns NULL.
 */
export async function bootstrapUserInitialData(userId: number): Promise<void> {
  try {
    const existing = await db
      .select()
      .from(users)
      .where(eq(users.id, userId));
    if (!existing[0] || existing[0].bootstrapped) {
      return;
    }

    // 1. Profile (Section 5)
    await db
      .insert(userProfiles)
      .values({
        userId,
        age: 19,
        city: 'تهران',
        jobTitle: 'برنامه‌نویس',
        major: 'مهندسی هوافضا',
        university: 'دانشگاه آزاد اسلامی، واحد علوم و تحقیقات',
        degree: 'کارشناسی',
        currentTerm: 'ترم سوم',
        targetCareerPath: 'Frontend Developer و توسعه با React و Next.js',
        experienceTags: [
          'WordPress',
          'PHP',
          'Frontend Development',
          'Backend Development',
          'React',
          'توسعه قالب و افزونه',
          'طراحی و توسعه وبسایت',
        ],
        longTermVision:
          'تبدیل شدن به برنامه‌نویس حرفه‌ای، ساخت کسب‌وکارها و محصولات نرم‌افزاری مستقل و سرمایه‌گذاری مجدد سود آن‌ها.',
      })
      .onConflictDoNothing();

    // 2. Notification Preferences defaults
    await db
      .insert(notificationPreferences)
      .values({
        userId,
        pushEnabled: false,
        quietHoursStart: '23:30',
        quietHoursEnd: '07:00',
        defaultLeadMinutes: 15,
        maxFollowUpRepeats: 3,
        followUpIntervalMinutes: 10,
        dailyReviewTime: '21:30',
        nextDayPreviewTime: '22:00',
        soundEnabled: true,
        vibrationEnabled: true,
      })
      .onConflictDoNothing();

    // 3. University Courses (Section 7) — Unknown credits/professor/grades left NULL
    const insertedCourses = await db
      .insert(courses)
      .values([
        {
          userId,
          name: 'فیزیک ۱',
          credits: null,
          professor: null,
          status: 'retake_priority',
          previousGrade: 7.5,
          isHighPriority: true,
          riskLevel: 'high',
          notes: 'قبلاً با نمره ۷.۵ مردود شده؛ اولویت اصلی تحصیلی در این ترم برای قبولی قطعی.',
        },
        {
          userId,
          name: 'معادلات دیفرانسیل',
          credits: null,
          professor: null,
          status: 'active',
          previousGrade: null,
          isHighPriority: false,
          riskLevel: 'unknown',
          notes: null,
        },
        {
          userId,
          name: 'رسم فنی و مهندسی ۲',
          credits: null,
          professor: null,
          status: 'active',
          previousGrade: null,
          isHighPriority: true,
          riskLevel: 'medium',
          notes: 'چند هفته در کلاس دوشنبه ساعت ۰۸:۰۰ شرکت نشده است؛ نیاز به پیگیری وضعیت حضور.',
        },
        {
          userId,
          name: 'علم مواد',
          credits: null,
          professor: null,
          status: 'active',
          previousGrade: null,
          isHighPriority: false,
          riskLevel: 'unknown',
          notes: null,
        },
        {
          userId,
          name: 'زبان انگلیسی',
          credits: null,
          professor: null,
          status: 'active',
          previousGrade: null,
          isHighPriority: false,
          riskLevel: 'medium',
          notes: 'مدتی در کلاس آنلاین شنبه ساعت ۰۸:۰۰ شرکت نشده است.',
        },
        {
          userId,
          name: 'درس پیش‌دانشگاهی',
          credits: null,
          professor: null,
          status: 'active',
          previousGrade: null,
          isHighPriority: false,
          riskLevel: 'unknown',
          notes: null,
        },
      ])
      .returning();

    const findCourseId = (name: string) =>
      insertedCourses.find((c) => c.name === name)?.id ?? null;

    // 4. Known Weekly Schedule (Section 6)
    // dayOfWeek: 0=شنبه, 1=یکشنبه, 2=دوشنبه, 3=سه‌شنبه, 4=چهارشنبه, 5=پنجشنبه, 6=جمعه
    await db.insert(classSchedules).values([
      {
        userId,
        courseId: findCourseId('زبان انگلیسی'),
        title: 'کلاس آنلاین زبان انگلیسی',
        category: 'university',
        dayOfWeek: 0,
        startTime: '08:00',
        endTime: null,
        location: 'آنلاین',
        isOnline: true,
        note: 'برنامه‌ریزی‌شده (مدتی شرکت نشده؛ حضور بدون تأیید ثبت نمی‌شود).',
        isActive: true,
      },
      {
        userId,
        courseId: findCourseId('معادلات دیفرانسیل'),
        title: 'کلاس معادلات دیفرانسیل',
        category: 'university',
        dayOfWeek: 0,
        startTime: '10:00',
        endTime: '13:00',
        location: 'دانشگاه علوم و تحقیقات',
        isOnline: false,
        note: null,
        isActive: true,
      },
      {
        userId,
        courseId: null,
        title: 'ساعت کاری',
        category: 'work',
        dayOfWeek: 1,
        startTime: '09:00',
        endTime: '18:00',
        location: null,
        isOnline: false,
        note: null,
        isActive: true,
      },
      {
        userId,
        courseId: findCourseId('رسم فنی و مهندسی ۲'),
        title: 'رسم فنی و مهندسی ۲',
        category: 'university',
        dayOfWeek: 2,
        startTime: '08:00',
        endTime: null,
        location: 'دانشگاه علوم و تحقیقات',
        isOnline: false,
        note: 'برنامه‌ریزی‌شده (چند هفته غیبت گزارش شده؛ نیازمند پیگیری).',
        isActive: true,
      },
      {
        userId,
        courseId: findCourseId('علم مواد'),
        title: 'دانشگاه: علم مواد و فیزیک ۱',
        category: 'university',
        dayOfWeek: 2,
        startTime: '13:00',
        endTime: '18:00',
        location: 'دانشگاه علوم و تحقیقات',
        isOnline: false,
        note: 'شامل کلاس‌های علم مواد و فیزیک ۱ (اولویت بالا: فیزیک ۱).',
        isActive: true,
      },
      {
        userId,
        courseId: null,
        title: 'ساعت کاری',
        category: 'work',
        dayOfWeek: 3,
        startTime: '09:00',
        endTime: '18:00',
        location: null,
        isOnline: false,
        note: null,
        isActive: true,
      },
      {
        userId,
        courseId: null,
        title: 'ساعت کاری',
        category: 'work',
        dayOfWeek: 4,
        startTime: '09:00',
        endTime: '18:00',
        location: null,
        isOnline: false,
        note: null,
        isActive: true,
      },
      {
        userId,
        courseId: null,
        title: 'ساعت کاری',
        category: 'work',
        dayOfWeek: 5,
        startTime: '09:00',
        endTime: '18:00',
        location: null,
        isOnline: false,
        note: null,
        isActive: true,
      },
      {
        userId,
        courseId: null,
        title: 'روز آزاد، استراحت، توسعه فردی، پروژه‌ها و مرور هفتگی',
        category: 'free',
        dayOfWeek: 6,
        startTime: '10:00',
        endTime: '22:00',
        location: null,
        isOnline: false,
        note: 'استراحت، رسیدگی به پروژه‌های شخصی، توسعه فردی و برنامه‌ریزی هفته بعد.',
        isActive: true,
      },
    ]);

    // 5. Goals (Section 10)
    const insertedGoals = await db
      .insert(goals)
      .values([
        // Academic
        {
          userId,
          title: 'قبولی قطعی در فیزیک ۱',
          description: 'جبران مردودی قبلی (۷.۵) با مطالعه منظم و شرکت در کلاس‌ها.',
          category: 'academic',
          importance: 'critical',
          timeframe: 'short',
          status: 'active',
        },
        {
          userId,
          title: 'شرکت منظم در کلاس‌ها و انجام تکالیف',
          description: 'بازگشت به کلاس‌های ۸ صبح و جلوگیری از حذف یا افت تحصیلی.',
          category: 'academic',
          importance: 'high',
          timeframe: 'short',
          status: 'active',
        },
        {
          userId,
          title: 'بهبود عملکرد در درس‌ها و ارتقای معدل',
          category: 'academic',
          importance: 'high',
          timeframe: 'medium',
          status: 'active',
        },
        // Career
        {
          userId,
          title: 'تبدیل شدن به Frontend Developer حرفه‌ای (React و Next.js)',
          description: 'تسلط عمیق بر React، Next.js، معماری کامپوننت و پرفورمنس.',
          category: 'career',
          importance: 'critical',
          timeframe: 'medium',
          status: 'active',
        },
        {
          userId,
          title: 'ساخت پورتفولیو، بهبود رزومه و افزایش درآمد',
          description: 'آماده‌سازی نمونه کارهای واقعی برای رسیدن به موقعیت شغلی بهتر.',
          category: 'career',
          importance: 'high',
          timeframe: 'medium',
          status: 'active',
        },
        // Personal
        {
          userId,
          title: 'افزایش نظم شخصی و استقلال',
          description: 'کاهش وابستگی ناسالم به دوستان، تنظیم ساعت خواب و بهبود روابط خانوادگی.',
          category: 'personal',
          importance: 'critical',
          timeframe: 'medium',
          status: 'active',
        },
        {
          userId,
          title: 'بازگشت به زبان فرانسه، ادامه نقاشی و پیشرفت در شطرنج',
          category: 'personal',
          importance: 'medium',
          timeframe: 'medium',
          status: 'active',
        },
        // Financial
        {
          userId,
          title: 'کنترل هزینه‌ها و افزایش پس‌انداز',
          description: 'ثبت دقیق مخارج روزانه، حذف هزینه‌های غیرضروری و سرمایه‌گذاری در پروژه‌های شخصی.',
          category: 'financial',
          importance: 'high',
          timeframe: 'medium',
          status: 'active',
        },
        // Long-term
        {
          userId,
          title: 'ساخت کسب‌وکارها و محصولات نرم‌افزاری مستقل',
          description: 'راه‌اندازی وبسایت‌ها و اپلیکیشن‌های درآمدزا و سرمایه‌گذاری مجدد سود آن‌ها.',
          category: 'long_term',
          importance: 'critical',
          timeframe: 'long',
          status: 'active',
        },
      ])
      .returning();

    const physicsGoal = insertedGoals.find((g) => g.title.includes('فیزیک ۱'));
    if (physicsGoal) {
      await db.insert(goalMilestones).values([
        { userId, goalId: physicsGoal.id, title: 'مشخص کردن تاریخ میانترم و پایانترم فیزیک ۱', isCompleted: false, sortOrder: 1 },
        { userId, goalId: physicsGoal.id, title: 'جمع‌آوری جزوه‌ها و منابع امتحانی', isCompleted: false, sortOrder: 2 },
        { userId, goalId: physicsGoal.id, title: 'حل تمرین‌های مباحث پایه به صورت هفتگی', isCompleted: false, sortOrder: 3 },
      ]);
    }

    // 6. Projects (Section 9)
    const careerGoal = insertedGoals.find((g) => g.category === 'career');
    const longTermGoal = insertedGoals.find((g) => g.category === 'long_term');

    const insertedProjects = await db
      .insert(projects)
      .values([
        {
          userId,
          goalId: careerGoal?.id ?? null,
          name: 'Plato Store',
          description: 'وبسایت فروشگاهی که روی توسعه فنی و محتوای آن فعالیت می‌کنید.',
          objective: 'بهبود سئو، تولید محتوای وبلاگ و توسعه صفحات و قابلیت‌های جدید سایت.',
          status: 'active',
          priority: 'high',
          notes: null,
        },
        {
          userId,
          goalId: careerGoal?.id ?? null,
          name: 'Karexa',
          description: 'پروژه مرتبط با خدمات تعمیر و نصب تجهیزات گرمایشی و سرمایشی.',
          objective: 'مدیریت سئو، تولید محتوای وبلاگ، بهبود رتبه کلمات کلیدی، توسعه برند و گزارش هزینه‌ها.',
          status: 'active',
          priority: 'high',
          notes: null,
        },
        {
          userId,
          goalId: longTermGoal?.id ?? null,
          name: 'پروژه‌های شخصی نرم‌افزاری',
          description: 'محیط ثبت ایده‌ها، برنامه‌ریزی، توسعه، تست و انتشار محصولات نرم‌افزاری مستقل.',
          objective: 'تبدیل ایده‌ها به محصولات واقعی و قابل درآمدزایی.',
          status: 'planning',
          priority: 'medium',
          notes: null,
        },
      ])
      .returning();

    const plato = insertedProjects.find((p) => p.name === 'Plato Store');
    const karexa = insertedProjects.find((p) => p.name === 'Karexa');
    if (plato) {
      await db.insert(projectTasks).values([
        { userId, projectId: plato.id, title: 'تولید محتوای وبلاگ', status: 'todo' },
        { userId, projectId: plato.id, title: 'توسعه صفحات و قابلیت‌های جدید وبسایت', status: 'todo' },
        { userId, projectId: plato.id, title: 'بهبود SEO فنی و محتوایی', status: 'todo' },
      ]);
    }
    if (karexa) {
      await db.insert(projectTasks).values([
        { userId, projectId: karexa.id, title: 'مدیریت SEO و بهبود رتبه کلمات کلیدی', status: 'todo' },
        { userId, projectId: karexa.id, title: 'تولید محتوای وبلاگ تخصصی گرمایشی و سرمایشی', status: 'todo' },
        { userId, projectId: karexa.id, title: 'توسعه برند و مدیریت گزارش‌ها و هزینه‌های پروژه', status: 'todo' },
      ]);
    }

    // 7. Habits (Section 13) — NO completed logs seeded!
    await db.insert(habits).values([
      { userId, title: 'تنظیم ساعت خواب', frequency: 'daily', targetPerWeek: 7, category: 'health' },
      { userId, title: 'تنظیم ساعت بیداری', frequency: 'daily', targetPerWeek: 7, category: 'health' },
      { userId, title: 'حضور در کلاس‌های دانشگاه', frequency: 'weekly', targetPerWeek: 3, category: 'university' },
      { userId, title: 'مطالعه روزانه', frequency: 'daily', targetPerWeek: 7, category: 'university' },
      { userId, title: 'تمرین زبان فرانسه', frequency: 'daily', targetPerWeek: 5, category: 'personal' },
      { userId, title: 'تمرین React و Next.js', frequency: 'daily', targetPerWeek: 6, category: 'career' },
      { userId, title: 'پیشرفت در پورتفولیو', frequency: 'weekly', targetPerWeek: 3, category: 'career' },
      { userId, title: 'پیاده‌روی یا ورزش', frequency: 'daily', targetPerWeek: 5, category: 'health' },
      { userId, title: 'نقاشی', frequency: 'weekly', targetPerWeek: 2, category: 'personal' },
      { userId, title: 'تمرین شطرنج', frequency: 'daily', targetPerWeek: 5, category: 'personal' },
      { userId, title: 'پیشبرد پروژه‌های شخصی', frequency: 'weekly', targetPerWeek: 4, category: 'project' },
      { userId, title: 'بررسی هزینه‌ها', frequency: 'daily', targetPerWeek: 7, category: 'finance' },
      { userId, title: 'نوشتن گزارش روزانه', frequency: 'daily', targetPerWeek: 7, category: 'personal' },
    ]);

    // 8. Skills & Career Learning Path (Section 8) — selfAssessedLevel MUST be NULL!
    const insertedSkills = await db
      .insert(skills)
      .values([
        { userId, name: 'React', category: 'frontend', selfAssessedLevel: null, targetLevel: 90 },
        { userId, name: 'Next.js', category: 'frontend', selfAssessedLevel: null, targetLevel: 85 },
        { userId, name: 'Frontend Development', category: 'frontend', selfAssessedLevel: null, targetLevel: 90 },
        { userId, name: 'WordPress', category: 'web', selfAssessedLevel: null, targetLevel: null },
        { userId, name: 'PHP', category: 'backend', selfAssessedLevel: null, targetLevel: null },
        { userId, name: 'Backend Development', category: 'backend', selfAssessedLevel: null, targetLevel: null },
        { userId, name: 'توسعه قالب و افزونه', category: 'web', selfAssessedLevel: null, targetLevel: null },
        { userId, name: 'طراحی و توسعه وبسایت', category: 'web', selfAssessedLevel: null, targetLevel: null },
      ])
      .returning();

    const reactSkill = insertedSkills.find((s) => s.name === 'React');
    const nextSkill = insertedSkills.find((s) => s.name === 'Next.js');

    await db.insert(learningResources).values([
      {
        userId,
        skillId: reactSkill?.id ?? null,
        title: 'تسلط بر Hooks، مدیریت State و الگوهای کامپوننت در React',
        track: 'react',
        resourceType: 'practice',
        status: 'planned',
        sortOrder: 1,
      },
      {
        userId,
        skillId: reactSkill?.id ?? null,
        title: 'بهینه‌سازی رندرینگ، Memoization و معماری پروژه‌های مقیاس‌پذیر React',
        track: 'react',
        resourceType: 'doc',
        status: 'planned',
        sortOrder: 2,
      },
      {
        userId,
        skillId: nextSkill?.id ?? null,
        title: 'معماری App Router، Server Components و Client Components در Next.js',
        track: 'nextjs',
        resourceType: 'doc',
        status: 'planned',
        sortOrder: 3,
      },
      {
        userId,
        skillId: nextSkill?.id ?? null,
        title: 'Data Fetching، Caching، Server Actions و بهینه‌سازی سئو در Next.js',
        track: 'nextjs',
        resourceType: 'practice',
        status: 'planned',
        sortOrder: 4,
      },
      {
        userId,
        skillId: nextSkill?.id ?? null,
        title: 'ساخت یک پروژه کامل پورتفولیو با Next.js + TypeScript و انتشار آن',
        track: 'nextjs',
        resourceType: 'practice',
        status: 'planned',
        sortOrder: 5,
      },
    ]);

    // Mark user bootstrapped
    await db
      .update(users)
      .set({ bootstrapped: true })
      .where(eq(users.id, userId));
  } catch (error) {
    console.error('Error bootstrapping user initial data:', error);
    throw new Error('خطا در مقداردهی اولیه اطلاعات کاربر.', { cause: error });
  }
}
