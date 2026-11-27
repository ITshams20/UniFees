import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { runSafeMigrations } from './migrations.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOAD_DIR = path.resolve(process.cwd(), 'storage', 'uploads');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const DB_PATH = path.join(DATA_DIR, 'unifees.db');
export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS academic_years (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      label_ar TEXT NOT NULL,
      label_en TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      is_current INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS colleges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      annual_tuition_morning_iqd INTEGER NOT NULL,
      annual_tuition_evening_iqd INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS departments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      college_id INTEGER NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('student', 'registration', 'finance', 'admin', 'support')),
      department_code TEXT,
      full_name_ar TEXT NOT NULL,
      full_name_en TEXT NOT NULL,
      phone TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS student_profiles (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      university_student_id TEXT NOT NULL UNIQUE,
      national_id TEXT,
      college_id INTEGER NOT NULL REFERENCES colleges(id),
      department_id INTEGER NOT NULL REFERENCES departments(id),
      academic_stage INTEGER NOT NULL DEFAULT 1,
      study_type TEXT NOT NULL CHECK(study_type IN ('morning', 'evening')),
      admission_channel TEXT NOT NULL,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id),
      base_tuition_iqd INTEGER NOT NULL DEFAULT 0,
      approved_discount_iqd INTEGER NOT NULL DEFAULT 0,
      paid_amount_iqd INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS discount_policies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      category_ar TEXT NOT NULL,
      category_en TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS discount_policy_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      policy_id INTEGER NOT NULL REFERENCES discount_policies(id) ON DELETE CASCADE,
      version_number INTEGER NOT NULL,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id),
      discount_type TEXT NOT NULL CHECK(discount_type IN ('percentage', 'fixed')),
      discount_value REAL NOT NULL,
      max_discount_iqd INTEGER NOT NULL,
      study_type_restriction TEXT NOT NULL DEFAULT 'all' CHECK(study_type_restriction IN ('all', 'morning', 'evening')),
      combinable INTEGER NOT NULL DEFAULT 0,
      approval_authority_ar TEXT NOT NULL,
      approval_authority_en TEXT NOT NULL,
      eligibility_conditions_ar TEXT NOT NULL,
      eligibility_conditions_en TEXT NOT NULL,
      eligibility_questions_json TEXT NOT NULL DEFAULT '[]',
      family_info_required INTEGER NOT NULL DEFAULT 0,
      guardian_info_required INTEGER NOT NULL DEFAULT 0,
      national_id_required INTEGER NOT NULL DEFAULT 1,
      open_date TEXT NOT NULL,
      close_date TEXT NOT NULL,
      policy_reference_ar TEXT NOT NULL,
      policy_reference_en TEXT NOT NULL,
      source_document_url TEXT,
      is_published INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(policy_id, version_number)
    );

    CREATE TABLE IF NOT EXISTS document_requirements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      policy_version_id INTEGER NOT NULL REFERENCES discount_policy_versions(id) ON DELETE CASCADE,
      doc_code TEXT NOT NULL,
      title_ar TEXT NOT NULL,
      title_en TEXT NOT NULL,
      description_ar TEXT NOT NULL DEFAULT '',
      description_en TEXT NOT NULL DEFAULT '',
      is_mandatory INTEGER NOT NULL DEFAULT 1,
      allowed_mimes TEXT NOT NULL DEFAULT 'application/pdf,image/jpeg,image/png',
      max_size_mb INTEGER NOT NULL DEFAULT 5
    );

    CREATE TABLE IF NOT EXISTS student_applications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reference_number TEXT UNIQUE,
      student_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id),
      policy_id INTEGER REFERENCES discount_policies(id),
      policy_version_id INTEGER REFERENCES discount_policy_versions(id),
      status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'submitted', 'under_review', 'needs_documents', 'forwarded_approval', 'approved', 'rejected')),
      full_legal_name TEXT NOT NULL DEFAULT '',
      university_student_id TEXT NOT NULL DEFAULT '',
      national_id TEXT NOT NULL DEFAULT '',
      college_id INTEGER REFERENCES colleges(id),
      department_id INTEGER REFERENCES departments(id),
      academic_stage INTEGER NOT NULL DEFAULT 1,
      study_type TEXT NOT NULL DEFAULT 'morning',
      admission_channel TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      governorate TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '',
      district_neighborhood TEXT NOT NULL DEFAULT '',
      residence_type TEXT NOT NULL DEFAULT '',
      guardian_name TEXT NOT NULL DEFAULT '',
      guardian_relation TEXT NOT NULL DEFAULT '',
      guardian_phone TEXT NOT NULL DEFAULT '',
      family_size INTEGER,
      family_income_source TEXT NOT NULL DEFAULT '',
      reason_for_application TEXT NOT NULL DEFAULT '',
      previous_discount_history TEXT NOT NULL DEFAULT '',
      previous_academic_year_info TEXT NOT NULL DEFAULT '',
      supporting_explanation TEXT NOT NULL DEFAULT '',
      eligibility_answers_json TEXT NOT NULL DEFAULT '{}',
      preliminary_check_json TEXT NOT NULL DEFAULT '{}',
      declaration_accepted INTEGER NOT NULL DEFAULT 0,
      approved_discount_iqd INTEGER NOT NULL DEFAULT 0,
      discount_applied_to_ledger INTEGER NOT NULL DEFAULT 0,
      rejection_reason TEXT NOT NULL DEFAULT '',
      reviewed_by INTEGER REFERENCES users(id),
      approved_by INTEGER REFERENCES users(id),
      submitted_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS application_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      application_id INTEGER NOT NULL REFERENCES student_applications(id) ON DELETE CASCADE,
      requirement_id INTEGER REFERENCES document_requirements(id) ON DELETE SET NULL,
      doc_code TEXT NOT NULL,
      original_filename TEXT NOT NULL,
      stored_filename TEXT NOT NULL UNIQUE,
      mime_type TEXT NOT NULL,
      file_size_bytes INTEGER NOT NULL,
      sha256_hash TEXT NOT NULL,
      uploaded_by INTEGER NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS application_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      application_id INTEGER NOT NULL REFERENCES student_applications(id) ON DELETE CASCADE,
      actor_user_id INTEGER NOT NULL REFERENCES users(id),
      action TEXT NOT NULL,
      from_status TEXT,
      to_status TEXT,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS tuition_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id),
      receipt_number TEXT NOT NULL UNIQUE,
      amount_iqd INTEGER NOT NULL CHECK(amount_iqd > 0),
      payment_method TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      recorded_by INTEGER NOT NULL REFERENCES users(id),
      paid_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS financial_adjustments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      application_id INTEGER REFERENCES student_applications(id),
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id),
      adjustment_type TEXT NOT NULL CHECK(adjustment_type IN ('discount_applied', 'fee_waiver', 'manual_adjustment')),
      amount_iqd INTEGER NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_by INTEGER NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS chatbot_knowledge (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      title_ar TEXT NOT NULL,
      title_en TEXT NOT NULL,
      content_ar TEXT NOT NULL,
      content_en TEXT NOT NULL,
      keywords_ar TEXT NOT NULL DEFAULT '',
      keywords_en TEXT NOT NULL DEFAULT '',
      policy_reference TEXT NOT NULL DEFAULT '',
      source_url TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      updated_by INTEGER REFERENCES users(id),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS chatbot_feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id),
      session_id TEXT NOT NULL,
      question_text TEXT NOT NULL,
      answer_text TEXT NOT NULL,
      helpful INTEGER NOT NULL CHECK(helpful IN (0, 1)),
      comment TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS support_departments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      description_ar TEXT NOT NULL,
      description_en TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS support_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_number TEXT NOT NULL UNIQUE,
      student_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      department_code TEXT NOT NULL REFERENCES support_departments(code),
      related_application_id INTEGER REFERENCES student_applications(id),
      related_application_ref TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting', 'assigned', 'in_progress', 'resolved')),
      priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('low', 'normal', 'high', 'urgent')),
      assigned_to INTEGER REFERENCES users(id),
      chatbot_transcript_json TEXT NOT NULL DEFAULT '[]',
      first_response_at TEXT,
      resolved_at TEXT,
      rating INTEGER CHECK(rating IS NULL OR (rating >= 1 AND rating <= 5)),
      rating_comment TEXT NOT NULL DEFAULT '',
      unread_for_student INTEGER NOT NULL DEFAULT 0,
      unread_for_staff INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS support_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
      sender_user_id INTEGER NOT NULL REFERENCES users(id),
      sender_role TEXT NOT NULL,
      message_text TEXT NOT NULL,
      is_internal_note INTEGER NOT NULL DEFAULT 0,
      attachment_filename TEXT,
      attachment_stored_name TEXT,
      attachment_mime TEXT,
      attachment_size INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS support_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
      from_department TEXT,
      to_department TEXT NOT NULL,
      assigned_by INTEGER NOT NULL REFERENCES users(id),
      assigned_to INTEGER REFERENCES users(id),
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      title_ar TEXT NOT NULL,
      title_en TEXT NOT NULL,
      body_ar TEXT NOT NULL,
      body_en TEXT NOT NULL,
      related_entity_type TEXT,
      related_entity_id INTEGER,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS employee_activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id INTEGER NOT NULL REFERENCES users(id),
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      details_json TEXT NOT NULL DEFAULT '{}',
      ip_address TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_apps_student ON student_applications(student_user_id);
    CREATE INDEX IF NOT EXISTS idx_apps_status ON student_applications(status);
    CREATE INDEX IF NOT EXISTS idx_apps_year ON student_applications(academic_year_id);
    CREATE INDEX IF NOT EXISTS idx_policy_versions_year ON discount_policy_versions(academic_year_id, is_published);
    CREATE INDEX IF NOT EXISTS idx_tickets_student ON support_tickets(student_user_id);
    CREATE INDEX IF NOT EXISTS idx_tickets_dept_status ON support_tickets(department_code, status);
    CREATE INDEX IF NOT EXISTS idx_messages_ticket ON support_messages(ticket_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read);
    CREATE INDEX IF NOT EXISTS idx_logs_actor ON employee_activity_logs(actor_user_id, created_at);
  `);

  seedInitialData();
  runSafeMigrations();
}

function seedInitialData(): void {
  const existingUsers = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  if (existingUsers.cnt > 0) return;

  const seedTx = db.transaction(() => {
    // 1. Academic Years
    const insertYear = db.prepare(`
      INSERT INTO academic_years (code, label_ar, label_en, is_active, is_current)
      VALUES (?, ?, ?, ?, ?)
    `);
    const y2025 = insertYear.run('2025-2026', 'العام الدراسي ٢٠٢٥-٢٠٢٦', '2025-2026 Academic Year', 1, 0).lastInsertRowid as number;
    const y2026 = insertYear.run('2026-2027', 'العام الدراسي ٢٠٢٦-٢٠٢٧', '2026-2027 Academic Year', 1, 1).lastInsertRowid as number;

    // 2. Colleges & Departments
    const insertCollege = db.prepare(`
      INSERT INTO colleges (code, name_ar, name_en, annual_tuition_morning_iqd, annual_tuition_evening_iqd)
      VALUES (?, ?, ?, ?, ?)
    `);
    const cEng = insertCollege.run('ENG', 'كلية الهندسة', 'College of Engineering', 3250000, 2900000).lastInsertRowid as number;
    const cMed = insertCollege.run('MED', 'كلية الطب', 'College of Medicine', 9500000, 9500000).lastInsertRowid as number;
    const cNur = insertCollege.run('NUR', 'كلية التمريض', 'College of Nursing', 2750000, 2500000).lastInsertRowid as number;
    const cLaw = insertCollege.run('LAW', 'كلية القانون', 'College of Law', 2100000, 1900000).lastInsertRowid as number;
    const cAdm = insertCollege.run('ADM', 'كلية الإدارة والاقتصاد', 'College of Administration & Economics', 2000000, 1800000).lastInsertRowid as number;
    const cIsl = insertCollege.run('ISL', 'كلية العلوم الإسلامية', 'College of Islamic Sciences', 1500000, 1400000).lastInsertRowid as number;

    const insertDept = db.prepare(`INSERT INTO departments (college_id, name_ar, name_en) VALUES (?, ?, ?)`);
    const dCivil = insertDept.run(cEng, 'قسم الهندسة المدنية', 'Civil Engineering').lastInsertRowid as number;
    const dBio = insertDept.run(cEng, 'قسم هندسة الطب الحياتي', 'Biomedical Engineering').lastInsertRowid as number;
    const dMed = insertDept.run(cMed, 'قسم الطب العام', 'General Medicine').lastInsertRowid as number;
    const dNur = insertDept.run(cNur, 'قسم علوم التمريض', 'Nursing Sciences').lastInsertRowid as number;
    const dLaw = insertDept.run(cLaw, 'قسم القانون العام والخاص', 'Public & Private Law').lastInsertRowid as number;
    const dAcc = insertDept.run(cAdm, 'قسم المحاسبة', 'Accounting').lastInsertRowid as number;
    const dIsl = insertDept.run(cIsl, 'قسم الفقه وأصوله', 'Fiqh & Foundations').lastInsertRowid as number;

    // 3. Support Departments
    const insertSupportDept = db.prepare(`
      INSERT INTO support_departments (code, name_ar, name_en, description_ar, description_en)
      VALUES (?, ?, ?, ?, ?)
    `);
    insertSupportDept.run('registration', 'التسجيل وشؤون الطلبة', 'Registration', 'التحقق من الوثائق، تعديل البيانات الأكاديمية، ومتابعة استمارات التخفيض', 'Document verification, academic records, and discount application intake');
    insertSupportDept.run('finance', 'الحسابات والمالية', 'Finance', 'احتساب الأقساط، تفعيل التخفيضات المعتمدة، وصلات الدفع، والرصيد المتبقي', 'Tuition ledgers, applying approved discounts, payment receipts, and balances');
    insertSupportDept.run('student_affairs', 'شؤون الطلبة والرعاية', 'Student Affairs', 'الإرشاد الطلابي والحالات الإنسانية والاجتماعية والاستفسارات العامة', 'Student welfare, humanitarian cases, and general student guidance');
    insertSupportDept.run('technical', 'الدعم الفني للنظام', 'Technical Support', 'حل مشاكل رفع الملفات، الدخول للحساب، واستخدام بوابة UniFees', 'File upload assistance, portal access, and UniFees technical help');

    // 4. Users (Demo test accounts for every role; clearly fictional demo data)
    const demoPassHash = hashPassword('Warith@2026');
    const insertUser = db.prepare(`
      INSERT INTO users (username, email, password_hash, role, department_code, full_name_ar, full_name_en, phone)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const uAdmin = insertUser.run('admin', 'admin@unifees.uowa.demo', demoPassHash, 'admin', null, 'د. حيدر عبد الأمير الخفاجي', 'Dr. Haider Al-Khafaji', '07800001001').lastInsertRowid as number;
    const uReg = insertUser.run('registration1', 'registration@unifees.uowa.demo', demoPassHash, 'registration', 'registration', 'أ. سارة محمد الكربلائي', 'Sara Al-Karbalaei', '07800001002').lastInsertRowid as number;
    const uFin = insertUser.run('finance1', 'finance@unifees.uowa.demo', demoPassHash, 'finance', 'finance', 'أ. مصطفى كريم الحلي', 'Mustafa Al-Hilli', '07800001003').lastInsertRowid as number;
    const uSup = insertUser.run('support1', 'support@unifees.uowa.demo', demoPassHash, 'support', 'student_affairs', 'أ. فاطمة مهدي الزبيدي', 'Fatima Al-Zubaidi', '07800001004').lastInsertRowid as number;
    const uStu1 = insertUser.run('student1', 'ali.jubouri@student.uowa.demo', demoPassHash, 'student', null, 'علي حسين جاسم الجبوري', 'Ali Hussein Al-Jubouri', '07710002001').lastInsertRowid as number;
    const uStu2 = insertUser.run('student2', 'zainab.mousawi@student.uowa.demo', demoPassHash, 'student', null, 'زينب كريم حسن الموسوي', 'Zainab Kareem Al-Mousawi', '07710002002').lastInsertRowid as number;
    const uStu3 = insertUser.run('student3', 'hassan.taie@student.uowa.demo', demoPassHash, 'student', null, 'حسن علي فاضل الطائي', 'Hassan Ali Al-Taie', '07710002003').lastInsertRowid as number;

    // 5. Student Profiles
    const insertProfile = db.prepare(`
      INSERT INTO student_profiles (
        user_id, university_student_id, national_id, college_id, department_id,
        academic_stage, study_type, admission_channel, academic_year_id,
        base_tuition_iqd, approved_discount_iqd, paid_amount_iqd
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertProfile.run(uStu1, 'UOWA-2026-04128', '199912045123', cEng, dCivil, 2, 'morning', 'القبول المركزي الأهلي', y2026, 3250000, 0, 1000000);
    insertProfile.run(uStu2, 'UOWA-2026-01894', '200105188310', cMed, dMed, 3, 'morning', 'القبول المركزي الأهلي', y2026, 9500000, 1425000, 3500000);
    insertProfile.run(uStu3, 'UOWA-2026-07312', '200208114902', cAdm, dAcc, 1, 'evening', 'القبول المباشر المسائي', y2026, 1800000, 0, 600000);

    // 6. Discount Policies, Versions, and Dynamic Document Requirements
    const insertPolicy = db.prepare(`
      INSERT INTO discount_policies (code, category_ar, category_en, is_active) VALUES (?, ?, ?, 1)
    `);
    const insertVersion = db.prepare(`
      INSERT INTO discount_policy_versions (
        policy_id, version_number, academic_year_id, discount_type, discount_value, max_discount_iqd,
        study_type_restriction, combinable, approval_authority_ar, approval_authority_en,
        eligibility_conditions_ar, eligibility_conditions_en, eligibility_questions_json,
        family_info_required, guardian_info_required, national_id_required,
        open_date, close_date, policy_reference_ar, policy_reference_en, source_document_url,
        is_published, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);
    const insertDocReq = db.prepare(`
      INSERT INTO document_requirements (
        policy_version_id, doc_code, title_ar, title_en, description_ar, description_en, is_mandatory, allowed_mimes, max_size_mb
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'application/pdf,image/jpeg,image/png', 5)
    `);

    // Policy 1: Martyrs' Families
    const pMartyrs = insertPolicy.run('MARTYRS_FAMILY', 'تخفيض ذوي الشهداء والسجناء السياسيين', 'Martyrs & Political Prisoners Families Discount').lastInsertRowid as number;
    // Historical 2025-2026 version (retained for historical accuracy)
    const pvMartyrs25 = insertVersion.run(
      pMartyrs, 1, y2025, 'percentage', 50, 4750000, 'all', 0,
      'لجنة التخفيضات المركزية ومؤسسة الشهداء', 'Central Discount Committee & Martyrs Foundation',
      'يشترط تقديم تأييد رسمي ساري المفعول من مؤسسة الشهداء أو مؤسسة السجناء السياسيين للدرجة المشمولة بالقانون.',
      'Requires a valid official verification letter from the Martyrs Foundation or Political Prisoners Foundation for eligible kinship.',
      JSON.stringify([
        { key: 'has_foundation_letter', label_ar: 'هل لديك كتاب تأييد رسمي صادر من مؤسسة الشهداء للعام الحالي؟', label_en: 'Do you hold a valid official confirmation letter from the Martyrs Foundation for this year?', type: 'boolean', required: true, expectedAnswer: true },
        { key: 'kinship_degree', label_ar: 'درجة القرابة بالشهيد (الدرجة الأولى / الثانية)', label_en: 'Degree of kinship (First / Second degree)', type: 'select', options_ar: ['الدرجة الأولى (ابن/ابنة/زوج/زوجة)', 'الدرجة الثانية (أخ/أخت/حفيد)'], options_en: ['First Degree', 'Second Degree'], required: true }
      ]),
      0, 1, 1, '2025-09-01', '2025-12-15',
      'ضوابط التخفيض للعام ٢٠٢٥-٢٠٢٦ — قرار مجلس الجامعة رقم ٤٢', '2025-2026 Discount Guidelines — University Council Resolution #42',
      'https://uowa.edu.iq/arabic/discount-guidelines', uAdmin
    ).lastInsertRowid as number;
    insertDocReq.run(pvMartyrs25, 'MARTYRS_ID', 'هوية مؤسسة الشهداء أو كتاب التأييد الرسمي', 'Martyrs Foundation ID or Official Confirmation Letter', 'نسخة ملونة واضحة ومصدقة للعام الدراسي', 'Clear stamped copy for the academic year', 1);

    // Current 2026-2027 version
    const pvMartyrs26 = insertVersion.run(
      pMartyrs, 2, y2026, 'percentage', 50, 5000000, 'all', 0,
      'لجنة التخفيضات المركزية / رئاسة الجامعة', 'Central Discount Committee / University Presidency',
      'يشترط أن يكون الطالب مشمولاً بقانون مؤسسة الشهداء أو السجناء السياسيين وتقديم كتاب تأييد موجه إلى جامعة وارث الأنبياء (عليه السلام).',
      'Student must be covered under Martyrs or Political Prisoners Foundation regulations with an official letter addressed to University of Warith Al-Anbiyaa.',
      JSON.stringify([
        { key: 'has_foundation_letter', label_ar: 'هل يتوفر كتاب تأييد رسمي معنون إلى جامعة وارث الأنبياء (عليه السلام)؟', label_en: 'Is an official letter addressed to University of Warith Al-Anbiyaa available?', type: 'boolean', required: true, expectedAnswer: true },
        { key: 'not_benefiting_other', label_ar: 'هل تؤكد عدم الجمع مع منحة دراسية ممولة بالكامل؟', label_en: 'Do you confirm you are not receiving another full-tuition scholarship?', type: 'boolean', required: true, expectedAnswer: true }
      ]),
      0, 1, 1, '2026-09-01', '2027-02-28',
      'دليل ضوابط التخفيض ٢٠٢٦-٢٠٢٧ — البند أولاً (ذوو الشهداء)', '2026-2027 Discount Policy Manual — Section 1 (Martyrs Families)',
      'https://uowa.edu.iq/arabic/discount-guidelines', uAdmin
    ).lastInsertRowid as number;
    insertDocReq.run(pvMartyrs26, 'MARTYRS_LETTER', 'كتاب تأييد مؤسسة الشهداء / السجناء السياسيين', 'Official Martyrs / Political Prisoners Letter', 'كتاب رسمي ساري المفعول للعام الدراسي ٢٠٢٦-٢٠٢٧', 'Valid official letter for 2026-2027', 1);
    insertDocReq.run(pvMartyrs26, 'NATIONAL_ID', 'البطاقة الوطنية الموحدة للطالب', 'Student Unified National ID', 'الوجهان الأمامي والخلفي في ملف واحد', 'Front and back in a clear scan', 1);
    insertDocReq.run(pvMartyrs26, 'UNI_ID_RECEIPT', 'وصل التسجيل أو هوية الطالب الجامعية', 'University Student ID or Registration Receipt', 'إثبات الاستمرار بالدوام', 'Proof of active enrollment', 1);

    // Policy 2: Social Welfare & Financial Hardship
    const pSocial = insertPolicy.run('SOCIAL_WELFARE', 'تخفيض الرعاية الاجتماعية والدخل المحدود', 'Social Welfare & Financial Hardship Discount').lastInsertRowid as number;
    const pvSocial26 = insertVersion.run(
      pSocial, 1, y2026, 'percentage', 25, 2000000, 'all', 0,
      'لجنة الرعاية الاجتماعية والعمادة المختصة', 'Social Welfare Committee & College Dean',
      'مخصص للطلبة من ذوي الدخل المحدود أو المشمولين بشبكة الحماية الاجتماعية أو الأيتام بعد التحقق من دخل الأسرة وعدد أفرادها.',
      'For students from low-income households, social protection beneficiaries, or orphans subject to family income and household size verification.',
      JSON.stringify([
        { key: 'social_protection_card', label_ar: 'هل الأسرة مشمولة بشبكة الحماية الاجتماعية أو راتب الرعاية؟', label_en: 'Is the household enrolled in the Social Protection Network?', type: 'boolean', required: true, expectedAnswer: true },
        { key: 'household_no_govt_salary', label_ar: 'هل يعاني المعيل من انعدام أو محدودية الدخل الشهري الثابت؟', label_en: 'Does the breadwinner have limited or no fixed monthly income?', type: 'boolean', required: true, expectedAnswer: true }
      ]),
      1, 1, 1, '2026-09-01', '2027-02-28',
      'دليل ضوابط التخفيض ٢٠٢٦-٢٠٢٧ — البند ثانياً (الرعاية الاجتماعية)', '2026-2027 Discount Policy Manual — Section 2 (Social Welfare)',
      'https://uowa.edu.iq/arabic/discount-guidelines', uAdmin
    ).lastInsertRowid as number;
    insertDocReq.run(pvSocial26, 'WELFARE_CARD', 'هوية أو تأييد شبكة الحماية الاجتماعية / تأييد المجلس البلدي', 'Social Protection Card or Municipal Income Letter', 'وثيقة رسمية تثبت الحالة الاجتماعية', 'Official document verifying social/income status', 1);
    insertDocReq.run(pvSocial26, 'FAMILY_CARD', 'بطاقة السكن أو البطاقة التموينية للأسرة', 'Residence Card or Family Ration Card', 'لإثبات عدد أفراد الأسرة ومحل السكن', 'To verify family size and residence', 1);
    insertDocReq.run(pvSocial26, 'NATIONAL_ID', 'البطاقة الوطنية للطالب وولي الأمر', 'Student & Guardian National IDs', 'نسخ واضحة', 'Clear scans', 1);
    insertDocReq.run(pvSocial26, 'DEATH_CERT', 'شهادة وفاة المعيل (في حالة اليتم)', 'Breadwinner Death Certificate (if applicable)', 'يرفق في حال التقديم كيتيم الأبوين أو الأب', 'Attach if applying under orphan status', 0);

    // Policy 3: Siblings & Spouses Enrolled
    const pSiblings = insertPolicy.run('SIBLINGS_SPOUSES', 'تخفيض الأشقاء والأزواج في الجامعة', 'Enrolled Siblings & Spouses Discount').lastInsertRowid as number;
    const pvSiblings26 = insertVersion.run(
      pSiblings, 1, y2026, 'percentage', 15, 1500000, 'all', 0,
      'قسم التسجيل وشؤون الطلبة والمالية', 'Registration & Finance Directorate',
      'يُمنح عند وجود أخوين أو أكثر أو زوجين يدرسان في جامعة وارث الأنبياء (عليه السلام) في نفس العام الدراسي بصورة مستمرة.',
      'Granted when two or more siblings or spouses are concurrently enrolled at University of Warith Al-Anbiyaa during the same academic year.',
      JSON.stringify([
        { key: 'sibling_enrolled_active', label_ar: 'هل الشقيق أو الزوج مسجل ومستمر بالدوام للعام ٢٠٢٦-٢٠٢٧؟', label_en: 'Is your sibling or spouse actively enrolled for 2026-2027?', type: 'boolean', required: true, expectedAnswer: true },
        { key: 'sibling_uni_id', label_ar: 'اذكر الرقم الجامعي للشقيق أو الزوج المسجل في الجامعة', label_en: 'Provide the enrolled sibling or spouse University ID', type: 'text', required: true }
      ]),
      1, 0, 1, '2026-09-01', '2027-02-28',
      'دليل ضوابط التخفيض ٢٠٢٦-٢٠٢٧ — البند ثالثاً (الأشقاء والأزواج)', '2026-2027 Discount Policy Manual — Section 3 (Siblings & Spouses)',
      'https://uowa.edu.iq/arabic/discount-guidelines', uAdmin
    ).lastInsertRowid as number;
    insertDocReq.run(pvSiblings26, 'SIBLING_PROOF', 'تأييد استمرار بالدوام للشقيق / الزوج أو عقد الزواج', 'Sibling Enrollment Proof or Marriage Certificate', 'صادر من قسم التسجيل أو وثيقة رسمية', 'Issued by Registration or official marriage certificate', 1);
    insertDocReq.run(pvSiblings26, 'RATION_OR_ID', 'البطاقة الوطنية للطالب والشقيق لإثبات صلة القرابة', 'National IDs of Both Students', 'لإثبات تطابق اللقب وصلة القرابة', 'To confirm kinship', 1);

    // Policy 4: Academic Excellence
    const pExcellence = insertPolicy.run('ACADEMIC_EXCELLENCE', 'تخفيض التفوق العلمي والأوائل', 'Academic Excellence & Top-Ranked Discount').lastInsertRowid as number;
    const pvExcellence26 = insertVersion.run(
      pExcellence, 1, y2026, 'percentage', 20, 2200000, 'morning', 0,
      'مجلس الكلية ومساعد رئيس الجامعة للشؤون العلمية', 'College Council & Vice President for Academic Affairs',
      'يشمل الطلبة الأوائل على الأقسام العلمية في المراحل السابقة أو الحاصلين على معدلات تنافسية عالية في الدراسة الصباحية.',
      'Covers top-ranked students in their academic departments or high-GPA achievers in morning study programs.',
      JSON.stringify([
        { key: 'top_three_rank', label_ar: 'هل كنت ضمن الثلاثة الأوائل على القسم في العام الدراسي السابق؟', label_en: 'Were you ranked among the top 3 in your department last year?', type: 'boolean', required: true, expectedAnswer: true },
        { key: 'no_disciplinary_action', label_ar: 'هل سجلك الجامعي خالٍ من أي عقوبة انضباطية أو رسوب؟', label_en: 'Is your academic record free of disciplinary actions or failed courses?', type: 'boolean', required: true, expectedAnswer: true }
      ]),
      0, 0, 1, '2026-09-01', '2027-02-28',
      'دليل ضوابط التخفيض ٢٠٢٦-٢٠٢٧ — البند رابعاً (التفوق العلمي)', '2026-2027 Discount Policy Manual — Section 4 (Academic Excellence)',
      'https://uowa.edu.iq/arabic/discount-guidelines', uAdmin
    ).lastInsertRowid as number;
    insertDocReq.run(pvExcellence26, 'TRANSCRIPT', 'وثيقة درجات مصدقة للعام السابق تبين التسلسل والمعدل', 'Certified Previous Year Transcript Showing Rank & GPA', 'مختومة من شعبة التسجيل في الكلية', 'Stamped by College Registration Office', 1);
    insertDocReq.run(pvExcellence26, 'NATIONAL_ID', 'البطاقة الوطنية الموحدة', 'Unified National ID', 'نسخة واضحة', 'Clear scan', 1);

    // Policy 5: Staff & Faculty Dependents
    const pStaff = insertPolicy.run('STAFF_DEPENDENTS', 'تخفيض أبناء التدريسيين والموظفين', 'University Faculty & Staff Dependents Discount').lastInsertRowid as number;
    const pvStaff26 = insertVersion.run(
      pStaff, 1, y2026, 'percentage', 35, 3500000, 'all', 0,
      'الموارد البشرية ورئاسة الجامعة', 'Human Resources & University Presidency',
      'يُمنح لأبناء وأزواج التدريسيين والموظفين المثبتين على الملاك الدائم في جامعة وارث الأنبياء (عليه السلام).',
      'Granted to children and spouses of permanent faculty and staff members at University of Warith Al-Anbiyaa.',
      JSON.stringify([
        { key: 'parent_permanent_staff', label_ar: 'هل أحد الوالدين أو الزوج موظف/تدريسي مستمر بالخدمة في الجامعة؟', label_en: 'Is your parent or spouse currently serving as permanent university staff/faculty?', type: 'boolean', required: true, expectedAnswer: true }
      ]),
      0, 1, 1, '2026-09-01', '2027-02-28',
      'دليل ضوابط التخفيض ٢٠٢٦-٢٠٢٧ — البند خامساً (ذوو الملاك)', '2026-2027 Discount Policy Manual — Section 5 (Staff Dependents)',
      'https://uowa.edu.iq/arabic/discount-guidelines', uAdmin
    ).lastInsertRowid as number;
    insertDocReq.run(pvStaff26, 'HR_LETTER', 'كتاب تأييد خدمة من قسم الموارد البشرية', 'HR Service Verification Letter', 'صادر ومختوم حديثاً', 'Recently issued and stamped by HR', 1);
    insertDocReq.run(pvStaff26, 'NATIONAL_ID', 'البطاقة الوطنية للطالب والمنتسب', 'National IDs of Student & Staff Member', 'لإثبات صلة القرابة', 'To prove kinship', 1);

    // Policy 6: Humanitarian & Special Needs (Fixed amount example)
    const pHuman = insertPolicy.run('SPECIAL_NEEDS', 'تخفيض ذوي الاحتياجات الخاصة والحالات الإنسانية', 'Special Needs & Humanitarian Discount').lastInsertRowid as number;
    const pvHuman26 = insertVersion.run(
      pHuman, 1, y2026, 'fixed', 750000, 750000, 'all', 0,
      'اللجنة الطبية المركزية ورئاسة الجامعة', 'Central Medical Committee & University Presidency',
      'يُمنح للطلبة من ذوي الإعاقة أو الأمراض المزمنة المستعصية بموجب تقرير طبي رسمي معتمد.',
      'Granted to students with disabilities or severe chronic illnesses supported by an accredited official medical committee report.',
      JSON.stringify([
        { key: 'has_medical_committee_report', label_ar: 'هل يتوفر تقرير لجنة طبية رسمية بنسبة العجز أو الحالة المرضية؟', label_en: 'Do you have an official medical committee report?', type: 'boolean', required: true, expectedAnswer: true }
      ]),
      1, 1, 1, '2026-09-01', '2027-02-28',
      'دليل ضوابط التخفيض ٢٠٢٦-٢٠٢٧ — البند سادساً (الحالات الإنسانية)', '2026-2027 Discount Policy Manual — Section 6 (Humanitarian)',
      'https://uowa.edu.iq/arabic/discount-guidelines', uAdmin
    ).lastInsertRowid as number;
    insertDocReq.run(pvHuman26, 'MEDICAL_REPORT', 'تقرير طبي رسمي من اللجان الطبية المختصة', 'Official Medical Committee Report', 'تقرير مختوم ومحدث', 'Stamped and recent medical report', 1);
    insertDocReq.run(pvHuman26, 'NATIONAL_ID', 'البطاقة الوطنية الموحدة', 'Unified National ID', 'نسخة واضحة', 'Clear scan', 1);

    // 7. Sample Applications (No real personal data; clean fictional Iraqi student samples)
    const insertApp = db.prepare(`
      INSERT INTO student_applications (
        reference_number, student_user_id, academic_year_id, policy_id, policy_version_id, status,
        full_legal_name, university_student_id, national_id, college_id, department_id,
        academic_stage, study_type, admission_channel, phone, email,
        governorate, city, district_neighborhood, residence_type,
        guardian_name, guardian_relation, guardian_phone, family_size, family_income_source,
        reason_for_application, previous_discount_history, previous_academic_year_info, supporting_explanation,
        eligibility_answers_json, preliminary_check_json, declaration_accepted,
        approved_discount_iqd, discount_applied_to_ledger, rejection_reason,
        reviewed_by, approved_by, submitted_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    // App 1: Student 1 (under_review)
    const app1Id = insertApp.run(
      'UOWA-DF-2026-000101', uStu1, y2026, pSocial, pvSocial26, 'under_review',
      'علي حسين جاسم الجبوري', 'UOWA-2026-04128', '199912045123', cEng, dCivil,
      2, 'morning', 'القبول المركزي الأهلي', '07710002001', 'ali.jubouri@student.uowa.demo',
      'كربلاء المقدسة', 'مركز كربلاء', 'حي الحسين', 'إيجار',
      'حسين جاسم الجبوري', 'الأب', '07801112233', 6, 'راتب الرعاية الاجتماعية',
      'الوضع المعيشي للأسرة وإعالة خمسة أفراد مع شمول الأسرة بالرعاية الاجتماعية', 'لا يوجد تخفيض سابق', 'المرحلة الأولى — ناجح بتقدير جيد جداً',
      'أرجو التفضل بالموافقة على منحي تخفيض القسط الدراسي نظراً للظروف الاقتصادية المثبتة بالوثائق الرسمية.',
      JSON.stringify({ social_protection_card: true, household_no_govt_salary: true }),
      JSON.stringify({ eligibleLikely: true, estimatedDiscountIqd: 812500, issues: [] }),
      1, 0, 0, '', uReg, null, '2026-10-05 10:15:00', '2026-10-04 14:20:00', '2026-10-06 09:30:00'
    ).lastInsertRowid as number;

    // App 2: Student 2 (approved and applied to ledger)
    const app2Id = insertApp.run(
      'UOWA-DF-2026-000084', uStu2, y2026, pSiblings, pvSiblings26, 'approved',
      'زينب كريم حسن الموسوي', 'UOWA-2026-01894', '200105188310', cMed, dMed,
      3, 'morning', 'القبول المركزي الأهلي', '07710002002', 'zainab.mousawi@student.uowa.demo',
      'النجف الأشرف', 'مركز النجف', 'حي الأمير', 'ملك',
      'كريم حسن الموسوي', 'الأب', '07803334455', 5, 'موظف متقاعد',
      'دراسة شقيقتي في كلية التمريض في نفس الجامعة للعام الدراسي الحالي', 'حصلت على تخفيض ١٥٪ في العام الماضي', 'المرحلة الثانية — ناجحة بدون رسوب',
      'تدرس شقيقتي مريم كريم حسن في المرحلة الثانية كلية التمريض ومرفق تأييد استمرارها بالدوام.',
      JSON.stringify({ sibling_enrolled_active: true, sibling_uni_id: 'UOWA-2026-03011' }),
      JSON.stringify({ eligibleLikely: true, estimatedDiscountIqd: 1425000, issues: [] }),
      1, 1425000, 1, '', uReg, uAdmin, '2026-09-20 11:00:00', '2026-09-19 16:00:00', '2026-09-25 13:45:00'
    ).lastInsertRowid as number;

    // App 3: Student 2 also has a Draft for 2026-2027? Let's put a draft for Student 3 so Student 2 keeps clean approved state & Student 3 has draft!
    const app3Id = insertApp.run(
      null, uStu3, y2026, pExcellence, pvExcellence26, 'draft',
      'حسن علي فاضل الطائي', 'UOWA-2026-07312', '200208114902', cAdm, dAcc,
      1, 'evening', 'القبول المباشر المسائي', '07710002003', 'hassan.taie@student.uowa.demo',
      'بابل', 'الحلة', 'حي الجزائر', 'سكن عائلي',
      '', '', '', null, '',
      'محاولة التقديم على تخفيض التفوق', '', '', '',
      JSON.stringify({}), JSON.stringify({}), 0, 0, 0, '', null, null, null, '2026-11-10 08:00:00', '2026-11-10 08:00:00'
    ).lastInsertRowid as number;

    // Historical App 4: Student 1 in 2025-2026 (rejected with reason)
    const app4Id = insertApp.run(
      'UOWA-DF-2025-000412', uStu1, y2025, pExcellence, pvMartyrs25, 'rejected',
      'علي حسين جاسم الجبوري', 'UOWA-2026-04128', '199912045123', cEng, dCivil,
      1, 'morning', 'القبول المركزي الأهلي', '07710002001', 'ali.jubouri@student.uowa.demo',
      'كربلاء المقدسة', 'مركز كربلاء', 'حي الحسين', 'إيجار',
      'حسين جاسم الجبوري', 'الأب', '07801112233', 6, 'راتب الرعاية الاجتماعية',
      'طلب منحة ذوي الشهداء', 'لا يوجد', 'مرحلة أولى', '',
      JSON.stringify({}), JSON.stringify({}), 1, 0, 0, 'درجة القرابة المقدمة غير مشمولة ضمن الدرجات المشمولة بالضوابط الرسمية المحددة.',
      uReg, uAdmin, '2025-10-12 09:00:00', '2025-10-11 10:00:00', '2025-10-18 12:00:00'
    ).lastInsertRowid as number;

    // Seed sample placeholder safe PDF files in storage/uploads for App 1 & App 2 so downloads actually work!
    const samplePdfBytes = Buffer.from(
      '%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >> endobj\n4 0 obj << /Length 44 >> stream\nBT /F1 14 Tf 72 720 Td (UniFees Sample Document) Tj ET\nendstream endobj\nxref\n0 5\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \n0000000190 00000 n \ntrailer << /Size 5 /Root 1 0 R >>\nstartxref\n285\n%%EOF\n',
      'utf-8'
    );
    const sampleHash = crypto.createHash('sha256').update(samplePdfBytes).digest('hex');

    const writeSampleDoc = (appId: number, docCode: string, origName: string, diskName: string, uploaderId: number) => {
      fs.writeFileSync(path.join(UPLOAD_DIR, diskName), samplePdfBytes);
      db.prepare(`
        INSERT INTO application_documents (
          application_id, requirement_id, doc_code, original_filename, stored_filename, mime_type, file_size_bytes, sha256_hash, uploaded_by
        ) VALUES (?, NULL, ?, ?, ?, 'application/pdf', ?, ?, ?)
      `).run(appId, docCode, origName, diskName, samplePdfBytes.length, sampleHash, uploaderId);
    };

    writeSampleDoc(app1Id, 'WELFARE_CARD', 'social_protection_confirmation.pdf', 'seed-app1-welfare.pdf', uStu1);
    writeSampleDoc(app1Id, 'FAMILY_CARD', 'residence_card_scan.pdf', 'seed-app1-residence.pdf', uStu1);
    writeSampleDoc(app1Id, 'NATIONAL_ID', 'national_id_student.pdf', 'seed-app1-nid.pdf', uStu1);
    writeSampleDoc(app2Id, 'SIBLING_PROOF', 'sibling_enrollment_letter.pdf', 'seed-app2-sibling.pdf', uStu2);
    writeSampleDoc(app2Id, 'RATION_OR_ID', 'national_ids_combined.pdf', 'seed-app2-ids.pdf', uStu2);

    // Application History
    const insertHist = db.prepare(`
      INSERT INTO application_history (application_id, actor_user_id, action, from_status, to_status, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    insertHist.run(app1Id, uStu1, 'submitted', 'draft', 'submitted', 'تم تقديم الطلب إلكترونياً من قبل الطالب', '2026-10-05 10:15:00');
    insertHist.run(app1Id, uReg, 'review_started', 'submitted', 'under_review', 'استلام الطلب وبدء تدقيق وثائق الرعاية الاجتماعية', '2026-10-06 09:30:00');
    insertHist.run(app2Id, uStu2, 'submitted', 'draft', 'submitted', 'تم تقديم طلب تخفيض الأشقاء', '2026-09-20 11:00:00');
    insertHist.run(app2Id, uReg, 'forwarded_approval', 'under_review', 'forwarded_approval', 'الوثائق مطابقة وتم التحقق من قيد الشقيقة', '2026-09-22 10:00:00');
    insertHist.run(app2Id, uAdmin, 'approved', 'forwarded_approval', 'approved', 'الموافقة على تخفيض ١٥٪ وفق ضوابط ٢٠٢٦-٢٠٢٧', '2026-09-25 13:45:00');
    insertHist.run(app4Id, uReg, 'rejected', 'under_review', 'rejected', 'رفض الطلب لعدم تحقق شرط درجة القرابة', '2025-10-18 12:00:00');

    // 8. Payments & Financial Adjustments
    db.prepare(`
      INSERT INTO tuition_payments (student_user_id, academic_year_id, receipt_number, amount_iqd, payment_method, note, recorded_by, paid_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(uStu1, y2026, 'PAY-2026-10045', 1000000, 'دفع نقدي — صندوق الكلية', 'الدفعة الأولى من القسط الدراسي', uFin, '2026-09-28 11:20:00');

    db.prepare(`
      INSERT INTO tuition_payments (student_user_id, academic_year_id, receipt_number, amount_iqd, payment_method, note, recorded_by, paid_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(uStu2, y2026, 'PAY-2026-10012', 3500000, 'دفع إلكتروني — بوابة الجامعة', 'الدفعة الأولى بعد تطبيق تخفيض الأشقاء', uFin, '2026-09-29 14:10:00');

    db.prepare(`
      INSERT INTO tuition_payments (student_user_id, academic_year_id, receipt_number, amount_iqd, payment_method, note, recorded_by, paid_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(uStu3, y2026, 'PAY-2026-10088', 600000, 'دفع نقدي — صندوق الكلية', 'رسوم التسجيل الأولي', uFin, '2026-10-02 10:00:00');

    db.prepare(`
      INSERT INTO financial_adjustments (student_user_id, application_id, academic_year_id, adjustment_type, amount_iqd, note, created_by, created_at)
      VALUES (?, ?, ?, 'discount_applied', 1425000, 'تطبيق تخفيض الأشقاء ١٥٪ للطلب UOWA-DF-2026-000084', ?, '2026-09-25 14:00:00')
    `).run(uStu2, app2Id, y2026, uFin);

    // 9. Controlled Chatbot Knowledge Base
    const insertKB = db.prepare(`
      INSERT INTO chatbot_knowledge (
        slug, category, title_ar, title_en, content_ar, content_en,
        keywords_ar, keywords_en, policy_reference, source_url, is_active, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);
    insertKB.run(
      'discount-overview', 'discounts',
      'أنواع التخفيضات الدراسية المعتمدة في جامعة وارث الأنبياء (عليه السلام)',
      'Approved Tuition Discount Categories at University of Warith Al-Anbiyaa',
      'تعتمد الجامعة ست فئات رئيسية للتخفيض وفق ضوابط العام الدراسي الحالي: ذوو الشهداء والسجناء السياسيين، الرعاية الاجتماعية والدخل المحدود، الأشقاء والأزواج في الجامعة، التفوق العلمي والأوائل، أبناء التدريسيين والموظفين، وذوو الاحتياجات الخاصة. تُعرض النسب والشروط الفعلية لكل عام دراسي مباشرة داخل استمارة التقديم ودليل السياسات المحدث.',
      'The university provides six official discount categories based on current academic-year regulations: Martyrs & Political Prisoners Families, Social Welfare & Hardship, Enrolled Siblings & Spouses, Academic Excellence, Faculty & Staff Dependents, and Special Needs. Exact active rates and deadlines are always retrieved from the live policy table.',
      'تخفيض، خصم، منح، نسب التخفيض، أنواع التخفيض، قسط، أقساط', 'discount, waiver, scholarship, categories, tuition',
      'دليل ضوابط التخفيضات — جامعة وارث الأنبياء (عليه السلام)', 'https://uowa.edu.iq/arabic/discount-guidelines', uAdmin
    );
    insertKB.run(
      'application-process', 'procedures',
      'خطوات التقديم الإلكتروني على طلب التخفيض',
      'Electronic Discount Application Procedure',
      'يتم التقديم إلكترونياً عبر بوابة UniFees من خلال خمس خطوات: ١) معلومات الطالب والبيانات الجامعية، ٢) العنوان ومعلومات الأسرة، ٣) اختيار فئة التخفيض والإجابة على أسئلة الأهلية، ٤) رفع المستمسكات المطلوبة بصيغة PDF أو JPG/PNG، ٥) المراجعة والتعهد وإرسال الطلب للحصول على رقم مرجعي وإيصال PDF.',
      'Applications are submitted electronically through UniFees in 5 steps: 1) Student Information, 2) Address & Family Info, 3) Discount Category & Eligibility, 4) Document Upload (PDF/JPG/PNG), and 5) Review, Declaration & Submission for a reference number and PDF receipt.',
      'تقديم، استمارة، خطوات، شلون أقدم، كيف أقدم، مسودة، إيصال', 'apply, form, steps, submit, draft, receipt',
      'بوابة الخدمات الإلكترونية — استمارة التخفيض', 'https://ur.gov.iq/index/show-eservice/62083/all/all', uAdmin
    );
    insertKB.run(
      'required-documents', 'documents',
      'صيغ الملفات والمستندات المطلوبة',
      'Required Documents and File Specifications',
      'تتحدد المستمسكات المطلوبة تلقائياً حسب فئة التخفيض المختارة في النظام. يجب أن تكون الملفات بصيغة PDF أو JPG أو JPEG أو PNG وبحجم لا يتجاوز 5 ميجابايت للملف الواحد، وأن تكون واضحة ومصدقة وسارية المفعول.',
      'Required documents are determined dynamically by the selected discount policy. Files must be PDF, JPG, JPEG, or PNG (max 5 MB each), clear, officially stamped, and valid for the active academic year.',
      'مستمسكات، وثائق، أوراق، رفع ملفات، PDF، بطاقة وطنية، تأييد', 'documents, upload, pdf, jpg, requirements, files',
      'تعليمات شعبة التسجيل والقبول', 'https://uowa.edu.iq/faq/', uAdmin
    );
    insertKB.run(
      'payments-installments', 'finance',
      'آلية دفع الأقساط ومتابعة الرصيد المتبقي',
      'Tuition Payment & Balance Tracking',
      'يُحتسب القسط الصافي بطرح مبلغ التخفيض المعتمد من القسط السنوي المقرر للكلية ونوع الدراسة (صباحي/مسائي) بعملة الدينار العراقي (IQD). يمكنكم مراجعة المبالغ المدفوعة والرصيد المتبقي عبر لوحة الطالب أو مراجعة قسم الحسابات والمالية.',
      'Net tuition is calculated by subtracting the approved discount from the annual tuition (morning/evening) in IQD. Paid amounts and remaining balances are shown on the Student Dashboard or handled by the Finance department.',
      'دفع، قسط، أقساط، رصيد، متبقي، حسابات، مالية، دينار، وصل', 'payment, balance, tuition, finance, iqd, receipt, installment',
      'تعليمات قسم الحسابات والمالية', 'https://uowa.edu.iq/faq/', uAdmin
    );
    insertKB.run(
      'human-support-contact', 'support',
      'التواصل مع الأقسام المختصة والموظف المباشر',
      'Contacting University Departments & Human Agents',
      'للتواصل المباشر مع موظفي قسم التسجيل، الحسابات والمالية، شؤون الطلبة، أو الدعم الفني، اضغط على زر "التحدث مع موظف" لفتح تذكرة دعم رسمية داخل حسابك دون الحاجة لأي تطبيقات خارجية.',
      'To communicate directly with Registration, Finance, Student Affairs, or Technical Support staff, click "Talk to an Employee" to open an official internal support ticket inside your portal account.',
      'موظف، تواصل، دعم، استفسار، تسجيل، مالية، شؤون الطلبة، مشكلة', 'employee, human, agent, support, ticket, contact, help',
      'مركز الدعم الداخلي — UniFees', 'https://uowa.edu.iq/faq/', uAdmin
    );

    // 10. Support Tickets & Messages
    const insertTicket = db.prepare(`
      INSERT INTO support_tickets (
        ticket_number, student_user_id, department_code, related_application_id, related_application_ref,
        subject, description, status, priority, assigned_to, chatbot_transcript_json,
        first_response_at, unread_for_student, unread_for_staff, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const t1Id = insertTicket.run(
      'TKT-2026-0041', uStu1, 'registration', app1Id, 'UOWA-DF-2026-000101',
      'الاستفسار عن مطابقة بطاقة الرعاية الاجتماعية',
      'السلام عليكم، قمت برفع تأييد شبكة الحماية الاجتماعية مع بطاقة السكن. هل يلزم إرفاق كتاب تأييد إضافي من المجلس البلدي؟',
      'in_progress', 'normal', uReg,
      JSON.stringify([
        { sender: 'student', text: 'هل يحتاج طلب الرعاية الاجتماعية كتاب من المجلس البلدي؟' },
        { sender: 'bot', text: 'تحدد الوثائق المطلوبة حسب الضوابط المعتمدة، وللتأكد من حالة ملفك المرفوع يمكنك تحويل المحادثة لموظف التسجيل.' }
      ]),
      '2026-10-06 11:00:00', 1, 0, '2026-10-06 10:15:00', '2026-10-06 11:00:00'
    ).lastInsertRowid as number;

    const t2Id = insertTicket.run(
      'TKT-2026-0048', uStu2, 'finance', app2Id, 'UOWA-DF-2026-000084',
      'تأكيد احتساب الدفعة الثانية بعد التخفيض',
      'مرحباً قسم المالية، تم تطبيق تخفيض الأشقاء بنجاح. متى يبدأ موعد تسديد القسط الثاني المتبقي؟',
      'waiting', 'normal', null, '[]', null, 0, 1, '2026-11-18 09:40:00', '2026-11-18 09:40:00'
    ).lastInsertRowid as number;

    const insertMsg = db.prepare(`
      INSERT INTO support_messages (ticket_id, sender_user_id, sender_role, message_text, is_internal_note, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    insertMsg.run(t1Id, uStu1, 'student', 'السلام عليكم، قمت برفع تأييد شبكة الحماية الاجتماعية مع بطاقة السكن. هل يلزم إرفاق كتاب تأييد إضافي من المجلس البلدي؟', 0, '2026-10-06 10:15:00');
    insertMsg.run(t1Id, uReg, 'registration', 'ملاحظة داخلية: تم تدقيق هوية الحماية الاجتماعية وهي سارية حتى ٢٠٢٧، بانتظار قرار اللجنة الأسبوعي.', 1, '2026-10-06 10:55:00');
    insertMsg.run(t1Id, uReg, 'registration', 'وعليكم السلام، الوثيقة المرفوعة واضحة ومكتملة ولا يلزم إرفاق كتاب إضافي في هذه المرحلة. طلبك حالياً قيد المراجعة.', 0, '2026-10-06 11:00:00');
    insertMsg.run(t2Id, uStu2, 'student', 'مرحباً قسم المالية، تم تطبيق تخفيض الأشقاء بنجاح. متى يبدأ موعد تسديد القسط الثاني المتبقي؟', 0, '2026-11-18 09:40:00');

    // 11. Notifications
    const insertNotif = db.prepare(`
      INSERT INTO notifications (user_id, type, title_ar, title_en, body_ar, body_en, related_entity_type, related_entity_id, is_read, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertNotif.run(
      uStu1, 'application_received',
      'تم استلام طلب التخفيض للمراجعة', 'Discount Application Received',
      'تم استلام طلبك رقم UOWA-DF-2026-000101 وهو الآن قيد التدقيق لدى شعبة التسجيل.',
      'Your application UOWA-DF-2026-000101 has been received and is under review by Registration.',
      'application', app1Id, 0, '2026-10-06 09:30:00'
    );
    insertNotif.run(
      uStu1, 'employee_reply',
      'رد جديد من موظف التسجيل', 'New Reply from Registration Officer',
      'أجاب موظف التسجيل على تذكرتك رقم TKT-2026-0041.',
      'A Registration officer replied to your support ticket TKT-2026-0041.',
      'ticket', t1Id, 0, '2026-10-06 11:00:00'
    );
    insertNotif.run(
      uStu2, 'discount_applied',
      'تم اعتماد وتطبيق التخفيض على حسابك المالي', 'Discount Approved & Applied to Tuition Ledger',
      'تمت الموافقة على طلبك UOWA-DF-2026-000084 وتطبيق تخفيض بمبلغ 1,425,000 د.ع على حسابك.',
      'Application UOWA-DF-2026-000084 was approved and 1,425,000 IQD discount was applied to your ledger.',
      'application', app2Id, 1, '2026-09-25 14:00:00'
    );
    insertNotif.run(
      uFin, 'ticket_created',
      'تذكرة دعم مالي جديدة', 'New Finance Support Ticket',
      'وردت تذكرة جديدة رقم TKT-2026-0048 لقسم الحسابات والمالية.',
      'New support ticket TKT-2026-0048 received for Finance.',
      'ticket', t2Id, 0, '2026-11-18 09:40:00'
    );

    // 12. Initial Audit Logs
    db.prepare(`
      INSERT INTO employee_activity_logs (actor_user_id, actor_role, action, target_type, target_id, details_json, ip_address, created_at)
      VALUES (?, 'admin', 'APPROVE_APPLICATION', 'student_applications', ?, ?, '127.0.0.1', '2026-09-25 13:45:00')
    `).run(uAdmin, String(app2Id), JSON.stringify({ reference_number: 'UOWA-DF-2026-000084', approved_discount_iqd: 1425000 }));
    db.prepare(`
      INSERT INTO employee_activity_logs (actor_user_id, actor_role, action, target_type, target_id, details_json, ip_address, created_at)
      VALUES (?, 'finance', 'APPLY_DISCOUNT_TO_LEDGER', 'student_applications', ?, ?, '127.0.0.1', '2026-09-25 14:00:00')
    `).run(uFin, String(app2Id), JSON.stringify({ amount_iqd: 1425000, student_user_id: uStu2 }));
  });

  seedTx();
}
