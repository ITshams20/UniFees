import { CheckCircle2, Download, FileCheck2, FileText, Printer, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { apiFetch, downloadAuthenticatedFile } from '../api';
import { formatIQD } from '../i18n';
import type {
  AuthUser,
  EligibilityReport,
  Language,
  StudentApplication,
  UploadedDocument,
} from '../types';
import { OfficialFormModal } from './OfficialFormModal';
import { StatusText } from './PortalEmblem';

interface ApplicationDetailModalProps {
  lang: Language;
  user: AuthUser;
  applicationId: number;
  onClose: () => void;
  onUpdated: () => void;
  onEditDraft?: (appId: number) => void;
}

export function ApplicationDetailModal({
  lang,
  user,
  applicationId,
  onClose,
  onUpdated,
  onEditDraft,
}: ApplicationDetailModalProps) {
  const [loading, setLoading] = useState(true);
  const [app, setApp] = useState<StudentApplication | null>(null);
  const [docs, setDocs] = useState<UploadedDocument[]>([]);
  const [history, setHistory] = useState<Array<Record<string, any>>>([]);
  const [report, setReport] = useState<EligibilityReport | null>(null);
  const [reviewAction, setReviewAction] = useState('under_review');
  const [reviewNote, setReviewNote] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [approvedDiscountIqd, setApprovedDiscountIqd] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showOfficialForm, setShowOfficialForm] = useState(false);

  const load = () => {
    setLoading(true);
    apiFetch<{
      application: StudentApplication;
      uploadedDocuments: UploadedDocument[];
      history: Array<Record<string, any>>;
      eligibilityReport: EligibilityReport;
    }>(`/api/applications/${applicationId}`)
      .then((res) => {
        setApp(res.application);
        setDocs(res.uploadedDocuments || []);
        setHistory(res.history || []);
        setReport(res.eligibilityReport);
        setApprovedDiscountIqd(
          String(
            res.application.approved_discount_iqd > 0
              ? res.application.approved_discount_iqd
              : res.eligibilityReport.estimatedDiscountIqd
          )
        );
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [applicationId]);

  const canReview = ['registration', 'manager', 'admin'].includes(user.role) && app && !['draft', 'applied'].includes(app.status);

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await apiFetch(`/api/applications/${applicationId}/review`, {
        method: 'POST',
        body: JSON.stringify({
          action: reviewAction,
          note: reviewNote,
          rejection_reason: rejectionReason,
          approved_discount_iqd: Number(approvedDiscountIqd || 0),
        }),
      });
      setReviewNote('');
      setRejectionReason('');
      load();
      onUpdated();
    } catch (err: any) {
      setError(err.message || 'Review failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 bg-[#0F2744] text-white flex items-center justify-between gap-4 no-print">
          <div>
            <h3 className="text-base font-bold">
              {app?.reference_number || (lang === 'ar' ? `مسودة طلب #${applicationId}` : `Draft Application #${applicationId}`)}
            </h3>
            <p className="text-xs text-slate-300">
              {lang === 'ar' ? 'تفاصيل طلب التخفيض والتدقيق التاريخي للسياسة' : 'Application Details & Policy Version Snapshot'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {app && app.status !== 'draft' && (
              <>
                <button
                  type="button"
                  onClick={() => setShowOfficialForm(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-md"
                >
                  <FileCheck2 className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'الاستمارة الرسمية + QR' : 'Official Form + QR'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white/10 hover:bg-white/20 rounded-md"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'طباعة' : 'Print'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void downloadAuthenticatedFile(
                      `/api/applications/${applicationId}/receipt.pdf`,
                      `UniFees-${app.reference_number || applicationId}.pdf`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white text-[#0F2744] rounded-md"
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
              {lang === 'ar' ? 'جارٍ التحميل...' : 'Loading...'}
            </div>
          ) : error && !app ? (
            <div className="p-4 bg-red-50 border border-red-200 rounded-md text-xs text-red-700">{error}</div>
          ) : app ? (
            <>
              <div id="printable-receipt" className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
                  <div>
                    <div className="text-xs text-slate-500">
                      {lang === 'ar' ? 'جامعة وارث الأنبياء (عليه السلام)' : 'University of Warith Al-Anbiyaa'}
                    </div>
                    <h4 className="text-lg font-bold text-[#0F2744] mt-0.5">{app.full_legal_name}</h4>
                    <div className="text-xs text-slate-600 mt-1 flex flex-wrap gap-2">
                      <span className="font-mono-num">{app.university_student_id}</span>
                      <span aria-hidden="true">·</span>
                      <span>{lang === 'ar' ? app.college_ar : app.college_en}</span>
                      <span aria-hidden="true">·</span>
                      <span>{lang === 'ar' ? app.department_ar : app.department_en}</span>
                    </div>
                  </div>
                  <div className="text-end space-y-1">
                    <StatusText status={app.status} lang={lang} />
                    <div className="text-xs text-slate-500 font-mono-num">
                      {app.submitted_at || app.updated_at}
                    </div>
                  </div>
                </div>

                {/* Policy Snapshot */}
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                  <div>
                    <div className="text-slate-500">{lang === 'ar' ? 'فئة التخفيض (نسخة السياسة)' : 'Policy Category & Version'}</div>
                    <div className="font-bold text-slate-900 mt-1">
                      {lang === 'ar' ? app.category_ar : app.category_en} (v{app.version_number || 1})
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">{lang === 'ar' ? 'القسط السنوي الأساسي' : 'Base Annual Tuition'}</div>
                    <div className="font-bold font-mono-num text-slate-900 mt-1">
                      {formatIQD(report?.baseTuitionIqd || 0, lang)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">
                      {app.status === 'approved'
                        ? (lang === 'ar' ? 'مبلغ التخفيض المعتمد' : 'Approved Discount')
                        : (lang === 'ar' ? 'التخفيض المقدر (أولي)' : 'Preliminary Estimate')}
                    </div>
                    <div className="font-bold font-mono-num text-emerald-700 mt-1">
                      {formatIQD(
                        app.approved_discount_iqd > 0 ? app.approved_discount_iqd : report?.estimatedDiscountIqd || 0,
                        lang
                      )}
                    </div>
                  </div>
                </div>

                {app.rejection_reason && (
                  <div className="p-3.5 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
                    <strong>{lang === 'ar' ? 'سبب الرفض:' : 'Rejection Reason:'}</strong> {app.rejection_reason}
                  </div>
                )}

                {/* Details Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs border border-slate-200 rounded-lg p-4">
                  <div><span className="text-slate-500">{lang === 'ar' ? 'العام الدراسي:' : 'Academic Year:'}</span> <strong>{app.academic_year_code}</strong></div>
                  <div><span className="text-slate-500">{lang === 'ar' ? 'نوع الدراسة / المرحلة:' : 'Study / Stage:'}</span> <strong>{app.study_type} · {app.academic_stage}</strong></div>
                  <div><span className="text-slate-500">{lang === 'ar' ? 'العنوان:' : 'Address:'}</span> <strong>{app.governorate} / {app.city} / {app.district_neighborhood}</strong></div>
                  <div><span className="text-slate-500">{lang === 'ar' ? 'السكن:' : 'Residence:'}</span> <strong>{app.residence_type}</strong></div>
                  <div><span className="text-slate-500">{lang === 'ar' ? 'الهاتف:' : 'Phone:'}</span> <strong className="font-mono-num">{app.phone}</strong></div>
                  <div><span className="text-slate-500">{lang === 'ar' ? 'ولي الأمر:' : 'Guardian:'}</span> <strong>{app.guardian_name || '-'} ({app.guardian_phone || '-'})</strong></div>
                  <div className="md:col-span-2"><span className="text-slate-500">{lang === 'ar' ? 'سبب التقديم:' : 'Reason:'}</span> <strong>{app.reason_for_application}</strong></div>
                  <div className="md:col-span-2"><span className="text-slate-500">{lang === 'ar' ? 'الشرح الداعم:' : 'Supporting Explanation:'}</span> <span>{app.supporting_explanation || '-'}</span></div>
                </div>
              </div>

              {/* Uploaded Documents */}
              <div className="space-y-2 no-print">
                <h5 className="text-sm font-bold text-[#0F2744]">
                  {lang === 'ar' ? 'المستمسكات المرفقة' : 'Uploaded Supporting Documents'}
                </h5>
                {docs.length === 0 ? (
                  <p className="text-xs text-slate-500">{lang === 'ar' ? 'لا توجد مستمسكات مرفوعة.' : 'No uploaded documents.'}</p>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                    {docs.map((d) => (
                      <div key={d.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <FileText className="w-4 h-4 text-[#0F2744] shrink-0" />
                          <span className="font-semibold text-slate-800 truncate">{d.original_filename}</span>
                          <span className="font-mono-num text-slate-500">[{d.doc_code}]</span>
                        </div>
                        {user.role !== 'support' && (
                          <button
                            type="button"
                            onClick={() => void downloadAuthenticatedFile(`/api/documents/${d.id}/download`, d.original_filename)}
                            className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold text-[#0F2744] bg-slate-100 hover:bg-slate-200 rounded-md shrink-0"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>{lang === 'ar' ? 'تنزيل' : 'Download'}</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Edit Draft Action for Student */}
              {user.role === 'student' && ['draft', 'needs_documents'].includes(app.status) && onEditDraft && (
                <div className="flex justify-end no-print">
                  <button
                    type="button"
                    onClick={() => onEditDraft(app.id)}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#0F2744] hover:bg-[#173861] rounded-md"
                  >
                    {lang === 'ar' ? 'متابعة وتعديل الاستمارة' : 'Edit & Complete Application'}
                  </button>
                </div>
              )}

              {/* Registration / Admin Review Form */}
              {canReview && (
                <form onSubmit={handleReviewSubmit} className="border border-slate-300 rounded-lg p-5 bg-slate-50 space-y-4 no-print">
                  <h5 className="text-sm font-bold text-[#0F2744]">
                    {lang === 'ar' ? 'إجراء المراجعة واتخاذ القرار' : 'Staff Verification & Decision'}
                  </h5>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {lang === 'ar' ? 'القرار / الحالة الجديدة' : 'Decision / Next Status'}
                      </label>
                      <select
                        value={reviewAction}
                        onChange={(e) => setReviewAction(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                      >
                        <option value="under_review">{lang === 'ar' ? 'قيد المراجعة والتدقيق' : 'Under Review'}</option>
                        <option value="needs_documents">{lang === 'ar' ? 'إرجاع لاستكمال مستمسكات' : 'Request Missing Documents'}</option>
                        <option value="verified">{lang === 'ar' ? 'تم التحقق من الوثائق' : 'Verified Documents'}</option>
                        <option value="pending_approval">{lang === 'ar' ? 'بانتظار المصادقة النهائية' : 'Pending Approval'}</option>
                        <option value="forwarded_approval">{lang === 'ar' ? 'إحالة للموافقة النهائية' : 'Forward for Final Approval'}</option>
                        <option value="approved">{lang === 'ar' ? 'موافقة على التخفيض (جاهز للمالية)' : 'Approve Discount'}</option>
                        <option value="rejected">{lang === 'ar' ? 'رفض الطلب' : 'Reject Application'}</option>
                        <option value="cancelled">{lang === 'ar' ? 'إلغاء الطلب' : 'Cancel Application'}</option>
                      </select>
                    </div>
                    {reviewAction === 'approved' && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          {lang === 'ar' ? 'مبلغ التخفيض المعتمد (IQD)' : 'Approved Discount Amount (IQD)'}
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={approvedDiscountIqd}
                          onChange={(e) => setApprovedDiscountIqd(e.target.value)}
                          className="w-full px-3 py-2 text-sm font-mono-num bg-white border border-slate-300 rounded-md"
                        />
                      </div>
                    )}
                    {reviewAction === 'rejected' && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          {lang === 'ar' ? 'سبب الرفض (إلزامي ويظهر للطالب)' : 'Rejection Reason (Mandatory)'}
                        </label>
                        <input
                          type="text"
                          required
                          value={rejectionReason}
                          onChange={(e) => setRejectionReason(e.target.value)}
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                        />
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {lang === 'ar' ? 'ملاحظات الموظف' : 'Officer Notes'}
                    </label>
                    <textarea
                      rows={2}
                      value={reviewNote}
                      onChange={(e) => setReviewNote(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                    />
                  </div>
                  {error && <p className="text-xs text-red-700">{error}</p>}
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={busy}
                      className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-[#0F2744] hover:bg-[#173861] rounded-md"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{busy ? (lang === 'ar' ? 'جارٍ الحفظ...' : 'Saving...') : (lang === 'ar' ? 'اعتماد الإجراء' : 'Submit Decision')}</span>
                    </button>
                  </div>
                </form>
              )}

              {/* Audit Timeline */}
              <div className="space-y-2 no-print">
                <h5 className="text-sm font-bold text-[#0F2744]">
                  {lang === 'ar' ? 'سجل متابعة الطلب' : 'Application History Timeline'}
                </h5>
                <div className="border border-slate-200 rounded-lg divide-y divide-slate-200">
                  {history.map((h) => (
                    <div key={h.id} className="px-4 py-2.5 flex items-start justify-between gap-4 text-xs">
                      <div>
                        <span className="font-bold text-slate-800">{lang === 'ar' ? h.actor_name_ar : h.actor_name_en}</span>
                        <span className="text-slate-500 mx-1.5">·</span>
                        <span className="text-slate-700">{h.note || h.action}</span>
                      </div>
                      <span className="font-mono-num text-slate-500 shrink-0">{h.created_at}</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : null}
        </div>
      </div>

      {showOfficialForm && (
        <OfficialFormModal
          lang={lang}
          user={user}
          applicationId={applicationId}
          onClose={() => setShowOfficialForm(false)}
          onUpdated={() => {
            load();
            onUpdated();
          }}
        />
      )}
    </div>
  );
}
