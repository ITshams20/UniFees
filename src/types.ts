export type Language = 'ar' | 'en';
export type UserRole = 'student' | 'registration' | 'finance' | 'manager' | 'admin' | 'support';

export interface AuthUser {
  id: number;
  username: string;
  email: string;
  role: UserRole;
  department_code: string | null;
  full_name_ar: string;
  full_name_en: string;
  phone: string | null;
  verification_status?: 'pending_verification' | 'verified' | 'needs_correction' | 'rejected';
  verification_note?: string;
}

export interface StudentProfile {
  user_id: number;
  university_student_id: string;
  national_id: string;
  college_id: number;
  department_id: number;
  program_id?: number | null;
  program_code?: string;
  program_name_ar?: string;
  program_name_en?: string;
  academic_stage: number;
  study_type: 'morning' | 'evening';
  admission_channel: string;
  academic_year_id: number;
  academic_year_code?: string;
  college_ar?: string;
  college_en?: string;
  department_ar?: string;
  department_en?: string;
  base_tuition_iqd: number;
  approved_discount_iqd: number;
  paid_amount_iqd: number;
  is_demo?: number;
  data_classification?: string;
}

export interface AcademicYear {
  id: number;
  code: string;
  label_ar: string;
  label_en: string;
  is_active: number;
  is_current: number;
}

export interface College {
  id: number;
  code: string;
  name_ar: string;
  name_en: string;
  annual_tuition_morning_iqd: number;
  annual_tuition_evening_iqd: number;
  is_active?: number;
}

export interface Department {
  id: number;
  college_id: number;
  name_ar: string;
  name_en: string;
  is_active?: number;
}

export interface AcademicProgram {
  id: number;
  college_id: number;
  department_id: number;
  college_code?: string;
  college_name_ar?: string;
  college_name_en?: string;
  department_name_ar?: string;
  department_name_en?: string;
  program_code: string;
  program_name_ar: string;
  program_name_en: string;
  study_type_availability: 'morning' | 'evening' | 'both';
  academic_duration_years: number;
  academic_year_id: number;
  academic_year_code?: string;
  is_active: number;
  tuition_morning_iqd: number;
  tuition_evening_iqd: number;
  data_classification: 'OFFICIAL DATA' | 'DEMO DATA' | 'UNVERIFIED DATA';
  source_url: string;
  verification_date: string;
}

export interface Installment {
  id: number;
  student_user_id: number;
  academic_year_id: number;
  installment_number: number;
  title_ar: string;
  title_en: string;
  amount_iqd: number;
  paid_iqd: number;
  due_date: string;
  status: 'pending' | 'partial' | 'paid' | 'overdue';
  is_demo: number;
  full_name_ar?: string;
  full_name_en?: string;
  university_student_id?: string;
}

export interface ApplicationVersion {
  id: number;
  application_id: number;
  version_number: number;
  official_form_code: string;
  reason: string;
  actor_ar?: string;
  actor_en?: string;
  created_at: string;
}

export interface SupportDepartment {
  id: number;
  code: string;
  name_ar: string;
  name_en: string;
  description_ar: string;
  description_en: string;
}

export interface EligibilityQuestion {
  key: string;
  label_ar: string;
  label_en: string;
  type: 'boolean' | 'text' | 'select';
  options_ar?: string[];
  options_en?: string[];
  required?: boolean;
  expectedAnswer?: unknown;
}

export interface DocumentRequirement {
  id: number;
  policy_version_id: number;
  doc_code: string;
  title_ar: string;
  title_en: string;
  description_ar: string;
  description_en: string;
  is_mandatory: number;
  allowed_mimes: string;
  max_size_mb: number;
}

export interface PolicyVersion {
  id: number;
  policy_id: number;
  policy_code: string;
  category_ar: string;
  category_en: string;
  policy_is_active: number;
  version_number: number;
  academic_year_id: number;
  academic_year_code: string;
  year_label_ar: string;
  year_label_en: string;
  discount_type: 'percentage' | 'fixed';
  discount_value: number;
  max_discount_iqd: number;
  study_type_restriction: 'all' | 'morning' | 'evening';
  combinable: number;
  approval_authority_ar: string;
  approval_authority_en: string;
  eligibility_conditions_ar: string;
  eligibility_conditions_en: string;
  eligibility_questions: EligibilityQuestion[];
  family_info_required: number;
  guardian_info_required: number;
  national_id_required: number;
  open_date: string;
  close_date: string;
  policy_reference_ar: string;
  policy_reference_en: string;
  source_document_url: string;
  is_published: number;
  document_requirements: DocumentRequirement[];
}

export interface UploadedDocument {
  id: number;
  application_id: number;
  requirement_id: number | null;
  doc_code: string;
  original_filename: string;
  mime_type: string;
  file_size_bytes: number;
  created_at: string;
}

export interface EligibilityReport {
  eligibleLikely: boolean;
  canSubmit: boolean;
  estimatedDiscountIqd: number;
  baseTuitionIqd: number;
  issues: Array<{ code: string; severity: 'error' | 'warning'; message_ar: string; message_en: string }>;
  missingFields: Array<{ field: string; label_ar: string; label_en: string }>;
  missingDocuments: Array<{ id: number; doc_code: string; title_ar: string; title_en: string }>;
  duplicateApplications: Array<{ id: number; reference_number: string | null; status: string }>;
  disclaimer_ar: string;
  disclaimer_en: string;
}

export interface StudentApplication {
  id: number;
  reference_number: string | null;
  student_user_id: number;
  academic_year_id: number;
  academic_year_code?: string;
  policy_id: number | null;
  policy_version_id: number | null;
  category_ar?: string;
  category_en?: string;
  version_number?: number;
  status:
    | 'draft'
    | 'submitted'
    | 'under_review'
    | 'needs_documents'
    | 'verified'
    | 'pending_approval'
    | 'forwarded_approval'
    | 'approved'
    | 'rejected'
    | 'applied'
    | 'cancelled';
  full_legal_name: string;
  university_student_id: string;
  national_id: string;
  college_id: number | null;
  college_ar?: string;
  college_en?: string;
  department_id: number | null;
  department_ar?: string;
  department_en?: string;
  academic_stage: number;
  study_type: 'morning' | 'evening';
  admission_channel: string;
  phone: string;
  email: string;
  governorate: string;
  city: string;
  district_neighborhood: string;
  residence_type: string;
  guardian_name: string;
  guardian_relation: string;
  guardian_phone: string;
  family_size: number | null;
  family_income_source: string;
  reason_for_application: string;
  previous_discount_history: string;
  previous_academic_year_info: string;
  supporting_explanation: string;
  eligibility_answers_json: string;
  declaration_accepted: number;
  approved_discount_iqd: number;
  discount_applied_to_ledger: number;
  rejection_reason: string;
  is_demo?: number;
  submitted_at: string | null;
  created_at: string;
  updated_at: string;
  policy_reference_ar?: string;
  policy_reference_en?: string;
  approval_authority_ar?: string;
  approval_authority_en?: string;
  discount_type?: 'percentage' | 'fixed';
  discount_value?: number;
  annual_tuition_morning_iqd?: number;
  annual_tuition_evening_iqd?: number;
}

export interface SupportTicket {
  id: number;
  ticket_number: string;
  student_user_id: number;
  department_code: string;
  dept_name_ar: string;
  dept_name_en: string;
  related_application_id: number | null;
  related_application_ref: string;
  subject: string;
  description: string;
  status: 'waiting' | 'assigned' | 'in_progress' | 'resolved';
  priority: 'low' | 'normal' | 'high' | 'urgent';
  assigned_to: number | null;
  assigned_name_ar?: string;
  assigned_name_en?: string;
  student_name_ar: string;
  student_name_en: string;
  student_email?: string;
  student_phone?: string;
  university_student_id?: string;
  college_ar?: string;
  college_en?: string;
  chatbot_transcript_json: string;
  first_response_at: string | null;
  resolved_at: string | null;
  rating: number | null;
  rating_comment: string;
  unread_for_student: number;
  unread_for_staff: number;
  created_at: string;
  updated_at: string;
}

export interface SupportMessage {
  id: number;
  ticket_id: number;
  sender_user_id: number;
  sender_role: string;
  sender_name_ar: string;
  sender_name_en: string;
  message_text: string;
  is_internal_note: number;
  attachment_filename: string | null;
  attachment_mime: string | null;
  attachment_size: number | null;
  created_at: string;
}

export interface NotificationItem {
  id: number;
  type: string;
  title_ar: string;
  title_en: string;
  body_ar: string;
  body_en: string;
  related_entity_type: string | null;
  related_entity_id: number | null;
  is_read: number;
  created_at: string;
}

export interface KnowledgeArticle {
  id: number;
  slug: string;
  category: string;
  title_ar: string;
  title_en: string;
  content_ar: string;
  content_en: string;
  keywords_ar: string;
  keywords_en: string;
  policy_reference: string;
  source_url: string;
  is_active: number;
  updated_at: string;
}
