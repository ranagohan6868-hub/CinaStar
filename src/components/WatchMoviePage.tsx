import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import { AppRoute } from '../types/catalog';
import {
  AuthUser,
  CatalogAccessSummary,
  CatalogMovie,
  CatalogSeries,
  VideoResolution,
} from '../types/platform';
import { CinaStarVideoPlayer, PlayerEpisodeRef } from './CinaStarVideoPlayer';
import { MediaImage } from './MediaImage';

interface WatchMoviePageProps {
  slug: string;
  targetType: 'movie' | 'series';
  episodeCode?: string;
  initialResolution?: VideoResolution | null;
  movies: CatalogMovie[];
  series: CatalogSeries[];
  authUser: AuthUser | null;
  syncVersion: number;
  onRequireAuth: () => void;
  onOpenPlans: () => void;
  onNavigate: (route: AppRoute) => void;
  onSwitchEpisode: (episodeCode: string) => void;
}

export const WatchMoviePage: React.FC<WatchMoviePageProps> = ({
  slug,
  targetType,
  episodeCode,
  initialResolution = null,
  movies,
  series,
  authUser,
  syncVersion,
  onRequireAuth,
  onOpenPlans,
  onNavigate,
  onSwitchEpisode,
}) => {
  const [fetchedMovie, setFetchedMovie] = useState<CatalogMovie | null>(null);
  const [accessMeta, setAccessMeta] = useState<CatalogAccessSummary | null>(null);
  const [notFound, setNotFound] = useState(false);

  const matchedMovie = useMemo(
    () =>
      targetType === 'movie'
        ? movies.find((m) => m.id === slug || m.slug === slug) || fetchedMovie
        : null,
    [targetType, movies, slug, fetchedMovie],
  );

  const matchedSeries = useMemo(
    () =>
      targetType === 'series'
        ? series.find((s) => s.id === slug || s.slug === slug) || null
        : null,
    [targetType, series, slug],
  );

  const activeSeasonAndEpisode = useMemo(() => {
    if (!matchedSeries) return { season: null, episode: null, allEpisodes: [] as PlayerEpisodeRef[] };
    for (const sn of matchedSeries.seasons) {
      const ep = episodeCode
        ? sn.episodes.find((e) => e.code.toLowerCase() === episodeCode.toLowerCase())
        : sn.episodes[0];
      if (ep) {
        return {
          season: sn,
          episode: ep,
          allEpisodes: sn.episodes.map((item) => ({
            code: item.code,
            title: item.title,
            duration: item.duration,
            thumbnailUrl: item.thumbnail?.url || matchedSeries.backdrop?.url,
          })),
        };
      }
    }
    const firstSeason = matchedSeries.seasons[0] || null;
    return {
      season: firstSeason,
      episode: firstSeason?.episodes[0] || null,
      allEpisodes: (firstSeason?.episodes || []).map((item) => ({
        code: item.code,
        title: item.title,
        duration: item.duration,
        thumbnailUrl: item.thumbnail?.url || matchedSeries.backdrop?.url,
      })),
    };
  }, [matchedSeries, episodeCode]);

  const effectiveEpisodeCode =
    targetType === 'series' ? episodeCode || activeSeasonAndEpisode.episode?.code : undefined;

  useEffect(() => {
    let cancelled = false;
    setNotFound(false);

    if (targetType === 'movie') {
      api
        .getMovieBySlug(slug)
        .then((res) => {
          if (!cancelled) setFetchedMovie(res.movie);
        })
        .catch(() => {
          // Will rely on catalog access lookup below
        });
    }

    api
      .getCatalogAccess(targetType, slug, effectiveEpisodeCode)
      .then((res) => {
        if (!cancelled) {
          setAccessMeta(res.access);
          setNotFound(false);
        }
      })
      .catch(() => {
        if (!cancelled && !matchedMovie && !matchedSeries) {
          setNotFound(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [slug, targetType, effectiveEpisodeCode, syncVersion, authUser?.id, matchedMovie, matchedSeries]);

  const displayTitle =
    targetType === 'series'
      ? `${matchedSeries?.title || accessMeta?.title || slug}${effectiveEpisodeCode ? ` · ${effectiveEpisodeCode}` : ''}`
      : matchedMovie?.title || accessMeta?.title || slug;

  const displaySubtitle =
    targetType === 'series'
      ? activeSeasonAndEpisode.episode?.title || matchedSeries?.totalSeasonsLabel || ''
      : [
          matchedMovie?.year || accessMeta?.year,
          matchedMovie?.duration || accessMeta?.duration,
          matchedMovie?.languages || accessMeta?.languages,
        ]
          .filter(Boolean)
          .join(' · ');

  const displayPoster =
    targetType === 'series'
      ? activeSeasonAndEpisode.episode?.thumbnail?.url ||
        matchedSeries?.backdrop?.url ||
        matchedSeries?.poster?.url ||
        accessMeta?.backdropUrl ||
        accessMeta?.posterUrl
      : matchedMovie?.backdrop?.url ||
        matchedMovie?.poster?.url ||
        accessMeta?.backdropUrl ||
        accessMeta?.posterUrl;

  const detailRoute: AppRoute =
    targetType === 'series'
      ? { type: 'series-detail', seriesId: matchedSeries?.slug || slug }
      : { type: 'movie-detail', movieId: matchedMovie?.slug || slug };

  const detailHref =
    targetType === 'series'
      ? `/series/${encodeURIComponent(matchedSeries?.slug || slug)}`
      : `/movie/${encodeURIComponent(matchedMovie?.slug || slug)}`;

  const downloadHref =
    targetType === 'series'
      ? `/download/${encodeURIComponent(matchedSeries?.slug || slug)}?type=series${effectiveEpisodeCode ? `&ep=${encodeURIComponent(effectiveEpisodeCode)}` : ''}`
      : `/download/${encodeURIComponent(matchedMovie?.slug || slug)}`;

  if (notFound && !matchedMovie && !matchedSeries && !accessMeta) {
    return (
      <main className="flex-1 max-w-7xl w-full mx-auto px-gutter-md sm:px-gutter-lg py-section flex flex-col items-center justify-center text-center gap-gutter-md">
        <span className="material-symbols-outlined text-5xl text-dark-on-surface-variant" aria-hidden="true">
          movie_off
        </span>
        <h1 className="font-headline text-headline-lg text-dark-on-surface">Title Unavailable</h1>
        <p className="font-body text-body-md text-dark-on-surface-variant max-w-md">
          The requested movie or episode could not be found or is no longer published.
        </p>
        <button
          type="button"
          onClick={() => onNavigate({ type: 'public-home' })}
          className="px-gutter-lg py-2.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-lg"
        >
          Browse Catalog
        </button>
      </main>
    );
  }

  const resolvedSynopsis =
    targetType === 'series'
      ? activeSeasonAndEpisode.episode?.synopsis || matchedSeries?.synopsis || accessMeta?.synopsis || ''
      : matchedMovie?.synopsis || accessMeta?.synopsis || '';

  return (
    <main className="flex-1 flex flex-col gap-gutter-lg pb-section pt-gutter-md">
      {/* Top Breadcrumb & Navigation Bar */}
      <div className="max-w-7xl w-full mx-auto px-gutter-md sm:px-gutter-lg flex flex-wrap items-center justify-between gap-gutter-sm">
        <div className="flex flex-wrap items-center gap-2 text-body-sm text-dark-on-surface-variant">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate({ type: 'public-home' });
            }}
            className="hover:text-dark-primary transition-colors"
          >
            Home
          </a>
          <span aria-hidden="true">/</span>
          <a
            href={detailHref}
            onClick={(e) => {
              e.preventDefault();
              onNavigate(detailRoute);
            }}
            className="hover:text-dark-primary transition-colors truncate max-w-[220px]"
          >
            {matchedMovie?.title || matchedSeries?.title || accessMeta?.title || slug}
          </a>
          <span aria-hidden="true">/</span>
          <span className="text-dark-on-surface font-medium">Watch</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={detailHref}
            onClick={(e) => {
              e.preventDefault();
              onNavigate(detailRoute);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-dark-surface-container border border-dark-outline-variant hover:border-dark-primary font-label text-label-sm text-dark-on-surface"
          >
            <span className="material-symbols-outlined text-title-sm" aria-hidden="true">
              arrow_back
            </span>
            Details
          </a>
          {accessMeta?.downloadsEnabled !== false && (
            <a
              href={downloadHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-dark-primary text-dark-on-primary hover:bg-dark-primary-container font-label text-label-sm"
            >
              <span className="material-symbols-outlined text-title-sm" aria-hidden="true">
                download
              </span>
              Download Options
            </a>
          )}
        </div>
      </div>

      {/* Dedicated Full-Width Video Player */}
      <section className="max-w-7xl w-full mx-auto px-gutter-md sm:px-gutter-lg">
        <CinaStarVideoPlayer
          title={displayTitle}
          subtitle={displaySubtitle}
          posterUrl={displayPoster}
          targetType={targetType}
          targetId={accessMeta?.targetId || matchedMovie?.id || matchedSeries?.id || slug}
          episodeCode={effectiveEpisodeCode}
          initialResolution={initialResolution}
          defaultSubtitles={authUser?.subtitlesDefault ?? true}
          isAuthenticated={Boolean(authUser)}
          syncVersion={syncVersion}
          autoplayNext={matchedSeries?.autoplayNext !== false}
          episodes={activeSeasonAndEpisode.allEpisodes}
          downloadHref={accessMeta?.downloadsEnabled !== false ? downloadHref : undefined}
          onAccessLoaded={setAccessMeta}
          onSwitchEpisode={targetType === 'series' ? onSwitchEpisode : undefined}
          onUpgradeRequired={() => {
            if (!authUser) onRequireAuth();
            else onOpenPlans();
          }}
        />
      </section>

      {/* Series Episode Switcher (when watching a series) */}
      {targetType === 'series' && matchedSeries && matchedSeries.seasons.length > 0 && (
        <section className="max-w-7xl w-full mx-auto px-gutter-md sm:px-gutter-lg flex flex-col gap-gutter-sm">
          <h2 className="font-headline text-title-lg text-dark-on-surface">Episodes</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-gutter-sm">
            {matchedSeries.seasons.flatMap((sn) =>
              sn.episodes.map((ep) => {
                const isCurrent = ep.code === effectiveEpisodeCode;
                return (
                  <button
                    key={ep.id}
                    type="button"
                    onClick={() => onSwitchEpisode(ep.code)}
                    className={`text-left rounded-md border p-gutter-sm flex items-center gap-3 transition-colors ${
                      isCurrent
                        ? 'bg-dark-primary-container/20 border-dark-primary'
                        : 'bg-dark-surface-container border-dark-outline-variant hover:border-dark-primary'
                    }`}
                  >
                    <div className="w-20 aspect-video rounded bg-dark-surface-container-lowest overflow-hidden shrink-0">
                      <MediaImage
                        src={ep.thumbnail?.url || matchedSeries.backdrop?.url}
                        alt={`${ep.code} thumbnail`}
                        className="w-full h-full object-cover"
                        fallbackLabel=""
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-label text-label-sm text-dark-primary">
                        {ep.code} · {ep.duration}
                      </div>
                      <div className="font-title text-title-sm text-dark-on-surface truncate">
                        {ep.title}
                      </div>
                    </div>
                  </button>
                );
              }),
            )}
          </div>
        </section>
      )}

      {/* Title Information & Synopsis Card */}
      <section className="max-w-7xl w-full mx-auto px-gutter-md sm:px-gutter-lg">
        <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md sm:p-gutter-lg grid grid-cols-1 md:grid-cols-12 gap-gutter-lg items-start">
          {(matchedMovie?.poster?.url || matchedSeries?.poster?.url || accessMeta?.posterUrl) && (
            <div className="md:col-span-3 lg:col-span-2 max-w-[160px]">
              <div className="aspect-[2/3] rounded-md overflow-hidden border border-dark-outline-variant bg-dark-surface-container-lowest">
                <MediaImage
                  src={matchedMovie?.poster?.url || matchedSeries?.poster?.url || accessMeta?.posterUrl}
                  alt={displayTitle}
                  className="w-full h-full object-cover"
                  fallbackLabel="Poster"
                />
              </div>
            </div>
          )}

          <div className="md:col-span-9 lg:col-span-10 flex flex-col gap-gutter-sm">
            <div className="flex flex-wrap items-center gap-2">
              {(matchedMovie?.cardBadge || matchedSeries?.cardBadge) && (
                <span className="px-2 py-0.5 rounded-sm bg-dark-primary-container text-dark-on-primary-container font-label text-label-sm">
                  {matchedMovie?.cardBadge || matchedSeries?.cardBadge}
                </span>
              )}
              {(matchedMovie?.rating || matchedSeries?.rating || accessMeta?.rating) && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm tabular-nums">
                  <span
                    className="material-symbols-outlined text-label-md text-accent-gold"
                    style={{ fontVariationSettings: "'FILL' 1" }}
                    aria-hidden="true"
                  >
                    star
                  </span>
                  {matchedMovie?.imdbRating || matchedMovie?.rating || matchedSeries?.rating || accessMeta?.rating} IMDb
                </span>
              )}
              {displaySubtitle && (
                <span className="font-label text-label-sm text-dark-on-surface-variant">
                  {displaySubtitle}
                </span>
              )}
            </div>

            <h1 className="font-display text-display-md sm:text-headline-lg text-dark-on-surface">
              {displayTitle}
            </h1>

            {resolvedSynopsis && (
              <p className="font-body text-body-md text-dark-on-surface-variant max-w-prose">
                {resolvedSynopsis}
              </p>
            )}

            {(matchedMovie?.genres?.length || matchedSeries?.genres?.length) ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-body-sm pt-1">
                <div>
                  <span className="text-dark-on-surface-variant">Genres: </span>
                  <span className="text-dark-on-surface">
                    {(matchedMovie?.genres || matchedSeries?.genres || []).join(', ')}
                  </span>
                </div>
                {matchedMovie?.director && (
                  <div>
                    <span className="text-dark-on-surface-variant">Director: </span>
                    <span className="text-dark-on-surface">{matchedMovie.director}</span>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </section>
    </main>
  );
};
