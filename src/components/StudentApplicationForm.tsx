import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  FileText,
  Printer,
  Save,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { apiFetch, downloadAuthenticatedFile, uploadWithProgress } from '../api';
import { formatIQD, IRAQ_GOVERNORATES } from '../i18n';
import type {
  AcademicYear,
  AuthUser,
  College,
  Department,
  EligibilityReport,
  Language,
  PolicyVersion,
  StudentApplication,
  StudentProfile,
  UploadedDocument,
} from '../types';

interface StudentApplicationFormProps {
  lang: Language;
  user: AuthUser;
  studentProfile: StudentProfile | null;
  academicYears: AcademicYear[];
  colleges: College[];
  departments: Department[];
  editingApplicationId?: number | null;
  onCompleted: (applicationId: number) => void;
  onCancel: () => void;
}

export function StudentApplicationForm({
  lang,
  user,
  studentProfile,
  academicYears,
  colleges,
  departments,
  editingApplicationId,
  onCompleted,
  onCancel,
}: StudentApplicationFormProps) {
  const currentYear = academicYears.find((y) => y.is_current) || academicYears[0];
  const [step, setStep] = useState(1);
  const [appId, setAppId] = useState<number | null>(editingApplicationId || null);
  const [policies, setPolicies] = useState<PolicyVersion[]>([]);
  const [uploadedDocs, setUploadedDocs] = useState<UploadedDocument[]>([]);
  const [eligibilityReport, setEligibilityReport] = useState<EligibilityReport | null>(null);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<Record<string, number>>({});
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [submittedReceipt, setSubmittedReceipt] = useState<{ referenceNumber: string; submittedAt: string } | null>(null);

  const [form, setForm] = useState({
    academic_year_id: studentProfile?.academic_year_id || currentYear?.id || 1,
    policy_id: null as number | null,
    policy_version_id: null as number | null,
    full_legal_name: user.full_name_ar || '',
    university_student_id: studentProfile?.university_student_id || '',
    national_id: studentProfile?.national_id || '',
    college_id: studentProfile?.college_id || colleges[0]?.id || null,
    department_id: studentProfile?.department_id || departments[0]?.id || null,
    academic_stage: studentProfile?.academic_stage || 1,
    study_type: (studentProfile?.study_type || 'morning') as 'morning' | 'evening',
    admission_channel: studentProfile?.admission_channel || 'القبول المركزي الأهلي',
    phone: user.phone || '',
    email: user.email || '',
    governorate: 'كربلاء المقدسة',
    city: '',
    district_neighborhood: '',
    residence_type: 'ملك',
    guardian_name: '',
    guardian_relation: 'الأب',
    guardian_phone: '',
    family_size: '',
    family_income_source: '',
    reason_for_application: '',
    previous_discount_history: 'لا يوجد تخفيض سابق',
    previous_academic_year_info: '',
    supporting_explanation: '',
    eligibility_answers: {} as Record<string, unknown>,
    declaration_accepted: false,
  });

  // Load existing application if editing a draft or needs_documents
  useEffect(() => {
    if (!editingApplicationId) return;
    apiFetch<{
      application: StudentApplication;
      uploadedDocuments: UploadedDocument[];
      eligibilityReport: EligibilityReport;
    }>(`/api/applications/${editingApplicationId}`).then((res) => {
      const a = res.application;
      setAppId(a.id);
      setUploadedDocs(res.uploadedDocuments || []);
      setEligibilityReport(res.eligibilityReport);
      setForm({
        academic_year_id: a.academic_year_id,
        policy_id: a.policy_id,
        policy_version_id: a.policy_version_id,
        full_legal_name: a.full_legal_name,
        university_student_id: a.university_student_id,
        national_id: a.national_id,
        college_id: a.college_id,
        department_id: a.department_id,
        academic_stage: a.academic_stage,
        study_type: a.study_type,
        admission_channel: a.admission_channel,
        phone: a.phone,
        email: a.email,
        governorate: a.governorate,
        city: a.city,
        district_neighborhood: a.district_neighborhood,
        residence_type: a.residence_type,
        guardian_name: a.guardian_name,
        guardian_relation: a.guardian_relation,
        guardian_phone: a.guardian_phone,
        family_size: a.family_size ? String(a.family_size) : '',
        family_income_source: a.family_income_source,
        reason_for_application: a.reason_for_application,
        previous_discount_history: a.previous_discount_history,
        previous_academic_year_info: a.previous_academic_year_info,
        supporting_explanation: a.supporting_explanation,
        eligibility_answers: (() => {
          try {
            return JSON.parse(a.eligibility_answers_json || '{}');
          } catch {
            return {};
          }
        })(),
        declaration_accepted: Boolean(a.declaration_accepted),
      });
    }).catch((err) => {
      setMessage({ type: 'error', text: err.message });
    });
  }, [editingApplicationId]);

  // Load policies applicable to the selected academic year
  useEffect(() => {
    if (!form.academic_year_id) return;
    apiFetch<{ policies: PolicyVersion[] }>(`/api/policies?academicYearId=${form.academic_year_id}`)
      .then((res) => {
        setPolicies(res.policies);
        if (res.policies.length > 0 && !res.policies.some((p) => p.id === form.policy_version_id)) {
          const first = res.policies[0];
          setForm((prev) => ({
            ...prev,
            policy_id: first.policy_id,
            policy_version_id: first.id,
          }));
        }
      })
      .catch(() => {});
  }, [form.academic_year_id]);

  const selectedPolicy = useMemo(
    () => policies.find((p) => p.id === form.policy_version_id) || null,
    [policies, form.policy_version_id]
  );

  const filteredDepartments = useMemo(
    () => departments.filter((d) => d.college_id === Number(form.college_id)),
    [departments, form.college_id]
  );

  const saveDraft = async (silent = false): Promise<number | null> => {
    setSaving(true);
    if (!silent) setMessage(null);
    try {
      const payload = {
        ...form,
        family_size: form.family_size ? Number(form.family_size) : null,
      };
      if (!appId) {
        const res = await apiFetch<{ id: number }>('/api/applications', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setAppId(res.id);
        if (!silent) {
          setMessage({
            type: 'success',
            text: lang === 'ar' ? 'تم حفظ المسودة بنجاح. يمكنك متابعة التقديم لاحقاً.' : 'Draft saved successfully.',
          });
        }
        return res.id;
      } else {
        const res = await apiFetch<{ ok: boolean; eligibilityReport: EligibilityReport }>(`/api/applications/${appId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setEligibilityReport(res.eligibilityReport);
        if (!silent) {
          setMessage({
            type: 'success',
            text: lang === 'ar' ? 'تم تحديث وحفظ مسودة الطلب بنجاح.' : 'Application draft updated.',
          });
        }
        return appId;
      }
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Save failed' });
      return null;
    } finally {
      setSaving(false);
    }
  };

  const runEligibilityCheck = async (targetAppId?: number) => {
    const id = targetAppId || (await saveDraft(true));
    if (!id) return;
    try {
      const res = await apiFetch<{ eligibilityReport: EligibilityReport }>(`/api/applications/${id}/eligibility-check`, {
        method: 'POST',
      });
      setEligibilityReport(res.eligibilityReport);
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message });
    }
  };

  const goToStep = async (nextStep: number) => {
    setMessage(null);
    if (nextStep >= 4) {
      const savedId = await saveDraft(true);
      if (savedId && nextStep === 5) {
        await runEligibilityCheck(savedId);
      }
    }
    setStep(nextStep);
  };

  const handleFileUpload = async (docCode: string, requirementId: number, file: File | null) => {
    if (!file) return;
    setMessage(null);

    const allowedExts = ['.pdf', '.jpg', '.jpeg', '.png'];
    const lowerName = file.name.toLowerCase();
    if (!allowedExts.some((ext) => lowerName.endsWith(ext))) {
      setMessage({
        type: 'error',
        text: lang === 'ar' ? 'يُسمح فقط بملفات PDF و JPG و JPEG و PNG.' : 'Only PDF, JPG, JPEG, and PNG files are allowed.',
      });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setMessage({
        type: 'error',
        text: lang === 'ar' ? 'حجم الملف يتجاوز الحد الأقصى (5 ميجابايت).' : 'File size exceeds the 5 MB limit.',
      });
      return;
    }

    const ensuredId = appId || (await saveDraft(true));
    if (!ensuredId) return;

    const formData = new FormData();
    formData.append('doc_code', docCode);
    formData.append('requirement_id', String(requirementId));
    formData.append('file', file);

    setUploadProgress((prev) => ({ ...prev, [docCode]: 10 }));
    try {
      const res = await uploadWithProgress<{ document: UploadedDocument }>(
        `/api/applications/${ensuredId}/documents`,
        formData,
        (pct) => setUploadProgress((prev) => ({ ...prev, [docCode]: pct }))
      );
      setUploadedDocs((prev) => [...prev.filter((d) => d.doc_code !== docCode), res.document]);
      setUploadProgress((prev) => {
        const copy = { ...prev };
        delete copy[docCode];
        return copy;
      });
      await runEligibilityCheck(ensuredId);
    } catch (err: any) {
      setUploadProgress((prev) => {
        const copy = { ...prev };
        delete copy[docCode];
        return copy;
      });
      setMessage({ type: 'error', text: err.message });
    }
  };

  const handleDeleteDocument = async (docId: number) => {
    if (!appId) return;
    try {
      await apiFetch(`/api/applications/${appId}/documents/${docId}`, { method: 'DELETE' });
      setUploadedDocs((prev) => prev.filter((d) => d.id !== docId));
      await runEligibilityCheck(appId);
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message });
    }
  };

  const handleFinalSubmit = async () => {
    setMessage(null);
    if (!form.declaration_accepted) {
      setMessage({
        type: 'error',
        text: lang === 'ar'
          ? 'يجب الموافقة على التعهد القانوني بصحة المعلومات قبل إرسال الطلب.'
          : 'You must accept the accuracy declaration before submitting.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const ensuredId = await saveDraft(true);
      if (!ensuredId) {
        setSubmitting(false);
        return;
      }
      const res = await apiFetch<{
        ok: boolean;
        referenceNumber: string;
        submittedAt: string;
        eligibilityReport: EligibilityReport;
      }>(`/api/applications/${ensuredId}/submit`, {
        method: 'POST',
        body: JSON.stringify({ declaration_accepted: true }),
      });
      setEligibilityReport(res.eligibilityReport);
      setSubmittedReceipt({ referenceNumber: res.referenceNumber, submittedAt: res.submittedAt });
    } catch (err: any) {
      if (err?.data?.eligibilityReport) {
        setEligibilityReport(err.data.eligibilityReport);
      }
      setMessage({
        type: 'error',
        text: lang === 'ar'
          ? 'تعذر إرسال الطلب: يرجى إكمال الحقول أو المستمسكات الإلزامية الموضحة أدناه.'
          : err.message || 'Cannot submit application.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const stepsMeta = [
    { num: 1, ar: 'معلومات الطالب', en: 'Student Info' },
    { num: 2, ar: 'العنوان والأسرة', en: 'Address & Family' },
    { num: 3, ar: 'طلب التخفيض', en: 'Discount Request' },
    { num: 4, ar: 'المستمسكات المطلوبة', en: 'Documents' },
    { num: 5, ar: 'المراجعة والإرسال', en: 'Review & Submit' },
  ];

  // Post-Submission Receipt View
  if (submittedReceipt && appId) {
    const col = colleges.find((c) => c.id === Number(form.college_id));
    const dept = departments.find((d) => d.id === Number(form.department_id));
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 space-y-6">
        <div id="printable-receipt" className="space-y-6">
          <div className="bg-[#0F2744] text-white p-6 rounded-lg flex items-center justify-between gap-4">
            <div>
              <p className="text-xs text-slate-300">
                {lang === 'ar' ? 'جامعة وارث الأنبياء (عليه السلام) — نظام UniFees' : 'University of Warith Al-Anbiyaa — UniFees'}
              </p>
              <h2 className="text-xl font-bold mt-1">
                {lang === 'ar' ? 'إيصال استلام طلب تخفيض الأقساط الدراسية' : 'Official Tuition Discount Application Receipt'}
              </h2>
            </div>
            <CheckCircle2 className="w-10 h-10 text-emerald-400 shrink-0" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border border-slate-200 rounded-lg p-5 bg-slate-50">
            <div>
              <div className="text-xs text-slate-500">{lang === 'ar' ? 'الرقم المرجعي للطلب' : 'Reference Number'}</div>
              <div className="text-base font-bold font-mono-num text-[#0F2744] mt-0.5">{submittedReceipt.referenceNumber}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">{lang === 'ar' ? 'تاريخ ووقت التقديم' : 'Submission Timestamp'}</div>
              <div className="text-sm font-semibold font-mono-num text-slate-800 mt-0.5">{submittedReceipt.submittedAt}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">{lang === 'ar' ? 'الحالة الحالية' : 'Current Status'}</div>
              <div className="text-sm font-semibold text-amber-700 mt-0.5">
                {lang === 'ar' ? 'مقدم — بانتظار التدقيق' : 'Submitted — Pending Verification'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm border border-slate-200 rounded-lg p-5">
            <div>
              <span className="text-slate-500">{lang === 'ar' ? 'الاسم الكامل:' : 'Full Name:'}</span>{' '}
              <span className="font-semibold text-slate-900">{form.full_legal_name}</span>
            </div>
            <div>
              <span className="text-slate-500">{lang === 'ar' ? 'الرقم الجامعي:' : 'Student ID:'}</span>{' '}
              <span className="font-semibold font-mono-num text-slate-900">{form.university_student_id}</span>
            </div>
            <div>
              <span className="text-slate-500">{lang === 'ar' ? 'الكلية والقسم:' : 'College & Dept:'}</span>{' '}
              <span className="font-semibold text-slate-900">
                {lang === 'ar' ? `${col?.name_ar || ''} — ${dept?.name_ar || ''}` : `${col?.name_en || ''} — ${dept?.name_en || ''}`}
              </span>
            </div>
            <div>
              <span className="text-slate-500">{lang === 'ar' ? 'فئة التخفيض:' : 'Discount Category:'}</span>{' '}
              <span className="font-semibold text-slate-900">
                {lang === 'ar' ? selectedPolicy?.category_ar : selectedPolicy?.category_en}
              </span>
            </div>
            <div>
              <span className="text-slate-500">{lang === 'ar' ? 'التقدير الأولي:' : 'Preliminary Estimate:'}</span>{' '}
              <span className="font-semibold font-mono-num text-[#0F2744]">
                {formatIQD(eligibilityReport?.estimatedDiscountIqd || 0, lang)}
              </span>
            </div>
            <div>
              <span className="text-slate-500">{lang === 'ar' ? 'عدد المستمسكات المرفقة:' : 'Attached Documents:'}</span>{' '}
              <span className="font-semibold font-mono-num text-slate-900">{uploadedDocs.length}</span>
            </div>
          </div>

          <p className="text-xs text-slate-500 border-t border-slate-200 pt-3">
            {lang === 'ar'
              ? 'هذا الإيصال يثبت استلام الطلب إلكترونياً ولا يُعد قراراً نهائياً بالتخفيض إلا بعد مصادقة اللجان المختصة.'
              : 'This receipt confirms electronic submission only. Final approval requires review by authorized university committees.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200 no-print">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F2744] hover:bg-[#173861] rounded-md"
            >
              <Printer className="w-4 h-4" />
              <span>{lang === 'ar' ? 'طباعة الإيصال الرسمي' : 'Print Official Receipt'}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                void downloadAuthenticatedFile(
                  `/api/applications/${appId}/receipt.pdf`,
                  `UniFees-Receipt-${submittedReceipt.referenceNumber}.pdf`
                )
              }
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0F2744] bg-slate-100 hover:bg-slate-200 rounded-md"
            >
              <Download className="w-4 h-4" />
              <span>{lang === 'ar' ? 'تنزيل إيصال PDF' : 'Download PDF Receipt'}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => onCompleted(appId)}
            className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md"
          >
            <span>{lang === 'ar' ? 'الانتقال إلى متابعة الطلب' : 'Go to Application Tracking'}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white border border-slate-200 rounded-lg">
      {/* Header & Progress */}
      <div className="px-6 py-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-[#0F2744]">
            {lang === 'ar'
              ? 'استمارة التقديم الرسمية لطلب تخفيض الأقساط الدراسية'
              : 'Official Tuition Discount Electronic Application'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {lang === 'ar'
              ? 'جامعة وارث الأنبياء (عليه السلام) · يمكنك حفظ المسودة في أي مرحلة والعودة لإكمالها'
              : 'University of Warith Al-Anbiyaa · Save draft anytime and resume later'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void saveDraft(false)}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0F2744] bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? (lang === 'ar' ? 'جارٍ الحفظ...' : 'Saving...') : (lang === 'ar' ? 'حفظ كمسودة' : 'Save Draft')}</span>
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="px-3.5 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 rounded-md whitespace-nowrap"
          >
            {lang === 'ar' ? 'إغلاق' : 'Close'}
          </button>
        </div>
      </div>

      {/* Stepper */}
      <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 overflow-x-auto">
        <div className="flex items-center justify-between min-w-[640px] gap-2">
          {stepsMeta.map((s) => {
            const active = step === s.num;
            const done = step > s.num;
            return (
              <button
                key={s.num}
                type="button"
                onClick={() => void goToStep(s.num)}
                className={`flex-1 flex items-center gap-2.5 px-3 py-2 rounded-md border text-start transition-colors ${
                  active
                    ? 'bg-[#0F2744] text-white border-[#0F2744]'
                    : done
                    ? 'bg-white text-emerald-700 border-emerald-300'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-full text-xs font-bold font-mono-num flex items-center justify-center shrink-0 ${
                    active
                      ? 'bg-white text-[#0F2744]'
                      : done
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {s.num}
                </span>
                <span className="text-xs font-semibold whitespace-nowrap">{lang === 'ar' ? s.ar : s.en}</span>
              </button>
            );
          })}
        </div>
      </div>

      {user.verification_status && user.verification_status !== 'verified' && (
        <div className="mx-6 mt-5 p-3.5 rounded-md border border-amber-300 bg-amber-50 text-amber-900 text-xs flex items-start gap-2.5">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
          <div>
            <div className="font-bold">
              {lang === 'ar'
                ? 'حسابك قيد توثيق شعبة التسجيل'
                : 'Account Pending Registration Verification'}
            </div>
            <p className="mt-0.5">
              {lang === 'ar'
                ? 'يمكنك تعبئة الاستمارة وحفظها كمسودة ورفع المستمسكات الآن، وسيتاح الإرسال الرسمي فور توثيق الحساب من شعبة التسجيل.'
                : 'You may fill the form, save drafts, and upload documents now. Final submission unlocks once Registration verifies your account.'}
            </p>
          </div>
        </div>
      )}

      {message && (
        <div
          className={`mx-6 mt-5 p-3.5 rounded-md border text-xs font-medium ${
            message.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {message.text}
        </div>
      )}

      <div className="p-6 space-y-6">
        {/* STEP 1: STUDENT INFO */}
        {step === 1 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === 'ar' ? 'الاسم القانوني الكامل (الرباعي واللقب) *' : 'Full Legal Name *'}
              </label>
              <input
                type="text"
                value={form.full_legal_name}
                onChange={(e) => setForm({ ...form, full_legal_name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === 'ar' ? 'الرقم الجامعي للطالب *' : 'University Student ID *'}
              </label>
              <input
                type="text"
                value={form.university_student_id}
                onChange={(e) => setForm({ ...form, university_student_id: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === 'ar' ? 'رقم البطاقة الوطنية الموحدة' : 'National ID Number'}
              </label>
              <input
                type="text"
                value={form.national_id}
                onChange={(e) => setForm({ ...form, national_id: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === 'ar' ? 'العام الدراسي *' : 'Academic Year *'}
              </label>
              <select
                value={form.academic_year_id}
                onChange={(e) => setForm({ ...form, academic_year_id: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              >
                {academicYears.filter((y) => y.is_active).map((y) => (
                  <option key={y.id} value={y.id}>
                    {lang === 'ar' ? y.label_ar : y.label_en}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === 'ar' ? 'الكلية *' : 'College *'}
              </label>
              <select
                value={form.college_id || ''}
                onChange={(e) => {
                  const cid = Number(e.target.value);
                  const firstDept = departments.find((d) => d.college_id === cid);
                  setForm({ ...form, college_id: cid, department_id: firstDept?.id || null });
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              >
                {colleges.map((c) => (
                  <option key={c.id} value={c.id}>
                    {lang === 'ar' ? c.name_ar : c.name_en}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === 'ar' ? 'القسم العلمي *' : 'Department *'}
              </label>
              <select
                value={form.department_id || ''}
                onChange={(e) => setForm({ ...form, department_id: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              >
                {filteredDepartments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {lang === 'ar' ? d.name_ar : d.name_en}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === 'ar' ? 'المرحلة الدراسية *' : 'Academic Stage *'}
              </label>
              <select
                value={form.academic_stage}
                onChange={(e) => setForm({ ...form, academic_stage: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              >
                {[1, 2, 3, 4, 5, 6].map((st) => (
                  <option key={st} value={st}>
                    {lang === 'ar' ? `المرحلة ${st}` : `Stage ${st}`}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === 'ar' ? 'نوع الدراسة *' : 'Study Type *'}
              </label>
              <select
                value={form.study_type}
                onChange={(e) => setForm({ ...form, study_type: e.target.value as 'morning' | 'evening' })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              >
                <option value="morning">{lang === 'ar' ? 'الدراسة الصباحية' : 'Morning Study'}</option>
                <option value="evening">{lang === 'ar' ? 'الدراسة المسائية' : 'Evening Study'}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === 'ar' ? 'قناة القبول *' : 'Admission Channel *'}
              </label>
              <select
                value={form.admission_channel}
                onChange={(e) => setForm({ ...form, admission_channel: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              >
                <option value="القبول المركزي الأهلي">{lang === 'ar' ? 'القبول المركزي الأهلي' : 'Central Private Admission'}</option>
                <option value="القبول المباشر المسائي">{lang === 'ar' ? 'القبول المباشر المسائي' : 'Direct Evening Admission'}</option>
                <option value="قناة ذوي الشهداء">{lang === 'ar' ? 'قناة ذوي الشهداء' : 'Martyrs Families Channel'}</option>
                <option value="قناة الأوائل والمتميزين">{lang === 'ar' ? 'قناة الأوائل والمتميزين' : 'Top Graduates Channel'}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === 'ar' ? 'رقم الهاتف *' : 'Phone Number *'}
              </label>
              <input
                type="text"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-md"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === 'ar' ? 'البريد الإلكتروني الجامعي / الشخصي *' : 'Email Address *'}
              </label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
          </div>
        )}

        {/* STEP 2: ADDRESS & FAMILY */}
        {step === 2 && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'المحافظة *' : 'Governorate *'}
                </label>
                <select
                  value={form.governorate}
                  onChange={(e) => setForm({ ...form, governorate: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                >
                  {IRAQ_GOVERNORATES.map((g) => (
                    <option key={g.ar} value={g.ar}>
                      {lang === 'ar' ? g.ar : g.en}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'المدينة / القضاء *' : 'City / District *'}
                </label>
                <input
                  type="text"
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'الحي / المحلة *' : 'Neighborhood *'}
                </label>
                <input
                  type="text"
                  value={form.district_neighborhood}
                  onChange={(e) => setForm({ ...form, district_neighborhood: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'نوع السكن الحالي *' : 'Current Residence Type *'}
                </label>
                <select
                  value={form.residence_type}
                  onChange={(e) => setForm({ ...form, residence_type: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                >
                  <option value="ملك">{lang === 'ar' ? 'ملك' : 'Owned'}</option>
                  <option value="إيجار">{lang === 'ar' ? 'إيجار' : 'Rented'}</option>
                  <option value="سكن عائلي">{lang === 'ar' ? 'سكن عائلي' : 'Family Residence'}</option>
                  <option value="أقسام داخلية">{lang === 'ar' ? 'أقسام داخلية' : 'University Dormitory'}</option>
                </select>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-5 space-y-4">
              <h3 className="text-sm font-bold text-[#0F2744]">
                {lang === 'ar' ? 'معلومات ولي الأمر والأسرة' : 'Guardian & Family Information'}
              </h3>
              <p className="text-xs text-slate-500">
                {lang === 'ar'
                  ? 'تُطلب معلومات الأسرة وحالة المعيل وفق فئة التخفيض المختارة في الخطوة التالية.'
                  : 'Guardian and household employment fields are enforced when required by your selected discount category.'}
              </p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'ar' ? 'اسم ولي الأمر' : 'Guardian Name'}
                  </label>
                  <input
                    type="text"
                    value={form.guardian_name}
                    onChange={(e) => setForm({ ...form, guardian_name: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'ar' ? 'صلة القرابة' : 'Relation'}
                  </label>
                  <input
                    type="text"
                    value={form.guardian_relation}
                    onChange={(e) => setForm({ ...form, guardian_relation: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'ar' ? 'هاتف ولي الأمر' : 'Guardian Phone'}
                  </label>
                  <input
                    type="text"
                    value={form.guardian_phone}
                    onChange={(e) => setForm({ ...form, guardian_phone: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              {(!selectedPolicy || selectedPolicy.family_info_required === 1) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {lang === 'ar' ? 'عدد أفراد الأسرة' : 'Family Size'}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={form.family_size}
                      onChange={(e) => setForm({ ...form, family_size: e.target.value })}
                      className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {lang === 'ar' ? 'عمل المعيل ومصدر الدخل' : 'Employment & Income Source'}
                    </label>
                    <input
                      type="text"
                      value={form.family_income_source}
                      onChange={(e) => setForm({ ...form, family_income_source: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* STEP 3: DISCOUNT REQUEST & ELIGIBILITY QUESTIONS */}
        {step === 3 && (
          <div className="space-y-5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-2">
                {lang === 'ar' ? 'اختر فئة التخفيض المعتمدة للعام الدراسي المختار *' : 'Select Approved Discount Category for Selected Academic Year *'}
              </label>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {policies.map((pv) => {
                  const isSel = form.policy_version_id === pv.id;
                  const valLabel = pv.discount_type === 'percentage'
                    ? `${pv.discount_value}%`
                    : formatIQD(pv.discount_value, lang);
                  return (
                    <button
                      key={pv.id}
                      type="button"
                      onClick={() =>
                        setForm({
                          ...form,
                          policy_id: pv.policy_id,
                          policy_version_id: pv.id,
                          eligibility_answers: {},
                        })
                      }
                      className={`p-4 rounded-lg border text-start transition-colors ${
                        isSel
                          ? 'border-[#0F2744] bg-slate-50 ring-1 ring-[#0F2744]'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-sm font-bold text-[#0F2744]">
                          {lang === 'ar' ? pv.category_ar : pv.category_en}
                        </span>
                        <span className="text-xs font-bold font-mono-num text-emerald-700 shrink-0">
                          {valLabel}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1.5 line-clamp-2">
                        {lang === 'ar' ? pv.eligibility_conditions_ar : pv.eligibility_conditions_en}
                      </p>
                      <div className="mt-2 text-[11px] text-slate-500 flex flex-wrap gap-2">
                        <span>{lang === 'ar' ? `الحد الأقصى: ${formatIQD(pv.max_discount_iqd, lang)}` : `Cap: ${formatIQD(pv.max_discount_iqd, lang)}`}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-num">{pv.open_date} → {pv.close_date}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {selectedPolicy && (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-2 text-xs text-slate-700">
                <div className="font-bold text-[#0F2744]">
                  {lang === 'ar' ? selectedPolicy.policy_reference_ar : selectedPolicy.policy_reference_en}
                </div>
                <div>{lang === 'ar' ? selectedPolicy.eligibility_conditions_ar : selectedPolicy.eligibility_conditions_en}</div>
                <div className="text-slate-500">
                  {lang === 'ar' ? `جهة المصادقة: ${selectedPolicy.approval_authority_ar}` : `Approval Authority: ${selectedPolicy.approval_authority_en}`}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'سبب التقديم الأساسي *' : 'Reason for Application *'}
                </label>
                <input
                  type="text"
                  value={form.reason_for_application}
                  onChange={(e) => setForm({ ...form, reason_for_application: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'سجل التخفيضات السابقة' : 'Previous Discount History'}
                </label>
                <input
                  type="text"
                  value={form.previous_discount_history}
                  onChange={(e) => setForm({ ...form, previous_discount_history: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'معلومات العام الدراسي السابق (النجاح / المعدل / المرحلة)' : 'Previous Academic-Year Info'}
                </label>
                <input
                  type="text"
                  value={form.previous_academic_year_info}
                  onChange={(e) => setForm({ ...form, previous_academic_year_info: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'شرح توضيحي داعم للطلب' : 'Supporting Explanation'}
                </label>
                <textarea
                  rows={3}
                  value={form.supporting_explanation}
                  onChange={(e) => setForm({ ...form, supporting_explanation: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
            </div>

            {/* Category-Specific Eligibility Questions */}
            {selectedPolicy && selectedPolicy.eligibility_questions.length > 0 && (
              <div className="border-t border-slate-200 pt-4 space-y-3">
                <h3 className="text-sm font-bold text-[#0F2744]">
                  {lang === 'ar' ? 'أسئلة التحقق الخاصة بالفئة المختارة' : 'Category-Specific Eligibility Questions'}
                </h3>
                {selectedPolicy.eligibility_questions.map((q) => {
                  const val = form.eligibility_answers[q.key];
                  return (
                    <div key={q.key} className="p-3.5 border border-slate-200 rounded-md space-y-2">
                      <div className="text-xs font-semibold text-slate-800">
                        {lang === 'ar' ? q.label_ar : q.label_en} {q.required ? '*' : ''}
                      </div>
                      {q.type === 'boolean' && (
                        <div className="flex items-center gap-4 text-xs">
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="radio"
                              name={`q_${q.key}`}
                              checked={val === true}
                              onChange={() =>
                                setForm({
                                  ...form,
                                  eligibility_answers: { ...form.eligibility_answers, [q.key]: true },
                                })
                              }
                            />
                            <span>{lang === 'ar' ? 'نعم' : 'Yes'}</span>
                          </label>
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="radio"
                              name={`q_${q.key}`}
                              checked={val === false}
                              onChange={() =>
                                setForm({
                                  ...form,
                                  eligibility_answers: { ...form.eligibility_answers, [q.key]: false },
                                })
                              }
                            />
                            <span>{lang === 'ar' ? 'كلا' : 'No'}</span>
                          </label>
                        </div>
                      )}
                      {q.type === 'text' && (
                        <input
                          type="text"
                          value={String(val || '')}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              eligibility_answers: { ...form.eligibility_answers, [q.key]: e.target.value },
                            })
                          }
                          className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md"
                        />
                      )}
                      {q.type === 'select' && (
                        <select
                          value={String(val || '')}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              eligibility_answers: { ...form.eligibility_answers, [q.key]: e.target.value },
                            })
                          }
                          className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md"
                        >
                          <option value="">{lang === 'ar' ? '-- اختر --' : '-- Select --'}</option>
                          {(lang === 'ar' ? q.options_ar : q.options_en)?.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* STEP 4: REQUIRED DOCUMENTS */}
        {step === 4 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#0F2744]">
                  {lang === 'ar'
                    ? 'المستمسكات المطلوبة حسب فئة التخفيض'
                    : 'Required Documents for Selected Discount Category'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {lang === 'ar'
                    ? 'الصيغ المدعومة: PDF, JPG, JPEG, PNG · الحد الأقصى 5 ميجابايت لكل ملف · تُحفظ الملفات في مخزن مؤمّن خارج المجلدات العامة.'
                    : 'Supported: PDF, JPG, JPEG, PNG · Max 5 MB per file · Stored securely outside public directories.'}
                </p>
              </div>
            </div>

            {!selectedPolicy ? (
              <p className="text-sm text-amber-700">
                {lang === 'ar' ? 'يرجى اختيار فئة التخفيض في الخطوة السابقة أولاً.' : 'Please select a discount category in Step 3 first.'}
              </p>
            ) : (
              <div className="space-y-3">
                {selectedPolicy.document_requirements.map((reqDoc) => {
                  const uploaded = uploadedDocs.find((d) => d.doc_code === reqDoc.doc_code);
                  const pct = uploadProgress[reqDoc.doc_code];
                  return (
                    <div key={reqDoc.id} className="p-4 border border-slate-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <FileText className="w-4 h-4 text-[#0F2744] shrink-0" />
                          <span className="text-sm font-bold text-slate-900">
                            {lang === 'ar' ? reqDoc.title_ar : reqDoc.title_en}
                          </span>
                          <span className={`text-xs font-semibold ${reqDoc.is_mandatory ? 'text-red-700' : 'text-slate-500'}`}>
                            {reqDoc.is_mandatory
                              ? (lang === 'ar' ? '(إلزامي)' : '(Mandatory)')
                              : (lang === 'ar' ? '(اختياري)' : '(Optional)')}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500">
                          {lang === 'ar' ? reqDoc.description_ar : reqDoc.description_en}
                        </p>
                        {pct !== undefined && (
                          <div className="w-48 bg-slate-200 h-1.5 rounded-full overflow-hidden mt-2">
                            <div className="bg-[#0F2744] h-full transition-all" style={{ width: `${pct}%` }} />
                          </div>
                        )}
                        {uploaded && (
                          <div className="flex items-center gap-2 text-xs text-emerald-700 font-medium pt-1">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>{uploaded.original_filename}</span>
                            <span className="font-mono-num text-slate-500">
                              ({Math.max(1, Math.round(uploaded.file_size_bytes / 1024))} KB)
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {uploaded && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                void downloadAuthenticatedFile(
                                  `/api/documents/${uploaded.id}/download`,
                                  uploaded.original_filename
                                )
                              }
                              className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                            >
                              {lang === 'ar' ? 'معاينة' : 'Download'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteDocument(uploaded.id)}
                              className="p-1.5 text-red-700 bg-red-50 hover:bg-red-100 rounded-md"
                              title={lang === 'ar' ? 'حذف' : 'Remove'}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                        <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F2744] hover:bg-[#173861] rounded-md cursor-pointer whitespace-nowrap">
                          <Upload className="w-3.5 h-3.5" />
                          <span>
                            {uploaded
                              ? (lang === 'ar' ? 'استبدال الملف' : 'Replace')
                              : (lang === 'ar' ? 'رفع المستمسك' : 'Upload File')}
                          </span>
                          <input
                            type="file"
                            accept=".pdf,.jpg,.jpeg,.png"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0] || null;
                              void handleFileUpload(reqDoc.doc_code, reqDoc.id, f);
                              e.target.value = '';
                            }}
                          />
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* STEP 5: SMART ELIGIBILITY & REVIEW & SUBMISSION */}
        {step === 5 && (
          <div className="space-y-6">
            {/* Smart Eligibility Assistant */}
            {eligibilityReport && (
              <div className="border border-slate-200 rounded-lg p-5 bg-slate-50 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-2.5">
                    {eligibilityReport.canSubmit ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
                    ) : (
                      <ShieldAlert className="w-5 h-5 text-red-700 shrink-0" />
                    )}
                    <div>
                      <h3 className="text-sm font-bold text-[#0F2744]">
                        {lang === 'ar' ? 'مساعد الأهلية الذكي (فحص ما قبل التقديم)' : 'Smart Eligibility Assistant (Pre-Submission Check)'}
                      </h3>
                      <p className="text-xs text-slate-600">
                        {eligibilityReport.canSubmit
                          ? (lang === 'ar' ? 'الاستمارة مكتملة وجاهزة للتقديم الرسمي.' : 'Application is complete and ready for official submission.')
                          : (lang === 'ar' ? 'يوجد نواقص تمنع الإرسال الرسمي حتى يتم استكمالها.' : 'Incomplete items must be resolved before submission.')}
                      </p>
                    </div>
                  </div>
                  <div className="text-end">
                    <div className="text-xs text-slate-500">{lang === 'ar' ? 'التخفيض الأولي المقدر' : 'Preliminary Estimated Discount'}</div>
                    <div className="text-base font-bold font-mono-num text-[#0F2744]">
                      {formatIQD(eligibilityReport.estimatedDiscountIqd, lang)}
                    </div>
                  </div>
                </div>

                {eligibilityReport.issues.length > 0 && (
                  <div className="space-y-2">
                    {eligibilityReport.issues.map((iss, idx) => (
                      <div
                        key={idx}
                        className={`p-3 rounded-md border text-xs flex items-start gap-2 ${
                          iss.severity === 'error'
                            ? 'bg-red-50 border-red-200 text-red-800'
                            : 'bg-amber-50 border-amber-200 text-amber-800'
                        }`}
                      >
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{lang === 'ar' ? iss.message_ar : iss.message_en}</span>
                      </div>
                    ))}
                  </div>
                )}

                {eligibilityReport.missingFields.length > 0 && (
                  <div className="text-xs text-red-700">
                    <span className="font-bold">{lang === 'ar' ? 'الحقول الناقصة:' : 'Missing fields:'}</span>{' '}
                    {eligibilityReport.missingFields.map((f) => (lang === 'ar' ? f.label_ar : f.label_en)).join(' · ')}
                  </div>
                )}

                {eligibilityReport.missingDocuments.length > 0 && (
                  <div className="text-xs text-red-700">
                    <span className="font-bold">{lang === 'ar' ? 'المستمسكات الناقصة:' : 'Missing mandatory documents:'}</span>{' '}
                    {eligibilityReport.missingDocuments.map((d) => (lang === 'ar' ? d.title_ar : d.title_en)).join(' · ')}
                  </div>
                )}

                <p className="text-[11px] text-slate-600 border-t border-slate-200 pt-2.5">
                  {lang === 'ar' ? eligibilityReport.disclaimer_ar : eligibilityReport.disclaimer_en}
                </p>
              </div>
            )}

            {/* Complete Application Summary */}
            <div className="border border-slate-200 rounded-lg divide-y divide-slate-200">
              <div className="px-5 py-3 bg-white flex items-center justify-between">
                <span className="text-sm font-bold text-[#0F2744]">
                  {lang === 'ar' ? 'ملخص بيانات الاستمارة' : 'Complete Application Summary'}
                </span>
                <div className="flex items-center gap-2 text-xs">
                  <button type="button" onClick={() => setStep(1)} className="text-[#0F2744] underline">
                    {lang === 'ar' ? 'تعديل ١' : 'Edit Step 1'}
                  </button>
                  <span aria-hidden="true">·</span>
                  <button type="button" onClick={() => setStep(2)} className="text-[#0F2744] underline">
                    {lang === 'ar' ? 'تعديل ٢' : 'Edit Step 2'}
                  </button>
                  <span aria-hidden="true">·</span>
                  <button type="button" onClick={() => setStep(3)} className="text-[#0F2744] underline">
                    {lang === 'ar' ? 'تعديل ٣' : 'Edit Step 3'}
                  </button>
                  <span aria-hidden="true">·</span>
                  <button type="button" onClick={() => setStep(4)} className="text-[#0F2744] underline">
                    {lang === 'ar' ? 'تعديل ٤' : 'Edit Step 4'}
                  </button>
                </div>
              </div>
              <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div><span className="text-slate-500">{lang === 'ar' ? 'الاسم:' : 'Name:'}</span> <strong>{form.full_legal_name}</strong></div>
                <div><span className="text-slate-500">{lang === 'ar' ? 'الرقم الجامعي:' : 'Student ID:'}</span> <strong className="font-mono-num">{form.university_student_id}</strong></div>
                <div><span className="text-slate-500">{lang === 'ar' ? 'البطاقة الوطنية:' : 'National ID:'}</span> <strong className="font-mono-num">{form.national_id || '-'}</strong></div>
                <div><span className="text-slate-500">{lang === 'ar' ? 'السكن:' : 'Address:'}</span> <strong>{form.governorate} - {form.city} - {form.district_neighborhood}</strong></div>
                <div><span className="text-slate-500">{lang === 'ar' ? 'فئة التخفيض:' : 'Category:'}</span> <strong>{lang === 'ar' ? selectedPolicy?.category_ar : selectedPolicy?.category_en}</strong></div>
                <div><span className="text-slate-500">{lang === 'ar' ? 'المستمسكات المرفوعة:' : 'Uploaded Docs:'}</span> <strong className="font-mono-num">{uploadedDocs.length}</strong></div>
              </div>
            </div>

            {/* Legal Declaration */}
            <label className="flex items-start gap-3 p-4 border border-slate-300 rounded-lg bg-white cursor-pointer">
              <input
                type="checkbox"
                checked={form.declaration_accepted}
                onChange={(e) => setForm({ ...form, declaration_accepted: e.target.checked })}
                className="mt-0.5 w-4 h-4"
              />
              <span className="text-xs text-slate-700 leading-relaxed">
                {lang === 'ar'
                  ? 'أتعهد بأن جميع البيانات والمستمسكات المرفقة في هذه الاستمارة صحيحة ومطابقة للوثائق الرسمية، وأتحمل المسؤولية القانونية والإدارية الكاملة بخلاف ذلك.'
                  : 'I hereby declare that all information and supporting documents submitted in this application are accurate and authentic, and I accept full administrative responsibility.'}
              </span>
            </label>
          </div>
        )}

        {/* Footer Navigation */}
        <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-4">
          <button
            type="button"
            disabled={step === 1}
            onClick={() => void goToStep(step - 1)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-md"
          >
            {lang === 'ar' ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
            <span>{lang === 'ar' ? 'السابق' : 'Previous'}</span>
          </button>

          {step < 5 ? (
            <button
              type="button"
              onClick={() => void goToStep(step + 1)}
              className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-[#0F2744] hover:bg-[#173861] rounded-md"
            >
              <span>{lang === 'ar' ? 'التالي' : 'Next Step'}</span>
              {lang === 'ar' ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting || !eligibilityReport?.canSubmit || !form.declaration_accepted}
              onClick={() => void handleFinalSubmit()}
              className="inline-flex items-center gap-2 px-6 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-md"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {submitting
                  ? (lang === 'ar' ? 'جارٍ الإرسال...' : 'Submitting...')
                  : (lang === 'ar' ? 'تأكيد وإرسال الطلب رسمياً' : 'Submit Official Application')}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
