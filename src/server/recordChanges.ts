import { getTableName, sql, type SQL } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT, PgTable } from 'drizzle-orm/pg-core';
import { db } from '../db/index.ts';
import * as tables from '../db/schema.ts';
import { recordKinds, type RecordKind } from '../types/recordChanges.ts';
import { formatJalaliShort, formatToman, PERSIAN_WEEKDAYS } from '../utils/jalali.ts';
import type { ProposedAssistantAction } from '../utils/lifeLogic.ts';
import { positiveToman, validGregorianDate, workspaceDefinition, workspaceId, workspaceValues } from '../utils/workspaceValidation.ts';
import { isReminderTime } from './habitReminders.ts';

type Database = Pick<PgDatabase<PgQueryResultHKT, typeof tables>, 'execute'>;
async function queryRows<T extends Record<string, unknown>>(database: Database, statement: SQL) {
  return (await database.execute<T>(statement) as { rows: T[] }).rows;
}
type Value = string | number | boolean | null;
type Validator = (value: unknown) => boolean;
type Field = { label: string; validate: Validator };
type RecordRow = { id: number; revision: string; data: Record<string, unknown>; label: string };
type Descriptor = { table: PgTable; label: string; title: string[]; fields: Record<string, Field> };
const text = (max = 180) => (value: unknown) => typeof value === 'string' && !!value.trim() && value.length <= max;
const integer = (min: number, max: number) => (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
const oneOf = (...values: string[]) => (value: unknown) => typeof value === 'string' && values.includes(value);
const field = (label: string, validate: Validator = text(), nullable = false): Field =>
  ({ label, validate: (value) => (nullable && value === null) || validate(value) });
const note = (label: string) => field(label, text(4000), true);
const date = (label: string, nullable = false) => field(label, validGregorianDate, nullable);
const time = (label: string, nullable = false) => field(label, isReminderTime, nullable);
const jalaliMonth = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
const priority = oneOf('urgent', 'high', 'medium', 'low');
const category = oneOf('personal', 'work', 'project', 'university', 'health', 'finance');
const transactionLabels: Record<string, string> = {
  income: 'درآمد', expense: 'هزینه', debt: 'بدهی', receivable: 'طلب', saving: 'پس‌انداز', investment: 'سرمایه‌گذاری',
};
const descriptors: Record<RecordKind, Descriptor> = {
  task: { table: tables.tasks, label: 'وظیفه', title: ['title'], fields: {
    title: field('عنوان'), description: note('توضیح'), dueDateGregorian: date('تاریخ', true),
    scheduledTime: time('ساعت', true), priority: field('اولویت', priority), category: field('دسته', category),
    estimatedMinutes: field('مدت به دقیقه', integer(1, 1440), true),
  } },
  event: { table: tables.calendarEvents, label: 'رویداد تقویم', title: ['title'], fields: {
    title: field('عنوان'), description: note('توضیح'), dateGregorian: date('تاریخ'),
    startTime: time('شروع'), endTime: time('پایان', true), eventType: field('نوع', oneOf('class','task','meeting','deadline','exam','personal')),
  } },
  schedule: { table: tables.classSchedules, label: 'بلوک هفتگی', title: ['title'], fields: {
    title: field('عنوان'), dayOfWeek: field('روز هفته', integer(0, 6)), startTime: time('شروع'), endTime: time('پایان', true),
    location: note('مکان'), note: note('یادداشت'), category: field('دسته', oneOf('university','work','personal','free')),
  } },
  habit: { table: tables.habits, label: 'عادت', title: ['title'], fields: {
    title: field('عنوان'), category: field('دسته', category), targetPerWeek: field('تعداد هفتگی', integer(1, 7)),
    reminderTime: time('یادآوری', true), isPaused: field('توقف', (value) => typeof value === 'boolean'),
  } },
  goal: { table: tables.goals, label: 'هدف', title: ['title'], fields: {
    title: field('عنوان'), description: note('توضیح'), deadlineGregorian: date('مهلت', true),
    category: field('دسته', oneOf('academic','career','personal','financial','long_term')),
    importance: field('اهمیت', oneOf('critical','high','medium','low')), timeframe: field('افق', oneOf('short','medium','long')),
    status: field('وضعیت', oneOf('active','paused','completed')),
  } },
  project: { table: tables.projects, label: 'پروژه', title: ['name'], fields: {
    name: field('نام'), description: note('توضیح'), objective: note('هدف پروژه'), notes: note('یادداشت'),
    status: field('وضعیت', oneOf('needs_review','idea','planning','active','testing','paused','completed')),
    priority: field('اولویت', priority), deadlineGregorian: date('مهلت', true),
  } },
  transaction: { table: tables.transactions, label: 'تراکنش', title: ['description','category'], fields: {
    description: note('شرح'), category: field('دسته'), amountToman: field('مبلغ', positiveToman),
    isUnnecessary: field('قابل‌کاهش', (value) => typeof value === 'boolean'),
    dateGregorian: date('تاریخ'), txType: field('نوع', oneOf(...Object.keys(transactionLabels))),
  } },
  budget: { table: tables.budgets, label: 'بودجه', title: ['category'], fields: {
    category: field('دسته'), limitToman: field('سقف بودجه', positiveToman),
    monthJalali: field('ماه شمسی', jalaliMonth),
  } },
  note: { table: tables.journalEntries, label: 'یادداشت', title: ['title','content'], fields: {
    title: field('عنوان', text(), true), content: field('متن', text(4000)), dateGregorian: date('تاریخ'),
    category: field('دسته', oneOf('daily','feelings','event','problem','success','free')),
  } },
  course: { table: tables.courses, label: 'درس', title: ['name'], fields: {
    name: field('نام'), professor: field('استاد', text(), true), credits: field('تعداد واحد', integer(0, 30), true),
    status: field('وضعیت', oneOf('active','retake_priority','passed','failed')), notes: note('یادداشت'),
  } },
  job: { table: tables.jobApplications, label: 'فرصت شغلی', title: ['role','company'], fields: {
    role: field('عنوان شغل'), company: field('شرکت'), notes: note('یادداشت'), interviewDateGregorian: date('تاریخ مصاحبه', true),
    status: field('وضعیت', oneOf('saved','applied','interview','offer','rejected')),
  } },
  memory: { table: tables.assistantMemories, label: 'حافظهٔ ایجنت', title: ['topic','content'], fields: {
    topic: field('موضوع', text(80)), content: field('محتوا', text(500)),
  } },
  workspace: { table: tables.customPages, label: 'صفحهٔ سفارشی', title: [], fields: {
    title: field('عنوان', text(80)), description: field('توضیح', text(240), true),
    formTitle: field('عنوان فرم', text(80), true), submitLabel: field('متن دکمه', text(80), true),
  } },
  workspace_row: { table: tables.customRecords, label: 'ردیف صفحه', title: [], fields: {} },
};

const column = (key: string) => key.replace(/[A-Z]/g, (letter) => '_' + letter.toLowerCase());
const r = (key: string) => sql`r.${sql.identifier(column(key))}`;
const normalized = (value: string) => value.normalize('NFKC').toLowerCase()
  .replace(/[يى]/gu, 'ی').replace(/ك/gu, 'ک').replace(/[\s\u200c]+/gu, ' ').trim()
  .replace(/[۰-۹٠-٩]/gu, (digit) => String(digit.charCodeAt(0) & 15));
const named = (value: SQL) => sql`trim(regexp_replace(translate(lower(coalesce(${value}, '')),
  'يىك۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩' || chr(8204), 'ییک01234567890123456789 '), '[[:space:]]+', ' ', 'g'))`;
const kindOf = (value: unknown) => recordKinds.find((kind) => kind === value);
const labelFor = (kind: RecordKind, data: Record<string, unknown>, id: number) => {
  if (kind === 'transaction') return [transactionLabels[String(data.tx_type)], data.description || data.category,
    positiveToman(data.amount_toman) ? formatToman(data.amount_toman) : '', data.date_gregorian].filter(Boolean).join(' · ');
  if (kind === 'workspace') return String((data.definition as { title?: string })?.title ?? id);
  if (kind === 'workspace_row') return Object.values((data.values as Record<string, Value>) ?? {}).slice(0, 3).join(' · ') || String(id);
  if (kind === 'schedule') return [data.title, PERSIAN_WEEKDAYS[Number(data.day_of_week)], data.start_time].filter(Boolean).join(' · ');
  if (kind === 'event') return [data.title, data.date_gregorian, data.start_time].filter(Boolean).join(' · ');
  if (kind === 'budget') return [data.category, data.month_jalali].filter(Boolean).join(' · ');
  const descriptor = descriptors[kind];
  return String(descriptor.title.map((key) => data[column(key)]).filter(Boolean).join(' · ') || id).slice(0, 140);
};

function ownerFilter(kind: RecordKind, userId: number, pageId?: number) {
  if (kind === 'workspace_row') return sql`r.page_id = ${pageId ?? -1}
    and exists (select 1 from custom_pages p where p.id = r.page_id and p.user_id = ${userId})`;
  return sql`r.user_id = ${userId}`;
}

async function findRecords(database: Database, userId: number, kind: RecordKind,
  selector: { id?: number; name?: string; pageId?: number; date?: string; day?: number; month?: string }, lock = false) {
  const title = kind === 'workspace' ? [sql`r.definition->>'title'`] : kind === 'workspace_row'
    ? [sql`(select string_agg(value, ' ') from jsonb_each_text(r.values))`] : descriptors[kind].title.map(r);
  const name = selector.name ? normalized(selector.name) : '';
  const exact = title.map((value) => sql`${named(value)} = ${name}`);
  const partial = title.map((value) => sql`strpos(${named(value)}, ${name}) > 0`);
  if (!selector.id && !name) return [];
  const match = selector.id ? sql`r.id = ${selector.id}` : sql`(${sql.join(partial, sql` or `)})`;
  const dateFilter = selector.date && ['event','note','transaction'].includes(kind)
    ? sql` and r.date_gregorian = ${selector.date}` : sql.empty();
  const dayFilter = selector.day !== undefined && kind === 'schedule' ? sql` and r.day_of_week = ${selector.day}` : sql.empty();
  const monthFilter = selector.month && kind === 'budget' ? sql` and r.month_jalali = ${selector.month}` : sql.empty();
  const ranking = !selector.id && exact.length ? sql`(${sql.join(exact, sql` or `)})` : sql`false`;
  const result = await queryRows<{ id: number; revision: string; data: Record<string, unknown>; is_exact: boolean }>(database, sql`
    select r.id, md5(to_jsonb(r)::text) as revision, to_jsonb(r) as data, ${ranking} as is_exact
    from ${sql.identifier(getTableName(descriptors[kind].table))} r
    where ${ownerFilter(kind, userId, selector.pageId)} and ${match}${dateFilter}${dayFilter}${monthFilter}
    order by is_exact desc, r.id desc limit 6 ${lock ? sql`for update of r` : sql.empty()}`);
  const rows = result[0]?.is_exact ? result.filter(({ is_exact }) => is_exact) : result;
  return rows.map(({ id, revision, data }): RecordRow => ({ id, revision, data, label: labelFor(kind, data, id) }));
}

function readChanges(raw: unknown): Record<string, Value> | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 8) return null;
  const values = new Map<string, Value>();
  for (const item of raw) {
    if (!item || typeof item !== 'object' || typeof item.field !== 'string' ||
      !/^[\p{L}][\p{L}\p{N}_\s\u200c]{0,79}$/u.test(item.field) || values.has(item.field)) return null;
    const value = item.clear === true ? null : item.numberValue ?? item.boolValue ?? item.textValue;
    if (value !== null && !['number','boolean','string'].includes(typeof value)) return null;
    values.set(item.field, typeof value === 'string' ? value.trim() : value);
  }
  return Object.fromEntries(values);
}

function validateChanges(kind: RecordKind, changes: Record<string, unknown>, row: RecordRow) {
  const descriptor = descriptors[kind];
  if (!Object.keys(changes).length || Object.keys(changes).length > 8 ||
    !Object.entries(changes).every(([name, value]) => Object.hasOwn(descriptor.fields, name) && descriptor.fields[name].validate(value))) return false;
  const start = changes.startTime ?? row.data.start_time;
  const end = Object.hasOwn(changes, 'endTime') ? changes.endTime : row.data.end_time;
  if ((kind === 'event' || kind === 'schedule') && typeof start === 'string' && typeof end === 'string' && end <= start) return false;
  if (kind === 'habit' && typeof changes.reminderTime === 'string' && row.data.frequency !== 'daily') return false;
  if (kind === 'memory' && Object.values(changes).some((value) =>
    typeof value === 'string' && /رمز|گذرواژه|کلید api|شماره کارت|کد ملی|کد تأیید/iu.test(value))) return false;
  return true;
}

function showValue(value: unknown, key: string) {
  if (value == null) return 'خالی';
  if (key === 'dayOfWeek' && typeof value === 'number') return PERSIAN_WEEKDAYS[value];
  if ((key === 'amountToman' || key === 'limitToman') && positiveToman(value)) return formatToman(value);
  if (typeof value === 'string' && validGregorianDate(value)) return formatJalaliShort(value);
  if (typeof value === 'boolean') return value ? 'بله' : 'خیر';
  return String(value).slice(0, 100);
}

type Outcome = { action: ProposedAssistantAction | null; clarification?: string };
export async function prepareRecordChange(userId: number, raw: Record<string, unknown>, message: string,
  activePage?: string, database: Database = db): Promise<Outcome> {
  const kind = kindOf(raw.recordKind);
  const type = raw.actionType;
  if ((type !== 'edit_record' && type !== 'delete_record') || !kind || raw.hasProposedAction !== true) return { action: null };
  const prompt = normalized(message);
  if (type === 'delete_record' && !/حذف|پاک|بردار|برداشتن|delete|remove/u.test(prompt)) return { action: null };
  const name = typeof raw.recordName === 'string' ? raw.recordName.trim().slice(0, 180) : '';
  const requestedIds = [...new Set([...prompt.matchAll(/(?:شناسه|ردیف|شماره|#)[ٔ\s]*(\d+)(?!\d)/gu)]
    .map((match) => workspaceId(Number(match[1]))).filter((id): id is number => id !== null))];
  const id = workspaceId(raw.recordId);
  const explicitId = id && requestedIds.includes(id) ? id : requestedIds.length === 1 ? requestedIds[0] : undefined;
  if (type === 'delete_record' && !explicitId && name && !prompt.includes(normalized(name))) {
    return { action: null, clarification: 'اسم دقیق یا شمارهٔ موردی را که می‌خواهی حذف شود بگو.' };
  }
  const recordDate = validGregorianDate(raw.recordDate) ? raw.recordDate : undefined;
  const recordDay = typeof raw.recordDay === 'number' && integer(0, 6)(raw.recordDay) ? raw.recordDay : undefined;
  const recordMonth = jalaliMonth(raw.recordMonth) ? raw.recordMonth : undefined;
  const activeWorkspaceId = workspaceId(Number(activePage?.match(/^workspace-(\d+)$/u)?.[1]));
  let page: RecordRow | undefined;
  if (kind === 'workspace_row') {
    const pageName = typeof raw.recordPage === 'string' ? raw.recordPage.trim().slice(0, 180) : '';
    const pages = await findRecords(database, userId, 'workspace', pageName ? { name: pageName } : { id: activeWorkspaceId ?? undefined });
    if (pages.length !== 1) return { action: null, clarification: 'اسم دقیق صفحه‌ای که ردیف در آن است را بگو.' };
    page = pages[0];
  }
  const targetId = explicitId ?? (kind === 'workspace' && !name && /این صفحه|صفحه فعلی/u.test(prompt) ? activeWorkspaceId ?? undefined : undefined);
  const rows = await findRecords(database, userId, kind, { id: targetId, name, pageId: page?.id,
    date: recordDate, day: recordDay, month: recordMonth });
  if (!rows.length) return { action: null, clarification: `برای ${descriptors[kind].label}، اسم دقیق یا شمارهٔ ردیف را بگو تا پیدایش کنم.` };
  if (rows.length > 1) return { action: null, clarification: `چند مورد مطابق پیدا شد. شمارهٔ مورد را بگو:\n${rows.slice(0, 5).map(({ id, label }) => `• شمارهٔ ${id}: ${label}`).join('\n')}` };
  const row = rows[0];
  let changes = type === 'edit_record' ? readChanges(raw.recordChanges) : null;
  let dependentRows: number | undefined;
  let detail = `${descriptors[kind].label} «${row.label}» (شمارهٔ ${row.id})`;
  if (kind === 'workspace' && type === 'delete_record') {
    dependentRows = (await queryRows<{ count: number }>(database, sql`select count(*)::int as count from custom_records where page_id = ${row.id}`))[0].count;
    if (dependentRows) detail += ` و ${dependentRows} ردیف وابسته`;
  }
  if (type === 'edit_record') {
    const definition = kind === 'workspace_row' ? workspaceDefinition(page?.data.definition) : null;
    if (definition && changes) {
      const mapped = new Map<string, Value>();
      for (const [name, value] of Object.entries(changes)) {
        const matches = definition.fields.filter(({ key, label }) => key === name || normalized(label) === normalized(name));
        if (matches.length !== 1 || mapped.has(matches[0].key)) { changes = null; break; }
        mapped.set(matches[0].key, value);
      }
      if (changes) changes = Object.fromEntries(mapped);
    }
    if (!changes || (kind === 'workspace_row'
      ? !prepareWorkspaceValues(page!, row, changes) : !validateChanges(kind, changes, row))) {
      return { action: null, clarification: 'کدام فیلد را به چه مقداری تغییر بدهم؟' };
    }
    const fields = Object.entries(changes).map(([key, value]) => {
      const label = definition?.fields.find((item) => item.key === key)?.label ?? descriptors[kind].fields[key]?.label ?? key;
      const before = kind === 'workspace_row' ? (row.data.values as Record<string, Value>)[key] :
        kind === 'workspace' ? (row.data.definition as Record<string, Value>)[key] : row.data[column(key)];
      return `${label}: ${showValue(before, key)} ← ${showValue(value, key)}`;
    });
    detail += '\n' + fields.join('\n');
  }
  if (await hasProtectedPayments(database, kind, row.id, type, changes)) {
    return { action: null, clarification: 'برای این طلب پرداخت ثبت شده است. می‌توانم فیلدهای غیرمالی را ویرایش کنم؛ سابقهٔ پرداخت و مبلغ اصلی باید حفظ شوند.' };
  }
  return { action: { type, summary: detail, payload: { kind, id: row.id, revision: row.revision,
    ...(page ? { pageId: page.id, pageRevision: page.revision } : {}), ...(changes ? { changes } : {}), dependentRows } } };
}

function prepareWorkspaceValues(page: RecordRow, row: RecordRow, changes: Record<string, unknown>) {
  const definition = workspaceDefinition(page.data.definition);
  if (!definition || !Object.keys(changes).every((key) => definition.fields.some((field) => field.key === key))) return null;
  return workspaceValues(definition, { ...(row.data.values as Record<string, unknown>), ...changes });
}

async function hasProtectedPayments(database: Database, kind: RecordKind, id: number, type: string, changes: Record<string, unknown> | null) {
  if (!(kind === 'workspace' && type === 'delete_record') &&
    !(kind === 'workspace_row' && (type === 'delete_record' || changes && Object.hasOwn(changes, 'amount')))) return false;
  const scope = kind === 'workspace'
    ? sql`record_id in (select id from custom_records where page_id = ${id})` : sql`record_id = ${id}`;
  const [result] = await queryRows<{ found: boolean }>(database, sql`select exists(select 1 from receivable_payments where ${scope}) as found`);
  return result.found;
}

export async function applyRecordChange(tx: Database, userId: number, action: ProposedAssistantAction) {
  const kind = kindOf(action.payload.kind);
  const id = workspaceId(action.payload.id);
  if (!kind || !id || (action.type !== 'edit_record' && action.type !== 'delete_record')) return false;
  const pageId = workspaceId(action.payload.pageId);
  const [page] = pageId && kind === 'workspace_row' ? await findRecords(tx, userId, 'workspace', { id: pageId }, true) : [];
  if (kind === 'workspace_row' && (!page || page.revision !== action.payload.pageRevision)) return false;
  const [row] = await findRecords(tx, userId, kind, { id, pageId: pageId ?? undefined }, true);
  if (!row || row.revision !== action.payload.revision) return false;
  const table = sql.identifier(getTableName(descriptors[kind].table));
  const scope = sql`r.id = ${id} and ${ownerFilter(kind, userId, pageId ?? undefined)}`;
  const changes = action.payload.changes && typeof action.payload.changes === 'object' && !Array.isArray(action.payload.changes)
    ? action.payload.changes as Record<string, unknown> : null;
  if (kind === 'workspace' && action.type === 'delete_record') {
    const children = await queryRows<{ id: number }>(tx, sql`select id from custom_records where page_id = ${id} for update`);
    if (children.length !== action.payload.dependentRows) return false;
  }
  if (await hasProtectedPayments(tx, kind, id, action.type, changes)) return false;
  if (action.type === 'delete_record') {
    await tx.execute(sql`delete from ${table} r where ${scope}`);
    return kind === 'workspace_row' ? { workspacePageId: pageId! } : true;
  }
  if (!changes) return false;
  if (kind === 'workspace_row') {
    const next = prepareWorkspaceValues(page!, row, changes);
    if (!next) return false;
    await tx.execute(sql`update ${table} r set "values" = ${JSON.stringify(next)}::jsonb where ${scope}`);
    return { workspacePageId: pageId! };
  }
  if (!validateChanges(kind, changes, row)) return false;
  if (kind === 'workspace') {
    const next = workspaceDefinition({ ...(row.data.definition as Record<string, unknown>), ...changes });
    if (!next) return false;
    await tx.execute(sql`update ${table} r set definition = ${JSON.stringify(next)}::jsonb, version = r.version + 1 where ${scope}`);
    return { workspacePageId: id };
  }
  const updates = Object.entries(changes).map(([name, value]) => sql`${sql.identifier(column(name))} = ${value}`);
  if (kind === 'memory') updates.push(sql`updated_at = now()`);
  await tx.execute(sql`update ${table} r set ${sql.join(updates, sql`, `)} where ${scope}`);
  if (kind === 'task') await syncTaskReminders(tx, userId, id, row, changes);
  if (kind === 'habit' && Object.hasOwn(changes, 'reminderTime')) {
    if (changes.reminderTime === null) {
      await tx.execute(sql`delete from habit_reminder_plans where habit_id = ${id}`);
    } else {
      await tx.execute(sql`insert into habit_reminder_plans (habit_id, "trigger") values (${id}, 'fixed')
        on conflict (habit_id) do update set "trigger" = 'fixed'`);
    }
  }
  return true;
}

async function syncTaskReminders(tx: Database, userId: number, id: number, row: RecordRow, changes: Record<string, unknown>) {
  if (!Object.hasOwn(changes, 'scheduledTime') && !Object.hasOwn(changes, 'dueDateGregorian')) return;
  const date = Object.hasOwn(changes, 'dueDateGregorian') ? changes.dueDateGregorian : row.data.due_date_gregorian;
  const time = Object.hasOwn(changes, 'scheduledTime') ? changes.scheduledTime : row.data.scheduled_time;
  const start = validGregorianDate(date) && isReminderTime(time) ? new Date(`${date}T${time}:00+03:30`) : null;
  await tx.execute(sql`update task_reminders set sent_count = 0,
    is_active = is_active and coalesce(${start}::timestamp > now(), false),
    next_trigger_at = case when is_active and ${start}::timestamp > now()
      then greatest(now(), ${start}::timestamp - minutes_before * interval '1 minute') else null end
    where user_id = ${userId} and task_id = ${id}`);
}
