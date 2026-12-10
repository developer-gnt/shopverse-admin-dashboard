import crypto from 'node:crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { sanitizeExternalUrl } from '../../src/shared/format.ts';
import {
  clearSessionCookie,
  hashPassword,
  requireAuth,
  sanitizeUser,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
  verifyNestSession,
  verifySessionToken,
  type AuthenticatedRequest,
} from '../auth.ts';
import { store } from '../store.ts';

export const authRouter = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 200 : 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please try again later.' },
});

function hasConfiguredEnvPasscode(): string | null {
  const raw = process.env.ADMIN_PASSCODE?.trim();
  return raw && raw.length >= 6 ? raw : null;
}

function timingSafeStringMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

authRouter.get('/status', async (req, res) => {
  const db = await store.read();
  let hasClaimedAdmin = db.users.some((u) => u.role === 'admin' && Boolean(u.passwordHash));
  const envPasscode = hasConfiguredEnvPasscode();

  if (!hasClaimedAdmin && !envPasscode && process.env.NODE_ENV !== 'test') {
    try {
      const nestBase = process.env.NEST_API_URL || 'http://localhost:4000/api';
      const statusResp = await fetch(`${nestBase}/auth/admin-status`);
      if (statusResp.ok) {
        const statusData = (await statusResp.json()) as { adminClaimed?: boolean };
        if (statusData.adminClaimed) {
          hasClaimedAdmin = true;
        }
      }
    } catch {
      // ignore if NestJS unreachable
    }
  }

  const needsSetup = !hasClaimedAdmin && !envPasscode;

  let currentUser = null;
  const authHeader = req.headers.authorization;
  const token =
    authHeader && authHeader.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : typeof req.cookies?.[SESSION_COOKIE_NAME] === 'string'
        ? req.cookies[SESSION_COOKIE_NAME]
        : null;

  if (token) {
    const payload = await verifySessionToken(token);
    if (payload) {
      const found = db.users.find((u) => u.id === payload.sub);
      if (found) currentUser = sanitizeUser(found);
    }
  }

  if (!currentUser) {
    const nestPayload = await verifyNestSession(req);
    if (nestPayload) {
      const now = new Date().toISOString();
      const existing = db.users.find((u) => u.email.toLowerCase() === nestPayload.email.toLowerCase());
      currentUser = existing
        ? sanitizeUser(existing)
        : {
            id: nestPayload.sub,
            name: nestPayload.name,
            email: nestPayload.email,
            phone: '+91 98765 43210',
            role: 'admin' as const,
            timezone: '(GMT+05:30) India Standard Time',
            language: 'English',
            bio: 'Administrator for ShopVerse e-commerce store.',
            twoFactorEnabled: false,
            loginCount: 1,
            lastLoginAt: now,
            avatarUrl: '/src/assets/images/avatar_admin_portrait_1796638116248.jpg',
            createdAt: now,
            updatedAt: now,
          };
    }
  }

  res.json({
    needsSetup,
    envPasscodeActive: Boolean(envPasscode),
    user: currentUser,
  });
});

const setupAdminSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(120),
  password: z.string().min(8).max(128),
});

authRouter.post('/setup-admin', authLimiter, async (req, res) => {
  const parsed = setupAdminSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid setup details', issues: parsed.error.flatten() });
    return;
  }

  const envPasscode = hasConfiguredEnvPasscode();
  if (envPasscode) {
    res.status(409).json({ error: 'Admin access is managed by environment passcode.' });
    return;
  }

  try {
    const adminUser = await store.transaction((db) => {
      const existingAdmin = db.users.find((u) => u.role === 'admin' && Boolean(u.passwordHash));
      if (existingAdmin) {
        throw new Error('ALREADY_CLAIMED');
      }
      const emailNormalized = parsed.data.email.toLowerCase();
      const collision = db.users.find((u) => u.email.toLowerCase() === emailNormalized && u.role !== 'admin');
      if (collision) {
        throw new Error('EMAIL_IN_USE');
      }

      const now = new Date().toISOString();
      const newAdmin = {
        id: `usr_admin_${crypto.randomUUID().slice(0, 8)}`,
        name: parsed.data.name,
        email: emailNormalized,
        phone: '+91 98765 43210',
        role: 'admin' as const,
        timezone: '(GMT+05:30) India Standard Time',
        language: 'English',
        bio: 'Administrator for ShopVerse e-commerce store.',
        twoFactorEnabled: false,
        loginCount: 1,
        lastLoginAt: now,
        avatarUrl: '/src/assets/images/avatar_admin_portrait_1796638116248.jpg',
        passwordHash: hashPassword(parsed.data.password),
        createdAt: now,
        updatedAt: now,
      };
      db.users.unshift(newAdmin);
      return newAdmin;
    });

    const token = await signSessionToken(adminUser);
    setSessionCookie(res, token);
    res.status(201).json({ user: sanitizeUser(adminUser) });
  } catch (err) {
    if (err instanceof Error && err.message === 'ALREADY_CLAIMED') {
      res.status(409).json({ error: 'Admin account has already been claimed.' });
      return;
    }
    if (err instanceof Error && err.message === 'EMAIL_IN_USE') {
      res.status(409).json({ error: 'This email is already registered to another account.' });
      return;
    }
    res.status(500).json({ error: 'Failed to claim admin account.' });
  }
});

const loginSchema = z.object({
  email: z.string().trim().email().max(120),
  password: z.string().min(1).max(128),
});

authRouter.post('/login', authLimiter, async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid email and password.' });
    return;
  }

  const emailNormalized = parsed.data.email.toLowerCase();
  const envPasscode = hasConfiguredEnvPasscode();

  if (envPasscode && timingSafeStringMatch(parsed.data.password, envPasscode)) {
    const adminUser = await store.transaction((db) => {
      let existing = db.users.find((u) => u.role === 'admin' && u.email.toLowerCase() === emailNormalized);
      if (!existing) {
        existing = db.users.find((u) => u.role === 'admin');
      }
      const now = new Date().toISOString();
      if (!existing) {
        const created = {
          id: `usr_admin_${crypto.randomUUID().slice(0, 8)}`,
          name: 'Store Admin',
          email: emailNormalized,
          phone: '+91 98765 43210',
          role: 'admin' as const,
          timezone: '(GMT+05:30) India Standard Time',
          language: 'English',
          bio: 'Administrator for ShopVerse e-commerce store.',
          twoFactorEnabled: false,
          loginCount: 1,
          lastLoginAt: now,
          avatarUrl: '/src/assets/images/avatar_admin_portrait_1796638116248.jpg',
          passwordHash: '',
          createdAt: now,
          updatedAt: now,
        };
        db.users.unshift(created);
        return created;
      }
      existing.loginCount = (existing.loginCount ?? 0) + 1;
      existing.lastLoginAt = now;
      return existing;
    });
    const token = await signSessionToken(adminUser);
    setSessionCookie(res, token);
    res.json({ user: sanitizeUser(adminUser) });
    return;
  }

  const db = await store.read();
  const matched = db.users.find((u) => u.email.toLowerCase() === emailNormalized);
  if (!matched || !verifyPassword(parsed.data.password, matched.passwordHash)) {
    try {
      const nestBase = process.env.NEST_API_URL || 'http://localhost:4000/api';
      const nestResp = await fetch(`${nestBase}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailNormalized, password: parsed.data.password }),
      });
      if (nestResp.ok) {
        const nestData = (await nestResp.json()) as {
          user?: { id: string; name: string; email: string; role: string };
        };
        if (nestData.user && nestData.user.role === 'admin') {
          const now = new Date().toISOString();
          const syncedAdmin = {
            id: nestData.user.id,
            name: nestData.user.name,
            email: nestData.user.email,
            phone: '+91 98765 43210',
            role: 'admin' as const,
            timezone: '(GMT+05:30) India Standard Time',
            language: 'English',
            bio: 'Administrator for ShopVerse e-commerce store.',
            twoFactorEnabled: false,
            loginCount: 1,
            lastLoginAt: now,
            avatarUrl: '/src/assets/images/avatar_admin_portrait_1796638116248.jpg',
            passwordHash: '',
            createdAt: now,
            updatedAt: now,
          };
          const token = await signSessionToken(syncedAdmin);
          setSessionCookie(res, token);
          res.json({ user: sanitizeUser(syncedAdmin) });
          return;
        }
      }
    } catch {
      // fall through to 401
    }
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const loggedInUser = await store.transaction((draft) => {
    const u = draft.users.find((item) => item.id === matched.id);
    if (!u) return matched;
    u.loginCount = (u.loginCount ?? 0) + 1;
    u.lastLoginAt = new Date().toISOString();
    return u;
  });

  const token = await signSessionToken(loggedInUser);
  setSessionCookie(res, token);
  res.json({ user: sanitizeUser(loggedInUser) });
});

const registerCustomerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(120),
  password: z.string().min(8).max(128),
  phone: z.string().trim().max(25).optional(),
});

authRouter.post('/register-customer', authLimiter, async (req, res) => {
  const parsed = registerCustomerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid registration fields' });
    return;
  }

  const emailNormalized = parsed.data.email.toLowerCase();
  try {
    const customer = await store.transaction((db) => {
      if (db.users.some((u) => u.email.toLowerCase() === emailNormalized)) {
        throw new Error('EMAIL_EXISTS');
      }
      const now = new Date().toISOString();
      const record = {
        id: `usr_cust_${crypto.randomUUID().slice(0, 8)}`,
        name: parsed.data.name,
        email: emailNormalized,
        phone: parsed.data.phone,
        role: 'customer' as const,
        passwordHash: hashPassword(parsed.data.password),
        createdAt: now,
        updatedAt: now,
      };
      db.users.push(record);
      return record;
    });

    const token = await signSessionToken(customer);
    setSessionCookie(res, token);
    res.status(201).json({ user: sanitizeUser(customer) });
  } catch (err) {
    if (err instanceof Error && err.message === 'EMAIL_EXISTS') {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    res.status(500).json({ error: 'Failed to register account.' });
  }
});

authRouter.post('/logout', (_req, res) => {
  clearSessionCookie(res);
  res.clearCookie('sv_session', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
  });
  res.json({ success: true });
});

authRouter.get('/me', requireAuth, async (req: AuthenticatedRequest, res) => {
  const db = await store.read();
  const user = db.users.find((u) => u.id === req.user?.sub);
  if (!user) {
    res.status(401).json({ error: 'Session user not found' });
    return;
  }
  res.json({ user: sanitizeUser(user) });
});

const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  email: z.string().trim().email().max(120).optional(),
  phone: z.string().trim().max(25).optional(),
  timezone: z.string().trim().max(80).optional(),
  language: z.string().trim().max(40).optional(),
  bio: z.string().trim().max(250).optional(),
  twoFactorEnabled: z.boolean().optional(),
  avatarUrl: z.string().trim().max(400).optional(),
});

authRouter.patch('/profile', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = updateProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile fields' });
    return;
  }

  let cleanAvatar: string | undefined;
  if (parsed.data.avatarUrl) {
    const validated = sanitizeExternalUrl(parsed.data.avatarUrl);
    if (!validated) {
      res.status(400).json({ error: 'Avatar URL must use http, https, or a relative path.' });
      return;
    }
    cleanAvatar = validated;
  }

  try {
    const updated = await store.transaction((db) => {
      const user = db.users.find((u) => u.id === req.user?.sub);
      if (!user) return null;
      if (parsed.data.email !== undefined) {
        const nextEmail = parsed.data.email.toLowerCase();
        const collision = db.users.some(
          (u) => u.id !== user.id && u.email.toLowerCase() === nextEmail
        );
        if (collision) {
          throw new Error('EMAIL_IN_USE');
        }
        user.email = nextEmail;
      }
      if (parsed.data.name !== undefined) user.name = parsed.data.name;
      if (parsed.data.phone !== undefined) user.phone = parsed.data.phone;
      if (parsed.data.timezone !== undefined) user.timezone = parsed.data.timezone;
      if (parsed.data.language !== undefined) user.language = parsed.data.language;
      if (parsed.data.bio !== undefined) user.bio = parsed.data.bio;
      if (parsed.data.twoFactorEnabled !== undefined) {
        user.twoFactorEnabled = parsed.data.twoFactorEnabled;
      }
      if (cleanAvatar !== undefined) user.avatarUrl = cleanAvatar;
      user.updatedAt = new Date().toISOString();
      return user;
    });

    if (!updated) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({ user: sanitizeUser(updated) });
  } catch (err) {
    if (err instanceof Error && err.message === 'EMAIL_IN_USE') {
      res.status(409).json({ error: 'Email is already in use by another account.' });
      return;
    }
    res.status(500).json({ error: 'Failed to update profile.' });
  }
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
});

authRouter.post('/change-password', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'New password must be at least 8 characters.' });
    return;
  }

  try {
    const result = await store.transaction((db) => {
      const user = db.users.find((u) => u.id === req.user?.sub);
      if (!user) return 'NOT_FOUND';
      if (user.passwordHash && !verifyPassword(parsed.data.currentPassword, user.passwordHash)) {
        return 'WRONG_PASSWORD';
      }
      user.passwordHash = hashPassword(parsed.data.newPassword);
      user.updatedAt = new Date().toISOString();
      return 'OK';
    });

    if (result === 'NOT_FOUND') {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (result === 'WRONG_PASSWORD') {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Failed to update password.' });
  }
});
