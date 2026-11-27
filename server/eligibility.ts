import { db } from './db.ts';

export interface EligibilityIssue {
  code: string;
  severity: 'error' | 'warning';
  message_ar: string;
  message_en: string;
}

export interface EligibilityReport {
  eligibleLikely: boolean;
  canSubmit: boolean;
  estimatedDiscountIqd: number;
  baseTuitionIqd: number;
  issues: EligibilityIssue[];
  missingFields: { field: string; label_ar: string; label_en: string }[];
  missingDocuments: { id: number; doc_code: string; title_ar: string; title_en: string }[];
  duplicateApplications: { id: number; reference_number: string | null; status: string }[];
  disclaimer_ar: string;
  disclaimer_en: string;
}

export function evaluateApplicationEligibility(applicationId: number): EligibilityReport {
  const app = db.prepare(`
    SELECT * FROM student_applications WHERE id = ?
  `).get(applicationId) as Record<string, any> | undefined;

  if (!app) {
    throw new Error('Application not found');
  }

  const issues: EligibilityIssue[] = [];
  const missingFields: { field: string; label_ar: string; label_en: string }[] = [];
  const missingDocuments: { id: number; doc_code: string; title_ar: string; title_en: string }[] = [];

  // Base tuition lookup
  let baseTuitionIqd = 0;
  if (app.college_id) {
    const college = db.prepare(`
      SELECT annual_tuition_morning_iqd, annual_tuition_evening_iqd FROM colleges WHERE id = ?
    `).get(app.college_id) as { annual_tuition_morning_iqd: number; annual_tuition_evening_iqd: number } | undefined;
    if (college) {
      baseTuitionIqd = app.study_type === 'evening'
        ? college.annual_tuition_evening_iqd
        : college.annual_tuition_morning_iqd;
    }
  }

  // Required core fields
  const checkField = (val: unknown, field: string, label_ar: string, label_en: string) => {
    if (val === null || val === undefined || String(val).trim() === '') {
      missingFields.push({ field, label_ar, label_en });
    }
  };

  checkField(app.full_legal_name, 'full_legal_name', 'الاسم الرباعي الكامل', 'Full legal name');
  checkField(app.university_student_id, 'university_student_id', 'الرقم الجامعي', 'University student ID');
  checkField(app.college_id, 'college_id', 'الكلية', 'College');
  checkField(app.department_id, 'department_id', 'القسم العلمي', 'Department');
  checkField(app.phone, 'phone', 'رقم الهاتف', 'Phone number');
  checkField(app.email, 'email', 'البريد الإلكتروني', 'Email address');
  checkField(app.governorate, 'governorate', 'المحافظة', 'Governorate');
  checkField(app.city, 'city', 'المدينة', 'City');
  checkField(app.district_neighborhood, 'district_neighborhood', 'الحي / المنطقة', 'District / Neighborhood');
  checkField(app.residence_type, 'residence_type', 'نوع السكن', 'Residence type');
  checkField(app.policy_id, 'policy_id', 'فئة التخفيض', 'Discount category');
  checkField(app.reason_for_application, 'reason_for_application', 'سبب التقديم', 'Reason for application');

  // Check duplicate non-draft, non-rejected, non-cancelled applications for the same student and academic year
  const duplicateApplications = db.prepare(`
    SELECT id, reference_number, status FROM student_applications
    WHERE student_user_id = ? AND academic_year_id = ? AND id != ? AND status NOT IN ('draft', 'rejected', 'cancelled')
  `).all(app.student_user_id, app.academic_year_id, app.id) as { id: number; reference_number: string | null; status: string }[];

  if (duplicateApplications.length > 0) {
    issues.push({
      code: 'DUPLICATE_APPLICATION',
      severity: 'warning',
      message_ar: `يوجد لديك طلب آخر مقدم للعام الدراسي نفسه (${duplicateApplications[0].reference_number || '#' + duplicateApplications[0].id}). يرجى التحقق من قواعد عدم الجمع بين التخفيضات.`,
      message_en: `You already have an active application for this academic year (${duplicateApplications[0].reference_number || '#' + duplicateApplications[0].id}). Check discount combination rules.`,
    });
  }

  let estimatedDiscountIqd = 0;

  if (app.policy_version_id) {
    const pv = db.prepare(`
      SELECT pv.*, p.category_ar, p.category_en, p.is_active as policy_active
      FROM discount_policy_versions pv
      JOIN discount_policies p ON p.id = pv.policy_id
      WHERE pv.id = ?
    `).get(app.policy_version_id) as Record<string, any> | undefined;

    if (!pv || !pv.policy_active || !pv.is_published) {
      issues.push({
        code: 'POLICY_INACTIVE',
        severity: 'error',
        message_ar: 'نسخة سياسة التخفيض المختارة غير مفعلة حالياً.',
        message_en: 'Selected discount policy version is not currently active.',
      });
    } else {
      if (pv.academic_year_id !== app.academic_year_id) {
        issues.push({
          code: 'YEAR_MISMATCH',
          severity: 'error',
          message_ar: 'السياسة المختارة لا تنطبق على العام الدراسي المحدد في الاستمارة.',
          message_en: 'Selected policy does not match the selected academic year.',
        });
      }

      const today = new Date().toISOString().slice(0, 10);
      if (today < pv.open_date || today > pv.close_date) {
        issues.push({
          code: 'OUTSIDE_WINDOW',
          severity: 'warning',
          message_ar: `فترة التقديم الرسمية لهذه الفئة هي من ${pv.open_date} إلى ${pv.close_date}.`,
          message_en: `Official application window for this category is ${pv.open_date} to ${pv.close_date}.`,
        });
      }

      if (pv.study_type_restriction !== 'all' && pv.study_type_restriction !== app.study_type) {
        issues.push({
          code: 'STUDY_TYPE_MISMATCH',
          severity: 'error',
          message_ar: `هذه الفئة مخصصة لطلبة الدراسة (${pv.study_type_restriction === 'morning' ? 'الصباحية' : 'المسائية'}) فقط.`,
          message_en: `This category is restricted to ${pv.study_type_restriction} study only.`,
        });
      }

      if (pv.national_id_required) {
        checkField(app.national_id, 'national_id', 'رقم البطاقة الوطنية الموحدة', 'National ID number');
      }
      if (pv.guardian_info_required) {
        checkField(app.guardian_name, 'guardian_name', 'اسم ولي الأمر', 'Guardian name');
        checkField(app.guardian_phone, 'guardian_phone', 'هاتف ولي الأمر', 'Guardian phone');
      }
      if (pv.family_info_required) {
        checkField(app.family_size, 'family_size', 'عدد أفراد الأسرة', 'Family size');
        checkField(app.family_income_source, 'family_income_source', 'مصدر دخل الأسرة', 'Family income source');
      }

      // Dynamic category-specific questions
      let questions: Array<{ key: string; label_ar: string; label_en: string; type: string; required?: boolean; expectedAnswer?: unknown }> = [];
      let answers: Record<string, unknown> = {};
      try {
        questions = JSON.parse(pv.eligibility_questions_json || '[]');
      } catch {
        questions = [];
      }
      try {
        answers = JSON.parse(app.eligibility_answers_json || '{}');
      } catch {
        answers = {};
      }

      for (const q of questions) {
        const ans = answers[q.key];
        if (q.required && (ans === undefined || ans === null || String(ans).trim() === '')) {
          missingFields.push({ field: `q_${q.key}`, label_ar: q.label_ar, label_en: q.label_en });
        } else if (q.expectedAnswer !== undefined && ans !== undefined && ans !== q.expectedAnswer) {
          issues.push({
            code: `ELIGIBILITY_Q_${q.key}`,
            severity: 'warning',
            message_ar: `إجابتك على شرط الأهلية "${q.label_ar}" قد لا تطابق الضوابط القياسية لهذه الفئة.`,
            message_en: `Your answer to "${q.label_en}" may not meet standard eligibility rules.`,
          });
        }
      }

      // Required documents check
      const reqDocs = db.prepare(`
        SELECT id, doc_code, title_ar, title_en, is_mandatory
        FROM document_requirements
        WHERE policy_version_id = ?
      `).all(pv.id) as Array<{ id: number; doc_code: string; title_ar: string; title_en: string; is_mandatory: number }>;

      const uploadedDocs = db.prepare(`
        SELECT doc_code, requirement_id FROM application_documents WHERE application_id = ?
      `).all(app.id) as Array<{ doc_code: string; requirement_id: number | null }>;

      for (const reqDoc of reqDocs) {
        const hasUpload = uploadedDocs.some(
          (u) => u.doc_code === reqDoc.doc_code || (u.requirement_id && u.requirement_id === reqDoc.id)
        );
        if (reqDoc.is_mandatory && !hasUpload) {
          missingDocuments.push({
            id: reqDoc.id,
            doc_code: reqDoc.doc_code,
            title_ar: reqDoc.title_ar,
            title_en: reqDoc.title_en,
          });
        }
      }

      // Estimate discount if no blocking errors
      const hasBlockingError = issues.some((i) => i.severity === 'error');
      if (!hasBlockingError && baseTuitionIqd > 0) {
        if (pv.discount_type === 'percentage') {
          const raw = Math.round((baseTuitionIqd * Number(pv.discount_value)) / 100);
          estimatedDiscountIqd = Math.min(raw, Number(pv.max_discount_iqd), baseTuitionIqd);
        } else {
          estimatedDiscountIqd = Math.min(Number(pv.discount_value), Number(pv.max_discount_iqd), baseTuitionIqd);
        }
      }
    }
  }

  if (missingDocuments.length > 0) {
    issues.push({
      code: 'MISSING_MANDATORY_DOCS',
      severity: 'error',
      message_ar: `يوجد ${missingDocuments.length} مستمسك(ات) إلزامية غير مرفوعة.`,
      message_en: `${missingDocuments.length} mandatory document(s) are missing.`,
    });
  }

  if (missingFields.length > 0) {
    issues.push({
      code: 'MISSING_FIELDS',
      severity: 'error',
      message_ar: `يوجد ${missingFields.length} حقل(حقول) مطلوبة لم تكتمل بعد.`,
      message_en: `${missingFields.length} required field(s) are incomplete.`,
    });
  }

  const hasError = issues.some((i) => i.severity === 'error');

  return {
    eligibleLikely: !hasError && issues.length === 0,
    canSubmit: !hasError,
    estimatedDiscountIqd,
    baseTuitionIqd,
    issues,
    missingFields,
    missingDocuments,
    duplicateApplications,
    disclaimer_ar: 'تنويه رسمي: هذا التقييم هو إرشاد أولي آلي فقط ولا يُعد موافقة رسمية على التخفيض. القرار النهائي يصدر حصراً عن اللجان والموظفين المخولين في جامعة وارث الأنبياء (عليه السلام).',
    disclaimer_en: 'Official Notice: This check provides preliminary guidance only and is not an official approval. Final decisions are issued exclusively by authorized University of Warith Al-Anbiyaa personnel.',
  };
}
