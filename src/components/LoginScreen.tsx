import { Globe, Lock, ShieldCheck, UserCheck, UserPlus } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { apiFetch, setSessionCredentials } from '../api';
import type { AcademicProgram, AcademicYear, AuthUser, College, Language, StudentProfile } from '../types';
import { PortalEmblem } from './PortalEmblem';

interface LoginScreenProps {
  lang: Language;
  onToggleLang: () => void;
  onLoginSuccess: (user: AuthUser, profile: StudentProfile | null) => void;
}

const DEMO_ACCOUNTS = [
  { username: 'student1', roleAr: 'طالب (الهندسة — طلب قيد المراجعة)', roleEn: 'Student (Engineering — Under Review)' },
  { username: 'student2', roleAr: 'طالبة (الطب — تخفيض معتمد)', roleEn: 'Student (Medicine — Approved Discount)' },
  { username: 'student3', roleAr: 'طالب (مسائي — مسودة طلب)', roleEn: 'Student (Evening — Saved Draft)' },
  { username: 'registration1', roleAr: 'موظف التسجيل وشؤون الطلبة', roleEn: 'Registration Officer' },
  { username: 'finance1', roleAr: 'موظف الحسابات والمالية', roleEn: 'Finance Officer' },
  { username: 'manager1', roleAr: 'مدير القسم / العمادة (مصادقة)', roleEn: 'Department Manager' },
  { username: 'support1', roleAr: 'موظف الدعم والاستجابة', roleEn: 'Support Agent' },
  { username: 'admin', roleAr: 'مدير النظام والسياسات', roleEn: 'System Administrator' },
];

export function LoginScreen({ lang, onToggleLang, onLoginSuccess }: LoginScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('student1');
  const [password, setPassword] = useState('Warith@2026');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Academic Metadata for Student Self-Registration
  const [colleges, setColleges] = useState<College[]>([]);
  const [programs, setPrograms] = useState<AcademicProgram[]>([]);
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [reg, setReg] = useState({
    full_name_ar: '',
    full_name_en: '',
    university_student_id: '',
    national_id: '',
    phone: '',
    email: '',
    college_id: 0,
    program_id: 0,
    study_type: 'morning' as 'morning' | 'evening',
    academic_stage: 1,
    academic_year_id: 0,
    password: '',
    confirm_password: '',
    policy_accepted: false,
  });

  useEffect(() => {
    apiFetch<{ colleges: College[]; academicPrograms: AcademicProgram[]; academicYears: AcademicYear[] }>('/api/meta')
      .then((res) => {
        setColleges(res.colleges || []);
        setPrograms(res.academicPrograms || []);
        setYears(res.academicYears || []);
        const firstCol = res.colleges?.[0]?.id || 0;
        const firstProg = res.academicPrograms?.find((p) => p.college_id === firstCol)?.id || 0;
        const currYr = res.academicYears?.find((y) => y.is_current)?.id || res.academicYears?.[0]?.id || 0;
        setReg((prev) => ({
          ...prev,
          college_id: prev.college_id || firstCol,
          program_id: prev.program_id || firstProg,
          academic_year_id: prev.academic_year_id || currYr,
        }));
      })
      .catch(() => {});
  }, []);

  const filteredPrograms = useMemo(
    () => programs.filter((p) => p.college_id === Number(reg.college_id)),
    [programs, reg.college_id]
  );

  const selectedProgram = useMemo(
    () => filteredPrograms.find((p) => p.id === Number(reg.program_id)) || filteredPrograms[0],
    [filteredPrograms, reg.program_id]
  );

  useEffect(() => {
    if (selectedProgram && selectedProgram.study_type_availability !== 'both') {
      setReg((prev) => ({ ...prev, study_type: selectedProgram.study_type_availability as 'morning' | 'evening' }));
    }
  }, [selectedProgram?.id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{
        token: string;
        csrfToken: string;
        user: AuthUser;
        studentProfile: StudentProfile | null;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      setSessionCredentials(res.token, res.csrfToken);
      onLoginSuccess(res.user, res.studentProfile);
    } catch (err: any) {
      setError(
        lang === 'ar'
          ? 'بيانات الدخول غير صحيحة أو الحساب غير مفعل.'
          : err?.message || 'Invalid credentials.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (reg.password !== reg.confirm_password) {
      setError(lang === 'ar' ? 'كلمتا المرور غير متطابقتين.' : 'Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{
        token: string;
        csrfToken: string;
        user: AuthUser;
        studentProfile: StudentProfile | null;
      }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          full_name_ar: reg.full_name_ar,
          full_name_en: reg.full_name_en || reg.full_name_ar,
          university_student_id: reg.university_student_id,
          national_id: reg.national_id,
          phone: reg.phone,
          email: reg.email,
          college_id: Number(reg.college_id),
          program_id: Number(reg.program_id || selectedProgram?.id),
          study_type: reg.study_type,
          academic_stage: Number(reg.academic_stage),
          academic_year_id: Number(reg.academic_year_id),
          password: reg.password,
          policy_accepted: reg.policy_accepted,
        }),
      });
      setSessionCredentials(res.token, res.csrfToken);
      onLoginSuccess(res.user, res.studentProfile);
    } catch (err: any) {
      setError(err?.message || (lang === 'ar' ? 'تعذر إنشاء الحساب.' : 'Registration failed.'));
    } finally {
      setLoading(false);
    }
  };

  const handleQuickSelect = (u: string) => {
    setMode('login');
    setUsername(u);
    setPassword('Warith@2026');
    setError('');
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Top Academic Bar */}
      <header className="bg-white border-b border-slate-200 px-6 py-4">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
            <PortalEmblem className="w-9 h-9 shrink-0" />
            <span className="text-base font-bold text-[#0F2744]">
              {lang === 'ar' ? 'بوابة UniFees — جامعة وارث الأنبياء (عليه السلام)' : 'UniFees — University of Warith Al-Anbiyaa'}
            </span>
          </div>
          <button
            type="button"
            onClick={onToggleLang}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0F2744] bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Globe className="w-4 h-4" />
            <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Left/Primary Institutional Intro + Sign In OR Student Registration */}
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-8 flex flex-col justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-500 mb-2">
                {lang === 'ar'
                  ? 'جامعة وارث الأنبياء (عليه السلام) · البوابة الرسمية للأقساط والتخفيضات'
                  : 'University of Warith Al-Anbiyaa · Official Tuition & Discount Portal'}
              </p>
              <h1 className="text-2xl sm:text-3xl font-bold text-[#0F2744] leading-snug mb-3">
                {lang === 'ar'
                  ? 'النظام الإلكتروني الرسمي لإدارة الأقساط ومنح التخفيض'
                  : 'Official Electronic Tuition Fee & Discount Portal'}
              </h1>

              {/* Login / Create Student Account Tabs */}
              <div className="flex gap-1 p-1 bg-slate-100 rounded-lg mb-5">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError('');
                  }}
                  className={`flex-1 py-2 px-3 text-xs font-bold rounded-md transition-colors ${
                    mode === 'login' ? 'bg-[#0F2744] text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {lang === 'ar' ? 'تسجيل الدخول للحساب' : 'Sign In'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError('');
                  }}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-bold rounded-md transition-colors ${
                    mode === 'register' ? 'bg-[#0F2744] text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'إنشاء حساب طالب جديد' : 'Create Student Account'}</span>
                </button>
              </div>

              {mode === 'login' ? (
                <>
                  <p className="text-sm text-slate-600 leading-relaxed mb-5">
                    {lang === 'ar'
                      ? 'تقديم استمارة التخفيض الرسمية، التحقق الذكي من الأهلية، رفع المستمسكات بصورة آمنة، متابعة الأقساط بالدينار العراقي (IQD)، والتواصل المباشر مع موظفي الجامعة.'
                      : 'Submit official discount applications, verify eligibility dynamically, upload documents securely, track IQD tuition installments, and message university departments.'}
                  </p>

                  <form onSubmit={handleSubmit} className="space-y-4">
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-1.5" htmlFor="login-username">
                        {lang === 'ar' ? 'اسم المستخدم أو الرقم الجامعي أو البريد' : 'Username, Student ID, or Email'}
                      </label>
                      <input
                        id="login-username"
                        type="text"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        required
                        className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F2744] focus:border-[#0F2744]"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-1.5" htmlFor="login-password">
                        {lang === 'ar' ? 'كلمة المرور' : 'Password'}
                      </label>
                      <input
                        id="login-password"
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                        className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F2744] focus:border-[#0F2744]"
                      />
                    </div>

                    {error && (
                      <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs font-medium text-red-700">
                        {error}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2744] hover:bg-[#173861] disabled:opacity-60 rounded-md transition-colors"
                    >
                      <Lock className="w-4 h-4" />
                      <span>
                        {loading
                          ? (lang === 'ar' ? 'جارٍ تسجيل الدخول...' : 'Signing in...')
                          : (lang === 'ar' ? 'تسجيل الدخول إلى البوابة' : 'Sign In to Portal')}
                      </span>
                    </button>
                  </form>
                </>
              ) : (
                <form onSubmit={handleRegisterSubmit} className="space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        {lang === 'ar' ? 'الاسم الكامل (بالعربية) *' : 'Full Name (Arabic) *'}
                      </label>
                      <input
                        required
                        value={reg.full_name_ar}
                        onChange={(e) => setReg({ ...reg, full_name_ar: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-300 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        {lang === 'ar' ? 'الرقم الجامعي *' : 'University Student ID *'}
                      </label>
                      <input
                        required
                        placeholder="UOWA-2026-10001"
                        value={reg.university_student_id}
                        onChange={(e) => setReg({ ...reg, university_student_id: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        {lang === 'ar' ? 'رقم الهاتف *' : 'Phone Number *'}
                      </label>
                      <input
                        required
                        placeholder="07701234567"
                        value={reg.phone}
                        onChange={(e) => setReg({ ...reg, phone: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        {lang === 'ar' ? 'البريد الإلكتروني (اختياري)' : 'Email (Optional)'}
                      </label>
                      <input
                        type="email"
                        value={reg.email}
                        onChange={(e) => setReg({ ...reg, email: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-300 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        {lang === 'ar' ? 'الكلية (١٢ كلية) *' : 'College (12 Colleges) *'}
                      </label>
                      <select
                        required
                        value={reg.college_id}
                        onChange={(e) => {
                          const cid = Number(e.target.value);
                          const firstP = programs.find((p) => p.college_id === cid)?.id || 0;
                          setReg({ ...reg, college_id: cid, program_id: firstP });
                        }}
                        className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white"
                      >
                        {colleges.map((c) => (
                          <option key={c.id} value={c.id}>
                            {lang === 'ar' ? c.name_ar : c.name_en}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        {lang === 'ar' ? 'القسم / البرنامج الدراسي *' : 'Department / Program *'}
                      </label>
                      <select
                        required
                        value={reg.program_id}
                        onChange={(e) => setReg({ ...reg, program_id: Number(e.target.value) })}
                        className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white"
                      >
                        {filteredPrograms.map((p) => (
                          <option key={p.id} value={p.id}>
                            {lang === 'ar' ? p.program_name_ar : p.program_name_en}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        {lang === 'ar' ? 'نوع الدراسة *' : 'Study Type *'}
                      </label>
                      <select
                        value={reg.study_type}
                        onChange={(e) => setReg({ ...reg, study_type: e.target.value as 'morning' | 'evening' })}
                        className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white"
                      >
                        {(selectedProgram?.study_type_availability === 'morning' ||
                          selectedProgram?.study_type_availability === 'both' ||
                          !selectedProgram) && (
                          <option value="morning">{lang === 'ar' ? 'صباحي' : 'Morning'}</option>
                        )}
                        {(selectedProgram?.study_type_availability === 'evening' ||
                          selectedProgram?.study_type_availability === 'both') && (
                          <option value="evening">{lang === 'ar' ? 'مسائي' : 'Evening'}</option>
                        )}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          {lang === 'ar' ? 'المرحلة *' : 'Stage *'}
                        </label>
                        <select
                          value={reg.academic_stage}
                          onChange={(e) => setReg({ ...reg, academic_stage: Number(e.target.value) })}
                          className="w-full px-2 py-2 border border-slate-300 rounded-md bg-white"
                        >
                          {[1, 2, 3, 4, 5, 6].map((st) => (
                            <option key={st} value={st}>{st}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          {lang === 'ar' ? 'العام *' : 'Year *'}
                        </label>
                        <select
                          value={reg.academic_year_id}
                          onChange={(e) => setReg({ ...reg, academic_year_id: Number(e.target.value) })}
                          className="w-full px-2 py-2 border border-slate-300 rounded-md bg-white font-mono-num"
                        >
                          {years.map((y) => (
                            <option key={y.id} value={y.id}>{y.code}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        {lang === 'ar' ? 'كلمة المرور (٨ أحرف+) *' : 'Password (8+ chars) *'}
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={reg.password}
                        onChange={(e) => setReg({ ...reg, password: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-300 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        {lang === 'ar' ? 'تأكيد كلمة المرور *' : 'Confirm Password *'}
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={reg.confirm_password}
                        onChange={(e) => setReg({ ...reg, confirm_password: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-300 rounded-md"
                      />
                    </div>
                  </div>

                  <label className="flex items-start gap-2 pt-1 text-slate-700">
                    <input
                      type="checkbox"
                      checked={reg.policy_accepted}
                      onChange={(e) => setReg({ ...reg, policy_accepted: e.target.checked })}
                      className="mt-0.5"
                    />
                    <span>
                      {lang === 'ar'
                        ? 'أقر بصحة بياناتي الجامعية وأوافق على سياسة الخصوصية ومراجعة قسم التسجيل للتحقق من القيد.'
                        : 'I confirm my student details are accurate and agree to portal verification by Registration.'}
                    </span>
                  </label>

                  {error && (
                    <div className="p-2.5 bg-red-50 border border-red-200 rounded-md text-red-700">{error}</div>
                  )}

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2744] hover:bg-[#173861] disabled:opacity-60 rounded-md"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>
                      {loading
                        ? (lang === 'ar' ? 'جارٍ إنشاء الحساب...' : 'Creating account...')
                        : (lang === 'ar' ? 'إنشاء حساب الطالب وإرساله للتحقق' : 'Create Student Account')}
                    </span>
                  </button>
                </form>
              )}
            </div>

            <div className="mt-6 pt-4 border-t border-slate-200 flex items-center gap-2 text-xs text-slate-500">
              <ShieldCheck className="w-4 h-4 text-[#0F2744] shrink-0" />
              <span>
                {lang === 'ar'
                  ? 'جميع المراسلات والوثائق المرفوعة محمية ومقيدة بالصلاحيات الوظيفية للجامعة.'
                  : 'All submitted documents and support conversations are protected by role-based access control.'}
              </span>
            </div>
          </section>

          {/* Right/Secondary Demo Test Accounts */}
          <aside className="lg:col-span-5 bg-[#0F2744] text-white rounded-lg p-8 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-300 mb-2">
                <UserCheck className="w-4 h-4" />
                <span>{lang === 'ar' ? 'حسابات الاختبار التجريبية (لكل دور)' : 'Role Test Accounts (Demo)'}</span>
              </div>
              <h2 className="text-lg font-bold mb-2">
                {lang === 'ar' ? 'اختر دوراً للتجربة الفورية' : 'Select a Role to Test'}
              </h2>
              <p className="text-xs text-slate-300 leading-relaxed mb-4">
                {lang === 'ar'
                  ? 'بيانات تجريبية خالية من أي معلومات شخصية حقيقية (تتضمن ٣٠ برنامجاً دراسياً). كلمة المرور الموحدة: Warith@2026'
                  : 'Fictional demo accounts covering all 12 colleges & 30 programs. Shared demo password: Warith@2026'}
              </p>

              <div className="space-y-1.5">
                {DEMO_ACCOUNTS.map((acc) => {
                  const selected = mode === 'login' && username === acc.username;
                  return (
                    <button
                      key={acc.username}
                      type="button"
                      onClick={() => handleQuickSelect(acc.username)}
                      className={`w-full text-start px-3.5 py-2 rounded-md border transition-colors flex items-center justify-between gap-3 ${
                        selected
                          ? 'bg-white text-[#0F2744] border-white font-semibold'
                          : 'bg-[#173861]/70 text-slate-100 border-slate-600/50 hover:bg-[#173861]'
                      }`}
                    >
                      <span className="text-xs truncate">{lang === 'ar' ? acc.roleAr : acc.roleEn}</span>
                      <span className={`font-mono-num text-xs shrink-0 ${selected ? 'text-[#0F2744]' : 'text-slate-300'}`}>
                        {acc.username}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-700 text-xs text-slate-300">
              {lang === 'ar'
                ? 'جامعة وارث الأنبياء (عليه السلام) · كربلاء المقدسة — العراق'
                : 'University of Warith Al-Anbiyaa · Karbala, Iraq'}
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
