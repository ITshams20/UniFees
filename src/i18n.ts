import type { Language, UserRole } from './types';

export function formatIQD(amount: number | null | undefined, lang: Language): string {
  const num = Math.round(Number(amount || 0));
  const formatted = num.toLocaleString('en-US');
  return lang === 'ar' ? `${formatted} د.ع` : `${formatted} IQD`;
}

export function getStatusLabel(status: string, lang: Language): string {
  const map: Record<string, { ar: string; en: string }> = {
    draft: { ar: 'مسودة', en: 'Draft' },
    submitted: { ar: 'مقدم — بانتظار المراجعة', en: 'Submitted' },
    under_review: { ar: 'قيد التدقيق والمراجعة', en: 'Under Review' },
    needs_documents: { ar: 'مطلوب استكمال مستمسكات', en: 'Needs Documents' },
    verified: { ar: 'تم تدقيق الوثائق', en: 'Verified' },
    pending_approval: { ar: 'بانتظار المصادقة النهائية', en: 'Pending Approval' },
    forwarded_approval: { ar: 'محال للموافقة النهائية', en: 'Forwarded for Approval' },
    approved: { ar: 'موافق عليه (بانتظار المالية)', en: 'Approved' },
    applied: { ar: 'مُطبق في الحساب المالي', en: 'Applied to Ledger' },
    rejected: { ar: 'مرفوض', en: 'Rejected' },
    cancelled: { ar: 'ملغي', en: 'Cancelled' },
    waiting: { ar: 'بانتظار الرد', en: 'Waiting' },
    assigned: { ar: 'مُسنَد لموظف', en: 'Assigned' },
    in_progress: { ar: 'قيد المعالجة', en: 'In Progress' },
    resolved: { ar: 'تم الحل / مغلق', en: 'Resolved' },
    pending_verification: { ar: 'حساب بانتظار توثيق التسجيل', en: 'Pending Verification' },
    needs_correction: { ar: 'يحتاج تصحيح بيانات', en: 'Needs Correction' },
    pending: { ar: 'مستحق / غير مدفوع', en: 'Pending' },
    partial: { ar: 'مدفوع جزئياً', en: 'Partially Paid' },
    paid: { ar: 'مدفوع بالكامل', en: 'Paid' },
    overdue: { ar: 'متأخر السداد', en: 'Overdue' },
  };
  return map[status]?.[lang] || status;
}

export function getStatusTone(status: string): 'green' | 'red' | 'orange' | 'neutral' {
  if (['approved', 'applied', 'verified', 'resolved', 'paid'].includes(status)) return 'green';
  if (['rejected', 'cancelled', 'overdue'].includes(status)) return 'red';
  if (
    [
      'submitted',
      'under_review',
      'needs_documents',
      'pending_approval',
      'forwarded_approval',
      'waiting',
      'assigned',
      'in_progress',
      'pending_verification',
      'needs_correction',
      'partial',
    ].includes(status)
  ) {
    return 'orange';
  }
  return 'neutral';
}

export function getRoleLabel(role: UserRole, lang: Language): string {
  const map: Record<UserRole, { ar: string; en: string }> = {
    student: { ar: 'حساب الطالب', en: 'Student' },
    registration: { ar: 'التسجيل وشؤون الطلبة', en: 'Registration' },
    finance: { ar: 'الحسابات والمالية', en: 'Finance' },
    manager: { ar: 'مدير القسم / العمادة', en: 'Department Manager' },
    support: { ar: 'الدعم والاستجابة', en: 'Support Agent' },
    admin: { ar: 'إدارة النظام والسياسات', en: 'Administrator' },
  };
  return map[role]?.[lang] || role;
}

export const IRAQ_GOVERNORATES = [
  { ar: 'كربلاء المقدسة', en: 'Karbala' },
  { ar: 'النجف الأشرف', en: 'Najaf' },
  { ar: 'بغداد', en: 'Baghdad' },
  { ar: 'بابل', en: 'Babil' },
  { ar: 'البصرة', en: 'Basra' },
  { ar: 'ذي قار', en: 'Dhi Qar' },
  { ar: 'واسط', en: 'Wasit' },
  { ar: 'المثنى', en: 'Muthanna' },
  { ar: 'القادسية', en: 'Al-Qadisiyyah' },
  { ar: 'ميسان', en: 'Maysan' },
  { ar: 'ديالى', en: 'Diyala' },
  { ar: 'صلاح الدين', en: 'Saladin' },
  { ar: 'الأنبار', en: 'Anbar' },
  { ar: 'نينوى', en: 'Nineveh' },
  { ar: 'كركوك', en: 'Kirkuk' },
  { ar: 'أربيل', en: 'Erbil' },
  { ar: 'السليمانية', en: 'Sulaymaniyah' },
  { ar: 'دهوك', en: 'Duhok' },
];
