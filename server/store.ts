import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { INITIAL_MOVIES, INITIAL_SERIES } from '../src/data/initialCatalog';
import {
  AdSlotSetting,
  AdminAuditLog,
  AdminNotification,
  AdminPermissionSlug,
  AnalyticsIntegrationSettings,
  AnnouncementBarItem,
  ApkReleaseItem,
  AppDownloadConfig,
  AppEnvironment,
  AppUpdateState,
  CatalogMovie,
  CatalogSeries,
  CategoryItem,
  ChatbotConversationRecord,
  ChatbotSettings,
  CsvImportBatch,
  CurrencyConfig,
  CustomCssSettings,
  CustomCssVersionItem,
  DisclaimerSettings,
  DownloadHistoryEntry,
  DepositRequestRecord,
  ExchangeRateRecord,
  GenreItem,
  GlobalResolutionSettings,
  HostingProfileId,
  LiveChatCannedReply,
  LiveChatConversation,
  LoginAttemptRecord,
  MaintenanceActivityLog,
  MaintenanceSettings,
  MediaTrashItem,
  NotificationEventRecord,
  OfferRedemptionRecord,
  PaymentControlSettings,
  PaymentMethodConfig,
  PaymentTransactionRecord,
  PlatformSeoSettings,
  PromoCoupon,
  PromotionalOffer,
  ResolutionAccessMap,
  SecurityAuditLog,
  SitePopupItem,
  StorageErrorLogEntry,
  StorageProviderType,
  SubscriptionHistoryRecord,
  SubscriptionPlan,
  SupportTicket,
  SupportedCurrencyCode,
  TrashSettings,
  UploadSessionSummary,
  UserDisclaimerAcceptance,
  UserNotification,
  UserRoleSlug,
  VIDEO_RESOLUTIONS,
  VideoResolution,
  VideoSourceCategory,
  VideoSourceFormat,
  VideoSourceItem,
  WalletTransactionRecord,
  WebsiteSettings,
  WithdrawalRequestRecord,
} from '../src/types/platform';
import { WatchHistoryEntry } from '../src/types/catalog';
import { createDefaultAppDownloadConfig } from './apkService';
import {
  createDefaultAnalyticsSettings,
  createDefaultCustomCssSettings,
  createDefaultDisclaimerSettings,
} from './growthCmsService';

export interface StoredStorageSettings {
  appEnvironment: AppEnvironment;
  hostingProfile: HostingProfileId;
  activeProvider: StorageProviderType;
  localStoragePath: string;
  tempChunkPath: string;
  configuredMaxUploadMb: number;
  chunkSizeMb: number;
  chunkRetentionHours: number;
  proxyBodyLimitMb: number;
  uploadRateLimitPerHour: number;
  storageQuotaGb: number;
  enableBackgroundProbe: boolean;
  s3: {
    endpoint: string;
    region: string;
    bucket: string;
    publicBaseUrl: string;
    forcePathStyle: boolean;
    maxObjectSizeGb: number;
  };
  updatedAt: string;
}

export interface StoredUserRecord {
  id: number;
  uuid: string;
  fullName: string;
  email: string;
  passwordHash: string;
  avatarUrl: string | null;
  role: UserRoleSlug;
  explicitPermissions?: Partial<Record<AdminPermissionSlug, boolean | null>>;
  status: 'active' | 'suspended' | 'banned';
  mustChangePassword: boolean;
  preferredQuality: '4K UHD' | '1080p FHD' | '720p HD';
  preferredAudio: string;
  preferredCurrency?: SupportedCurrencyCode;
  countryCode?: string | null;
  subtitlesDefault: boolean;
  autoplayNext: boolean;
  deletedAt?: string | null;
  lastLoginAt: string | null;
  lastLoginIp: string | null;
  createdAt: string;
  uploadsCount: number;
  wallet: {
    availableBalance: number;
    pendingBalance: number;
    totalDeposited: number;
    currency: string;
  };
  watchlistMovieIds: string[];
  followedSeriesIds: string[];
  favoriteIds: string[];
  history: WatchHistoryEntry[];
}

export interface StoredSessionRecord {
  id: number;
  userId: number;
  tokenHash: string;
  csrfToken: string;
  ipAddress: string;
  userAgent: string;
  deviceLabel?: string;
  rememberMe?: boolean;
  sharedDevice?: boolean;
  lastActiveAt?: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
}

export interface StoredRefreshTokenRecord {
  id: number;
  userId: number;
  sessionId: number | null;
  tokenHash: string;
  deviceLabel: string;
  sharedDevice: boolean;
  ipAddress: string;
  userAgent: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

export interface StoredUserMfaRecord {
  userId: number;
  enabled: boolean;
  secret: string;
  pendingSecret?: string | null;
  backupCodeHashes: string[];
  verifiedAt: string | null;
  updatedAt: string;
}

export interface StoredWebhookEventRecord {
  id: number;
  provider: string;
  eventId: string;
  signatureValid: boolean;
  processedAt: string;
}

export interface StoredUserSubscription {
  id: number;
  userId: number;
  planId: number;
  planName: string;
  planSlug: string;
  qualityLimit: string;
  allowedResolutions?: VideoResolution[];
  allowDownloads?: boolean;
  maxDevices: number;
  status: 'active' | 'suspended' | 'expired' | 'cancelled';
  offerId?: string | null;
  offerTitle?: string | null;
  couponCode?: string | null;
  startsAt: string;
  expiresAt: string;
  amountPaid: number;
  walletTxId: number | null;
}

export interface StoredLoginAttempt extends LoginAttemptRecord {
  email: string;
}

export interface PasswordResetRecord {
  id: number;
  userId: number;
  tokenHash: string;
  expiresAt: string;
  usedAt: string | null;
}

export interface DatabaseState {
  nextIds: {
    user: number;
    session: number;
    refreshToken: number;
    deposit: number;
    walletTx: number;
    subscription: number;
    plan: number;
    notification: number;
    ticket: number;
    adminLog: number;
    securityLog: number;
    resetToken: number;
    category: number;
    genre: number;
    downloadHistory: number;
    storageLog: number;
    maintenanceLog: number;
    webhookEvent: number;
    paymentTransaction: number;
    subscriptionHistory: number;
    offerRedemption: number;
    adminNotification: number;
    notificationEvent: number;
    withdrawal: number;
    disclaimerAcceptance: number;
  };
  users: StoredUserRecord[];
  sessions: StoredSessionRecord[];
  refreshTokens: StoredRefreshTokenRecord[];
  userMfa: StoredUserMfaRecord[];
  loginAttempts: StoredLoginAttempt[];
  resetTokens: PasswordResetRecord[];
  categories: CategoryItem[];
  genres: GenreItem[];
  movies: CatalogMovie[];
  series: CatalogSeries[];
  globalResolutionSettings: GlobalResolutionSettings;
  storageSettings: StoredStorageSettings;
  uploadSessions: UploadSessionSummary[];
  storageLogs: StorageErrorLogEntry[];
  downloadHistory: DownloadHistoryEntry[];
  currencies: CurrencyConfig[];
  exchangeRates: Record<SupportedCurrencyCode, ExchangeRateRecord>;
  paymentControls: PaymentControlSettings;
  paymentWebhookEvents: StoredWebhookEventRecord[];
  paymentMethods: PaymentMethodConfig[];
  deposits: DepositRequestRecord[];
  withdrawalRequests: WithdrawalRequestRecord[];
  transactions: WalletTransactionRecord[];
  paymentTransactions: PaymentTransactionRecord[];
  plans: SubscriptionPlan[];
  promotionalOffers: PromotionalOffer[];
  promoCoupons: PromoCoupon[];
  subscriptions: StoredUserSubscription[];
  subscriptionHistory: SubscriptionHistoryRecord[];
  offerRedemptions: OfferRedemptionRecord[];
  notifications: UserNotification[];
  adminNotifications: AdminNotification[];
  notificationEvents: NotificationEventRecord[];
  tickets: SupportTicket[];
  trashItems: MediaTrashItem[];
  trashSettings: TrashSettings;
  chatbotSettings: ChatbotSettings;
  chatbotLogs: ChatbotConversationRecord[];
  liveChats: LiveChatConversation[];
  cannedReplies: LiveChatCannedReply[];
  maintenance: MaintenanceSettings;
  maintenanceLogs: MaintenanceActivityLog[];
  appUpdates: AppUpdateState;
  csvImportBatches: CsvImportBatch[];
  apkReleases: ApkReleaseItem[];
  appDownloadConfig: AppDownloadConfig;
  announcementBars: AnnouncementBarItem[];
  sitePopups: SitePopupItem[];
  disclaimerSettings: DisclaimerSettings;
  userDisclaimerAcceptances: UserDisclaimerAcceptance[];
  customCssSettings: CustomCssSettings;
  customCssVersions: CustomCssVersionItem[];
  analyticsSettings: AnalyticsIntegrationSettings;
  website: WebsiteSettings;
  seo: PlatformSeoSettings;
  ads: AdSlotSetting[];
  adminLogs: AdminAuditLog[];
  securityLogs: SecurityAuditLog[];
}

export const ROLE_LABELS: Record<UserRoleSlug, string> = {
  super_admin: 'SUPER ADMIN',
  admin: 'Admin',
  moderator: 'Moderator',
  support_agent: 'Support Agent',
  premium_user: 'Premium User',
  standard_user: 'Standard User',
};

export function createDefaultResolutionRules(): ResolutionAccessMap {
  return {
    '240p': { watchAccess: 'free', downloadAccess: 'free' },
    '360p': { watchAccess: 'free', downloadAccess: 'free' },
    '480p': { watchAccess: 'free', downloadAccess: 'free' },
    '720p': { watchAccess: 'free', downloadAccess: 'free' },
    '1080p': { watchAccess: 'premium', downloadAccess: 'premium' },
    '1440p': { watchAccess: 'premium', downloadAccess: 'premium' },
    '2160p': { watchAccess: 'premium', downloadAccess: 'premium' },
  };
}

export const DEFAULT_ALLOWED_EMBED_DOMAINS: string[] = [
  'www.youtube.com',
  'youtube.com',
  'www.youtube-nocookie.com',
  'player.vimeo.com',
  'iframe.mediadelivery.net',
];

export const APPLICATION_CEILING_MB = 99999999999;

export function createDefaultGlobalResolutionSettings(): GlobalResolutionSettings {
  return {
    downloadsGlobalEnabled: true,
    rules: createDefaultResolutionRules(),
    updatedAt: new Date().toISOString(),
  };
}

export function createDefaultCurrencies(): CurrencyConfig[] {
  return [
    {
      code: 'USD',
      name: 'US Dollar',
      symbol: '$',
      decimalDigits: 2,
      enabled: true,
      isDefault: true,
      countryHints: ['US', 'CA', 'GB', 'AU', 'AE', 'SA', 'SG', 'DE', 'FR'],
    },
    {
      code: 'PKR',
      name: 'Pakistani Rupee',
      symbol: 'Rs',
      decimalDigits: 2,
      enabled: true,
      isDefault: false,
      countryHints: ['PK'],
    },
    {
      code: 'INR',
      name: 'Indian Rupee',
      symbol: '₹',
      decimalDigits: 2,
      enabled: true,
      isDefault: false,
      countryHints: ['IN'],
    },
  ];
}

export function createDefaultExchangeRates(now = new Date().toISOString()): Record<SupportedCurrencyCode, ExchangeRateRecord> {
  return {
    USD: {
      currency: 'USD',
      rateFromUsd: 1,
      source: 'manual',
      manualOverride: false,
      updatedAt: now,
      lastApiSyncAt: null,
    },
    PKR: {
      currency: 'PKR',
      rateFromUsd: 278.5,
      source: 'fallback',
      manualOverride: false,
      updatedAt: now,
      lastApiSyncAt: null,
    },
    INR: {
      currency: 'INR',
      rateFromUsd: 84.4,
      source: 'fallback',
      manualOverride: false,
      updatedAt: now,
      lastApiSyncAt: null,
    },
  };
}

export function createDefaultPaymentControls(now = new Date().toISOString()): PaymentControlSettings {
  return {
    baseCurrency: 'USD',
    depositsEnabled: true,
    autoRefreshRates: true,
    rateRefreshIntervalMinutes: 60,
    minDepositUsd: 0.01,
    maxDepositUsd: 10000,
    gatewayFeePercent: 0,
    gatewayFlatFeeUsd: 0,
    suspiciousThresholdUsd: 2500,
    maxPendingDepositsPerUser: 5,
    requireReceiptUploadForManual: false,
    allowedMethods: ['bank', 'iban', 'qr', 'binance_pay'],
    updatedAt: now,
  };
}

export function createDefaultTrashSettings(): TrashSettings {
  return {
    autoCleanupEnabled: true,
    retentionDays: 30,
    lastCleanupAt: null,
  };
}

export function createDefaultChatbotSettings(now = new Date().toISOString()): ChatbotSettings {
  return {
    enabled: true,
    assistantName: 'CinaStar Concierge',
    welcomeMessage:
      'Welcome to CinaStar Support. Ask me about streaming, 4K downloads, the Android app, wallet deposits (USD, PKR, INR), or membership plans — or switch to Live Agent anytime.',
    systemInstructions:
      'You are CinaStar 24/7 customer support. Be concise, accurate, and helpful about CinaStar streaming playback, multi-resolution rules, wallet deposits ($0.01–$10,000 USD in USD/PKR/INR), subscription plans, the CinaStar Android app, and account security. Never invent order statuses or promise refunds without admin review. Suggest transferring to a live human agent whenever an inquiry needs account verification, manual deposit inspection, or billing adjustments.',
    escalationThresholdTurns: 4,
    includeCatalogSuggestions: true,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()),
    modelName: 'gemini-4-hydrogen',
    faqs: [
      {
        id: 'faq-deposit-limits',
        question: 'What are the minimum and maximum wallet deposit limits?',
        answer:
          'Deposits start from $0.01 USD up to $10,000.00 USD (or the live equivalent in PKR or INR). Bank, IBAN, QR, and Binance Pay checkout are supported.',
        keywords: ['deposit', 'minimum', 'maximum', 'wallet', 'limit', 'pkr', 'inr', 'usd'],
        enabled: true,
      },
      {
        id: 'faq-playback',
        question: 'Which video formats and resolutions are supported?',
        answer:
          'CinaStar plays 240p through 2160p (4K UHD) across MP4, WebM, MKV, MOV, AVI, M4V, HLS (.m3u8), MPEG-DASH (.mpd), and authorized embed players with automatic fallback.',
        keywords: ['video', 'play', '4k', '1080p', 'format', 'download', 'stream'],
        enabled: true,
      },
      {
        id: 'faq-premium',
        question: 'How do I unlock 4K streaming and downloads?',
        answer:
          'Top up your wallet from the User Panel using USD, PKR, or INR and activate any Premium membership plan. Entitlements unlock immediately upon plan activation.',
        keywords: ['premium', 'plan', 'subscription', 'unlock', '4k', 'download'],
        enabled: true,
      },
    ],
    updatedAt: now,
  };
}

export function createDefaultCannedReplies(): LiveChatCannedReply[] {
  return [
    {
      id: 'canned-welcome',
      title: 'Greeting & Verification',
      shortcut: '/hello',
      body: 'Hello! Thanks for reaching CinaStar Live Support. Could you share your deposit reference code or the title you are trying to play?',
    },
    {
      id: 'canned-deposit-review',
      title: 'Deposit Under Verification',
      shortcut: '/deposit',
      body: 'We have located your deposit submission and our finance team is verifying the transaction reference. Your wallet balance will update as soon as verification completes.',
    },
    {
      id: 'canned-playback-fix',
      title: 'Playback Source Tip',
      shortcut: '/player',
      body: 'Please try switching the resolution selector (for example 720p or 1080p) inside the player bar so the fallback stream engages automatically.',
    },
  ];
}

export function createDefaultMaintenanceSettings(now = new Date().toISOString()): MaintenanceSettings {
  return {
    enabled: false,
    title: 'Scheduled Platform Upgrade in Progress',
    message:
      'CinaStar is undergoing scheduled infrastructure maintenance to improve streaming delivery and payment processing. All accounts, wallets, and watch history remain safe.',
    estimatedEndAt: null,
    retryAfterSeconds: 600,
    contactEmail: 'support@cinastar.studio',
    allowStaffBypass: true,
    updatedByEmail: null,
    updatedAt: now,
  };
}

export function createDefaultAppUpdates(now = new Date().toISOString()): AppUpdateState {
  return {
    currentVersion: '3.0.0',
    channel: 'stable',
    buildTimestamp: now,
    migrationsApplied: [
      '2026_12_10_0002_movie_management.sql',
      '2026_12_11_0003_streaming_download_rbac.sql',
      '2026_12_11_0004_sync_scheduled_uploads.sql',
      '2026_12_12_0005_movie_sources_upgrade.sql',
      '2026_12_12_0006_hosting_storage_architecture.sql',
      '2026_12_13_0007_international_platform_upgrade.sql',
      '2026_12_14_0008_cinastar_csv_apk.sql',
    ],
    pendingMigrations: [],
    lastBackupAt: null,
    lastUpdateCheckAt: now,
    updateHistory: [
      {
        id: 'upd-3.0.0',
        version: '3.0.0',
        notes:
          'CinaStar Rebrand, Interactive Hanging Lamp Admin Login Intro, Automatic CSV Movie Importer, Shared /api/v1 Catalog Engine, Capacitor Android Project, APK Release Manager, and Dynamic QR App Download Page.',
        appliedBy: 'system',
        appliedAt: now,
        rollbackSteps:
          '1. Enable Maintenance Mode.\n2. Restore pre-upgrade storage/cinamax-db.json or MySQL dump.\n3. Checkout previous release tag and run npm run build && restart_dev_server.',
      },
    ],
  };
}

export function createDefaultStorageSettings(): StoredStorageSettings {
  const rawEnv = String(process.env.APP_ENV || process.env.NODE_ENV || 'development').toLowerCase();
  const appEnvironment: AppEnvironment =
    rawEnv === 'production' ? 'production' : rawEnv === 'staging' ? 'staging' : 'development';
  const rawProfile = String(process.env.HOSTING_PROFILE || 'auto').toLowerCase() as HostingProfileId;
  const validProfiles: HostingProfileId[] = [
    'auto',
    'xampp-local',
    'hostinger-shared',
    'hostinger-vps',
    'cpanel-hosting',
    'apache-hosting',
    'nginx-hosting',
    'linux-vps',
    'dedicated-server',
    'cloud-hosting',
  ];
  const hostingProfile: HostingProfileId = validProfiles.includes(rawProfile) ? rawProfile : 'auto';
  const activeProvider: StorageProviderType =
    String(process.env.VIDEO_STORAGE_PROVIDER || 'local').toLowerCase() === 's3' ? 's3' : 'local';
  const envMaxMb = Number(process.env.MAX_VIDEO_UPLOAD_MB || APPLICATION_CEILING_MB);
  const configuredMaxUploadMb = Number.isFinite(envMaxMb)
    ? Math.max(50, Math.min(APPLICATION_CEILING_MB, Math.floor(envMaxMb)))
    : APPLICATION_CEILING_MB;

  return {
    appEnvironment,
    hostingProfile,
    activeProvider,
    localStoragePath: String(process.env.VIDEO_STORAGE_PATH || '').trim(),
    tempChunkPath: String(process.env.VIDEO_TEMP_CHUNK_PATH || '').trim(),
    configuredMaxUploadMb,
    chunkSizeMb: Math.max(1, Math.min(64, Number(process.env.VIDEO_CHUNK_SIZE_MB || 4) || 4)),
    chunkRetentionHours: Math.max(1, Math.min(720, Number(process.env.VIDEO_CHUNK_RETENTION_HOURS || 24) || 24)),
    proxyBodyLimitMb: Math.max(0, Number(process.env.PROXY_MAX_BODY_MB || 0) || 0),
    uploadRateLimitPerHour: Math.max(1, Number(process.env.UPLOAD_RATE_LIMIT_PER_HOUR || 120) || 120),
    storageQuotaGb: Math.max(0, Number(process.env.STORAGE_QUOTA_GB || 0) || 0),
    enableBackgroundProbe: true,
    s3: {
      endpoint: String(process.env.S3_ENDPOINT || '').trim(),
      region: String(process.env.S3_REGION || 'us-east-1').trim() || 'us-east-1',
      bucket: String(process.env.S3_BUCKET || '').trim(),
      publicBaseUrl: String(process.env.S3_PUBLIC_BASE_URL || '').trim(),
      forcePathStyle: String(process.env.S3_FORCE_PATH_STYLE || 'true').toLowerCase() !== 'false',
      maxObjectSizeGb: 5000,
    },
    updatedAt: new Date().toISOString(),
  };
}

const STORAGE_DIR = path.resolve(process.cwd(), 'storage');
const DB_FILE = path.join(STORAGE_DIR, 'cinamax-db.json');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, hexHash] = parts;
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  const expected = Buffer.from(hexHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

const DEFAULT_CATEGORIES: CategoryItem[] = [
  { id: 1, slug: 'movies', name: 'Movies', description: 'Feature films and original cinema releases', displayOrder: 1 },
  { id: 2, slug: 'web-series', name: 'Web Series', description: 'Episodic thrillers, mysteries, and drama series', displayOrder: 2 },
  { id: 3, slug: 'anime', name: 'Anime', description: 'Curated animated features and episodic series', displayOrder: 3 },
  { id: 4, slug: 'documentary', name: 'Documentary', description: 'Feature documentaries and investigative cinema', displayOrder: 4 },
];

const DEFAULT_GENRES: GenreItem[] = [
  { id: 1, slug: 'thriller', name: 'Thriller' },
  { id: 2, slug: 'neo-noir', name: 'Neo-Noir' },
  { id: 3, slug: 'mystery', name: 'Mystery' },
  { id: 4, slug: 'drama', name: 'Drama' },
  { id: 5, slug: 'action', name: 'Action' },
  { id: 6, slug: 'crime', name: 'Crime' },
  { id: 7, slug: 'sci-fi', name: 'Sci-Fi' },
  { id: 8, slug: 'suspense', name: 'Suspense' },
  { id: 9, slug: 'adventure', name: 'Adventure' },
  { id: 10, slug: 'horror', name: 'Horror' },
];

function inferCategoryAndFormat(
  rawFormat: string | undefined,
  sourceType: string | undefined,
  url: string | null | undefined,
): { videoFormat: VideoSourceFormat; sourceCategory: VideoSourceCategory } {
  const fmtRaw = String(rawFormat || '').toLowerCase();
  const u = String(url || '').toLowerCase();
  let videoFormat: VideoSourceFormat = 'mp4';
  if (sourceType === 'embed' || fmtRaw === 'embed') {
    videoFormat = 'embed';
  } else if (fmtRaw === 'm3u8' || u.includes('.m3u8')) {
    videoFormat = 'm3u8';
  } else if (fmtRaw === 'mpd' || u.includes('.mpd')) {
    videoFormat = 'mpd';
  } else if (fmtRaw === 'webm' || u.includes('.webm')) {
    videoFormat = 'webm';
  } else if (fmtRaw === 'mkv' || u.includes('.mkv')) {
    videoFormat = 'mkv';
  } else if (fmtRaw === 'mov' || u.includes('.mov')) {
    videoFormat = 'mov';
  } else if (fmtRaw === 'avi' || u.includes('.avi')) {
    videoFormat = 'avi';
  } else if (fmtRaw === 'm4v' || u.includes('.m4v')) {
    videoFormat = 'm4v';
  }

  let sourceCategory: VideoSourceCategory = 'mp4';
  if (videoFormat === 'embed' || sourceType === 'embed') sourceCategory = 'embed';
  else if (videoFormat === 'm3u8') sourceCategory = 'hls';
  else if (videoFormat === 'mpd') sourceCategory = 'dash';

  return { videoFormat, sourceCategory };
}

function hydrateVideoSources(
  existingSources: VideoSourceItem[] | undefined,
  legacyUrl: string | null | undefined,
  now: string,
): VideoSourceItem[] {
  if (Array.isArray(existingSources) && existingSources.length > 0) {
    return existingSources.map((s, idx) => {
      const sourceType: 'upload' | 'url' | 'embed' =
        s.sourceType === 'upload' ? 'upload' : s.sourceType === 'embed' ? 'embed' : 'url';
      const primaryUrl = s.embedUrl || s.streamUrl || s.externalUrl || null;
      const inferred = inferCategoryAndFormat(s.videoFormat, sourceType, primaryUrl);
      const sourceCategory = s.sourceCategory || inferred.sourceCategory;
      const videoFormat = s.videoFormat || inferred.videoFormat;
      const streamUrl = s.streamUrl ?? (sourceType === 'url' ? s.externalUrl ?? null : null);
      const embedUrl = s.embedUrl ?? (sourceType === 'embed' ? s.externalUrl ?? null : null);
      const downloadUrl =
        s.downloadUrl !== undefined
          ? s.downloadUrl
          : sourceType === 'url' && ['mp4', 'webm', 'mkv', 'mov', 'avi', 'm4v'].includes(videoFormat)
            ? streamUrl || s.externalUrl || null
            : null;
      return {
        ...s,
        sourceType,
        sourceCategory,
        sourceLabel: s.sourceLabel || `${s.resolution} ${sourceCategory.toUpperCase()}`,
        providerName: s.providerName || (sourceType === 'upload' ? 'CinaStar Vault' : sourceType === 'embed' ? 'Embed Player' : 'External Stream'),
        streamUrl,
        downloadUrl,
        embedUrl,
        externalUrl: s.externalUrl ?? streamUrl ?? embedUrl ?? null,
        watchEnabled: s.watchEnabled !== false,
        downloadEnabled: s.downloadEnabled !== false,
        status: s.status === 'disabled' ? 'disabled' : 'active',
        fileSizeBytes: Number(s.fileSizeBytes || 0),
        fileSizeLabel: s.fileSizeLabel || '0 MB',
        videoFormat,
        language: s.language || 'Original',
        audioQuality: s.audioQuality || 'AAC 2.0',
        isDefault: Boolean(s.isDefault),
        priority: Number.isFinite(Number(s.priority)) ? Number(s.priority) : (idx + 1) * 10,
        uploadedAt: s.uploadedAt || now,
      };
    });
  }
  if (legacyUrl && legacyUrl.trim()) {
    const clean = legacyUrl.trim();
    const inferred = inferCategoryAndFormat(undefined, clean.startsWith('/uploads/') ? 'upload' : 'url', clean);
    return [
      {
        id: `src-legacy-720p`,
        resolution: '720p',
        sourceType: clean.startsWith('/uploads/') || clean.startsWith('private://') ? 'upload' : 'url',
        sourceCategory: inferred.sourceCategory,
        sourceLabel: `720p ${inferred.sourceCategory.toUpperCase()}`,
        providerName: 'Primary Stream',
        storageKey: null,
        externalUrl: clean,
        streamUrl: clean,
        downloadUrl: ['mp4', 'webm', 'mkv'].includes(inferred.videoFormat) ? clean : null,
        embedUrl: null,
        fileName: `${clean.split('/').pop() || 'stream.mp4'}`,
        fileSizeBytes: 850 * 1024 * 1024,
        fileSizeLabel: '850 MB',
        videoFormat: inferred.videoFormat,
        language: 'Original',
        audioQuality: 'AAC 2.0',
        status: 'active',
        watchEnabled: true,
        downloadEnabled: true,
        isDefault: true,
        priority: 10,
        uploadedAt: now,
      },
    ];
  }
  return [];
}

function enrichMovieRecord(m: CatalogMovie, idx: number, now: string): CatalogMovie {
  const status = m.status || (m.isPublished === false ? 'draft' : 'published');
  const defaultRules = createDefaultResolutionRules();
  const mergedRules: Partial<ResolutionAccessMap> = {};
  for (const res of VIDEO_RESOLUTIONS) {
    if (m.resolutionAccess?.[res]) {
      mergedRules[res] = { ...m.resolutionAccess[res]! };
    } else if (m.isPremium && (res === '1080p' || res === '1440p' || res === '2160p')) {
      mergedRules[res] = defaultRules[res];
    }
  }
  const subtitles = Array.isArray(m.subtitles)
    ? m.subtitles
    : m.subtitleUrl
      ? [{ id: 'sub-1', language: 'en', label: 'English', url: m.subtitleUrl }]
      : [];

  return {
    ...m,
    dbId: m.dbId || idx + 1,
    originalTitle: m.originalTitle || m.title,
    shortDescription: m.shortDescription || m.synopsis.slice(0, 140),
    releaseDate: m.releaseDate || (m.year ? `${m.year}-01-15` : ''),
    runtimeMinutes: m.runtimeMinutes || 120,
    ageRating: m.ageRating || 'UA 16+',
    imdbRating: m.imdbRating || m.rating,
    tmdbId: m.tmdbId || '',
    movieLanguage: m.movieLanguage || m.languages,
    subtitleLanguages: m.subtitleLanguages || 'English · Hindi',
    countryOfOrigin: m.countryOfOrigin || '',
    productionCompany:
      m.productionCompany && m.productionCompany !== 'CinaMax Originals'
        ? m.productionCompany
        : 'CinaStar Originals',
    categorySlug: m.categorySlug || 'movies',
    categoryName: m.categoryName || 'Movies',
    director: m.director || '',
    cast: m.cast && m.cast.length > 0 ? m.cast : [],
    tags: m.tags && m.tags.length > 0 ? m.tags : [m.genres[0] || 'Cinema', ...(m.year ? [m.year] : []), '4K'],
    isTrending: typeof m.isTrending === 'boolean' ? m.isTrending : idx < 2,
    isRecommended: typeof m.isRecommended === 'boolean' ? m.isRecommended : idx >= 1,
    isLatestRelease: typeof m.isLatestRelease === 'boolean' ? m.isLatestRelease : idx < 3,
    status,
    scheduledAt: m.scheduledAt ?? null,
    isPublished: status === 'published',
    downloadsEnabled: m.downloadsEnabled !== false,
    trailerUrl: m.trailerUrl ?? null,
    seoTitle: m.seoTitle || '',
    seoDescription: m.seoDescription || '',
    seoKeywords: m.seoKeywords || '',
    defaultQuality: m.defaultQuality && (m.defaultQuality === 'auto' || VIDEO_RESOLUTIONS.includes(m.defaultQuality))
      ? m.defaultQuality
      : 'auto',
    videoSources: hydrateVideoSources(m.videoSources, m.videoSourceUrl, now),
    subtitles,
    resolutionAccess: Object.keys(mergedRules).length > 0 ? mergedRules : m.resolutionAccess,
    viewCount: Number(m.viewCount || 0),
    watchSecondsTotal: Number(m.watchSecondsTotal || 0),
    downloadCount: Number(m.downloadCount || 0),
    screenshots: m.screenshots && m.screenshots.length > 0 ? m.screenshots : m.gallery || [],
    importSource: m.importSource || 'manual',
    manuallyEdited: Boolean(m.manuallyEdited),
    csvRecordId: m.csvRecordId ?? null,
    movieDetailUrl: m.movieDetailUrl ?? null,
    metadataVerification: m.metadataVerification ?? null,
    posterSearchLinks: Array.isArray(m.posterSearchLinks) ? m.posterSearchLinks : [],
    createdAt: m.createdAt || now,
    updatedAt: m.updatedAt || now,
    deletedAt: m.deletedAt || null,
  };
}

function enrichSeriesRecord(s: CatalogSeries, now: string): CatalogSeries {
  return {
    ...s,
    downloadsEnabled: s.downloadsEnabled !== false,
    autoplayNext: s.autoplayNext !== false,
    trailerUrl: s.trailerUrl ?? null,
    categorySlug: s.categorySlug || 'web-series',
    language: s.language || 'Hindi · English',
    countryOfOrigin: s.countryOfOrigin || 'India',
    createdAt: s.createdAt || now,
    updatedAt: s.updatedAt || now,
    seasons: (s.seasons || []).map((season) => ({
      ...season,
      episodes: (season.episodes || []).map((ep) => ({
        ...ep,
        isPublished: ep.isPublished !== false,
        isPremium: Boolean(ep.isPremium ?? s.isPremium),
        downloadsEnabled: ep.downloadsEnabled !== false,
        videoSources: hydrateVideoSources(ep.videoSources, ep.videoSourceUrl, now),
        subtitles: Array.isArray(ep.subtitles)
          ? ep.subtitles
          : ep.subtitleUrl
            ? [{ id: `sub-${ep.code}`, language: 'en', label: 'English', url: ep.subtitleUrl }]
            : [],
        viewCount: Number(ep.viewCount || 0),
        downloadCount: Number(ep.downloadCount || 0),
      })),
    })),
  };
}

function createInitialState(): DatabaseState {
  const now = new Date().toISOString();
  const movies: CatalogMovie[] = INITIAL_MOVIES.map((m, idx) =>
    enrichMovieRecord(
      {
        ...m,
        isPremium: idx === 0,
        isPublished: true,
        status: 'published',
        videoSourceUrl: '',
        subtitleUrl: '',
        downloadsEnabled: true,
        viewCount: 120 + (INITIAL_MOVIES.length - idx) * 45,
        watchSecondsTotal: 45000 + idx * 9000,
        downloadCount: 24 + idx * 8,
      },
      idx,
      now,
    ),
  );
  const series: CatalogSeries[] = INITIAL_SERIES.map((s, idx) =>
    enrichSeriesRecord(
      {
        ...s,
        isFeatured: idx === 0,
        isPremium: idx === 0,
        isPublished: true,
      },
      now,
    ),
  );

  return {
    nextIds: {
      user: 1,
      session: 1,
      refreshToken: 1,
      deposit: 1,
      walletTx: 1,
      subscription: 1,
      plan: 4,
      notification: 1,
      ticket: 2,
      adminLog: 1,
      securityLog: 1,
      resetToken: 1,
      category: 5,
      genre: 11,
      downloadHistory: 1,
      storageLog: 1,
      maintenanceLog: 1,
      webhookEvent: 1,
      paymentTransaction: 1,
      subscriptionHistory: 1,
      offerRedemption: 1,
      adminNotification: 1,
      notificationEvent: 1,
      withdrawal: 1,
      disclaimerAcceptance: 1,
    },
    users: [],
    sessions: [],
    refreshTokens: [],
    userMfa: [],
    loginAttempts: [],
    resetTokens: [],
    categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
    genres: DEFAULT_GENRES.map((g) => ({ ...g })),
    movies,
    series,
    globalResolutionSettings: createDefaultGlobalResolutionSettings(),
    storageSettings: createDefaultStorageSettings(),
    uploadSessions: [],
    storageLogs: [],
    downloadHistory: [],
    currencies: createDefaultCurrencies(),
    exchangeRates: createDefaultExchangeRates(now),
    paymentControls: createDefaultPaymentControls(now),
    paymentWebhookEvents: [],
    paymentMethods: [
      {
        id: 1,
        methodType: 'bank',
        displayName: 'Bank Account Transfer',
        bankName: 'Configure Bank Name in Admin',
        accountHolder: 'Configure Account Holder',
        accountNumber: 'Configure Account Number',
        iban: null,
        qrImageUrl: null,
        merchantLabel: 'CinaStar Treasury',
        instructions:
          'Transfer your exact deposit amount using your generated reference code in the bank remark, then submit the transaction ID and receipt image.',
        minAmount: 5,
        maxAmount: 5000,
        isActive: true,
      },
      {
        id: 2,
        methodType: 'iban',
        displayName: 'International IBAN Transfer',
        bankName: 'Configure Wire Bank in Admin',
        accountHolder: 'Configure Beneficiary Name',
        accountNumber: null,
        iban: 'Configure IBAN in Admin',
        qrImageUrl: null,
        merchantLabel: 'CinaStar International Wire',
        instructions:
          'Send an IBAN wire transfer including your deposit reference code and upload the transfer confirmation screenshot.',
        minAmount: 10,
        maxAmount: 10000,
        isActive: true,
      },
      {
        id: 3,
        methodType: 'qr',
        displayName: 'QR Code Instant Payment',
        bankName: null,
        accountHolder: null,
        accountNumber: null,
        iban: null,
        qrImageUrl: null,
        merchantLabel: 'CinaStar QR Merchant',
        instructions:
          'Scan the official QR code configured by the platform administrator, enter the exact amount and reference code, and upload your receipt.',
        minAmount: 5,
        maxAmount: 2500,
        isActive: true,
      },
      {
        id: 4,
        methodType: 'binance_pay',
        displayName: 'Binance Pay',
        bankName: null,
        accountHolder: null,
        accountNumber: null,
        iban: null,
        qrImageUrl: null,
        merchantLabel: 'Binance Pay Merchant v2',
        instructions:
          'Checkout via Binance Pay Merchant API. Instant credit occurs only after server-verified HMAC webhook confirmation.',
        minAmount: 5,
        maxAmount: 10000,
        isActive: true,
      },
    ],
    deposits: [],
    withdrawalRequests: [],
    transactions: [],
    paymentTransactions: [],
    plans: [
      {
        id: 1,
        slug: 'cinephile-monthly',
        name: 'CinaStar Premium Monthly',
        description: 'Full 4K UHD Dolby streaming across all movies and original web series.',
        price: 9.99,
        discountPercent: 0,
        durationDays: 30,
        billingInterval: 'monthly',
        qualityLimit: '4K UHD',
        allowedResolutions: ['240p', '360p', '480p', '720p', '1080p', '1440p', '2160p'],
        allowDownloads: true,
        maxDevices: 2,
        features: ['4K UHD + Dolby Audio', '2 Simultaneous Streams', 'Early Episode Access', 'Offline Downloads Included'],
        promoBadge: 'Popular',
        isFeatured: true,
        isVisible: true,
        adFree: true,
        prioritySupport: false,
        exclusiveContentAccess: true,
        isActive: true,
      },
      {
        id: 2,
        slug: 'studio-quarterly',
        name: 'Studio Pass Quarterly',
        description: '90-day unrestricted catalog access with priority request queue.',
        price: 24.99,
        discountPercent: 15,
        durationDays: 90,
        billingInterval: 'quarterly',
        qualityLimit: '4K UHD',
        allowedResolutions: ['240p', '360p', '480p', '720p', '1080p', '1440p', '2160p'],
        allowDownloads: true,
        maxDevices: 4,
        features: ['4K UHD + HDR10', '4 Simultaneous Streams', '15% Quarterly Savings', 'Unlimited 4K Downloads'],
        promoBadge: 'Best Value',
        isFeatured: true,
        isVisible: true,
        adFree: true,
        prioritySupport: true,
        exclusiveContentAccess: true,
        isActive: true,
      },
      {
        id: 3,
        slug: 'annual-vault',
        name: 'Annual Cinema Vault',
        description: 'Full year membership with maximum savings and archival gallery downloads.',
        price: 89.99,
        discountPercent: 25,
        durationDays: 365,
        billingInterval: 'yearly',
        qualityLimit: '4K UHD',
        allowedResolutions: ['240p', '360p', '480p', '720p', '1080p', '1440p', '2160p'],
        allowDownloads: true,
        maxDevices: 5,
        features: ['4K UHD Master Streams', '5 Simultaneous Streams', '25% Annual Savings', 'Priority Support'],
        promoBadge: 'Save 25%',
        isFeatured: false,
        isVisible: true,
        adFree: true,
        prioritySupport: true,
        exclusiveContentAccess: true,
        isActive: true,
      },
    ],
    promotionalOffers: [],
    promoCoupons: [],
    subscriptions: [],
    subscriptionHistory: [],
    offerRedemptions: [],
    notifications: [],
    adminNotifications: [],
    notificationEvents: [],
    tickets: [
      {
        id: 1,
        userId: null,
        contactName: 'Editorial Curations',
        contactEmail: 'curations@cinastar.studio',
        subject: 'Deccan Express — Title Request',
        message: 'Please add 4K UHD master and production still frames.',
        ticketType: 'title_request',
        status: 'open',
        adminReply: null,
        createdAt: now,
        updatedAt: now,
      },
    ],
    trashItems: [],
    trashSettings: createDefaultTrashSettings(),
    chatbotSettings: createDefaultChatbotSettings(now),
    chatbotLogs: [],
    liveChats: [],
    cannedReplies: createDefaultCannedReplies(),
    maintenance: createDefaultMaintenanceSettings(now),
    maintenanceLogs: [],
    appUpdates: createDefaultAppUpdates(now),
    csvImportBatches: [],
    apkReleases: [],
    appDownloadConfig: createDefaultAppDownloadConfig(now),
    announcementBars: [],
    sitePopups: [],
    disclaimerSettings: createDefaultDisclaimerSettings(now),
    userDisclaimerAcceptances: [],
    customCssSettings: createDefaultCustomCssSettings(now),
    customCssVersions: [],
    analyticsSettings: createDefaultAnalyticsSettings(now),
    website: {
      siteName: 'CinaStar',
      tagline: 'Discover Movies, Web Series & Anime',
      logoUrl: null,
      faviconUrl: '/favicon.svg',
      primaryColor: '#F5C518',
      secondaryColor: '#D97706',
      heroTitle: 'Midnight in Mumbai',
      heroSubtitle:
        "During a relentless monsoon blackout, a veteran cyber-forensics detective races across Mumbai's underbelly to untangle an encrypted financial conspiracy before dawn.",
      announcementEnabled: false,
      announcementText: '',
      contactEmail: 'support@cinastar.studio',
      contactPhone: '+1 (555) 014-8900',
      contactAddress: 'CinaStar Digital Studio, 420 Harbor Exchange',
      socialLinks: {
        youtube: 'https://youtube.com',
        instagram: 'https://instagram.com',
        x: 'https://x.com',
      },
      footerText: 'CinaStar Studio. All rights reserved.',
      aboutContent:
        'CinaStar is a curated digital cinema and original web-series streaming platform featuring high-resolution production stills, episodic archives, wallet-backed memberships, and Android mobile delivery.',
      privacyContent:
        'We collect only the account, wallet transaction, and playback preference data required to operate CinaStar securely. Passwords are stored exclusively using salted cryptographic hashes, and payment proofs are restricted to authorized finance administrators.',
      termsContent:
        'Access to CinaStar catalog previews and Premium 4K streams is governed by your active account standing and subscription plan. Automated scraping, credential sharing beyond plan limits, or unauthorized redistribution is prohibited.',
      cookieContent:
        'CinaStar uses essential HTTP-only session cookies for secure authentication and stores consent preferences cleanly. Advertising cookies load only when explicitly enabled in AdSense compliance settings and consented to by the visitor.',
      dmcaContent:
        'Rights holders may submit formal copyright takedown notices via our Contact / DMCA form specifying the exact title URL, copyright registration details, and authorized contact email.',
      maintenanceMode: false,
      allowedEmbedDomains: [...DEFAULT_ALLOWED_EMBED_DOMAINS],
    },
    seo: {
      siteTitle: 'CinaStar — Premium Movie Streaming & Android Platform',
      metaDescription:
        'Curated 4K UHD cinema, action thrillers, and original web series on web and the CinaStar Android app.',
      canonicalBaseUrl: 'https://cinastar.studio',
      ogImageUrl: null,
      defaultQualityTier: '4K UHD · Dolby',
      webpQuality: 86,
      robotsAllowIndexing: true,
      keywords: 'CinaStar, movies, web series, 4K streaming, Android cinema app',
      moviesTitle: 'Movies Catalog — CinaStar',
      moviesDescription: 'Browse curated HD & 4K feature films available to stream and download on CinaStar.',
      seriesTitle: 'Web Series — CinaStar',
      seriesDescription: 'Explore episodic original drama and thriller web series on CinaStar.',
      categoriesTitle: 'Genres & Categories — CinaStar',
      categoriesDescription: 'Discover movies and series organized by genre and curated collections.',
      appTitle: 'Get CinaStar Android App & APK',
      appDescription: 'Scan the dynamic QR code or download the official CinaStar Android APK.',
      robotsCustomRules: '',
      organizationName: 'CinaStar',
      organizationLogoUrl: '/favicon.svg',
      googleVerificationMeta: '',
      googleVerificationFileName: '',
      googleVerificationFileContent: '',
      bingVerificationMeta: '',
      bingIndexNowKey: '',
    },
    ads: [
      {
        slotKey: 'home_mid_banner',
        slotName: 'Homepage Mid-Feed Banner',
        adsensePublisherId: null,
        adUnitId: null,
        customMarkup: null,
        isEnabled: false,
      },
      {
        slotKey: 'detail_sidebar',
        slotName: 'Detail Page Below Gallery Slot',
        adsensePublisherId: null,
        adUnitId: null,
        customMarkup: null,
        isEnabled: false,
      },
      {
        slotKey: 'series_below_episodes',
        slotName: 'Web Series Episodes Footer Slot',
        adsensePublisherId: null,
        adUnitId: null,
        customMarkup: null,
        isEnabled: false,
      },
    ],
    adminLogs: [],
    securityLogs: [],
  };
}

let cachedState: DatabaseState | null = null;

export function getStore(): DatabaseState {
  if (cachedState) return cachedState;
  fs.mkdirSync(STORAGE_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw) as DatabaseState;
      const now = new Date().toISOString();
      if (!Array.isArray(parsed.categories) || parsed.categories.length === 0) {
        parsed.categories = DEFAULT_CATEGORIES.map((c) => ({ ...c }));
      }
      if (!Array.isArray(parsed.genres) || parsed.genres.length === 0) {
        parsed.genres = DEFAULT_GENRES.map((g) => ({ ...g }));
      }
      if (!parsed.nextIds.category) parsed.nextIds.category = parsed.categories.length + 1;
      if (!parsed.nextIds.genre) parsed.nextIds.genre = parsed.genres.length + 1;
      if (!parsed.nextIds.downloadHistory) parsed.nextIds.downloadHistory = 1;
      if (!parsed.nextIds.storageLog) parsed.nextIds.storageLog = 1;
      if (!parsed.nextIds.refreshToken) parsed.nextIds.refreshToken = 1;
      if (!parsed.nextIds.maintenanceLog) parsed.nextIds.maintenanceLog = 1;
      if (!parsed.nextIds.webhookEvent) parsed.nextIds.webhookEvent = 1;
      if (!parsed.nextIds.paymentTransaction) parsed.nextIds.paymentTransaction = 1;
      if (!parsed.nextIds.subscriptionHistory) parsed.nextIds.subscriptionHistory = 1;
      if (!parsed.nextIds.offerRedemption) parsed.nextIds.offerRedemption = 1;
      if (!parsed.nextIds.adminNotification) parsed.nextIds.adminNotification = 1;
      if (!parsed.nextIds.notificationEvent) parsed.nextIds.notificationEvent = 1;
      if (!parsed.nextIds.withdrawal) parsed.nextIds.withdrawal = 1;
      if (!parsed.nextIds.disclaimerAcceptance) parsed.nextIds.disclaimerAcceptance = 1;
      if (!Array.isArray(parsed.refreshTokens)) parsed.refreshTokens = [];
      if (!Array.isArray(parsed.userMfa)) parsed.userMfa = [];
      if (!Array.isArray(parsed.paymentWebhookEvents)) parsed.paymentWebhookEvents = [];
      if (!Array.isArray(parsed.paymentTransactions)) parsed.paymentTransactions = [];
      if (!Array.isArray(parsed.withdrawalRequests)) parsed.withdrawalRequests = [];
      if (!Array.isArray(parsed.promotionalOffers)) parsed.promotionalOffers = [];
      if (!Array.isArray(parsed.promoCoupons)) parsed.promoCoupons = [];
      if (!Array.isArray(parsed.subscriptionHistory)) parsed.subscriptionHistory = [];
      if (!Array.isArray(parsed.offerRedemptions)) parsed.offerRedemptions = [];
      if (!Array.isArray(parsed.adminNotifications)) parsed.adminNotifications = [];
      if (!Array.isArray(parsed.notificationEvents)) parsed.notificationEvents = [];
      if (!Array.isArray(parsed.announcementBars)) parsed.announcementBars = [];
      if (!Array.isArray(parsed.sitePopups)) parsed.sitePopups = [];
      if (!parsed.disclaimerSettings) parsed.disclaimerSettings = createDefaultDisclaimerSettings(now);
      if (!Array.isArray(parsed.userDisclaimerAcceptances)) parsed.userDisclaimerAcceptances = [];
      if (!parsed.customCssSettings) parsed.customCssSettings = createDefaultCustomCssSettings(now);
      if (!Array.isArray(parsed.customCssVersions)) parsed.customCssVersions = [];
      if (!parsed.analyticsSettings) parsed.analyticsSettings = createDefaultAnalyticsSettings(now);
      if (!Array.isArray(parsed.currencies) || parsed.currencies.length === 0) {
        parsed.currencies = createDefaultCurrencies();
      }
      if (!parsed.exchangeRates || !parsed.exchangeRates.USD) {
        parsed.exchangeRates = createDefaultExchangeRates(now);
      } else {
        const defRates = createDefaultExchangeRates(now);
        parsed.exchangeRates = {
          USD: parsed.exchangeRates.USD || defRates.USD,
          PKR: parsed.exchangeRates.PKR || defRates.PKR,
          INR: parsed.exchangeRates.INR || defRates.INR,
        };
      }
      if (!parsed.paymentControls) {
        parsed.paymentControls = createDefaultPaymentControls(now);
      } else {
        parsed.paymentControls = {
          ...createDefaultPaymentControls(now),
          ...parsed.paymentControls,
        };
      }
      if (!Array.isArray(parsed.trashItems)) parsed.trashItems = [];
      if (!parsed.trashSettings) parsed.trashSettings = createDefaultTrashSettings();
      if (!parsed.chatbotSettings) {
        parsed.chatbotSettings = createDefaultChatbotSettings(now);
      } else {
        const defBot = createDefaultChatbotSettings(now);
        parsed.chatbotSettings = {
          ...defBot,
          ...parsed.chatbotSettings,
          geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()),
          modelName: 'gemini-4-hydrogen',
          faqs: Array.isArray(parsed.chatbotSettings.faqs) ? parsed.chatbotSettings.faqs : defBot.faqs,
        };
      }
      if (!Array.isArray(parsed.chatbotLogs)) parsed.chatbotLogs = [];
      if (!Array.isArray(parsed.liveChats)) parsed.liveChats = [];
      if (!Array.isArray(parsed.cannedReplies) || parsed.cannedReplies.length === 0) {
        parsed.cannedReplies = createDefaultCannedReplies();
      }
      if (!parsed.maintenance) {
        parsed.maintenance = createDefaultMaintenanceSettings(now);
      } else {
        parsed.maintenance = {
          ...createDefaultMaintenanceSettings(now),
          ...parsed.maintenance,
        };
      }
      if (!Array.isArray(parsed.maintenanceLogs)) parsed.maintenanceLogs = [];
      if (!parsed.appUpdates) parsed.appUpdates = createDefaultAppUpdates(now);
      if (!Array.isArray(parsed.csvImportBatches)) parsed.csvImportBatches = [];
      if (!Array.isArray(parsed.apkReleases)) parsed.apkReleases = [];
      if (!parsed.appDownloadConfig) parsed.appDownloadConfig = createDefaultAppDownloadConfig(now);
      if (!parsed.globalResolutionSettings || !parsed.globalResolutionSettings.rules) {
        parsed.globalResolutionSettings = createDefaultGlobalResolutionSettings();
      } else {
        const defaults = createDefaultResolutionRules();
        for (const res of VIDEO_RESOLUTIONS) {
          if (!parsed.globalResolutionSettings.rules[res]) {
            parsed.globalResolutionSettings.rules[res] = defaults[res];
          }
        }
        if (typeof parsed.globalResolutionSettings.downloadsGlobalEnabled !== 'boolean') {
          parsed.globalResolutionSettings.downloadsGlobalEnabled = true;
        }
      }
      if (!parsed.storageSettings) {
        parsed.storageSettings = createDefaultStorageSettings();
      } else {
        const defStorage = createDefaultStorageSettings();
        parsed.storageSettings = {
          ...defStorage,
          ...parsed.storageSettings,
          s3: { ...defStorage.s3, ...(parsed.storageSettings.s3 || {}) },
        };
      }
      if (!Array.isArray(parsed.uploadSessions)) parsed.uploadSessions = [];
      if (!Array.isArray(parsed.storageLogs)) parsed.storageLogs = [];
      if (!Array.isArray(parsed.downloadHistory)) parsed.downloadHistory = [];
      const rebrandText = (v?: string | null): string =>
        String(v || '')
          .replace(/CinaMax/g, 'CinaStar')
          .replace(/cinamax\.studio/gi, 'cinastar.studio')
          .replace(/cinamax/g, 'cinastar');

      parsed.plans = (parsed.plans || []).map((p) => ({
        ...p,
        name: p.name && p.name.includes('CinaMax') ? rebrandText(p.name) : p.name,
        allowedResolutions:
          Array.isArray(p.allowedResolutions) && p.allowedResolutions.length > 0
            ? p.allowedResolutions
            : [...VIDEO_RESOLUTIONS],
        allowDownloads: p.allowDownloads !== false,
      }));
      parsed.paymentMethods = (parsed.paymentMethods || []).map((m) => ({
        ...m,
        merchantLabel: m.merchantLabel && m.merchantLabel.includes('CinaMax') ? rebrandText(m.merchantLabel) : m.merchantLabel,
        minAmount: Math.min(m.minAmount, 0.01),
      }));
      parsed.movies = (parsed.movies || []).map((m, idx) => enrichMovieRecord(m, idx, now));
      parsed.series = (parsed.series || []).map((s) => enrichSeriesRecord(s, now));
      if (parsed.website) {
        if (!parsed.website.siteName || parsed.website.siteName === 'CinaMax') {
          parsed.website.siteName = 'CinaStar';
        }
        if (parsed.website.primaryColor === '#89CEFF') parsed.website.primaryColor = '#F5C518';
        if (parsed.website.secondaryColor === '#0EA5E9') parsed.website.secondaryColor = '#D97706';
        if (!parsed.website.faviconUrl) parsed.website.faviconUrl = '/favicon.svg';
        if (parsed.website.contactEmail === 'support@cinamax.studio') parsed.website.contactEmail = 'support@cinastar.studio';
        if (parsed.website.contactAddress?.includes('CinaMax')) parsed.website.contactAddress = rebrandText(parsed.website.contactAddress);
        if (parsed.website.footerText?.includes('CinaMax')) parsed.website.footerText = rebrandText(parsed.website.footerText);
        if (parsed.website.aboutContent?.includes('CinaMax')) parsed.website.aboutContent = rebrandText(parsed.website.aboutContent);
        if (parsed.website.privacyContent?.includes('CinaMax')) parsed.website.privacyContent = rebrandText(parsed.website.privacyContent);
        if (parsed.website.termsContent?.includes('CinaMax')) parsed.website.termsContent = rebrandText(parsed.website.termsContent);
        if (parsed.website.cookieContent?.includes('CinaMax')) parsed.website.cookieContent = rebrandText(parsed.website.cookieContent);
        parsed.website.announcementEnabled = Boolean(parsed.website.announcementEnabled);
        parsed.website.announcementText = parsed.website.announcementText || '';
        if (!Array.isArray(parsed.website.allowedEmbedDomains) || parsed.website.allowedEmbedDomains.length === 0) {
          parsed.website.allowedEmbedDomains = [...DEFAULT_ALLOWED_EMBED_DOMAINS];
        }
      }
      if (parsed.seo) {
        if (parsed.seo.siteTitle?.includes('CinaMax')) parsed.seo.siteTitle = rebrandText(parsed.seo.siteTitle);
        if (parsed.seo.canonicalBaseUrl === 'https://cinamax.studio') parsed.seo.canonicalBaseUrl = 'https://cinastar.studio';
        parsed.seo = {
          keywords: 'CinaStar, movies, web series, 4K streaming, Android cinema app',
          moviesTitle: 'Movies Catalog — CinaStar',
          moviesDescription: 'Browse curated HD & 4K feature films available to stream and download on CinaStar.',
          seriesTitle: 'Web Series — CinaStar',
          seriesDescription: 'Explore episodic original drama and thriller web series on CinaStar.',
          categoriesTitle: 'Genres & Categories — CinaStar',
          categoriesDescription: 'Discover movies and series organized by genre and curated collections.',
          appTitle: 'Get CinaStar Android App & APK',
          appDescription: 'Scan the dynamic QR code or download the official CinaStar Android APK.',
          robotsCustomRules: '',
          organizationName: 'CinaStar',
          organizationLogoUrl: '/favicon.svg',
          googleVerificationMeta: '',
          googleVerificationFileName: '',
          googleVerificationFileContent: '',
          bingVerificationMeta: '',
          bingIndexNowKey: '',
          ...parsed.seo,
        };
      }
      if (parsed.chatbotSettings) {
        if (parsed.chatbotSettings.assistantName?.includes('CinaMax')) parsed.chatbotSettings.assistantName = rebrandText(parsed.chatbotSettings.assistantName);
        if (parsed.chatbotSettings.welcomeMessage?.includes('CinaMax')) parsed.chatbotSettings.welcomeMessage = rebrandText(parsed.chatbotSettings.welcomeMessage);
        if (parsed.chatbotSettings.systemInstructions?.includes('CinaMax')) parsed.chatbotSettings.systemInstructions = rebrandText(parsed.chatbotSettings.systemInstructions);
      }
      if (Array.isArray(parsed.cannedReplies)) {
        parsed.cannedReplies = parsed.cannedReplies.map((r) => ({
          ...r,
          body: r.body?.includes('CinaMax') ? rebrandText(r.body) : r.body,
        }));
      }
      if (parsed.maintenance) {
        if (parsed.maintenance.message?.includes('CinaMax')) parsed.maintenance.message = rebrandText(parsed.maintenance.message);
        if (parsed.maintenance.contactEmail === 'support@cinamax.studio') parsed.maintenance.contactEmail = 'support@cinastar.studio';
      }
      cachedState = parsed;
      return cachedState;
    } catch {
      // Fallback to fresh initial state if corrupted
    }
  }
  cachedState = createInitialState();
  saveStore();
  return cachedState;
}

export function saveStore(): void {
  if (!cachedState) return;
  fs.mkdirSync(STORAGE_DIR, { recursive: true });
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(cachedState, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}
