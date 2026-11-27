import { db, hashPassword } from './db.ts';

function getTableColumns(tableName: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>;
  return new Set(rows.map((r) => r.name));
}

function safeAddColumn(tableName: string, columnName: string, definition: string): void {
  const cols = getTableColumns(tableName);
  if (!cols.has(columnName)) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`);
  }
}

function migrateUsersAndApplicationsChecksIfNeeded(): void {
  const usersSql = (db.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='users'`).get() as { sql: string } | undefined)?.sql || '';
  if (!usersSql.includes("'manager'")) {
    db.pragma('foreign_keys = OFF');
    const tx = db.transaction(() => {
      db.exec(`
        CREATE TABLE users_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT NOT NULL UNIQUE,
          email TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL CHECK(role IN ('student', 'registration', 'finance', 'manager', 'admin', 'support')),
          department_code TEXT,
          full_name_ar TEXT NOT NULL,
          full_name_en TEXT NOT NULL,
          phone TEXT,
          is_active INTEGER NOT NULL DEFAULT 1,
          verification_status TEXT NOT NULL DEFAULT 'verified' CHECK(verification_status IN ('pending_verification', 'verified', 'needs_correction', 'rejected')),
          verification_note TEXT NOT NULL DEFAULT '',
          verified_by INTEGER,
          verified_at TEXT,
          is_demo INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO users_new (id, username, email, password_hash, role, department_code, full_name_ar, full_name_en, phone, is_active, created_at)
        SELECT id, username, email, password_hash, role, department_code, full_name_ar, full_name_en, phone, is_active, created_at FROM users;
        DROP TABLE users;
        ALTER TABLE users_new RENAME TO users;
      `);
    });
    tx();
    db.pragma('foreign_keys = ON');
  }

  const appsSql = (db.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='student_applications'`).get() as { sql: string } | undefined)?.sql || '';
  if (!appsSql.includes("'applied'")) {
    db.pragma('foreign_keys = OFF');
    const tx = db.transaction(() => {
      db.exec(`
        CREATE TABLE student_applications_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          reference_number TEXT UNIQUE,
          student_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          academic_year_id INTEGER NOT NULL REFERENCES academic_years(id),
          policy_id INTEGER REFERENCES discount_policies(id),
          policy_version_id INTEGER REFERENCES discount_policy_versions(id),
          status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'submitted', 'under_review', 'needs_documents', 'verified', 'pending_approval', 'forwarded_approval', 'approved', 'rejected', 'applied', 'cancelled')),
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
          is_demo INTEGER NOT NULL DEFAULT 0,
          submitted_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO student_applications_new (
          id, reference_number, student_user_id, academic_year_id, policy_id, policy_version_id, status,
          full_legal_name, university_student_id, national_id, college_id, department_id,
          academic_stage, study_type, admission_channel, phone, email,
          governorate, city, district_neighborhood, residence_type,
          guardian_name, guardian_relation, guardian_phone, family_size, family_income_source,
          reason_for_application, previous_discount_history, previous_academic_year_info, supporting_explanation,
          eligibility_answers_json, preliminary_check_json, declaration_accepted,
          approved_discount_iqd, discount_applied_to_ledger, rejection_reason,
          reviewed_by, approved_by, submitted_at, created_at, updated_at
        )
        SELECT
          id, reference_number, student_user_id, academic_year_id, policy_id, policy_version_id, status,
          full_legal_name, university_student_id, national_id, college_id, department_id,
          academic_stage, study_type, admission_channel, phone, email,
          governorate, city, district_neighborhood, residence_type,
          guardian_name, guardian_relation, guardian_phone, family_size, family_income_source,
          reason_for_application, previous_discount_history, previous_academic_year_info, supporting_explanation,
          eligibility_answers_json, preliminary_check_json, declaration_accepted,
          approved_discount_iqd, discount_applied_to_ledger, rejection_reason,
          reviewed_by, approved_by, submitted_at, created_at, updated_at
        FROM student_applications;
        DROP TABLE student_applications;
        ALTER TABLE student_applications_new RENAME TO student_applications;
        CREATE INDEX IF NOT EXISTS idx_apps_student ON student_applications(student_user_id);
        CREATE INDEX IF NOT EXISTS idx_apps_status ON student_applications(status);
        CREATE INDEX IF NOT EXISTS idx_apps_year ON student_applications(academic_year_id);
      `);
    });
    tx();
    db.pragma('foreign_keys = ON');
  }
}

export function runSafeMigrations(): void {
  migrateUsersAndApplicationsChecksIfNeeded();

  // Safe column additions on existing tables
  safeAddColumn('users', 'verification_status', "TEXT NOT NULL DEFAULT 'verified'");
  safeAddColumn('users', 'verification_note', "TEXT NOT NULL DEFAULT ''");
  safeAddColumn('users', 'verified_by', 'INTEGER');
  safeAddColumn('users', 'verified_at', 'TEXT');
  safeAddColumn('users', 'is_demo', 'INTEGER NOT NULL DEFAULT 0');

  safeAddColumn('colleges', 'is_active', 'INTEGER NOT NULL DEFAULT 1');
  safeAddColumn('departments', 'is_active', 'INTEGER NOT NULL DEFAULT 1');

  safeAddColumn('student_profiles', 'program_id', 'INTEGER');
  safeAddColumn('student_profiles', 'is_demo', 'INTEGER NOT NULL DEFAULT 0');
  safeAddColumn('student_profiles', 'data_classification', "TEXT NOT NULL DEFAULT 'DEMO DATA'");

  safeAddColumn('student_applications', 'is_demo', 'INTEGER NOT NULL DEFAULT 0');

  // New tables for Programs, Installments, Application Versions, and Import Logs
  db.exec(`
    CREATE TABLE IF NOT EXISTS academic_programs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      college_id INTEGER NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
      department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
      program_code TEXT NOT NULL UNIQUE,
      program_name_ar TEXT NOT NULL,
      program_name_en TEXT NOT NULL,
      study_type_availability TEXT NOT NULL DEFAULT 'morning' CHECK(study_type_availability IN ('morning', 'evening', 'both')),
      academic_duration_years INTEGER NOT NULL DEFAULT 4,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id),
      is_active INTEGER NOT NULL DEFAULT 1,
      tuition_morning_iqd INTEGER NOT NULL DEFAULT 0,
      tuition_evening_iqd INTEGER NOT NULL DEFAULT 0,
      data_classification TEXT NOT NULL DEFAULT 'DEMO DATA' CHECK(data_classification IN ('OFFICIAL DATA', 'DEMO DATA', 'UNVERIFIED DATA')),
      source_url TEXT NOT NULL DEFAULT 'https://uowa-new.uowa.edu.iq/arabic/academic-programs',
      verification_date TEXT NOT NULL DEFAULT '2026-11-27',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS installments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id),
      installment_number INTEGER NOT NULL,
      title_ar TEXT NOT NULL,
      title_en TEXT NOT NULL,
      amount_iqd INTEGER NOT NULL CHECK(amount_iqd >= 0),
      paid_iqd INTEGER NOT NULL DEFAULT 0 CHECK(paid_iqd >= 0),
      due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'partial', 'paid', 'overdue')),
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS application_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      application_id INTEGER NOT NULL REFERENCES student_applications(id) ON DELETE CASCADE,
      version_number INTEGER NOT NULL,
      official_form_code TEXT NOT NULL,
      snapshot_json TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      created_by INTEGER NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(application_id, version_number)
    );

    CREATE TABLE IF NOT EXISTS import_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      imported_by INTEGER NOT NULL REFERENCES users(id),
      filename TEXT NOT NULL,
      total_rows INTEGER NOT NULL DEFAULT 0,
      imported_rows INTEGER NOT NULL DEFAULT 0,
      failed_rows INTEGER NOT NULL DEFAULT 0,
      details_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_programs_college ON academic_programs(college_id);
    CREATE INDEX IF NOT EXISTS idx_installments_student ON installments(student_user_id, academic_year_id);
  `);

  // Mark existing seeded demo users & applications cleanly as is_demo = 1
  db.prepare(`UPDATE users SET is_demo = 1 WHERE username IN ('student1', 'student2', 'student3')`).run();
  db.prepare(`UPDATE student_profiles SET is_demo = 1, data_classification = 'DEMO DATA' WHERE user_id IN (SELECT id FROM users WHERE is_demo = 1)`).run();
  db.prepare(`UPDATE student_applications SET is_demo = 1 WHERE student_user_id IN (SELECT id FROM users WHERE is_demo = 1)`).run();

  seedCompleteUniversityStructureAndDemoData();
}

const COLLEGES_AND_PROGRAMS: Array<{
  code: string;
  name_ar: string;
  name_en: string;
  morning_iqd: number;
  evening_iqd: number;
  duration: number;
  programs: Array<{ code: string; ar: string; en: string; study: 'morning' | 'evening' | 'both' }>;
}> = [
  {
    code: 'MED',
    name_ar: 'كلية الطب',
    name_en: 'College of Medicine',
    morning_iqd: 9500000,
    evening_iqd: 0,
    duration: 6,
    programs: [{ code: 'MED-GEN', ar: 'الطب العام', en: 'Medicine', study: 'morning' }],
  },
  {
    code: 'DEN',
    name_ar: 'كلية طب الأسنان',
    name_en: 'College of Dentistry',
    morning_iqd: 7500000,
    evening_iqd: 0,
    duration: 5,
    programs: [{ code: 'DEN-GEN', ar: 'طب الأسنان', en: 'Dentistry', study: 'morning' }],
  },
  {
    code: 'PHA',
    name_ar: 'كلية الصيدلة',
    name_en: 'College of Pharmacy',
    morning_iqd: 6500000,
    evening_iqd: 0,
    duration: 5,
    programs: [{ code: 'PHA-GEN', ar: 'الصيدلة', en: 'Pharmacy', study: 'morning' }],
  },
  {
    code: 'ENG',
    name_ar: 'كلية الهندسة',
    name_en: 'College of Engineering',
    morning_iqd: 3250000,
    evening_iqd: 2900000,
    duration: 4,
    programs: [
      { code: 'ENG-BIO', ar: 'هندسة الطب الحياتي', en: 'Biomedical Engineering', study: 'both' },
      { code: 'ENG-OIL', ar: 'هندسة النفط والغاز', en: 'Oil and Gas Engineering', study: 'both' },
      { code: 'ENG-AIR', ar: 'هندسة الطائرات', en: 'Aircraft Engineering', study: 'morning' },
      { code: 'ENG-CIV', ar: 'الهندسة المدنية', en: 'Civil Engineering', study: 'both' },
    ],
  },
  {
    code: 'NUR',
    name_ar: 'كلية التمريض',
    name_en: 'College of Nursing',
    morning_iqd: 2750000,
    evening_iqd: 2500000,
    duration: 4,
    programs: [{ code: 'NUR-GEN', ar: 'علوم التمريض', en: 'Nursing', study: 'both' }],
  },
  {
    code: 'LAW',
    name_ar: 'كلية القانون والعلوم السياسية',
    name_en: 'College of Law and Political Science',
    morning_iqd: 2100000,
    evening_iqd: 1900000,
    duration: 4,
    programs: [
      { code: 'LAW-LAW', ar: 'القانون', en: 'Law', study: 'both' },
      { code: 'LAW-POL', ar: 'العلوم السياسية', en: 'Political Science', study: 'both' },
    ],
  },
  {
    code: 'ADM',
    name_ar: 'كلية الإدارة والاقتصاد',
    name_en: 'College of Business and Economics',
    morning_iqd: 2000000,
    evening_iqd: 1800000,
    duration: 4,
    programs: [
      { code: 'ADM-HIM', ar: 'إدارة المؤسسات الصحية', en: 'Healthcare Institution Management', study: 'both' },
      { code: 'ADM-OIL', ar: 'اقتصاديات النفط والغاز', en: 'Oil and Gas Economics', study: 'both' },
      { code: 'ADM-ACC', ar: 'المحاسبة', en: 'Accounting', study: 'both' },
      { code: 'ADM-BUS', ar: 'إدارة الأعمال', en: 'Business Administration', study: 'both' },
    ],
  },
  {
    code: 'ISL',
    name_ar: 'كلية العلوم الإسلامية',
    name_en: 'College of Islamic Sciences',
    morning_iqd: 1500000,
    evening_iqd: 1400000,
    duration: 4,
    programs: [
      { code: 'ISL-QUR', ar: 'علوم القرآن', en: 'Quranic Sciences', study: 'both' },
      { code: 'ISL-FIQ', ar: 'الفقه وأصوله', en: 'Jurisprudence and its Principles', study: 'both' },
      { code: 'ISL-FIN', ar: 'العلوم المالية والمصرفية الإسلامية', en: 'Islamic Financial and Banking Sciences', study: 'both' },
    ],
  },
  {
    code: 'MDA',
    name_ar: 'كلية الإعلام',
    name_en: 'College of Media',
    morning_iqd: 1900000,
    evening_iqd: 1750000,
    duration: 4,
    programs: [
      { code: 'MDA-DIG', ar: 'الإعلام الرقمي', en: 'Digital Media', study: 'both' },
      { code: 'MDA-ADV', ar: 'الإعلان الرقمي والاتصال التسويقي', en: 'Digital Advertising and Marketing Communication', study: 'both' },
    ],
  },
  {
    code: 'SCI',
    name_ar: 'كلية العلوم',
    name_en: 'College of Science',
    morning_iqd: 2600000,
    evening_iqd: 2400000,
    duration: 4,
    programs: [
      { code: 'SCI-MPH', ar: 'الفيزياء الطبية', en: 'Medical Physics', study: 'both' },
      { code: 'SCI-FOR', ar: 'الأدلة الجنائية', en: 'Forensic Evidence', study: 'morning' },
    ],
  },
  {
    code: 'MOD',
    name_ar: 'كلية التقنيات الحديثة',
    name_en: 'College of Modern Technologies',
    morning_iqd: 2800000,
    evening_iqd: 2500000,
    duration: 4,
    programs: [
      { code: 'MOD-SDH', ar: 'تقنيات الصحة الرقمية الذكية', en: 'Smart Digital Health Technologies', study: 'both' },
      { code: 'MOD-AUT', ar: 'تقنيات العلاج السلوكي والتوحد', en: 'Behavioral Therapy and Autism Technologies', study: 'morning' },
      { code: 'MOD-RAD', ar: 'تقنيات الأشعة والطب النووي', en: 'Radiology and Nuclear Medicine Technologies', study: 'both' },
      { code: 'MOD-HVAC', ar: 'تقنيات التكييف والتبريد', en: 'Air Conditioning and Refrigeration Technologies', study: 'both' },
      { code: 'MOD-ELEC', ar: 'تقنيات الهندسة الكهربائية', en: 'Electrical Engineering Technologies', study: 'both' },
      { code: 'MOD-ROB', ar: 'تقنيات هندسة الروبوتات والذكاء الاصطناعي', en: 'Robotics and Artificial Intelligence Engineering Technologies', study: 'morning' },
    ],
  },
  {
    code: 'CSIT',
    name_ar: 'كلية علوم الحاسوب وتكنولوجيا المعلومات',
    name_en: 'College of Computer Science and Information Technology',
    morning_iqd: 2500000,
    evening_iqd: 2250000,
    duration: 4,
    programs: [
      { code: 'CSIT-AI', ar: 'الذكاء الاصطناعي', en: 'Artificial Intelligence', study: 'morning' },
      { code: 'CSIT-IT', ar: 'تكنولوجيا المعلومات', en: 'Information Technology', study: 'both' },
      { code: 'CSIT-CYB', ar: 'الأمن السيبراني', en: 'Cybersecurity', study: 'both' },
    ],
  },
];

const DEMO_NAMES: Array<[string, string]> = [
  ['نور الهدى صباح الركابي', 'Noor Al-Huda Sabah Al-Rikabi'],
  ['مرتضى جعفر كاظم الخاقاني', 'Murtadha Jaafar Al-Khaqani'],
  ['فاطمة الزهراء عقيل الموسوي', 'Fatima Al-Zahraa Aqeel Al-Mousawi'],
  ['حيدر علي نعمة الشمري', 'Haider Ali Nima Al-Shammari'],
  ['زهراء مهدي صالح العامري', 'Zahraa Mahdi Salih Al-Amiri'],
  ['سجاد حسين عباس الفتلاوي', 'Sajjad Hussein Abbas Al-Fatlawi'],
  ['مريم محمد رضا الحكيم', 'Maryam Mohammed Ridha Al-Hakim'],
  ['أمير قاسم جواد الكعبي', 'Ameer Qasim Jawad Al-Kaabi'],
  ['رقية عبد الكريم طاهر البغدادي', 'Ruqayyah Abdul-Kareem Al-Baghdadi'],
  ['ياسر صلاح الدين محمود الدليمي', 'Yasser Salah Al-Dulaimi'],
  ['حوراء باسم عبد الله التميمي', 'Hawraa Basim Al-Tamimi'],
  ['مصطفى هاشم كريم الزبيدي', 'Mustafa Hashim Al-Zubaidi'],
  ['آية حامد ناصر العتابي', 'Aya Hamid Nasir Al-Atabi'],
  ['كرار رحيم سلمان الحسيني', 'Karrar Raheem Al-Husseini'],
  ['نبأ صادق محسن الكربلائي', 'Naba Sadiq Al-Karbalaei'],
  ['محمد باقر فلاح حسن الطائي', 'Mohammed Baqir Falah Al-Taie'],
  ['شهد عادل عبد الرضا الجبوري', 'Shahad Adil Al-Jubouri'],
  ['أحمد ماجد شاكر العبودي', 'Ahmed Majid Al-Aboudi'],
  ['غدير ثامر فاضل الساعدي', 'Ghadeer Thamer Al-Saadi'],
  ['حسين علاء محمد الخزعلي', 'Hussein Alaa Al-Khazali'],
  ['تبارك نزار حميد الوائلي', 'Tabarak Nizar Al-Waeli'],
  ['علي الرضا ستار جبار الياسري', 'Ali Al-Ridha Sattar Al-Yasiri'],
  ['ضحى ليث خضير البهادلي', 'Duha Laith Al-Bahadli'],
  ['منتظر عباس فؤاد المياحي', 'Muntadher Abbas Al-Mayahi'],
  ['سارة عمار طارق السعدون', 'Sara Ammar Al-Saadoon'],
  ['رضا مهند حبيب الفرطوسي', 'Ridha Muhannad Al-Fartousi'],
  ['بنين علاء الدين كاظم الشمري', 'Baneen Alaa Al-Shammari'],
  ['جعفر الصادق واثق حيدر النجفي', 'Jaafar Wathiq Al-Najafi'],
  ['إيلاف خالد عبد العزيز الراوي', 'Elaf Khalid Al-Rawi'],
  ['شمس إبراهيم خليل العاني', 'Shams Ibrahim Khalil Al-Ani'],
];

function seedCompleteUniversityStructureAndDemoData(): void {
  const progCount = (db.prepare(`SELECT COUNT(*) as cnt FROM academic_programs`).get() as { cnt: number }).cnt;
  if (progCount >= 30) return;

  const tx = db.transaction(() => {
    const currentYear = (db.prepare(`SELECT id FROM academic_years WHERE is_current = 1 LIMIT 1`).get() as { id: number } | undefined)?.id || 2;
    const demoPassHash = hashPassword('Warith@2026');

    // Add extra support departments from Part 12
    const insertSupDept = db.prepare(`
      INSERT OR IGNORE INTO support_departments (code, name_ar, name_en, description_ar, description_en)
      VALUES (?, ?, ?, ?, ?)
    `);
    insertSupDept.run('college_admin', 'إدارة الكلية', 'College Administration', 'استفسارات الأقسام العلمية والمجالس الإدارية في الكليات', 'College administration and academic council inquiries');
    insertSupDept.run('general', 'الدعم العام للجامعة', 'General University Support', 'الاستفسارات العامة وخدمات الطلبة الشاملة', 'General university student inquiries');

    // Ensure manager role demo account exists
    db.prepare(`
      INSERT OR IGNORE INTO users (username, email, password_hash, role, department_code, full_name_ar, full_name_en, phone, verification_status, is_demo)
      VALUES ('manager1', 'manager@unifees.uowa.demo', ?, 'manager', 'registration', 'د. علي رضا الموسوي (مدير القسم)', 'Dr. Ali Ridha Al-Mousawi (Manager)', '07800001005', 'verified', 1)
    `).run(demoPassHash);

    // Upsert all 12 colleges, 30 departments, and 30 academic programs
    const programIds: Array<{ programId: number; collegeId: number; deptId: number; study: 'morning' | 'evening'; tuition: number; code: string; ar: string }> = [];

    for (const col of COLLEGES_AND_PROGRAMS) {
      let colRow = db.prepare(`SELECT id FROM colleges WHERE code = ?`).get(col.code) as { id: number } | undefined;
      if (!colRow) {
        const res = db.prepare(`
          INSERT INTO colleges (code, name_ar, name_en, annual_tuition_morning_iqd, annual_tuition_evening_iqd, is_active)
          VALUES (?, ?, ?, ?, ?, 1)
        `).run(col.code, col.name_ar, col.name_en, col.morning_iqd, col.evening_iqd);
        colRow = { id: res.lastInsertRowid as number };
      } else {
        db.prepare(`UPDATE colleges SET name_ar = ?, name_en = ? WHERE id = ?`).run(col.name_ar, col.name_en, colRow.id);
      }

      for (const prog of col.programs) {
        let deptRow = db.prepare(`SELECT id FROM departments WHERE college_id = ? AND name_en = ?`).get(colRow.id, prog.en) as { id: number } | undefined;
        if (!deptRow) {
          // Check Arabic substring match for already-seeded departments like Civil Engineering / Accounting
          const existingDepts = db.prepare(`SELECT id, name_ar, name_en FROM departments WHERE college_id = ?`).all(colRow.id) as Array<{ id: number; name_ar: string; name_en: string }>;
          const fuzzy = existingDepts.find((d) => d.name_ar.includes(prog.ar) || prog.en.toLowerCase().includes(d.name_en.toLowerCase()));
          if (fuzzy) {
            deptRow = { id: fuzzy.id };
          } else {
            const dRes = db.prepare(`INSERT INTO departments (college_id, name_ar, name_en, is_active) VALUES (?, ?, ?, 1)`).run(colRow.id, prog.ar, prog.en);
            deptRow = { id: dRes.lastInsertRowid as number };
          }
        }

        let pRow = db.prepare(`SELECT id FROM academic_programs WHERE program_code = ?`).get(prog.code) as { id: number } | undefined;
        if (!pRow) {
          const pRes = db.prepare(`
            INSERT INTO academic_programs (
              college_id, department_id, program_code, program_name_ar, program_name_en,
              study_type_availability, academic_duration_years, academic_year_id, is_active,
              tuition_morning_iqd, tuition_evening_iqd, data_classification, source_url, verification_date
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 'DEMO DATA', 'https://uowa-new.uowa.edu.iq/arabic/academic-programs', '2026-11-27')
          `).run(colRow.id, deptRow.id, prog.code, prog.ar, prog.en, prog.study, col.duration, currentYear, col.morning_iqd, col.evening_iqd);
          pRow = { id: pRes.lastInsertRowid as number };
        }

        const studyType: 'morning' | 'evening' = prog.study === 'evening' ? 'evening' : 'morning';
        const tuition = studyType === 'evening' && col.evening_iqd > 0 ? col.evening_iqd : col.morning_iqd;
        programIds.push({
          programId: pRow.id,
          collegeId: colRow.id,
          deptId: deptRow.id,
          study: studyType,
          tuition,
          code: prog.code,
          ar: prog.ar,
        });
      }
    }

    // Load active policies for 2026-2027 to create rich scenario diversity across 30 programs
    const policyVersions = db.prepare(`
      SELECT pv.id as pv_id, pv.policy_id, p.code, pv.discount_type, pv.discount_value, pv.max_discount_iqd
      FROM discount_policy_versions pv
      JOIN discount_policies p ON p.id = pv.policy_id
      WHERE pv.academic_year_id = ? AND pv.is_published = 1
    `).all(currentYear) as Array<{ pv_id: number; policy_id: number; code: string; discount_type: string; discount_value: number; max_discount_iqd: number }>;

    const findPv = (code: string) => policyVersions.find((p) => p.code === code) || policyVersions[0];

    const scenarios: Array<{
      policyCode: string | null;
      status: string;
      applied: boolean;
      paidRatio: number;
      rejectionReason?: string;
    }> = [
      { policyCode: 'SIBLINGS_SPOUSES', status: 'applied', applied: true, paidRatio: 0.5 },
      { policyCode: 'STAFF_DEPENDENTS', status: 'approved', applied: false, paidRatio: 0.25 },
      { policyCode: 'MARTYRS_FAMILY', status: 'applied', applied: true, paidRatio: 0.4 },
      { policyCode: 'SOCIAL_WELFARE', status: 'under_review', applied: false, paidRatio: 0.3 },
      { policyCode: 'SPECIAL_NEEDS', status: 'applied', applied: true, paidRatio: 0.6 },
      { policyCode: 'ACADEMIC_EXCELLENCE', status: 'verified', applied: false, paidRatio: 0.5 },
      { policyCode: 'SPECIAL_NEEDS', status: 'pending_approval', applied: false, paidRatio: 0.25 },
      { policyCode: null, status: 'none', applied: false, paidRatio: 0.5 },
      { policyCode: 'SOCIAL_WELFARE', status: 'submitted', applied: false, paidRatio: 0.25 },
      { policyCode: 'ACADEMIC_EXCELLENCE', status: 'approved', applied: false, paidRatio: 0.3 },
      { policyCode: 'MARTYRS_FAMILY', status: 'applied', applied: true, paidRatio: 1.0 },
      { policyCode: 'SIBLINGS_SPOUSES', status: 'rejected', applied: false, paidRatio: 0.25, rejectionReason: 'الشقيق غير مستمر بالدوام في العام الدراسي الحالي (DEMO).' },
      { policyCode: 'SOCIAL_WELFARE', status: 'needs_documents', applied: false, paidRatio: 0.2 },
      { policyCode: 'STAFF_DEPENDENTS', status: 'applied', applied: true, paidRatio: 0.5 },
    ];

    const adminId = (db.prepare(`SELECT id FROM users WHERE role = 'admin' LIMIT 1`).get() as { id: number } | undefined)?.id || 1;
    const finId = (db.prepare(`SELECT id FROM users WHERE role = 'finance' LIMIT 1`).get() as { id: number } | undefined)?.id || adminId;

    programIds.forEach((prog, idx) => {
      const demoUsername = `demo_p${String(idx + 1).padStart(2, '0')}`;
      const existing = db.prepare(`SELECT id FROM users WHERE username = ?`).get(demoUsername) as { id: number } | undefined;
      if (existing) return;

      const [nameAr, nameEn] = DEMO_NAMES[idx % DEMO_NAMES.length];
      const uniId = `UOWA-DEMO-2026-${String(idx + 101).padStart(4, '0')}`;
      const scenario = scenarios[idx % scenarios.length];
      const pv = scenario.policyCode ? findPv(scenario.policyCode) : null;

      let discountAmt = 0;
      if (pv && ['approved', 'applied'].includes(scenario.status)) {
        discountAmt = pv.discount_type === 'percentage'
          ? Math.min(Math.round((prog.tuition * pv.discount_value) / 100), pv.max_discount_iqd)
          : Math.min(pv.discount_value, pv.max_discount_iqd);
      }

      const appliedDiscount = scenario.applied ? discountAmt : 0;
      const netTuition = Math.max(0, prog.tuition - appliedDiscount);
      const paidAmt = Math.round((netTuition * scenario.paidRatio) / 1000) * 1000;

      const uRes = db.prepare(`
        INSERT INTO users (username, email, password_hash, role, department_code, full_name_ar, full_name_en, phone, verification_status, is_demo)
        VALUES (?, ?, ?, 'student', NULL, ?, ?, ?, 'verified', 1)
      `).run(demoUsername, `${demoUsername}@demo.uowa.invalid`, demoPassHash, nameAr, nameEn, `0770900${String(1000 + idx)}`);
      const userId = uRes.lastInsertRowid as number;

      db.prepare(`
        INSERT INTO student_profiles (
          user_id, university_student_id, national_id, college_id, department_id, program_id,
          academic_stage, study_type, admission_channel, academic_year_id,
          base_tuition_iqd, approved_discount_iqd, paid_amount_iqd, is_demo, data_classification
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'القبول المركزي الأهلي (DEMO)', ?, ?, ?, ?, 1, 'DEMO DATA')
      `).run(
        userId,
        uniId,
        `20001010${String(1000 + idx)}`,
        prog.collegeId,
        prog.deptId,
        prog.programId,
        (idx % 4) + 1,
        prog.study,
        currentYear,
        prog.tuition,
        appliedDiscount,
        paidAmt
      );

      // Installments (3 installments per demo student)
      const q1 = Math.round(netTuition * 0.4);
      const q2 = Math.round(netTuition * 0.3);
      const q3 = Math.max(0, netTuition - q1 - q2);
      const instAmounts = [q1, q2, q3];
      const dueDates = ['2026-10-15', '2027-01-15', '2027-04-15'];
      let remainingPaidBudget = paidAmt;

      instAmounts.forEach((amt, iIdx) => {
        const paidForThis = Math.min(amt, remainingPaidBudget);
        remainingPaidBudget -= paidForThis;
        const instStatus = paidForThis >= amt ? 'paid' : paidForThis > 0 ? 'partial' : 'pending';
        db.prepare(`
          INSERT INTO installments (student_user_id, academic_year_id, installment_number, title_ar, title_en, amount_iqd, paid_iqd, due_date, status, is_demo)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
        `).run(
          userId,
          currentYear,
          iIdx + 1,
          `القسط ${iIdx + 1}`,
          `Installment ${iIdx + 1}`,
          amt,
          paidForThis,
          dueDates[iIdx],
          instStatus
        );
      });

      if (paidAmt > 0) {
        db.prepare(`
          INSERT INTO tuition_payments (student_user_id, academic_year_id, receipt_number, amount_iqd, payment_method, note, recorded_by, paid_at)
          VALUES (?, ?, ?, ?, 'دفع تجريبي — DEMO DATA', ?, ?, '2026-10-12 10:00:00')
        `).run(userId, currentYear, `DEMO-PAY-${String(idx + 1).padStart(4, '0')}`, paidAmt, `دفعة أولى لبرنامج ${prog.ar} (DEMO)`, finId);
      }

      if (pv && scenario.status !== 'none') {
        const refNum = `UOWA-DEMO-2026-${String(idx + 201).padStart(5, '0')}`;
        const appRes = db.prepare(`
          INSERT INTO student_applications (
            reference_number, student_user_id, academic_year_id, policy_id, policy_version_id, status,
            full_legal_name, university_student_id, national_id, college_id, department_id,
            academic_stage, study_type, admission_channel, phone, email,
            governorate, city, district_neighborhood, residence_type,
            guardian_name, guardian_relation, guardian_phone, family_size, family_income_source,
            reason_for_application, previous_discount_history, previous_academic_year_info, supporting_explanation,
            eligibility_answers_json, declaration_accepted,
            approved_discount_iqd, discount_applied_to_ledger, rejection_reason,
            reviewed_by, approved_by, is_demo, submitted_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'القبول المركزي الأهلي (DEMO)', ?, ?, 'كربلاء المقدسة', 'المركز', 'حي الجامعة', 'سكن عائلي', 'ولي أمر تجريبي', 'الأب', '07801234567', 5, 'دخل محدود', ?, 'لا يوجد', 'ناجح', 'بيانات تجريبية لتمثيل حالة البرنامج الدراسي (DEMO DATA).', '{}', 1, ?, ?, ?, ?, ?, 1, '2026-10-10 11:00:00', '2026-10-09 09:00:00', '2026-10-15 12:00:00')
        `).run(
          refNum,
          userId,
          currentYear,
          pv.policy_id,
          pv.pv_id,
          scenario.status,
          nameAr,
          uniId,
          `20001010${String(1000 + idx)}`,
          prog.collegeId,
          prog.deptId,
          (idx % 4) + 1,
          prog.study,
          `0770900${String(1000 + idx)}`,
          `${demoUsername}@demo.uowa.invalid`,
          `طلب تخفيض ضمن فئة ${pv.code} (DEMO)`,
          discountAmt,
          scenario.applied ? 1 : 0,
          scenario.rejectionReason || '',
          adminId,
          ['approved', 'applied', 'rejected'].includes(scenario.status) ? adminId : null
        );
        const appId = appRes.lastInsertRowid as number;

        db.prepare(`
          INSERT INTO application_versions (application_id, version_number, official_form_code, snapshot_json, reason, created_by)
          VALUES (?, 1, ?, ?, 'النسخة الرسمية الأولى عند التقديم', ?)
        `).run(appId, `FORM-${refNum}`, JSON.stringify({ reference_number: refNum, full_legal_name: nameAr, status: scenario.status, data_classification: 'DEMO DATA' }), userId);
      }
    });
  });

  tx();
}
