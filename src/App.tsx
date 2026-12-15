import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { api, setMemoryAuthToken } from './api/client';
import type { AuthModalMode } from './components/AuthModal';
import { CookieBanner } from './components/CookieBanner';
import { AnnouncementBarSlot, DynamicOverlays } from './components/DynamicOverlays';
import { NotFoundView } from './components/NotFoundView';
import { PublicHeader } from './components/PublicHeader';
import { PublicHomepage } from './components/PublicHomepage';
import { SeoHead } from './components/SeoHead';
import { LegalPageSlug, SiteFooter } from './components/SiteFooter';
import type { GateMode } from './components/UniversalLampLoginGate';
import type { PlayerSession } from './components/VideoPlayerModal';
import { INITIAL_MOVIES, INITIAL_SERIES } from './data/initialCatalog';
import { AdminSection, AppRoute, PublicNavTab, UserSection } from './types/catalog';
import {
  AuthUser,
  CatalogMovie,
  CatalogSeries,
  CategoryItem,
  CurrencyContextPayload,
  GenreItem,
  MaintenanceSettings,
  OverlayPageTarget,
  PublicSiteConfig,
  VideoResolution,
} from './types/platform';
import { trackCinaStarEvent } from './utils/analytics';
import { clearLampLitState } from './utils/lampState';

const AdminAccessGate = lazy(() =>
  import('./components/AdminAccessGate').then((m) => ({ default: m.AdminAccessGate })),
);
const AdminConsole = lazy(() =>
  import('./components/AdminConsole').then((m) => ({ default: m.AdminConsole })),
);
const AndroidAppDownloadPage = lazy(() =>
  import('./components/AndroidAppDownloadPage').then((m) => ({ default: m.AndroidAppDownloadPage })),
);
const AuthModal = lazy(() =>
  import('./components/AuthModal').then((m) => ({ default: m.AuthModal })),
);
const DownloadMoviePage = lazy(() =>
  import('./components/DownloadMoviePage').then((m) => ({ default: m.DownloadMoviePage })),
);
const LegalPages = lazy(() =>
  import('./components/LegalPages').then((m) => ({ default: m.LegalPages })),
);
const MovieDetailView = lazy(() =>
  import('./components/MovieDetailView').then((m) => ({ default: m.MovieDetailView })),
);
const SeriesDetailView = lazy(() =>
  import('./components/SeriesDetailView').then((m) => ({ default: m.SeriesDetailView })),
);
const SubscriptionModal = lazy(() =>
  import('./components/SubscriptionModal').then((m) => ({ default: m.SubscriptionModal })),
);
const SupportChatWidget = lazy(() =>
  import('./components/SupportChatWidget').then((m) => ({ default: m.SupportChatWidget })),
);
const UniversalLampLoginGate = lazy(() =>
  import('./components/UniversalLampLoginGate').then((m) => ({ default: m.UniversalLampLoginGate })),
);
const UserPanel = lazy(() =>
  import('./components/UserPanel').then((m) => ({ default: m.UserPanel })),
);
const VideoPlayerModal = lazy(() =>
  import('./components/VideoPlayerModal').then((m) => ({ default: m.VideoPlayerModal })),
);
const WatchMoviePage = lazy(() =>
  import('./components/WatchMoviePage').then((m) => ({ default: m.WatchMoviePage })),
);

const LazyRouteFallback = () => (
  <div className="min-h-[60vh] w-full flex items-center justify-center bg-dark-surface text-dark-on-surface-variant">
    <div className="h-8 w-8 rounded-full border-2 border-dark-primary/30 border-t-dark-primary animate-spin" />
  </div>
);

const LazyLampFallback = () => <div className="min-h-[100dvh] w-full bg-black" />;

const DEFAULT_SITE_CONFIG: PublicSiteConfig = {
  website: {
    siteName: 'CinaStar',
    tagline: 'Discover Movies, Web Series & Android Streaming',
    logoUrl: null,
    faviconUrl: '/favicon.svg',
    primaryColor: '#F5C518',
    secondaryColor: '#D4AF37',
    heroTitle: 'Midnight in Mumbai',
    heroSubtitle: '',
    contactEmail: 'support@cinastar.studio',
    contactPhone: '',
    contactAddress: 'CinaStar Studio',
    socialLinks: {},
    footerText: 'CinaStar Studio. All rights reserved.',
    aboutContent: '',
    privacyContent: '',
    termsContent: '',
    cookieContent: '',
    dmcaContent: '',
    maintenanceMode: false,
  },
  seo: {
    siteTitle: 'CinaStar — Movies, Web Series & Official Android App',
    metaDescription:
      'Stream 4K UHD cinema, web series, and curated action releases on the CinaStar platform and Android app.',
    canonicalBaseUrl: 'https://cinastar.studio',
    ogImageUrl: null,
    defaultQualityTier: '4K UHD · Dolby',
    webpQuality: 86,
    robotsAllowIndexing: true,
  },
  ads: [],
  plans: [],
};

const VALID_RESOLUTIONS = new Set<VideoResolution>(['240p', '360p', '480p', '720p', '1080p', '2160p']);

function parseRouteFromLocation(pathname: string, search = ''): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search);
  const typeParam = params.get('type') === 'series' ? 'series' : 'movie';
  const epParam = params.get('ep') || undefined;
  const resRaw = params.get('res') || '';
  const resParam = VALID_RESOLUTIONS.has(resRaw as VideoResolution) ? (resRaw as VideoResolution) : undefined;

  if (clean === '/') return { type: 'public-home' };
  if (clean === '/movies') return { type: 'public-movies' };
  if (clean === '/series') return { type: 'public-series-list' };
  if (clean === '/categories') return { type: 'public-categories' };
  if (clean === '/app') return { type: 'android-app' };
  if (clean === '/login') return { type: 'login' };
  if (clean === '/user') return { type: 'user', section: 'overview' };
  if (clean === '/admin') return { type: 'admin', section: 'overview' };
  if (['/about', '/contact', '/privacy', '/terms', '/cookies', '/dmca'].includes(clean)) {
    return { type: 'legal', page: clean.slice(1) as LegalPageSlug };
  }
  if (clean.startsWith('/watch/series/')) {
    const rest = clean.slice('/watch/series/'.length).split('/');
    const slug = decodeURIComponent(rest[0] || '');
    const ep = rest[1] ? decodeURIComponent(rest[1]) : epParam;
    if (slug) return { type: 'watch', movieId: slug, targetType: 'series', episodeCode: ep, resolution: resParam };
  }
  if (clean.startsWith('/watch/')) {
    const movieId = decodeURIComponent(clean.slice(7));
    if (movieId) return { type: 'watch', movieId, targetType: typeParam, episodeCode: epParam, resolution: resParam };
  }
  if (clean.startsWith('/download/series/')) {
    const rest = clean.slice('/download/series/'.length).split('/');
    const slug = decodeURIComponent(rest[0] || '');
    const ep = rest[1] ? decodeURIComponent(rest[1]) : epParam;
    if (slug) return { type: 'download', movieId: slug, targetType: 'series', episodeCode: ep };
  }
  if (clean.startsWith('/download/')) {
    const movieId = decodeURIComponent(clean.slice(10));
    if (movieId) return { type: 'download', movieId, targetType: typeParam, episodeCode: epParam };
  }
  if (clean.startsWith('/movie/')) {
    const movieId = decodeURIComponent(clean.slice(7));
    if (movieId) return { type: 'movie-detail', movieId };
  }
  if (clean.startsWith('/series/')) {
    const seriesId = decodeURIComponent(clean.slice(8));
    if (seriesId) return { type: 'series-detail', seriesId };
  }
  return { type: 'not-found' };
}

function pathForRoute(route: AppRoute): string {
  switch (route.type) {
    case 'public-home':
      return '/';
    case 'public-movies':
      return '/movies';
    case 'public-series-list':
      return '/series';
    case 'public-categories':
      return '/categories';
    case 'movie-detail':
      return `/movie/${encodeURIComponent(route.movieId)}`;
    case 'series-detail':
      return `/series/${encodeURIComponent(route.seriesId)}`;
    case 'watch': {
      const qs = new URLSearchParams();
      if (route.targetType === 'series') qs.set('type', 'series');
      if (route.episodeCode) qs.set('ep', route.episodeCode);
      if (route.resolution) qs.set('res', route.resolution);
      const q = qs.toString();
      return `/watch/${encodeURIComponent(route.movieId)}${q ? `?${q}` : ''}`;
    }
    case 'download': {
      const qs = new URLSearchParams();
      if (route.targetType === 'series') qs.set('type', 'series');
      if (route.episodeCode) qs.set('ep', route.episodeCode);
      const q = qs.toString();
      return `/download/${encodeURIComponent(route.movieId)}${q ? `?${q}` : ''}`;
    }
    case 'legal':
      return `/${route.page}`;
    case 'android-app':
      return '/app';
    case 'login':
      return '/login';
    case 'user':
      return '/user';
    case 'admin':
      return '/admin';
    default:
      return '/404';
  }
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() =>
    parseRouteFromLocation(window.location.pathname, window.location.search),
  );
  const [siteConfig, setSiteConfig] = useState<PublicSiteConfig>(DEFAULT_SITE_CONFIG);
  const [currencyContext, setCurrencyContext] = useState<CurrencyContextPayload | null>(null);
  const [maintenance, setMaintenance] = useState<MaintenanceSettings | null>(null);
  const [movies, setMovies] = useState<CatalogMovie[]>(INITIAL_MOVIES);
  const [series, setSeries] = useState<CatalogSeries[]>(INITIAL_SERIES);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [genres, setGenres] = useState<GenreItem[]>([]);
  const [previewMovie, setPreviewMovie] = useState<CatalogMovie | null>(null);
  const [syncVersion, setSyncVersion] = useState(0);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [ownerEmail, setOwnerEmail] = useState('ranagohan0@gmail.com');

  const [watchlistIds, setWatchlistIds] = useState<string[]>([]);
  const [followedSeriesIds, setFollowedSeriesIds] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [playerSession, setPlayerSession] = useState<PlayerSession | null>(null);
  const [streamBannerMsg, setStreamBannerMsg] = useState<string | null>(null);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>('login');
  const [plansModalOpen, setPlansModalOpen] = useState(false);
  const [selectedOfferForModal, setSelectedOfferForModal] = useState<string | null>(null);
  const [loginGateMode, setLoginGateMode] = useState<GateMode>('login');
  const [logoutNotice, setLogoutNotice] = useState<string | null>(null);
  const [lampResetToken, setLampResetToken] = useState(0);

  const [adminSelectedMovieId, setAdminSelectedMovieId] = useState<string | undefined>(undefined);
  const [adminSelectedSeriesId, setAdminSelectedSeriesId] = useState<string | undefined>(undefined);

  const navigate = useCallback((nextRoute: AppRoute) => {
    setRoute(nextRoute);
    const targetPath = pathForRoute(nextRoute);
    const currentFull = `${window.location.pathname}${window.location.search}`;
    if (currentFull !== targetPath && nextRoute.type !== 'not-found') {
      window.history.pushState({}, '', targetPath);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const navigateUrl = useCallback(
    (rawUrl: string) => {
      const trimmed = rawUrl.trim();
      if (!trimmed) return;
      if (/^https?:\/\//i.test(trimmed)) {
        window.open(trimmed, '_blank', 'noopener,noreferrer');
        return;
      }
      if (trimmed.startsWith('/')) {
        const [pathname, searchPart = ''] = trimmed.split('?');
        const parsed = parseRouteFromLocation(pathname, searchPart ? `?${searchPart}` : '');
        navigate(parsed);
      }
    },
    [navigate],
  );

  const openUniversalLogin = useCallback(
    (mode: GateMode = 'login') => {
      setLogoutNotice(null);
      setLoginGateMode(mode);
      navigate({ type: 'login' });
    },
    [navigate],
  );

  useEffect(() => {
    const onPopState = () => {
      const next = parseRouteFromLocation(window.location.pathname, window.location.search);
      if ((next.type === 'admin' || next.type === 'user') && !currentUser) {
        clearLampLitState();
        setLampResetToken((prev) => prev + 1);
      }
      setRoute(next);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [currentUser]);

  const loadPublicSiteConfig = useCallback(async () => {
    try {
      const cfg = await api.getPublicSite();
      setSiteConfig(cfg);
      if (cfg.currencyContext) setCurrencyContext(cfg.currencyContext);
      if (cfg.maintenance) setMaintenance(cfg.maintenance);
    } catch {
      // Keep fallback config if unreachable
    }
  }, []);

  const loadCatalog = useCallback(async () => {
    try {
      const cat = await api.getCatalog();
      setMovies(cat.movies);
      setSeries(cat.series);
      setCategories(cat.categories || []);
      setGenres(cat.genres || []);
    } catch {
      // Keep initial catalog fallback
    }
  }, []);

  const syncUserSession = useCallback(async (user: AuthUser | null) => {
    setCurrentUser(user);
    if (!user) {
      setWatchlistIds([]);
      setFollowedSeriesIds([]);
      return;
    }
    if (user.mustChangePassword) {
      setAuthModalMode('force-password');
      setAuthModalOpen(true);
    }
    try {
      const dash = await api.getUserDashboard();
      setWatchlistIds(dash.watchlistMovieIds);
      setFollowedSeriesIds(dash.followedSeriesIds);
    } catch {
      // ignore non-critical sync error
    }
  }, []);

  useEffect(() => {
    (async () => {
      await Promise.all([loadPublicSiteConfig(), loadCatalog()]);
      try {
        const [boot, me] = await Promise.all([api.getBootstrapStatus(), api.me()]);
        setNeedsAdminSetup(boot.needsSetup);
        setOwnerEmail(boot.adminEmail);
        await syncUserSession(me.user);
      } catch {
        // ignore bootstrap error
      }
    })();
  }, [loadCatalog, loadPublicSiteConfig, syncUserSession]);

  // Real-time Server-Sent Events synchronization (Admin actions -> User Website & Player)
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const es = new EventSource('/api/events');
    const handleSync = (evt: MessageEvent) => {
      let topic = 'all';
      try {
        const parsed = JSON.parse(evt.data || '{}') as { topic?: string };
        if (parsed.topic) topic = parsed.topic;
      } catch {
        topic = 'all';
      }
      if (topic === 'catalog' || topic === 'categories' || topic === 'access' || topic === 'all') {
        void loadCatalog();
        setSyncVersion((v) => v + 1);
      }
      if (topic === 'site' || topic === 'plans' || topic === 'offers' || topic === 'all') {
        void loadPublicSiteConfig();
      }
      if (topic === 'users' || topic === 'access' || topic === 'all') {
        api
          .me()
          .then((res) => syncUserSession(res.user))
          .catch(() => {
            syncUserSession(null);
          });
      }
      if (topic === 'notifications' || topic === 'users' || topic === 'access' || topic === 'all') {
        window.dispatchEvent(new CustomEvent('cinastar:notifications-sync'));
      }
    };
    es.addEventListener('sync', handleSync as EventListener);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void Promise.all([loadCatalog(), loadPublicSiteConfig()]);
        setSyncVersion((v) => v + 1);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      es.removeEventListener('sync', handleSync as EventListener);
      es.close();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [loadCatalog, loadPublicSiteConfig, syncUserSession]);

  // Fetch draft/scheduled movie preview when staff visits /movie/:slug
  useEffect(() => {
    if (route.type !== 'movie-detail') {
      setPreviewMovie(null);
      return;
    }
    let cancelled = false;
    api
      .getMovieBySlug(route.movieId)
      .then((res) => {
        if (!cancelled) setPreviewMovie(res.movie);
      })
      .catch(() => {
        if (!cancelled) setPreviewMovie(null);
      });
    return () => {
      cancelled = true;
    };
  }, [route, syncVersion, currentUser?.id]);

  const handleAuthenticated = async (user: AuthUser) => {
    setLogoutNotice(null);
    setAuthModalOpen(false);
    setNeedsAdminSetup(false);
    await syncUserSession(user);
    await loadCatalog();
    const userIsStaff = ['super_admin', 'admin', 'moderator', 'support_agent'].includes(user.role);
    if (route.type === 'login') {
      const targetRoute: AppRoute = userIsStaff
        ? { type: 'admin', section: 'overview' }
        : { type: 'user', section: 'overview' };
      window.history.replaceState({}, '', pathForRoute(targetRoute));
      setRoute(targetRoute);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (userIsStaff && route.type === 'admin') {
      return;
    }
  };

  const handleLogout = async () => {
    clearLampLitState();
    setLampResetToken((prev) => prev + 1);
    setLogoutNotice('Your session has been securely signed out.');
    const logoutPromise = api.logout().catch(() => undefined);
    setMemoryAuthToken(null);
    setCurrentUser(null);
    setWatchlistIds([]);
    setFollowedSeriesIds([]);
    setPlayerSession(null);
    setPlansModalOpen(false);
    setAuthModalOpen(false);
    setLoginGateMode('login');
    window.history.replaceState({}, '', '/login');
    setRoute({ type: 'login' });
    window.scrollTo({ top: 0, behavior: 'auto' });
    await logoutPromise;
  };

  const handleStartPlayback = async (
    session: PlayerSession,
    target?: { type: 'movie' | 'series'; id: string; episodeCode?: string },
  ) => {
    setStreamBannerMsg(null);
    if (target && !session.isTrailerMode) {
      try {
        const res = await api.authorizeStream({
          targetType: target.type,
          targetId: target.id,
          displayTitle: session.title,
          subtitle: session.subtitle,
          quality: session.quality,
          resolution: session.initialResolution || undefined,
          posterUrl: session.posterUrl,
          episodeCode: target.episodeCode,
        });

        let seasonEpisodes = session.episodes;
        let autoplayNext = session.autoplayNext;
        if (target.type === 'series' && (!seasonEpisodes || seasonEpisodes.length === 0)) {
          const matchedSeries = series.find((s) => s.id === target.id || s.slug === target.id);
          if (matchedSeries) {
            autoplayNext = matchedSeries.autoplayNext !== false;
            const containingSeason =
              matchedSeries.seasons.find((sn) =>
                sn.episodes.some((ep) => ep.code === target.episodeCode),
              ) || matchedSeries.seasons[0];
            if (containingSeason) {
              seasonEpisodes = containingSeason.episodes.map((ep) => ({
                code: ep.code,
                title: ep.title,
                duration: ep.duration,
                thumbnailUrl: ep.thumbnail?.url || matchedSeries.backdrop?.url,
              }));
            }
          }
        }

        setPlayerSession({
          ...session,
          targetType: target.type,
          targetId: target.id,
          episodeCode: target.episodeCode,
          streamUrl: res.streamUrl || res.videoSourceUrl,
          initialResolution: session.initialResolution || res.resolution || null,
          trailerUrl: session.trailerUrl || res.access?.trailerUrl || null,
          episodes: seasonEpisodes,
          autoplayNext,
        });
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Subscription required for playback.';
        setStreamBannerMsg(msg);
        if (!currentUser) {
          setAuthModalMode('login');
          setAuthModalOpen(true);
        } else {
          setPlansModalOpen(true);
        }
        return;
      }
    }
    setPlayerSession(session);
  };

  const handleSwitchEpisode = async (episodeCode: string) => {
    if (!playerSession?.targetId) return;
    const matchedSeries = series.find(
      (s) => s.id === playerSession.targetId || s.slug === playerSession.targetId,
    );
    if (!matchedSeries) return;
    for (const sn of matchedSeries.seasons) {
      const ep = sn.episodes.find((e) => e.code === episodeCode);
      if (ep) {
        await handleStartPlayback(
          {
            title: `${matchedSeries.title} · ${ep.code}`,
            subtitle: ep.title,
            posterUrl: ep.thumbnail?.url || matchedSeries.backdrop?.url,
            quality: matchedSeries.qualityTier,
            durationMinutes: parseInt(ep.duration, 10) || 50,
            episodes: sn.episodes.map((item) => ({
              code: item.code,
              title: item.title,
              duration: item.duration,
              thumbnailUrl: item.thumbnail?.url || matchedSeries.backdrop?.url,
            })),
            autoplayNext: matchedSeries.autoplayNext !== false,
          },
          { type: 'series', id: matchedSeries.id, episodeCode: ep.code },
        );
        return;
      }
    }
  };

  const handleToggleWatchlist = async (movieId: string) => {
    if (!currentUser) {
      setAuthModalMode('login');
      setAuthModalOpen(true);
      return;
    }
    try {
      const res = await api.toggleWatchlist('movie', movieId);
      setWatchlistIds(res.watchlistMovieIds);
      setFollowedSeriesIds(res.followedSeriesIds);
    } catch {
      // ignore
    }
  };

  const handleToggleFollowSeries = async (seriesId: string) => {
    if (!currentUser) {
      setAuthModalMode('login');
      setAuthModalOpen(true);
      return;
    }
    try {
      const res = await api.toggleWatchlist('series', seriesId);
      setWatchlistIds(res.watchlistMovieIds);
      setFollowedSeriesIds(res.followedSeriesIds);
    } catch {
      // ignore
    }
  };

  const isStaff = Boolean(
    currentUser && ['super_admin', 'admin', 'moderator', 'support_agent'].includes(currentUser.role),
  );
  const nowMs = Date.now();
  const publicMovies = movies.filter((m) => {
    if (m.deletedAt) return false;
    const st = m.status || 'published';
    if (st === 'published') return m.isPublished !== false;
    if (st === 'scheduled' && m.scheduledAt) {
      const ts = Date.parse(m.scheduledAt);
      return Number.isFinite(ts) && ts <= nowMs;
    }
    return false;
  });
  const isPremiumViewer = Boolean(
    currentUser &&
      (['super_admin', 'admin', 'moderator', 'premium_user'].includes(currentUser.role) ||
        currentUser.activeSubscription),
  );

  // Maintenance mode gate for non-staff public traffic (or when staff bypass is off)
  const maintenanceActive = Boolean(maintenance?.enabled ?? siteConfig.website.maintenanceMode);
  const canBypassMaintenance = Boolean(
    isStaff && (currentUser?.role === 'super_admin' || (maintenance ? maintenance.allowStaffBypass : true)),
  );
  if (maintenanceActive && !canBypassMaintenance && route.type !== 'admin') {
    return (
      <div className="min-h-screen flex flex-col bg-dark-surface text-dark-on-surface">
        <SeoHead
          title={`${siteConfig.website.siteName} — ${maintenance?.title || 'Scheduled Maintenance'}`}
          description={siteConfig.seo.metaDescription}
          canonicalPath="/"
          seo={siteConfig.seo}
          website={siteConfig.website}
        />
        <NotFoundView
          mode="maintenance"
          siteName={siteConfig.website.siteName}
          maintenance={maintenance}
          onOpenAdminSignIn={() => {
            setAuthModalMode(needsAdminSetup ? 'admin-claim' : 'login');
            setAuthModalOpen(true);
          }}
        />
        {authModalOpen && (
          <Suspense fallback={null}>
            <AuthModal
              open={authModalOpen}
              initialMode={authModalMode}
              needsAdminSetup={needsAdminSetup}
              ownerEmail={ownerEmail}
              currentUser={currentUser}
              onClose={() => setAuthModalOpen(false)}
              onAuthenticated={handleAuthenticated}
            />
          </Suspense>
        )}
      </div>
    );
  }

  // Universal Cinematic Lamp Login Gate
  if (route.type === 'login') {
    return (
      <>
        <SeoHead
          title={`Sign In — ${siteConfig.website.siteName}`}
          description={siteConfig.seo.metaDescription}
          canonicalPath="/login"
          seo={siteConfig.seo}
          website={siteConfig.website}
          noIndex={true}
        />
        <Suspense fallback={<LazyLampFallback />}>
          <UniversalLampLoginGate
            currentUser={currentUser}
            needsAdminSetup={needsAdminSetup}
            ownerEmail={ownerEmail}
            requireStaff={false}
            logoutNotice={logoutNotice}
            resetToken={lampResetToken}
            initialMode={loginGateMode}
            onAuthenticated={handleAuthenticated}
            onOpenUserPanel={() => navigate({ type: 'user', section: 'overview' })}
            onOpenAdminPanel={() => navigate({ type: 'admin', section: 'overview' })}
            onSwitchAccount={handleLogout}
            onBackToStorefront={() => navigate({ type: 'public-home' })}
          />
        </Suspense>
        {authModalOpen && (
          <Suspense fallback={null}>
            <AuthModal
              open={authModalOpen}
              initialMode={authModalMode}
              needsAdminSetup={needsAdminSetup}
              ownerEmail={ownerEmail}
              currentUser={currentUser}
              onClose={() => setAuthModalOpen(false)}
              onAuthenticated={handleAuthenticated}
            />
          </Suspense>
        )}
      </>
    );
  }

  // Protected User Panel
  if (route.type === 'user') {
    if (!currentUser) {
      return (
        <>
          <SeoHead
            title={`Member Sign In — ${siteConfig.website.siteName}`}
            description={siteConfig.seo.metaDescription}
            canonicalPath="/login"
            seo={siteConfig.seo}
            website={siteConfig.website}
            noIndex={true}
          />
          <Suspense fallback={<LazyLampFallback />}>
            <UniversalLampLoginGate
              currentUser={null}
              needsAdminSetup={needsAdminSetup}
              ownerEmail={ownerEmail}
              requireStaff={false}
              logoutNotice={logoutNotice}
              resetToken={lampResetToken}
              initialMode="login"
              onAuthenticated={handleAuthenticated}
              onOpenUserPanel={() => navigate({ type: 'user', section: 'overview' })}
              onOpenAdminPanel={() => navigate({ type: 'admin', section: 'overview' })}
              onBackToStorefront={() => navigate({ type: 'public-home' })}
            />
          </Suspense>
        </>
      );
    }

    return (
      <>
        <SeoHead
          title={`User Panel — ${siteConfig.website.siteName}`}
          description={siteConfig.seo.metaDescription}
          canonicalPath="/user"
          seo={siteConfig.seo}
          website={siteConfig.website}
          customCss={siteConfig.customCss}
          analytics={siteConfig.analytics}
          noIndex={true}
        />
        <Suspense fallback={<LazyRouteFallback />}>
          <UserPanel
            section={route.section}
            currentUser={currentUser}
            movies={publicMovies}
            series={series}
            plans={siteConfig.plans}
            currencyContext={currencyContext}
            onCurrencyContextRefresh={loadPublicSiteConfig}
            onChangeSection={(nextSection: UserSection) => setRoute({ type: 'user', section: nextSection })}
            onUserUpdated={setCurrentUser}
            onSyncWatchlists={(w, f) => {
              setWatchlistIds(w);
              setFollowedSeriesIds(f);
            }}
            onSelectMovie={(movieId) => navigate({ type: 'movie-detail', movieId })}
            onSelectSeries={(seriesId) => navigate({ type: 'series-detail', seriesId })}
            onPlaySession={handleStartPlayback}
            onBackToStorefront={() => navigate({ type: 'public-home' })}
            onOpenAdmin={() => navigate({ type: 'admin', section: 'overview' })}
            onLogout={handleLogout}
          />
        </Suspense>
        <Suspense fallback={null}>
          <SupportChatWidget
            currentUser={currentUser}
            siteConfig={siteConfig}
            onOpenWallet={() => navigate({ type: 'user', section: 'wallet' })}
            onOpenPlans={() => setPlansModalOpen(true)}
          />
        </Suspense>
        {playerSession && (
          <Suspense fallback={null}>
            <VideoPlayerModal
              session={playerSession}
              defaultSubtitles={currentUser.subtitlesDefault}
              isAuthenticated={Boolean(currentUser)}
              syncVersion={syncVersion}
              onUpgradeRequired={() => {
                navigate({ type: 'user', section: 'subscriptions' });
              }}
              onSwitchEpisode={handleSwitchEpisode}
              onClose={() => setPlayerSession(null)}
            />
          </Suspense>
        )}
      </>
    );
  }

  // Protected Admin Console (Server-Enforced RBAC)
  if (route.type === 'admin') {
    if (!isStaff || !currentUser) {
      return (
        <>
          <SeoHead
            title={`Access Restricted — ${siteConfig.website.siteName}`}
            description={siteConfig.seo.metaDescription}
            canonicalPath="/admin"
            seo={siteConfig.seo}
            website={siteConfig.website}
            isAdminRoute={true}
            customCss={siteConfig.customCss}
            analytics={siteConfig.analytics}
            noIndex={true}
          />
          <Suspense fallback={<LazyLampFallback />}>
            <AdminAccessGate
              currentUser={currentUser}
              needsAdminSetup={needsAdminSetup}
              ownerEmail={ownerEmail}
              onOpenSignIn={(mode) => {
                setAuthModalMode(mode);
                setAuthModalOpen(true);
              }}
              onAuthenticated={handleAuthenticated}
              onOpenUserPanel={() => navigate({ type: 'user', section: 'overview' })}
              onSwitchAccount={handleLogout}
              onBackToStorefront={() => navigate({ type: 'public-home' })}
            />
          </Suspense>
          {authModalOpen && (
            <Suspense fallback={null}>
              <AuthModal
                open={authModalOpen}
                initialMode={authModalMode}
                needsAdminSetup={needsAdminSetup}
                ownerEmail={ownerEmail}
                currentUser={currentUser}
                onClose={() => setAuthModalOpen(false)}
                onAuthenticated={handleAuthenticated}
              />
            </Suspense>
          )}
        </>
      );
    }

    return (
      <>
        <SeoHead
          title={`Admin Dashboard — ${siteConfig.website.siteName}`}
          description={siteConfig.seo.metaDescription}
          canonicalPath="/admin"
          seo={siteConfig.seo}
          website={siteConfig.website}
          isAdminRoute={true}
          customCss={siteConfig.customCss}
          analytics={siteConfig.analytics}
          noIndex={true}
        />
        <Suspense fallback={<LazyRouteFallback />}>
          <AdminConsole
            section={route.section}
            currentAdmin={currentUser}
            movies={movies}
            series={series}
            initialMovieId={adminSelectedMovieId}
            initialSeriesId={adminSelectedSeriesId}
            onChangeSection={(nextSection: AdminSection) => setRoute({ type: 'admin', section: nextSection })}
            onMoviesChanged={setMovies}
            onSeriesChanged={setSeries}
            onSiteConfigChanged={loadPublicSiteConfig}
            onViewPublicSite={() => navigate({ type: 'public-home' })}
            onPreviewMovie={(slug) => navigate({ type: 'movie-detail', movieId: slug })}
            onOpenUserPanel={() => navigate({ type: 'user', section: 'overview' })}
            onLogout={handleLogout}
          />
        </Suspense>
      </>
    );
  }

  const activeNavTab: PublicNavTab =
    route.type === 'public-movies' ||
    route.type === 'movie-detail' ||
    ((route.type === 'watch' || route.type === 'download') && route.targetType !== 'series')
      ? 'movies'
      : route.type === 'public-series-list' ||
          route.type === 'series-detail' ||
          ((route.type === 'watch' || route.type === 'download') && route.targetType === 'series')
        ? 'series'
        : route.type === 'public-categories'
          ? 'categories'
          : 'home';

  const publicMatchedMovie =
    route.type === 'movie-detail'
      ? publicMovies.find((m) => m.id === route.movieId || m.slug === route.movieId)
      : null;
  const activeMovie =
    route.type === 'movie-detail'
      ? publicMatchedMovie ||
        (previewMovie && (previewMovie.id === route.movieId || previewMovie.slug === route.movieId)
          ? previewMovie
          : null)
      : null;
  const isMoviePreviewMode = Boolean(activeMovie && !publicMatchedMovie && isStaff);
  const activeSeries =
    route.type === 'series-detail' ? series.find((s) => s.id === route.seriesId || s.slug === route.seriesId) : null;

  const watchOrDownloadMovie =
    route.type === 'watch' || route.type === 'download'
      ? publicMovies.find((m) => m.id === route.movieId || m.slug === route.movieId) || null
      : null;
  const watchOrDownloadSeries =
    route.type === 'watch' || route.type === 'download'
      ? series.find((s) => s.id === route.movieId || s.slug === route.movieId) || null
      : null;

  const isMissingDetail =
    (route.type === 'movie-detail' && !activeMovie) ||
    (route.type === 'series-detail' && !activeSeries) ||
    route.type === 'not-found';

  const isWatchOrDownload = route.type === 'watch' || route.type === 'download';

  const canonicalSeoPath = isWatchOrDownload
    ? route.targetType === 'series'
      ? `/series/${encodeURIComponent(watchOrDownloadSeries?.slug || route.movieId)}`
      : `/movie/${encodeURIComponent(watchOrDownloadMovie?.slug || route.movieId)}`
    : pathForRoute(route);

  const seoTitle =
    route.type === 'android-app'
      ? siteConfig.seo.appTitle?.trim() || `Download ${siteConfig.website.siteName} Android App — APK & QR`
      : route.type === 'public-movies'
        ? siteConfig.seo.moviesTitle?.trim() || `Movies Catalog — ${siteConfig.website.siteName}`
        : route.type === 'public-series-list'
          ? siteConfig.seo.seriesTitle?.trim() || `Web Series — ${siteConfig.website.siteName}`
          : route.type === 'public-categories'
            ? siteConfig.seo.categoriesTitle?.trim() || `Browse Categories — ${siteConfig.website.siteName}`
            : route.type === 'watch'
              ? `Watch ${watchOrDownloadSeries?.title || watchOrDownloadMovie?.title || route.movieId} — ${siteConfig.website.siteName}`
              : route.type === 'download'
                ? `Download ${watchOrDownloadSeries?.title || watchOrDownloadMovie?.title || route.movieId} — ${siteConfig.website.siteName}`
                : route.type === 'movie-detail' && activeMovie
                  ? activeMovie.seoTitle?.trim() ||
                    `${activeMovie.title}${activeMovie.year ? ` (${activeMovie.year})` : ''} — ${siteConfig.website.siteName}`
                  : route.type === 'series-detail' && activeSeries
                    ? `${activeSeries.title} — Web Series | ${siteConfig.website.siteName}`
                    : isMissingDetail
                      ? `404 Not Found — ${siteConfig.website.siteName}`
                      : siteConfig.seo.siteTitle;

  const seoDescription =
    route.type === 'android-app'
      ? siteConfig.seo.appDescription?.trim() ||
        `Download the official ${siteConfig.website.siteName} Android application (.apk) or scan the live QR code to stream on mobile.`
      : route.type === 'public-movies'
        ? siteConfig.seo.moviesDescription?.trim() || siteConfig.seo.metaDescription
        : route.type === 'public-series-list'
          ? siteConfig.seo.seriesDescription?.trim() || siteConfig.seo.metaDescription
          : route.type === 'public-categories'
            ? siteConfig.seo.categoriesDescription?.trim() || siteConfig.seo.metaDescription
            : route.type === 'movie-detail' && activeMovie
              ? activeMovie.seoDescription?.trim() || activeMovie.synopsis
              : route.type === 'series-detail' && activeSeries
                ? activeSeries.synopsis
                : siteConfig.seo.metaDescription;

  const seoKeywords =
    route.type === 'movie-detail' && activeMovie?.seoKeywords
      ? activeMovie.seoKeywords
      : siteConfig.seo.keywords;

  const seoBreadcrumbs =
    route.type === 'movie-detail' && activeMovie
      ? [
          { name: 'Home', url: '/' },
          { name: 'Movies', url: '/movies' },
          { name: activeMovie.title, url: `/movie/${encodeURIComponent(activeMovie.slug || activeMovie.id)}` },
        ]
      : route.type === 'series-detail' && activeSeries
        ? [
            { name: 'Home', url: '/' },
            { name: 'Web Series', url: '/series' },
            { name: activeSeries.title, url: `/series/${encodeURIComponent(activeSeries.slug || activeSeries.id)}` },
          ]
        : route.type === 'android-app'
          ? [
              { name: 'Home', url: '/' },
              { name: 'Android App', url: '/app' },
            ]
          : undefined;

  const storefrontPageKey: Exclude<OverlayPageTarget, 'all'> =
    route.type === 'public-movies' || route.type === 'movie-detail'
      ? 'movies'
      : route.type === 'public-series-list' || route.type === 'series-detail'
        ? 'series'
        : route.type === 'public-categories'
          ? 'categories'
          : route.type === 'android-app'
            ? 'app'
            : 'home';

  return (
    <div className="min-h-screen flex flex-col bg-dark-surface text-dark-on-surface">
      <SeoHead
        title={seoTitle}
        description={seoDescription}
        canonicalPath={canonicalSeoPath}
        ogImage={
          activeMovie?.backdrop?.url ||
          activeSeries?.backdrop?.url ||
          watchOrDownloadMovie?.backdrop?.url ||
          watchOrDownloadSeries?.backdrop?.url ||
          siteConfig.seo.ogImageUrl
        }
        seo={siteConfig.seo}
        website={siteConfig.website}
        schemaType={
          route.type === 'android-app'
            ? 'MobileApplication'
            : route.type === 'movie-detail'
              ? 'Movie'
              : route.type === 'series-detail'
                ? 'TVSeries'
                : 'WebSite'
        }
        keywords={seoKeywords}
        breadcrumbs={seoBreadcrumbs}
        customCss={siteConfig.customCss}
        analytics={siteConfig.analytics}
        isAdminRoute={false}
        noIndex={isWatchOrDownload}
      />

      {!isWatchOrDownload && (
        <>
          <AnnouncementBarSlot
            position="top_above_header"
            siteConfig={siteConfig}
            currentUser={currentUser}
            pageKey={storefrontPageKey}
            onNavigateUrl={navigateUrl}
          />
          <AnnouncementBarSlot
            position="top_sticky"
            siteConfig={siteConfig}
            currentUser={currentUser}
            pageKey={storefrontPageKey}
            onNavigateUrl={navigateUrl}
          />
        </>
      )}

      <PublicHeader
        activeTab={activeNavTab}
        currentUser={currentUser}
        website={siteConfig.website}
        needsAdminSetup={needsAdminSetup}
        searchQuery={searchQuery}
        onSearchChange={(q) => {
          setSearchQuery(q);
          if (q.trim().length >= 3) {
            trackCinaStarEvent('search', { search_term: q.trim().slice(0, 60) });
          }
          if (
            q.trim() &&
            (route.type === 'movie-detail' ||
              route.type === 'series-detail' ||
              route.type === 'watch' ||
              route.type === 'download' ||
              route.type === 'android-app' ||
              route.type === 'legal')
          ) {
            navigate({ type: 'public-home' });
          }
        }}
        onNavigateTab={(tab) => {
          setSearchQuery('');
          if (tab === 'home') navigate({ type: 'public-home' });
          else if (tab === 'movies') navigate({ type: 'public-movies' });
          else if (tab === 'series') navigate({ type: 'public-series-list' });
          else navigate({ type: 'public-categories' });
        }}
        onOpenAuth={(mode = 'login') => openUniversalLogin(mode)}
        onOpenUserPanel={() => navigate({ type: 'user', section: 'overview' })}
        onOpenUserNotifications={() => navigate({ type: 'user', section: 'notifications' })}
        onNavigateUrl={navigateUrl}
        onOpenAdmin={() => {
          if (route.type === 'movie-detail' && activeMovie) {
            setAdminSelectedMovieId(activeMovie.id);
            navigate({ type: 'admin', section: 'catalog-upload' });
          } else if (route.type === 'series-detail' && activeSeries) {
            setAdminSelectedSeriesId(activeSeries.id);
            navigate({ type: 'admin', section: 'series-episodes' });
          } else {
            navigate({ type: 'admin', section: 'overview' });
          }
        }}
        onOpenAndroidApp={() => navigate({ type: 'android-app' })}
        onOpenPlans={() => {
          setSelectedOfferForModal(null);
          setPlansModalOpen(true);
        }}
        onLogout={handleLogout}
      />

      {!isWatchOrDownload && (
        <AnnouncementBarSlot
          position="below_header"
          siteConfig={siteConfig}
          currentUser={currentUser}
          pageKey={storefrontPageKey}
          onNavigateUrl={navigateUrl}
        />
      )}

      {streamBannerMsg && (
        <div className="max-w-7xl w-full mx-auto px-gutter-md sm:px-gutter-lg pt-gutter-sm">
          <div className="rounded bg-accent-gold/15 border border-accent-gold/40 text-dark-on-surface px-gutter-md py-2 flex items-center justify-between gap-2 text-body-sm">
            <span>{streamBannerMsg}</span>
            <button
              type="button"
              onClick={() => setStreamBannerMsg(null)}
              className="font-label text-label-sm text-accent-gold"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {isMissingDetail ? (
        <NotFoundView
          mode="404"
          siteName={siteConfig.website.siteName}
          onGoHome={() => navigate({ type: 'public-home' })}
        />
      ) : route.type === 'watch' ? (
        <Suspense fallback={<LazyRouteFallback />}>
          <WatchMoviePage
            slug={route.movieId}
            targetType={route.targetType || 'movie'}
            episodeCode={route.episodeCode}
            initialResolution={route.resolution || null}
            movies={isStaff ? movies : publicMovies}
            series={series}
            authUser={currentUser}
            syncVersion={syncVersion}
            onRequireAuth={() => {
              setAuthModalMode('login');
              setAuthModalOpen(true);
            }}
            onOpenPlans={() => setPlansModalOpen(true)}
            onNavigate={navigate}
            onSwitchEpisode={(epCode) =>
              navigate({
                type: 'watch',
                movieId: route.movieId,
                targetType: 'series',
                episodeCode: epCode,
              })
            }
          />
        </Suspense>
      ) : route.type === 'download' ? (
        <Suspense fallback={<LazyRouteFallback />}>
          <DownloadMoviePage
            slug={route.movieId}
            targetType={route.targetType || 'movie'}
            episodeCode={route.episodeCode}
            movies={isStaff ? movies : publicMovies}
            series={series}
            authUser={currentUser}
            syncVersion={syncVersion}
            onRequireAuth={() => {
              setAuthModalMode('login');
              setAuthModalOpen(true);
            }}
            onOpenPlans={() => setPlansModalOpen(true)}
            onNavigate={navigate}
          />
        </Suspense>
      ) : route.type === 'android-app' ? (
        <Suspense fallback={<LazyRouteFallback />}>
          <AndroidAppDownloadPage
            website={siteConfig.website}
            onBrowseMovies={() => navigate({ type: 'public-movies' })}
            onBackHome={() => navigate({ type: 'public-home' })}
            onOpenPlans={(offer) => {
              setSelectedOfferForModal(offer?.id || null);
              setPlansModalOpen(true);
            }}
          />
        </Suspense>
      ) : route.type === 'legal' ? (
        <Suspense fallback={<LazyRouteFallback />}>
          <LegalPages
            page={route.page}
            website={siteConfig.website}
            currentUser={currentUser}
            onChangePage={(page) => navigate({ type: 'legal', page })}
            onBackHome={() => navigate({ type: 'public-home' })}
          />
        </Suspense>
      ) : route.type === 'movie-detail' && activeMovie ? (
        <Suspense fallback={<LazyRouteFallback />}>
          <MovieDetailView
            movie={activeMovie}
            allMovies={publicMovies}
            allSeries={series}
            watchlistIds={watchlistIds}
            followedSeriesIds={followedSeriesIds}
            detailAdSlot={siteConfig.ads.find((a) => a.slotKey === 'detail_sidebar')}
            isPremiumViewer={isPremiumViewer}
            isAuthenticated={Boolean(currentUser)}
            syncVersion={syncVersion}
            isPreviewMode={isMoviePreviewMode}
            onRequireAuth={() => {
              setAuthModalMode('login');
              setAuthModalOpen(true);
            }}
            onOpenPlans={() => setPlansModalOpen(true)}
            onToggleWatchlist={handleToggleWatchlist}
            onSelectMovie={(movieId) => navigate({ type: 'movie-detail', movieId })}
            onSelectSeries={(seriesId) => navigate({ type: 'series-detail', seriesId })}
            onPlaySession={handleStartPlayback}
          />
        </Suspense>
      ) : route.type === 'series-detail' && activeSeries ? (
        <Suspense fallback={<LazyRouteFallback />}>
          <SeriesDetailView
            series={activeSeries}
            allSeries={series}
            followedSeriesIds={followedSeriesIds}
            episodesAdSlot={siteConfig.ads.find((a) => a.slotKey === 'series_below_episodes')}
            isPremiumViewer={isPremiumViewer}
            isAuthenticated={Boolean(currentUser)}
            syncVersion={syncVersion}
            onRequireAuth={() => {
              setAuthModalMode('login');
              setAuthModalOpen(true);
            }}
            onOpenPlans={() => setPlansModalOpen(true)}
            onToggleFollow={handleToggleFollowSeries}
            onSelectSeries={(seriesId) => navigate({ type: 'series-detail', seriesId })}
            onPlaySession={handleStartPlayback}
          />
        </Suspense>
      ) : (
        <PublicHomepage
          activeTab={activeNavTab}
          movies={publicMovies}
          series={series}
          categories={categories}
          genres={genres}
          website={siteConfig.website}
          offers={siteConfig.offers || []}
          serverNow={siteConfig.serverNow}
          searchQuery={searchQuery}
          selectedCategory={selectedCategory}
          watchlistIds={watchlistIds}
          followedSeriesIds={followedSeriesIds}
          midFeedAdSlot={siteConfig.ads.find((a) => a.slotKey === 'home_mid_banner')}
          isPremiumViewer={isPremiumViewer}
          onSelectCategory={(cat) => {
            setSelectedCategory(cat);
            trackCinaStarEvent('category_filter', { category_name: cat });
          }}
          onClearSearch={() => setSearchQuery('')}
          onNavigateTab={(tab) => {
            if (tab === 'home') navigate({ type: 'public-home' });
            else if (tab === 'movies') navigate({ type: 'public-movies' });
            else if (tab === 'series') navigate({ type: 'public-series-list' });
            else navigate({ type: 'public-categories' });
          }}
          onSelectMovie={(movieId) => navigate({ type: 'movie-detail', movieId })}
          onSelectSeries={(seriesId) => navigate({ type: 'series-detail', seriesId })}
          onClaimOffer={(offer) => {
            setSelectedOfferForModal(offer.id);
            setPlansModalOpen(true);
          }}
          onOffersRefresh={() => void loadPublicSiteConfig()}
          onOpenAndroidApp={() => navigate({ type: 'android-app' })}
          onPlaySession={handleStartPlayback}
        />
      )}

      <SiteFooter
        website={siteConfig.website}
        onNavigateTab={(tab) => {
          if (tab === 'home') navigate({ type: 'public-home' });
          else if (tab === 'movies') navigate({ type: 'public-movies' });
          else if (tab === 'series') navigate({ type: 'public-series-list' });
          else navigate({ type: 'public-categories' });
        }}
        onOpenLegalPage={(page) => navigate({ type: 'legal', page })}
        onOpenAndroidApp={() => navigate({ type: 'android-app' })}
        onOpenSubscriptionModal={() => setPlansModalOpen(true)}
      />

      <CookieBanner onOpenCookiePolicy={(page) => navigate({ type: 'legal', page })} />

      <DynamicOverlays
        siteConfig={siteConfig}
        currentUser={currentUser}
        pageKey={storefrontPageKey}
        isAdminRoute={false}
        isPlayerRoute={isWatchOrDownload || Boolean(playerSession)}
        onNavigateUrl={navigateUrl}
        onDisclaimerAccepted={() => void loadPublicSiteConfig()}
      />

      {playerSession && (
        <Suspense fallback={null}>
          <VideoPlayerModal
            session={playerSession}
            defaultSubtitles={currentUser?.subtitlesDefault ?? true}
            isAuthenticated={Boolean(currentUser)}
            syncVersion={syncVersion}
            onUpgradeRequired={() => {
              if (!currentUser) {
                setAuthModalMode('login');
                setAuthModalOpen(true);
              } else {
                setPlansModalOpen(true);
              }
            }}
            onSwitchEpisode={handleSwitchEpisode}
            onClose={() => setPlayerSession(null)}
          />
        </Suspense>
      )}

      {authModalOpen && (
        <Suspense fallback={null}>
          <AuthModal
            open={authModalOpen}
            initialMode={authModalMode}
            needsAdminSetup={needsAdminSetup}
            ownerEmail={ownerEmail}
            currentUser={currentUser}
            onClose={() => setAuthModalOpen(false)}
            onAuthenticated={handleAuthenticated}
          />
        </Suspense>
      )}

      {plansModalOpen && (
        <Suspense fallback={null}>
          <SubscriptionModal
            open={plansModalOpen}
            plans={siteConfig.plans}
            offers={siteConfig.offers || []}
            serverNow={siteConfig.serverNow}
            currentUser={currentUser}
            currencyContext={currencyContext}
            initialOfferId={selectedOfferForModal}
            onClose={() => setPlansModalOpen(false)}
            onRequireAuth={() => {
              setPlansModalOpen(false);
              openUniversalLogin('login');
            }}
            onOpenWalletTopUp={() => {
              setPlansModalOpen(false);
              navigate({ type: 'user', section: 'wallet' });
            }}
            onUserUpdated={setCurrentUser}
            onOffersRefresh={loadPublicSiteConfig}
          />
        </Suspense>
      )}

      <Suspense fallback={null}>
        <SupportChatWidget
          currentUser={currentUser}
          siteConfig={siteConfig}
          onOpenWallet={() => {
            if (!currentUser) {
              setAuthModalMode('login');
              setAuthModalOpen(true);
            } else {
              navigate({ type: 'user', section: 'wallet' });
            }
          }}
          onOpenPlans={() => setPlansModalOpen(true)}
        />
      </Suspense>
    </div>
  );
}
