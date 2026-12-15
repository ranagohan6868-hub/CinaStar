import React, { useEffect, useRef, useState } from 'react';
import { AdminOverviewPayload, api } from '../api/client';
import { AdminSection } from '../types/catalog';
import { AdminPermissionSlug, AuthUser, CatalogMovie, CatalogSeries } from '../types/platform';
import {
  AdminAllMoviesView,
  AdminFeaturedMoviesView,
  AdminMovieCategoriesView,
  AdminMovieForm,
  AdminMovieImagesView,
} from './AdminMoviesManager';
import { AdminSeriesManager } from './AdminSeriesManager';
import { AdminStorageDashboard } from './AdminStorageDashboard';
import { AdminCurrenciesPaymentsView } from './AdminCurrenciesPaymentsView';
import {
  AdminMaintenanceAndUpdatesView,
  AdminSuperAdminCenterView,
} from './AdminSuperCenterAndMaintenanceView';
import { AdminSupportCenterView } from './AdminSupportCenterView';
import { AdminTrashView } from './AdminTrashView';
import { AdminAndroidAppView } from './AdminAndroidAppView';
import { AdminCsvImportView } from './AdminCsvImportView';
import { CinaStarEmblem } from './CinaStarLogo';
import { AdminPromotionsManager } from './AdminPromotionsManager';
import { NotificationBell } from './NotificationBell';
import { AdminGrowthAndCmsManager, AdminNotificationCenterView } from './AdminGrowthAndCmsManager';
import {
  AdminCmsAndAdsManager,
  AdminDepositsAndGateways,
  AdminDownloadsAndResolutionsView,
  AdminGalleryManager,
  AdminOverviewDashboard,
  AdminSecurityLogsView,
  AdminTicketsManager,
  AdminUsersManager,
  AdminWithdrawalsView,
} from './AdminSubViews';

interface AdminConsoleProps {
  section: AdminSection;
  currentAdmin: AuthUser;
  movies: CatalogMovie[];
  series: CatalogSeries[];
  initialMovieId?: string;
  initialSeriesId?: string;
  onChangeSection: (section: AdminSection) => void;
  onMoviesChanged: (movies: CatalogMovie[]) => void;
  onSeriesChanged: (series: CatalogSeries[]) => void;
  onSiteConfigChanged: () => Promise<void>;
  onViewPublicSite: () => void;
  onPreviewMovie?: (slug: string) => void;
  onOpenUserPanel: () => void;
  onLogout: () => void;
}

export const AdminConsole: React.FC<AdminConsoleProps> = ({
  section,
  currentAdmin,
  movies,
  series,
  initialMovieId,
  initialSeriesId,
  onChangeSection,
  onMoviesChanged,
  onSeriesChanged,
  onSiteConfigChanged,
  onViewPublicSite,
  onPreviewMovie,
  onOpenUserPanel,
  onLogout,
}) => {
  const [overview, setOverview] = useState<AdminOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [mobileRailOpen, setMobileRailOpen] = useState(false);

  const [selectedMovieId, setSelectedMovieId] = useState<string>(
    initialMovieId || movies[0]?.id || '',
  );
  const [editingMovie, setEditingMovie] = useState<CatalogMovie | null>(() => {
    if (initialMovieId) {
      return movies.find((m) => m.id === initialMovieId) || null;
    }
    return null;
  });
  const adminMoviesPool = overview?.movies || movies;
  const activeSavedMovie = adminMoviesPool.find((m) => m.id === selectedMovieId) || adminMoviesPool[0];

  const [toast, setToast] = useState<{ message: string; isError?: boolean } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = (message: string, isError = false) => {
    setToast({ message, isError });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3500);
  };

  const refreshOverview = async () => {
    try {
      const data = await api.getAdminOverview();
      setOverview(data);
      if (initialMovieId && data.movies) {
        const match = data.movies.find((m) => m.id === initialMovieId);
        if (match) setEditingMovie(match);
      }
      await onSiteConfigChanged();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load admin overview.', true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshOverview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!mobileRailOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileRailOpen]);

  const hasPerm = (perm?: AdminPermissionSlug) =>
    currentAdmin.role === 'super_admin' || !perm || (currentAdmin.permissions || []).includes(perm);

  const allNavItems: {
    id: AdminSection;
    icon: string;
    label: string;
    group?: string;
    perm?: AdminPermissionSlug;
    adminOnly?: boolean;
    superAdminOnly?: boolean;
  }[] = [
    { id: 'super-admin-center', icon: 'shield_person', label: 'Super Admin Hub', group: 'Main', superAdminOnly: true },
    { id: 'overview', icon: 'dashboard', label: 'Overview', group: 'Main', perm: 'access_analytics' },
    { id: 'notification-center', icon: 'notifications_active', label: 'Notifications', group: 'Main' },
    { id: 'movies-all', icon: 'movie', label: 'All Movies', group: 'Main', perm: 'edit_movies' },
    { id: 'movies-add', icon: 'add_circle', label: 'Add New Movie', group: 'Main', perm: 'upload_movies' },
    { id: 'movies-featured', icon: 'stars', label: 'Featured Movies', group: 'Main', perm: 'edit_movies' },
    { id: 'movies-csv', icon: 'upload_file', label: 'CSV Movie Import', group: 'Main', perm: 'upload_movies' },
    { id: 'movies-categories', icon: 'category', label: 'Movie Categories', group: 'Main', perm: 'edit_movies' },
    { id: 'movies-images', icon: 'perm_media', label: 'Manage Movie Images', group: 'Main', perm: 'edit_movies' },
    { id: 'series-episodes', icon: 'live_tv', label: 'Series & Episodes', group: 'Main', perm: 'edit_movies' },
    { id: 'downloads-access', icon: 'download_for_offline', label: 'Downloads & Rules', group: 'Main', perm: 'manage_downloads' },
    { id: 'gallery-manager', icon: 'photo_library', label: 'Gallery Overview', group: 'Main', perm: 'edit_movies' },
    { id: 'trash', icon: 'delete_sweep', label: 'Trash & Recovery', group: 'Main', perm: 'manage_trash' },

    { id: 'users', icon: 'group', label: 'Users & Wallets', group: 'Users', perm: 'manage_users' },
    { id: 'deposits', icon: 'payments', label: 'Deposits & Gateways', group: 'Users', perm: 'manage_payments' },
    { id: 'withdrawals', icon: 'account_balance_wallet', label: 'Withdrawal Queue', group: 'Users', perm: 'manage_payments' },
    { id: 'currencies-payments', icon: 'currency_exchange', label: 'Currencies & Rules', group: 'Users', perm: 'manage_currencies' },
    { id: 'support-chat', icon: 'forum', label: 'Live Support & AI', group: 'Users' },
    { id: 'tickets', icon: 'support_agent', label: 'Tickets & Requests', group: 'Users' },

    { id: 'plans', icon: 'workspace_premium', label: 'Premium Plans', group: 'Premium', perm: 'manage_plans' },
    { id: 'offers-all', icon: 'local_offer', label: 'All Offers', group: 'Premium', perm: 'manage_plans' },
    { id: 'offers-create', icon: 'add_card', label: 'Create New Offer', group: 'Premium', perm: 'manage_plans' },
    { id: 'offers-scheduled', icon: 'schedule', label: 'Scheduled Offers', group: 'Premium', perm: 'manage_plans' },
    { id: 'offers-active', icon: 'campaign', label: 'Active Offers', group: 'Premium', perm: 'manage_plans' },
    { id: 'offers-expired', icon: 'event_busy', label: 'Expired Offers', group: 'Premium', perm: 'manage_plans' },
    { id: 'coupons', icon: 'confirmation_number', label: 'Coupon Codes', group: 'Premium', perm: 'manage_plans' },
    { id: 'subscriptions-manager', icon: 'card_membership', label: 'Subscriptions Manager', group: 'Premium', perm: 'manage_plans' },
    { id: 'payment-transactions', icon: 'receipt_long', label: 'Payment Transactions', group: 'Premium', perm: 'manage_payments' },
    { id: 'subscription-history', icon: 'history', label: 'Subscription History', group: 'Premium', perm: 'manage_plans' },

    { id: 'cms', icon: 'palette', label: 'Site & Legal CMS', group: 'Appearance', perm: 'manage_website_settings' },
    { id: 'announcements', icon: 'campaign', label: 'Announcement Bar', group: 'Appearance', perm: 'manage_website_settings' },
    { id: 'popups', icon: 'web_asset', label: 'Popups', group: 'Appearance', perm: 'manage_website_settings' },
    { id: 'disclaimer', icon: 'gavel', label: 'Disclaimer', group: 'Appearance', perm: 'manage_website_settings' },
    { id: 'custom-css', icon: 'css', label: 'Additional CSS', group: 'Appearance', adminOnly: true },

    { id: 'android-app', icon: 'android', label: 'Android App & QR', group: 'Application', perm: 'manage_website_settings' },
    { id: 'storage', icon: 'hard_drive', label: 'Video Storage & Hosting', group: 'Application', perm: 'upload_movies' },

    { id: 'seo', icon: 'ads_click', label: 'SEO & Search Engines', group: 'SEO & Analytics', perm: 'manage_seo' },
    { id: 'analytics-integrations', icon: 'query_stats', label: 'Google Analytics 4', group: 'SEO & Analytics', perm: 'manage_seo' },

    { id: 'maintenance-updates', icon: 'build_circle', label: 'Maintenance & Updates', group: 'System', perm: 'manage_maintenance' },
    { id: 'security', icon: 'shield', label: 'Security & Audit', group: 'System', adminOnly: true },
  ];
  const isSuperAdmin = currentAdmin.role === 'super_admin';
  const isFullAdmin = ['super_admin', 'admin'].includes(currentAdmin.role);
  const navItems = allNavItems.filter((item) => {
    if (item.superAdminOnly && !isSuperAdmin) return false;
    if (item.adminOnly && !isFullAdmin) return false;
    if (item.id === 'notification-center') return true;
    if (item.id === 'seo') return hasPerm('manage_seo') || hasPerm('manage_ads');
    if (item.id === 'analytics-integrations') return hasPerm('manage_seo') || hasPerm('access_analytics');
    if (item.id === 'storage') return isFullAdmin || hasPerm('upload_movies') || hasPerm('manage_website_settings');
    if (item.id === 'trash') return isFullAdmin || hasPerm('manage_trash') || hasPerm('delete_movies');
    if (item.id === 'support-chat') return hasPerm('manage_support_chat') || hasPerm('manage_chatbot');
    if (item.id === 'tickets') return isFullAdmin || hasPerm('manage_support_chat') || currentAdmin.role === 'moderator';
    if (item.id === 'currencies-payments') return hasPerm('manage_currencies') || hasPerm('manage_payments');
    return hasPerm(item.perm);
  });

  useEffect(() => {
    if (section === 'catalog-upload') return;
    if (navItems.length > 0 && !navItems.some((item) => item.id === section)) {
      onChangeSection(navItems[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, currentAdmin.role, navItems.length]);

  const handleCreateMovie = async (
    title: string,
    year: string,
    genre: string,
    qualityTier: string,
    isPremium: boolean,
  ) => {
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || `movie-${Date.now()}`;
    const created: CatalogMovie = {
      id: `${slug}-${Date.now()}`,
      code: `#MV-${1043 + adminMoviesPool.length}`,
      slug,
      title,
      year,
      duration: '2h 05m',
      languages: 'English · Hindi',
      rating: '8.2',
      imdbRating: '8.2',
      qualityTier,
      cardBadge: qualityTier.split(' · ')[0] || qualityTier,
      genres: [genre],
      synopsis: `${title} (${year}) — curated addition to the CinaStar catalog.`,
      featured: false,
      isPremium,
      isPublished: true,
      status: 'published',
      poster: null,
      backdrop: null,
      thumbnail: null,
      screenshots: [],
      gallery: [],
    };
    try {
      const res = await api.adminSaveMovie(created);
      onMoviesChanged(res.movies);
      setSelectedMovieId(res.movie?.id || created.slug);
      setEditingMovie(res.movie || created);
      onChangeSection('movies-add');
      await refreshOverview();
      showToast(`Created "${title}". Upload poster & screenshot frames below.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to create movie.', true);
    }
  };

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex flex-col lg:flex-row bg-dark-surface text-dark-on-surface">

      {/* Mobile Header */}
      <header className="lg:hidden sticky top-0 z-30 bg-dark-surface/95 border-b border-dark-outline-variant px-gutter-md py-gutter-sm flex items-center justify-between backdrop-blur-sm">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Open admin menu"
            onClick={() => setMobileRailOpen((p) => !p)}
            className="w-9 h-9 rounded bg-dark-surface-container border border-dark-outline-variant flex items-center justify-center"
          >
            <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
              {mobileRailOpen ? 'close' : 'menu'}
            </span>
          </button>
          <div>
            <div className="font-title text-title-md">Admin Console</div>
            <div className="font-label text-label-sm text-dark-primary">{currentAdmin.roleLabel}</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <NotificationBell scope="admin" onNavigateAdminSection={onChangeSection} />
          <button
            type="button"
            onClick={onViewPublicSite}
            className="px-3 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm whitespace-nowrap"
          >
            Storefront
          </button>
        </div>
      </header>

      {/* Mobile Slide-Over Drawer Overlay */}
      {mobileRailOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            onClick={() => setMobileRailOpen(false)}
            className="fixed inset-0 bg-black/75 backdrop-blur-xs"
            aria-hidden="true"
          />
          <aside
            aria-label="Mobile admin navigation"
            className="relative z-10 w-72 max-w-[85vw] h-full overflow-y-auto bg-dark-surface-container-low border-r border-dark-outline-variant flex flex-col justify-between p-gutter-md"
          >
            <div className="flex flex-col gap-gutter-md">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-dark-outline-variant">
                <div className="flex items-center gap-gutter-sm min-w-0">
                  <CinaStarEmblem size={32} />
                  <div className="min-w-0">
                    <span className="font-display text-title-md block truncate">CinaStar</span>
                    <span className="font-label text-label-sm text-dark-primary block truncate">
                      {currentAdmin.roleLabel}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Close admin menu"
                  onClick={() => setMobileRailOpen(false)}
                  className="w-8 h-8 rounded bg-dark-surface-container border border-dark-outline-variant flex items-center justify-center shrink-0"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    close
                  </span>
                </button>
              </div>
              <nav aria-label="Mobile admin sections" className="flex flex-col gap-1">
                {navItems.map((item, idx) => {
                  const active =
                    section === item.id ||
                    (item.id === 'movies-add' && section === 'catalog-upload');
                  const prevGroup = idx > 0 ? navItems[idx - 1].group : undefined;
                  const showGroupHeading = item.group && item.group !== prevGroup;
                  return (
                    <React.Fragment key={`mob-${item.id}`}>
                      {showGroupHeading && (
                        <div className="px-gutter-sm pt-3 pb-1 font-label text-label-sm uppercase tracking-wider text-dark-on-surface-variant">
                          {item.group}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (item.id === 'movies-add') setEditingMovie(null);
                          onChangeSection(item.id);
                          setMobileRailOpen(false);
                        }}
                        className={`w-full text-left flex items-center gap-gutter-sm px-gutter-sm py-2 rounded transition-colors ${
                          active
                            ? 'bg-dark-primary-container text-dark-on-primary-container font-label text-label-md'
                            : 'text-dark-on-surface-variant hover:bg-dark-surface-container hover:text-dark-on-surface font-body text-body-md'
                        }`}
                      >
                        <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                          {item.icon}
                        </span>
                        <span className="truncate">{item.label}</span>
                      </button>
                    </React.Fragment>
                  );
                })}
              </nav>
            </div>
            <div className="flex flex-col gap-1.5 pt-gutter-md mt-gutter-md border-t border-dark-outline-variant">
              <button
                type="button"
                onClick={() => {
                  setMobileRailOpen(false);
                  onOpenUserPanel();
                }}
                className="w-full py-2 px-gutter-sm rounded bg-dark-surface-container border border-dark-outline-variant font-label text-label-sm text-left"
              >
                My Member Wallet
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileRailOpen(false);
                  onViewPublicSite();
                }}
                className="w-full py-2 px-gutter-sm rounded bg-dark-surface-container border border-dark-outline-variant font-label text-label-sm text-left"
              >
                View Public Site
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="w-full py-2 px-gutter-sm rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm text-left"
              >
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Desktop Independently Scrollable Sidebar Rail */}
      <aside
        aria-label="Desktop admin navigation"
        className="hidden lg:flex lg:h-full w-64 shrink-0 bg-dark-surface-container-low border-r border-dark-outline-variant flex-col overflow-hidden"
      >
        <div className="p-gutter-md pb-gutter-sm border-b border-dark-outline-variant/60 shrink-0">
          <div className="flex items-center gap-gutter-sm px-gutter-sm pt-1">
            <CinaStarEmblem size={36} />
            <div className="flex flex-col min-w-0">
              <span className="font-display text-title-lg truncate">CinaStar</span>
              <span className="font-label text-label-sm text-dark-primary truncate">
                {currentAdmin.roleLabel}
              </span>
            </div>
          </div>
        </div>

        <nav
          aria-label="Admin sections"
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar px-gutter-md py-gutter-sm flex flex-col gap-1"
        >
          {navItems.map((item, idx) => {
            const active =
              section === item.id ||
              (item.id === 'movies-add' && section === 'catalog-upload');
            const prevGroup = idx > 0 ? navItems[idx - 1].group : undefined;
            const showGroupHeading = item.group && item.group !== prevGroup;
            return (
              <React.Fragment key={item.id}>
                {showGroupHeading && (
                  <div className="px-gutter-sm pt-3 pb-1 font-label text-label-sm uppercase tracking-wider text-dark-on-surface-variant">
                    {item.group}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (item.id === 'movies-add') {
                      setEditingMovie(null);
                    }
                    onChangeSection(item.id);
                  }}
                  className={`w-full text-left flex items-center gap-gutter-sm px-gutter-sm py-2 rounded transition-colors shrink-0 ${
                    active
                      ? 'bg-dark-primary-container text-dark-on-primary-container font-label text-label-md'
                      : 'text-dark-on-surface-variant hover:bg-dark-surface-container hover:text-dark-on-surface font-body text-body-md'
                  }`}
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    {item.icon}
                  </span>
                  <span className="truncate">{item.label}</span>
                </button>
              </React.Fragment>
            );
          })}
        </nav>

        <div className="p-gutter-md pt-gutter-sm border-t border-dark-outline-variant shrink-0 flex flex-col gap-1.5">
          <button
            type="button"
            onClick={onOpenUserPanel}
            className="w-full py-2 px-gutter-sm rounded bg-dark-surface-container border border-dark-outline-variant font-label text-label-sm text-left"
          >
            My Member Wallet
          </button>
          <button
            type="button"
            onClick={onViewPublicSite}
            className="w-full py-2 px-gutter-sm rounded bg-dark-surface-container border border-dark-outline-variant font-label text-label-sm text-left"
          >
            View Public Site
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="w-full py-2 px-gutter-sm rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm text-left"
          >
            Sign Out
          </button>
        </div>
      </aside>

      {/* Independently Scrollable Main Content */}
      <main className="flex-1 min-w-0 lg:h-full lg:overflow-y-auto overscroll-contain custom-scrollbar">
        <div className="p-gutter-md sm:p-gutter-lg max-w-6xl w-full mx-auto flex flex-col gap-gutter-lg pb-gutter-xl">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm border-b border-dark-outline-variant pb-gutter-sm">
          <div>
            <span className="font-label text-label-sm text-dark-primary">
              {currentAdmin.email} · {currentAdmin.roleLabel}
            </span>
            <h1 className="font-headline text-headline-md text-dark-on-surface">
              {navItems.find((n) => n.id === section)?.label || 'Admin Console'}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <div className="hidden lg:inline-flex">
              <NotificationBell scope="admin" onNavigateAdminSection={onChangeSection} />
            </div>
            <button
              type="button"
              onClick={refreshOverview}
              className="px-3 py-1.5 rounded bg-dark-surface-container border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary whitespace-nowrap"
            >
              Refresh Data
            </button>
          </div>
        </div>

        {toast && (
          <div
            className={`rounded-md px-gutter-md py-gutter-sm font-body text-body-sm border ${
              toast.isError
                ? 'bg-dark-error-container text-dark-on-error-container border-dark-error/40'
                : 'bg-dark-primary-container/25 text-dark-on-surface border-dark-primary/40'
            }`}
          >
            {toast.message}
          </div>
        )}

        {loading && !overview ? (
          <div className="p-gutter-xl text-center text-dark-on-surface-variant">Loading admin console...</div>
        ) : null}

        {section === 'super-admin-center' && isSuperAdmin && (
          <AdminSuperAdminCenterView
            onNavigateSection={(sec) => onChangeSection(sec)}
            onToast={showToast}
          />
        )}

        {overview && section === 'overview' && (
          <AdminOverviewDashboard
            overview={overview}
            currentAdmin={currentAdmin}
            movies={movies}
            onRefresh={refreshOverview}
            onToast={showToast}
            onEditMovie={(id) => {
              const target = adminMoviesPool.find((m) => m.id === id) || null;
              setSelectedMovieId(id);
              setEditingMovie(target);
              onChangeSection('movies-add');
            }}
            onCreateMovie={handleCreateMovie}
            onNavigateSection={(sec) => onChangeSection(sec)}
          />
        )}

        {section === 'notification-center' && (
          <AdminNotificationCenterView
            onNavigateAdminSection={(sec) => onChangeSection(sec)}
            onToast={showToast}
          />
        )}

        {overview && section === 'users' && hasPerm('manage_users') && (
          <AdminUsersManager
            overview={overview}
            currentAdmin={currentAdmin}
            onRefresh={refreshOverview}
            onToast={showToast}
          />
        )}

        {overview && section === 'deposits' && hasPerm('manage_payments') && (
          <AdminDepositsAndGateways
            overview={overview}
            currentAdmin={currentAdmin}
            onRefresh={refreshOverview}
            onToast={showToast}
          />
        )}

        {overview && section === 'withdrawals' && hasPerm('manage_payments') && (
          <AdminWithdrawalsView
            overview={overview}
            currentAdmin={currentAdmin}
            onRefresh={refreshOverview}
            onToast={showToast}
          />
        )}

        {overview && section === 'currencies-payments' && (hasPerm('manage_currencies') || hasPerm('manage_payments')) && (
          <AdminCurrenciesPaymentsView
            overview={overview}
            onRefresh={refreshOverview}
            onToast={showToast}
          />
        )}

        {overview &&
          [
            'plans',
            'offers-all',
            'offers-create',
            'offers-scheduled',
            'offers-active',
            'offers-expired',
            'coupons',
            'subscriptions-manager',
            'payment-transactions',
            'subscription-history',
          ].includes(section) &&
          (hasPerm('manage_plans') || (section === 'payment-transactions' && hasPerm('manage_payments'))) && (
            <AdminPromotionsManager
              section={section}
              overview={overview}
              onChangeSection={onChangeSection}
              onRefreshOverview={refreshOverview}
              onToast={showToast}
            />
          )}

        {overview && section === 'downloads-access' && hasPerm('manage_downloads') && (
          <AdminDownloadsAndResolutionsView
            overview={overview}
            currentAdmin={currentAdmin}
            onRefresh={refreshOverview}
            onToast={showToast}
          />
        )}

        {overview && section === 'cms' && hasPerm('manage_website_settings') && (
          <AdminCmsAndAdsManager
            overview={overview}
            currentAdmin={currentAdmin}
            mode="cms"
            onRefresh={refreshOverview}
            onToast={showToast}
          />
        )}

        {overview && section === 'seo' && (hasPerm('manage_seo') || hasPerm('manage_ads')) && (
          <AdminCmsAndAdsManager
            overview={overview}
            currentAdmin={currentAdmin}
            mode="seo"
            onRefresh={refreshOverview}
            onToast={showToast}
          />
        )}

        {(section === 'announcements' ||
          section === 'popups' ||
          section === 'disclaimer' ||
          section === 'custom-css' ||
          section === 'analytics-integrations') && (
          <AdminGrowthAndCmsManager
            section={section}
            onSiteConfigChanged={onSiteConfigChanged}
            onToast={showToast}
          />
        )}

        {section === 'support-chat' && (hasPerm('manage_support_chat') || hasPerm('manage_chatbot')) && (
          <AdminSupportCenterView currentAdmin={currentAdmin} onToast={showToast} />
        )}

        {overview && section === 'tickets' && (
          <AdminTicketsManager
            overview={overview}
            currentAdmin={currentAdmin}
            onRefresh={refreshOverview}
            onToast={showToast}
          />
        )}

        {overview && section === 'security' && isFullAdmin && (
          <AdminSecurityLogsView overview={overview} />
        )}

        {section === 'trash' && (isFullAdmin || hasPerm('manage_trash') || hasPerm('delete_movies')) && (
          <AdminTrashView onRefreshAll={refreshOverview} onToast={showToast} />
        )}

        {section === 'maintenance-updates' && hasPerm('manage_maintenance') && (
          <AdminMaintenanceAndUpdatesView onRefreshAll={refreshOverview} onToast={showToast} />
        )}

        {section === 'storage' && (isFullAdmin || hasPerm('upload_movies') || hasPerm('manage_website_settings')) && (
          <AdminStorageDashboard currentAdmin={currentAdmin} onToast={showToast} />
        )}

        {section === 'gallery-manager' && (
          <AdminGalleryManager
            movies={adminMoviesPool}
            onEditMovieGallery={(id) => {
              setSelectedMovieId(id);
              onChangeSection('movies-images');
            }}
          />
        )}

        {/* MOVIE MANAGEMENT SUITE */}
        {section === 'movies-all' && (
          <AdminAllMoviesView
            globalDefaults={overview?.globalResolutionSettings}
            onAddNew={() => {
              setEditingMovie(null);
              onChangeSection('movies-add');
            }}
            onEditMovie={(m) => {
              setSelectedMovieId(m.id);
              setEditingMovie(m);
              onChangeSection('movies-add');
            }}
            onManageImages={(m) => {
              setSelectedMovieId(m.id);
              onChangeSection('movies-images');
            }}
            onPreviewMovie={(slug) => {
              if (onPreviewMovie) onPreviewMovie(slug);
              else onViewPublicSite();
            }}
            onCatalogSynced={(publicMovies) => {
              onMoviesChanged(publicMovies);
              refreshOverview();
            }}
            onToast={showToast}
          />
        )}

        {section === 'movies-featured' && (
          <AdminFeaturedMoviesView
            movies={adminMoviesPool}
            onMoviesChanged={(publicMovies) => {
              onMoviesChanged(publicMovies);
              refreshOverview();
            }}
            onPreviewMovie={(slug) => {
              if (onPreviewMovie) onPreviewMovie(slug);
              else onViewPublicSite();
            }}
            onToast={showToast}
          />
        )}

        {section === 'movies-csv' && hasPerm('upload_movies') && (
          <AdminCsvImportView
            onImported={async (allMovies) => {
              onMoviesChanged(allMovies);
              await refreshOverview();
            }}
            onEditMovie={(movieId) => {
              const target = adminMoviesPool.find((m) => m.id === movieId) || null;
              setSelectedMovieId(movieId);
              setEditingMovie(target);
              onChangeSection('movies-add');
            }}
            onToast={showToast}
          />
        )}

        {section === 'android-app' && hasPerm('manage_website_settings') && (
          <AdminAndroidAppView
            onRefreshAll={refreshOverview}
            onToast={showToast}
          />
        )}

        {(section === 'movies-add' || section === 'catalog-upload') && (
          <AdminMovieForm
            initialMovie={section === 'catalog-upload' ? activeSavedMovie || editingMovie : editingMovie}
            categories={overview?.categories || []}
            genres={overview?.genres || []}
            maxUploadMb={overview?.maxUploadMb || 10}
            globalDefaults={overview?.globalResolutionSettings}
            onPreviewMovie={onPreviewMovie}
            onSaved={async (publicMovies) => {
              onMoviesChanged(publicMovies);
              await refreshOverview();
              onChangeSection('movies-all');
            }}
            onCancel={() => onChangeSection('movies-all')}
            onToast={showToast}
          />
        )}

        {section === 'movies-categories' && (
          <AdminMovieCategoriesView
            onCatalogSynced={async () => {
              await refreshOverview();
              try {
                const cat = await api.getCatalog();
                onMoviesChanged(cat.movies);
              } catch {
                // ignore
              }
            }}
            onToast={showToast}
          />
        )}

        {section === 'movies-images' && (
          <AdminMovieImagesView
            movies={adminMoviesPool}
            selectedMovieId={selectedMovieId}
            maxUploadMb={overview?.maxUploadMb || 10}
            onSelectMovieId={(id) => setSelectedMovieId(id)}
            onMoviesChanged={(publicMovies) => {
              onMoviesChanged(publicMovies);
              refreshOverview();
            }}
            onToast={showToast}
          />
        )}

        {/* SERIES & EPISODES */}
        {section === 'series-episodes' && (
          <AdminSeriesManager
            series={series}
            initialSeriesId={initialSeriesId}
            globalDefaults={overview?.globalResolutionSettings}
            onSeriesChanged={onSeriesChanged}
            onRefresh={refreshOverview}
            onToast={showToast}
          />
        )}
        </div>
      </main>
    </div>
  );
};
