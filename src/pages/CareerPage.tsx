import React, { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatJalaliShort, toPersianDigits } from '../utils/jalali';
import { ErrorBanner, PageLoader } from '../components/SectionState';

interface CareerData {
  skills: Array<{
    id: number;
    name: string;
    category: string;
    selfAssessedLevel: number | null;
    targetLevel: number | null;
  }>;
  learningResources: Array<{
    id: number;
    title: string;
    track: string;
    resourceType: string;
    url: string | null;
    status: string;
  }>;
  jobApplications: Array<{
    id: number;
    company: string;
    role: string;
    status: string;
    salaryRangeToman: string | null;
    interviewDateGregorian: string | null;
  }>;
}

const JOB_STATUS_LABELS: Record<string, string> = {
  saved: 'ذخیره‌شده',
  applied: 'ارسال رزومه',
  interview: 'مصاحبه',
  offer: 'پیشنهاد همکاری',
  rejected: 'ردشده',
};

export const CareerPage: React.FC<{ refreshKey: number }> = ({
  refreshKey,
}) => {
  const [data, setData] = useState<CareerData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'roadmap' | 'skills' | 'jobs'>('roadmap');

  const [resTitle, setResTitle] = useState('');
  const [resTrack, setResTrack] = useState('nextjs');
  const [skillName, setSkillName] = useState('');
  const [company, setCompany] = useState('');
  const [role, setRole] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<CareerData>('/api/career');
      setData(res);
    } catch (err: unknown) {
      setError((err as Error).message || 'خطا در دریافت اطلاعات مسیر شغلی');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const setSkillLevel = async (id: number, val: string) => {
    await apiFetch(`/api/career/skills/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        selfAssessedLevel: val === '' ? null : Number(val),
      }),
    });
    load();
  };

  const addSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!skillName.trim()) return;
    await apiFetch('/api/career/skills', {
      method: 'POST',
      body: JSON.stringify({ name: skillName.trim(), category: 'frontend' }),
    });
    setSkillName('');
    load();
  };

  const addResource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resTitle.trim()) return;
    await apiFetch('/api/career/resources', {
      method: 'POST',
      body: JSON.stringify({ title: resTitle.trim(), track: resTrack }),
    });
    setResTitle('');
    load();
  };

  const cycleResourceStatus = async (id: number, current: string) => {
    const next =
      current === 'planned'
        ? 'in_progress'
        : current === 'in_progress'
          ? 'completed'
          : 'planned';
    await apiFetch(`/api/career/resources/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: next }),
    });
    load();
  };

  const addJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!company.trim() || !role.trim()) return;
    await apiFetch('/api/career/jobs', {
      method: 'POST',
      body: JSON.stringify({
        company: company.trim(),
        role: role.trim(),
      }),
    });
    setCompany('');
    setRole('');
    load();
  };

  const updateJobStatus = async (id: number, status: string) => {
    await apiFetch(`/api/career/jobs/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    load();
  };

  if (loading) return <PageLoader label="در حال بارگذاری مسیر شغلی..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;
  if (!data) return null;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[19px] font-extrabold text-[#0E1116]">کار و مسیر شغلی</h2>
        <p className="text-xs text-[#5B6475] mt-0.5">
          تبدیل شدن به Frontend Developer حرفه‌ای (React و Next.js)
        </p>
      </div>

      <div className="grid grid-cols-3 gap-1 tabs-track">
        {(
          [
            ['roadmap', 'مسیر یادگیری'],
            ['skills', 'مهارت‌ها'],
            ['jobs', 'فرصت‌های شغلی'],
          ] as const
        ).map(([k, l]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`min-h-[36px] text-[11px] font-semibold transition-all ${
              tab === k ? 'tab-pill-active' : 'tab-pill-idle'
            }`}
          >
            {l}
          </button>
        ))}
      </div>

      {tab === 'roadmap' && (
        <div className="space-y-3">
          <form onSubmit={addResource} className="card-surface rounded-[20px] p-3 flex gap-2">
            <input
              type="text"
              placeholder="موضوع یا دوره جدید React / Next.js"
              value={resTitle}
              onChange={(e) => setResTitle(e.target.value)}
              className="input-surface flex-1 min-h-[40px] rounded-xl px-3 text-xs"
            />
            <select
              value={resTrack}
              onChange={(e) => setResTrack(e.target.value)}
              aria-label="مسیر"
              className="input-surface min-h-[40px] rounded-xl px-2 text-xs"
            >
              <option value="react">React</option>
              <option value="nextjs">Next.js</option>
              <option value="frontend">Frontend</option>
            </select>
            <button
              type="submit"
              aria-label="افزودن منبع یادگیری"
              className="w-10 h-10 icon-well-dark flex items-center justify-center shrink-0"
            >
              <Plus className="w-4 h-4" />
            </button>
          </form>

          <div className="space-y-2">
            {data.learningResources.map((r) => (
              <div
                key={r.id}
                className="card-surface rounded-[20px] px-4 py-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-[#0E1116] truncate">{r.title}</p>
                  <p className="text-[11px] text-[#5B6475] mt-0.5">{r.track.toUpperCase()}</p>
                </div>
                <button
                  type="button"
                  onClick={() => cycleResourceStatus(r.id, r.status)}
                  className={`min-h-[34px] px-3 rounded-[12px] text-[11px] font-bold shrink-0 ${
                    r.status === 'completed'
                      ? 'bg-[#0E1116] text-[#22D3EE]'
                      : r.status === 'in_progress'
                        ? 'bg-[#ECFEFF] text-[#0891B2]'
                        : 'bg-[#F6F8FA] text-[#5B6475]'
                  }`}
                >
                  {r.status === 'completed'
                    ? 'تکمیل‌شده'
                    : r.status === 'in_progress'
                      ? 'در حال یادگیری'
                      : 'برنامه‌ریزی‌شده'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'skills' && (
        <div className="space-y-3">
          <form onSubmit={addSkill} className="flex gap-2">
            <input
              type="text"
              placeholder="مهارت جدید (مثلاً TypeScript)"
              value={skillName}
              onChange={(e) => setSkillName(e.target.value)}
              className="input-surface flex-1 min-h-[42px] rounded-2xl px-3.5 text-xs"
            />
            <button
              type="submit"
              className="min-h-[42px] px-4 rounded-[14px] btn-dark text-xs font-bold shrink-0"
            >
              افزودن
            </button>
          </form>

          <div className="space-y-2">
            {data.skills.map((s) => (
              <div
                key={s.id}
                className="card-surface rounded-[20px] px-4 py-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-[#0E1116] truncate">{s.name}</p>
                  <p className="text-[11px] text-[#5B6475]">
                    ارزیابی فعلی:{' '}
                    {s.selfAssessedLevel !== null
                      ? `${toPersianDigits(s.selfAssessedLevel)}٪`
                      : 'نامشخص'}
                  </p>
                </div>
                <input
                  type="number"
                  min="0"
                  max="100"
                  placeholder="۰-۱۰۰"
                  defaultValue={s.selfAssessedLevel ?? ''}
                  onBlur={(e) => setSkillLevel(s.id, e.target.value)}
                  className="input-surface w-16 min-h-[38px] rounded-xl px-2 text-xs text-center font-mono-nums shrink-0"
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'jobs' && (
        <div className="space-y-3">
          <form
            onSubmit={addJob}
            className="card-surface rounded-[20px] p-3.5 space-y-2"
          >
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="نام شرکت"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                className="input-surface w-full min-h-[40px] rounded-xl px-3 text-xs"
              />
              <input
                type="text"
                placeholder="عنوان شغلی"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="input-surface w-full min-h-[40px] rounded-xl px-3 text-xs"
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[40px] rounded-[14px] btn-dark text-xs font-bold"
            >
              ثبت فرصت شغلی
            </button>
          </form>

          {data.jobApplications.length === 0 ? (
            <div className="card-surface rounded-[20px] p-6 text-center text-xs text-[#5B6475]">
              هنوز موقعیت یا درخواست استخدامی ثبت نشده است.
            </div>
          ) : (
            <div className="space-y-2">
              {data.jobApplications.map((j) => (
                <div
                  key={j.id}
                  className="card-surface rounded-[20px] px-4 py-3.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-[#0E1116] truncate">
                      {j.role} — {j.company}
                    </p>
                    <p className="text-[11px] text-[#5B6475] truncate">
                      {j.salaryRangeToman || 'حقوق نامشخص'}
                      {j.interviewDateGregorian
                        ? ` · مصاحبه: ${formatJalaliShort(j.interviewDateGregorian)}`
                        : ''}
                    </p>
                  </div>
                  <select
                    value={j.status}
                    onChange={(e) => updateJobStatus(j.id, e.target.value)}
                    className="input-surface min-h-[36px] rounded-xl px-2 text-xs shrink-0"
                  >
                    {Object.entries(JOB_STATUS_LABELS).map(([k, l]) => (
                      <option key={k} value={k}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
