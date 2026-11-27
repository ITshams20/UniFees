import {
  AlertCircle,
  BarChart3,
  BookOpen,
  Calendar,
  CheckCircle2,
  CreditCard,
  Database,
  Download,
  FilePlus2,
  FileSpreadsheet,
  GraduationCap,
  Headphones,
  Plus,
  Settings,
  Shield,
  Upload,
  UserCheck,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { apiFetch, downloadAuthenticatedFile } from '../api';
import { formatIQD } from '../i18n';
import type {
  AcademicProgram,
  AcademicYear,
  AuthUser,
  College,
  Installment,
  KnowledgeArticle,
  Language,
  PolicyVersion,
  StudentApplication,
} from '../types';
import { StatusText } from './PortalEmblem';

interface DashboardsProps {
  lang: Language;
  user: AuthUser;
  academicYears: AcademicYear[];
  colleges: College[];
  onRefreshMeta: () => void;
  onOpenApplication: (id: number) => void;
  onStartNewApplication: () => void;
  onOpenSupport: (ticketId?: number) => void;
}

export function Dashboards({
  lang,
  user,
  academicYears,
  colleges,
  onRefreshMeta,
  onOpenApplication,
  onStartNewApplication,
  onOpenSupport,
}: DashboardsProps) {
  const [summary, setSummary] = useState<any>(null);
  const [financeData, setFinanceData] = useState<any>(null);
  const [studentLedger, setStudentLedger] = useState<any>(null);
  const [isDemoFilter, setIsDemoFilter] = useState<'all' | 'live' | 'demo'>('all');

  const [adminTab, setAdminTab] = useState<'analytics' | 'policies' | 'programs' | 'years' | 'knowledge' | 'excel' | 'audit'>('analytics');
  const [regTab, setRegTab] = useState<'applications' | 'verifications'>('applications');

  const [policies, setPolicies] = useState<PolicyVersion[]>([]);
  const [programs, setPrograms] = useState<AcademicProgram[]>([]);
  const [kbArticles, setKbArticles] = useState<KnowledgeArticle[]>([]);
  const [regApps, setRegApps] = useState<StudentApplication[]>([]);
  const [studentAccountsQueue, setStudentAccountsQueue] = useState<any[]>([]);
  const [actionMsg, setActionMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Finance modals/forms
  const [payStudentId, setPayStudentId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('دفع نقدي — صندوق الكلية');
  const [payNote, setPayNote] = useState('');
  const [instPayAmounts, setInstPayAmounts] = useState<Record<number, string>>({});

  // Admin policy create form
  const [showPolicyForm, setShowPolicyForm] = useState(false);
  const [newPolicy, setNewPolicy] = useState({
    code: '',
    category_ar: '',
    category_en: '',
    academic_year_id: academicYears.find((y) => y.is_current)?.id || 2,
    discount_type: 'percentage',
    discount_value: '20',
    max_discount_iqd: '1500000',
    study_type_restriction: 'all',
    eligibility_conditions_ar: '',
    eligibility_conditions_en: '',
    policy_reference_ar: '',
    policy_reference_en: '',
    open_date: '2026-09-01',
    close_date: '2027-02-28',
    doc_code: 'SUPPORT_DOC',
    doc_title_ar: 'وثيقة إثبات رسمية',
    doc_title_en: 'Official Verification Document',
  });

  // Admin program create form
  const [newProg, setNewProg] = useState({
    college_id: colleges[0]?.id || 1,
    program_code: '',
    program_name_ar: '',
    program_name_en: '',
    study_type_availability: 'both',
    academic_duration_years: '4',
    tuition_morning_iqd: '2500000',
    tuition_evening_iqd: '2250000',
    data_classification: 'UNVERIFIED DATA',
  });

  // Admin Academic Year form
  const [newYearCode, setNewYearCode] = useState('');
  const [newYearAr, setNewYearAr] = useState('');
  const [newYearEn, setNewYearEn] = useState('');

  // Admin KB form
  const [newKb, setNewKb] = useState({
    category: 'discounts',
    title_ar: '',
    title_en: '',
    content_ar: '',
    content_en: '',
    keywords_ar: '',
    keywords_en: '',
    policy_reference: '',
    source_url: 'https://uowa.edu.iq/arabic/discount-guidelines',
  });

  // Admin Excel Import & DB Restore
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importPreview, setImportPreview] = useState<any>(null);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);

  const loadAll = () => {
    apiFetch(`/api/dashboards/summary?isDemo=${isDemoFilter}`).then(setSummary).catch(() => {});
    if (user.role === 'student') {
      apiFetch('/api/student/ledger').then(setStudentLedger).catch(() => {});
    }
    if (['finance', 'manager', 'admin'].includes(user.role)) {
      apiFetch(`/api/finance/overview?isDemo=${isDemoFilter}`).then(setFinanceData).catch(() => {});
    }
    if (['registration', 'manager', 'admin'].includes(user.role)) {
      apiFetch<{ applications: StudentApplication[] }>(`/api/applications?isDemo=${isDemoFilter}`)
        .then((res) => setRegApps(res.applications))
        .catch(() => {});
      apiFetch<{ accounts: any[] }>(`/api/registration/student-accounts?isDemo=${isDemoFilter}`)
        .then((res) => setStudentAccountsQueue(res.accounts || []))
        .catch(() => {});
    }
    if (user.role === 'admin') {
      apiFetch<{ policies: PolicyVersion[] }>('/api/policies?includeAll=1')
        .then((res) => setPolicies(res.policies))
        .catch(() => {});
      apiFetch<{ programs: AcademicProgram[] }>('/api/programs?includeInactive=1')
        .then((res) => setPrograms(res.programs))
        .catch(() => {});
      apiFetch<{ articles: KnowledgeArticle[] }>('/api/knowledge')
        .then((res) => setKbArticles(res.articles))
        .catch(() => {});
    }
  };

  useEffect(() => {
    loadAll();
  }, [user.role, isDemoFilter]);

  const handleApplyDiscount = async (appId: number) => {
    setActionMsg('');
    setErrorMsg('');
    try {
      await apiFetch(`/api/finance/applications/${appId}/apply-discount`, { method: 'POST' });
      setActionMsg(lang === 'ar' ? 'تم ترحيل التخفيض للحساب المالي للطالب بنجاح.' : 'Discount applied to student tuition ledger.');
      loadAll();
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionMsg('');
    setErrorMsg('');
    try {
      const res = await apiFetch<{ receiptNumber: string }>('/api/finance/payments', {
        method: 'POST',
        body: JSON.stringify({
          student_user_id: Number(payStudentId),
          amount_iqd: Number(payAmount),
          payment_method: payMethod,
          note: payNote,
        }),
      });
      setPayAmount('');
      setPayNote('');
      setActionMsg(
        lang === 'ar'
          ? `تم تسجيل الدفعة بموجب وصل القبض ${res.receiptNumber}.`
          : `Payment recorded under receipt ${res.receiptNumber}.`
      );
      loadAll();
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  const handlePayInstallment = async (inst: Installment) => {
    setActionMsg('');
    setErrorMsg('');
    const remaining = Math.max(0, inst.amount_iqd - inst.paid_iqd);
    const amt = Number(instPayAmounts[inst.id] || remaining);
    if (amt <= 0) return;
    try {
      const res = await apiFetch<{ receiptNumber: string }>(`/api/finance/installments/${inst.id}/pay`, {
        method: 'POST',
        body: JSON.stringify({ amount_iqd: amt }),
      });
      setActionMsg(
        lang === 'ar'
          ? `تم تسديد القسط بموجب وصل القبض ${res.receiptNumber}.`
          : `Installment paid under receipt ${res.receiptNumber}.`
      );
      loadAll();
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  const handleVerifyStudentAccount = async (userId: number, verification_status: string) => {
    setActionMsg('');
    setErrorMsg('');
    try {
      await apiFetch(`/api/registration/student-accounts/${userId}/verify`, {
        method: 'POST',
        body: JSON.stringify({ verification_status }),
      });
      setActionMsg(lang === 'ar' ? 'تم تحديث حالة توثيق حساب الطالب.' : 'Student verification status updated.');
      loadAll();
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  const handleCreatePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/admin/policies', {
      method: 'POST',
      body: JSON.stringify({
        ...newPolicy,
        discount_value: Number(newPolicy.discount_value),
        max_discount_iqd: Number(newPolicy.max_discount_iqd),
        document_requirements: [
          {
            doc_code: newPolicy.doc_code,
            title_ar: newPolicy.doc_title_ar,
            title_en: newPolicy.doc_title_en,
            is_mandatory: true,
          },
        ],
      }),
    });
    setShowPolicyForm(false);
    setActionMsg(lang === 'ar' ? 'تمت إضافة سياسة التخفيض الجديدة.' : 'New discount policy added.');
    loadAll();
  };

  const handleCreateProgram = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      const currYearId = academicYears.find((y) => y.is_current)?.id || academicYears[0]?.id || 2;
      await apiFetch('/api/admin/programs', {
        method: 'POST',
        body: JSON.stringify({
          ...newProg,
          college_id: Number(newProg.college_id),
          academic_duration_years: Number(newProg.academic_duration_years),
          tuition_morning_iqd: Number(newProg.tuition_morning_iqd),
          tuition_evening_iqd: Number(newProg.tuition_evening_iqd),
          academic_year_id: currYearId,
        }),
      });
      setNewProg({ ...newProg, program_code: '', program_name_ar: '', program_name_en: '' });
      setActionMsg(lang === 'ar' ? 'تمت إضافة البرنامج الأكاديمي بنجاح.' : 'Academic program created.');
      onRefreshMeta();
      loadAll();
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  const handleCreateYear = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/admin/academic-years', {
      method: 'POST',
      body: JSON.stringify({ code: newYearCode, label_ar: newYearAr, label_en: newYearEn, is_current: false }),
    });
    setNewYearCode('');
    setNewYearAr('');
    setNewYearEn('');
    onRefreshMeta();
    loadAll();
  };

  const handleCreateKb = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/admin/knowledge', {
      method: 'POST',
      body: JSON.stringify(newKb),
    });
    setNewKb({
      category: 'discounts',
      title_ar: '',
      title_en: '',
      content_ar: '',
      content_en: '',
      keywords_ar: '',
      keywords_en: '',
      policy_reference: '',
      source_url: 'https://uowa.edu.iq/arabic/discount-guidelines',
    });
    loadAll();
  };

  const handlePreviewExcel = async () => {
    if (!importFile) return;
    setErrorMsg('');
    setActionMsg('');
    const fd = new FormData();
    fd.append('file', importFile);
    try {
      const parsed = await apiFetch('/api/admin/import/preview', { method: 'POST', body: fd });
      setImportPreview(parsed);
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  const handleCommitExcel = async () => {
    if (!importFile) return;
    setErrorMsg('');
    const fd = new FormData();
    fd.append('file', importFile);
    try {
      const res = await apiFetch<{ imported: number; failed: number }>('/api/admin/import/commit', {
        method: 'POST',
        body: fd,
      });
      setActionMsg(
        lang === 'ar'
          ? `تم استيراد ${res.imported} طالب(اً) بنجاح (فشل ${res.failed}).`
          : `Imported ${res.imported} student(s) (${res.failed} skipped).`
      );
      setImportPreview(null);
      setImportFile(null);
      loadAll();
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  const handleRestoreDatabase = async () => {
    if (!restoreFile) return;
    setErrorMsg('');
    const fd = new FormData();
    fd.append('file', restoreFile);
    try {
      const res = await apiFetch<{ safetyBackup: string }>('/api/admin/restore', {
        method: 'POST',
        body: fd,
      });
      setActionMsg(
        lang === 'ar'
          ? `تمت استعادة قاعدة البيانات بنجاح مع حفظ نسخة أمان تلقائية (${res.safetyBackup}).`
          : `Database restored successfully. Pre-restore backup saved: ${res.safetyBackup}`
      );
      setRestoreFile(null);
      onRefreshMeta();
      loadAll();
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  if (!summary) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-12 text-center text-sm text-slate-500">
        {lang === 'ar' ? 'جارٍ تحميل بيانات لوحة التحكم...' : 'Loading dashboard...'}
      </div>
    );
  }

  // =====================================
  // STUDENT DASHBOARD
  // =====================================
  if (user.role === 'student') {
    const p = summary.profile || studentLedger?.profile;
    const base = p?.base_tuition_iqd || 0;
    const disc = p?.approved_discount_iqd || 0;
    const net = Math.max(0, base - disc);
    const paid = p?.paid_amount_iqd || 0;
    const remaining = Math.max(0, net - paid);
    const latestApp: StudentApplication | undefined = summary.latestApp;
    const installments: Installment[] = summary.installments || studentLedger?.installments || [];
    const verificationStatus = summary.verificationStatus || user.verification_status || 'verified';

    return (
      <div className="space-y-6">
        {verificationStatus !== 'verified' && (
          <div className="p-4 bg-amber-50 border border-amber-300 rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
              <div>
                <div className="font-bold">
                  {lang === 'ar' ? 'حالة توثيق الحساب الجامعي:' : 'Account Verification Status:'}{' '}
                  <StatusText status={verificationStatus} lang={lang} />
                </div>
                <p className="mt-0.5 text-amber-900">
                  {lang === 'ar'
                    ? 'يمكنك استعراض حسابك وحفظ مسودة الطلب، ولإرسال الطلب الرسمي للجنة يشترط إكمال توثيق القيد من شعبة التسجيل.'
                    : 'You may view your ledger and save a draft. Registration verification is required before final discount submission.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenSupport()}
              className="px-3 py-1.5 bg-amber-900 text-white font-semibold rounded-md"
            >
              {lang === 'ar' ? 'مراسلة التسجيل' : 'Contact Registration'}
            </button>
          </div>
        )}

        {p?.is_demo ? (
          <div className="px-4 py-2 bg-slate-100 border border-slate-300 rounded-md text-xs text-slate-700 flex items-center justify-between">
            <span>
              <strong>DEMO DATA:</strong>{' '}
              {lang === 'ar'
                ? 'أرقام الأقساط الظاهرة هي بيانات تجريبية توضيحية وليست تسعيراً رسمياً معتمداً.'
                : 'Displayed tuition figures are illustrative DEMO DATA, not verified official tuition schedules.'}
            </span>
            <span className="font-mono-num font-semibold">{p.program_code || p.university_student_id}</span>
          </div>
        ) : null}

        {/* Financial Summary Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">{lang === 'ar' ? 'القسط قبل التخفيض' : 'Tuition Before Discount'}</div>
            <div className="text-lg font-bold font-mono-num text-[#0F2744] mt-1">{formatIQD(base, lang)}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">{lang === 'ar' ? 'التخفيض المعتمد' : 'Approved Discount'}</div>
            <div className="text-lg font-bold font-mono-num text-emerald-700 mt-1">{formatIQD(disc, lang)}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">{lang === 'ar' ? 'صافي القسط المطلوب' : 'Net Tuition'}</div>
            <div className="text-lg font-bold font-mono-num text-slate-900 mt-1">{formatIQD(net, lang)}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">{lang === 'ar' ? 'المبلغ المدفوع' : 'Paid Amount'}</div>
            <div className="text-lg font-bold font-mono-num text-slate-900 mt-1">{formatIQD(paid, lang)}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4 col-span-2 lg:col-span-1">
            <div className="text-xs text-slate-500">{lang === 'ar' ? 'الرصيد المتبقي' : 'Remaining Balance'}</div>
            <div className="text-lg font-bold font-mono-num text-amber-700 mt-1">{formatIQD(remaining, lang)}</div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Current Application Card + Installments */}
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-bold text-[#0F2744]">
                {lang === 'ar' ? 'حالة طلب التخفيض الحالي' : 'Current Discount Application'}
              </h3>
              <button
                type="button"
                onClick={onStartNewApplication}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F2744] hover:bg-[#173861] rounded-md"
              >
                <FilePlus2 className="w-4 h-4" />
                <span>{lang === 'ar' ? 'استمارة تخفيض جديدة' : 'New Application'}</span>
              </button>
            </div>

            {latestApp ? (
              <div className="border border-slate-200 rounded-lg p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono-num text-sm font-bold text-[#0F2744]">
                    {latestApp.reference_number || (lang === 'ar' ? `مسودة #${latestApp.id}` : `Draft #${latestApp.id}`)}
                  </span>
                  <StatusText status={latestApp.status} lang={lang} />
                </div>
                <div className="text-xs text-slate-600">
                  {lang === 'ar' ? latestApp.category_ar : latestApp.category_en}
                  <span className="mx-1.5">·</span>
                  <span className="font-mono-num">{latestApp.academic_year_code}</span>
                </div>
                {summary.missingDocuments?.length > 0 && (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <strong>{lang === 'ar' ? 'مستمسكات ناقصة:' : 'Missing documents:'}</strong>{' '}
                      {summary.missingDocuments.map((d: any) => (lang === 'ar' ? d.title_ar : d.title_en)).join(' · ')}
                    </div>
                  </div>
                )}
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => onOpenApplication(latestApp.id)}
                    className="px-4 py-1.5 text-xs font-semibold text-[#0F2744] bg-slate-100 hover:bg-slate-200 rounded-md"
                  >
                    {lang === 'ar' ? 'عرض التفاصيل والاستمارة الرسمية' : 'View Details & Official Form'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-300 rounded-lg">
                {lang === 'ar' ? 'لم تقم بتقديم أي طلب تخفيض للعام الحالي بعد.' : 'No discount application started yet.'}
              </div>
            )}

            {/* Installment Schedule */}
            <div className="pt-2">
              <h4 className="text-sm font-bold text-[#0F2744] mb-2">
                {lang === 'ar' ? 'جدول الأقساط الدراسية' : 'Tuition Installment Schedule'}
              </h4>
              {installments.length > 0 ? (
                <div className="border border-slate-200 rounded-lg overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="px-3 py-2 text-start">{lang === 'ar' ? 'القسط' : 'Installment'}</th>
                        <th className="px-3 py-2 text-start">{lang === 'ar' ? 'تاريخ الاستحقاق' : 'Due Date'}</th>
                        <th className="px-3 py-2 text-end">{lang === 'ar' ? 'المستحق' : 'Due'}</th>
                        <th className="px-3 py-2 text-end">{lang === 'ar' ? 'المدفوع' : 'Paid'}</th>
                        <th className="px-3 py-2 text-end">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {installments.map((ins) => (
                        <tr key={ins.id}>
                          <td className="px-3 py-2 font-semibold">{lang === 'ar' ? ins.title_ar : ins.title_en}</td>
                          <td className="px-3 py-2 font-mono-num text-slate-600">{ins.due_date}</td>
                          <td className="px-3 py-2 text-end font-mono-num">{formatIQD(ins.amount_iqd, lang)}</td>
                          <td className="px-3 py-2 text-end font-mono-num text-emerald-700">{formatIQD(ins.paid_iqd, lang)}</td>
                          <td className="px-3 py-2 text-end"><StatusText status={ins.status} lang={lang} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-slate-500">{lang === 'ar' ? 'لا توجد أقساط مجدولة.' : 'No installments scheduled.'}</p>
              )}
            </div>

            {/* Recent Payments */}
            <div className="pt-2">
              <h4 className="text-sm font-bold text-[#0F2744] mb-2">
                {lang === 'ar' ? 'سجل المدفوعات المالية' : 'Recorded Tuition Payments'}
              </h4>
              {studentLedger?.payments?.length ? (
                <div className="border border-slate-200 rounded-lg divide-y divide-slate-200 text-xs">
                  {studentLedger.payments.map((pay: any) => (
                    <div key={pay.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-mono-num font-semibold text-slate-900">{pay.receipt_number}</div>
                        <div className="text-slate-500">{pay.payment_method}</div>
                      </div>
                      <div className="text-end">
                        <div className="font-mono-num font-bold text-emerald-700">{formatIQD(pay.amount_iqd, lang)}</div>
                        <div className="font-mono-num text-slate-400">{pay.paid_at}</div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">{lang === 'ar' ? 'لا توجد دفعات مسجلة.' : 'No payments recorded.'}</p>
              )}
            </div>
          </section>

          {/* Open Support Conversations & Recent Notifications */}
          <section className="lg:col-span-5 space-y-6">
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#0F2744]">
                  {lang === 'ar' ? 'محادثات الدعم المفتوحة' : 'Open Support Conversations'}
                </h3>
                <button
                  type="button"
                  onClick={() => onOpenSupport()}
                  className="text-xs font-semibold text-[#0F2744] underline"
                >
                  {lang === 'ar' ? 'عرض الكل / تذكرة جديدة' : 'View All'}
                </button>
              </div>
              {summary.openTickets?.length ? (
                <div className="divide-y divide-slate-200 text-xs">
                  {summary.openTickets.map((t: any) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onOpenSupport(t.id)}
                      className="w-full text-start py-2.5 flex items-center justify-between gap-2 hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate">{t.subject}</div>
                        <div className="text-slate-500 font-mono-num">{t.ticket_number}</div>
                      </div>
                      <StatusText status={t.status} lang={lang} />
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">{lang === 'ar' ? 'لا توجد تذاكر دعم مفتوحة حالياً.' : 'No open support tickets.'}</p>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-bold text-[#0F2744]">
                {lang === 'ar' ? 'أحدث الإشعارات' : 'Recent Notifications'}
              </h3>
              {summary.recentNotifications?.length ? (
                <div className="divide-y divide-slate-200 text-xs">
                  {summary.recentNotifications.map((n: any) => (
                    <div key={n.id} className="py-2.5 space-y-0.5">
                      <div className="font-bold text-slate-800">{lang === 'ar' ? n.title_ar : n.title_en}</div>
                      <div className="text-slate-600">{lang === 'ar' ? n.body_ar : n.body_en}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">{lang === 'ar' ? 'لا توجد إشعارات.' : 'No notifications.'}</p>
              )}
            </div>
          </section>
        </div>
      </div>
    );
  }

  // Reusable Demo Filter & Excel Export Bar for Staff
  const renderStaffToolbar = (titleAr: string, titleEn: string) => (
    <div className="bg-white border border-slate-200 rounded-lg px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
      <div className="text-sm font-bold text-[#0F2744]">
        {lang === 'ar' ? titleAr : titleEn}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={isDemoFilter}
          onChange={(e) => setIsDemoFilter(e.target.value as any)}
          className="px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-md bg-white"
        >
          <option value="all">{lang === 'ar' ? 'الكل (حقيقي + تجريبي)' : 'All Data (Live + Demo)'}</option>
          <option value="live">{lang === 'ar' ? 'البيانات الحية فقط' : 'Live Data Only'}</option>
          <option value="demo">{lang === 'ar' ? 'البيانات التجريبية (30 برنامجاً)' : 'Demo Data Only (30 Programs)'}</option>
        </select>
        {['registration', 'finance', 'manager', 'admin'].includes(user.role) && (
          <button
            type="button"
            onClick={() =>
              void downloadAuthenticatedFile(
                `/api/reports/export.xlsx?lang=${lang}&includeDemo=${isDemoFilter === 'live' ? '0' : '1'}`,
                `UniFees-Report-${new Date().toISOString().slice(0, 10)}.xlsx`
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'تصدير Excel (.xlsx)' : 'Export Excel (.xlsx)'}</span>
          </button>
        )}
      </div>
    </div>
  );

  // =====================================
  // REGISTRATION & MANAGER DASHBOARD
  // =====================================
  if (user.role === 'registration' || user.role === 'manager') {
    const c = summary.appCounts || {};
    return (
      <div className="space-y-6">
        {renderStaffToolbar(
          user.role === 'manager' ? 'لوحة مدير القسم والمصادقة' : 'لوحة التسجيل وشؤون الطلبة',
          user.role === 'manager' ? 'Department Manager & Approval Console' : 'Registration & Student Verification'
        )}

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">{lang === 'ar' ? 'طلبات جديدة مقدمة' : 'New Applications'}</div>
            <div className="text-2xl font-bold font-mono-num text-[#0F2744] mt-1">{c.new_submitted || 0}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">{lang === 'ar' ? 'بانتظار التدقيق والمصادقة' : 'Awaiting Review'}</div>
            <div className="text-2xl font-bold font-mono-num text-amber-700 mt-1">{c.awaiting_verification || 0}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">{lang === 'ar' ? 'طلبات ناقصة المستمسكات' : 'Missing Docs'}</div>
            <div className="text-2xl font-bold font-mono-num text-red-700 mt-1">{c.incomplete_docs || 0}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">{lang === 'ar' ? 'معتمدة / مطبقة' : 'Approved / Applied'}</div>
            <div className="text-2xl font-bold font-mono-num text-emerald-700 mt-1">{c.approved || 0}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4 col-span-2 lg:col-span-1">
            <div className="text-xs text-slate-500">{lang === 'ar' ? 'حسابات بانتظار التوثيق' : 'Pending Accounts'}</div>
            <div className="text-2xl font-bold font-mono-num text-[#0F2744] mt-1">{summary.pendingVerificationAccounts || 0}</div>
          </div>
        </div>

        {actionMsg && <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-800 font-semibold">{actionMsg}</div>}
        {errorMsg && <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">{errorMsg}</div>}

        <div className="flex gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setRegTab('applications')}
            className={`px-4 py-2 text-xs font-semibold rounded-md ${regTab === 'applications' ? 'bg-white text-[#0F2744] shadow-sm' : 'text-slate-600'}`}
          >
            {lang === 'ar' ? 'قائمة تدقيق طلبات التخفيض' : 'Discount Applications Queue'}
          </button>
          <button
            type="button"
            onClick={() => setRegTab('verifications')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md ${regTab === 'verifications' ? 'bg-white text-[#0F2744] shadow-sm' : 'text-slate-600'}`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'توثيق حسابات الطلبة المسجلين' : 'Student Account Verification'}</span>
          </button>
        </div>

        {regTab === 'applications' ? (
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0F2744]">
                {lang === 'ar' ? 'قائمة تدقيق طلبات التخفيض' : 'Applications Review Queue'}
              </h3>
              <button
                type="button"
                onClick={() => onOpenSupport()}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F2744] underline"
              >
                <Headphones className="w-4 h-4" />
                <span>{lang === 'ar' ? 'تذاكر دعم الطلبة' : 'Open Support Inbox'}</span>
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-3 text-start">{lang === 'ar' ? 'الرقم المرجعي' : 'Reference'}</th>
                    <th className="px-4 py-3 text-start">{lang === 'ar' ? 'اسم الطالب' : 'Student'}</th>
                    <th className="px-4 py-3 text-start">{lang === 'ar' ? 'الكلية' : 'College'}</th>
                    <th className="px-4 py-3 text-start">{lang === 'ar' ? 'الفئة' : 'Category'}</th>
                    <th className="px-4 py-3 text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                    <th className="px-4 py-3 text-end">{lang === 'ar' ? 'إجراء' : 'Action'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {regApps.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono-num font-semibold text-[#0F2744]">
                        {a.reference_number}
                        {a.is_demo ? <span className="ms-1.5 text-[10px] text-slate-400">DEMO</span> : null}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">{a.full_legal_name}</td>
                      <td className="px-4 py-3 text-slate-600">{lang === 'ar' ? a.college_ar : a.college_en}</td>
                      <td className="px-4 py-3 text-slate-600">{lang === 'ar' ? a.category_ar : a.category_en}</td>
                      <td className="px-4 py-3"><StatusText status={a.status} lang={lang} /></td>
                      <td className="px-4 py-3 text-end">
                        <button
                          type="button"
                          onClick={() => onOpenApplication(a.id)}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0F2744] hover:bg-[#173861] rounded-md"
                        >
                          {lang === 'ar' ? 'مراجعة' : 'Review'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-start">{lang === 'ar' ? 'الرقم الجامعي' : 'Student ID'}</th>
                  <th className="px-4 py-3 text-start">{lang === 'ar' ? 'اسم الطالب' : 'Student Name'}</th>
                  <th className="px-4 py-3 text-start">{lang === 'ar' ? 'الكلية والقسم' : 'College & Dept'}</th>
                  <th className="px-4 py-3 text-start">{lang === 'ar' ? 'حالة التوثيق' : 'Verification'}</th>
                  <th className="px-4 py-3 text-end">{lang === 'ar' ? 'إجراء التسجيل' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {studentAccountsQueue.map((acc) => (
                  <tr key={acc.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono-num font-bold text-[#0F2744]">{acc.university_student_id}</td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{lang === 'ar' ? acc.full_name_ar : acc.full_name_en}</div>
                      <div className="text-slate-500 font-mono-num">{acc.phone}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {lang === 'ar' ? `${acc.college_ar} — ${acc.department_ar}` : `${acc.college_en} — ${acc.department_en}`}
                    </td>
                    <td className="px-4 py-3"><StatusText status={acc.verification_status} lang={lang} /></td>
                    <td className="px-4 py-3 text-end space-x-1.5 space-x-reverse">
                      <button
                        type="button"
                        onClick={() => void handleVerifyStudentAccount(acc.id, 'verified')}
                        className="px-2.5 py-1 bg-emerald-700 text-white rounded font-semibold"
                      >
                        {lang === 'ar' ? 'توثيق ✓' : 'Verify'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleVerifyStudentAccount(acc.id, 'needs_correction')}
                        className="px-2.5 py-1 bg-amber-600 text-white rounded font-semibold"
                      >
                        {lang === 'ar' ? 'تصحيح' : 'Correction'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleVerifyStudentAccount(acc.id, 'rejected')}
                        className="px-2.5 py-1 bg-red-700 text-white rounded font-semibold"
                      >
                        {lang === 'ar' ? 'رفض' : 'Reject'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  // =====================================
  // FINANCE DASHBOARD
  // =====================================
  if (user.role === 'finance') {
    const c = summary.appCounts || {};
    const ft = summary.financeTotals || {};
    const pendingList = financeData?.pendingDiscounts || [];
    const accounts = financeData?.studentAccounts || [];
    const installments: Installment[] = financeData?.installments || [];

    return (
      <div className="space-y-6">
        {renderStaffToolbar('لوحة الحسابات والمالية والأقساط', 'Finance, Discounts & Installment Ledger')}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">{lang === 'ar' ? 'تخفيضات معتمدة بانتظار التطبيق' : 'Approved Awaiting Application'}</div>
            <div className="text-2xl font-bold font-mono-num text-amber-700 mt-1">{c.approved_awaiting_finance || 0}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">{lang === 'ar' ? 'تخفيضات مطبقة بالحسابات' : 'Discounts Applied'}</div>
            <div className="text-2xl font-bold font-mono-num text-emerald-700 mt-1">{c.discounts_applied || 0}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">{lang === 'ar' ? 'إجمالي التخفيضات (IQD)' : 'Total Applied Discounts'}</div>
            <div className="text-lg font-bold font-mono-num text-[#0F2744] mt-1">{formatIQD(ft.total_discount_iqd, lang)}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">{lang === 'ar' ? 'إجمالي المدفوعات المستلمة' : 'Total Tuition Collected'}</div>
            <div className="text-lg font-bold font-mono-num text-emerald-700 mt-1">{formatIQD(ft.total_paid_iqd, lang)}</div>
          </div>
        </div>

        {actionMsg && (
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-md text-xs font-semibold text-emerald-800">
            {actionMsg}
          </div>
        )}
        {errorMsg && (
          <div className="p-3.5 bg-red-50 border border-red-200 rounded-md text-xs font-semibold text-red-800">
            {errorMsg}
          </div>
        )}

        {/* Approved Discounts Ledger Application */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h3 className="text-base font-bold text-[#0F2744]">
              {lang === 'ar' ? 'التخفيضات المعتمدة — الترحيل إلى الحسابات المالية' : 'Approved Discounts Ledger Queue'}
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-start">{lang === 'ar' ? 'رقم الطلب' : 'Ref #'}</th>
                  <th className="px-4 py-3 text-start">{lang === 'ar' ? 'الطالب' : 'Student'}</th>
                  <th className="px-4 py-3 text-start">{lang === 'ar' ? 'الفئة' : 'Category'}</th>
                  <th className="px-4 py-3 text-start">{lang === 'ar' ? 'مبلغ التخفيض' : 'Discount Amount'}</th>
                  <th className="px-4 py-3 text-end">{lang === 'ar' ? 'الإجراء المالي' : 'Ledger Status'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {pendingList.map((item: any) => (
                  <tr key={item.id}>
                    <td className="px-4 py-3 font-mono-num font-semibold text-[#0F2744]">{item.reference_number}</td>
                    <td className="px-4 py-3">{item.full_legal_name}</td>
                    <td className="px-4 py-3 text-slate-600">{lang === 'ar' ? item.category_ar : item.category_en}</td>
                    <td className="px-4 py-3 font-mono-num font-bold text-emerald-700">{formatIQD(item.approved_discount_iqd, lang)}</td>
                    <td className="px-4 py-3 text-end">
                      {item.discount_applied_to_ledger || item.status === 'applied' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {lang === 'ar' ? 'مُطبق في الحساب' : 'Applied'}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleApplyDiscount(item.id)}
                          className="px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md"
                        >
                          {lang === 'ar' ? 'تطبيق على حساب الطالب' : 'Apply to Ledger'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Record Payment & Student Balances */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleRecordPayment} className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-[#0F2744]">
              <CreditCard className="w-4 h-4" />
              <span>{lang === 'ar' ? 'تسجيل دفعة مالية جديدة' : 'Record Tuition Payment'}</span>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'ar' ? 'الطالب' : 'Student'}</label>
              <select
                required
                value={payStudentId}
                onChange={(e) => setPayStudentId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              >
                <option value="">{lang === 'ar' ? '-- اختر الطالب --' : '-- Select Student --'}</option>
                {accounts.map((acc: any) => (
                  <option key={acc.user_id} value={acc.user_id}>
                    {lang === 'ar' ? acc.full_name_ar : acc.full_name_en} ({acc.university_student_id})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'ar' ? 'المبلغ (IQD)' : 'Amount (IQD)'}</label>
              <input
                type="number"
                required
                min={1000}
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'ar' ? 'طريقة الدفع' : 'Method'}</label>
              <input
                type="text"
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'ar' ? 'ملاحظات' : 'Note'}</label>
              <input
                type="text"
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <button type="submit" className="w-full py-2 text-xs font-semibold text-white bg-[#0F2744] hover:bg-[#173861] rounded-md">
              {lang === 'ar' ? 'تسجيل وإصدار وصل قبض' : 'Record Payment & Receipt'}
            </button>
          </form>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 text-sm font-bold text-[#0F2744]">
              {lang === 'ar' ? 'أرصدة الطلبة المالية (IQD)' : 'Student Tuition Balances (IQD)'}
            </div>
            <div className="overflow-x-auto max-h-96 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                  <tr>
                    <th className="px-4 py-2.5 text-start">{lang === 'ar' ? 'الطالب' : 'Student'}</th>
                    <th className="px-4 py-2.5 text-end">{lang === 'ar' ? 'القسط' : 'Base'}</th>
                    <th className="px-4 py-2.5 text-end">{lang === 'ar' ? 'التخفيض' : 'Discount'}</th>
                    <th className="px-4 py-2.5 text-end">{lang === 'ar' ? 'المدفوع' : 'Paid'}</th>
                    <th className="px-4 py-2.5 text-end">{lang === 'ar' ? 'المتبقي' : 'Balance'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {accounts.map((acc: any) => {
                    const rem = Math.max(0, acc.base_tuition_iqd - acc.approved_discount_iqd - acc.paid_amount_iqd);
                    return (
                      <tr key={acc.user_id}>
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-slate-900">{lang === 'ar' ? acc.full_name_ar : acc.full_name_en}</div>
                          <div className="font-mono-num text-slate-500">{acc.university_student_id}</div>
                        </td>
                        <td className="px-4 py-2.5 text-end font-mono-num">{formatIQD(acc.base_tuition_iqd, lang)}</td>
                        <td className="px-4 py-2.5 text-end font-mono-num text-emerald-700">{formatIQD(acc.approved_discount_iqd, lang)}</td>
                        <td className="px-4 py-2.5 text-end font-mono-num">{formatIQD(acc.paid_amount_iqd, lang)}</td>
                        <td className="px-4 py-2.5 text-end font-mono-num font-bold text-amber-700">{formatIQD(rem, lang)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Installments Collection Queue */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h3 className="text-sm font-bold text-[#0F2744]">
              {lang === 'ar' ? 'تحصيل الأقساط الدورية (دفع جزئي أو كامل)' : 'Installments Collection Queue'}
            </h3>
          </div>
          <div className="overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                <tr>
                  <th className="px-4 py-2.5 text-start">{lang === 'ar' ? 'الطالب' : 'Student'}</th>
                  <th className="px-4 py-2.5 text-start">{lang === 'ar' ? 'القسط' : 'Installment'}</th>
                  <th className="px-4 py-2.5 text-start">{lang === 'ar' ? 'الاستحقاق' : 'Due Date'}</th>
                  <th className="px-4 py-2.5 text-end">{lang === 'ar' ? 'المتبقي من القسط' : 'Due Balance'}</th>
                  <th className="px-4 py-2.5 text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                  <th className="px-4 py-2.5 text-end">{lang === 'ar' ? 'تسديد (IQD)' : 'Record Pay'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {installments.map((ins) => {
                  const due = Math.max(0, ins.amount_iqd - ins.paid_iqd);
                  return (
                    <tr key={ins.id}>
                      <td className="px-4 py-2.5">
                        <div className="font-semibold">{lang === 'ar' ? ins.full_name_ar : ins.full_name_en}</div>
                        <div className="font-mono-num text-slate-500">{ins.university_student_id}</div>
                      </td>
                      <td className="px-4 py-2.5">{lang === 'ar' ? ins.title_ar : ins.title_en}</td>
                      <td className="px-4 py-2.5 font-mono-num">{ins.due_date}</td>
                      <td className="px-4 py-2.5 text-end font-mono-num font-bold text-amber-700">{formatIQD(due, lang)}</td>
                      <td className="px-4 py-2.5"><StatusText status={ins.status} lang={lang} /></td>
                      <td className="px-4 py-2.5 text-end">
                        {due > 0 ? (
                          <div className="inline-flex items-center gap-1.5">
                            <input
                              type="number"
                              min={1000}
                              max={due}
                              placeholder={String(due)}
                              value={instPayAmounts[ins.id] ?? ''}
                              onChange={(e) => setInstPayAmounts({ ...instPayAmounts, [ins.id]: e.target.value })}
                              className="w-28 px-2 py-1 border border-slate-300 rounded font-mono-num text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => void handlePayInstallment(ins)}
                              className="px-2.5 py-1 bg-[#0F2744] text-white rounded font-semibold"
                            >
                              {lang === 'ar' ? 'دفع' : 'Pay'}
                            </button>
                          </div>
                        ) : (
                          <span className="text-emerald-700 font-semibold">✓</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // =====================================
  // SUPPORT AGENT / ADMIN DASHBOARD
  // =====================================
  const c = summary.appCounts || {};
  const ft = summary.financeTotals || {};
  const totalTickets = (summary.departmentWorkload || []).reduce((acc: number, d: any) => acc + (d.total_tickets || 0), 0);

  return (
    <div className="space-y-6">
      {renderStaffToolbar(
        user.role === 'admin' ? 'إدارة النظام والتحليلات الشاملة' : 'لوحة فريق الدعم والاستجابة',
        user.role === 'admin' ? 'System Administration & Analytics' : 'Support Operations Overview'
      )}

      {/* Admin Sub-Navigation */}
      {user.role === 'admin' && (
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
          {[
            { id: 'analytics', ar: 'التحليلات العامة', en: 'Analytics', icon: BarChart3 },
            { id: 'programs', ar: 'الكليات والبرامج (٣٠)', en: 'Colleges & Programs', icon: GraduationCap },
            { id: 'policies', ar: 'سياسات التخفيض', en: 'Discount Policies', icon: Settings },
            { id: 'years', ar: 'الأعوام الدراسية', en: 'Academic Years', icon: Calendar },
            { id: 'knowledge', ar: 'قاعدة معرفة المساعد', en: 'Chatbot Knowledge', icon: BookOpen },
            { id: 'excel', ar: 'Excel والنسخ الاحتياطي', en: 'Excel & Backup', icon: Database },
            { id: 'audit', ar: 'سجل التدقيق الأمني', en: 'Audit Logs', icon: Shield },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = adminTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setAdminTab(tab.id as any)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  active ? 'bg-white text-[#0F2744] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? tab.ar : tab.en}</span>
              </button>
            );
          })}
        </div>
      )}

      {actionMsg && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-md text-xs font-semibold text-emerald-800">
          {actionMsg}
        </div>
      )}
      {errorMsg && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-md text-xs font-semibold text-red-800">
          {errorMsg}
        </div>
      )}

      {/* ANALYTICS TAB */}
      {(adminTab === 'analytics' || user.role === 'support') && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">{lang === 'ar' ? 'الكليات / البرامج' : 'Colleges / Programs'}</div>
              <div className="text-xl font-bold font-mono-num text-[#0F2744] mt-1">
                {summary.totalColleges || 12} / {summary.totalPrograms || 30}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">{lang === 'ar' ? 'إجمالي الطلبة' : 'Total Students'}</div>
              <div className="text-2xl font-bold font-mono-num text-[#0F2744] mt-1">{summary.totalStudents}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">{lang === 'ar' ? 'طلبات التخفيض' : 'Discount Applications'}</div>
              <div className="text-2xl font-bold font-mono-num text-[#0F2744] mt-1">{c.total || 0}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">{lang === 'ar' ? 'معتمدة / مرفوضة' : 'Approved / Rejected'}</div>
              <div className="text-lg font-bold font-mono-num mt-1">
                <span className="text-emerald-700">{c.approved || 0}</span>
                <span className="text-slate-400 mx-1">/</span>
                <span className="text-red-700">{c.rejected || 0}</span>
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">{lang === 'ar' ? 'إجمالي التخفيضات الممنوحة' : 'Total Discounts IQD'}</div>
              <div className="text-base font-bold font-mono-num text-emerald-700 mt-1">{formatIQD(ft.total_discount_iqd, lang)}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">{lang === 'ar' ? 'حجم تذاكر الدعم' : 'Support Tickets'}</div>
              <div className="text-2xl font-bold font-mono-num text-amber-700 mt-1">{totalTickets}</div>
            </div>
          </div>

          {/* Breakdowns & Monthly Chart */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-bold text-[#0F2744]">
                {lang === 'ar' ? 'التخفيضات حسب الفئة المعتمدة' : 'Discounts by Category'}
              </h3>
              <div className="space-y-2.5">
                {(summary.byCategory || []).map((row: any, idx: number) => (
                  <div key={idx} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-800 truncate">{lang === 'ar' ? row.category_ar : row.category_en}</span>
                      <span className="font-mono-num text-slate-600 shrink-0">
                        {row.application_count} · {formatIQD(row.total_discount_iqd, lang)}
                      </span>
                    </div>
                    <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-[#0F2744] h-full"
                        style={{ width: `${Math.min(100, (row.application_count / Math.max(1, c.total || 1)) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-bold text-[#0F2744]">
                {lang === 'ar' ? 'أداء أقسام الدعم وزمن الاستجابة' : 'Support Workload & Employee Response Times'}
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 text-start">{lang === 'ar' ? 'القسم' : 'Department'}</th>
                      <th className="px-3 py-2 text-end">{lang === 'ar' ? 'قيد الانتظار' : 'Waiting'}</th>
                      <th className="px-3 py-2 text-end">{lang === 'ar' ? 'محلولة' : 'Resolved'}</th>
                      <th className="px-3 py-2 text-end">{lang === 'ar' ? 'متوسط الرد (دقيقة)' : 'Avg Resp (min)'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {(summary.departmentWorkload || []).map((d: any) => (
                      <tr key={d.code}>
                        <td className="px-3 py-2 font-medium text-slate-900">{lang === 'ar' ? d.name_ar : d.name_en}</td>
                        <td className="px-3 py-2 text-end font-mono-num text-amber-700">{d.waiting_count || 0}</td>
                        <td className="px-3 py-2 text-end font-mono-num text-emerald-700">{d.resolved_count || 0}</td>
                        <td className="px-3 py-2 text-end font-mono-num">{d.avg_first_response_mins ?? '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* By College & Monthly Trend */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-bold text-[#0F2744]">
                {lang === 'ar' ? 'الطلبات حسب الكلية (١٢ كلية)' : 'Applications by College (12 Colleges)'}
              </h3>
              <div className="divide-y divide-slate-200 text-xs max-h-64 overflow-y-auto">
                {(summary.byCollege || []).map((col: any, idx: number) => (
                  <div key={idx} className="py-2 flex items-center justify-between">
                    <span className="font-medium text-slate-800">{lang === 'ar' ? col.college_ar : col.college_en}</span>
                    <span className="font-mono-num text-slate-600">
                      {col.application_count} ({col.approved_count || 0} {lang === 'ar' ? 'معتمد' : 'approved'})
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-bold text-[#0F2744]">
                {lang === 'ar' ? 'التوزيع الشهري والسنوي للطلبات' : 'Monthly & Annual Application Trend'}
              </h3>
              <div className="space-y-2 text-xs">
                {(summary.monthlyStats || []).map((m: any) => (
                  <div key={m.month} className="flex items-center gap-3">
                    <span className="w-20 font-mono-num text-slate-600">{m.month}</span>
                    <div className="flex-1 bg-slate-100 h-3 rounded-full overflow-hidden">
                      <div className="bg-[#0F2744] h-full" style={{ width: `${Math.min(100, m.count * 12)}%` }} />
                    </div>
                    <span className="w-16 text-end font-mono-num font-semibold">{m.count}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ADMIN: 12 COLLEGES & 30 ACADEMIC PROGRAMS */}
      {user.role === 'admin' && adminTab === 'programs' && (
        <div className="space-y-4">
          <form onSubmit={handleCreateProgram} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-[#0F2744]">
              {lang === 'ar' ? 'إضافة برنامج دراسي جديد (إدارة الكليات والبرامج)' : 'Add Academic Program'}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <select
                value={newProg.college_id}
                onChange={(e) => setNewProg({ ...newProg, college_id: Number(e.target.value) })}
                className="px-3 py-2 border border-slate-300 rounded-md bg-white"
              >
                {colleges.map((col) => (
                  <option key={col.id} value={col.id}>{lang === 'ar' ? col.name_ar : col.name_en}</option>
                ))}
              </select>
              <input
                required
                placeholder="CODE (e.g. CSIT-DS)"
                value={newProg.program_code}
                onChange={(e) => setNewProg({ ...newProg, program_code: e.target.value })}
                className="px-3 py-2 border border-slate-300 rounded-md font-mono-num"
              />
              <input
                required
                placeholder={lang === 'ar' ? 'اسم البرنامج بالعربية' : 'Program Name (AR)'}
                value={newProg.program_name_ar}
                onChange={(e) => setNewProg({ ...newProg, program_name_ar: e.target.value })}
                className="px-3 py-2 border border-slate-300 rounded-md"
              />
              <input
                required
                placeholder={lang === 'ar' ? 'اسم البرنامج بالإنجليزية' : 'Program Name (EN)'}
                value={newProg.program_name_en}
                onChange={(e) => setNewProg({ ...newProg, program_name_en: e.target.value })}
                className="px-3 py-2 border border-slate-300 rounded-md"
              />
              <select
                value={newProg.study_type_availability}
                onChange={(e) => setNewProg({ ...newProg, study_type_availability: e.target.value })}
                className="px-3 py-2 border border-slate-300 rounded-md bg-white"
              >
                <option value="both">{lang === 'ar' ? 'صباحي + مسائي' : 'Morning & Evening'}</option>
                <option value="morning">{lang === 'ar' ? 'صباحي فقط' : 'Morning Only'}</option>
                <option value="evening">{lang === 'ar' ? 'مسائي فقط' : 'Evening Only'}</option>
              </select>
              <input
                type="number"
                placeholder={lang === 'ar' ? 'قسط الصباحي (IQD)' : 'Morning Tuition (IQD)'}
                value={newProg.tuition_morning_iqd}
                onChange={(e) => setNewProg({ ...newProg, tuition_morning_iqd: e.target.value })}
                className="px-3 py-2 border border-slate-300 rounded-md font-mono-num"
              />
              <input
                type="number"
                placeholder={lang === 'ar' ? 'قسط المسائي (IQD)' : 'Evening Tuition (IQD)'}
                value={newProg.tuition_evening_iqd}
                onChange={(e) => setNewProg({ ...newProg, tuition_evening_iqd: e.target.value })}
                className="px-3 py-2 border border-slate-300 rounded-md font-mono-num"
              />
              <button type="submit" className="px-4 py-2 bg-[#0F2744] text-white font-semibold rounded-md">
                {lang === 'ar' ? 'إضافة البرنامج' : 'Create Program'}
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-start">{lang === 'ar' ? 'الرمز' : 'Code'}</th>
                  <th className="px-4 py-3 text-start">{lang === 'ar' ? 'الكلية' : 'College'}</th>
                  <th className="px-4 py-3 text-start">{lang === 'ar' ? 'البرنامج الأكاديمي' : 'Program'}</th>
                  <th className="px-4 py-3 text-start">{lang === 'ar' ? 'الدراسة' : 'Study'}</th>
                  <th className="px-4 py-3 text-end">{lang === 'ar' ? 'القسط الصباحي' : 'Morning IQD'}</th>
                  <th className="px-4 py-3 text-start">{lang === 'ar' ? 'تصنيف البيانات' : 'Classification'}</th>
                  <th className="px-4 py-3 text-end">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {programs.map((pr) => (
                  <tr key={pr.id}>
                    <td className="px-4 py-2.5 font-mono-num font-bold text-[#0F2744]">{pr.program_code}</td>
                    <td className="px-4 py-2.5 text-slate-600">{lang === 'ar' ? pr.college_name_ar : pr.college_name_en}</td>
                    <td className="px-4 py-2.5 font-semibold text-slate-900">{lang === 'ar' ? pr.program_name_ar : pr.program_name_en}</td>
                    <td className="px-4 py-2.5">{pr.study_type_availability}</td>
                    <td className="px-4 py-2.5 text-end font-mono-num">{formatIQD(pr.tuition_morning_iqd, lang)}</td>
                    <td className="px-4 py-2.5 font-mono-num text-[11px] text-amber-800">{pr.data_classification}</td>
                    <td className="px-4 py-2.5 text-end">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/admin/programs/${pr.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ is_active: pr.is_active ? false : true }),
                          });
                          onRefreshMeta();
                          loadAll();
                        }}
                        className={`px-2.5 py-1 rounded font-semibold ${pr.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}
                      >
                        {pr.is_active ? (lang === 'ar' ? 'مفعل' : 'Active') : (lang === 'ar' ? 'معطل' : 'Disabled')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ADMIN: EXCEL IMPORT/EXPORT & DB BACKUP/RESTORE */}
      {user.role === 'admin' && adminTab === 'excel' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Excel Import */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#0F2744] flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4" />
                <span>{lang === 'ar' ? 'استيراد بيانات الطلبة من Excel (.xlsx)' : 'Import Students from Excel (.xlsx)'}</span>
              </h3>
              <button
                type="button"
                onClick={() =>
                  void downloadAuthenticatedFile('/api/admin/import/template.xlsx', 'UniFees-Students-Template.xlsx')
                }
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-[#0F2744] font-semibold rounded-md"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'تنزيل القالب' : 'Template .xlsx'}</span>
              </button>
            </div>
            <p className="text-slate-600">
              {lang === 'ar'
                ? 'ارفع ملف .xlsx للمعاينة الفورية واكتشاف تكرار الأرقام الجامعية أو أخطاء الأعمدة قبل الحفظ النهائي.'
                : 'Upload an .xlsx workbook to preview and validate duplicate Student IDs, colleges, and tuition values before committing.'}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="file"
                accept=".xlsx"
                onChange={(e) => {
                  setImportFile(e.target.files?.[0] || null);
                  setImportPreview(null);
                }}
                className="text-xs"
              />
              <button
                type="button"
                disabled={!importFile}
                onClick={handlePreviewExcel}
                className="px-3.5 py-2 bg-[#0F2744] disabled:opacity-50 text-white font-semibold rounded-md"
              >
                {lang === 'ar' ? 'معاينة وفحص الملف' : 'Preview & Validate'}
              </button>
            </div>

            {importPreview && (
              <div className="space-y-3 border-t border-slate-200 pt-3">
                <div className="flex items-center justify-between font-semibold">
                  <span>
                    {lang === 'ar'
                      ? `الإجمالي: ${importPreview.summary.total} · صالح: ${importPreview.summary.valid} · أخطاء: ${importPreview.summary.invalid}`
                      : `Total: ${importPreview.summary.total} · Valid: ${importPreview.summary.valid} · Errors: ${importPreview.summary.invalid}`}
                  </span>
                  {importPreview.summary.valid > 0 && (
                    <button
                      type="button"
                      onClick={handleCommitExcel}
                      className="px-3.5 py-1.5 bg-emerald-700 text-white rounded-md"
                    >
                      {lang === 'ar' ? `اعتماد واستيراد (${importPreview.summary.valid})` : `Commit (${importPreview.summary.valid} Valid)`}
                    </button>
                  )}
                </div>
                <div className="max-h-56 overflow-y-auto border border-slate-200 rounded divide-y divide-slate-200">
                  {importPreview.rows.map((r: any) => (
                    <div key={r.rowNumber} className="px-3 py-2 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-mono-num font-bold">#{r.rowNumber}</span> {r.university_student_id} — {r.full_name_ar}
                      </div>
                      <span className={r.valid ? 'text-emerald-700 font-semibold' : 'text-red-700'}>
                        {r.valid ? 'OK ✓' : r.errors.join(', ')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Database Backup & Restore */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 text-xs">
            <h3 className="text-sm font-bold text-[#0F2744] flex items-center gap-2">
              <Database className="w-4 h-4" />
              <span>{lang === 'ar' ? 'النسخ الاحتياطي والاستعادة لقاعدة البيانات (SQLite)' : 'Database Backup & Controlled Restore'}</span>
            </h3>
            <p className="text-slate-600">
              {lang === 'ar'
                ? 'يمكن للمدير تحميل نسخة احتياطية كاملة من قاعدة البيانات أو استعادة نسخة موثوقة مع أخذ نسخة أمان تلقائية قبل الاستبدال.'
                : 'Download a full SQLite snapshot backup or restore from a validated .db backup (an automatic pre-restore safety backup is created first).'}
            </p>
            <button
              type="button"
              onClick={() =>
                void downloadAuthenticatedFile('/api/admin/backup', `unifees-backup-${new Date().toISOString().slice(0, 10)}.db`)
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F2744] text-white font-semibold rounded-md"
            >
              <Download className="w-4 h-4" />
              <span>{lang === 'ar' ? 'تنزيل نسخة احتياطية (.db)' : 'Download Database Backup (.db)'}</span>
            </button>

            <div className="border-t border-slate-200 pt-4 space-y-2">
              <div className="font-bold text-slate-800">{lang === 'ar' ? 'استعادة من ملف نسخة احتياطية (.db)' : 'Restore from .db Backup File'}</div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="file"
                  accept=".db,.sqlite,.sqlite3"
                  onChange={(e) => setRestoreFile(e.target.files?.[0] || null)}
                  className="text-xs"
                />
                <button
                  type="button"
                  disabled={!restoreFile}
                  onClick={handleRestoreDatabase}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-amber-700 disabled:opacity-50 text-white font-semibold rounded-md"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'استعادة القاعدة الآن' : 'Restore Database'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ADMIN: DYNAMIC POLICIES ENGINE */}
      {user.role === 'admin' && adminTab === 'policies' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-[#0F2744]">
              {lang === 'ar' ? 'إدارة سياسات وضوابط التخفيض الديناميكية' : 'Dynamic Discount Policy Versions'}
            </h3>
            <button
              type="button"
              onClick={() => setShowPolicyForm(!showPolicyForm)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F2744] rounded-md"
            >
              <Plus className="w-4 h-4" />
              <span>{lang === 'ar' ? 'إضافة سياسة تخفيض جديدة' : 'Create New Policy'}</span>
            </button>
          </div>

          {showPolicyForm && (
            <form onSubmit={handleCreatePolicy} className="bg-white border border-slate-200 rounded-lg p-5 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <input required placeholder="CODE (e.g. ORPHAN_SUPPORT)" value={newPolicy.code} onChange={(e) => setNewPolicy({ ...newPolicy, code: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-md font-mono-num" />
              <input required placeholder={lang === 'ar' ? 'اسم الفئة بالعربية' : 'Category Name (AR)'} value={newPolicy.category_ar} onChange={(e) => setNewPolicy({ ...newPolicy, category_ar: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-md" />
              <input required placeholder={lang === 'ar' ? 'اسم الفئة بالإنجليزية' : 'Category Name (EN)'} value={newPolicy.category_en} onChange={(e) => setNewPolicy({ ...newPolicy, category_en: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-md" />
              <select value={newPolicy.academic_year_id} onChange={(e) => setNewPolicy({ ...newPolicy, academic_year_id: Number(e.target.value) })} className="px-3 py-2 border border-slate-300 rounded-md">
                {academicYears.map((y) => <option key={y.id} value={y.id}>{y.code}</option>)}
              </select>
              <select value={newPolicy.discount_type} onChange={(e) => setNewPolicy({ ...newPolicy, discount_type: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-md">
                <option value="percentage">{lang === 'ar' ? 'نسبة مئوية (%)' : 'Percentage (%)'}</option>
                <option value="fixed">{lang === 'ar' ? 'مبلغ ثابت (IQD)' : 'Fixed Amount (IQD)'}</option>
              </select>
              <input required type="number" placeholder="Value (% or IQD)" value={newPolicy.discount_value} onChange={(e) => setNewPolicy({ ...newPolicy, discount_value: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-md font-mono-num" />
              <input required type="number" placeholder="Max Cap IQD" value={newPolicy.max_discount_iqd} onChange={(e) => setNewPolicy({ ...newPolicy, max_discount_iqd: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-md font-mono-num" />
              <input required placeholder={lang === 'ar' ? 'الشروط بالعربية' : 'Conditions (AR)'} value={newPolicy.eligibility_conditions_ar} onChange={(e) => setNewPolicy({ ...newPolicy, eligibility_conditions_ar: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-md" />
              <input required placeholder={lang === 'ar' ? 'الشروط بالإنجليزية' : 'Conditions (EN)'} value={newPolicy.eligibility_conditions_en} onChange={(e) => setNewPolicy({ ...newPolicy, eligibility_conditions_en: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-md" />
              <input required placeholder={lang === 'ar' ? 'عنوان المستمسك المطلوب (AR)' : 'Required Doc Title (AR)'} value={newPolicy.doc_title_ar} onChange={(e) => setNewPolicy({ ...newPolicy, doc_title_ar: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-md" />
              <input required placeholder={lang === 'ar' ? 'عنوان المستمسك المطلوب (EN)' : 'Required Doc Title (EN)'} value={newPolicy.doc_title_en} onChange={(e) => setNewPolicy({ ...newPolicy, doc_title_en: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-md" />
              <button type="submit" className="px-4 py-2 bg-emerald-700 text-white font-semibold rounded-md">
                {lang === 'ar' ? 'حفظ ونشر السياسة' : 'Save & Publish Policy'}
              </button>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-start">{lang === 'ar' ? 'الفئة' : 'Category'}</th>
                  <th className="px-4 py-3 text-start">{lang === 'ar' ? 'العام الدراسي' : 'Academic Year'}</th>
                  <th className="px-4 py-3 text-start">{lang === 'ar' ? 'النسخة' : 'Version'}</th>
                  <th className="px-4 py-3 text-start">{lang === 'ar' ? 'القيمة' : 'Value'}</th>
                  <th className="px-4 py-3 text-start">{lang === 'ar' ? 'الحد الأقصى' : 'Max Cap'}</th>
                  <th className="px-4 py-3 text-start">{lang === 'ar' ? 'الفترة' : 'Window'}</th>
                  <th className="px-4 py-3 text-end">{lang === 'ar' ? 'تفعيل' : 'Active'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {policies.map((pv) => (
                  <tr key={pv.id}>
                    <td className="px-4 py-3 font-semibold text-slate-900">{lang === 'ar' ? pv.category_ar : pv.category_en}</td>
                    <td className="px-4 py-3 font-mono-num">{pv.academic_year_code}</td>
                    <td className="px-4 py-3 font-mono-num">v{pv.version_number}</td>
                    <td className="px-4 py-3 font-mono-num font-bold text-emerald-700">
                      {pv.discount_type === 'percentage' ? `${pv.discount_value}%` : formatIQD(pv.discount_value, lang)}
                    </td>
                    <td className="px-4 py-3 font-mono-num">{formatIQD(pv.max_discount_iqd, lang)}</td>
                    <td className="px-4 py-3 font-mono-num text-slate-500">{pv.open_date} → {pv.close_date}</td>
                    <td className="px-4 py-3 text-end">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/admin/policies/${pv.policy_id}/toggle`, { method: 'PATCH' });
                          loadAll();
                        }}
                        className={`px-2.5 py-1 rounded-md font-semibold ${
                          pv.policy_is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {pv.policy_is_active ? (lang === 'ar' ? 'مفعل' : 'Active') : (lang === 'ar' ? 'معطل' : 'Disabled')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ADMIN: ACADEMIC YEARS */}
      {user.role === 'admin' && adminTab === 'years' && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <h3 className="text-base font-bold text-[#0F2744]">
            {lang === 'ar' ? 'إدارة الأعوام الدراسية' : 'Configurable Academic Years'}
          </h3>
          <form onSubmit={handleCreateYear} className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
            <input required placeholder="2027-2028" value={newYearCode} onChange={(e) => setNewYearCode(e.target.value)} className="px-3 py-2 border border-slate-300 rounded-md font-mono-num" />
            <input required placeholder={lang === 'ar' ? 'العام الدراسي بالعربية' : 'Arabic Label'} value={newYearAr} onChange={(e) => setNewYearAr(e.target.value)} className="px-3 py-2 border border-slate-300 rounded-md" />
            <input required placeholder={lang === 'ar' ? 'العام الدراسي بالإنجليزية' : 'English Label'} value={newYearEn} onChange={(e) => setNewYearEn(e.target.value)} className="px-3 py-2 border border-slate-300 rounded-md" />
            <button type="submit" className="px-4 py-2 bg-[#0F2744] text-white font-semibold rounded-md">
              {lang === 'ar' ? 'إضافة عام دراسي' : 'Add Academic Year'}
            </button>
          </form>
          <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg text-xs">
            {academicYears.map((y) => (
              <div key={y.id} className="px-4 py-3 flex items-center justify-between gap-4">
                <div>
                  <span className="font-mono-num font-bold text-[#0F2744]">{y.code}</span>
                  <span className="mx-2 text-slate-400">·</span>
                  <span>{lang === 'ar' ? y.label_ar : y.label_en}</span>
                </div>
                <div className="flex items-center gap-2">
                  {y.is_current ? (
                    <span className="font-semibold text-emerald-700">{lang === 'ar' ? 'العام الحالي' : 'Current Year'}</span>
                  ) : (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/admin/academic-years/${y.id}`, { method: 'PATCH', body: JSON.stringify({ is_current: true }) });
                        onRefreshMeta();
                        loadAll();
                      }}
                      className="px-3 py-1 bg-slate-100 hover:bg-slate-200 rounded-md font-semibold"
                    >
                      {lang === 'ar' ? 'تعيين كعام حالي' : 'Set Current'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ADMIN: CHATBOT KNOWLEDGE BASE */}
      {user.role === 'admin' && adminTab === 'knowledge' && (
        <div className="space-y-4">
          <form onSubmit={handleCreateKb} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-[#0F2744]">
              {lang === 'ar' ? 'إضافة مقالة إلى قاعدة معرفة مساعد UniFees' : 'Add Chatbot Knowledge Article'}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input required placeholder={lang === 'ar' ? 'العنوان بالعربية' : 'Title (AR)'} value={newKb.title_ar} onChange={(e) => setNewKb({ ...newKb, title_ar: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-md" />
              <input required placeholder={lang === 'ar' ? 'العنوان بالإنجليزية' : 'Title (EN)'} value={newKb.title_en} onChange={(e) => setNewKb({ ...newKb, title_en: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-md" />
              <textarea required rows={3} placeholder={lang === 'ar' ? 'المحتوى المعتمد بالعربية' : 'Approved Content (AR)'} value={newKb.content_ar} onChange={(e) => setNewKb({ ...newKb, content_ar: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-md" />
              <textarea required rows={3} placeholder={lang === 'ar' ? 'المحتوى المعتمد بالإنجليزية' : 'Approved Content (EN)'} value={newKb.content_en} onChange={(e) => setNewKb({ ...newKb, content_en: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-md" />
              <input placeholder={lang === 'ar' ? 'الكلمات المفتاحية (AR)' : 'Keywords (AR)'} value={newKb.keywords_ar} onChange={(e) => setNewKb({ ...newKb, keywords_ar: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-md" />
              <input placeholder={lang === 'ar' ? 'المرجع الرسمي' : 'Policy Reference'} value={newKb.policy_reference} onChange={(e) => setNewKb({ ...newKb, policy_reference: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-md" />
            </div>
            <button type="submit" className="px-4 py-2 bg-[#0F2744] text-white font-semibold rounded-md">
              {lang === 'ar' ? 'حفظ المقالة في قاعدة المعرفة' : 'Save Knowledge Article'}
            </button>
          </form>

          <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
            {kbArticles.map((art) => (
              <div key={art.id} className="p-4 flex items-start justify-between gap-4 text-xs">
                <div className="space-y-1">
                  <div className="font-bold text-slate-900">{lang === 'ar' ? art.title_ar : art.title_en}</div>
                  <p className="text-slate-600">{lang === 'ar' ? art.content_ar : art.content_en}</p>
                  <div className="text-slate-400">{art.policy_reference}</div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/api/admin/knowledge/${art.id}`, { method: 'DELETE' });
                    loadAll();
                  }}
                  className="px-3 py-1 text-red-700 bg-red-50 hover:bg-red-100 rounded-md font-semibold shrink-0"
                >
                  {lang === 'ar' ? 'حذف' : 'Delete'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ADMIN: AUDIT LOGS */}
      {user.role === 'admin' && adminTab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-3 text-start">{lang === 'ar' ? 'الوقت' : 'Timestamp'}</th>
                <th className="px-4 py-3 text-start">{lang === 'ar' ? 'الموظف' : 'Actor'}</th>
                <th className="px-4 py-3 text-start">{lang === 'ar' ? 'الدور' : 'Role'}</th>
                <th className="px-4 py-3 text-start">{lang === 'ar' ? 'الإجراء' : 'Action'}</th>
                <th className="px-4 py-3 text-start">{lang === 'ar' ? 'الهدف' : 'Target'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {(summary.auditLogs || []).map((log: any) => (
                <tr key={log.id}>
                  <td className="px-4 py-2.5 font-mono-num text-slate-500">{log.created_at}</td>
                  <td className="px-4 py-2.5 font-medium text-slate-900">{lang === 'ar' ? log.full_name_ar : log.full_name_en}</td>
                  <td className="px-4 py-2.5">{log.actor_role}</td>
                  <td className="px-4 py-2.5 font-mono-num text-[#0F2744] font-semibold">{log.action}</td>
                  <td className="px-4 py-2.5 font-mono-num text-slate-600">{log.target_type} #{log.target_id}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
