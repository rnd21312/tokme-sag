import assert from 'node:assert/strict';
import { chromium, type Browser, type Page } from 'playwright';
import { formatToman } from '../src/utils/jalali.ts';
import { startAcceptanceServer } from './fixtures/acceptance-server.ts';

const { origin, close } = await startAcceptanceServer();
let browser: Browser | undefined;
const errors: string[] = [];

async function newPage(persona: 'student' | 'merchant', width: number) {
  assert.ok(browser);
  const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: width < 769, hasTouch: width < 769 });
  await context.route('**/*', (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await context.addInitScript((value) => {
    (window as Window & { acceptancePersona?: string }).acceptancePersona = value;
  }, persona);
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  page.on('pageerror', (error) => errors.push(error.message));
  return page;
}

async function signIn(page: Page, provider: 'google' | 'github' = 'google') {
  await page.goto(origin);
  await page.getByRole('button', { name: provider === 'github' ? 'ورود با GitHub' : 'ورود با حساب گوگل' }).click();
  await page.getByRole('heading', { name: 'دستیار هوشمند', exact: true }).waitFor();
}

async function send(page: Page, text: string) {
  await page.getByPlaceholder('به ایجنت بگو چیکار کنه یا بپرس...').fill(text);
  await page.getByRole('button', { name: 'ارسال پیام به دستیار' }).click();
}

async function openSection(page: Page, name: string) {
  await page.getByRole('button', { name: 'باز کردن فهرست بخش‌ها' }).click();
  await page.getByRole('dialog').getByRole('button', { name, exact: true }).click();
}

async function readApi(path: string, persona: 'student' | 'merchant') {
  return fetch(origin + path, { headers: { Authorization: `Bearer fixture-${persona}` } });
}

try {
  browser = await chromium.launch({ channel: process.env.ACCEPTANCE_CHROME_CHANNEL || 'chrome' });
  const desktop = await newPage('student', 1024);
  await desktop.goto(origin);
  await desktop.getByRole('heading', { name: 'این برنامه فقط برای موبایل طراحی شده است.' }).waitFor();
  await desktop.context().close();
  console.log('PASS desktop gate (real Chromium, 1024px)');

  const student = await newPage('student', 320);
  await signIn(student);
  const profile = await (await readApi('/api/profile', 'student')).json();
  assert.equal(profile.profile.city, null);
  assert.equal(profile.profile.university, null);
  const starterSections = await (await readApi('/api/personalization', 'student')).json();
  assert.deepEqual(starterSections.sections, ['assistant', 'calendar', 'journal', 'settings']);
  await send(student, 'سلام!');
  await student.getByText(/دوست داری زندگیت چه شکلی باشه/u).waitFor();
  await send(student, 'برای مسواک هر شب ساعت ۱۱ یادآوری بذار');
  await student.getByText(/یادآوری هر روز ساعت 23:00/u).waitFor();
  await student.getByRole('button', { name: 'تأیید و اجرا' }).click();
  await student.getByRole('button', { name: 'مشاهده', exact: true }).click();
  await student.waitForURL('**/habits');
  await student.getByText('مسواک شب', { exact: true }).waitFor();
  await student.goBack();
  await student.waitForURL(origin + '/');
  await student.reload();
  await student.getByText(/یادآوری هر روز ساعت 23:00/u).waitFor();
  assert.equal(await student.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  const studentSections = await (await readApi('/api/personalization', 'student')).json();
  assert.ok(studentSections.sections.includes('habits') && !studentSections.sections.includes('finance'));
  console.log('PASS student profile, nightly habit, Back, and persisted chat (320px)');
  await send(student, 'عنوان عادت مسواک شب را به مسواک قبل خواب تغییر بده');
  await student.getByText(/مسواک شب ← مسواک قبل خواب/u).waitFor();
  await student.getByRole('button', { name: 'تأیید و اجرا', exact: true }).click();
  await student.getByText('ذخیره و اعمال شد.', { exact: true }).nth(1).waitFor();
  const editedHabits = await (await readApi('/api/habits', 'student')).json();
  assert.equal(editedHabits.habits[0].title, 'مسواک قبل خواب');
  await send(student, 'عادت مسواک قبل خواب را حذف کن');
  await student.getByRole('button', { name: 'تأیید و حذف', exact: true }).click();
  await student.getByText('ذخیره و اعمال شد.', { exact: true }).nth(2).waitFor();
  assert.equal((await (await readApi('/api/habits', 'student')).json()).habits.length, 0);
  console.log('PASS edit and delete an existing habit from chat');

  await send(student, 'مدیریت مالی نیاز دارم');
  await student.getByRole('button', { name: 'تأیید و اجرا', exact: true }).click();
  await student.getByText('ذخیره و اعمال شد.', { exact: true }).nth(3).waitFor();
  await student.getByRole('button', { name: 'مشاهده', exact: true }).last().click();
  await student.waitForURL('**/finance');
  await student.getByRole('button', { name: 'ثبت موجودی فعلی', exact: true }).click();
  await student.getByLabel('موجودی فعلی به تومان').fill('۵۰٬۰۰۰');
  await student.getByRole('button', { name: 'ذخیره', exact: true }).click();
  await student.getByRole('button', { name: 'اصلاح موجودی فعلی' }).waitFor();
  await student.getByRole('button', { name: 'ثبت دستی تراکنش' }).click();
  await student.getByLabel('مبلغ تراکنش به تومان').fill('۱۵۰۰۰');
  await student.getByLabel('این هزینه قابل‌کاهش است').check();
  await student.getByRole('button', { name: 'ثبت تراکنش', exact: true }).click();
  await student.getByRole('heading', { name: 'نمودار درآمد و هزینه' }).waitFor();
  await student.getByText(formatToman(35_000), { exact: true }).waitFor();
  await student.getByRole('button', { name: '۷ روز اخیر' }).click();
  await student.getByText(formatToman(35_000), { exact: true }).waitFor();
  await student.getByRole('button', { name: 'افزودن هدف پس‌انداز' }).click();
  await student.getByLabel('عنوان هدف').fill('هدف آزمایشی');
  await student.getByLabel('مبلغ هدف به تومان').fill('۶۰٬۰۰۰');
  await student.getByRole('button', { name: 'ذخیره', exact: true }).click();
  await student.getByText('فاصلهٔ موجودی تا هدف: ' + formatToman(25_000)).waitFor();
  const studentFinance = await (await readApi('/api/finance', 'student')).json();
  assert.equal(studentFinance.summary.balance, 35_000);
  assert.equal(studentFinance.summary.unnecessaryExpense, 15_000);
  assert.equal(await student.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  console.log('PASS chat finance setup, balance, avoidable expenses, report range, and saving target (320px)');

  const schedule = [
    ['شیفت حضوری', '09:00', '18:00'],
    ['کار روی پروژه مشتری', '13:00', '17:00'],
    ['یادگیری برنامه‌نویسی', '18:00', '20:00'],
    ['یادگیری برنامه‌نویسی', '18:00', '20:00'],
  ];
  for (const [title, startTime, endTime] of schedule) {
    const response = await fetch(origin + '/api/schedule', {
      method: 'POST', headers: { Authorization: 'Bearer fixture-student', 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, dayOfWeek: 3, startTime, endTime }),
    });
    assert.equal(response.status, 201);
  }
  await student.goto(origin);
  await send(student, 'اختلالات برنامه هفتگیمو درست کن');
  await student.getByText(/۲ تغییر برای برنامهٔ فعلی/u).waitFor();
  await student.getByText(/حذف ·.*کار روی پروژه مشتری/u).waitFor();
  await student.getByRole('button', { name: 'تأیید و اجرا', exact: true }).click();
  await student.getByText('ذخیره و اعمال شد.', { exact: true }).nth(4).waitFor();
  const repaired = await (await readApi('/api/schedule', 'student')).json();
  assert.deepEqual(repaired.map(({ title }: { title: string }) => title), ['شیفت حضوری', 'یادگیری برنامه‌نویسی']);
  console.log('PASS weekly repair shows and applies two removals in one approval (320px)');

  const merchant = await newPage('merchant', 390);
  await signIn(merchant, 'github');
  assert.equal((await (await readApi('/api/habits', 'merchant')).json()).habits.length, 0);
  await send(merchant, 'صفحهٔ طلب مشتری‌ها بساز');
  await merchant.getByRole('button', { name: 'تأیید و اجرا' }).click();
  await merchant.getByRole('button', { name: 'مشاهده', exact: true }).click();
  await merchant.waitForURL(/\/spaces\/\d+$/u);
  const workspaceUrl = merchant.url();
  const id = Number(new URL(workspaceUrl).pathname.split('/').at(-1));
  await merchant.reload();
  await merchant.getByRole('heading', { name: 'طلب مشتری‌ها' }).waitFor();
  await merchant.getByLabel('نام مشتری', { exact: true }).fill('سارا');
  await merchant.getByLabel('مبلغ طلب (تومان)', { exact: true }).fill('۱٬۰۰۰٬۰۰۰');
  await merchant.getByLabel('سررسید', { exact: true }).fill('2020-02-02');
  await merchant.getByRole('button', { name: 'ثبت مورد', exact: true }).click();
  await merchant.getByRole('cell', { name: 'سارا', exact: true }).waitFor();
  await merchant.getByRole('button', { name: /ثبت پرداخت سارا/u }).click();
  await merchant.getByLabel('مبلغ دریافتی (تومان)', { exact: true }).fill('۳۰۰٬۰۰۰');
  await merchant.getByRole('button', { name: 'تأیید پرداخت' }).click();
  await merchant.getByRole('cell', { name: formatToman(700_000), exact: true }).waitFor();
  const detail = await (await readApi(`/api/workspaces/${id}`, 'merchant')).json();
  const recordId = detail.records[0].id;
  await merchant.getByRole('textbox', { name: 'پیام به ایجنت', exact: true }).fill(`برای طلب سارا ردیف ${recordId} پرداخت ۷۰۰ هزار تومان ثبت کن`);
  await merchant.getByRole('button', { name: 'ارسال به گفت‌وگو' }).click();
  await merchant.getByText('پرداخت آمادهٔ تأیید است.', { exact: true }).waitFor();
  await merchant.getByRole('button', { name: 'تأیید و اجرا' }).click();
  await merchant.getByText('ذخیره و اعمال شد.', { exact: true }).last().waitFor();
  await openSection(merchant, 'مدیریت مالی');
  await merchant.getByRole('heading', { name: 'دفترهای طلب مشتری' }).waitFor();
  await merchant.getByText(`مانده ${formatToman(0)} · وصول‌شده ${formatToman(1_000_000)}`, { exact: true }).waitFor();
  assert.equal(await merchant.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  console.log('PASS merchant deep link, record form, partial payment, chat payment, and finance reconciliation (390px)');

  assert.equal((await readApi(`/api/workspaces/${id}`, 'student')).status, 404);
  await student.goto(workspaceUrl);
  await student.getByText('صفحه یا مورد پیدا نشد.', { exact: true }).waitFor();
  const merchantHistory = await (await readApi('/api/assistant/chat', 'merchant')).json();
  assert.ok(!JSON.stringify(merchantHistory).includes('مسواک'));
  const direct = await newPage('student', 390);
  await direct.goto(origin);
  await direct.getByRole('button', { name: 'ساخت حساب', exact: true }).click();
  await direct.getByLabel('نام', { exact: true }).fill('حساب مستقیم');
  await direct.getByLabel('ایمیل', { exact: true }).fill('student@example.test');
  await direct.getByLabel('رمز عبور', { exact: true }).fill('acceptance-fixture-only-123');
  await direct.getByRole('button', { name: 'ثبت‌نام', exact: true }).click();
  await direct.getByRole('heading', { name: 'دستیار هوشمند', exact: true }).waitFor();
  await direct.reload();
  await direct.getByRole('heading', { name: 'دستیار هوشمند', exact: true }).waitFor();
  await send(direct, 'سلام!');
  await direct.getByText(/دوست داری زندگیت چه شکلی باشه/u).waitFor();
  const directHistory = await direct.request.get(origin + '/api/assistant/chat');
  assert.equal(directHistory.status(), 200);
  assert.ok(!JSON.stringify(await directHistory.json()).includes('مسواک'));
  await send(direct, 'الان بیدار شدم');
  await direct.getByText('بیداری امروز رو ثبت کنم؟', { exact: true }).waitFor();
  await direct.getByRole('button', { name: 'حذف این پیام و پاسخ' }).last().click();
  await direct.getByRole('button', { name: 'تأیید حذف', exact: true }).click();
  await direct.getByText('پیام و پاسخ حذف شدند.', { exact: true }).waitFor();
  await direct.getByRole('button', { name: 'مدیریت گفتگو', exact: true }).click();
  await direct.getByLabel('پاک‌سازی خودکار').selectOption('7');
  await direct.getByRole('region', { name: 'تنظیمات تاریخچه' }).getByRole('button', { name: 'ذخیره', exact: true }).click();
  await direct.getByText('مدت نگهداری ذخیره شد.', { exact: true }).waitFor();
  await direct.getByRole('button', { name: 'پاک‌کردن کل تاریخچه', exact: true }).click();
  await direct.getByRole('button', { name: 'تأیید حذف', exact: true }).click();
  await direct.getByText('تاریخچه پاک شد.', { exact: true }).waitFor();
  const cleared = await (await direct.request.get(origin + '/api/assistant/chat')).json();
  assert.deepEqual(cleared, { turns: [], retentionDays: 7 });
  console.log('PASS single message removal, clear chat, and retention preferences');
  assert.equal((await direct.request.post(origin + '/api/auth/sign-out', { headers: { Origin: origin } })).status(), 200);
  await direct.reload();
  await direct.getByRole('heading', { name: 'ورود با ایمیل و رمز', exact: true }).waitFor();
  await direct.getByLabel('ایمیل', { exact: true }).fill('student@example.test');
  await direct.getByLabel('رمز عبور', { exact: true }).fill('acceptance-fixture-only-123');
  await direct.getByRole('button', { name: 'ورود با ایمیل', exact: true }).click();
  await direct.getByRole('heading', { name: 'دستیار هوشمند', exact: true }).waitFor();
  const deletion = await direct.request.delete(origin + '/api/account', { data: { confirmText: 'حذف حساب' } });
  assert.equal(deletion.status(), 200);
  assert.equal((await direct.request.get(origin + '/api/assistant/chat')).status(), 401);
  await direct.reload();
  await direct.getByRole('heading', { name: 'ورود با ایمیل و رمز', exact: true }).waitFor();
  assert.equal((await readApi('/api/assistant/chat', 'student')).status, 200);
  console.log('PASS password account, reload session, legacy account separation and deletion');
  assert.deepEqual(errors, []);
  console.log('PASS two-account isolation and no uncaught page errors');
} finally {
  await browser?.close();
  await close();
}
