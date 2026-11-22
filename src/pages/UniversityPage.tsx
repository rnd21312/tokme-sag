import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, GraduationCap, Plus } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatJalaliShort, getTehranTodayGregorian, toPersianDigits } from '../utils/jalali';
import { CourseItem } from '../types/life';
import { ErrorBanner, PageLoader } from '../components/SectionState';

interface UniversityResponse {
  courses: CourseItem[];
  gpaSummary: {
    gpa: number | null;
    countedCredits: number;
    hasMissingData: boolean;
  };
}

export const UniversityPage: React.FC<{ refreshKey: number }> = ({
  refreshKey,
}) => {
  const [data, setData] = useState<UniversityResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [showAddCourse, setShowAddCourse] = useState(false);

  const [newCourseName, setNewCourseName] = useState('');
  const [newCredits, setNewCredits] = useState('');
  const [newProfessor, setNewProfessor] = useState('');

  const [gradeTitle, setGradeTitle] = useState('میانترم');
  const [gradeType, setGradeType] = useState('midterm');
  const [gradeScore, setGradeScore] = useState('');
  const [gradeWeight, setGradeWeight] = useState('35');

  const [assignTitle, setAssignTitle] = useState('');
  const [assignDue, setAssignDue] = useState('');

  const [examTitle, setExamTitle] = useState('امتحان پایانترم');
  const [examDate, setExamDate] = useState('');
  const [examTime, setExamTime] = useState('09:00');

  const [resTitle, setResTitle] = useState('');
  const [resContent, setResContent] = useState('');

  const [editCredits, setEditCredits] = useState('');
  const [editProfessor, setEditProfessor] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<UniversityResponse>('/api/university');
      setData(res);
      if (res.courses.length > 0 && expandedId === null) {
        const physics = res.courses.find((c) => c.name.includes('فیزیک ۱'));
        if (physics) setExpandedId(physics.id);
      }
    } catch (err: unknown) {
      setError((err as Error).message || 'خطا در دریافت اطلاعات دانشگاه');
    } finally {
      setLoading(false);
    }
  }, [expandedId]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const handleAddCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCourseName.trim()) return;
    await apiFetch('/api/university/courses', {
      method: 'POST',
      body: JSON.stringify({
        name: newCourseName.trim(),
        credits: newCredits ? Number(newCredits) : null,
        professor: newProfessor || null,
      }),
    });
    setNewCourseName('');
    setNewCredits('');
    setNewProfessor('');
    setShowAddCourse(false);
    load();
  };

  const handleSaveCourseMeta = async (courseId: number) => {
    await apiFetch(`/api/university/courses/${courseId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        credits: editCredits ? Number(editCredits) : null,
        professor: editProfessor || null,
      }),
    });
    load();
  };

  const recordAttendance = async (courseId: number, status: 'present' | 'absent') => {
    await apiFetch('/api/university/attendance', {
      method: 'POST',
      body: JSON.stringify({
        courseId,
        dateGregorian: getTehranTodayGregorian(),
        status,
      }),
    });
    load();
  };

  const recordGrade = async (courseId: number) => {
    if (!gradeTitle.trim() || !gradeScore) return;
    await apiFetch('/api/university/grades', {
      method: 'POST',
      body: JSON.stringify({
        courseId,
        title: gradeTitle.trim(),
        examType: gradeType,
        score: Number(gradeScore),
        weight: gradeWeight ? Number(gradeWeight) : null,
      }),
    });
    setGradeScore('');
    load();
  };

  const addAssignment = async (courseId: number) => {
    if (!assignTitle.trim()) return;
    await apiFetch('/api/university/assignments', {
      method: 'POST',
      body: JSON.stringify({
        courseId,
        title: assignTitle.trim(),
        dueDateGregorian: assignDue || null,
      }),
    });
    setAssignTitle('');
    load();
  };

  const toggleAssignment = async (id: number, currentStatus: string) => {
    await apiFetch(`/api/university/assignments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: currentStatus === 'done' ? 'pending' : 'done' }),
    });
    load();
  };

  const addExam = async (courseId: number) => {
    if (!examTitle.trim() || !examDate) return;
    await apiFetch('/api/university/exams', {
      method: 'POST',
      body: JSON.stringify({
        courseId,
        title: examTitle.trim(),
        examType: 'final',
        examDateGregorian: examDate,
        examTime,
      }),
    });
    setExamDate('');
    load();
  };

  const addResource = async (courseId: number) => {
    if (!resTitle.trim() || !resContent.trim()) return;
    await apiFetch('/api/university/resources', {
      method: 'POST',
      body: JSON.stringify({
        courseId,
        title: resTitle.trim(),
        resourceType: 'notes',
        contentOrUrl: resContent.trim(),
      }),
    });
    setResTitle('');
    setResContent('');
    load();
  };

  if (loading) return <PageLoader label="در حال بارگذاری دروس دانشگاه..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;
  if (!data) return null;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[19px] font-extrabold text-[#0E1116]">مدیریت دانشگاه</h2>
          <p className="text-xs text-[#5B6475] mt-0.5 truncate">
            مهندسی هوافضا · واحد علوم و تحقیقات · ترم سوم
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAddCourse(!showAddCourse)}
          aria-label="افزودن درس جدید"
          className="w-9 h-9 icon-well-dark flex items-center justify-center shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* GPA Dark Summary Card */}
      <div className="card-dark rounded-[24px] p-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-10 h-10 rounded-[14px] bg-[#0891B2] text-white flex items-center justify-center shrink-0">
            <GraduationCap className="w-5 h-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] text-white/70">معدل فعلی</p>
            <p className="text-lg font-extrabold text-white font-mono-nums">
              {data.gpaSummary.gpa !== null
                ? toPersianDigits(data.gpaSummary.gpa)
                : 'نامشخص'}
            </p>
          </div>
        </div>
        <span className="text-xs font-bold text-[#22D3EE] shrink-0">
          واحد: {toPersianDigits(data.gpaSummary.countedCredits)}
        </span>
      </div>

      {showAddCourse && (
        <form
          onSubmit={handleAddCourse}
          className="card-surface rounded-[22px] p-4 space-y-2.5"
        >
          <input
            type="text"
            placeholder="نام درس..."
            value={newCourseName}
            onChange={(e) => setNewCourseName(e.target.value)}
            className="input-surface w-full min-h-[42px] rounded-2xl px-3.5 text-sm"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              placeholder="تعداد واحد"
              value={newCredits}
              onChange={(e) => setNewCredits(e.target.value)}
              className="input-surface w-full min-h-[40px] rounded-xl px-3 text-xs font-mono-nums"
            />
            <input
              type="text"
              placeholder="نام استاد"
              value={newProfessor}
              onChange={(e) => setNewProfessor(e.target.value)}
              className="input-surface w-full min-h-[40px] rounded-xl px-3 text-xs"
            />
          </div>
          <button
            type="submit"
            className="w-full min-h-[42px] rounded-[16px] btn-dark text-xs font-bold"
          >
            ثبت درس
          </button>
        </form>
      )}

      {/* Course Accordion List */}
      <div className="space-y-2.5">
        {data.courses.map((c) => {
          const isOpen = expandedId === c.id;
          return (
            <div
              key={c.id}
              className="card-surface rounded-[22px] overflow-hidden"
            >
              <button
                type="button"
                onClick={() => {
                  setExpandedId(isOpen ? null : c.id);
                  setEditCredits(c.credits ? String(c.credits) : '');
                  setEditProfessor(c.professor || '');
                }}
                className="w-full p-4 flex items-center gap-3 text-right min-h-[60px]"
              >
                <span
                  className={`w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0 ${
                    c.isHighPriority
                      ? 'bg-[#0E1116] text-[#22D3EE]'
                      : 'bg-[#ECFEFF] text-[#0891B2]'
                  }`}
                >
                  {c.isHighPriority ? (
                    <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <GraduationCap className="w-4 h-4" aria-hidden="true" />
                  )}
                </span>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <span className="text-[15px] font-extrabold text-[#0E1116] truncate block">
                    {c.name}
                  </span>
                  <p className="text-[11px] text-[#5B6475] leading-5">
                    واحد {c.credits ? toPersianDigits(c.credits) : 'نامشخص'} · استاد{' '}
                    {c.professor || 'نامشخص'} · غیبت {toPersianDigits(c.absencesCount)}
                    {c.previousGrade !== null
                      ? ` · سابقه ${toPersianDigits(c.previousGrade)}`
                      : ''}
                  </p>
                </div>
                {isOpen ? (
                  <ChevronUp className="w-4 h-4 text-[#5B6475] shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[#5B6475] shrink-0" />
                )}
              </button>

              {isOpen && (
                <div className="px-4 pb-4 pt-3 border-t border-[#EDF1F5] space-y-4">
                  {c.notes && (
                    <p className="text-xs text-[#0E1116] bg-[#ECFEFF] rounded-2xl p-3 leading-5">
                      {c.notes}
                    </p>
                  )}

                  {/* Quick Attendance 1-Tap */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-extrabold text-[#0E1116]">حضور و غیاب امروز</span>
                      <span className="text-[#5B6475]">
                        حاضر {toPersianDigits(c.presentsCount)} · غایب{' '}
                        {toPersianDigits(c.absencesCount)}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => recordAttendance(c.id, 'present')}
                        className="min-h-[38px] rounded-[12px] bg-[#0E1116] text-white text-xs font-bold"
                      >
                        ثبت حضور امروز
                      </button>
                      <button
                        type="button"
                        onClick={() => recordAttendance(c.id, 'absent')}
                        className="min-h-[38px] rounded-[12px] bg-[#FEF2F2] text-[#DC2626] text-xs font-bold"
                      >
                        ثبت غیبت امروز
                      </button>
                    </div>
                  </div>

                  {/* Credits & Professor */}
                  <div className="space-y-2 border-t border-[#EDF1F5] pt-3">
                    <p className="text-xs font-extrabold text-[#0E1116]">مشخصات درس</p>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        placeholder="تعداد واحد"
                        value={editCredits}
                        onChange={(e) => setEditCredits(e.target.value)}
                        className="input-surface w-full min-h-[38px] rounded-xl px-3 text-xs font-mono-nums"
                      />
                      <input
                        type="text"
                        placeholder="نام استاد"
                        value={editProfessor}
                        onChange={(e) => setEditProfessor(e.target.value)}
                        className="input-surface w-full min-h-[38px] rounded-xl px-3 text-xs"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSaveCourseMeta(c.id)}
                      className="w-full min-h-[38px] px-4 rounded-[12px] bg-[#F6F8FA] text-xs font-bold text-[#0E1116]"
                    >
                      ذخیره واحد و استاد
                    </button>
                  </div>

                  {/* Grades */}
                  <div className="space-y-2 border-t border-[#EDF1F5] pt-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-extrabold text-[#0E1116]">نمرات و قبولی</span>
                      <span className="text-[#0891B2] font-bold">
                        میانگین:{' '}
                        {c.currentAverage !== null
                          ? toPersianDigits(c.currentAverage)
                          : 'نامشخص'}
                      </span>
                    </div>
                    <p className="text-xs text-[#5B6475] bg-[#F6F8FA] rounded-xl p-2.5 leading-5">
                      {c.passCalculation.reason}
                    </p>
                    {c.grades.length > 0 && (
                      <ul className="space-y-1 text-xs text-[#0E1116]">
                        {c.grades.map((g) => (
                          <li key={g.id} className="flex justify-between">
                            <span>{g.title}</span>
                            <span className="font-mono-nums font-bold">
                              {g.score !== null ? toPersianDigits(g.score) : 'نامشخص'} از{' '}
                              {toPersianDigits(g.maxScore)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="grid grid-cols-3 gap-1.5">
                      <select
                        value={gradeType}
                        onChange={(e) => {
                          setGradeType(e.target.value);
                          setGradeTitle(
                            e.target.value === 'midterm'
                              ? 'میانترم'
                              : e.target.value === 'final'
                                ? 'پایانترم'
                                : 'تکلیف'
                          );
                        }}
                        className="input-surface w-full min-h-[38px] rounded-xl px-2 text-xs"
                      >
                        <option value="midterm">میانترم</option>
                        <option value="final">پایانترم</option>
                        <option value="assignment">تکلیف</option>
                      </select>
                      <input
                        type="number"
                        step="0.25"
                        placeholder="نمره (۰-۲۰)"
                        value={gradeScore}
                        onChange={(e) => setGradeScore(e.target.value)}
                        className="input-surface w-full min-h-[38px] rounded-xl px-2 text-xs font-mono-nums"
                      />
                      <button
                        type="button"
                        onClick={() => recordGrade(c.id)}
                        className="min-h-[38px] rounded-[12px] btn-dark text-xs font-bold"
                      >
                        ثبت نمره
                      </button>
                    </div>
                  </div>

                  {/* Assignments */}
                  <div className="space-y-2 border-t border-[#EDF1F5] pt-3">
                    <p className="text-xs font-extrabold text-[#0E1116]">تکالیف</p>
                    {c.assignments.map((a) => (
                      <label
                        key={a.id}
                        className="flex items-center justify-between text-xs text-[#0E1116] py-1 gap-2"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={a.status === 'done'}
                            onChange={() => toggleAssignment(a.id, a.status)}
                            className="w-4 h-4 accent-[#0891B2] shrink-0"
                          />
                          <span
                            className={`truncate ${
                              a.status === 'done' ? 'line-through text-[#8C96A6]' : ''
                            }`}
                          >
                            {a.title}
                          </span>
                        </span>
                        <span className="text-[#5B6475] shrink-0">
                          {formatJalaliShort(a.dueDateGregorian)}
                        </span>
                      </label>
                    ))}
                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder="تکلیف جدید..."
                        value={assignTitle}
                        onChange={(e) => setAssignTitle(e.target.value)}
                        className="input-surface flex-1 min-h-[38px] rounded-xl px-3 text-xs"
                      />
                      <input
                        type="date"
                        value={assignDue}
                        onChange={(e) => setAssignDue(e.target.value)}
                        className="input-surface w-28 min-h-[38px] rounded-xl px-2 text-xs font-mono-nums"
                      />
                      <button
                        type="button"
                        onClick={() => addAssignment(c.id)}
                        className="min-h-[38px] px-3 rounded-[12px] bg-[#0E1116] text-white text-xs font-bold shrink-0"
                      >
                        افزودن
                      </button>
                    </div>
                  </div>

                  {/* Exams */}
                  <div className="space-y-2 border-t border-[#EDF1F5] pt-3">
                    <p className="text-xs font-extrabold text-[#0E1116]">تاریخ امتحانات</p>
                    {c.exams.length === 0 ? (
                      <p className="text-xs text-[#5B6475]">امتحانی ثبت نشده است.</p>
                    ) : (
                      c.exams.map((ex) => (
                        <p key={ex.id} className="text-xs text-[#0E1116]">
                          {ex.title} · {formatJalaliShort(ex.examDateGregorian)}{' '}
                          {ex.examTime ? `ساعت ${toPersianDigits(ex.examTime)}` : ''}
                        </p>
                      ))
                    )}
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={examTitle}
                        onChange={(e) => setExamTitle(e.target.value)}
                        placeholder="عنوان امتحان"
                        className="input-surface flex-1 min-h-[38px] rounded-xl px-3 text-xs"
                      />
                      <input
                        type="date"
                        value={examDate}
                        onChange={(e) => setExamDate(e.target.value)}
                        className="input-surface w-28 min-h-[38px] rounded-xl px-2 text-xs font-mono-nums"
                      />
                      <button
                        type="button"
                        onClick={() => addExam(c.id)}
                        className="min-h-[38px] px-3 rounded-[12px] bg-[#0E1116] text-white text-xs font-bold shrink-0"
                      >
                        ثبت
                      </button>
                    </div>
                  </div>

                  {/* Notes & Resources */}
                  <div className="space-y-2 border-t border-[#EDF1F5] pt-3">
                    <p className="text-xs font-extrabold text-[#0E1116]">جزوه و منابع درسی</p>
                    {c.resources.map((r) => (
                      <div key={r.id} className="text-xs bg-[#F6F8FA] rounded-xl p-2.5">
                        <p className="font-bold text-[#0E1116]">{r.title}</p>
                        <p className="text-[#5B6475] mt-0.5 break-all">{r.contentOrUrl}</p>
                      </div>
                    ))}
                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder="عنوان منبع"
                        value={resTitle}
                        onChange={(e) => setResTitle(e.target.value)}
                        className="input-surface flex-1 min-h-[38px] rounded-xl px-2.5 text-xs"
                      />
                      <input
                        type="text"
                        placeholder="لینک یا خلاصه"
                        value={resContent}
                        onChange={(e) => setResContent(e.target.value)}
                        className="input-surface flex-1 min-h-[38px] rounded-xl px-2.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => addResource(c.id)}
                        className="min-h-[38px] px-3 rounded-[12px] bg-[#0E1116] text-white text-xs font-bold shrink-0"
                      >
                        افزودن
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
