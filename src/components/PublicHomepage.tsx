import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { api } from '../api/client';
import { PublicNavTab } from '../types/catalog';
import {
  AdSlotSetting,
  AppDownloadInfo,
  CatalogMovie,
  CatalogSeries,
  CategoryItem,
  GenreItem,
  PromotionalOffer,
  WebsiteSettings,
} from '../types/platform';
import { AdSlot } from './AdSlot';
import { EpisodeCard, MoviePosterCard, SeriesPosterCard } from './CatalogCards';
import { CinaStarEmblem } from './CinaStarLogo';
import { MediaImage } from './MediaImage';
import { OfferCountdown } from './OfferCountdown';
import { PlayerSession } from './VideoPlayerModal';
import { trackCinaStarEvent } from '../utils/analytics';

interface PublicHomepageProps {
  activeTab: PublicNavTab;
  movies: CatalogMovie[];
  series: CatalogSeries[];
  categories?: CategoryItem[];
  genres?: GenreItem[];
  website?: WebsiteSettings;
  offers?: PromotionalOffer[];
  serverNow?: string;
  searchQuery: string;
  selectedCategory: string;
  watchlistIds: string[];
  followedSeriesIds: string[];
  midFeedAdSlot?: AdSlotSetting;
  isPremiumViewer?: boolean;
  onSelectCategory: (cat: string) => void;
  onClearSearch: () => void;
  onNavigateTab: (tab: PublicNavTab) => void;
  onSelectMovie: (movieId: string) => void;
  onSelectSeries: (seriesId: string) => void;
  onClaimOffer?: (offer: PromotionalOffer) => void;
  onOffersRefresh?: () => void;
  onOpenAndroidApp?: () => void;
  onPlaySession: (session: PlayerSession, target?: { type: 'movie' | 'series'; id: string; episodeCode?: string }) => void;
}

const ITEMS_PER_PAGE = 8;

export const PublicHomepage: React.FC<PublicHomepageProps> = ({
  activeTab,
  movies,
  series,
  categories = [],
  genres = [],
  website,
  offers = [],
  serverNow,
  searchQuery,
  selectedCategory,
  watchlistIds,
  followedSeriesIds,
  midFeedAdSlot,
  isPremiumViewer = false,
  onSelectCategory,
  onClearSearch,
  onNavigateTab,
  onSelectMovie,
  onSelectSeries,
  onClaimOffer,
  onOffersRefresh,
  onOpenAndroidApp,
  onPlaySession,
}) => {
  const [page, setPage] = useState(1);
  const [moviesGenreFilter, setMoviesGenreFilter] = useState('All');
  const [moviesSort, setMoviesSort] = useState<'latest' | 'year' | 'rating' | 'title'>('latest');
  const [activeHeroIdx, setActiveHeroIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [heroQrUrl, setHeroQrUrl] = useState<string | null>(null);
  const [mobileQrExpanded, setMobileQrExpanded] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [appInfo, setAppInfo] = useState<AppDownloadInfo | null>(null);
  const touchStartXRef = useRef<number | null>(null);

  const heroMovies = useMemo(() => {
    const featuredList = movies
      .filter((m) => m.featured)
      .slice()
      .sort((a, b) => (a.featuredOrder ?? 999) - (b.featuredOrder ?? 999));
    const nonFeatured = movies
      .filter((m) => !m.featured)
      .slice()
      .sort((a, b) => {
        const timeA = Date.parse(a.createdAt || a.releaseDate || `${a.year}-01-01`) || 0;
        const timeB = Date.parse(b.createdAt || b.releaseDate || `${b.year}-01-01`) || 0;
        return timeB - timeA;
      });
    return [...featuredList, ...nonFeatured].slice(0, 5);
  }, [movies]);

  const featuredMovie = heroMovies[activeHeroIdx] || heroMovies[0] || movies[0];

  useEffect(() => {
    if (activeHeroIdx >= heroMovies.length && heroMovies.length > 0) {
      setActiveHeroIdx(0);
    }
  }, [activeHeroIdx, heroMovies.length]);

  useEffect(() => {
    if (heroMovies.length <= 1 || heroPaused || activeTab !== 'home' || searchQuery.trim()) return;
    const timer = window.setInterval(() => {
      setActiveHeroIdx((prev) => (prev + 1) % heroMovies.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [heroMovies.length, heroPaused, activeTab, searchQuery]);

  useEffect(() => {
    let active = true;
    api
      .getAppLatest()
      .then((res) => {
        if (active && res.appInfo) setAppInfo(res.appInfo);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const heroAppOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://cinastar.studio';
  const heroQrTarget = `${heroAppOrigin}/app`;

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(heroQrTarget, {
      width: 220,
      margin: 2,
      color: {
        dark: '#09090B',
        light: '#FFF9E6',
      },
    })
      .then((url) => {
        if (!cancelled) setHeroQrUrl(url);
      })
      .catch(() => {
        if (!cancelled) setHeroQrUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [heroQrTarget]);

  const trendingMovies = useMemo(() => {
    const flagged = movies.filter((m) => m.isTrending);
    if (flagged.length > 0) return flagged;
    return movies.slice(0, 4);
  }, [movies]);

  const popularMovies = useMemo(
    () =>
      movies
        .slice()
        .sort((a, b) => (b.viewCount || 0) - (a.viewCount || 0))
        .slice(0, 4),
    [movies],
  );

  const latestMovies = useMemo(() => {
    const flagged = movies.filter((m) => m.isLatestRelease);
    const byRecency = movies.slice().sort((a, b) => {
      const timeA = Date.parse(a.createdAt || a.releaseDate || `${a.year}-01-01`) || 0;
      const timeB = Date.parse(b.createdAt || b.releaseDate || `${b.year}-01-01`) || 0;
      return timeB - timeA;
    });
    const combined = [...flagged, ...byRecency.filter((m) => !flagged.some((f) => f.id === m.id))];
    return combined.slice(0, 4);
  }, [movies]);

  const recommendedMovies = useMemo(() => {
    const flagged = movies.filter((m) => m.isRecommended && m.id !== featuredMovie?.id);
    if (flagged.length > 0) return flagged.slice(0, 4);
    return movies.filter((m) => m.id !== featuredMovie?.id).slice(0, 4);
  }, [movies, featuredMovie?.id]);

  const latestEpisodes = useMemo(() => {
    const pool = series.flatMap((s) =>
      s.seasons.flatMap((sn) =>
        sn.episodes.map((ep) => ({
          episode: ep,
          seriesId: s.id,
          seriesSlug: s.slug || s.id,
          seriesTitle: s.title,
          quality: s.qualityTier,
          subtitle: `${s.title} · ${sn.label}`,
          orderWeight: sn.seasonNumber * 1000 + ep.episodeNumber,
        })),
      ),
    );
    return pool.sort((a, b) => b.orderWeight - a.orderWeight).slice(0, 3);
  }, [series]);

  const trimmedQuery = searchQuery.trim().toLowerCase();

  if (trimmedQuery) {
    const matchedMovies = movies.filter(
      (m) =>
        m.title.toLowerCase().includes(trimmedQuery) ||
        (m.originalTitle || '').toLowerCase().includes(trimmedQuery) ||
        (m.director || '').toLowerCase().includes(trimmedQuery) ||
        (m.categoryName || '').toLowerCase().includes(trimmedQuery) ||
        m.genres.some((g) => g.toLowerCase().includes(trimmedQuery)) ||
        (m.tags || []).some((t) => t.toLowerCase().includes(trimmedQuery)) ||
        m.synopsis.toLowerCase().includes(trimmedQuery),
    );
    const matchedSeries = series.filter(
      (s) =>
        s.title.toLowerCase().includes(trimmedQuery) ||
        s.genres.some((g) => g.toLowerCase().includes(trimmedQuery)) ||
        s.synopsis.toLowerCase().includes(trimmedQuery),
    );
    const totalResults = matchedMovies.length + matchedSeries.length;

    return (
      <main className="flex-1 flex flex-col gap-gutter-xl pb-section pt-gutter-lg">
        <section className="max-w-7xl w-full mx-auto px-gutter-md sm:px-gutter-lg flex flex-col gap-gutter-md">
          <div className="flex flex-wrap items-center justify-between gap-gutter-md">
            <div className="flex flex-col gap-0.5">
              <h1 className="font-headline text-headline-md text-dark-on-surface">
                Search Results for "{searchQuery}"
              </h1>
              <p className="font-body text-body-sm text-dark-on-surface-variant tabular-nums">
                {totalResults} {totalResults === 1 ? 'title' : 'titles'} found across movies and web series
              </p>
            </div>
            <button
              type="button"
              onClick={onClearSearch}
              className="px-gutter-md py-1.5 rounded bg-dark-surface-container-high text-dark-on-surface border border-dark-outline-variant hover:border-dark-primary font-label text-label-md"
            >
              Clear Search
            </button>
          </div>

          {totalResults === 0 ? (
            <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-xl flex flex-col items-center text-center gap-gutter-sm">
              <span className="material-symbols-outlined text-display-lg text-dark-on-surface-variant" aria-hidden="true">
                movie_off
              </span>
              <h2 className="font-title text-title-lg text-dark-on-surface">No matching titles</h2>
              <p className="font-body text-body-md text-dark-on-surface-variant max-w-md">
                Try searching for a genre like Thriller, Mystery, or Sci-Fi, or clear your query to browse the full catalog.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-gutter-md items-stretch">
              {matchedMovies.map((movie) => (
                <MoviePosterCard
                  key={movie.id}
                  movie={movie}
                  inWatchlist={watchlistIds.includes(movie.id)}
                  onSelect={onSelectMovie}
                />
              ))}
              {matchedSeries.map((s) => (
                <SeriesPosterCard
                  key={s.id}
                  series={s}
                  isFollowed={followedSeriesIds.includes(s.id)}
                  onSelect={onSelectSeries}
                />
              ))}
            </div>
          )}
        </section>
      </main>
    );
  }

  if (activeTab === 'movies') {
    const movieGenreOptions = [
      'All',
      ...Array.from(new Set([...categories.map((c) => c.name), ...movies.flatMap((m) => m.genres)])).filter(Boolean),
    ];

    const filteredAndSortedMovies = movies
      .filter((m) => {
        if (moviesGenreFilter === 'All') return true;
        return (
          m.categoryName === moviesGenreFilter ||
          m.categorySlug === moviesGenreFilter.toLowerCase() ||
          m.genres.includes(moviesGenreFilter)
        );
      })
      .slice()
      .sort((a, b) => {
        if (moviesSort === 'title') return a.title.localeCompare(b.title);
        if (moviesSort === 'rating') return (Number(b.imdbRating || b.rating) || 0) - (Number(a.imdbRating || a.rating) || 0);
        if (moviesSort === 'year') return (parseInt(b.year || '0', 10) || 0) - (parseInt(a.year || '0', 10) || 0);
        const timeA = Date.parse(a.createdAt || a.releaseDate || `${a.year || '2000'}-01-01`) || 0;
        const timeB = Date.parse(b.createdAt || b.releaseDate || `${b.year || '2000'}-01-01`) || 0;
        return timeB - timeA;
      });

    const totalPages = Math.max(1, Math.ceil(filteredAndSortedMovies.length / ITEMS_PER_PAGE));
    const safePage = Math.min(page, totalPages);
    const pagedMovies = filteredAndSortedMovies.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE);

    return (
      <main className="flex-1 flex flex-col gap-gutter-xl pb-section pt-gutter-lg">
        <section className="max-w-7xl w-full mx-auto px-gutter-md sm:px-gutter-lg flex flex-col gap-gutter-md">
          <div className="flex flex-wrap items-center justify-between gap-gutter-md">
            <div className="flex flex-col gap-0.5">
              <h1 className="font-headline text-headline-lg text-dark-on-surface">Movies Catalog</h1>
              <p className="font-body text-body-md text-dark-on-surface-variant">
                4K UHD &amp; Full HD feature films synchronized automatically from the CinaStar library
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter movies by category or genre"
                value={moviesGenreFilter}
                onChange={(e) => {
                  setMoviesGenreFilter(e.target.value);
                  setPage(1);
                }}
                className="rounded bg-dark-surface-container border border-dark-outline-variant px-3 py-1.5 text-body-sm font-label"
              >
                {movieGenreOptions.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt === 'All' ? 'All Genres' : opt}
                  </option>
                ))}
              </select>
              <select
                aria-label="Sort movies catalog"
                value={moviesSort}
                onChange={(e) => {
                  setMoviesSort(e.target.value as 'latest' | 'year' | 'rating' | 'title');
                  setPage(1);
                }}
                className="rounded bg-dark-surface-container border border-dark-outline-variant px-3 py-1.5 text-body-sm font-label"
              >
                <option value="latest">Sort: Latest Added</option>
                <option value="year">Sort: Release Year</option>
                <option value="rating">Sort: Top Rated</option>
                <option value="title">Sort: Title A–Z</option>
              </select>
              <span className="font-label text-label-md text-dark-primary tabular-nums pl-1">
                {filteredAndSortedMovies.length} Titles
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-gutter-md items-stretch">
            {pagedMovies.map((movie) => (
              <MoviePosterCard
                key={movie.id}
                movie={movie}
                inWatchlist={watchlistIds.includes(movie.id)}
                onSelect={onSelectMovie}
              />
            ))}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-gutter-sm pt-gutter-sm">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded bg-dark-surface-container border border-dark-outline-variant text-dark-on-surface disabled:opacity-40 font-label text-label-md"
              >
                Previous
              </button>
              <span className="font-label text-label-md text-dark-on-surface-variant tabular-nums">
                Page {safePage} of {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-3 py-1.5 rounded bg-dark-surface-container border border-dark-outline-variant text-dark-on-surface disabled:opacity-40 font-label text-label-md"
              >
                Next
              </button>
            </div>
          )}
        </section>
      </main>
    );
  }

  if (activeTab === 'series') {
    return (
      <main className="flex-1 flex flex-col gap-gutter-xl pb-section pt-gutter-lg">
        <section className="max-w-7xl w-full mx-auto px-gutter-md sm:px-gutter-lg flex flex-col gap-gutter-md">
          <div className="flex flex-wrap items-center justify-between gap-gutter-md">
            <div className="flex flex-col gap-0.5">
              <h1 className="font-headline text-headline-lg text-dark-on-surface">Web Series</h1>
              <p className="font-body text-body-md text-dark-on-surface-variant">
                Original episodic thrillers and mysteries with multi-season episode guides
              </p>
            </div>
            <span className="font-label text-label-md text-dark-primary tabular-nums">
              {series.length} Series
            </span>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-gutter-md items-stretch">
            {series.map((s) => (
              <SeriesPosterCard
                key={s.id}
                series={s}
                isFollowed={followedSeriesIds.includes(s.id)}
                onSelect={onSelectSeries}
              />
            ))}
          </div>
        </section>
      </main>
    );
  }

  if (activeTab === 'categories') {
    const dynamicFilterLabels = Array.from(
      new Set([
        ...categories.map((c) => c.name),
        ...genres.map((g) => g.name),
        ...movies.flatMap((m) => m.genres),
        ...series.flatMap((s) => s.genres),
      ]),
    ).filter(Boolean);
    const categoryTabs = ['All', 'Watchlist', ...dynamicFilterLabels];

    const matchedCategoryObj = categories.find(
      (c) => c.name === selectedCategory || c.slug === selectedCategory,
    );

    const filteredMovies = movies.filter((m) => {
      if (selectedCategory === 'All') return true;
      if (selectedCategory === 'Watchlist') return watchlistIds.includes(m.id);
      if (matchedCategoryObj && m.categorySlug === matchedCategoryObj.slug) return true;
      return (
        m.categoryName === selectedCategory ||
        m.categorySlug === selectedCategory ||
        m.genres.includes(selectedCategory)
      );
    });

    const filteredSeries = series.filter((s) => {
      if (selectedCategory === 'All') return true;
      if (selectedCategory === 'Watchlist') return followedSeriesIds.includes(s.id);
      if (matchedCategoryObj && s.categorySlug === matchedCategoryObj.slug) return true;
      return s.genres.includes(selectedCategory);
    });

    return (
      <main className="flex-1 flex flex-col gap-gutter-xl pb-section pt-gutter-lg">
        <section className="max-w-7xl w-full mx-auto px-gutter-md sm:px-gutter-lg flex flex-col gap-gutter-lg">
          <div className="flex flex-col gap-1">
            <h1 className="font-headline text-headline-lg text-dark-on-surface">Browse Categories</h1>
            <p className="font-body text-body-md text-dark-on-surface-variant">
              Filter CinaStar movies and web series by category, genre, or open your saved watchlist
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Filter by category"
            className="flex flex-wrap items-center gap-1.5 bg-dark-surface-container p-1.5 rounded-md border border-dark-outline-variant self-start"
          >
            {categoryTabs.map((cat) => {
              const isSelected = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => onSelectCategory(cat)}
                  className={`px-gutter-md py-1.5 rounded font-label text-label-md whitespace-nowrap shrink-0 transition-colors ${
                    isSelected
                      ? 'bg-dark-primary text-dark-on-primary'
                      : 'text-dark-on-surface-variant hover:text-dark-on-surface'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>

          {filteredMovies.length + filteredSeries.length === 0 ? (
            <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-xl flex flex-col items-center text-center gap-gutter-sm">
              <span className="material-symbols-outlined text-display-lg text-dark-on-surface-variant" aria-hidden="true">
                bookmark_border
              </span>
              <h2 className="font-title text-title-lg text-dark-on-surface">
                {selectedCategory === 'Watchlist' ? 'Your Watchlist is empty' : 'No titles in this category'}
              </h2>
              <p className="font-body text-body-md text-dark-on-surface-variant max-w-md">
                {selectedCategory === 'Watchlist'
                  ? 'Sign in and bookmark movies or web series from any title detail page.'
                  : 'Select another category or genre above to view available catalog titles.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-gutter-md items-stretch">
              {filteredMovies.map((movie) => (
                <MoviePosterCard
                  key={movie.id}
                  movie={movie}
                  inWatchlist={watchlistIds.includes(movie.id)}
                  onSelect={onSelectMovie}
                />
              ))}
              {filteredSeries.map((s) => (
                <SeriesPosterCard
                  key={s.id}
                  series={s}
                  isFollowed={followedSeriesIds.includes(s.id)}
                  onSelect={onSelectSeries}
                />
              ))}
            </div>
          )}
        </section>
      </main>
    );
  }

  const customHeroSub = website?.heroSubtitle?.trim();
  const customHeroHeadline =
    website?.heroTitle?.trim() &&
    featuredMovie &&
    website.heroTitle.trim() !== featuredMovie.title &&
    website.heroTitle.trim() !== 'Midnight in Mumbai'
      ? website.heroTitle.trim()
      : null;

  const apkDownloadHref = appInfo?.apkAvailable
    ? appInfo.downloadEndpoint
    : appInfo?.officialDownloadUrl || '/app';
  const apkVersionLabel = appInfo?.latestRelease?.versionName
    ? `v${appInfo.latestRelease.versionName}`
    : appInfo?.minAndroidVersion
      ? `Android ${appInfo.minAndroidVersion}`
      : 'Android 8.0+';

  const prevHeroSlide = () => {
    if (heroMovies.length <= 1) return;
    setActiveHeroIdx((prev) => (prev - 1 + heroMovies.length) % heroMovies.length);
  };

  const nextHeroSlide = () => {
    if (heroMovies.length <= 1) return;
    setActiveHeroIdx((prev) => (prev + 1) % heroMovies.length);
  };

  const handleOpenAppPage = () => {
    trackCinaStarEvent('android_app_qr_open', { source: 'hero_card' });
    if (onOpenAndroidApp) {
      onOpenAndroidApp();
    } else if (typeof window !== 'undefined') {
      window.location.assign('/app');
    }
  };

  return (
    <main className="flex-1 flex flex-col gap-gutter-lg sm:gap-gutter-xl pb-section">
      {featuredMovie && (
        <section
          aria-label="Featured movies and Android app download"
          className="max-w-7xl w-full mx-auto px-gutter-md sm:px-gutter-lg pt-gutter-md sm:pt-gutter-lg"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md items-stretch">
            {/* 5-Movie Interactive Featured Slider */}
            <div className="lg:col-span-8 xl:col-span-9 flex flex-col">
              {/* Mobile Hero Slide */}
              <div
                onTouchStart={(e) => {
                  touchStartXRef.current = e.touches[0]?.clientX ?? null;
                }}
                onTouchEnd={(e) => {
                  const startX = touchStartXRef.current;
                  touchStartXRef.current = null;
                  if (startX === null) return;
                  const endX = e.changedTouches[0]?.clientX ?? startX;
                  const delta = endX - startX;
                  if (delta > 45) prevHeroSlide();
                  else if (delta < -45) nextHeroSlide();
                }}
                className="sm:hidden relative rounded-lg overflow-hidden border border-dark-outline-variant bg-dark-surface-container-lowest"
              >
                <div className="aspect-[4/5] relative">
                  <MediaImage
                    src={featuredMovie.poster?.url || featuredMovie.backdrop?.url}
                    alt={`${featuredMovie.title} featured poster`}
                    loading="eager"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-dark-surface-container-lowest via-dark-surface-container-lowest/65 to-transparent" />
                  {heroMovies.length > 1 && (
                    <div className="absolute top-3 inset-x-3 flex items-center justify-between gap-2">
                      <span className="px-2 py-0.5 rounded bg-dark-surface-container-lowest/85 border border-dark-outline-variant font-label text-label-sm text-dark-on-surface tabular-nums">
                        {activeHeroIdx + 1} / {heroMovies.length}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setHeroPaused((p) => !p)}
                          aria-label={heroPaused ? 'Play featured slider' : 'Pause featured slider'}
                          className="w-8 h-8 rounded bg-dark-surface-container-lowest/85 border border-dark-outline-variant text-dark-on-surface flex items-center justify-center"
                        >
                          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                            {heroPaused ? 'play_arrow' : 'pause'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={prevHeroSlide}
                          aria-label="Previous featured movie"
                          className="w-8 h-8 rounded bg-dark-surface-container-lowest/85 border border-dark-outline-variant text-dark-on-surface flex items-center justify-center"
                        >
                          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                            chevron_left
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={nextHeroSlide}
                          aria-label="Next featured movie"
                          className="w-8 h-8 rounded bg-dark-surface-container-lowest/85 border border-dark-outline-variant text-dark-on-surface flex items-center justify-center"
                        >
                          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                            chevron_right
                          </span>
                        </button>
                      </div>
                    </div>
                  )}
                  <div className="absolute inset-x-0 bottom-0 p-gutter-md flex flex-col gap-gutter-xs">
                    <div className="flex items-center gap-gutter-xs font-label text-label-sm text-dark-on-surface">
                      <span className="text-dark-primary">{featuredMovie.cardBadge}</span>
                      {featuredMovie.isPremium && <span className="text-accent-gold">· Premium</span>}
                      <span className="inline-flex items-center gap-1 tabular-nums text-dark-on-surface-variant">
                        ·{' '}
                        <span
                          className="material-symbols-outlined text-label-md text-accent-gold"
                          style={{ fontVariationSettings: "'FILL' 1" }}
                          aria-hidden="true"
                        >
                          star
                        </span>
                        {featuredMovie.rating}
                      </span>
                    </div>
                    {customHeroHeadline && (
                      <span className="font-label text-label-sm text-dark-primary uppercase tracking-wide">
                        {customHeroHeadline}
                      </span>
                    )}
                    <h1 className="font-display text-display-lg-mobile text-dark-on-surface text-balance">
                      {featuredMovie.title}
                    </h1>
                    <div className="mt-1 flex items-center gap-gutter-sm">
                      <a
                        href={`/watch/${encodeURIComponent(featuredMovie.slug || featuredMovie.id)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() =>
                          trackCinaStarEvent('watch_movie_click', {
                            movie_slug: featuredMovie.slug || featuredMovie.id,
                            surface: 'hero_mobile',
                          })
                        }
                        className="flex-1 inline-flex items-center justify-center gap-gutter-sm py-2.5 rounded bg-dark-primary text-dark-on-primary font-label whitespace-nowrap"
                      >
                        <span
                          className="material-symbols-outlined text-title-md"
                          style={{ fontVariationSettings: "'FILL' 1" }}
                          aria-hidden="true"
                        >
                          play_arrow
                        </span>
                        <span className="text-label-lg">Watch Now</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => onSelectMovie(featuredMovie.id)}
                        className="px-gutter-md py-2.5 rounded bg-dark-surface-container-high text-dark-on-surface border border-dark-outline-variant font-label text-label-lg whitespace-nowrap shrink-0"
                      >
                        View Details
                      </button>
                    </div>
                    {heroMovies.length > 1 && (
                      <div className="flex items-center justify-center gap-1.5 pt-2">
                        {heroMovies.map((item, idx) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setActiveHeroIdx(idx)}
                            aria-label={`Show featured movie ${idx + 1}: ${item.title}`}
                            className={`h-1.5 rounded-full transition-all ${
                              idx === activeHeroIdx ? 'w-7 bg-dark-primary' : 'w-2.5 bg-zinc-600'
                            }`}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Desktop Hero 5-Movie Slider */}
              <div className="hidden sm:flex flex-col flex-1 relative rounded-xl overflow-hidden border border-dark-outline-variant bg-dark-surface-container-lowest">
                <div className="flex-1 min-h-[380px] relative">
                  <MediaImage
                    src={featuredMovie.backdrop?.url || featuredMovie.poster?.url}
                    alt={`${featuredMovie.title} featured banner`}
                    loading="eager"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-r from-dark-surface-container-lowest via-dark-surface-container-lowest/85 to-dark-surface-container-lowest/20" />
                  <div className="absolute inset-0 bg-gradient-to-t from-dark-surface-container-lowest via-transparent to-transparent" />

                  {/* Top-Right Slider Controls */}
                  {heroMovies.length > 1 && (
                    <div className="absolute top-4 right-4 flex items-center gap-2 z-10">
                      <span className="px-2.5 py-1 rounded bg-dark-surface-container-lowest/85 border border-dark-outline-variant font-label text-label-sm text-dark-on-surface tabular-nums">
                        {activeHeroIdx + 1} / {heroMovies.length}
                      </span>
                      <button
                        type="button"
                        onClick={() => setHeroPaused((p) => !p)}
                        aria-label={heroPaused ? 'Resume featured slider' : 'Pause featured slider'}
                        className="w-9 h-9 rounded bg-dark-surface-container-lowest/85 border border-dark-outline-variant text-dark-on-surface hover:border-dark-primary flex items-center justify-center"
                      >
                        <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
                          {heroPaused ? 'play_arrow' : 'pause'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={prevHeroSlide}
                        aria-label="Previous featured movie"
                        className="w-9 h-9 rounded bg-dark-surface-container-lowest/85 border border-dark-outline-variant text-dark-on-surface hover:border-dark-primary flex items-center justify-center"
                      >
                        <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                          chevron_left
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={nextHeroSlide}
                        aria-label="Next featured movie"
                        className="w-9 h-9 rounded bg-dark-surface-container-lowest/85 border border-dark-outline-variant text-dark-on-surface hover:border-dark-primary flex items-center justify-center"
                      >
                        <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                          chevron_right
                        </span>
                      </button>
                    </div>
                  )}

                  <div className="absolute inset-0 p-gutter-lg xl:p-gutter-xl flex flex-col justify-end max-w-2xl gap-gutter-sm">
                    <div className="flex flex-wrap items-center gap-2 font-label text-label-md text-dark-on-surface-variant">
                      <span className="text-dark-primary font-semibold">
                        {customHeroSub || 'Featured Spotlight'}
                      </span>
                      {featuredMovie.isPremium && <span className="text-accent-gold">· Premium 4K</span>}
                      <span className="inline-flex items-center gap-1 text-dark-on-surface tabular-nums">
                        ·{' '}
                        <span
                          className="material-symbols-outlined text-label-md text-accent-gold"
                          style={{ fontVariationSettings: "'FILL' 1" }}
                          aria-hidden="true"
                        >
                          star
                        </span>
                        {featuredMovie.rating}
                      </span>
                      <span className="tabular-nums">
                        · {featuredMovie.cardBadge} · {featuredMovie.year}
                      </span>
                    </div>
                    {customHeroHeadline && (
                      <span className="font-label text-label-md text-dark-primary uppercase tracking-wider">
                        {customHeroHeadline}
                      </span>
                    )}
                    <h1 className="font-display text-display-lg text-dark-on-surface text-balance">
                      {featuredMovie.title}
                    </h1>
                    <p className="font-body text-body-md text-dark-on-surface-variant text-pretty line-clamp-2">
                      {featuredMovie.synopsis}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-xs">
                      <div className="flex flex-wrap items-center gap-gutter-sm">
                        <a
                          href={`/watch/${encodeURIComponent(featuredMovie.slug || featuredMovie.id)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() =>
                            trackCinaStarEvent('watch_movie_click', {
                              movie_slug: featuredMovie.slug || featuredMovie.id,
                              surface: 'hero_desktop',
                            })
                          }
                          className="inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-2.5 rounded bg-dark-primary text-dark-on-primary font-label hover:bg-dark-primary-container hover:text-dark-on-primary-container transition-colors whitespace-nowrap shrink-0"
                        >
                          <span
                            className="material-symbols-outlined text-title-lg"
                            style={{ fontVariationSettings: "'FILL' 1" }}
                            aria-hidden="true"
                          >
                            play_arrow
                          </span>
                          <span className="text-label-lg">Watch Now</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => onSelectMovie(featuredMovie.id)}
                          className="inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-2.5 rounded bg-dark-surface-container-high text-dark-on-surface border border-dark-outline-variant font-label hover:border-dark-primary hover:text-dark-primary transition-colors whitespace-nowrap shrink-0"
                        >
                          <span className="text-label-lg">View Details</span>
                        </button>
                      </div>

                      {heroMovies.length > 1 && (
                        <div className="flex items-center gap-1.5">
                          {heroMovies.map((item, idx) => (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => setActiveHeroIdx(idx)}
                              aria-label={`Select hero slide ${idx + 1}: ${item.title}`}
                              className={`h-2 rounded-full transition-all ${
                                idx === activeHeroIdx
                                  ? 'w-8 bg-dark-primary'
                                  : 'w-2.5 bg-zinc-600 hover:bg-zinc-400'
                              }`}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Dynamic Android App QR Code Card (Desktop QR + Mobile App Actions & Toggleable QR) */}
            <aside
              aria-label="Install CinaStar Android App"
              className="lg:col-span-4 xl:col-span-3 rounded-xl border border-dark-outline-variant bg-dark-surface-container p-gutter-md sm:p-gutter-lg flex flex-col justify-between gap-gutter-md"
            >
              <div className="flex items-start gap-2.5">
                <CinaStarEmblem size={40} className="mt-0.5" />
                <div className="flex flex-col gap-0.5 min-w-0">
                  <div className="flex items-center gap-1 text-dark-primary font-label text-label-sm uppercase tracking-wider">
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      android
                    </span>
                    <span className="truncate">{apkVersionLabel} · Official APK</span>
                  </div>
                  <h2 className="font-headline text-title-md text-dark-on-surface leading-snug">
                    INSTALL CINASTAR APP
                  </h2>
                </div>
              </div>

              {/* QR Display (Always visible on sm+/desktop, optional toggle on mobile) */}
              <div className={`${mobileQrExpanded ? 'flex' : 'hidden sm:flex'} flex-col items-center gap-2.5`}>
                <div className="p-2.5 rounded-lg bg-[#FFF9E6] border border-dark-primary/40 shrink-0">
                  {heroQrUrl ? (
                    <img
                      src={heroQrUrl}
                      alt="Scan QR code to install CinaStar Android App"
                      className="w-32 h-32 sm:w-36 sm:h-36 object-contain"
                    />
                  ) : (
                    <div className="w-32 h-32 sm:w-36 sm:h-36 flex items-center justify-center text-zinc-700 font-label text-label-sm">
                      QR Ready
                    </div>
                  )}
                </div>
                <p className="font-body text-body-sm text-dark-on-surface-variant text-center text-pretty">
                  Scan this QR code with your phone camera to install the CinaStar Android APK.
                </p>
              </div>

              {/* Mobile-first compact prompt when QR is collapsed */}
              {!mobileQrExpanded && (
                <p className="sm:hidden font-body text-body-sm text-dark-on-surface-variant text-pretty">
                  Install the official CinaStar Android APK for faster streaming, offline playback, and push alerts.
                </p>
              )}

              <div className="flex flex-col gap-2">
                {appInfo?.apkAvailable ? (
                  <a
                    href={apkDownloadHref}
                    onClick={() =>
                      trackCinaStarEvent('apk_download_click', {
                        source: 'hero_qr_card',
                        version: appInfo?.latestRelease?.versionName || 'latest',
                      })
                    }
                    className="w-full min-h-[42px] px-4 py-2 rounded bg-dark-primary text-dark-on-primary hover:bg-dark-primary-container font-label text-label-md inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      download
                    </span>
                    Download APK
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={handleOpenAppPage}
                    className="w-full min-h-[42px] px-4 py-2 rounded bg-dark-primary text-dark-on-primary hover:bg-dark-primary-container font-label text-label-md inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      download
                    </span>
                    Download APK
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleOpenAppPage}
                  className="w-full min-h-[38px] px-3 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant hover:border-dark-primary font-label text-label-sm text-dark-on-surface whitespace-nowrap"
                >
                  Open App Download Page
                </button>

                <div className="grid grid-cols-2 sm:grid-cols-1 gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const shareUrl = heroQrTarget;
                      try {
                        if (typeof navigator !== 'undefined' && navigator.share) {
                          await navigator.share({
                            title: 'CinaStar Android App',
                            text: 'Install the official CinaStar Android APK',
                            url: shareUrl,
                          });
                        } else if (typeof navigator !== 'undefined' && navigator.clipboard) {
                          await navigator.clipboard.writeText(shareUrl);
                        }
                        setShareFeedback('Link copied');
                        window.setTimeout(() => setShareFeedback(null), 2200);
                      } catch {
                        // cancelled
                      }
                    }}
                    className="min-h-[36px] px-3 py-1.5 rounded bg-dark-surface-container-lowest border border-dark-outline-variant hover:border-dark-primary font-label text-label-sm text-dark-on-surface inline-flex items-center justify-center gap-1 whitespace-nowrap"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      share
                    </span>
                    <span>{shareFeedback || 'Share Link'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileQrExpanded((p) => !p)}
                    className="sm:hidden min-h-[36px] px-3 py-1.5 rounded bg-dark-surface-container-lowest border border-dark-outline-variant hover:border-dark-primary font-label text-label-sm text-dark-primary inline-flex items-center justify-center gap-1 whitespace-nowrap"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      qr_code_2
                    </span>
                    <span>{mobileQrExpanded ? 'Hide QR' : 'Show QR'}</span>
                  </button>
                </div>
              </div>
            </aside>
          </div>
        </section>
      )}

      {/* Active Promotional Offer Spotlight */}
      {(() => {
        const refNow = serverNow ? Date.parse(serverNow) || Date.now() : Date.now();
        const homeOffer = offers.find((o) => {
          const placed = o.displayPlacements.includes('homepage') || o.displayPlacements.includes('banner');
          const startsMs = Date.parse(o.startsAt) || 0;
          const expiresMs = Date.parse(o.expiresAt) || 0;
          return placed && o.manualStatus === 'active' && startsMs <= refNow && expiresMs > refNow;
        });
        if (!homeOffer) return null;
        const discountLabel =
          homeOffer.discountType === 'percentage'
            ? `${homeOffer.discountValue}% OFF`
            : homeOffer.discountType === 'fixed'
              ? `$${homeOffer.discountValue.toFixed(2)} OFF`
              : `Intro $${homeOffer.discountValue.toFixed(2)}`;
        return (
          <section className="max-w-7xl w-full mx-auto px-gutter-md sm:px-gutter-lg">
            <div className="rounded-xl bg-gradient-to-r from-[#17171B] via-[#131317] to-[#0D0D10] border border-[#F5C518]/35 p-gutter-md sm:p-gutter-lg flex flex-col lg:flex-row lg:items-center justify-between gap-gutter-md">
              <div className="flex items-start sm:items-center gap-gutter-md min-w-0">
                {homeOffer.bannerUrl && (
                  <img
                    src={homeOffer.bannerUrl}
                    alt={homeOffer.title}
                    className="hidden sm:block w-28 h-20 rounded-md object-cover border border-[#F5C518]/30 shrink-0"
                  />
                )}
                <div className="flex flex-col gap-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 font-label text-label-sm uppercase tracking-wider text-[#F5C518]">
                    <span>{discountLabel}</span>
                    <span>·</span>
                    <span>{homeOffer.offerType.replace('_', ' ')}</span>
                  </div>
                  <h2 className="font-headline text-title-lg sm:text-headline-md text-dark-on-surface">
                    {homeOffer.title}
                  </h2>
                  <p className="font-body text-body-sm text-dark-on-surface-variant line-clamp-2 max-w-2xl">
                    {homeOffer.description}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-gutter-md shrink-0">
                {homeOffer.showCountdown && (
                  <OfferCountdown
                    expiresAt={homeOffer.expiresAt}
                    serverNow={serverNow}
                    onExpired={onOffersRefresh}
                  />
                )}
                <button
                  type="button"
                  onClick={() => onClaimOffer?.(homeOffer)}
                  className="min-h-[44px] px-5 py-2.5 rounded bg-dark-primary text-dark-on-primary hover:brightness-105 font-label text-label-md whitespace-nowrap"
                >
                  Claim Offer
                </button>
              </div>
            </div>
          </section>
        );
      })()}

      {/* Trending Now (Dynamic Movies + Featured Web Series) */}
      {(trendingMovies.length > 0 || series.length > 0) && (
        <section className="max-w-7xl w-full mx-auto px-gutter-md sm:px-gutter-lg flex flex-col gap-gutter-sm sm:gap-gutter-md">
          <div className="flex items-center justify-between gap-gutter-md">
            <h2 className="font-headline text-title-lg sm:text-headline-md text-dark-on-surface">
              Trending Now
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('movies')}
              className="font-label text-label-md text-dark-primary hover:underline"
            >
              View All
            </button>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-gutter-sm sm:gap-gutter-md items-stretch">
            {trendingMovies.slice(0, series.length > 0 ? 3 : 4).map((m) => (
              <MoviePosterCard
                key={m.id}
                movie={m}
                inWatchlist={watchlistIds.includes(m.id)}
                onSelect={onSelectMovie}
              />
            ))}
            {series.slice(0, Math.max(0, 4 - Math.min(3, trendingMovies.length))).map((s) => (
              <SeriesPosterCard
                key={s.id}
                series={s}
                isFollowed={followedSeriesIds.includes(s.id)}
                onSelect={onSelectSeries}
              />
            ))}
          </div>
        </section>
      )}

      {/* Latest Releases & Recently Added */}
      {latestMovies.length > 0 && (
        <section className="max-w-7xl w-full mx-auto px-gutter-md sm:px-gutter-lg flex flex-col gap-gutter-sm sm:gap-gutter-md">
          <div className="flex items-center justify-between gap-gutter-md">
            <h2 className="font-headline text-title-lg sm:text-headline-md text-dark-on-surface">
              Latest Releases &amp; Recently Added
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('movies')}
              className="font-label text-label-md text-dark-primary hover:underline"
            >
              Browse Movies
            </button>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-gutter-sm sm:gap-gutter-md items-stretch">
            {latestMovies.map((m) => (
              <MoviePosterCard
                key={m.id}
                movie={m}
                inWatchlist={watchlistIds.includes(m.id)}
                onSelect={onSelectMovie}
              />
            ))}
          </div>
        </section>
      )}

      {/* Most Popular & Recommended */}
      {(popularMovies.length > 0 || recommendedMovies.length > 0) && (
        <section className="max-w-7xl w-full mx-auto px-gutter-md sm:px-gutter-lg flex flex-col gap-gutter-sm sm:gap-gutter-md">
          <div className="flex items-center justify-between gap-gutter-md">
            <h2 className="font-headline text-title-lg sm:text-headline-md text-dark-on-surface">
              Most Popular &amp; Recommended
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('categories')}
              className="font-label text-label-md text-dark-primary hover:underline"
            >
              Explore Genres
            </button>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-gutter-sm sm:gap-gutter-md items-stretch">
            {(recommendedMovies.length >= 4 ? recommendedMovies : popularMovies).slice(0, 4).map((m) => (
              <MoviePosterCard
                key={m.id}
                movie={m}
                inWatchlist={watchlistIds.includes(m.id)}
                onSelect={onSelectMovie}
              />
            ))}
          </div>
        </section>
      )}

      <AdSlot slot={midFeedAdSlot} isPremiumViewer={isPremiumViewer} />

      {/* Latest Web Series Episodes */}
      {latestEpisodes.length > 0 && (
        <section className="max-w-7xl w-full mx-auto px-gutter-md sm:px-gutter-lg flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between gap-gutter-md">
            <h2 className="font-headline text-title-lg sm:text-headline-md text-dark-on-surface">
              Latest Web Series Episodes
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('series')}
              className="font-label text-label-md text-dark-primary hover:underline"
            >
              All Series
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md items-stretch">
            {latestEpisodes.map(({ episode, seriesId, seriesSlug, seriesTitle, subtitle }) => (
              <EpisodeCard
                key={`${seriesId}-${episode.id}`}
                episode={episode}
                seriesTitle={seriesTitle}
                subtitle={subtitle}
                onPlay={() =>
                  window.open(
                    `/watch/${encodeURIComponent(seriesSlug)}?type=series&ep=${encodeURIComponent(episode.code)}`,
                    '_blank',
                    'noopener,noreferrer',
                  )
                }
              />
            ))}
          </div>
        </section>
      )}
    </main>
  );
};
