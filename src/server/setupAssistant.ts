import type { ProposedAssistantAction } from '../utils/lifeLogic.ts';
import { preparePersonalEntry } from './personalActions.ts';
import { getCurrentJalaliMonthKey } from '../utils/jalali.ts';

export function extractKnownSetup(message: string, today: string): ProposedAssistantAction[] {
  if (!/مقداردهی اولیه|راه‌اندازی اولیه|راه اندازی اولیه|نسخه اولیه قابل استفاده/u.test(message)) return [];
  const lines = new Map<string, string>();
  for (const line of message.split('\n')) {
    const match = line.trim().match(/^\\?[-*]?\s*([^:：]{1,45})[:：]\s*(.+)$/u);
    if (match) lines.set(match[1].trim(), match[2].trim().replace(/\\$/u, ''));
  }
  const after = (prefix: RegExp) => [...lines].find(([label]) => prefix.test(label))?.[1];
  const split = (value: string | undefined) => value?.replace(/\s+و\s+/gu, '، ').split(/[,،]/u)
    .map((entry) => entry.trim().replace(/[.。]$/u, '')).filter(Boolean) ?? [];

  const profile: Record<string, unknown> = {
    city: after(/^(?:محل زندگی|شهر)$/u),
    targetCareerPath: after(/^اهداف شغلی$/u),
    longTermVision: after(/^اهداف مالی$/u),
    experienceTags: split(after(/^برنامه‌نویس وب با تجربه$/u) ?? message.match(/برنامه‌نویس وب با تجربه\s+([^\n]+)/u)?.[1].replace(/\\$/u, '')),
  };
  const education = after(/^دانشجو$/u)?.split(/[,،]/u).map((part) => part.trim()) ?? [];
  for (const item of education) {
    if (/^دانشگاه/u.test(item)) profile.university = item;
    else if (/^ترم\s/u.test(item)) profile.currentTerm = item;
    else if (!profile.major) profile.major = item;
  }
  if (profile.experienceTags instanceof Array && profile.experienceTags.length) profile.jobTitle = 'برنامه‌نویس وب';
  const actions = [
    preparePersonalEntry({ hasProposedAction: true, actionType: 'update_profile', profile }, today),
    preparePersonalEntry({ hasProposedAction: true, actionType: 'create_courses',
      courseNames: split(after(/^درس(?:‌های| های|های)? (?:این )?ترم$/u)).filter((name) => !/^دروس عمومی$/u.test(name)) }, today),
  ].filter((item): item is ProposedAssistantAction => item !== null);
  if (/هیچ تراکنشی|بدون (?:ثبت )?تراکنش/u.test(message) && /بخش مالی|مدیریت مالی/u.test(message)) {
    const zero = /(?:درآمد و هزینه|هزینه و درآمد) صفر/u.test(message);
    actions.push({ type: 'customize_home', summary: 'فعال‌کردن بخش مالی بدون ایجاد تراکنش', payload: {
      sections: ['finance'], financeBaselineMonth: zero ? getCurrentJalaliMonthKey(today) : undefined,
    } });
  }
  return actions;
}
