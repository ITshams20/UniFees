import os
import sqlite3
from werkzeug.security import generate_password_hash

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.environ.get('UNIFEES_FLASK_DB', os.path.join(BASE_DIR, 'unifees_flask.db'))

COLLEGES_AND_PROGRAMS = [
    ('MED', 'كلية الطب', 'College of Medicine', [
        ('MED-01', 'الطب العام', 'Medicine', 'morning', 6, 12000000, 0),
    ]),
    ('DEN', 'كلية طب الأسنان', 'College of Dentistry', [
        ('DEN-01', 'طب الأسنان', 'Dentistry', 'morning', 5, 9500000, 0),
    ]),
    ('PHM', 'كلية الصيدلة', 'College of Pharmacy', [
        ('PHM-01', 'الصيدلة', 'Pharmacy', 'morning', 5, 8500000, 0),
    ]),
    ('ENG', 'كلية الهندسة', 'College of Engineering', [
        ('ENG-01', 'هندسة الطب الحياتي', 'Biomedical Engineering', 'both', 5, 4250000, 4000000),
        ('ENG-02', 'هندسة النفط والغاز', 'Oil and Gas Engineering', 'both', 4, 3750000, 3500000),
        ('ENG-03', 'هندسة الطائرات', 'Aircraft Engineering', 'morning', 4, 4500000, 0),
        ('ENG-04', 'الهندسة المدنية', 'Civil Engineering', 'both', 4, 3250000, 3000000),
    ]),
    ('NUR', 'كلية التمريض', 'College of Nursing', [
        ('NUR-01', 'التمريض', 'Nursing', 'both', 4, 3500000, 3250000),
    ]),
    ('LAW', 'كلية القانون والعلوم السياسية', 'College of Law and Political Science', [
        ('LAW-01', 'القانون', 'Law', 'both', 4, 2500000, 2250000),
        ('LAW-02', 'العلوم السياسية', 'Political Science', 'both', 4, 2100000, 1950000),
    ]),
    ('BUS', 'كلية الإدارة والاقتصاد', 'College of Business and Economics', [
        ('BUS-01', 'إدارة المؤسسات الصحية', 'Healthcare Institution Management', 'both', 4, 2250000, 2000000),
        ('BUS-02', 'اقتصاديات النفط والغاز', 'Oil and Gas Economics', 'both', 4, 2250000, 2000000),
        ('BUS-03', 'إدارة الأعمال', 'Business Administration', 'both', 4, 2100000, 1900000),
        ('BUS-04', 'المحاسبة', 'Accounting', 'both', 4, 2100000, 1900000),
    ]),
    ('MEDT', 'كلية التقنيات الطبية والصحية', 'College of Medical and Health Technologies', [
        ('MEDT-01', 'تقنيات المختبرات الطبية', 'Medical Laboratory Technology', 'both', 4, 4250000, 4000000),
        ('MEDT-02', 'تقنيات الأشعة والسونار', 'Radiology and Ultrasound Technology', 'both', 4, 4250000, 4000000),
        ('MEDT-03', 'تقنيات التخدير', 'Anesthesia Technology', 'both', 4, 4250000, 4000000),
        ('MEDT-04', 'تقنيات الفيزياء الطبية', 'Medical Physics Technology', 'both', 4, 3750000, 3500000),
    ]),
    ('SCI', 'كلية العلوم', 'College of Science', [
        ('SCI-01', 'الأدلة الجنائية', 'Forensic Science', 'morning', 4, 3250000, 0),
        ('SCI-02', 'الكيمياء الحياتية', 'Biochemistry', 'morning', 4, 3000000, 0),
        ('SCI-03', 'التقنيات الإحيائية', 'Biotechnology', 'morning', 4, 3250000, 0),
    ]),
    ('CSIT', 'كلية علوم الحاسوب وتكنولوجيا المعلومات', 'College of Computer Science and Information Technology', [
        ('CSIT-01', 'علوم الحاسوب', 'Computer Science', 'both', 4, 3250000, 3000000),
        ('CSIT-02', 'تكنولوجيا المعلومات', 'Information Technology', 'both', 4, 3250000, 3000000),
        ('CSIT-03', 'الأمن السيبراني', 'Cybersecurity', 'morning', 4, 3500000, 0),
    ]),
    ('ISL', 'كلية العلوم الإسلامية', 'College of Islamic Sciences', [
        ('ISL-01', 'الفقه وأصوله', 'Jurisprudence and Its Principles', 'both', 4, 1500000, 1400000),
        ('ISL-02', 'الحديث وعلوم القرآن', 'Hadith and Quranic Sciences', 'both', 4, 1500000, 1400000),
        ('ISL-03', 'العقيدة والفكر الإسلامي', 'Islamic Creed and Thought', 'both', 4, 1500000, 1400000),
    ]),
    ('AGRI', 'كلية الزراعة', 'College of Agriculture', [
        ('AGRI-01', 'علوم الأغذية', 'Food Science', 'morning', 4, 2000000, 0),
        ('AGRI-02', 'البستنة وهندسة الحدائق', 'Horticulture and Landscape Design', 'morning', 4, 1900000, 0),
        ('AGRI-03', 'الإنتاج الحيواني', 'Animal Production', 'morning', 4, 1900000, 0),
    ]),
]

DEMO_STUDENTS = [
    ('زينب صادق هادي', 'Zainab Sadiq Hadi', '1001', 'ENG-01', 'morning', 2, 'approved', 2),
    ('كرار حيدر جاسم', 'Karrar Haider Jassim', '1002', 'ENG-02', 'evening', 3, 'submitted', 1),
    ('مريم عباس كريم', 'Maryam Abbas Kareem', '1003', 'MED-01', 'morning', 4, 'applied', 2),
    ('مصطفى عقيل نعمة', 'Mustafa Aqeel Nima', '1004', 'DEN-01', 'morning', 3, 'under_review', 3),
    ('فاطمة الزهراء علي', 'Fatima Al-Zahraa Ali', '1005', 'PHM-01', 'morning', 2, 'needs_documents', 1),
    ('حسين علاء كاظم', 'Hussein Alaa Kadhim', '1006', 'CSIT-02', 'morning', 4, 'approved', 4),
    ('نور الهدى محمد', 'Noor Al-Huda Mohammed', '1007', 'NUR-01', 'evening', 2, 'verified', 2),
    ('علي رضا عبد الأمير', 'Ali Ridha Abdulameer', '1008', 'LAW-01', 'both' if False else 'evening', 3, 'pending_approval', 1),
    ('زهراء حسن مجيد', 'Zahraa Hassan Majeed', '1009', 'BUS-01', 'morning', 1, 'draft', 3),
    ('أحمد باسم طارق', 'Ahmed Basim Tariq', '1010', 'MEDT-01', 'morning', 3, 'applied', 2),
    ('سارة مهند فاضل', 'Sara Muhannad Fadhil', '1011', 'SCI-01', 'morning', 2, 'submitted', 4),
    ('سجاد قاسم جواد', 'Sajjad Qasim Jawad', '1012', 'CSIT-03', 'morning', 1, 'rejected', 3),
    ('رقية صباح نوري', 'Ruqayya Sabah Nouri', '1013', 'ISL-01', 'morning', 2, 'applied', 1),
    ('محمد باقر رحيم', 'Mohammed Baqir Raheem', '1014', 'AGRI-01', 'morning', 3, 'under_review', 2),
    ('آيات فلاح حسن', 'Ayat Falah Hassan', '1015', 'ENG-03', 'morning', 2, 'approved', 4),
    ('علياء شاكر محمود', 'Aliaa Shakir Mahmood', '1016', 'ENG-04', 'evening', 4, 'submitted', 2),
    ('عبد الله ماجد جبار', 'Abdullah Majid Jabbar', '1017', 'LAW-02', 'morning', 2, 'verified', 3),
    ('دعاء طالب عبد', 'Duaa Talib Abd', '1018', 'BUS-02', 'evening', 3, 'applied', 1),
    ('منتظر ستار خليل', 'Muntadher Sattar Khalil', '1019', 'BUS-03', 'morning', 1, 'submitted', 4),
    ('حوراء عدنان ناصر', 'Hawraa Adnan Nasser', '1020', 'BUS-04', 'evening', 2, 'under_review', 2),
    ('جعفر صادق سلمان', 'Jaafar Sadiq Salman', '1021', 'MEDT-02', 'morning', 3, 'approved', 1),
    ('بنين جاسم حميد', 'Baneen Jassim Hameed', '1022', 'MEDT-03', 'evening', 2, 'applied', 3),
    ('يوسف حازم عبد', 'Yousif Hazim Abd', '1023', 'MEDT-04', 'morning', 4, 'pending_approval', 4),
    ('هدى عماد رعد', 'Huda Imad Raad', '1024', 'SCI-02', 'morning', 2, 'submitted', 2),
    ('مؤمل كاظم لفته', 'Muammal Kadhim Lafta', '1025', 'SCI-03', 'morning', 3, 'needs_documents', 1),
    ('تبارك ثامر عودة', 'Tabarak Thamir Ouda', '1026', 'CSIT-01', 'evening', 2, 'applied', 2),
    ('ليث مهند صالح', 'Laith Muhannad Salih', '1027', 'ISL-02', 'morning', 1, 'draft', 4),
    ('نبأ وليد كريم', 'Naba Waleed Kareem', '1028', 'ISL-03', 'evening', 3, 'verified', 1),
    ('كرم حامد رشيد', 'Karam Hamid Rasheed', '1029', 'AGRI-02', 'morning', 2, 'submitted', 3),
    ('إيلاف عامر حسن', 'Elaf Aamir Hassan', '1030', 'AGRI-03', 'morning', 4, 'approved', 2),
]


def get_db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA foreign_keys = ON')
    return conn


def init_db() -> None:
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = get_db()
    cur = conn.cursor()

    # ==========================================================
    # 1. EXACT 6 CORE TABLES FROM INSTRUCTOR PDF (PAGE 2 ERD)
    # ==========================================================
    cur.executescript('''
        CREATE TABLE IF NOT EXISTS Users (
            user_id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL CHECK(role IN ('student', 'registration', 'finance', 'manager', 'support', 'admin')),
            full_name_ar TEXT NOT NULL DEFAULT '',
            full_name_en TEXT NOT NULL DEFAULT '',
            email TEXT NOT NULL DEFAULT '',
            phone TEXT NOT NULL DEFAULT '',
            department_code TEXT DEFAULT NULL,
            verification_status TEXT NOT NULL DEFAULT 'verified' CHECK(verification_status IN ('pending_verification', 'verified', 'needs_correction', 'rejected')),
            verification_note TEXT NOT NULL DEFAULT '',
            is_active INTEGER NOT NULL DEFAULT 1,
            is_demo INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS AcademicYears (
            year_id INTEGER PRIMARY KEY AUTOINCREMENT,
            code TEXT NOT NULL UNIQUE,
            label_ar TEXT NOT NULL,
            label_en TEXT NOT NULL,
            is_current INTEGER NOT NULL DEFAULT 0,
            is_active INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS Colleges (
            college_id INTEGER PRIMARY KEY AUTOINCREMENT,
            code TEXT NOT NULL UNIQUE,
            name_ar TEXT NOT NULL,
            name_en TEXT NOT NULL,
            is_active INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS AcademicPrograms (
            program_id INTEGER PRIMARY KEY AUTOINCREMENT,
            college_id INTEGER NOT NULL REFERENCES Colleges(college_id) ON DELETE CASCADE,
            program_code TEXT NOT NULL UNIQUE,
            program_name_ar TEXT NOT NULL,
            program_name_en TEXT NOT NULL,
            study_type_availability TEXT NOT NULL DEFAULT 'morning' CHECK(study_type_availability IN ('morning', 'evening', 'both')),
            academic_duration_years INTEGER NOT NULL DEFAULT 4,
            tuition_morning_iqd INTEGER NOT NULL DEFAULT 0,
            tuition_evening_iqd INTEGER NOT NULL DEFAULT 0,
            data_classification TEXT NOT NULL DEFAULT 'DEMO DATA',
            is_active INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS Students (
            student_id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL UNIQUE REFERENCES Users(user_id) ON DELETE CASCADE,
            full_name TEXT NOT NULL,
            email TEXT NOT NULL,
            phone TEXT NOT NULL,
            university_student_id TEXT NOT NULL UNIQUE,
            national_id TEXT NOT NULL DEFAULT '',
            college_id INTEGER NOT NULL REFERENCES Colleges(college_id),
            program_id INTEGER NOT NULL REFERENCES AcademicPrograms(program_id),
            academic_stage INTEGER NOT NULL DEFAULT 1,
            study_type TEXT NOT NULL DEFAULT 'morning' CHECK(study_type IN ('morning', 'evening')),
            admission_channel TEXT NOT NULL DEFAULT 'القبول المركزي',
            academic_year_id INTEGER NOT NULL REFERENCES AcademicYears(year_id),
            is_demo INTEGER NOT NULL DEFAULT 0,
            data_classification TEXT NOT NULL DEFAULT 'DEMO DATA'
        );

        CREATE TABLE IF NOT EXISTS Discounts (
            discount_id INTEGER PRIMARY KEY AUTOINCREMENT,
            discount_name TEXT NOT NULL,
            discount_name_en TEXT NOT NULL DEFAULT '',
            discount_percent REAL NOT NULL DEFAULT 0,
            discount_type TEXT NOT NULL DEFAULT 'percentage' CHECK(discount_type IN ('percentage', 'fixed')),
            max_discount_iqd INTEGER NOT NULL DEFAULT 5000000,
            description TEXT NOT NULL DEFAULT '',
            description_en TEXT NOT NULL DEFAULT '',
            academic_year_id INTEGER NOT NULL REFERENCES AcademicYears(year_id),
            open_date TEXT NOT NULL DEFAULT '2025-09-01',
            close_date TEXT NOT NULL DEFAULT '2026-06-30',
            study_type_rule TEXT NOT NULL DEFAULT 'both',
            required_docs_text TEXT NOT NULL DEFAULT '',
            eligibility_questions_text TEXT NOT NULL DEFAULT '',
            policy_reference TEXT NOT NULL DEFAULT 'ضوابط وزارة التعليم العالي وجامعة وارث الأنبياء (ع)',
            is_active INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS DiscountRequests (
            request_id INTEGER PRIMARY KEY AUTOINCREMENT,
            student_id INTEGER NOT NULL REFERENCES Students(student_id) ON DELETE CASCADE,
            discount_id INTEGER NOT NULL REFERENCES Discounts(discount_id),
            submission_date TEXT,
            status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN (
                'draft', 'submitted', 'under_review', 'verified', 'needs_documents',
                'pending_approval', 'approved', 'applied', 'rejected', 'cancelled'
            )),
            reference_number TEXT UNIQUE,
            academic_year_id INTEGER NOT NULL REFERENCES AcademicYears(year_id),
            governorate TEXT NOT NULL DEFAULT 'كربلاء المقدسة',
            city TEXT NOT NULL DEFAULT '',
            district_neighborhood TEXT NOT NULL DEFAULT '',
            residence_type TEXT NOT NULL DEFAULT 'ملك',
            guardian_name TEXT NOT NULL DEFAULT '',
            guardian_relation TEXT NOT NULL DEFAULT 'الأب',
            guardian_phone TEXT NOT NULL DEFAULT '',
            family_size INTEGER DEFAULT 4,
            family_income_source TEXT NOT NULL DEFAULT '',
            reason_for_application TEXT NOT NULL DEFAULT '',
            previous_discount_history TEXT NOT NULL DEFAULT 'لا يوجد',
            supporting_explanation TEXT NOT NULL DEFAULT '',
            eligibility_q1 INTEGER NOT NULL DEFAULT 0,
            eligibility_q2 INTEGER NOT NULL DEFAULT 0,
            eligibility_q3 INTEGER NOT NULL DEFAULT 0,
            declaration_accepted INTEGER NOT NULL DEFAULT 0,
            estimated_discount_iqd INTEGER NOT NULL DEFAULT 0,
            approved_discount_iqd INTEGER NOT NULL DEFAULT 0,
            discount_applied_to_ledger INTEGER NOT NULL DEFAULT 0,
            rejection_reason TEXT NOT NULL DEFAULT '',
            review_note TEXT NOT NULL DEFAULT '',
            is_demo INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS TuitionFees (
            fee_id INTEGER PRIMARY KEY AUTOINCREMENT,
            student_id INTEGER NOT NULL REFERENCES Students(student_id) ON DELETE CASCADE,
            academic_year TEXT NOT NULL,
            total INTEGER NOT NULL CHECK(total >= 0),
            discount INTEGER NOT NULL DEFAULT 0 CHECK(discount >= 0),
            paid_amount INTEGER NOT NULL DEFAULT 0 CHECK(paid_amount >= 0),
            remaining INTEGER NOT NULL CHECK(remaining >= 0),
            is_demo INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS Payments (
            payment_id INTEGER PRIMARY KEY AUTOINCREMENT,
            fee_id INTEGER NOT NULL REFERENCES TuitionFees(fee_id) ON DELETE CASCADE,
            installment_id INTEGER DEFAULT NULL,
            amount INTEGER NOT NULL CHECK(amount > 0),
            payment_date TEXT NOT NULL DEFAULT (datetime('now')),
            notes TEXT NOT NULL DEFAULT '',
            receipt_number TEXT NOT NULL UNIQUE,
            recorded_by INTEGER REFERENCES Users(user_id)
        );

        -- ==========================================================
        -- 2. EXTENSION TABLES FOR ADDED PORTAL FEATURES
        -- ==========================================================
        CREATE TABLE IF NOT EXISTS Installments (
            installment_id INTEGER PRIMARY KEY AUTOINCREMENT,
            fee_id INTEGER NOT NULL REFERENCES TuitionFees(fee_id) ON DELETE CASCADE,
            student_id INTEGER NOT NULL REFERENCES Students(student_id) ON DELETE CASCADE,
            installment_number INTEGER NOT NULL,
            title_ar TEXT NOT NULL,
            title_en TEXT NOT NULL,
            due_date TEXT NOT NULL,
            amount_iqd INTEGER NOT NULL CHECK(amount_iqd >= 0),
            paid_iqd INTEGER NOT NULL DEFAULT 0 CHECK(paid_iqd >= 0),
            status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'partial', 'paid', 'overdue'))
        );

        CREATE TABLE IF NOT EXISTS RequestDocuments (
            doc_id INTEGER PRIMARY KEY AUTOINCREMENT,
            request_id INTEGER NOT NULL REFERENCES DiscountRequests(request_id) ON DELETE CASCADE,
            doc_label TEXT NOT NULL,
            original_filename TEXT NOT NULL,
            stored_filename TEXT NOT NULL,
            mime_type TEXT NOT NULL,
            file_size_bytes INTEGER NOT NULL,
            sha256_hash TEXT NOT NULL,
            uploaded_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS OfficialFormVersions (
            version_id INTEGER PRIMARY KEY AUTOINCREMENT,
            request_id INTEGER NOT NULL REFERENCES DiscountRequests(request_id) ON DELETE CASCADE,
            version_number INTEGER NOT NULL,
            official_form_code TEXT NOT NULL,
            reason TEXT NOT NULL DEFAULT 'الإصدار التلقائي عند التقديم',
            created_by INTEGER REFERENCES Users(user_id),
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS SupportTickets (
            ticket_id INTEGER PRIMARY KEY AUTOINCREMENT,
            ticket_number TEXT NOT NULL UNIQUE,
            student_id INTEGER NOT NULL REFERENCES Students(student_id) ON DELETE CASCADE,
            department_code TEXT NOT NULL DEFAULT 'registration',
            related_ref TEXT NOT NULL DEFAULT '',
            subject TEXT NOT NULL,
            description TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting', 'assigned', 'in_progress', 'resolved')),
            priority TEXT NOT NULL DEFAULT 'normal',
            assigned_to INTEGER REFERENCES Users(user_id),
            rating INTEGER DEFAULT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS SupportMessages (
            message_id INTEGER PRIMARY KEY AUTOINCREMENT,
            ticket_id INTEGER NOT NULL REFERENCES SupportTickets(ticket_id) ON DELETE CASCADE,
            sender_user_id INTEGER NOT NULL REFERENCES Users(user_id),
            sender_role TEXT NOT NULL,
            message_text TEXT NOT NULL,
            is_internal_note INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS Notifications (
            notification_id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL REFERENCES Users(user_id) ON DELETE CASCADE,
            title_ar TEXT NOT NULL,
            title_en TEXT NOT NULL,
            body_ar TEXT NOT NULL,
            body_en TEXT NOT NULL,
            is_read INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS AuditLogs (
            log_id INTEGER PRIMARY KEY AUTOINCREMENT,
            actor_user_id INTEGER REFERENCES Users(user_id),
            actor_role TEXT NOT NULL,
            action_type TEXT NOT NULL,
            target_table TEXT NOT NULL,
            target_id TEXT NOT NULL,
            details TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS KnowledgeBase (
            kb_id INTEGER PRIMARY KEY AUTOINCREMENT,
            category TEXT NOT NULL,
            title_ar TEXT NOT NULL,
            title_en TEXT NOT NULL,
            content_ar TEXT NOT NULL,
            content_en TEXT NOT NULL,
            keywords TEXT NOT NULL,
            policy_reference TEXT NOT NULL,
            is_active INTEGER NOT NULL DEFAULT 1
        );
    ''')

    existing_colleges = cur.execute('SELECT COUNT(*) FROM Colleges').fetchone()[0]
    if existing_colleges > 0:
        conn.commit()
        conn.close()
        return

    # Seed Academic Years
    cur.execute("INSERT INTO AcademicYears (code, label_ar, label_en, is_current, is_active) VALUES ('2024-2025', 'العام الدراسي ٢٠٢٤-٢٠٢٥', 'Academic Year 2024-2025', 0, 1)")
    cur.execute("INSERT INTO AcademicYears (code, label_ar, label_en, is_current, is_active) VALUES ('2025-2026', 'العام الدراسي ٢٠٢٥-٢٠٢٦', 'Academic Year 2025-2026', 1, 1)")
    curr_year_id = 2

    # Seed 12 Colleges & 30 Academic Programs
    program_map = {}
    for col_code, col_ar, col_en, progs in COLLEGES_AND_PROGRAMS:
        cur.execute('INSERT INTO Colleges (code, name_ar, name_en, is_active) VALUES (?, ?, ?, 1)', (col_code, col_ar, col_en))
        col_id = cur.lastrowid
        for pcode, p_ar, p_en, stype, dur, m_fee, e_fee in progs:
            cur.execute('''
                INSERT INTO AcademicPrograms
                (college_id, program_code, program_name_ar, program_name_en, study_type_availability,
                 academic_duration_years, tuition_morning_iqd, tuition_evening_iqd, data_classification, is_active)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'DEMO DATA', 1)
            ''', (col_id, pcode, p_ar, p_en, stype, dur, m_fee, e_fee))
            program_map[pcode] = (cur.lastrowid, col_id, m_fee, e_fee)

    # Seed Discounts (4 core policies)
    discounts = [
        ('تخفيض ذوي الشهداء والسجناء السياسيين', 'Martyrs & Political Prisoners Families Discount', 50, 'percentage', 6000000,
         'للطلبة المشمولين بقانون مؤسسة الشهداء أو مؤسسة السجناء السياسيين بعد تقديم كتاب تأييد رسمي معنون للجامعة.',
         'For eligible relatives under Iraqi Martyrs & Political Prisoners Foundation laws.',
         'كتاب تأييد مؤسسة الشهداء | البطاقة الوطنية الموحدة | هوية الطالب الجامعية',
         'هل لديك كتاب تأييد رسمي معنون إلى جامعة وارث الأنبياء؟ | هل تؤكد عدم الجمع مع منحة أخرى؟ | هل المعلومات صحيحة؟'),
        ('تخفيض الأخوة المسجلين في الجامعة', 'Enrolled Siblings Tuition Discount', 15, 'percentage', 2500000,
         'يُمنح للأخوة والأخوات الدارسين في نفس العام الدراسي داخل كليات جامعة وارث الأنبياء (عليه السلام).',
         'Granted to siblings concurrently enrolled at University of Warith Al-Anbiyaa.',
         'بطاقة السكن أو البطاقة الوطنية للأخوين | هوية الطالب لكل أخ | كتاب استمرارية بالدوام',
         'هل الأخ/الأخت مستمر بالدوام حالياً؟ | هل تم إرفاق هويات الأخوة؟ | هل تؤكد عدم الجمع مع تخفيض آخر؟'),
        ('تخفيض الحالات الإنسانية والأيتام والمتعففين', 'Humanitarian, Orphan & Financial Hardship Discount', 25, 'percentage', 3500000,
         'دعم للطلبة الأيتام أو من ذوي الدخل المحدود أو الحالات المرضية المزمنة بعد دراسة اللجنة المختصة.',
         'Support for orphans, low-income households, or chronic medical hardship cases.',
         'شهادة الوفاة أو كتاب الرعاية الاجتماعية | البطاقة الوطنية | تأييد سكن ودخل الأسرة',
         'هل توجد حالة يتم أو رعاية اجتماعية موثقة؟ | هل الدخل الأسري محدود؟ | هل تم رفع المستمسكات؟'),
        ('تخفيض التفوق العلمي (الأوائل)', 'Academic Excellence (Top Ranked) Discount', 20, 'percentage', 3000000,
         'للطلبة الأوائل في المرحلة الدراسية السابقة من الناجحين بالدور الأول دون رسوب أو تحميل.',
         'For top-ranked students passing first attempt without carry-over subjects.',
         'وثيقة درجات رسمية للدور الأول | تأييد التسلسل الدراسي | هوية الطالب الجامعية',
         'هل كان النجاح من الدور الأول بدون تحميل؟ | هل تسلسل الطالب ضمن الأوائل؟ | هل الوثيقة مصدقة؟'),
    ]
    for d in discounts:
        cur.execute('''
            INSERT INTO Discounts
            (discount_name, discount_name_en, discount_percent, discount_type, max_discount_iqd,
             description, description_en, academic_year_id, required_docs_text, eligibility_questions_text)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ''', (d[0], d[1], d[2], d[3], d[4], d[5], d[6], curr_year_id, d[7], d[8]))

    # Seed Staff Users
    demo_pw = generate_password_hash('Warith@2026')
    staff = [
        ('admin', 'admin', 'د. حيدر عبد الأمير الخفاجي', 'Dr. Haider Al-Khafaji', 'admin@unifees.uowa.demo', '07800001001', None),
        ('registration1', 'registration', 'أ. سارة محمد الكربلائي', 'Sara Al-Karbalaei', 'registration@unifees.uowa.demo', '07800001002', 'registration'),
        ('finance1', 'finance', 'أ. مصطفى كريم الحلي', 'Mustafa Al-Hilli', 'finance@unifees.uowa.demo', '07800001003', 'finance'),
        ('manager1', 'manager', 'د. علاء حسين الموسوي', 'Dr. Alaa Al-Mousawi', 'manager@unifees.uowa.demo', '07800001005', 'manager'),
        ('support1', 'support', 'أ. فاطمة مهدي الزبيدي', 'Fatima Al-Zubaidi', 'support@unifees.uowa.demo', '07800001004', 'student_affairs'),
    ]
    for uname, role, nar, nen, mail, phone, dcode in staff:
        cur.execute('''
            INSERT INTO Users (username, password_hash, role, full_name_ar, full_name_en, email, phone, department_code, verification_status, is_demo)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'verified', 1)
        ''', (uname, demo_pw, role, nar, nen, mail, phone, dcode))

    # Seed KnowledgeBase for UniFees Assistant
    kb_items = [
        ('discounts', 'ما هي فئات التخفيض المتوفرة؟', 'What discount categories are available?',
         'تتوفر فئات: ذوي الشهداء والسجناء السياسيين، الأخوة المسجلين، الحالات الإنسانية والأيتام، والتفوق العلمي، وفق ضوابط العام الدراسي.',
         'Available categories: Martyrs Families, Enrolled Siblings, Humanitarian/Orphans, and Academic Excellence.',
         'فئات تخفيض خصم شهيد أخوة أيتام تفوق', 'ضوابط التخفيض المعتمدة 2025-2026'),
        ('documents', 'ما هي صيغ الملفات المسموحة للمستمسكات؟', 'What document file formats are allowed?',
         'يدعم النظام ملفات PDF و JPG و JPEG و PNG بحد أقصى 5 ميجابايت لكل ملف مع الفحص الأمني التلقائي.',
         'Supported formats are PDF, JPG, JPEG, and PNG up to 5 MB per file.',
         'ملف صيغة مستمسك pdf jpg png حجم رفع', 'تعليمات التقديم الإلكتروني'),
        ('fees', 'كيف يتم دفع الأقساط الدراسية؟', 'How are tuition installments paid?',
         'يتم تقسيم الأجور المتبقية إلى 3 أقساط (40%، 30%، 30%)، ولا يُحتسب التخفيض في الرصيد إلا بعد تنفيذه من شعبة المالية (حالة مطبّق مالياً).',
         'Tuition is scheduled across 3 installments (40%, 30%, 30%). Discounts affect your balance once Finance marks them Applied.',
         'أقساط قسط دفع مالية متبقي خصم', 'اللائحة المالية'),
    ]
    for cat, tar, ten, car, cen, kw, ref in kb_items:
        cur.execute('''
            INSERT INTO KnowledgeBase (category, title_ar, title_en, content_ar, content_en, keywords, policy_reference)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        ''', (cat, tar, ten, car, cen, kw, ref))

    # Seed 30 Demo Students (demo_p01 .. demo_p30) + student1, student2, student3 aliases
    for idx, (name_ar, name_en, sid_suffix, pcode, stype, stage, req_status, disc_id) in enumerate(DEMO_STUDENTS, start=1):
        prog_id, col_id, m_fee, e_fee = program_map[pcode]
        actual_stype = 'morning' if e_fee == 0 else stype
        base_fee = e_fee if actual_stype == 'evening' else m_fee
        uname = f'student{idx}' if idx <= 3 else f'demo_p{idx:02d}'
        u_sid = f'UOWA-2026-{sid_suffix}'
        mail = f'{uname}@student.uowa.demo'
        phone = f'0771000{2000 + idx}'

        cur.execute('''
            INSERT INTO Users (username, password_hash, role, full_name_ar, full_name_en, email, phone, verification_status, is_demo)
            VALUES (?, ?, 'student', ?, ?, ?, ?, 'verified', 1)
        ''', (uname, demo_pw, name_ar, name_en, mail, phone))
        uid = cur.lastrowid

        cur.execute('''
            INSERT INTO Students
            (user_id, full_name, email, phone, university_student_id, national_id, college_id, program_id,
             academic_stage, study_type, admission_channel, academic_year_id, is_demo, data_classification)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'القبول المركزي', ?, 1, 'DEMO DATA')
        ''', (uid, name_ar, mail, phone, u_sid, f'20011234{idx:04d}', col_id, prog_id, stage, actual_stype, curr_year_id))
        stu_id = cur.lastrowid

        pct = discounts[disc_id - 1][2]
        est_disc = min(round(base_fee * (pct / 100.0)), discounts[disc_id - 1][4])
        approved_disc = est_disc if req_status in ('approved', 'applied') else 0
        applied_disc = est_disc if req_status == 'applied' else 0
        paid_amt = round((base_fee - applied_disc) * 0.4) if idx % 3 == 0 else 0
        rem_amt = max(0, base_fee - applied_disc - paid_amt)

        cur.execute('''
            INSERT INTO TuitionFees (student_id, academic_year, total, discount, paid_amount, remaining, is_demo)
            VALUES (?, '2025-2026', ?, ?, ?, ?, 1)
        ''', (stu_id, base_fee, applied_disc, paid_amt, rem_amt))
        fee_id = cur.lastrowid

        # 3 Installments
        net_total = max(0, base_fee - applied_disc)
        i1 = round(net_total * 0.4)
        i2 = round(net_total * 0.3)
        i3 = max(0, net_total - i1 - i2)
        for inum, iamt in enumerate([i1, i2, i3], start=1):
            ipaid = iamt if (inum == 1 and paid_amt >= iamt and iamt > 0) else 0
            istatus = 'paid' if ipaid >= iamt and iamt > 0 else 'pending'
            cur.execute('''
                INSERT INTO Installments (fee_id, student_id, installment_number, title_ar, title_en, due_date, amount_iqd, paid_iqd, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ''', (fee_id, stu_id, inum, f'القسط {inum}', f'Installment {inum}', f'2025-{9 + inum:02d}-15', iamt, ipaid, istatus))

        if paid_amt > 0:
            cur.execute('''
                INSERT INTO Payments (fee_id, amount, payment_date, notes, receipt_number, recorded_by)
                VALUES (?, ?, '2025-10-15 10:30:00', 'دفعة القسط الأول (بيانات تجريبية)', ?, 3)
            ''', (fee_id, paid_amt, f'RCPT-2026-{1000 + idx}'))

        ref_num = None if req_status == 'draft' else f'UOWA-DF-2026-{idx:06d}'
        sub_date = None if req_status == 'draft' else f'2025-10-{(idx % 20) + 1:02d} 09:15:00'
        cur.execute('''
            INSERT INTO DiscountRequests
            (student_id, discount_id, submission_date, status, reference_number, academic_year_id,
             city, district_neighborhood, guardian_name, guardian_phone, family_size, family_income_source,
             reason_for_application, supporting_explanation, eligibility_q1, eligibility_q2, eligibility_q3,
             declaration_accepted, estimated_discount_iqd, approved_discount_iqd, discount_applied_to_ledger,
             rejection_reason, is_demo)
            VALUES (?, ?, ?, ?, ?, ?, 'كربلاء المقدسة', 'حي الحسين', 'ولي أمر الطالب', '07801112233', 5, 'موظف',
                    'طلب تخفيض وفق الضوابط الجامعية المعتمدة', 'طلب تجريبي مطابق للهيكل الجامعي', 1, 1, 1,
                    ?, ?, ?, ?, ?, 1)
        ''', (
            stu_id, disc_id, sub_date, req_status, ref_num, curr_year_id,
            0 if req_status == 'draft' else 1,
            est_disc, approved_disc, 1 if req_status == 'applied' else 0,
            'لم تكتمل الوثائق المصدقة ضمن المهلة (تجريبي)' if req_status == 'rejected' else ''
        ))
        req_id = cur.lastrowid

        if ref_num:
            cur.execute('''
                INSERT INTO OfficialFormVersions (request_id, version_number, official_form_code, reason, created_by)
                VALUES (?, 1, ?, 'الإصدار الرسمي الأول عند تقديم الطلب', ?)
            ''', (req_id, f'FORM-{ref_num}-V1', uid))

        if idx == 1:
            cur.execute('''
                INSERT INTO SupportTickets (ticket_number, student_id, department_code, related_ref, subject, description, status, assigned_to)
                VALUES ('TKT-2026-1001', ?, 'finance', ?, 'استفسار حول تطبيق التخفيض على الأقساط', 'تمت الموافقة على طلبي وأرجو توضيح موعد احتسابه في القسط الثاني.', 'in_progress', 5)
            ''', (stu_id, ref_num or ''))
            tid = cur.lastrowid
            cur.execute("INSERT INTO SupportMessages (ticket_id, sender_user_id, sender_role, message_text, is_internal_note) VALUES (?, ?, 'student', 'أرجو مراجعة رصيد الأقساط بعد الموافقة.', 0)", (tid, uid))
            cur.execute("INSERT INTO SupportMessages (ticket_id, sender_user_id, sender_role, message_text, is_internal_note) VALUES (?, 5, 'support', 'ملاحظة داخلية خاصة بالموظفين: تم التحقق من استيفاء المستمسكات وإحالتها للمالية.', 1)", (tid,))
            cur.execute("INSERT INTO SupportMessages (ticket_id, sender_user_id, sender_role, message_text, is_internal_note) VALUES (?, 5, 'support', 'أهلاً بك، الطلب قيد التنفيذ لدى شعبة المالية وسيظهر في جدول أقساطك قريباً.', 0)", (tid,))

    conn.commit()
    conn.close()


if __name__ == '__main__':
    init_db()
    print('Initialized SQLite database at:', DB_PATH)
