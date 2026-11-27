import Database from 'better-sqlite3';
import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import QRCode from 'qrcode';
import { createServer as createViteServer } from 'vite';
import {
  createNotification,
  createRateLimiter,
  createSessionToken,
  logActivity,
  requireAuth,
  requireRole,
  verifySessionToken,
  type AuthUser,
} from './server/auth.ts';
import { askUniFeesAssistant } from './server/chatbot.ts';
import { db, hashPassword, initDatabase, UPLOAD_DIR, verifyPassword } from './server/db.ts';
import { evaluateApplicationEligibility } from './server/eligibility.ts';
import {
  exportApplicationsExcel,
  generateImportTemplateExcel,
  parseAndValidateExcelImport,
} from './server/excel.ts';
import { streamApplicationPdfReceipt } from './server/pdf.ts';

dotenv.config();
initDatabase();

const app = express();
const PORT = 3000;

app.set('trust proxy', 1);
app.use(express.json({ limit: '4mb' }));

// Rate limiters
const loginLimiter = createRateLimiter('login', 25, 10 * 60 * 1000);
const registerLimiter = createRateLimiter('register', 15, 10 * 60 * 1000);
const chatbotLimiter = createRateLimiter('chatbot', 40, 5 * 60 * 1000);
const uploadLimiter = createRateLimiter('upload', 30, 5 * 60 * 1000);

// Multer in-memory upload for strict validation before saving outside static dirs
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

const excelOrDbUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png']);
const ALLOWED_MIMES = new Set(['application/pdf', 'image/jpeg', 'image/png']);

function validateFileBuffer(buf: Buffer, originalName: string, mimeType: string): { ok: boolean; ext: string; error?: string } {
  const ext = path.extname(originalName).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext) || !ALLOWED_MIMES.has(mimeType)) {
    return { ok: false, ext, error: 'Unsupported file type. Only PDF, JPG, JPEG, and PNG are allowed.' };
  }
  if (buf.length < 4 || buf.length > 5 * 1024 * 1024) {
    return { ok: false, ext, error: 'File size must be between 4 bytes and 5 MB.' };
  }
  // Magic byte verification
  const isPdf = buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46; // %PDF
  const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;

  if ((ext === '.pdf' && !isPdf) || ((ext === '.jpg' || ext === '.jpeg') && !isJpg) || (ext === '.png' && !isPng)) {
    return { ok: false, ext, error: 'File content signature does not match its declared extension.' };
  }
  return { ok: true, ext };
}

function saveValidatedFile(buf: Buffer, ext: string): { storedFilename: string; sha256: string } {
  const storedFilename = `${crypto.randomUUID()}${ext}`;
  const targetPath = path.resolve(UPLOAD_DIR, storedFilename);
  if (!targetPath.startsWith(UPLOAD_DIR + path.sep)) {
    throw new Error('Invalid upload storage path');
  }
  fs.writeFileSync(targetPath, buf);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  return { storedFilename, sha256 };
}

function resolveSafeUploadPath(storedFilename: string): string | null {
  const safeBase = path.basename(storedFilename);
  const resolved = path.resolve(UPLOAD_DIR, safeBase);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep)) return null;
  if (!fs.existsSync(resolved)) return null;
  return resolved;
}

function parseOptionalAuthUser(req: express.Request): AuthUser | undefined {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return undefined;
  const payload = verifySessionToken(authHeader.slice(7).trim());
  if (!payload) return undefined;
  const user = db.prepare(`
    SELECT id, username, email, role, department_code, full_name_ar, full_name_en, phone, is_active,
           COALESCE(verification_status, 'verified') as verification_status,
           COALESCE(verification_note, '') as verification_note
    FROM users WHERE id = ?
  `).get(payload.uid) as (AuthUser & { is_active: number }) | undefined;
  if (!user || !user.is_active) return undefined;
  return user;
}

// ==========================================
// 1. AUTHENTICATION, REGISTRATION & PORTAL METADATA
// ==========================================

app.post('/api/auth/login', loginLimiter, (req, res) => {
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');

  if (!username || !password) {
    res.status(400).json({ error: 'Username and password are required' });
    return;
  }

  const user = db.prepare(`
    SELECT id, username, email, password_hash, role, department_code, full_name_ar, full_name_en, phone, is_active,
           COALESCE(verification_status, 'verified') as verification_status,
           COALESCE(verification_note, '') as verification_note
    FROM users WHERE username = ? OR email = ?
  `).get(username, username) as (AuthUser & { password_hash: string; is_active: number }) | undefined;

  if (!user || !user.is_active || !verifyPassword(password, user.password_hash)) {
    res.status(401).json({ error: 'Invalid credentials' });
    return;
  }

  const authUser: AuthUser = {
    id: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    department_code: user.department_code,
    full_name_ar: user.full_name_ar,
    full_name_en: user.full_name_en,
    phone: user.phone,
    verification_status: user.verification_status,
    verification_note: user.verification_note,
  };

  const { token, csrfToken } = createSessionToken(authUser);
  const studentProfile = user.role === 'student'
    ? db.prepare(`
        SELECT sp.*, c.name_ar as college_ar, c.name_en as college_en, d.name_ar as department_ar, d.name_en as department_en,
               ap.program_name_ar, ap.program_name_en, ap.program_code
        FROM student_profiles sp
        JOIN colleges c ON c.id = sp.college_id
        JOIN departments d ON d.id = sp.department_id
        LEFT JOIN academic_programs ap ON ap.id = sp.program_id
        WHERE sp.user_id = ?
      `).get(user.id)
    : null;

  logActivity(user.id, user.role, 'LOGIN', 'users', user.id, {}, req.ip || '');

  res.json({ token, csrfToken, user: authUser, studentProfile });
});

app.post('/api/auth/register', registerLimiter, (req, res) => {
  const b = req.body || {};
  const fullNameAr = String(b.full_name_ar || '').trim();
  const fullNameEn = String(b.full_name_en || fullNameAr).trim();
  const universityStudentId = String(b.university_student_id || '').trim().toUpperCase();
  const phone = String(b.phone || '').trim();
  const emailRaw = String(b.email || '').trim().toLowerCase();
  const password = String(b.password || '');
  const collegeId = Number(b.college_id || 0);
  const programId = Number(b.program_id || 0);
  const studyType = b.study_type === 'evening' ? 'evening' : 'morning';
  const academicStage = Number(b.academic_stage || 1);
  const academicYearId = Number(b.academic_year_id || 0);
  const nationalId = String(b.national_id || '').trim();
  const policyAccepted = b.policy_accepted === true;

  if (!fullNameAr || !universityStudentId || !phone || !password || !collegeId || !programId || !academicYearId) {
    res.status(400).json({ error: 'All required student registration fields must be provided' });
    return;
  }
  if (!policyAccepted) {
    res.status(400).json({ error: 'You must accept the portal privacy and accuracy policy' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters long' });
    return;
  }
  if (!Number.isInteger(academicStage) || academicStage < 1 || academicStage > 6) {
    res.status(400).json({ error: 'Academic stage must be between 1 and 6' });
    return;
  }

  // Prevent duplicate University Student ID
  const dupStudentId = db.prepare(`
    SELECT user_id FROM student_profiles WHERE UPPER(university_student_id) = ?
  `).get(universityStudentId) as { user_id: number } | undefined;
  if (dupStudentId) {
    res.status(409).json({ error: 'University Student ID is already registered in the portal' });
    return;
  }

  const username = universityStudentId.toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const email = emailRaw || `${username}@student.uowa.local`;

  const dupUser = db.prepare(`SELECT id FROM users WHERE username = ? OR email = ?`).get(username, email) as { id: number } | undefined;
  if (dupUser) {
    res.status(409).json({ error: 'Username or email is already registered' });
    return;
  }

  const prog = db.prepare(`
    SELECT ap.*, c.annual_tuition_morning_iqd, c.annual_tuition_evening_iqd
    FROM academic_programs ap
    JOIN colleges c ON c.id = ap.college_id
    WHERE ap.id = ? AND ap.college_id = ? AND ap.is_active = 1
  `).get(programId, collegeId) as Record<string, any> | undefined;

  if (!prog) {
    res.status(400).json({ error: 'Selected academic program does not match the selected college or is inactive' });
    return;
  }

  if (prog.study_type_availability !== 'both' && prog.study_type_availability !== studyType) {
    res.status(400).json({
      error: `Selected study type (${studyType}) is not offered for ${prog.program_name_en}`,
    });
    return;
  }

  const yearExists = db.prepare(`SELECT id FROM academic_years WHERE id = ? AND is_active = 1`).get(academicYearId) as { id: number } | undefined;
  if (!yearExists) {
    res.status(400).json({ error: 'Selected academic year is invalid or inactive' });
    return;
  }

  const baseTuitionIqd = studyType === 'evening'
    ? Number(prog.tuition_evening_iqd || prog.annual_tuition_evening_iqd || 0)
    : Number(prog.tuition_morning_iqd || prog.annual_tuition_morning_iqd || 0);

  const tx = db.transaction(() => {
    const passHash = hashPassword(password);
    // Strict RBAC: self-registration ALWAYS forces role='student' and verification_status='pending_verification'
    const uRes = db.prepare(`
      INSERT INTO users (
        username, email, password_hash, role, department_code,
        full_name_ar, full_name_en, phone, is_active, verification_status, verification_note, is_demo
      ) VALUES (?, ?, ?, 'student', NULL, ?, ?, ?, 1, 'pending_verification', '', 0)
    `).run(username, email, passHash, fullNameAr, fullNameEn, phone);
    const userId = uRes.lastInsertRowid as number;

    db.prepare(`
      INSERT INTO student_profiles (
        user_id, university_student_id, national_id, college_id, department_id, program_id,
        academic_stage, study_type, admission_channel, academic_year_id,
        base_tuition_iqd, approved_discount_iqd, paid_amount_iqd, is_demo, data_classification
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'التسجيل الإلكتروني المباشر', ?, ?, 0, 0, 0, 'LIVE DATA')
    `).run(userId, universityStudentId, nationalId, collegeId, prog.department_id, programId, academicStage, studyType, academicYearId, baseTuitionIqd);

    // Create 3 scheduled installments
    const q1 = Math.round(baseTuitionIqd * 0.4);
    const q2 = Math.round(baseTuitionIqd * 0.3);
    const q3 = Math.max(0, baseTuitionIqd - q1 - q2);
    const instData = [
      { n: 1, ar: 'القسط الأول', en: 'Installment 1', amt: q1, due: '2026-10-15' },
      { n: 2, ar: 'القسط الثاني', en: 'Installment 2', amt: q2, due: '2027-01-15' },
      { n: 3, ar: 'القسط الثالث', en: 'Installment 3', amt: q3, due: '2027-04-15' },
    ];
    for (const ins of instData) {
      db.prepare(`
        INSERT INTO installments (student_user_id, academic_year_id, installment_number, title_ar, title_en, amount_iqd, paid_iqd, due_date, status, is_demo)
        VALUES (?, ?, ?, ?, ?, ?, 0, ?, 'pending', 0)
      `).run(userId, academicYearId, ins.n, ins.ar, ins.en, ins.amt, ins.due);
    }

    // Notify Registration and Manager officers
    const staff = db.prepare(`SELECT id FROM users WHERE role IN ('registration', 'manager') AND is_active = 1`).all() as Array<{ id: number }>;
    for (const s of staff) {
      createNotification({
        userId: s.id,
        type: 'student_registration_pending',
        titleAr: 'حساب طالب جديد بانتظار التحقق',
        titleEn: 'New Student Account Pending Verification',
        bodyAr: `سجل الطالب ${fullNameAr} (${universityStudentId}) حساباً جديداً وبانتظار مطابقة بيانات القبول.`,
        bodyEn: `Student ${fullNameEn} (${universityStudentId}) registered and awaits Verification.`,
        relatedEntityType: 'user',
        relatedEntityId: userId,
      });
    }

    createNotification({
      userId,
      type: 'registration_submitted',
      titleAr: 'تم إنشاء حسابك — قيد التحقق من التسجيل',
      titleEn: 'Account Created — Pending Registration Verification',
      bodyAr: 'تم إنشاء حسابك بنجاح. يمكنك استعراض حسابك وحفظ مسودة، وسيتولى قسم التسجيل تأكيد القيد قريباً.',
      bodyEn: 'Your account was created. Registration will verify your enrollment record shortly.',
      relatedEntityType: 'user',
      relatedEntityId: userId,
    });

    logActivity(userId, 'student', 'SELF_REGISTER', 'users', userId, { universityStudentId, programId }, req.ip || '');

    return userId;
  });

  try {
    const newUserId = tx();
    const authUser: AuthUser = {
      id: newUserId,
      username,
      email,
      role: 'student',
      department_code: null,
      full_name_ar: fullNameAr,
      full_name_en: fullNameEn,
      phone,
      verification_status: 'pending_verification',
      verification_note: '',
    };
    const { token, csrfToken } = createSessionToken(authUser);
    const studentProfile = db.prepare(`
      SELECT sp.*, c.name_ar as college_ar, c.name_en as college_en, d.name_ar as department_ar, d.name_en as department_en,
             ap.program_name_ar, ap.program_name_en, ap.program_code
      FROM student_profiles sp
      JOIN colleges c ON c.id = sp.college_id
      JOIN departments d ON d.id = sp.department_id
      LEFT JOIN academic_programs ap ON ap.id = sp.program_id
      WHERE sp.user_id = ?
    `).get(newUserId);

    res.status(201).json({ token, csrfToken, user: authUser, studentProfile });
  } catch (e: any) {
    res.status(400).json({ error: e?.message || 'Registration failed' });
  }
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  const u = req.authUser!;
  const studentProfile = u.role === 'student'
    ? db.prepare(`
        SELECT sp.*, c.name_ar as college_ar, c.name_en as college_en, d.name_ar as department_ar, d.name_en as department_en,
               ap.program_name_ar, ap.program_name_en, ap.program_code
        FROM student_profiles sp
        JOIN colleges c ON c.id = sp.college_id
        JOIN departments d ON d.id = sp.department_id
        LEFT JOIN academic_programs ap ON ap.id = sp.program_id
        WHERE sp.user_id = ?
      `).get(u.id)
    : null;

  const unreadNotifications = (db.prepare(`
    SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = 0
  `).get(u.id) as { cnt: number }).cnt;

  const unreadTickets = u.role === 'student'
    ? (db.prepare(`SELECT COUNT(*) as cnt FROM support_tickets WHERE student_user_id = ? AND unread_for_student = 1`).get(u.id) as { cnt: number }).cnt
    : (db.prepare(`SELECT COUNT(*) as cnt FROM support_tickets WHERE unread_for_staff = 1`).get() as { cnt: number }).cnt;

  res.json({
    user: u,
    csrfToken: req.csrfToken,
    studentProfile,
    unreadNotifications,
    unreadTickets,
  });
});

app.get('/api/meta', (_req, res) => {
  const academicYears = db.prepare(`SELECT * FROM academic_years ORDER BY code DESC`).all();
  const colleges = db.prepare(`SELECT * FROM colleges WHERE is_active = 1 ORDER BY id ASC`).all();
  const departments = db.prepare(`SELECT * FROM departments WHERE is_active = 1 ORDER BY id ASC`).all();
  const academicPrograms = db.prepare(`
    SELECT ap.*, c.code as college_code, c.name_ar as college_name_ar, c.name_en as college_name_en,
           d.name_ar as department_name_ar, d.name_en as department_name_en
    FROM academic_programs ap
    JOIN colleges c ON c.id = ap.college_id
    JOIN departments d ON d.id = ap.department_id
    WHERE ap.is_active = 1
    ORDER BY ap.college_id ASC, ap.id ASC
  `).all();
  const supportDepartments = db.prepare(`SELECT * FROM support_departments ORDER BY id ASC`).all();
  res.json({ academicYears, colleges, departments, academicPrograms, supportDepartments });
});

// ==========================================
// 1B. COLLEGES, 30 ACADEMIC PROGRAMS & REGISTRATION VERIFICATION
// ==========================================

app.get('/api/programs', (req, res) => {
  const collegeId = req.query.collegeId ? Number(req.query.collegeId) : null;
  const includeInactive = req.query.includeInactive === '1' && parseOptionalAuthUser(req)?.role === 'admin';
  let sql = `
    SELECT ap.*, c.code as college_code, c.name_ar as college_name_ar, c.name_en as college_name_en,
           d.name_ar as department_name_ar, d.name_en as department_name_en,
           ay.code as academic_year_code
    FROM academic_programs ap
    JOIN colleges c ON c.id = ap.college_id
    JOIN departments d ON d.id = ap.department_id
    JOIN academic_years ay ON ay.id = ap.academic_year_id
    WHERE 1=1
  `;
  const params: unknown[] = [];
  if (collegeId) {
    sql += ` AND ap.college_id = ?`;
    params.push(collegeId);
  }
  if (!includeInactive) {
    sql += ` AND ap.is_active = 1`;
  }
  sql += ` ORDER BY ap.college_id ASC, ap.id ASC`;
  res.json({ programs: db.prepare(sql).all(...params) });
});

app.post('/api/admin/colleges', requireAuth, requireRole('admin'), (req, res) => {
  const b = req.body || {};
  if (!b.code || !b.name_ar || !b.name_en) {
    res.status(400).json({ error: 'code, name_ar, and name_en are required' });
    return;
  }
  try {
    const info = db.prepare(`
      INSERT INTO colleges (code, name_ar, name_en, annual_tuition_morning_iqd, annual_tuition_evening_iqd, is_active)
      VALUES (?, ?, ?, ?, ?, 1)
    `).run(
      String(b.code).trim().toUpperCase(),
      String(b.name_ar).trim(),
      String(b.name_en).trim(),
      Number(b.annual_tuition_morning_iqd || 0),
      Number(b.annual_tuition_evening_iqd || 0)
    );
    logActivity(req.authUser!.id, 'admin', 'CREATE_COLLEGE', 'colleges', String(info.lastInsertRowid), { code: b.code }, req.ip || '');
    res.status(201).json({ id: info.lastInsertRowid });
  } catch (e: any) {
    res.status(400).json({ error: e?.message || 'Could not create college' });
  }
});

app.post('/api/admin/programs', requireAuth, requireRole('admin'), (req, res) => {
  const b = req.body || {};
  if (!b.college_id || !b.program_code || !b.program_name_ar || !b.program_name_en || !b.academic_year_id) {
    res.status(400).json({ error: 'college_id, program_code, program_name_ar, program_name_en, and academic_year_id are required' });
    return;
  }
  const tx = db.transaction(() => {
    const dRes = db.prepare(`INSERT INTO departments (college_id, name_ar, name_en, is_active) VALUES (?, ?, ?, 1)`).run(
      Number(b.college_id),
      String(b.program_name_ar).trim(),
      String(b.program_name_en).trim()
    );
    const deptId = dRes.lastInsertRowid as number;
    const pRes = db.prepare(`
      INSERT INTO academic_programs (
        college_id, department_id, program_code, program_name_ar, program_name_en,
        study_type_availability, academic_duration_years, academic_year_id, is_active,
        tuition_morning_iqd, tuition_evening_iqd, data_classification, source_url, verification_date
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)
    `).run(
      Number(b.college_id),
      deptId,
      String(b.program_code).trim().toUpperCase(),
      String(b.program_name_ar).trim(),
      String(b.program_name_en).trim(),
      ['morning', 'evening', 'both'].includes(b.study_type_availability) ? b.study_type_availability : 'both',
      Number(b.academic_duration_years || 4),
      Number(b.academic_year_id),
      Number(b.tuition_morning_iqd || 0),
      Number(b.tuition_evening_iqd || 0),
      ['OFFICIAL DATA', 'DEMO DATA', 'UNVERIFIED DATA'].includes(b.data_classification) ? b.data_classification : 'UNVERIFIED DATA',
      String(b.source_url || 'https://uowa-new.uowa.edu.iq/arabic/academic-programs'),
      new Date().toISOString().slice(0, 10)
    );
    logActivity(req.authUser!.id, 'admin', 'CREATE_PROGRAM', 'academic_programs', String(pRes.lastInsertRowid), { code: b.program_code }, req.ip || '');
    return pRes.lastInsertRowid;
  });
  try {
    res.status(201).json({ id: tx() });
  } catch (e: any) {
    res.status(400).json({ error: e?.message || 'Failed to create academic program' });
  }
});

app.patch('/api/admin/programs/:id', requireAuth, requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const b = req.body || {};
  db.prepare(`
    UPDATE academic_programs
    SET study_type_availability = COALESCE(?, study_type_availability),
        tuition_morning_iqd = COALESCE(?, tuition_morning_iqd),
        tuition_evening_iqd = COALESCE(?, tuition_evening_iqd),
        is_active = COALESCE(?, is_active),
        data_classification = COALESCE(?, data_classification)
    WHERE id = ?
  `).run(
    ['morning', 'evening', 'both'].includes(b.study_type_availability) ? b.study_type_availability : null,
    b.tuition_morning_iqd !== undefined ? Number(b.tuition_morning_iqd) : null,
    b.tuition_evening_iqd !== undefined ? Number(b.tuition_evening_iqd) : null,
    b.is_active !== undefined ? (b.is_active ? 1 : 0) : null,
    ['OFFICIAL DATA', 'DEMO DATA', 'UNVERIFIED DATA'].includes(b.data_classification) ? b.data_classification : null,
    id
  );
  logActivity(req.authUser!.id, 'admin', 'UPDATE_PROGRAM', 'academic_programs', id, b, req.ip || '');
  res.json({ ok: true });
});

app.get('/api/registration/student-accounts', requireAuth, requireRole('registration', 'manager', 'admin'), (req, res) => {
  const statusFilter = req.query.status ? String(req.query.status) : 'all';
  const isDemoFilter = req.query.isDemo ? String(req.query.isDemo) : 'all';

  let sql = `
    SELECT u.id, u.username, u.email, u.full_name_ar, u.full_name_en, u.phone,
           u.verification_status, u.verification_note, u.verified_at, u.is_demo, u.created_at,
           sp.university_student_id, sp.academic_stage, sp.study_type, sp.data_classification,
           c.name_ar as college_ar, c.name_en as college_en,
           d.name_ar as department_ar, d.name_en as department_en,
           ay.code as academic_year_code
    FROM users u
    JOIN student_profiles sp ON sp.user_id = u.id
    JOIN colleges c ON c.id = sp.college_id
    JOIN departments d ON d.id = sp.department_id
    JOIN academic_years ay ON ay.id = sp.academic_year_id
    WHERE u.role = 'student'
  `;
  const params: unknown[] = [];
  if (statusFilter !== 'all') {
    sql += ` AND u.verification_status = ?`;
    params.push(statusFilter);
  }
  if (isDemoFilter === 'live') {
    sql += ` AND u.is_demo = 0`;
  } else if (isDemoFilter === 'demo') {
    sql += ` AND u.is_demo = 1`;
  }
  sql += ` ORDER BY CASE u.verification_status WHEN 'pending_verification' THEN 0 WHEN 'needs_correction' THEN 1 ELSE 2 END, u.created_at DESC`;
  res.json({ accounts: db.prepare(sql).all(...params) });
});

app.post('/api/registration/student-accounts/:userId/verify', requireAuth, requireRole('registration', 'manager', 'admin'), (req, res) => {
  const userId = Number(req.params.userId);
  const u = req.authUser!;
  const status = String(req.body?.verification_status || '');
  const note = String(req.body?.note || '').trim();

  if (!['pending_verification', 'verified', 'needs_correction', 'rejected'].includes(status)) {
    res.status(400).json({ error: 'Invalid verification_status' });
    return;
  }

  const target = db.prepare(`SELECT id, full_name_ar, role FROM users WHERE id = ? AND role = 'student'`).get(userId) as
    | { id: number; full_name_ar: string; role: string }
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'Student account not found' });
    return;
  }

  db.prepare(`
    UPDATE users
    SET verification_status = ?,
        verification_note = ?,
        verified_by = ?,
        verified_at = datetime('now')
    WHERE id = ?
  `).run(status, note, u.id, userId);

  const labelMap: Record<string, { ar: string; en: string }> = {
    verified: { ar: 'تم توثيق حسابك الجامعي بنجاح', en: 'Your Student Account is Verified' },
    needs_correction: { ar: 'يرجى تصحيح بيانات التسجيل', en: 'Student Account Needs Correction' },
    rejected: { ar: 'تعذر اعتماد حساب التسجيل', en: 'Student Account Registration Rejected' },
    pending_verification: { ar: 'الحساب قيد التدقيق', en: 'Account Pending Verification' },
  };

  createNotification({
    userId,
    type: 'account_verification',
    titleAr: labelMap[status].ar,
    titleEn: labelMap[status].en,
    bodyAr: note || labelMap[status].ar,
    bodyEn: note || labelMap[status].en,
    relatedEntityType: 'user',
    relatedEntityId: userId,
  });

  logActivity(u.id, u.role, 'VERIFY_STUDENT_ACCOUNT', 'users', userId, { status, note }, req.ip || '');
  res.json({ ok: true });
});

// ==========================================
// 2. DYNAMIC DISCOUNT POLICIES & ADMIN CONFIG
// ==========================================

app.get('/api/policies', (req, res) => {
  const yearId = req.query.academicYearId ? Number(req.query.academicYearId) : null;
  const includeUnpublished = req.query.includeAll === '1' && parseOptionalAuthUser(req)?.role === 'admin';

  let sql = `
    SELECT pv.*, p.code as policy_code, p.category_ar, p.category_en, p.is_active as policy_is_active,
           ay.code as academic_year_code, ay.label_ar as year_label_ar, ay.label_en as year_label_en
    FROM discount_policy_versions pv
    JOIN discount_policies p ON p.id = pv.policy_id
    JOIN academic_years ay ON ay.id = pv.academic_year_id
    WHERE 1=1
  `;
  const params: unknown[] = [];

  if (yearId) {
    sql += ` AND pv.academic_year_id = ?`;
    params.push(yearId);
  }
  if (!includeUnpublished) {
    sql += ` AND pv.is_published = 1 AND p.is_active = 1`;
  }
  sql += ` ORDER BY pv.policy_id ASC, pv.version_number DESC`;

  const versions = db.prepare(sql).all(...params) as Array<Record<string, any>>;
  const docStmt = db.prepare(`SELECT * FROM document_requirements WHERE policy_version_id = ? ORDER BY is_mandatory DESC, id ASC`);

  const enriched = versions.map((v) => ({
    ...v,
    eligibility_questions: (() => {
      try {
        return JSON.parse(v.eligibility_questions_json || '[]');
      } catch {
        return [];
      }
    })(),
    document_requirements: docStmt.all(v.id),
  }));

  res.json({ policies: enriched });
});

app.post('/api/admin/academic-years', requireAuth, requireRole('admin'), (req, res) => {
  const { code, label_ar, label_en, is_current } = req.body || {};
  if (!code || !label_ar || !label_en) {
    res.status(400).json({ error: 'code, label_ar, and label_en are required' });
    return;
  }
  const tx = db.transaction(() => {
    if (is_current) {
      db.prepare(`UPDATE academic_years SET is_current = 0`).run();
    }
    const info = db.prepare(`
      INSERT INTO academic_years (code, label_ar, label_en, is_active, is_current) VALUES (?, ?, ?, 1, ?)
    `).run(String(code).trim(), String(label_ar).trim(), String(label_en).trim(), is_current ? 1 : 0);
    logActivity(req.authUser!.id, 'admin', 'CREATE_ACADEMIC_YEAR', 'academic_years', String(info.lastInsertRowid), { code }, req.ip || '');
    return info.lastInsertRowid;
  });
  try {
    const id = tx();
    res.status(201).json({ id });
  } catch (e: any) {
    res.status(400).json({ error: e?.message || 'Failed to create academic year' });
  }
});

app.patch('/api/admin/academic-years/:id', requireAuth, requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const { is_active, is_current } = req.body || {};
  const tx = db.transaction(() => {
    if (is_current) {
      db.prepare(`UPDATE academic_years SET is_current = 0`).run();
    }
    db.prepare(`
      UPDATE academic_years
      SET is_active = COALESCE(?, is_active),
          is_current = COALESCE(?, is_current)
      WHERE id = ?
    `).run(is_active === undefined ? null : (is_active ? 1 : 0), is_current === undefined ? null : (is_current ? 1 : 0), id);
    logActivity(req.authUser!.id, 'admin', 'UPDATE_ACADEMIC_YEAR', 'academic_years', id, { is_active, is_current }, req.ip || '');
  });
  tx();
  res.json({ ok: true });
});

app.post('/api/admin/policies', requireAuth, requireRole('admin'), (req, res) => {
  const body = req.body || {};
  if (!body.code || !body.category_ar || !body.category_en || !body.academic_year_id || !body.discount_type) {
    res.status(400).json({ error: 'Missing required policy fields' });
    return;
  }

  const tx = db.transaction(() => {
    const pRes = db.prepare(`
      INSERT INTO discount_policies (code, category_ar, category_en, is_active) VALUES (?, ?, ?, 1)
    `).run(String(body.code).trim().toUpperCase(), String(body.category_ar).trim(), String(body.category_en).trim());
    const policyId = pRes.lastInsertRowid as number;

    const pvRes = db.prepare(`
      INSERT INTO discount_policy_versions (
        policy_id, version_number, academic_year_id, discount_type, discount_value, max_discount_iqd,
        study_type_restriction, combinable, approval_authority_ar, approval_authority_en,
        eligibility_conditions_ar, eligibility_conditions_en, eligibility_questions_json,
        family_info_required, guardian_info_required, national_id_required,
        open_date, close_date, policy_reference_ar, policy_reference_en, source_document_url,
        is_published, created_by
      ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(
      policyId,
      Number(body.academic_year_id),
      body.discount_type === 'fixed' ? 'fixed' : 'percentage',
      Number(body.discount_value || 0),
      Number(body.max_discount_iqd || 0),
      body.study_type_restriction || 'all',
      body.combinable ? 1 : 0,
      body.approval_authority_ar || 'لجنة التخفيضات المركزية',
      body.approval_authority_en || 'Central Discount Committee',
      body.eligibility_conditions_ar || '',
      body.eligibility_conditions_en || '',
      JSON.stringify(body.eligibility_questions || []),
      body.family_info_required ? 1 : 0,
      body.guardian_info_required ? 1 : 0,
      body.national_id_required !== false ? 1 : 0,
      body.open_date || '2026-09-01',
      body.close_date || '2027-03-31',
      body.policy_reference_ar || 'قرار مجلس الجامعة',
      body.policy_reference_en || 'University Council Policy',
      body.source_document_url || 'https://uowa.edu.iq/arabic/discount-guidelines',
      req.authUser!.id
    );
    const versionId = pvRes.lastInsertRowid as number;

    const docs = Array.isArray(body.document_requirements) ? body.document_requirements : [];
    const docStmt = db.prepare(`
      INSERT INTO document_requirements (
        policy_version_id, doc_code, title_ar, title_en, description_ar, description_en, is_mandatory
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const d of docs) {
      if (d.doc_code && d.title_ar && d.title_en) {
        docStmt.run(versionId, d.doc_code, d.title_ar, d.title_en, d.description_ar || '', d.description_en || '', d.is_mandatory !== false ? 1 : 0);
      }
    }

    logActivity(req.authUser!.id, 'admin', 'CREATE_POLICY', 'discount_policies', policyId, { code: body.code, versionId }, req.ip || '');
    return { policyId, versionId };
  });

  try {
    const result = tx();
    res.status(201).json(result);
  } catch (e: any) {
    res.status(400).json({ error: e?.message || 'Could not create policy' });
  }
});

app.post('/api/admin/policies/:policyId/versions', requireAuth, requireRole('admin'), (req, res) => {
  const policyId = Number(req.params.policyId);
  const body = req.body || {};

  const policy = db.prepare(`SELECT * FROM discount_policies WHERE id = ?`).get(policyId) as Record<string, any> | undefined;
  if (!policy) {
    res.status(404).json({ error: 'Policy not found' });
    return;
  }

  const tx = db.transaction(() => {
    const latest = db.prepare(`SELECT COALESCE(MAX(version_number), 0) as maxv FROM discount_policy_versions WHERE policy_id = ?`).get(policyId) as { maxv: number };
    const nextVersion = latest.maxv + 1;

    // Unpublish older versions of the same policy for the same academic year so historical applications remain linked to old version_id
    db.prepare(`
      UPDATE discount_policy_versions SET is_published = 0
      WHERE policy_id = ? AND academic_year_id = ?
    `).run(policyId, Number(body.academic_year_id));

    const pvRes = db.prepare(`
      INSERT INTO discount_policy_versions (
        policy_id, version_number, academic_year_id, discount_type, discount_value, max_discount_iqd,
        study_type_restriction, combinable, approval_authority_ar, approval_authority_en,
        eligibility_conditions_ar, eligibility_conditions_en, eligibility_questions_json,
        family_info_required, guardian_info_required, national_id_required,
        open_date, close_date, policy_reference_ar, policy_reference_en, source_document_url,
        is_published, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(
      policyId,
      nextVersion,
      Number(body.academic_year_id),
      body.discount_type === 'fixed' ? 'fixed' : 'percentage',
      Number(body.discount_value || 0),
      Number(body.max_discount_iqd || 0),
      body.study_type_restriction || 'all',
      body.combinable ? 1 : 0,
      body.approval_authority_ar || 'لجنة التخفيضات المركزية',
      body.approval_authority_en || 'Central Discount Committee',
      body.eligibility_conditions_ar || '',
      body.eligibility_conditions_en || '',
      JSON.stringify(body.eligibility_questions || []),
      body.family_info_required ? 1 : 0,
      body.guardian_info_required ? 1 : 0,
      body.national_id_required !== false ? 1 : 0,
      body.open_date || '2026-09-01',
      body.close_date || '2027-03-31',
      body.policy_reference_ar || 'تحديث ضوابط التخفيض',
      body.policy_reference_en || 'Updated Discount Guidelines',
      body.source_document_url || 'https://uowa.edu.iq/arabic/discount-guidelines',
      req.authUser!.id
    );
    const versionId = pvRes.lastInsertRowid as number;

    const docs = Array.isArray(body.document_requirements) ? body.document_requirements : [];
    const docStmt = db.prepare(`
      INSERT INTO document_requirements (
        policy_version_id, doc_code, title_ar, title_en, description_ar, description_en, is_mandatory
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const d of docs) {
      if (d.doc_code && d.title_ar && d.title_en) {
        docStmt.run(versionId, d.doc_code, d.title_ar, d.title_en, d.description_ar || '', d.description_en || '', d.is_mandatory !== false ? 1 : 0);
      }
    }

    logActivity(req.authUser!.id, 'admin', 'CREATE_POLICY_VERSION', 'discount_policy_versions', versionId, { policyId, nextVersion }, req.ip || '');
    return { versionId, versionNumber: nextVersion };
  });

  const out = tx();
  res.status(201).json(out);
});

app.patch('/api/admin/policies/:policyId/toggle', requireAuth, requireRole('admin'), (req, res) => {
  const policyId = Number(req.params.policyId);
  db.prepare(`UPDATE discount_policies SET is_active = CASE WHEN is_active = 1 THEN 0 ELSE 1 END, updated_at = datetime('now') WHERE id = ?`).run(policyId);
  logActivity(req.authUser!.id, 'admin', 'TOGGLE_POLICY', 'discount_policies', policyId, {}, req.ip || '');
  res.json({ ok: true });
});

// ==========================================
// 3. STUDENT APPLICATIONS, DOCUMENTS & REVIEW
// ==========================================

app.get('/api/applications', requireAuth, (req, res) => {
  const u = req.authUser!;
  const statusFilter = req.query.status ? String(req.query.status) : null;
  const yearFilter = req.query.academicYearId ? Number(req.query.academicYearId) : null;
  const isDemoFilter = req.query.isDemo ? String(req.query.isDemo) : 'all';
  const search = req.query.search ? `%${String(req.query.search).trim()}%` : null;

  let sql = `
    SELECT sa.*,
           p.category_ar, p.category_en, p.code as policy_code,
           pv.version_number, pv.discount_type, pv.discount_value, pv.max_discount_iqd,
           ay.code as academic_year_code, ay.label_ar as year_label_ar, ay.label_en as year_label_en,
           c.name_ar as college_ar, c.name_en as college_en,
           d.name_ar as department_ar, d.name_en as department_en
    FROM student_applications sa
    LEFT JOIN discount_policies p ON p.id = sa.policy_id
    LEFT JOIN discount_policy_versions pv ON pv.id = sa.policy_version_id
    JOIN academic_years ay ON ay.id = sa.academic_year_id
    LEFT JOIN colleges c ON c.id = sa.college_id
    LEFT JOIN departments d ON d.id = sa.department_id
    WHERE 1=1
  `;
  const params: unknown[] = [];

  if (u.role === 'student') {
    sql += ` AND sa.student_user_id = ?`;
    params.push(u.id);
  } else if (u.role === 'finance') {
    sql += ` AND sa.status IN ('approved', 'applied', 'forwarded_approval')`;
  } else if (['registration', 'manager'].includes(u.role)) {
    sql += ` AND sa.status != 'draft'`;
  }

  if (isDemoFilter === 'live') {
    sql += ` AND sa.is_demo = 0`;
  } else if (isDemoFilter === 'demo') {
    sql += ` AND sa.is_demo = 1`;
  }

  if (statusFilter && statusFilter !== 'all') {
    sql += ` AND sa.status = ?`;
    params.push(statusFilter);
  }
  if (yearFilter) {
    sql += ` AND sa.academic_year_id = ?`;
    params.push(yearFilter);
  }
  if (search) {
    sql += ` AND (sa.reference_number LIKE ? OR sa.full_legal_name LIKE ? OR sa.university_student_id LIKE ?)`;
    params.push(search, search, search);
  }

  sql += ` ORDER BY sa.is_demo ASC, sa.updated_at DESC`;

  const applications = db.prepare(sql).all(...params);
  res.json({ applications });
});

app.get('/api/applications/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const u = req.authUser!;

  const appRow = db.prepare(`
    SELECT sa.*,
           p.category_ar, p.category_en, p.code as policy_code,
           pv.version_number, pv.discount_type, pv.discount_value, pv.max_discount_iqd,
           pv.policy_reference_ar, pv.policy_reference_en, pv.approval_authority_ar, pv.approval_authority_en,
           pv.eligibility_conditions_ar, pv.eligibility_conditions_en, pv.eligibility_questions_json,
           pv.family_info_required, pv.guardian_info_required, pv.national_id_required,
           ay.code as academic_year_code,
           c.name_ar as college_ar, c.name_en as college_en,
           c.annual_tuition_morning_iqd, c.annual_tuition_evening_iqd,
           d.name_ar as department_ar, d.name_en as department_en
    FROM student_applications sa
    LEFT JOIN discount_policies p ON p.id = sa.policy_id
    LEFT JOIN discount_policy_versions pv ON pv.id = sa.policy_version_id
    JOIN academic_years ay ON ay.id = sa.academic_year_id
    LEFT JOIN colleges c ON c.id = sa.college_id
    LEFT JOIN departments d ON d.id = sa.department_id
    WHERE sa.id = ?
  `).get(id) as Record<string, any> | undefined;

  if (!appRow) {
    res.status(404).json({ error: 'Application not found' });
    return;
  }

  if (u.role === 'student' && appRow.student_user_id !== u.id) {
    res.status(403).json({ error: 'Access denied' });
    return;
  }
  if (u.role === 'support') {
    // Support agents can view summary only if related to a ticket, or restrict sensitive full file access
    const hasTicket = db.prepare(`SELECT id FROM support_tickets WHERE related_application_id = ?`).get(id);
    if (!hasTicket) {
      res.status(403).json({ error: 'Support access requires a linked support ticket' });
      return;
    }
  }

  const requiredDocuments = appRow.policy_version_id
    ? db.prepare(`SELECT * FROM document_requirements WHERE policy_version_id = ? ORDER BY is_mandatory DESC, id ASC`).all(appRow.policy_version_id)
    : [];

  const uploadedDocuments = db.prepare(`
    SELECT id, application_id, requirement_id, doc_code, original_filename, mime_type, file_size_bytes, created_at
    FROM application_documents WHERE application_id = ? ORDER BY created_at DESC
  `).all(id);

  const history = db.prepare(`
    SELECT ah.*, u.full_name_ar as actor_name_ar, u.full_name_en as actor_name_en, u.role as actor_role
    FROM application_history ah
    JOIN users u ON u.id = ah.actor_user_id
    WHERE ah.application_id = ?
    ORDER BY ah.created_at DESC, ah.id DESC
  `).all(id);

  const eligibilityReport = evaluateApplicationEligibility(id);

  if (u.role !== 'student') {
    logActivity(u.id, u.role, 'VIEW_APPLICATION', 'student_applications', id, { reference_number: appRow.reference_number }, req.ip || '');
  }

  res.json({
    application: appRow,
    requiredDocuments,
    uploadedDocuments,
    history,
    eligibilityReport,
  });
});

app.post('/api/applications', requireAuth, requireRole('student'), (req, res) => {
  const u = req.authUser!;
  const b = req.body || {};

  const academicYearId = Number(b.academic_year_id);
  if (!academicYearId) {
    res.status(400).json({ error: 'academic_year_id is required' });
    return;
  }

  const info = db.prepare(`
    INSERT INTO student_applications (
      student_user_id, academic_year_id, policy_id, policy_version_id, status,
      full_legal_name, university_student_id, national_id, college_id, department_id,
      academic_stage, study_type, admission_channel, phone, email,
      governorate, city, district_neighborhood, residence_type,
      guardian_name, guardian_relation, guardian_phone, family_size, family_income_source,
      reason_for_application, previous_discount_history, previous_academic_year_info, supporting_explanation,
      eligibility_answers_json, declaration_accepted
    ) VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    u.id,
    academicYearId,
    b.policy_id ? Number(b.policy_id) : null,
    b.policy_version_id ? Number(b.policy_version_id) : null,
    String(b.full_legal_name || u.full_name_ar),
    String(b.university_student_id || ''),
    String(b.national_id || ''),
    b.college_id ? Number(b.college_id) : null,
    b.department_id ? Number(b.department_id) : null,
    Number(b.academic_stage || 1),
    b.study_type === 'evening' ? 'evening' : 'morning',
    String(b.admission_channel || ''),
    String(b.phone || u.phone || ''),
    String(b.email || u.email || ''),
    String(b.governorate || ''),
    String(b.city || ''),
    String(b.district_neighborhood || ''),
    String(b.residence_type || ''),
    String(b.guardian_name || ''),
    String(b.guardian_relation || ''),
    String(b.guardian_phone || ''),
    b.family_size ? Number(b.family_size) : null,
    String(b.family_income_source || ''),
    String(b.reason_for_application || ''),
    String(b.previous_discount_history || ''),
    String(b.previous_academic_year_info || ''),
    String(b.supporting_explanation || ''),
    JSON.stringify(b.eligibility_answers || {}),
    b.declaration_accepted ? 1 : 0
  );

  const newId = info.lastInsertRowid as number;
  db.prepare(`
    INSERT INTO application_history (application_id, actor_user_id, action, from_status, to_status, note)
    VALUES (?, ?, 'draft_created', NULL, 'draft', 'تم حفظ مسودة الطلب')
  `).run(newId, u.id);

  res.status(201).json({ id: newId });
});

app.put('/api/applications/:id', requireAuth, requireRole('student'), (req, res) => {
  const id = Number(req.params.id);
  const u = req.authUser!;
  const existing = db.prepare(`SELECT * FROM student_applications WHERE id = ?`).get(id) as Record<string, any> | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Application not found' });
    return;
  }
  if (existing.student_user_id !== u.id) {
    res.status(403).json({ error: 'Access denied' });
    return;
  }
  if (!['draft', 'needs_documents'].includes(existing.status)) {
    res.status(400).json({ error: 'Only draft or needs_documents applications can be edited' });
    return;
  }

  const b = req.body || {};
  db.prepare(`
    UPDATE student_applications SET
      academic_year_id = COALESCE(?, academic_year_id),
      policy_id = ?,
      policy_version_id = ?,
      full_legal_name = ?,
      university_student_id = ?,
      national_id = ?,
      college_id = ?,
      department_id = ?,
      academic_stage = ?,
      study_type = ?,
      admission_channel = ?,
      phone = ?,
      email = ?,
      governorate = ?,
      city = ?,
      district_neighborhood = ?,
      residence_type = ?,
      guardian_name = ?,
      guardian_relation = ?,
      guardian_phone = ?,
      family_size = ?,
      family_income_source = ?,
      reason_for_application = ?,
      previous_discount_history = ?,
      previous_academic_year_info = ?,
      supporting_explanation = ?,
      eligibility_answers_json = ?,
      declaration_accepted = ?,
      updated_at = datetime('now')
    WHERE id = ?
  `).run(
    b.academic_year_id ? Number(b.academic_year_id) : null,
    b.policy_id ? Number(b.policy_id) : null,
    b.policy_version_id ? Number(b.policy_version_id) : null,
    String(b.full_legal_name ?? existing.full_legal_name),
    String(b.university_student_id ?? existing.university_student_id),
    String(b.national_id ?? existing.national_id),
    b.college_id ? Number(b.college_id) : existing.college_id,
    b.department_id ? Number(b.department_id) : existing.department_id,
    Number(b.academic_stage ?? existing.academic_stage),
    b.study_type === 'evening' ? 'evening' : 'morning',
    String(b.admission_channel ?? existing.admission_channel),
    String(b.phone ?? existing.phone),
    String(b.email ?? existing.email),
    String(b.governorate ?? existing.governorate),
    String(b.city ?? existing.city),
    String(b.district_neighborhood ?? existing.district_neighborhood),
    String(b.residence_type ?? existing.residence_type),
    String(b.guardian_name ?? existing.guardian_name),
    String(b.guardian_relation ?? existing.guardian_relation),
    String(b.guardian_phone ?? existing.guardian_phone),
    b.family_size ? Number(b.family_size) : null,
    String(b.family_income_source ?? existing.family_income_source),
    String(b.reason_for_application ?? existing.reason_for_application),
    String(b.previous_discount_history ?? existing.previous_discount_history),
    String(b.previous_academic_year_info ?? existing.previous_academic_year_info),
    String(b.supporting_explanation ?? existing.supporting_explanation),
    JSON.stringify(b.eligibility_answers ?? JSON.parse(existing.eligibility_answers_json || '{}')),
    b.declaration_accepted ? 1 : 0,
    id
  );

  const report = evaluateApplicationEligibility(id);
  res.json({ ok: true, eligibilityReport: report });
});

app.post('/api/applications/:id/eligibility-check', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare(`SELECT student_user_id FROM student_applications WHERE id = ?`).get(id) as { student_user_id: number } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Application not found' });
    return;
  }
  if (req.authUser!.role === 'student' && existing.student_user_id !== req.authUser!.id) {
    res.status(403).json({ error: 'Access denied' });
    return;
  }
  const report = evaluateApplicationEligibility(id);
  res.json({ eligibilityReport: report });
});

app.post('/api/applications/:id/documents', requireAuth, requireRole('student'), uploadLimiter, upload.single('file'), (req, res) => {
  const id = Number(req.params.id);
  const u = req.authUser!;
  const existing = db.prepare(`SELECT * FROM student_applications WHERE id = ?`).get(id) as Record<string, any> | undefined;

  if (!existing || existing.student_user_id !== u.id) {
    res.status(403).json({ error: 'Access denied' });
    return;
  }
  if (!['draft', 'needs_documents'].includes(existing.status)) {
    res.status(400).json({ error: 'Cannot upload documents in the current application state' });
    return;
  }
  if (!req.file) {
    res.status(400).json({ error: 'No file provided' });
    return;
  }

  const check = validateFileBuffer(req.file.buffer, req.file.originalname, req.file.mimetype);
  if (!check.ok) {
    res.status(400).json({ error: check.error });
    return;
  }

  const docCode = String(req.body?.doc_code || 'SUPPORTING_DOC').trim();
  const requirementId = req.body?.requirement_id ? Number(req.body.requirement_id) : null;

  const { storedFilename, sha256 } = saveValidatedFile(req.file.buffer, check.ext);

  const tx = db.transaction(() => {
    // Replace prior file for the same doc_code if present
    const prev = db.prepare(`
      SELECT id, stored_filename FROM application_documents WHERE application_id = ? AND doc_code = ?
    `).all(id, docCode) as Array<{ id: number; stored_filename: string }>;
    for (const p of prev) {
      db.prepare(`DELETE FROM application_documents WHERE id = ?`).run(p.id);
      const oldPath = resolveSafeUploadPath(p.stored_filename);
      if (oldPath) fs.unlinkSync(oldPath);
    }

    const ins = db.prepare(`
      INSERT INTO application_documents (
        application_id, requirement_id, doc_code, original_filename, stored_filename, mime_type, file_size_bytes, sha256_hash, uploaded_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, requirementId, docCode, req.file!.originalname, storedFilename, req.file!.mimetype, req.file!.size, sha256, u.id);

    return ins.lastInsertRowid;
  });

  const docId = tx();
  res.status(201).json({
    document: {
      id: docId,
      application_id: id,
      requirement_id: requirementId,
      doc_code: docCode,
      original_filename: req.file.originalname,
      mime_type: req.file.mimetype,
      file_size_bytes: req.file.size,
    },
  });
});

app.delete('/api/applications/:id/documents/:docId', requireAuth, requireRole('student'), (req, res) => {
  const appId = Number(req.params.id);
  const docId = Number(req.params.docId);
  const u = req.authUser!;

  const appRow = db.prepare(`SELECT student_user_id, status FROM student_applications WHERE id = ?`).get(appId) as
    | { student_user_id: number; status: string }
    | undefined;
  if (!appRow || appRow.student_user_id !== u.id) {
    res.status(403).json({ error: 'Access denied' });
    return;
  }
  if (!['draft', 'needs_documents'].includes(appRow.status)) {
    res.status(400).json({ error: 'Cannot remove documents after submission' });
    return;
  }

  const doc = db.prepare(`SELECT id, stored_filename FROM application_documents WHERE id = ? AND application_id = ?`).get(docId, appId) as
    | { id: number; stored_filename: string }
    | undefined;
  if (!doc) {
    res.status(404).json({ error: 'Document not found' });
    return;
  }

  db.prepare(`DELETE FROM application_documents WHERE id = ?`).run(docId);
  const filePath = resolveSafeUploadPath(doc.stored_filename);
  if (filePath) fs.unlinkSync(filePath);

  res.json({ ok: true });
});

app.get('/api/documents/:docId/download', requireAuth, (req, res) => {
  const docId = Number(req.params.docId);
  const u = req.authUser!;

  const doc = db.prepare(`
    SELECT ad.*, sa.student_user_id
    FROM application_documents ad
    JOIN student_applications sa ON sa.id = ad.application_id
    WHERE ad.id = ?
  `).get(docId) as Record<string, any> | undefined;

  if (!doc) {
    res.status(404).json({ error: 'Document not found' });
    return;
  }
  if (u.role === 'student' && doc.student_user_id !== u.id) {
    res.status(403).json({ error: 'Access denied' });
    return;
  }
  if (u.role === 'support') {
    res.status(403).json({ error: 'Support role cannot download application identity documents directly' });
    return;
  }

  const filePath = resolveSafeUploadPath(doc.stored_filename);
  if (!filePath) {
    res.status(404).json({ error: 'Stored file missing on disk' });
    return;
  }

  if (u.role !== 'student') {
    logActivity(u.id, u.role, 'DOWNLOAD_DOCUMENT', 'application_documents', docId, { application_id: doc.application_id }, req.ip || '');
  }

  res.setHeader('Content-Type', doc.mime_type);
  res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(doc.original_filename)}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(filePath);
});

app.post('/api/applications/:id/submit', requireAuth, requireRole('student'), (req, res) => {
  const id = Number(req.params.id);
  const u = req.authUser!;

  if (u.verification_status && u.verification_status !== 'verified') {
    res.status(403).json({
      error: 'Student account must be verified by Registration before submitting an official discount application.',
    });
    return;
  }

  const existing = db.prepare(`SELECT * FROM student_applications WHERE id = ?`).get(id) as Record<string, any> | undefined;

  if (!existing || existing.student_user_id !== u.id) {
    res.status(403).json({ error: 'Access denied' });
    return;
  }
  if (!['draft', 'needs_documents'].includes(existing.status)) {
    res.status(400).json({ error: 'Application has already been submitted' });
    return;
  }

  const declaration = req.body?.declaration_accepted === true || existing.declaration_accepted === 1;
  if (!declaration) {
    res.status(400).json({ error: 'Applicant accuracy declaration is required before submission' });
    return;
  }

  const report = evaluateApplicationEligibility(id);
  if (!report.canSubmit) {
    res.status(400).json({
      error: 'Cannot submit application: mandatory fields or required documents are missing or ineligible.',
      eligibilityReport: report,
    });
    return;
  }

  const tx = db.transaction(() => {
    const yearRow = db.prepare(`SELECT code FROM academic_years WHERE id = ?`).get(existing.academic_year_id) as { code: string } | undefined;
    const yearPrefix = (yearRow?.code || '2026').slice(0, 4);
    const refNumber = existing.reference_number || `UOWA-DF-${yearPrefix}-${String(id).padStart(6, '0')}`;
    const submittedAt = existing.submitted_at || new Date().toISOString().replace('T', ' ').slice(0, 19);

    db.prepare(`
      UPDATE student_applications
      SET status = 'submitted',
          reference_number = ?,
          declaration_accepted = 1,
          preliminary_check_json = ?,
          submitted_at = ?,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(refNumber, JSON.stringify(report), submittedAt, id);

    // Save Official Form Snapshot Version
    const latestVer = db.prepare(`SELECT COALESCE(MAX(version_number), 0) as maxv FROM application_versions WHERE application_id = ?`).get(id) as { maxv: number };
    const nextVer = latestVer.maxv + 1;
    db.prepare(`
      INSERT INTO application_versions (application_id, version_number, official_form_code, snapshot_json, reason, created_by)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      id,
      nextVer,
      `FORM-${refNumber}`,
      JSON.stringify({ ...existing, reference_number: refNumber, status: 'submitted', submitted_at: submittedAt }),
      nextVer === 1 ? 'الإصدار الرسمي عند التقديم' : 'إعادة تقديم بعد استكمال المستمسكات',
      u.id
    );

    db.prepare(`
      INSERT INTO application_history (application_id, actor_user_id, action, from_status, to_status, note)
      VALUES (?, ?, 'submitted', ?, 'submitted', ?)
    `).run(id, u.id, existing.status, `تم تقديم الطلب بالرقم المرجعي ${refNumber}`);

    createNotification({
      userId: u.id,
      type: 'application_submitted',
      titleAr: 'تم استلام طلب التخفيض بنجاح',
      titleEn: 'Application Submitted Successfully',
      bodyAr: `تم تسجيل طلبك بالرقم المرجعي ${refNumber} وإحالته إلى قسم التسجيل للمراجعة.`,
      bodyEn: `Your application ${refNumber} has been submitted and queued for Registration review.`,
      relatedEntityType: 'application',
      relatedEntityId: id,
    });

    // Notify Registration & Manager Officers
    const regUsers = db.prepare(`SELECT id FROM users WHERE role IN ('registration', 'manager') AND is_active = 1`).all() as Array<{ id: number }>;
    for (const r of regUsers) {
      createNotification({
        userId: r.id,
        type: 'new_application',
        titleAr: 'طلب تخفيض جديد بانتظار التدقيق',
        titleEn: 'New Discount Application Awaiting Verification',
        bodyAr: `قدم الطالب ${existing.full_legal_name} طلباً برقم ${refNumber}.`,
        bodyEn: `Student ${existing.full_legal_name} submitted application ${refNumber}.`,
        relatedEntityType: 'application',
        relatedEntityId: id,
      });
    }

    return { referenceNumber: refNumber, submittedAt };
  });

  const out = tx();
  res.json({ ok: true, ...out, eligibilityReport: report });
});

app.get('/api/applications/:id/official-form', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const u = req.authUser!;

  const appRow = db.prepare(`
    SELECT sa.*,
           p.category_ar, p.category_en, p.code as policy_code,
           pv.version_number, pv.discount_type, pv.discount_value, pv.max_discount_iqd,
           pv.policy_reference_ar, pv.policy_reference_en, pv.approval_authority_ar, pv.approval_authority_en,
           ay.code as academic_year_code, ay.label_ar as year_label_ar, ay.label_en as year_label_en,
           c.name_ar as college_ar, c.name_en as college_en,
           c.annual_tuition_morning_iqd, c.annual_tuition_evening_iqd,
           d.name_ar as department_ar, d.name_en as department_en,
           rev.full_name_ar as reviewed_by_name_ar, rev.full_name_en as reviewed_by_name_en,
           apv.full_name_ar as approved_by_name_ar, apv.full_name_en as approved_by_name_en
    FROM student_applications sa
    LEFT JOIN discount_policies p ON p.id = sa.policy_id
    LEFT JOIN discount_policy_versions pv ON pv.id = sa.policy_version_id
    JOIN academic_years ay ON ay.id = sa.academic_year_id
    LEFT JOIN colleges c ON c.id = sa.college_id
    LEFT JOIN departments d ON d.id = sa.department_id
    LEFT JOIN users rev ON rev.id = sa.reviewed_by
    LEFT JOIN users apv ON apv.id = sa.approved_by
    WHERE sa.id = ?
  `).get(id) as Record<string, any> | undefined;

  if (!appRow) {
    res.status(404).json({ error: 'Application not found' });
    return;
  }
  if (u.role === 'student' && appRow.student_user_id !== u.id) {
    res.status(403).json({ error: 'Access denied' });
    return;
  }

  const requiredDocuments = appRow.policy_version_id
    ? db.prepare(`SELECT * FROM document_requirements WHERE policy_version_id = ? ORDER BY is_mandatory DESC, id ASC`).all(appRow.policy_version_id)
    : [];
  const uploadedDocuments = db.prepare(`
    SELECT id, requirement_id, doc_code, original_filename, mime_type, file_size_bytes, created_at
    FROM application_documents WHERE application_id = ? ORDER BY created_at DESC
  `).all(id);
  const versions = db.prepare(`
    SELECT av.id, av.version_number, av.official_form_code, av.reason, av.created_at,
           u.full_name_ar as actor_ar, u.full_name_en as actor_en
    FROM application_versions av
    JOIN users u ON u.id = av.created_by
    WHERE av.application_id = ?
    ORDER BY av.version_number DESC
  `).all(id);

  const report = evaluateApplicationEligibility(id);
  const ref = appRow.reference_number || `DRAFT-${id}`;
  const verifyUrl = `/api/verify/${encodeURIComponent(ref)}`;
  const qrDataUrl = await QRCode.toDataURL(`UNIFEES-VERIFY:${ref}|YEAR:${appRow.academic_year_code}|STATUS:${appRow.status}`);

  res.json({
    officialFormCode: `FORM-${ref}`,
    verifyUrl,
    qrDataUrl,
    application: appRow,
    requiredDocuments,
    uploadedDocuments,
    versions,
    eligibilityReport: report,
  });
});

app.post('/api/applications/:id/versions', requireAuth, requireRole('registration', 'manager', 'admin'), (req, res) => {
  const id = Number(req.params.id);
  const u = req.authUser!;
  const reason = String(req.body?.reason || '').trim();
  const supportingExplanation = req.body?.supporting_explanation;
  if (!reason) {
    res.status(400).json({ error: 'Modification reason is required to record a new form version' });
    return;
  }

  const existing = db.prepare(`SELECT * FROM student_applications WHERE id = ?`).get(id) as Record<string, any> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Application not found' });
    return;
  }

  const tx = db.transaction(() => {
    if (supportingExplanation !== undefined) {
      db.prepare(`UPDATE student_applications SET supporting_explanation = ?, updated_at = datetime('now') WHERE id = ?`).run(
        String(supportingExplanation),
        id
      );
    }
    const latestVer = db.prepare(`SELECT COALESCE(MAX(version_number), 0) as maxv FROM application_versions WHERE application_id = ?`).get(id) as { maxv: number };
    const nextVer = latestVer.maxv + 1;
    const updatedRow = db.prepare(`SELECT * FROM student_applications WHERE id = ?`).get(id) as Record<string, any>;
    const formCode = `FORM-${updatedRow.reference_number || id}-V${nextVer}`;

    db.prepare(`
      INSERT INTO application_versions (application_id, version_number, official_form_code, snapshot_json, reason, created_by)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, nextVer, formCode, JSON.stringify(updatedRow), reason, u.id);

    db.prepare(`
      INSERT INTO application_history (application_id, actor_user_id, action, from_status, to_status, note)
      VALUES (?, ?, 'form_version_created', ?, ?, ?)
    `).run(id, u.id, updatedRow.status, updatedRow.status, `تم إنشاء نسخة استمارة رقم ${nextVer}: ${reason}`);

    logActivity(u.id, u.role, 'CREATE_FORM_VERSION', 'student_applications', id, { version: nextVer, reason }, req.ip || '');
    return { versionNumber: nextVer, officialFormCode: formCode };
  });

  res.status(201).json(tx());
});

// Public non-sensitive QR verification endpoint (NO PII returned)
app.get('/api/verify/:refNumber', (req, res) => {
  const ref = String(req.params.refNumber || '').trim();
  const row = db.prepare(`
    SELECT sa.reference_number, sa.status, sa.submitted_at, sa.is_demo, ay.code as academic_year_code
    FROM student_applications sa
    JOIN academic_years ay ON ay.id = sa.academic_year_id
    WHERE sa.reference_number = ?
  `).get(ref) as Record<string, any> | undefined;

  if (!row) {
    res.status(404).json({ verified: false, error: 'Reference number not found' });
    return;
  }

  res.json({
    verified: true,
    reference_number: row.reference_number,
    academic_year_code: row.academic_year_code,
    status: row.status,
    submitted_at: row.submitted_at,
    data_classification: row.is_demo ? 'DEMO DATA' : 'OFFICIAL RECORD',
  });
});

app.get('/api/applications/:id/receipt.pdf', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const u = req.authUser!;

  const appRow = db.prepare(`
    SELECT sa.*, p.category_en, pv.version_number, ay.code as academic_year_code,
           c.name_en as college_en, c.annual_tuition_morning_iqd, c.annual_tuition_evening_iqd,
           d.name_en as department_en
    FROM student_applications sa
    LEFT JOIN discount_policies p ON p.id = sa.policy_id
    LEFT JOIN discount_policy_versions pv ON pv.id = sa.policy_version_id
    JOIN academic_years ay ON ay.id = sa.academic_year_id
    LEFT JOIN colleges c ON c.id = sa.college_id
    LEFT JOIN departments d ON d.id = sa.department_id
    WHERE sa.id = ?
  `).get(id) as Record<string, any> | undefined;

  if (!appRow) {
    res.status(404).json({ error: 'Application not found' });
    return;
  }
  if (u.role === 'student' && appRow.student_user_id !== u.id) {
    res.status(403).json({ error: 'Access denied' });
    return;
  }

  const docs = db.prepare(`
    SELECT doc_code, original_filename, file_size_bytes FROM application_documents WHERE application_id = ?
  `).all(id) as Array<{ doc_code: string; original_filename: string; file_size_bytes: number }>;

  const studentUser = db.prepare(`SELECT full_name_en FROM users WHERE id = ?`).get(appRow.student_user_id) as { full_name_en: string } | undefined;
  const report = evaluateApplicationEligibility(id);
  const baseTuitionIqd = appRow.study_type === 'evening' ? (appRow.annual_tuition_evening_iqd || 0) : (appRow.annual_tuition_morning_iqd || 0);

  streamApplicationPdfReceipt(res, {
    referenceNumber: appRow.reference_number || `DRAFT-${id}`,
    submittedAt: appRow.submitted_at || appRow.updated_at,
    academicYear: appRow.academic_year_code,
    studentNameEn: studentUser?.full_name_en || appRow.full_legal_name,
    universityStudentId: appRow.university_student_id,
    nationalId: appRow.national_id,
    collegeEn: appRow.college_en || 'N/A',
    departmentEn: appRow.department_en || 'N/A',
    studyType: appRow.study_type,
    academicStage: appRow.academic_stage,
    policyCategoryEn: appRow.category_en || 'Unspecified',
    policyVersion: appRow.version_number || 1,
    status: appRow.status,
    estimatedOrApprovedDiscountIqd: appRow.approved_discount_iqd > 0 ? appRow.approved_discount_iqd : report.estimatedDiscountIqd,
    baseTuitionIqd,
    documents: docs,
  });
});

app.post('/api/applications/:id/review', requireAuth, requireRole('registration', 'manager', 'admin'), (req, res) => {
  const id = Number(req.params.id);
  const u = req.authUser!;
  const { action, note, approved_discount_iqd, rejection_reason } = req.body || {};

  const validActions = ['under_review', 'needs_documents', 'verified', 'pending_approval', 'forwarded_approval', 'approved', 'rejected', 'cancelled'];
  if (!validActions.includes(action)) {
    res.status(400).json({ error: 'Invalid review action' });
    return;
  }

  const appRow = db.prepare(`
    SELECT sa.*, c.annual_tuition_morning_iqd, c.annual_tuition_evening_iqd, pv.max_discount_iqd
    FROM student_applications sa
    LEFT JOIN colleges c ON c.id = sa.college_id
    LEFT JOIN discount_policy_versions pv ON pv.id = sa.policy_version_id
    WHERE sa.id = ?
  `).get(id) as Record<string, any> | undefined;

  if (!appRow) {
    res.status(404).json({ error: 'Application not found' });
    return;
  }
  if (appRow.status === 'draft') {
    res.status(400).json({ error: 'Cannot review an unsubmitted draft' });
    return;
  }
  if (appRow.status === 'applied') {
    res.status(400).json({ error: 'Cannot modify a discount application already applied to financial ledger' });
    return;
  }
  if (action === 'rejected' && (!rejection_reason || String(rejection_reason).trim().length < 5)) {
    res.status(400).json({ error: 'A clear rejection reason is required' });
    return;
  }

  const tx = db.transaction(() => {
    let finalDiscount = appRow.approved_discount_iqd || 0;
    if (action === 'approved') {
      const report = evaluateApplicationEligibility(id);
      const requestedAmt = approved_discount_iqd !== undefined ? Number(approved_discount_iqd) : report.estimatedDiscountIqd;
      const cap = appRow.max_discount_iqd || report.baseTuitionIqd;
      finalDiscount = Math.max(0, Math.min(requestedAmt, cap));
    } else if (action === 'rejected' || action === 'cancelled') {
      finalDiscount = 0;
    }

    db.prepare(`
      UPDATE student_applications
      SET status = ?,
          approved_discount_iqd = ?,
          rejection_reason = ?,
          reviewed_by = ?,
          approved_by = CASE WHEN ? IN ('approved', 'rejected') THEN ? ELSE approved_by END,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(
      action,
      finalDiscount,
      action === 'rejected' ? String(rejection_reason).trim() : '',
      u.id,
      action,
      u.id,
      id
    );

    db.prepare(`
      INSERT INTO application_history (application_id, actor_user_id, action, from_status, to_status, note)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, u.id, action, appRow.status, action, String(note || rejection_reason || ''));

    logActivity(u.id, u.role, `APPLICATION_${action.toUpperCase()}`, 'student_applications', id, {
      reference_number: appRow.reference_number,
      approved_discount_iqd: finalDiscount,
    }, req.ip || '');

    const notifMap: Record<string, { type: string; titleAr: string; titleEn: string; bodyAr: string; bodyEn: string }> = {
      under_review: {
        type: 'application_received',
        titleAr: 'طلبك قيد التدقيق',
        titleEn: 'Application Under Review',
        bodyAr: `بدأ موظف التسجيل بتدقيق طلبك رقم ${appRow.reference_number}.`,
        bodyEn: `Your application ${appRow.reference_number} is now under verification.`,
      },
      needs_documents: {
        type: 'missing_documents',
        titleAr: 'مطلوب استكمال مستمسكات',
        titleEn: 'Missing Documents Requested',
        bodyAr: `يرجى إكمال المستمسكات للطلب ${appRow.reference_number}: ${note || ''}`,
        bodyEn: `Additional documents requested for ${appRow.reference_number}: ${note || ''}`,
      },
      verified: {
        type: 'application_verified',
        titleAr: 'تم تدقيق وثائق الطلب',
        titleEn: 'Application Documents Verified',
        bodyAr: `تم التحقق من صحة مستمسكات الطلب ${appRow.reference_number}.`,
        bodyEn: `Documents verified for ${appRow.reference_number}.`,
      },
      pending_approval: {
        type: 'pending_approval',
        titleAr: 'الطلب بانتظار المصادقة النهائية',
        titleEn: 'Application Pending Final Approval',
        bodyAr: `أُحيل الطلب ${appRow.reference_number} إلى مدير القسم للمصادقة.`,
        bodyEn: `Application ${appRow.reference_number} is pending manager approval.`,
      },
      forwarded_approval: {
        type: 'forwarded_approval',
        titleAr: 'تمت إحالة طلبك للموافقة النهائية',
        titleEn: 'Application Forwarded for Final Approval',
        bodyAr: `تم تدقيق وثائق الطلب ${appRow.reference_number} وإحالته إلى اللجنة المختصة.`,
        bodyEn: `Documents verified for ${appRow.reference_number} and forwarded for approval.`,
      },
      approved: {
        type: 'application_approved',
        titleAr: 'تمت الموافقة على طلب التخفيض',
        titleEn: 'Discount Application Approved',
        bodyAr: `تمت الموافقة على طلبك ${appRow.reference_number} بمبلغ ${finalDiscount.toLocaleString('en-US')} د.ع وسيتم تطبيقه من قبل قسم المالية.`,
        bodyEn: `Application ${appRow.reference_number} was approved for ${finalDiscount.toLocaleString('en-US')} IQD and queued for Finance.`,
      },
      rejected: {
        type: 'application_rejected',
        titleAr: 'تم رفض طلب التخفيض',
        titleEn: 'Discount Application Rejected',
        bodyAr: `نأسف لرفض الطلب ${appRow.reference_number}. السبب: ${rejection_reason}`,
        bodyEn: `Application ${appRow.reference_number} was rejected. Reason: ${rejection_reason}`,
      },
      cancelled: {
        type: 'application_cancelled',
        titleAr: 'تم إلغاء الطلب',
        titleEn: 'Application Cancelled',
        bodyAr: `تم إلغاء الطلب ${appRow.reference_number}.`,
        bodyEn: `Application ${appRow.reference_number} has been cancelled.`,
      },
    };

    const msg = notifMap[action];
    createNotification({
      userId: appRow.student_user_id,
      ...msg,
      relatedEntityType: 'application',
      relatedEntityId: id,
    });

    if (action === 'approved') {
      const finUsers = db.prepare(`SELECT id FROM users WHERE role = 'finance' AND is_active = 1`).all() as Array<{ id: number }>;
      for (const f of finUsers) {
        createNotification({
          userId: f.id,
          type: 'discount_ready',
          titleAr: 'تخفيض معتمد بانتظار التطبيق المالي',
          titleEn: 'Approved Discount Ready to Apply',
          bodyAr: `الطلب ${appRow.reference_number} معتمد بمبلغ ${finalDiscount.toLocaleString('en-US')} د.ع وبانتظار ترحيله للحسابات.`,
          bodyEn: `Approved application ${appRow.reference_number} (${finalDiscount.toLocaleString('en-US')} IQD) awaits ledger application.`,
          relatedEntityType: 'application',
          relatedEntityId: id,
        });
      }
    }
  });

  tx();
  res.json({ ok: true });
});

// ==========================================
// 4. FINANCE & STUDENT TUITION LEDGER
// ==========================================

app.get('/api/student/ledger', requireAuth, requireRole('student'), (req, res) => {
  const u = req.authUser!;
  const profile = db.prepare(`
    SELECT sp.*, c.name_ar as college_ar, c.name_en as college_en,
           d.name_ar as department_ar, d.name_en as department_en,
           ay.code as academic_year_code
    FROM student_profiles sp
    JOIN colleges c ON c.id = sp.college_id
    JOIN departments d ON d.id = sp.department_id
    JOIN academic_years ay ON ay.id = sp.academic_year_id
    WHERE sp.user_id = ?
  `).get(u.id);

  const payments = db.prepare(`
    SELECT tp.*, ay.code as academic_year_code
    FROM tuition_payments tp
    JOIN academic_years ay ON ay.id = tp.academic_year_id
    WHERE tp.student_user_id = ?
    ORDER BY tp.paid_at DESC
  `).all(u.id);

  const adjustments = db.prepare(`
    SELECT fa.*, ay.code as academic_year_code
    FROM financial_adjustments fa
    JOIN academic_years ay ON ay.id = fa.academic_year_id
    WHERE fa.student_user_id = ?
    ORDER BY fa.created_at DESC
  `).all(u.id);

  const installments = db.prepare(`
    SELECT * FROM installments WHERE student_user_id = ? ORDER BY installment_number ASC
  `).all(u.id);

  res.json({ profile, payments, adjustments, installments });
});

app.get('/api/installments', requireAuth, (req, res) => {
  const u = req.authUser!;
  const targetId = u.role === 'student' ? u.id : Number(req.query.studentUserId || 0);
  if (u.role === 'student') {
    res.json({ installments: db.prepare(`SELECT * FROM installments WHERE student_user_id = ? ORDER BY installment_number ASC`).all(u.id) });
    return;
  }
  if (!['finance', 'manager', 'admin'].includes(u.role)) {
    res.status(403).json({ error: 'Access denied' });
    return;
  }
  const rows = targetId
    ? db.prepare(`SELECT * FROM installments WHERE student_user_id = ? ORDER BY installment_number ASC`).all(targetId)
    : db.prepare(`
        SELECT ins.*, u.full_name_ar, u.full_name_en, sp.university_student_id
        FROM installments ins
        JOIN users u ON u.id = ins.student_user_id
        JOIN student_profiles sp ON sp.user_id = ins.student_user_id
        ORDER BY ins.due_date ASC, ins.student_user_id ASC LIMIT 120
      `).all();
  res.json({ installments: rows });
});

app.get('/api/finance/overview', requireAuth, requireRole('finance', 'manager', 'admin'), (req, res) => {
  const isDemoFilter = req.query.isDemo ? String(req.query.isDemo) : 'all';
  const demoClause = isDemoFilter === 'live' ? 'AND sa.is_demo = 0' : isDemoFilter === 'demo' ? 'AND sa.is_demo = 1' : '';
  const profDemoClause = isDemoFilter === 'live' ? 'WHERE sp.is_demo = 0' : isDemoFilter === 'demo' ? 'WHERE sp.is_demo = 1' : '';

  const pendingDiscounts = db.prepare(`
    SELECT sa.id, sa.reference_number, sa.student_user_id, sa.full_legal_name, sa.university_student_id,
           sa.status, sa.approved_discount_iqd, sa.discount_applied_to_ledger, sa.academic_year_id, sa.is_demo,
           p.category_ar, p.category_en, c.name_ar as college_ar, c.name_en as college_en
    FROM student_applications sa
    LEFT JOIN discount_policies p ON p.id = sa.policy_id
    LEFT JOIN colleges c ON c.id = sa.college_id
    WHERE sa.status IN ('approved', 'applied') ${demoClause}
    ORDER BY sa.discount_applied_to_ledger ASC, sa.updated_at DESC
  `).all();

  const studentAccounts = db.prepare(`
    SELECT sp.*, u.full_name_ar, u.full_name_en, u.email,
           c.name_ar as college_ar, c.name_en as college_en,
           d.name_ar as department_ar, d.name_en as department_en,
           ay.code as academic_year_code
    FROM student_profiles sp
    JOIN users u ON u.id = sp.user_id
    JOIN colleges c ON c.id = sp.college_id
    JOIN departments d ON d.id = sp.department_id
    JOIN academic_years ay ON ay.id = sp.academic_year_id
    ${profDemoClause}
    ORDER BY sp.is_demo ASC, sp.user_id ASC
  `).all();

  const recentPayments = db.prepare(`
    SELECT tp.*, u.full_name_ar, u.full_name_en, sp.university_student_id
    FROM tuition_payments tp
    JOIN users u ON u.id = tp.student_user_id
    JOIN student_profiles sp ON sp.user_id = tp.student_user_id
    ORDER BY tp.paid_at DESC LIMIT 30
  `).all();

  const recentAdjustments = db.prepare(`
    SELECT fa.*, u.full_name_ar, u.full_name_en, sp.university_student_id
    FROM financial_adjustments fa
    JOIN users u ON u.id = fa.student_user_id
    JOIN student_profiles sp ON sp.user_id = fa.student_user_id
    ORDER BY fa.created_at DESC LIMIT 30
  `).all();

  const installments = db.prepare(`
    SELECT ins.*, u.full_name_ar, u.full_name_en, sp.university_student_id
    FROM installments ins
    JOIN users u ON u.id = ins.student_user_id
    JOIN student_profiles sp ON sp.user_id = ins.student_user_id
    ${isDemoFilter === 'live' ? 'WHERE ins.is_demo = 0' : isDemoFilter === 'demo' ? 'WHERE ins.is_demo = 1' : ''}
    ORDER BY CASE ins.status WHEN 'overdue' THEN 0 WHEN 'partial' THEN 1 WHEN 'pending' THEN 2 ELSE 3 END, ins.due_date ASC
    LIMIT 60
  `).all();

  res.json({ pendingDiscounts, studentAccounts, recentPayments, recentAdjustments, installments });
});

app.post('/api/finance/applications/:id/apply-discount', requireAuth, requireRole('finance', 'admin'), (req, res) => {
  const id = Number(req.params.id);
  const u = req.authUser!;

  const tx = db.transaction(() => {
    const appRow = db.prepare(`SELECT * FROM student_applications WHERE id = ?`).get(id) as Record<string, any> | undefined;
    if (!appRow) throw new Error('Application not found');
    if (appRow.status !== 'approved') throw new Error('Application must be in approved status first');
    if (appRow.discount_applied_to_ledger) throw new Error('Discount already applied to student ledger');

    const profile = db.prepare(`SELECT * FROM student_profiles WHERE user_id = ?`).get(appRow.student_user_id) as Record<string, any> | undefined;
    if (!profile) throw new Error('Student financial profile not found');

    const maxAllowedDiscount = Math.max(0, profile.base_tuition_iqd - profile.paid_amount_iqd);
    const newDiscountTotal = Math.min(profile.base_tuition_iqd, Number(appRow.approved_discount_iqd), Math.max(profile.approved_discount_iqd, maxAllowedDiscount));

    db.prepare(`
      UPDATE student_profiles SET approved_discount_iqd = ? WHERE user_id = ?
    `).run(newDiscountTotal, appRow.student_user_id);

    // Distinct status transition: approved -> applied
    db.prepare(`
      UPDATE student_applications SET status = 'applied', discount_applied_to_ledger = 1, updated_at = datetime('now') WHERE id = ?
    `).run(id);

    db.prepare(`
      INSERT INTO financial_adjustments (student_user_id, application_id, academic_year_id, adjustment_type, amount_iqd, note, created_by)
      VALUES (?, ?, ?, 'discount_applied', ?, ?, ?)
    `).run(
      appRow.student_user_id,
      id,
      appRow.academic_year_id,
      newDiscountTotal,
      `تطبيق التخفيض المعتمد للطلب ${appRow.reference_number}`,
      u.id
    );

    // Rebalance unpaid installments cleanly so netTuition matches installment sum
    const netTuition = Math.max(0, Number(profile.base_tuition_iqd) - newDiscountTotal);
    const instRows = db.prepare(`SELECT * FROM installments WHERE student_user_id = ? ORDER BY installment_number ASC`).all(appRow.student_user_id) as Array<Record<string, any>>;
    if (instRows.length > 0) {
      let remainingTarget = Math.max(0, netTuition - Number(profile.paid_amount_iqd));
      const unpaidInsts = instRows.filter((i) => i.status !== 'paid');
      if (unpaidInsts.length > 0) {
        const share = Math.floor(remainingTarget / unpaidInsts.length);
        unpaidInsts.forEach((inst, idx) => {
          const remForThis = idx === unpaidInsts.length - 1 ? remainingTarget : share;
          remainingTarget -= remForThis;
          const newAmt = Number(inst.paid_iqd) + remForThis;
          const newSt = newAmt <= Number(inst.paid_iqd) ? 'paid' : Number(inst.paid_iqd) > 0 ? 'partial' : 'pending';
          db.prepare(`UPDATE installments SET amount_iqd = ?, status = ? WHERE id = ?`).run(newAmt, newSt, inst.id);
        });
      }
    }

    db.prepare(`
      INSERT INTO application_history (application_id, actor_user_id, action, from_status, to_status, note)
      VALUES (?, ?, 'discount_applied', 'approved', 'applied', ?)
    `).run(id, u.id, `تم ترحيل التخفيض بمبلغ ${newDiscountTotal.toLocaleString('en-US')} د.ع إلى الحساب المالي للطالب`);

    logActivity(u.id, u.role, 'APPLY_DISCOUNT_TO_LEDGER', 'student_applications', id, { amount_iqd: newDiscountTotal }, req.ip || '');

    createNotification({
      userId: appRow.student_user_id,
      type: 'discount_applied',
      titleAr: 'تم تفعيل التخفيض في حسابك المالي',
      titleEn: 'Discount Applied to Your Tuition Account',
      bodyAr: `تم خصم مبلغ ${newDiscountTotal.toLocaleString('en-US')} د.ع من القسط الدراسي للطلب ${appRow.reference_number}.`,
      bodyEn: `A discount of ${newDiscountTotal.toLocaleString('en-US')} IQD from ${appRow.reference_number} is now applied to your tuition balance.`,
      relatedEntityType: 'application',
      relatedEntityId: id,
    });
  });

  try {
    tx();
    res.json({ ok: true });
  } catch (e: any) {
    res.status(400).json({ error: e?.message || 'Failed to apply discount' });
  }
});

app.post('/api/finance/payments', requireAuth, requireRole('finance', 'admin'), (req, res) => {
  const u = req.authUser!;
  const { student_user_id, amount_iqd, payment_method, note } = req.body || {};
  const amount = Math.round(Number(amount_iqd || 0));
  if (!student_user_id || amount <= 0) {
    res.status(400).json({ error: 'Valid student_user_id and positive amount_iqd are required' });
    return;
  }

  const tx = db.transaction(() => {
    const profile = db.prepare(`SELECT * FROM student_profiles WHERE user_id = ?`).get(Number(student_user_id)) as Record<string, any> | undefined;
    if (!profile) throw new Error('Student profile not found');

    const remainingBalance = Math.max(0, Number(profile.base_tuition_iqd) - Number(profile.approved_discount_iqd) - Number(profile.paid_amount_iqd));
    if (amount > remainingBalance) {
      throw new Error(`Payment exceeds remaining tuition balance (${remainingBalance} IQD)`);
    }

    const receiptNumber = `PAY-2026-${crypto.randomInt(10000, 99999)}`;
    db.prepare(`
      INSERT INTO tuition_payments (student_user_id, academic_year_id, receipt_number, amount_iqd, payment_method, note, recorded_by)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      profile.user_id,
      profile.academic_year_id,
      receiptNumber,
      amount,
      String(payment_method || 'دفع نقدي — صندوق الكلية'),
      String(note || ''),
      u.id
    );

    db.prepare(`
      UPDATE student_profiles SET paid_amount_iqd = paid_amount_iqd + ? WHERE user_id = ?
    `).run(amount, profile.user_id);

    // Apply payment chronologically across unpaid installments
    let budget = amount;
    const unpaid = db.prepare(`SELECT * FROM installments WHERE student_user_id = ? AND status != 'paid' ORDER BY installment_number ASC`).all(profile.user_id) as Array<Record<string, any>>;
    for (const ins of unpaid) {
      if (budget <= 0) break;
      const due = Math.max(0, Number(ins.amount_iqd) - Number(ins.paid_iqd));
      const payHere = Math.min(due, budget);
      if (payHere > 0) {
        const nextPaid = Number(ins.paid_iqd) + payHere;
        const nextSt = nextPaid >= Number(ins.amount_iqd) ? 'paid' : 'partial';
        db.prepare(`UPDATE installments SET paid_iqd = ?, status = ? WHERE id = ?`).run(nextPaid, nextSt, ins.id);
        budget -= payHere;
      }
    }

    logActivity(u.id, u.role, 'RECORD_PAYMENT', 'tuition_payments', receiptNumber, { student_user_id: profile.user_id, amount_iqd: amount }, req.ip || '');

    createNotification({
      userId: profile.user_id,
      type: 'payment_recorded',
      titleAr: 'تم تسجيل دفعة مالية جديدة',
      titleEn: 'Tuition Payment Recorded',
      bodyAr: `تم استلام مبلغ ${amount.toLocaleString('en-US')} د.ع بموجب وصل القبض ${receiptNumber}.`,
      bodyEn: `Payment of ${amount.toLocaleString('en-US')} IQD recorded under receipt ${receiptNumber}.`,
      relatedEntityType: 'payment',
    });

    return receiptNumber;
  });

  try {
    const receiptNumber = tx();
    res.status(201).json({ ok: true, receiptNumber });
  } catch (e: any) {
    res.status(400).json({ error: e?.message || 'Failed to record payment' });
  }
});

app.post('/api/finance/installments/:id/pay', requireAuth, requireRole('finance', 'admin'), (req, res) => {
  const instId = Number(req.params.id);
  const u = req.authUser!;
  const amount = Math.round(Number(req.body?.amount_iqd || 0));
  const paymentMethod = String(req.body?.payment_method || 'دفع قسط — صندوق الكلية');

  if (amount <= 0) {
    res.status(400).json({ error: 'Positive amount_iqd is required' });
    return;
  }

  const tx = db.transaction(() => {
    const ins = db.prepare(`SELECT * FROM installments WHERE id = ?`).get(instId) as Record<string, any> | undefined;
    if (!ins) throw new Error('Installment not found');

    const instRemaining = Math.max(0, Number(ins.amount_iqd) - Number(ins.paid_iqd));
    if (amount > instRemaining) {
      throw new Error(`Amount exceeds installment remaining due (${instRemaining} IQD)`);
    }

    const receiptNumber = `INS-2026-${crypto.randomInt(10000, 99999)}`;
    const nextPaid = Number(ins.paid_iqd) + amount;
    const nextStatus = nextPaid >= Number(ins.amount_iqd) ? 'paid' : 'partial';

    db.prepare(`UPDATE installments SET paid_iqd = ?, status = ? WHERE id = ?`).run(nextPaid, nextStatus, instId);
    db.prepare(`UPDATE student_profiles SET paid_amount_iqd = paid_amount_iqd + ? WHERE user_id = ?`).run(amount, ins.student_user_id);

    db.prepare(`
      INSERT INTO tuition_payments (student_user_id, academic_year_id, receipt_number, amount_iqd, payment_method, note, recorded_by)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(ins.student_user_id, ins.academic_year_id, receiptNumber, amount, paymentMethod, `تسديد ${ins.title_ar}`, u.id);

    logActivity(u.id, u.role, 'PAY_INSTALLMENT', 'installments', instId, { receiptNumber, amount_iqd: amount }, req.ip || '');

    createNotification({
      userId: ins.student_user_id,
      type: 'payment_recorded',
      titleAr: 'تم تسديد دفعة من القسط الدراسي',
      titleEn: 'Installment Payment Recorded',
      bodyAr: `تم استلام مبلغ ${amount.toLocaleString('en-US')} د.ع عن (${ins.title_ar}) بموجب الوصل ${receiptNumber}.`,
      bodyEn: `Recorded ${amount.toLocaleString('en-US')} IQD for ${ins.title_en} (Receipt ${receiptNumber}).`,
      relatedEntityType: 'payment',
    });

    return { receiptNumber, nextStatus };
  });

  try {
    res.status(201).json({ ok: true, ...tx() });
  } catch (e: any) {
    res.status(400).json({ error: e?.message || 'Installment payment failed' });
  }
});

app.post('/api/finance/adjustments', requireAuth, requireRole('finance', 'admin'), (req, res) => {
  const u = req.authUser!;
  const { student_user_id, adjustment_type, amount_iqd, note } = req.body || {};
  const amount = Math.round(Number(amount_iqd || 0));
  if (!student_user_id || !amount) {
    res.status(400).json({ error: 'student_user_id and non-zero amount_iqd are required' });
    return;
  }

  const tx = db.transaction(() => {
    const profile = db.prepare(`SELECT * FROM student_profiles WHERE user_id = ?`).get(Number(student_user_id)) as Record<string, any> | undefined;
    if (!profile) throw new Error('Student profile not found');

    const type = ['fee_waiver', 'manual_adjustment'].includes(adjustment_type) ? adjustment_type : 'manual_adjustment';
    db.prepare(`
      INSERT INTO financial_adjustments (student_user_id, academic_year_id, adjustment_type, amount_iqd, note, created_by)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(profile.user_id, profile.academic_year_id, type, amount, String(note || ''), u.id);

    const updatedDiscount = Math.max(0, Math.min(profile.base_tuition_iqd - profile.paid_amount_iqd, profile.approved_discount_iqd + amount));
    db.prepare(`UPDATE student_profiles SET approved_discount_iqd = ? WHERE user_id = ?`).run(updatedDiscount, profile.user_id);

    logActivity(u.id, u.role, 'FINANCIAL_ADJUSTMENT', 'student_profiles', profile.user_id, { type, amount_iqd: amount, note }, req.ip || '');
  });

  try {
    tx();
    res.status(201).json({ ok: true });
  } catch (e: any) {
    res.status(400).json({ error: e?.message || 'Failed to apply adjustment' });
  }
});

// ==========================================
// 4B. REAL EXCEL EXPORT, IMPORT & DB BACKUP / RESTORE
// ==========================================

app.get('/api/reports/export.xlsx', requireAuth, requireRole('registration', 'finance', 'manager', 'admin'), async (req, res) => {
  const lang = req.query.lang === 'en' ? 'en' : 'ar';
  const includeDemo = req.query.includeDemo !== '0';
  logActivity(req.authUser!.id, req.authUser!.role, 'EXPORT_EXCEL', 'reports', 'xlsx', { lang, includeDemo }, req.ip || '');
  await exportApplicationsExcel(res, lang, includeDemo);
});

app.get('/api/admin/import/template.xlsx', requireAuth, requireRole('admin'), async (_req, res) => {
  await generateImportTemplateExcel(res);
});

app.post('/api/admin/import/preview', requireAuth, requireRole('admin'), excelOrDbUpload.single('file'), async (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'Please upload an .xlsx Excel file' });
    return;
  }
  const ext = path.extname(req.file.originalname).toLowerCase();
  if (ext !== '.xlsx') {
    res.status(400).json({ error: 'Only .xlsx Excel workbooks are supported' });
    return;
  }
  try {
    const rows = await parseAndValidateExcelImport(req.file.buffer);
    const valid = rows.filter((r) => r.valid).length;
    res.json({
      filename: req.file.originalname,
      rows,
      summary: { total: rows.length, valid, invalid: rows.length - valid },
    });
  } catch (e: any) {
    res.status(400).json({ error: e?.message || 'Could not parse Excel file' });
  }
});

app.post('/api/admin/import/commit', requireAuth, requireRole('admin'), excelOrDbUpload.single('file'), async (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'Please upload the validated .xlsx Excel file' });
    return;
  }
  try {
    const rows = await parseAndValidateExcelImport(req.file.buffer);
    const validRows = rows.filter((r) => r.valid);
    const failedRows = rows.filter((r) => !r.valid);

    if (validRows.length === 0) {
      res.status(400).json({ error: 'No valid rows available to import', failedRows });
      return;
    }

    const defaultPassHash = hashPassword('Warith@2026');
    const tx = db.transaction(() => {
      let importedCount = 0;
      for (const r of validRows) {
        const uname = r.university_student_id.toLowerCase().replace(/[^a-z0-9_-]/g, '');
        const email = r.email || `${uname}@student.uowa.local`;
        const uRes = db.prepare(`
          INSERT INTO users (username, email, password_hash, role, full_name_ar, full_name_en, phone, is_active, verification_status, is_demo)
          VALUES (?, ?, ?, 'student', ?, ?, ?, 1, 'verified', 0)
        `).run(uname, email, defaultPassHash, r.full_name_ar, r.full_name_en, r.phone);
        const userId = uRes.lastInsertRowid as number;

        const progRow = db.prepare(`SELECT id FROM academic_programs WHERE college_id = ? AND department_id = ? LIMIT 1`).get(
          r.resolvedCollegeId,
          r.resolvedDepartmentId
        ) as { id: number } | undefined;

        db.prepare(`
          INSERT INTO student_profiles (
            user_id, university_student_id, national_id, college_id, department_id, program_id,
            academic_stage, study_type, admission_channel, academic_year_id,
            base_tuition_iqd, approved_discount_iqd, paid_amount_iqd, is_demo, data_classification
          ) VALUES (?, ?, '', ?, ?, ?, ?, ?, 'استيراد Excel رسمي', ?, ?, 0, 0, 0, 'LIVE DATA')
        `).run(
          userId,
          r.university_student_id,
          r.resolvedCollegeId,
          r.resolvedDepartmentId,
          progRow?.id || null,
          r.academic_stage,
          r.study_type,
          r.resolvedYearId,
          r.base_tuition_iqd
        );

        const q1 = Math.round(r.base_tuition_iqd * 0.4);
        const q2 = Math.round(r.base_tuition_iqd * 0.3);
        const q3 = Math.max(0, r.base_tuition_iqd - q1 - q2);
        [
          { n: 1, ar: 'القسط الأول', en: 'Installment 1', amt: q1, due: '2026-10-15' },
          { n: 2, ar: 'القسط الثاني', en: 'Installment 2', amt: q2, due: '2027-01-15' },
          { n: 3, ar: 'القسط الثالث', en: 'Installment 3', amt: q3, due: '2027-04-15' },
        ].forEach((ins) => {
          db.prepare(`
            INSERT INTO installments (student_user_id, academic_year_id, installment_number, title_ar, title_en, amount_iqd, paid_iqd, due_date, status, is_demo)
            VALUES (?, ?, ?, ?, ?, ?, 0, ?, 'pending', 0)
          `).run(userId, r.resolvedYearId, ins.n, ins.ar, ins.en, ins.amt, ins.due);
        });

        importedCount++;
      }

      db.prepare(`
        INSERT INTO import_logs (imported_by, filename, total_rows, imported_rows, failed_rows, details_json)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        req.authUser!.id,
        req.file!.originalname,
        rows.length,
        importedCount,
        failedRows.length,
        JSON.stringify(failedRows.map((f) => ({ row: f.rowNumber, id: f.university_student_id, errors: f.errors })))
      );

      logActivity(req.authUser!.id, 'admin', 'IMPORT_EXCEL_STUDENTS', 'import_logs', req.file!.originalname, {
        imported: importedCount,
        failed: failedRows.length,
      }, req.ip || '');

      return importedCount;
    });

    const imported = tx();
    res.status(201).json({ ok: true, imported, failed: failedRows.length, failedRows });
  } catch (e: any) {
    res.status(400).json({ error: e?.message || 'Excel import commit failed' });
  }
});

app.get('/api/admin/backup', requireAuth, requireRole('admin'), async (req, res) => {
  const backupName = `unifees-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
  const tmpPath = path.resolve(process.cwd(), 'data', backupName);
  try {
    await db.backup(tmpPath);
    logActivity(req.authUser!.id, 'admin', 'DATABASE_BACKUP', 'database', backupName, {}, req.ip || '');
    res.download(tmpPath, backupName, () => {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    });
  } catch (e: any) {
    if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    res.status(500).json({ error: e?.message || 'Backup failed' });
  }
});

app.post('/api/admin/restore', requireAuth, requireRole('admin'), excelOrDbUpload.single('file'), async (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'SQLite .db backup file is required' });
    return;
  }
  const magic = req.file.buffer.subarray(0, 16).toString('utf-8');
  if (!magic.startsWith('SQLite format 3')) {
    res.status(400).json({ error: 'Invalid SQLite database file signature' });
    return;
  }

  const safetyBackup = path.resolve(process.cwd(), 'data', `pre-restore-safety-${Date.now()}.db`);
  const tmpRestorePath = path.resolve(process.cwd(), 'data', `restore-upload-${Date.now()}.db`);

  try {
    await db.backup(safetyBackup);
    fs.writeFileSync(tmpRestorePath, req.file.buffer);

    const srcDb = new Database(tmpRestorePath, { readonly: true });
    const srcTables = (srcDb.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`).all() as Array<{ name: string }>).map((t) => t.name);
    if (!srcTables.includes('users') || !srcTables.includes('colleges') || !srcTables.includes('student_applications')) {
      srcDb.close();
      throw new Error('Uploaded SQLite file does not contain required UniFees tables');
    }

    const orderedTables = [
      'academic_years', 'colleges', 'departments', 'academic_programs',
      'support_departments', 'users', 'student_profiles',
      'discount_policies', 'discount_policy_versions', 'document_requirements',
      'student_applications', 'application_documents', 'application_history', 'application_versions',
      'tuition_payments', 'financial_adjustments', 'installments',
      'chatbot_knowledge', 'chatbot_feedback',
      'support_tickets', 'support_messages', 'support_assignments',
      'notifications', 'employee_activity_logs', 'import_logs',
    ];

    db.pragma('foreign_keys = OFF');
    const restoreTx = db.transaction(() => {
      for (const tbl of [...orderedTables].reverse()) {
        if (srcTables.includes(tbl)) {
          db.prepare(`DELETE FROM ${tbl}`).run();
        }
      }
      for (const tbl of orderedTables) {
        if (!srcTables.includes(tbl)) continue;
        const rows = srcDb.prepare(`SELECT * FROM ${tbl}`).all() as Array<Record<string, any>>;
        if (rows.length === 0) continue;
        const destCols = new Set(
          (db.prepare(`PRAGMA table_info(${tbl})`).all() as Array<{ name: string }>).map((c) => c.name)
        );
        const cols = Object.keys(rows[0]).filter((c) => destCols.has(c));
        const placeholders = cols.map(() => '?').join(', ');
        const stmt = db.prepare(`INSERT INTO ${tbl} (${cols.join(', ')}) VALUES (${placeholders})`);
        for (const r of rows) {
          stmt.run(...cols.map((c) => r[c]));
        }
      }
    });
    restoreTx();
    srcDb.close();
    db.pragma('foreign_keys = ON');

    logActivity(req.authUser!.id, 'admin', 'DATABASE_RESTORE', 'database', req.file.originalname, { safetyBackup: path.basename(safetyBackup) }, req.ip || '');
    if (fs.existsSync(tmpRestorePath)) fs.unlinkSync(tmpRestorePath);
    res.json({ ok: true, safetyBackup: path.basename(safetyBackup) });
  } catch (e: any) {
    db.pragma('foreign_keys = ON');
    if (fs.existsSync(tmpRestorePath)) fs.unlinkSync(tmpRestorePath);
    res.status(400).json({ error: e?.message || 'Database restore failed' });
  }
});

// ==========================================
// 5. INTELLIGENT CHATBOT & KNOWLEDGE BASE
// ==========================================

app.post('/api/chatbot/ask', chatbotLimiter, async (req, res) => {
  const question = String(req.body?.question || '').trim();
  const history = Array.isArray(req.body?.history) ? req.body.history : [];
  if (!question) {
    res.status(400).json({ error: 'Question cannot be empty' });
    return;
  }
  const user = parseOptionalAuthUser(req);
  const response = await askUniFeesAssistant(question, history, user);
  res.json(response);
});

app.post('/api/chatbot/feedback', requireAuth, (req, res) => {
  const { session_id, question_text, answer_text, helpful, comment } = req.body || {};
  db.prepare(`
    INSERT INTO chatbot_feedback (user_id, session_id, question_text, answer_text, helpful, comment)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    req.authUser!.id,
    String(session_id || 'default'),
    String(question_text || ''),
    String(answer_text || ''),
    helpful ? 1 : 0,
    String(comment || '')
  );
  res.status(201).json({ ok: true });
});

app.get('/api/knowledge', (req, res) => {
  const user = parseOptionalAuthUser(req);
  const articles = user?.role === 'admin'
    ? db.prepare(`SELECT * FROM chatbot_knowledge ORDER BY id ASC`).all()
    : db.prepare(`SELECT * FROM chatbot_knowledge WHERE is_active = 1 ORDER BY id ASC`).all();
  res.json({ articles });
});

app.post('/api/admin/knowledge', requireAuth, requireRole('admin'), (req, res) => {
  const b = req.body || {};
  if (!b.title_ar || !b.title_en || !b.content_ar || !b.content_en) {
    res.status(400).json({ error: 'Titles and contents in Arabic & English are required' });
    return;
  }
  const slug = String(b.slug || `kb-${Date.now()}`).trim().toLowerCase().replace(/[^a-z0-9-]/g, '-');
  const info = db.prepare(`
    INSERT INTO chatbot_knowledge (
      slug, category, title_ar, title_en, content_ar, content_en, keywords_ar, keywords_en,
      policy_reference, source_url, is_active, updated_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `).run(
    slug,
    String(b.category || 'general'),
    String(b.title_ar),
    String(b.title_en),
    String(b.content_ar),
    String(b.content_en),
    String(b.keywords_ar || ''),
    String(b.keywords_en || ''),
    String(b.policy_reference || ''),
    String(b.source_url || ''),
    req.authUser!.id
  );
  logActivity(req.authUser!.id, 'admin', 'CREATE_KB_ARTICLE', 'chatbot_knowledge', String(info.lastInsertRowid), { slug }, req.ip || '');
  res.status(201).json({ id: info.lastInsertRowid });
});

app.put('/api/admin/knowledge/:id', requireAuth, requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const b = req.body || {};
  db.prepare(`
    UPDATE chatbot_knowledge
    SET category = COALESCE(?, category),
        title_ar = COALESCE(?, title_ar),
        title_en = COALESCE(?, title_en),
        content_ar = COALESCE(?, content_ar),
        content_en = COALESCE(?, content_en),
        keywords_ar = COALESCE(?, keywords_ar),
        keywords_en = COALESCE(?, keywords_en),
        policy_reference = COALESCE(?, policy_reference),
        source_url = COALESCE(?, source_url),
        is_active = COALESCE(?, is_active),
        updated_by = ?,
        updated_at = datetime('now')
    WHERE id = ?
  `).run(
    b.category ?? null,
    b.title_ar ?? null,
    b.title_en ?? null,
    b.content_ar ?? null,
    b.content_en ?? null,
    b.keywords_ar ?? null,
    b.keywords_en ?? null,
    b.policy_reference ?? null,
    b.source_url ?? null,
    b.is_active === undefined ? null : (b.is_active ? 1 : 0),
    req.authUser!.id,
    id
  );
  logActivity(req.authUser!.id, 'admin', 'UPDATE_KB_ARTICLE', 'chatbot_knowledge', id, {}, req.ip || '');
  res.json({ ok: true });
});

app.delete('/api/admin/knowledge/:id', requireAuth, requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  db.prepare(`DELETE FROM chatbot_knowledge WHERE id = ?`).run(id);
  logActivity(req.authUser!.id, 'admin', 'DELETE_KB_ARTICLE', 'chatbot_knowledge', id, {}, req.ip || '');
  res.json({ ok: true });
});

// ==========================================
// 6. HUMAN AGENT HANDOFF & SUPPORT TICKETS
// ==========================================

app.get('/api/tickets', requireAuth, (req, res) => {
  const u = req.authUser!;
  const status = req.query.status ? String(req.query.status) : null;
  const dept = req.query.department ? String(req.query.department) : null;
  const search = req.query.search ? `%${String(req.query.search).trim()}%` : null;

  let sql = `
    SELECT st.*,
           sd.name_ar as dept_name_ar, sd.name_en as dept_name_en,
           stu.full_name_ar as student_name_ar, stu.full_name_en as student_name_en,
           sp.university_student_id,
           asn.full_name_ar as assigned_name_ar, asn.full_name_en as assigned_name_en
    FROM support_tickets st
    JOIN support_departments sd ON sd.code = st.department_code
    JOIN users stu ON stu.id = st.student_user_id
    LEFT JOIN student_profiles sp ON sp.user_id = st.student_user_id
    LEFT JOIN users asn ON asn.id = st.assigned_to
    WHERE 1=1
  `;
  const params: unknown[] = [];

  if (u.role === 'student') {
    sql += ` AND st.student_user_id = ?`;
    params.push(u.id);
  } else if (u.role === 'registration') {
    sql += ` AND st.department_code IN ('registration', 'student_affairs', 'college_admin', 'general')`;
  } else if (u.role === 'finance') {
    sql += ` AND st.department_code = 'finance'`;
  } else if (u.role === 'manager') {
    // Manager sees department and escalated tickets across portal
  } else if (u.role === 'support' && u.department_code) {
    // Support agent can see their department OR unassigned waiting tickets in student_affairs/technical
    sql += ` AND (st.department_code = ? OR st.assigned_to = ? OR st.assigned_to IS NULL)`;
    params.push(u.department_code, u.id);
  }

  if (status && status !== 'all') {
    sql += ` AND st.status = ?`;
    params.push(status);
  }
  if (dept && dept !== 'all') {
    sql += ` AND st.department_code = ?`;
    params.push(dept);
  }
  if (search) {
    sql += ` AND (st.ticket_number LIKE ? OR st.subject LIKE ? OR stu.full_name_ar LIKE ? OR st.related_application_ref LIKE ?)`;
    params.push(search, search, search, search);
  }

  sql += ` ORDER BY CASE st.status WHEN 'waiting' THEN 0 WHEN 'assigned' THEN 1 WHEN 'in_progress' THEN 2 ELSE 3 END, st.updated_at DESC`;

  const tickets = db.prepare(sql).all(...params);
  res.json({ tickets });
});

app.post('/api/tickets', requireAuth, requireRole('student'), uploadLimiter, upload.single('attachment'), (req, res) => {
  const u = req.authUser!;
  const department_code = String(req.body?.department_code || 'registration');
  const subject = String(req.body?.subject || '').trim();
  const description = String(req.body?.description || '').trim();
  const priority = ['low', 'normal', 'high', 'urgent'].includes(req.body?.priority) ? req.body.priority : 'normal';
  const related_application_ref = String(req.body?.related_application_ref || '').trim();
  const chatbotTranscript = req.body?.chatbot_transcript_json ? String(req.body.chatbot_transcript_json) : '[]';

  if (!subject || !description) {
    res.status(400).json({ error: 'Subject and issue description are required' });
    return;
  }

  const deptExists = db.prepare(`SELECT code, name_ar, name_en FROM support_departments WHERE code = ?`).get(department_code) as
    | { code: string; name_ar: string; name_en: string }
    | undefined;
  if (!deptExists) {
    res.status(400).json({ error: 'Invalid support department' });
    return;
  }

  let savedFile: { storedFilename: string; originalName: string; mime: string; size: number } | null = null;
  if (req.file) {
    const check = validateFileBuffer(req.file.buffer, req.file.originalname, req.file.mimetype);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    const { storedFilename } = saveValidatedFile(req.file.buffer, check.ext);
    savedFile = {
      storedFilename,
      originalName: req.file.originalname,
      mime: req.file.mimetype,
      size: req.file.size,
    };
  }

  const tx = db.transaction(() => {
    let relatedAppId: number | null = null;
    if (related_application_ref) {
      const appMatch = db.prepare(`
        SELECT id FROM student_applications WHERE reference_number = ? AND student_user_id = ?
      `).get(related_application_ref, u.id) as { id: number } | undefined;
      if (appMatch) relatedAppId = appMatch.id;
    }

    const ticketNum = `TKT-2026-${crypto.randomInt(1000, 9999)}`;
    const tInfo = db.prepare(`
      INSERT INTO support_tickets (
        ticket_number, student_user_id, department_code, related_application_id, related_application_ref,
        subject, description, status, priority, chatbot_transcript_json, unread_for_student, unread_for_staff
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'waiting', ?, ?, 0, 1)
    `).run(ticketNum, u.id, department_code, relatedAppId, related_application_ref, subject, description, priority, chatbotTranscript);

    const ticketId = tInfo.lastInsertRowid as number;

    db.prepare(`
      INSERT INTO support_messages (
        ticket_id, sender_user_id, sender_role, message_text, is_internal_note,
        attachment_filename, attachment_stored_name, attachment_mime, attachment_size
      ) VALUES (?, ?, 'student', ?, 0, ?, ?, ?, ?)
    `).run(
      ticketId,
      u.id,
      description,
      savedFile?.originalName || null,
      savedFile?.storedFilename || null,
      savedFile?.mime || null,
      savedFile?.size || null
    );

    // Notify department employees
    const deptStaff = db.prepare(`
      SELECT id FROM users WHERE is_active = 1 AND (department_code = ? OR role = 'admin')
    `).all(department_code) as Array<{ id: number }>;
    for (const s of deptStaff) {
      createNotification({
        userId: s.id,
        type: 'ticket_created',
        titleAr: `تذكرة دعم جديدة (${deptExists.name_ar})`,
        titleEn: `New Support Ticket (${deptExists.name_en})`,
        bodyAr: `تذكرة رقم ${ticketNum}: ${subject}`,
        bodyEn: `Ticket ${ticketNum}: ${subject}`,
        relatedEntityType: 'ticket',
        relatedEntityId: ticketId,
      });
    }

    return { ticketId, ticketNumber: ticketNum };
  });

  const out = tx();
  res.status(201).json(out);
});

app.get('/api/tickets/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const u = req.authUser!;

  const ticket = db.prepare(`
    SELECT st.*,
           sd.name_ar as dept_name_ar, sd.name_en as dept_name_en,
           stu.full_name_ar as student_name_ar, stu.full_name_en as student_name_en, stu.email as student_email, stu.phone as student_phone,
           sp.university_student_id, sp.academic_stage, sp.study_type,
           c.name_ar as college_ar, c.name_en as college_en,
           asn.full_name_ar as assigned_name_ar, asn.full_name_en as assigned_name_en
    FROM support_tickets st
    JOIN support_departments sd ON sd.code = st.department_code
    JOIN users stu ON stu.id = st.student_user_id
    LEFT JOIN student_profiles sp ON sp.user_id = st.student_user_id
    LEFT JOIN colleges c ON c.id = sp.college_id
    LEFT JOIN users asn ON asn.id = st.assigned_to
    WHERE st.id = ?
  `).get(id) as Record<string, any> | undefined;

  if (!ticket) {
    res.status(404).json({ error: 'Ticket not found' });
    return;
  }
  if (u.role === 'student' && ticket.student_user_id !== u.id) {
    res.status(403).json({ error: 'Access denied' });
    return;
  }

  // Mark read for viewer
  if (u.role === 'student' && ticket.unread_for_student) {
    db.prepare(`UPDATE support_tickets SET unread_for_student = 0 WHERE id = ?`).run(id);
  } else if (u.role !== 'student' && ticket.unread_for_staff) {
    db.prepare(`UPDATE support_tickets SET unread_for_staff = 0 WHERE id = ?`).run(id);
  }

  //CRITICAL PRIVACY RULE: Students NEVER see internal notes!
  const msgSql = u.role === 'student'
    ? `SELECT sm.id, sm.ticket_id, sm.sender_user_id, sm.sender_role, sm.message_text, sm.is_internal_note,
              sm.attachment_filename, sm.attachment_mime, sm.attachment_size, sm.created_at,
              u.full_name_ar as sender_name_ar, u.full_name_en as sender_name_en
       FROM support_messages sm JOIN users u ON u.id = sm.sender_user_id
       WHERE sm.ticket_id = ? AND sm.is_internal_note = 0 ORDER BY sm.created_at ASC, sm.id ASC`
    : `SELECT sm.id, sm.ticket_id, sm.sender_user_id, sm.sender_role, sm.message_text, sm.is_internal_note,
              sm.attachment_filename, sm.attachment_mime, sm.attachment_size, sm.created_at,
              u.full_name_ar as sender_name_ar, u.full_name_en as sender_name_en
       FROM support_messages sm JOIN users u ON u.id = sm.sender_user_id
       WHERE sm.ticket_id = ? ORDER BY sm.created_at ASC, sm.id ASC`;

  const messages = db.prepare(msgSql).all(id);
  const assignments = u.role === 'student'
    ? []
    : db.prepare(`
        SELECT sa.*, u.full_name_ar as by_name_ar, u.full_name_en as by_name_en
        FROM support_assignments sa JOIN users u ON u.id = sa.assigned_by
        WHERE sa.ticket_id = ? ORDER BY sa.created_at DESC
      `).all(id);

  // Authorized staff list for assignment/transfer
  const staffList = u.role === 'student'
    ? []
    : db.prepare(`SELECT id, full_name_ar, full_name_en, role, department_code FROM users WHERE role != 'student' AND is_active = 1`).all();

  res.json({ ticket, messages, assignments, staffList });
});

app.post('/api/tickets/:id/messages', requireAuth, uploadLimiter, upload.single('attachment'), (req, res) => {
  const id = Number(req.params.id);
  const u = req.authUser!;
  const messageText = String(req.body?.message_text || '').trim();
  const isInternalNote = u.role !== 'student' && (req.body?.is_internal_note === 'true' || req.body?.is_internal_note === true);

  if (!messageText && !req.file) {
    res.status(400).json({ error: 'Message text or attachment is required' });
    return;
  }

  const ticket = db.prepare(`SELECT * FROM support_tickets WHERE id = ?`).get(id) as Record<string, any> | undefined;
  if (!ticket) {
    res.status(404).json({ error: 'Ticket not found' });
    return;
  }
  if (u.role === 'student' && ticket.student_user_id !== u.id) {
    res.status(403).json({ error: 'Access denied' });
    return;
  }

  let savedFile: { storedFilename: string; originalName: string; mime: string; size: number } | null = null;
  if (req.file) {
    const check = validateFileBuffer(req.file.buffer, req.file.originalname, req.file.mimetype);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    const { storedFilename } = saveValidatedFile(req.file.buffer, check.ext);
    savedFile = {
      storedFilename,
      originalName: req.file.originalname,
      mime: req.file.mimetype,
      size: req.file.size,
    };
  }

  const tx = db.transaction(() => {
    const ins = db.prepare(`
      INSERT INTO support_messages (
        ticket_id, sender_user_id, sender_role, message_text, is_internal_note,
        attachment_filename, attachment_stored_name, attachment_mime, attachment_size
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      u.id,
      u.role,
      messageText || '[مرفق]',
      isInternalNote ? 1 : 0,
      savedFile?.originalName || null,
      savedFile?.storedFilename || null,
      savedFile?.mime || null,
      savedFile?.size || null
    );

    if (u.role !== 'student' && !isInternalNote) {
      const nextStatus = ticket.status === 'waiting' || ticket.status === 'assigned' ? 'in_progress' : ticket.status;
      db.prepare(`
        UPDATE support_tickets
        SET status = ?,
            assigned_to = COALESCE(assigned_to, ?),
            first_response_at = COALESCE(first_response_at, datetime('now')),
            unread_for_student = 1,
            unread_for_staff = 0,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(nextStatus, u.id, id);

      createNotification({
        userId: ticket.student_user_id,
        type: 'employee_reply',
        titleAr: 'رد جديد من موظف الجامعة',
        titleEn: 'New Employee Response Received',
        bodyAr: `أجاب ${u.full_name_ar} على تذكرتك رقم ${ticket.ticket_number}.`,
        bodyEn: `${u.full_name_en} replied to your support ticket ${ticket.ticket_number}.`,
        relatedEntityType: 'ticket',
        relatedEntityId: id,
      });
    } else if (u.role === 'student') {
      const reopenedStatus = ticket.status === 'resolved' ? 'in_progress' : ticket.status;
      db.prepare(`
        UPDATE support_tickets
        SET status = ?, unread_for_staff = 1, unread_for_student = 0, updated_at = datetime('now')
        WHERE id = ?
      `).run(reopenedStatus, id);

      if (ticket.assigned_to) {
        createNotification({
          userId: ticket.assigned_to,
          type: 'student_reply',
          titleAr: 'رسالة جديدة من الطالب',
          titleEn: 'New Student Message',
          bodyAr: `أضاف الطالب رداً في التذكرة ${ticket.ticket_number}.`,
          bodyEn: `Student replied on ticket ${ticket.ticket_number}.`,
          relatedEntityType: 'ticket',
          relatedEntityId: id,
        });
      }
    }

    if (u.role !== 'student') {
      logActivity(u.id, u.role, isInternalNote ? 'TICKET_INTERNAL_NOTE' : 'TICKET_REPLY', 'support_tickets', id, { ticket_number: ticket.ticket_number }, req.ip || '');
    }

    return ins.lastInsertRowid;
  });

  const messageId = tx();
  res.status(201).json({ ok: true, messageId });
});

app.get('/api/tickets/attachments/:messageId', requireAuth, (req, res) => {
  const messageId = Number(req.params.messageId);
  const u = req.authUser!;

  const msg = db.prepare(`
    SELECT sm.*, st.student_user_id
    FROM support_messages sm
    JOIN support_tickets st ON st.id = sm.ticket_id
    WHERE sm.id = ?
  `).get(messageId) as Record<string, any> | undefined;

  if (!msg || !msg.attachment_stored_name) {
    res.status(404).json({ error: 'Attachment not found' });
    return;
  }
  if (u.role === 'student' && (msg.student_user_id !== u.id || msg.is_internal_note)) {
    res.status(403).json({ error: 'Access denied' });
    return;
  }

  const filePath = resolveSafeUploadPath(msg.attachment_stored_name);
  if (!filePath) {
    res.status(404).json({ error: 'File missing on disk' });
    return;
  }

  res.setHeader('Content-Type', msg.attachment_mime || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(msg.attachment_filename || 'attachment')}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(filePath);
});

app.post('/api/tickets/:id/assign', requireAuth, requireRole('registration', 'finance', 'manager', 'support', 'admin'), (req, res) => {
  const id = Number(req.params.id);
  const u = req.authUser!;
  const targetUserId = req.body?.assigned_to ? Number(req.body.assigned_to) : u.id;

  const ticket = db.prepare(`SELECT * FROM support_tickets WHERE id = ?`).get(id) as Record<string, any> | undefined;
  if (!ticket) {
    res.status(404).json({ error: 'Ticket not found' });
    return;
  }

  const tx = db.transaction(() => {
    const nextStatus = ticket.status === 'waiting' ? 'assigned' : ticket.status;
    db.prepare(`
      UPDATE support_tickets SET assigned_to = ?, status = ?, updated_at = datetime('now') WHERE id = ?
    `).run(targetUserId, nextStatus, id);

    db.prepare(`
      INSERT INTO support_assignments (ticket_id, from_department, to_department, assigned_by, assigned_to, note)
      VALUES (?, ?, ?, ?, ?, 'تم استلام / إسناد التذكرة')
    `).run(id, ticket.department_code, ticket.department_code, u.id, targetUserId);

    logActivity(u.id, u.role, 'ASSIGN_TICKET', 'support_tickets', id, { assigned_to: targetUserId }, req.ip || '');
  });

  tx();
  res.json({ ok: true });
});

app.post('/api/tickets/:id/transfer', requireAuth, requireRole('registration', 'finance', 'manager', 'support', 'admin'), (req, res) => {
  const id = Number(req.params.id);
  const u = req.authUser!;
  const { to_department, note } = req.body || {};

  const dept = db.prepare(`SELECT * FROM support_departments WHERE code = ?`).get(String(to_department || '')) as
    | { code: string; name_ar: string; name_en: string }
    | undefined;
  if (!dept) {
    res.status(400).json({ error: 'Target department does not exist' });
    return;
  }

  const ticket = db.prepare(`SELECT * FROM support_tickets WHERE id = ?`).get(id) as Record<string, any> | undefined;
  if (!ticket) {
    res.status(404).json({ error: 'Ticket not found' });
    return;
  }

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE support_tickets
      SET department_code = ?, assigned_to = NULL, status = 'waiting', unread_for_staff = 1, updated_at = datetime('now')
      WHERE id = ?
    `).run(dept.code, id);

    db.prepare(`
      INSERT INTO support_assignments (ticket_id, from_department, to_department, assigned_by, assigned_to, note)
      VALUES (?, ?, ?, ?, NULL, ?)
    `).run(id, ticket.department_code, dept.code, u.id, String(note || `تحويل إلى ${dept.name_ar}`));

    db.prepare(`
      INSERT INTO support_messages (ticket_id, sender_user_id, sender_role, message_text, is_internal_note)
      VALUES (?, ?, ?, ?, 0)
    `).run(id, u.id, u.role, `تم تحويل المحادثة إلى قسم ${dept.name_ar}${note ? ': ' + note : ''}`);

    createNotification({
      userId: ticket.student_user_id,
      type: 'ticket_status_changed',
      titleAr: 'تم تحويل تذكرة الدعم',
      titleEn: 'Support Ticket Transferred',
      bodyAr: `تم تحويل تذكرتك رقم ${ticket.ticket_number} إلى قسم ${dept.name_ar}.`,
      bodyEn: `Your ticket ${ticket.ticket_number} has been transferred to ${dept.name_en}.`,
      relatedEntityType: 'ticket',
      relatedEntityId: id,
    });

    logActivity(u.id, u.role, 'TRANSFER_TICKET', 'support_tickets', id, { from: ticket.department_code, to: dept.code }, req.ip || '');
  });

  tx();
  res.json({ ok: true });
});

app.post('/api/tickets/:id/status', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const u = req.authUser!;
  const nextStatus = String(req.body?.status || '');
  if (!['waiting', 'assigned', 'in_progress', 'resolved'].includes(nextStatus)) {
    res.status(400).json({ error: 'Invalid status' });
    return;
  }

  const ticket = db.prepare(`SELECT * FROM support_tickets WHERE id = ?`).get(id) as Record<string, any> | undefined;
  if (!ticket) {
    res.status(404).json({ error: 'Ticket not found' });
    return;
  }
  if (u.role === 'student' && ticket.student_user_id !== u.id) {
    res.status(403).json({ error: 'Access denied' });
    return;
  }
  if (u.role === 'student' && !['resolved', 'in_progress'].includes(nextStatus)) {
    res.status(403).json({ error: 'Students may only close or reopen their own tickets' });
    return;
  }

  db.prepare(`
    UPDATE support_tickets
    SET status = ?,
        resolved_at = CASE WHEN ? = 'resolved' THEN datetime('now') ELSE NULL END,
        updated_at = datetime('now')
    WHERE id = ?
  `).run(nextStatus, nextStatus, id);

  if (u.role !== 'student') {
    createNotification({
      userId: ticket.student_user_id,
      type: 'ticket_status_changed',
      titleAr: nextStatus === 'resolved' ? 'تم إغلاق التذكرة وحلها' : 'تم تحديث حالة التذكرة',
      titleEn: nextStatus === 'resolved' ? 'Support Ticket Resolved' : 'Ticket Status Updated',
      bodyAr: `أصبحت حالة التذكرة ${ticket.ticket_number}: ${nextStatus === 'resolved' ? 'مكتملة / محلولة' : 'قيد المتابعة'}.`,
      bodyEn: `Ticket ${ticket.ticket_number} status is now ${nextStatus}.`,
      relatedEntityType: 'ticket',
      relatedEntityId: id,
    });
    logActivity(u.id, u.role, 'UPDATE_TICKET_STATUS', 'support_tickets', id, { status: nextStatus }, req.ip || '');
  }

  res.json({ ok: true });
});

app.post('/api/tickets/:id/rate', requireAuth, requireRole('student'), (req, res) => {
  const id = Number(req.params.id);
  const rating = Number(req.body?.rating);
  const comment = String(req.body?.comment || '').trim();
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    res.status(400).json({ error: 'Rating must be between 1 and 5' });
    return;
  }
  const ticket = db.prepare(`SELECT student_user_id FROM support_tickets WHERE id = ?`).get(id) as { student_user_id: number } | undefined;
  if (!ticket || ticket.student_user_id !== req.authUser!.id) {
    res.status(403).json({ error: 'Access denied' });
    return;
  }

  db.prepare(`
    UPDATE support_tickets
    SET status = 'resolved', resolved_at = COALESCE(resolved_at, datetime('now')), rating = ?, rating_comment = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(rating, comment, id);

  res.json({ ok: true });
});

// ==========================================
// 7. NOTIFICATIONS & ROLE DASHBOARDS
// ==========================================

app.get('/api/notifications', requireAuth, (req, res) => {
  const notifications = db.prepare(`
    SELECT * FROM notifications WHERE user_id = ? ORDER BY is_read ASC, created_at DESC LIMIT 50
  `).all(req.authUser!.id);
  res.json({ notifications });
});

app.patch('/api/notifications/:id/read', requireAuth, (req, res) => {
  db.prepare(`UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?`).run(Number(req.params.id), req.authUser!.id);
  res.json({ ok: true });
});

app.post('/api/notifications/read-all', requireAuth, (req, res) => {
  db.prepare(`UPDATE notifications SET is_read = 1 WHERE user_id = ?`).run(req.authUser!.id);
  res.json({ ok: true });
});

app.get('/api/dashboards/summary', requireAuth, (req, res) => {
  const u = req.authUser!;

  if (u.role === 'student') {
    const profile = db.prepare(`
      SELECT sp.*, c.name_ar as college_ar, c.name_en as college_en, d.name_ar as department_ar, d.name_en as department_en,
             ap.program_name_ar, ap.program_name_en, ap.program_code,
             ay.code as academic_year_code
      FROM student_profiles sp
      JOIN colleges c ON c.id = sp.college_id
      JOIN departments d ON d.id = sp.department_id
      LEFT JOIN academic_programs ap ON ap.id = sp.program_id
      JOIN academic_years ay ON ay.id = sp.academic_year_id
      WHERE sp.user_id = ?
    `).get(u.id) as Record<string, any> | undefined;

    const latestApp = db.prepare(`
      SELECT sa.*, p.category_ar, p.category_en, ay.code as academic_year_code
      FROM student_applications sa
      LEFT JOIN discount_policies p ON p.id = sa.policy_id
      JOIN academic_years ay ON ay.id = sa.academic_year_id
      WHERE sa.student_user_id = ?
      ORDER BY sa.updated_at DESC LIMIT 1
    `).get(u.id) as Record<string, any> | undefined;

    const eligibility = latestApp ? evaluateApplicationEligibility(latestApp.id) : null;
    const installments = db.prepare(`
      SELECT * FROM installments WHERE student_user_id = ? ORDER BY installment_number ASC
    `).all(u.id);
    const openTickets = db.prepare(`
      SELECT st.*, sd.name_ar as dept_name_ar, sd.name_en as dept_name_en
      FROM support_tickets st JOIN support_departments sd ON sd.code = st.department_code
      WHERE st.student_user_id = ? AND st.status != 'resolved'
      ORDER BY st.updated_at DESC
    `).all(u.id);
    const recentNotifications = db.prepare(`
      SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 6
    `).all(u.id);

    res.json({
      profile,
      latestApp,
      installments,
      verificationStatus: u.verification_status || 'verified',
      verificationNote: u.verification_note || '',
      missingDocuments: eligibility?.missingDocuments || [],
      openTickets,
      recentNotifications,
    });
    return;
  }

  const isDemoFilter = req.query.isDemo ? String(req.query.isDemo) : 'all';
  const appDemoWhere = isDemoFilter === 'live' ? 'AND sa.is_demo = 0' : isDemoFilter === 'demo' ? 'AND sa.is_demo = 1' : '';
  const appDemoPlain = isDemoFilter === 'live' ? 'AND is_demo = 0' : isDemoFilter === 'demo' ? 'AND is_demo = 1' : '';
  const profDemoWhere = isDemoFilter === 'live' ? 'WHERE is_demo = 0' : isDemoFilter === 'demo' ? 'WHERE is_demo = 1' : '';

  // Staff, Manager & Admin shared + role-specific analytics
  const appCounts = db.prepare(`
    SELECT
      COUNT(*) as total,
      SUM(CASE WHEN status = 'submitted' THEN 1 ELSE 0 END) as new_submitted,
      SUM(CASE WHEN status IN ('under_review', 'verified', 'pending_approval', 'forwarded_approval') THEN 1 ELSE 0 END) as awaiting_verification,
      SUM(CASE WHEN status = 'needs_documents' THEN 1 ELSE 0 END) as incomplete_docs,
      SUM(CASE WHEN status IN ('approved', 'applied') THEN 1 ELSE 0 END) as approved,
      SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) as rejected,
      SUM(CASE WHEN status = 'approved' AND discount_applied_to_ledger = 0 THEN 1 ELSE 0 END) as approved_awaiting_finance,
      SUM(CASE WHEN (status = 'applied' OR (status = 'approved' AND discount_applied_to_ledger = 1)) THEN 1 ELSE 0 END) as discounts_applied
    FROM student_applications WHERE status != 'draft' ${appDemoPlain}
  `).get();

  const totalStudents = (db.prepare(`SELECT COUNT(*) as cnt FROM student_profiles ${profDemoWhere}`).get() as { cnt: number }).cnt;
  const totalColleges = (db.prepare(`SELECT COUNT(*) as cnt FROM colleges WHERE is_active = 1`).get() as { cnt: number }).cnt;
  const totalPrograms = (db.prepare(`SELECT COUNT(*) as cnt FROM academic_programs WHERE is_active = 1`).get() as { cnt: number }).cnt;
  const pendingVerificationAccounts = (db.prepare(`SELECT COUNT(*) as cnt FROM users WHERE role = 'student' AND verification_status IN ('pending_verification', 'needs_correction')`).get() as { cnt: number }).cnt;

  const byCategory = db.prepare(`
    SELECT p.category_ar, p.category_en,
           COUNT(sa.id) as application_count,
           COALESCE(SUM(CASE WHEN sa.status IN ('approved', 'applied') THEN sa.approved_discount_iqd ELSE 0 END), 0) as total_discount_iqd
    FROM discount_policies p
    LEFT JOIN student_applications sa ON sa.policy_id = p.id AND sa.status != 'draft' ${appDemoWhere}
    GROUP BY p.id
    ORDER BY application_count DESC
  `).all();

  const byCollege = db.prepare(`
    SELECT c.name_ar as college_ar, c.name_en as college_en,
           COUNT(sa.id) as application_count,
           SUM(CASE WHEN sa.status IN ('approved', 'applied') THEN 1 ELSE 0 END) as approved_count
    FROM colleges c
    LEFT JOIN student_applications sa ON sa.college_id = c.id AND sa.status != 'draft' ${appDemoWhere}
    GROUP BY c.id
    ORDER BY application_count DESC
  `).all();

  const byAcademicYear = db.prepare(`
    SELECT ay.code as year_code, ay.label_ar, ay.label_en,
           COUNT(sa.id) as application_count,
           COALESCE(SUM(CASE WHEN sa.status IN ('approved', 'applied') THEN sa.approved_discount_iqd ELSE 0 END), 0) as total_discount_iqd
    FROM academic_years ay
    LEFT JOIN student_applications sa ON sa.academic_year_id = ay.id AND sa.status != 'draft' ${appDemoWhere}
    GROUP BY ay.id
    ORDER BY ay.code DESC
  `).all();

  const monthlyStats = db.prepare(`
    SELECT substr(COALESCE(submitted_at, created_at), 1, 7) as month,
           COUNT(*) as count,
           SUM(CASE WHEN status IN ('approved', 'applied') THEN 1 ELSE 0 END) as approved_count
    FROM student_applications
    WHERE status != 'draft' ${appDemoPlain}
    GROUP BY month
    ORDER BY month ASC
  `).all();

  const departmentWorkload = db.prepare(`
    SELECT sd.code, sd.name_ar, sd.name_en,
           COUNT(st.id) as total_tickets,
           SUM(CASE WHEN st.status = 'waiting' THEN 1 ELSE 0 END) as waiting_count,
           SUM(CASE WHEN st.status IN ('assigned', 'in_progress') THEN 1 ELSE 0 END) as active_count,
           SUM(CASE WHEN st.status = 'resolved' THEN 1 ELSE 0 END) as resolved_count,
           ROUND(AVG(CASE WHEN st.first_response_at IS NOT NULL THEN (julianday(st.first_response_at) - julianday(st.created_at)) * 24 * 60 END), 1) as avg_first_response_mins
    FROM support_departments sd
    LEFT JOIN support_tickets st ON st.department_code = sd.code
    GROUP BY sd.code
  `).all();

  const employeePerformance = db.prepare(`
    SELECT u.id, u.full_name_ar, u.full_name_en, u.role, u.department_code,
           COUNT(DISTINCT st.id) as tickets_handled,
           ROUND(AVG(st.rating), 2) as avg_rating,
           ROUND(AVG(CASE WHEN st.first_response_at IS NOT NULL THEN (julianday(st.first_response_at) - julianday(st.created_at)) * 24 * 60 END), 1) as avg_response_mins
    FROM users u
    LEFT JOIN support_tickets st ON st.assigned_to = u.id
    WHERE u.role != 'student'
    GROUP BY u.id
  `).all();

  const financeTotals = db.prepare(`
    SELECT COALESCE(SUM(base_tuition_iqd), 0) as total_base_iqd,
           COALESCE(SUM(approved_discount_iqd), 0) as total_discount_iqd,
           COALESCE(SUM(paid_amount_iqd), 0) as total_paid_iqd
    FROM student_profiles ${profDemoWhere}
  `).get();

  const auditLogs = ['admin', 'manager'].includes(u.role)
    ? db.prepare(`
        SELECT eal.*, u.full_name_ar, u.full_name_en
        FROM employee_activity_logs eal
        JOIN users u ON u.id = eal.actor_user_id
        ORDER BY eal.created_at DESC, eal.id DESC LIMIT 40
      `).all()
    : [];

  res.json({
    totalStudents,
    totalColleges,
    totalPrograms,
    pendingVerificationAccounts,
    appCounts,
    financeTotals,
    byCategory,
    byCollege,
    byAcademicYear,
    monthlyStats,
    departmentWorkload,
    employeePerformance,
    auditLogs,
  });
});

// ==========================================
// VITE / STATIC SERVING
// ==========================================

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`UniFees University Portal running on http://localhost:${PORT}`);
  });
}

startServer();
