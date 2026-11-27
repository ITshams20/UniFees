import functools
import hashlib
import io
import os
import secrets
import shutil
import uuid
from datetime import datetime

from flask import (
    Flask,
    abort,
    flash,
    redirect,
    render_template,
    request,
    send_file,
    send_from_directory,
    session,
    url_for,
)
from flask_session import Session
import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill
from werkzeug.security import check_password_hash, generate_password_hash

from db import DB_PATH, get_db, init_db

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
UPLOAD_DIR = os.environ.get('UNIFEES_FLASK_UPLOADS', os.path.join(BASE_DIR, 'uploads_private'))

os.makedirs(UPLOAD_DIR, exist_ok=True)
os.makedirs(os.path.join(BASE_DIR, 'flask_session'), exist_ok=True)

init_db()

app = Flask(__name__)
app.config['SECRET_KEY'] = os.environ.get('FLASK_SECRET_KEY', secrets.token_hex(32))
app.config['SESSION_TYPE'] = 'filesystem'
app.config['SESSION_FILE_DIR'] = os.path.join(BASE_DIR, 'flask_session')
app.config['SESSION_PERMANENT'] = False
app.config['SESSION_COOKIE_HTTPONLY'] = True
app.config['SESSION_COOKIE_SAMESITE'] = 'Lax'
app.config['MAX_CONTENT_LENGTH'] = 5 * 1024 * 1024

Session(app)

ALLOWED_EXTENSIONS = {'.pdf', '.jpg', '.jpeg', '.png'}


def validate_magic_bytes(raw: bytes, ext: str) -> bool:
    if len(raw) < 4 or len(raw) > 5 * 1024 * 1024:
        return False
    if ext == '.pdf':
        return raw[:4] == b'%PDF'
    if ext in ('.jpg', '.jpeg'):
        return raw[:3] == b'\xff\xd8\xff'
    if ext == '.png':
        return raw[:4] == b'\x89PNG'
    return False


def get_csrf_token() -> str:
    if 'csrf_token' not in session:
        session['csrf_token'] = secrets.token_urlsafe(24)
    return session['csrf_token']


def verify_csrf() -> None:
    token = request.form.get('csrf_token')
    if not token or token != session.get('csrf_token'):
        abort(403, description='Invalid CSRF token')


@app.context_processor
def inject_globals():
    lang = session.get('lang', 'ar')
    user = session.get('user')
    unread_notifs = 0
    if user:
        conn = get_db()
        unread_notifs = conn.execute(
            'SELECT COUNT(*) FROM Notifications WHERE user_id = ? AND is_read = 0',
            (user['user_id'],),
        ).fetchone()[0]
        conn.close()
    return {
        'lang': lang,
        'dir': 'rtl' if lang == 'ar' else 'ltr',
        'csrf_token': get_csrf_token(),
        'current_user': user,
        'unread_notifs': unread_notifs,
        'chatbot_reply': session.pop('chatbot_reply', None),
        'chatbot_question': session.pop('chatbot_question', None),
    }


def login_required(fn):
    @functools.wraps(fn)
    def wrapper(*args, **kwargs):
        if not session.get('user'):
            flash('يرجى تسجيل الدخول أولاً / Please sign in first', 'warning')
            return redirect(url_for('index'))
        return fn(*args, **kwargs)
    return wrapper


def role_required(*roles):
    def decorator(fn):
        @functools.wraps(fn)
        def wrapper(*args, **kwargs):
            user = session.get('user')
            if not user:
                return redirect(url_for('index'))
            if user.get('role') not in roles:
                abort(403, description='Forbidden for current role')
            return fn(*args, **kwargs)
        return wrapper
    return decorator


def log_audit(conn, actor_id: int, role: str, action: str, table_name: str, target_id: str, details: str) -> None:
    conn.execute(
        '''INSERT INTO AuditLogs (actor_user_id, actor_role, action_type, target_table, target_id, details)
           VALUES (?, ?, ?, ?, ?, ?)''',
        (actor_id, role, action, table_name, str(target_id), details),
    )


def notify_user(conn, user_id: int, title_ar: str, title_en: str, body_ar: str, body_en: str) -> None:
    conn.execute(
        '''INSERT INTO Notifications (user_id, title_ar, title_en, body_ar, body_en)
           VALUES (?, ?, ?, ?, ?)''',
        (user_id, title_ar, title_en, body_ar, body_en),
    )


def get_student_record(conn, user_id: int):
    return conn.execute('''
        SELECT s.*, c.name_ar AS college_ar, c.name_en AS college_en,
               ap.program_code, ap.program_name_ar, ap.program_name_en,
               ap.tuition_morning_iqd, ap.tuition_evening_iqd,
               ay.code AS academic_year_code, ay.label_ar AS year_ar, ay.label_en AS year_en
        FROM Students s
        JOIN Colleges c ON c.college_id = s.college_id
        JOIN AcademicPrograms ap ON ap.program_id = s.program_id
        JOIN AcademicYears ay ON ay.year_id = s.academic_year_id
        WHERE s.user_id = ?
    ''', (user_id,)).fetchone()


def refresh_session_user(conn, user_id: int) -> None:
    u = conn.execute('SELECT * FROM Users WHERE user_id = ?', (user_id,)).fetchone()
    if u:
        session['user'] = {
            'user_id': u['user_id'],
            'username': u['username'],
            'role': u['role'],
            'full_name_ar': u['full_name_ar'],
            'full_name_en': u['full_name_en'],
            'verification_status': u['verification_status'],
            'department_code': u['department_code'],
        }


# ==========================================================
# AUTHENTICATION, SELF-REGISTRATION & LANGUAGE TOGGLE
# ==========================================================

@app.route('/lang/<lang_code>')
def switch_lang(lang_code: str):
    session['lang'] = 'en' if lang_code == 'en' else 'ar'
    return redirect(request.referrer or url_for('index'))


@app.route('/')
def index():
    if session.get('user'):
        return redirect(url_for('dashboard'))
    conn = get_db()
    colleges = conn.execute('SELECT * FROM Colleges WHERE is_active = 1 ORDER BY college_id').fetchall()
    programs = conn.execute('SELECT * FROM AcademicPrograms WHERE is_active = 1 ORDER BY college_id, program_id').fetchall()
    years = conn.execute('SELECT * FROM AcademicYears WHERE is_active = 1 ORDER BY code DESC').fetchall()
    conn.close()
    return render_template('auth.html', colleges=colleges, programs=programs, years=years)


@app.route('/login', methods=['POST'])
def login():
    verify_csrf()
    username = (request.form.get('username') or '').strip()
    password = request.form.get('password') or ''
    conn = get_db()
    user = conn.execute('SELECT * FROM Users WHERE username = ? OR email = ?', (username, username)).fetchone()
    if not user or not user['is_active'] or not check_password_hash(user['password_hash'], password):
        conn.close()
        flash('اسم المستخدم أو كلمة المرور غير صحيحة / Invalid credentials', 'danger')
        return redirect(url_for('index'))
    refresh_session_user(conn, user['user_id'])
    conn.close()
    return redirect(url_for('dashboard'))


@app.route('/register', methods=['POST'])
def register_student():
    verify_csrf()
    full_name = (request.form.get('full_name') or '').strip()
    university_student_id = (request.form.get('university_student_id') or '').strip()
    national_id = (request.form.get('national_id') or '').strip()
    email = (request.form.get('email') or '').strip().lower()
    phone = (request.form.get('phone') or '').strip()
    password = request.form.get('password') or ''
    confirm_password = request.form.get('confirm_password') or ''
    program_id = int(request.form.get('program_id') or 0)
    study_type = 'evening' if request.form.get('study_type') == 'evening' else 'morning'
    academic_stage = max(1, min(6, int(request.form.get('academic_stage') or 1)))
    academic_year_id = int(request.form.get('academic_year_id') or 2)
    policy_accepted = request.form.get('policy_accepted') == 'on'

    if len(full_name) < 4 or not university_student_id or '@' not in email or len(password) < 6:
        flash('يرجى إدخال كافة الحقول المطلوبة وكلمة مرور من 6 أحرف فأكثر', 'danger')
        return redirect(url_for('index'))
    if password != confirm_password:
        flash('كلمتا المرور غير متطابقتين / Passwords do not match', 'danger')
        return redirect(url_for('index'))
    if not policy_accepted:
        flash('يجب الموافقة على ضوابط التسجيل الأكاديمي', 'danger')
        return redirect(url_for('index'))

    conn = get_db()
    try:
        dup_sid = conn.execute('SELECT student_id FROM Students WHERE university_student_id = ?', (university_student_id,)).fetchone()
        dup_usr = conn.execute('SELECT user_id FROM Users WHERE username = ? OR email = ?', (university_student_id, email)).fetchone()
        if dup_sid or dup_usr:
            flash('الرقم الجامعي أو البريد مسجل مسبقاً في النظام / Duplicate Student ID or email', 'danger')
            return redirect(url_for('index'))

        prog = conn.execute('SELECT * FROM AcademicPrograms WHERE program_id = ? AND is_active = 1', (program_id,)).fetchone()
        year = conn.execute('SELECT * FROM AcademicYears WHERE year_id = ?', (academic_year_id,)).fetchone()
        if not prog or not year:
            flash('البرنامج الأكاديمي أو العام الدراسي غير صالح', 'danger')
            return redirect(url_for('index'))
        if study_type == 'evening' and prog['study_type_availability'] == 'morning':
            flash('الدراسة المسائية غير متاحة لهذا التخصص / Evening study unavailable', 'danger')
            return redirect(url_for('index'))

        pw_hash = generate_password_hash(password)
        cur = conn.execute('''
            INSERT INTO Users (username, password_hash, role, full_name_ar, full_name_en, email, phone, verification_status, is_demo)
            VALUES (?, ?, 'student', ?, ?, ?, ?, 'pending_verification', 0)
        ''', (university_student_id, pw_hash, full_name, full_name, email, phone))
        uid = cur.lastrowid

        cur.execute('''
            INSERT INTO Students
            (user_id, full_name, email, phone, university_student_id, national_id, college_id, program_id,
             academic_stage, study_type, admission_channel, academic_year_id, is_demo, data_classification)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'التسجيل الإلكتروني المباشر', ?, 0, 'UNVERIFIED DATA')
        ''', (uid, full_name, email, phone, university_student_id, national_id, prog['college_id'], prog['program_id'],
              academic_stage, study_type, academic_year_id))
        stu_id = cur.lastrowid

        base_tuition = prog['tuition_evening_iqd'] if study_type == 'evening' else prog['tuition_morning_iqd']
        cur.execute('''
            INSERT INTO TuitionFees (student_id, academic_year, total, discount, paid_amount, remaining, is_demo)
            VALUES (?, ?, ?, 0, 0, ?, 0)
        ''', (stu_id, year['code'], base_tuition, base_tuition))
        fee_id = cur.lastrowid

        i1 = round(base_tuition * 0.4)
        i2 = round(base_tuition * 0.3)
        i3 = max(0, base_tuition - i1 - i2)
        for inum, iamt in enumerate([i1, i2, i3], start=1):
            cur.execute('''
                INSERT INTO Installments (fee_id, student_id, installment_number, title_ar, title_en, due_date, amount_iqd, paid_iqd, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'pending')
            ''', (fee_id, stu_id, inum, f'القسط {inum}', f'Installment {inum}', f'2025-{9 + inum:02d}-15', iamt))

        reg_staff = conn.execute("SELECT user_id FROM Users WHERE role IN ('registration', 'admin')").fetchall()
        for rs in reg_staff:
            notify_user(conn, rs['user_id'], 'حساب طالب جديد بانتظار التوثيق', 'New Student Pending Verification',
                        f'سجّل الطالب {full_name} ({university_student_id}) وبانتظار توثيق شعبة التسجيل.',
                        f'Student {full_name} ({university_student_id}) registered and awaits verification.')

        conn.commit()
        refresh_session_user(conn, uid)
        flash('تم إنشاء حسابك بنجاح! يمكنك تجهيز مسودة الاستمارة وسيُتاح الإرسال النهائي بعد توثيق شعبة التسجيل.', 'success')
        return redirect(url_for('dashboard'))
    finally:
        conn.close()


@app.route('/logout', methods=['POST'])
def logout():
    verify_csrf()
    session.clear()
    return redirect(url_for('index'))


# ==========================================================
# MAIN ROLE DASHBOARD
# ==========================================================

@app.route('/dashboard')
@login_required
def dashboard():
    user = session['user']
    conn = get_db()
    refresh_session_user(conn, user['user_id'])
    user = session['user']

    demo_filter = request.args.get('demo', 'all')
    demo_sql = 'AND dr.is_demo = 0' if demo_filter == 'live' else 'AND dr.is_demo = 1' if demo_filter == 'demo' else ''
    fee_demo_sql = 'WHERE is_demo = 0' if demo_filter == 'live' else 'WHERE is_demo = 1' if demo_filter == 'demo' else ''

    colleges = conn.execute('SELECT * FROM Colleges WHERE is_active = 1 ORDER BY college_id').fetchall()
    programs = conn.execute('''
        SELECT ap.*, c.name_ar AS college_ar, c.name_en AS college_en
        FROM AcademicPrograms ap JOIN Colleges c ON c.college_id = ap.college_id
        WHERE ap.is_active = 1 ORDER BY ap.college_id, ap.program_id
    ''').fetchall()
    discounts = conn.execute('SELECT * FROM Discounts WHERE is_active = 1 ORDER BY discount_id').fetchall()
    notifications = conn.execute('SELECT * FROM Notifications WHERE user_id = ? ORDER BY notification_id DESC LIMIT 8', (user['user_id'],)).fetchall()

    if user['role'] == 'student':
        student = get_student_record(conn, user['user_id'])
        fee = conn.execute('SELECT * FROM TuitionFees WHERE student_id = ? ORDER BY fee_id DESC LIMIT 1', (student['student_id'],)).fetchone()
        installments = conn.execute('SELECT * FROM Installments WHERE student_id = ? ORDER BY installment_number', (student['student_id'],)).fetchall()
        payments = conn.execute('SELECT * FROM Payments WHERE fee_id = ? ORDER BY payment_id DESC', (fee['fee_id'],)).fetchall() if fee else []
        requests_list = conn.execute('''
            SELECT dr.*, d.discount_name, d.discount_name_en, d.discount_percent
            FROM DiscountRequests dr JOIN Discounts d ON d.discount_id = dr.discount_id
            WHERE dr.student_id = ? ORDER BY dr.request_id DESC
        ''', (student['student_id'],)).fetchall()
        conn.close()
        return render_template(
            'dashboard.html',
            student=student,
            fee=fee,
            installments=installments,
            payments=payments,
            requests_list=requests_list,
            colleges=colleges,
            programs=programs,
            discounts=discounts,
            notifications=notifications,
            demo_filter=demo_filter,
        )

    # Staff / Manager / Finance / Admin / Support view
    stats = conn.execute(f'''
        SELECT COUNT(*) AS total_requests,
               SUM(CASE WHEN dr.status = 'submitted' THEN 1 ELSE 0 END) AS new_count,
               SUM(CASE WHEN dr.status IN ('under_review', 'verified', 'pending_approval') THEN 1 ELSE 0 END) AS review_count,
               SUM(CASE WHEN dr.status IN ('approved', 'applied') THEN 1 ELSE 0 END) AS approved_count,
               SUM(CASE WHEN dr.status = 'rejected' THEN 1 ELSE 0 END) AS rejected_count,
               SUM(CASE WHEN dr.status = 'approved' AND dr.discount_applied_to_ledger = 0 THEN 1 ELSE 0 END) AS awaiting_finance
        FROM DiscountRequests dr WHERE dr.status != 'draft' {demo_sql}
    ''').fetchone()

    finance_totals = conn.execute(f'''
        SELECT COALESCE(SUM(total), 0) AS total_tuition,
               COALESCE(SUM(discount), 0) AS total_discount,
               COALESCE(SUM(paid_amount), 0) AS total_paid,
               COALESCE(SUM(remaining), 0) AS total_remaining
        FROM TuitionFees {fee_demo_sql}
    ''').fetchone()

    requests_list = conn.execute(f'''
        SELECT dr.*, s.full_name, s.university_student_id, s.study_type,
               c.name_ar AS college_ar, c.name_en AS college_en,
               d.discount_name, d.discount_name_en
        FROM DiscountRequests dr
        JOIN Students s ON s.student_id = dr.student_id
        JOIN Colleges c ON c.college_id = s.college_id
        JOIN Discounts d ON d.discount_id = dr.discount_id
        WHERE dr.status != 'draft' {demo_sql}
        ORDER BY dr.updated_at DESC, dr.request_id DESC
    ''').fetchall()

    pending_accounts = conn.execute('''
        SELECT u.user_id, u.full_name_ar, u.email, u.verification_status,
               s.university_student_id, s.study_type, c.name_ar AS college_ar, ap.program_name_ar
        FROM Users u
        JOIN Students s ON s.user_id = u.user_id
        JOIN Colleges c ON c.college_id = s.college_id
        JOIN AcademicPrograms ap ON ap.program_id = s.program_id
        WHERE u.role = 'student' AND u.verification_status IN ('pending_verification', 'needs_correction')
        ORDER BY u.user_id DESC
    ''').fetchall()

    installments = conn.execute('''
        SELECT i.*, s.full_name, s.university_student_id, tf.remaining AS fee_remaining
        FROM Installments i
        JOIN Students s ON s.student_id = i.student_id
        JOIN TuitionFees tf ON tf.fee_id = i.fee_id
        ORDER BY CASE WHEN i.status = 'paid' THEN 1 ELSE 0 END, i.installment_id DESC LIMIT 40
    ''').fetchall()

    audit_logs = conn.execute('''
        SELECT a.*, u.full_name_ar FROM AuditLogs a
        LEFT JOIN Users u ON u.user_id = a.actor_user_id
        ORDER BY a.log_id DESC LIMIT 25
    ''').fetchall() if user['role'] in ('admin', 'manager') else []

    conn.close()
    return render_template(
        'dashboard.html',
        stats=stats,
        finance_totals=finance_totals,
        requests_list=requests_list,
        pending_accounts=pending_accounts,
        installments=installments,
        colleges=colleges,
        programs=programs,
        discounts=discounts,
        notifications=notifications,
        audit_logs=audit_logs,
        demo_filter=demo_filter,
    )


# ==========================================================
# STUDENT ACCOUNT VERIFICATION (REGISTRATION / MANAGER / ADMIN)
# ==========================================================

@app.route('/registration/verify/<int:user_id>', methods=['POST'])
@login_required
@role_required('registration', 'manager', 'admin')
def verify_student_account(user_id: int):
    verify_csrf()
    status = request.form.get('verification_status', 'verified')
    note = (request.form.get('verification_note') or '').strip()
    if status not in ('verified', 'needs_correction', 'rejected'):
        abort(400)
    conn = get_db()
    conn.execute("UPDATE Users SET verification_status = ?, verification_note = ? WHERE user_id = ? AND role = 'student'", (status, note, user_id))
    notify_user(conn, user_id, 'تحديث توثيق حسابك الجامعي', 'Account Verification Updated',
                f'حالة توثيق حسابك أصبحت: {status}. {note}', f'Your account verification status is now {status}. {note}')
    log_audit(conn, session['user']['user_id'], session['user']['role'], 'VERIFY_STUDENT', 'Users', str(user_id), status)
    conn.commit()
    conn.close()
    flash('تم تحديث حالة توثيق حساب الطالب بنجاح', 'success')
    return redirect(url_for('dashboard'))


# ==========================================================
# 5-STEP OFFICIAL STUDENT DISCOUNT APPLICATION & UPLOADS
# ==========================================================

@app.route('/application/new', methods=['GET'])
@login_required
@role_required('student')
def new_application():
    conn = get_db()
    student = get_student_record(conn, session['user']['user_id'])
    fee = conn.execute('SELECT * FROM TuitionFees WHERE student_id = ? ORDER BY fee_id DESC LIMIT 1', (student['student_id'],)).fetchone()
    discounts = conn.execute('SELECT * FROM Discounts WHERE is_active = 1 AND academic_year_id = ?', (student['academic_year_id'],)).fetchall()
    draft_id = request.args.get('request_id', type=int)
    req_row = None
    docs = []
    if draft_id:
        req_row = conn.execute('SELECT * FROM DiscountRequests WHERE request_id = ? AND student_id = ?', (draft_id, student['student_id'])).fetchone()
        if req_row:
            docs = conn.execute('SELECT * FROM RequestDocuments WHERE request_id = ? ORDER BY doc_id DESC', (draft_id,)).fetchall()
    conn.close()
    return render_template('application_form.html', student=student, fee=fee, discounts=discounts, req_row=req_row, docs=docs)


@app.route('/application/save', methods=['POST'])
@login_required
@role_required('student')
def save_or_submit_application():
    verify_csrf()
    user = session['user']
    action_mode = request.form.get('action_mode', 'draft')  # draft | submit
    request_id = request.form.get('request_id', type=int)
    discount_id = int(request.form.get('discount_id') or 1)

    conn = get_db()
    refresh_session_user(conn, user['user_id'])
    user = session['user']
    student = get_student_record(conn, user['user_id'])
    fee = conn.execute('SELECT * FROM TuitionFees WHERE student_id = ? ORDER BY fee_id DESC LIMIT 1', (student['student_id'],)).fetchone()
    disc = conn.execute('SELECT * FROM Discounts WHERE discount_id = ?', (discount_id,)).fetchone()
    if not disc:
        conn.close()
        abort(400)

    base_tuition = fee['total'] if fee else 0
    raw_est = round(base_tuition * (disc['discount_percent'] / 100.0)) if disc['discount_type'] == 'percentage' else int(disc['discount_percent'])
    estimated_iqd = min(raw_est, disc['max_discount_iqd'])

    fields = (
        discount_id,
        student['academic_year_id'],
        (request.form.get('governorate') or 'كربلاء المقدسة').strip(),
        (request.form.get('city') or '').strip(),
        (request.form.get('district_neighborhood') or '').strip(),
        (request.form.get('residence_type') or 'ملك').strip(),
        (request.form.get('guardian_name') or '').strip(),
        (request.form.get('guardian_relation') or 'الأب').strip(),
        (request.form.get('guardian_phone') or '').strip(),
        int(request.form.get('family_size') or 4),
        (request.form.get('family_income_source') or '').strip(),
        (request.form.get('reason_for_application') or '').strip(),
        (request.form.get('previous_discount_history') or 'لا يوجد').strip(),
        (request.form.get('supporting_explanation') or '').strip(),
        1 if request.form.get('q1') == 'on' else 0,
        1 if request.form.get('q2') == 'on' else 0,
        1 if request.form.get('q3') == 'on' else 0,
        1 if request.form.get('declaration_accepted') == 'on' else 0,
        estimated_iqd,
    )

    if request_id:
        existing = conn.execute('SELECT * FROM DiscountRequests WHERE request_id = ? AND student_id = ?', (request_id, student['student_id'])).fetchone()
        if not existing or existing['status'] not in ('draft', 'needs_documents'):
            conn.close()
            abort(403)
        conn.execute('''
            UPDATE DiscountRequests
            SET discount_id=?, academic_year_id=?, governorate=?, city=?, district_neighborhood=?, residence_type=?,
                guardian_name=?, guardian_relation=?, guardian_phone=?, family_size=?, family_income_source=?,
                reason_for_application=?, previous_discount_history=?, supporting_explanation=?,
                eligibility_q1=?, eligibility_q2=?, eligibility_q3=?, declaration_accepted=?, estimated_discount_iqd=?,
                updated_at=datetime('now')
            WHERE request_id=?
        ''', fields + (request_id,))
    else:
        cur = conn.execute('''
            INSERT INTO DiscountRequests
            (student_id, discount_id, status, academic_year_id, governorate, city, district_neighborhood, residence_type,
             guardian_name, guardian_relation, guardian_phone, family_size, family_income_source,
             reason_for_application, previous_discount_history, supporting_explanation,
             eligibility_q1, eligibility_q2, eligibility_q3, declaration_accepted, estimated_discount_iqd)
            VALUES (?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ''', (student['student_id'],) + fields)
        request_id = cur.lastrowid

    # Handle optional uploaded file in the same POST if attached
    up_file = request.files.get('document_file')
    if up_file and up_file.filename:
        ext = os.path.splitext(up_file.filename)[1].lower()
        raw = up_file.read()
        if ext not in ALLOWED_EXTENSIONS or not validate_magic_bytes(raw, ext):
            conn.commit()
            conn.close()
            flash('صيغة الملف غير مدعومة أو تجاوزت 5MB (يُسمح بـ PDF/JPG/PNG فقط)', 'danger')
            return redirect(url_for('new_application', request_id=request_id))
        stored_name = f'{uuid.uuid4().hex}{ext}'
        with open(os.path.join(UPLOAD_DIR, stored_name), 'wb') as f:
            f.write(raw)
        doc_label = (request.form.get('doc_label') or 'مستند داعم للطلب').strip()
        conn.execute('''
            INSERT INTO RequestDocuments (request_id, doc_label, original_filename, stored_filename, mime_type, file_size_bytes, sha256_hash)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        ''', (request_id, doc_label, up_file.filename, stored_name, up_file.mimetype or 'application/octet-stream', len(raw), hashlib.sha256(raw).hexdigest()))

    if action_mode == 'submit':
        if user['verification_status'] != 'verified':
            conn.commit()
            conn.close()
            flash('تم حفظ المسودة! لكن لا يمكن الإرسال الرسمي إلا بعد توثيق حسابك من شعبة التسجيل.', 'warning')
            return redirect(url_for('new_application', request_id=request_id))

        doc_count = conn.execute('SELECT COUNT(*) FROM RequestDocuments WHERE request_id = ?', (request_id,)).fetchone()[0]
        if doc_count == 0:
            conn.commit()
            conn.close()
            flash('يجب إرفاق مستمسك واحد على الأقل بصيغة PDF/JPG/PNG قبل الإرسال النهائي.', 'danger')
            return redirect(url_for('new_application', request_id=request_id))

        if request.form.get('declaration_accepted') != 'on' or not (request.form.get('reason_for_application') or '').strip():
            conn.commit()
            conn.close()
            flash('يرجى كتابة سبب الطلب والموافقة على التعهد القانوني بصحة المعلومات.', 'danger')
            return redirect(url_for('new_application', request_id=request_id))

        dup_active = conn.execute('''
            SELECT request_id FROM DiscountRequests
            WHERE student_id = ? AND academic_year_id = ? AND request_id != ?
              AND status NOT IN ('draft', 'rejected', 'cancelled')
        ''', (student['student_id'], student['academic_year_id'], request_id)).fetchone()
        if dup_active:
            conn.commit()
            conn.close()
            flash('لديك طلب تخفيض فعّال مسبقاً لنفس العام الدراسي.', 'danger')
            return redirect(url_for('new_application', request_id=request_id))

        ref_num = f'UOWA-DF-2026-{request_id:06d}'
        conn.execute('''
            UPDATE DiscountRequests
            SET status = 'submitted', reference_number = COALESCE(reference_number, ?),
                submission_date = COALESCE(submission_date, datetime('now')), updated_at = datetime('now')
            WHERE request_id = ?
        ''', (ref_num, request_id))
        ver_cnt = conn.execute('SELECT COUNT(*) FROM OfficialFormVersions WHERE request_id = ?', (request_id,)).fetchone()[0]
        conn.execute('''
            INSERT INTO OfficialFormVersions (request_id, version_number, official_form_code, reason, created_by)
            VALUES (?, ?, ?, 'الإصدار الرسمي التلقائي عند تقديم الاستمارة', ?)
        ''', (request_id, ver_cnt + 1, f'FORM-{ref_num}-V{ver_cnt + 1}', user['user_id']))
        conn.commit()
        conn.close()
        flash(f'تم إرسال طلبك بنجاح! الرقم المرجعي: {ref_num}', 'success')
        return redirect(url_for('application_detail', request_id=request_id))

    conn.commit()
    conn.close()
    flash('تم حفظ الاستمارة كمسودة بنجاح، يمكنك إكمالها أو إرفاق المستمسكات لاحقاً.', 'success')
    return redirect(url_for('new_application', request_id=request_id))


@app.route('/application/document/delete/<int:doc_id>', methods=['POST'])
@login_required
@role_required('student')
def delete_document(doc_id: int):
    verify_csrf()
    conn = get_db()
    student = get_student_record(conn, session['user']['user_id'])
    doc = conn.execute('''
        SELECT rd.*, dr.student_id, dr.status FROM RequestDocuments rd
        JOIN DiscountRequests dr ON dr.request_id = rd.request_id
        WHERE rd.doc_id = ?
    ''', (doc_id,)).fetchone()
    if not doc or doc['student_id'] != student['student_id'] or doc['status'] not in ('draft', 'needs_documents'):
        conn.close()
        abort(403)
    path = os.path.join(UPLOAD_DIR, os.path.basename(doc['stored_filename']))
    if os.path.exists(path):
        os.remove(path)
    conn.execute('DELETE FROM RequestDocuments WHERE doc_id = ?', (doc_id,))
    conn.commit()
    conn.close()
    flash('تم حذف المستمسك بنجاح', 'success')
    return redirect(url_for('new_application', request_id=doc['request_id']))


@app.route('/application/document/download/<int:doc_id>')
@login_required
def download_document(doc_id: int):
    conn = get_db()
    doc = conn.execute('''
        SELECT rd.*, s.user_id AS owner_uid FROM RequestDocuments rd
        JOIN DiscountRequests dr ON dr.request_id = rd.request_id
        JOIN Students s ON s.student_id = dr.student_id
        WHERE rd.doc_id = ?
    ''', (doc_id,)).fetchone()
    conn.close()
    if not doc:
        abort(404)
    if session['user']['role'] == 'student' and doc['owner_uid'] != session['user']['user_id']:
        abort(403)
    return send_from_directory(UPLOAD_DIR, os.path.basename(doc['stored_filename']), as_attachment=True, download_name=doc['original_filename'])


# ==========================================================
# APPLICATION DETAIL, STAFF REVIEW, OFFICIAL FORM & QR VERIFY
# ==========================================================

@app.route('/applications/<int:request_id>')
@login_required
def application_detail(request_id: int):
    conn = get_db()
    req_row = conn.execute('''
        SELECT dr.*, s.user_id AS owner_uid, s.full_name, s.university_student_id, s.email, s.phone,
               s.academic_stage, s.study_type, s.admission_channel,
               c.name_ar AS college_ar, c.name_en AS college_en,
               ap.program_name_ar, ap.program_name_en,
               d.discount_name, d.discount_name_en, d.discount_percent, d.max_discount_iqd,
               ay.label_ar AS year_ar, ay.label_en AS year_en
        FROM DiscountRequests dr
        JOIN Students s ON s.student_id = dr.student_id
        JOIN Colleges c ON c.college_id = s.college_id
        JOIN AcademicPrograms ap ON ap.program_id = s.program_id
        JOIN Discounts d ON d.discount_id = dr.discount_id
        JOIN AcademicYears ay ON ay.year_id = dr.academic_year_id
        WHERE dr.request_id = ?
    ''', (request_id,)).fetchone()
    if not req_row:
        conn.close()
        abort(404)
    if session['user']['role'] == 'student' and req_row['owner_uid'] != session['user']['user_id']:
        conn.close()
        abort(403)
    docs = conn.execute('SELECT * FROM RequestDocuments WHERE request_id = ? ORDER BY doc_id DESC', (request_id,)).fetchall()
    versions = conn.execute('SELECT * FROM OfficialFormVersions WHERE request_id = ? ORDER BY version_number DESC', (request_id,)).fetchall()
    conn.close()
    return render_template('application_detail.html', req_row=req_row, docs=docs, versions=versions)


@app.route('/applications/<int:request_id>/review', methods=['POST'])
@login_required
@role_required('registration', 'manager', 'admin')
def review_application(request_id: int):
    verify_csrf()
    status = request.form.get('status', 'under_review')
    note = (request.form.get('review_note') or '').strip()
    approved_amt = max(0, int(request.form.get('approved_discount_iqd') or 0))
    if status not in ('under_review', 'verified', 'needs_documents', 'pending_approval', 'approved', 'rejected', 'cancelled'):
        abort(400)

    conn = get_db()
    row = conn.execute('''
        SELECT dr.*, s.user_id AS owner_uid, d.max_discount_iqd
        FROM DiscountRequests dr JOIN Students s ON s.student_id = dr.student_id
        JOIN Discounts d ON d.discount_id = dr.discount_id
        WHERE dr.request_id = ?
    ''', (request_id,)).fetchone()
    if not row or row['status'] in ('draft', 'applied'):
        conn.close()
        flash('لا يمكن تعديل طلب بحالة مسودة أو مطبق مالياً', 'danger')
        return redirect(url_for('application_detail', request_id=request_id))

    if status == 'rejected' and len(note) < 4:
        conn.close()
        flash('يجب كتابة سبب واضح عند رفض الطلب', 'danger')
        return redirect(url_for('application_detail', request_id=request_id))

    final_approved = min(approved_amt, row['max_discount_iqd']) if status == 'approved' else (0 if status in ('rejected', 'cancelled') else row['approved_discount_iqd'])
    conn.execute('''
        UPDATE DiscountRequests
        SET status = ?, review_note = ?,
            rejection_reason = CASE WHEN ? = 'rejected' THEN ? ELSE rejection_reason END,
            approved_discount_iqd = ?, updated_at = datetime('now')
        WHERE request_id = ?
    ''', (status, note, status, note, final_approved, request_id))
    notify_user(conn, row['owner_uid'], 'تحديث حالة طلب التخفيض', 'Application Status Updated',
                f'أصبحت حالة طلبك {row["reference_number"]}: {status}. {note}',
                f'Application {row["reference_number"]} is now {status}. {note}')
    log_audit(conn, session['user']['user_id'], session['user']['role'], 'REVIEW_REQUEST', 'DiscountRequests', str(request_id), f'{status}:{final_approved}')
    conn.commit()
    conn.close()
    flash('تم حفظ قرار المراجعة بنجاح', 'success')
    return redirect(url_for('application_detail', request_id=request_id))


@app.route('/applications/<int:request_id>/official-form')
@login_required
def official_form(request_id: int):
    conn = get_db()
    req_row = conn.execute('''
        SELECT dr.*, s.user_id AS owner_uid, s.full_name, s.university_student_id, s.national_id,
               s.email, s.phone, s.academic_stage, s.study_type, s.admission_channel,
               c.name_ar AS college_ar, c.name_en AS college_en,
               ap.program_name_ar, ap.program_name_en,
               d.discount_name, d.discount_name_en, d.discount_percent, d.policy_reference,
               ay.label_ar AS year_ar, ay.label_en AS year_en, tf.total AS base_tuition
        FROM DiscountRequests dr
        JOIN Students s ON s.student_id = dr.student_id
        JOIN Colleges c ON c.college_id = s.college_id
        JOIN AcademicPrograms ap ON ap.program_id = s.program_id
        JOIN Discounts d ON d.discount_id = dr.discount_id
        JOIN AcademicYears ay ON ay.year_id = dr.academic_year_id
        LEFT JOIN TuitionFees tf ON tf.student_id = s.student_id
        WHERE dr.request_id = ?
    ''', (request_id,)).fetchone()
    if not req_row:
        conn.close()
        abort(404)
    if session['user']['role'] == 'student' and req_row['owner_uid'] != session['user']['user_id']:
        conn.close()
        abort(403)
    docs = conn.execute('SELECT * FROM RequestDocuments WHERE request_id = ?', (request_id,)).fetchall()
    versions = conn.execute('SELECT * FROM OfficialFormVersions WHERE request_id = ? ORDER BY version_number DESC', (request_id,)).fetchall()
    conn.close()
    return render_template('official_form.html', req_row=req_row, docs=docs, versions=versions)


@app.route('/applications/<int:request_id>/official-form/version', methods=['POST'])
@login_required
@role_required('registration', 'manager', 'admin')
def create_official_version(request_id: int):
    verify_csrf()
    reason = (request.form.get('reason') or 'إصدار محدث للاستمارة الرسمية').strip()
    conn = get_db()
    req_row = conn.execute('SELECT reference_number FROM DiscountRequests WHERE request_id = ?', (request_id,)).fetchone()
    if not req_row:
        conn.close()
        abort(404)
    ver_num = conn.execute('SELECT COALESCE(MAX(version_number), 0) + 1 FROM OfficialFormVersions WHERE request_id = ?', (request_id,)).fetchone()[0]
    code = f'FORM-{req_row["reference_number"] or request_id}-V{ver_num}'
    conn.execute('''
        INSERT INTO OfficialFormVersions (request_id, version_number, official_form_code, reason, created_by)
        VALUES (?, ?, ?, ?, ?)
    ''', (request_id, ver_num, code, reason, session['user']['user_id']))
    log_audit(conn, session['user']['user_id'], session['user']['role'], 'NEW_FORM_VERSION', 'OfficialFormVersions', str(request_id), code)
    conn.commit()
    conn.close()
    flash(f'تم إصدار النسخة الرسمية رقم V{ver_num}', 'success')
    return redirect(url_for('official_form', request_id=request_id))


@app.route('/verify/<ref_number>')
def verify_public_qr(ref_number: str):
    """Public non-sensitive status verification (NO PII displayed)."""
    conn = get_db()
    row = conn.execute('''
        SELECT dr.reference_number, dr.status, dr.submission_date, dr.is_demo, ay.code AS year_code
        FROM DiscountRequests dr
        JOIN AcademicYears ay ON ay.year_id = dr.academic_year_id
        WHERE dr.reference_number = ?
    ''', (ref_number.strip(),)).fetchone()
    conn.close()
    return render_template('verify.html', record=row, ref_number=ref_number)


# ==========================================================
# FINANCE: STRICT APPROVED-VS-APPLIED + INSTALLMENTS & PAYMENTS
# ==========================================================

@app.route('/finance/apply-discount/<int:request_id>', methods=['POST'])
@login_required
@role_required('finance', 'manager', 'admin')
def finance_apply_discount(request_id: int):
    verify_csrf()
    conn = get_db()
    row = conn.execute('''
        SELECT dr.*, s.user_id AS owner_uid FROM DiscountRequests dr
        JOIN Students s ON s.student_id = dr.student_id
        WHERE dr.request_id = ?
    ''', (request_id,)).fetchone()
    if not row or row['status'] != 'approved' or row['discount_applied_to_ledger'] == 1:
        conn.close()
        flash('الطلب غير مؤهل للتطبيق المالي أو تم تطبيقه مسبقاً (يُمنع احتساب التخفيض مرتين).', 'danger')
        return redirect(url_for('dashboard'))

    fee = conn.execute('SELECT * FROM TuitionFees WHERE student_id = ? ORDER BY fee_id DESC LIMIT 1', (row['student_id'],)).fetchone()
    if not fee:
        conn.close()
        abort(400)

    new_discount = fee['discount'] + row['approved_discount_iqd']
    new_remaining = max(0, fee['total'] - new_discount - fee['paid_amount'])
    conn.execute('''
        UPDATE TuitionFees SET discount = ?, remaining = ?, updated_at = datetime('now') WHERE fee_id = ?
    ''', (new_discount, new_remaining, fee['fee_id']))
    conn.execute('''
        UPDATE DiscountRequests SET status = 'applied', discount_applied_to_ledger = 1, updated_at = datetime('now') WHERE request_id = ?
    ''', (request_id,))

    # Rebalance unpaid installments cleanly
    unpaid = conn.execute("SELECT * FROM Installments WHERE fee_id = ? AND status != 'paid' ORDER BY installment_number DESC", (fee['fee_id'],)).fetchall()
    disc_left = row['approved_discount_iqd']
    for inst in unpaid:
        if disc_left <= 0:
            break
        reducible = max(0, inst['amount_iqd'] - inst['paid_iqd'])
        cut = min(reducible, disc_left)
        new_amt = inst['amount_iqd'] - cut
        new_st = 'paid' if inst['paid_iqd'] >= new_amt and new_amt >= 0 else inst['status']
        conn.execute('UPDATE Installments SET amount_iqd = ?, status = ? WHERE installment_id = ?', (new_amt, new_st, inst['installment_id']))
        disc_left -= cut

    notify_user(conn, row['owner_uid'], 'تم تطبيق التخفيض على رصيدك المالي', 'Discount Applied to Tuition Ledger',
                f'تم احتساب التخفيض المعتمد ({row["approved_discount_iqd"]:,} د.ع) وتحديث جدول الأقساط.',
                f'Approved discount ({row["approved_discount_iqd"]:,} IQD) applied to your tuition ledger.')
    log_audit(conn, session['user']['user_id'], session['user']['role'], 'APPLY_DISCOUNT', 'TuitionFees', str(fee['fee_id']), str(row['approved_discount_iqd']))
    conn.commit()
    conn.close()
    flash('تم تطبيق التخفيض على السجل المالي للطالب وإعادة احتساب الأقساط بنجاح', 'success')
    return redirect(url_for('dashboard'))


@app.route('/finance/installment/<int:installment_id>/pay', methods=['POST'])
@login_required
@role_required('finance', 'manager', 'admin')
def pay_installment(installment_id: int):
    verify_csrf()
    amount = int(request.form.get('amount') or 0)
    notes = (request.form.get('notes') or 'تسديد قسط دراسي').strip()
    if amount <= 0:
        flash('يجب أن يكون مبلغ الدفعة موجباً', 'danger')
        return redirect(url_for('dashboard'))

    conn = get_db()
    inst = conn.execute('SELECT * FROM Installments WHERE installment_id = ?', (installment_id,)).fetchone()
    if not inst:
        conn.close()
        abort(404)
    fee = conn.execute('SELECT * FROM TuitionFees WHERE fee_id = ?', (inst['fee_id'],)).fetchone()
    inst_rem = max(0, inst['amount_iqd'] - inst['paid_iqd'])
    if amount > inst_rem or amount > fee['remaining']:
        conn.close()
        flash('مبلغ الدفعة يتجاوز المتبقي المستحق (يُمنع الرصيد السالب).', 'danger')
        return redirect(url_for('dashboard'))

    new_inst_paid = inst['paid_iqd'] + amount
    next_inst_status = 'paid' if new_inst_paid >= inst['amount_iqd'] else 'partial'
    conn.execute('UPDATE Installments SET paid_iqd = ?, status = ? WHERE installment_id = ?', (new_inst_paid, next_inst_status, installment_id))

    new_fee_paid = fee['paid_amount'] + amount
    new_fee_rem = max(0, fee['total'] - fee['discount'] - new_fee_paid)
    conn.execute('UPDATE TuitionFees SET paid_amount = ?, remaining = ?, updated_at = datetime("now") WHERE fee_id = ?', (new_fee_paid, new_fee_rem, fee['fee_id']))

    rcpt = f'RCPT-{datetime.now().strftime("%Y")}-{secrets.randbelow(90000) + 10000}'
    conn.execute('''
        INSERT INTO Payments (fee_id, installment_id, amount, notes, receipt_number, recorded_by)
        VALUES (?, ?, ?, ?, ?, ?)
    ''', (fee['fee_id'], installment_id, amount, notes, rcpt, session['user']['user_id']))
    log_audit(conn, session['user']['user_id'], session['user']['role'], 'INSTALLMENT_PAYMENT', 'Payments', rcpt, str(amount))
    conn.commit()
    conn.close()
    flash(f'تم تسجيل الدفعة بموجب وصل القبض {rcpt}', 'success')
    return redirect(url_for('dashboard'))


# ==========================================================
# POLICIES, COLLEGES/PROGRAMS & EXCEL (.xlsx) IMPORT / EXPORT
# ==========================================================

@app.route('/policies')
@login_required
def policies_directory():
    conn = get_db()
    years = conn.execute('SELECT * FROM AcademicYears WHERE is_active = 1 ORDER BY code DESC').fetchall()
    selected_year = request.args.get('year_id', type=int) or (years[0]['year_id'] if years else 1)
    discounts = conn.execute('SELECT * FROM Discounts WHERE is_active = 1 AND academic_year_id = ?', (selected_year,)).fetchall()
    colleges = conn.execute('SELECT * FROM Colleges WHERE is_active = 1 ORDER BY college_id').fetchall()
    programs = conn.execute('''
        SELECT ap.*, c.name_ar AS college_ar, c.name_en AS college_en
        FROM AcademicPrograms ap JOIN Colleges c ON c.college_id = ap.college_id
        WHERE ap.is_active = 1 ORDER BY ap.college_id, ap.program_id
    ''').fetchall()
    conn.close()
    return render_template('policies.html', years=years, selected_year=selected_year, discounts=discounts, colleges=colleges, programs=programs)


@app.route('/admin/program/add', methods=['POST'])
@login_required
@role_required('admin')
def add_program():
    verify_csrf()
    college_id = int(request.form.get('college_id') or 1)
    pcode = (request.form.get('program_code') or '').strip().upper()
    par = (request.form.get('program_name_ar') or '').strip()
    pen = (request.form.get('program_name_en') or '').strip() or par
    avail = request.form.get('study_type_availability', 'morning')
    mfee = max(0, int(request.form.get('tuition_morning_iqd') or 0))
    efee = max(0, int(request.form.get('tuition_evening_iqd') or 0))
    if not pcode or not par:
        flash('رمز البرنامج واسمه مطلوبان', 'danger')
        return redirect(url_for('dashboard'))
    conn = get_db()
    try:
        conn.execute('''
            INSERT INTO AcademicPrograms (college_id, program_code, program_name_ar, program_name_en, study_type_availability, tuition_morning_iqd, tuition_evening_iqd, data_classification)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'UNVERIFIED DATA')
        ''', (college_id, pcode, par, pen, avail, mfee, efee))
        conn.commit()
        flash('تمت إضافة البرنامج الأكاديمي بنجاح', 'success')
    except Exception as exc:
        flash(f'تعذر الإضافة: {exc}', 'danger')
    finally:
        conn.close()
    return redirect(url_for('dashboard'))


@app.route('/export/applications.xlsx')
@login_required
@role_required('registration', 'finance', 'manager', 'admin')
def export_excel():
    conn = get_db()
    rows = conn.execute('''
        SELECT dr.reference_number, s.full_name, s.university_student_id, c.name_ar AS college_ar,
               ap.program_name_ar, d.discount_name, s.study_type, dr.status,
               dr.approved_discount_iqd, tf.total, tf.discount, tf.paid_amount, tf.remaining, dr.submission_date, dr.is_demo
        FROM DiscountRequests dr
        JOIN Students s ON s.student_id = dr.student_id
        JOIN Colleges c ON c.college_id = s.college_id
        JOIN AcademicPrograms ap ON ap.program_id = s.program_id
        JOIN Discounts d ON d.discount_id = dr.discount_id
        LEFT JOIN TuitionFees tf ON tf.student_id = s.student_id
        WHERE dr.status != 'draft'
        ORDER BY dr.request_id DESC
    ''').fetchall()
    conn.close()

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = 'UniFees Applications'
    ws.views.sheetView[0].rightToLeft = True

    headers = [
        'الرقم المرجعي', 'اسم الطالب', 'الرقم الجامعي', 'الكلية', 'البرنامج',
        'فئة التخفيض', 'الدراسة', 'الحالة', 'التخفيض المعتمد', 'القسط الكلي',
        'المدفوع', 'المتبقي', 'تاريخ التقديم', 'تصنيف البيانات'
    ]
    ws.append(headers)
    fill = PatternFill(start_color='0F2744', end_color='0F2744', fill_type='solid')
    font = Font(color='FFFFFF', bold=True)
    for col_i in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_i)
        cell.fill = fill
        cell.font = font
        cell.alignment = Alignment(horizontal='center')

    for r in rows:
        ws.append([
            r['reference_number'] or '-', r['full_name'], r['university_student_id'],
            r['college_ar'], r['program_name_ar'], r['discount_name'],
            'صباحي' if r['study_type'] == 'morning' else 'مسائي', r['status'],
            int(r['approved_discount_iqd'] or 0), int(r['total'] or 0),
            int(r['paid_amount'] or 0), int(r['remaining'] or 0),
            r['submission_date'] or '-', 'DEMO DATA' if r['is_demo'] else 'LIVE DATA',
        ])
    for col in ws.columns:
        ws.column_dimensions[col[0].column_letter].width = 20

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return send_file(buf, as_attachment=True, download_name=f'UniFees-Report-{datetime.now().strftime("%Y%m%d")}.xlsx',
                     mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')


@app.route('/admin/import/template.xlsx')
@login_required
@role_required('admin')
def download_excel_template():
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = 'Students_Import_Template'
    ws.views.sheetView[0].rightToLeft = True
    ws.append(['full_name', 'university_student_id', 'email', 'phone', 'program_code', 'study_type', 'academic_stage'])
    ws.append(['طالب استيراد تجريبي', 'UOWA-IMP-9001', 'imp9001@uowa.edu.iq', '07701112233', 'CSIT-01', 'morning', 2])
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return send_file(buf, as_attachment=True, download_name='UniFees-Import-Template.xlsx',
                     mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')


@app.route('/admin/import/upload', methods=['POST'])
@login_required
@role_required('admin')
def import_excel_students():
    verify_csrf()
    f = request.files.get('excel_file')
    if not f or not f.filename.lower().endswith('.xlsx'):
        flash('يرجى رفع ملف بصيغة .xlsx فقط', 'danger')
        return redirect(url_for('dashboard'))

    wb = openpyxl.load_workbook(io.BytesIO(f.read()), data_only=True)
    ws = wb.active
    conn = get_db()
    imported = 0
    skipped = 0
    default_pw = generate_password_hash('Warith@2026')
    for row_idx, row in enumerate(ws.iter_rows(min_row=2, values_only=True), start=2):
        if not row or not row[0] or not row[1]:
            continue
        full_name = str(row[0]).strip()
        sid = str(row[1]).strip()
        email = str(row[2] or f'{sid}@uowa.edu.iq').strip().lower()
        phone = str(row[3] or '').strip()
        pcode = str(row[4] or '').strip().upper()
        stype = 'evening' if str(row[5] or '').strip().lower() == 'evening' else 'morning'
        stage = max(1, min(6, int(row[6] or 1)))

        prog = conn.execute('SELECT * FROM AcademicPrograms WHERE program_code = ?', (pcode,)).fetchone()
        dup = conn.execute('SELECT student_id FROM Students WHERE university_student_id = ?', (sid,)).fetchone()
        if not prog or dup:
            skipped += 1
            continue
        cur = conn.execute('''
            INSERT INTO Users (username, password_hash, role, full_name_ar, full_name_en, email, phone, verification_status, is_demo)
            VALUES (?, ?, 'student', ?, ?, ?, ?, 'verified', 0)
        ''', (sid, default_pw, full_name, full_name, email, phone))
        uid = cur.lastrowid
        cur.execute('''
            INSERT INTO Students (user_id, full_name, email, phone, university_student_id, college_id, program_id, academic_stage, study_type, academic_year_id, is_demo, data_classification)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 2, 0, 'UNVERIFIED DATA')
        ''', (uid, full_name, email, phone, sid, prog['college_id'], prog['program_id'], stage, stype))
        stu_id = cur.lastrowid
        fee_val = prog['tuition_evening_iqd'] if stype == 'evening' else prog['tuition_morning_iqd']
        conn.execute('INSERT INTO TuitionFees (student_id, academic_year, total, discount, paid_amount, remaining) VALUES (?, "2025-2026", ?, 0, 0, ?)', (stu_id, fee_val, fee_val))
        imported += 1
    log_audit(conn, session['user']['user_id'], 'admin', 'EXCEL_IMPORT', 'Students', str(imported), f'imported={imported}, skipped={skipped}')
    conn.commit()
    conn.close()
    flash(f'تم استيراد {imported} طالب(اً) بنجاح من ملف Excel (وتجاهل {skipped} صف مكرر أو غير صالح).', 'success')
    return redirect(url_for('dashboard'))


@app.route('/admin/backup.db')
@login_required
@role_required('admin')
def download_db_backup():
    tmp_path = os.path.join(BASE_DIR, f'backup-{datetime.now().strftime("%Y%m%d-%H%M%S")}.db')
    shutil.copy2(DB_PATH, tmp_path)
    return send_file(tmp_path, as_attachment=True, download_name='unifees_flask_backup.db')


# ==========================================================
# HUMAN SUPPORT INBOX (WITH PRIVATE INTERNAL NOTES) & CHATBOT
# ==========================================================

@app.route('/support', methods=['GET', 'POST'])
@login_required
def support_inbox():
    user = session['user']
    conn = get_db()
    if request.method == 'POST':
        verify_csrf()
        if user['role'] != 'student':
            abort(403)
        student = get_student_record(conn, user['user_id'])
        subject = (request.form.get('subject') or '').strip()
        desc = (request.form.get('description') or '').strip()
        dept = request.form.get('department_code', 'registration')
        ref = (request.form.get('related_ref') or '').strip()
        if not subject or not desc:
            flash('يرجى إدخال عنوان التذكرة وتفاصيل الاستفسار', 'danger')
        else:
            tnum = f'TKT-2026-{secrets.randbelow(9000) + 1000}'
            cur = conn.execute('''
                INSERT INTO SupportTickets (ticket_number, student_id, department_code, related_ref, subject, description, status)
                VALUES (?, ?, ?, ?, ?, ?, 'waiting')
            ''', (tnum, student['student_id'], dept, ref, subject, desc))
            tid = cur.lastrowid
            conn.execute('''
                INSERT INTO SupportMessages (ticket_id, sender_user_id, sender_role, message_text, is_internal_note)
                VALUES (?, ?, 'student', ?, 0)
            ''', (tid, user['user_id'], desc))
            conn.commit()
            flash(f'تم فتح تذكرة الدعم بنجاح ({tnum})', 'success')

    if user['role'] == 'student':
        student = get_student_record(conn, user['user_id'])
        tickets = conn.execute('SELECT * FROM SupportTickets WHERE student_id = ? ORDER BY updated_at DESC', (student['student_id'],)).fetchall()
    else:
        tickets = conn.execute('''
            SELECT st.*, s.full_name, s.university_student_id FROM SupportTickets st
            JOIN Students s ON s.student_id = st.student_id ORDER BY st.updated_at DESC
        ''').fetchall()

    active_id = request.args.get('ticket_id', type=int) or (tickets[0]['ticket_id'] if tickets else None)
    active_ticket = None
    messages = []
    if active_id:
        active_ticket = conn.execute('''
            SELECT st.*, s.full_name, s.user_id AS owner_uid, s.university_student_id
            FROM SupportTickets st JOIN Students s ON s.student_id = st.student_id
            WHERE st.ticket_id = ?
        ''', (active_id,)).fetchone()
        if active_ticket and (user['role'] != 'student' or active_ticket['owner_uid'] == user['user_id']):
            if user['role'] == 'student':
                messages = conn.execute('''
                    SELECT sm.*, u.full_name_ar FROM SupportMessages sm JOIN Users u ON u.user_id = sm.sender_user_id
                    WHERE sm.ticket_id = ? AND sm.is_internal_note = 0 ORDER BY sm.message_id ASC
                ''', (active_id,)).fetchall()
            else:
                messages = conn.execute('''
                    SELECT sm.*, u.full_name_ar FROM SupportMessages sm JOIN Users u ON u.user_id = sm.sender_user_id
                    WHERE sm.ticket_id = ? ORDER BY sm.message_id ASC
                ''', (active_id,)).fetchall()
        else:
            active_ticket = None
    conn.close()
    return render_template('support.html', tickets=tickets, active_ticket=active_ticket, messages=messages)


@app.route('/support/<int:ticket_id>/reply', methods=['POST'])
@login_required
def reply_ticket(ticket_id: int):
    verify_csrf()
    user = session['user']
    msg = (request.form.get('message_text') or '').strip()
    is_internal = 1 if (user['role'] != 'student' and request.form.get('is_internal_note') == 'on') else 0
    next_status = request.form.get('status')
    if not msg:
        return redirect(url_for('support_inbox', ticket_id=ticket_id))

    conn = get_db()
    t = conn.execute('SELECT st.*, s.user_id AS owner_uid FROM SupportTickets st JOIN Students s ON s.student_id = st.student_id WHERE st.ticket_id = ?', (ticket_id,)).fetchone()
    if not t or (user['role'] == 'student' and t['owner_uid'] != user['user_id']):
        conn.close()
        abort(403)
    conn.execute('''
        INSERT INTO SupportMessages (ticket_id, sender_user_id, sender_role, message_text, is_internal_note)
        VALUES (?, ?, ?, ?, ?)
    ''', (ticket_id, user['user_id'], user['role'], msg, is_internal))
    if user['role'] != 'student' and next_status in ('in_progress', 'resolved'):
        conn.execute('UPDATE SupportTickets SET status = ?, assigned_to = ?, updated_at = datetime("now") WHERE ticket_id = ?', (next_status, user['user_id'], ticket_id))
    else:
        conn.execute('UPDATE SupportTickets SET updated_at = datetime("now") WHERE ticket_id = ?', (ticket_id,))
    conn.commit()
    conn.close()
    return redirect(url_for('support_inbox', ticket_id=ticket_id))


@app.route('/chatbot/ask', methods=['POST'])
@login_required
def chatbot_ask():
    verify_csrf()
    q = (request.form.get('question') or '').strip()
    conn = get_db()
    rows = conn.execute('''
        SELECT title_ar, content_ar, policy_reference FROM KnowledgeBase
        WHERE is_active = 1 AND (title_ar LIKE ? OR content_ar LIKE ? OR keywords LIKE ?) LIMIT 3
    ''', (f'%{q}%', f'%{q}%', f'%{q}%')).fetchall()
    conn.close()
    if rows:
        answer = ' | '.join([f'{r["title_ar"]}: {r["content_ar"]}' for r in rows])
    else:
        answer = 'مرحباً بك في مساعد UniFees لجامعة وارث الأنبياء (عليه السلام). يمكنك الاستفسار عن فئات التخفيض، المستمسكات المطلوبة، أو الأقساط، أو فتح تذكرة دعم للتحدث مع موظف مختص.'
    session['chatbot_question'] = q
    session['chatbot_reply'] = answer
    return redirect(request.referrer or url_for('dashboard'))


if __name__ == '__main__':
    port = int(os.environ.get('PORT', '5000'))
    app.run(host='0.0.0.0', port=port, debug=False)
