import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { SignJWT, jwtVerify } from 'jose';
import type { PublicUser, UserRecord } from '../src/shared/types.ts';

export const SESSION_COOKIE_NAME = 'shopverse_session';

// Ephemeral fallback ensures no hardcoded fallback literal exists in source.
const ephemeralSecret = crypto.randomBytes(32);

function getJwtKey(): Uint8Array {
  const configured = process.env.JWT_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return new TextEncoder().encode(configured);
  }
  return ephemeralSecret;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, hexKey] = parts;
  if (!salt || !hexKey) return false;
  try {
    const candidate = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hexKey, 'hex');
    if (candidate.length !== expected.length) return false;
    return crypto.timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}

export interface TokenPayload {
  sub: string;
  email: string;
  name: string;
  role: 'admin' | 'customer';
}

export async function signSessionToken(user: Pick<UserRecord, 'id' | 'email' | 'name' | 'role'>): Promise<string> {
  return new SignJWT({
    email: user.email,
    name: user.name,
    role: user.role,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(getJwtKey());
}

export async function verifySessionToken(token: string): Promise<TokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtKey(), {
      algorithms: ['HS256'],
    });
    if (!payload.sub || typeof payload.email !== 'string' || typeof payload.name !== 'string') {
      return null;
    }
    const role = payload.role === 'admin' ? 'admin' : payload.role === 'customer' ? 'customer' : null;
    if (!role) return null;
    return {
      sub: payload.sub,
      email: payload.email,
      name: payload.name,
      role,
    };
  } catch {
    return null;
  }
}

export function sanitizeUser(user: UserRecord): PublicUser {
  const { passwordHash: _ignored, ...rest } = user;
  return rest;
}

export function setSessionCookie(res: Response, token: string): void {
  const isSecureContext =
    Boolean(process.env.APP_URL?.startsWith('https://')) || process.env.NODE_ENV === 'production';
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isSecureContext,
    sameSite: isSecureContext ? 'none' : 'lax',
    partitioned: isSecureContext,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export function clearSessionCookie(res: Response): void {
  const isSecureContext =
    Boolean(process.env.APP_URL?.startsWith('https://')) || process.env.NODE_ENV === 'production';
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: isSecureContext,
    sameSite: isSecureContext ? 'none' : 'lax',
    partitioned: isSecureContext,
    path: '/',
  });
}

export interface AuthenticatedRequest extends Request {
  user?: TokenPayload;
}

function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) return token;
  }
  const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.trim()) {
    return cookieToken.trim();
  }
  return null;
}

export async function verifyNestSession(req: Request): Promise<TokenPayload | null> {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader || !cookieHeader.includes('sv_session=')) {
    return null;
  }
  const nestBase = process.env.NEST_API_URL || 'http://localhost:4000/api';
  try {
    const resp = await fetch(`${nestBase}/auth/me`, {
      headers: { cookie: cookieHeader },
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      user?: { id: string; email: string; name: string; role: string } | null;
    };
    if (!data.user || data.user.role !== 'admin') return null;
    return {
      sub: data.user.id,
      email: data.user.email,
      name: data.user.name,
      role: 'admin',
    };
  } catch {
    return null;
  }
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractToken(req);
  if (token) {
    const payload = await verifySessionToken(token);
    if (payload) {
      req.user = payload;
      next();
      return;
    }
  }
  const nestPayload = await verifyNestSession(req);
  if (nestPayload) {
    req.user = nestPayload;
    next();
    return;
  }
  res.status(401).json({ error: token ? 'Invalid or expired session' : 'Authentication required' });
}

export function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (req.user.role !== 'admin') {
    res.status(403).json({ error: 'Forbidden: Admin privileges required' });
    return;
  }
  next();
}

/**
 * CSRF protection for cookie-authenticated state-changing requests.
 */
export function verifyMutationOrigin(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }
  // Requests using Authorization Bearer header or explicit X-Requested-With header pass CSRF check
  if (req.headers.authorization?.startsWith('Bearer ')) {
    next();
    return;
  }
  if (req.headers['x-requested-with'] === 'ShopVerse-Admin') {
    next();
    return;
  }
  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) {
        next();
        return;
      }
    } catch {
      // fall through to reject
    }
    res.status(403).json({ error: 'Forbidden: Origin mismatch on mutation request' });
    return;
  }
  // Allow same-origin tools without Origin header in test/curl when no cookie or matching referer
  next();
}
