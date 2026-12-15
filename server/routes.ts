import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express, { Router } from 'express';
import multer from 'multer';
import {
  ADMIN_LEVEL_PERMISSIONS,
  ALL_ADMIN_PERMISSIONS,
  AuthenticatedRequest,
  cleanStr,
  clearSessionCookie,
  ensureEnvAdminIfConfigured,
  generateBase32Secret,
  getAuthenticatedContext,
  getClientIp,
  getPrimaryAdminEmail,
  isProtectedSuperAdminAccount,
  issueSession,
  logAdminAction,
  logSecurityEvent,
  parseDeviceLabel,
  requireAuth,
  requirePermission,
  requireRoles,
  revokeAllUserSessionsAndTokens,
  rotateRefreshToken,
  toPublicUser,
  userHasPermission,
  verifyMutationOrigin,
  verifyTotpCode,
} from './auth';
import {
  broadcastAnnouncementNotification,
  notifyAdmins,
  notifyUser,
} from './notificationService';
import {
  buildPublicGrowthConfig,
  normalizeAudienceTarget,
  normalizeDeviceTarget,
  normalizePageTargets,
  sanitizeActionUrl,
  sanitizeCustomCss,
  sanitizeHexColor,
} from './growthCmsService';
import {
  buildCurrencyContext,
  buildDepositReceipt,
  exportDepositsCsv,
  normalizeCurrencyCode,
  refreshLiveExchangeRates,
  roundCurrency,
  toMinorUnits,
  fromMinorUnits,
  validateDepositBounds,
} from './currencyPaymentService';
import {
  moveEpisodeToTrash,
  moveImageAssetToTrash,
  moveMovieToTrash,
  moveSeriesToTrash,
  moveVideoSourceToTrash,
  permanentlyDeleteTrashItem,
  restoreTrashItem,
  runAutoTrashCleanup,
} from './trashService';
import {
  appendLiveChatMessage,
  broadcastConversationUpdate,
  canUserAccessConversation,
  createLiveChatConversation,
  findMatchingFaqs,
  getOnlineAgentsList,
  handleChatbotMessage,
  isGeminiKeyConfigured,
  setAgentOnlineStatus,
  validateChatAttachment,
} from './supportChatService';
import {
  PRIVATE_VIDEOS_DIR,
  cancelChunkedVideoUpload,
  cleanupStaleUploadChunks,
  completeChunkedVideoUpload,
  findTargetItem,
  findVideoSourceForToken,
  formatBytesLabel,
  getActiveStorageDirs,
  getChunkedUploadStatus,
  getMimeTypeForVideoFormat,
  initChunkedVideoUpload,
  isEmbedDomainAllowed,
  pauseChunkedVideoUpload,
  resolveTargetAccess,
  sanitizeStorageKey,
  signMediaToken,
  streamLocalVideoFile,
  testVideoSourceUrl,
  verifyMediaToken,
  writeChunkPartFromTempFile,
} from './mediaAccess';
import {
  HOSTING_PROFILES_CATALOG,
  buildStorageBackupManifest,
  buildStorageOverview,
  buildStorageSettingsResponse,
  detectHostingProfile,
  detectServerUploadLimits,
  hasS3EnvCredentials,
  logStorageEvent,
  presignS3Url,
  resolveStoragePaths,
  testS3Connection,
  validateHostingDeployment,
} from './hostingConfig';
import {
  APK_STORAGE_DIR,
  buildPublicAppDownloadInfo,
  getApkDiskPath,
  isValidApkBinary,
  removeApkReleaseFile,
  resolveActiveApkRelease,
  saveUploadedApkRelease,
} from './apkService';
import {
  buildCsvPreview,
  buildFailedRowsCsvReport,
  executeCsvImport,
  readSampleActionBatchCsv,
} from './csvImportService';
import {
  computeOfferStatus,
  getPublicVisibleOffers,
  quotePlanSubscription,
  serializeOfferWithStatus,
} from './offersService';
import { broadcastSync, registerSseClient } from './syncEvents';
import {
  APPLICATION_CEILING_MB,
  DEFAULT_ALLOWED_EMBED_DOMAINS,
  ROLE_LABELS,
  StoredUserRecord,
  createDefaultResolutionRules,
  getStore,
  hashPassword,
  hashToken,
  saveStore,
  verifyPassword,
} from './store';
import {
  AdminPermissionSlug,
  AdminUserRow,
  AnalyticsRangePoint,
  AnalyticsSummary,
  AnnouncementBarItem,
  AppEnvironment,
  AuthorizedPlaybackSource,
  CatalogMovie,
  CatalogSeries,
  CsvCanonicalField,
  DeleteUserImpactPreview,
  DownloadAccessLevel,
  HostingProfileId,
  MovieStatus,
  OfferDisplayPlacement,
  OfferManualStatus,
  PlanBillingInterval,
  PromotionalOffer,
  PromotionalOfferType,
  ResolutionAccessLevel,
  ResolutionAccessMap,
  SitePopupItem,
  StorageProviderType,
  SubtitleTrackItem,
  SupportedCurrencyCode,
  UserRoleSlug,
  VIDEO_RESOLUTIONS,
  VideoResolution,
  VideoSourceCategory,
  VideoSourceFormat,
  VideoSourceItem,
} from '../src/types/platform';
import type { DatabaseState } from './store';

const UPLOADS_ROOT = path.resolve(process.cwd(), 'uploads');
fs.mkdirSync(UPLOADS_ROOT, { recursive: true });

const MAX_UPLOAD_MB = Math.max(1, Math.min(50, Number(process.env.MAX_UPLOAD_MB || 10) || 10));
const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;

const ALLOWED_UPLOAD_SCOPES = new Set([
  'movies/posters',
  'movies/backdrops',
  'movies/thumbnails',
  'movies/screenshots',
  'movies/gallery',
  'catalog',
  'branding',
  'offers',
  'qr',
  'proof',
  'avatar',
  'media',
]);

const STAFF_ONLY_UPLOAD_SCOPES = new Set([
  'movies/posters',
  'movies/backdrops',
  'movies/thumbnails',
  'movies/screenshots',
  'movies/gallery',
  'catalog',
  'branding',
  'offers',
  'qr',
]);

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
});

const MAX_APK_UPLOAD_MB = Math.max(50, Math.min(500, Number(process.env.MAX_APK_UPLOAD_MB || 250) || 250));
const apkUploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_APK_UPLOAD_MB * 1024 * 1024 },
});

function createDiskVideoChunkMiddleware(db: DatabaseState) {
  const { chunksDir } = getActiveStorageDirs(db.storageSettings);
  const incomingDir = path.join(chunksDir, '_incoming');
  fs.mkdirSync(incomingDir, { recursive: true });
  const maxChunkBytes = Math.min(128, Math.max(8, (db.storageSettings.chunkSizeMb || 4) + 4)) * 1024 * 1024;

  return multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => {
        fs.mkdirSync(incomingDir, { recursive: true });
        cb(null, incomingDir);
      },
      filename: (_req, _file, cb) => {
        cb(null, `tmp_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.part`);
      },
    }),
    limits: { fileSize: maxChunkBytes },
  });
}

function detectImageType(buf: Buffer): { ext: string; mime: string } | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

function extractImageDimensions(buf: Buffer, mime: string): { width: number; height: number } | null {
  try {
    if (mime === 'image/png') {
      if (buf.length < 24 || buf.subarray(12, 16).toString('ascii') !== 'IHDR') return null;
      const width = buf.readUInt32BE(16);
      const height = buf.readUInt32BE(20);
      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (mime === 'image/jpeg') {
      let offset = 2;
      while (offset + 8 < buf.length) {
        if (buf[offset] !== 0xff) break;
        const marker = buf[offset + 1];
        if (marker === 0xd9 || marker === 0xda) break;
        if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
          offset += 2;
          continue;
        }
        const segLen = buf.readUInt16BE(offset + 2);
        if (segLen < 2 || offset + 2 + segLen > buf.length) break;
        if (
          marker === 0xc0 ||
          marker === 0xc1 ||
          marker === 0xc2 ||
          marker === 0xc3 ||
          marker === 0xc5 ||
          marker === 0xc6 ||
          marker === 0xc7
        ) {
          if (offset + 9 <= buf.length) {
            const height = buf.readUInt16BE(offset + 5);
            const width = buf.readUInt16BE(offset + 7);
            return width > 0 && height > 0 ? { width, height } : null;
          }
        }
        offset += 2 + segLen;
      }
      return null;
    }
    if (mime === 'image/webp') {
      if (buf.length < 30) return null;
      const chunk = buf.subarray(12, 16).toString('ascii');
      if (chunk === 'VP8X') {
        const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
        const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
        return width > 0 && height > 0 ? { width, height } : null;
      }
      if (chunk === 'VP8 ') {
        if (buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
          const width = buf.readUInt16LE(26) & 0x3fff;
          const height = buf.readUInt16LE(28) & 0x3fff;
          return width > 0 && height > 0 ? { width, height } : null;
        }
      }
      if (chunk === 'VP8L') {
        const bits = buf.readUInt32LE(21);
        const width = (bits & 0x3fff) + 1;
        const height = ((bits >> 14) & 0x3fff) + 1;
        return width > 0 && height > 0 ? { width, height } : null;
      }
      return null;
    }
  } catch {
    return null;
  }
  return null;
}

function collectReferencedUploadUrls(db: DatabaseState): Set<string> {
  const refs = new Set<string>();
  const add = (u?: string | null) => {
    if (u && u.startsWith('/uploads/')) refs.add(u);
  };
  for (const m of db.movies) {
    add(m.poster?.url);
    add(m.backdrop?.url);
    add(m.thumbnail?.url);
    for (const g of m.gallery || []) add(g.url);
    for (const s of m.screenshots || []) add(s.url);
  }
  for (const s of db.series) {
    add(s.poster?.url);
    add(s.backdrop?.url);
    for (const sn of s.seasons || []) {
      add(sn.promoBanner?.url);
      for (const ep of sn.episodes || []) add(ep.thumbnail?.url);
    }
  }
  add(db.website.logoUrl);
  add(db.website.faviconUrl);
  add(db.seo.ogImageUrl);
  for (const pm of db.paymentMethods) add(pm.qrImageUrl);
  for (const u of db.users) add(u.avatarUrl);
  for (const d of db.deposits) add(d.proofUrl);
  return refs;
}

function deleteUploadIfUnreferenced(db: DatabaseState, url?: string | null): boolean {
  if (!url || !url.startsWith('/uploads/')) return false;
  const refs = collectReferencedUploadUrls(db);
  if (refs.has(url)) return false;

  const rel = url.replace(/^\/uploads\//, '');
  const resolved = path.resolve(UPLOADS_ROOT, rel);
  if (!resolved.startsWith(UPLOADS_ROOT + path.sep)) return false;
  if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
    fs.unlinkSync(resolved);
    return true;
  }
  return false;
}

const rateBuckets = new Map<string, number[]>();
function isRateLimited(bucketKey: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const cutoff = now - windowMs;
  const arr = (rateBuckets.get(bucketKey) || []).filter((ts) => ts >= cutoff);
  if (arr.length >= limit) {
    rateBuckets.set(bucketKey, arr);
    return true;
  }
  arr.push(now);
  rateBuckets.set(bucketKey, arr);
  return false;
}

function sanitizeSafeUrl(raw: unknown, allowRelativeUploads = true, maxLen = 700): string | null {
  const str = cleanStr(raw, maxLen);
  if (!str) return null;
  if (allowRelativeUploads && str.startsWith('/uploads/') && !str.includes('..')) {
    return str;
  }
  try {
    const parsed = new URL(str);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString().slice(0, maxLen);
    }
  } catch {
    return null;
  }
  return null;
}

function normalizeIncomingVideoSources(rawList: unknown, now: string): VideoSourceItem[] {
  if (!Array.isArray(rawList)) return [];
  const allowedFormats: VideoSourceFormat[] = ['mp4', 'webm', 'mkv', 'mov', 'avi', 'm4v', 'm3u8', 'mpd', 'embed'];
  const allowedCats: VideoSourceCategory[] = ['mp4', 'hls', 'dash', 'embed'];

  return rawList
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .filter((vs) => VIDEO_RESOLUTIONS.includes(vs.resolution as VideoResolution))
    .map((vs, idx) => {
      const resolution = vs.resolution as VideoResolution;
      const sourceType: 'upload' | 'url' | 'embed' =
        vs.sourceType === 'upload' ? 'upload' : vs.sourceType === 'embed' ? 'embed' : 'url';
      const storageKey = vs.storageKey ? sanitizeStorageKey(String(vs.storageKey)) : null;
      const streamUrl = sanitizeSafeUrl(vs.streamUrl ?? (sourceType !== 'embed' ? vs.externalUrl : null), true, 700);
      const embedUrl = sanitizeSafeUrl(vs.embedUrl ?? (sourceType === 'embed' ? vs.externalUrl : null), false, 700);
      const downloadUrl = sanitizeSafeUrl(vs.downloadUrl, true, 700);

      const rawFmt = String(vs.videoFormat || '').toLowerCase() as VideoSourceFormat;
      let videoFormat: VideoSourceFormat = allowedFormats.includes(rawFmt) ? rawFmt : 'mp4';
      const urlForGuess = String(embedUrl || streamUrl || '').toLowerCase();
      if (sourceType === 'embed') {
        videoFormat = 'embed';
      } else if (!allowedFormats.includes(rawFmt)) {
        if (urlForGuess.includes('.m3u8')) videoFormat = 'm3u8';
        else if (urlForGuess.includes('.mpd')) videoFormat = 'mpd';
        else if (urlForGuess.includes('.webm')) videoFormat = 'webm';
        else if (urlForGuess.includes('.mkv')) videoFormat = 'mkv';
        else if (urlForGuess.includes('.mov')) videoFormat = 'mov';
        else if (urlForGuess.includes('.avi')) videoFormat = 'avi';
        else if (urlForGuess.includes('.m4v')) videoFormat = 'm4v';
        else videoFormat = 'mp4';
      }

      const rawCat = String(vs.sourceCategory || '').toLowerCase() as VideoSourceCategory;
      const sourceCategory: VideoSourceCategory = allowedCats.includes(rawCat)
        ? rawCat
        : sourceType === 'embed' || videoFormat === 'embed'
          ? 'embed'
          : videoFormat === 'm3u8'
            ? 'hls'
            : videoFormat === 'mpd'
              ? 'dash'
              : 'mp4';

      const fileSizeBytes = Math.max(0, Number(vs.fileSizeBytes || 0));
      const storageProvider = vs.storageProvider === 's3' ? 's3' : 'local';
      const s3Key = vs.s3Key ? cleanStr(vs.s3Key, 260) : null;
      return {
        id: cleanStr(vs.id || `src-${resolution}-${idx + 1}-${crypto.randomBytes(2).toString('hex')}`, 80),
        resolution,
        sourceType,
        sourceCategory,
        sourceLabel: cleanStr(vs.sourceLabel || `${resolution} ${sourceCategory.toUpperCase()}`, 120),
        providerName: cleanStr(
          vs.providerName || (sourceType === 'upload' ? (storageProvider === 's3' ? 'S3 Vault' : 'CinaStar Vault') : sourceType === 'embed' ? 'Embed Player' : 'Primary CDN'),
          80,
        ),
        storageProvider,
        s3Key,
        storageKey,
        externalUrl: embedUrl || streamUrl || null,
        streamUrl,
        downloadUrl,
        embedUrl,
        fileName: vs.fileName ? cleanStr(vs.fileName, 200) : null,
        fileSizeBytes,
        fileSizeLabel: cleanStr(vs.fileSizeLabel || formatBytesLabel(fileSizeBytes), 32),
        videoFormat,
        language: cleanStr(vs.language || 'Original', 64),
        audioQuality: cleanStr(vs.audioQuality || 'AAC 2.0', 64),
        status: vs.status === 'disabled' ? 'disabled' : 'active',
        watchEnabled: vs.watchEnabled !== false,
        downloadEnabled: vs.downloadEnabled !== false,
        isDefault: Boolean(vs.isDefault),
        priority: Number.isFinite(Number(vs.priority)) ? Number(vs.priority) : (idx + 1) * 10,
        uploadedAt: cleanStr(vs.uploadedAt || now, 40) || now,
      };
    });
}

function sanitizeAllowedEmbedDomains(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [...DEFAULT_ALLOWED_EMBED_DOMAINS];
  const cleaned = raw
    .map((d) => cleanStr(d, 160).toLowerCase().replace(/^https?:\/\//, '').split('/')[0])
    .filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d));
  return cleaned.length > 0 ? Array.from(new Set(cleaned)) : [...DEFAULT_ALLOWED_EMBED_DOMAINS];
}

function isMoviePublished(m: CatalogMovie): boolean {
  if (m.deletedAt) return false;
  const status = m.status || (m.isPublished === false ? 'draft' : 'published');
  if (status === 'published') return m.isPublished !== false;
  if (status === 'scheduled') {
    const ts = m.scheduledAt ? Date.parse(m.scheduledAt) : NaN;
    return !Number.isNaN(ts) && ts <= Date.now();
  }
  return false;
}

function slugifyTitle(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 120) || `movie-${Date.now()}`
  );
}

function isBinanceConfigured(): boolean {
  return Boolean(process.env.BINANCE_PAY_API_KEY?.trim() && process.env.BINANCE_PAY_SECRET_KEY?.trim());
}

function signBinancePayload(timestampMs: number, nonce: string, bodyJson: string, secretKey: string): string {
  const payload = `${timestampMs}\n${nonce}\n${bodyJson}\n`;
  return crypto.createHmac('sha512', secretKey).update(payload).digest('hex').toUpperCase();
}

export function createApiRouter(): Router {
  const router = express.Router();
  router.use(verifyMutationOrigin);

  // Enforce strict no-store cache headers for protected, session, subscription, and live offer endpoints
  router.use((req, res, next) => {
    const p = req.path || '';
    if (
      p.startsWith('/admin') ||
      p.startsWith('/user') ||
      p.startsWith('/auth') ||
      p.startsWith('/subscriptions') ||
      p.startsWith('/offers') ||
      p === '/site/public'
    ) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
    next();
  });

  // Maintenance Mode Backend Enforcement (HTTP 503 + Retry-After for non-staff on public/member endpoints)
  router.use((req, res, next) => {
    const db = getStore();
    if (!db.maintenance.enabled) {
      next();
      return;
    }
    const p = req.path || '';
    const isExemptPath =
      p === '/health' ||
      p === '/events' ||
      p === '/site/public' ||
      p === '/offers/active' ||
      p === '/maintenance/status' ||
      p.startsWith('/currency/') ||
      p.startsWith('/auth/') ||
      p.startsWith('/bootstrap/') ||
      p.startsWith('/admin') ||
      p.startsWith('/support/');
    if (isExemptPath) {
      next();
      return;
    }
    const ctx = getAuthenticatedContext(req);
    const isStaff = Boolean(
      ctx && ['super_admin', 'admin', 'moderator', 'support_agent'].includes(ctx.user.role),
    );
    if (isStaff && db.maintenance.allowStaffBypass) {
      next();
      return;
    }
    res.setHeader('Retry-After', String(Math.max(60, Number(db.maintenance.retryAfterSeconds || 600))));
    res.status(503).json({
      maintenance: true,
      title: db.maintenance.title,
      error: db.maintenance.message,
      estimatedEndAt: db.maintenance.estimatedEndAt,
      contactEmail: db.maintenance.contactEmail,
    });
  });

  // Health Check
  router.get('/health', (_req, res) => {
    const db = getStore();
    const paths = resolveStoragePaths(db.storageSettings);
    let storageWritable = false;
    try {
      fs.mkdirSync(paths.resolvedLocalPath, { recursive: true });
      fs.accessSync(paths.resolvedLocalPath, fs.constants.W_OK | fs.constants.R_OK);
      storageWritable = true;
    } catch {
      storageWritable = false;
    }
    res.json({
      ok: true,
      engine: 'express-node',
      version: db.appUpdates.currentVersion,
      maintenanceMode: db.maintenance.enabled,
      environment: db.storageSettings.appEnvironment,
      hostingProfile:
        db.storageSettings.hostingProfile === 'auto' ? detectHostingProfile() : db.storageSettings.hostingProfile,
      storageProvider: db.storageSettings.activeProvider,
      storageWritable,
      utc: new Date().toISOString(),
    });
  });

  // Public Maintenance Status
  router.get('/maintenance/status', (_req, res) => {
    const db = getStore();
    res.json({ maintenance: db.maintenance });
  });

  // Public Multi-Currency & Live Exchange Rate Context
  router.get('/currency/context', async (req, res) => {
    const db = getStore();
    const ctx = getAuthenticatedContext(req);
    if (req.query.refresh === '1') {
      await refreshLiveExchangeRates(db, false);
    }
    res.json({ currencyContext: buildCurrencyContext(db, req, ctx?.user || null) });
  });

  // Real-time Server-Sent Events (Admin -> User Website Synchronization)
  router.get('/events', (req, res) => {
    registerSseClient(req, res);
  });

  // First-Run Admin Bootstrap Status & Claim (ranagohan0@gmail.com)
  router.get('/bootstrap/admin-status', (_req, res) => {
    ensureEnvAdminIfConfigured();
    const db = getStore();
    const hasSuperAdmin = db.users.some((u) => u.role === 'super_admin');
    res.json({
      needsSetup: !hasSuperAdmin,
      adminEmail: getPrimaryAdminEmail(),
    });
  });

  router.post('/bootstrap/admin-setup', (req, res) => {
    ensureEnvAdminIfConfigured();
    const db = getStore();
    if (db.users.some((u) => u.role === 'super_admin')) {
      res.status(409).json({ error: 'Initial administrator account has already been claimed.' });
      return;
    }

    const expectedEmail = getPrimaryAdminEmail();
    const email = cleanStr(req.body?.email, 191).toLowerCase();
    const fullName = cleanStr(req.body?.fullName || 'Rana Gohan (Owner)', 120);
    const password = String(req.body?.password || '');

    if (email !== expectedEmail) {
      res.status(403).json({
        error: `Initial setup is restricted to the designated owner email (${expectedEmail}).`,
      });
      return;
    }
    if (password.length < 10) {
      res.status(400).json({ error: 'Administrator password must be at least 10 characters long.' });
      return;
    }

    const now = new Date().toISOString();
    const id = db.nextIds.user++;
    const adminUser: StoredUserRecord = {
      id,
      uuid: crypto.randomUUID(),
      fullName: fullName || 'Platform Owner',
      email,
      passwordHash: hashPassword(password),
      avatarUrl: null,
      role: 'super_admin',
      status: 'active',
      mustChangePassword: false,
      preferredQuality: '4K UHD',
      preferredAudio: 'Original',
      subtitlesDefault: true,
      autoplayNext: true,
      lastLoginAt: now,
      lastLoginIp: getClientIp(req),
      createdAt: now,
      uploadsCount: 0,
      wallet: { availableBalance: 0, pendingBalance: 0, totalDeposited: 0, currency: 'USD' },
      watchlistMovieIds: [],
      followedSeriesIds: [],
      favoriteIds: [],
      history: [],
    };
    db.users.push(adminUser);
    db.notifications.unshift({
      id: db.nextIds.notification++,
      userId: id,
      title: 'Owner Super Admin Activated',
      message: 'Primary Super Admin workspace initialized. Configure your payment gateways and site branding.',
      category: 'account',
      isRead: false,
      createdAt: now,
    });
    logSecurityEvent(
      db,
      id,
      'admin_claimed',
      'info',
      'Primary super_admin account claimed via First-Run Admin Setup',
      getClientIp(req),
    );
    const session = issueSession(db, adminUser, req, res);
    saveStore();

    res.status(201).json({
      user: toPublicUser(db, adminUser, session.sessionId),
      token: session.token,
      csrfToken: session.csrfToken,
    });
  });

  // Public Site Config (Website Customization, SEO, AdSense Slots, Plans, Offers, Growth Overlays, Custom CSS, Analytics)
  router.get('/site/public', (req, res) => {
    const db = getStore();
    const ctx = getAuthenticatedContext(req);
    const nowMs = Date.now();
    const isStaff = Boolean(ctx && ['super_admin', 'admin', 'moderator', 'support_agent'].includes(ctx.user.role));
    const growth = buildPublicGrowthConfig(db, ctx?.user.id || null, isStaff);
    const publicSeo = {
      ...db.seo,
      googleVerificationFileContent: undefined,
    };
    res.json({
      website: db.website,
      seo: publicSeo,
      ads: db.ads,
      plans: db.plans.filter((p) => p.isActive && p.isVisible !== false),
      offers: getPublicVisibleOffers(db, nowMs),
      announcements: growth.announcements,
      popups: growth.popups,
      disclaimer: growth.disclaimer,
      customCss: growth.customCss,
      analytics: growth.analytics,
      serverNow: new Date(nowMs).toISOString(),
      maintenance: db.maintenance,
      currencyContext: buildCurrencyContext(db, req, ctx?.user || null),
      chatbot: {
        enabled: db.chatbotSettings.enabled,
        assistantName: db.chatbotSettings.assistantName,
        welcomeMessage: db.chatbotSettings.welcomeMessage,
        geminiConfigured: isGeminiKeyConfigured(),
      },
      onlineAgentsCount: getOnlineAgentsList().length,
    });
  });

  // Accept First-Refresh Versioned Disclaimer (Member + Guest audit trail)
  router.post('/site/disclaimer/accept', (req, res) => {
    const db = getStore();
    const ctx = getAuthenticatedContext(req);
    const disc = db.disclaimerSettings;
    const reqVersion = Math.max(1, Number(req.body?.version || disc.version) || disc.version);
    const ip = getClientIp(req);
    const nowIso = new Date().toISOString();

    if (ctx) {
      const exists = (db.userDisclaimerAcceptances || []).some(
        (a) => a.userId === ctx.user.id && a.version === reqVersion,
      );
      if (!exists) {
        db.userDisclaimerAcceptances.unshift({
          id: db.nextIds.disclaimerAcceptance++,
          userId: ctx.user.id,
          userEmail: ctx.user.email,
          version: reqVersion,
          ipAddress: ip,
          acceptedAt: nowIso,
        });
        if (db.userDisclaimerAcceptances.length > 5000) db.userDisclaimerAcceptances.length = 5000;
        saveStore();
      }
    } else {
      db.userDisclaimerAcceptances.unshift({
        id: db.nextIds.disclaimerAcceptance++,
        userId: null,
        userEmail: null,
        version: reqVersion,
        ipAddress: ip,
        acceptedAt: nowIso,
      });
      if (db.userDisclaimerAcceptances.length > 5000) db.userDisclaimerAcceptances.length = 5000;
      saveStore();
    }

    res.json({ ok: true, acceptedVersion: reqVersion });
  });

  // Dedicated Real-Time Offers & Plans Sync Endpoint (Website + Android App)
  router.get('/offers/active', (req, res) => {
    const db = getStore();
    const ctx = getAuthenticatedContext(req);
    const nowMs = Date.now();
    const placement = cleanStr(req.query.placement || '', 32) as OfferDisplayPlacement | '';
    let offers = getPublicVisibleOffers(db, nowMs);
    if (placement) {
      offers = offers.filter(
        (o) => !Array.isArray(o.displayPlacements) || o.displayPlacements.length === 0 || o.displayPlacements.includes(placement),
      );
    }
    res.json({
      offers,
      plans: db.plans.filter((p) => p.isActive && p.isVisible !== false),
      currencyContext: buildCurrencyContext(db, req, ctx?.user || null),
      serverNow: new Date(nowMs).toISOString(),
    });
  });

  // Authoritative Server-Side Subscription & Coupon Quote (Never trusts frontend prices)
  router.post('/subscriptions/quote', (req, res) => {
    const db = getStore();
    const ctx = getAuthenticatedContext(req);
    const planId = Number(req.body?.planId);
    const plan = db.plans.find((p) => p.id === planId && p.isActive);
    if (!plan) {
      res.status(404).json({ error: 'Selected subscription plan is unavailable.' });
      return;
    }
    const quote = quotePlanSubscription({
      db,
      plan,
      userId: ctx?.user?.id || null,
      offerId: typeof req.body?.offerId === 'string' ? req.body.offerId : null,
      couponCode: typeof req.body?.couponCode === 'string' ? req.body.couponCode : null,
    });
    res.json({ quote });
  });

  // Public Catalog Endpoint (strictly returns published content only; admin uses /api/admin/movies)
  router.get('/catalog', (req, res) => {
    if (isRateLimited(`catalog:${getClientIp(req)}`, 240, 60 * 1000)) {
      res.status(429).json({ error: 'Rate limit exceeded. Please retry shortly.' });
      return;
    }
    const db = getStore();
    const q = cleanStr(req.query.q, 100).toLowerCase();
    const category = cleanStr(req.query.category, 64);

    let movies = db.movies.filter((m) => isMoviePublished(m));
    let series = db.series.filter((s) => s.isPublished !== false && !s.deletedAt);

    if (q) {
      movies = movies.filter(
        (m) =>
          m.title.toLowerCase().includes(q) ||
          m.genres.some((g) => g.toLowerCase().includes(q)) ||
          m.year.includes(q) ||
          (m.countryOfOrigin || '').toLowerCase().includes(q),
      );
      series = series.filter(
        (s) =>
          s.title.toLowerCase().includes(q) ||
          s.genres.some((g) => g.toLowerCase().includes(q)) ||
          s.year.includes(q),
      );
    }

    if (category && category !== 'All') {
      movies = movies.filter(
        (m) =>
          m.genres.includes(category) ||
          m.categorySlug === category ||
          m.categoryName === category ||
          (m.categoryName || '').toLowerCase() === category.toLowerCase(),
      );
      series = series.filter((s) => s.genres.includes(category));
    }

    res.json({
      movies,
      series,
      categories: db.categories,
      genres: db.genres,
    });
  });

  // Public Android App & Dynamic QR Download Endpoint
  router.get('/app/latest', (req, res) => {
    const db = getStore();
    const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
    const host = req.get('x-forwarded-host') || req.get('host');
    const origin = host ? `${proto}://${host}` : undefined;
    res.json({ appInfo: buildPublicAppDownloadInfo(db, origin) });
  });

  router.get('/app/apk/download', (_req, res) => {
    const db = getStore();
    const release = resolveActiveApkRelease(db);
    if (!release) {
      res.status(404).json({
        error: 'No Android APK binary has been uploaded yet. Upload a signed release .apk in Admin -> Android App & QR.',
      });
      return;
    }
    const diskPath = getApkDiskPath(release);
    if (!diskPath) {
      res.status(404).json({ error: 'APK binary missing from release storage.' });
      return;
    }
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', `attachment; filename="${release.fileName.replace(/"/g, '')}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(diskPath);
  });

  // Public Single Movie Detail Endpoint (enforces published status unless staff)
  router.get('/movies/:idOrSlug', (req, res) => {
    const db = getStore();
    const ctx = getAuthenticatedContext(req);
    const isStaff = Boolean(ctx && ['super_admin', 'admin', 'moderator'].includes(ctx.user.role));
    const needle = cleanStr(req.params.idOrSlug, 160);
    const movie = db.movies.find((m) => m.id === needle || m.slug === needle || String(m.dbId) === needle);
    if (!movie || (!isStaff && !isMoviePublished(movie))) {
      res.status(404).json({ error: 'Movie not found or unavailable.' });
      return;
    }
    res.json({ movie });
  });

  // Public Dynamic Resolution & Download Access Resolver (4-tier backend priority)
  router.get('/catalog/access/:targetType/:idOrSlug', (req, res) => {
    const db = getStore();
    const ctx = getAuthenticatedContext(req);
    const targetType = req.params.targetType === 'series' ? 'series' : 'movie';
    const idOrSlug = cleanStr(req.params.idOrSlug, 160);
    const episodeCode = req.query.episodeCode ? cleanStr(req.query.episodeCode, 32) : null;

    const { movie, series } = findTargetItem(db, targetType, idOrSlug, episodeCode);
    const isStaff = Boolean(ctx && ['super_admin', 'admin', 'moderator'].includes(ctx.user.role));
    if (targetType === 'movie' && (!movie || (!isStaff && !isMoviePublished(movie)))) {
      res.status(404).json({ error: 'Movie unavailable' });
      return;
    }
    if (targetType === 'series' && (!series || (!isStaff && series.isPublished === false))) {
      res.status(404).json({ error: 'Series unavailable' });
      return;
    }

    const access = resolveTargetAccess(db, ctx?.user || null, targetType, idOrSlug, episodeCode);
    if (!access) {
      res.status(404).json({ error: 'Catalog item unavailable' });
      return;
    }
    res.json({ access });
  });

  // Protected Multi-Resolution Stream Authorization Check (With Ordered Fallback Sources)
  router.post('/catalog/stream', (req, res) => {
    const db = getStore();
    const ctx = getAuthenticatedContext(req);
    const targetType = req.body?.targetType === 'series' ? 'series' : 'movie';
    const targetId = cleanStr(req.body?.targetId || '', 140);
    const episodeCode = req.body?.episodeCode ? cleanStr(req.body.episodeCode, 32) : null;
    const requestedResolution = req.body?.resolution ? (cleanStr(req.body.resolution, 16) as VideoResolution) : null;
    const requestedSourceId = req.body?.sourceId ? cleanStr(req.body.sourceId, 80) : null;

    const { movie, series, episode } = findTargetItem(db, targetType, targetId, episodeCode);
    const isStaff = Boolean(ctx && ['super_admin', 'admin', 'moderator'].includes(ctx.user.role));
    if (targetType === 'movie' && (!movie || (!isStaff && !isMoviePublished(movie)))) {
      res.status(404).json({ error: 'Movie unavailable' });
      return;
    }
    if (targetType === 'series' && (!series || (!isStaff && series.isPublished === false))) {
      res.status(404).json({ error: 'Series unavailable' });
      return;
    }

    const access = resolveTargetAccess(db, ctx?.user || null, targetType, targetId, episodeCode);
    if (!access) {
      res.status(404).json({ error: 'Title unavailable' });
      return;
    }

    const rawActiveSources = (
      targetType === 'movie' ? movie?.videoSources || [] : episode?.videoSources || []
    ).filter((s) => s.status === 'active');

    let chosenSource = requestedSourceId
      ? access.resolutions.find((r) => r.sourceId === requestedSourceId) || null
      : null;

    if (!chosenSource && requestedResolution) {
      const candidates = access.resolutions.filter((r) => r.resolution === requestedResolution);
      chosenSource =
        candidates.find((r) => r.watchAllowed && r.isDefault) ||
        candidates.find((r) => r.watchAllowed) ||
        candidates[0] ||
        null;
      if (!chosenSource && access.resolutions.length > 0) {
        res.status(404).json({ error: `Resolution ${requestedResolution} is not uploaded for "${access.title}".` });
        return;
      }
    }

    if (chosenSource && !chosenSource.watchAllowed) {
      res.status(403).json({
        error:
          chosenSource.lockReason ||
          `Upgrade to CinaStar Premium to stream "${access.title}" in ${chosenSource.resolution}.`,
        code: chosenSource.sourceType === 'embed' && !chosenSource.embedAllowed ? 'EMBED_NOT_ALLOWED' : 'PREMIUM_REQUIRED',
        resolution: chosenSource.resolution,
        access,
      });
      return;
    }

    if (!chosenSource && access.resolutions.length > 0) {
      const allowedList = access.resolutions.filter((r) => r.watchAllowed);
      if (allowedList.length === 0) {
        res.status(403).json({
          error: `Sign in or upgrade to CinaStar Premium to unlock playback for "${access.title}".`,
          code: 'PREMIUM_REQUIRED',
          access,
        });
        return;
      }
      if (access.defaultQuality && access.defaultQuality !== 'auto') {
        const defaultQualityMatches = allowedList.filter((r) => r.resolution === access.defaultQuality);
        if (defaultQualityMatches.length > 0) {
          chosenSource = defaultQualityMatches.find((r) => r.isDefault) || defaultQualityMatches[0];
        }
      }
      if (!chosenSource) {
        chosenSource =
          allowedList.find((r) => r.isDefault) ||
          allowedList[allowedList.length - 1];
      }
    }

    // Legacy title-level fallback when no multi-resolution sources are attached yet
    const legacyPremium =
      targetType === 'movie' ? Boolean(movie?.isPremium) : Boolean(episode?.isPremium ?? series?.isPremium);
    if (access.resolutions.length === 0 && legacyPremium) {
      const pub = ctx ? toPublicUser(db, ctx.user, ctx.sessionId) : null;
      const staffOrPremium = Boolean(pub && ['super_admin', 'admin', 'moderator', 'premium_user'].includes(pub.role));
      if (!pub || (!staffOrPremium && !pub.activeSubscription)) {
        res.status(403).json({
          error: `Upgrade to CinaStar Premium to unlock full 4K playback for "${access.title}".`,
          code: 'PREMIUM_REQUIRED',
          access,
        });
        return;
      }
    }

    if (targetType === 'movie' && movie) {
      movie.viewCount = Number(movie.viewCount || 0) + 1;
    } else if (episode) {
      episode.viewCount = Number(episode.viewCount || 0) + 1;
    }

    if (ctx) {
      const entryTitle = cleanStr(req.body?.displayTitle || access.title, 180);
      const subtitle = cleanStr(req.body?.subtitle || '', 180);
      const quality = cleanStr(chosenSource?.resolution || req.body?.quality || '720p', 48);
      const posterUrl = req.body?.posterUrl ? cleanStr(req.body.posterUrl, 255) : null;
      const prevHist = ctx.user.history.find(
        (h) =>
          h.targetType === targetType &&
          h.targetId === access.targetId &&
          (!episodeCode || h.episodeCode === episodeCode),
      );

      ctx.user.history = [
        {
          id: prevHist?.id || `hist-${Date.now()}`,
          targetType,
          targetId: access.targetId,
          episodeCode: episodeCode || undefined,
          title: entryTitle,
          subtitle,
          posterUrl,
          quality,
          progressPercent: prevHist?.progressPercent ?? 12,
          progressSeconds: prevHist?.progressSeconds ?? 0,
          durationSeconds: prevHist?.durationSeconds ?? 0,
          completed: prevHist?.completed ?? false,
          watchedAt: new Date().toISOString(),
        },
        ...ctx.user.history
          .filter(
            (h) =>
              !(
                h.targetType === targetType &&
                h.targetId === access.targetId &&
                (!episodeCode || h.episodeCode === episodeCode)
              ),
          )
          .slice(0, 29),
      ];
    }
    saveStore();

    const toPlaybackSource = (r: (typeof access.resolutions)[number]): AuthorizedPlaybackSource | null => {
      const rawSrc = rawActiveSources.find((s) => s.id === r.sourceId);
      if (!rawSrc) return null;

      let resolvedStreamUrl: string | null = null;
      let resolvedEmbedUrl: string | null = null;

      if (r.sourceType === 'embed') {
        const candidate = rawSrc.embedUrl || rawSrc.externalUrl || rawSrc.streamUrl;
        if (!isEmbedDomainAllowed(candidate, access.allowedEmbedDomains)) return null;
        resolvedEmbedUrl = sanitizeSafeUrl(candidate, false, 700);
        if (!resolvedEmbedUrl) return null;
      } else if (
        r.sourceType === 'upload' &&
        (rawSrc.storageKey || (rawSrc.streamUrl || rawSrc.externalUrl || '').startsWith('/uploads/'))
      ) {
        const streamToken = signMediaToken({
          kind: 'stream',
          userId: ctx?.user.id ?? null,
          targetType,
          targetId: access.targetId,
          episodeCode,
          resolution: r.resolution,
          sourceId: r.sourceId,
        });
        resolvedStreamUrl = `/api/media/stream/${encodeURIComponent(streamToken)}`;
      } else {
        resolvedStreamUrl = sanitizeSafeUrl(rawSrc.streamUrl || rawSrc.externalUrl, true, 700);
        if (!resolvedStreamUrl) return null;
      }

      return {
        sourceId: r.sourceId,
        resolution: r.resolution,
        sourceType: r.sourceType,
        sourceCategory: r.sourceCategory,
        videoFormat: r.videoFormat,
        mimeType: r.mimeType,
        sourceLabel: r.sourceLabel,
        providerName: r.providerName,
        language: r.language,
        audioQuality: r.audioQuality,
        streamUrl: resolvedStreamUrl,
        embedUrl: resolvedEmbedUrl,
        isDefault: r.isDefault,
        priority: r.priority,
      };
    };

    const allowedPlayback = access.resolutions
      .filter((r) => r.watchAllowed)
      .map(toPlaybackSource)
      .filter((item): item is AuthorizedPlaybackSource => item !== null);

    let activePlayback = chosenSource ? toPlaybackSource(chosenSource) : null;
    if (!activePlayback && allowedPlayback.length > 0) {
      activePlayback = allowedPlayback[0];
    }

    // Put active first, then remaining authorized fallbacks in priority order
    const fallbackSources = activePlayback
      ? [activePlayback, ...allowedPlayback.filter((s) => s.sourceId !== activePlayback!.sourceId)]
      : allowedPlayback;

    let streamUrl: string | null = activePlayback?.streamUrl || null;
    const embedUrl: string | null = activePlayback?.embedUrl || null;
    if (!activePlayback && access.resolutions.length === 0) {
      streamUrl = sanitizeSafeUrl(movie?.videoSourceUrl || episode?.videoSourceUrl, true, 700);
    }

    res.json({
      authorized: true,
      isPremium: chosenSource ? chosenSource.watchAccessRule === 'premium' : legacyPremium,
      title: access.title,
      resolution: activePlayback?.resolution || chosenSource?.resolution || null,
      sourceId: activePlayback?.sourceId || chosenSource?.sourceId || null,
      sourceType: activePlayback?.sourceType || chosenSource?.sourceType || 'url',
      sourceCategory: activePlayback?.sourceCategory || chosenSource?.sourceCategory || 'mp4',
      videoFormat: activePlayback?.videoFormat || chosenSource?.videoFormat || 'mp4',
      mimeType: activePlayback?.mimeType || chosenSource?.mimeType || 'video/mp4',
      streamUrl,
      videoSourceUrl: streamUrl || embedUrl,
      embedUrl,
      fallbackSources,
      defaultQuality: access.defaultQuality || 'auto',
      access,
    });
  });

  // Protected Download Authorization Check (Independent from Watch Permission)
  router.post('/catalog/download', (req, res) => {
    const db = getStore();
    const ctx = getAuthenticatedContext(req);
    const targetType = req.body?.targetType === 'series' ? 'series' : 'movie';
    const targetId = cleanStr(req.body?.targetId || '', 140);
    const episodeCode = req.body?.episodeCode ? cleanStr(req.body.episodeCode, 32) : null;
    const resolution = cleanStr(req.body?.resolution || '', 16) as VideoResolution;
    const requestedSourceId = req.body?.sourceId ? cleanStr(req.body.sourceId, 80) : null;

    if (!VIDEO_RESOLUTIONS.includes(resolution)) {
      res.status(400).json({ error: 'Valid video resolution is required for download.' });
      return;
    }

    const { movie, series, episode } = findTargetItem(db, targetType, targetId, episodeCode);
    const isStaff = Boolean(ctx && ['super_admin', 'admin', 'moderator'].includes(ctx.user.role));
    if (targetType === 'movie' && (!movie || (!isStaff && !isMoviePublished(movie)))) {
      res.status(404).json({ error: 'Movie unavailable' });
      return;
    }
    if (targetType === 'series' && (!series || (!isStaff && series.isPublished === false))) {
      res.status(404).json({ error: 'Series unavailable' });
      return;
    }

    const access = resolveTargetAccess(db, ctx?.user || null, targetType, targetId, episodeCode);
    if (!access || !access.downloadsEnabled) {
      res.status(403).json({
        error: 'Downloads are currently disabled for this title.',
        code: 'DOWNLOAD_DISABLED',
      });
      return;
    }

    const rawActiveSources = (
      targetType === 'movie' ? movie?.videoSources || [] : episode?.videoSources || []
    ).filter((s) => s.status === 'active');

    let chosen = requestedSourceId
      ? access.resolutions.find((r) => r.sourceId === requestedSourceId) || null
      : null;

    if (!chosen) {
      const sameRes = access.resolutions.filter((r) => r.resolution === resolution);
      chosen = sameRes.find((r) => r.downloadAllowed) || sameRes[0] || null;
    }

    if (!chosen) {
      res.status(404).json({ error: `${resolution} file is not available for download.` });
      return;
    }
    if (!chosen.downloadAllowed) {
      const needsPremium = chosen.downloadAccessRule === 'premium';
      res.status(403).json({
        error: needsPremium
          ? `Upgrade to CinaStar Premium to download "${access.title}" in ${resolution}.`
          : !chosen.hasDownloadUrl
            ? `No downloadable video file is attached for ${resolution}.`
            : `Downloads for ${resolution} are disabled by administrator.`,
        code: needsPremium ? 'PREMIUM_REQUIRED' : 'DOWNLOAD_DISABLED',
      });
      return;
    }

    if (targetType === 'movie' && movie) {
      movie.downloadCount = Number(movie.downloadCount || 0) + 1;
    } else if (episode) {
      episode.downloadCount = Number(episode.downloadCount || 0) + 1;
    }

    const accessUsed =
      ctx && ['super_admin', 'admin', 'moderator'].includes(ctx.user.role)
        ? 'admin'
        : chosen.downloadAccessRule === 'premium'
          ? 'premium'
          : 'free';

    db.downloadHistory.unshift({
      id: db.nextIds.downloadHistory++,
      userId: ctx?.user.id ?? null,
      userEmail: ctx?.user.email ?? null,
      targetType,
      targetId: access.targetId,
      episodeCode,
      title: access.title,
      resolution,
      fileSizeLabel: chosen.fileSizeLabel,
      accessUsed,
      ipAddress: getClientIp(req),
      downloadedAt: new Date().toISOString(),
    });
    if (db.downloadHistory.length > 1000) db.downloadHistory.length = 1000;
    saveStore();

    const rawSrc = rawActiveSources.find((s) => s.id === chosen!.sourceId);
    const safeSlug = slugifyTitle(access.title);
    const ext = ['mp4', 'webm', 'mkv'].includes(chosen.videoFormat) ? chosen.videoFormat : 'mp4';
    const fileName = rawSrc?.fileName || `${safeSlug}-${resolution}.${ext}`;

    const directDl = rawSrc?.downloadUrl || (rawSrc?.sourceType === 'url' && ['mp4', 'webm', 'mkv'].includes(rawSrc.videoFormat) ? rawSrc.streamUrl || rawSrc.externalUrl : null);
    if (directDl && /^https?:\/\//i.test(directDl) && !(rawSrc?.sourceType === 'upload' && rawSrc.storageKey)) {
      res.json({
        authorized: true,
        downloadUrl: directDl,
        fileName,
        resolution,
        fileSizeLabel: chosen.fileSizeLabel,
        isExternal: true,
        providerName: chosen.providerName,
      });
      return;
    }

    const downloadToken = signMediaToken({
      kind: 'download',
      userId: ctx?.user.id ?? null,
      targetType,
      targetId: access.targetId,
      episodeCode,
      resolution,
      sourceId: chosen.sourceId,
    });

    res.json({
      authorized: true,
      downloadUrl: `/api/media/download/${encodeURIComponent(downloadToken)}`,
      fileName,
      resolution,
      fileSizeLabel: chosen.fileSizeLabel,
      isExternal: false,
      providerName: chosen.providerName,
    });
  });

  // Tokenized Private Stream & Attachment Delivery (HTTP 206 Range + S3 Presigned Redirect Supported)
  router.get('/media/stream/:token', (req, res) => {
    const payload = verifyMediaToken(req.params.token);
    if (!payload || payload.kind !== 'stream') {
      res.status(403).json({ error: 'Invalid or expired stream token.' });
      return;
    }
    const db = getStore();
    const source = findVideoSourceForToken(db, payload);
    if (!source || !source.watchEnabled) {
      res.status(404).json({ error: 'Video stream unavailable.' });
      return;
    }
    const mimeType = getMimeTypeForVideoFormat(source.videoFormat, source.sourceCategory);
    if (source.sourceType === 'upload' && (source.storageProvider === 's3' || source.s3Key)) {
      const s3Key = source.s3Key || source.storageKey || '';
      const signed = presignS3Url(db.storageSettings, 'GET', s3Key, 900);
      if (signed) {
        res.redirect(302, signed.url);
        return;
      }
      if (source.streamUrl && /^https?:\/\//i.test(source.streamUrl)) {
        res.redirect(302, source.streamUrl);
        return;
      }
      res.status(503).json({ error: 'S3 storage credentials are missing for streaming.' });
      return;
    }
    if (source.sourceType === 'upload' && source.storageKey) {
      const safeKey = sanitizeStorageKey(source.storageKey);
      if (!safeKey) {
        res.status(400).json({ error: 'Invalid media storage key.' });
        return;
      }
      const { privateDir } = getActiveStorageDirs(db.storageSettings);
      const activePath = path.resolve(privateDir, safeKey);
      const legacyPath = path.resolve(PRIVATE_VIDEOS_DIR, safeKey);
      if (activePath.startsWith(privateDir + path.sep) && fs.existsSync(activePath)) {
        streamLocalVideoFile(req, res, activePath, mimeType, null);
        return;
      }
      if (legacyPath.startsWith(PRIVATE_VIDEOS_DIR + path.sep) && fs.existsSync(legacyPath)) {
        streamLocalVideoFile(req, res, legacyPath, mimeType, null);
        return;
      }
      res.status(404).json({ error: 'Video file not found in private storage.' });
      return;
    }
    const extOrLocalUrl = source.streamUrl || source.externalUrl;
    if (extOrLocalUrl && /^https?:\/\//i.test(extOrLocalUrl)) {
      res.redirect(302, extOrLocalUrl);
      return;
    }
    if (extOrLocalUrl && extOrLocalUrl.startsWith('/uploads/')) {
      const rel = extOrLocalUrl.replace(/^\/uploads\//, '');
      const fullPath = path.resolve(UPLOADS_ROOT, rel);
      if (fullPath.startsWith(UPLOADS_ROOT + path.sep)) {
        streamLocalVideoFile(req, res, fullPath, mimeType, null);
        return;
      }
    }
    res.status(404).json({ error: 'Video stream source missing.' });
  });

  router.get('/media/download/:token', (req, res) => {
    const payload = verifyMediaToken(req.params.token);
    if (!payload || payload.kind !== 'download') {
      res.status(403).json({ error: 'Invalid or expired download token.' });
      return;
    }
    const db = getStore();
    const source = findVideoSourceForToken(db, payload);
    if (!source || !source.downloadEnabled) {
      res.status(404).json({ error: 'Download source unavailable.' });
      return;
    }
    const ext = ['mp4', 'webm', 'mkv'].includes(source.videoFormat) ? source.videoFormat : 'mp4';
    const baseName = source.fileName || `${slugifyTitle(payload.targetId)}-${payload.resolution}.${ext}`;
    if (source.sourceType === 'upload' && (source.storageProvider === 's3' || source.s3Key)) {
      const s3Key = source.s3Key || source.storageKey || '';
      const signed = presignS3Url(db.storageSettings, 'GET', s3Key, 900);
      if (signed) {
        res.redirect(302, signed.url);
        return;
      }
      if (source.downloadUrl && /^https?:\/\//i.test(source.downloadUrl)) {
        res.redirect(302, source.downloadUrl);
        return;
      }
      res.status(503).json({ error: 'S3 storage credentials are missing for download.' });
      return;
    }
    if (source.sourceType === 'upload' && source.storageKey) {
      const safeKey = sanitizeStorageKey(source.storageKey);
      if (!safeKey) {
        res.status(400).json({ error: 'Invalid media storage key.' });
        return;
      }
      const { privateDir } = getActiveStorageDirs(db.storageSettings);
      const activePath = path.resolve(privateDir, safeKey);
      const legacyPath = path.resolve(PRIVATE_VIDEOS_DIR, safeKey);
      if (activePath.startsWith(privateDir + path.sep) && fs.existsSync(activePath)) {
        streamLocalVideoFile(req, res, activePath, 'application/octet-stream', baseName);
        return;
      }
      if (legacyPath.startsWith(PRIVATE_VIDEOS_DIR + path.sep) && fs.existsSync(legacyPath)) {
        streamLocalVideoFile(req, res, legacyPath, 'application/octet-stream', baseName);
        return;
      }
      res.status(404).json({ error: 'Video file not found in private storage.' });
      return;
    }
    const dlCandidate = source.downloadUrl || source.streamUrl || source.externalUrl;
    if (dlCandidate && dlCandidate.startsWith('/uploads/')) {
      const rel = dlCandidate.replace(/^\/uploads\//, '');
      const fullPath = path.resolve(UPLOADS_ROOT, rel);
      if (fullPath.startsWith(UPLOADS_ROOT + path.sep)) {
        streamLocalVideoFile(req, res, fullPath, 'application/octet-stream', baseName);
        return;
      }
    }
    if (dlCandidate && /^https?:\/\//i.test(dlCandidate)) {
      res.redirect(302, dlCandidate);
      return;
    }
    res.status(404).json({ error: 'Download source missing.' });
  });

  // Public Contact / Support / DMCA / Title Request Ticket Submission
  router.post('/support/tickets', (req, res) => {
    if (isRateLimited(`tickets:${getClientIp(req)}`, 10, 10 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many ticket submissions. Please try again later.' });
      return;
    }
    const db = getStore();
    const ctx = getAuthenticatedContext(req);
    const contactName = cleanStr(req.body?.contactName || ctx?.user.fullName, 120);
    const contactEmail = cleanStr(req.body?.contactEmail || ctx?.user.email, 191).toLowerCase();
    const subject = cleanStr(req.body?.subject, 180);
    const message = cleanStr(req.body?.message, 3000);
    const ticketTypeRaw = cleanStr(req.body?.ticketType || 'support', 24);
    const ticketType =
      ticketTypeRaw === 'title_request' || ticketTypeRaw === 'dmca' ? ticketTypeRaw : 'support';

    if (!contactName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail) || !subject || !message) {
      res.status(400).json({ error: 'Name, valid email, subject, and message are required.' });
      return;
    }

    const now = new Date().toISOString();
    const ticket = {
      id: db.nextIds.ticket++,
      userId: ctx?.user.id || null,
      contactName,
      contactEmail,
      subject,
      message,
      ticketType: ticketType as 'support' | 'title_request' | 'dmca',
      status: 'open' as const,
      adminReply: null,
      createdAt: now,
      updatedAt: now,
    };
    db.tickets.unshift(ticket);
    notifyAdmins(db, {
      title: `New ${ticketType === 'dmca' ? 'DMCA Notice' : ticketType === 'title_request' ? 'Title Request' : 'Support Ticket'}`,
      message: `${contactName} (${contactEmail}): ${subject}`,
      category: 'support',
      severity: ticketType === 'dmca' ? 'warning' : 'info',
      actionSection: 'tickets',
      actionTargetId: String(ticket.id),
      actorEmail: contactEmail,
      eventKey: `ticket_created:${ticket.id}`,
      broadcast: false,
    });
    saveStore();
    broadcastSync('notifications', { scope: 'admin' });
    res.status(201).json({ ticket });
  });

  // Authentication Routes
  router.post('/auth/register', (req, res) => {
    if (isRateLimited(`register:${getClientIp(req)}`, 8, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many registration attempts from this address. Wait 15 minutes.' });
      return;
    }
    const db = getStore();
    const fullName = cleanStr(req.body?.fullName, 120);
    const email = cleanStr(req.body?.email, 191).toLowerCase();
    const password = String(req.body?.password || '');

    if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Valid full name and email address are required.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }
    if (email === getPrimaryAdminEmail()) {
      res.status(403).json({ error: 'This email is reserved for platform ownership.' });
      return;
    }
    if (db.users.some((u) => u.email === email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const rememberMe = Boolean(req.body?.rememberMe);
    const sharedDevice = Boolean(req.body?.sharedDevice);
    const currencyCtx = buildCurrencyContext(db, req, null);

    const now = new Date().toISOString();
    const id = db.nextIds.user++;
    const user: StoredUserRecord = {
      id,
      uuid: crypto.randomUUID(),
      fullName,
      email,
      passwordHash: hashPassword(password),
      avatarUrl: null,
      role: 'standard_user', // Strict server-enforced default role
      status: 'active',
      mustChangePassword: false,
      preferredQuality: '1080p FHD',
      preferredAudio: 'Original',
      preferredCurrency: currencyCtx.suggestedCurrency,
      countryCode: currencyCtx.detectedCountry,
      subtitlesDefault: true,
      autoplayNext: true,
      lastLoginAt: now,
      lastLoginIp: getClientIp(req),
      createdAt: now,
      uploadsCount: 0,
      wallet: { availableBalance: 0, pendingBalance: 0, totalDeposited: 0, currency: 'USD' },
      watchlistMovieIds: [],
      followedSeriesIds: [],
      favoriteIds: [],
      history: [],
    };
    db.users.push(user);
    notifyUser(db, {
      userId: id,
      title: 'Welcome to CinaStar',
      message: 'Your member account is active. Top up your wallet or upgrade to Premium anytime.',
      category: 'account',
      severity: 'success',
      actionUrl: '/user',
      eventKey: `user_welcome:${id}`,
      broadcast: false,
    });
    notifyAdmins(db, {
      title: 'New Member Registration',
      message: `${fullName} (${email}) joined CinaStar as Standard User.`,
      category: 'account',
      severity: 'info',
      actionSection: 'users',
      actionTargetId: String(id),
      actorEmail: email,
      eventKey: `admin_new_user:${id}`,
      broadcast: false,
    });
    logSecurityEvent(db, id, 'user_registered', 'info', 'New standard_user registered', getClientIp(req));
    const session = issueSession(db, user, req, res, { rememberMe, sharedDevice });
    saveStore();
    broadcastSync('notifications', { scope: 'all' });

    res.status(201).json({
      user: toPublicUser(db, user, session.sessionId),
      token: session.token,
      csrfToken: session.csrfToken,
      rememberMe: session.rememberMe,
    });
  });

  router.post('/auth/login', (req, res) => {
    ensureEnvAdminIfConfigured();
    const db = getStore();
    const email = cleanStr(req.body?.email, 191).toLowerCase();
    const password = String(req.body?.password || '');
    const rememberMe = Boolean(req.body?.rememberMe);
    const sharedDevice = Boolean(req.body?.sharedDevice);
    const totpCode = cleanStr(req.body?.totpCode || '', 24);
    const ip = getClientIp(req);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password) {
      res.status(400).json({ error: 'Valid email and password are required.' });
      return;
    }

    const windowStart = Date.now() - 15 * 60 * 1000;
    const recentFailures = db.loginAttempts.filter(
      (a) =>
        !a.wasSuccessful &&
        new Date(a.attemptedAt).getTime() >= windowStart &&
        (a.email === email || a.ipAddress === ip),
    ).length;

    if (recentFailures >= 5) {
      logSecurityEvent(db, null, 'login_rate_limited', 'warning', `Rate limited login for ${email}`, ip);
      notifyAdmins(db, {
        title: 'Security Alert: Login Rate Limit Triggered',
        message: `Multiple failed sign-in attempts blocked for ${email} from IP ${ip}.`,
        category: 'security',
        severity: 'critical',
        actionSection: 'security',
        actorEmail: email,
        eventKey: `login_rl:${email}:${Math.floor(Date.now() / (5 * 60 * 1000))}`,
      });
      saveStore();
      res.status(429).json({ error: 'Too many failed login attempts. Wait 15 minutes before retrying.' });
      return;
    }

    const user = db.users.find((u) => u.email === email && !u.deletedAt);
    const valid = Boolean(user && verifyPassword(password, user.passwordHash));
    if (!user || !valid) {
      db.loginAttempts.unshift({
        email,
        ipAddress: ip,
        wasSuccessful: false,
        userAgent: cleanStr(req.headers['user-agent'] || 'unknown', 255),
        attemptedAt: new Date().toISOString(),
      });
      logSecurityEvent(db, user?.id || null, 'login_failed', 'warning', `Failed sign-in for ${email}`, ip);
      if (user && (user.role === 'super_admin' || user.role === 'admin')) {
        notifyAdmins(db, {
          title: 'Admin Sign-In Failed Attempt',
          message: `Failed sign-in attempt for privileged account ${email} from IP ${ip}.`,
          category: 'security',
          severity: 'warning',
          actionSection: 'security',
          actorEmail: email,
        });
      }
      saveStore();
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (user.status !== 'active') {
      logSecurityEvent(
        db,
        user.id,
        'login_blocked_status',
        'warning',
        `Blocked sign-in: account status is ${user.status}`,
        ip,
      );
      saveStore();
      res.status(403).json({ error: `Account is ${user.status}. Please contact support.` });
      return;
    }

    // Verify RFC-6238 TOTP MFA if enabled on this account
    const mfaRec = db.userMfa.find((m) => m.userId === user.id && m.enabled);
    if (mfaRec) {
      if (!totpCode) {
        res.status(200).json({
          mfaRequired: true,
          message: 'Two-factor authentication code is required for this account.',
        });
        return;
      }
      const backupHash = hashToken(totpCode.toUpperCase());
      const backupIdx = mfaRec.backupCodeHashes.indexOf(backupHash);
      const validTotp = verifyTotpCode(mfaRec.secret, totpCode);
      if (!validTotp && backupIdx < 0) {
        logSecurityEvent(db, user.id, 'mfa_failed', 'warning', `Invalid 2FA code for ${email}`, ip);
        saveStore();
        res.status(401).json({ error: 'Invalid two-factor authentication code.', mfaRequired: true });
        return;
      }
      if (backupIdx >= 0) {
        mfaRec.backupCodeHashes.splice(backupIdx, 1);
      }
    }

    const now = new Date().toISOString();
    const userAgentClean = cleanStr(req.headers['user-agent'] || 'unknown', 255);
    const priorSuccesses = db.loginAttempts.filter((a) => a.email === email && a.wasSuccessful);
    const isNewDevice =
      priorSuccesses.length > 0 &&
      !priorSuccesses.some((a) => a.ipAddress === ip && a.userAgent === userAgentClean);

    user.lastLoginAt = now;
    user.lastLoginIp = ip;
    db.loginAttempts.unshift({
      email,
      ipAddress: ip,
      wasSuccessful: true,
      userAgent: userAgentClean,
      attemptedAt: now,
    });
    logSecurityEvent(
      db,
      user.id,
      'login_success',
      isNewDevice ? 'warning' : 'info',
      `${isNewDevice ? 'New device/IP ' : ''}User signed in (${rememberMe && !sharedDevice ? 'Remember Me 30d' : 'Standard session'})`,
      ip,
    );
    if (isNewDevice) {
      notifyUser(db, {
        userId: user.id,
        title: 'New Device Sign-In Detected',
        message: `Your account signed in from IP ${ip}. If this wasn't you, change your password immediately.`,
        category: 'security',
        severity: 'warning',
        actionUrl: '/user',
      });
      if (user.role === 'super_admin' || user.role === 'admin') {
        notifyAdmins(db, {
          title: 'Admin New Device Sign-In',
          message: `Privileged account ${user.email} signed in from a new device/IP (${ip}).`,
          category: 'security',
          severity: 'warning',
          actionSection: 'security',
          actorEmail: user.email,
        });
      }
    }
    const session = issueSession(db, user, req, res, { rememberMe, sharedDevice });
    saveStore();

    res.json({
      user: toPublicUser(db, user, session.sessionId),
      token: session.token,
      csrfToken: session.csrfToken,
      rememberMe: session.rememberMe,
    });
  });

  // Remember Me Rotating Refresh Token Endpoint
  router.post('/auth/refresh', (req, res) => {
    const rotated = rotateRefreshToken(req, res);
    if (rotated.ok === false) {
      res.status(401).json({ error: rotated.error });
      return;
    }
    res.json({
      user: toPublicUser(rotated.db, rotated.user, rotated.sessionId),
      csrfToken: rotated.csrfToken,
      rememberMe: true,
    });
  });

  router.post('/auth/logout', (req, res) => {
    const ctx = getAuthenticatedContext(req);
    if (ctx) {
      const nowIso = new Date().toISOString();
      const s = ctx.db.sessions.find((item) => item.id === ctx.sessionId);
      if (s) s.revokedAt = nowIso;
      ctx.db.refreshTokens.forEach((r) => {
        if (r.sessionId === ctx.sessionId && !r.revokedAt) r.revokedAt = nowIso;
      });
      logSecurityEvent(ctx.db, ctx.user.id, 'user_logout', 'info', 'Session terminated via universal lamp logout', getClientIp(req));
      saveStore();
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  router.get('/auth/me', (req, res) => {
    const ctx = getAuthenticatedContext(req);
    if (!ctx) {
      res.json({ user: null });
      return;
    }
    res.json({ user: toPublicUser(ctx.db, ctx.user, ctx.sessionId) });
  });

  router.post('/auth/change-password', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const user = req.authUser!;
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');

    if (!verifyPassword(currentPassword, user.passwordHash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters long.' });
      return;
    }

    user.passwordHash = hashPassword(newPassword);
    user.mustChangePassword = false;
    const revoked = revokeAllUserSessionsAndTokens(db, user.id, req.authSessionId);
    logSecurityEvent(
      db,
      user.id,
      'password_changed',
      'info',
      `Account password updated (revoked ${revoked} other sessions/tokens)`,
      getClientIp(req),
    );
    notifyUser(db, {
      userId: user.id,
      title: 'Password Changed',
      message: `Your account password was updated. ${revoked} other active session(s) were signed out.`,
      category: 'security',
      severity: 'info',
      actionUrl: '/user',
    });
    saveStore();
    res.json({ ok: true, revokedOtherSessions: revoked, user: toPublicUser(db, user, req.authSessionId) });
  });

  // TOTP Multi-Factor Authentication (Super Admin & User Security)
  router.post('/auth/mfa/setup', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const user = req.authUser!;
    const secret = generateBase32Secret(20);
    const now = new Date().toISOString();
    let rec = db.userMfa.find((m) => m.userId === user.id);
    if (!rec) {
      rec = {
        userId: user.id,
        enabled: false,
        secret: '',
        pendingSecret: secret,
        backupCodeHashes: [],
        verifiedAt: null,
        updatedAt: now,
      };
      db.userMfa.push(rec);
    } else {
      rec.pendingSecret = secret;
      rec.updatedAt = now;
    }
    saveStore();

    const issuer = encodeURIComponent(db.website.siteName || 'CinaStar');
    const accountName = encodeURIComponent(user.email);
    const otpauthUrl = `otpauth://totp/${issuer}:${accountName}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
    res.json({
      setup: {
        secret,
        otpauthUrl,
        issuer: db.website.siteName || 'CinaStar',
        accountName: user.email,
      },
    });
  });

  router.post('/auth/mfa/verify-enable', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const user = req.authUser!;
    const code = cleanStr(req.body?.code || '', 12);
    const rec = db.userMfa.find((m) => m.userId === user.id);
    if (!rec || !rec.pendingSecret) {
      res.status(400).json({ error: 'Initialize MFA setup first.' });
      return;
    }
    if (!verifyTotpCode(rec.pendingSecret, code)) {
      res.status(401).json({ error: 'Invalid 6-digit authenticator verification code.' });
      return;
    }

    const backupCodes = Array.from({ length: 6 }, () =>
      crypto.randomBytes(4).toString('hex').toUpperCase(),
    );
    rec.secret = rec.pendingSecret;
    rec.pendingSecret = null;
    rec.enabled = true;
    rec.backupCodeHashes = backupCodes.map((c) => hashToken(c));
    rec.verifiedAt = new Date().toISOString();
    rec.updatedAt = rec.verifiedAt;

    logSecurityEvent(db, user.id, 'mfa_enabled', 'info', 'TOTP MFA enabled on account', getClientIp(req));
    saveStore();
    res.json({ ok: true, backupCodes, user: toPublicUser(db, user, req.authSessionId) });
  });

  router.post('/auth/mfa/disable', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const user = req.authUser!;
    const password = String(req.body?.password || '');
    const code = cleanStr(req.body?.code || '', 24);
    if (!verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'Current password verification failed.' });
      return;
    }
    const rec = db.userMfa.find((m) => m.userId === user.id && m.enabled);
    if (rec && !verifyTotpCode(rec.secret, code)) {
      res.status(401).json({ error: 'Valid 6-digit authenticator code required to disable MFA.' });
      return;
    }
    db.userMfa = db.userMfa.filter((m) => m.userId !== user.id);
    logSecurityEvent(db, user.id, 'mfa_disabled', 'warning', 'TOTP MFA disabled by account owner', getClientIp(req));
    saveStore();
    res.json({ ok: true, user: toPublicUser(db, user, req.authSessionId) });
  });

  router.post('/auth/forgot-password', (req, res) => {
    if (isRateLimited(`forgot:${getClientIp(req)}`, 8, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many password reset attempts. Please wait 15 minutes.' });
      return;
    }
    const db = getStore();
    const email = cleanStr(req.body?.email, 191).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Valid email address required.' });
      return;
    }
    const user = db.users.find((u) => u.email === email);
    if (user) {
      const rawToken = crypto.randomBytes(24).toString('hex');
      db.resetTokens.push({
        id: db.nextIds.resetToken++,
        userId: user.id,
        tokenHash: hashToken(rawToken),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
        usedAt: null,
      });
      logSecurityEvent(db, user.id, 'password_reset_requested', 'info', 'Password reset token generated', getClientIp(req));
      saveStore();
    }
    const smtpConfigured = Boolean(process.env.SMTP_HOST?.trim());
    res.json({
      ok: true,
      smtpConfigured,
      message: smtpConfigured
        ? 'If that email exists, reset instructions have been dispatched via SMTP.'
        : 'Password reset recorded. SMTP mail delivery is not configured in this preview environment; contact your platform administrator to reset access.',
    });
  });

  router.post('/auth/reset-password', (req, res) => {
    if (isRateLimited(`reset:${getClientIp(req)}`, 10, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many password reset attempts. Please wait 15 minutes.' });
      return;
    }
    const db = getStore();
    const token = cleanStr(req.body?.token, 128);
    const newPassword = String(req.body?.newPassword || '');
    if (!token || token.length < 12) {
      res.status(400).json({ error: 'A valid password reset token is required.' });
      return;
    }
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters long.' });
      return;
    }
    const tokenHash = hashToken(token);
    const nowMs = Date.now();
    const record = db.resetTokens.find(
      (rt) => rt.tokenHash === tokenHash && !rt.usedAt && new Date(rt.expiresAt).getTime() > nowMs,
    );
    if (!record) {
      res.status(400).json({ error: 'Reset token is invalid or has expired.' });
      return;
    }
    const user = db.users.find((u) => u.id === record.userId && !u.deletedAt);
    if (!user) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    record.usedAt = new Date(nowMs).toISOString();
    user.passwordHash = hashPassword(newPassword);
    user.mustChangePassword = false;
    const revoked = revokeAllUserSessionsAndTokens(db, user.id);
    logSecurityEvent(
      db,
      user.id,
      'password_reset_completed',
      'info',
      `Password reset completed via token (revoked ${revoked} active sessions)`,
      getClientIp(req),
    );
    notifyUser(db, {
      userId: user.id,
      title: 'Password Reset Completed',
      message: 'Your CinaStar password was reset successfully and all previous sessions were signed out.',
      category: 'security',
      severity: 'info',
      actionUrl: '/user',
    });
    saveStore();
    res.json({ ok: true, message: 'Password updated successfully. You can now sign in with your new password.' });
  });

  // Authenticated User Panel Endpoints
  router.get('/user/dashboard', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const user = req.authUser!;
    const uid = user.id;
    const nowMs = Date.now();
    const latestSubscription = db.subscriptions.find((s) => s.userId === uid) || null;

    res.json({
      user: toPublicUser(db, user, req.authSessionId),
      currencyContext: buildCurrencyContext(db, req, user),
      watchlistMovieIds: user.watchlistMovieIds,
      followedSeriesIds: user.followedSeriesIds,
      favoriteIds: user.favoriteIds,
      history: user.history,
      transactions: db.transactions.filter((t) => t.userId === uid),
      paymentTransactions: (db.paymentTransactions || []).filter((pt) => pt.userId === uid),
      subscriptionHistory: (db.subscriptionHistory || []).filter((sh) => sh.userId === uid),
      latestSubscription,
      activeOffers: getPublicVisibleOffers(db, nowMs),
      serverNow: new Date(nowMs).toISOString(),
      deposits: db.deposits.filter((d) => d.userId === uid),
      notifications: db.notifications.filter((n) => n.userId === uid),
      tickets: db.tickets.filter((t) => t.userId === uid),
      sessions: db.sessions
        .filter((s) => s.userId === uid && !s.revokedAt && new Date(s.expiresAt).getTime() > nowMs)
        .map((s) => ({
          id: s.id,
          ipAddress: s.ipAddress,
          userAgent: s.userAgent,
          deviceLabel: s.deviceLabel || parseDeviceLabel(s.userAgent),
          rememberMe: Boolean(s.rememberMe),
          sharedDevice: Boolean(s.sharedDevice),
          lastActiveAt: s.lastActiveAt || s.createdAt,
          createdAt: s.createdAt,
          expiresAt: s.expiresAt,
          isCurrent: s.id === req.authSessionId,
        })),
      loginHistory: db.loginAttempts.filter((a) => a.email === user.email).slice(0, 20),
      paymentMethods: db.paymentMethods.filter(
        (pm) => pm.isActive && db.paymentControls.allowedMethods.includes(pm.methodType),
      ),
      binanceConfigured: isBinanceConfigured(),
    });
  });

  router.put('/user/preferences', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const user = req.authUser!;
    const previousName = user.fullName;
    if (req.body?.fullName) user.fullName = cleanStr(req.body.fullName, 120);
    if (['4K UHD', '1080p FHD', '720p HD'].includes(req.body?.preferredQuality)) {
      user.preferredQuality = req.body.preferredQuality;
    }
    if (req.body?.preferredAudio) user.preferredAudio = cleanStr(req.body.preferredAudio, 32);
    if (req.body?.preferredCurrency) {
      const code = normalizeCurrencyCode(req.body.preferredCurrency);
      const curCfg = db.currencies.find((c) => c.code === code && c.enabled);
      if (curCfg) user.preferredCurrency = code;
    }
    if (req.body?.countryCode) {
      user.countryCode = cleanStr(req.body.countryCode, 8).toUpperCase();
    }
    if (typeof req.body?.subtitlesDefault === 'boolean') user.subtitlesDefault = req.body.subtitlesDefault;
    if (typeof req.body?.autoplayNext === 'boolean') user.autoplayNext = req.body.autoplayNext;
    if (previousName !== user.fullName) {
      notifyUser(db, {
        userId: user.id,
        title: 'Profile Updated',
        message: `Your CinaStar display name was updated to "${user.fullName}".`,
        category: 'account',
        severity: 'info',
        actionUrl: '/user',
      });
    }
    saveStore();
    res.json({ user: toPublicUser(db, user, req.authSessionId) });
  });

  router.post('/user/watchlist/toggle', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const targetType = req.body?.targetType === 'series' ? 'series' : 'movie';
    const targetId = cleanStr(req.body?.targetId, 140);
    if (!targetId) {
      res.status(400).json({ error: 'targetId required' });
      return;
    }
    if (targetType === 'movie') {
      user.watchlistMovieIds = user.watchlistMovieIds.includes(targetId)
        ? user.watchlistMovieIds.filter((id) => id !== targetId)
        : [...user.watchlistMovieIds, targetId];
    } else {
      user.followedSeriesIds = user.followedSeriesIds.includes(targetId)
        ? user.followedSeriesIds.filter((id) => id !== targetId)
        : [...user.followedSeriesIds, targetId];
    }
    saveStore();
    res.json({
      watchlistMovieIds: user.watchlistMovieIds,
      followedSeriesIds: user.followedSeriesIds,
    });
  });

  router.post('/user/favorites/toggle', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const targetId = cleanStr(req.body?.targetId, 140);
    if (!targetId) {
      res.status(400).json({ error: 'targetId required' });
      return;
    }
    user.favoriteIds = user.favoriteIds.includes(targetId)
      ? user.favoriteIds.filter((id) => id !== targetId)
      : [...user.favoriteIds, targetId];
    saveStore();
    res.json({ favoriteIds: user.favoriteIds });
  });

  router.delete('/user/history', requireAuth, (req: AuthenticatedRequest, res) => {
    req.authUser!.history = [];
    saveStore();
    res.json({ ok: true });
  });

  router.post('/user/watch-progress', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const user = req.authUser!;
    const targetType = req.body?.targetType === 'series' ? 'series' : 'movie';
    const targetId = cleanStr(req.body?.targetId, 140);
    const episodeCode = req.body?.episodeCode ? cleanStr(req.body.episodeCode, 32) : undefined;
    const progressSeconds = Math.max(0, Math.round(Number(req.body?.progressSeconds || 0)));
    const durationSeconds = Math.max(0, Math.round(Number(req.body?.durationSeconds || 0)));
    const deltaSeconds = Math.min(120, Math.max(0, Math.round(Number(req.body?.deltaSeconds || 0))));

    if (!targetId) {
      res.status(400).json({ error: 'targetId required' });
      return;
    }

    const percent =
      durationSeconds > 0 ? Math.min(100, Math.max(1, Math.round((progressSeconds / durationSeconds) * 100))) : 25;
    const existing = user.history.find(
      (h) => h.targetType === targetType && h.targetId === targetId && (!episodeCode || h.episodeCode === episodeCode),
    );
    const title = cleanStr(req.body?.title || existing?.title || targetId, 180);
    const subtitle = cleanStr(req.body?.subtitle || existing?.subtitle || '', 180);
    const quality = cleanStr(req.body?.quality || existing?.quality || '720p', 48);
    const posterUrl = req.body?.posterUrl ? cleanStr(req.body.posterUrl, 255) : existing?.posterUrl || null;

    user.history = [
      {
        id: existing?.id || `hist-${Date.now()}`,
        targetType,
        targetId,
        episodeCode,
        title,
        subtitle,
        posterUrl,
        quality,
        progressPercent: percent,
        progressSeconds,
        durationSeconds,
        completed: percent >= 90,
        watchedAt: new Date().toISOString(),
      },
      ...user.history
        .filter(
          (h) => !(h.targetType === targetType && h.targetId === targetId && (!episodeCode || h.episodeCode === episodeCode)),
        )
        .slice(0, 29),
    ];

    if (deltaSeconds > 0 && targetType === 'movie') {
      const m = db.movies.find((item) => item.id === targetId || item.slug === targetId);
      if (m) m.watchSecondsTotal = Number(m.watchSecondsTotal || 0) + deltaSeconds;
    }

    saveStore();
    res.json({ history: user.history });
  });

  router.get('/user/downloads', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getStore();
    res.json({
      downloads: db.downloadHistory.filter((d) => d.userId === req.authUser!.id).slice(0, 100),
    });
  });

  router.get('/user/notifications', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const list = db.notifications.filter((n) => n.userId === req.authUser!.id);
    res.json({
      notifications: list,
      unreadCount: list.filter((n) => !n.isRead).length,
    });
  });

  router.post('/user/notifications/read', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getStore();
    db.notifications.forEach((n) => {
      if (n.userId === req.authUser!.id) n.isRead = true;
    });
    saveStore();
    broadcastSync('notifications', { scope: 'user', userId: req.authUser!.id });
    res.json({ ok: true });
  });

  router.post('/user/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const nid = Number(req.params.id);
    const item = db.notifications.find((n) => n.id === nid && n.userId === req.authUser!.id);
    if (item) {
      item.isRead = true;
      saveStore();
      broadcastSync('notifications', { scope: 'user', userId: req.authUser!.id });
    }
    res.json({ ok: true, notification: item || null });
  });

  router.delete('/user/notifications/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const nid = Number(req.params.id);
    const beforeLen = db.notifications.length;
    db.notifications = db.notifications.filter((n) => !(n.id === nid && n.userId === req.authUser!.id));
    if (db.notifications.length !== beforeLen) {
      saveStore();
      broadcastSync('notifications', { scope: 'user', userId: req.authUser!.id });
    }
    res.json({ ok: true });
  });

  // Member Wallet Withdrawal Requests & History
  router.get('/user/withdrawals', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getStore();
    res.json({
      withdrawals: (db.withdrawalRequests || []).filter((w) => w.userId === req.authUser!.id),
    });
  });

  router.post('/user/withdrawals', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const user = req.authUser!;
    const amountUsd = roundCurrency(Number(req.body?.amountUsd || 0), 2);
    const currency = normalizeCurrencyCode(req.body?.currency || user.preferredCurrency || 'USD');
    const payoutMethod = ['bank', 'iban', 'binance_pay'].includes(String(req.body?.payoutMethod))
      ? (String(req.body.payoutMethod) as 'bank' | 'iban' | 'binance_pay')
      : 'bank';
    const payoutAccount = cleanStr(req.body?.payoutAccount, 240);
    const note = cleanStr(req.body?.note || '', 240) || null;

    if (!Number.isFinite(amountUsd) || amountUsd < 1) {
      res.status(400).json({ error: 'Minimum withdrawal request is $1.00 USD.' });
      return;
    }
    if (!payoutAccount || payoutAccount.length < 4) {
      res.status(400).json({ error: 'Destination payout account, IBAN, or Binance Pay ID is required.' });
      return;
    }
    if (toMinorUnits(user.wallet.availableBalance) < toMinorUnits(amountUsd)) {
      res.status(400).json({
        error: `Insufficient available balance ($${user.wallet.availableBalance.toFixed(2)} USD).`,
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const before = user.wallet.availableBalance;
    const after = fromMinorUnits(toMinorUnits(before) - toMinorUnits(amountUsd));
    user.wallet.availableBalance = after;
    const referenceCode = `WDR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    const withdrawal = {
      id: db.nextIds.withdrawal++,
      userId: user.id,
      userName: user.fullName,
      userEmail: user.email,
      amountUsd,
      currency,
      payoutMethod,
      payoutAccount,
      referenceCode,
      status: 'pending' as const,
      note,
      reviewedBy: null,
      reviewedAt: null,
      reviewNote: null,
      createdAt: nowIso,
    };
    db.withdrawalRequests.unshift(withdrawal);
    db.transactions.unshift({
      id: db.nextIds.walletTx++,
      userId: user.id,
      userName: user.fullName,
      userEmail: user.email,
      txType: 'withdrawal_debit',
      amount: amountUsd,
      originalAmount: amountUsd,
      originalCurrency: 'USD',
      balanceBefore: before,
      balanceAfter: after,
      referenceCode,
      note: `Withdrawal hold (${payoutMethod.toUpperCase()} — ${payoutAccount})`,
      createdAt: nowIso,
    });

    notifyUser(db, {
      userId: user.id,
      title: `Withdrawal Requested (${referenceCode})`,
      message: `$${amountUsd.toFixed(2)} USD payout to ${payoutMethod.toUpperCase()} is awaiting admin review.`,
      category: 'withdrawal',
      severity: 'info',
      actionUrl: '/user',
      eventKey: `withdrawal_req:${withdrawal.id}`,
      broadcast: false,
    });
    notifyAdmins(db, {
      title: `Withdrawal Request (${referenceCode})`,
      message: `${user.fullName} requested $${amountUsd.toFixed(2)} USD via ${payoutMethod.toUpperCase()}.`,
      category: 'withdrawal',
      severity: 'warning',
      actionSection: 'withdrawals',
      actionTargetId: String(withdrawal.id),
      actorEmail: user.email,
      eventKey: `admin_withdrawal_req:${withdrawal.id}`,
      broadcast: false,
    });
    saveStore();
    broadcastSync('notifications', { scope: 'all' });
    broadcastSync('users', { userId: user.id });

    res.status(201).json({
      withdrawal,
      user: toPublicUser(db, user, req.authSessionId),
    });
  });

  router.post('/user/sessions/:id/revoke', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const sid = Number(req.params.id);
    const session = db.sessions.find((s) => s.id === sid && s.userId === req.authUser!.id);
    if (!session) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    const nowIso = new Date().toISOString();
    session.revokedAt = nowIso;
    db.refreshTokens.forEach((r) => {
      if (r.sessionId === sid && !r.revokedAt) r.revokedAt = nowIso;
    });
    saveStore();
    res.json({ ok: true });
  });

  router.post('/user/sessions/revoke-others', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const count = revokeAllUserSessionsAndTokens(db, req.authUser!.id, req.authSessionId);
    logSecurityEvent(
      db,
      req.authUser!.id,
      'sessions_revoked_others',
      'info',
      `User signed out ${count} other device sessions`,
      getClientIp(req),
    );
    saveStore();
    res.json({ ok: true, revokedCount: count });
  });

  // Wallet Top-Up Deposit Requests ($0.01 - $10,000 USD equivalent across USD/PKR/INR + Idempotency + Receipt)
  router.post('/wallet/deposit', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const user = req.authUser!;
    const methodType = cleanStr(req.body?.methodType, 32);
    const currency = normalizeCurrencyCode(req.body?.currency || user.preferredCurrency || 'USD');
    const rawAmount = Number(req.body?.amount || 0);
    if (!Number.isFinite(rawAmount) || rawAmount <= 0 || (currency === 'USD' && rawAmount < 0.01)) {
      res.status(400).json({ error: 'Minimum deposit is $0.01 USD equivalent.' });
      return;
    }
    const originalAmount = roundCurrency(rawAmount, 2);
    const txReference = cleanStr(req.body?.txReference, 140);
    const proofUrl = req.body?.proofUrl ? cleanStr(req.body.proofUrl, 255) : null;
    const idempotencyKey = req.body?.idempotencyKey ? cleanStr(req.body.idempotencyKey, 128) : null;

    if (idempotencyKey) {
      const existing = db.deposits.find(
        (d) => d.userId === user.id && d.idempotencyKey === idempotencyKey,
      );
      if (existing) {
        res.status(200).json({
          deposit: existing,
          receipt: buildDepositReceipt(db, existing),
          user: toPublicUser(db, user, req.authSessionId),
          idempotentReplay: true,
        });
        return;
      }
    }

    const pm = db.paymentMethods.find(
      (m) =>
        m.methodType === methodType &&
        m.isActive &&
        db.paymentControls.allowedMethods.includes(m.methodType),
    );
    if (!pm) {
      res.status(400).json({ error: 'Selected payment method is currently disabled or unavailable.' });
      return;
    }

    if (db.paymentControls.requireReceiptUploadForManual && pm.methodType !== 'binance_pay' && !proofUrl && !txReference) {
      res.status(400).json({ error: 'Transaction reference or payment proof receipt is required.' });
      return;
    }

    const pendingCount = db.deposits.filter((d) => d.userId === user.id && d.status === 'pending').length;
    if (pendingCount >= (db.paymentControls.maxPendingDepositsPerUser || 5)) {
      res.status(429).json({
        error: `You already have ${pendingCount} pending deposits awaiting review. Please wait before submitting another.`,
      });
      return;
    }

    const check = validateDepositBounds(db, originalAmount, currency);
    if (check.ok === false) {
      res.status(400).json({ error: check.error });
      return;
    }

    const { conversion, flaggedSuspicious, flagReason } = check;
    const now = new Date().toISOString();
    const referenceCode = `DEP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const deposit = {
      id: db.nextIds.deposit++,
      userId: user.id,
      userName: user.fullName,
      userEmail: user.email,
      methodType: pm.methodType,
      displayName: pm.displayName,
      referenceCode,
      amount: conversion.netCreditedUsd,
      originalAmount: conversion.originalAmount,
      originalCurrency: conversion.originalCurrency,
      exchangeRateUsed: conversion.rateFromUsd,
      settlementCurrency: conversion.originalCurrency,
      settlementAmount: conversion.originalAmount,
      feeAmount: conversion.feeUsd,
      baseGrossAmount: conversion.baseGrossUsd,
      idempotencyKey,
      gatewayTransactionId: txReference || null,
      flaggedSuspicious,
      flagReason,
      txReference: txReference || null,
      proofUrl,
      status: 'pending' as const,
      reviewedBy: null,
      reviewedAt: null,
      reviewNote: null,
      createdAt: now,
    };
    db.deposits.unshift(deposit);
    user.wallet.pendingBalance = fromMinorUnits(
      toMinorUnits(user.wallet.pendingBalance) + toMinorUnits(conversion.netCreditedUsd),
    );
    notifyUser(db, {
      userId: user.id,
      title: `Deposit Submitted (${referenceCode})`,
      message: `Your ${conversion.originalAmount.toFixed(2)} ${conversion.originalCurrency} ($${conversion.netCreditedUsd.toFixed(2)} USD net) request via ${pm.displayName} is awaiting verification.`,
      category: 'wallet',
      severity: 'info',
      actionUrl: '/user',
      eventKey: `deposit_sub:${deposit.id}`,
      broadcast: false,
    });
    notifyAdmins(db, {
      title: `New Deposit Pending (${referenceCode})`,
      message: `${user.fullName} submitted ${conversion.originalAmount.toFixed(2)} ${conversion.originalCurrency} ($${conversion.netCreditedUsd.toFixed(2)} USD) via ${pm.displayName}.`,
      category: 'wallet',
      severity: flaggedSuspicious ? 'critical' : 'info',
      actionSection: 'deposits',
      actionTargetId: String(deposit.id),
      actorEmail: user.email,
      eventKey: `admin_deposit_sub:${deposit.id}`,
      broadcast: false,
    });
    if (flaggedSuspicious) {
      logSecurityEvent(
        db,
        user.id,
        'high_value_deposit_flagged',
        'warning',
        `Flagged deposit ${referenceCode}: ${conversion.originalAmount.toFixed(2)} ${conversion.originalCurrency} ($${conversion.baseGrossUsd.toFixed(2)} USD)`,
        getClientIp(req),
      );
    }
    saveStore();
    broadcastSync('notifications', { scope: 'all' });
    res.status(201).json({
      deposit,
      receipt: buildDepositReceipt(db, deposit),
      user: toPublicUser(db, user, req.authSessionId),
    });
  });

  // Downloadable / Printable Deposit Receipt
  router.get('/wallet/receipt/:referenceCode', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const ref = cleanStr(req.params.referenceCode, 80);
    const deposit = db.deposits.find((d) => d.referenceCode === ref || String(d.id) === ref);
    if (!deposit) {
      res.status(404).json({ error: 'Receipt not found.' });
      return;
    }
    const isStaff = userHasPermission(req.authUser!, 'manage_payments');
    if (deposit.userId !== req.authUser!.id && !isStaff) {
      res.status(403).json({ error: 'Access denied for this receipt.' });
      return;
    }
    const receipt = buildDepositReceipt(db, deposit);
    if (req.query.format === 'html') {
      const esc = (v: unknown) =>
        String(v ?? '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
      const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Receipt ${esc(receipt.receiptNumber)}</title></head><body style="font-family:system-ui,sans-serif;background:#0e0e0e;color:#f5f5f5;padding:32px;max-width:640px;margin:0 auto;">
        <h1 style="margin:0 0 8px;">${esc(receipt.siteName)} — Payment Receipt</h1>
        <p style="color:#9ca3af;margin:0 0 24px;">Receipt #${esc(receipt.receiptNumber)} · Status: <strong>${esc(receipt.status.toUpperCase())}</strong></p>
        <table style="width:100%;border-collapse:collapse;border:1px solid #262626;">
          <tr><td style="padding:10px;border-bottom:1px solid #262626;color:#9ca3af;">Member</td><td style="padding:10px;border-bottom:1px solid #262626;">${esc(receipt.userName)} (${esc(receipt.userEmail)})</td></tr>
          <tr><td style="padding:10px;border-bottom:1px solid #262626;color:#9ca3af;">Reference Code</td><td style="padding:10px;border-bottom:1px solid #262626;">${esc(receipt.referenceCode)}</td></tr>
          <tr><td style="padding:10px;border-bottom:1px solid #262626;color:#9ca3af;">Payment Method</td><td style="padding:10px;border-bottom:1px solid #262626;">${esc(receipt.methodDisplayName)}</td></tr>
          <tr><td style="padding:10px;border-bottom:1px solid #262626;color:#9ca3af;">Submitted Amount</td><td style="padding:10px;border-bottom:1px solid #262626;">${receipt.originalAmount.toFixed(2)} ${esc(receipt.originalCurrency)}</td></tr>
          <tr><td style="padding:10px;border-bottom:1px solid #262626;color:#9ca3af;">Exchange Rate (1 USD)</td><td style="padding:10px;border-bottom:1px solid #262626;">${receipt.exchangeRateUsed} ${esc(receipt.originalCurrency)}</td></tr>
          <tr><td style="padding:10px;border-bottom:1px solid #262626;color:#9ca3af;">Gateway Fee (USD)</td><td style="padding:10px;border-bottom:1px solid #262626;">$${receipt.feeAmountUsd.toFixed(2)}</td></tr>
          <tr><td style="padding:10px;border-bottom:1px solid #262626;color:#9ca3af;">Net Wallet Credit (USD)</td><td style="padding:10px;border-bottom:1px solid #262626;"><strong>$${receipt.netCreditedUsd.toFixed(2)} USD</strong></td></tr>
          <tr><td style="padding:10px;color:#9ca3af;">Issued At</td><td style="padding:10px;">${esc(receipt.issuedAt)}</td></tr>
        </table></body></html>`;
      res.type('text/html').send(html);
      return;
    }
    res.json({ receipt });
  });

  // Binance Pay v2 Checkout (Honest credential check + $0.01-$10,000 USD settlement conversion)
  router.post('/payments/binance/create-order', requireAuth, async (req: AuthenticatedRequest, res) => {
    const db = getStore();
    if (!isBinanceConfigured()) {
      res.status(501).json({
        configured: false,
        error:
          'Binance Pay Merchant credentials (BINANCE_PAY_API_KEY and BINANCE_PAY_SECRET_KEY) are not configured on this server. Configure keys in .env or use Bank/IBAN/QR manual deposit.',
      });
      return;
    }

    const user = req.authUser!;
    const currency = normalizeCurrencyCode(req.body?.currency || user.preferredCurrency || 'USD');
    const originalAmount = roundCurrency(Number(req.body?.amount || 0), 2);
    const idempotencyKey = req.body?.idempotencyKey ? cleanStr(req.body.idempotencyKey, 128) : null;

    if (idempotencyKey) {
      const dup = db.deposits.find((d) => d.userId === user.id && d.idempotencyKey === idempotencyKey);
      if (dup) {
        res.status(200).json({ configured: true, deposit: dup, idempotentReplay: true });
        return;
      }
    }

    const check = validateDepositBounds(db, originalAmount, currency);
    if (check.ok === false) {
      res.status(400).json({ error: check.error });
      return;
    }
    const { conversion, flaggedSuspicious, flagReason } = check;
    const settlementUsdt = roundCurrency(conversion.baseGrossUsd, 2);

    try {
      const merchantTradeNo = `CNX${Date.now()}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const bodyObj = {
        env: { terminalType: 'WEB' },
        merchantTradeNo,
        orderAmount: settlementUsdt.toFixed(2),
        currency: 'USDT',
        goods: {
          goodsType: '02',
          goodsCategory: 'Z000',
          referenceGoodsId: 'cinastar_wallet_topup',
          goodsName: `CinaStar Wallet Top-Up (${conversion.originalAmount.toFixed(2)} ${conversion.originalCurrency})`,
        },
        returnUrl: cleanStr(req.body?.returnUrl || `${process.env.APP_URL || 'http://localhost:3000'}/user`, 255),
      };
      const bodyJson = JSON.stringify(bodyObj);
      const ts = Date.now();
      const nonce = crypto.randomBytes(16).toString('hex');
      const sig = signBinancePayload(ts, nonce, bodyJson, process.env.BINANCE_PAY_SECRET_KEY!);

      const resp = await fetch('https://bpay.binanceapi.com/binancepay/openapi/v2/order', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'BinancePay-Timestamp': String(ts),
          'BinancePay-Nonce': nonce,
          'BinancePay-Certificate-SN': process.env.BINANCE_PAY_API_KEY!,
          'BinancePay-Signature': sig,
        },
        body: bodyJson,
      });
      const json = (await resp.json()) as {
        status?: string;
        errorMessage?: string;
        data?: { checkoutUrl?: string; qrcodeLink?: string; prepayId?: string };
      };
      if (json.status !== 'SUCCESS') {
        res.status(400).json({ configured: true, error: json.errorMessage || 'Binance Pay API rejected order creation.' });
        return;
      }

      const now = new Date().toISOString();
      const deposit = {
        id: db.nextIds.deposit++,
        userId: user.id,
        userName: user.fullName,
        userEmail: user.email,
        methodType: 'binance_pay' as const,
        displayName: 'Binance Pay',
        referenceCode: merchantTradeNo,
        amount: conversion.netCreditedUsd,
        originalAmount: conversion.originalAmount,
        originalCurrency: conversion.originalCurrency,
        exchangeRateUsed: conversion.rateFromUsd,
        settlementCurrency: 'USDT',
        settlementAmount: settlementUsdt,
        feeAmount: conversion.feeUsd,
        baseGrossAmount: conversion.baseGrossUsd,
        idempotencyKey,
        gatewayTransactionId: json.data?.prepayId || merchantTradeNo,
        flaggedSuspicious,
        flagReason,
        txReference: merchantTradeNo,
        proofUrl: null,
        status: 'pending' as const,
        reviewedBy: null,
        reviewedAt: null,
        reviewNote: 'Awaiting Binance Pay webhook verification',
        createdAt: now,
      };
      db.deposits.unshift(deposit);
      user.wallet.pendingBalance = fromMinorUnits(
        toMinorUnits(user.wallet.pendingBalance) + toMinorUnits(conversion.netCreditedUsd),
      );
      saveStore();

      res.status(201).json({
        configured: true,
        deposit,
        checkoutUrl: json.data?.checkoutUrl,
        qrcodeLink: json.data?.qrcodeLink,
      });
    } catch {
      res.status(502).json({ configured: true, error: 'Unable to reach Binance Pay merchant API.' });
    }
  });

  // Binance Pay Webhook (HMAC-SHA512 verified + Idempotent Event Deduplication)
  router.post('/payments/binance/webhook', (req, res) => {
    if (!isBinanceConfigured()) {
      res.status(503).json({ returnCode: 'FAIL', returnMessage: 'Merchant keys missing' });
      return;
    }
    const ts = String(req.headers['binancepay-timestamp'] || '');
    const nonce = String(req.headers['binancepay-nonce'] || '');
    const sig = String(req.headers['binancepay-signature'] || '');
    const rawBody = JSON.stringify(req.body || {});
    if (!ts || !nonce || !sig) {
      res.status(401).json({ returnCode: 'FAIL', returnMessage: 'Missing signature headers' });
      return;
    }
    const expected = signBinancePayload(Number(ts), nonce, rawBody, process.env.BINANCE_PAY_SECRET_KEY!);
    const valid =
      expected.length === sig.length &&
      crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig.toUpperCase()));
    const db = getStore();
    if (!valid) {
      logSecurityEvent(db, null, 'binance_webhook_bad_sig', 'critical', 'Binance Pay webhook signature mismatch', getClientIp(req));
      saveStore();
      res.status(401).json({ returnCode: 'FAIL', returnMessage: 'Invalid signature' });
      return;
    }

    const bizId = cleanStr(req.body?.bizIdStr || req.body?.bizId || '', 191);
    const bizStatus = cleanStr(req.body?.bizStatus || '', 64);
    let parsedData: { merchantTradeNo?: string; prepayId?: string } = {};
    try {
      parsedData = typeof req.body?.data === 'string' ? JSON.parse(req.body.data) : req.body?.data || {};
    } catch {
      parsedData = {};
    }
    const tradeNo = cleanStr(parsedData.merchantTradeNo || '', 120);
    const eventKey = bizId || `${tradeNo}:${bizStatus}`;

    if (eventKey && db.paymentWebhookEvents.some((ev) => ev.provider === 'binance_pay' && ev.eventId === eventKey)) {
      res.json({ returnCode: 'SUCCESS', returnMessage: 'Already processed' });
      return;
    }

    db.paymentWebhookEvents.unshift({
      id: db.nextIds.webhookEvent++,
      provider: 'binance_pay',
      eventId: eventKey || `evt_${Date.now()}`,
      signatureValid: true,
      processedAt: new Date().toISOString(),
    });
    if (db.paymentWebhookEvents.length > 500) db.paymentWebhookEvents.length = 500;

    if (tradeNo) {
      const deposit = db.deposits.find((d) => d.referenceCode === tradeNo && d.methodType === 'binance_pay');
      const owner = deposit ? db.users.find((u) => u.id === deposit.userId) : undefined;
      const linkedTx = (db.paymentTransactions || []).find((pt) => pt.referenceCode === tradeNo);
      if (deposit && owner && deposit.status === 'pending') {
        const now = new Date().toISOString();
        if (bizStatus === 'PAY_SUCCESS') {
          deposit.status = 'approved';
          deposit.reviewedAt = now;
          deposit.reviewNote = 'Verified via Binance Pay HMAC-SHA512 webhook';
          owner.wallet.pendingBalance = Math.max(
            0,
            fromMinorUnits(toMinorUnits(owner.wallet.pendingBalance) - toMinorUnits(deposit.amount)),
          );

          if (linkedTx && linkedTx.txKind === 'gateway_subscription' && linkedTx.planId) {
            linkedTx.status = 'completed';
            linkedTx.webhookVerified = true;
            linkedTx.updatedAt = now;
            linkedTx.notes = 'Verified via Binance Pay HMAC-SHA512 webhook';
            const plan = db.plans.find((p) => p.id === linkedTx.planId);
            if (plan) {
              const nowDate = new Date();
              const hadActive = db.subscriptions.some(
                (s) => s.userId === owner.id && s.status === 'active' && Date.parse(s.expiresAt) > nowDate.getTime(),
              );
              db.subscriptions.forEach((s) => {
                if (s.userId === owner.id && s.status === 'active') s.status = 'expired';
              });
              const expiresAt = new Date(nowDate.getTime() + plan.durationDays * 86400 * 1000).toISOString();
              const subId = db.nextIds.subscription++;
              db.subscriptions.unshift({
                id: subId,
                userId: owner.id,
                planId: plan.id,
                planName: plan.name,
                planSlug: plan.slug,
                qualityLimit: plan.qualityLimit,
                allowedResolutions: plan.allowedResolutions || [...VIDEO_RESOLUTIONS],
                allowDownloads: plan.allowDownloads !== false,
                maxDevices: plan.maxDevices,
                status: 'active',
                offerId: linkedTx.offerId || null,
                offerTitle: linkedTx.offerTitle || null,
                couponCode: linkedTx.couponCode || null,
                startsAt: now,
                expiresAt,
                amountPaid: linkedTx.finalAmountUsd,
                walletTxId: null,
              });
              if (owner.role === 'standard_user') owner.role = 'premium_user';
              db.subscriptionHistory.unshift({
                id: db.nextIds.subscriptionHistory++,
                subscriptionId: subId,
                userId: owner.id,
                userEmail: owner.email,
                userName: owner.fullName,
                planId: plan.id,
                planName: plan.name,
                action: hadActive ? 'renewed' : 'purchased',
                offerId: linkedTx.offerId || null,
                offerTitle: linkedTx.offerTitle || null,
                couponCode: linkedTx.couponCode || null,
                originalPriceUsd: linkedTx.originalAmountUsd,
                discountUsd: linkedTx.discountAmountUsd,
                finalPaidUsd: linkedTx.finalAmountUsd,
                paymentMethod: 'binance_pay',
                actorEmail: owner.email,
                notes: `Binance Pay webhook verified (${tradeNo})`,
                createdAt: now,
              });
              if (linkedTx.offerId || linkedTx.couponCode) {
                if (linkedTx.couponCode) {
                  const coup = db.promoCoupons.find((c) => c.code.toUpperCase() === linkedTx.couponCode?.toUpperCase());
                  if (coup) coup.usedCount += 1;
                }
                db.offerRedemptions.unshift({
                  id: db.nextIds.offerRedemption++,
                  offerId: linkedTx.offerId || null,
                  offerTitle: linkedTx.offerTitle || null,
                  couponCode: linkedTx.couponCode || null,
                  userId: owner.id,
                  userEmail: owner.email,
                  planId: plan.id,
                  planName: plan.name,
                  originalPriceUsd: linkedTx.originalAmountUsd,
                  discountUsd: linkedTx.discountAmountUsd,
                  finalPaidUsd: linkedTx.finalAmountUsd,
                  paymentTransactionId: linkedTx.id,
                  createdAt: now,
                });
              }
              db.notifications.unshift({
                id: db.nextIds.notification++,
                userId: owner.id,
                title: `Premium Active: ${plan.name}`,
                message: `Binance Pay verified ($${linkedTx.finalAmountUsd.toFixed(2)}). Active until ${expiresAt.slice(0, 10)}.`,
                category: 'subscription',
                isRead: false,
                createdAt: now,
              });
              broadcastSync('users', { userId: owner.id });
            }
          } else {
            const before = owner.wallet.availableBalance;
            const after = fromMinorUnits(toMinorUnits(before) + toMinorUnits(deposit.amount));
            owner.wallet.availableBalance = after;
            owner.wallet.totalDeposited = fromMinorUnits(
              toMinorUnits(owner.wallet.totalDeposited) + toMinorUnits(deposit.amount),
            );
            db.transactions.unshift({
              id: db.nextIds.walletTx++,
              userId: owner.id,
              userName: owner.fullName,
              userEmail: owner.email,
              txType: 'deposit_credit',
              amount: deposit.amount,
              originalAmount: deposit.originalAmount,
              originalCurrency: deposit.originalCurrency,
              exchangeRateUsed: deposit.exchangeRateUsed,
              feeAmount: deposit.feeAmount,
              balanceBefore: before,
              balanceAfter: after,
              referenceCode: `TX-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
              note: `Binance Pay verified (${deposit.referenceCode})`,
              createdAt: now,
            });
          }
        } else if (bizStatus === 'PAY_CLOSED') {
          deposit.status = 'failed';
          deposit.reviewedAt = now;
          deposit.reviewNote = 'Binance Pay checkout closed or expired';
          owner.wallet.pendingBalance = Math.max(
            0,
            fromMinorUnits(toMinorUnits(owner.wallet.pendingBalance) - toMinorUnits(deposit.amount)),
          );
          if (linkedTx && linkedTx.status === 'pending') {
            linkedTx.status = 'failed';
            linkedTx.updatedAt = now;
            linkedTx.notes = 'Binance Pay checkout closed or expired';
          }
        }
      }
    }
    saveStore();
    res.json({ returnCode: 'SUCCESS', returnMessage: null });
  });

  // Purchase Subscription Using Wallet Balance (Authoritative Server Offer + Coupon Verification)
  router.post('/subscriptions/purchase', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const user = req.authUser!;
    const planId = Number(req.body?.planId);
    const plan = db.plans.find((p) => p.id === planId && p.isActive);
    if (!plan) {
      res.status(404).json({ error: 'Subscription plan unavailable.' });
      return;
    }

    const offerId = typeof req.body?.offerId === 'string' && req.body.offerId.trim() ? req.body.offerId.trim() : null;
    const couponCode =
      typeof req.body?.couponCode === 'string' && req.body.couponCode.trim()
        ? req.body.couponCode.trim().toUpperCase()
        : null;

    const quote = quotePlanSubscription({
      db,
      plan,
      userId: user.id,
      offerId,
      couponCode,
    });

    if (offerId && quote.offerError) {
      res.status(400).json({ error: quote.offerError });
      return;
    }
    if (couponCode && quote.couponError) {
      res.status(400).json({ error: quote.couponError });
      return;
    }

    const finalPrice = quote.finalPriceUsd;
    if (user.wallet.availableBalance < finalPrice) {
      res.status(402).json({
        error: `Insufficient wallet balance ($${user.wallet.availableBalance.toFixed(2)}). Plan requires $${finalPrice.toFixed(2)}.`,
      });
      return;
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const before = user.wallet.availableBalance;
    const after = Math.round((before - finalPrice) * 100) / 100;
    user.wallet.availableBalance = after;

    const hadActive = db.subscriptions.some(
      (s) => s.userId === user.id && s.status === 'active' && Date.parse(s.expiresAt) > now.getTime(),
    );

    const refCode = `SUB-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const txId = db.nextIds.walletTx++;
    db.transactions.unshift({
      id: txId,
      userId: user.id,
      userName: user.fullName,
      userEmail: user.email,
      txType: 'subscription_debit',
      amount: finalPrice,
      balanceBefore: before,
      balanceAfter: after,
      referenceCode: refCode,
      note: `Subscribed to ${plan.name} (${plan.durationDays} days)${quote.appliedOffer ? ` · Offer: ${quote.appliedOffer.title}` : ''}${quote.appliedCoupon ? ` · Coupon: ${quote.appliedCoupon.code}` : ''}`,
      createdAt: nowIso,
    });

    const paymentTxId = db.nextIds.paymentTransaction++;
    db.paymentTransactions.unshift({
      id: paymentTxId,
      referenceCode: refCode,
      userId: user.id,
      userEmail: user.email,
      userName: user.fullName,
      txKind: 'subscription_checkout',
      paymentGateway: 'wallet',
      planId: plan.id,
      planName: plan.name,
      offerId: quote.appliedOffer?.id || null,
      offerTitle: quote.appliedOffer?.title || null,
      couponCode: quote.appliedCoupon?.code || null,
      originalAmountUsd: quote.originalPriceUsd,
      discountAmountUsd: quote.totalDiscountUsd,
      finalAmountUsd: finalPrice,
      currency: 'USD',
      status: 'completed',
      gatewayOrderId: null,
      webhookVerified: true,
      idempotencyKey: null,
      proofUrl: null,
      txReference: refCode,
      notes: `Wallet instant checkout (${plan.name})`,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    db.subscriptions.forEach((s) => {
      if (s.userId === user.id && s.status === 'active') s.status = 'expired';
    });

    const expiresAt = new Date(now.getTime() + plan.durationDays * 86400 * 1000).toISOString();
    const subId = db.nextIds.subscription++;
    db.subscriptions.unshift({
      id: subId,
      userId: user.id,
      planId: plan.id,
      planName: plan.name,
      planSlug: plan.slug,
      qualityLimit: plan.qualityLimit,
      allowedResolutions: plan.allowedResolutions || [...VIDEO_RESOLUTIONS],
      allowDownloads: plan.allowDownloads !== false,
      maxDevices: plan.maxDevices,
      status: 'active',
      offerId: quote.appliedOffer?.id || null,
      offerTitle: quote.appliedOffer?.title || null,
      couponCode: quote.appliedCoupon?.code || null,
      startsAt: nowIso,
      expiresAt,
      amountPaid: finalPrice,
      walletTxId: txId,
    });

    db.subscriptionHistory.unshift({
      id: db.nextIds.subscriptionHistory++,
      subscriptionId: subId,
      userId: user.id,
      userEmail: user.email,
      userName: user.fullName,
      planId: plan.id,
      planName: plan.name,
      action: hadActive ? 'renewed' : 'purchased',
      offerId: quote.appliedOffer?.id || null,
      offerTitle: quote.appliedOffer?.title || null,
      couponCode: quote.appliedCoupon?.code || null,
      originalPriceUsd: quote.originalPriceUsd,
      discountUsd: quote.totalDiscountUsd,
      finalPaidUsd: finalPrice,
      paymentMethod: 'wallet',
      actorEmail: user.email,
      notes: `Wallet checkout (${plan.durationDays} days)`,
      createdAt: nowIso,
    });

    if (quote.appliedOffer || quote.appliedCoupon) {
      if (quote.appliedCoupon) {
        const coup = db.promoCoupons.find((c) => c.id === quote.appliedCoupon!.id);
        if (coup) coup.usedCount += 1;
      }
      db.offerRedemptions.unshift({
        id: db.nextIds.offerRedemption++,
        offerId: quote.appliedOffer?.id || null,
        offerTitle: quote.appliedOffer?.title || null,
        couponCode: quote.appliedCoupon?.code || null,
        userId: user.id,
        userEmail: user.email,
        planId: plan.id,
        planName: plan.name,
        originalPriceUsd: quote.originalPriceUsd,
        discountUsd: quote.totalDiscountUsd,
        finalPaidUsd: finalPrice,
        paymentTransactionId: paymentTxId,
        createdAt: nowIso,
      });
    }

    if (user.role === 'standard_user') {
      user.role = 'premium_user';
    }

    notifyUser(db, {
      userId: user.id,
      title: `Premium Active: ${plan.name}`,
      message: `Charged $${finalPrice.toFixed(2)} from wallet. Active until ${expiresAt.slice(0, 10)}.`,
      category: 'subscription',
      severity: 'success',
      actionUrl: '/user',
      eventKey: `sub_purchase:${subId}`,
      broadcast: false,
    });
    notifyAdmins(db, {
      title: `Subscription Purchased: ${plan.name}`,
      message: `${user.fullName} (${user.email}) activated ${plan.name} ($${finalPrice.toFixed(2)} USD via wallet).`,
      category: 'subscription',
      severity: 'success',
      actionSection: 'subscriptions-manager',
      actionTargetId: String(subId),
      actorEmail: user.email,
      eventKey: `admin_sub_purchase:${subId}`,
      broadcast: false,
    });

    saveStore();
    broadcastSync('users', { userId: user.id });
    broadcastSync('notifications', { scope: 'all' });
    res.json({ user: toPublicUser(db, user, req.authSessionId), quote });
  });

  // Gateway Subscription Checkout (Creates pending verification order; NEVER unlocks before webhook or admin approval)
  router.post('/subscriptions/checkout/gateway', requireAuth, async (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const user = req.authUser!;
    const planId = Number(req.body?.planId);
    const plan = db.plans.find((p) => p.id === planId && p.isActive);
    if (!plan) {
      res.status(404).json({ error: 'Subscription plan unavailable.' });
      return;
    }
    const methodType = cleanStr(req.body?.methodType || 'bank', 24) as 'binance_pay' | 'bank' | 'iban' | 'qr';
    const pm = db.paymentMethods.find(
      (m) => m.methodType === methodType && m.isActive && db.paymentControls.allowedMethods.includes(m.methodType),
    );
    if (!pm) {
      res.status(400).json({ error: `Payment gateway "${methodType}" is unavailable or disabled.` });
      return;
    }

    const offerId = typeof req.body?.offerId === 'string' && req.body.offerId.trim() ? req.body.offerId.trim() : null;
    const couponCode =
      typeof req.body?.couponCode === 'string' && req.body.couponCode.trim()
        ? req.body.couponCode.trim().toUpperCase()
        : null;
    const idempotencyKey = req.body?.idempotencyKey ? cleanStr(req.body.idempotencyKey, 128) : null;

    if (idempotencyKey) {
      const existingTx = db.paymentTransactions.find(
        (t) => t.userId === user.id && t.idempotencyKey === idempotencyKey,
      );
      if (existingTx) {
        res.json({ transaction: existingTx, idempotentReplay: true, pendingVerification: existingTx.status === 'pending' });
        return;
      }
    }

    const quote = quotePlanSubscription({ db, plan, userId: user.id, offerId, couponCode });
    if (offerId && quote.offerError) {
      res.status(400).json({ error: quote.offerError });
      return;
    }
    if (couponCode && quote.couponError) {
      res.status(400).json({ error: quote.couponError });
      return;
    }

    const finalUsd = quote.finalPriceUsd;
    const nowIso = new Date().toISOString();
    const refCode = `SUBGW-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    if (methodType === 'binance_pay') {
      if (!isBinanceConfigured()) {
        res.status(501).json({
          configured: false,
          error: 'Binance Pay merchant API keys are not configured on this server. Choose Bank/IBAN/QR or Wallet Balance.',
        });
        return;
      }
      try {
        const bodyObj = {
          env: { terminalType: 'WEB' },
          merchantTradeNo: refCode,
          orderAmount: finalUsd.toFixed(2),
          currency: 'USDT',
          goods: {
            goodsType: '02',
            goodsCategory: 'Z000',
            referenceGoodsId: plan.slug,
            goodsName: `CinaStar ${plan.name}`,
          },
          returnUrl: `${process.env.APP_URL || 'http://localhost:3000'}/user`,
        };
        const bodyJson = JSON.stringify(bodyObj);
        const ts = Date.now();
        const nonce = crypto.randomBytes(16).toString('hex');
        const sig = signBinancePayload(ts, nonce, bodyJson, process.env.BINANCE_PAY_SECRET_KEY!);
        const resp = await fetch('https://bpay.binanceapi.com/binancepay/openapi/v2/order', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'BinancePay-Timestamp': String(ts),
            'BinancePay-Nonce': nonce,
            'BinancePay-Certificate-SN': process.env.BINANCE_PAY_API_KEY!,
            'BinancePay-Signature': sig,
          },
          body: bodyJson,
        });
        const json = (await resp.json()) as {
          status?: string;
          errorMessage?: string;
          data?: { checkoutUrl?: string; qrcodeLink?: string; prepayId?: string };
        };
        if (json.status !== 'SUCCESS') {
          res.status(400).json({ error: json.errorMessage || 'Binance Pay rejected checkout creation.' });
          return;
        }
        const deposit = {
          id: db.nextIds.deposit++,
          userId: user.id,
          userName: user.fullName,
          userEmail: user.email,
          methodType: 'binance_pay' as const,
          displayName: 'Binance Pay (Subscription)',
          referenceCode: refCode,
          amount: finalUsd,
          originalAmount: finalUsd,
          originalCurrency: 'USD' as const,
          exchangeRateUsed: 1,
          settlementCurrency: 'USDT',
          settlementAmount: finalUsd,
          feeAmount: 0,
          baseGrossAmount: finalUsd,
          idempotencyKey,
          gatewayTransactionId: json.data?.prepayId || refCode,
          txReference: refCode,
          proofUrl: null,
          status: 'pending' as const,
          reviewedBy: null,
          reviewedAt: null,
          reviewNote: `Subscription checkout (${plan.name}) awaiting Binance Pay HMAC webhook`,
          createdAt: nowIso,
        };
        db.deposits.unshift(deposit);
        const tx = {
          id: db.nextIds.paymentTransaction++,
          referenceCode: refCode,
          userId: user.id,
          userEmail: user.email,
          userName: user.fullName,
          txKind: 'gateway_subscription' as const,
          paymentGateway: 'binance_pay' as const,
          planId: plan.id,
          planName: plan.name,
          offerId: quote.appliedOffer?.id || null,
          offerTitle: quote.appliedOffer?.title || null,
          couponCode: quote.appliedCoupon?.code || null,
          originalAmountUsd: quote.originalPriceUsd,
          discountAmountUsd: quote.totalDiscountUsd,
          finalAmountUsd: finalUsd,
          currency: 'USD' as const,
          status: 'pending' as const,
          gatewayOrderId: json.data?.prepayId || refCode,
          webhookVerified: false,
          idempotencyKey,
          proofUrl: null,
          txReference: refCode,
          notes: `Awaiting Binance Pay HMAC webhook verification`,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        db.paymentTransactions.unshift(tx);
        saveStore();
        res.status(201).json({
          transaction: tx,
          quote,
          pendingVerification: true,
          checkoutUrl: json.data?.checkoutUrl || null,
          qrcodeLink: json.data?.qrcodeLink || null,
        });
        return;
      } catch {
        res.status(502).json({ error: 'Unable to reach Binance Pay merchant API.' });
        return;
      }
    }

    const txReference = cleanStr(req.body?.txReference || '', 128) || null;
    const proofUrl = req.body?.proofUrl ? sanitizeSafeUrl(req.body.proofUrl, true, 400) : null;
    if (db.paymentControls.requireReceiptUploadForManual && !proofUrl && !txReference) {
      res.status(400).json({ error: 'Transaction reference or payment proof screenshot is required for manual gateway verification.' });
      return;
    }

    const deposit = {
      id: db.nextIds.deposit++,
      userId: user.id,
      userName: user.fullName,
      userEmail: user.email,
      methodType,
      displayName: `${pm.displayName} (Subscription)`,
      referenceCode: refCode,
      amount: finalUsd,
      originalAmount: finalUsd,
      originalCurrency: 'USD' as const,
      exchangeRateUsed: 1,
      settlementCurrency: 'USD',
      settlementAmount: finalUsd,
      feeAmount: 0,
      baseGrossAmount: finalUsd,
      idempotencyKey,
      gatewayTransactionId: null,
      txReference,
      proofUrl,
      status: 'pending' as const,
      reviewedBy: null,
      reviewedAt: null,
      reviewNote: `Subscription checkout (${plan.name}) pending verification`,
      createdAt: nowIso,
    };
    db.deposits.unshift(deposit);
    const tx = {
      id: db.nextIds.paymentTransaction++,
      referenceCode: refCode,
      userId: user.id,
      userEmail: user.email,
      userName: user.fullName,
      txKind: 'gateway_subscription' as const,
      paymentGateway: methodType,
      planId: plan.id,
      planName: plan.name,
      offerId: quote.appliedOffer?.id || null,
      offerTitle: quote.appliedOffer?.title || null,
      couponCode: quote.appliedCoupon?.code || null,
      originalAmountUsd: quote.originalPriceUsd,
      discountAmountUsd: quote.totalDiscountUsd,
      finalAmountUsd: finalUsd,
      currency: 'USD' as const,
      status: 'pending' as const,
      gatewayOrderId: null,
      webhookVerified: false,
      idempotencyKey,
      proofUrl,
      txReference,
      notes: `Submitted via ${pm.displayName}; awaiting server/admin verification`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.paymentTransactions.unshift(tx);
    saveStore();
    broadcastSync('users', { userId: user.id });
    res.status(201).json({
      transaction: tx,
      quote,
      pendingVerification: true,
      message: 'Payment submitted for verification. Premium access activates automatically once payment is verified.',
    });
  });

  // Secure File Upload (Extension + MIME + Magic-byte + Dimensions + Scope Allowlist + Path Confinement)
  router.post(
    '/upload',
    requireAuth,
    (req, res, next) => {
      uploadMiddleware.single('file')(req, res, (err: unknown) => {
        if (err) {
          const message =
            err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
              ? `File exceeds ${MAX_UPLOAD_MB} MB maximum upload size.`
              : 'Upload rejected.';
          res.status(400).json({ error: message });
          return;
        }
        next();
      });
    },
    (req: AuthenticatedRequest, res) => {
      const user = req.authUser!;
      const rawScope = cleanStr(req.body?.scope || 'media', 64).replace(/\\+/g, '/').replace(/^\/+|\/+$/g, '');
      if (!ALLOWED_UPLOAD_SCOPES.has(rawScope)) {
        res.status(400).json({ error: 'Invalid upload scope.' });
        return;
      }
      if (STAFF_ONLY_UPLOAD_SCOPES.has(rawScope) && !['super_admin', 'admin', 'moderator'].includes(user.role)) {
        const db = getStore();
        logSecurityEvent(
          db,
          user.id,
          'upload_scope_denied',
          'warning',
          `Blocked ${user.role} from uploading to ${rawScope}`,
          getClientIp(req),
        );
        saveStore();
        res.status(403).json({ error: 'Only administrators or moderators can upload into this scope.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'No file received.' });
        return;
      }

      const originalExt = path.extname(req.file.originalname || '').toLowerCase();
      if (!['.jpg', '.jpeg', '.png', '.webp'].includes(originalExt)) {
        res.status(400).json({ error: 'Unsupported file extension. Only JPG, JPEG, PNG, and WebP are permitted.' });
        return;
      }

      const detected = detectImageType(req.file.buffer);
      if (!detected) {
        res.status(400).json({ error: 'Invalid image file. Only genuine JPG, PNG, and WebP images are permitted.' });
        return;
      }

      const dims = extractImageDimensions(req.file.buffer, detected.mime);
      if (!dims || dims.width < 1 || dims.height < 1 || dims.width > 12000 || dims.height > 12000) {
        res.status(400).json({ error: 'Unable to verify valid image dimensions (must be 1px–12000px).' });
        return;
      }

      const folder = path.resolve(UPLOADS_ROOT, rawScope);
      if (!folder.startsWith(UPLOADS_ROOT + path.sep)) {
        res.status(400).json({ error: 'Invalid upload destination.' });
        return;
      }
      fs.mkdirSync(folder, { recursive: true });
      const fileName = `${crypto.randomUUID()}.${detected.ext}`;
      const fullPath = path.resolve(folder, fileName);
      if (!fullPath.startsWith(folder + path.sep)) {
        res.status(400).json({ error: 'Path confinement violation.' });
        return;
      }
      fs.writeFileSync(fullPath, req.file.buffer);

      const db = getStore();
      user.uploadsCount += 1;
      if (STAFF_ONLY_UPLOAD_SCOPES.has(rawScope)) {
        logAdminAction(
          db,
          user.id,
          'media_uploaded',
          rawScope,
          fileName,
          `${dims.width}x${dims.height} (${req.file.size} bytes)`,
          getClientIp(req),
        );
      }
      saveStore();

      const kb = Math.max(1, Math.round(req.file.size / 1024));
      res.status(201).json({
        asset: {
          url: `/uploads/${rawScope}/${fileName}`,
          fileName,
          dimensions: `${dims.width}x${dims.height}`,
          width: dims.width,
          height: dims.height,
          mimeType: detected.mime,
          sizeLabel: kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`,
        },
      });
    },
  );

  // ================= 24/7 AI CHATBOT & REAL-TIME LIVE CHAT PUBLIC/USER ENDPOINTS =================
  router.get('/support/chatbot/config', (_req, res) => {
    const db = getStore();
    res.json({
      settings: {
        ...db.chatbotSettings,
        geminiConfigured: isGeminiKeyConfigured(),
        modelName: 'gemini-4-hydrogen',
      },
      onlineAgentsCount: getOnlineAgentsList().length,
    });
  });

  router.post('/support/chatbot/message', async (req, res) => {
    if (isRateLimited(`chatbot:${getClientIp(req)}`, 30, 10 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many assistant messages. Please wait a few minutes or connect with a Live Agent.' });
      return;
    }
    const db = getStore();
    const ctx = getAuthenticatedContext(req);
    const result = await handleChatbotMessage(db, ctx?.user || null, {
      conversationId: req.body?.conversationId ? cleanStr(req.body.conversationId, 96) : undefined,
      message: String(req.body?.message || ''),
      visitorName: req.body?.visitorName ? cleanStr(req.body.visitorName, 80) : undefined,
    });
    if (result.ok === false) {
      res.status(result.statusCode).json({
        error: result.error,
        geminiConfigured: result.geminiConfigured,
        faqMatches: result.faqMatches,
        conversation: result.conversation,
      });
      return;
    }
    res.json({
      conversation: result.conversation,
      reply: result.reply,
      shouldSuggestEscalation: result.shouldSuggestEscalation,
    });
  });

  router.post(
    '/support/live-chat/attachment',
    (req, res, next) => {
      uploadMiddleware.single('file')(req, res, (err: unknown) => {
        if (err) {
          res.status(400).json({ error: 'Attachment exceeds 5 MB limit or failed to upload.' });
          return;
        }
        next();
      });
    },
    (req, res) => {
      if (!req.file) {
        res.status(400).json({ error: 'No attachment received.' });
        return;
      }
      const checked = validateChatAttachment(req.file.originalname, req.file.mimetype, req.file.buffer);
      if (checked.ok === false) {
        res.status(400).json({ error: checked.error });
        return;
      }
      res.status(201).json({
        attachment: {
          url: checked.storedUrl,
          fileName: checked.cleanName,
          mimeType: checked.mimeType,
          sizeBytes: checked.sizeBytes,
        },
      });
    },
  );

  router.post('/support/live-chat/start', (req, res) => {
    const db = getStore();
    const ctx = getAuthenticatedContext(req);
    const initialMessage = cleanStr(req.body?.message || '', 2000);
    if (!initialMessage) {
      res.status(400).json({ error: 'Please enter a message to start live support chat.' });
      return;
    }
    const created = createLiveChatConversation(db, {
      user: ctx?.user || null,
      visitorName: req.body?.visitorName,
      visitorEmail: req.body?.visitorEmail,
      subject: req.body?.subject,
      initialMessage,
      attachment: req.body?.attachment || null,
      escalatedFromChatbotId: req.body?.escalatedFromChatbotId || null,
    });
    res.status(201).json({
      conversation: created.conversation,
      visitorChatToken: created.visitorChatToken,
      onlineAgentsCount: getOnlineAgentsList().length,
    });
  });

  router.get('/support/live-chat/my', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const list = db.liveChats.filter((c) => c.userId === req.authUser!.id).slice(0, 20);
    res.json({ conversations: list, onlineAgentsCount: getOnlineAgentsList().length });
  });

  router.get('/support/live-chat/:id', (req, res) => {
    const db = getStore();
    const convo = db.liveChats.find((c) => c.id === req.params.id);
    if (!convo) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const ctx = getAuthenticatedContext(req);
    const visitorToken = cleanStr(req.headers['x-chat-token'] || req.query.chatToken || '', 400);
    const access = canUserAccessConversation(convo, ctx?.user || null, visitorToken);
    if (!access.allowed) {
      res.status(403).json({ error: 'Access denied for this chat session.' });
      return;
    }
    if (access.isAgent) {
      convo.unreadForAgent = 0;
      convo.messages.forEach((m) => (m.readByAgent = true));
    } else {
      convo.unreadForVisitor = 0;
      convo.messages.forEach((m) => (m.readByVisitor = true));
    }
    saveStore();
    res.json({ conversation: convo, onlineAgentsCount: getOnlineAgentsList().length });
  });

  router.post('/support/live-chat/:id/message', (req, res) => {
    const db = getStore();
    const convo = db.liveChats.find((c) => c.id === req.params.id);
    if (!convo) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const ctx = getAuthenticatedContext(req);
    const visitorToken = cleanStr(req.headers['x-chat-token'] || req.body?.chatToken || '', 400);
    const access = canUserAccessConversation(convo, ctx?.user || null, visitorToken);
    if (!access.allowed) {
      res.status(403).json({ error: 'Access denied for this chat session.' });
      return;
    }
    const text = cleanStr(req.body?.text || '', 2000);
    const attachment = req.body?.attachment || null;
    if (!text && !attachment) {
      res.status(400).json({ error: 'Message text or attachment required.' });
      return;
    }
    const msg = appendLiveChatMessage(
      db,
      convo,
      {
        senderType: access.isAgent ? 'agent' : 'visitor',
        userId: ctx?.user.id ?? null,
        name: ctx?.user.fullName || convo.visitorName,
      },
      text || (attachment ? `Sent attachment: ${attachment.fileName}` : ''),
      attachment,
    );
    res.status(201).json({ message: msg, conversation: convo });
  });

  // ================= ADMIN & SUPPORT STAFF DASHBOARD ROUTES =================
  router.use('/admin', requireRoles(['super_admin', 'admin', 'moderator', 'support_agent']));

  // Admin: Live Upload Capacity Check
  router.get(
    '/admin/videos/upload/capacity',
    requirePermission('upload_movies'),
    (_req: AuthenticatedRequest, res) => {
      const db = getStore();
      res.json({
        settings: buildStorageSettingsResponse(db.storageSettings),
        capacity: detectServerUploadLimits(db.storageSettings),
        activeSessions: db.uploadSessions.filter((s) => s.status === 'uploading' || s.status === 'paused').slice(0, 20),
      });
    },
  );

  // Admin: Chunked Private Video Upload (Init -> Disk Chunk -> Pause/Resume -> Complete)
  router.post(
    '/admin/videos/upload/init',
    requirePermission('upload_movies'),
    (req: AuthenticatedRequest, res) => {
      const db = getStore();
      const fileName = cleanStr(req.body?.fileName, 200);
      const totalBytes = Number(req.body?.totalBytes || 0);
      const totalChunks = Number(req.body?.totalChunks || 1);
      const chunkSizeBytes = req.body?.chunkSizeBytes ? Number(req.body.chunkSizeBytes) : undefined;
      const resolution = cleanStr(req.body?.resolution || '720p', 16) as VideoResolution;
      if (!VIDEO_RESOLUTIONS.includes(resolution)) {
        res.status(400).json({ error: 'Valid target resolution required.' });
        return;
      }
      const result = initChunkedVideoUpload(
        db,
        { id: req.authUser!.id, email: req.authUser!.email },
        fileName,
        totalBytes,
        totalChunks,
        resolution,
        chunkSizeBytes,
      );
      saveStore();
      if (result.ok === false) {
        res.status(400).json({ error: result.error, capacity: detectServerUploadLimits(db.storageSettings) });
        return;
      }
      res.status(201).json({
        uploadId: result.session.uploadId,
        fileName: result.session.fileName,
        totalChunks: result.session.totalChunks,
        chunkSizeBytes: result.session.chunkSizeBytes,
        capacity: detectServerUploadLimits(db.storageSettings),
      });
    },
  );

  router.get(
    '/admin/videos/upload/status/:uploadId',
    requirePermission('upload_movies'),
    (req: AuthenticatedRequest, res) => {
      const db = getStore();
      const uploadId = cleanStr(req.params.uploadId, 80);
      const status = getChunkedUploadStatus(uploadId, db);
      if (!status) {
        res.status(404).json({ error: 'Upload session not found or expired.' });
        return;
      }
      res.json({ session: status });
    },
  );

  router.post(
    '/admin/videos/upload/pause/:uploadId',
    requirePermission('upload_movies'),
    (req: AuthenticatedRequest, res) => {
      const db = getStore();
      const uploadId = cleanStr(req.params.uploadId, 80);
      const paused = pauseChunkedVideoUpload(uploadId, db);
      saveStore();
      res.json({ ok: paused });
    },
  );

  router.delete(
    '/admin/videos/upload/:uploadId',
    requirePermission('upload_movies'),
    (req: AuthenticatedRequest, res) => {
      const db = getStore();
      const uploadId = cleanStr(req.params.uploadId, 80);
      const cancelled = cancelChunkedVideoUpload(uploadId, db);
      saveStore();
      res.json({ ok: true, cancelled });
    },
  );

  router.post(
    '/admin/videos/upload/chunk',
    requirePermission('upload_movies'),
    (req, res, next) => {
      const db = getStore();
      const mw = createDiskVideoChunkMiddleware(db);
      mw.single('chunk')(req, res, (err: unknown) => {
        if (err) {
          const msg =
            err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
              ? `Chunk exceeds configured server chunk boundary (${Math.min(128, Math.max(8, (db.storageSettings.chunkSizeMb || 4) + 4))} MB).`
              : 'Chunk upload rejected or too large.';
          logStorageEvent(db, {
            userId: (req as AuthenticatedRequest).authUser?.id ?? null,
            userEmail: (req as AuthenticatedRequest).authUser?.email,
            severity: 'error',
            operation: 'chunk_receive',
            message: msg,
          });
          saveStore();
          res.status(400).json({ error: msg });
          return;
        }
        next();
      });
    },
    (req: AuthenticatedRequest, res) => {
      const db = getStore();
      const uploadId = cleanStr(req.body?.uploadId || req.headers['x-upload-id'], 80);
      const chunkIndex = Number(req.body?.chunkIndex ?? req.headers['x-chunk-index']);
      const tempPath = req.file?.path;
      if (!uploadId || !tempPath) {
        if (tempPath && fs.existsSync(tempPath)) fs.rmSync(tempPath, { force: true });
        res.status(400).json({ error: 'uploadId and chunk binary required.' });
        return;
      }
      const result = writeChunkPartFromTempFile(db, uploadId, chunkIndex, tempPath);
      saveStore();
      if (result.ok === false) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ ok: true, received: result.received, total: result.total, uploadedBytes: result.uploadedBytes });
    },
  );

  router.post(
    '/admin/videos/upload/complete',
    requirePermission('upload_movies'),
    async (req: AuthenticatedRequest, res) => {
      const db = getStore();
      const uploadId = cleanStr(req.body?.uploadId, 80);
      const resolution = cleanStr(req.body?.resolution || '720p', 16) as VideoResolution;
      const language = cleanStr(req.body?.language || 'Original', 64);
      const audioQuality = cleanStr(req.body?.audioQuality || 'AAC 2.0', 64);
      if (!uploadId) {
        res.status(400).json({ error: 'uploadId required.' });
        return;
      }
      const result = await completeChunkedVideoUpload(uploadId, db, {
        id: req.authUser!.id,
        email: req.authUser!.email,
      });
      if (result.ok === false) {
        saveStore();
        res.status(400).json({ error: result.error });
        return;
      }
      req.authUser!.uploadsCount += 1;
      logAdminAction(
        db,
        req.authUser!.id,
        'video_source_uploaded',
        'video',
        result.storageKey,
        `${resolution} ${result.fileName} (${result.fileSizeLabel})`,
        getClientIp(req),
      );
      saveStore();

      const resolvedFormat = result.format;
      const sourceCategory: VideoSourceCategory =
        resolvedFormat === 'm3u8' ? 'hls' : resolvedFormat === 'mpd' ? 'dash' : 'mp4';

      const source: VideoSourceItem = {
        id: `src-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        resolution: VIDEO_RESOLUTIONS.includes(resolution) ? resolution : '720p',
        sourceType: 'upload',
        sourceCategory,
        sourceLabel: `${resolution} ${sourceCategory.toUpperCase()}`,
        providerName: 'CinaStar Vault',
        storageProvider: 'local',
        s3Key: null,
        storageKey: result.storageKey,
        externalUrl: null,
        streamUrl: null,
        downloadUrl: null,
        embedUrl: null,
        fileName: result.fileName,
        fileSizeBytes: result.fileSizeBytes,
        fileSizeLabel: result.fileSizeLabel,
        videoFormat: resolvedFormat,
        language,
        audioQuality,
        status: 'active',
        watchEnabled: true,
        downloadEnabled: true,
        isDefault: false,
        priority: 10,
        uploadedAt: new Date().toISOString(),
      };
      res.status(201).json({ source, probedMetadata: result.probedMetadata || null });
    },
  );

  // Admin: Direct-to-S3 Presigned PUT Upload (Bypasses Web Server Single-File Caps)
  router.post(
    '/admin/videos/upload/s3-presign',
    requirePermission('upload_movies'),
    (req: AuthenticatedRequest, res) => {
      const db = getStore();
      if (db.storageSettings.activeProvider !== 's3') {
        res.status(400).json({ error: 'S3 storage provider is not currently active in Storage Settings.' });
        return;
      }
      if (!hasS3EnvCredentials() || !db.storageSettings.s3.bucket || !db.storageSettings.s3.endpoint) {
        res.status(400).json({ error: 'S3 bucket, endpoint, and environment credentials are required.' });
        return;
      }

      const fileName = path.basename(cleanStr(req.body?.fileName || 'video.mp4', 200)).replace(/[^a-zA-Z0-9._-]/g, '_');
      const ext = path.extname(fileName).toLowerCase();
      if (!['.mp4', '.webm', '.mkv', '.mov', '.avi', '.m4v', '.m3u8', '.mpd'].includes(ext)) {
        res.status(400).json({ error: 'Unsupported video extension. Allowed: mp4, mkv, mov, avi, webm, m4v, m3u8, mpd' });
        return;
      }

      const totalBytes = Number(req.body?.totalBytes || 0);
      const resolution = cleanStr(req.body?.resolution || '720p', 16) as VideoResolution;
      const capacity = detectServerUploadLimits(db.storageSettings);
      if (!Number.isFinite(totalBytes) || totalBytes <= 0 || totalBytes > capacity.effectiveMaxUploadBytes) {
        res.status(400).json({
          error: `Video size exceeds ${capacity.limitingFactorLabel} (${capacity.effectiveMaxUploadFormatted}).`,
        });
        return;
      }

      const s3Key = `videos/${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${resolution}${ext}`;
      const signed = presignS3Url(db.storageSettings, 'PUT', s3Key, 3600);
      if (!signed) {
        res.status(500).json({ error: 'Failed to generate presigned S3 upload URL.' });
        return;
      }

      const uploadId = `vid_${Date.now()}_${crypto.randomBytes(8).toString('hex')}`;
      const now = new Date().toISOString();
      db.uploadSessions.unshift({
        uploadId,
        fileName,
        ext,
        resolution: VIDEO_RESOLUTIONS.includes(resolution) ? resolution : '720p',
        storageProvider: 's3',
        totalBytes,
        uploadedBytes: 0,
        totalChunks: 1,
        receivedChunksCount: 0,
        receivedChunks: [],
        chunkSizeBytes: totalBytes,
        status: 'uploading',
        storageKey: s3Key,
        errorMessage: null,
        createdAt: now,
        updatedAt: now,
      });
      if (db.uploadSessions.length > 100) db.uploadSessions.length = 100;
      saveStore();

      res.status(201).json({
        uploadId,
        s3Key,
        putUrl: signed.url,
        headers: signed.headers,
        publicUrl: db.storageSettings.s3.publicBaseUrl
          ? `${db.storageSettings.s3.publicBaseUrl.replace(/\/+$/, '')}/${s3Key}`
          : null,
      });
    },
  );

  router.post(
    '/admin/videos/upload/s3-complete',
    requirePermission('upload_movies'),
    (req: AuthenticatedRequest, res) => {
      const db = getStore();
      const uploadId = cleanStr(req.body?.uploadId, 80);
      const s3Key = cleanStr(req.body?.s3Key, 260);
      const fileName = cleanStr(req.body?.fileName || 'video.mp4', 200);
      const totalBytes = Math.max(1, Number(req.body?.totalBytes || 0));
      const resolution = cleanStr(req.body?.resolution || '720p', 16) as VideoResolution;
      const language = cleanStr(req.body?.language || 'Original', 64);
      const audioQuality = cleanStr(req.body?.audioQuality || 'AAC 2.0', 64);

      if (!s3Key || s3Key.includes('..')) {
        res.status(400).json({ error: 'Valid s3Key is required.' });
        return;
      }
      const ext = path.extname(s3Key).toLowerCase().replace('.', '');
      const resolvedFormat: VideoSourceFormat = ['mp4', 'webm', 'mkv', 'mov', 'avi', 'm4v', 'm3u8', 'mpd'].includes(ext)
        ? (ext as VideoSourceFormat)
        : 'mp4';
      const sourceCategory: VideoSourceCategory =
        resolvedFormat === 'm3u8' ? 'hls' : resolvedFormat === 'mpd' ? 'dash' : 'mp4';

      const sess = db.uploadSessions.find((s) => s.uploadId === uploadId);
      if (sess) {
        sess.status = 'completed';
        sess.uploadedBytes = totalBytes;
        sess.receivedChunksCount = 1;
        sess.updatedAt = new Date().toISOString();
      }
      req.authUser!.uploadsCount += 1;
      logAdminAction(
        db,
        req.authUser!.id,
        'video_source_uploaded_s3',
        'video',
        s3Key,
        `${resolution} ${fileName} (${formatBytesLabel(totalBytes)})`,
        getClientIp(req),
      );
      saveStore();

      const publicBase = db.storageSettings.s3.publicBaseUrl?.trim();
      const publicUrl = publicBase ? `${publicBase.replace(/\/+$/, '')}/${s3Key}` : null;

      const source: VideoSourceItem = {
        id: `src-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        resolution: VIDEO_RESOLUTIONS.includes(resolution) ? resolution : '720p',
        sourceType: 'upload',
        sourceCategory,
        sourceLabel: `${resolution} ${sourceCategory.toUpperCase()}`,
        providerName: `S3 (${db.storageSettings.s3.bucket || 'Bucket'})`,
        storageProvider: 's3',
        s3Key,
        storageKey: path.basename(s3Key),
        externalUrl: publicUrl,
        streamUrl: publicUrl,
        downloadUrl: publicUrl,
        embedUrl: null,
        fileName,
        fileSizeBytes: totalBytes,
        fileSizeLabel: formatBytesLabel(totalBytes),
        videoFormat: resolvedFormat,
        language,
        audioQuality,
        status: 'active',
        watchEnabled: true,
        downloadEnabled: true,
        isDefault: false,
        priority: 10,
        uploadedAt: new Date().toISOString(),
      };
      res.status(201).json({ source });
    },
  );

  // Admin: Storage, Hosting Profiles, Server Limit Detection, Cleanup & Backup Dashboard
  router.get('/admin/storage/overview', (_req, res) => {
    const db = getStore();
    res.json({ overview: buildStorageOverview(db, db.uploadSessions) });
  });

  router.put(
    '/admin/storage/settings',
    requirePermission('manage_website_settings'),
    (req: AuthenticatedRequest, res) => {
      if (!['super_admin', 'admin'].includes(req.authUser!.role)) {
        res.status(403).json({ error: 'Only Admin or Super Admin can modify hosting and storage settings.' });
        return;
      }
      const db = getStore();
      const b = req.body || {};

      const validEnvs: AppEnvironment[] = ['development', 'staging', 'production'];
      const validProfiles: HostingProfileId[] = HOSTING_PROFILES_CATALOG.map((p) => p.id);

      const appEnvironment: AppEnvironment = validEnvs.includes(b.appEnvironment)
        ? b.appEnvironment
        : db.storageSettings.appEnvironment;
      const hostingProfile: HostingProfileId = validProfiles.includes(b.hostingProfile)
        ? b.hostingProfile
        : db.storageSettings.hostingProfile;
      const activeProvider: StorageProviderType =
        b.activeProvider === 's3' ? 's3' : b.activeProvider === 'local' ? 'local' : db.storageSettings.activeProvider;

      const projectRoot = path.resolve(process.cwd());
      const publicUploadsRoot = path.resolve(projectRoot, 'uploads');
      const distRoot = path.resolve(projectRoot, 'dist');

      const validateStoragePathInput = (rawVal: unknown, fieldName: string): string | null => {
        if (rawVal === undefined) return null;
        const trimmed = cleanStr(rawVal, 300);
        if (!trimmed) return '';
        const normalizedInput = trimmed.replace(/\\/g, '/');
        const strippedSingleParent = normalizedInput.startsWith('../') ? normalizedInput.slice(3) : normalizedInput;
        if (strippedSingleParent.includes('..')) {
          throw new Error(`${fieldName} contains disallowed path traversal segments (..).`);
        }
        const resolved = path.isAbsolute(trimmed) ? path.resolve(trimmed) : path.resolve(projectRoot, trimmed);
        const resolvedLower = resolved.replace(/\\/g, '/').toLowerCase();
        const forbiddenSystemPrefixes = ['/etc', '/bin', '/sbin', '/usr', '/boot', '/dev', '/proc', '/sys', '/root', 'c:/windows'];
        if (
          forbiddenSystemPrefixes.some((p) => resolvedLower === p || resolvedLower.startsWith(`${p}/`)) ||
          resolvedLower === '/'
        ) {
          throw new Error(`${fieldName} cannot point to protected operating system directories.`);
        }
        if (
          resolved === publicUploadsRoot ||
          resolved.startsWith(publicUploadsRoot + path.sep) ||
          resolved === distRoot ||
          resolved.startsWith(distRoot + path.sep)
        ) {
          throw new Error(`${fieldName} cannot reside inside public web directories (uploads/ or dist/).`);
        }
        return trimmed;
      };

      let localStoragePath = db.storageSettings.localStoragePath;
      let tempChunkPath = db.storageSettings.tempChunkPath;
      try {
        const nextLocal = validateStoragePathInput(b.localStoragePath, 'Local video storage path');
        if (nextLocal !== null) localStoragePath = nextLocal;
        const nextTemp = validateStoragePathInput(b.tempChunkPath, 'Temporary chunk path');
        if (nextTemp !== null) tempChunkPath = nextTemp;
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid storage path.' });
        return;
      }

      const rawMaxMb = Number(b.configuredMaxUploadMb ?? db.storageSettings.configuredMaxUploadMb);
      const configuredMaxUploadMb = Number.isFinite(rawMaxMb)
        ? Math.max(50, Math.min(APPLICATION_CEILING_MB, Math.floor(rawMaxMb)))
        : db.storageSettings.configuredMaxUploadMb;

      const chunkSizeMb = Math.max(1, Math.min(64, Math.floor(Number(b.chunkSizeMb ?? db.storageSettings.chunkSizeMb) || 4)));
      const chunkRetentionHours = Math.max(
        1,
        Math.min(720, Math.floor(Number(b.chunkRetentionHours ?? db.storageSettings.chunkRetentionHours) || 24)),
      );
      const proxyBodyLimitMb = Math.max(
        0,
        Math.min(102400, Math.floor(Number(b.proxyBodyLimitMb ?? db.storageSettings.proxyBodyLimitMb) || 0)),
      );
      const uploadRateLimitPerHour = Math.max(
        0,
        Math.min(10000, Math.floor(Number(b.uploadRateLimitPerHour ?? db.storageSettings.uploadRateLimitPerHour) || 0)),
      );
      const storageQuotaGb = Math.max(
        0,
        Math.min(1_000_000, Number(b.storageQuotaGb ?? db.storageSettings.storageQuotaGb) || 0),
      );
      const enableBackgroundProbe =
        typeof b.enableBackgroundProbe === 'boolean' ? b.enableBackgroundProbe : db.storageSettings.enableBackgroundProbe;

      const incomingS3 = b.s3 && typeof b.s3 === 'object' ? b.s3 : {};
      const nextEndpoint =
        incomingS3.endpoint !== undefined
          ? cleanStr(incomingS3.endpoint, 255)
          : db.storageSettings.s3.endpoint;
      if (nextEndpoint && !/^https?:\/\/[a-zA-Z0-9.-]+/i.test(nextEndpoint)) {
        res.status(400).json({ error: 'S3 Endpoint must start with https:// or http://' });
        return;
      }

      db.storageSettings = {
        appEnvironment,
        hostingProfile,
        activeProvider,
        localStoragePath,
        tempChunkPath,
        configuredMaxUploadMb,
        chunkSizeMb,
        chunkRetentionHours,
        proxyBodyLimitMb,
        uploadRateLimitPerHour,
        storageQuotaGb,
        enableBackgroundProbe,
        s3: {
          endpoint: nextEndpoint,
          region: cleanStr(incomingS3.region ?? db.storageSettings.s3.region, 64) || 'us-east-1',
          bucket: cleanStr(incomingS3.bucket ?? db.storageSettings.s3.bucket, 128),
          publicBaseUrl:
            incomingS3.publicBaseUrl !== undefined
              ? cleanStr(incomingS3.publicBaseUrl, 255)
              : db.storageSettings.s3.publicBaseUrl,
          forcePathStyle:
            typeof incomingS3.forcePathStyle === 'boolean'
              ? incomingS3.forcePathStyle
              : db.storageSettings.s3.forcePathStyle,
          maxObjectSizeGb: Math.max(
            1,
            Math.min(50000, Number(incomingS3.maxObjectSizeGb ?? db.storageSettings.s3.maxObjectSizeGb) || 5000),
          ),
        },
        updatedAt: new Date().toISOString(),
      };

      logAdminAction(
        db,
        req.authUser!.id,
        'storage_settings_updated',
        'storage',
        db.storageSettings.hostingProfile,
        `provider=${activeProvider}, ceiling=${configuredMaxUploadMb}MB`,
        getClientIp(req),
      );
      saveStore();
      broadcastSync('site');
      res.json({ overview: buildStorageOverview(db, db.uploadSessions) });
    },
  );

  router.post(
    '/admin/storage/cleanup-chunks',
    requirePermission('upload_movies'),
    (req: AuthenticatedRequest, res) => {
      const db = getStore();
      const forceAll = Boolean(req.body?.forceAll);
      const { removedFolders, freedBytes } = cleanupStaleUploadChunks(db, forceAll);
      logAdminAction(
        db,
        req.authUser!.id,
        'storage_chunks_cleaned',
        'storage',
        forceAll ? 'all' : 'expired',
        `${removedFolders} folder(s), ${formatBytesLabel(freedBytes)} freed`,
        getClientIp(req),
      );
      saveStore();
      res.json({
        removedFolders,
        freedBytes,
        freedLabel: formatBytesLabel(freedBytes),
        overview: buildStorageOverview(db, db.uploadSessions),
      });
    },
  );

  router.post('/admin/storage/validate', (_req, res) => {
    const db = getStore();
    res.json({ validation: validateHostingDeployment(db) });
  });

  router.post(
    '/admin/storage/test-s3',
    requirePermission('manage_website_settings'),
    async (req: AuthenticatedRequest, res) => {
      const db = getStore();
      const result = await testS3Connection(db.storageSettings);
      if (!result.ok) {
        logStorageEvent(db, {
          userId: req.authUser!.id,
          userEmail: req.authUser!.email,
          severity: 'warning',
          operation: 's3_connection_test',
          provider: 's3',
          message: result.message,
        });
        saveStore();
      }
      res.json({ result });
    },
  );

  router.post(
    '/admin/storage/backup',
    requirePermission('manage_website_settings'),
    (req: AuthenticatedRequest, res) => {
      const db = getStore();
      const manifest = buildStorageBackupManifest(db);
      logAdminAction(
        db,
        req.authUser!.id,
        'storage_backup_exported',
        'storage',
        'manifest',
        `${manifest.totals.storedFilesCount} files, ${manifest.totals.moviesCount} movies`,
        getClientIp(req),
      );
      saveStore();
      res.json({ manifest });
    },
  );

  router.delete(
    '/admin/storage/files/:storageKey',
    requirePermission('delete_movies'),
    (req: AuthenticatedRequest, res) => {
      const db = getStore();
      const safeKey = sanitizeStorageKey(req.params.storageKey);
      if (!safeKey) {
        res.status(400).json({ error: 'Invalid storage file key.' });
        return;
      }
      const overviewBefore = buildStorageOverview(db, db.uploadSessions);
      const matched = overviewBefore.storedFiles.find((f) => f.storageKey === safeKey);
      if (matched && !matched.isOrphan && req.query.force !== '1') {
        res.status(409).json({
          error: 'This video file is still linked to active catalog movies or episodes. Unlink it first or pass force=1.',
        });
        return;
      }

      const { privateDir } = getActiveStorageDirs(db.storageSettings);
      const targetActive = path.resolve(privateDir, safeKey);
      const targetLegacy = path.resolve(PRIVATE_VIDEOS_DIR, safeKey);
      let deleted = false;
      if (targetActive.startsWith(privateDir + path.sep) && fs.existsSync(targetActive)) {
        fs.unlinkSync(targetActive);
        deleted = true;
      } else if (targetLegacy.startsWith(PRIVATE_VIDEOS_DIR + path.sep) && fs.existsSync(targetLegacy)) {
        fs.unlinkSync(targetLegacy);
        deleted = true;
      }

      logAdminAction(
        db,
        req.authUser!.id,
        'storage_file_deleted',
        'storage',
        safeKey,
        deleted ? 'Removed from private storage' : 'Unlinked metadata',
        getClientIp(req),
      );
      saveStore();
      res.json({ ok: true, deleted, overview: buildStorageOverview(db, db.uploadSessions) });
    },
  );

  router.delete(
    '/admin/storage/sessions/:uploadId',
    requirePermission('upload_movies'),
    (req: AuthenticatedRequest, res) => {
      const db = getStore();
      const uploadId = cleanStr(req.params.uploadId, 80);
      cancelChunkedVideoUpload(uploadId, db);
      db.uploadSessions = db.uploadSessions.filter((s) => s.uploadId !== uploadId);
      saveStore();
      res.json({ ok: true, overview: buildStorageOverview(db, db.uploadSessions) });
    },
  );

  router.delete(
    '/admin/storage/logs',
    requirePermission('manage_website_settings'),
    (req: AuthenticatedRequest, res) => {
      const db = getStore();
      db.storageLogs = [];
      logAdminAction(db, req.authUser!.id, 'storage_logs_cleared', 'storage', 'logs', null, getClientIp(req));
      saveStore();
      res.json({ ok: true, overview: buildStorageOverview(db, db.uploadSessions) });
    },
  );

  // Admin: SSRF-Safe Source Availability & Format Tester
  router.post('/admin/sources/test', async (req: AuthenticatedRequest, res) => {
    const actor = req.authUser!;
    if (!userHasPermission(actor, 'upload_movies') && !userHasPermission(actor, 'edit_movies')) {
      res.status(403).json({ error: 'Permission denied: requires "upload_movies" or "edit_movies".' });
      return;
    }
    const url = cleanStr(req.body?.url, 700);
    const catRaw = cleanStr(req.body?.sourceCategory || 'mp4', 16).toLowerCase() as VideoSourceCategory;
    const sourceCategory: VideoSourceCategory = ['mp4', 'hls', 'dash', 'embed'].includes(catRaw) ? catRaw : 'mp4';
    const db = getStore();
    const result = await testVideoSourceUrl(url, sourceCategory, db.website.allowedEmbedDomains);
    res.json({ result });
  });

  router.get('/admin/overview', (_req, res) => {
    const db = getStore();
    const nowMs = Date.now();
    const weekAgoMs = nowMs - 7 * 86400 * 1000;

    const users: AdminUserRow[] = db.users.map((u) => ({
      ...toPublicUser(db, u),
      uploadsCount: u.uploadsCount,
    }));

    const activeMoviesList = db.movies.filter((m) => m.status !== 'deleted');
    const latestBatch = db.csvImportBatches[0] || null;
    const activeApk = resolveActiveApkRelease(db);

    const stats = {
      totalUsers: db.users.length,
      activeUsers: db.users.filter((u) => u.status === 'active').length,
      newRegistrations7d: db.users.filter((u) => new Date(u.createdAt).getTime() >= weekAgoMs).length,
      totalMovies: activeMoviesList.length,
      totalSeries: db.series.length,
      totalCategories: db.categories.length,
      importedMoviesCount: activeMoviesList.filter((m) => m.importSource === 'csv').length,
      manualMoviesCount: activeMoviesList.filter((m) => m.importSource !== 'csv').length,
      latestImportsCount: latestBatch ? latestBatch.importedCount + latestBatch.updatedCount : 0,
      failedImportsCount: db.csvImportBatches.reduce((sum, b) => sum + Number(b.failedCount || 0), 0),
      currentApkVersion: activeApk?.versionName || null,
      premiumUsers: db.subscriptions.filter((s) => s.status === 'active' && new Date(s.expiresAt).getTime() > nowMs).length,
      totalDeposits: db.deposits.length,
      pendingDeposits: db.deposits.filter((d) => d.status === 'pending').length,
      approvedDeposits: db.deposits.filter((d) => d.status === 'approved').length,
      rejectedDeposits: db.deposits.filter((d) => d.status === 'rejected').length,
      totalRevenue: Math.round(
        db.deposits
          .filter((d) => d.status === 'approved')
          .reduce((sum, d) => sum + d.amount, 0) * 100,
      ) / 100,
    };

    res.json({
      stats,
      users: db.users.filter((u) => !u.deletedAt).map((u) => ({
        ...toPublicUser(db, u),
        uploadsCount: u.uploadsCount,
      })),
      movies: db.movies,
      series: db.series,
      categories: db.categories,
      genres: db.genres,
      deposits: db.deposits,
      transactions: db.transactions,
      tickets: db.tickets,
      adminLogs: db.adminLogs,
      securityLogs: db.securityLogs,
      paymentMethods: db.paymentMethods,
      currencies: db.currencies,
      exchangeRates: db.exchangeRates,
      paymentControls: db.paymentControls,
      trashCount: db.trashItems.length,
      maintenance: db.maintenance,
      appUpdates: db.appUpdates,
      csvImportBatches: db.csvImportBatches.slice(0, 20),
      apkReleases: db.apkReleases,
      appDownloadConfig: db.appDownloadConfig,
      chatbotSettings: {
        ...db.chatbotSettings,
        geminiConfigured: isGeminiKeyConfigured(),
      },
      liveChatsCount: db.liveChats.filter((c) => c.status !== 'closed').length,
      globalResolutionSettings: db.globalResolutionSettings,
      downloadHistory: db.downloadHistory.slice(0, 100),
      siteConfig: {
        website: db.website,
        seo: db.seo,
        ads: db.ads,
        plans: db.plans,
      },
      binanceConfigured: isBinanceConfigured(),
      maxUploadMb: MAX_UPLOAD_MB,
    });
  });

  // Admin: Analytics with Date Range Filters (today, 7d, 30d, 90d, custom)
  router.get('/admin/analytics', requirePermission('access_analytics'), (req, res) => {
    const db = getStore();
    const range = cleanStr(req.query.range || '30d', 16);
    const now = new Date();
    let fromDate = new Date(now.getTime() - 30 * 86400 * 1000);
    let toDate = now;

    if (range === 'today') {
      fromDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    } else if (range === '7d') {
      fromDate = new Date(now.getTime() - 7 * 86400 * 1000);
    } else if (range === '90d') {
      fromDate = new Date(now.getTime() - 90 * 86400 * 1000);
    } else if (range === 'custom') {
      const qFrom = Date.parse(cleanStr(req.query.from, 40));
      const qTo = Date.parse(cleanStr(req.query.to, 40));
      if (!Number.isNaN(qFrom)) fromDate = new Date(qFrom);
      if (!Number.isNaN(qTo)) toDate = new Date(qTo);
    }

    const fromMs = fromDate.getTime();
    const toMs = Math.max(fromMs + 86400 * 1000, toDate.getTime());
    const inRange = (iso?: string | null) => {
      if (!iso) return false;
      const ms = Date.parse(iso);
      return !Number.isNaN(ms) && ms >= fromMs && ms <= toMs;
    };

    const episodesCount = db.series.reduce(
      (sum, s) => sum + s.seasons.reduce((ss, sn) => ss + sn.episodes.length, 0),
      0,
    );
    const activeMovies = db.movies.filter((m) => m.status !== 'deleted');
    const viewsTotal = activeMovies.reduce((s, m) => s + Number(m.viewCount || 0), 0);
    const watchSecondsTotal = activeMovies.reduce((s, m) => s + Number(m.watchSecondsTotal || 0), 0);
    const downloadsFromHistory = db.downloadHistory.filter((d) => inRange(d.downloadedAt)).length;
    const downloadsFromCounters = activeMovies.reduce((s, m) => s + Number(m.downloadCount || 0), 0);

    const revenueTotal =
      Math.round(
        db.deposits
          .filter((d) => d.status === 'approved' && inRange(d.reviewedAt || d.createdAt))
          .reduce((sum, d) => sum + d.amount, 0) * 100,
      ) / 100;

    // Build 7 evenly-spaced buckets across [fromMs, toMs]
    const buckets = 7;
    const stepMs = Math.max(3600 * 1000, Math.floor((toMs - fromMs) / buckets));
    const seriesChart: AnalyticsRangePoint[] = [];
    for (let i = 0; i < buckets; i++) {
      const bStart = fromMs + i * stepMs;
      const bEnd = i === buckets - 1 ? toMs : bStart + stepMs;
      const label = new Date(bStart).toISOString().slice(5, 10);
      const bRev =
        Math.round(
          db.deposits
            .filter((d) => d.status === 'approved')
            .filter((d) => {
              const t = Date.parse(d.reviewedAt || d.createdAt);
              return t >= bStart && t <= bEnd;
            })
            .reduce((s, d) => s + d.amount, 0) * 100,
        ) / 100;
      const bDownloads = db.downloadHistory.filter((d) => {
        const t = Date.parse(d.downloadedAt);
        return t >= bStart && t <= bEnd;
      }).length;
      const bRegs = db.users.filter((u) => {
        const t = Date.parse(u.createdAt);
        return t >= bStart && t <= bEnd;
      }).length;
      const bViews = db.users.reduce(
        (sum, u) =>
          sum +
          u.history.filter((h) => {
            const t = Date.parse(h.watchedAt);
            return t >= bStart && t <= bEnd;
          }).length,
        0,
      );
      seriesChart.push({
        label,
        revenue: bRev,
        views: bViews,
        downloads: bDownloads,
        registrations: bRegs,
      });
    }

    const summary: AnalyticsSummary = {
      range,
      from: new Date(fromMs).toISOString(),
      to: new Date(toMs).toISOString(),
      totals: {
        moviesCount: activeMovies.length,
        seriesCount: db.series.length,
        episodesCount,
        usersCount: db.users.length,
        activeUsersCount: db.users.filter((u) => u.status === 'active').length,
        premiumUsersCount: db.users.filter((u) => u.role === 'premium_user').length,
        standardUsersCount: db.users.filter((u) => u.role === 'standard_user').length,
        suspendedUsersCount: db.users.filter((u) => u.status === 'suspended').length,
        bannedUsersCount: db.users.filter((u) => u.status === 'banned').length,
        revenueTotal,
        walletBalanceTotal:
          Math.round(db.users.reduce((s, u) => s + Number(u.wallet.availableBalance || 0), 0) * 100) / 100,
        viewsTotal,
        downloadsTotal: Math.max(downloadsFromHistory, downloadsFromCounters),
        watchHoursTotal: Math.round((watchSecondsTotal / 3600) * 10) / 10,
      },
      seriesChart,
      topWatchedMovies: [...activeMovies]
        .sort((a, b) => Number(b.viewCount || 0) - Number(a.viewCount || 0))
        .slice(0, 6)
        .map((m) => ({
          id: m.id,
          title: m.title,
          viewCount: Number(m.viewCount || 0),
          downloadCount: Number(m.downloadCount || 0),
          watchHours: Math.round((Number(m.watchSecondsTotal || 0) / 3600) * 10) / 10,
          posterUrl: m.poster?.url || null,
        })),
      trendingMovies: activeMovies
        .filter((m) => m.isTrending)
        .slice(0, 6)
        .map((m) => ({
          id: m.id,
          title: m.title,
          rating: m.imdbRating || m.rating,
          viewCount: Number(m.viewCount || 0),
          isPremium: Boolean(m.isPremium),
        })),
      latestUploadedMovies: [...activeMovies]
        .sort((a, b) => Date.parse(b.createdAt || '0') - Date.parse(a.createdAt || '0'))
        .slice(0, 6)
        .map((m) => ({
          id: m.id,
          title: m.title,
          year: m.year,
          status: m.status || 'published',
          createdAt: m.createdAt || new Date().toISOString(),
        })),
      recentRegistrations: [...db.users]
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(0, 8)
        .map((u) => ({
          id: u.id,
          fullName: u.fullName,
          email: u.email,
          role: u.role,
          createdAt: u.createdAt,
        })),
      recentDownloads: db.downloadHistory.slice(0, 12),
    };

    res.json({ analytics: summary });
  });

  // Admin: Global Resolution & Download Rules + Global Download History
  router.get('/admin/resolution-defaults', requirePermission('manage_downloads'), (_req, res) => {
    const db = getStore();
    res.json({ globalResolutionSettings: db.globalResolutionSettings });
  });

  router.put('/admin/resolution-defaults', requirePermission('manage_downloads'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const body = req.body || {};
    if (typeof body.downloadsGlobalEnabled === 'boolean') {
      db.globalResolutionSettings.downloadsGlobalEnabled = body.downloadsGlobalEnabled;
    }
    if (body.rules && typeof body.rules === 'object') {
      for (const resKey of VIDEO_RESOLUTIONS) {
        const incoming = body.rules[resKey];
        if (!incoming) continue;
        const watchAccess: ResolutionAccessLevel = incoming.watchAccess === 'premium' ? 'premium' : 'free';
        const downloadAccess: DownloadAccessLevel =
          incoming.downloadAccess === 'premium' || incoming.downloadAccess === 'disabled'
            ? incoming.downloadAccess
            : 'free';
        db.globalResolutionSettings.rules[resKey] = { watchAccess, downloadAccess };
      }
    }
    db.globalResolutionSettings.updatedAt = new Date().toISOString();
    logAdminAction(
      db,
      req.authUser!.id,
      'global_resolution_settings_updated',
      'settings',
      'global',
      `downloadsGlobal=${db.globalResolutionSettings.downloadsGlobalEnabled}`,
      getClientIp(req),
    );
    saveStore();
    broadcastSync('access');
    res.json({ globalResolutionSettings: db.globalResolutionSettings });
  });

  router.get('/admin/downloads', requirePermission('manage_downloads'), (_req, res) => {
    const db = getStore();
    res.json({
      downloadsGlobalEnabled: db.globalResolutionSettings.downloadsGlobalEnabled,
      downloadHistory: db.downloadHistory.slice(0, 200),
      movieDownloadStats: db.movies
        .filter((m) => m.status !== 'deleted')
        .map((m) => ({
          id: m.id,
          title: m.title,
          downloadsEnabled: m.downloadsEnabled !== false,
          downloadCount: Number(m.downloadCount || 0),
          sourcesCount: (m.videoSources || []).length,
        })),
    });
  });

  // Admin: Inspect Detailed User Profile, Watch/Download History & Wallet Audit
  router.get('/admin/users/:id/activity', requirePermission('manage_users'), (req, res) => {
    const db = getStore();
    const targetId = Number(req.params.id);
    const target = db.users.find((u) => u.id === targetId);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({
      user: toPublicUser(db, target),
      watchHistory: target.history,
      downloadHistory: db.downloadHistory.filter((d) => d.userId === target.id).slice(0, 50),
      transactions: db.transactions.filter((t) => t.userId === target.id).slice(0, 50),
      subscriptions: db.subscriptions.filter((s) => s.userId === target.id),
      deposits: db.deposits.filter((d) => d.userId === target.id).slice(0, 30),
      loginHistory: db.loginAttempts.filter((a) => a.email === target.email).slice(0, 20),
    });
  });

  // Admin: Manage User Status, Role, Password Reset (Granular RBAC + Super Admin Boundaries)
  router.put('/admin/users/:id', requirePermission('manage_users'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const targetId = Number(req.params.id);
    const target = db.users.find((u) => u.id === targetId);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const actor = req.authUser!;
    if (isProtectedSuperAdminAccount(db, target)) {
      if (req.body?.status && req.body.status !== 'active') {
        res.status(403).json({ error: 'Permanent Super Admin cannot be suspended or banned.' });
        return;
      }
      if (req.body?.role && req.body.role !== 'super_admin') {
        res.status(403).json({ error: 'Permanent Super Admin role is locked and cannot be downgraded.' });
        return;
      }
      if (target.id !== actor.id && actor.role !== 'super_admin') {
        res.status(403).json({ error: 'Only Super Admin can update profile details of a Super Admin.' });
        return;
      }
    }

    const ip = getClientIp(req);
    if (req.body?.fullName) target.fullName = cleanStr(req.body.fullName, 120);
    if (req.body?.status && ['active', 'suspended', 'banned'].includes(req.body.status)) {
      if (target.id === actor.id && req.body.status !== 'active') {
        res.status(400).json({ error: 'You cannot suspend or ban your own active session.' });
        return;
      }
      if (req.body.status !== target.status) {
        target.status = req.body.status;
        if (target.status === 'suspended' || target.status === 'banned') {
          revokeAllUserSessionsAndTokens(db, target.id);
        }
        notifyUser(db, {
          userId: target.id,
          title: `Account Status: ${target.status.toUpperCase()}`,
          message: `Your account status was updated to ${target.status} by an administrator.`,
          category: 'security',
          severity: target.status === 'active' ? 'success' : 'critical',
          actionUrl: '/user',
          broadcast: false,
        });
        logAdminAction(db, actor.id, `user_status_${target.status}`, 'user', String(target.id), target.email, ip);
      }
    }

    if (req.body?.role && Object.keys(ROLE_LABELS).includes(req.body.role)) {
      const nextRole = req.body.role as UserRoleSlug;
      if (nextRole !== target.role) {
        if (isProtectedSuperAdminAccount(db, target)) {
          res.status(403).json({ error: 'Permanent Super Admin role cannot be modified or downgraded.' });
          return;
        }
        if (!userHasPermission(actor, 'change_user_roles')) {
          res.status(403).json({ error: 'Permission denied: requires "change_user_roles" to change roles.' });
          return;
        }
        if (target.id === actor.id && actor.role !== 'super_admin') {
          res.status(403).json({ error: 'You cannot modify your own role.' });
          return;
        }
        if (['super_admin', 'admin'].includes(nextRole) && actor.role !== 'super_admin') {
          res.status(403).json({ error: 'Only a Super Admin can promote accounts to Admin or Super Admin.' });
          return;
        }
        if (target.role === 'admin' && actor.role !== 'super_admin') {
          res.status(403).json({ error: 'Only a Super Admin can change an existing Admin role.' });
          return;
        }
        target.role = nextRole;
        notifyUser(db, {
          userId: target.id,
          title: `Role Updated: ${ROLE_LABELS[nextRole]}`,
          message: `Your account role is now ${ROLE_LABELS[nextRole]}.`,
          category: 'account',
          severity: 'info',
          actionUrl: '/user',
          broadcast: false,
        });
        logAdminAction(db, actor.id, 'user_role_changed', 'user', String(target.id), `Role set to ${nextRole}`, ip);
      }
    }

    if (req.body?.newPassword) {
      const pw = String(req.body.newPassword);
      if (pw.length < 8) {
        res.status(400).json({ error: 'Reset password must be at least 8 characters.' });
        return;
      }
      target.passwordHash = hashPassword(pw);
      target.mustChangePassword = true;
      revokeAllUserSessionsAndTokens(db, target.id);
      notifyUser(db, {
        userId: target.id,
        title: 'Administrator Password Reset',
        message: 'Your password was reset by an administrator. Please update it after signing in.',
        category: 'security',
        severity: 'warning',
        actionUrl: '/user',
        broadcast: false,
      });
      logAdminAction(db, actor.id, 'user_password_reset', 'user', String(target.id), target.email, ip);
      logSecurityEvent(db, target.id, 'admin_password_reset', 'info', `Password reset & sessions revoked by ${actor.email}`, ip);
    }

    saveStore();
    broadcastSync('users', { userId: target.id });
    broadcastSync('notifications', { scope: 'user', userId: target.id });
    res.json({ user: toPublicUser(db, target) });
  });

  // Safe User Account Deletion Impact Preview & Ledger-Preserving Anonymization
  router.get('/admin/users/:id/preview-delete', requirePermission('manage_users'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const target = db.users.find((u) => u.id === Number(req.params.id));
    if (!target || target.deletedAt) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const actor = req.authUser!;
    let blockedReason: string | null = null;
    if (target.id === actor.id) {
      blockedReason = 'You cannot delete your own active administrator account.';
    } else if (isProtectedSuperAdminAccount(db, target)) {
      blockedReason = 'Permanent Super Admin accounts are locked and cannot be deleted.';
    }
    const preview: DeleteUserImpactPreview = {
      userId: target.id,
      fullName: target.fullName,
      email: target.email,
      role: target.role,
      walletBalanceUsd: target.wallet.availableBalance,
      pendingDepositsCount: db.deposits.filter((d) => d.userId === target.id && d.status === 'pending').length,
      activeSubscriptionsCount: db.subscriptions.filter(
        (s) => s.userId === target.id && s.status === 'active' && new Date(s.expiresAt).getTime() > Date.now(),
      ).length,
      activeSessionsCount: db.sessions.filter(
        (s) => s.userId === target.id && !s.revokedAt && new Date(s.expiresAt).getTime() > Date.now(),
      ).length,
      depositsCount: db.deposits.filter((d) => d.userId === target.id).length,
      transactionsCount: db.transactions.filter((t) => t.userId === target.id).length,
      requiresSuperAdminReauth: target.role === 'super_admin' || target.role === 'admin',
      blockedReason,
    };
    res.json({ preview });
  });

  router.delete('/admin/users/:id', requirePermission('manage_users'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const actor = req.authUser!;
    const target = db.users.find((u) => u.id === Number(req.params.id));
    if (!target || target.deletedAt) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (target.id === actor.id) {
      res.status(400).json({ error: 'Cannot delete your own active account.' });
      return;
    }
    if (isProtectedSuperAdminAccount(db, target)) {
      res.status(403).json({ error: 'Permanent Super Admin accounts are immutable and cannot be deleted.' });
      return;
    }
    const confirmPassword = String(req.body?.confirmPassword || '');
    const confirmEmail = cleanStr(req.body?.confirmEmail || '', 191).toLowerCase();
    if (!verifyPassword(confirmPassword, actor.passwordHash)) {
      res.status(401).json({ error: 'Administrator password confirmation failed.' });
      return;
    }
    if (confirmEmail !== target.email.toLowerCase()) {
      res.status(400).json({ error: `Type the exact email "${target.email}" to confirm permanent account removal.` });
      return;
    }

    const originalEmail = target.email;
    const nowIso = new Date().toISOString();
    revokeAllUserSessionsAndTokens(db, target.id);
    db.subscriptions.forEach((s) => {
      if (s.userId === target.id && s.status === 'active') s.status = 'cancelled';
    });
    db.userMfa = db.userMfa.filter((m) => m.userId !== target.id);

    // Anonymize personal data while preserving financial ledger & deposit audit integrity
    target.deletedAt = nowIso;
    target.status = 'banned';
    target.fullName = `Deleted Member #${target.id}`;
    target.email = `deleted.${target.id}.${Date.now()}@anonymized.local`;
    target.passwordHash = hashPassword(crypto.randomBytes(24).toString('hex'));
    target.avatarUrl = null;
    target.watchlistMovieIds = [];
    target.followedSeriesIds = [];
    target.favoriteIds = [];
    target.history = [];

    logAdminAction(
      db,
      actor.id,
      'user_safely_deleted',
      'user',
      String(target.id),
      `Anonymized ${originalEmail} while preserving wallet & deposit ledger`,
      getClientIp(req),
    );
    logSecurityEvent(
      db,
      target.id,
      'user_deleted_anonymized',
      'warning',
      `Account ${originalEmail} deleted/anonymized by ${actor.email}`,
      getClientIp(req),
    );
    saveStore();
    broadcastSync('users', { userId: target.id });
    res.json({ ok: true, deletedUserId: target.id });
  });

  // Super Admin / Authorized Role Manager: Custom Permission Overrides
  router.put('/admin/users/:id/permissions', requirePermission('change_user_roles'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const target = db.users.find((u) => u.id === Number(req.params.id));
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const actor = req.authUser!;
    if (isProtectedSuperAdminAccount(db, target)) {
      res.status(403).json({ error: 'Permanent Super Admin permissions are immutable and locked at full access.' });
      return;
    }
    if (target.role === 'admin' && actor.role !== 'super_admin') {
      res.status(403).json({ error: 'Only Super Admin can customize Admin-level permissions.' });
      return;
    }

    const incoming = req.body?.permissions as Record<string, boolean | null> | undefined;
    if (!incoming || typeof incoming !== 'object') {
      res.status(400).json({ error: 'Valid permissions map required.' });
      return;
    }

    const nextExplicit: Partial<Record<AdminPermissionSlug, boolean | null>> = {
      ...(target.explicitPermissions || {}),
    };
    for (const perm of ALL_ADMIN_PERMISSIONS) {
      if (!(perm in incoming)) continue;
      if (ADMIN_LEVEL_PERMISSIONS.includes(perm) && actor.role !== 'super_admin') {
        res.status(403).json({ error: `Only Super Admin can assign or revoke admin-level permission "${perm}".` });
        return;
      }
      const val = incoming[perm];
      if (val === null) {
        delete nextExplicit[perm];
      } else if (typeof val === 'boolean') {
        nextExplicit[perm] = val;
      }
    }

    target.explicitPermissions = nextExplicit;
    logAdminAction(
      db,
      actor.id,
      'user_permissions_updated',
      'user',
      String(target.id),
      JSON.stringify(nextExplicit),
      getClientIp(req),
    );
    saveStore();
    broadcastSync('users', { userId: target.id });
    res.json({ user: toPublicUser(db, target) });
  });

  // Admin: Audited Wallet Credit / Debit
  router.post('/admin/users/:id/wallet', requirePermission('manage_wallets'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const targetId = Number(req.params.id);
    const target = db.users.find((u) => u.id === targetId);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const direction = req.body?.direction === 'debit' ? 'debit' : 'credit';
    const amount = Math.round(Number(req.body?.amount || 0) * 100) / 100;
    const note = cleanStr(req.body?.note || 'Administrator wallet adjustment', 255);
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Adjustment amount must be positive.' });
      return;
    }

    const before = target.wallet.availableBalance;
    if (direction === 'debit' && before < amount) {
      res.status(400).json({ error: 'Insufficient user balance for deduction.' });
      return;
    }

    const after = direction === 'credit'
      ? Math.round((before + amount) * 100) / 100
      : Math.round((before - amount) * 100) / 100;
    target.wallet.availableBalance = after;

    const now = new Date().toISOString();
    const tx = {
      id: db.nextIds.walletTx++,
      userId: target.id,
      userName: target.fullName,
      userEmail: target.email,
      txType: (direction === 'credit' ? 'admin_credit' : 'admin_debit') as 'admin_credit' | 'admin_debit',
      amount,
      balanceBefore: before,
      balanceAfter: after,
      referenceCode: `ADM-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      note,
      createdAt: now,
    };
    db.transactions.unshift(tx);
    db.notifications.unshift({
      id: db.nextIds.notification++,
      userId: target.id,
      title: direction === 'credit' ? 'Wallet Credited' : 'Wallet Adjusted',
      message: `Administrator ${direction === 'credit' ? 'added' : 'deducted'} $${amount.toFixed(2)} (${note}).`,
      category: 'wallet',
      isRead: false,
      createdAt: now,
    });
    logAdminAction(db, req.authUser!.id, `wallet_${direction}`, 'user', String(target.id), `$${amount.toFixed(2)} — ${note}`, getClientIp(req));
    saveStore();
    broadcastSync('users', { userId: target.id });
    res.json({ transaction: tx, user: toPublicUser(db, target) });
  });

  // Admin: Manual Premium Grant / Extend / Revoke / Plan Switch
  router.post('/admin/subscriptions/grant', requirePermission('manage_plans'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const userId = Number(req.body?.userId);
    const action = cleanStr(req.body?.action || 'grant', 24);
    const planId = Number(req.body?.planId || 1);
    const customDays = req.body?.durationDays ? Math.max(1, Number(req.body.durationDays)) : null;

    const target = db.users.find((u) => u.id === userId);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const now = new Date();
    if (action === 'revoke') {
      db.subscriptions.forEach((s) => {
        if (s.userId === target.id && s.status === 'active') {
          s.status = 'cancelled';
        }
      });
      if (target.role === 'premium_user') {
        target.role = 'standard_user';
      }
      logAdminAction(db, req.authUser!.id, 'subscription_revoked', 'user', String(target.id), target.email, getClientIp(req));
      saveStore();
      broadcastSync('users', { userId: target.id });
      res.json({ user: toPublicUser(db, target) });
      return;
    }

    const plan = db.plans.find((p) => p.id === planId) || db.plans[0];
    if (!plan) {
      res.status(404).json({ error: 'Subscription plan not found.' });
      return;
    }

    const currentActive = db.subscriptions.find(
      (s) => s.userId === target.id && s.status === 'active' && new Date(s.expiresAt).getTime() > now.getTime(),
    );

    if (action === 'extend' && currentActive) {
      const addDays = customDays || plan.durationDays || 30;
      const baseTime = new Date(currentActive.expiresAt).getTime();
      currentActive.expiresAt = new Date(baseTime + addDays * 86400 * 1000).toISOString();
      if (target.role === 'standard_user') target.role = 'premium_user';
      logAdminAction(
        db,
        req.authUser!.id,
        'subscription_extended',
        'user',
        String(target.id),
        `+${addDays} days (${currentActive.planName})`,
        getClientIp(req),
      );
      saveStore();
      broadcastSync('users', { userId: target.id });
      res.json({ user: toPublicUser(db, target) });
      return;
    }

    // Grant or switch plan
    db.subscriptions.forEach((s) => {
      if (s.userId === target.id && s.status === 'active') s.status = 'expired';
    });
    const days = customDays || plan.durationDays || 30;
    const expiresAt = new Date(now.getTime() + days * 86400 * 1000).toISOString();
    db.subscriptions.unshift({
      id: db.nextIds.subscription++,
      userId: target.id,
      planId: plan.id,
      planName: plan.name,
      planSlug: plan.slug,
      qualityLimit: plan.qualityLimit,
      allowedResolutions: plan.allowedResolutions || [...VIDEO_RESOLUTIONS],
      allowDownloads: plan.allowDownloads !== false,
      maxDevices: plan.maxDevices,
      status: 'active',
      startsAt: now.toISOString(),
      expiresAt,
      amountPaid: 0,
      walletTxId: null,
    });
    if (target.role === 'standard_user') {
      target.role = 'premium_user';
    }
    db.notifications.unshift({
      id: db.nextIds.notification++,
      userId: target.id,
      title: `Premium Plan Assigned: ${plan.name}`,
      message: `An administrator granted ${plan.name} (${days} days) to your account.`,
      category: 'subscription',
      isRead: false,
      createdAt: now.toISOString(),
    });
    logAdminAction(
      db,
      req.authUser!.id,
      'subscription_granted',
      'user',
      String(target.id),
      `${plan.name} (${days}d)`,
      getClientIp(req),
    );
    saveStore();
    broadcastSync('users', { userId: target.id });
    res.json({ user: toPublicUser(db, target) });
  });

  // Admin: Approve / Reject Deposit Request (Single-Credit Guard)
  router.post('/admin/deposits/:id/review', requirePermission('manage_payments'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const depositId = Number(req.params.id);
    const deposit = db.deposits.find((d) => d.id === depositId);
    if (!deposit) {
      res.status(404).json({ error: 'Deposit request not found.' });
      return;
    }
    if (deposit.status !== 'pending') {
      res.status(409).json({ error: `Deposit already ${deposit.status}.` });
      return;
    }

    const decision = req.body?.decision === 'approve' ? 'approve' : req.body?.decision === 'reject' ? 'reject' : null;
    if (!decision) {
      res.status(400).json({ error: 'Decision must be approve or reject.' });
      return;
    }

    const target = db.users.find((u) => u.id === deposit.userId);
    if (!target) {
      res.status(404).json({ error: 'Deposit owner not found.' });
      return;
    }

    const note = cleanStr(req.body?.note || '', 255);
    const now = new Date().toISOString();
    deposit.status = decision === 'approve' ? 'approved' : 'rejected';
    deposit.reviewedBy = req.authUser!.id;
    deposit.reviewedAt = now;
    deposit.reviewNote = note || null;

    target.wallet.pendingBalance = Math.max(
      0,
      fromMinorUnits(toMinorUnits(target.wallet.pendingBalance) - toMinorUnits(deposit.amount)),
    );

    const linkedGatewayTx = (db.paymentTransactions || []).find(
      (pt) => pt.referenceCode === deposit.referenceCode && pt.txKind === 'gateway_subscription',
    );

    if (decision === 'approve') {
      if (linkedGatewayTx && linkedGatewayTx.planId && linkedGatewayTx.status === 'pending') {
        linkedGatewayTx.status = 'completed';
        linkedGatewayTx.webhookVerified = true;
        linkedGatewayTx.updatedAt = now;
        linkedGatewayTx.notes = note || `Approved by admin (${req.authUser!.email})`;
        const plan = db.plans.find((p) => p.id === linkedGatewayTx.planId);
        if (plan) {
          const nowDate = new Date();
          const hadActive = db.subscriptions.some(
            (s) => s.userId === target.id && s.status === 'active' && Date.parse(s.expiresAt) > nowDate.getTime(),
          );
          db.subscriptions.forEach((s) => {
            if (s.userId === target.id && s.status === 'active') s.status = 'expired';
          });
          const expiresAt = new Date(nowDate.getTime() + plan.durationDays * 86400 * 1000).toISOString();
          const subId = db.nextIds.subscription++;
          db.subscriptions.unshift({
            id: subId,
            userId: target.id,
            planId: plan.id,
            planName: plan.name,
            planSlug: plan.slug,
            qualityLimit: plan.qualityLimit,
            allowedResolutions: plan.allowedResolutions || [...VIDEO_RESOLUTIONS],
            allowDownloads: plan.allowDownloads !== false,
            maxDevices: plan.maxDevices,
            status: 'active',
            offerId: linkedGatewayTx.offerId || null,
            offerTitle: linkedGatewayTx.offerTitle || null,
            couponCode: linkedGatewayTx.couponCode || null,
            startsAt: now,
            expiresAt,
            amountPaid: linkedGatewayTx.finalAmountUsd,
            walletTxId: null,
          });
          if (target.role === 'standard_user') target.role = 'premium_user';
          db.subscriptionHistory.unshift({
            id: db.nextIds.subscriptionHistory++,
            subscriptionId: subId,
            userId: target.id,
            userEmail: target.email,
            userName: target.fullName,
            planId: plan.id,
            planName: plan.name,
            action: hadActive ? 'renewed' : 'purchased',
            offerId: linkedGatewayTx.offerId || null,
            offerTitle: linkedGatewayTx.offerTitle || null,
            couponCode: linkedGatewayTx.couponCode || null,
            originalPriceUsd: linkedGatewayTx.originalAmountUsd,
            discountUsd: linkedGatewayTx.discountAmountUsd,
            finalPaidUsd: linkedGatewayTx.finalAmountUsd,
            paymentMethod: linkedGatewayTx.paymentGateway,
            actorEmail: req.authUser!.email,
            notes: `Gateway subscription verified (${deposit.referenceCode})`,
            createdAt: now,
          });
          if (linkedGatewayTx.offerId || linkedGatewayTx.couponCode) {
            if (linkedGatewayTx.couponCode) {
              const coup = db.promoCoupons.find((c) => c.code.toUpperCase() === linkedGatewayTx.couponCode?.toUpperCase());
              if (coup) coup.usedCount += 1;
            }
            db.offerRedemptions.unshift({
              id: db.nextIds.offerRedemption++,
              offerId: linkedGatewayTx.offerId || null,
              offerTitle: linkedGatewayTx.offerTitle || null,
              couponCode: linkedGatewayTx.couponCode || null,
              userId: target.id,
              userEmail: target.email,
              planId: plan.id,
              planName: plan.name,
              originalPriceUsd: linkedGatewayTx.originalAmountUsd,
              discountUsd: linkedGatewayTx.discountAmountUsd,
              finalPaidUsd: linkedGatewayTx.finalAmountUsd,
              paymentTransactionId: linkedGatewayTx.id,
              createdAt: now,
            });
          }
          notifyUser(db, {
            userId: target.id,
            title: `Premium Active: ${plan.name}`,
            message: `Payment ${deposit.referenceCode} verified. Membership active until ${expiresAt.slice(0, 10)}.`,
            category: 'subscription',
            severity: 'success',
            actionUrl: '/user',
            eventKey: `deposit_sub_approved:${deposit.id}`,
            broadcast: false,
          });
        }
      } else {
        const before = target.wallet.availableBalance;
        const after = fromMinorUnits(toMinorUnits(before) + toMinorUnits(deposit.amount));
        target.wallet.availableBalance = after;
        target.wallet.totalDeposited = fromMinorUnits(toMinorUnits(target.wallet.totalDeposited) + toMinorUnits(deposit.amount));

        db.transactions.unshift({
          id: db.nextIds.walletTx++,
          userId: target.id,
          userName: target.fullName,
          userEmail: target.email,
          txType: 'deposit_credit',
          amount: deposit.amount,
          originalAmount: deposit.originalAmount,
          originalCurrency: deposit.originalCurrency,
          exchangeRateUsed: deposit.exchangeRateUsed,
          feeAmount: deposit.feeAmount,
          balanceBefore: before,
          balanceAfter: after,
          referenceCode: `TX-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
          note: `Approved ${deposit.referenceCode}${note ? ` — ${note}` : ''}`,
          createdAt: now,
        });

        notifyUser(db, {
          userId: target.id,
          title: `Deposit Approved (${deposit.referenceCode})`,
          message: `$${deposit.amount.toFixed(2)} USD has been credited to your wallet.`,
          category: 'wallet',
          severity: 'success',
          actionUrl: '/user',
          eventKey: `deposit_approved:${deposit.id}`,
          broadcast: false,
        });
      }
    } else {
      if (linkedGatewayTx && linkedGatewayTx.status === 'pending') {
        linkedGatewayTx.status = 'rejected';
        linkedGatewayTx.updatedAt = now;
        linkedGatewayTx.notes = note || `Rejected by admin (${req.authUser!.email})`;
      }
      notifyUser(db, {
        userId: target.id,
        title: `Payment Declined (${deposit.referenceCode})`,
        message: `Your $${deposit.amount.toFixed(2)} USD payment was rejected.${note ? ` Reason: ${note}` : ''}`,
        category: 'wallet',
        severity: 'warning',
        actionUrl: '/user',
        eventKey: `deposit_rejected:${deposit.id}`,
        broadcast: false,
      });
    }

    logAdminAction(db, req.authUser!.id, `deposit_${deposit.status}`, 'deposit', String(deposit.id), `${deposit.referenceCode} $${deposit.amount.toFixed(2)}`, getClientIp(req));
    saveStore();
    broadcastSync('users', { userId: target.id });
    broadcastSync('notifications', { scope: 'user', userId: target.id });
    res.json({ deposit });
  });

  // Admin: Refund / Reverse Approved Deposit (Preserves Full Ledger History)
  router.post('/admin/deposits/:id/refund', requirePermission('manage_payments'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const depositId = Number(req.params.id);
    const deposit = db.deposits.find((d) => d.id === depositId);
    if (!deposit) {
      res.status(404).json({ error: 'Deposit not found.' });
      return;
    }
    if (deposit.status !== 'approved') {
      res.status(409).json({ error: `Only approved deposits can be refunded (current status: ${deposit.status}).` });
      return;
    }
    const target = db.users.find((u) => u.id === deposit.userId);
    if (!target) {
      res.status(404).json({ error: 'Deposit owner not found.' });
      return;
    }
    const reason = cleanStr(req.body?.reason || 'Refunded by administrator', 255);
    const before = target.wallet.availableBalance;
    if (toMinorUnits(before) < toMinorUnits(deposit.amount) && !req.body?.allowNegativeBalance) {
      res.status(409).json({
        error: `User wallet balance ($${before.toFixed(2)}) is lower than deposit amount ($${deposit.amount.toFixed(2)}). Confirm reversal override if funds were already spent.`,
      });
      return;
    }

    const now = new Date().toISOString();
    const after = Math.max(0, fromMinorUnits(toMinorUnits(before) - toMinorUnits(deposit.amount)));
    target.wallet.availableBalance = after;
    deposit.status = 'refunded';
    deposit.refundedAt = now;
    deposit.refundReason = reason;

    db.transactions.unshift({
      id: db.nextIds.walletTx++,
      userId: target.id,
      userName: target.fullName,
      userEmail: target.email,
      txType: 'deposit_reversal',
      amount: deposit.amount,
      originalAmount: deposit.originalAmount,
      originalCurrency: deposit.originalCurrency,
      exchangeRateUsed: deposit.exchangeRateUsed,
      balanceBefore: before,
      balanceAfter: after,
      referenceCode: `REV-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      note: `Refund/Reversal for ${deposit.referenceCode}: ${reason}`,
      createdAt: now,
    });

    db.notifications.unshift({
      id: db.nextIds.notification++,
      userId: target.id,
      title: `Deposit Refunded (${deposit.referenceCode})`,
      message: `$${deposit.amount.toFixed(2)} USD reversed from wallet (${reason}).`,
      category: 'wallet',
      isRead: false,
      createdAt: now,
    });

    logAdminAction(db, req.authUser!.id, 'deposit_refunded', 'deposit', String(deposit.id), `${deposit.referenceCode} — ${reason}`, getClientIp(req));
    saveStore();
    broadcastSync('users', { userId: target.id });
    res.json({ deposit });
  });

  // Admin: Export Deposits Financial Report CSV
  router.get('/admin/deposits/export.csv', requirePermission('manage_payments'), (_req, res) => {
    const db = getStore();
    const csv = exportDepositsCsv(db);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="cinastar-deposits-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(csv);
  });

  // Admin: Currency, Live/Manual Exchange Rate & Global Payment Control Panel
  router.put('/admin/currencies', requirePermission('manage_currencies'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const list = Array.isArray(req.body?.currencies) ? req.body.currencies : [];
    for (const incoming of list) {
      const code = normalizeCurrencyCode(incoming?.code);
      const target = db.currencies.find((c) => c.code === code);
      if (target) {
        if (typeof incoming.enabled === 'boolean') target.enabled = incoming.enabled;
        if (incoming.symbol) target.symbol = cleanStr(incoming.symbol, 8);
      }
    }
    if (!db.currencies.some((c) => c.enabled)) {
      const usd = db.currencies.find((c) => c.code === 'USD');
      if (usd) usd.enabled = true;
    }
    logAdminAction(db, req.authUser!.id, 'currencies_updated', 'currency', 'all', null, getClientIp(req));
    saveStore();
    broadcastSync('site');
    res.json({ currencies: db.currencies });
  });

  router.post('/admin/exchange-rates/sync', requirePermission('manage_currencies'), async (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const result = await refreshLiveExchangeRates(db, true);
    logAdminAction(db, req.authUser!.id, 'exchange_rates_synced', 'currency', 'api', result.message, getClientIp(req));
    saveStore();
    res.json({ ...result, exchangeRates: db.exchangeRates });
  });

  router.put('/admin/exchange-rates', requirePermission('manage_currencies'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const currency = normalizeCurrencyCode(req.body?.currency);
    if (currency === 'USD') {
      res.status(400).json({ error: 'Base currency USD exchange rate is locked at 1.0.' });
      return;
    }
    const rate = Number(req.body?.rateFromUsd);
    const manualOverride = Boolean(req.body?.manualOverride);
    if (!Number.isFinite(rate) || rate <= 0) {
      res.status(400).json({ error: 'Exchange rate must be greater than zero.' });
      return;
    }
    const prev = db.exchangeRates[currency];
    db.exchangeRates[currency] = {
      currency,
      rateFromUsd: roundCurrency(rate, 6),
      source: manualOverride ? 'manual' : prev?.source || 'manual',
      manualOverride,
      updatedAt: new Date().toISOString(),
      lastApiSyncAt: prev?.lastApiSyncAt || null,
    };
    logAdminAction(
      db,
      req.authUser!.id,
      'exchange_rate_updated',
      'currency',
      currency,
      `1 USD = ${rate} ${currency} (override=${manualOverride})`,
      getClientIp(req),
    );
    saveStore();
    broadcastSync('site');
    res.json({ exchangeRates: db.exchangeRates });
  });

  router.put('/admin/payment-controls', requirePermission('manage_currencies'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const b = req.body || {};
    const minUsd = Math.max(0.01, roundCurrency(Number(b.minDepositUsd ?? db.paymentControls.minDepositUsd), 2));
    const maxUsd = Math.min(10000, Math.max(minUsd, roundCurrency(Number(b.maxDepositUsd ?? db.paymentControls.maxDepositUsd), 2)));
    const allowedMethods = Array.isArray(b.allowedMethods)
      ? b.allowedMethods.filter((m: unknown): m is 'bank' | 'iban' | 'qr' | 'binance_pay' =>
          ['bank', 'iban', 'qr', 'binance_pay'].includes(String(m)),
        )
      : db.paymentControls.allowedMethods;

    db.paymentControls = {
      ...db.paymentControls,
      baseCurrency: 'USD',
      depositsEnabled: typeof b.depositsEnabled === 'boolean' ? b.depositsEnabled : db.paymentControls.depositsEnabled,
      autoRefreshRates: typeof b.autoRefreshRates === 'boolean' ? b.autoRefreshRates : db.paymentControls.autoRefreshRates,
      rateRefreshIntervalMinutes: Math.max(5, Math.min(1440, Number(b.rateRefreshIntervalMinutes ?? db.paymentControls.rateRefreshIntervalMinutes) || 60)),
      minDepositUsd: minUsd,
      maxDepositUsd: maxUsd,
      gatewayFeePercent: Math.max(0, Math.min(25, roundCurrency(Number(b.gatewayFeePercent ?? db.paymentControls.gatewayFeePercent), 2))),
      gatewayFlatFeeUsd: Math.max(0, Math.min(100, roundCurrency(Number(b.gatewayFlatFeeUsd ?? db.paymentControls.gatewayFlatFeeUsd), 2))),
      suspiciousThresholdUsd: Math.max(10, roundCurrency(Number(b.suspiciousThresholdUsd ?? db.paymentControls.suspiciousThresholdUsd), 2)),
      maxPendingDepositsPerUser: Math.max(1, Math.min(50, Math.floor(Number(b.maxPendingDepositsPerUser ?? db.paymentControls.maxPendingDepositsPerUser) || 5))),
      requireReceiptUploadForManual:
        typeof b.requireReceiptUploadForManual === 'boolean'
          ? b.requireReceiptUploadForManual
          : db.paymentControls.requireReceiptUploadForManual,
      allowedMethods: allowedMethods.length > 0 ? allowedMethods : db.paymentControls.allowedMethods,
      updatedAt: new Date().toISOString(),
    };
    logAdminAction(db, req.authUser!.id, 'payment_controls_updated', 'payments', 'global', null, getClientIp(req));
    saveStore();
    broadcastSync('site');
    res.json({ paymentControls: db.paymentControls });
  });

  // Admin: Search, Filter & Paginate Movies
  router.get('/admin/movies', (req, res) => {
    const db = getStore();
    const q = cleanStr(req.query.q, 120).toLowerCase();
    const year = cleanStr(req.query.year, 8);
    const genre = cleanStr(req.query.genre, 64);
    const category = cleanStr(req.query.category, 64);
    const status = cleanStr(req.query.status || 'active', 24);
    const sort = cleanStr(req.query.sort || 'newest', 24);
    const page = Math.max(1, Number(req.query.page || 1) || 1);
    const limit = Math.max(1, Math.min(100, Number(req.query.limit || 10) || 10));

    let list = [...db.movies];
    if (status === 'active') {
      list = list.filter((m) => (m.status || 'published') !== 'deleted');
    } else if (status !== 'all') {
      list = list.filter((m) => (m.status || (m.isPublished === false ? 'draft' : 'published')) === status);
    }

    if (q) {
      list = list.filter(
        (m) =>
          m.title.toLowerCase().includes(q) ||
          (m.originalTitle || '').toLowerCase().includes(q) ||
          m.slug.toLowerCase().includes(q) ||
          (m.director || '').toLowerCase().includes(q),
      );
    }
    if (year && year !== 'all') {
      list = list.filter((m) => m.year === year);
    }
    if (genre && genre !== 'all') {
      list = list.filter((m) => m.genres.includes(genre));
    }
    if (category && category !== 'all') {
      list = list.filter((m) => m.categorySlug === category || m.categoryName === category);
    }

    list.sort((a, b) => {
      if (sort === 'oldest') {
        return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
      }
      if (sort === 'title') {
        return a.title.localeCompare(b.title);
      }
      if (sort === 'rating') {
        return Number(b.imdbRating || b.rating || 0) - Number(a.imdbRating || a.rating || 0);
      }
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    });

    const total = list.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const items = list.slice((safePage - 1) * limit, safePage * limit);

    res.json({
      items,
      total,
      page: safePage,
      totalPages,
      years: Array.from(new Set(db.movies.map((m) => m.year))).sort((a, b) => b.localeCompare(a)),
      categories: db.categories,
      genres: db.genres,
    });
  });

  // Admin: Movie Create / Update with Full Metadata, Cast, Screenshots & Orphan Cleanup
  function saveAdminMovieHandler(req: AuthenticatedRequest, res: express.Response, routeId?: string) {
    const db = getStore();
    const raw = (req.body?.movie || req.body) as Partial<CatalogMovie> | undefined;
    if (!raw || !cleanStr(raw.title, 180)) {
      res.status(400).json({ error: 'Movie title is required.' });
      return;
    }

    const title = cleanStr(raw.title, 180);
    const yearRaw = raw.year !== undefined ? cleanStr(raw.year, 4) : '';
    if (yearRaw && !/^\d{4}$/.test(yearRaw)) {
      res.status(400).json({ error: 'Release year must be empty or a valid 4-digit year.' });
      return;
    }
    const year = yearRaw;

    const existingIdx = db.movies.findIndex(
      (m) => (routeId && (m.id === routeId || m.slug === routeId)) || (raw.id && m.id === raw.id),
    );
    const existing = existingIdx >= 0 ? db.movies[existingIdx] : null;

    let slug = slugifyTitle(cleanStr(raw.slug || title, 140));
    const duplicateSlug = db.movies.find((m) => m.slug === slug && m.id !== existing?.id);
    if (duplicateSlug) {
      slug = `${slug}-${crypto.randomBytes(2).toString('hex')}`;
    }

    const statusInput = cleanStr(raw.status || (raw.isPublished === false ? 'draft' : 'published'), 24) as MovieStatus;
    const status: MovieStatus = ['draft', 'published', 'scheduled', 'archived', 'deleted'].includes(statusInput)
      ? statusInput
      : 'published';
    let scheduledAt: string | null = null;
    if (status === 'scheduled') {
      const parsedTs = raw.scheduledAt ? Date.parse(String(raw.scheduledAt)) : NaN;
      if (Number.isNaN(parsedTs)) {
        res.status(400).json({ error: 'A valid scheduled publish date/time is required for scheduled status.' });
        return;
      }
      scheduledAt = new Date(parsedTs).toISOString();
    } else if (raw.scheduledAt) {
      const parsedTs = Date.parse(String(raw.scheduledAt));
      if (!Number.isNaN(parsedTs)) scheduledAt = new Date(parsedTs).toISOString();
    }

    const imdbNum = Math.min(10, Math.max(0, Number(raw.imdbRating ?? raw.rating ?? 8.0) || 8.0));
    const imdbStr = imdbNum.toFixed(1);
    const catSlug = cleanStr(raw.categorySlug || 'movies', 64);
    const matchedCat = db.categories.find((c) => c.slug === catSlug || c.name === catSlug);
    const now = new Date().toISOString();

    const poster = raw.poster !== undefined ? raw.poster : existing?.poster || null;
    const backdrop = raw.backdrop !== undefined ? raw.backdrop : existing?.backdrop || null;
    const thumbnail = raw.thumbnail !== undefined ? raw.thumbnail : existing?.thumbnail || null;
    const screenshots = Array.isArray(raw.screenshots)
      ? raw.screenshots
      : existing?.screenshots || existing?.gallery || [];
    const gallery = Array.isArray(raw.gallery) ? raw.gallery : screenshots;

    const qualityTier = cleanStr(raw.qualityTier || '4K UHD · Dolby', 64);

    const saved: CatalogMovie = {
      id: existing ? existing.id : slug,
      dbId: existing ? existing.dbId : (db.movies.reduce((mx, m) => Math.max(mx, m.dbId || 0), 0) + 1),
      code: cleanStr(raw.code || existing?.code || `#MV-${1043 + db.movies.length}`, 24),
      slug,
      title,
      originalTitle: cleanStr(raw.originalTitle || title, 180),
      shortDescription: cleanStr(raw.shortDescription || raw.synopsis || '', 500),
      year,
      releaseDate: cleanStr(raw.releaseDate || (year ? `${year}-01-15` : ''), 20),
      duration: cleanStr(raw.duration || '2h 00m', 32),
      runtimeMinutes: Math.max(1, Number(raw.runtimeMinutes || 120) || 120),
      ageRating: cleanStr(raw.ageRating || 'PG-13', 24),
      languages: cleanStr(raw.movieLanguage || raw.languages || 'English', 120),
      movieLanguage: cleanStr(raw.movieLanguage || raw.languages || 'English', 120),
      subtitleLanguages: cleanStr(raw.subtitleLanguages || 'English', 180),
      countryOfOrigin: cleanStr(raw.countryOfOrigin || '', 120),
      productionCompany: cleanStr(raw.productionCompany || '', 160),
      categorySlug: matchedCat?.slug || catSlug,
      categoryName: matchedCat?.name || cleanStr(raw.categoryName || 'Movies', 80),
      director: cleanStr(raw.director || '', 140),
      cast: Array.isArray(raw.cast)
        ? raw.cast
            .filter((c) => cleanStr(c.actorName, 140))
            .map((c) => ({
              id: c.id,
              actorName: cleanStr(c.actorName, 140),
              characterName: cleanStr(c.characterName || '', 140),
              roleType: c.roleType || 'cast',
            }))
        : existing?.cast || [],
      tags: Array.isArray(raw.tags)
        ? raw.tags.map((t) => cleanStr(t, 48)).filter(Boolean)
        : existing?.tags || [],
      rating: imdbStr,
      imdbRating: imdbStr,
      tmdbId: cleanStr(raw.tmdbId || '', 32),
      qualityTier,
      cardBadge: cleanStr(raw.cardBadge || qualityTier.split(' · ')[0] || '4K UHD', 32),
      genres:
        Array.isArray(raw.genres) && raw.genres.length > 0
          ? raw.genres.map((g) => cleanStr(g, 64)).filter(Boolean)
          : ['Drama'],
      synopsis: cleanStr(raw.synopsis || raw.shortDescription || `${title}${year ? ` (${year})` : ''}`, 4000),
      featured: Boolean(raw.featured),
      featuredOrder:
        typeof raw.featuredOrder === 'number' && Number.isFinite(raw.featuredOrder)
          ? raw.featuredOrder
          : existing?.featuredOrder ?? null,
      isTrending: Boolean(raw.isTrending),
      isRecommended: Boolean(raw.isRecommended),
      isLatestRelease: Boolean(raw.isLatestRelease),
      isPremium: Boolean(raw.isPremium),
      isPublished: status === 'published',
      downloadsEnabled: raw.downloadsEnabled !== undefined ? Boolean(raw.downloadsEnabled) : existing?.downloadsEnabled !== false,
      trailerUrl: raw.trailerUrl !== undefined ? sanitizeSafeUrl(raw.trailerUrl, true, 500) : existing?.trailerUrl ?? null,
      seoTitle: cleanStr(raw.seoTitle || existing?.seoTitle || '', 180),
      seoDescription: cleanStr(raw.seoDescription || existing?.seoDescription || '', 320),
      seoKeywords: cleanStr(raw.seoKeywords || existing?.seoKeywords || '', 255),
      status,
      scheduledAt,
      poster,
      backdrop,
      thumbnail,
      screenshots,
      gallery,
      videoSourceUrl: sanitizeSafeUrl(raw.videoSourceUrl, true, 700) || '',
      subtitleUrl: sanitizeSafeUrl(raw.subtitleUrl, true, 500) || '',
      defaultQuality:
        raw.defaultQuality && (raw.defaultQuality === 'auto' || VIDEO_RESOLUTIONS.includes(raw.defaultQuality))
          ? raw.defaultQuality
          : existing?.defaultQuality || 'auto',
      videoSources: Array.isArray(raw.videoSources)
        ? normalizeIncomingVideoSources(raw.videoSources, now)
        : existing?.videoSources || [],
      subtitles: Array.isArray(raw.subtitles)
        ? raw.subtitles
            .map((sb, idx) => ({
              id: cleanStr(sb.id || `sub-${idx + 1}`, 64),
              language: cleanStr(sb.language || 'en', 32),
              label: cleanStr(sb.label || 'English', 80),
              url: sanitizeSafeUrl(sb.url, true, 500) || '',
            }))
            .filter((sb) => Boolean(sb.url))
        : existing?.subtitles || [],
      resolutionAccess: raw.resolutionAccess !== undefined ? raw.resolutionAccess : existing?.resolutionAccess,
      viewCount: existing?.viewCount ?? 0,
      watchSecondsTotal: existing?.watchSecondsTotal ?? 0,
      downloadCount: existing?.downloadCount ?? 0,
      importSource: existing?.importSource || raw.importSource || 'manual',
      manuallyEdited: existingIdx >= 0 ? raw.manuallyEdited !== false : Boolean(raw.manuallyEdited),
      csvRecordId: raw.csvRecordId !== undefined ? (raw.csvRecordId ? cleanStr(raw.csvRecordId, 64) : null) : existing?.csvRecordId ?? null,
      movieDetailUrl:
        raw.movieDetailUrl !== undefined
          ? sanitizeSafeUrl(raw.movieDetailUrl, false, 700)
          : existing?.movieDetailUrl ?? null,
      metadataVerification:
        raw.metadataVerification !== undefined
          ? (raw.metadataVerification ? cleanStr(raw.metadataVerification, 240) : null)
          : existing?.metadataVerification ?? null,
      posterSearchLinks: Array.isArray(raw.posterSearchLinks)
        ? raw.posterSearchLinks
            .map((u) => sanitizeSafeUrl(u, false, 700))
            .filter((u): u is string => Boolean(u))
            .slice(0, 10)
        : existing?.posterSearchLinks || [],
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      deletedAt: status === 'deleted' ? existing?.deletedAt || now : null,
    };

    const previousUrls = existing
      ? [
          existing.poster?.url,
          existing.backdrop?.url,
          existing.thumbnail?.url,
          ...(existing.gallery || []).map((g) => g.url),
          ...(existing.screenshots || []).map((s) => s.url),
        ]
      : [];

    if (existingIdx >= 0) {
      db.movies[existingIdx] = saved;
      logAdminAction(db, req.authUser!.id, 'movie_updated', 'movie', saved.id, `${saved.title} [${status}]`, getClientIp(req));
      notifyAdmins(db, {
        title: `Movie Updated: ${saved.title}`,
        message: `${req.authUser!.email} updated "${saved.title}" (${status}).`,
        category: 'catalog',
        severity: 'info',
        actionSection: 'movies-all',
        actionTargetId: saved.id,
        actorEmail: req.authUser!.email,
        broadcast: false,
      });
    } else {
      db.movies.unshift(saved);
      logAdminAction(db, req.authUser!.id, 'movie_created', 'movie', saved.id, `${saved.title} [${status}]`, getClientIp(req));
      notifyAdmins(db, {
        title: `New Movie Created: ${saved.title}`,
        message: `${req.authUser!.email} added "${saved.title}" (${status}).`,
        category: 'catalog',
        severity: 'success',
        actionSection: 'movies-all',
        actionTargetId: saved.id,
        actorEmail: req.authUser!.email,
        broadcast: false,
      });
    }

    for (const oldUrl of previousUrls) {
      deleteUploadIfUnreferenced(db, oldUrl);
    }

    saveStore();
    broadcastSync('catalog', { movieId: saved.id });
    broadcastSync('notifications', { scope: 'admin' });
    res.status(existingIdx >= 0 ? 200 : 201).json({
      movie: saved,
      movies: db.movies.filter((m) => isMoviePublished(m)),
      allMovies: db.movies,
    });
  }

  router.post('/admin/movies', requirePermission('upload_movies'), (req: AuthenticatedRequest, res) =>
    saveAdminMovieHandler(req, res),
  );
  router.put('/admin/movies/featured', requirePermission('edit_movies'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const idsRaw = Array.isArray(req.body?.featuredIds) ? req.body.featuredIds : [];
    const orderedIds: string[] = [];
    for (const rawId of idsRaw) {
      const cleanId = cleanStr(rawId, 140);
      if (cleanId && !orderedIds.includes(cleanId) && orderedIds.length < 5) {
        const exists = db.movies.find((m) => (m.id === cleanId || m.slug === cleanId) && m.status !== 'deleted');
        if (exists) orderedIds.push(exists.id);
      }
    }

    const now = new Date().toISOString();
    for (const movie of db.movies) {
      const idx = orderedIds.indexOf(movie.id);
      if (idx >= 0) {
        movie.featured = true;
        movie.featuredOrder = idx + 1;
        movie.updatedAt = now;
      } else if (movie.featured || movie.featuredOrder != null) {
        movie.featured = false;
        movie.featuredOrder = null;
        movie.updatedAt = now;
      }
    }

    logAdminAction(
      db,
      req.authUser!.id,
      'featured_movies_updated',
      'movie',
      'hero_slider',
      `Set ${orderedIds.length} featured hero movie(s): ${orderedIds.join(', ')}`,
      getClientIp(req),
    );
    notifyAdmins(db, {
      title: 'Featured Hero Movies Updated',
      message: `${req.authUser!.email} updated the ${orderedIds.length} Homepage Hero Slider slots.`,
      category: 'catalog',
      severity: 'info',
      actionSection: 'movies-featured',
      actorEmail: req.authUser!.email,
    });
    saveStore();
    broadcastSync('catalog', { featuredIds: orderedIds });
    res.json({
      featuredIds: orderedIds,
      movies: db.movies.filter((m) => isMoviePublished(m)),
      allMovies: db.movies,
    });
  });
  router.put('/admin/movies/:id', requirePermission('edit_movies'), (req: AuthenticatedRequest, res) =>
    saveAdminMovieHandler(req, res, req.params.id),
  );

  // Admin: Update Movie Multi-Resolution Video Sources & Per-Movie Dynamic Resolution/Download Rules
  router.put('/admin/movies/:id/resolution-access', requirePermission('edit_movies'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const movie = db.movies.find((m) => m.id === req.params.id || m.slug === req.params.id);
    if (!movie) {
      res.status(404).json({ error: 'Movie not found.' });
      return;
    }
    if (typeof req.body?.downloadsEnabled === 'boolean') {
      movie.downloadsEnabled = req.body.downloadsEnabled;
    }
    if (
      req.body?.defaultQuality &&
      (req.body.defaultQuality === 'auto' || VIDEO_RESOLUTIONS.includes(req.body.defaultQuality))
    ) {
      movie.defaultQuality = req.body.defaultQuality;
    }
    if (Array.isArray(req.body?.videoSources)) {
      movie.videoSources = normalizeIncomingVideoSources(req.body.videoSources, new Date().toISOString());
    }
    if (req.body?.resolutionAccess && typeof req.body.resolutionAccess === 'object') {
      const nextRules: Partial<ResolutionAccessMap> = {};
      for (const resKey of VIDEO_RESOLUTIONS) {
        const incoming = req.body.resolutionAccess[resKey];
        if (!incoming) continue;
        nextRules[resKey] = {
          watchAccess: incoming.watchAccess === 'premium' ? 'premium' : 'free',
          downloadAccess:
            incoming.downloadAccess === 'premium' || incoming.downloadAccess === 'disabled'
              ? incoming.downloadAccess
              : 'free',
        };
      }
      movie.resolutionAccess = nextRules;
    }
    movie.updatedAt = new Date().toISOString();
    logAdminAction(
      db,
      req.authUser!.id,
      'movie_resolution_access_updated',
      'movie',
      movie.id,
      movie.title,
      getClientIp(req),
    );
    saveStore();
    broadcastSync('catalog', { movieId: movie.id });
    res.json({ movie, movies: db.movies.filter((m) => isMoviePublished(m)), allMovies: db.movies });
  });

  // Admin: Duplicate Movie as Draft
  router.post('/admin/movies/:id/duplicate', requirePermission('upload_movies'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const src = db.movies.find((m) => m.id === req.params.id || m.slug === req.params.id);
    if (!src) {
      res.status(404).json({ error: 'Source movie not found.' });
      return;
    }
    const now = new Date().toISOString();
    const newSlug = slugifyTitle(`${src.title}-copy-${crypto.randomBytes(2).toString('hex')}`);
    const copy: CatalogMovie = {
      ...JSON.parse(JSON.stringify(src)),
      id: newSlug,
      dbId: db.movies.reduce((mx, m) => Math.max(mx, m.dbId || 0), 0) + 1,
      code: `#MV-${1043 + db.movies.length}`,
      slug: newSlug,
      title: `${src.title} (Copy)`,
      status: 'draft',
      scheduledAt: null,
      isPublished: false,
      featured: false,
      featuredOrder: null,
      viewCount: 0,
      watchSecondsTotal: 0,
      downloadCount: 0,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    db.movies.unshift(copy);
    logAdminAction(db, req.authUser!.id, 'movie_duplicated', 'movie', copy.id, `From ${src.id}`, getClientIp(req));
    saveStore();
    broadcastSync('catalog', { movieId: copy.id });
    res.status(201).json({ movie: copy, allMovies: db.movies });
  });

  // Admin: Quick Publish/Unpublish/Feature/Trending/Recommended Status Toggle
  router.patch('/admin/movies/:id/status', requirePermission('edit_movies'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const movie = db.movies.find((m) => m.id === req.params.id || m.slug === req.params.id);
    if (!movie) {
      res.status(404).json({ error: 'Movie not found.' });
      return;
    }

    if (req.body?.status && ['draft', 'published', 'scheduled', 'archived', 'deleted'].includes(req.body.status)) {
      movie.status = req.body.status;
      movie.isPublished = req.body.status === 'published';
      movie.deletedAt = req.body.status === 'deleted' ? new Date().toISOString() : null;
      if (req.body.status === 'scheduled' && req.body.scheduledAt) {
        const ts = Date.parse(String(req.body.scheduledAt));
        if (!Number.isNaN(ts)) movie.scheduledAt = new Date(ts).toISOString();
      } else if (req.body.status !== 'scheduled') {
        movie.scheduledAt = null;
      }
    }
    if (typeof req.body?.featured === 'boolean') {
      movie.featured = req.body.featured;
      if (!req.body.featured) movie.featuredOrder = null;
    }
    if (typeof req.body?.featuredOrder === 'number' && Number.isFinite(req.body.featuredOrder)) {
      movie.featuredOrder = req.body.featuredOrder;
    }
    if (typeof req.body?.isTrending === 'boolean') movie.isTrending = req.body.isTrending;
    if (typeof req.body?.isRecommended === 'boolean') movie.isRecommended = req.body.isRecommended;
    if (typeof req.body?.isPremium === 'boolean') movie.isPremium = req.body.isPremium;
    if (typeof req.body?.downloadsEnabled === 'boolean') movie.downloadsEnabled = req.body.downloadsEnabled;
    movie.updatedAt = new Date().toISOString();

    logAdminAction(
      db,
      req.authUser!.id,
      'movie_status_updated',
      'movie',
      movie.id,
      `status=${movie.status}, featured=${movie.featured}`,
      getClientIp(req),
    );
    saveStore();
    broadcastSync('catalog', { movieId: movie.id });
    res.json({ movie, movies: db.movies.filter((m) => isMoviePublished(m)), allMovies: db.movies });
  });

  // Admin: Bulk Actions (Publish, Unpublish, Archive, Soft Delete, Restore)
  router.post('/admin/movies/bulk', requirePermission('edit_movies'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map((x: unknown) => cleanStr(x, 140)) : [];
    const action = cleanStr(req.body?.action, 32);
    if (ids.length === 0 || !['publish', 'unpublish', 'archive', 'soft_delete', 'restore'].includes(action)) {
      res.status(400).json({ error: 'Valid movie IDs and bulk action are required.' });
      return;
    }
    if (action === 'soft_delete' && !userHasPermission(req.authUser!, 'delete_movies')) {
      res.status(403).json({ error: 'Permission denied: requires "delete_movies".' });
      return;
    }

    const now = new Date().toISOString();
    let updatedCount = 0;
    for (const m of db.movies) {
      if (!ids.includes(m.id)) continue;
      if (action === 'publish') {
        m.status = 'published';
        m.isPublished = true;
        m.scheduledAt = null;
        m.deletedAt = null;
      } else if (action === 'unpublish') {
        m.status = 'draft';
        m.isPublished = false;
      } else if (action === 'archive') {
        m.status = 'archived';
        m.isPublished = false;
      } else if (action === 'soft_delete') {
        moveMovieToTrash(db, m, { id: req.authUser!.id, email: req.authUser!.email }, 'Bulk soft delete');
      } else if (action === 'restore') {
        m.status = 'draft';
        m.isPublished = false;
        m.deletedAt = null;
        db.trashItems = db.trashItems.filter((t) => !(t.itemType === 'movie' && t.originalId === m.id));
      }
      m.updatedAt = now;
      updatedCount += 1;
    }

    logAdminAction(db, req.authUser!.id, `movies_bulk_${action}`, 'movie', ids.join(','), `${updatedCount} items`, getClientIp(req));
    saveStore();
    broadcastSync('catalog');
    res.json({ updatedCount, movies: db.movies.filter((m) => isMoviePublished(m)), allMovies: db.movies });
  });

  // Admin: Soft Delete to Trash (default) or Permanent Delete (?permanent=1) with Shared File Guard
  router.delete('/admin/movies/:id', requirePermission('delete_movies'), async (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const id = req.params.id;
    const movie = db.movies.find((m) => m.id === id || m.slug === id);
    if (!movie) {
      res.status(404).json({ error: 'Movie not found.' });
      return;
    }

    const permanent = req.query.permanent === '1' || req.query.permanent === 'true';
    if (permanent) {
      const trashEntry = moveMovieToTrash(db, movie, { id: req.authUser!.id, email: req.authUser!.email }, 'Permanent delete');
      await permanentlyDeleteTrashItem(db, trashEntry.id);
      logAdminAction(db, req.authUser!.id, 'movie_permanently_deleted', 'movie', movie.id, movie.title, getClientIp(req));
      notifyAdmins(db, {
        title: `Movie Permanently Deleted: ${movie.title}`,
        message: `${req.authUser!.email} permanently deleted "${movie.title}".`,
        category: 'catalog',
        severity: 'warning',
        actionSection: 'movies-all',
        actorEmail: req.authUser!.email,
      });
    } else {
      moveMovieToTrash(db, movie, { id: req.authUser!.id, email: req.authUser!.email });
      logAdminAction(db, req.authUser!.id, 'movie_soft_deleted', 'movie', movie.id, movie.title, getClientIp(req));
      notifyAdmins(db, {
        title: `Movie Moved to Trash: ${movie.title}`,
        message: `${req.authUser!.email} moved "${movie.title}" to Trash.`,
        category: 'catalog',
        severity: 'info',
        actionSection: 'trash',
        actorEmail: req.authUser!.email,
      });
    }

    saveStore();
    broadcastSync('catalog', { movieId: movie.id });
    res.json({ movies: db.movies.filter((m) => isMoviePublished(m)), allMovies: db.movies, trashItems: db.trashItems });
  });

  // Admin: Reorder & Save Movie Screenshots / Gallery Metadata
  router.put('/admin/movies/:id/screenshots', requirePermission('edit_movies'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const movie = db.movies.find((m) => m.id === req.params.id || m.slug === req.params.id);
    if (!movie) {
      res.status(404).json({ error: 'Movie not found.' });
      return;
    }
    const prevUrls = [
      ...(movie.screenshots || []).map((s) => s.url),
      ...(movie.gallery || []).map((g) => g.url),
    ];

    if (Array.isArray(req.body?.screenshots)) {
      movie.screenshots = req.body.screenshots.map((s: Record<string, unknown>, idx: number) => ({
        id: cleanStr(s.id || `shot-${Date.now()}-${idx}`, 80),
        title: cleanStr(s.title || `Screenshot ${idx + 1}`, 140),
        fileName: cleanStr(s.fileName || 'screenshot.webp', 180),
        resolution: cleanStr(s.resolution || '1080p', 24),
        dimensions: cleanStr(s.dimensions || '1920x1080', 32),
        sizeLabel: cleanStr(s.sizeLabel || '320 KB', 32),
        url: sanitizeSafeUrl(s.url, true, 255) || '',
        alt: cleanStr(s.alt || movie.title, 255),
        caption: cleanStr(s.caption || '', 255),
        displayOrder: idx + 1,
        mimeType: cleanStr(s.mimeType || 'image/webp', 64),
      }));
    }
    if (Array.isArray(req.body?.gallery)) {
      movie.gallery = req.body.gallery.map((g: Record<string, unknown>, idx: number) => ({
        id: cleanStr(g.id || `gal-${Date.now()}-${idx}`, 80),
        title: cleanStr(g.title || `Still Frame ${idx + 1}`, 140),
        fileName: cleanStr(g.fileName || 'frame.webp', 180),
        resolution: cleanStr(g.resolution || '1080p', 24),
        dimensions: cleanStr(g.dimensions || '1920x1080', 32),
        sizeLabel: cleanStr(g.sizeLabel || '320 KB', 32),
        url: sanitizeSafeUrl(g.url, true, 255) || '',
        alt: cleanStr(g.alt || movie.title, 255),
        caption: cleanStr(g.caption || '', 255),
        displayOrder: idx + 1,
        mimeType: cleanStr(g.mimeType || 'image/webp', 64),
      }));
    } else if (Array.isArray(req.body?.screenshots)) {
      movie.gallery = [...(movie.screenshots || [])];
    }

    movie.updatedAt = new Date().toISOString();
    for (const u of prevUrls) {
      deleteUploadIfUnreferenced(db, u);
    }

    logAdminAction(
      db,
      req.authUser!.id,
      'movie_screenshots_saved',
      'movie',
      movie.id,
      `${movie.screenshots?.length || 0} screenshots`,
      getClientIp(req),
    );
    saveStore();
    broadcastSync('catalog', { movieId: movie.id });
    res.json({ movie, movies: db.movies.filter((m) => isMoviePublished(m)), allMovies: db.movies });
  });

  // Admin: Delete Single Movie Screenshot
  router.delete('/admin/movies/:id/screenshots/:stillId', requirePermission('edit_movies'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const movie = db.movies.find((m) => m.id === req.params.id || m.slug === req.params.id);
    if (!movie) {
      res.status(404).json({ error: 'Movie not found.' });
      return;
    }
    const stillId = req.params.stillId;
    const removedUrls = [
      ...(movie.screenshots || []).filter((s) => s.id === stillId).map((s) => s.url),
      ...(movie.gallery || []).filter((g) => g.id === stillId).map((g) => g.url),
    ];
    movie.screenshots = (movie.screenshots || []).filter((s) => s.id !== stillId);
    movie.gallery = (movie.gallery || []).filter((g) => g.id !== stillId);
    movie.updatedAt = new Date().toISOString();

    for (const u of removedUrls) {
      deleteUploadIfUnreferenced(db, u);
    }
    logAdminAction(db, req.authUser!.id, 'movie_screenshot_deleted', 'movie', movie.id, stillId, getClientIp(req));
    saveStore();
    broadcastSync('catalog', { movieId: movie.id });
    res.json({ movie, allMovies: db.movies });
  });

  // Admin: Safely Remove Unreferenced Media File
  router.post('/admin/media/delete', requirePermission('edit_movies'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const url = cleanStr(req.body?.url, 255);
    const deleted = deleteUploadIfUnreferenced(db, url);
    if (deleted) {
      logAdminAction(db, req.authUser!.id, 'media_unlinked', 'media', url, null, getClientIp(req));
      saveStore();
    }
    res.json({ ok: true, deleted });
  });

  // Admin: Categories & Genres Management
  router.get('/admin/categories', (_req, res) => {
    const db = getStore();
    const categories = db.categories.map((c) => ({
      ...c,
      movieCount: db.movies.filter((m) => m.status !== 'deleted' && (m.categorySlug === c.slug || m.categoryName === c.name)).length,
    }));
    const genres = db.genres.map((g) => ({
      ...g,
      movieCount: db.movies.filter((m) => m.status !== 'deleted' && m.genres.includes(g.name)).length,
    }));
    res.json({ categories, genres });
  });

  router.post('/admin/categories', requirePermission('edit_movies'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const name = cleanStr(req.body?.name, 80);
    if (!name) {
      res.status(400).json({ error: 'Category name is required.' });
      return;
    }
    const slug = slugifyTitle(cleanStr(req.body?.slug || name, 64));
    const description = cleanStr(req.body?.description || '', 255);
    const existing = db.categories.find((c) => c.id === Number(req.body?.id) || c.slug === slug);
    if (existing) {
      existing.name = name;
      existing.description = description;
    } else {
      db.categories.push({
        id: db.nextIds.category++,
        slug,
        name,
        description,
        displayOrder: db.categories.length + 1,
      });
    }
    logAdminAction(db, req.authUser!.id, 'category_saved', 'category', slug, name, getClientIp(req));
    saveStore();
    broadcastSync('categories');
    res.json({ categories: db.categories });
  });

  router.delete('/admin/categories/:id', requirePermission('edit_movies'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const cid = Number(req.params.id);
    const cat = db.categories.find((c) => c.id === cid);
    db.categories = db.categories.filter((c) => c.id !== cid);
    if (cat) {
      // Reassign orphaned movies safely to fallback 'movies' category
      for (const m of db.movies) {
        if (m.categorySlug === cat.slug) {
          m.categorySlug = 'movies';
          m.categoryName = 'Movies';
        }
      }
    }
    logAdminAction(db, req.authUser!.id, 'category_deleted', 'category', String(cid), null, getClientIp(req));
    saveStore();
    broadcastSync('categories');
    res.json({ categories: db.categories });
  });

  router.post('/admin/genres', requirePermission('edit_movies'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const name = cleanStr(req.body?.name, 64);
    if (!name) {
      res.status(400).json({ error: 'Genre name is required.' });
      return;
    }
    const slug = slugifyTitle(name);
    if (!db.genres.some((g) => g.slug === slug)) {
      db.genres.push({ id: db.nextIds.genre++, slug, name });
      logAdminAction(db, req.authUser!.id, 'genre_created', 'genre', slug, name, getClientIp(req));
      saveStore();
      broadcastSync('categories');
    }
    res.json({ genres: db.genres });
  });

  router.delete('/admin/genres/:id', requirePermission('edit_movies'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const gid = Number(req.params.id);
    db.genres = db.genres.filter((g) => g.id !== gid);
    logAdminAction(db, req.authUser!.id, 'genre_deleted', 'genre', String(gid), null, getClientIp(req));
    saveStore();
    broadcastSync('categories');
    res.json({ genres: db.genres });
  });

  router.post('/admin/series', requirePermission('upload_movies'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const seriesItem = req.body?.series as CatalogSeries | undefined;
    if (!seriesItem || !seriesItem.title?.trim()) {
      res.status(400).json({ error: 'Valid series payload required.' });
      return;
    }
    const now = new Date().toISOString();
    const existingIdx = db.series.findIndex((s) => s.id === seriesItem.id);
    const normalized: CatalogSeries = {
      ...seriesItem,
      slug: seriesItem.slug || slugifyTitle(seriesItem.title),
      code: seriesItem.code || `#SR-${200 + db.series.length}`,
      downloadsEnabled: seriesItem.downloadsEnabled !== false,
      autoplayNext: seriesItem.autoplayNext !== false,
      isPublished: seriesItem.isPublished !== false,
      trailerUrl: seriesItem.trailerUrl ? sanitizeSafeUrl(seriesItem.trailerUrl, true, 500) : null,
      seasons: (seriesItem.seasons || []).map((sn) => ({
        ...sn,
        episodes: (sn.episodes || []).map((ep) => ({
          ...ep,
          videoSources: Array.isArray(ep.videoSources)
            ? normalizeIncomingVideoSources(ep.videoSources, now)
            : [],
        })),
      })),
      totalSeasonsLabel:
        seriesItem.totalSeasonsLabel ||
        `${seriesItem.seasons.length} Season${seriesItem.seasons.length === 1 ? '' : 's'}`,
      updatedAt: now,
      createdAt: existingIdx >= 0 ? db.series[existingIdx].createdAt || now : now,
    };

    if (existingIdx >= 0) {
      db.series[existingIdx] = normalized;
      logAdminAction(db, req.authUser!.id, 'series_updated', 'series', normalized.id, normalized.title, getClientIp(req));
    } else {
      db.series.unshift(normalized);
      logAdminAction(db, req.authUser!.id, 'series_created', 'series', normalized.id, normalized.title, getClientIp(req));
    }
    saveStore();
    broadcastSync('catalog', { seriesId: normalized.id });
    res.json({ series: db.series });
  });

  router.delete('/admin/series/:id', requirePermission('delete_movies'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const id = req.params.id;
    const seriesItem = db.series.find((s) => s.id === id || s.slug === id);
    if (!seriesItem) {
      res.status(404).json({ error: 'Series not found.' });
      return;
    }
    moveSeriesToTrash(db, seriesItem, { id: req.authUser!.id, email: req.authUser!.email });
    logAdminAction(db, req.authUser!.id, 'series_soft_deleted', 'series', seriesItem.id, seriesItem.title, getClientIp(req));
    saveStore();
    broadcastSync('catalog', { seriesId: seriesItem.id });
    res.json({ series: db.series.filter((s) => !s.deletedAt), trashItems: db.trashItems });
  });

  // Admin: Trash Management (Movies, Series, Episodes, Video Files, Image Assets)
  router.get('/admin/trash', requirePermission('manage_trash'), async (_req, res) => {
    const db = getStore();
    await runAutoTrashCleanup(db);
    res.json({ trashItems: db.trashItems, trashSettings: db.trashSettings });
  });

  router.post('/admin/trash/:id/restore', requirePermission('manage_trash'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const result = restoreTrashItem(db, req.params.id);
    if (result.ok === false) {
      res.status(404).json({ error: result.error });
      return;
    }
    logAdminAction(db, req.authUser!.id, 'trash_restored', 'trash', req.params.id, result.message, getClientIp(req));
    saveStore();
    broadcastSync('catalog');
    res.json({ ok: true, message: result.message, trashItems: db.trashItems });
  });

  router.delete('/admin/trash/:id', requirePermission('manage_trash'), async (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const result = await permanentlyDeleteTrashItem(db, req.params.id);
    if (result.ok === false) {
      res.status(404).json({ error: result.error });
      return;
    }
    logAdminAction(
      db,
      req.authUser!.id,
      'trash_permanently_deleted',
      'trash',
      req.params.id,
      `Deleted files: ${result.deletedFiles.length}; Preserved shared: ${result.preservedSharedFiles.length}`,
      getClientIp(req),
    );
    saveStore();
    broadcastSync('catalog');
    res.json({
      ok: true,
      deletedFiles: result.deletedFiles,
      preservedSharedFiles: result.preservedSharedFiles,
      trashItems: db.trashItems,
    });
  });

  router.post('/admin/trash/empty', requirePermission('manage_trash'), async (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const ids = Array.isArray(req.body?.ids) && req.body.ids.length > 0
      ? (req.body.ids as string[])
      : db.trashItems.map((t) => t.id);
    let deletedCount = 0;
    const deletedFiles: string[] = [];
    const preservedSharedFiles: string[] = [];
    for (const tid of ids) {
      const result = await permanentlyDeleteTrashItem(db, tid);
      if (result.ok) {
        deletedCount += 1;
        deletedFiles.push(...result.deletedFiles);
        preservedSharedFiles.push(...result.preservedSharedFiles);
      }
    }
    logAdminAction(db, req.authUser!.id, 'trash_bulk_purged', 'trash', 'bulk', `${deletedCount} items`, getClientIp(req));
    saveStore();
    broadcastSync('catalog');
    res.json({ ok: true, deletedCount, deletedFiles, preservedSharedFiles, trashItems: db.trashItems });
  });

  router.put('/admin/trash/settings', requirePermission('manage_trash'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    db.trashSettings = {
      ...db.trashSettings,
      autoCleanupEnabled:
        typeof req.body?.autoCleanupEnabled === 'boolean'
          ? req.body.autoCleanupEnabled
          : db.trashSettings.autoCleanupEnabled,
      retentionDays: Math.max(1, Math.min(365, Math.floor(Number(req.body?.retentionDays ?? db.trashSettings.retentionDays) || 30))),
    };
    logAdminAction(db, req.authUser!.id, 'trash_settings_updated', 'trash', 'settings', `${db.trashSettings.retentionDays}d`, getClientIp(req));
    saveStore();
    res.json({ trashSettings: db.trashSettings });
  });

  router.post('/admin/movies/:id/sources/:sourceId/trash', requirePermission('delete_movies'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const movie = db.movies.find((m) => m.id === req.params.id || m.slug === req.params.id);
    if (!movie) {
      res.status(404).json({ error: 'Movie not found.' });
      return;
    }
    const src = (movie.videoSources || []).find((s) => s.id === req.params.sourceId);
    if (!src) {
      res.status(404).json({ error: 'Video source not found.' });
      return;
    }
    movie.videoSources = (movie.videoSources || []).filter((s) => s.id !== src.id);
    const trashItem = moveVideoSourceToTrash(db, 'movie', movie.id, movie.title, src, {
      id: req.authUser!.id,
      email: req.authUser!.email,
    });
    logAdminAction(db, req.authUser!.id, 'video_source_trashed', 'movie', movie.id, src.id, getClientIp(req));
    saveStore();
    broadcastSync('catalog', { movieId: movie.id });
    res.json({ movie, trashItem, trashItems: db.trashItems });
  });

  router.post('/admin/series/:seriesId/episodes/:episodeCode/trash', requirePermission('delete_movies'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const series = db.series.find((s) => s.id === req.params.seriesId || s.slug === req.params.seriesId);
    if (!series) {
      res.status(404).json({ error: 'Series not found.' });
      return;
    }
    let trashed = null;
    for (const sn of series.seasons || []) {
      const ep = sn.episodes.find((e) => e.code === req.params.episodeCode);
      if (ep) {
        sn.episodes = sn.episodes.filter((e) => e.code !== ep.code);
        trashed = moveEpisodeToTrash(db, series, sn.seasonNumber, ep, {
          id: req.authUser!.id,
          email: req.authUser!.email,
        });
        break;
      }
    }
    if (!trashed) {
      res.status(404).json({ error: 'Episode not found.' });
      return;
    }
    logAdminAction(db, req.authUser!.id, 'episode_trashed', 'series', series.id, req.params.episodeCode, getClientIp(req));
    saveStore();
    broadcastSync('catalog', { seriesId: series.id });
    res.json({ series, trashItem: trashed, trashItems: db.trashItems });
  });

  router.post('/admin/movies/:id/images/trash', requirePermission('edit_movies'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const movie = db.movies.find((m) => m.id === req.params.id || m.slug === req.params.id);
    if (!movie) {
      res.status(404).json({ error: 'Movie not found.' });
      return;
    }
    const slot = cleanStr(req.body?.slot || '', 24) as 'poster' | 'backdrop' | 'thumbnail';
    const currentAsset = movie[slot];
    if (!currentAsset) {
      res.status(404).json({ error: `No ${slot} image attached to this movie.` });
      return;
    }
    const item = moveImageAssetToTrash(
      db,
      {
        movieId: movie.id,
        title: movie.title,
        slot,
        imageUrl: currentAsset.url,
        snapshot: { targetType: 'movie', targetId: movie.id, slot, asset: currentAsset },
      },
      { id: req.authUser!.id, email: req.authUser!.email },
    );
    movie[slot] = null;
    movie.updatedAt = new Date().toISOString();
    saveStore();
    broadcastSync('catalog', { movieId: movie.id });
    res.json({ movie, trashItem: item, trashItems: db.trashItems });
  });

  // Admin: Payment Methods Update
  router.put('/admin/payment-methods', requirePermission('manage_payments'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    if (Array.isArray(req.body?.methods)) {
      db.paymentMethods = req.body.methods;
      logAdminAction(db, req.authUser!.id, 'payment_methods_updated', 'payment_methods', 'all', null, getClientIp(req));
      saveStore();
      broadcastSync('site');
    }
    res.json({ paymentMethods: db.paymentMethods });
  });

  // Admin: Subscription Plans Save / Toggle / Delete
  router.post('/admin/plans', requirePermission('manage_plans'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const b = req.body || {};
    const name = cleanStr(b.name, 100);
    if (!name) {
      res.status(400).json({ error: 'Plan name required.' });
      return;
    }
    const slug = cleanStr(b.slug, 64) || name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const existing = db.plans.find((p) => p.id === Number(b.id) || p.slug === slug);
    const allowedResolutions: VideoResolution[] = Array.isArray(b.allowedResolutions)
      ? b.allowedResolutions.filter((r: unknown): r is VideoResolution =>
          VIDEO_RESOLUTIONS.includes(r as VideoResolution),
        )
      : [...VIDEO_RESOLUTIONS];

    const validIntervals: PlanBillingInterval[] = [
      'weekly',
      'monthly',
      'quarterly',
      'half_yearly',
      'yearly',
      'lifetime',
      'custom',
    ];
    const durationDays = Math.max(1, Number(b.durationDays || 30));
    const billingInterval: PlanBillingInterval = validIntervals.includes(b.billingInterval)
      ? b.billingInterval
      : durationDays <= 7
        ? 'weekly'
        : durationDays <= 31
          ? 'monthly'
          : durationDays <= 95
            ? 'quarterly'
            : durationDays <= 185
              ? 'half_yearly'
              : durationDays <= 370
                ? 'yearly'
                : durationDays >= 10000
                  ? 'lifetime'
                  : 'custom';

    const planObj = {
      id: existing ? existing.id : db.nextIds.plan++,
      slug,
      name,
      description: cleanStr(b.description || '', 255),
      price: Math.max(0.5, Math.round(Number(b.price || 9.99) * 100) / 100),
      discountPercent: Math.min(90, Math.max(0, Number(b.discountPercent || 0))),
      durationDays,
      billingInterval,
      qualityLimit: cleanStr(b.qualityLimit || '4K UHD', 32),
      allowedResolutions:
        allowedResolutions.length > 0
          ? allowedResolutions
          : (['240p', '360p', '480p', '720p'] as VideoResolution[]),
      allowDownloads: b.allowDownloads !== false,
      maxDevices: Math.max(1, Number(b.maxDevices || 2)),
      features: Array.isArray(b.features) ? b.features.map((f: unknown) => cleanStr(f, 80)).filter(Boolean) : [],
      promoBadge: b.promoBadge ? cleanStr(b.promoBadge, 48) : null,
      isFeatured: Boolean(b.isFeatured),
      isVisible: b.isVisible !== false,
      adFree: b.adFree !== false,
      prioritySupport: Boolean(b.prioritySupport),
      exclusiveContentAccess: b.exclusiveContentAccess !== false,
      isActive: b.isActive !== false,
    };

    if (existing) {
      Object.assign(existing, planObj);
    } else {
      db.plans.push(planObj);
    }
    logAdminAction(db, req.authUser!.id, 'subscription_plan_saved', 'plan', planObj.slug, planObj.name, getClientIp(req));
    notifyAdmins(db, {
      title: existing ? `Plan Updated: ${planObj.name}` : `Plan Created: ${planObj.name}`,
      message: `${req.authUser!.email} ${existing ? 'updated' : 'created'} subscription plan "${planObj.name}" ($${planObj.price.toFixed(2)}).`,
      category: 'subscription',
      severity: 'success',
      actionSection: 'plans',
      actorEmail: req.authUser!.email,
    });
    saveStore();
    broadcastSync('plans');
    res.json({ plans: db.plans });
  });

  router.delete('/admin/plans/:id', requirePermission('manage_plans'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const planId = Number(req.params.id);
    const plan = db.plans.find((p) => p.id === planId);
    if (!plan) {
      res.status(404).json({ error: 'Subscription plan not found.' });
      return;
    }
    const nowMs = Date.now();
    const activeSubs = db.subscriptions.filter(
      (s) => s.planId === planId && s.status === 'active' && Date.parse(s.expiresAt) > nowMs,
    );
    if (activeSubs.length > 0) {
      res.status(409).json({
        error: `Cannot delete "${plan.name}" while ${activeSubs.length} active subscription(s) reference it. Disable visibility or deactivate the plan instead.`,
      });
      return;
    }
    db.plans = db.plans.filter((p) => p.id !== planId);
    logAdminAction(db, req.authUser!.id, 'subscription_plan_deleted', 'plan', plan.slug, plan.name, getClientIp(req));
    saveStore();
    broadcastSync('plans');
    res.json({ plans: db.plans });
  });

  // Admin: Website Customization, Legal Pages, SEO, AdSense (Permission Checked per Domain)
  router.put('/admin/site-settings', (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const actor = req.authUser!;
    if (req.body?.website) {
      if (!userHasPermission(actor, 'manage_website_settings')) {
        res.status(403).json({ error: 'Permission denied: requires "manage_website_settings".' });
        return;
      }
      const w = req.body.website;
      const safePrimary = /^#[0-9a-fA-F]{6}$/.test(cleanStr(w.primaryColor, 7)) ? cleanStr(w.primaryColor, 7) : db.website.primaryColor;
      const safeSecondary = /^#[0-9a-fA-F]{6}$/.test(cleanStr(w.secondaryColor, 7)) ? cleanStr(w.secondaryColor, 7) : db.website.secondaryColor;
      const social = w.socialLinks || {};
      db.website = {
        ...db.website,
        siteName: cleanStr(w.siteName ?? db.website.siteName, 100) || 'CinaStar',
        tagline: cleanStr(w.tagline ?? db.website.tagline, 180),
        logoUrl: w.logoUrl === null ? null : sanitizeSafeUrl(w.logoUrl ?? db.website.logoUrl, true, 255),
        faviconUrl: w.faviconUrl === null ? null : sanitizeSafeUrl(w.faviconUrl ?? db.website.faviconUrl, true, 255),
        primaryColor: safePrimary,
        secondaryColor: safeSecondary,
        heroTitle: cleanStr(w.heroTitle ?? db.website.heroTitle, 180),
        heroSubtitle: cleanStr(w.heroSubtitle ?? db.website.heroSubtitle, 600),
        announcementEnabled: Boolean(w.announcementEnabled),
        announcementText: cleanStr(w.announcementText ?? db.website.announcementText ?? '', 280),
        contactEmail: cleanStr(w.contactEmail ?? db.website.contactEmail, 191),
        contactPhone: cleanStr(w.contactPhone ?? db.website.contactPhone, 48),
        contactAddress: cleanStr(w.contactAddress ?? db.website.contactAddress, 255),
        socialLinks: {
          youtube: sanitizeSafeUrl(social.youtube, false, 255) || '',
          instagram: sanitizeSafeUrl(social.instagram, false, 255) || '',
          x: sanitizeSafeUrl(social.x, false, 255) || '',
          telegram: sanitizeSafeUrl(social.telegram, false, 255) || '',
        },
        footerText: cleanStr(w.footerText ?? db.website.footerText, 255),
        aboutContent: cleanStr(w.aboutContent ?? db.website.aboutContent, 12000),
        privacyContent: cleanStr(w.privacyContent ?? db.website.privacyContent, 12000),
        termsContent: cleanStr(w.termsContent ?? db.website.termsContent, 12000),
        cookieContent: cleanStr(w.cookieContent ?? db.website.cookieContent, 12000),
        dmcaContent: cleanStr(w.dmcaContent ?? db.website.dmcaContent, 12000),
        maintenanceMode: Boolean(w.maintenanceMode),
        allowedEmbedDomains:
          w.allowedEmbedDomains !== undefined
            ? sanitizeAllowedEmbedDomains(w.allowedEmbedDomains)
            : db.website.allowedEmbedDomains || [...DEFAULT_ALLOWED_EMBED_DOMAINS],
      };
    }
    if (req.body?.seo) {
      if (!userHasPermission(actor, 'manage_seo')) {
        res.status(403).json({ error: 'Permission denied: requires "manage_seo".' });
        return;
      }
      const s = req.body.seo;
      db.seo = {
        ...db.seo,
        siteTitle: cleanStr(s.siteTitle ?? db.seo.siteTitle, 160),
        metaDescription: cleanStr(s.metaDescription ?? db.seo.metaDescription, 320),
        canonicalBaseUrl: sanitizeSafeUrl(s.canonicalBaseUrl ?? db.seo.canonicalBaseUrl, false, 255) || db.seo.canonicalBaseUrl,
        ogImageUrl: s.ogImageUrl === null ? null : sanitizeSafeUrl(s.ogImageUrl ?? db.seo.ogImageUrl, true, 255),
        defaultQualityTier: cleanStr(s.defaultQualityTier ?? db.seo.defaultQualityTier, 64),
        webpQuality: Math.max(50, Math.min(100, Number(s.webpQuality ?? db.seo.webpQuality) || 86)),
        robotsAllowIndexing: typeof s.robotsAllowIndexing === 'boolean' ? s.robotsAllowIndexing : db.seo.robotsAllowIndexing,
        keywords: s.keywords !== undefined ? cleanStr(s.keywords, 500) : db.seo.keywords,
        moviesTitle: s.moviesTitle !== undefined ? cleanStr(s.moviesTitle, 160) : db.seo.moviesTitle,
        moviesDescription: s.moviesDescription !== undefined ? cleanStr(s.moviesDescription, 320) : db.seo.moviesDescription,
        seriesTitle: s.seriesTitle !== undefined ? cleanStr(s.seriesTitle, 160) : db.seo.seriesTitle,
        seriesDescription: s.seriesDescription !== undefined ? cleanStr(s.seriesDescription, 320) : db.seo.seriesDescription,
        categoriesTitle: s.categoriesTitle !== undefined ? cleanStr(s.categoriesTitle, 160) : db.seo.categoriesTitle,
        categoriesDescription: s.categoriesDescription !== undefined ? cleanStr(s.categoriesDescription, 320) : db.seo.categoriesDescription,
        appTitle: s.appTitle !== undefined ? cleanStr(s.appTitle, 160) : db.seo.appTitle,
        appDescription: s.appDescription !== undefined ? cleanStr(s.appDescription, 320) : db.seo.appDescription,
        robotsCustomRules: s.robotsCustomRules !== undefined ? String(s.robotsCustomRules || '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').slice(0, 2000) : db.seo.robotsCustomRules,
        organizationName: s.organizationName !== undefined ? cleanStr(s.organizationName, 160) : db.seo.organizationName,
        organizationLogoUrl:
          s.organizationLogoUrl === null
            ? null
            : s.organizationLogoUrl !== undefined
              ? sanitizeSafeUrl(s.organizationLogoUrl, true, 400)
              : db.seo.organizationLogoUrl,
        googleVerificationMeta:
          s.googleVerificationMeta !== undefined
            ? cleanStr(s.googleVerificationMeta, 255).replace(/.*content=["']([^"']+)["'].*/i, '$1')
            : db.seo.googleVerificationMeta,
        googleVerificationFileName:
          s.googleVerificationFileName !== undefined
            ? cleanStr(s.googleVerificationFileName, 120).replace(/[^a-zA-Z0-9._-]/g, '')
            : db.seo.googleVerificationFileName,
        googleVerificationFileContent:
          s.googleVerificationFileContent !== undefined
            ? cleanStr(s.googleVerificationFileContent, 255)
            : db.seo.googleVerificationFileContent,
        bingVerificationMeta:
          s.bingVerificationMeta !== undefined
            ? cleanStr(s.bingVerificationMeta, 255).replace(/.*content=["']([^"']+)["'].*/i, '$1')
            : db.seo.bingVerificationMeta,
        bingIndexNowKey:
          s.bingIndexNowKey !== undefined
            ? cleanStr(s.bingIndexNowKey, 128).replace(/[^a-zA-Z0-9_-]/g, '')
            : db.seo.bingIndexNowKey,
      };
    }
    if (Array.isArray(req.body?.ads)) {
      if (!userHasPermission(actor, 'manage_ads')) {
        res.status(403).json({ error: 'Permission denied: requires "manage_ads".' });
        return;
      }
      db.ads = req.body.ads.map((ad: Record<string, unknown>) => ({
        slotKey: cleanStr(ad.slotKey, 64),
        slotName: cleanStr(ad.slotName, 120),
        adsensePublisherId: ad.adsensePublisherId ? cleanStr(ad.adsensePublisherId, 64) : null,
        adUnitId: ad.adUnitId ? cleanStr(ad.adUnitId, 64) : null,
        customMarkup: ad.customMarkup ? cleanStr(ad.customMarkup, 500) : null,
        isEnabled: Boolean(ad.isEnabled),
      }));
    }
    logAdminAction(db, actor.id, 'site_settings_updated', 'site', '1', null, getClientIp(req));
    notifyAdmins(db, {
      title: 'Website & SEO Settings Updated',
      message: `${actor.email} updated CinaStar site configuration or SEO verification settings.`,
      category: 'system',
      severity: 'info',
      actionSection: 'cms',
      actorEmail: actor.email,
    });
    saveStore();
    broadcastSync('site');
    res.json({
      siteConfig: {
        website: db.website,
        seo: db.seo,
        ads: db.ads,
        plans: db.plans.filter((p) => p.isActive),
      },
    });
  });

  // Admin: Support Tickets & Title Requests Review
  router.put('/admin/tickets/:id', requirePermission('manage_support_chat'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const tid = Number(req.params.id);
    const ticket = db.tickets.find((t) => t.id === tid);
    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found' });
      return;
    }
    if (req.body?.status && ['open', 'in_review', 'resolved', 'closed'].includes(req.body.status)) {
      ticket.status = req.body.status;
    }
    if (typeof req.body?.adminReply === 'string') {
      ticket.adminReply = cleanStr(req.body.adminReply, 2000) || null;
    }
    ticket.updatedAt = new Date().toISOString();
    if (ticket.userId) {
      notifyUser(db, {
        userId: ticket.userId,
        title: `Support Ticket Updated (#${ticket.id})`,
        message: `${ticket.subject} is now ${ticket.status.replace('_', ' ')}${ticket.adminReply ? ` — ${ticket.adminReply}` : '.'}`,
        category: 'support',
        severity: ticket.status === 'resolved' ? 'success' : 'info',
        actionUrl: '/user',
        broadcast: false,
      });
    }
    logAdminAction(db, req.authUser!.id, 'ticket_updated', 'ticket', String(tid), ticket.status, getClientIp(req));
    saveStore();
    broadcastSync('notifications', { scope: 'user', userId: ticket.userId });
    res.json({ ticket });
  });

  // Admin: AI Chatbot & Live Support Chat Operations Center
  router.get('/admin/support/overview', (req: AuthenticatedRequest, res) => {
    const actor = req.authUser!;
    if (!userHasPermission(actor, 'manage_support_chat') && !userHasPermission(actor, 'manage_chatbot')) {
      res.status(403).json({ error: 'Permission denied for support console.' });
      return;
    }
    const db = getStore();
    res.json({
      chatbotSettings: {
        ...db.chatbotSettings,
        geminiConfigured: isGeminiKeyConfigured(),
        modelName: 'gemini-4-hydrogen',
      },
      chatbotLogs: db.chatbotLogs.slice(0, 100),
      liveChats: db.liveChats.slice(0, 150),
      cannedReplies: db.cannedReplies,
      onlineAgents: getOnlineAgentsList(),
      tickets: db.tickets,
    });
  });

  router.put('/admin/chatbot/settings', requirePermission('manage_chatbot'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const b = req.body || {};
    db.chatbotSettings = {
      ...db.chatbotSettings,
      enabled: typeof b.enabled === 'boolean' ? b.enabled : db.chatbotSettings.enabled,
      assistantName: cleanStr(b.assistantName ?? db.chatbotSettings.assistantName, 80) || 'CinaStar Concierge',
      welcomeMessage: cleanStr(b.welcomeMessage ?? db.chatbotSettings.welcomeMessage, 500),
      systemInstructions: cleanStr(b.systemInstructions ?? db.chatbotSettings.systemInstructions, 4000),
      escalationThresholdTurns: Math.max(1, Math.min(20, Number(b.escalationThresholdTurns ?? db.chatbotSettings.escalationThresholdTurns) || 4)),
      includeCatalogSuggestions:
        typeof b.includeCatalogSuggestions === 'boolean'
          ? b.includeCatalogSuggestions
          : db.chatbotSettings.includeCatalogSuggestions,
      geminiConfigured: isGeminiKeyConfigured(),
      modelName: 'gemini-4-hydrogen',
      faqs: Array.isArray(b.faqs)
        ? b.faqs.map((f: Record<string, unknown>, idx: number) => ({
            id: cleanStr(f.id || `faq-${idx + 1}`, 64),
            question: cleanStr(f.question || '', 300),
            answer: cleanStr(f.answer || '', 1500),
            keywords: Array.isArray(f.keywords) ? f.keywords.map((k) => cleanStr(k, 40)).filter(Boolean) : [],
            enabled: f.enabled !== false,
          }))
        : db.chatbotSettings.faqs,
      updatedAt: new Date().toISOString(),
    };
    logAdminAction(db, req.authUser!.id, 'chatbot_settings_updated', 'chatbot', 'global', null, getClientIp(req));
    saveStore();
    res.json({ chatbotSettings: db.chatbotSettings });
  });

  router.post('/admin/live-chat/presence', requirePermission('manage_support_chat'), (req: AuthenticatedRequest, res) => {
    const online = Boolean(req.body?.online);
    setAgentOnlineStatus(req.authUser!, online);
    res.json({ ok: true, onlineAgents: getOnlineAgentsList() });
  });

  router.put('/admin/live-chat/canned-replies', requirePermission('manage_support_chat'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    if (Array.isArray(req.body?.cannedReplies)) {
      db.cannedReplies = req.body.cannedReplies.map((r: Record<string, unknown>, idx: number) => ({
        id: cleanStr(r.id || `canned-${idx + 1}`, 64),
        title: cleanStr(r.title || 'Reply', 80),
        shortcut: cleanStr(r.shortcut || '/reply', 32),
        body: cleanStr(r.body || '', 1000),
      }));
      saveStore();
    }
    res.json({ cannedReplies: db.cannedReplies });
  });

  router.put('/admin/live-chat/:id/assign', requirePermission('manage_support_chat'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const convo = db.liveChats.find((c) => c.id === req.params.id);
    if (!convo) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const now = new Date().toISOString();
    if (req.body?.assignedAgentId !== undefined) {
      const aid = req.body.assignedAgentId ? Number(req.body.assignedAgentId) : null;
      const agentUser = aid ? db.users.find((u) => u.id === aid) : null;
      convo.assignedAgentId = agentUser?.id ?? null;
      convo.assignedAgentName = agentUser?.fullName ?? null;
      if (agentUser && convo.status === 'waiting') convo.status = 'active';
      appendLiveChatMessage(
        db,
        convo,
        { senderType: 'system', userId: req.authUser!.id, name: 'System' },
        agentUser ? `Conversation assigned to ${agentUser.fullName}.` : 'Conversation returned to unassigned queue.',
      );
    }
    if (req.body?.status && ['waiting', 'active', 'closed'].includes(req.body.status)) {
      convo.status = req.body.status;
      appendLiveChatMessage(
        db,
        convo,
        { senderType: 'system', userId: req.authUser!.id, name: 'System' },
        convo.status === 'closed'
          ? `Conversation closed by ${req.authUser!.fullName}.`
          : `Conversation status changed to ${convo.status}.`,
      );
    }
    convo.updatedAt = now;
    saveStore();
    broadcastConversationUpdate(convo);
    res.json({ conversation: convo });
  });

  // Admin: Maintenance Mode Control & Activity Logs
  router.get('/admin/maintenance', requirePermission('manage_maintenance'), (_req, res) => {
    const db = getStore();
    res.json({ maintenance: db.maintenance, logs: db.maintenanceLogs.slice(0, 50) });
  });

  router.put('/admin/maintenance', requirePermission('manage_maintenance'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const b = req.body || {};
    const now = new Date().toISOString();
    const enabled = typeof b.enabled === 'boolean' ? b.enabled : db.maintenance.enabled;
    const title = cleanStr(b.title ?? db.maintenance.title, 180) || 'Scheduled Maintenance';
    const message = cleanStr(b.message ?? db.maintenance.message, 1000);
    const estimatedEndAt = b.estimatedEndAt === null ? null : b.estimatedEndAt ? cleanStr(b.estimatedEndAt, 64) : db.maintenance.estimatedEndAt;
    const retryAfterSeconds = Math.max(60, Math.min(86400, Number(b.retryAfterSeconds ?? db.maintenance.retryAfterSeconds) || 600));
    const contactEmail = cleanStr(b.contactEmail ?? db.maintenance.contactEmail, 191);
    const allowStaffBypass = typeof b.allowStaffBypass === 'boolean' ? b.allowStaffBypass : db.maintenance.allowStaffBypass;

    db.maintenance = {
      enabled,
      title,
      message,
      estimatedEndAt,
      retryAfterSeconds,
      contactEmail,
      allowStaffBypass,
      updatedByEmail: req.authUser!.email,
      updatedAt: now,
    };
    db.website.maintenanceMode = enabled;

    db.maintenanceLogs.unshift({
      id: db.nextIds.maintenanceLog++,
      enabled,
      title,
      message,
      estimatedEndAt,
      actorEmail: req.authUser!.email,
      ipAddress: getClientIp(req),
      createdAt: now,
    });
    if (db.maintenanceLogs.length > 100) db.maintenanceLogs.length = 100;

    logAdminAction(db, req.authUser!.id, enabled ? 'maintenance_enabled' : 'maintenance_disabled', 'system', 'maintenance', title, getClientIp(req));
    saveStore();
    broadcastSync('site');
    res.json({ maintenance: db.maintenance, logs: db.maintenanceLogs.slice(0, 50) });
  });

  // Admin: App Updates, Migrations & Backup/Rollback Center
  router.get('/admin/updates', requireRoles(['super_admin', 'admin']), (_req, res) => {
    const db = getStore();
    res.json({ appUpdates: db.appUpdates });
  });

  router.post('/admin/updates/check', requireRoles(['super_admin', 'admin']), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const migrationsDir = path.resolve(process.cwd(), 'database', 'migrations');
    const diskMigrations = fs.existsSync(migrationsDir)
      ? fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()
      : [];
    const pending = diskMigrations.filter((f) => !db.appUpdates.migrationsApplied.includes(f));
    db.appUpdates.pendingMigrations = pending;
    db.appUpdates.lastUpdateCheckAt = new Date().toISOString();
    logAdminAction(db, req.authUser!.id, 'update_manifest_checked', 'system', db.appUpdates.currentVersion, `${pending.length} pending migrations`, getClientIp(req));
    saveStore();
    res.json({ appUpdates: db.appUpdates, diskMigrations });
  });

  router.post('/admin/updates/record-backup', requireRoles(['super_admin', 'admin']), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const now = new Date().toISOString();
    db.appUpdates.lastBackupAt = now;
    logAdminAction(db, req.authUser!.id, 'system_backup_exported', 'system', 'backup', now, getClientIp(req));
    saveStore();
    res.json({ ok: true, appUpdates: db.appUpdates, backupManifest: buildStorageBackupManifest(db) });
  });

  // Super Admin Centralized Control Center Summary
  router.get('/admin/super-admin/overview', requireRoles(['super_admin']), (_req, res) => {
    const db = getStore();
    const nowMs = Date.now();
    res.json({
      version: db.appUpdates.currentVersion,
      environment: db.storageSettings.appEnvironment,
      hostingProfile: db.storageSettings.hostingProfile === 'auto' ? detectHostingProfile() : db.storageSettings.hostingProfile,
      maintenance: db.maintenance,
      paymentControls: db.paymentControls,
      currencies: db.currencies,
      exchangeRates: db.exchangeRates,
      trashCount: db.trashItems.length,
      activeSessionsCount: db.sessions.filter((s) => !s.revokedAt && new Date(s.expiresAt).getTime() > nowMs).length,
      rememberMeTokensCount: db.refreshTokens.filter((r) => !r.revokedAt && new Date(r.expiresAt).getTime() > nowMs).length,
      mfaEnabledAdminsCount: db.userMfa.filter((m) => m.enabled).length,
      onlineAgentsCount: getOnlineAgentsList().length,
      openChatsCount: db.liveChats.filter((c) => c.status !== 'closed').length,
      geminiConfigured: isGeminiKeyConfigured(),
      binanceConfigured: isBinanceConfigured(),
      smtpConfigured: Boolean(process.env.SMTP_HOST?.trim()),
      deploymentValidation: validateHostingDeployment(db),
    });
  });

  // ================= ADMIN AUTOMATIC CSV MOVIE IMPORTER =================
  router.post('/admin/csv/preview', requirePermission('upload_movies'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const csvText = typeof req.body?.csvText === 'string' ? req.body.csvText : '';
    if (!csvText.trim()) {
      res.status(400).json({ error: 'CSV content is empty.' });
      return;
    }
    if (csvText.length > 10 * 1024 * 1024) {
      res.status(400).json({ error: 'CSV payload exceeds 10 MB safety limit.' });
      return;
    }
    const mapping =
      req.body?.mapping && typeof req.body.mapping === 'object'
        ? (req.body.mapping as Record<string, CsvCanonicalField>)
        : undefined;
    const preview = buildCsvPreview(db, csvText, mapping);
    if (preview.headers.length === 0) {
      res.status(400).json({ error: 'No CSV header columns detected.' });
      return;
    }
    res.json({ preview });
  });

  router.get('/admin/csv/sample', requirePermission('upload_movies'), (_req: AuthenticatedRequest, res) => {
    const db = getStore();
    const csvText = readSampleActionBatchCsv();
    if (!csvText) {
      res.status(404).json({ error: 'Attached sample CSV batch file not found.' });
      return;
    }
    const preview = buildCsvPreview(db, csvText);
    res.json({
      fileName: 'cinamax_movieboxwatch_action_batch_01.csv',
      csvText,
      preview,
    });
  });

  router.post('/admin/csv/import', requirePermission('upload_movies'), (req: AuthenticatedRequest, res) => {
    if (isRateLimited(`csv-import:${req.authUser!.id}`, 30, 10 * 60 * 1000)) {
      res.status(429).json({ error: 'CSV import rate limit reached. Wait a few minutes.' });
      return;
    }
    const db = getStore();
    const csvText = typeof req.body?.csvText === 'string' ? req.body.csvText : '';
    if (!csvText.trim()) {
      res.status(400).json({ error: 'CSV content is required for import.' });
      return;
    }
    const duplicateModeRaw = cleanStr(req.body?.duplicateMode || 'update_unmodified', 32);
    const duplicateMode =
      duplicateModeRaw === 'skip' || duplicateModeRaw === 'overwrite_all'
        ? duplicateModeRaw
        : 'update_unmodified';
    const targetStatus = req.body?.targetStatus === 'draft' ? 'draft' : 'published';
    const fileName = cleanStr(req.body?.fileName || 'movies-import.csv', 160);
    const selectedRowIndices = Array.isArray(req.body?.selectedRowIndices)
      ? req.body.selectedRowIndices.map((n: unknown) => Number(n)).filter((n: number) => Number.isFinite(n))
      : undefined;
    const mapping =
      req.body?.mapping && typeof req.body.mapping === 'object'
        ? (req.body.mapping as Record<string, CsvCanonicalField>)
        : undefined;

    const result = executeCsvImport(db, {
      csvText,
      fileName,
      mapping,
      selectedRowIndices,
      duplicateMode,
      targetStatus,
      actorEmail: req.authUser!.email,
    });

    logAdminAction(
      db,
      req.authUser!.id,
      'csv_movies_imported',
      'csv_import',
      result.batch.id,
      `${result.batch.importedCount} created, ${result.batch.updatedCount} updated, ${result.batch.failedCount} failed (${fileName})`,
      getClientIp(req),
    );
    notifyAdmins(db, {
      title: result.batch.failedCount > 0 ? 'CSV Import Finished with Warnings' : 'CSV Movie Import Completed',
      message: `${fileName}: ${result.batch.importedCount} created, ${result.batch.updatedCount} updated, ${result.batch.failedCount} failed.`,
      category: 'csv',
      severity: result.batch.failedCount > 0 ? 'warning' : 'success',
      actionSection: 'movies-csv',
      actionTargetId: result.batch.id,
      actorEmail: req.authUser!.email,
      eventKey: `csv_batch:${result.batch.id}`,
      broadcast: false,
    });
    saveStore();
    broadcastSync('catalog');
    broadcastSync('categories');
    broadcastSync('notifications', { scope: 'admin' });

    res.status(201).json({
      batch: result.batch,
      importedMovies: result.importedMovies,
      allMovies: db.movies,
      categories: db.categories,
      genres: db.genres,
    });
  });

  router.get('/admin/csv/history', requirePermission('upload_movies'), (_req: AuthenticatedRequest, res) => {
    const db = getStore();
    res.json({ batches: db.csvImportBatches });
  });

  router.get('/admin/csv/history/:batchId/errors.csv', requirePermission('upload_movies'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const batch = db.csvImportBatches.find((b) => b.id === req.params.batchId);
    if (!batch) {
      res.status(404).json({ error: 'CSV import batch not found.' });
      return;
    }
    const csv = buildFailedRowsCsvReport(batch);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="cinastar-csv-errors-${batch.id}.csv"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(csv);
  });

  // ================= ADMIN ANDROID APP & APK RELEASE MANAGER =================
  router.get('/admin/app/releases', (req, res) => {
    const db = getStore();
    const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
    const host = req.get('x-forwarded-host') || req.get('host');
    const origin = host ? `${proto}://${host}` : undefined;
    res.json({
      releases: db.apkReleases.map(({ storageKey: _sk, ...rest }) => rest),
      config: db.appDownloadConfig,
      appInfo: buildPublicAppDownloadInfo(db, origin),
    });
  });

  router.put('/admin/app/config', requirePermission('manage_website_settings'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const b = req.body || {};
    const officialUrlRaw = cleanStr(b.officialDownloadUrl || '', 500);
    let safeOfficial = '';
    if (officialUrlRaw) {
      safeOfficial = sanitizeSafeUrl(officialUrlRaw, false, 500) || '';
      if (!safeOfficial) {
        res.status(400).json({ error: 'Official Download URL must be a valid http:// or https:// address.' });
        return;
      }
    }
    db.appDownloadConfig = {
      appName: cleanStr(b.appName || db.appDownloadConfig.appName || 'CinaStar', 80),
      packageId: cleanStr(b.packageId || db.appDownloadConfig.packageId || 'studio.cinastar.app', 120),
      minAndroidVersion: cleanStr(b.minAndroidVersion || db.appDownloadConfig.minAndroidVersion || 'Android 8.0+', 48),
      officialDownloadUrl: safeOfficial,
      updatedAt: new Date().toISOString(),
    };
    logAdminAction(db, req.authUser!.id, 'android_app_config_updated', 'android_app', 'config', db.appDownloadConfig.packageId, getClientIp(req));
    saveStore();
    broadcastSync('site');
    const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
    const host = req.get('x-forwarded-host') || req.get('host');
    res.json({
      config: db.appDownloadConfig,
      appInfo: buildPublicAppDownloadInfo(db, host ? `${proto}://${host}` : undefined),
    });
  });

  router.post(
    '/admin/app/releases',
    requirePermission('manage_website_settings'),
    (req, res, next) => {
      apkUploadMiddleware.single('apk')(req, res, (err: unknown) => {
        if (err) {
          res.status(400).json({
            error:
              err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
                ? `APK exceeds ${MAX_APK_UPLOAD_MB} MB upload cap.`
                : 'APK upload rejected.',
          });
          return;
        }
        next();
      });
    },
    (req: AuthenticatedRequest, res) => {
      if (!req.file) {
        res.status(400).json({ error: 'No .apk file received.' });
        return;
      }
      if (!isValidApkBinary(req.file.buffer, req.file.originalname)) {
        res.status(400).json({
          error: 'Invalid APK package. Upload a signed Android .apk archive (ZIP/PK binary signature required).',
        });
        return;
      }
      const db = getStore();
      fs.mkdirSync(APK_STORAGE_DIR, { recursive: true });
      const versionName = cleanStr(req.body?.versionName || '1.0.0', 32);
      const versionCode = Number(req.body?.versionCode || (db.apkReleases.length + 1));
      const release = saveUploadedApkRelease(db, {
        buffer: req.file.buffer,
        originalFileName: req.file.originalname,
        versionName,
        versionCode,
        minAndroidVersion: req.body?.minAndroidVersion,
        releaseNotes: req.body?.releaseNotes,
        activate: req.body?.activate !== 'false' && req.body?.activate !== false,
        uploadedByEmail: req.authUser!.email,
      });

      logAdminAction(
        db,
        req.authUser!.id,
        'android_apk_uploaded',
        'android_app',
        release.id,
        `${release.fileName} (${release.fileSizeLabel})`,
        getClientIp(req),
      );
      notifyAdmins(db, {
        title: `Android APK Uploaded (${release.versionName})`,
        message: `${release.fileName} (${release.fileSizeLabel}) uploaded by ${req.authUser!.email}.`,
        category: 'apk',
        severity: 'success',
        actionSection: 'android-app',
        actionTargetId: release.id,
        actorEmail: req.authUser!.email,
        eventKey: `apk_uploaded:${release.id}`,
        broadcast: false,
      });
      saveStore();
      broadcastSync('site');
      broadcastSync('notifications', { scope: 'admin' });

      const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
      const host = req.get('x-forwarded-host') || req.get('host');
      res.status(201).json({
        release: (({ storageKey: _sk, ...rest }) => rest)(release),
        releases: db.apkReleases.map(({ storageKey: _sk, ...rest }) => rest),
        appInfo: buildPublicAppDownloadInfo(db, host ? `${proto}://${host}` : undefined),
      });
    },
  );

  router.post(
    '/admin/app/releases/:id/activate',
    requirePermission('manage_website_settings'),
    (req: AuthenticatedRequest, res) => {
      const db = getStore();
      const target = db.apkReleases.find((r) => r.id === req.params.id);
      if (!target || !getApkDiskPath(target)) {
        res.status(404).json({ error: 'APK release binary not found.' });
        return;
      }
      db.apkReleases.forEach((r) => {
        r.isActive = r.id === target.id;
      });
      logAdminAction(db, req.authUser!.id, 'android_apk_activated', 'android_app', target.id, target.fileName, getClientIp(req));
      saveStore();
      broadcastSync('site');
      res.json({ releases: db.apkReleases.map(({ storageKey: _sk, ...rest }) => rest) });
    },
  );

  router.delete(
    '/admin/app/releases/:id',
    requirePermission('manage_website_settings'),
    (req: AuthenticatedRequest, res) => {
      const db = getStore();
      const ok = removeApkReleaseFile(db, req.params.id);
      if (!ok) {
        res.status(404).json({ error: 'APK release not found.' });
        return;
      }
      logAdminAction(db, req.authUser!.id, 'android_apk_deleted', 'android_app', req.params.id, null, getClientIp(req));
      saveStore();
      broadcastSync('site');
      res.json({ releases: db.apkReleases.map(({ storageKey: _sk, ...rest }) => rest) });
    },
  );

  // ================= ADMIN PROMOTIONS, OFFERS, COUPONS, SUBSCRIPTIONS & PAYMENT TRANSACTIONS =================
  router.get('/admin/promotions/overview', requirePermission('manage_plans'), (_req, res) => {
    const db = getStore();
    const nowMs = Date.now();
    const userById = new Map(db.users.map((u) => [u.id, u]));
    const offers = (db.promotionalOffers || []).map((o) => serializeOfferWithStatus(o, nowMs));
    const subscriptions = db.subscriptions.map((s) => {
      const owner = userById.get(s.userId);
      return {
        ...s,
        userEmail: owner?.email || 'unknown',
        userName: owner?.fullName || 'Unknown User',
      };
    });
    res.json({
      plans: db.plans,
      offers,
      coupons: db.promoCoupons || [],
      subscriptions,
      subscriptionHistory: db.subscriptionHistory || [],
      offerRedemptions: db.offerRedemptions || [],
      paymentTransactions: db.paymentTransactions || [],
      serverNow: new Date(nowMs).toISOString(),
    });
  });

  router.post('/admin/offers', requirePermission('manage_plans'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const b = req.body || {};
    const title = cleanStr(b.title, 160);
    if (!title) {
      res.status(400).json({ error: 'Offer title is required.' });
      return;
    }
    const startsMs = Date.parse(String(b.startsAt || ''));
    const expiresMs = Date.parse(String(b.expiresAt || ''));
    if (!Number.isFinite(startsMs) || !Number.isFinite(expiresMs) || expiresMs <= startsMs) {
      res.status(400).json({ error: 'Valid offer start and expiry date/time (expiry after start) are required.' });
      return;
    }

    const validOfferTypes: PromotionalOfferType[] = [
      'percentage',
      'fixed',
      'intro_price',
      'limited_time',
      'seasonal',
      'launch',
      'custom',
    ];
    const offerType: PromotionalOfferType = validOfferTypes.includes(b.offerType) ? b.offerType : 'limited_time';
    const discountType: 'percentage' | 'fixed' | 'final_price' =
      b.discountType === 'fixed' || b.discountType === 'final_price' ? b.discountType : 'percentage';
    const discountValue = Math.max(0, Number(b.discountValue || 0));
    if (discountType === 'percentage' && discountValue > 95) {
      res.status(400).json({ error: 'Percentage discount cannot exceed 95%.' });
      return;
    }

    const validPlacements: OfferDisplayPlacement[] = ['homepage', 'pricing', 'dashboard', 'android', 'banner'];
    const displayPlacements: OfferDisplayPlacement[] = Array.isArray(b.displayPlacements)
      ? b.displayPlacements.filter((p: unknown): p is OfferDisplayPlacement =>
          validPlacements.includes(p as OfferDisplayPlacement),
        )
      : ['homepage', 'pricing', 'dashboard', 'android'];

    const manualStatus: OfferManualStatus = ['active', 'paused', 'scheduled', 'archived'].includes(b.manualStatus)
      ? b.manualStatus
      : startsMs > Date.now()
        ? 'scheduled'
        : 'active';

    const bannerUrl = b.bannerUrl ? sanitizeSafeUrl(b.bannerUrl, true, 500) : null;
    const applicablePlanIds = Array.isArray(b.applicablePlanIds)
      ? b.applicablePlanIds.map((id: unknown) => Number(id)).filter((id: number) => Number.isFinite(id) && id > 0)
      : [];

    const existing = b.id ? db.promotionalOffers.find((o) => o.id === String(b.id)) : null;
    const nowIso = new Date().toISOString();
    const id = existing ? existing.id : `off_${crypto.randomBytes(6).toString('hex')}`;
    const slug = slugifyTitle(cleanStr(b.slug || title, 96));

    const record: PromotionalOffer = {
      id,
      slug,
      title,
      description: cleanStr(b.description || '', 500),
      offerType,
      bannerUrl,
      applicablePlanIds,
      originalPriceUsd: b.originalPriceUsd ? Math.max(0.5, Number(b.originalPriceUsd)) : null,
      discountType,
      discountValue,
      startsAt: new Date(startsMs).toISOString(),
      expiresAt: new Date(expiresMs).toISOString(),
      showCountdown: b.showCountdown !== false,
      manualStatus,
      isFeatured: Boolean(b.isFeatured),
      displayPlacements,
      createdByEmail: existing?.createdByEmail || req.authUser!.email,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    if (existing) {
      Object.assign(existing, record);
    } else {
      db.promotionalOffers.unshift(record);
    }

    logAdminAction(db, req.authUser!.id, existing ? 'offer_updated' : 'offer_created', 'offer', record.id, record.title, getClientIp(req));
    notifyAdmins(db, {
      title: existing ? `Offer Updated: ${record.title}` : `New Offer Launched: ${record.title}`,
      message: `${req.authUser!.email} saved promotional offer "${record.title}" (${record.manualStatus}).`,
      category: 'subscription',
      severity: 'info',
      actionSection: 'offers-all',
      actorEmail: req.authUser!.email,
    });
    saveStore();
    broadcastSync('plans');
    res.json({
      offer: serializeOfferWithStatus(record),
      offers: db.promotionalOffers.map((o) => serializeOfferWithStatus(o)),
    });
  });

  router.post('/admin/offers/:id/status', requirePermission('manage_plans'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const offer = db.promotionalOffers.find((o) => o.id === req.params.id);
    if (!offer) {
      res.status(404).json({ error: 'Promotional offer not found.' });
      return;
    }
    const status = cleanStr(req.body?.manualStatus || '', 24) as OfferManualStatus;
    if (!['active', 'paused', 'scheduled', 'archived'].includes(status)) {
      res.status(400).json({ error: 'Invalid offer status.' });
      return;
    }
    offer.manualStatus = status;
    offer.updatedAt = new Date().toISOString();
    logAdminAction(db, req.authUser!.id, `offer_status_${status}`, 'offer', offer.id, offer.title, getClientIp(req));
    notifyAdmins(db, {
      title: `Offer Status Updated: ${offer.title}`,
      message: `Promotional offer "${offer.title}" changed to "${status}" by ${req.authUser!.email}.`,
      category: 'subscription',
      severity: status === 'archived' ? 'warning' : 'info',
      actionSection: 'offers-all',
      actorEmail: req.authUser!.email,
    });
    saveStore();
    broadcastSync('plans');
    res.json({ offer: serializeOfferWithStatus(offer) });
  });

  router.post('/admin/offers/:id/duplicate', requirePermission('manage_plans'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const source = db.promotionalOffers.find((o) => o.id === req.params.id);
    if (!source) {
      res.status(404).json({ error: 'Promotional offer not found.' });
      return;
    }
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const copy: PromotionalOffer = {
      ...source,
      id: `off_${crypto.randomBytes(6).toString('hex')}`,
      slug: `${source.slug}-${crypto.randomBytes(2).toString('hex')}`,
      title: `${source.title} (Copy)`,
      manualStatus: 'paused',
      startsAt: nowIso,
      expiresAt: new Date(nowMs + 7 * 86400 * 1000).toISOString(),
      createdByEmail: req.authUser!.email,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.promotionalOffers.unshift(copy);
    logAdminAction(db, req.authUser!.id, 'offer_duplicated', 'offer', copy.id, copy.title, getClientIp(req));
    saveStore();
    broadcastSync('plans');
    res.status(201).json({ offer: serializeOfferWithStatus(copy) });
  });

  router.post('/admin/offers/archive-expired', requirePermission('manage_plans'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const nowMs = Date.now();
    let count = 0;
    for (const offer of db.promotionalOffers) {
      if (computeOfferStatus(offer, nowMs) === 'expired' && offer.manualStatus !== 'archived') {
        offer.manualStatus = 'archived';
        offer.updatedAt = new Date(nowMs).toISOString();
        count += 1;
      }
    }
    logAdminAction(db, req.authUser!.id, 'offers_archived_expired', 'offer', 'batch', `Archived ${count} expired offers`, getClientIp(req));
    saveStore();
    broadcastSync('plans');
    res.json({ archivedCount: count, offers: db.promotionalOffers.map((o) => serializeOfferWithStatus(o, nowMs)) });
  });

  router.delete('/admin/offers/:id', requirePermission('manage_plans'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const offer = db.promotionalOffers.find((o) => o.id === req.params.id);
    if (!offer) {
      res.status(404).json({ error: 'Promotional offer not found.' });
      return;
    }
    db.promotionalOffers = db.promotionalOffers.filter((o) => o.id !== req.params.id);
    logAdminAction(db, req.authUser!.id, 'offer_deleted', 'offer', offer.id, offer.title, getClientIp(req));
    saveStore();
    broadcastSync('plans');
    res.json({ ok: true });
  });

  // Admin: Promotional Coupons Manager
  router.post('/admin/coupons', requirePermission('manage_plans'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const b = req.body || {};
    const code = cleanStr(b.code || '', 48).toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (code.length < 3) {
      res.status(400).json({ error: 'Coupon code must be at least 3 alphanumeric characters.' });
      return;
    }
    const existing = b.id
      ? db.promoCoupons.find((c) => c.id === String(b.id))
      : db.promoCoupons.find((c) => c.code.toUpperCase() === code);
    const conflict = db.promoCoupons.find((c) => c.code.toUpperCase() === code && (!existing || c.id !== existing.id));
    if (conflict) {
      res.status(409).json({ error: `Coupon code "${code}" already exists.` });
      return;
    }
    const discountType: 'percentage' | 'fixed' = b.discountType === 'fixed' ? 'fixed' : 'percentage';
    const discountValue = Math.max(0.1, Number(b.discountValue || 10));
    if (discountType === 'percentage' && discountValue > 95) {
      res.status(400).json({ error: 'Percentage coupon cannot exceed 95%.' });
      return;
    }
    const nowIso = new Date().toISOString();
    const coupon = {
      id: existing ? existing.id : `cpn_${crypto.randomBytes(5).toString('hex')}`,
      code,
      description: cleanStr(b.description || '', 255),
      discountType,
      discountValue,
      applicablePlanIds: Array.isArray(b.applicablePlanIds)
        ? b.applicablePlanIds.map((id: unknown) => Number(id)).filter((id: number) => Number.isFinite(id) && id > 0)
        : [],
      minPurchaseUsd: Math.max(0, Number(b.minPurchaseUsd || 0)),
      maxUsesTotal: b.maxUsesTotal ? Math.max(1, Number(b.maxUsesTotal)) : null,
      maxUsesPerUser: b.maxUsesPerUser ? Math.max(1, Number(b.maxUsesPerUser)) : null,
      usedCount: existing ? existing.usedCount : 0,
      expiresAt: b.expiresAt && Number.isFinite(Date.parse(String(b.expiresAt))) ? new Date(String(b.expiresAt)).toISOString() : null,
      isActive: b.isActive !== false,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
    };
    if (existing) {
      Object.assign(existing, coupon);
    } else {
      db.promoCoupons.unshift(coupon);
    }
    logAdminAction(db, req.authUser!.id, existing ? 'coupon_updated' : 'coupon_created', 'coupon', coupon.id, coupon.code, getClientIp(req));
    saveStore();
    broadcastSync('plans');
    res.json({ coupon, coupons: db.promoCoupons });
  });

  router.delete('/admin/coupons/:id', requirePermission('manage_plans'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const coupon = db.promoCoupons.find((c) => c.id === req.params.id);
    if (!coupon) {
      res.status(404).json({ error: 'Coupon not found.' });
      return;
    }
    db.promoCoupons = db.promoCoupons.filter((c) => c.id !== req.params.id);
    logAdminAction(db, req.authUser!.id, 'coupon_deleted', 'coupon', coupon.id, coupon.code, getClientIp(req));
    saveStore();
    broadcastSync('plans');
    res.json({ ok: true });
  });

  // Admin: Subscription Status Control (Suspend / Reactivate / Extend / Cancel + History Audit)
  router.post('/admin/subscriptions/:id/status', requirePermission('manage_plans'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const subId = Number(req.params.id);
    const sub = db.subscriptions.find((s) => s.id === subId);
    if (!sub) {
      res.status(404).json({ error: 'Subscription not found.' });
      return;
    }
    const targetUser = db.users.find((u) => u.id === sub.userId);
    if (!targetUser) {
      res.status(404).json({ error: 'Subscriber not found.' });
      return;
    }
    const action = cleanStr(req.body?.action || '', 24) as 'suspend' | 'reactivate' | 'extend' | 'cancel';
    const now = new Date();
    const nowIso = now.toISOString();
    let histAction: 'suspended' | 'reactivated' | 'extended' | 'cancelled' = 'suspended';

    if (action === 'suspend') {
      sub.status = 'suspended';
      histAction = 'suspended';
    } else if (action === 'reactivate') {
      if (Date.parse(sub.expiresAt) <= now.getTime()) {
        res.status(400).json({ error: 'Subscription has already passed its expiry date. Use Extend or Grant instead.' });
        return;
      }
      sub.status = 'active';
      if (targetUser.role === 'standard_user') targetUser.role = 'premium_user';
      histAction = 'reactivated';
    } else if (action === 'extend') {
      const addDays = Math.max(1, Number(req.body?.days || 30));
      const baseMs = Math.max(now.getTime(), Date.parse(sub.expiresAt) || now.getTime());
      sub.expiresAt = new Date(baseMs + addDays * 86400 * 1000).toISOString();
      sub.status = 'active';
      if (targetUser.role === 'standard_user') targetUser.role = 'premium_user';
      histAction = 'extended';
    } else if (action === 'cancel') {
      sub.status = 'cancelled';
      histAction = 'cancelled';
    } else {
      res.status(400).json({ error: 'Invalid subscription action.' });
      return;
    }

    const stillHasActive = db.subscriptions.some(
      (s) => s.userId === targetUser.id && s.status === 'active' && Date.parse(s.expiresAt) > now.getTime(),
    );
    if (!stillHasActive && targetUser.role === 'premium_user') {
      targetUser.role = 'standard_user';
    }

    db.subscriptionHistory.unshift({
      id: db.nextIds.subscriptionHistory++,
      subscriptionId: sub.id,
      userId: targetUser.id,
      userEmail: targetUser.email,
      userName: targetUser.fullName,
      planId: sub.planId,
      planName: sub.planName,
      action: histAction,
      offerId: sub.offerId || null,
      offerTitle: sub.offerTitle || null,
      couponCode: sub.couponCode || null,
      originalPriceUsd: sub.amountPaid || 0,
      discountUsd: 0,
      finalPaidUsd: sub.amountPaid || 0,
      paymentMethod: 'admin',
      actorEmail: req.authUser!.email,
      notes: cleanStr(req.body?.notes || `Admin ${histAction} subscription #${sub.id}`, 255),
      createdAt: nowIso,
    });

    logAdminAction(db, req.authUser!.id, `subscription_${histAction}`, 'subscription', String(sub.id), `${targetUser.email} · ${sub.planName}`, getClientIp(req));
    saveStore();
    broadcastSync('users', { userId: targetUser.id });
    res.json({ subscription: sub });
  });

  // Admin: Payment Transaction Verification (Approve / Fail / Refund)
  router.post('/admin/transactions/:id/verify', requirePermission('manage_payments'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const txId = Number(req.params.id);
    const tx = db.paymentTransactions.find((t) => t.id === txId);
    if (!tx) {
      res.status(404).json({ error: 'Payment transaction not found.' });
      return;
    }
    const decision = cleanStr(req.body?.decision || '', 24) as 'approve' | 'fail' | 'refund';
    const note = cleanStr(req.body?.note || '', 255);
    const nowIso = new Date().toISOString();
    const targetUser = db.users.find((u) => u.id === tx.userId);
    if (!targetUser) {
      res.status(404).json({ error: 'Transaction user not found.' });
      return;
    }

    if (decision === 'approve') {
      if (tx.status !== 'pending') {
        res.status(409).json({ error: `Transaction already ${tx.status}.` });
        return;
      }
      tx.status = 'completed';
      tx.webhookVerified = true;
      tx.updatedAt = nowIso;
      tx.notes = note || `Verified by ${req.authUser!.email}`;

      const dep = db.deposits.find((d) => d.referenceCode === tx.referenceCode && d.status === 'pending');
      if (dep) {
        dep.status = 'approved';
        dep.reviewedBy = req.authUser!.id;
        dep.reviewedAt = nowIso;
        dep.reviewNote = tx.notes;
      }

      if (tx.planId) {
        const plan = db.plans.find((p) => p.id === tx.planId);
        if (plan) {
          const nowDate = new Date();
          const hadActive = db.subscriptions.some(
            (s) => s.userId === targetUser.id && s.status === 'active' && Date.parse(s.expiresAt) > nowDate.getTime(),
          );
          db.subscriptions.forEach((s) => {
            if (s.userId === targetUser.id && s.status === 'active') s.status = 'expired';
          });
          const expiresAt = new Date(nowDate.getTime() + plan.durationDays * 86400 * 1000).toISOString();
          const subId = db.nextIds.subscription++;
          db.subscriptions.unshift({
            id: subId,
            userId: targetUser.id,
            planId: plan.id,
            planName: plan.name,
            planSlug: plan.slug,
            qualityLimit: plan.qualityLimit,
            allowedResolutions: plan.allowedResolutions || [...VIDEO_RESOLUTIONS],
            allowDownloads: plan.allowDownloads !== false,
            maxDevices: plan.maxDevices,
            status: 'active',
            offerId: tx.offerId || null,
            offerTitle: tx.offerTitle || null,
            couponCode: tx.couponCode || null,
            startsAt: nowIso,
            expiresAt,
            amountPaid: tx.finalAmountUsd,
            walletTxId: null,
          });
          if (targetUser.role === 'standard_user') targetUser.role = 'premium_user';
          db.subscriptionHistory.unshift({
            id: db.nextIds.subscriptionHistory++,
            subscriptionId: subId,
            userId: targetUser.id,
            userEmail: targetUser.email,
            userName: targetUser.fullName,
            planId: plan.id,
            planName: plan.name,
            action: hadActive ? 'renewed' : 'purchased',
            offerId: tx.offerId || null,
            offerTitle: tx.offerTitle || null,
            couponCode: tx.couponCode || null,
            originalPriceUsd: tx.originalAmountUsd,
            discountUsd: tx.discountAmountUsd,
            finalPaidUsd: tx.finalAmountUsd,
            paymentMethod: tx.paymentGateway,
            actorEmail: req.authUser!.email,
            notes: `Verified payment ${tx.referenceCode}`,
            createdAt: nowIso,
          });
          if (tx.offerId || tx.couponCode) {
            if (tx.couponCode) {
              const coup = db.promoCoupons.find((c) => c.code.toUpperCase() === tx.couponCode?.toUpperCase());
              if (coup) coup.usedCount += 1;
            }
            db.offerRedemptions.unshift({
              id: db.nextIds.offerRedemption++,
              offerId: tx.offerId || null,
              offerTitle: tx.offerTitle || null,
              couponCode: tx.couponCode || null,
              userId: targetUser.id,
              userEmail: targetUser.email,
              planId: plan.id,
              planName: plan.name,
              originalPriceUsd: tx.originalAmountUsd,
              discountUsd: tx.discountAmountUsd,
              finalPaidUsd: tx.finalAmountUsd,
              paymentTransactionId: tx.id,
              createdAt: nowIso,
            });
          }
        }
      }
    } else if (decision === 'fail') {
      if (tx.status !== 'pending') {
        res.status(409).json({ error: `Transaction already ${tx.status}.` });
        return;
      }
      tx.status = 'failed';
      tx.updatedAt = nowIso;
      tx.notes = note || `Marked failed by ${req.authUser!.email}`;
      const dep = db.deposits.find((d) => d.referenceCode === tx.referenceCode && d.status === 'pending');
      if (dep) {
        dep.status = 'rejected';
        dep.reviewedBy = req.authUser!.id;
        dep.reviewedAt = nowIso;
        dep.reviewNote = tx.notes;
      }
    } else if (decision === 'refund') {
      if (tx.status !== 'completed') {
        res.status(409).json({ error: 'Only completed transactions can be refunded.' });
        return;
      }
      tx.status = 'refunded';
      tx.updatedAt = nowIso;
      tx.notes = note || `Refunded by ${req.authUser!.email}`;
    } else {
      res.status(400).json({ error: 'Decision must be approve, fail, or refund.' });
      return;
    }

    logAdminAction(db, req.authUser!.id, `payment_tx_${decision}`, 'payment_tx', String(tx.id), `${tx.referenceCode} $${tx.finalAmountUsd.toFixed(2)}`, getClientIp(req));
    notifyUser(db, {
      userId: targetUser.id,
      title: `Payment Transaction ${decision.toUpperCase()} (${tx.referenceCode})`,
      message: `${tx.planName || 'Platform Payment'}: $${tx.finalAmountUsd.toFixed(2)} USD marked ${tx.status}.`,
      category: 'wallet',
      severity: decision === 'approve' ? 'success' : 'warning',
      actionUrl: '/user',
      eventKey: `payment_tx_${decision}:${tx.id}`,
      broadcast: false,
    });
    saveStore();
    broadcastSync('users', { userId: targetUser.id });
    broadcastSync('notifications', { scope: 'user', userId: targetUser.id });
    res.json({ transaction: tx });
  });

  // ================= ADMIN NOTIFICATION CENTER & BROADCASTS =================
  router.get('/admin/notifications', requireRoles(['super_admin', 'admin', 'moderator', 'support_agent']), (_req, res) => {
    const db = getStore();
    const list = db.adminNotifications || [];
    res.json({
      notifications: list.slice(0, 200),
      unreadCount: list.filter((n) => !n.isRead).length,
    });
  });

  router.post('/admin/notifications/read', requireRoles(['super_admin', 'admin', 'moderator', 'support_agent']), (_req, res) => {
    const db = getStore();
    (db.adminNotifications || []).forEach((n) => {
      n.isRead = true;
    });
    saveStore();
    broadcastSync('notifications', { scope: 'admin' });
    res.json({ ok: true });
  });

  router.post('/admin/notifications/:id/read', requireRoles(['super_admin', 'admin', 'moderator', 'support_agent']), (req, res) => {
    const db = getStore();
    const nid = Number(req.params.id);
    const item = (db.adminNotifications || []).find((n) => n.id === nid);
    if (item) {
      item.isRead = true;
      saveStore();
      broadcastSync('notifications', { scope: 'admin' });
    }
    res.json({ ok: true, notification: item || null });
  });

  router.delete('/admin/notifications/:id', requireRoles(['super_admin', 'admin', 'moderator', 'support_agent']), (req, res) => {
    const db = getStore();
    const nid = Number(req.params.id);
    const beforeLen = (db.adminNotifications || []).length;
    db.adminNotifications = (db.adminNotifications || []).filter((n) => n.id !== nid);
    if (db.adminNotifications.length !== beforeLen) {
      saveStore();
      broadcastSync('notifications', { scope: 'admin' });
    }
    res.json({ ok: true });
  });

  router.post('/admin/notifications/broadcast', requirePermission('manage_website_settings'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const title = cleanStr(req.body?.title, 160);
    const message = cleanStr(req.body?.message, 500);
    const audience = ['all', 'premium', 'standard'].includes(String(req.body?.audience))
      ? (String(req.body.audience) as 'all' | 'premium' | 'standard')
      : 'all';
    const actionUrl = sanitizeActionUrl(req.body?.actionUrl, true) || '/user';

    if (!title || !message) {
      res.status(400).json({ error: 'Broadcast title and message are required.' });
      return;
    }

    const result = broadcastAnnouncementNotification(db, {
      title,
      message,
      audience,
      actionUrl,
      actorEmail: req.authUser!.email,
    });
    logAdminAction(
      db,
      req.authUser!.id,
      'notifications_broadcast',
      'notification',
      audience,
      `${title} -> ${result.recipientsCount} users`,
      getClientIp(req),
    );
    saveStore();
    res.status(201).json({ ok: true, recipientsCount: result.recipientsCount });
  });

  // ================= ADMIN WITHDRAWALS QUEUE =================
  router.get('/admin/withdrawals', requirePermission('manage_payments'), (_req, res) => {
    const db = getStore();
    res.json({ withdrawals: db.withdrawalRequests || [] });
  });

  router.post('/admin/withdrawals/:id/review', requirePermission('manage_payments'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const wid = Number(req.params.id);
    const w = (db.withdrawalRequests || []).find((item) => item.id === wid);
    if (!w) {
      res.status(404).json({ error: 'Withdrawal request not found.' });
      return;
    }
    if (w.status !== 'pending') {
      res.status(409).json({ error: `Withdrawal already ${w.status}.` });
      return;
    }
    const decision = req.body?.decision === 'approve' ? 'approve' : req.body?.decision === 'reject' ? 'reject' : null;
    if (!decision) {
      res.status(400).json({ error: 'Decision must be approve or reject.' });
      return;
    }
    const target = db.users.find((u) => u.id === w.userId);
    const note = cleanStr(req.body?.note || '', 255);
    const nowIso = new Date().toISOString();
    w.status = decision === 'approve' ? 'approved' : 'rejected';
    w.reviewedBy = req.authUser!.id;
    w.reviewedAt = nowIso;
    w.reviewNote = note || null;

    if (target) {
      if (decision === 'reject') {
        const before = target.wallet.availableBalance;
        const after = fromMinorUnits(toMinorUnits(before) + toMinorUnits(w.amountUsd));
        target.wallet.availableBalance = after;
        db.transactions.unshift({
          id: db.nextIds.walletTx++,
          userId: target.id,
          userName: target.fullName,
          userEmail: target.email,
          txType: 'withdrawal_refund',
          amount: w.amountUsd,
          balanceBefore: before,
          balanceAfter: after,
          referenceCode: `WREF-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
          note: `Refunded rejected withdrawal ${w.referenceCode}${note ? ` — ${note}` : ''}`,
          createdAt: nowIso,
        });
      }
      notifyUser(db, {
        userId: target.id,
        title: `Withdrawal ${decision === 'approve' ? 'Approved' : 'Declined'} (${w.referenceCode})`,
        message:
          decision === 'approve'
            ? `$${w.amountUsd.toFixed(2)} USD payout to ${w.payoutMethod.toUpperCase()} has been processed.`
            : `$${w.amountUsd.toFixed(2)} USD returned to your available wallet balance.${note ? ` Reason: ${note}` : ''}`,
        category: 'withdrawal',
        severity: decision === 'approve' ? 'success' : 'warning',
        actionUrl: '/user',
        eventKey: `withdrawal_${decision}:${w.id}`,
        broadcast: false,
      });
    }

    logAdminAction(db, req.authUser!.id, `withdrawal_${w.status}`, 'withdrawal', String(w.id), `${w.referenceCode} $${w.amountUsd.toFixed(2)}`, getClientIp(req));
    saveStore();
    if (target) broadcastSync('users', { userId: target.id });
    broadcastSync('notifications', { scope: 'all' });
    res.json({ withdrawal: w });
  });

  // ================= ADMIN GROWTH, ANNOUNCEMENTS, POPUPS, DISCLAIMER, CUSTOM CSS, GA4 & SEARCH CONSOLE / BING =================
  router.get('/admin/growth/overview', requireRoles(['super_admin', 'admin', 'moderator']), (_req, res) => {
    const db = getStore();
    res.json({
      announcements: db.announcementBars || [],
      popups: db.sitePopups || [],
      disclaimer: {
        ...db.disclaimerSettings,
        totalAcceptances: (db.userDisclaimerAcceptances || []).length,
      },
      disclaimerAcceptances: (db.userDisclaimerAcceptances || []).slice(0, 100),
      customCss: db.customCssSettings,
      customCssVersions: (db.customCssVersions || []).slice(0, 40),
      analytics: db.analyticsSettings,
      seo: db.seo,
      serverNow: new Date().toISOString(),
    });
  });

  router.post('/admin/announcements', requirePermission('manage_website_settings'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const b = req.body || {};
    const title = cleanStr(b.title || b.message, 160);
    const message = cleanStr(b.message, 600);
    if (!message) {
      res.status(400).json({ error: 'Announcement message text is required.' });
      return;
    }
    const ctaUrlRaw = cleanStr(b.ctaUrl || '', 500);
    const ctaUrl = ctaUrlRaw ? sanitizeActionUrl(ctaUrlRaw, true) : '';
    if (ctaUrlRaw && !ctaUrl) {
      res.status(400).json({ error: 'CTA URL must be a safe relative path (/plans) or http(s) URL.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const existing = b.id ? db.announcementBars.find((a) => a.id === String(b.id)) : null;
    const item: AnnouncementBarItem = {
      id: existing ? existing.id : `ann_${crypto.randomBytes(5).toString('hex')}`,
      title: title || 'Site Announcement',
      message,
      textColor: sanitizeHexColor(b.textColor, '#141414'),
      backgroundColor: sanitizeHexColor(b.backgroundColor, '#F5C518'),
      fontSize: b.fontSize === 'md' || b.fontSize === 'lg' ? b.fontSize : 'sm',
      fontWeight: b.fontWeight === 'normal' || b.fontWeight === 'bold' ? b.fontWeight : 'medium',
      alignment: b.alignment === 'left' || b.alignment === 'right' ? b.alignment : 'center',
      icon: cleanStr(b.icon || 'campaign', 32).replace(/[^a-z0-9_]/gi, '') || 'campaign',
      ctaLabel: cleanStr(b.ctaLabel || '', 80),
      ctaUrl,
      position:
        b.position === 'top_sticky' || b.position === 'below_header' ? b.position : 'top_above_header',
      deviceTarget: normalizeDeviceTarget(b.deviceTarget),
      pageTargets: normalizePageTargets(b.pageTargets),
      audienceTarget: normalizeAudienceTarget(b.audienceTarget),
      dismissible: b.dismissible !== false,
      status: b.status === 'paused' ? 'paused' : 'active',
      startsAt: b.startsAt && Number.isFinite(Date.parse(String(b.startsAt))) ? new Date(String(b.startsAt)).toISOString() : null,
      expiresAt: b.expiresAt && Number.isFinite(Date.parse(String(b.expiresAt))) ? new Date(String(b.expiresAt)).toISOString() : null,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
    };
    if (existing) {
      Object.assign(existing, item);
    } else {
      db.announcementBars.unshift(item);
    }
    logAdminAction(db, req.authUser!.id, existing ? 'announcement_updated' : 'announcement_created', 'announcement', item.id, item.title, getClientIp(req));
    saveStore();
    broadcastSync('site');
    res.status(existing ? 200 : 201).json({ announcement: item, announcements: db.announcementBars });
  });

  router.delete('/admin/announcements/:id', requirePermission('manage_website_settings'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const before = db.announcementBars.length;
    db.announcementBars = db.announcementBars.filter((a) => a.id !== req.params.id);
    if (db.announcementBars.length === before) {
      res.status(404).json({ error: 'Announcement not found.' });
      return;
    }
    logAdminAction(db, req.authUser!.id, 'announcement_deleted', 'announcement', req.params.id, null, getClientIp(req));
    saveStore();
    broadcastSync('site');
    res.json({ ok: true, announcements: db.announcementBars });
  });

  router.post('/admin/popups', requirePermission('manage_website_settings'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const b = req.body || {};
    const title = cleanStr(b.title, 180);
    const message = cleanStr(b.message, 3000);
    if (!title || !message) {
      res.status(400).json({ error: 'Popup title and message are required.' });
      return;
    }
    const ctaUrlRaw = cleanStr(b.ctaUrl || '', 500);
    const ctaUrl = ctaUrlRaw ? sanitizeActionUrl(ctaUrlRaw, true) : '';
    if (ctaUrlRaw && !ctaUrl) {
      res.status(400).json({ error: 'Popup CTA URL must be a valid relative path or http(s) URL.' });
      return;
    }
    const imageUrl = b.imageUrl ? sanitizeActionUrl(b.imageUrl, true) || null : null;
    const nowIso = new Date().toISOString();
    const existing = b.id ? db.sitePopups.find((p) => p.id === String(b.id)) : null;

    const item: SitePopupItem = {
      id: existing ? existing.id : `pop_${crypto.randomBytes(5).toString('hex')}`,
      title,
      message,
      imageUrl,
      ctaLabel: cleanStr(b.ctaLabel || '', 80),
      ctaUrl,
      backgroundColor: sanitizeHexColor(b.backgroundColor, '#18181C'),
      textColor: sanitizeHexColor(b.textColor, '#F4F4F5'),
      buttonColor: sanitizeHexColor(b.buttonColor, '#F5C518'),
      buttonTextColor: sanitizeHexColor(b.buttonTextColor, '#141414'),
      borderRadius: ['sm', 'md', 'lg', 'xl'].includes(b.borderRadius) ? b.borderRadius : 'lg',
      width: b.width === 'sm' || b.width === 'lg' ? b.width : 'md',
      position: ['center', 'bottom_right', 'bottom_left', 'top_center'].includes(b.position) ? b.position : 'center',
      animation: ['fade', 'scale', 'slide_up'].includes(b.animation) ? b.animation : 'scale',
      showCloseButton: b.showCloseButton !== false,
      autoCloseSeconds: Math.max(0, Math.min(300, Math.floor(Number(b.autoCloseSeconds || 0) || 0))),
      frequency: ['once_session', 'once_day', 'every_visit', 'after_delay'].includes(b.frequency) ? b.frequency : 'once_day',
      delaySeconds: Math.max(0, Math.min(120, Math.floor(Number(b.delaySeconds ?? 2) || 0))),
      deviceTarget: normalizeDeviceTarget(b.deviceTarget),
      pageTargets: normalizePageTargets(b.pageTargets),
      audienceTarget: normalizeAudienceTarget(b.audienceTarget),
      status: b.status === 'paused' ? 'paused' : 'active',
      startsAt: b.startsAt && Number.isFinite(Date.parse(String(b.startsAt))) ? new Date(String(b.startsAt)).toISOString() : null,
      expiresAt: b.expiresAt && Number.isFinite(Date.parse(String(b.expiresAt))) ? new Date(String(b.expiresAt)).toISOString() : null,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
    };
    if (existing) {
      Object.assign(existing, item);
    } else {
      db.sitePopups.unshift(item);
    }
    logAdminAction(db, req.authUser!.id, existing ? 'popup_updated' : 'popup_created', 'popup', item.id, item.title, getClientIp(req));
    saveStore();
    broadcastSync('site');
    res.status(existing ? 200 : 201).json({ popup: item, popups: db.sitePopups });
  });

  router.delete('/admin/popups/:id', requirePermission('manage_website_settings'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const before = db.sitePopups.length;
    db.sitePopups = db.sitePopups.filter((p) => p.id !== req.params.id);
    if (db.sitePopups.length === before) {
      res.status(404).json({ error: 'Popup not found.' });
      return;
    }
    logAdminAction(db, req.authUser!.id, 'popup_deleted', 'popup', req.params.id, null, getClientIp(req));
    saveStore();
    broadcastSync('site');
    res.json({ ok: true, popups: db.sitePopups });
  });

  router.put('/admin/disclaimer', requirePermission('manage_website_settings'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const b = req.body || {};
    const bumpVersion = Boolean(b.bumpVersion);
    const nextVersion = bumpVersion
      ? db.disclaimerSettings.version + 1
      : Math.max(1, Number(b.version ?? db.disclaimerSettings.version) || db.disclaimerSettings.version);
    const nowIso = new Date().toISOString();

    db.disclaimerSettings = {
      enabled: typeof b.enabled === 'boolean' ? b.enabled : db.disclaimerSettings.enabled,
      title: cleanStr(b.title ?? db.disclaimerSettings.title, 180) || 'Important Notice',
      message: cleanStr(b.message ?? db.disclaimerSettings.message, 4000),
      acceptButtonLabel: cleanStr(b.acceptButtonLabel ?? db.disclaimerSettings.acceptButtonLabel, 64) || 'I Understand',
      version: nextVersion,
      updatedByEmail: req.authUser!.email,
      updatedAt: nowIso,
    };
    logAdminAction(
      db,
      req.authUser!.id,
      'disclaimer_updated',
      'disclaimer',
      `v${nextVersion}`,
      `enabled=${db.disclaimerSettings.enabled}`,
      getClientIp(req),
    );
    saveStore();
    broadcastSync('site');
    res.json({
      disclaimer: {
        ...db.disclaimerSettings,
        totalAcceptances: db.userDisclaimerAcceptances.length,
      },
    });
  });

  router.put('/admin/custom-css', requireRoles(['super_admin', 'admin']), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const b = req.body || {};
    const nowIso = new Date().toISOString();
    const nextFrontendCss = b.frontendCss !== undefined ? sanitizeCustomCss(b.frontendCss) : db.customCssSettings.frontendCss;
    const nextAdminCss = b.adminCss !== undefined ? sanitizeCustomCss(b.adminCss) : db.customCssSettings.adminCss;
    const nextFrontendEnabled = typeof b.frontendEnabled === 'boolean' ? b.frontendEnabled : db.customCssSettings.frontendEnabled;
    const nextAdminEnabled = typeof b.adminEnabled === 'boolean' ? b.adminEnabled : db.customCssSettings.adminEnabled;

    if (b.frontendCss !== undefined && nextFrontendCss !== db.customCssSettings.frontendCss) {
      db.customCssVersions.unshift({
        id: `cssv_${crypto.randomBytes(5).toString('hex')}`,
        scope: 'frontend',
        css: nextFrontendCss,
        enabled: nextFrontendEnabled,
        savedByEmail: req.authUser!.email,
        note: cleanStr(b.note || 'Frontend stylesheet update', 180),
        createdAt: nowIso,
      });
    }
    if (b.adminCss !== undefined && nextAdminCss !== db.customCssSettings.adminCss) {
      db.customCssVersions.unshift({
        id: `cssv_${crypto.randomBytes(5).toString('hex')}`,
        scope: 'admin',
        css: nextAdminCss,
        enabled: nextAdminEnabled,
        savedByEmail: req.authUser!.email,
        note: cleanStr(b.note || 'Admin dashboard stylesheet update', 180),
        createdAt: nowIso,
      });
    }
    if (db.customCssVersions.length > 50) db.customCssVersions.length = 50;

    db.customCssSettings = {
      frontendEnabled: nextFrontendEnabled,
      frontendCss: nextFrontendCss,
      adminEnabled: nextAdminEnabled,
      adminCss: nextAdminCss,
      updatedByEmail: req.authUser!.email,
      updatedAt: nowIso,
    };

    logAdminAction(
      db,
      req.authUser!.id,
      'custom_css_updated',
      'custom_css',
      'global',
      `frontend=${nextFrontendEnabled}, admin=${nextAdminEnabled}`,
      getClientIp(req),
    );
    saveStore();
    broadcastSync('site');
    res.json({ customCss: db.customCssSettings, customCssVersions: db.customCssVersions.slice(0, 40) });
  });

  router.post('/admin/custom-css/restore/:versionId', requireRoles(['super_admin', 'admin']), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const version = db.customCssVersions.find((v) => v.id === req.params.versionId);
    if (!version) {
      res.status(404).json({ error: 'CSS revision not found.' });
      return;
    }
    const nowIso = new Date().toISOString();
    if (version.scope === 'frontend') {
      db.customCssSettings.frontendCss = sanitizeCustomCss(version.css);
      db.customCssSettings.frontendEnabled = version.enabled;
    } else {
      db.customCssSettings.adminCss = sanitizeCustomCss(version.css);
      db.customCssSettings.adminEnabled = version.enabled;
    }
    db.customCssSettings.updatedByEmail = req.authUser!.email;
    db.customCssSettings.updatedAt = nowIso;
    logAdminAction(db, req.authUser!.id, 'custom_css_restored', 'custom_css', version.id, version.scope, getClientIp(req));
    saveStore();
    broadcastSync('site');
    res.json({ customCss: db.customCssSettings, customCssVersions: db.customCssVersions.slice(0, 40) });
  });

  router.put('/admin/analytics-settings', requirePermission('manage_seo'), (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const b = req.body || {};
    const rawId = cleanStr(b.ga4MeasurementId ?? db.analyticsSettings.ga4MeasurementId, 32).toUpperCase();
    if (rawId && !/^G-[A-Z0-9]{4,16}$/.test(rawId)) {
      res.status(400).json({ error: 'GA4 Measurement ID must match format G-XXXXXXXXXX.' });
      return;
    }
    const ga4Enabled = typeof b.ga4Enabled === 'boolean' ? b.ga4Enabled : db.analyticsSettings.ga4Enabled;
    if (ga4Enabled && !rawId) {
      res.status(400).json({ error: 'Enter a valid GA4 Measurement ID before enabling Google Analytics 4.' });
      return;
    }
    db.analyticsSettings = {
      ga4Enabled,
      ga4MeasurementId: rawId,
      ga4RequireConsent: typeof b.ga4RequireConsent === 'boolean' ? b.ga4RequireConsent : db.analyticsSettings.ga4RequireConsent,
      updatedByEmail: req.authUser!.email,
      updatedAt: new Date().toISOString(),
    };
    logAdminAction(db, req.authUser!.id, 'ga4_settings_updated', 'analytics', 'ga4', `${ga4Enabled ? rawId : 'disabled'}`, getClientIp(req));
    saveStore();
    broadcastSync('site');
    res.json({ analytics: db.analyticsSettings });
  });

  // Honest Bing IndexNow URL Submission Ping
  router.post('/admin/seo/indexnow-ping', requirePermission('manage_seo'), async (req: AuthenticatedRequest, res) => {
    const db = getStore();
    const key = cleanStr(db.seo.bingIndexNowKey || '', 128);
    if (!key) {
      res.status(400).json({ error: 'Save a Bing IndexNow API key first.' });
      return;
    }
    const base = (db.seo.canonicalBaseUrl || 'https://cinastar.studio').replace(/\/+$/, '');
    let host = 'cinastar.studio';
    try {
      host = new URL(base).host;
    } catch {
      host = 'cinastar.studio';
    }
    const urlsInput = Array.isArray(req.body?.urls) && req.body.urls.length > 0
      ? req.body.urls.map((u: unknown) => sanitizeActionUrl(u, false)).filter(Boolean).slice(0, 20)
      : [`${base}/`, `${base}/movies`, `${base}/series`, `${base}/app`];

    try {
      const resp = await fetch('https://api.indexnow.org/indexnow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
          host,
          key,
          keyLocation: `${base}/${key}.txt`,
          urlList: urlsInput,
        }),
      });
      logAdminAction(db, req.authUser!.id, 'bing_indexnow_ping', 'seo', host, `HTTP ${resp.status} (${urlsInput.length} URLs)`, getClientIp(req));
      saveStore();
      res.json({
        ok: resp.ok,
        status: resp.status,
        submittedUrls: urlsInput,
        message: resp.ok
          ? `IndexNow accepted ${urlsInput.length} URL(s) (HTTP ${resp.status}).`
          : `IndexNow returned HTTP ${resp.status}. Note: external indexing requires a publicly reachable domain.`,
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: 'Unable to reach IndexNow API from this environment.',
      });
    }
  });

  return router;
}
