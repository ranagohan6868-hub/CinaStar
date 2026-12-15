import React, { useEffect, useState } from 'react';
import { api } from '../api/client';
import {
  AdSlotSetting,
  CatalogAccessSummary,
  CatalogMovie,
  CatalogSeries,
  VideoResolution,
} from '../types/platform';
import { AdSlot } from './AdSlot';
import { MoviePosterCard, SeriesPosterCard } from './CatalogCards';
import { LightboxModal } from './LightboxModal';
import { MediaImage } from './MediaImage';
import { PlayerSession } from './VideoPlayerModal';
import { trackCinaStarEvent } from '../utils/analytics';

interface MovieDetailViewProps {
  movie: CatalogMovie;
  allMovies: CatalogMovie[];
  allSeries: CatalogSeries[];
  watchlistIds: string[];
  followedSeriesIds: string[];
  detailAdSlot?: AdSlotSetting;
  isPremiumViewer?: boolean;
  isAuthenticated?: boolean;
  syncVersion?: number;
  isPreviewMode?: boolean;
  onRequireAuth?: () => void;
  onOpenPlans?: () => void;
  onToggleWatchlist: (movieId: string) => void;
  onSelectMovie: (movieId: string) => void;
  onSelectSeries: (seriesId: string) => void;
  onPlaySession: (
    session: PlayerSession,
    target?: { type: 'movie' | 'series'; id: string; episodeCode?: string },
  ) => void;
}

export const MovieDetailView: React.FC<MovieDetailViewProps> = ({
  movie,
  allMovies,
  allSeries,
  watchlistIds,
  followedSeriesIds,
  detailAdSlot,
  isPremiumViewer = false,
  isAuthenticated = false,
  syncVersion = 0,
  isPreviewMode = false,
  onRequireAuth,
  onOpenPlans,
  onToggleWatchlist,
  onSelectMovie,
  onSelectSeries,
  onPlaySession,
}) => {
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [access, setAccess] = useState<CatalogAccessSummary | null>(null);
  const [downloadingRes, setDownloadingRes] = useState<VideoResolution | null>(null);
  const [actionMsg, setActionMsg] = useState<{ text: string; isError?: boolean } | null>(null);
  const isSaved = watchlistIds.includes(movie.id);

  useEffect(() => {
    trackCinaStarEvent('movie_view', {
      movie_slug: movie.slug || movie.id,
      movie_title: movie.title,
      is_premium: Boolean(movie.isPremium),
    });
  }, [movie.id, movie.slug, movie.title, movie.isPremium]);

  useEffect(() => {
    let cancelled = false;
    setActionMsg(null);
    api
      .getCatalogAccess('movie', movie.id)
      .then((res) => {
        if (!cancelled) setAccess(res.access);
      })
      .catch(() => {
        if (!cancelled) setAccess(null);
      });
    return () => {
      cancelled = true;
    };
  }, [movie.id, isPremiumViewer, isAuthenticated, syncVersion]);

  const combinedStills = React.useMemo(() => {
    const map = new Map<string, (typeof movie.gallery)[number]>();
    for (const s of [...(movie.screenshots || []), ...(movie.gallery || [])]) {
      if (s?.url && !map.has(s.url)) {
        map.set(s.url, s);
      }
    }
    return Array.from(map.values());
  }, [movie.screenshots, movie.gallery]);

  const relatedMovies = allMovies.filter(
    (m) =>
      m.id !== movie.id &&
      (m.status || 'published') === 'published' &&
      m.isPublished !== false &&
      !m.deletedAt,
  );
  const relatedSeries =
    allSeries.find((s) => s.genres.some((g) => movie.genres.includes(g))) || allSeries[0];

  const freeMaxRes = React.useMemo(() => {
    const freeList = (access?.resolutions || [])
      .filter((r) => r.watchAccessRule === 'free')
      .map((r) => r.resolution);
    return freeList.length > 0 ? freeList[freeList.length - 1] : null;
  }, [access]);

  const handleDownload = async (resolution: VideoResolution, sourceId?: string) => {
    setActionMsg(null);
    setDownloadingRes(resolution);
    try {
      const res = await api.authorizeDownload({
        targetType: 'movie',
        targetId: movie.id,
        resolution,
        sourceId,
      });
      if (res.isExternal) {
        window.open(res.downloadUrl, '_blank', 'noopener,noreferrer');
      } else {
        const link = document.createElement('a');
        link.href = res.downloadUrl;
        link.download = res.fileName;
        document.body.appendChild(link);
        link.click();
        link.remove();
      }
      setActionMsg({ text: `Download started: ${res.fileName} (${resolution} · ${res.fileSizeLabel})` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Download unavailable.';
      setActionMsg({ text: msg, isError: true });
      const status = (err as { status?: number }).status;
      if (status === 401 && onRequireAuth) {
        onRequireAuth();
      } else if (status === 403 && onOpenPlans && msg.toLowerCase().includes('premium')) {
        onOpenPlans();
      }
    } finally {
      setDownloadingRes(null);
    }
  };

  const watchPageHref = `/watch/${encodeURIComponent(movie.slug || movie.id)}`;
  const downloadPageHref = `/download/${encodeURIComponent(movie.slug || movie.id)}`;

  const trailerUrl = movie.trailerUrl || access?.trailerUrl;

  return (
    <main className="flex-1">
      {/* Hero Backdrop Showcase */}
      <section className="relative bg-dark-surface-container-lowest border-b border-dark-outline-variant overflow-hidden">
        <div className="absolute inset-0">
          <MediaImage
            src={movie.backdrop?.url || movie.poster?.url}
            alt={`${movie.title} cinematic skyline backdrop`}
            loading="eager"
            className="w-full h-full object-cover opacity-40"
            fallbackLabel=""
          />
          <div className="absolute inset-0 bg-gradient-to-t from-dark-surface via-dark-surface/80 to-dark-surface/30" />
        </div>

        <div className="relative max-w-7xl mx-auto px-gutter-md sm:px-gutter-lg py-gutter-xl sm:py-section grid grid-cols-1 md:grid-cols-12 gap-gutter-xl items-end">
          {/* Uploaded 2:3 Poster */}
          <div className="md:col-span-4 lg:col-span-3 max-w-[260px] md:max-w-none">
            <div className="aspect-[2/3] rounded-md bg-dark-surface-container border border-dark-outline-variant overflow-hidden">
              <MediaImage
                src={movie.poster?.url}
                alt={`${movie.title} official theatrical poster`}
                loading="eager"
                className="w-full h-full object-cover"
                fallbackLabel="Poster Unavailable"
              />
            </div>
          </div>

          {/* Movie Metadata & Actions */}
          <div className="md:col-span-8 lg:col-span-9 flex flex-col gap-gutter-md">
            <div className="flex flex-wrap items-center gap-gutter-sm">
              {isPreviewMode && (
                <span className="px-2 py-0.5 rounded-sm bg-accent-gold/20 text-accent-gold border border-accent-gold/50 font-label text-label-md">
                  Staff Preview ({movie.status || 'draft'})
                </span>
              )}
              <span className="px-2 py-0.5 rounded-sm bg-dark-primary-container text-dark-on-primary-container font-label text-label-md">
                {movie.cardBadge}
              </span>
              {movie.ageRating && (
                <span className="px-2 py-0.5 rounded-sm bg-dark-surface-container text-dark-on-surface border border-dark-outline-variant font-label text-label-md">
                  {movie.ageRating}
                </span>
              )}
              {freeMaxRes && (
                <span className="px-2 py-0.5 rounded-sm bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-label text-label-md">
                  Free up to {freeMaxRes}
                </span>
              )}
              {movie.isPremium && (
                <span className="px-2 py-0.5 rounded-sm bg-accent-gold/20 text-accent-gold border border-accent-gold/40 font-label text-label-md">
                  Premium
                </span>
              )}
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-dark-surface-container-lowest/90 text-dark-on-surface border border-dark-outline-variant font-label text-label-md tabular-nums">
                <span
                  className="material-symbols-outlined text-label-md text-accent-gold"
                  style={{ fontVariationSettings: "'FILL' 1" }}
                  aria-hidden="true"
                >
                  star
                </span>
                {movie.imdbRating || movie.rating} IMDb
              </span>
              <span className="font-label text-label-md text-dark-on-surface-variant tabular-nums">
                {[movie.year, movie.duration, movie.languages].filter(Boolean).join(' · ')}
              </span>
            </div>

            <div>
              <h1 className="font-display text-display-lg-mobile sm:text-display-lg text-dark-on-surface text-balance">
                {movie.title}
              </h1>
              {movie.originalTitle && movie.originalTitle !== movie.title && (
                <p className="font-body text-body-sm text-dark-on-surface-variant mt-0.5">
                  Original Title: {movie.originalTitle}
                </p>
              )}
            </div>

            <p className="font-body text-body-lg text-dark-on-surface-variant max-w-prose text-pretty">
              {movie.synopsis}
            </p>

            {/* Production & Cast Metadata Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-gutter-lg gap-y-1.5 text-body-sm border-t border-dark-outline-variant/60 pt-gutter-sm">
              <div>
                <span className="text-dark-on-surface-variant">Genres: </span>
                <span className="text-dark-on-surface">{movie.genres.join(', ')}</span>
              </div>
              {movie.director && (
                <div>
                  <span className="text-dark-on-surface-variant">Director: </span>
                  <span className="text-dark-on-surface">{movie.director}</span>
                </div>
              )}
              {movie.categoryName && (
                <div>
                  <span className="text-dark-on-surface-variant">Category: </span>
                  <span className="text-dark-on-surface">{movie.categoryName}</span>
                </div>
              )}
              {movie.countryOfOrigin && (
                <div>
                  <span className="text-dark-on-surface-variant">Country: </span>
                  <span className="text-dark-on-surface">{movie.countryOfOrigin}</span>
                </div>
              )}
              {movie.productionCompany && (
                <div>
                  <span className="text-dark-on-surface-variant">Studio: </span>
                  <span className="text-dark-on-surface">{movie.productionCompany}</span>
                </div>
              )}
              {movie.subtitleLanguages && (
                <div>
                  <span className="text-dark-on-surface-variant">Subtitles: </span>
                  <span className="text-dark-on-surface">{movie.subtitleLanguages}</span>
                </div>
              )}
              {movie.metadataVerification && (
                <div className="sm:col-span-2 lg:col-span-3 text-label-sm text-dark-on-surface-variant">
                  Catalog Note: {movie.metadataVerification}
                </div>
              )}
            </div>

            {movie.cast && movie.cast.length > 0 && (
              <div className="text-body-sm text-dark-on-surface-variant">
                <span className="text-dark-on-surface font-medium">Cast: </span>
                {movie.cast
                  .map((c) => (c.characterName ? `${c.actorName} (${c.characterName})` : c.actorName))
                  .join(' · ')}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-gutter-sm pt-gutter-xs">
              <a
                href={watchPageHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() =>
                  trackCinaStarEvent('watch_movie_click', {
                    movie_slug: movie.slug || movie.id,
                    movie_title: movie.title,
                  })
                }
                className="inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-2.5 rounded bg-dark-primary text-dark-on-primary font-label hover:bg-dark-primary-container hover:text-dark-on-primary-container transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary whitespace-nowrap shrink-0"
              >
                <span
                  className="material-symbols-outlined text-title-lg"
                  style={{ fontVariationSettings: "'FILL' 1" }}
                  aria-hidden="true"
                >
                  play_arrow
                </span>
                <span className="text-label-lg">
                  {access && access.resumePositionSec > 15 ? 'Resume Movie' : 'Watch Movie'}
                </span>
              </a>

              {movie.downloadsEnabled !== false && access?.downloadsEnabled !== false && (
                <a
                  href={downloadPageHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-2.5 rounded bg-dark-surface-container-high text-dark-on-surface border border-dark-outline-variant hover:border-dark-primary hover:text-dark-primary font-label transition-colors duration-state-change whitespace-nowrap shrink-0"
                >
                  <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                    download
                  </span>
                  <span className="text-label-lg">Download Movie</span>
                </a>
              )}

              {trailerUrl && (
                <button
                  type="button"
                  onClick={() =>
                    onPlaySession({
                      title: movie.title,
                      subtitle: `${movie.year} · Official Trailer`,
                      posterUrl: movie.backdrop?.url || movie.poster?.url,
                      quality: 'Trailer HD',
                      durationMinutes: 3,
                      trailerUrl,
                      isTrailerMode: true,
                    })
                  }
                  className="inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-2.5 rounded bg-dark-surface-container-high text-dark-on-surface border border-dark-outline-variant hover:border-dark-primary font-label whitespace-nowrap shrink-0"
                >
                  <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                    theaters
                  </span>
                  <span className="text-label-lg">Watch Trailer</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onToggleWatchlist(movie.id)}
                className={`inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-2.5 rounded border font-label transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary whitespace-nowrap shrink-0 ${
                  isSaved
                    ? 'bg-dark-primary-container/20 text-dark-primary border-dark-primary'
                    : 'bg-dark-surface-container-high text-dark-on-surface border-dark-outline-variant hover:border-dark-primary hover:text-dark-primary'
                }`}
              >
                <span
                  className="material-symbols-outlined text-title-lg"
                  style={isSaved ? { fontVariationSettings: "'FILL' 1" } : undefined}
                  aria-hidden="true"
                >
                  {isSaved ? 'bookmark_added' : 'bookmark_add'}
                </span>
                <span className="text-label-lg">
                  {isSaved ? 'In Watchlist' : 'Add to Watchlist'}
                </span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Multi-Resolution Streaming & Offline Downloads Panel */}
      {access && access.resolutions.length > 0 && (
        <section className="max-w-7xl mx-auto px-gutter-md sm:px-gutter-lg pt-gutter-xl flex flex-col gap-gutter-md">
          <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-headline text-title-lg text-dark-on-surface">
                  Available Resolutions &amp; Downloads
                </h2>
                <p className="font-body text-body-sm text-dark-on-surface-variant">
                  Stream online or download verified media tracks according to your account plan.
                </p>
              </div>
              {!isPremiumViewer && onOpenPlans && (
                <button
                  type="button"
                  onClick={onOpenPlans}
                  className="px-3 py-1.5 rounded bg-accent-gold/20 text-accent-gold border border-accent-gold/40 font-label text-label-sm"
                >
                  Unlock Premium 1080p / 4K
                </button>
              )}
            </div>

            {actionMsg && (
              <div
                className={`rounded px-3 py-2 text-body-sm border ${
                  actionMsg.isError
                    ? 'bg-dark-error-container text-dark-on-error-container border-dark-error/40'
                    : 'bg-dark-primary-container/25 text-dark-on-surface border-dark-primary/40'
                }`}
              >
                {actionMsg.text}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-gutter-sm">
              {access.resolutions.map((resItem) => (
                <div
                  key={resItem.sourceId || resItem.resolution}
                  className="rounded-md bg-dark-surface-container-lowest border border-dark-outline-variant p-gutter-sm flex flex-col justify-between gap-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-title text-title-md text-dark-primary tabular-nums">
                        {resItem.resolution} · {resItem.videoFormat.toUpperCase()}
                      </div>
                      <div className="font-body text-body-sm text-dark-on-surface-variant">
                        {resItem.sourceLabel} · {resItem.providerName} · {resItem.fileSizeLabel}
                      </div>
                      <div className="font-label text-label-sm text-dark-on-surface-variant">
                        {resItem.language} · {resItem.audioQuality}
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-sm font-label text-label-sm uppercase ${
                        resItem.watchAccessRule === 'free'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : 'bg-accent-gold/20 text-accent-gold'
                      }`}
                    >
                      {resItem.watchAccessRule}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    {resItem.watchAllowed ? (
                      <a
                        href={`${watchPageHref}?res=${encodeURIComponent(resItem.resolution)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 py-1.5 rounded font-label text-label-sm bg-dark-primary text-dark-on-primary text-center hover:bg-dark-primary-container"
                      >
                        Watch {resItem.resolution}
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (!isAuthenticated && onRequireAuth) onRequireAuth();
                          else if (onOpenPlans) onOpenPlans();
                        }}
                        className="flex-1 py-1.5 rounded font-label text-label-sm bg-dark-surface-container-high border border-accent-gold/40 text-accent-gold"
                      >
                        Unlock Stream
                      </button>
                    )}

                    {access.downloadsEnabled && resItem.downloadAccessRule !== 'disabled' && resItem.hasDownloadUrl && (
                      <button
                        type="button"
                        disabled={downloadingRes === resItem.resolution}
                        onClick={() => {
                          if (!resItem.downloadAllowed) {
                            if (!isAuthenticated && onRequireAuth) onRequireAuth();
                            else if (onOpenPlans) onOpenPlans();
                            return;
                          }
                          handleDownload(resItem.resolution, resItem.sourceId);
                        }}
                        className={`flex-1 py-1.5 rounded font-label text-label-sm border ${
                          resItem.downloadAllowed
                            ? 'bg-dark-surface-container border-dark-outline-variant text-dark-on-surface hover:border-dark-primary'
                            : 'bg-dark-surface-container border-accent-gold/40 text-accent-gold'
                        } disabled:opacity-50`}
                      >
                        {downloadingRes === resItem.resolution
                          ? 'Preparing...'
                          : resItem.downloadAllowed
                            ? `Download (${resItem.downloadAccessRule.toUpperCase()})`
                            : 'Premium DL'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Official Movie Screenshots & Still Frames Gallery */}
      <section className="max-w-7xl mx-auto px-gutter-md sm:px-gutter-lg py-gutter-xl flex flex-col gap-gutter-md">
        <div className="flex items-center justify-between gap-gutter-md">
          <div className="flex flex-col gap-0.5">
            <h2 className="font-headline text-headline-md text-dark-on-surface">
              Movie Screenshots &amp; Official Gallery
            </h2>
            <p className="font-body text-body-sm text-dark-on-surface-variant">
              Click any still frame for high-resolution lightbox inspection
            </p>
          </div>
          <span className="font-label text-label-md text-dark-on-surface-variant tabular-nums shrink-0">
            {combinedStills.length} {combinedStills.length === 1 ? 'Image' : 'Images'}
          </span>
        </div>

        {combinedStills.length === 0 ? (
          <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-xl text-center">
            <p className="font-body text-body-md text-dark-on-surface-variant">
              No screenshots uploaded yet for {movie.title}.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md items-stretch">
            {combinedStills.map((frame, index) => (
              <button
                key={`${frame.id}-${index}`}
                type="button"
                onClick={() => setLightboxIndex(index)}
                className="group text-left bg-dark-surface-container rounded-md border border-dark-outline-variant overflow-hidden hover:border-dark-primary transition-colors duration-poster-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary flex flex-col"
              >
                <div className="aspect-video w-full bg-dark-surface-container-lowest overflow-hidden">
                  <MediaImage
                    src={frame.url}
                    alt={frame.alt || `${movie.title} screenshot ${index + 1}`}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-poster-hover ease-poster-hover"
                    fallbackLabel="Still Unavailable"
                  />
                </div>
                <div className="p-gutter-sm flex items-center justify-between gap-gutter-sm w-full">
                  <div className="min-w-0 flex flex-col">
                    <span className="font-body text-body-sm text-dark-on-surface truncate">
                      {frame.title}
                    </span>
                    {frame.caption && (
                      <span className="font-body text-label-sm text-dark-on-surface-variant truncate">
                        {frame.caption}
                      </span>
                    )}
                  </div>
                  <span className="font-label text-label-md text-dark-primary shrink-0">
                    {frame.resolution}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      <AdSlot slot={detailAdSlot} isPremiumViewer={isPremiumViewer} />

      {/* Related Content Grid (PosterCard 2:3) */}
      <section className="max-w-7xl mx-auto px-gutter-md sm:px-gutter-lg pb-section flex flex-col gap-gutter-md">
        <h2 className="font-headline text-headline-md text-dark-on-surface">More Like This</h2>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-gutter-sm sm:gap-gutter-md items-stretch">
          {relatedSeries && (
            <SeriesPosterCard
              series={relatedSeries}
              isFollowed={followedSeriesIds.includes(relatedSeries.id)}
              onSelect={onSelectSeries}
            />
          )}
          {relatedMovies.slice(0, relatedSeries ? 3 : 4).map((related) => (
            <MoviePosterCard
              key={related.id}
              movie={related}
              inWatchlist={watchlistIds.includes(related.id)}
              onSelect={onSelectMovie}
            />
          ))}
        </div>
      </section>

      <LightboxModal
        images={combinedStills}
        activeIndex={lightboxIndex}
        onClose={() => setLightboxIndex(null)}
        onChangeIndex={(next) => setLightboxIndex(next)}
      />
    </main>
  );
};
