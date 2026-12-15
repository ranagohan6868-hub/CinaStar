import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { AdminPermissionSlug, AuthUser, UserRoleSlug, VIDEO_RESOLUTIONS } from '../src/types/platform';
import {
  DatabaseState,
  ROLE_LABELS,
  StoredUserRecord,
  getStore,
  hashPassword,
  hashToken,
  saveStore,
} from './store';

export const SESSION_COOKIE_NAME = 'cinastar_session';
export const REFRESH_COOKIE_NAME = 'cinastar_refresh';
const LEGACY_SESSION_COOKIE_NAME = 'cinamax_session';
const LEGACY_REFRESH_COOKIE_NAME = 'cinamax_refresh';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12h active session
const REMEMBER_SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24h access session paired with 30d refresh token
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days rotating Remember Me token

export const ALL_ADMIN_PERMISSIONS: AdminPermissionSlug[] = [
  'upload_movies',
  'edit_movies',
  'delete_movies',
  'manage_users',
  'change_user_roles',
  'manage_plans',
  'manage_payments',
  'manage_wallets',
  'manage_currencies',
  'manage_downloads',
  'manage_trash',
  'manage_support_chat',
  'manage_chatbot',
  'manage_website_settings',
  'manage_maintenance',
  'access_analytics',
  'manage_seo',
  'manage_ads',
];

export const ADMIN_LEVEL_PERMISSIONS: AdminPermissionSlug[] = [
  'delete_movies',
  'manage_users',
  'change_user_roles',
  'manage_plans',
  'manage_payments',
  'manage_wallets',
  'manage_currencies',
  'manage_trash',
  'manage_website_settings',
  'manage_maintenance',
  'manage_ads',
];

export const DEFAULT_ROLE_PERMISSIONS: Record<UserRoleSlug, AdminPermissionSlug[]> = {
  super_admin: [...ALL_ADMIN_PERMISSIONS],
  admin: [
    'upload_movies',
    'edit_movies',
    'delete_movies',
    'manage_users',
    'manage_plans',
    'manage_payments',
    'manage_wallets',
    'manage_currencies',
    'manage_downloads',
    'manage_trash',
    'manage_support_chat',
    'manage_chatbot',
    'manage_website_settings',
    'manage_maintenance',
    'access_analytics',
    'manage_seo',
    'manage_ads',
  ],
  moderator: [
    'upload_movies',
    'edit_movies',
    'manage_downloads',
    'manage_trash',
    'manage_support_chat',
    'access_analytics',
  ],
  support_agent: ['access_analytics', 'manage_support_chat'],
  premium_user: [],
  standard_user: [],
};

export function resolveUserPermissions(user: StoredUserRecord): AdminPermissionSlug[] {
  if (user.role === 'super_admin') {
    return [...ALL_ADMIN_PERMISSIONS];
  }
  const base = new Set<AdminPermissionSlug>(DEFAULT_ROLE_PERMISSIONS[user.role] || []);
  const explicit = user.explicitPermissions || {};
  for (const perm of ALL_ADMIN_PERMISSIONS) {
    const override = explicit[perm];
    if (override === true) {
      base.add(perm);
    } else if (override === false) {
      base.delete(perm);
    }
  }
  return ALL_ADMIN_PERMISSIONS.filter((p) => base.has(p));
}

export function userHasPermission(user: StoredUserRecord, permission: AdminPermissionSlug): boolean {
  if (user.role === 'super_admin') return true;
  if (!['admin', 'moderator', 'support_agent'].includes(user.role)) return false;
  return resolveUserPermissions(user).includes(permission);
}

export function getPrimaryAdminEmail(): string {
  return (process.env.ADMIN_EMAIL || 'ranagohan0@gmail.com').trim().toLowerCase();
}

export function isProtectedSuperAdminAccount(db: DatabaseState, target: StoredUserRecord): boolean {
  if (target.role === 'super_admin') return true;
  if (target.email.toLowerCase() === getPrimaryAdminEmail()) return true;
  const firstSuperAdmin = db.users
    .filter((u) => u.role === 'super_admin' && !u.deletedAt)
    .sort((a, b) => a.id - b.id)[0];
  return Boolean(firstSuperAdmin && firstSuperAdmin.id === target.id);
}

export function getClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim().slice(0, 45);
  }
  return (req.ip || req.socket.remoteAddress || '127.0.0.1').slice(0, 45);
}

export function cleanStr(value: unknown, maxLen = 255): string {
  return String(value ?? '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function parseDeviceLabel(userAgent: string): string {
  const ua = (userAgent || '').toLowerCase();
  let browser = 'Web Browser';
  if (ua.includes('edg/')) browser = 'Microsoft Edge';
  else if (ua.includes('chrome/') && !ua.includes('edg/')) browser = 'Google Chrome';
  else if (ua.includes('firefox/')) browser = 'Mozilla Firefox';
  else if (ua.includes('safari/') && !ua.includes('chrome/')) browser = 'Apple Safari';
  else if (ua.includes('curl/')) browser = 'API Client';

  let os = 'Desktop';
  if (ua.includes('android')) os = 'Android';
  else if (ua.includes('iphone') || ua.includes('ipad')) os = 'iOS';
  else if (ua.includes('windows')) os = 'Windows';
  else if (ua.includes('mac os x') || ua.includes('macintosh')) os = 'macOS';
  else if (ua.includes('linux')) os = 'Linux';

  return `${browser} on ${os}`;
}

export function logSecurityEvent(
  db: DatabaseState,
  userId: number | null,
  eventType: string,
  severity: 'info' | 'warning' | 'critical',
  message: string,
  ipAddress: string,
): void {
  const user = userId ? db.users.find((u) => u.id === userId) : null;
  db.securityLogs.unshift({
    id: db.nextIds.securityLog++,
    userId,
    userEmail: user?.email || null,
    eventType: cleanStr(eventType, 80),
    severity,
    message: cleanStr(message, 500),
    ipAddress,
    createdAt: new Date().toISOString(),
  });
  if (db.securityLogs.length > 300) db.securityLogs.length = 300;
}

export function logAdminAction(
  db: DatabaseState,
  adminUserId: number,
  action: string,
  targetType: string | null,
  targetId: string | null,
  details: string | null,
  ipAddress: string,
): void {
  const admin = db.users.find((u) => u.id === adminUserId);
  db.adminLogs.unshift({
    id: db.nextIds.adminLog++,
    adminUserId,
    adminEmail: admin?.email || null,
    action: cleanStr(action, 100),
    targetType,
    targetId,
    details: details ? cleanStr(details, 500) : null,
    ipAddress,
    createdAt: new Date().toISOString(),
  });
  if (db.adminLogs.length > 300) db.adminLogs.length = 300;
}

export function ensureEnvAdminIfConfigured(): void {
  const envPass = process.env.ADMIN_INITIAL_PASSWORD;
  if (!envPass || !envPass.trim()) return;

  const db = getStore();
  const email = getPrimaryAdminEmail();
  const exists = db.users.some((u) => u.email === email || u.role === 'super_admin');
  if (exists) return;

  const now = new Date().toISOString();
  const id = db.nextIds.user++;
  const user: StoredUserRecord = {
    id,
    uuid: crypto.randomUUID(),
    fullName: 'Rana Gohan (Owner)',
    email,
    passwordHash: hashPassword(envPass),
    avatarUrl: null,
    role: 'super_admin',
    status: 'active',
    mustChangePassword: true,
    preferredQuality: '4K UHD',
    preferredAudio: 'Original',
    preferredCurrency: 'USD',
    subtitlesDefault: true,
    autoplayNext: true,
    lastLoginAt: null,
    lastLoginIp: null,
    createdAt: now,
    uploadsCount: 0,
    wallet: { availableBalance: 0, pendingBalance: 0, totalDeposited: 0, currency: 'USD' },
    watchlistMovieIds: [],
    followedSeriesIds: [],
    favoriteIds: [],
    history: [],
  };
  db.users.push(user);
  logSecurityEvent(
    db,
    id,
    'admin_env_bootstrap',
    'info',
    'Primary super_admin account provisioned from ADMIN_INITIAL_PASSWORD env var',
    '127.0.0.1',
  );
  saveStore();
}

export function syncExpiredSubscriptions(db: DatabaseState, user?: StoredUserRecord): boolean {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  let mutated = false;
  for (const sub of db.subscriptions) {
    if (sub.status === 'active' && new Date(sub.expiresAt).getTime() <= nowMs) {
      sub.status = 'expired';
      mutated = true;
      const subUser = db.users.find((u) => u.id === sub.userId);
      if (subUser && Array.isArray(db.subscriptionHistory)) {
        db.subscriptionHistory.unshift({
          id: db.nextIds.subscriptionHistory++,
          subscriptionId: sub.id,
          userId: sub.userId,
          userEmail: subUser.email,
          userName: subUser.fullName,
          planId: sub.planId,
          planName: sub.planName,
          action: 'expired',
          offerId: sub.offerId || null,
          offerTitle: sub.offerTitle || null,
          couponCode: sub.couponCode || null,
          originalPriceUsd: sub.amountPaid || 0,
          discountUsd: 0,
          finalPaidUsd: sub.amountPaid || 0,
          paymentMethod: 'system',
          actorEmail: 'system',
          notes: `Subscription expired at ${sub.expiresAt}`,
          createdAt: nowIso,
        });
      }
    }
  }
  const targets = user ? [user] : db.users;
  for (const target of targets) {
    if (target.role === 'premium_user') {
      const hasAnySub = db.subscriptions.some((s) => s.userId === target.id);
      const hasActive = db.subscriptions.some(
        (s) => s.userId === target.id && s.status === 'active' && new Date(s.expiresAt).getTime() > nowMs,
      );
      if (hasAnySub && !hasActive) {
        target.role = 'standard_user';
        mutated = true;
      }
    }
  }
  return mutated;
}

export function toPublicUser(db: DatabaseState, user: StoredUserRecord, sessionId?: number | null): AuthUser {
  const nowMs = Date.now();
  const activeSub =
    db.subscriptions.find(
      (s) => s.userId === user.id && s.status === 'active' && new Date(s.expiresAt).getTime() > nowMs,
    ) || null;
  const matchedPlan = activeSub ? db.plans.find((p) => p.id === activeSub.planId) : null;
  const mfaRec = db.userMfa.find((m) => m.userId === user.id && m.enabled);

  return {
    id: user.id,
    uuid: user.uuid,
    fullName: user.fullName,
    email: user.email,
    avatarUrl: user.avatarUrl,
    role: user.role,
    roleLabel: ROLE_LABELS[user.role],
    permissions: resolveUserPermissions(user),
    explicitPermissions: user.explicitPermissions || {},
    status: user.status,
    mustChangePassword: user.mustChangePassword,
    preferredQuality: user.preferredQuality,
    preferredAudio: user.preferredAudio,
    preferredCurrency: user.preferredCurrency || 'USD',
    countryCode: user.countryCode || null,
    subtitlesDefault: user.subtitlesDefault,
    autoplayNext: user.autoplayNext,
    mfaEnabled: Boolean(mfaRec?.enabled),
    lastLoginAt: user.lastLoginAt,
    lastLoginIp: user.lastLoginIp,
    createdAt: user.createdAt,
    currentSessionId: sessionId ?? null,
    wallet: { ...user.wallet },
    activeSubscription: activeSub
      ? {
          id: activeSub.id,
          planId: activeSub.planId,
          planName: activeSub.planName,
          planSlug: activeSub.planSlug,
          qualityLimit: activeSub.qualityLimit,
          allowedResolutions:
            activeSub.allowedResolutions && activeSub.allowedResolutions.length > 0
              ? activeSub.allowedResolutions
              : matchedPlan?.allowedResolutions || [...VIDEO_RESOLUTIONS],
          allowDownloads: activeSub.allowDownloads ?? matchedPlan?.allowDownloads ?? true,
          maxDevices: activeSub.maxDevices,
          status: activeSub.status,
          offerId: activeSub.offerId || null,
          offerTitle: activeSub.offerTitle || null,
          couponCode: activeSub.couponCode || null,
          startsAt: activeSub.startsAt,
          expiresAt: activeSub.expiresAt,
        }
      : null,
  };
}

function getCookieValue(req: Request, cookieName: string): string | null {
  const cookieHeader = req.headers.cookie;
  if (typeof cookieHeader !== 'string') return null;
  for (const part of cookieHeader.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === cookieName) {
      const val = decodeURIComponent(rest.join('='));
      if (/^[A-Za-z0-9\-_]{32,128}$/.test(val)) return val;
    }
  }
  return null;
}

export function extractSessionToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (typeof auth === 'string') {
    const match = auth.trim().match(/^Bearer\s+([A-Za-z0-9\-_]{32,128})$/i);
    if (match) return match[1];
  }
  return getCookieValue(req, SESSION_COOKIE_NAME) || getCookieValue(req, LEGACY_SESSION_COOKIE_NAME);
}

export function extractRefreshToken(req: Request): string | null {
  return getCookieValue(req, REFRESH_COOKIE_NAME) || getCookieValue(req, LEGACY_REFRESH_COOKIE_NAME);
}

function isRequestHttps(req: Request): boolean {
  return Boolean(
    req.secure ||
      req.headers['x-forwarded-proto'] === 'https' ||
      (process.env.APP_URL || '').startsWith('https://'),
  );
}

function buildCookieString(name: string, value: string, maxAgeSec: number, isHttps: boolean): string {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly'];
  if (maxAgeSec >= 0) {
    parts.push(`Max-Age=${maxAgeSec}`);
  }
  parts.push(isHttps ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax');
  return parts.join('; ');
}

export function setSessionCookie(req: Request, res: Response, token: string, ttlMs = SESSION_TTL_MS): void {
  const isHttps = isRequestHttps(req);
  res.setHeader('Set-Cookie', buildCookieString(SESSION_COOKIE_NAME, token, Math.floor(ttlMs / 1000), isHttps));
}

export function setAuthCookies(
  req: Request,
  res: Response,
  sessionToken: string,
  refreshToken: string | null,
  rememberMe: boolean,
): void {
  const isHttps = isRequestHttps(req);
  const cookies: string[] = [
    buildCookieString(
      SESSION_COOKIE_NAME,
      sessionToken,
      rememberMe ? Math.floor(REMEMBER_SESSION_TTL_MS / 1000) : Math.floor(SESSION_TTL_MS / 1000),
      isHttps,
    ),
  ];
  if (refreshToken && rememberMe) {
    cookies.push(buildCookieString(REFRESH_COOKIE_NAME, refreshToken, Math.floor(REFRESH_TOKEN_TTL_MS / 1000), isHttps));
  } else {
    cookies.push(buildCookieString(REFRESH_COOKIE_NAME, '', 0, isHttps));
  }
  res.setHeader('Set-Cookie', cookies);
}

export function clearSessionCookie(req: Request, res: Response): void {
  const isHttps = isRequestHttps(req);
  res.setHeader('Set-Cookie', [
    buildCookieString(SESSION_COOKIE_NAME, '', 0, isHttps),
    buildCookieString(REFRESH_COOKIE_NAME, '', 0, isHttps),
    buildCookieString(LEGACY_SESSION_COOKIE_NAME, '', 0, isHttps),
    buildCookieString(LEGACY_REFRESH_COOKIE_NAME, '', 0, isHttps),
  ]);
}

export function issueSession(
  db: DatabaseState,
  user: StoredUserRecord,
  req: Request,
  res: Response,
  options: { rememberMe?: boolean; sharedDevice?: boolean; deviceLabel?: string } = {},
): { token: string; csrfToken: string; sessionId: number; rememberMe: boolean } {
  const sharedDevice = Boolean(options.sharedDevice);
  const rememberMe = Boolean(options.rememberMe) && !sharedDevice;
  const token = crypto.randomBytes(32).toString('hex');
  const csrfToken = crypto.randomBytes(32).toString('hex');
  const sessionId = db.nextIds.session++;
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const ua = cleanStr(req.headers['user-agent'] || 'unknown', 255);
  const deviceLabel = cleanStr(options.deviceLabel || parseDeviceLabel(ua), 160);
  const ttlMs = rememberMe ? REMEMBER_SESSION_TTL_MS : SESSION_TTL_MS;

  db.sessions.push({
    id: sessionId,
    userId: user.id,
    tokenHash: hashToken(token),
    csrfToken,
    ipAddress: getClientIp(req),
    userAgent: ua,
    deviceLabel,
    rememberMe,
    sharedDevice,
    lastActiveAt: nowIso,
    createdAt: nowIso,
    expiresAt: new Date(now + ttlMs).toISOString(),
    revokedAt: null,
  });

  let rawRefresh: string | null = null;
  if (rememberMe) {
    rawRefresh = crypto.randomBytes(40).toString('hex');
    db.refreshTokens.push({
      id: db.nextIds.refreshToken++,
      userId: user.id,
      sessionId,
      tokenHash: hashToken(rawRefresh),
      deviceLabel,
      sharedDevice: false,
      ipAddress: getClientIp(req),
      userAgent: ua,
      expiresAt: new Date(now + REFRESH_TOKEN_TTL_MS).toISOString(),
      revokedAt: null,
      createdAt: nowIso,
    });
  }

  setAuthCookies(req, res, token, rawRefresh, rememberMe);
  return { token, csrfToken, sessionId, rememberMe };
}

export function rotateRefreshToken(
  req: Request,
  res: Response,
): { ok: true; db: DatabaseState; user: StoredUserRecord; sessionId: number; csrfToken: string } | { ok: false; error: string } {
  const rawRefresh = extractRefreshToken(req);
  if (!rawRefresh) return { ok: false, error: 'No refresh token cookie present.' };
  const db = getStore();
  const hashed = hashToken(rawRefresh);
  const nowMs = Date.now();
  const tokenRec = db.refreshTokens.find(
    (r) => r.tokenHash === hashed && !r.revokedAt && new Date(r.expiresAt).getTime() > nowMs,
  );
  if (!tokenRec) {
    clearSessionCookie(req, res);
    return { ok: false, error: 'Refresh token invalid or expired.' };
  }
  const user = db.users.find((u) => u.id === tokenRec.userId);
  if (!user || user.status !== 'active' || user.deletedAt) {
    tokenRec.revokedAt = new Date().toISOString();
    clearSessionCookie(req, res);
    saveStore();
    return { ok: false, error: 'Account is suspended, banned, or inactive.' };
  }

  // Rotate: revoke old refresh token and old tied session, issue fresh pair
  const nowIso = new Date().toISOString();
  tokenRec.revokedAt = nowIso;
  if (tokenRec.sessionId) {
    const prevSession = db.sessions.find((s) => s.id === tokenRec.sessionId && !s.revokedAt);
    if (prevSession) prevSession.revokedAt = nowIso;
  }

  const issued = issueSession(db, user, req, res, {
    rememberMe: true,
    sharedDevice: false,
    deviceLabel: tokenRec.deviceLabel,
  });
  logSecurityEvent(db, user.id, 'refresh_token_rotated', 'info', `Session refreshed (${tokenRec.deviceLabel})`, getClientIp(req));
  saveStore();
  return { ok: true, db, user, sessionId: issued.sessionId, csrfToken: issued.csrfToken };
}

export function revokeAllUserSessionsAndTokens(
  db: DatabaseState,
  userId: number,
  exceptSessionId?: number | null,
): number {
  const nowIso = new Date().toISOString();
  let revoked = 0;
  for (const s of db.sessions) {
    if (s.userId === userId && !s.revokedAt && (!exceptSessionId || s.id !== exceptSessionId)) {
      s.revokedAt = nowIso;
      revoked += 1;
    }
  }
  for (const r of db.refreshTokens) {
    if (r.userId === userId && !r.revokedAt && (!exceptSessionId || r.sessionId !== exceptSessionId)) {
      r.revokedAt = nowIso;
    }
  }
  return revoked;
}

export function getAuthenticatedContext(req: Request): {
  db: DatabaseState;
  user: StoredUserRecord;
  sessionId: number;
} | null {
  const token = extractSessionToken(req);
  if (!token) return null;
  const db = getStore();
  const tokenHash = hashToken(token);
  const nowMs = Date.now();
  const session = db.sessions.find(
    (s) => s.tokenHash === tokenHash && !s.revokedAt && new Date(s.expiresAt).getTime() > nowMs,
  );
  if (!session) return null;
  const user = db.users.find((u) => u.id === session.userId);
  if (!user || user.status !== 'active' || user.deletedAt) return null;

  session.lastActiveAt = new Date().toISOString();
  if (syncExpiredSubscriptions(db, user)) {
    saveStore();
  }

  return { db, user, sessionId: session.id };
}

// ============================================================================
// RFC-6238 HMAC-SHA1 TOTP MFA Utilities (Zero External Dependencies)
// ============================================================================

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateBase32Secret(byteLen = 20): string {
  const bytes = crypto.randomBytes(byteLen);
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

function decodeBase32(secret: string): Buffer {
  const cleaned = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpCode(secret: string, counterOffset = 0, stepSeconds = 30): string {
  const key = decodeBase32(secret);
  const counter = Math.floor(Date.now() / 1000 / stepSeconds) + counterOffset;
  const msg = Buffer.alloc(8);
  msg.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  msg.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac('sha1', key).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1000000).padStart(6, '0');
}

export function verifyTotpCode(secret: string, submittedCode: string): boolean {
  const clean = String(submittedCode || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean)) return false;
  for (const offset of [-1, 0, 1]) {
    const expected = generateTotpCode(secret, offset);
    if (crypto.timingSafeEqual(Buffer.from(clean), Buffer.from(expected))) {
      return true;
    }
  }
  return false;
}

export interface AuthenticatedRequest extends Request {
  authUser?: StoredUserRecord;
  authSessionId?: number;
}

export function verifyMutationOrigin(req: Request, res: Response, next: NextFunction): void {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) {
    next();
    return;
  }
  if (req.path === '/payments/binance/webhook') {
    next();
    return;
  }
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || '';
  if (origin && host) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (originHost !== host.toLowerCase()) {
        res.status(403).json({ error: 'Cross-origin mutation rejected' });
        return;
      }
    } catch {
      res.status(403).json({ error: 'Invalid Origin header' });
      return;
    }
  }
  const hasBearer = Boolean(req.headers.authorization?.startsWith('Bearer '));
  const hasXhr = req.headers['x-requested-with'] === 'XMLHttpRequest';
  if (!hasBearer && !hasXhr && !origin) {
    res.status(403).json({ error: 'Missing CSRF header' });
    return;
  }
  next();
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const ctx = getAuthenticatedContext(req);
  if (!ctx) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  req.authUser = ctx.user;
  req.authSessionId = ctx.sessionId;
  next();
}

export function requireRoles(allowed: UserRoleSlug[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const ctx = getAuthenticatedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!allowed.includes(ctx.user.role)) {
      logSecurityEvent(
        ctx.db,
        ctx.user.id,
        'rbac_denied',
        'warning',
        `Blocked ${ctx.user.role} from accessing ${req.method} ${req.originalUrl}`,
        getClientIp(req),
      );
      saveStore();
      res.status(403).json({ error: 'Insufficient role permissions for this resource' });
      return;
    }
    req.authUser = ctx.user;
    req.authSessionId = ctx.sessionId;
    next();
  };
}

export function requirePermission(permission: AdminPermissionSlug) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const ctx = getAuthenticatedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!userHasPermission(ctx.user, permission)) {
      logSecurityEvent(
        ctx.db,
        ctx.user.id,
        'permission_denied',
        'warning',
        `Blocked ${ctx.user.email} (${ctx.user.role}) missing permission "${permission}" on ${req.method} ${req.originalUrl}`,
        getClientIp(req),
      );
      saveStore();
      res.status(403).json({ error: `Permission denied: requires "${permission}"` });
      return;
    }
    req.authUser = ctx.user;
    req.authSessionId = ctx.sessionId;
    next();
  };
}
