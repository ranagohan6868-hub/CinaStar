import React, { useCallback, useEffect, useState } from 'react';
import { AdminOverviewPayload, api } from '../api/client';
import { PasswordInput } from './PasswordInput';
import { AdminSection, WatchHistoryEntry } from '../types/catalog';
import {
  AccountStatus,
  AdSlotSetting,
  AdminPermissionSlug,
  AdminUserRow,
  AnalyticsSummary,
  AuthUser,
  CatalogMovie,
  DeleteUserImpactPreview,
  DepositRequestRecord,
  DownloadAccessLevel,
  DownloadHistoryEntry,
  GlobalResolutionSettings,
  LoginAttemptRecord,
  PaymentMethodConfig,
  PlatformSeoSettings,
  ResolutionAccessLevel,
  SubscriptionPlan,
  SupportTicket,
  UserRoleSlug,
  VIDEO_RESOLUTIONS,
  VideoResolution,
  WalletTransactionRecord,
  WebsiteSettings,
  WithdrawalRequestRecord,
} from '../types/platform';
import { MediaImage } from './MediaImage';

interface SharedAdminProps {
  overview: AdminOverviewPayload;
  currentAdmin: AuthUser;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

const PERMISSION_META: Array<{ slug: AdminPermissionSlug; label: string; group: string; adminLevel?: boolean }> = [
  { slug: 'upload_movies', label: 'Upload Movies & Video Sources', group: 'Catalog' },
  { slug: 'edit_movies', label: 'Edit Movies & Series', group: 'Catalog' },
  { slug: 'delete_movies', label: 'Delete Movies & Series', group: 'Catalog', adminLevel: true },
  { slug: 'manage_trash', label: 'Manage Trash & Media Recovery', group: 'Catalog', adminLevel: true },
  { slug: 'manage_downloads', label: 'Manage Downloads & Resolutions', group: 'Catalog', adminLevel: true },
  { slug: 'manage_users', label: 'Manage Users & Activity', group: 'Users', adminLevel: true },
  { slug: 'change_user_roles', label: 'Change User Roles & Permissions', group: 'Users', adminLevel: true },
  { slug: 'manage_wallets', label: 'Adjust User Wallets', group: 'Finance', adminLevel: true },
  { slug: 'manage_payments', label: 'Review Deposits & Gateways', group: 'Finance', adminLevel: true },
  { slug: 'manage_currencies', label: 'Manage Currencies & Rates', group: 'Finance', adminLevel: true },
  { slug: 'manage_plans', label: 'Manage Premium Plans', group: 'Finance', adminLevel: true },
  { slug: 'manage_support_chat', label: 'Live Support & Tickets', group: 'Support' },
  { slug: 'manage_chatbot', label: 'Configure AI Chatbot & FAQs', group: 'Support', adminLevel: true },
  { slug: 'access_analytics', label: 'Access Platform Analytics', group: 'Platform' },
  { slug: 'manage_website_settings', label: 'Manage Site & Legal CMS', group: 'Platform', adminLevel: true },
  { slug: 'manage_maintenance', label: 'Maintenance & Updates Gate', group: 'Platform', adminLevel: true },
  { slug: 'manage_seo', label: 'Manage SEO Settings', group: 'Platform', adminLevel: true },
  { slug: 'manage_ads', label: 'Manage Google AdSense Slots', group: 'Platform', adminLevel: true },
];

const ROLE_INHERITED_DEFAULTS: Record<UserRoleSlug, AdminPermissionSlug[]> = {
  super_admin: PERMISSION_META.map((p) => p.slug),
  admin: [
    'upload_movies',
    'edit_movies',
    'delete_movies',
    'manage_trash',
    'manage_users',
    'manage_plans',
    'manage_payments',
    'manage_wallets',
    'manage_currencies',
    'manage_downloads',
    'manage_support_chat',
    'manage_chatbot',
    'manage_website_settings',
    'manage_maintenance',
    'access_analytics',
    'manage_seo',
    'manage_ads',
  ],
  moderator: ['upload_movies', 'edit_movies', 'access_analytics', 'manage_support_chat'],
  support_agent: ['access_analytics', 'manage_support_chat'],
  premium_user: [],
  standard_user: [],
};

const ADMIN_LEVEL_PERM_SET = new Set<AdminPermissionSlug>(
  PERMISSION_META.filter((p) => p.adminLevel).map((p) => p.slug),
);

function createDefaultGlobalResolutionSettings(): GlobalResolutionSettings {
  return {
    downloadsGlobalEnabled: true,
    rules: {
      '240p': { watchAccess: 'free', downloadAccess: 'free' },
      '360p': { watchAccess: 'free', downloadAccess: 'free' },
      '480p': { watchAccess: 'free', downloadAccess: 'free' },
      '720p': { watchAccess: 'free', downloadAccess: 'free' },
      '1080p': { watchAccess: 'premium', downloadAccess: 'premium' },
      '1440p': { watchAccess: 'premium', downloadAccess: 'premium' },
      '2160p': { watchAccess: 'premium', downloadAccess: 'premium' },
    },
  };
}

/* ==================== 1. OVERVIEW & ANALYTICS ==================== */
export const AdminOverviewDashboard: React.FC<
  SharedAdminProps & {
    movies: CatalogMovie[];
    onEditMovie: (id: string) => void;
    onCreateMovie: (title: string, year: string, genre: string, qualityTier: string, isPremium: boolean) => void;
    onNavigateSection: (sec: AdminSection) => void;
  }
> = ({ overview, currentAdmin, movies, onEditMovie, onCreateMovie, onNavigateSection }) => {
  const [newTitle, setNewTitle] = useState('');
  const [newYear, setNewYear] = useState('2026');
  const [newGenre, setNewGenre] = useState('Thriller');
  const [newTier, setNewTier] = useState('4K UHD · Dolby');
  const [newPremium, setNewPremium] = useState(false);

  const [range, setRange] = useState<'today' | '7d' | '30d' | '90d' | 'custom'>('30d');
  const [customFrom, setCustomFrom] = useState(() =>
    new Date(Date.now() - 14 * 86400 * 1000).toISOString().slice(0, 10),
  );
  const [customTo, setCustomTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);

  const canAnalytics =
    currentAdmin.role === 'super_admin' || currentAdmin.permissions?.includes('access_analytics');

  const loadAnalytics = useCallback(
    async (nextRange: 'today' | '7d' | '30d' | '90d' | 'custom', fromVal?: string, toVal?: string) => {
      if (!canAnalytics) return;
      setAnalyticsLoading(true);
      try {
        const res = await api.adminGetAnalytics(nextRange, fromVal, toVal);
        setAnalytics(res.analytics);
      } catch {
        // Fallback smoothly to overview stats
      } finally {
        setAnalyticsLoading(false);
      }
    },
    [canAnalytics],
  );

  useEffect(() => {
    loadAnalytics(range, range === 'custom' ? customFrom : undefined, range === 'custom' ? customTo : undefined);
  }, [range, customFrom, customTo, loadAnalytics]);

  const s = overview.stats;
  const totals = analytics?.totals;

  const kpis = [
    {
      label: 'Movies & Categories',
      value: `${totals?.moviesCount ?? s.totalMovies} / ${s.totalCategories ?? overview.categories?.length ?? 0}`,
      sub: `${s.importedMoviesCount ?? 0} CSV · ${s.manualMoviesCount ?? 0} manual · ${totals?.seriesCount ?? s.totalSeries} series`,
    },
    {
      label: 'CSV Imports & Errors',
      value: `${s.latestImportsCount ?? 0} imported`,
      sub: `${s.failedImportsCount ?? 0} failed rows · ${overview.csvImportBatches?.length ?? 0} batches`,
    },
    {
      label: 'Members & Views',
      value: `${totals?.usersCount ?? s.totalUsers} users`,
      sub: `${totals?.viewsTotal ?? 0} views · ${totals?.downloadsTotal ?? 0} dl · ${totals?.premiumUsersCount ?? s.premiumUsers} pro`,
    },
    {
      label: 'Revenue & Android App',
      value: `$${(totals?.revenueTotal ?? s.totalRevenue).toFixed(2)}`,
      sub: `APK ${s.currentApkVersion ? `v${s.currentApkVersion}` : 'Pending'} · ${s.pendingDeposits} pending deposits`,
    },
  ];

  const handleQuickCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    onCreateMovie(newTitle.trim(), newYear, newGenre, newTier, newPremium);
    setNewTitle('');
  };

  const chartPoints = analytics?.seriesChart || [];
  const maxViewsOrDownloads = Math.max(
    1,
    ...chartPoints.map((p) => Math.max(p.views, p.downloads, p.registrations, p.revenue)),
  );

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Analytics Range Filter */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'today', label: 'Today' },
              { id: '7d', label: '7 Days' },
              { id: '30d', label: '30 Days' },
              { id: '90d', label: '90 Days' },
              { id: 'custom', label: 'Custom Range' },
            ] as const
          ).map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setRange(r.id)}
              className={`px-3 py-1.5 rounded font-label text-label-sm transition-colors ${
                range === r.id
                  ? 'bg-dark-primary text-dark-on-primary'
                  : 'bg-dark-surface-container-lowest border border-dark-outline-variant text-dark-on-surface-variant hover:text-dark-on-surface'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>

        {range === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 text-body-sm">
            <input
              type="date"
              aria-label="Analytics start date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1 text-body-sm"
            />
            <span className="text-dark-on-surface-variant">to</span>
            <input
              type="date"
              aria-label="Analytics end date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1 text-body-sm"
            />
          </div>
        )}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-gutter-md">
        {kpis.map((k) => (
          <div
            key={k.label}
            className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-1"
          >
            <span className="font-label text-label-sm text-dark-on-surface-variant">{k.label}</span>
            <span className="font-display text-headline-lg text-dark-on-surface tabular-nums">{k.value}</span>
            <span className="font-body text-body-sm text-dark-primary">{k.sub}</span>
          </div>
        ))}
      </div>

      {/* Multi-Series Activity & Quick Add */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md">
        <div className="lg:col-span-7 bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-title text-title-md text-dark-on-surface">
                Views, Downloads &amp; Revenue Trend
              </h2>
              <p className="font-body text-body-sm text-dark-on-surface-variant">
                {analyticsLoading ? 'Refreshing period metrics...' : `Range: ${range.toUpperCase()}`}
              </p>
            </div>
            <div className="flex items-center gap-3 text-label-sm font-label">
              <span className="text-dark-primary">■ Views</span>
              <span className="text-emerald-400">■ Downloads</span>
              <span className="text-accent-gold">■ Revenue ($)</span>
            </div>
          </div>

          {chartPoints.length > 0 ? (
            <svg viewBox="0 0 490 155" className="w-full h-40" role="img" aria-label="Platform analytics chart">
              {chartPoints.map((pt, idx) => {
                const groupX = 14 + idx * 68;
                const hViews = Math.max(4, Math.round((pt.views / maxViewsOrDownloads) * 95));
                const hDl = Math.max(4, Math.round((pt.downloads / maxViewsOrDownloads) * 95));
                const hRev = Math.max(4, Math.round((pt.revenue / maxViewsOrDownloads) * 95));
                return (
                  <g key={`${pt.label}-${idx}`}>
                    <rect x={groupX} y={120 - hViews} width="14" height={hViews} rx="2" fill="#F5C518" />
                    <rect x={groupX + 16} y={120 - hDl} width="14" height={hDl} rx="2" fill="#10B981" />
                    <rect x={groupX + 32} y={120 - hRev} width="14" height={hRev} rx="2" fill="#38BDF8" />
                    <text x={groupX + 23} y="140" textAnchor="middle" fill="#94A3B8" fontSize="10">
                      {pt.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          ) : (
            <div className="h-36 flex items-center justify-center text-body-sm text-dark-on-surface-variant">
              Platform summary loaded from store.
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dark-outline-variant/60 pt-2 text-body-sm">
            <span className="text-dark-on-surface-variant">
              Standard: {totals?.standardUsersCount ?? 0} · Suspended: {totals?.suspendedUsersCount ?? 0} · Banned:{' '}
              {totals?.bannedUsersCount ?? 0}
            </span>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => onNavigateSection('movies-csv')}
                className="font-label text-label-sm text-dark-primary hover:underline"
              >
                CSV Movie Import
              </button>
              <button
                type="button"
                onClick={() => onNavigateSection('android-app')}
                className="font-label text-label-sm text-dark-primary hover:underline"
              >
                Android App &amp; QR
              </button>
              <button
                type="button"
                onClick={() => onNavigateSection('deposits')}
                className="font-label text-label-sm text-dark-primary hover:underline"
              >
                Deposits ({s.pendingDeposits} pending)
              </button>
              <button
                type="button"
                onClick={() => onNavigateSection('downloads-access')}
                className="font-label text-label-sm text-dark-primary hover:underline"
              >
                Downloads &amp; Rules
              </button>
            </div>
          </div>
        </div>

        {/* Quick Add Movie */}
        <form
          onSubmit={handleQuickCreate}
          className="lg:col-span-5 bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-2.5"
        >
          <h2 className="font-title text-title-md text-dark-on-surface">Quick Add New Movie</h2>
          <input
            type="text"
            required
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Movie Title"
            className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
          />
          <div className="grid grid-cols-3 gap-2">
            <input
              type="text"
              value={newYear}
              onChange={(e) => setNewYear(e.target.value)}
              placeholder="Year"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-2 text-body-sm"
            />
            <input
              type="text"
              value={newGenre}
              onChange={(e) => setNewGenre(e.target.value)}
              placeholder="Genre"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-2 text-body-sm"
            />
            <input
              type="text"
              value={newTier}
              onChange={(e) => setNewTier(e.target.value)}
              placeholder="Quality"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-2 text-body-sm"
            />
          </div>
          <label className="flex items-center gap-2 text-body-sm text-dark-on-surface-variant">
            <input type="checkbox" checked={newPremium} onChange={(e) => setNewPremium(e.target.checked)} />
            <span>Require Premium Subscription for entire title</span>
          </label>
          <button
            type="submit"
            className="mt-auto py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md"
          >
            Create &amp; Upload Media / Video
          </button>
        </form>
      </div>

      {/* Top Watched, Trending & Latest Uploads */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-gutter-md">
        <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-2">
          <h3 className="font-title text-title-md">Top Watched Movies</h3>
          {(analytics?.topWatchedMovies || []).slice(0, 5).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onEditMovie(m.id)}
              className="text-left text-body-sm border-b border-dark-outline-variant/50 py-1.5 flex items-center justify-between gap-2 hover:text-dark-primary"
            >
              <span className="truncate">{m.title}</span>
              <span className="font-label text-dark-primary tabular-nums shrink-0">
                {m.viewCount} views · {m.downloadCount} dl
              </span>
            </button>
          ))}
        </div>

        <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-2">
          <h3 className="font-title text-title-md">Trending &amp; Latest Uploads</h3>
          {(analytics?.latestUploadedMovies || movies.slice(0, 5)).slice(0, 5).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onEditMovie(m.id)}
              className="text-left text-body-sm border-b border-dark-outline-variant/50 py-1.5 flex items-center justify-between gap-2 hover:text-dark-primary"
            >
              <span className="truncate">{m.title}</span>
              <span className="font-label text-dark-on-surface-variant shrink-0 capitalize">
                {m.year} · {m.status || 'published'}
              </span>
            </button>
          ))}
        </div>

        <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h3 className="font-title text-title-md">Recent Downloads</h3>
            <button
              type="button"
              onClick={() => onNavigateSection('downloads-access')}
              className="text-label-sm font-label text-dark-primary"
            >
              All Logs
            </button>
          </div>
          {!(analytics?.recentDownloads?.length || overview.downloadHistory?.length) ? (
            <p className="text-body-sm text-dark-on-surface-variant">No downloads recorded yet.</p>
          ) : (
            (analytics?.recentDownloads || overview.downloadHistory || []).slice(0, 5).map((dl) => (
              <div
                key={dl.id}
                className="text-body-sm border-b border-dark-outline-variant/50 py-1.5 flex justify-between gap-2"
              >
                <span className="truncate text-dark-on-surface">
                  {dl.title} ({dl.resolution})
                </span>
                <span className="font-label text-dark-primary shrink-0">{dl.userEmail || dl.accessUsed}</span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Recent Transactions, Registrations & Security Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-gutter-md">
        <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h3 className="font-title text-title-md">Recent Transactions</h3>
            <button
              type="button"
              onClick={() => onNavigateSection('deposits')}
              className="text-label-sm font-label text-dark-primary"
            >
              View All
            </button>
          </div>
          {!overview.transactions.length ? (
            <p className="text-body-sm text-dark-on-surface-variant">No ledger transactions yet.</p>
          ) : (
            overview.transactions.slice(0, 5).map((tx) => (
              <div key={tx.id} className="text-body-sm border-b border-dark-outline-variant/50 py-1.5 flex justify-between">
                <span className="truncate pr-2 text-dark-on-surface">{tx.userEmail || tx.note}</span>
                <span className="font-label text-dark-primary tabular-nums shrink-0">${tx.amount.toFixed(2)}</span>
              </div>
            ))
          )}
        </div>

        <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h3 className="font-title text-title-md">Recent Registrations</h3>
            <button
              type="button"
              onClick={() => onNavigateSection('users')}
              className="text-label-sm font-label text-dark-primary"
            >
              Manage
            </button>
          </div>
          {overview.users.slice(0, 5).map((u) => (
            <div key={u.id} className="text-body-sm border-b border-dark-outline-variant/50 py-1.5 flex justify-between">
              <span className="truncate pr-2 text-dark-on-surface">{u.email}</span>
              <span className="font-label text-dark-on-surface-variant shrink-0">{u.roleLabel}</span>
            </div>
          ))}
        </div>

        <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h3 className="font-title text-title-md">Security Alerts</h3>
            <button
              type="button"
              onClick={() => onNavigateSection('security')}
              className="text-label-sm font-label text-dark-primary"
            >
              Audit Log
            </button>
          </div>
          {!overview.securityLogs.length ? (
            <p className="text-body-sm text-dark-on-surface-variant">No security events logged yet.</p>
          ) : (
            overview.securityLogs.slice(0, 5).map((log) => (
              <div key={log.id} className="text-body-sm border-b border-dark-outline-variant/50 py-1.5 flex justify-between">
                <span className="truncate pr-2 text-dark-on-surface-variant">{log.message}</span>
                <span
                  className={`font-label uppercase text-label-sm shrink-0 ${
                    log.severity === 'critical'
                      ? 'text-dark-error'
                      : log.severity === 'warning'
                        ? 'text-accent-gold'
                        : 'text-dark-primary'
                  }`}
                >
                  {log.severity}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

/* ==================== 2. ADVANCED USER ROLE, PERMISSION & SUBSCRIPTION MANAGEMENT ==================== */
export const AdminUsersManager: React.FC<SharedAdminProps> = ({
  overview,
  currentAdmin,
  onRefresh,
  onToast,
}) => {
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRoleSlug>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | AccountStatus>('all');
  const [selectedUser, setSelectedUser] = useState<AdminUserRow | null>(null);
  const [inspectorTab, setInspectorTab] = useState<'account' | 'permissions' | 'subscription' | 'wallet' | 'activity'>('account');
  const [activityData, setActivityData] = useState<{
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
  } | null>(null);
  const [activityLoading, setActivityLoading] = useState(false);

  const [adjustDir, setAdjustDir] = useState<'credit' | 'debit'>('credit');
  const [adjustAmount, setAdjustAmount] = useState('10');
  const [adjustNote, setAdjustNote] = useState('');
  const [resetPasswordVal, setResetPasswordVal] = useState('');

  // Manual subscription grant state
  const [grantPlanId, setGrantPlanId] = useState<number>(() => overview.siteConfig.plans[0]?.id || 1);
  const [grantDurationDays, setGrantDurationDays] = useState('30');

  // Custom permission overrides draft
  const [permDraft, setPermDraft] = useState<Partial<Record<AdminPermissionSlug, boolean | null>>>({});

  // Safe User Deletion Modal state
  const [deleteTarget, setDeleteTarget] = useState<AdminUserRow | null>(null);
  const [deletePreview, setDeletePreview] = useState<DeleteUserImpactPreview | null>(null);
  const [deletePreviewLoading, setDeletePreviewLoading] = useState(false);
  const [deleteConfirmEmail, setDeleteConfirmEmail] = useState('');
  const [deleteConfirmPassword, setDeleteConfirmPassword] = useState('');
  const [deletingUser, setDeletingUser] = useState(false);

  const isSuperAdmin = currentAdmin.role === 'super_admin';
  const canManageUsers = isSuperAdmin || currentAdmin.permissions?.includes('manage_users');
  const canChangeRoles = isSuperAdmin || currentAdmin.permissions?.includes('change_user_roles');
  const canManageWallets = isSuperAdmin || currentAdmin.permissions?.includes('manage_wallets');
  const canManagePlans = isSuperAdmin || currentAdmin.permissions?.includes('manage_plans');

  const openSafeDeleteModal = async (user: AdminUserRow) => {
    setDeleteTarget(user);
    setDeletePreview(null);
    setDeleteConfirmEmail('');
    setDeleteConfirmPassword('');
    setDeletePreviewLoading(true);
    try {
      const res = await api.adminPreviewDeleteUser(user.id);
      setDeletePreview(res.preview);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to preview account deletion impact.', true);
      setDeleteTarget(null);
    } finally {
      setDeletePreviewLoading(false);
    }
  };

  const executeSafeDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget) return;
    setDeletingUser(true);
    try {
      await api.adminDeleteUser(deleteTarget.id, deleteConfirmPassword, deleteConfirmEmail.trim());
      if (selectedUser?.id === deleteTarget.id) setSelectedUser(null);
      setDeleteTarget(null);
      setDeletePreview(null);
      await onRefresh();
      onToast(`Account ${deleteTarget.email} anonymized & removed; financial ledger preserved.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Account deletion failed.', true);
    } finally {
      setDeletingUser(false);
    }
  };

  const inspectUser = useCallback(
    async (user: AdminUserRow, tab?: typeof inspectorTab) => {
      setSelectedUser(user);
      setPermDraft(user.explicitPermissions || {});
      if (tab) setInspectorTab(tab);
      setActivityLoading(true);
      try {
        const res = await api.adminGetUserActivity(user.id);
        setSelectedUser((prev) => (prev ? { ...prev, ...res.user } : prev));
        setPermDraft(res.user.explicitPermissions || {});
        setActivityData({
          watchHistory: res.watchHistory,
          downloadHistory: res.downloadHistory,
          transactions: res.transactions,
          subscriptions: res.subscriptions,
          deposits: res.deposits,
          loginHistory: res.loginHistory,
        });
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Unable to load user activity.', true);
      } finally {
        setActivityLoading(false);
      }
    },
    [onToast],
  );

  // Sync selected user after overview refreshes
  useEffect(() => {
    if (!selectedUser) return;
    const fresh = overview.users.find((u) => u.id === selectedUser.id);
    if (fresh) {
      setSelectedUser(fresh);
      setPermDraft(fresh.explicitPermissions || {});
    }
  }, [overview.users, selectedUser?.id]);

  const filtered = overview.users.filter((u) => {
    const matchesQ =
      !query.trim() ||
      u.fullName.toLowerCase().includes(query.toLowerCase()) ||
      u.email.toLowerCase().includes(query.toLowerCase());
    const matchesRole = roleFilter === 'all' || u.role === roleFilter;
    const matchesStatus = statusFilter === 'all' || u.status === statusFilter;
    return matchesQ && matchesRole && matchesStatus;
  });

  const totalUsers = overview.users.length;
  const activeCount = overview.users.filter((u) => u.status === 'active').length;
  const premiumCount = overview.users.filter((u) => u.role === 'premium_user' || Boolean(u.activeSubscription)).length;
  const suspendedOrBanned = overview.users.filter((u) => u.status !== 'active').length;
  const totalWallets = overview.users.reduce((s, u) => s + Number(u.wallet.availableBalance || 0), 0);

  const updateUser = async (
    userId: number,
    payload: { status?: AccountStatus; role?: UserRoleSlug; newPassword?: string },
  ) => {
    try {
      await api.adminUpdateUser(userId, payload);
      await onRefresh();
      if (selectedUser?.id === userId) {
        await inspectUser(selectedUser);
      }
      onToast('User account updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed.', true);
    }
  };

  const handleWalletAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser) return;
    try {
      await api.adminAdjustWallet(selectedUser.id, {
        direction: adjustDir,
        amount: Number(adjustAmount),
        note: adjustNote.trim() || 'Admin balance adjustment',
      });
      setAdjustNote('');
      await onRefresh();
      await inspectUser(selectedUser);
      onToast(`Wallet ${adjustDir}ed for ${selectedUser.email}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Wallet adjustment failed.', true);
    }
  };

  const handleSavePermissions = async () => {
    if (!selectedUser) return;
    try {
      const res = await api.adminUpdateUserPermissions(selectedUser.id, permDraft);
      await onRefresh();
      setSelectedUser((prev) => (prev ? { ...prev, ...res.user } : prev));
      setPermDraft(res.user.explicitPermissions || {});
      onToast(`Saved custom permissions for ${selectedUser.email}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Permission update failed.', true);
    }
  };

  const handleGrantSub = async (action: 'grant' | 'extend' | 'revoke') => {
    if (!selectedUser) return;
    try {
      await api.adminGrantSubscription({
        userId: selectedUser.id,
        action,
        planId: grantPlanId,
        durationDays: Number(grantDurationDays) || 30,
      });
      await onRefresh();
      await inspectUser(selectedUser);
      onToast(
        action === 'revoke'
          ? `Revoked subscription for ${selectedUser.email}.`
          : `Updated Premium subscription (${action}) for ${selectedUser.email}.`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Subscription action failed.', true);
    }
  };

  return (
    <div className="flex flex-col gap-gutter-md">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-gutter-sm">
        <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-3">
          <div className="font-label text-label-sm text-dark-on-surface-variant">Total Accounts</div>
          <div className="font-display text-headline-md tabular-nums">{totalUsers}</div>
        </div>
        <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-3">
          <div className="font-label text-label-sm text-dark-on-surface-variant">Active Users</div>
          <div className="font-display text-headline-md text-emerald-400 tabular-nums">{activeCount}</div>
        </div>
        <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-3">
          <div className="font-label text-label-sm text-dark-on-surface-variant">Premium Members</div>
          <div className="font-display text-headline-md text-dark-primary tabular-nums">{premiumCount}</div>
        </div>
        <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-3">
          <div className="font-label text-label-sm text-dark-on-surface-variant">Suspended / Banned</div>
          <div className="font-display text-headline-md text-accent-gold tabular-nums">{suspendedOrBanned}</div>
        </div>
        <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-3 col-span-2 md:col-span-1">
          <div className="font-label text-label-sm text-dark-on-surface-variant">Wallet Pool</div>
          <div className="font-display text-headline-md text-dark-primary tabular-nums">${totalWallets.toFixed(2)}</div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search users by name or email..."
          className="w-full sm:w-72 rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
        />
        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Filter by role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'all' | UserRoleSlug)}
            className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
          >
            <option value="all">All Roles</option>
            <option value="super_admin">Super Admin</option>
            <option value="admin">Admin</option>
            <option value="moderator">Moderator</option>
            <option value="support_agent">Support Agent</option>
            <option value="premium_user">Premium User</option>
            <option value="standard_user">Standard User</option>
          </select>
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | AccountStatus)}
            className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="banned">Banned</option>
          </select>
        </div>
      </div>

      {/* Users Table */}
      <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant overflow-x-auto">
        <table className="w-full text-left border-collapse text-body-sm">
          <thead>
            <tr className="border-b border-dark-outline-variant text-dark-on-surface-variant font-label text-label-sm">
              <th className="p-3">User</th>
              <th className="p-3">Role</th>
              <th className="p-3">Plan &amp; Status</th>
              <th className="p-3">Dates</th>
              <th className="p-3">Wallet</th>
              <th className="p-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((u) => {
              const isPermanentSuper = u.role === 'super_admin';
              const roleLocked =
                !canChangeRoles ||
                isPermanentSuper ||
                (u.role === 'admin' && !isSuperAdmin) ||
                (u.id === currentAdmin.id && !isSuperAdmin);
              return (
                <tr key={u.id} className="border-b border-dark-outline-variant/60 hover:bg-dark-surface-container-high/30">
                  <td className="p-3">
                    <div className="font-title text-dark-on-surface">{u.fullName}</div>
                    <div className="text-dark-on-surface-variant">{u.email}</div>
                  </td>
                  <td className="p-3">
                    {isPermanentSuper ? (
                      <div className="flex flex-col gap-0.5">
                        <span className="font-label text-label-sm text-dark-primary flex items-center gap-1">
                          <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                            lock
                          </span>
                          Permanent Super Admin (Locked)
                        </span>
                        <span className="text-[11px] text-dark-on-surface-variant">
                          Role &amp; privileges immutable
                        </span>
                      </div>
                    ) : (
                      <select
                        aria-label={`Role for ${u.email}`}
                        disabled={roleLocked}
                        value={u.role}
                        onChange={(e) => updateUser(u.id, { role: e.target.value as UserRoleSlug })}
                        className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2 py-1 text-body-sm disabled:opacity-60"
                      >
                        <option value="standard_user">Standard User</option>
                        <option value="premium_user">Premium User</option>
                        <option value="support_agent">Support Agent</option>
                        <option value="moderator">Moderator</option>
                        <option value="admin" disabled={!isSuperAdmin}>
                          Admin
                        </option>
                      </select>
                    )}
                  </td>
                  <td className="p-3">
                    <div className="flex flex-col gap-0.5">
                      <span
                        className={`font-label text-label-sm uppercase ${
                          u.status === 'active' ? 'text-emerald-400' : 'text-dark-error'
                        }`}
                      >
                        {u.status}
                      </span>
                      <span className="text-label-sm text-dark-on-surface-variant">
                        {u.activeSubscription
                          ? `${u.activeSubscription.planName} (exp ${u.activeSubscription.expiresAt.slice(0, 10)})`
                          : 'Free Tier'}
                      </span>
                    </div>
                  </td>
                  <td className="p-3 text-label-sm text-dark-on-surface-variant tabular-nums">
                    <div>Joined: {u.createdAt.slice(0, 10)}</div>
                    <div>Last login: {u.lastLoginAt ? u.lastLoginAt.slice(0, 10) : 'Never'}</div>
                  </td>
                  <td className="p-3 tabular-nums font-label text-dark-primary">
                    ${u.wallet.availableBalance.toFixed(2)}
                  </td>
                  <td className="p-3 text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      {canManageUsers && (
                        <>
                          <button
                            type="button"
                            onClick={() => inspectUser(u, 'account')}
                            className="px-2.5 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
                          >
                            Inspect &amp; Manage
                          </button>
                          {!isPermanentSuper && (
                            <>
                              {u.status !== 'active' ? (
                                <button
                                  type="button"
                                  onClick={() => updateUser(u.id, { status: 'active' })}
                                  className="px-2 py-1 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
                                >
                                  Activate
                                </button>
                              ) : (
                                u.id !== currentAdmin.id && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => updateUser(u.id, { status: 'suspended' })}
                                      className="px-2 py-1 rounded bg-accent-gold/20 text-accent-gold font-label text-label-sm"
                                    >
                                      Suspend
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => updateUser(u.id, { status: 'banned' })}
                                      className="px-2 py-1 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
                                    >
                                      Ban
                                    </button>
                                  </>
                                )
                              )}
                              {u.id !== currentAdmin.id && (
                                <button
                                  type="button"
                                  onClick={() => void openSafeDeleteModal(u)}
                                  className="px-2 py-1 rounded bg-dark-surface-container-lowest border border-dark-error/40 text-dark-error font-label text-label-sm hover:bg-dark-error-container/30"
                                >
                                  Delete
                                </button>
                              )}
                            </>
                          )}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* User Inspector Drawer / Panel */}
      {selectedUser && (
        <div className="bg-dark-surface-container rounded-lg border border-dark-primary/50 p-gutter-md flex flex-col gap-gutter-md">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dark-outline-variant pb-gutter-sm">
            <div>
              <h3 className="font-title text-title-lg text-dark-on-surface">
                {selectedUser.fullName} · {selectedUser.roleLabel}
              </h3>
              <p className="font-body text-body-sm text-dark-on-surface-variant tabular-nums">
                {selectedUser.email} · Registered {selectedUser.createdAt.slice(0, 10)} · Last IP:{' '}
                {selectedUser.lastLoginIp || '—'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedUser(null)}
              className="px-3 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
            >
              Close Inspector
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'account', label: 'Role & Password' },
                { id: 'permissions', label: 'Permissions Matrix' },
                { id: 'subscription', label: 'Premium Plan Grant' },
                { id: 'wallet', label: 'Wallet & Ledger' },
                { id: 'activity', label: 'Watch & Download History' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setInspectorTab(t.id)}
                className={`px-3 py-1.5 rounded font-label text-label-sm ${
                  inspectorTab === t.id
                    ? 'bg-dark-primary text-dark-on-primary'
                    : 'bg-dark-surface-container-lowest border border-dark-outline-variant text-dark-on-surface-variant'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {inspectorTab === 'account' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-md">
              <div className="bg-dark-surface-container-lowest rounded border border-dark-outline-variant p-gutter-sm flex flex-col gap-2">
                <h4 className="font-title text-title-sm">Role Assignment &amp; Authority</h4>
                {selectedUser.role === 'super_admin' ? (
                  <div className="rounded bg-dark-surface-container border border-dark-primary/40 p-3 flex flex-col gap-1">
                    <span className="font-label text-label-md text-dark-primary flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        lock
                      </span>
                      Permanent Super Admin (Locked)
                    </span>
                    <p className="text-body-sm text-dark-on-surface-variant">
                      Super Admin accounts are permanently protected against role demotion, suspension, banning, permission restriction, or deletion.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-2">
                      {(['standard_user', 'premium_user', 'support_agent', 'moderator', 'admin'] as UserRoleSlug[]).map((r) => (
                        <button
                          key={r}
                          type="button"
                          disabled={!canChangeRoles || (r === 'admin' && !isSuperAdmin)}
                          onClick={() => updateUser(selectedUser.id, { role: r })}
                          className={`px-3 py-1.5 rounded font-label text-label-sm border disabled:opacity-40 ${
                            selectedUser.role === r
                              ? 'bg-dark-primary text-dark-on-primary border-dark-primary'
                              : 'bg-dark-surface-container border-dark-outline-variant'
                          }`}
                        >
                          {r.replace('_', ' ')}
                        </button>
                      ))}
                    </div>
                    <p className="text-body-sm text-dark-on-surface-variant">
                      Only Super Admin can assign Admin roles. Super Admin status itself is immutable once granted.
                    </p>
                  </>
                )}
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await updateUser(selectedUser.id, { newPassword: resetPasswordVal });
                  setResetPasswordVal('');
                }}
                className="bg-dark-surface-container-lowest rounded border border-dark-outline-variant p-gutter-sm flex flex-col gap-2"
              >
                <h4 className="font-title text-title-sm">Secure Temporary Password Reset</h4>
                <PasswordInput
                  required
                  minLength={8}
                  value={resetPasswordVal}
                  onChange={(e) => setResetPasswordVal(e.target.value)}
                  placeholder="New temporary password (min 8 chars)"
                  inputClassName="w-full rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-2 text-body-sm text-dark-on-surface focus:border-dark-primary focus:outline-none"
                />
                <button
                  type="submit"
                  className="py-2 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
                >
                  Reset Password &amp; Require Change
                </button>
              </form>
            </div>
          )}

          {inspectorTab === 'permissions' && (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-body text-body-sm text-dark-on-surface-variant">
                  Override role defaults for moderators/admins. Admin-level permissions require Super Admin authority.
                </p>
                <button
                  type="button"
                  disabled={!canChangeRoles || selectedUser.role === 'super_admin'}
                  onClick={handleSavePermissions}
                  className="px-4 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm disabled:opacity-40"
                >
                  Save Permission Overrides
                </button>
              </div>

              {selectedUser.role === 'super_admin' ? (
                <div className="p-3 rounded bg-dark-surface-container-lowest border border-dark-outline-variant text-body-sm text-dark-primary">
                  Super Admin holds unrestricted access to all 13 platform permissions.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                  {PERMISSION_META.map((pm) => {
                    const inherited = ROLE_INHERITED_DEFAULTS[selectedUser.role]?.includes(pm.slug) ?? false;
                    const explicit = permDraft[pm.slug];
                    const mode: 'inherit' | 'grant' | 'revoke' =
                      explicit === true ? 'grant' : explicit === false ? 'revoke' : 'inherit';
                    const locked =
                      !canChangeRoles ||
                      (ADMIN_LEVEL_PERM_SET.has(pm.slug) && !isSuperAdmin) ||
                      (selectedUser.role === 'admin' && !isSuperAdmin);

                    return (
                      <div
                        key={pm.slug}
                        className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-2.5 flex flex-col gap-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-label text-label-sm text-dark-on-surface">{pm.label}</span>
                          <span className="text-label-sm text-dark-on-surface-variant">
                            {pm.adminLevel ? 'Admin' : pm.group}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-body-sm">
                          <span className="text-dark-on-surface-variant">
                            Default: {inherited ? 'Allowed' : 'Denied'}
                          </span>
                          <select
                            aria-label={`Permission ${pm.label}`}
                            disabled={locked}
                            value={mode}
                            onChange={(e) => {
                              const next = e.target.value as 'inherit' | 'grant' | 'revoke';
                              setPermDraft((prev) => ({
                                ...prev,
                                [pm.slug]: next === 'inherit' ? null : next === 'grant',
                              }));
                            }}
                            className="rounded bg-dark-surface-container border border-dark-outline-variant px-2 py-1 text-label-sm disabled:opacity-40"
                          >
                            <option value="inherit">Inherit ({inherited ? 'Allow' : 'Deny'})</option>
                            <option value="grant">Grant</option>
                            <option value="revoke">Revoke</option>
                          </select>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {inspectorTab === 'subscription' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-md">
              <div className="bg-dark-surface-container-lowest rounded border border-dark-outline-variant p-gutter-sm flex flex-col gap-2.5">
                <h4 className="font-title text-title-sm">Manual Premium Plan Assignment</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-sm">Target Plan</span>
                    <select
                      value={grantPlanId}
                      onChange={(e) => setGrantPlanId(Number(e.target.value))}
                      className="rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-2 text-body-sm"
                    >
                      {overview.siteConfig.plans.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.durationDays}d · {p.qualityLimit})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-sm">Custom Duration (Days)</span>
                    <input
                      type="number"
                      min={1}
                      max={36500}
                      value={grantDurationDays}
                      onChange={(e) => setGrantDurationDays(e.target.value)}
                      className="rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-2 text-body-sm tabular-nums"
                    />
                  </label>
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={!canManagePlans && !canManageUsers}
                    onClick={() => handleGrantSub('grant')}
                    className="px-3 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm disabled:opacity-40"
                  >
                    Grant / Switch Plan
                  </button>
                  <button
                    type="button"
                    disabled={!canManagePlans && !canManageUsers}
                    onClick={() => handleGrantSub('extend')}
                    className="px-3 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm disabled:opacity-40"
                  >
                    Extend +{grantDurationDays || 30}d
                  </button>
                  <button
                    type="button"
                    disabled={!canManagePlans && !canManageUsers}
                    onClick={() => handleGrantSub('revoke')}
                    className="px-3 py-1.5 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm disabled:opacity-40"
                  >
                    Revoke &amp; Downgrade
                  </button>
                </div>
              </div>

              <div className="bg-dark-surface-container-lowest rounded border border-dark-outline-variant p-gutter-sm flex flex-col gap-2">
                <h4 className="font-title text-title-sm">Subscription History</h4>
                {!(activityData?.subscriptions || []).length ? (
                  <p className="text-body-sm text-dark-on-surface-variant">No subscriptions on record.</p>
                ) : (
                  (activityData?.subscriptions || []).slice(0, 5).map((sub) => (
                    <div
                      key={sub.id}
                      className="flex justify-between text-body-sm border-b border-dark-outline-variant/50 py-1"
                    >
                      <span>
                        {sub.planName} ({sub.status})
                      </span>
                      <span className="tabular-nums text-dark-on-surface-variant">
                        Exp {sub.expiresAt.slice(0, 10)} · ${sub.amountPaid.toFixed(2)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {inspectorTab === 'wallet' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-md">
              <form
                onSubmit={handleWalletAdjust}
                className="bg-dark-surface-container-lowest rounded border border-dark-outline-variant p-gutter-sm flex flex-col gap-2"
              >
                <h4 className="font-title text-title-sm">
                  Audited Wallet Adjustment (${selectedUser.wallet.availableBalance.toFixed(2)})
                </h4>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={adjustDir}
                    onChange={(e) => setAdjustDir(e.target.value as 'credit' | 'debit')}
                    className="rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-2 text-body-sm"
                  >
                    <option value="credit">Add Balance (+)</option>
                    <option value="debit">Deduct Balance (-)</option>
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={adjustAmount}
                    onChange={(e) => setAdjustAmount(e.target.value)}
                    className="rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-2 text-body-sm"
                  />
                </div>
                <input
                  type="text"
                  required
                  value={adjustNote}
                  onChange={(e) => setAdjustNote(e.target.value)}
                  placeholder="Audit reason (required)"
                  className="rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-2 text-body-sm"
                />
                <button
                  type="submit"
                  disabled={!canManageWallets}
                  className="py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm disabled:opacity-40"
                >
                  Execute Audited Adjustment
                </button>
              </form>

              <div className="bg-dark-surface-container-lowest rounded border border-dark-outline-variant p-gutter-sm flex flex-col gap-1.5">
                <h4 className="font-title text-title-sm">User Wallet Ledger</h4>
                {!(activityData?.transactions || []).length ? (
                  <p className="text-body-sm text-dark-on-surface-variant">No ledger transactions.</p>
                ) : (
                  (activityData?.transactions || []).slice(0, 6).map((tx) => (
                    <div
                      key={tx.id}
                      className="flex justify-between text-body-sm border-b border-dark-outline-variant/50 py-1"
                    >
                      <span className="truncate pr-2">{tx.note}</span>
                      <span className="font-label text-dark-primary tabular-nums shrink-0">
                        {tx.txType.includes('debit') ? '-' : '+'}${tx.amount.toFixed(2)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {inspectorTab === 'activity' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-md">
              <div className="bg-dark-surface-container-lowest rounded border border-dark-outline-variant p-gutter-sm flex flex-col gap-1.5">
                <h4 className="font-title text-title-sm">Watch History</h4>
                {activityLoading ? (
                  <p className="text-body-sm text-dark-on-surface-variant">Loading activity...</p>
                ) : !(activityData?.watchHistory || []).length ? (
                  <p className="text-body-sm text-dark-on-surface-variant">No watch activity yet.</p>
                ) : (
                  (activityData?.watchHistory || []).slice(0, 8).map((h) => (
                    <div
                      key={h.id}
                      className="flex justify-between text-body-sm border-b border-dark-outline-variant/50 py-1"
                    >
                      <span className="truncate pr-2">
                        {h.title} {h.episodeCode ? `(${h.episodeCode})` : ''}
                      </span>
                      <span className="tabular-nums text-dark-primary shrink-0">
                        {h.progressPercent}% · {h.quality}
                      </span>
                    </div>
                  ))
                )}
              </div>

              <div className="bg-dark-surface-container-lowest rounded border border-dark-outline-variant p-gutter-sm flex flex-col gap-1.5">
                <h4 className="font-title text-title-sm">Download History &amp; Logins</h4>
                {!(activityData?.downloadHistory || []).length ? (
                  <p className="text-body-sm text-dark-on-surface-variant">No downloads logged for user.</p>
                ) : (
                  (activityData?.downloadHistory || []).slice(0, 5).map((dl) => (
                    <div
                      key={dl.id}
                      className="flex justify-between text-body-sm border-b border-dark-outline-variant/50 py-1"
                    >
                      <span className="truncate pr-2">
                        {dl.title} · {dl.resolution}
                      </span>
                      <span className="text-dark-primary shrink-0">{dl.downloadedAt.slice(0, 10)}</span>
                    </div>
                  ))
                )}
                {(activityData?.loginHistory || []).slice(0, 4).map((lg, idx) => (
                  <div
                    key={`${lg.attemptedAt}-${idx}`}
                    className="flex justify-between text-label-sm text-dark-on-surface-variant pt-1"
                  >
                    <span>
                      Login {lg.wasSuccessful ? 'OK' : 'Failed'} · {lg.ipAddress}
                    </span>
                    <span className="tabular-nums">{lg.attemptedAt.slice(0, 16).replace('T', ' ')}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Safe Account Deletion Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="max-w-lg w-full bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
            <h3 className="font-title text-title-lg text-dark-on-surface">
              Safe Account Deletion: {deleteTarget.fullName}
            </h3>
            {deletePreviewLoading ? (
              <p className="text-body-sm text-dark-on-surface-variant py-4">Calculating deletion impact...</p>
            ) : deletePreview ? (
              <>
                <div className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-3 grid grid-cols-2 gap-2 text-body-sm tabular-nums">
                  <div>Wallet Balance: ${deletePreview.walletBalanceUsd.toFixed(2)}</div>
                  <div>Active Sessions: {deletePreview.activeSessionsCount}</div>
                  <div>Pending Deposits: {deletePreview.pendingDepositsCount}</div>
                  <div>Active Subscriptions: {deletePreview.activeSubscriptionsCount}</div>
                  <div>Historical Deposits: {deletePreview.depositsCount}</div>
                  <div>Ledger Entries: {deletePreview.transactionsCount}</div>
                </div>
                <p className="text-body-sm text-dark-on-surface-variant">
                  Personal profile, watchlists, and active tokens will be erased. Historical wallet &amp; deposit ledger records remain anonymized for financial audit compliance.
                </p>
                {deletePreview.blockedReason ? (
                  <div className="rounded bg-dark-error-container text-dark-on-error-container p-3 text-body-sm">
                    {deletePreview.blockedReason}
                  </div>
                ) : (
                  <form onSubmit={executeSafeDelete} className="flex flex-col gap-2.5 pt-1">
                    <label className="flex flex-col gap-1">
                      <span className="font-label text-label-sm">
                        Type exact user email ({deleteTarget.email}) to confirm
                      </span>
                      <input
                        type="email"
                        required
                        value={deleteConfirmEmail}
                        onChange={(e) => setDeleteConfirmEmail(e.target.value)}
                        placeholder={deleteTarget.email}
                        className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="font-label text-label-sm">
                        Your Admin Password ({currentAdmin.email})
                      </span>
                      <PasswordInput
                        required
                        value={deleteConfirmPassword}
                        onChange={(e) => setDeleteConfirmPassword(e.target.value)}
                        placeholder="Enter your password to authorize deletion"
                        inputClassName="w-full rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm text-dark-on-surface focus:border-dark-primary focus:outline-none"
                      />
                    </label>
                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(null)}
                        className="px-3.5 py-2 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={deletingUser}
                        className="px-3.5 py-2 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm disabled:opacity-50"
                      >
                        {deletingUser ? 'Deleting Account...' : 'Permanently Anonymize & Delete'}
                      </button>
                    </div>
                  </form>
                )}
              </>
            ) : null}
            {deletePreview?.blockedReason && (
              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="px-3.5 py-2 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
                >
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/* ==================== 3. DEPOSITS & PAYMENT METHODS ==================== */
export const AdminDepositsAndGateways: React.FC<SharedAdminProps> = ({
  overview,
  onRefresh,
  onToast,
}) => {
  const [filterStatus, setFilterStatus] = useState<'all' | 'pending' | 'approved' | 'rejected' | 'failed' | 'refunded'>('pending');
  const [reviewNotes, setReviewNotes] = useState<Record<number, string>>({});
  const [methodsDraft, setMethodsDraft] = useState<PaymentMethodConfig[]>(overview.paymentMethods);
  const [refundTarget, setRefundTarget] = useState<DepositRequestRecord | null>(null);
  const [refundReason, setRefundReason] = useState('Refunded by administrator');
  const [allowNegativeBalance, setAllowNegativeBalance] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [refunding, setRefunding] = useState(false);

  const filteredDeposits = overview.deposits.filter(
    (d) => filterStatus === 'all' || d.status === filterStatus,
  );

  const handleReview = async (depositId: number, decision: 'approve' | 'reject') => {
    try {
      await api.adminReviewDeposit(depositId, decision, reviewNotes[depositId] || '');
      await onRefresh();
      onToast(`Deposit ${decision === 'approve' ? 'approved & credited' : 'rejected'}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Review failed.', true);
    }
  };

  const handleExportCsv = async () => {
    setExportingCsv(true);
    try {
      const resp = await fetch('/api/admin/deposits/export.csv', {
        credentials: 'include',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      });
      if (!resp.ok) throw new Error(`Export failed (${resp.status})`);
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cinastar-deposits-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onToast('Deposits CSV downloaded.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to export CSV.', true);
    } finally {
      setExportingCsv(false);
    }
  };

  const handleConfirmRefund = async () => {
    if (!refundTarget) return;
    setRefunding(true);
    try {
      await api.adminRefundDeposit(refundTarget.id, refundReason.trim() || 'Refunded by administrator', allowNegativeBalance);
      setRefundTarget(null);
      await onRefresh();
      onToast(`Deposit ${refundTarget.referenceCode} reversed.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Refund failed.', true);
    } finally {
      setRefunding(false);
    }
  };

  const handleUploadQr = async (methodType: string, file: File | undefined) => {
    if (!file) return;
    try {
      const asset = await api.uploadImage(file, 'qr');
      setMethodsDraft((prev) =>
        prev.map((m) => (m.methodType === methodType ? { ...m, qrImageUrl: asset.url } : m)),
      );
      onToast('QR image uploaded. Click Save Gateways to publish.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'QR upload failed.', true);
    }
  };

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Deposit Review Queue */}
      <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-title text-title-lg">Deposit Verification Queue</h2>
          <div className="flex flex-wrap items-center gap-1.5">
            {(['pending', 'approved', 'rejected', 'failed', 'refunded', 'all'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setFilterStatus(st)}
                className={`px-2.5 py-1 rounded font-label text-label-sm uppercase ${
                  filterStatus === st
                    ? 'bg-dark-primary text-dark-on-primary'
                    : 'bg-dark-surface-container-lowest border border-dark-outline-variant text-dark-on-surface-variant'
                }`}
              >
                {st}
              </button>
            ))}
            <button
              type="button"
              disabled={exportingCsv}
              onClick={handleExportCsv}
              className="px-2.5 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary disabled:opacity-50"
            >
              {exportingCsv ? 'Exporting...' : 'Export CSV'}
            </button>
          </div>
        </div>

        {!filteredDeposits.length ? (
          <p className="font-body text-body-sm text-dark-on-surface-variant py-gutter-md">
            No {filterStatus} deposit requests.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {filteredDeposits.map((dep) => (
              <div
                key={dep.id}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-gutter-sm flex flex-col lg:flex-row lg:items-center justify-between gap-gutter-sm"
              >
                <div className="flex flex-col gap-0.5 min-w-0">
                  <div className="font-title text-title-sm text-dark-on-surface tabular-nums">
                    {dep.referenceCode} · ${dep.amount.toFixed(2)} USD ({dep.displayName})
                    {dep.originalCurrency && dep.originalCurrency !== 'USD' && dep.originalAmount
                      ? ` · Orig ${dep.originalAmount.toFixed(2)} ${dep.originalCurrency}`
                      : ''}
                    {dep.feeAmount ? ` · Fee $${dep.feeAmount.toFixed(2)}` : ''}
                  </div>
                  <div className="font-body text-body-sm text-dark-on-surface-variant">
                    {dep.userName} ({dep.userEmail}) · Ref: {dep.txReference || 'None'}
                  </div>
                  {dep.flaggedSuspicious && (
                    <div className="text-label-sm font-label text-accent-gold">
                      Flagged for review: {dep.flagReason || 'High amount / velocity check'}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-3">
                    {dep.proofUrl && (
                      <a
                        href={dep.proofUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-label-sm font-label text-dark-primary hover:underline"
                      >
                        View Payment Proof
                      </a>
                    )}
                    <a
                      href={`/api/wallet/receipt/${encodeURIComponent(dep.referenceCode)}?format=html`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-label-sm font-label text-dark-on-surface-variant hover:text-dark-primary hover:underline"
                    >
                      Printable Receipt
                    </a>
                  </div>
                </div>

                {dep.status === 'pending' ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={reviewNotes[dep.id] || ''}
                      onChange={(e) => setReviewNotes((p) => ({ ...p, [dep.id]: e.target.value }))}
                      placeholder="Optional note"
                      className="rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
                    />
                    <button
                      type="button"
                      onClick={() => handleReview(dep.id, 'approve')}
                      className="px-3 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
                    >
                      Approve &amp; Credit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReview(dep.id, 'reject')}
                      className="px-3 py-1.5 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
                    >
                      Reject
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-label text-label-sm uppercase text-dark-on-surface-variant">
                      {dep.status} {dep.reviewNote ? `· ${dep.reviewNote}` : ''}
                    </span>
                    {dep.status === 'approved' && (
                      <button
                        type="button"
                        onClick={() => {
                          setRefundTarget(dep);
                          setRefundReason('Refunded by administrator');
                          setAllowNegativeBalance(false);
                        }}
                        className="px-2.5 py-1 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
                      >
                        Refund
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {refundTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
            <h3 className="font-title text-title-lg text-dark-on-surface">
              Reverse &amp; Refund {refundTarget.referenceCode}
            </h3>
            <p className="text-body-sm text-dark-on-surface-variant tabular-nums">
              Debits ${refundTarget.amount.toFixed(2)} USD from {refundTarget.userEmail} and writes an immutable ledger reversal.
            </p>
            <input
              type="text"
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="Audit reason"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
            <label className="flex items-center gap-2 text-body-sm">
              <input
                type="checkbox"
                checked={allowNegativeBalance}
                onChange={(e) => setAllowNegativeBalance(e.target.checked)}
              />
              <span>Allow negative wallet balance if already spent</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="px-3 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={refunding}
                onClick={handleConfirmRefund}
                className="px-3 py-1.5 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm disabled:opacity-50"
              >
                {refunding ? 'Reversing...' : 'Confirm Refund'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Payment Gateway Configuration */}
      <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-md">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-title text-title-lg">Payment Methods Configuration</h2>
            <p className="font-body text-body-sm text-dark-on-surface-variant">
              Binance Pay Server Status: {overview.binanceConfigured ? 'API Credentials Detected' : 'Missing BINANCE_PAY_API_KEY / SECRET_KEY in .env'}
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              await api.adminSavePaymentMethods(methodsDraft);
              await onRefresh();
              onToast('Payment gateway settings saved.');
            }}
            className="px-gutter-md py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md"
          >
            Save Gateways
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-md">
          {methodsDraft.map((pm, idx) => (
            <div
              key={pm.methodType}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-gutter-sm flex flex-col gap-2"
            >
              <div className="flex items-center justify-between">
                <span className="font-title text-title-sm text-dark-primary">{pm.displayName}</span>
                <label className="flex items-center gap-1.5 text-label-sm font-label">
                  <input
                    type="checkbox"
                    checked={pm.isActive}
                    onChange={(e) =>
                      setMethodsDraft((prev) =>
                        prev.map((m, i) => (i === idx ? { ...m, isActive: e.target.checked } : m)),
                      )
                    }
                  />
                  <span>Enabled</span>
                </label>
              </div>
              {pm.methodType === 'bank' && (
                <>
                  <input
                    type="text"
                    value={pm.bankName || ''}
                    onChange={(e) =>
                      setMethodsDraft((p) => p.map((m, i) => (i === idx ? { ...m, bankName: e.target.value } : m)))
                    }
                    placeholder="Bank Name"
                    className="rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
                  />
                  <input
                    type="text"
                    value={pm.accountNumber || ''}
                    onChange={(e) =>
                      setMethodsDraft((p) => p.map((m, i) => (i === idx ? { ...m, accountNumber: e.target.value } : m)))
                    }
                    placeholder="Account Number"
                    className="rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
                  />
                </>
              )}
              {pm.methodType === 'iban' && (
                <input
                  type="text"
                  value={pm.iban || ''}
                  onChange={(e) =>
                    setMethodsDraft((p) => p.map((m, i) => (i === idx ? { ...m, iban: e.target.value } : m)))
                  }
                  placeholder="IBAN Number"
                  className="rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
                />
              )}
              {pm.methodType === 'qr' && (
                <div className="flex items-center gap-2">
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => handleUploadQr('qr', e.target.files?.[0])}
                    className="text-body-sm"
                  />
                </div>
              )}
              <textarea
                rows={2}
                value={pm.instructions}
                onChange={(e) =>
                  setMethodsDraft((p) => p.map((m, i) => (i === idx ? { ...m, instructions: e.target.value } : m)))
                }
                className="rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

/* ==================== 4. SUBSCRIPTION PLANS MANAGER ==================== */
export const AdminPlansManager: React.FC<SharedAdminProps> = ({ overview, onRefresh, onToast }) => {
  const [editingPlanId, setEditingPlanId] = useState<number | null>(null);
  const [editingSlug, setEditingSlug] = useState<string>('');
  const [name, setName] = useState('');
  const [price, setPrice] = useState('14.99');
  const [discountPercent, setDiscountPercent] = useState('10');
  const [durationDays, setDurationDays] = useState('30');
  const [qualityLimit, setQualityLimit] = useState('4K UHD');
  const [maxDevices, setMaxDevices] = useState('3');
  const [promoBadge, setPromoBadge] = useState('');
  const [featuresText, setFeaturesText] = useState('4K UHD Streaming, Ad-Free Viewing, Offline Downloads');
  const [allowedResolutions, setAllowedResolutions] = useState<VideoResolution[]>([...VIDEO_RESOLUTIONS]);
  const [allowDownloads, setAllowDownloads] = useState(true);
  const [isActive, setIsActive] = useState(true);

  const resetForm = () => {
    setEditingPlanId(null);
    setEditingSlug('');
    setName('');
    setPrice('14.99');
    setDiscountPercent('10');
    setDurationDays('30');
    setQualityLimit('4K UHD');
    setMaxDevices('3');
    setPromoBadge('');
    setFeaturesText('4K UHD Streaming, Ad-Free Viewing, Offline Downloads');
    setAllowedResolutions([...VIDEO_RESOLUTIONS]);
    setAllowDownloads(true);
    setIsActive(true);
  };

  const loadPlanForEdit = (p: SubscriptionPlan) => {
    setEditingPlanId(p.id);
    setEditingSlug(p.slug);
    setName(p.name);
    setPrice(String(p.price));
    setDiscountPercent(String(p.discountPercent));
    setDurationDays(String(p.durationDays));
    setQualityLimit(p.qualityLimit);
    setMaxDevices(String(p.maxDevices));
    setPromoBadge(p.promoBadge || '');
    setFeaturesText(p.features.join(', '));
    setAllowedResolutions(p.allowedResolutions?.length ? p.allowedResolutions : [...VIDEO_RESOLUTIONS]);
    setAllowDownloads(p.allowDownloads !== false);
    setIsActive(p.isActive);
  };

  const toggleResolution = (res: VideoResolution) => {
    setAllowedResolutions((prev) =>
      prev.includes(res) ? (prev.length > 1 ? prev.filter((r) => r !== res) : prev) : [...prev, res],
    );
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.adminSavePlan({
        id: editingPlanId ?? undefined,
        slug: editingSlug || undefined,
        name,
        description: `${name} — ${durationDays} days ${qualityLimit} membership`,
        price: Number(price),
        discountPercent: Number(discountPercent),
        durationDays: Number(durationDays),
        qualityLimit,
        allowedResolutions,
        allowDownloads,
        maxDevices: Number(maxDevices) || 2,
        promoBadge: promoBadge || null,
        features: featuresText.split(',').map((f) => f.trim()).filter(Boolean),
        isActive,
      });
      resetForm();
      await onRefresh();
      onToast('Subscription plan saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed.', true);
    }
  };

  const durationPresets = [
    { label: 'Weekly (7d)', days: '7' },
    { label: 'Monthly (30d)', days: '30' },
    { label: 'Quarterly (90d)', days: '90' },
    { label: 'Half-Yearly (180d)', days: '180' },
    { label: 'Yearly (365d)', days: '365' },
    { label: 'Lifetime (100y)', days: '36500' },
  ];

  return (
    <div className="flex flex-col gap-gutter-lg">
      <form
        onSubmit={handleSavePlan}
        className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-title text-title-lg">
            {editingPlanId ? `Edit Plan: ${name}` : 'Create or Update Subscription Plan'}
          </h2>
          {editingPlanId && (
            <button
              type="button"
              onClick={resetForm}
              className="px-3 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
            >
              Cancel Edit
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-sm">
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Plan Name (e.g. Cinephile Pro)"
            className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
          />
          <input
            type="number"
            step="0.01"
            required
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="Price USD"
            className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
          />
          <input
            type="number"
            value={discountPercent}
            onChange={(e) => setDiscountPercent(e.target.value)}
            placeholder="Discount %"
            className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
          />
          <input
            type="number"
            required
            min={1}
            value={durationDays}
            onChange={(e) => setDurationDays(e.target.value)}
            placeholder="Duration Days"
            className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
          />
          <input
            type="text"
            value={qualityLimit}
            onChange={(e) => setQualityLimit(e.target.value)}
            placeholder="Quality Label (e.g. 4K UHD)"
            className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
          />
          <input
            type="text"
            value={promoBadge}
            onChange={(e) => setPromoBadge(e.target.value)}
            placeholder="Promo Badge (optional)"
            className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
          />
        </div>

        {/* Duration Presets */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-label text-label-sm text-dark-on-surface-variant mr-1">Duration Presets:</span>
          {durationPresets.map((pr) => (
            <button
              key={pr.days}
              type="button"
              onClick={() => setDurationDays(pr.days)}
              className={`px-2.5 py-1 rounded font-label text-label-sm border ${
                durationDays === pr.days
                  ? 'bg-dark-primary text-dark-on-primary border-dark-primary'
                  : 'bg-dark-surface-container-lowest border-dark-outline-variant text-dark-on-surface-variant'
              }`}
            >
              {pr.label}
            </button>
          ))}
        </div>

        {/* Allowed Resolutions */}
        <div className="flex flex-col gap-1.5 pt-1">
          <span className="font-label text-label-sm text-dark-on-surface-variant">
            Allowed Streaming &amp; Download Resolutions for this Plan
          </span>
          <div className="flex flex-wrap gap-2">
            {VIDEO_RESOLUTIONS.map((res) => {
              const checked = allowedResolutions.includes(res);
              return (
                <label
                  key={res}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-label-sm font-label cursor-pointer ${
                    checked
                      ? 'bg-dark-primary-container text-dark-on-primary-container border-dark-primary'
                      : 'bg-dark-surface-container-lowest border-dark-outline-variant text-dark-on-surface-variant'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleResolution(res)}
                    className="sr-only"
                  />
                  <span>{res}</span>
                </label>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-sm items-center pt-1">
          <input
            type="text"
            value={featuresText}
            onChange={(e) => setFeaturesText(e.target.value)}
            placeholder="Comma-separated features"
            className="sm:col-span-2 rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
          />
          <input
            type="number"
            min={1}
            max={10}
            value={maxDevices}
            onChange={(e) => setMaxDevices(e.target.value)}
            placeholder="Max Devices"
            className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap gap-4">
            <label className="flex items-center gap-2 text-body-sm">
              <input
                type="checkbox"
                checked={allowDownloads}
                onChange={(e) => setAllowDownloads(e.target.checked)}
              />
              <span>Permit Premium Resolution Downloads</span>
            </label>
            <label className="flex items-center gap-2 text-body-sm">
              <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
              <span>Plan Active (Visible on Storefront)</span>
            </label>
          </div>
          <button type="submit" className="px-gutter-lg rounded bg-dark-primary text-dark-on-primary font-label text-label-md py-2">
            {editingPlanId ? 'Update Plan' : 'Save Plan'}
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
        {overview.siteConfig.plans.map((p: SubscriptionPlan) => (
          <div
            key={p.id}
            className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col justify-between gap-2"
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="font-title text-title-md">{p.name}</span>
                <span className="font-label text-label-sm text-dark-primary">
                  {p.isActive ? 'Active' : 'Disabled'}
                </span>
              </div>
              <div className="font-display text-headline-md tabular-nums pt-1">
                ${p.price.toFixed(2)} ({p.discountPercent}% off)
              </div>
              <div className="text-body-sm text-dark-on-surface-variant">
                {p.durationDays} days · {p.qualityLimit} · {p.maxDevices} devices
              </div>
              <div className="text-label-sm text-dark-primary pt-1">
                Resolutions: {(p.allowedResolutions || VIDEO_RESOLUTIONS).join(', ')} · Downloads:{' '}
                {p.allowDownloads !== false ? 'Allowed' : 'Disabled'}
              </div>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => loadPlanForEdit(p)}
                className="flex-1 py-1.5 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
              >
                Edit Plan
              </button>
              <button
                type="button"
                onClick={async () => {
                  await api.adminSavePlan({ ...p, isActive: !p.isActive });
                  await onRefresh();
                  onToast(`Plan ${p.isActive ? 'disabled' : 'enabled'}.`);
                }}
                className="flex-1 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
              >
                {p.isActive ? 'Disable' : 'Enable'}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

/* ==================== 5. WEBSITE CMS, SEO & ADSENSE ==================== */
export const AdminCmsAndAdsManager: React.FC<
  SharedAdminProps & { mode: 'cms' | 'seo' }
> = ({ overview, mode, onRefresh, onToast }) => {
  const [website, setWebsite] = useState<WebsiteSettings>(overview.siteConfig.website);
  const [seo, setSeo] = useState<PlatformSeoSettings>(overview.siteConfig.seo);
  const [ads, setAds] = useState<AdSlotSetting[]>(overview.siteConfig.ads);
  const [showPreview, setShowPreview] = useState(false);
  const [uploadingField, setUploadingField] = useState<'logo' | 'favicon' | 'og' | null>(null);

  useEffect(() => {
    setWebsite(overview.siteConfig.website);
    setSeo(overview.siteConfig.seo);
    setAds(overview.siteConfig.ads);
  }, [overview.siteConfig]);

  const handleBrandingUpload = async (field: 'logo' | 'favicon' | 'og', file?: File) => {
    if (!file) return;
    setUploadingField(field);
    try {
      const asset = await api.uploadImage(file, 'branding');
      if (field === 'logo') {
        setWebsite((prev) => ({ ...prev, logoUrl: asset.url }));
      } else if (field === 'favicon') {
        setWebsite((prev) => ({ ...prev, faviconUrl: asset.url }));
      } else {
        setSeo((prev) => ({ ...prev, ogImageUrl: asset.url }));
      }
      onToast(`Uploaded ${field} image (${asset.dimensions}). Save changes to publish.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Branding upload failed.', true);
    } finally {
      setUploadingField(null);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.adminSaveSiteSettings({ website, seo, ads });
      await onRefresh();
      onToast('Website customization, SEO, and AdSense settings published.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed.', true);
    }
  };

  return (
    <form onSubmit={handleSave} className="flex flex-col gap-gutter-lg">
      {mode === 'cms' ? (
        <>
          <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-md">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-title text-title-lg">Website Branding, Hero &amp; Announcement</h2>
              <button
                type="button"
                onClick={() => setShowPreview((p) => !p)}
                className="px-3 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
              >
                {showPreview ? 'Hide Live Preview' : 'Preview Before Publish'}
              </button>
            </div>

            {showPreview && (
              <div className="rounded-lg border border-dark-primary/40 overflow-hidden bg-dark-surface-container-lowest">
                {website.announcementEnabled && website.announcementText && (
                  <div
                    className="px-4 py-1.5 text-center font-label text-label-sm text-black"
                    style={{ backgroundColor: website.primaryColor || '#F5C518' }}
                  >
                    {website.announcementText}
                  </div>
                )}
                <div className="px-4 py-3 border-b border-dark-outline-variant flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {website.logoUrl ? (
                      <img src={website.logoUrl} alt="Logo preview" className="w-7 h-7 rounded object-cover" />
                    ) : (
                      <span
                        className="w-7 h-7 rounded flex items-center justify-center text-black font-label text-label-sm"
                        style={{ backgroundColor: website.primaryColor || '#F5C518' }}
                      >
                        CS
                      </span>
                    )}
                    <span className="font-title text-title-md">{website.siteName || 'CinaStar'}</span>
                    <span className="text-label-sm text-dark-on-surface-variant hidden sm:inline">
                      — {website.tagline}
                    </span>
                  </div>
                  <span
                    className="px-2.5 py-1 rounded font-label text-label-sm text-black"
                    style={{ backgroundColor: website.primaryColor || '#F5C518' }}
                  >
                    Sign In
                  </span>
                </div>
                <div className="p-4 flex flex-col gap-1">
                  <span className="font-label text-label-sm uppercase" style={{ color: website.primaryColor || '#F5C518' }}>
                    Hero Preview
                  </span>
                  <div className="font-display text-headline-md text-dark-on-surface">
                    {website.heroTitle || 'Featured Premiere'}
                  </div>
                  {website.heroSubtitle && (
                    <div className="font-body text-body-sm text-dark-on-surface-variant">{website.heroSubtitle}</div>
                  )}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm">Website Name</span>
                <input
                  type="text"
                  value={website.siteName}
                  onChange={(e) => setWebsite({ ...website, siteName: e.target.value })}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm">Tagline</span>
                <input
                  type="text"
                  value={website.tagline}
                  onChange={(e) => setWebsite({ ...website, tagline: e.target.value })}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
              </label>

              {/* Logo & Favicon Uploaders */}
              <div className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  {website.logoUrl ? (
                    <MediaImage src={website.logoUrl} alt="Site logo" className="w-10 h-10 rounded object-cover" />
                  ) : (
                    <div className="w-10 h-10 rounded bg-dark-surface-container border border-dark-outline-variant flex items-center justify-center text-label-sm">
                      Logo
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="font-label text-label-sm">Site Logo</div>
                    <div className="text-label-sm text-dark-on-surface-variant truncate">
                      {website.logoUrl ? 'Custom logo active' : 'Using default emblem'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <label className="px-2.5 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm cursor-pointer hover:border-dark-primary">
                    {uploadingField === 'logo' ? 'Uploading...' : 'Upload'}
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        handleBrandingUpload('logo', e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {website.logoUrl && (
                    <button
                      type="button"
                      onClick={() => setWebsite({ ...website, logoUrl: null })}
                      className="px-2 py-1 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  {website.faviconUrl ? (
                    <MediaImage src={website.faviconUrl} alt="Site favicon" className="w-10 h-10 rounded object-cover" />
                  ) : (
                    <div className="w-10 h-10 rounded bg-dark-surface-container border border-dark-outline-variant flex items-center justify-center text-label-sm">
                      Icon
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="font-label text-label-sm">Browser Favicon</div>
                    <div className="text-label-sm text-dark-on-surface-variant truncate">
                      {website.faviconUrl ? 'Custom favicon active' : 'Default tab icon'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <label className="px-2.5 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm cursor-pointer hover:border-dark-primary">
                    {uploadingField === 'favicon' ? 'Uploading...' : 'Upload'}
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        handleBrandingUpload('favicon', e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {website.faviconUrl && (
                    <button
                      type="button"
                      onClick={() => setWebsite({ ...website, faviconUrl: null })}
                      className="px-2 py-1 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm">Primary Accent Color</span>
                <input
                  type="color"
                  value={website.primaryColor}
                  onChange={(e) => setWebsite({ ...website, primaryColor: e.target.value })}
                  className="h-10 w-24 rounded bg-dark-surface-container-lowest border border-dark-outline-variant"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm">Secondary Color</span>
                <input
                  type="color"
                  value={website.secondaryColor}
                  onChange={(e) => setWebsite({ ...website, secondaryColor: e.target.value })}
                  className="h-10 w-24 rounded bg-dark-surface-container-lowest border border-dark-outline-variant"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm">Hero Banner Headline</span>
                <input
                  type="text"
                  value={website.heroTitle || ''}
                  onChange={(e) => setWebsite({ ...website, heroTitle: e.target.value })}
                  placeholder="Optional custom hero headline"
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm">Hero Subtitle / Tag</span>
                <input
                  type="text"
                  value={website.heroSubtitle || ''}
                  onChange={(e) => setWebsite({ ...website, heroSubtitle: e.target.value })}
                  placeholder="Optional hero subtitle"
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
              </label>

              {/* Top Storefront Announcement Banner */}
              <div className="sm:col-span-2 rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-3 flex flex-col gap-2">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(website.announcementEnabled)}
                    onChange={(e) => setWebsite({ ...website, announcementEnabled: e.target.checked })}
                  />
                  <span className="font-label text-label-md text-dark-on-surface">
                    Show Storefront Announcement Bar
                  </span>
                </label>
                <input
                  type="text"
                  value={website.announcementText || ''}
                  onChange={(e) => setWebsite({ ...website, announcementText: e.target.value })}
                  placeholder="e.g. New 4K HDR premieres streaming now — Upgrade for 4K downloads"
                  className="rounded bg-dark-surface-container border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
              </div>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm">Contact Email</span>
                <input
                  type="email"
                  value={website.contactEmail}
                  onChange={(e) => setWebsite({ ...website, contactEmail: e.target.value })}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm">Contact Phone</span>
                <input
                  type="text"
                  value={website.contactPhone || ''}
                  onChange={(e) => setWebsite({ ...website, contactPhone: e.target.value })}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm">Studio / Office Address</span>
                <input
                  type="text"
                  value={website.contactAddress || ''}
                  onChange={(e) => setWebsite({ ...website, contactAddress: e.target.value })}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm">Footer Copyright Text</span>
                <input
                  type="text"
                  value={website.footerText}
                  onChange={(e) => setWebsite({ ...website, footerText: e.target.value })}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
              </label>

              {/* Social Links */}
              <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm">YouTube URL</span>
                  <input
                    type="url"
                    value={website.socialLinks?.youtube || ''}
                    onChange={(e) =>
                      setWebsite({
                        ...website,
                        socialLinks: { ...(website.socialLinks || {}), youtube: e.target.value },
                      })
                    }
                    placeholder="https://youtube.com/@..."
                    className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm">Instagram URL</span>
                  <input
                    type="url"
                    value={website.socialLinks?.instagram || ''}
                    onChange={(e) =>
                      setWebsite({
                        ...website,
                        socialLinks: { ...(website.socialLinks || {}), instagram: e.target.value },
                      })
                    }
                    placeholder="https://instagram.com/..."
                    className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm">X (Twitter) URL</span>
                  <input
                    type="url"
                    value={website.socialLinks?.x || ''}
                    onChange={(e) =>
                      setWebsite({
                        ...website,
                        socialLinks: { ...(website.socialLinks || {}), x: e.target.value },
                      })
                    }
                    placeholder="https://x.com/..."
                    className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm">Telegram URL</span>
                  <input
                    type="url"
                    value={website.socialLinks?.telegram || ''}
                    onChange={(e) =>
                      setWebsite({
                        ...website,
                        socialLinks: { ...(website.socialLinks || {}), telegram: e.target.value },
                      })
                    }
                    placeholder="https://t.me/..."
                    className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
                  />
                </label>
              </div>

              <label className="sm:col-span-2 flex flex-col gap-1">
                <span className="font-label text-label-sm">
                  Allowed Embedded Video Domains (HTTPS Iframe Allowlist — comma or newline separated)
                </span>
                <textarea
                  rows={2}
                  value={(website.allowedEmbedDomains || []).join(', ')}
                  onChange={(e) => {
                    const list = e.target.value
                      .split(/[\n,]+/)
                      .map((d) => d.trim().toLowerCase())
                      .filter(Boolean);
                    setWebsite({ ...website, allowedEmbedDomains: list });
                  }}
                  placeholder="www.youtube.com, www.youtube-nocookie.com, player.vimeo.com, iframe.mediadelivery.net"
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
                <span className="text-label-sm text-dark-on-surface-variant">
                  Only HTTPS iframe players hosted on these domains will be allowed inside the CinaStar Watch Player.
                </span>
              </label>

              <label className="sm:col-span-2 flex items-center gap-2 py-1">
                <input
                  type="checkbox"
                  checked={website.maintenanceMode}
                  onChange={(e) => setWebsite({ ...website, maintenanceMode: e.target.checked })}
                />
                <span className="font-label text-label-md text-accent-gold">
                  Enable Public Maintenance Mode (Staff retain dashboard access)
                </span>
              </label>

              <label className="sm:col-span-2 flex flex-col gap-1">
                <span className="font-label text-label-sm">About Us Content</span>
                <textarea
                  rows={2}
                  value={website.aboutContent}
                  onChange={(e) => setWebsite({ ...website, aboutContent: e.target.value })}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
              </label>
              <label className="sm:col-span-2 flex flex-col gap-1">
                <span className="font-label text-label-sm">Privacy Policy Content</span>
                <textarea
                  rows={2}
                  value={website.privacyContent}
                  onChange={(e) => setWebsite({ ...website, privacyContent: e.target.value })}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
              </label>
              <label className="sm:col-span-2 flex flex-col gap-1">
                <span className="font-label text-label-sm">Terms &amp; Conditions Content</span>
                <textarea
                  rows={2}
                  value={website.termsContent}
                  onChange={(e) => setWebsite({ ...website, termsContent: e.target.value })}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm">Cookie Policy Content</span>
                <textarea
                  rows={2}
                  value={website.cookieContent}
                  onChange={(e) => setWebsite({ ...website, cookieContent: e.target.value })}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm">DMCA &amp; Copyright Policy</span>
                <textarea
                  rows={2}
                  value={website.dmcaContent}
                  onChange={(e) => setWebsite({ ...website, dmcaContent: e.target.value })}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
              </label>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
            <h2 className="sm:col-span-2 font-title text-title-lg">SEO &amp; Open Graph Settings</h2>
            <label className="sm:col-span-2 flex flex-col gap-1">
              <span className="font-label text-label-sm">Default Site Title</span>
              <input
                type="text"
                value={seo.siteTitle}
                onChange={(e) => setSeo({ ...seo, siteTitle: e.target.value })}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <label className="sm:col-span-2 flex flex-col gap-1">
              <span className="font-label text-label-sm">Meta Description</span>
              <textarea
                rows={2}
                value={seo.metaDescription}
                onChange={(e) => setSeo({ ...seo, metaDescription: e.target.value })}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Meta Keywords (Comma-Separated)</span>
              <input
                type="text"
                value={seo.keywords || ''}
                onChange={(e) => setSeo({ ...seo, keywords: e.target.value })}
                placeholder="cinastar, 4k movies, streaming, web series, android apk"
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Canonical Base URL</span>
              <input
                type="url"
                value={seo.canonicalBaseUrl}
                onChange={(e) => setSeo({ ...seo, canonicalBaseUrl: e.target.value })}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Default Quality Tier Label</span>
              <input
                type="text"
                value={seo.defaultQualityTier || '4K UHD'}
                onChange={(e) => setSeo({ ...seo, defaultQualityTier: e.target.value })}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <div className="flex items-center justify-between gap-2 pt-4">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={seo.robotsAllowIndexing}
                  onChange={(e) => setSeo({ ...seo, robotsAllowIndexing: e.target.checked })}
                />
                <span className="font-body text-body-sm">Allow Search Engine Indexing (robots.txt)</span>
              </label>
              <label className="px-2.5 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm cursor-pointer">
                {uploadingField === 'og' ? 'Uploading...' : 'Upload OG Image'}
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    handleBrandingUpload('og', e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </div>

          {/* Route-Specific SEO Metadata & Schema.org Organization */}
          <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
            <div className="sm:col-span-2">
              <h2 className="font-title text-title-lg">Route-Specific SEO Titles, Descriptions &amp; Structured Data</h2>
              <p className="font-body text-body-sm text-dark-on-surface-variant">
                Customize search snippet titles and descriptions per storefront page plus Organization JSON-LD and robots.txt rules.
              </p>
            </div>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">/movies Page Title</span>
              <input
                type="text"
                value={seo.moviesTitle || ''}
                onChange={(e) => setSeo({ ...seo, moviesTitle: e.target.value })}
                placeholder="Movies Catalog — CinaStar 4K UHD & HD"
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">/movies Meta Description</span>
              <input
                type="text"
                value={seo.moviesDescription || ''}
                onChange={(e) => setSeo({ ...seo, moviesDescription: e.target.value })}
                placeholder="Browse and stream movies in 4K UHD & Full HD."
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">/series Page Title</span>
              <input
                type="text"
                value={seo.seriesTitle || ''}
                onChange={(e) => setSeo({ ...seo, seriesTitle: e.target.value })}
                placeholder="Web Series — CinaStar Originals & Episodes"
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">/series Meta Description</span>
              <input
                type="text"
                value={seo.seriesDescription || ''}
                onChange={(e) => setSeo({ ...seo, seriesDescription: e.target.value })}
                placeholder="Stream multi-season web series on CinaStar."
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">/categories Page Title</span>
              <input
                type="text"
                value={seo.categoriesTitle || ''}
                onChange={(e) => setSeo({ ...seo, categoriesTitle: e.target.value })}
                placeholder="Browse Categories & Genres — CinaStar"
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">/categories Meta Description</span>
              <input
                type="text"
                value={seo.categoriesDescription || ''}
                onChange={(e) => setSeo({ ...seo, categoriesDescription: e.target.value })}
                placeholder="Explore curated categories and genres."
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">/app (Android APK) Page Title</span>
              <input
                type="text"
                value={seo.appTitle || ''}
                onChange={(e) => setSeo({ ...seo, appTitle: e.target.value })}
                placeholder="Download CinaStar Android App (APK)"
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">/app Meta Description</span>
              <input
                type="text"
                value={seo.appDescription || ''}
                onChange={(e) => setSeo({ ...seo, appDescription: e.target.value })}
                placeholder="Scan QR or download the official CinaStar Android APK."
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Organization JSON-LD Name</span>
              <input
                type="text"
                value={seo.organizationName || 'CinaStar Studio'}
                onChange={(e) => setSeo({ ...seo, organizationName: e.target.value })}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Organization Logo URL (Optional)</span>
              <input
                type="text"
                value={seo.organizationLogoUrl || ''}
                onChange={(e) => setSeo({ ...seo, organizationLogoUrl: e.target.value })}
                placeholder="https://... or /uploads/..."
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <label className="sm:col-span-2 flex flex-col gap-1">
              <span className="font-label text-label-sm">Custom robots.txt Directives (Optional)</span>
              <textarea
                rows={3}
                value={seo.robotsCustomRules || ''}
                onChange={(e) => setSeo({ ...seo, robotsCustomRules: e.target.value })}
                placeholder={"Disallow: /admin\nDisallow: /user"}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 font-mono text-body-sm"
              />
            </label>
          </div>

          {/* Google Search Console & Microsoft Bing Webmaster Tools Verification */}
          <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-md">
            <div>
              <h2 className="font-title text-title-lg">Google Search Console &amp; Microsoft Bing Webmaster Tools</h2>
              <p className="font-body text-body-sm text-dark-on-surface-variant">
                Verify site ownership via meta tag or dynamic verification file, and submit fresh URLs directly to Bing IndexNow.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm">Google Search Console Meta Token</span>
                <input
                  type="text"
                  value={seo.googleVerificationMeta || ''}
                  onChange={(e) => setSeo({ ...seo, googleVerificationMeta: e.target.value })}
                  placeholder="google-site-verification content token"
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 font-mono text-body-sm"
                />
                <span className="text-[11px] text-dark-on-surface-variant">
                  Injects &lt;meta name=&quot;google-site-verification&quot; ...&gt; into document head.
                </span>
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm">Google HTML Verification Filename</span>
                <input
                  type="text"
                  value={seo.googleVerificationFileName || ''}
                  onChange={(e) => setSeo({ ...seo, googleVerificationFileName: e.target.value })}
                  placeholder="e.g. google1234567890abcdef.html"
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 font-mono text-body-sm"
                />
              </label>
              <label className="sm:col-span-2 flex flex-col gap-1">
                <span className="font-label text-label-sm">Google HTML Verification File Content</span>
                <input
                  type="text"
                  value={seo.googleVerificationFileContent || ''}
                  onChange={(e) => setSeo({ ...seo, googleVerificationFileContent: e.target.value })}
                  placeholder="google-site-verification: google1234567890abcdef.html"
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 font-mono text-body-sm"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm">Microsoft Bing msvalidate.01 Meta Token</span>
                <input
                  type="text"
                  value={seo.bingVerificationMeta || ''}
                  onChange={(e) => setSeo({ ...seo, bingVerificationMeta: e.target.value })}
                  placeholder="32-char Bing Webmaster verification code"
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 font-mono text-body-sm"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm">Bing IndexNow API Key</span>
                <input
                  type="text"
                  value={seo.bingIndexNowKey || ''}
                  onChange={(e) => setSeo({ ...seo, bingIndexNowKey: e.target.value })}
                  placeholder="e.g. cinastar9f8a7b6c5d4e3f2a"
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 font-mono text-body-sm"
                />
                {seo.bingIndexNowKey && (
                  <span className="text-[11px] text-dark-primary font-mono">
                    Served live at /{seo.bingIndexNowKey}.txt
                  </span>
                )}
              </label>
            </div>

            <div className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-3 flex flex-wrap items-center justify-between gap-2 text-body-sm">
              <div className="flex flex-col gap-0.5">
                <span className="font-label text-label-sm text-dark-on-surface">
                  XML Sitemap &amp; Bing IndexNow Diagnostics
                </span>
                <span className="text-label-sm text-dark-on-surface-variant font-mono">
                  Sitemap: /sitemap.xml · Robots: /robots.txt
                </span>
              </div>
              <button
                type="button"
                disabled={!seo.bingIndexNowKey}
                onClick={async () => {
                  try {
                    const res = await api.adminPingBingIndexNow();
                    onToast(res.message, !res.ok);
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'IndexNow ping failed.', true);
                  }
                }}
                className="px-3.5 py-2 rounded bg-dark-surface-container-high border border-dark-outline-variant hover:border-dark-primary font-label text-label-sm disabled:opacity-40 whitespace-nowrap"
              >
                Ping Bing IndexNow
              </button>
            </div>
          </div>

          <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
            <h2 className="font-title text-title-lg">Google AdSense Placements</h2>
            {ads.map((ad, idx) => (
              <div
                key={ad.slotKey}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-gutter-sm grid grid-cols-1 sm:grid-cols-4 gap-2 items-center"
              >
                <span className="font-label text-label-md">{ad.slotName}</span>
                <input
                  type="text"
                  value={ad.adsensePublisherId || ''}
                  onChange={(e) =>
                    setAds((p) => p.map((a, i) => (i === idx ? { ...a, adsensePublisherId: e.target.value } : a)))
                  }
                  placeholder="ca-pub-xxxxxxxxxxxxxxxx"
                  className="rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
                />
                <input
                  type="text"
                  value={ad.adUnitId || ''}
                  onChange={(e) =>
                    setAds((p) => p.map((a, i) => (i === idx ? { ...a, adUnitId: e.target.value } : a)))
                  }
                  placeholder="Ad Unit Slot ID"
                  className="rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
                />
                <label className="flex items-center gap-2 font-label text-label-sm">
                  <input
                    type="checkbox"
                    checked={ad.isEnabled}
                    onChange={(e) =>
                      setAds((p) => p.map((a, i) => (i === idx ? { ...a, isEnabled: e.target.checked } : a)))
                    }
                  />
                  <span>Enable Slot</span>
                </label>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="flex justify-end">
        <button
          type="submit"
          className="px-gutter-lg py-2.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-lg"
        >
          Save &amp; Publish Changes
        </button>
      </div>
    </form>
  );
};

/* ==================== 6. SUPPORT TICKETS & REQUESTS ==================== */
export const AdminTicketsManager: React.FC<SharedAdminProps> = ({ overview, onRefresh, onToast }) => {
  const [replies, setReplies] = useState<Record<number, string>>({});

  const updateTicket = async (id: number, status: SupportTicket['status']) => {
    try {
      await api.adminUpdateTicket(id, { status, adminReply: replies[id] || '' });
      await onRefresh();
      onToast(`Ticket #${id} marked ${status}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Ticket update failed.', true);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <h2 className="font-title text-title-lg">Support Tickets &amp; Title Requests</h2>
      {overview.tickets.map((t) => (
        <div
          key={t.id}
          className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-title text-title-md">
              #{t.id} · {t.subject}
            </span>
            <span className="font-label text-label-sm uppercase text-dark-primary">
              {t.ticketType} · {t.status}
            </span>
          </div>
          <p className="font-body text-body-sm text-dark-on-surface-variant">
            From {t.contactName} ({t.contactEmail}): {t.message}
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <input
              type="text"
              value={replies[t.id] ?? (t.adminReply || '')}
              onChange={(e) => setReplies((p) => ({ ...p, [t.id]: e.target.value }))}
              placeholder="Write official reply..."
              className="flex-1 min-w-[200px] rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
            />
            <button
              type="button"
              onClick={() => updateTicket(t.id, 'in_review')}
              className="px-3 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
            >
              Mark In Review
            </button>
            <button
              type="button"
              onClick={() => updateTicket(t.id, 'resolved')}
              className="px-3 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
            >
              Resolve &amp; Reply
            </button>
          </div>
        </div>
      ))}
    </div>
  );
};

/* ==================== 7. SECURITY & ADMIN AUDIT LOGS ==================== */
export const AdminSecurityLogsView: React.FC<{ overview: AdminOverviewPayload }> = ({ overview }) => {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-md">
      <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-2">
        <h2 className="font-title text-title-lg">Admin Activity Logs</h2>
        {!overview.adminLogs.length ? (
          <p className="text-body-sm text-dark-on-surface-variant">No admin activity recorded yet.</p>
        ) : (
          overview.adminLogs.map((log) => (
            <div key={log.id} className="border-b border-dark-outline-variant/50 py-1.5 text-body-sm">
              <div className="flex justify-between">
                <span className="font-label text-dark-primary">{log.action}</span>
                <span className="text-dark-on-surface-variant">{log.createdAt.slice(0, 19).replace('T', ' ')}</span>
              </div>
              <div className="text-dark-on-surface-variant">
                {log.adminEmail} · {log.details || `${log.targetType} ${log.targetId}`} · IP {log.ipAddress}
              </div>
            </div>
          ))
        )}
      </div>

      <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-2">
        <h2 className="font-title text-title-lg">Security Event Logs</h2>
        {!overview.securityLogs.length ? (
          <p className="text-body-sm text-dark-on-surface-variant">No security events recorded yet.</p>
        ) : (
          overview.securityLogs.map((log) => (
            <div key={log.id} className="border-b border-dark-outline-variant/50 py-1.5 text-body-sm">
              <div className="flex justify-between">
                <span className="font-label uppercase text-dark-on-surface">{log.eventType}</span>
                <span
                  className={`font-label uppercase ${
                    log.severity === 'critical'
                      ? 'text-dark-error'
                      : log.severity === 'warning'
                        ? 'text-accent-gold'
                        : 'text-dark-primary'
                  }`}
                >
                  {log.severity}
                </span>
              </div>
              <div className="text-dark-on-surface-variant">
                {log.message} · IP {log.ipAddress}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

/* ==================== 8. GALLERY ASSETS MATRIX ==================== */
export const AdminGalleryManager: React.FC<{
  movies: CatalogMovie[];
  onEditMovieGallery: (movieId: string) => void;
}> = ({ movies, onEditMovieGallery }) => {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
      {movies.map((m) => (
        <div
          key={m.id}
          className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-title text-title-md">{m.title}</h3>
              <span className="text-body-sm text-dark-on-surface-variant">
                {m.code} · {m.gallery.length} Gallery Stills
              </span>
            </div>
            <button
              type="button"
              onClick={() => onEditMovieGallery(m.id)}
              className="px-3 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
            >
              Manage Media
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {m.gallery.slice(0, 3).map((g) => (
              <div key={g.id} className="aspect-video rounded overflow-hidden bg-dark-surface-container-lowest">
                <MediaImage src={g.url} alt={g.alt} className="w-full h-full object-cover" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
};

/* ==================== 9. DOWNLOADS & GLOBAL RESOLUTION ACCESS CONTROL ==================== */
export const AdminDownloadsAndResolutionsView: React.FC<SharedAdminProps> = ({
  overview,
  onRefresh,
  onToast,
}) => {
  const [settings, setSettings] = useState<GlobalResolutionSettings>(
    () => overview.globalResolutionSettings || createDefaultGlobalResolutionSettings(),
  );
  const [downloadsData, setDownloadsData] = useState<{
    downloadsGlobalEnabled: boolean;
    downloadHistory: DownloadHistoryEntry[];
    movieDownloadStats: Array<{
      id: string;
      title: string;
      downloadsEnabled: boolean;
      downloadCount: number;
      sourcesCount: number;
    }>;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  const loadDownloadLogs = useCallback(async () => {
    try {
      const [resDefaults, resDl] = await Promise.all([
        api.adminGetResolutionDefaults(),
        api.adminGetDownloads(),
      ]);
      setSettings(resDefaults.globalResolutionSettings);
      setDownloadsData(resDl);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load download settings.', true);
    }
  }, [onToast]);

  useEffect(() => {
    loadDownloadLogs();
  }, [loadDownloadLogs]);

  const updateRule = (
    resKey: VideoResolution,
    patch: Partial<{ watchAccess: ResolutionAccessLevel; downloadAccess: DownloadAccessLevel }>,
  ) => {
    setSettings((prev) => ({
      ...prev,
      rules: {
        ...prev.rules,
        [resKey]: {
          ...prev.rules[resKey],
          ...patch,
        },
      },
    }));
  };

  const handleSaveGlobal = async () => {
    setSaving(true);
    try {
      const res = await api.adminSaveResolutionDefaults(settings);
      setSettings(res.globalResolutionSettings);
      await onRefresh();
      await loadDownloadLogs();
      onToast('Global resolution & download access rules saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save resolution rules.', true);
    } finally {
      setSaving(false);
    }
  };

  const toggleMovieDownloads = async (movieId: string, nextVal: boolean) => {
    try {
      await api.adminUpdateMovieStatus(movieId, { downloadsEnabled: nextVal });
      await onRefresh();
      await loadDownloadLogs();
      onToast(`Updated download availability (${nextVal ? 'Enabled' : 'Disabled'}).`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Toggle failed.', true);
    }
  };

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Global Master & Resolution Rule Matrix */}
      <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-md">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-title text-title-lg">Global Video Resolution &amp; Download Rules</h2>
            <p className="font-body text-body-sm text-dark-on-surface-variant">
              Default access rules across all movies and episodes unless overridden individually. Standard users default up to 720p Free; Admin can make 1080p/4K Free globally or per movie.
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveGlobal}
            className="px-gutter-lg py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Global Rules'}
          </button>
        </div>

        <label className="flex items-center gap-2.5 p-3 rounded bg-dark-surface-container-lowest border border-dark-outline-variant">
          <input
            type="checkbox"
            checked={settings.downloadsGlobalEnabled}
            onChange={(e) => setSettings({ ...settings, downloadsGlobalEnabled: e.target.checked })}
          />
          <span className="font-title text-title-sm text-dark-on-surface">
            Master Download Switch: Enable Video Downloads Platform-Wide
          </span>
        </label>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-body-sm">
            <thead>
              <tr className="border-b border-dark-outline-variant text-dark-on-surface-variant font-label text-label-sm">
                <th className="p-2.5">Resolution</th>
                <th className="p-2.5">Default Watch Access</th>
                <th className="p-2.5">Default Download Access</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dark-outline-variant/60">
              {VIDEO_RESOLUTIONS.map((resKey) => {
                const rule = settings.rules[resKey] || { watchAccess: 'free', downloadAccess: 'free' };
                return (
                  <tr key={resKey}>
                    <td className="p-2.5 font-label text-label-md text-dark-primary tabular-nums">{resKey}</td>
                    <td className="p-2.5">
                      <select
                        aria-label={`Global watch access for ${resKey}`}
                        value={rule.watchAccess}
                        onChange={(e) =>
                          updateRule(resKey, { watchAccess: e.target.value as ResolutionAccessLevel })
                        }
                        className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
                      >
                        <option value="free">FREE (Standard &amp; Guest/Member)</option>
                        <option value="premium">PREMIUM ONLY</option>
                      </select>
                    </td>
                    <td className="p-2.5">
                      <select
                        aria-label={`Global download access for ${resKey}`}
                        value={rule.downloadAccess}
                        onChange={(e) =>
                          updateRule(resKey, { downloadAccess: e.target.value as DownloadAccessLevel })
                        }
                        className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
                      >
                        <option value="free">FREE DOWNLOAD</option>
                        <option value="premium">PREMIUM DOWNLOAD</option>
                        <option value="disabled">DISABLED</option>
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Per-Movie Quick Download Switch & Stats */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-md">
        <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-2">
          <h3 className="font-title text-title-md">Per-Movie Download Controls</h3>
          {!(downloadsData?.movieDownloadStats || []).length ? (
            <p className="text-body-sm text-dark-on-surface-variant">Loading catalog download controls...</p>
          ) : (
            <div className="divide-y divide-dark-outline-variant/60 max-h-96 overflow-y-auto">
              {(downloadsData?.movieDownloadStats || []).map((m) => (
                <div key={m.id} className="py-2 flex items-center justify-between gap-2 text-body-sm">
                  <div className="min-w-0">
                    <div className="font-title text-dark-on-surface truncate">{m.title}</div>
                    <div className="text-label-sm text-dark-on-surface-variant tabular-nums">
                      {m.sourcesCount} sources · {m.downloadCount} downloads
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleMovieDownloads(m.id, !m.downloadsEnabled)}
                    className={`px-2.5 py-1 rounded font-label text-label-sm shrink-0 ${
                      m.downloadsEnabled
                        ? 'bg-dark-primary-container text-dark-on-primary-container'
                        : 'bg-dark-error-container text-dark-on-error-container'
                    }`}
                  >
                    {m.downloadsEnabled ? 'Downloads On' : 'Downloads Off'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-2">
          <h3 className="font-title text-title-md">Global Download Audit Log</h3>
          {!(downloadsData?.downloadHistory || []).length ? (
            <p className="text-body-sm text-dark-on-surface-variant">No user downloads logged yet.</p>
          ) : (
            <div className="divide-y divide-dark-outline-variant/60 max-h-96 overflow-y-auto">
              {(downloadsData?.downloadHistory || []).map((dl) => (
                <div key={dl.id} className="py-2 flex items-center justify-between gap-2 text-body-sm">
                  <div className="min-w-0">
                    <div className="font-title text-dark-on-surface truncate">
                      {dl.title} {dl.episodeCode ? `(${dl.episodeCode})` : ''} · {dl.resolution}
                    </div>
                    <div className="text-label-sm text-dark-on-surface-variant">
                      {dl.userEmail || 'Guest'} · {dl.accessUsed.toUpperCase()} · {dl.fileSizeLabel} · IP {dl.ipAddress}
                    </div>
                  </div>
                  <span className="text-label-sm text-dark-on-surface-variant tabular-nums shrink-0">
                    {dl.downloadedAt.slice(0, 16).replace('T', ' ')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* ==================== 10. WITHDRAWAL PAYOUT REVIEW QUEUE ==================== */
export const AdminWithdrawalsView: React.FC<SharedAdminProps> = ({ onRefresh, onToast }) => {
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequestRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);

  const loadWithdrawals = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.adminGetWithdrawals();
      setWithdrawals(res.withdrawals || []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load withdrawals.', true);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadWithdrawals();
  }, [loadWithdrawals]);

  const handleReview = async (id: number, decision: 'approve' | 'reject') => {
    setBusyId(id);
    try {
      await api.adminReviewWithdrawal(id, decision, notes[id] || '');
      await loadWithdrawals();
      await onRefresh();
      window.dispatchEvent(new CustomEvent('cinastar:notifications-sync'));
      onToast(decision === 'approve' ? 'Withdrawal marked approved.' : 'Withdrawal declined and refunded to wallet.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Withdrawal review failed.', true);
    } finally {
      setBusyId(null);
    }
  };

  const visible = withdrawals.filter((w) => filter === 'all' || w.status === filter);

  return (
    <div className="flex flex-col gap-gutter-md">
      <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-title text-title-lg">Member Withdrawal Requests</h2>
          <p className="font-body text-body-sm text-dark-on-surface-variant">
            Approve verified payouts or reject to automatically refund held funds back into the member&apos;s wallet.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(['pending', 'approved', 'rejected', 'all'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFilter(st)}
              className={`px-3 py-1 rounded font-label text-label-sm uppercase ${
                filter === st
                  ? 'bg-dark-primary text-dark-on-primary'
                  : 'bg-dark-surface-container-lowest border border-dark-outline-variant text-dark-on-surface-variant'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="p-gutter-lg text-center text-dark-on-surface-variant">Loading withdrawal requests...</div>
      ) : visible.length === 0 ? (
        <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-xl text-center text-dark-on-surface-variant">
          No {filter === 'all' ? '' : filter} withdrawal requests found.
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {visible.map((w) => (
            <div
              key={w.id}
              className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-title text-title-md text-dark-on-surface tabular-nums">
                    {w.referenceCode} · ${w.amountUsd.toFixed(2)} USD
                  </div>
                  <div className="font-body text-body-sm text-dark-on-surface-variant">
                    {w.userName} ({w.userEmail}) · {w.payoutMethod.toUpperCase()} · {w.payoutAccount}
                  </div>
                  {w.note && (
                    <div className="font-body text-label-sm text-dark-on-surface-variant">Member note: {w.note}</div>
                  )}
                </div>
                <div className="text-right">
                  <span
                    className={`font-label text-label-sm uppercase ${
                      w.status === 'approved'
                        ? 'text-emerald-400'
                        : w.status === 'rejected'
                          ? 'text-dark-error'
                          : 'text-accent-gold'
                    }`}
                  >
                    {w.status}
                  </span>
                  <div className="text-label-sm text-dark-on-surface-variant tabular-nums">
                    {w.createdAt.slice(0, 16).replace('T', ' ')}
                  </div>
                </div>
              </div>

              {w.status === 'pending' ? (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={notes[w.id] || ''}
                    onChange={(e) => setNotes((p) => ({ ...p, [w.id]: e.target.value }))}
                    placeholder="Admin payout reference or rejection reason..."
                    className="flex-1 min-w-[200px] rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
                  />
                  <button
                    type="button"
                    disabled={busyId === w.id}
                    onClick={() => handleReview(w.id, 'approve')}
                    className="px-3.5 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm disabled:opacity-40"
                  >
                    Approve Payout
                  </button>
                  <button
                    type="button"
                    disabled={busyId === w.id}
                    onClick={() => handleReview(w.id, 'reject')}
                    className="px-3.5 py-1.5 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm disabled:opacity-40"
                  >
                    Reject &amp; Refund
                  </button>
                </div>
              ) : (
                w.reviewNote && (
                  <div className="text-body-sm text-dark-on-surface-variant">Review note: {w.reviewNote}</div>
                )
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

