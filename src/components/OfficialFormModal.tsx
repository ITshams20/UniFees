import { CheckCircle2, Download, FileCheck2, Printer, QrCode, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { apiFetch, downloadAuthenticatedFile } from '../api';
import { formatIQD } from '../i18n';
import type { ApplicationVersion, AuthUser, Language } from '../types';
import { PortalEmblem, StatusText } from './PortalEmblem';

interface OfficialFormModalProps {
  lang: Language;
  user: AuthUser;
  applicationId: number;
  onClose: () => void;
  onUpdated?: () => void;
}

export function OfficialFormModal({
  lang,
  user,
  applicationId,
  onClose,
  onUpdated,
}: OfficialFormModalProps) {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [verifyPreview, setVerifyPreview] = useState<any>(null);
  const [versionReason, setVersionReason] = useState('');
  const [savingVersion, setSavingVersion] = useState(false);

  const load = () => {
    setLoading(true);
    apiFetch(`/api/applications/${applicationId}/official-form`)
      .then((res) => setData(res))
      .catch((err) => setError(err.message || 'Could not load official form'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [applicationId]);

  const handlePublicVerifyCheck = async () => {
    if (!data?.application?.reference_number) return;
    try {
      const res = await fetch(`/api/verify/${encodeURIComponent(data.application.reference_number)}`);
      const json = await res.json();
      setVerifyPreview(json);
    } catch {
      setVerifyPreview({ verified: false });
    }
  };

  const handleCreateVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!versionReason.trim()) return;
    setSavingVersion(true);
    try {
      await apiFetch(`/api/applications/${applicationId}/versions`, {
        method: 'POST',
        body: JSON.stringify({ reason: versionReason.trim() }),
      });
      setVersionReason('');
      load();
      onUpdated?.();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSavingVersion(false);
    }
  };

  const app = data?.application;
  const baseTuition =
    app?.study_type === 'evening'
      ? Number(app?.annual_tuition_evening_iqd || data?.eligibilityReport?.baseTuitionIqd || 0)
      : Number(app?.annual_tuition_morning_iqd || data?.eligibilityReport?.baseTuitionIqd || 0);
  const discountVal =
    app?.approved_discount_iqd > 0
      ? Number(app.approved_discount_iqd)
      : Number(data?.eligibilityReport?.estimatedDiscountIqd || 0);
  const netTuition = Math.max(0, baseTuition - discountVal);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-4xl max-h-[94vh] flex flex-col overflow-hidden">
        {/* Modal Header (Hidden on Print) */}
        <div className="px-6 py-4 bg-[#0F2744] text-white flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-2.5">
            <FileCheck2 className="w-5 h-5 text-slate-200" />
            <div>
              <h3 className="text-sm font-bold">
                {lang === 'ar'
                  ? 'الاستمارة الرسمية الإلكترونية لطلب تخفيض الأجور الدراسية'
                  : 'Official Electronic Tuition Discount Application Form'}
              </h3>
              <p className="text-[11px] text-slate-300 font-mono-num">
                {data?.officialFormCode || `#${applicationId}`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {app && (
              <>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white text-[#0F2744] rounded-md"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'طباعة A4' : 'Print A4'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void downloadAuthenticatedFile(
                      `/api/applications/${applicationId}/receipt.pdf`,
                      `Official-Form-${app.reference_number || applicationId}.pdf`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white/15 hover:bg-white/25 rounded-md"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>PDF</span>
                </button>
              </>
            )}
            <button type="button" onClick={onClose} className="p-1.5 text-slate-300 hover:text-white">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto space-y-6">
          {loading ? (
            <div className="py-12 text-center text-sm text-slate-500">
              {lang === 'ar' ? 'جارٍ توليد الاستمارة الرسمية...' : 'Generating official form...'}
            </div>
          ) : error && !app ? (
            <div className="p-4 bg-red-50 border border-red-200 rounded-md text-xs text-red-700">{error}</div>
          ) : app ? (
            <>
              {/* A4 Printable Form Surface */}
              <div id="printable-receipt" className="border-2 border-[#0F2744] rounded-lg p-6 space-y-5 bg-white text-slate-900">
                {/* Official University Header + QR */}
                <div className="flex items-start justify-between gap-4 pb-4 border-b-2 border-[#0F2744]">
                  <div className="flex items-center gap-3">
                    <PortalEmblem className="w-12 h-12 shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-slate-600">
                        {lang === 'ar' ? 'جمهورية العراق · وزارة التعليم العالي والبحث العلمي' : 'Republic of Iraq · Ministry of Higher Education'}
                      </div>
                      <h2 className="text-base font-bold text-[#0F2744]">
                        {lang === 'ar' ? 'جامعة وارث الأنبياء (عليه السلام)' : 'University of Warith Al-Anbiyaa'}
                      </h2>
                      <div className="text-sm font-bold text-slate-800 mt-0.5">
                        {lang === 'ar' ? 'استمارة طلب تخفيض الأجور الدراسية' : 'Tuition Fee Discount Official Application Form'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-end text-[11px] space-y-0.5">
                      <div className="font-mono-num font-bold text-[#0F2744]">{data.officialFormCode}</div>
                      <div className="font-mono-num text-slate-500">{app.academic_year_code}</div>
                      <div className="font-mono-num text-slate-500">{app.submitted_at || app.updated_at}</div>
                      {app.is_demo ? <div className="font-bold text-amber-700">DEMO DATA</div> : null}
                    </div>
                    {data.qrDataUrl && (
                      <img
                        src={data.qrDataUrl}
                        alt="QR Verification"
                        className="w-20 h-20 border border-slate-200 p-1 rounded bg-white"
                      />
                    )}
                  </div>
                </div>

                {/* Section 1: Student & Academic Details */}
                <div className="space-y-2">
                  <div className="text-xs font-bold text-white bg-[#0F2744] px-3 py-1.5 rounded-sm">
                    {lang === 'ar' ? 'أولاً: بيانات الطالب والمعلومات الأكاديمية' : 'Section 1: Student & Academic Information'}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs border border-slate-200 p-3.5 rounded-sm">
                    <div><span className="text-slate-500">{lang === 'ar' ? 'الاسم الرباعي:' : 'Full Name:'}</span> <strong className="block mt-0.5">{app.full_legal_name}</strong></div>
                    <div><span className="text-slate-500">{lang === 'ar' ? 'الرقم الجامعي:' : 'Student ID:'}</span> <strong className="block mt-0.5 font-mono-num">{app.university_student_id}</strong></div>
                    <div><span className="text-slate-500">{lang === 'ar' ? 'البطاقة الوطنية:' : 'National ID:'}</span> <strong className="block mt-0.5 font-mono-num">{app.national_id || '-'}</strong></div>
                    <div><span className="text-slate-500">{lang === 'ar' ? 'الكلية:' : 'College:'}</span> <strong className="block mt-0.5">{lang === 'ar' ? app.college_ar : app.college_en}</strong></div>
                    <div><span className="text-slate-500">{lang === 'ar' ? 'القسم العلمي:' : 'Department:'}</span> <strong className="block mt-0.5">{lang === 'ar' ? app.department_ar : app.department_en}</strong></div>
                    <div><span className="text-slate-500">{lang === 'ar' ? 'المرحلة / الدراسة:' : 'Stage / Study:'}</span> <strong className="block mt-0.5">{app.academic_stage} · {app.study_type === 'evening' ? (lang === 'ar' ? 'مسائي' : 'Evening') : (lang === 'ar' ? 'صباحي' : 'Morning')}</strong></div>
                    <div><span className="text-slate-500">{lang === 'ar' ? 'رقم الهاتف:' : 'Phone:'}</span> <strong className="block mt-0.5 font-mono-num">{app.phone}</strong></div>
                    <div><span className="text-slate-500">{lang === 'ar' ? 'العنوان:' : 'Address:'}</span> <strong className="block mt-0.5">{app.governorate} - {app.city}</strong></div>
                    <div><span className="text-slate-500">{lang === 'ar' ? 'ولي الأمر:' : 'Guardian:'}</span> <strong className="block mt-0.5">{app.guardian_name || '-'}</strong></div>
                  </div>
                </div>

                {/* Section 2: Discount Request & Financial Impact */}
                <div className="space-y-2">
                  <div className="text-xs font-bold text-white bg-[#0F2744] px-3 py-1.5 rounded-sm">
                    {lang === 'ar' ? 'ثانياً: تفاصيل طلب التخفيض والأثر المالي (IQD)' : 'Section 2: Discount Category & Financial Summary'}
                  </div>
                  <div className="border border-slate-200 p-3.5 rounded-sm space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <span className="text-slate-500">{lang === 'ar' ? 'فئة التخفيض:' : 'Category:'}</span>{' '}
                        <strong className="text-[#0F2744]">{lang === 'ar' ? app.category_ar : app.category_en}</strong>
                        <span className="mx-2 text-slate-400">|</span>
                        <span className="text-slate-500">{lang === 'ar' ? 'المرجع:' : 'Policy Ref:'}</span>{' '}
                        <span>{lang === 'ar' ? app.policy_reference_ar : app.policy_reference_en}</span>
                      </div>
                      <StatusText status={app.status} lang={lang} />
                    </div>
                    <div className="grid grid-cols-3 gap-3 bg-slate-50 p-3 rounded border border-slate-200">
                      <div>
                        <div className="text-slate-500">{lang === 'ar' ? 'القسط السنوي الأساسي' : 'Original Tuition'}</div>
                        <div className="font-mono-num font-bold text-slate-900 mt-0.5">{formatIQD(baseTuition, lang)}</div>
                      </div>
                      <div>
                        <div className="text-slate-500">
                          {['approved', 'applied'].includes(app.status)
                            ? (lang === 'ar' ? 'مبلغ التخفيض المعتمد' : 'Approved Discount')
                            : (lang === 'ar' ? 'التخفيض المقدر' : 'Estimated Discount')}
                        </div>
                        <div className="font-mono-num font-bold text-emerald-700 mt-0.5">{formatIQD(discountVal, lang)}</div>
                      </div>
                      <div>
                        <div className="text-slate-500">{lang === 'ar' ? 'صافي القسط بعد التخفيض' : 'Net Tuition'}</div>
                        <div className="font-mono-num font-bold text-[#0F2744] mt-0.5">{formatIQD(netTuition, lang)}</div>
                      </div>
                    </div>
                    <div>
                      <span className="text-slate-500">{lang === 'ar' ? 'سبب الطلب والتفاصيل الداعمة:' : 'Applicant Justification:'}</span>{' '}
                      <p className="mt-1 text-slate-800">{app.reason_for_application} — {app.supporting_explanation}</p>
                    </div>
                  </div>
                </div>

                {/* Section 3: Submitted Documents Checklist */}
                <div className="space-y-2">
                  <div className="text-xs font-bold text-white bg-[#0F2744] px-3 py-1.5 rounded-sm">
                    {lang === 'ar' ? 'ثالثاً: قائمة تدقيق المستمسكات الرسمية' : 'Section 3: Submitted Documents Verification Checklist'}
                  </div>
                  <div className="border border-slate-200 rounded-sm divide-y divide-slate-200 text-xs">
                    {(data.requiredDocuments || []).map((reqDoc: any) => {
                      const uploaded = (data.uploadedDocuments || []).find(
                        (u: any) => u.doc_code === reqDoc.doc_code || u.requirement_id === reqDoc.id
                      );
                      return (
                        <div key={reqDoc.id} className="px-3 py-2 flex items-center justify-between gap-3">
                          <span>
                            {lang === 'ar' ? reqDoc.title_ar : reqDoc.title_en}{' '}
                            <span className="text-[11px] text-slate-400">
                              ({reqDoc.is_mandatory ? (lang === 'ar' ? 'إلزامي' : 'Mandatory') : (lang === 'ar' ? 'اختياري' : 'Optional')})
                            </span>
                          </span>
                          <span className={`font-semibold ${uploaded ? 'text-emerald-700' : 'text-amber-700'}`}>
                            {uploaded
                              ? (lang === 'ar' ? `مرفق ✓ (${uploaded.original_filename})` : `Attached ✓ (${uploaded.original_filename})`)
                              : (lang === 'ar' ? 'غير مرفق' : 'Not Attached')}
                          </span>
                        </div>
                      );
                    })}
                    {(data.requiredDocuments || []).length === 0 && (
                      <div className="px-3 py-2 text-slate-500">
                        {lang === 'ar' ? 'عدد الملفات المرفوعة:' : 'Uploaded files:'} {(data.uploadedDocuments || []).length}
                      </div>
                    )}
                  </div>
                </div>

                {/* Section 4: Signatures & Official Approval Stamps */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 text-xs">
                  <div className="border border-slate-300 rounded-sm p-3 min-h-24 flex flex-col justify-between">
                    <div className="font-bold text-slate-800">{lang === 'ar' ? 'تعهد وتوقيع الطالب' : 'Student Declaration'}</div>
                    <div className="text-[11px] text-slate-600">{app.declaration_accepted ? app.full_legal_name : '-'}</div>
                    <div className="text-[10px] text-slate-400 border-t border-dashed border-slate-300 pt-1">
                      {app.declaration_accepted ? (lang === 'ar' ? 'موقّع إلكترونياً ✓' : 'Signed Electronically ✓') : '-'}
                    </div>
                  </div>
                  <div className="border border-slate-300 rounded-sm p-3 min-h-24 flex flex-col justify-between">
                    <div className="font-bold text-slate-800">{lang === 'ar' ? 'شعبة التسجيل وشؤون الطلبة' : 'Registration Verification'}</div>
                    <div className="text-[11px] text-slate-600">{(lang === 'ar' ? app.reviewed_by_name_ar : app.reviewed_by_name_en) || (lang === 'ar' ? 'بانتظار التدقيق' : 'Pending Review')}</div>
                    <div className="text-[10px] text-slate-400 border-t border-dashed border-slate-300 pt-1">
                      {lang === 'ar' ? 'ختم وتوقيع التدقيق' : 'Verification Stamp'}
                    </div>
                  </div>
                  <div className="border border-slate-300 rounded-sm p-3 min-h-24 flex flex-col justify-between">
                    <div className="font-bold text-slate-800">{lang === 'ar' ? 'الجهة المخولة بالمصادقة' : 'Approval Authority'}</div>
                    <div className="text-[11px] text-slate-600">{(lang === 'ar' ? app.approved_by_name_ar : app.approved_by_name_en) || (lang === 'ar' ? app.approval_authority_ar : app.approval_authority_en)}</div>
                    <div className="text-[10px] text-slate-400 border-t border-dashed border-slate-300 pt-1">
                      {lang === 'ar' ? 'الموافقة الرسمية والختم' : 'Official Approval Stamp'}
                    </div>
                  </div>
                  <div className="border border-slate-300 rounded-sm p-3 min-h-24 flex flex-col justify-between">
                    <div className="font-bold text-slate-800">{lang === 'ar' ? 'شعبة الحسابات والمالية' : 'Finance Ledger'}</div>
                    <div className="text-[11px] text-slate-600">
                      {app.discount_applied_to_ledger
                        ? (lang === 'ar' ? 'مُطبق في الحساب المالي ✓' : 'Applied to Ledger ✓')
                        : (lang === 'ar' ? 'لم يُرحّل بعد' : 'Not Yet Applied')}
                    </div>
                    <div className="text-[10px] text-slate-400 border-t border-dashed border-slate-300 pt-1">
                      {lang === 'ar' ? 'ختم قسم المالية' : 'Finance Stamp'}
                    </div>
                  </div>
                </div>
              </div>

              {/* QR Public Non-Sensitive Verification Check (No Print) */}
              <div className="border border-slate-200 rounded-lg p-4 bg-slate-50 space-y-3 no-print">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#0F2744]">
                    <QrCode className="w-4 h-4" />
                    <span>{lang === 'ar' ? 'التحقق العام عبر رمز الاستجابة السريعة (بدون كشف بيانات شخصية)' : 'Public QR Verification (Non-Sensitive)'}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handlePublicVerifyCheck}
                    className="px-3 py-1.5 text-xs font-semibold text-[#0F2744] bg-white border border-slate-300 hover:bg-slate-100 rounded-md"
                  >
                    {lang === 'ar' ? 'اختبار رابط التحقق العام' : 'Test Public Verify Link'}
                  </button>
                </div>
                {verifyPreview && (
                  <div className="p-3 bg-white border border-slate-200 rounded text-xs flex flex-wrap items-center gap-4">
                    <span className="inline-flex items-center gap-1 font-bold text-emerald-700">
                      <CheckCircle2 className="w-4 h-4" />
                      {verifyPreview.verified ? (lang === 'ar' ? 'وثيقة صالحة مسجلة' : 'Valid Registered Record') : 'Not Found'}
                    </span>
                    <span className="font-mono-num">{verifyPreview.reference_number}</span>
                    <span>{verifyPreview.academic_year_code}</span>
                    <StatusText status={verifyPreview.status} lang={lang} />
                    <span className="text-slate-500">{verifyPreview.data_classification}</span>
                  </div>
                )}
              </div>

              {/* Form Version History (No Print) */}
              <div className="border border-slate-200 rounded-lg p-4 space-y-3 no-print">
                <h4 className="text-xs font-bold text-[#0F2744]">
                  {lang === 'ar' ? 'سجل إصدارات الاستمارة الرسمية' : 'Official Form Version History'}
                </h4>
                <div className="divide-y divide-slate-200 border border-slate-200 rounded text-xs">
                  {(data.versions || []).map((v: ApplicationVersion) => (
                    <div key={v.id} className="px-3.5 py-2 flex items-center justify-between gap-3">
                      <div>
                        <span className="font-mono-num font-bold text-[#0F2744]">v{v.version_number}</span>
                        <span className="mx-2 text-slate-400">·</span>
                        <span className="font-mono-num">{v.official_form_code}</span>
                        <span className="mx-2 text-slate-400">·</span>
                        <span>{v.reason}</span>
                      </div>
                      <div className="text-slate-500 font-mono-num shrink-0">{v.created_at}</div>
                    </div>
                  ))}
                  {(data.versions || []).length === 0 && (
                    <div className="px-3.5 py-2 text-slate-500">
                      {lang === 'ar' ? 'لا توجد نسخ مؤرشفة بعد.' : 'No archived versions yet.'}
                    </div>
                  )}
                </div>

                {['registration', 'manager', 'admin'].includes(user.role) && app.status !== 'draft' && (
                  <form onSubmit={handleCreateVersion} className="flex flex-wrap gap-2 pt-2">
                    <input
                      type="text"
                      required
                      value={versionReason}
                      onChange={(e) => setVersionReason(e.target.value)}
                      placeholder={lang === 'ar' ? 'سبب تسجيل نسخة مصححة جديدة للاستمارة...' : 'Reason for new official form version...'}
                      className="flex-1 min-w-56 px-3 py-1.5 text-xs border border-slate-300 rounded-md"
                    />
                    <button
                      type="submit"
                      disabled={savingVersion}
                      className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0F2744] rounded-md"
                    >
                      {lang === 'ar' ? 'حفظ نسخة جديدة' : 'Save New Version'}
                    </button>
                  </form>
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
