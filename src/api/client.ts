import { GalleryStill, MediaAsset, WatchHistoryEntry } from '../types/catalog';
import {
  AdminAuditLog,
  AdminGrowthOverview,
  AdminNotification,
  AdminPermissionSlug,
  AdminPromotionsOverview,
  AdminUserRow,
  AnalyticsIntegrationSettings,
  AnalyticsSummary,
  AnnouncementBarItem,
  ApkReleaseItem,
  AppDownloadConfig,
  AppDownloadInfo,
  AppEnvironment,
  AppUpdateState,
  AuthUser,
  AuthorizedPlaybackSource,
  CatalogAccessSummary,
  CatalogMovie,
  CatalogSeries,
  CategoryItem,
  ChatbotConversationRecord,
  ChatbotMessageEntry,
  ChatbotSettings,
  CsvCanonicalField,
  CsvImportBatch,
  CsvPreviewRow,
  CurrencyConfig,
  CurrencyContextPayload,
  CustomCssSettings,
  CustomCssVersionItem,
  DeleteUserImpactPreview,
  DeploymentValidationResult,
  DepositReceipt,
  DepositRequestRecord,
  DisclaimerSettings,
  DownloadHistoryEntry,
  EffectiveCapacitySummary,
  ExchangeRateRecord,
  GenreItem,
  GlobalResolutionSettings,
  HostingProfileId,
  LiveChatAttachment,
  LiveChatCannedReply,
  LiveChatConversation,
  LiveChatMessage,
  LoginAttemptRecord,
  MaintenanceActivityLog,
  MaintenanceSettings,
  MediaTrashItem,
  MovieStatus,
  OfferDisplayPlacement,
  PaymentControlSettings,
  PaymentMethodConfig,
  PaymentMethodType,
  PaymentTransactionRecord,
  PlanPriceQuote,
  PromoCoupon,
  PromotionalOffer,
  PublicSiteConfig,
  ResolutionAccessMap,
  SecurityAuditLog,
  SitePopupItem,
  SourceTestResult,
  StorageOverviewPayload,
  StorageProviderType,
  StorageSettingsConfig,
  SubscriptionHistoryRecord,
  SubscriptionPlan,
  SupportTicket,
  SupportedCurrencyCode,
  TrashSettings,
  UploadSessionSummary,
  UserMfaSetupPayload,
  UserNotification,
  UserRoleSlug,
  UserSessionInfo,
  VideoResolution,
  VideoSourceCategory,
  VideoSourceItem,
  WalletTransactionRecord,
  WithdrawalRequestRecord,
} from '../types/platform';

const RESUMABLE_UPLOADS_KEY = 'cinastar_resumable_uploads';
const LEGACY_RESUMABLE_UPLOADS_KEY = 'cinamax_resumable_uploads';

export interface SavedResumableUploadEntry {
  fingerprint: string;
  uploadId: string;
  fileName: string;
  totalBytes: number;
  lastModified: number;
  resolution: VideoResolution;
  totalChunks: number;
  chunkSizeBytes: number;
  updatedAt: string;
}

export function getResumableUploadFingerprint(file: Pick<File, 'name' | 'size' | 'lastModified'>): string {
  return `${file.name}::${file.size}::${file.lastModified}`;
}

export function listSavedResumableUploads(): SavedResumableUploadEntry[] {
  try {
    const raw =
      window.localStorage.getItem(RESUMABLE_UPLOADS_KEY) ||
      window.localStorage.getItem(LEGACY_RESUMABLE_UPLOADS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveResumableUploadEntry(entry: SavedResumableUploadEntry): void {
  try {
    const list = listSavedResumableUploads().filter((item) => item.fingerprint !== entry.fingerprint);
    list.unshift(entry);
    window.localStorage.setItem(RESUMABLE_UPLOADS_KEY, JSON.stringify(list.slice(0, 25)));
  } catch {
    // ignore storage quota issues
  }
}

export function removeSavedResumableUpload(fingerprintOrUploadId: string): void {
  try {
    const list = listSavedResumableUploads().filter(
      (item) => item.fingerprint !== fingerprintOrUploadId && item.uploadId !== fingerprintOrUploadId,
    );
    window.localStorage.setItem(RESUMABLE_UPLOADS_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota issues
  }
}

export type UploadScope =
  | 'movies/posters'
  | 'movies/backdrops'
  | 'movies/thumbnails'
  | 'movies/screenshots'
  | 'movies/gallery'
  | 'catalog'
  | 'branding'
  | 'offers'
  | 'qr'
  | 'proof'
  | 'avatar';

// Keep auth token strictly in JS memory (supplementing HttpOnly SameSite=None cookie)
let memoryBearerToken: string | null = null;
let refreshInFlight: Promise<boolean> | null = null;

export function setMemoryAuthToken(token: string | null): void {
  memoryBearerToken = token;
}

async function tryRotateRefreshCookie(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    try {
      const resp = await fetch('/api/auth/refresh', {
        method: 'POST',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
        credentials: 'include',
      });
      if (!resp.ok) return false;
      const body = (await resp.json().catch(() => ({}))) as { user?: AuthUser };
      return Boolean(body.user);
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

async function request<T>(url: string, init: RequestInit = {}, allowRefreshRetry = true): Promise<T> {
  const headers = new Headers(init.headers || {});
  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'XMLHttpRequest');
  }
  if (memoryBearerToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${memoryBearerToken}`);
  }
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (
    res.status === 401 &&
    allowRefreshRetry &&
    !url.includes('/api/auth/login') &&
    !url.includes('/api/auth/register') &&
    !url.includes('/api/auth/refresh') &&
    !url.includes('/api/auth/logout') &&
    !url.includes('/api/auth/change-password')
  ) {
    const refreshed = await tryRotateRefreshCookie();
    if (refreshed) {
      return request<T>(url, init, false);
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error((data as { error?: string }).error || `Request failed (${res.status})`) as Error & {
      status?: number;
      code?: string;
      maintenance?: MaintenanceSettings;
    };
    err.status = res.status;
    err.code = (data as { code?: string }).code;
    err.maintenance = (data as { maintenance?: MaintenanceSettings }).maintenance;
    throw err;
  }
  return data as T;
}

export function formatCurrencyAmount(
  usdAmount: number,
  currency: SupportedCurrencyCode,
  context?: CurrencyContextPayload | null,
): string {
  const safeUsd = Number.isFinite(usdAmount) ? usdAmount : 0;
  const rate = currency === 'USD' ? 1 : context?.rates?.[currency]?.rateFromUsd || (currency === 'PKR' ? 278.5 : 84.2);
  const cfg = context?.currencies?.find((c) => c.code === currency);
  const symbol = cfg?.symbol || (currency === 'PKR' ? 'Rs ' : currency === 'INR' ? '₹' : '$');
  const converted = Math.round(safeUsd * rate * 100) / 100;
  const formatted = converted.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return currency === 'PKR' ? `${symbol}${formatted}` : `${symbol}${formatted}`;
}

export function buildSupportChatWsUrl(chatToken?: string): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const params = new URLSearchParams();
  if (chatToken) params.set('chatToken', chatToken);
  const qs = params.toString();
  return `${proto}//${window.location.host}/ws/chat${qs ? `?${qs}` : ''}`;
}

export interface UserDashboardPayload {
  user: AuthUser;
  watchlistMovieIds: string[];
  followedSeriesIds: string[];
  favoriteIds: string[];
  history: WatchHistoryEntry[];
  transactions: WalletTransactionRecord[];
  paymentTransactions?: PaymentTransactionRecord[];
  subscriptionHistory?: SubscriptionHistoryRecord[];
  latestSubscription?: {
    id: number;
    planId: number;
    planName: string;
    status: string;
    startsAt: string;
    expiresAt: string;
    offerTitle?: string | null;
    couponCode?: string | null;
    amountPaid?: number;
  } | null;
  activeOffers?: PromotionalOffer[];
  serverNow?: string;
  deposits: DepositRequestRecord[];
  notifications: UserNotification[];
  tickets: SupportTicket[];
  sessions: UserSessionInfo[];
  loginHistory: LoginAttemptRecord[];
  paymentMethods: PaymentMethodConfig[];
  binanceConfigured: boolean;
}

export interface CsvPreviewPayload {
  headers: string[];
  delimiter: ',' | ';' | '\t';
  mapping: Record<string, CsvCanonicalField>;
  rows: CsvPreviewRow[];
  stats: {
    totalRows: number;
    validRows: number;
    errorRows: number;
    duplicateRows: number;
    warningRows: number;
  };
}

export interface AdminOverviewPayload {
  stats: {
    totalUsers: number;
    activeUsers: number;
    newRegistrations7d: number;
    totalMovies: number;
    totalSeries: number;
    totalCategories?: number;
    importedMoviesCount?: number;
    manualMoviesCount?: number;
    latestImportsCount?: number;
    failedImportsCount?: number;
    currentApkVersion?: string | null;
    premiumUsers: number;
    totalDeposits: number;
    pendingDeposits: number;
    approvedDeposits: number;
    rejectedDeposits: number;
    totalRevenue: number;
  };
  users: AdminUserRow[];
  movies?: CatalogMovie[];
  categories?: CategoryItem[];
  genres?: GenreItem[];
  deposits: DepositRequestRecord[];
  transactions: WalletTransactionRecord[];
  tickets: SupportTicket[];
  adminLogs: AdminAuditLog[];
  securityLogs: SecurityAuditLog[];
  paymentMethods: PaymentMethodConfig[];
  currencies?: CurrencyConfig[];
  exchangeRates?: Record<SupportedCurrencyCode, ExchangeRateRecord>;
  paymentControls?: PaymentControlSettings;
  trashCount?: number;
  maintenance?: MaintenanceSettings;
  appUpdates?: AppUpdateState;
  csvImportBatches?: CsvImportBatch[];
  apkReleases?: Array<Omit<ApkReleaseItem, 'storageKey'>>;
  appDownloadConfig?: AppDownloadConfig;
  chatbotSettings?: ChatbotSettings;
  liveChatsCount?: number;
  globalResolutionSettings?: GlobalResolutionSettings;
  downloadHistory?: DownloadHistoryEntry[];
  siteConfig: PublicSiteConfig;
  binanceConfigured: boolean;
  maxUploadMb?: number;
}

export interface AdminMoviesListPayload {
  items: CatalogMovie[];
  total: number;
  page: number;
  totalPages: number;
  years: string[];
  categories: CategoryItem[];
  genres: GenreItem[];
}

export interface ExtendedPublicSitePayload extends PublicSiteConfig {
  maintenance?: MaintenanceSettings;
  currencyContext?: CurrencyContextPayload;
  chatbot?: {
    enabled: boolean;
    assistantName: string;
    welcomeMessage: string;
    geminiConfigured: boolean;
  };
  onlineAgentsCount?: number;
}

export interface SuperAdminOverviewPayload {
  version: string;
  environment: AppEnvironment;
  hostingProfile: string;
  maintenance: MaintenanceSettings;
  paymentControls: PaymentControlSettings;
  currencies: CurrencyConfig[];
  exchangeRates: Record<SupportedCurrencyCode, ExchangeRateRecord>;
  trashCount: number;
  activeSessionsCount: number;
  rememberMeTokensCount: number;
  mfaEnabledAdminsCount: number;
  onlineAgentsCount: number;
  openChatsCount: number;
  geminiConfigured: boolean;
  binanceConfigured: boolean;
  smtpConfigured: boolean;
  deploymentValidation: DeploymentValidationResult;
}

export const api = {
  getBootstrapStatus: () => request<{ needsSetup: boolean; adminEmail: string }>('/api/bootstrap/admin-status'),

  claimInitialAdmin: (payload: { email: string; fullName: string; password: string }) =>
    request<{ user: AuthUser; token: string }>('/api/bootstrap/admin-setup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getPublicSite: () => request<ExtendedPublicSitePayload>('/api/site/public'),

  acceptDisclaimer: (version?: number) =>
    request<{ ok: boolean; version: number }>('/api/site/disclaimer/accept', {
      method: 'POST',
      body: JSON.stringify({ version }),
    }),

  getMaintenanceStatus: () => request<{ maintenance: MaintenanceSettings }>('/api/maintenance/status'),

  getCurrencyContext: (refresh = false) =>
    request<{ currencyContext: CurrencyContextPayload }>(`/api/currency/context${refresh ? '?refresh=1' : ''}`),

  getCatalog: (q = '', category = '') => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (category && category !== 'All') params.set('category', category);
    const qs = params.toString();
    return request<{
      movies: CatalogMovie[];
      series: CatalogSeries[];
      categories?: CategoryItem[];
      genres?: GenreItem[];
    }>(`/api/catalog${qs ? `?${qs}` : ''}`);
  },

  getMovieBySlug: (idOrSlug: string) =>
    request<{ movie: CatalogMovie }>(`/api/movies/${encodeURIComponent(idOrSlug)}`),

  getCatalogAccess: (targetType: 'movie' | 'series', idOrSlug: string, episodeCode?: string | null) => {
    const qs = episodeCode ? `?episodeCode=${encodeURIComponent(episodeCode)}` : '';
    return request<{ access: CatalogAccessSummary }>(
      `/api/catalog/access/${targetType}/${encodeURIComponent(idOrSlug)}${qs}`,
    );
  },

  authorizeStream: (payload: {
    targetType: 'movie' | 'series';
    targetId: string;
    displayTitle?: string;
    subtitle?: string;
    quality?: string;
    resolution?: VideoResolution;
    sourceId?: string;
    posterUrl?: string | null;
    episodeCode?: string;
  }) =>
    request<{
      authorized: boolean;
      isPremium: boolean;
      title: string;
      resolution: VideoResolution | null;
      sourceId: string | null;
      sourceType: 'upload' | 'url' | 'embed';
      sourceCategory: VideoSourceCategory;
      videoFormat: string;
      mimeType: string;
      streamUrl: string | null;
      videoSourceUrl: string | null;
      embedUrl: string | null;
      fallbackSources: AuthorizedPlaybackSource[];
      defaultQuality?: VideoResolution | 'auto';
      access: CatalogAccessSummary;
    }>('/api/catalog/stream', { method: 'POST', body: JSON.stringify(payload) }),

  authorizeDownload: (payload: {
    targetType: 'movie' | 'series';
    targetId: string;
    episodeCode?: string | null;
    resolution: VideoResolution;
    sourceId?: string;
  }) =>
    request<{
      authorized: boolean;
      downloadUrl: string;
      fileName: string;
      resolution: VideoResolution;
      fileSizeLabel: string;
      isExternal?: boolean;
      providerName?: string;
    }>('/api/catalog/download', { method: 'POST', body: JSON.stringify(payload) }),

  submitSupportTicket: (payload: {
    contactName?: string;
    contactEmail?: string;
    subject: string;
    message: string;
    ticketType: 'support' | 'title_request' | 'dmca';
  }) =>
    request<{ ticket: SupportTicket }>('/api/support/tickets', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  me: () => request<{ user: AuthUser | null }>('/api/auth/me'),

  login: (payload: {
    email: string;
    password: string;
    rememberMe?: boolean;
    sharedDevice?: boolean;
    totpCode?: string;
  }) =>
    request<{ user?: AuthUser; token?: string; rememberMe?: boolean; mfaRequired?: boolean; message?: string }>(
      '/api/auth/login',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  refreshSession: () =>
    request<{ user: AuthUser; csrfToken: string; rememberMe: boolean }>('/api/auth/refresh', {
      method: 'POST',
    }),

  register: (payload: { fullName: string; email: string; password: string }) =>
    request<{ user: AuthUser; token: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST', keepalive: true }),

  changePassword: (payload: { currentPassword: string; newPassword: string }) =>
    request<{ ok: boolean; revokedOtherSessions?: number; user: AuthUser }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  setupMfa: () => request<{ setup: UserMfaSetupPayload }>('/api/auth/mfa/setup', { method: 'POST' }),

  enableMfa: (code: string) =>
    request<{ ok: boolean; backupCodes: string[]; user: AuthUser }>('/api/auth/mfa/verify-enable', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),

  disableMfa: (password: string, code: string) =>
    request<{ ok: boolean; user: AuthUser }>('/api/auth/mfa/disable', {
      method: 'POST',
      body: JSON.stringify({ password, code }),
    }),

  forgotPassword: (email: string) =>
    request<{ ok: boolean; smtpConfigured: boolean; message: string }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  resetPassword: (payload: { token: string; newPassword: string }) =>
    request<{ ok: boolean; message: string }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getUserDashboard: () => request<UserDashboardPayload>('/api/user/dashboard'),

  saveUserPreferences: (payload: {
    fullName?: string;
    preferredQuality?: '4K UHD' | '1080p FHD' | '720p HD';
    preferredAudio?: string;
    preferredCurrency?: SupportedCurrencyCode;
    countryCode?: string;
    subtitlesDefault?: boolean;
    autoplayNext?: boolean;
  }) =>
    request<{ user: AuthUser }>('/api/user/preferences', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  toggleWatchlist: (targetType: 'movie' | 'series', targetId: string) =>
    request<{ watchlistMovieIds: string[]; followedSeriesIds: string[] }>('/api/user/watchlist/toggle', {
      method: 'POST',
      body: JSON.stringify({ targetType, targetId }),
    }),

  clearHistory: () => request<{ ok: boolean }>('/api/user/history', { method: 'DELETE' }),

  saveWatchProgress: (payload: {
    targetType: 'movie' | 'series';
    targetId: string;
    episodeCode?: string;
    title?: string;
    subtitle?: string;
    posterUrl?: string | null;
    quality?: string;
    progressSeconds: number;
    durationSeconds: number;
    deltaSeconds?: number;
  }) =>
    request<{ history: WatchHistoryEntry[] }>('/api/user/watch-progress', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getUserDownloads: () => request<{ downloads: DownloadHistoryEntry[] }>('/api/user/downloads'),

  getUserNotifications: () =>
    request<{ notifications: UserNotification[]; unreadCount: number }>('/api/user/notifications'),

  markNotificationsRead: () => request<{ ok: boolean }>('/api/user/notifications/read', { method: 'POST' }),

  markSingleNotificationRead: (notificationId: number) =>
    request<{ ok: boolean; notification: UserNotification | null }>(
      `/api/user/notifications/${notificationId}/read`,
      { method: 'POST' },
    ),

  deleteUserNotification: (notificationId: number) =>
    request<{ ok: boolean }>(`/api/user/notifications/${notificationId}`, { method: 'DELETE' }),

  getMyWithdrawals: () => request<{ withdrawals: WithdrawalRequestRecord[] }>('/api/user/withdrawals'),

  submitWithdrawal: (payload: {
    amountUsd: number;
    currency?: SupportedCurrencyCode;
    payoutMethod: 'bank' | 'iban' | 'binance_pay';
    payoutAccount: string;
    note?: string;
  }) =>
    request<{ withdrawal: WithdrawalRequestRecord; user: AuthUser }>('/api/user/withdrawals', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  revokeSession: (sessionId: number) =>
    request<{ ok: boolean }>(`/api/user/sessions/${sessionId}/revoke`, { method: 'POST' }),

  revokeOtherSessions: () =>
    request<{ ok: boolean; revokedCount: number }>('/api/user/sessions/revoke-others', { method: 'POST' }),

  submitDeposit: (payload: {
    methodType: PaymentMethodType;
    amount: number;
    currency?: SupportedCurrencyCode;
    txReference: string;
    proofUrl?: string | null;
    idempotencyKey?: string;
  }) =>
    request<{ deposit: DepositRequestRecord; receipt?: DepositReceipt; user: AuthUser; idempotentReplay?: boolean }>(
      '/api/wallet/deposit',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  getDepositReceipt: (referenceCode: string) =>
    request<{ receipt: DepositReceipt }>(`/api/wallet/receipt/${encodeURIComponent(referenceCode)}`),

  createBinanceOrder: (amount: number, currency?: SupportedCurrencyCode, idempotencyKey?: string) =>
    request<{ configured: boolean; checkoutUrl?: string; qrcodeLink?: string; deposit?: DepositRequestRecord }>(
      '/api/payments/binance/create-order',
      { method: 'POST', body: JSON.stringify({ amount, currency, idempotencyKey }) },
    ),

  getActiveOffers: (placement?: OfferDisplayPlacement) => {
    const qs = placement ? `?placement=${encodeURIComponent(placement)}` : '';
    return request<{
      offers: PromotionalOffer[];
      plans: SubscriptionPlan[];
      currencyContext?: CurrencyContextPayload;
      serverNow: string;
    }>(`/api/offers/active${qs}`);
  },

  quoteSubscription: (payload: { planId: number; offerId?: string | null; couponCode?: string | null }) =>
    request<{ quote: PlanPriceQuote }>('/api/subscriptions/quote', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  purchaseSubscription: (planId: number, offerId?: string | null, couponCode?: string | null) =>
    request<{ user: AuthUser; quote?: PlanPriceQuote }>('/api/subscriptions/purchase', {
      method: 'POST',
      body: JSON.stringify({ planId, offerId: offerId || null, couponCode: couponCode || null }),
    }),

  checkoutSubscriptionGateway: (payload: {
    planId: number;
    methodType: PaymentMethodType;
    offerId?: string | null;
    couponCode?: string | null;
    txReference?: string;
    proofUrl?: string | null;
    idempotencyKey?: string;
  }) =>
    request<{
      transaction: PaymentTransactionRecord;
      quote?: PlanPriceQuote;
      pendingVerification: boolean;
      idempotentReplay?: boolean;
      checkoutUrl?: string | null;
      qrcodeLink?: string | null;
    }>('/api/subscriptions/checkout/gateway', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  uploadImage: (
    file: File,
    scope: UploadScope,
    dimensions?: string,
    onProgress?: (percent: number) => void,
  ): Promise<MediaAsset> => {
    const form = new FormData();
    form.append('file', file);
    form.append('scope', scope);
    if (dimensions) form.append('dimensions', dimensions);

    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/upload', true);
      xhr.withCredentials = true;
      xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
      if (memoryBearerToken) {
        xhr.setRequestHeader('Authorization', `Bearer ${memoryBearerToken}`);
      }

      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && onProgress) {
          onProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
        }
      };

      xhr.onload = () => {
        let parsed: { asset?: MediaAsset; error?: string } = {};
        try {
          parsed = JSON.parse(xhr.responseText || '{}');
        } catch {
          parsed = {};
        }
        if (xhr.status >= 200 && xhr.status < 300 && parsed.asset) {
          onProgress?.(100);
          resolve(parsed.asset);
        } else {
          reject(new Error(parsed.error || `Upload failed (${xhr.status})`));
        }
      };

      xhr.onerror = () => reject(new Error('Network error during file upload.'));
      xhr.send(form);
    });
  },

  getVideoUploadCapacity: () =>
    request<{
      settings: StorageSettingsConfig;
      capacity: EffectiveCapacitySummary;
      activeSessions: UploadSessionSummary[];
    }>('/api/admin/videos/upload/capacity'),

  getVideoUploadStatus: (uploadId: string) =>
    request<{
      session: {
        uploadId: string;
        fileName: string;
        totalBytes: number;
        totalChunks: number;
        receivedChunks: number[];
        chunkSizeBytes?: number;
        status?: string;
        resolution: VideoResolution;
        createdAt: string;
      };
    }>(`/api/admin/videos/upload/status/${encodeURIComponent(uploadId)}`),

  pauseVideoUpload: (uploadId: string) =>
    request<{ ok: boolean }>(`/api/admin/videos/upload/pause/${encodeURIComponent(uploadId)}`, {
      method: 'POST',
    }),

  cancelVideoUpload: (uploadId: string) =>
    request<{ ok: boolean; cancelled: boolean }>(`/api/admin/videos/upload/${encodeURIComponent(uploadId)}`, {
      method: 'DELETE',
    }),

  presignS3VideoUpload: (payload: {
    fileName: string;
    totalBytes: number;
    contentType?: string;
    resolution: VideoResolution;
  }) =>
    request<{
      uploadId: string;
      putUrl: string;
      headers: Record<string, string>;
      s3Key: string;
      publicUrl?: string | null;
    }>('/api/admin/videos/upload/s3-presign', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  completeS3VideoUpload: (payload: {
    uploadId?: string;
    s3Key: string;
    fileName: string;
    totalBytes: number;
    resolution: VideoResolution;
    language?: string;
    audioQuality?: string;
  }) =>
    request<{ source: VideoSourceItem }>('/api/admin/videos/upload/s3-complete', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  uploadVideoChunked: async (
    file: File,
    resolution: VideoResolution,
    opts?: {
      language?: string;
      audioQuality?: string;
      existingUploadId?: string;
      chunkSizeMb?: number;
      provider?: StorageProviderType;
      s3Ready?: boolean;
      onInit?: (uploadId: string, totalChunks: number) => void;
      waitWhilePaused?: () => Promise<boolean>;
      onProgress?: (
        percent: number,
        telemetry: {
          uploadedBytes: number;
          totalBytes: number;
          speedBps: number;
          etaSeconds: number | null;
          uploadId: string;
          completedChunks: number;
          totalChunks: number;
        },
      ) => void;
      signal?: AbortSignal;
    },
  ): Promise<VideoSourceItem> => {
    const fingerprint = getResumableUploadFingerprint(file);

    // Direct-to-S3 object upload when S3 provider is active and credentials are configured
    if (opts?.provider === 's3' && opts?.s3Ready) {
      const presigned = await request<{
        uploadId: string;
        putUrl: string;
        headers: Record<string, string>;
        s3Key: string;
      }>('/api/admin/videos/upload/s3-presign', {
        method: 'POST',
        body: JSON.stringify({
          fileName: file.name,
          totalBytes: file.size,
          contentType: file.type || 'video/mp4',
          resolution,
        }),
        signal: opts?.signal,
      });

      const startedAt = Date.now();
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', presigned.putUrl);
        for (const [k, v] of Object.entries(presigned.headers || {})) {
          if (k.toLowerCase() === 'content-type' || k.toLowerCase().startsWith('x-amz-')) {
            xhr.setRequestHeader(k, v);
          }
        }
        const abortHandler = () => {
          xhr.abort();
          reject(new Error('Video upload cancelled.'));
        };
        opts?.signal?.addEventListener('abort', abortHandler, { once: true });

        xhr.upload.onprogress = (evt) => {
          if (!evt.lengthComputable) return;
          const elapsedSec = Math.max(0.2, (Date.now() - startedAt) / 1000);
          const speedBps = Math.round(evt.loaded / elapsedSec);
          const remaining = Math.max(0, evt.total - evt.loaded);
          const etaSeconds = speedBps > 0 ? Math.ceil(remaining / speedBps) : null;
          const pct = Math.min(96, Math.round((evt.loaded / evt.total) * 96));
          opts?.onProgress?.(pct, {
            uploadedBytes: evt.loaded,
            totalBytes: evt.total,
            speedBps,
            etaSeconds,
            uploadId: presigned.uploadId || presigned.s3Key,
            completedChunks: evt.loaded >= evt.total ? 1 : 0,
            totalChunks: 1,
          });
        };
        xhr.onload = () => {
          opts?.signal?.removeEventListener('abort', abortHandler);
          if (xhr.status >= 200 && xhr.status < 300) resolve();
          else reject(new Error(`S3 upload failed (${xhr.status}). Verify bucket CORS & credentials.`));
        };
        xhr.onerror = () => {
          opts?.signal?.removeEventListener('abort', abortHandler);
          reject(new Error('Network/CORS error while uploading directly to S3 object storage.'));
        };
        xhr.send(file);
      });

      const done = await request<{ source: VideoSourceItem }>('/api/admin/videos/upload/s3-complete', {
        method: 'POST',
        body: JSON.stringify({
          uploadId: presigned.uploadId,
          s3Key: presigned.s3Key,
          fileName: file.name,
          totalBytes: file.size,
          resolution,
          language: opts?.language || 'Original',
          audioQuality: opts?.audioQuality || 'AAC 2.0',
        }),
        signal: opts?.signal,
      });
      opts?.onProgress?.(100, {
        uploadedBytes: file.size,
        totalBytes: file.size,
        speedBps: 0,
        etaSeconds: 0,
        uploadId: presigned.uploadId || presigned.s3Key,
        completedChunks: 1,
        totalChunks: 1,
      });
      return done.source;
    }

    const effectiveChunkMb = Math.max(1, Math.min(64, Math.round(opts?.chunkSizeMb || 4)));
    let chunkSize = effectiveChunkMb * 1024 * 1024;
    let totalChunks = Math.max(1, Math.ceil(file.size / chunkSize));

    const savedMatch = listSavedResumableUploads().find(
      (entry) => entry.fingerprint === fingerprint && entry.resolution === resolution,
    );
    let uploadId = opts?.existingUploadId || savedMatch?.uploadId || '';
    const alreadyUploaded = new Set<number>();

    if (uploadId) {
      try {
        const statusResp = await request<{
          session: { uploadId: string; totalChunks: number; receivedChunks: number[]; chunkSizeBytes?: number };
        }>(`/api/admin/videos/upload/status/${encodeURIComponent(uploadId)}`, {
          signal: opts?.signal,
        });
        if (statusResp.session.chunkSizeBytes && statusResp.session.chunkSizeBytes > 0) {
          chunkSize = statusResp.session.chunkSizeBytes;
          totalChunks = Math.max(1, Math.ceil(file.size / chunkSize));
        }
        if (statusResp.session.totalChunks === totalChunks) {
          for (const idx of statusResp.session.receivedChunks) {
            alreadyUploaded.add(idx);
          }
        } else {
          uploadId = '';
        }
      } catch {
        uploadId = '';
      }
    }

    if (!uploadId) {
      const initResp = await request<{ uploadId: string; fileName: string; totalChunks: number; chunkSizeBytes?: number }>(
        '/api/admin/videos/upload/init',
        {
          method: 'POST',
          body: JSON.stringify({
            fileName: file.name,
            totalBytes: file.size,
            totalChunks,
            chunkSizeBytes: chunkSize,
            resolution,
          }),
          signal: opts?.signal,
        },
      );
      uploadId = initResp.uploadId;
      if (initResp.chunkSizeBytes && initResp.chunkSizeBytes > 0 && initResp.chunkSizeBytes !== chunkSize) {
        chunkSize = initResp.chunkSizeBytes;
        totalChunks = initResp.totalChunks || Math.max(1, Math.ceil(file.size / chunkSize));
      }
    }

    saveResumableUploadEntry({
      fingerprint,
      uploadId,
      fileName: file.name,
      totalBytes: file.size,
      lastModified: file.lastModified,
      resolution,
      totalChunks,
      chunkSizeBytes: chunkSize,
      updatedAt: new Date().toISOString(),
    });

    opts?.onInit?.(uploadId, totalChunks);

    const startedAt = Date.now();
    let sessionSentBytes = 0;

    for (let index = 0; index < totalChunks; index++) {
      if (opts?.signal?.aborted) {
        throw new Error('Video upload cancelled.');
      }
      if (opts?.waitWhilePaused) {
        const shouldContinue = await opts.waitWhilePaused();
        if (!shouldContinue || opts?.signal?.aborted) {
          throw new Error('Video upload cancelled.');
        }
      }

      if (alreadyUploaded.has(index)) {
        const pct = Math.min(95, Math.round(((index + 1) / totalChunks) * 95));
        const uploadedBytes = Math.min(file.size, (index + 1) * chunkSize);
        opts?.onProgress?.(pct, {
          uploadedBytes,
          totalBytes: file.size,
          speedBps: 0,
          etaSeconds: null,
          uploadId,
          completedChunks: index + 1,
          totalChunks,
        });
        continue;
      }

      const start = index * chunkSize;
      const end = Math.min(file.size, start + chunkSize);
      const slice = file.slice(start, end);

      let chunkAttempt = 0;
      const maxAttempts = 3;
      while (chunkAttempt < maxAttempts) {
        chunkAttempt += 1;
        if (opts?.signal?.aborted) {
          throw new Error('Video upload cancelled.');
        }
        try {
          const form = new FormData();
          form.append('uploadId', uploadId);
          form.append('chunkIndex', String(index));
          form.append('chunk', slice, file.name);
          await request<{ ok: boolean }>('/api/admin/videos/upload/chunk', {
            method: 'POST',
            body: form,
            signal: opts?.signal,
          });
          break;
        } catch (err) {
          if (opts?.signal?.aborted || chunkAttempt >= maxAttempts) {
            throw err;
          }
          await new Promise((r) => window.setTimeout(r, chunkAttempt * 800));
        }
      }

      sessionSentBytes += end - start;
      const elapsedSec = Math.max(0.15, (Date.now() - startedAt) / 1000);
      const speedBps = Math.round(sessionSentBytes / elapsedSec);
      const remainingBytes = Math.max(0, file.size - end);
      const etaSeconds = speedBps > 0 ? Math.ceil(remainingBytes / speedBps) : null;
      const pct = Math.min(95, Math.round(((index + 1) / totalChunks) * 95));

      opts?.onProgress?.(pct, {
        uploadedBytes: end,
        totalBytes: file.size,
        speedBps,
        etaSeconds,
        uploadId,
        completedChunks: index + 1,
        totalChunks,
      });
    }

    const done = await request<{ source: VideoSourceItem }>('/api/admin/videos/upload/complete', {
      method: 'POST',
      body: JSON.stringify({
        uploadId,
        resolution,
        language: opts?.language || 'Original',
        audioQuality: opts?.audioQuality || 'AAC 2.0',
      }),
      signal: opts?.signal,
    });
    removeSavedResumableUpload(uploadId);
    removeSavedResumableUpload(fingerprint);
    opts?.onProgress?.(100, {
      uploadedBytes: file.size,
      totalBytes: file.size,
      speedBps: 0,
      etaSeconds: 0,
      uploadId,
      completedChunks: totalChunks,
      totalChunks,
    });
    return done.source;
  },

  // Admin APIs
  getAdminOverview: () => request<AdminOverviewPayload>('/api/admin/overview'),

  adminGetAnalytics: (range: 'today' | '7d' | '30d' | '90d' | 'custom' = '30d', from?: string, to?: string) => {
    const qs = new URLSearchParams({ range });
    if (range === 'custom' && from) qs.set('from', from);
    if (range === 'custom' && to) qs.set('to', to);
    return request<{ analytics: AnalyticsSummary }>(`/api/admin/analytics?${qs.toString()}`);
  },

  adminGetUserActivity: (userId: number) =>
    request<{
      user: AuthUser;
      watchHistory: WatchHistoryEntry[];
      downloadHistory: DownloadHistoryEntry[];
      transactions: WalletTransactionRecord[];
      subscriptions: Array<{
        id: number;
        planId: number;
        planName: string;
        status: string;
        startsAt: string;
        expiresAt: string;
        amountPaid: number;
      }>;
      deposits: DepositRequestRecord[];
      loginHistory: LoginAttemptRecord[];
    }>(`/api/admin/users/${userId}/activity`),

  adminUpdateUser: (
    userId: number,
    payload: { fullName?: string; status?: 'active' | 'suspended' | 'banned'; role?: UserRoleSlug; newPassword?: string },
  ) =>
    request<{ user: AuthUser }>(`/api/admin/users/${userId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  adminUpdateUserPermissions: (
    userId: number,
    permissions: Partial<Record<AdminPermissionSlug, boolean | null>>,
  ) =>
    request<{ user: AuthUser }>(`/api/admin/users/${userId}/permissions`, {
      method: 'PUT',
      body: JSON.stringify({ permissions }),
    }),

  adminGrantSubscription: (payload: {
    userId: number;
    action: 'grant' | 'extend' | 'revoke';
    planId?: number;
    durationDays?: number;
  }) =>
    request<{ user: AuthUser }>('/api/admin/subscriptions/grant', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminAdjustWallet: (userId: number, payload: { direction: 'credit' | 'debit'; amount: number; note: string }) =>
    request<{ transaction: WalletTransactionRecord; user: AuthUser }>(`/api/admin/users/${userId}/wallet`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminReviewDeposit: (depositId: number, decision: 'approve' | 'reject', note: string) =>
    request<{ deposit: DepositRequestRecord }>(`/api/admin/deposits/${depositId}/review`, {
      method: 'POST',
      body: JSON.stringify({ decision, note }),
    }),

  adminGetResolutionDefaults: () =>
    request<{ globalResolutionSettings: GlobalResolutionSettings }>('/api/admin/resolution-defaults'),

  adminSaveResolutionDefaults: (payload: GlobalResolutionSettings) =>
    request<{ globalResolutionSettings: GlobalResolutionSettings }>('/api/admin/resolution-defaults', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  adminGetDownloads: () =>
    request<{
      downloadsGlobalEnabled: boolean;
      downloadHistory: DownloadHistoryEntry[];
      movieDownloadStats: Array<{
        id: string;
        title: string;
        downloadsEnabled: boolean;
        downloadCount: number;
        sourcesCount: number;
      }>;
    }>('/api/admin/downloads'),

  adminListMovies: (params: {
    q?: string;
    year?: string;
    genre?: string;
    category?: string;
    status?: string;
    sort?: string;
    page?: number;
    limit?: number;
  } = {}) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.year && params.year !== 'all') qs.set('year', params.year);
    if (params.genre && params.genre !== 'all') qs.set('genre', params.genre);
    if (params.category && params.category !== 'all') qs.set('category', params.category);
    if (params.status) qs.set('status', params.status);
    if (params.sort) qs.set('sort', params.sort);
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    return request<AdminMoviesListPayload>(`/api/admin/movies?${qs.toString()}`);
  },

  adminSaveMovie: (movie: CatalogMovie, editId?: string) =>
    request<{ movie?: CatalogMovie; movies: CatalogMovie[]; allMovies?: CatalogMovie[] }>(
      editId ? `/api/admin/movies/${encodeURIComponent(editId)}` : '/api/admin/movies',
      {
        method: editId ? 'PUT' : 'POST',
        body: JSON.stringify({ movie }),
      },
    ),

  adminTestSource: (url: string, sourceCategory: VideoSourceCategory) =>
    request<{ result: SourceTestResult }>('/api/admin/sources/test', {
      method: 'POST',
      body: JSON.stringify({ url, sourceCategory }),
    }),

  adminSaveMovieResolutionAccess: (
    movieId: string,
    payload: {
      downloadsEnabled?: boolean;
      defaultQuality?: VideoResolution | 'auto';
      videoSources?: VideoSourceItem[];
      resolutionAccess?: Partial<ResolutionAccessMap>;
    },
  ) =>
    request<{ movie: CatalogMovie; movies: CatalogMovie[]; allMovies?: CatalogMovie[] }>(
      `/api/admin/movies/${encodeURIComponent(movieId)}/resolution-access`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    ),

  adminDuplicateMovie: (movieId: string) =>
    request<{ movie: CatalogMovie; allMovies: CatalogMovie[] }>(
      `/api/admin/movies/${encodeURIComponent(movieId)}/duplicate`,
      { method: 'POST' },
    ),

  adminUpdateMovieStatus: (
    movieId: string,
    payload: {
      status?: MovieStatus;
      featured?: boolean;
      featuredOrder?: number | null;
      isTrending?: boolean;
      isRecommended?: boolean;
      isPremium?: boolean;
      downloadsEnabled?: boolean;
    },
  ) =>
    request<{ movie: CatalogMovie; movies: CatalogMovie[]; allMovies?: CatalogMovie[] }>(
      `/api/admin/movies/${encodeURIComponent(movieId)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    ),

  adminSaveFeaturedMovies: (featuredIds: string[]) =>
    request<{ featuredIds: string[]; movies: CatalogMovie[]; allMovies?: CatalogMovie[] }>(
      '/api/admin/movies/featured',
      {
        method: 'PUT',
        body: JSON.stringify({ featuredIds }),
      },
    ),

  adminBulkMovies: (ids: string[], action: 'publish' | 'unpublish' | 'archive' | 'soft_delete' | 'restore') =>
    request<{ updatedCount: number; movies: CatalogMovie[]; allMovies?: CatalogMovie[] }>('/api/admin/movies/bulk', {
      method: 'POST',
      body: JSON.stringify({ ids, action }),
    }),

  adminDeleteMovie: (movieId: string, permanent = false) =>
    request<{ movies: CatalogMovie[]; allMovies?: CatalogMovie[] }>(
      `/api/admin/movies/${encodeURIComponent(movieId)}${permanent ? '?permanent=1' : ''}`,
      { method: 'DELETE' },
    ),

  adminSaveScreenshots: (movieId: string, screenshots: GalleryStill[], gallery?: GalleryStill[]) =>
    request<{ movie: CatalogMovie; movies: CatalogMovie[]; allMovies?: CatalogMovie[] }>(
      `/api/admin/movies/${encodeURIComponent(movieId)}/screenshots`,
      {
        method: 'PUT',
        body: JSON.stringify({ screenshots, gallery: gallery ?? screenshots }),
      },
    ),

  adminDeleteScreenshot: (movieId: string, stillId: string) =>
    request<{ movie: CatalogMovie; allMovies?: CatalogMovie[] }>(
      `/api/admin/movies/${encodeURIComponent(movieId)}/screenshots/${encodeURIComponent(stillId)}`,
      { method: 'DELETE' },
    ),

  adminDeleteUnreferencedMedia: (url: string) =>
    request<{ ok: boolean; deleted: boolean }>('/api/admin/media/delete', {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),

  adminGetCategories: () => request<{ categories: CategoryItem[]; genres: GenreItem[] }>('/api/admin/categories'),

  adminSaveCategory: (payload: { id?: number; name: string; slug?: string; description?: string }) =>
    request<{ categories: CategoryItem[] }>('/api/admin/categories', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminDeleteCategory: (id: number) =>
    request<{ categories: CategoryItem[] }>(`/api/admin/categories/${id}`, { method: 'DELETE' }),

  adminSaveGenre: (name: string) =>
    request<{ genres: GenreItem[] }>('/api/admin/genres', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),

  adminDeleteGenre: (id: number) =>
    request<{ genres: GenreItem[] }>(`/api/admin/genres/${id}`, { method: 'DELETE' }),

  adminSaveSeries: (series: CatalogSeries) =>
    request<{ series: CatalogSeries[] }>('/api/admin/series', {
      method: 'POST',
      body: JSON.stringify({ series }),
    }),

  adminDeleteSeries: (seriesId: string) =>
    request<{ series: CatalogSeries[] }>(`/api/admin/series/${encodeURIComponent(seriesId)}`, {
      method: 'DELETE',
    }),

  adminSavePaymentMethods: (methods: PaymentMethodConfig[]) =>
    request<{ paymentMethods: PaymentMethodConfig[] }>('/api/admin/payment-methods', {
      method: 'PUT',
      body: JSON.stringify({ methods }),
    }),

  adminSavePlan: (plan: Partial<SubscriptionPlan>) =>
    request<{ plans: SubscriptionPlan[] }>('/api/admin/plans', {
      method: 'POST',
      body: JSON.stringify(plan),
    }),

  adminDeletePlan: (planId: number) =>
    request<{ plans: SubscriptionPlan[] }>(`/api/admin/plans/${planId}`, { method: 'DELETE' }),

  adminGetPromotionsOverview: () => request<AdminPromotionsOverview>('/api/admin/promotions/overview'),

  adminSaveOffer: (offer: Partial<PromotionalOffer>) =>
    request<{ offer: PromotionalOffer; offers: PromotionalOffer[] }>('/api/admin/offers', {
      method: 'POST',
      body: JSON.stringify(offer),
    }),

  adminSetOfferStatus: (offerId: string, manualStatus: PromotionalOffer['manualStatus']) =>
    request<{ offer: PromotionalOffer }>(`/api/admin/offers/${encodeURIComponent(offerId)}/status`, {
      method: 'POST',
      body: JSON.stringify({ manualStatus }),
    }),

  adminDuplicateOffer: (offerId: string) =>
    request<{ offer: PromotionalOffer }>(`/api/admin/offers/${encodeURIComponent(offerId)}/duplicate`, {
      method: 'POST',
    }),

  adminArchiveExpiredOffers: () =>
    request<{ archivedCount: number; offers: PromotionalOffer[] }>('/api/admin/offers/archive-expired', {
      method: 'POST',
    }),

  adminDeleteOffer: (offerId: string) =>
    request<{ ok: boolean }>(`/api/admin/offers/${encodeURIComponent(offerId)}`, { method: 'DELETE' }),

  adminSaveCoupon: (coupon: Partial<PromoCoupon>) =>
    request<{ coupon: PromoCoupon; coupons: PromoCoupon[] }>('/api/admin/coupons', {
      method: 'POST',
      body: JSON.stringify(coupon),
    }),

  adminDeleteCoupon: (couponId: string) =>
    request<{ ok: boolean }>(`/api/admin/coupons/${encodeURIComponent(couponId)}`, { method: 'DELETE' }),

  adminSetSubscriptionStatus: (
    subscriptionId: number,
    payload: { action: 'suspend' | 'reactivate' | 'extend' | 'cancel'; days?: number; notes?: string },
  ) =>
    request<{ subscription: unknown }>(`/api/admin/subscriptions/${subscriptionId}/status`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminVerifyPaymentTransaction: (
    transactionId: number,
    payload: { decision: 'approve' | 'fail' | 'refund'; note?: string },
  ) =>
    request<{ transaction: PaymentTransactionRecord }>(`/api/admin/transactions/${transactionId}/verify`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminSaveSiteSettings: (payload: Partial<PublicSiteConfig>) =>
    request<{ siteConfig: PublicSiteConfig }>('/api/admin/site-settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  adminUpdateTicket: (ticketId: number, payload: { status: SupportTicket['status']; adminReply: string }) =>
    request<{ ticket: SupportTicket }>(`/api/admin/tickets/${ticketId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  // Hosting, Server Limits & Storage Architecture Admin APIs
  adminGetStorageOverview: async (): Promise<StorageOverviewPayload> => {
    const res = await request<{ overview: StorageOverviewPayload }>('/api/admin/storage/overview');
    return res.overview;
  },

  adminSaveStorageSettings: async (payload: {
    appEnvironment?: AppEnvironment;
    hostingProfile?: HostingProfileId;
    activeProvider?: StorageProviderType;
    localStoragePath?: string;
    tempChunkPath?: string;
    configuredMaxUploadMb?: number;
    chunkSizeMb?: number;
    chunkRetentionHours?: number;
    proxyBodyLimitMb?: number;
    uploadRateLimitPerHour?: number;
    storageQuotaGb?: number;
    enableBackgroundProbe?: boolean;
    s3?: Partial<StorageSettingsConfig['s3']>;
  }): Promise<StorageOverviewPayload> => {
    const res = await request<{ overview: StorageOverviewPayload }>('/api/admin/storage/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    return res.overview;
  },

  adminCleanupChunks: (forceAll = false) =>
    request<{ removedFolders: number; freedBytes: number; freedLabel: string }>('/api/admin/storage/cleanup-chunks', {
      method: 'POST',
      body: JSON.stringify({ forceAll }),
    }),

  adminValidateDeployment: () =>
    request<{ validation: DeploymentValidationResult }>('/api/admin/storage/validate', {
      method: 'POST',
    }),

  adminTestS3: async (override?: { endpoint?: string; region?: string; bucket?: string; forcePathStyle?: boolean }) => {
    const res = await request<{ result: { ok: boolean; status: number; message: string } }>('/api/admin/storage/test-s3', {
      method: 'POST',
      body: JSON.stringify(override || {}),
    });
    return res.result;
  },

  adminDownloadBackupManifest: async (): Promise<Record<string, unknown>> => {
    const res = await request<{ manifest: Record<string, unknown> }>('/api/admin/storage/backup', {
      method: 'POST',
    });
    return res.manifest;
  },

  adminDeleteStoredFile: (storageKey: string, force = false) =>
    request<{ ok: boolean; deleted: boolean }>(
      `/api/admin/storage/files/${encodeURIComponent(storageKey)}${force ? '?force=1' : ''}`,
      { method: 'DELETE' },
    ),

  adminDeleteUploadSession: (uploadId: string) =>
    request<{ ok: boolean }>(`/api/admin/storage/sessions/${encodeURIComponent(uploadId)}`, {
      method: 'DELETE',
    }),

  adminClearStorageLogs: () =>
    request<{ ok: boolean }>('/api/admin/storage/logs', {
      method: 'DELETE',
    }),

  // Safe User Deletion
  adminPreviewDeleteUser: (userId: number) =>
    request<{ preview: DeleteUserImpactPreview }>(`/api/admin/users/${userId}/preview-delete`),

  adminDeleteUser: (userId: number, confirmPassword: string, confirmEmail: string) =>
    request<{ ok: boolean; deletedUserId: number }>(`/api/admin/users/${userId}`, {
      method: 'DELETE',
      body: JSON.stringify({ confirmPassword, confirmEmail }),
    }),

  // Deposits Refund & Export + Currency / Exchange Rate Controls
  adminRefundDeposit: (depositId: number, reason: string, allowNegativeBalance = false) =>
    request<{ deposit: DepositRequestRecord }>(`/api/admin/deposits/${depositId}/refund`, {
      method: 'POST',
      body: JSON.stringify({ reason, allowNegativeBalance }),
    }),

  adminSaveCurrencies: (currencies: Array<{ code: SupportedCurrencyCode; enabled: boolean; symbol?: string }>) =>
    request<{ currencies: CurrencyConfig[] }>('/api/admin/currencies', {
      method: 'PUT',
      body: JSON.stringify({ currencies }),
    }),

  adminSyncExchangeRates: () =>
    request<{ ok: boolean; source: string; message: string; exchangeRates: Record<SupportedCurrencyCode, ExchangeRateRecord> }>(
      '/api/admin/exchange-rates/sync',
      { method: 'POST' },
    ),

  adminSaveExchangeRate: (currency: SupportedCurrencyCode, rateFromUsd: number, manualOverride: boolean) =>
    request<{ exchangeRates: Record<SupportedCurrencyCode, ExchangeRateRecord> }>('/api/admin/exchange-rates', {
      method: 'PUT',
      body: JSON.stringify({ currency, rateFromUsd, manualOverride }),
    }),

  adminSavePaymentControls: (payload: Partial<PaymentControlSettings>) =>
    request<{ paymentControls: PaymentControlSettings }>('/api/admin/payment-controls', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  // Trash & Soft-Delete Recovery Center
  adminGetTrash: () =>
    request<{ trashItems: MediaTrashItem[]; trashSettings: TrashSettings }>('/api/admin/trash'),

  adminRestoreTrashItem: (trashId: string) =>
    request<{ ok: boolean; message: string; trashItems: MediaTrashItem[] }>(
      `/api/admin/trash/${encodeURIComponent(trashId)}/restore`,
      { method: 'POST' },
    ),

  adminPermanentlyDeleteTrashItem: (trashId: string) =>
    request<{ ok: boolean; deletedFiles: string[]; preservedSharedFiles: string[]; trashItems: MediaTrashItem[] }>(
      `/api/admin/trash/${encodeURIComponent(trashId)}`,
      { method: 'DELETE' },
    ),

  adminEmptyTrash: (ids?: string[]) =>
    request<{
      ok: boolean;
      deletedCount: number;
      deletedFiles: string[];
      preservedSharedFiles: string[];
      trashItems: MediaTrashItem[];
    }>('/api/admin/trash/empty', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),

  adminSaveTrashSettings: (payload: Partial<TrashSettings>) =>
    request<{ trashSettings: TrashSettings }>('/api/admin/trash/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  adminTrashMovieSource: (movieId: string, sourceId: string) =>
    request<{ movie: CatalogMovie; trashItem: MediaTrashItem; trashItems: MediaTrashItem[] }>(
      `/api/admin/movies/${encodeURIComponent(movieId)}/sources/${encodeURIComponent(sourceId)}/trash`,
      { method: 'POST' },
    ),

  adminTrashEpisode: (seriesId: string, episodeCode: string) =>
    request<{ series: CatalogSeries; trashItem: MediaTrashItem; trashItems: MediaTrashItem[] }>(
      `/api/admin/series/${encodeURIComponent(seriesId)}/episodes/${encodeURIComponent(episodeCode)}/trash`,
      { method: 'POST' },
    ),

  adminTrashMovieImage: (movieId: string, slot: 'poster' | 'backdrop' | 'thumbnail') =>
    request<{ movie: CatalogMovie; trashItem: MediaTrashItem; trashItems: MediaTrashItem[] }>(
      `/api/admin/movies/${encodeURIComponent(movieId)}/images/trash`,
      { method: 'POST', body: JSON.stringify({ slot }) },
    ),

  // 24/7 AI Chatbot & Real-Time Live Support Chat (Public & Member)
  getChatbotConfig: () =>
    request<{ settings: ChatbotSettings; onlineAgentsCount: number }>('/api/support/chatbot/config'),

  sendChatbotMessage: (payload: { conversationId?: string; message: string; visitorName?: string }) =>
    request<{
      conversation: ChatbotConversationRecord;
      reply: ChatbotMessageEntry;
      shouldSuggestEscalation: boolean;
    }>('/api/support/chatbot/message', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  uploadLiveChatAttachment: async (file: File): Promise<LiveChatAttachment> => {
    const form = new FormData();
    form.append('file', file);
    const res = await request<{ attachment: LiveChatAttachment }>('/api/support/live-chat/attachment', {
      method: 'POST',
      body: form,
    });
    return res.attachment;
  },

  startLiveChat: (payload: {
    visitorName?: string;
    visitorEmail?: string;
    subject?: string;
    message: string;
    attachment?: LiveChatAttachment | null;
    escalatedFromChatbotId?: string | null;
  }) =>
    request<{ conversation: LiveChatConversation; visitorChatToken: string; onlineAgentsCount: number }>(
      '/api/support/live-chat/start',
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  getMyLiveChats: () =>
    request<{ conversations: LiveChatConversation[]; onlineAgentsCount: number }>('/api/support/live-chat/my'),

  getLiveChat: (conversationId: string, chatToken?: string) =>
    request<{ conversation: LiveChatConversation; onlineAgentsCount: number }>(
      `/api/support/live-chat/${encodeURIComponent(conversationId)}`,
      chatToken ? { headers: { 'X-Chat-Token': chatToken } } : {},
    ),

  sendLiveChatMessage: (
    conversationId: string,
    payload: { text?: string; attachment?: LiveChatAttachment | null },
    chatToken?: string,
  ) =>
    request<{ message: LiveChatMessage; conversation: LiveChatConversation }>(
      `/api/support/live-chat/${encodeURIComponent(conversationId)}/message`,
      {
        method: 'POST',
        headers: chatToken ? { 'X-Chat-Token': chatToken } : undefined,
        body: JSON.stringify({ ...payload, chatToken }),
      },
    ),

  // Admin Support, Maintenance, Updates & Super Admin Overview
  adminGetSupportOverview: () =>
    request<{
      chatbotSettings: ChatbotSettings;
      chatbotLogs: ChatbotConversationRecord[];
      liveChats: LiveChatConversation[];
      cannedReplies: LiveChatCannedReply[];
      onlineAgents: Array<{ userId: number; name: string; role: UserRoleSlug; lastSeenAt: string }>;
      tickets: SupportTicket[];
    }>('/api/admin/support/overview'),

  adminSaveChatbotSettings: (payload: Partial<ChatbotSettings>) =>
    request<{ chatbotSettings: ChatbotSettings }>('/api/admin/chatbot/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  adminSetAgentPresence: (online: boolean) =>
    request<{ ok: boolean; onlineAgents: Array<{ userId: number; name: string; role: UserRoleSlug; lastSeenAt: string }> }>(
      '/api/admin/live-chat/presence',
      { method: 'POST', body: JSON.stringify({ online }) },
    ),

  adminSaveCannedReplies: (cannedReplies: LiveChatCannedReply[]) =>
    request<{ cannedReplies: LiveChatCannedReply[] }>('/api/admin/live-chat/canned-replies', {
      method: 'PUT',
      body: JSON.stringify({ cannedReplies }),
    }),

  adminAssignLiveChat: (
    conversationId: string,
    payload: { assignedAgentId?: number | null; status?: LiveChatConversation['status'] },
  ) =>
    request<{ conversation: LiveChatConversation }>(
      `/api/admin/live-chat/${encodeURIComponent(conversationId)}/assign`,
      { method: 'PUT', body: JSON.stringify(payload) },
    ),

  adminGetMaintenance: () =>
    request<{ maintenance: MaintenanceSettings; logs: MaintenanceActivityLog[] }>('/api/admin/maintenance'),

  adminSaveMaintenance: (payload: Partial<MaintenanceSettings>) =>
    request<{ maintenance: MaintenanceSettings; logs: MaintenanceActivityLog[] }>('/api/admin/maintenance', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  adminGetUpdates: () => request<{ appUpdates: AppUpdateState }>('/api/admin/updates'),

  adminCheckUpdates: () =>
    request<{ appUpdates: AppUpdateState; diskMigrations: string[] }>('/api/admin/updates/check', {
      method: 'POST',
    }),

  adminRecordBackup: () =>
    request<{ ok: boolean; appUpdates: AppUpdateState; backupManifest: Record<string, unknown> }>(
      '/api/admin/updates/record-backup',
      { method: 'POST' },
    ),

  adminGetSuperAdminOverview: () => request<SuperAdminOverviewPayload>('/api/admin/super-admin/overview'),

  // Automatic CSV Movie Importer
  adminPreviewCsv: (csvText: string, mapping?: Record<string, CsvCanonicalField>) =>
    request<{ preview: CsvPreviewPayload }>('/api/admin/csv/preview', {
      method: 'POST',
      body: JSON.stringify({ csvText, mapping }),
    }),

  adminLoadSampleCsv: () =>
    request<{ fileName: string; csvText: string; preview: CsvPreviewPayload }>('/api/admin/csv/sample'),

  adminImportCsv: (payload: {
    csvText: string;
    fileName: string;
    mapping?: Record<string, CsvCanonicalField>;
    selectedRowIndices?: number[];
    duplicateMode: 'skip' | 'update_unmodified' | 'overwrite_all';
    targetStatus: 'published' | 'draft';
  }) =>
    request<{
      batch: CsvImportBatch;
      importedMovies: CatalogMovie[];
      allMovies: CatalogMovie[];
      categories: CategoryItem[];
      genres: GenreItem[];
    }>('/api/admin/csv/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminGetCsvHistory: () => request<{ batches: CsvImportBatch[] }>('/api/admin/csv/history'),

  // Android App & APK Release Manager
  getAppLatest: () => request<{ appInfo: AppDownloadInfo }>('/api/app/latest'),

  adminGetAppReleases: () =>
    request<{
      releases: Array<Omit<ApkReleaseItem, 'storageKey'>>;
      config: AppDownloadConfig;
      appInfo: AppDownloadInfo;
    }>('/api/admin/app/releases'),

  adminSaveAppConfig: (payload: Partial<AppDownloadConfig>) =>
    request<{ config: AppDownloadConfig; appInfo: AppDownloadInfo }>('/api/admin/app/config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  adminUploadApk: async (formData: FormData) => {
    return request<{
      release: Omit<ApkReleaseItem, 'storageKey'>;
      releases: Array<Omit<ApkReleaseItem, 'storageKey'>>;
      appInfo: AppDownloadInfo;
    }>('/api/admin/app/releases', {
      method: 'POST',
      body: formData,
    });
  },

  adminActivateApkRelease: (releaseId: string) =>
    request<{ releases: Array<Omit<ApkReleaseItem, 'storageKey'>> }>(
      `/api/admin/app/releases/${encodeURIComponent(releaseId)}/activate`,
      { method: 'POST' },
    ),

  adminDeleteApkRelease: (releaseId: string) =>
    request<{ releases: Array<Omit<ApkReleaseItem, 'storageKey'>> }>(
      `/api/admin/app/releases/${encodeURIComponent(releaseId)}`,
      { method: 'DELETE' },
    ),

  // Unified Notifications & Broadcasts
  adminGetNotifications: () =>
    request<{ notifications: AdminNotification[]; unreadCount: number }>('/api/admin/notifications'),

  adminMarkAllNotificationsRead: () =>
    request<{ ok: boolean }>('/api/admin/notifications/read', { method: 'POST' }),

  adminMarkNotificationRead: (notificationId: number) =>
    request<{ ok: boolean; notification: AdminNotification | null }>(
      `/api/admin/notifications/${notificationId}/read`,
      { method: 'POST' },
    ),

  adminDeleteNotification: (notificationId: number) =>
    request<{ ok: boolean }>(`/api/admin/notifications/${notificationId}`, { method: 'DELETE' }),

  adminBroadcastNotification: (payload: {
    title: string;
    message: string;
    audience: 'all' | 'premium' | 'standard';
    actionUrl?: string;
  }) =>
    request<{ ok: boolean; recipientsCount: number }>('/api/admin/notifications/broadcast', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Withdrawals Review Queue
  adminGetWithdrawals: () => request<{ withdrawals: WithdrawalRequestRecord[] }>('/api/admin/withdrawals'),

  adminReviewWithdrawal: (withdrawalId: number, decision: 'approve' | 'reject', note?: string) =>
    request<{ withdrawal: WithdrawalRequestRecord }>(`/api/admin/withdrawals/${withdrawalId}/review`, {
      method: 'POST',
      body: JSON.stringify({ decision, note }),
    }),

  // Growth, Announcements, Popups, Disclaimer, Custom CSS, GA4 & Bing IndexNow
  adminGetGrowthOverview: () => request<AdminGrowthOverview>('/api/admin/growth/overview'),

  adminSaveAnnouncement: (payload: Partial<AnnouncementBarItem>) =>
    request<{ announcement: AnnouncementBarItem; announcements: AnnouncementBarItem[] }>('/api/admin/announcements', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminDeleteAnnouncement: (id: string) =>
    request<{ ok: boolean; announcements: AnnouncementBarItem[] }>(
      `/api/admin/announcements/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    ),

  adminSavePopup: (payload: Partial<SitePopupItem>) =>
    request<{ popup: SitePopupItem; popups: SitePopupItem[] }>('/api/admin/popups', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminDeletePopup: (id: string) =>
    request<{ ok: boolean; popups: SitePopupItem[] }>(`/api/admin/popups/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  adminSaveDisclaimer: (payload: Partial<DisclaimerSettings> & { bumpVersion?: boolean }) =>
    request<{ disclaimer: DisclaimerSettings }>('/api/admin/disclaimer', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  adminSaveCustomCss: (
    payload: Partial<Pick<CustomCssSettings, 'frontendEnabled' | 'frontendCss' | 'adminEnabled' | 'adminCss'>> & {
      note?: string;
    },
  ) =>
    request<{ customCss: CustomCssSettings; customCssVersions: CustomCssVersionItem[] }>('/api/admin/custom-css', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  adminRestoreCssVersion: (versionId: string) =>
    request<{ customCss: CustomCssSettings; customCssVersions: CustomCssVersionItem[] }>(
      `/api/admin/custom-css/restore/${encodeURIComponent(versionId)}`,
      { method: 'POST' },
    ),

  adminSaveAnalyticsSettings: (payload: Partial<AnalyticsIntegrationSettings>) =>
    request<{ analytics: AnalyticsIntegrationSettings }>('/api/admin/analytics-settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  adminPingBingIndexNow: (urls?: string[]) =>
    request<{ ok: boolean; status: number; submittedUrls: string[]; message: string }>(
      '/api/admin/seo/indexnow-ping',
      {
        method: 'POST',
        body: JSON.stringify({ urls }),
      },
    ),
};

