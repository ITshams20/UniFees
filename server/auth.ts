import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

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

interface SessionPayload {
  uid: number;
  role: UserRole;
  csrf: string;
  exp: number;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
      csrfToken?: string;
    }
  }
}

export function createSessionToken(user: AuthUser): { token: string; csrfToken: string } {
  const csrf = crypto.randomBytes(24).toString('hex');
  const payload: SessionPayload = {
    uid: user.id,
    role: user.role,
    csrf,
    exp: Date.now() + 1000 * 60 * 60 * 12, // 12 hours
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return { token: `${encoded}.${sig}`, csrfToken: csrf };
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as SessionPayload;
    if (!parsed.uid || !parsed.exp || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired session' });
    return;
  }

  // Enforce CSRF token on state-changing requests
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
    const csrfHeader = req.headers['x-csrf-token'];
    if (typeof csrfHeader !== 'string' || csrfHeader.length !== payload.csrf.length) {
      res.status(403).json({ error: 'Invalid CSRF token' });
      return;
    }
    const a = Buffer.from(csrfHeader);
    const b = Buffer.from(payload.csrf);
    if (!crypto.timingSafeEqual(a, b)) {
      res.status(403).json({ error: 'CSRF verification failed' });
      return;
    }
  }

  const user = db.prepare(`
    SELECT id, username, email, role, department_code, full_name_ar, full_name_en, phone, is_active,
           COALESCE(verification_status, 'verified') as verification_status,
           COALESCE(verification_note, '') as verification_note
    FROM users WHERE id = ?
  `).get(payload.uid) as (AuthUser & { is_active: number }) | undefined;

  if (!user || !user.is_active) {
    res.status(401).json({ error: 'User account is inactive or missing' });
    return;
  }

  req.authUser = {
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
  req.csrfToken = payload.csrf;
  next();
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!roles.includes(req.authUser.role)) {
      res.status(403).json({ error: 'Forbidden: insufficient role permissions' });
      return;
    }
    next();
  };
}

const rateBuckets = new Map<string, number[]>();

export function createRateLimiter(bucketName: string, maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${bucketName}:${ip}`;
    const now = Date.now();
    const history = (rateBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (history.length >= maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please try again shortly.' });
      return;
    }
    history.push(now);
    rateBuckets.set(key, history);
    next();
  };
}

export function logActivity(
  actorUserId: number,
  actorRole: string,
  action: string,
  targetType: string,
  targetId: string | number,
  details: Record<string, unknown> = {},
  ipAddress = ''
): void {
  db.prepare(`
    INSERT INTO employee_activity_logs (actor_user_id, actor_role, action, target_type, target_id, details_json, ip_address)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(actorUserId, actorRole, action, targetType, String(targetId), JSON.stringify(details), ipAddress);
}

export function createNotification(params: {
  userId: number;
  type: string;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  relatedEntityType?: string;
  relatedEntityId?: number;
}): void {
  db.prepare(`
    INSERT INTO notifications (
      user_id, type, title_ar, title_en, body_ar, body_en, related_entity_type, related_entity_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    params.userId,
    params.type,
    params.titleAr,
    params.titleEn,
    params.bodyAr,
    params.bodyEn,
    params.relatedEntityType || null,
    params.relatedEntityId || null
  );
}
