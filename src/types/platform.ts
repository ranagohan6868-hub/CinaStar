import { MovieItem, SeriesItem } from './catalog';

export type UserRoleSlug =
  | 'super_admin'
  | 'admin'
  | 'moderator'
  | 'support_agent'
  | 'premium_user'
  | 'standard_user';

export type AccountStatus = 'active' | 'suspended' | 'banned';

export type AdminPermissionSlug =
  | 'upload_movies'
  | 'edit_movies'
  | 'delete_movies'
  | 'manage_users'
  | 'change_user_roles'
  | 'manage_plans'
  | 'manage_payments'
  | 'manage_wallets'
  | 'manage_currencies'
  | 'manage_downloads'
  | 'manage_trash'
  | 'manage_support_chat'
  | 'manage_chatbot'
  | 'manage_website_settings'
  | 'manage_maintenance'
  | 'access_analytics'
  | 'manage_seo'
  | 'manage_ads';

export const VIDEO_RESOLUTIONS = ['240p', '360p', '480p', '720p', '1080p', '1440p', '2160p'] as const;
export type VideoResolution = (typeof VIDEO_RESOLUTIONS)[number];

export type ResolutionAccessLevel = 'free' | 'premium';
export type DownloadAccessLevel = 'free' | 'premium' | 'disabled';

export interface ResolutionAccessRule {
  watchAccess: ResolutionAccessLevel;
  downloadAccess: DownloadAccessLevel;
}

export type ResolutionAccessMap = Record<VideoResolution, ResolutionAccessRule>;

export interface GlobalResolutionSettings {
  downloadsGlobalEnabled: boolean;
  rules: ResolutionAccessMap;
  updatedAt?: string;
}

export type VideoSourceFormat = 'mp4' | 'webm' | 'mkv' | 'mov' | 'avi' | 'm4v' | 'm3u8' | 'mpd' | 'embed';
export type VideoSourceCategory = 'mp4' | 'hls' | 'dash' | 'embed';

export interface VideoSourceItem {
  id: string;
  resolution: VideoResolution;
  sourceType: 'upload' | 'url' | 'embed';
  sourceCategory?: VideoSourceCategory;
  sourceLabel?: string;
  providerName?: string;
  storageProvider?: 'local' | 's3' | 'external';
  storageKey?: string | null;
  s3Key?: string | null;
  externalUrl?: string | null;
  streamUrl?: string | null;
  downloadUrl?: string | null;
  embedUrl?: string | null;
  fileName?: string | null;
  fileSizeBytes: number;
  fileSizeLabel: string;
  videoFormat: VideoSourceFormat;
  language: string;
  audioQuality: string;
  status: 'active' | 'disabled';
  watchEnabled: boolean;
  downloadEnabled: boolean;
  isDefault?: boolean;
  priority?: number;
  uploadedAt: string;
}

export interface SubtitleTrackItem {
  id: string;
  language: string;
  label: string;
  url: string;
}

export interface ResolvedSourceAccess {
  resolution: VideoResolution;
  sourceId: string;
  sourceType: 'upload' | 'url' | 'embed';
  sourceCategory: VideoSourceCategory;
  sourceLabel: string;
  providerName: string;
  fileSizeBytes: number;
  fileSizeLabel: string;
  videoFormat: string;
  mimeType: string;
  language: string;
  audioQuality: string;
  priority: number;
  isDefault: boolean;
  hasDownloadUrl: boolean;
  embedAllowed: boolean;
  watchAccessRule: ResolutionAccessLevel;
  downloadAccessRule: DownloadAccessLevel;
  watchAllowed: boolean;
  downloadAllowed: boolean;
  lockReason: string | null;
}

export interface CatalogAccessSummary {
  targetType: 'movie' | 'series';
  targetId: string;
  slug: string;
  episodeCode: string | null;
  title: string;
  year?: string;
  duration?: string;
  languages?: string;
  rating?: string;
  synopsis?: string;
  posterUrl?: string | null;
  backdropUrl?: string | null;
  trailerUrl: string | null;
  defaultQuality?: VideoResolution | 'auto';
  allowedEmbedDomains?: string[];
  downloadsEnabled: boolean;
  resumePositionSec: number;
  durationSec: number;
  subtitles: SubtitleTrackItem[];
  resolutions: ResolvedSourceAccess[];
}

export interface AuthorizedPlaybackSource {
  sourceId: string;
  resolution: VideoResolution;
  sourceType: 'upload' | 'url' | 'embed';
  sourceCategory: VideoSourceCategory;
  videoFormat: string;
  mimeType: string;
  sourceLabel: string;
  providerName: string;
  language: string;
  audioQuality: string;
  streamUrl: string | null;
  embedUrl: string | null;
  isDefault: boolean;
  priority: number;
}

export interface SourceTestResult {
  ok: boolean;
  playable: boolean;
  sourceCategory: VideoSourceCategory;
  httpStatus?: number | null;
  contentType?: string | null;
  contentLength?: number | null;
  acceptRanges?: boolean;
  corsHeader?: string | null;
  message: string;
  warnings?: string[];
}

export interface DownloadHistoryEntry {
  id: number;
  userId: number | null;
  userEmail: string | null;
  targetType: 'movie' | 'series';
  targetId: string;
  episodeCode: string | null;
  title: string;
  resolution: VideoResolution;
  fileSizeLabel: string;
  accessUsed: 'free' | 'premium' | 'admin';
  ipAddress: string;
  downloadedAt: string;
}

export interface WalletSummary {
  availableBalance: number;
  pendingBalance: number;
  totalDeposited: number;
  currency: string;
}

export interface ActiveSubscriptionSummary {
  id: number;
  planId: number;
  planName: string;
  planSlug: string;
  qualityLimit: string;
  allowedResolutions?: VideoResolution[];
  allowDownloads?: boolean;
  maxDevices: number;
  status?: 'active' | 'suspended' | 'expired' | 'cancelled';
  offerId?: string | null;
  offerTitle?: string | null;
  couponCode?: string | null;
  startsAt: string;
  expiresAt: string;
}

export interface AuthUser {
  id: number;
  uuid: string;
  fullName: string;
  email: string;
  avatarUrl: string | null;
  role: UserRoleSlug;
  roleLabel: string;
  permissions: AdminPermissionSlug[];
  explicitPermissions?: Partial<Record<AdminPermissionSlug, boolean | null>>;
  status: AccountStatus;
  mustChangePassword: boolean;
  preferredQuality: '4K UHD' | '1080p FHD' | '720p HD';
  preferredAudio: string;
  preferredCurrency?: SupportedCurrencyCode;
  countryCode?: string | null;
  subtitlesDefault: boolean;
  autoplayNext: boolean;
  mfaEnabled?: boolean;
  lastLoginAt: string | null;
  lastLoginIp: string | null;
  createdAt: string;
  currentSessionId?: number | null;
  wallet: WalletSummary;
  activeSubscription: ActiveSubscriptionSummary | null;
}

export type PlanBillingInterval =
  | 'weekly'
  | 'monthly'
  | 'quarterly'
  | 'half_yearly'
  | 'yearly'
  | 'lifetime'
  | 'custom';

export interface SubscriptionPlan {
  id: number;
  slug: string;
  name: string;
  description: string;
  price: number;
  discountPercent: number;
  durationDays: number;
  billingInterval?: PlanBillingInterval;
  qualityLimit: string;
  allowedResolutions?: VideoResolution[];
  allowDownloads?: boolean;
  maxDevices: number;
  features: string[];
  promoBadge: string | null;
  isFeatured?: boolean;
  isVisible?: boolean;
  adFree?: boolean;
  prioritySupport?: boolean;
  exclusiveContentAccess?: boolean;
  isActive: boolean;
}

export type PaymentMethodType = 'bank' | 'iban' | 'qr' | 'binance_pay';

export interface PaymentMethodConfig {
  id: number;
  methodType: PaymentMethodType;
  displayName: string;
  bankName: string | null;
  accountHolder: string | null;
  accountNumber: string | null;
  iban: string | null;
  qrImageUrl: string | null;
  merchantLabel: string | null;
  instructions: string;
  minAmount: number;
  maxAmount: number;
  isActive: boolean;
}

export interface DepositRequestRecord {
  id: number;
  userId: number;
  userName?: string;
  userEmail?: string;
  methodType: PaymentMethodType;
  displayName: string;
  referenceCode: string;
  amount: number; // Net credited amount in platform base currency (USD)
  originalAmount?: number;
  originalCurrency?: SupportedCurrencyCode;
  exchangeRateUsed?: number;
  settlementCurrency?: string;
  settlementAmount?: number;
  feeAmount?: number;
  baseGrossAmount?: number;
  idempotencyKey?: string | null;
  gatewayTransactionId?: string | null;
  flaggedSuspicious?: boolean;
  flagReason?: string | null;
  txReference: string | null;
  proofUrl: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'failed' | 'refunded';
  reviewedBy: number | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  refundedAt?: string | null;
  refundReason?: string | null;
  createdAt: string;
}

export interface WalletTransactionRecord {
  id: number;
  userId: number;
  userName?: string;
  userEmail?: string;
  txType:
    | 'deposit_credit'
    | 'subscription_debit'
    | 'admin_credit'
    | 'admin_debit'
    | 'refund'
    | 'deposit_reversal'
    | 'withdrawal_debit'
    | 'withdrawal_refund';
  amount: number;
  originalAmount?: number;
  originalCurrency?: SupportedCurrencyCode;
  exchangeRateUsed?: number;
  feeAmount?: number;
  balanceBefore: number;
  balanceAfter: number;
  referenceCode: string;
  note: string;
  createdAt: string;
}

export type NotificationCategory =
  | 'wallet'
  | 'subscription'
  | 'account'
  | 'catalog'
  | 'security'
  | 'announcement'
  | 'support'
  | 'withdrawal';

export interface UserNotification {
  id: number;
  userId: number;
  title: string;
  message: string;
  category: NotificationCategory;
  severity?: 'info' | 'success' | 'warning' | 'critical';
  actionUrl?: string | null;
  eventKey?: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface AdminNotification {
  id: number;
  category: NotificationCategory | 'system' | 'apk' | 'csv';
  severity: 'info' | 'success' | 'warning' | 'critical';
  title: string;
  message: string;
  actionSection?: string | null;
  actionTargetId?: string | null;
  actorEmail?: string | null;
  eventKey?: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface NotificationEventRecord {
  id: number;
  eventKey: string;
  eventType: string;
  recipientScope: 'user' | 'admin' | 'both';
  createdAt: string;
}

export interface WithdrawalRequestRecord {
  id: number;
  userId: number;
  userName: string;
  userEmail: string;
  amountUsd: number;
  currency: SupportedCurrencyCode;
  payoutMethod: 'bank' | 'iban' | 'binance_pay';
  payoutAccount: string;
  referenceCode: string;
  status: 'pending' | 'approved' | 'rejected';
  note: string | null;
  reviewedBy: number | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
}

export interface SupportTicket {
  id: number;
  userId: number | null;
  contactName: string;
  contactEmail: string;
  subject: string;
  message: string;
  ticketType: 'support' | 'title_request' | 'dmca';
  status: 'open' | 'in_review' | 'resolved' | 'closed';
  adminReply: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdSlotSetting {
  slotKey: string;
  slotName: string;
  adsensePublisherId: string | null;
  adUnitId: string | null;
  customMarkup: string | null;
  isEnabled: boolean;
}

export interface WebsiteSettings {
  siteName: string;
  tagline: string;
  logoUrl: string | null;
  faviconUrl: string | null;
  primaryColor: string;
  secondaryColor: string;
  heroTitle: string;
  heroSubtitle: string;
  announcementEnabled?: boolean;
  announcementText?: string;
  contactEmail: string;
  contactPhone: string;
  contactAddress: string;
  socialLinks: {
    youtube?: string;
    instagram?: string;
    x?: string;
    telegram?: string;
  };
  footerText: string;
  aboutContent: string;
  privacyContent: string;
  termsContent: string;
  cookieContent: string;
  dmcaContent: string;
  maintenanceMode: boolean;
  allowedEmbedDomains?: string[];
}

export interface PlatformSeoSettings {
  siteTitle: string;
  metaDescription: string;
  canonicalBaseUrl: string;
  ogImageUrl: string | null;
  defaultQualityTier: string;
  webpQuality: number;
  robotsAllowIndexing: boolean;
  keywords?: string;
  moviesTitle?: string;
  moviesDescription?: string;
  seriesTitle?: string;
  seriesDescription?: string;
  categoriesTitle?: string;
  categoriesDescription?: string;
  appTitle?: string;
  appDescription?: string;
  robotsCustomRules?: string;
  organizationName?: string;
  organizationLogoUrl?: string | null;
  googleVerificationMeta?: string;
  googleVerificationFileName?: string;
  googleVerificationFileContent?: string;
  bingVerificationMeta?: string;
  bingIndexNowKey?: string;
}

export interface PublicSiteConfig {
  website: WebsiteSettings;
  seo: PlatformSeoSettings;
  ads: AdSlotSetting[];
  plans: SubscriptionPlan[];
  offers?: PromotionalOffer[];
  announcements?: AnnouncementBarItem[];
  popups?: SitePopupItem[];
  disclaimer?: DisclaimerSettings & { acceptedForCurrentUser?: boolean };
  customCss?: {
    frontendEnabled: boolean;
    frontendCss: string;
    adminEnabled?: boolean;
    adminCss?: string;
  };
  analytics?: AnalyticsIntegrationSettings;
  serverNow?: string;
}

export interface AdminAuditLog {
  id: number;
  adminUserId: number | null;
  adminEmail: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  details: string | null;
  ipAddress: string;
  createdAt: string;
}

export interface SecurityAuditLog {
  id: number;
  userId: number | null;
  userEmail: string | null;
  eventType: string;
  severity: 'info' | 'warning' | 'critical';
  message: string;
  ipAddress: string;
  createdAt: string;
}

export interface UserSessionInfo {
  id: number;
  ipAddress: string;
  userAgent: string;
  deviceLabel?: string;
  rememberMe?: boolean;
  sharedDevice?: boolean;
  lastActiveAt?: string;
  createdAt: string;
  expiresAt: string;
  isCurrent?: boolean;
}

export interface LoginAttemptRecord {
  ipAddress: string;
  wasSuccessful: boolean;
  userAgent: string;
  attemptedAt: string;
}

export interface AdminUserRow extends AuthUser {
  uploadsCount: number;
}

export type MovieStatus = 'draft' | 'published' | 'scheduled' | 'archived' | 'deleted';

export interface CategoryItem {
  id: number;
  slug: string;
  name: string;
  description: string;
  displayOrder: number;
  movieCount?: number;
}

export interface GenreItem {
  id: number;
  slug: string;
  name: string;
  movieCount?: number;
}

export interface CatalogMovie extends MovieItem {
  dbId?: number;
  originalTitle?: string;
  shortDescription?: string;
  releaseDate?: string;
  runtimeMinutes?: number;
  ageRating?: string;
  imdbRating?: string;
  tmdbId?: string;
  movieLanguage?: string;
  subtitleLanguages?: string;
  countryOfOrigin?: string;
  productionCompany?: string;
  categorySlug?: string;
  categoryName?: string;
  director?: string;
  cast?: import('./catalog').CastMember[];
  tags?: string[];
  isTrending?: boolean;
  isRecommended?: boolean;
  isLatestRelease?: boolean;
  status?: MovieStatus;
  scheduledAt?: string | null;
  isPremium?: boolean;
  isPublished?: boolean;
  downloadsEnabled?: boolean;
  trailerUrl?: string | null;
  seoTitle?: string;
  seoDescription?: string;
  seoKeywords?: string;
  screenshots?: import('./catalog').GalleryStill[];
  videoSourceUrl?: string | null;
  subtitleUrl?: string | null;
  defaultQuality?: VideoResolution | 'auto';
  videoSources?: VideoSourceItem[];
  subtitles?: SubtitleTrackItem[];
  resolutionAccess?: Partial<ResolutionAccessMap>;
  viewCount?: number;
  watchSecondsTotal?: number;
  downloadCount?: number;
  importSource?: 'manual' | 'csv';
  manuallyEdited?: boolean;
  csvRecordId?: string | null;
  movieDetailUrl?: string | null;
  metadataVerification?: string | null;
  posterSearchLinks?: string[];
  createdAt?: string;
  updatedAt?: string;
  deletedAt?: string | null;
}

export interface CatalogSeries extends SeriesItem {
  isFeatured?: boolean;
  isPremium?: boolean;
  isPublished?: boolean;
  downloadsEnabled?: boolean;
  autoplayNext?: boolean;
  trailerUrl?: string | null;
  categorySlug?: string;
  language?: string;
  countryOfOrigin?: string;
  createdAt?: string;
  updatedAt?: string;
  deletedAt?: string | null;
}

export interface AnalyticsRangePoint {
  label: string;
  revenue: number;
  views: number;
  downloads: number;
  registrations: number;
}

export interface AnalyticsSummary {
  range: string;
  from: string;
  to: string;
  totals: {
    moviesCount: number;
    seriesCount: number;
    episodesCount: number;
    usersCount: number;
    activeUsersCount: number;
    premiumUsersCount: number;
    standardUsersCount: number;
    suspendedUsersCount: number;
    bannedUsersCount: number;
    revenueTotal: number;
    walletBalanceTotal: number;
    viewsTotal: number;
    downloadsTotal: number;
    watchHoursTotal: number;
  };
  seriesChart: AnalyticsRangePoint[];
  topWatchedMovies: Array<{
    id: string;
    title: string;
    viewCount: number;
    downloadCount: number;
    watchHours: number;
    posterUrl: string | null;
  }>;
  trendingMovies: Array<{
    id: string;
    title: string;
    rating: string;
    viewCount: number;
    isPremium: boolean;
  }>;
  latestUploadedMovies: Array<{
    id: string;
    title: string;
    year: string;
    status: string;
    createdAt: string;
  }>;
  recentRegistrations: Array<{
    id: number;
    fullName: string;
    email: string;
    role: UserRoleSlug;
    createdAt: string;
  }>;
  recentDownloads: DownloadHistoryEntry[];
}

export type AppEnvironment = 'development' | 'staging' | 'production';

export type HostingProfileId =
  | 'auto'
  | 'xampp-local'
  | 'hostinger-shared'
  | 'hostinger-vps'
  | 'cpanel-hosting'
  | 'apache-hosting'
  | 'nginx-hosting'
  | 'linux-vps'
  | 'dedicated-server'
  | 'cloud-hosting';

export type StorageProviderType = 'local' | 's3';

export interface StorageSettingsConfig {
  appEnvironment: AppEnvironment;
  hostingProfile: HostingProfileId;
  detectedHostingProfile: Exclude<HostingProfileId, 'auto'>;
  runtimeEngine: 'express-node' | 'php-mysql';
  activeProvider: StorageProviderType;
  localStoragePath: string;
  resolvedLocalPath: string;
  tempChunkPath: string;
  resolvedTempChunkPath: string;
  outsideWebRoot: boolean;
  configuredMaxUploadMb: number; // Theoretical app ceiling up to 99,999,999,999 MB
  chunkSizeMb: number;
  chunkRetentionHours: number;
  proxyBodyLimitMb: number; // 0 = no explicit proxy cap reported
  uploadRateLimitPerHour: number;
  storageQuotaGb: number; // 0 = unlimited up to disk capacity
  enableBackgroundProbe: boolean;
  s3: {
    endpoint: string;
    region: string;
    bucket: string;
    publicBaseUrl: string;
    forcePathStyle: boolean;
    hasCredentials: boolean;
    maxObjectSizeGb: number;
  };
  updatedAt: string;
}

export interface ServerLimitItem {
  key: string;
  label: string;
  layer: 'php' | 'webserver' | 'nodejs' | 'proxy' | 'filesystem' | 'storage' | 'database' | 'application';
  limitMb: number | null; // null = unrestricted / N/A
  rawValue: string;
  bypassedByChunking: boolean;
  isBottleneck: boolean;
  status: 'ok' | 'warning' | 'bottleneck' | 'bypassed' | 'unavailable';
  notes: string;
}

export interface EffectiveCapacitySummary {
  configuredMaxUploadMb: number;
  configuredMaxUploadFormatted: string;
  effectiveMaxUploadMb: number;
  effectiveMaxUploadBytes: number;
  effectiveMaxUploadFormatted: string;
  effectiveChunkSizeMb: number;
  limitingFactorKey: string;
  limitingFactorLabel: string;
  canAcceptTheoreticalCeiling: boolean;
  recommendedAction: string;
  diskTotalBytes: number;
  diskFreeBytes: number;
  diskUsedByVideosBytes: number;
  diskUsedByChunksBytes: number;
  diskUsedByPublicUploadsBytes: number;
  quotaLimitBytes: number | null;
  quotaRemainingBytes: number | null;
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  checks: ServerLimitItem[];
}

export interface UploadSessionSummary {
  uploadId: string;
  fileName: string;
  ext: string;
  resolution: VideoResolution;
  storageProvider: StorageProviderType;
  totalBytes: number;
  uploadedBytes: number;
  totalChunks: number;
  receivedChunksCount: number;
  receivedChunks: number[];
  chunkSizeBytes: number;
  status: 'uploading' | 'paused' | 'completed' | 'failed' | 'cancelled';
  storageKey: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StoredVideoFileItem {
  storageKey: string;
  fileName: string;
  sizeBytes: number;
  sizeLabel: string;
  provider: 'local' | 's3';
  fullPathMasked: string;
  modifiedAt: string;
  linkedMovies: Array<{ id: string; title: string; resolution: VideoResolution; sourceId: string }>;
  linkedEpisodes: Array<{ seriesId: string; episodeCode: string; title: string; resolution: VideoResolution; sourceId: string }>;
  isOrphan: boolean;
}

export interface StorageErrorLogEntry {
  id: number;
  userId: number | null;
  userEmail?: string | null;
  severity: 'info' | 'warning' | 'error';
  operation: string;
  provider: string;
  uploadId: string | null;
  message: string;
  details?: string | null;
  createdAt: string;
}

export interface ExternalVideoSourceSummary {
  targetType: 'movie' | 'episode';
  targetId: string;
  title: string;
  episodeCode?: string | null;
  sourceId: string;
  resolution: VideoResolution;
  sourceType: 'url' | 'embed';
  videoFormat: string;
  providerName: string;
  url: string;
  status: 'active' | 'disabled';
}

export interface DeploymentCheckItem {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  details: string;
}

export interface DeploymentValidationResult {
  ok: boolean;
  environment: AppEnvironment;
  hostingProfile: Exclude<HostingProfileId, 'auto'>;
  runtimeEngine: 'express-node' | 'php-mysql';
  checkedAt: string;
  checks: DeploymentCheckItem[];
}

export interface StorageOverviewPayload {
  settings: StorageSettingsConfig;
  capacity: EffectiveCapacitySummary;
  uploadSessions: UploadSessionSummary[];
  storedFiles: StoredVideoFileItem[];
  externalSources: ExternalVideoSourceSummary[];
  logs: StorageErrorLogEntry[];
  hostingProfiles: Array<{
    id: HostingProfileId;
    label: string;
    runtime: string;
    recommendedProvider: StorageProviderType;
    notes: string;
  }>;
}

// ============================================================================
// Multi-Currency, Global Wallet & Payment Controls
// ============================================================================

export type SupportedCurrencyCode = 'USD' | 'PKR' | 'INR';

export interface CurrencyConfig {
  code: SupportedCurrencyCode;
  name: string;
  symbol: string;
  decimalDigits: number;
  enabled: boolean;
  isDefault: boolean;
  countryHints: string[];
}

export interface ExchangeRateRecord {
  currency: SupportedCurrencyCode;
  rateFromUsd: number; // 1 USD = X currency
  source: 'api' | 'manual' | 'fallback';
  manualOverride: boolean;
  updatedAt: string;
  lastApiSyncAt: string | null;
}

export interface PaymentControlSettings {
  baseCurrency: SupportedCurrencyCode;
  depositsEnabled: boolean;
  autoRefreshRates: boolean;
  rateRefreshIntervalMinutes: number;
  minDepositUsd: number; // 0.01 USD default
  maxDepositUsd: number; // 10000 USD default
  gatewayFeePercent: number;
  gatewayFlatFeeUsd: number;
  suspiciousThresholdUsd: number;
  maxPendingDepositsPerUser: number;
  requireReceiptUploadForManual: boolean;
  allowedMethods: PaymentMethodType[];
  updatedAt: string;
}

export interface CurrencyContextPayload {
  baseCurrency: SupportedCurrencyCode;
  suggestedCurrency: SupportedCurrencyCode;
  detectedCountry: string | null;
  currencies: CurrencyConfig[];
  rates: Record<SupportedCurrencyCode, ExchangeRateRecord>;
  paymentControls: PaymentControlSettings;
}

export interface DepositReceipt {
  referenceCode: string;
  receiptNumber: string;
  issuedAt: string;
  status: DepositRequestRecord['status'];
  userName: string;
  userEmail: string;
  methodDisplayName: string;
  methodType: PaymentMethodType;
  originalAmount: number;
  originalCurrency: SupportedCurrencyCode;
  exchangeRateUsed: number;
  feeAmountUsd: number;
  netCreditedUsd: number;
  settlementCurrency: string;
  settlementAmount: number;
  txReference: string | null;
  reviewNote: string | null;
  siteName: string;
}

// ============================================================================
// Trash / Soft Delete & Recovery Management
// ============================================================================

export type TrashItemType = 'movie' | 'series' | 'episode' | 'video_file' | 'image_asset';

export interface MediaTrashItem {
  id: string;
  itemType: TrashItemType;
  originalId: string;
  parentId?: string | null;
  parentTitle?: string | null;
  title: string;
  subtitle?: string;
  fileSizeBytes: number;
  fileSizeLabel: string;
  storageProvider?: 'local' | 's3' | 'external' | 'none';
  referencedPaths: string[];
  deletedByUserId: number | null;
  deletedByEmail: string;
  deleteReason?: string | null;
  deletedAt: string;
  autoPurgeAt: string | null;
  snapshot: unknown;
}

export interface TrashSettings {
  autoCleanupEnabled: boolean;
  retentionDays: number;
  lastCleanupAt: string | null;
}

// ============================================================================
// 24/7 AI Chatbot Support & Real-Time Live Chat
// ============================================================================

export interface ChatbotFaqItem {
  id: string;
  question: string;
  answer: string;
  keywords: string[];
  enabled: boolean;
}

export interface ChatbotSettings {
  enabled: boolean;
  assistantName: string;
  welcomeMessage: string;
  systemInstructions: string;
  escalationThresholdTurns: number;
  includeCatalogSuggestions: boolean;
  geminiConfigured: boolean;
  modelName: string;
  faqs: ChatbotFaqItem[];
  updatedAt: string;
}

export interface ChatbotMessageEntry {
  id: string;
  sender: 'user' | 'assistant' | 'system';
  text: string;
  createdAt: string;
  suggestedAction?: 'escalate_live_chat' | 'open_wallet' | 'open_plans' | null;
}

export interface ChatbotConversationRecord {
  id: string;
  userId: number | null;
  userEmail: string | null;
  visitorName: string;
  messages: ChatbotMessageEntry[];
  escalatedToLiveChatId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type LiveChatStatus = 'waiting' | 'active' | 'closed';

export interface LiveChatAttachment {
  url: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface LiveChatMessage {
  id: string;
  conversationId: string;
  senderType: 'visitor' | 'agent' | 'system';
  senderUserId: number | null;
  senderName: string;
  text: string;
  attachment: LiveChatAttachment | null;
  readByAgent: boolean;
  readByVisitor: boolean;
  createdAt: string;
}

export interface LiveChatConversation {
  id: string;
  userId: number | null;
  visitorName: string;
  visitorEmail: string;
  subject: string;
  status: LiveChatStatus;
  assignedAgentId: number | null;
  assignedAgentName: string | null;
  escalatedFromChatbotId: string | null;
  unreadForAgent: number;
  unreadForVisitor: number;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
  messages: LiveChatMessage[];
}

export interface LiveChatCannedReply {
  id: string;
  title: string;
  shortcut: string;
  body: string;
}

// ============================================================================
// Maintenance Mode, Updates, MFA & Safe Account Deletion
// ============================================================================

export interface MaintenanceSettings {
  enabled: boolean;
  title: string;
  message: string;
  estimatedEndAt: string | null;
  retryAfterSeconds: number;
  contactEmail: string;
  allowStaffBypass: boolean;
  updatedByEmail: string | null;
  updatedAt: string;
}

export interface MaintenanceActivityLog {
  id: number;
  enabled: boolean;
  title: string;
  message: string;
  estimatedEndAt: string | null;
  actorEmail: string;
  ipAddress: string;
  createdAt: string;
}

export interface AppUpdateState {
  currentVersion: string;
  channel: 'stable' | 'beta';
  buildTimestamp: string;
  migrationsApplied: string[];
  pendingMigrations: string[];
  lastBackupAt: string | null;
  lastUpdateCheckAt: string | null;
  updateHistory: Array<{
    id: string;
    version: string;
    notes: string;
    appliedBy: string;
    appliedAt: string;
    rollbackSteps: string;
  }>;
}

export interface UserMfaSetupPayload {
  secret: string;
  otpauthUrl: string;
  issuer: string;
  accountName: string;
}

export interface DeleteUserImpactPreview {
  userId: number;
  fullName: string;
  email: string;
  role: UserRoleSlug;
  walletBalanceUsd: number;
  pendingDepositsCount: number;
  activeSubscriptionsCount: number;
  activeSessionsCount: number;
  depositsCount: number;
  transactionsCount: number;
  requiresSuperAdminReauth: boolean;
  blockedReason: string | null;
}

// ============================================================================
// CSV Automatic Movie Import & Android APK Release System
// ============================================================================

export type CsvCanonicalField =
  | 'ignore'
  | 'record_id'
  | 'title'
  | 'slug'
  | 'short_description'
  | 'description'
  | 'category'
  | 'genre'
  | 'release_year'
  | 'country'
  | 'language'
  | 'poster_url'
  | 'thumbnail_url'
  | 'backdrop_url'
  | 'imdb_rating'
  | 'duration'
  | 'director'
  | 'cast'
  | 'movie_detail_url'
  | 'streaming_url'
  | 'metadata_verification'
  | 'poster_search'
  | 'tags'
  | 'is_premium'
  | 'status';

export interface CsvPreviewRow {
  rowIndex: number;
  raw: Record<string, string>;
  normalized: {
    recordId: string;
    title: string;
    slug: string;
    shortDescription: string;
    description: string;
    categories: string[];
    genres: string[];
    releaseYear: string;
    country: string;
    language: string;
    posterUrl: string;
    thumbnailUrl: string;
    backdropUrl: string;
    imdbRating: string;
    duration: string;
    director: string;
    cast: string;
    movieDetailUrl: string;
    streamingUrl: string;
    metadataVerification: string;
    posterSearchLinks: string[];
    tags: string[];
    isPremium: boolean;
  };
  missingFields: string[];
  warnings: string[];
  errors: string[];
  isValid: boolean;
  duplicateOfId: string | null;
  duplicateOfTitle: string | null;
  duplicateManuallyEdited: boolean;
}

export interface CsvFailedRowEntry {
  rowIndex: number;
  title: string;
  reason: string;
}

export interface CsvImportBatch {
  id: string;
  fileName: string;
  delimiter: string;
  totalRows: number;
  importedCount: number;
  updatedCount: number;
  skippedCount: number;
  failedCount: number;
  duplicateMode: 'skip' | 'update_unmodified' | 'overwrite_all';
  targetStatus: 'published' | 'draft';
  failedRows: CsvFailedRowEntry[];
  importedMovieIds: string[];
  importedByEmail: string;
  createdAt: string;
}

export interface ApkReleaseItem {
  id: string;
  versionName: string;
  versionCode: number;
  fileName: string;
  fileSizeBytes: number;
  fileSizeLabel: string;
  sha256: string;
  minAndroidVersion: string;
  releaseNotes: string;
  releaseDate: string;
  isActive: boolean;
  uploadedByEmail: string;
  storageKey: string;
}

export interface AppDownloadConfig {
  appName: string;
  packageId: string;
  minAndroidVersion: string;
  officialDownloadUrl: string;
  updatedAt: string;
}

export interface AppDownloadInfo {
  appName: string;
  packageId: string;
  minAndroidVersion: string;
  officialDownloadUrl: string;
  apkAvailable: boolean;
  downloadEndpoint: string;
  latestRelease: Omit<ApkReleaseItem, 'storageKey'> | null;
  mobileWebUrl: string;
}

// ============================================================================
// Premium Offers, Coupons, Subscriptions & Payment Transactions
// ============================================================================

export type PromotionalOfferType =
  | 'percentage'
  | 'fixed'
  | 'intro_price'
  | 'limited_time'
  | 'seasonal'
  | 'launch'
  | 'custom';

export type OfferManualStatus = 'active' | 'paused' | 'scheduled' | 'archived';
export type OfferComputedStatus = 'active' | 'scheduled' | 'paused' | 'expired' | 'archived';
export type OfferDisplayPlacement = 'homepage' | 'pricing' | 'dashboard' | 'android' | 'banner';

export interface PromotionalOffer {
  id: string;
  slug: string;
  title: string;
  description: string;
  offerType: PromotionalOfferType;
  bannerUrl: string | null;
  applicablePlanIds: number[];
  originalPriceUsd: number | null;
  discountType: 'percentage' | 'fixed' | 'final_price';
  discountValue: number;
  startsAt: string;
  expiresAt: string;
  showCountdown: boolean;
  manualStatus: OfferManualStatus;
  computedStatus?: OfferComputedStatus;
  isFeatured: boolean;
  displayPlacements: OfferDisplayPlacement[];
  createdByEmail: string;
  createdAt: string;
  updatedAt: string;
}

export interface PromoCoupon {
  id: string;
  code: string;
  description: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  applicablePlanIds: number[];
  minPurchaseUsd: number;
  maxUsesTotal: number | null;
  maxUsesPerUser: number | null;
  usedCount: number;
  expiresAt: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SubscriptionHistoryRecord {
  id: number;
  subscriptionId: number;
  userId: number;
  userEmail: string;
  userName: string;
  planId: number;
  planName: string;
  action: 'purchased' | 'renewed' | 'granted' | 'extended' | 'suspended' | 'reactivated' | 'cancelled' | 'expired';
  offerId: string | null;
  offerTitle: string | null;
  couponCode: string | null;
  originalPriceUsd: number;
  discountUsd: number;
  finalPaidUsd: number;
  paymentMethod: string;
  actorEmail: string;
  notes: string;
  createdAt: string;
}

export interface OfferRedemptionRecord {
  id: number;
  offerId: string | null;
  offerTitle: string | null;
  couponCode: string | null;
  userId: number;
  userEmail: string;
  planId: number;
  planName: string;
  originalPriceUsd: number;
  discountUsd: number;
  finalPaidUsd: number;
  paymentTransactionId: number | null;
  createdAt: string;
}

export interface PaymentTransactionRecord {
  id: number;
  referenceCode: string;
  userId: number;
  userEmail: string;
  userName: string;
  txKind: 'wallet_deposit' | 'subscription_checkout' | 'gateway_subscription';
  paymentGateway: 'wallet' | 'binance_pay' | 'bank' | 'iban' | 'qr' | 'admin_grant';
  planId: number | null;
  planName: string | null;
  offerId: string | null;
  offerTitle: string | null;
  couponCode: string | null;
  originalAmountUsd: number;
  discountAmountUsd: number;
  finalAmountUsd: number;
  currency: SupportedCurrencyCode;
  status: 'pending' | 'completed' | 'failed' | 'rejected' | 'refunded';
  gatewayOrderId: string | null;
  webhookVerified: boolean;
  idempotencyKey: string | null;
  proofUrl: string | null;
  txReference: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface PlanPriceQuote {
  planId: number;
  planName: string;
  originalPriceUsd: number;
  planBaselineDiscountUsd: number;
  subtotalAfterPlanUsd: number;
  appliedOffer: {
    id: string;
    title: string;
    offerType: PromotionalOfferType;
    discountType: 'percentage' | 'fixed' | 'final_price';
    discountValue: number;
    expiresAt: string;
  } | null;
  offerDiscountUsd: number;
  appliedCoupon: {
    id: string;
    code: string;
    discountType: 'percentage' | 'fixed';
    discountValue: number;
  } | null;
  couponDiscountUsd: number;
  couponError: string | null;
  offerError: string | null;
  totalDiscountUsd: number;
  finalPriceUsd: number;
  serverNow: string;
}

export interface AdminUserSubscriptionRow {
  id: number;
  userId: number;
  userEmail: string;
  userName: string;
  planId: number;
  planName: string;
  planSlug: string;
  qualityLimit: string;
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

export interface AdminPromotionsOverview {
  plans: SubscriptionPlan[];
  offers: PromotionalOffer[];
  coupons: PromoCoupon[];
  subscriptions: AdminUserSubscriptionRow[];
  subscriptionHistory: SubscriptionHistoryRecord[];
  offerRedemptions: OfferRedemptionRecord[];
  paymentTransactions: PaymentTransactionRecord[];
  serverNow: string;
}

// ============================================================================
// Growth, Announcements, Popups, Versioned Disclaimer, Custom CSS & Analytics
// ============================================================================

export type OverlayDeviceTarget = 'all' | 'desktop' | 'mobile';
export type OverlayPageTarget = 'all' | 'home' | 'movies' | 'series' | 'categories' | 'app';
export type OverlayAudienceTarget = 'all' | 'guest' | 'user' | 'premium';

export interface AnnouncementBarItem {
  id: string;
  title: string;
  message: string;
  textColor: string;
  backgroundColor: string;
  fontSize: 'sm' | 'md' | 'lg';
  fontWeight: 'normal' | 'medium' | 'bold';
  alignment: 'left' | 'center' | 'right';
  icon: string;
  ctaLabel: string;
  ctaUrl: string;
  position: 'top_above_header' | 'top_sticky' | 'below_header';
  deviceTarget: OverlayDeviceTarget;
  pageTargets: OverlayPageTarget[];
  audienceTarget: OverlayAudienceTarget;
  dismissible: boolean;
  status: 'active' | 'paused';
  startsAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SitePopupItem {
  id: string;
  title: string;
  message: string;
  imageUrl: string | null;
  ctaLabel: string;
  ctaUrl: string;
  backgroundColor: string;
  textColor: string;
  buttonColor: string;
  buttonTextColor: string;
  borderRadius: 'sm' | 'md' | 'lg' | 'xl';
  width: 'sm' | 'md' | 'lg';
  position: 'center' | 'bottom_right' | 'bottom_left' | 'top_center';
  animation: 'fade' | 'scale' | 'slide_up';
  showCloseButton: boolean;
  autoCloseSeconds: number;
  frequency: 'once_session' | 'once_day' | 'every_visit' | 'after_delay';
  delaySeconds: number;
  deviceTarget: OverlayDeviceTarget;
  pageTargets: OverlayPageTarget[];
  audienceTarget: OverlayAudienceTarget;
  status: 'active' | 'paused';
  startsAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DisclaimerSettings {
  enabled: boolean;
  title: string;
  message: string;
  acceptButtonLabel: string;
  version: number;
  updatedByEmail: string | null;
  updatedAt: string;
  totalAcceptances?: number;
}

export interface UserDisclaimerAcceptance {
  id: number;
  userId: number | null;
  userEmail: string | null;
  version: number;
  ipAddress: string;
  acceptedAt: string;
}

export interface CustomCssSettings {
  frontendEnabled: boolean;
  frontendCss: string;
  adminEnabled: boolean;
  adminCss: string;
  updatedByEmail: string | null;
  updatedAt: string;
}

export interface CustomCssVersionItem {
  id: string;
  scope: 'frontend' | 'admin';
  css: string;
  enabled: boolean;
  savedByEmail: string;
  note: string;
  createdAt: string;
}

export interface AnalyticsIntegrationSettings {
  ga4Enabled: boolean;
  ga4MeasurementId: string;
  ga4RequireConsent: boolean;
  updatedByEmail: string | null;
  updatedAt: string;
}

export interface AdminGrowthOverview {
  announcements: AnnouncementBarItem[];
  popups: SitePopupItem[];
  disclaimer: DisclaimerSettings;
  disclaimerAcceptances: UserDisclaimerAcceptance[];
  customCss: CustomCssSettings;
  customCssVersions: CustomCssVersionItem[];
  analytics: AnalyticsIntegrationSettings;
  seo: PlatformSeoSettings;
  serverNow: string;
}
