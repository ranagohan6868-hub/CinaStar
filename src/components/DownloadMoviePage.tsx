import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import { AppRoute } from '../types/catalog';
import {
  AuthUser,
  CatalogAccessSummary,
  CatalogMovie,
  CatalogSeries,
  ResolvedSourceAccess,
} from '../types/platform';
import { MediaImage } from './MediaImage';

interface DownloadMoviePageProps {
  slug: string;
  targetType: 'movie' | 'series';
  episodeCode?: string;
  movies: CatalogMovie[];
  series: CatalogSeries[];
  authUser: AuthUser | null;
  syncVersion: number;
  onRequireAuth: () => void;
  onOpenPlans: () => void;
  onNavigate: (route: AppRoute) => void;
}

export const DownloadMoviePage: React.FC<DownloadMoviePageProps> = ({
  slug,
  targetType,
  episodeCode,
  movies,
  series,
  authUser,
  syncVersion,
  onRequireAuth,
  onOpenPlans,
  onNavigate,
}) => {
  const [fetchedMovie, setFetchedMovie] = useState<CatalogMovie | null>(null);
  const [access, setAccess] = useState<CatalogAccessSummary | null>(null);
  const [selectedEp, setSelectedEp] = useState<string>(episodeCode || '');
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [downloadingSourceId, setDownloadingSourceId] = useState<string | null>(null);
  const [downloadStatus, setDownloadStatus] = useState<{
    text: string;
    directUrl?: string;
    fileName?: string;
    isExternal?: boolean;
    isError?: boolean;
  } | null>(null);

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

  const effectiveEpisodeCode = useMemo(() => {
    if (targetType !== 'series') return undefined;
    if (selectedEp) return selectedEp;
    if (episodeCode) return episodeCode;
    return matchedSeries?.seasons[0]?.episodes[0]?.code;
  }, [targetType, selectedEp, episodeCode, matchedSeries]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setNotFound(false);

    if (targetType === 'movie') {
      api
        .getMovieBySlug(slug)
        .then((res) => {
          if (!cancelled) setFetchedMovie(res.movie);
        })
        .catch(() => {
          // fallback to access lookup
        });
    }

    api
      .getCatalogAccess(targetType, slug, effectiveEpisodeCode)
      .then((res) => {
        if (!cancelled) {
          setAccess(res.access);
          setNotFound(false);
        }
      })
      .catch(() => {
        if (!cancelled) setNotFound(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [slug, targetType, effectiveEpisodeCode, syncVersion, authUser?.id]);

  const handleTriggerDownload = async (item: ResolvedSourceAccess) => {
    setDownloadStatus(null);
    setDownloadingSourceId(item.sourceId);
    try {
      const targetId = access?.targetId || matchedMovie?.id || matchedSeries?.id || slug;
      const res = await api.authorizeDownload({
        targetType,
        targetId,
        episodeCode: effectiveEpisodeCode || null,
        resolution: item.resolution,
        sourceId: item.sourceId,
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

      setDownloadStatus({
        text: `Download ready: ${res.fileName} (${res.resolution} · ${res.fileSizeLabel})`,
        directUrl: res.downloadUrl,
        fileName: res.fileName,
        isExternal: res.isExternal,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start download.';
      setDownloadStatus({ text: msg, isError: true });
      const status = (err as { status?: number }).status;
      if (status === 401) onRequireAuth();
      else if (status === 403 && msg.toLowerCase().includes('premium')) onOpenPlans();
    } finally {
      setDownloadingSourceId(null);
    }
  };

  const title =
    targetType === 'series'
      ? `${matchedSeries?.title || access?.title || slug}${effectiveEpisodeCode ? ` · ${effectiveEpisodeCode}` : ''}`
      : matchedMovie?.title || access?.title || slug;

  const poster =
    matchedMovie?.poster?.url ||
    matchedSeries?.poster?.url ||
    access?.posterUrl ||
    matchedMovie?.backdrop?.url ||
    matchedSeries?.backdrop?.url ||
    access?.backdropUrl;

  const detailRoute: AppRoute =
    targetType === 'series'
      ? { type: 'series-detail', seriesId: matchedSeries?.slug || slug }
      : { type: 'movie-detail', movieId: matchedMovie?.slug || slug };

  const detailHref =
    targetType === 'series'
      ? `/series/${encodeURIComponent(matchedSeries?.slug || slug)}`
      : `/movie/${encodeURIComponent(matchedMovie?.slug || slug)}`;

  const watchHref =
    targetType === 'series'
      ? `/watch/${encodeURIComponent(matchedSeries?.slug || slug)}?type=series${effectiveEpisodeCode ? `&ep=${encodeURIComponent(effectiveEpisodeCode)}` : ''}`
      : `/watch/${encodeURIComponent(matchedMovie?.slug || slug)}`;

  if (notFound && !loading && !access) {
    return (
      <main className="flex-1 max-w-7xl w-full mx-auto px-gutter-md sm:px-gutter-lg py-section flex flex-col items-center justify-center text-center gap-gutter-md">
        <span className="material-symbols-outlined text-5xl text-dark-on-surface-variant" aria-hidden="true">
          cloud_off
        </span>
        <h1 className="font-headline text-headline-lg text-dark-on-surface">Download Unavailable</h1>
        <p className="font-body text-body-md text-dark-on-surface-variant max-w-md">
          The requested title could not be found or has no active catalog record.
        </p>
        <button
          type="button"
          onClick={() => onNavigate({ type: 'public-home' })}
          className="px-gutter-lg py-2.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-lg"
        >
          Return Home
        </button>
      </main>
    );
  }

  return (
    <main className="flex-1 max-w-6xl w-full mx-auto px-gutter-md sm:px-gutter-lg py-gutter-lg pb-section flex flex-col gap-gutter-lg">
      {/* Breadcrumb Bar */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
        <div className="flex items-center gap-2 text-body-sm text-dark-on-surface-variant">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate({ type: 'public-home' });
            }}
            className="hover:text-dark-primary"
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
            className="hover:text-dark-primary truncate max-w-[220px]"
          >
            {matchedMovie?.title || matchedSeries?.title || access?.title || slug}
          </a>
          <span aria-hidden="true">/</span>
          <span className="text-dark-on-surface font-medium">Download</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={watchHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm hover:bg-dark-primary-container"
          >
            <span className="material-symbols-outlined text-title-sm" aria-hidden="true">
              play_arrow
            </span>
            Watch Online
          </a>
          <a
            href={detailHref}
            onClick={(e) => {
              e.preventDefault();
              onNavigate(detailRoute);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-dark-surface-container border border-dark-outline-variant hover:border-dark-primary font-label text-label-sm"
          >
            Back to Details
          </a>
        </div>
      </div>

      {/* Movie / Series Summary Header */}
      <section className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md sm:p-gutter-lg flex flex-col sm:flex-row gap-gutter-md items-start">
        <div className="w-28 sm:w-32 aspect-[2/3] rounded-md overflow-hidden bg-dark-surface-container-lowest border border-dark-outline-variant shrink-0">
          <MediaImage src={poster} alt={title} className="w-full h-full object-cover" fallbackLabel="Poster" />
        </div>
        <div className="flex-1 flex flex-col gap-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2 py-0.5 rounded-sm bg-dark-primary-container text-dark-on-primary-container font-label text-label-sm">
              Download Center
            </span>
            {(matchedMovie?.year || access?.year) && (
              <span className="font-label text-label-sm text-dark-on-surface-variant tabular-nums">
                {matchedMovie?.year || access?.year}
                {matchedMovie?.duration || access?.duration ? ` · ${matchedMovie?.duration || access?.duration}` : ''}
              </span>
            )}
          </div>
          <h1 className="font-display text-display-md sm:text-headline-lg text-dark-on-surface">
            Download {title}
          </h1>
          <p className="font-body text-body-sm text-dark-on-surface-variant max-w-prose">
            Select a verified resolution and server track below. Only attached media files permitted for your account tier can be downloaded.
          </p>

          {/* Series Episode Selector */}
          {targetType === 'series' && matchedSeries && matchedSeries.seasons.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <label htmlFor="dl-episode-select" className="font-label text-label-sm text-dark-on-surface-variant">
                Episode:
              </label>
              <select
                id="dl-episode-select"
                value={effectiveEpisodeCode || ''}
                onChange={(e) => setSelectedEp(e.target.value)}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-1.5 text-body-sm"
              >
                {matchedSeries.seasons.flatMap((sn) =>
                  sn.episodes.map((ep) => (
                    <option key={ep.id} value={ep.code}>
                      {sn.label} · {ep.code} — {ep.title}
                    </option>
                  )),
                )}
              </select>
            </div>
          )}
        </div>
      </section>

      {/* Download Status / Direct Fallback Banner */}
      {downloadStatus && (
        <div
          className={`rounded-lg p-gutter-md border flex flex-wrap items-center justify-between gap-2 ${
            downloadStatus.isError
              ? 'bg-dark-error-container text-dark-on-error-container border-dark-error/40'
              : 'bg-dark-primary-container/20 text-dark-on-surface border-dark-primary/40'
          }`}
        >
          <span className="font-body text-body-sm">{downloadStatus.text}</span>
          {downloadStatus.directUrl && !downloadStatus.isError && (
            <a
              href={downloadStatus.directUrl}
              download={downloadStatus.isExternal ? undefined : downloadStatus.fileName}
              target={downloadStatus.isExternal ? '_blank' : undefined}
              rel={downloadStatus.isExternal ? 'noopener noreferrer' : undefined}
              className="px-3 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
            >
              Direct Download Link
            </a>
          )}
        </div>
      )}

      {/* Download Sources List */}
      <section className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md sm:p-gutter-lg flex flex-col gap-gutter-md">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-headline text-title-lg text-dark-on-surface">
            Available Resolutions &amp; Files
          </h2>
          {access && (
            <span className="font-label text-label-sm text-dark-on-surface-variant tabular-nums">
              {access.resolutions.length} {access.resolutions.length === 1 ? 'source' : 'sources'} attached
            </span>
          )}
        </div>

        {loading ? (
          <div className="py-gutter-xl flex flex-col items-center gap-2 text-dark-on-surface-variant">
            <div className="w-8 h-8 rounded-full border-2 border-dark-primary border-t-transparent animate-spin" />
            <span className="font-label text-label-sm">Checking verified download tracks...</span>
          </div>
        ) : !access || access.resolutions.length === 0 ? (
          <div className="rounded-md bg-dark-surface-container-lowest border border-dark-outline-variant p-gutter-xl text-center flex flex-col items-center gap-2">
            <span className="material-symbols-outlined text-3xl text-dark-on-surface-variant" aria-hidden="true">
              folder_off
            </span>
            <p className="font-title text-title-md text-dark-on-surface">No Downloadable Video Files Attached</p>
            <p className="font-body text-body-sm text-dark-on-surface-variant max-w-md">
              An administrator has not uploaded or linked downloadable video resolutions for this title yet.
            </p>
          </div>
        ) : !access.downloadsEnabled ? (
          <div className="rounded-md bg-dark-surface-container-lowest border border-dark-outline-variant p-gutter-lg text-center">
            <p className="font-title text-title-md text-dark-on-surface">Offline Downloads Disabled</p>
            <p className="font-body text-body-sm text-dark-on-surface-variant mt-1">
              Downloads are currently turned off for this title by an administrator.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-sm">
            {access.resolutions.map((item) => {
              const isBusy = downloadingSourceId === item.sourceId;
              const disabledByRule = item.downloadAccessRule === 'disabled';

              return (
                <div
                  key={item.sourceId}
                  className="rounded-md bg-dark-surface-container-lowest border border-dark-outline-variant p-gutter-md flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-title text-title-lg text-dark-primary tabular-nums">
                          {item.resolution}
                        </span>
                        <span className="px-2 py-0.5 rounded-sm bg-dark-surface-container border border-dark-outline-variant font-label text-label-sm uppercase">
                          {item.videoFormat}
                        </span>
                        <span className="font-label text-label-sm text-dark-on-surface-variant tabular-nums">
                          {item.fileSizeLabel}
                        </span>
                      </div>
                      <div className="font-body text-body-sm text-dark-on-surface mt-1">
                        {item.sourceLabel} · {item.providerName}
                      </div>
                      <div className="font-label text-label-sm text-dark-on-surface-variant mt-0.5">
                        {item.language} · {item.audioQuality}
                      </div>
                    </div>

                    <span
                      className={`px-2 py-0.5 rounded-sm font-label text-label-sm uppercase shrink-0 ${
                        item.downloadAccessRule === 'free'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : item.downloadAccessRule === 'premium'
                            ? 'bg-accent-gold/20 text-accent-gold'
                            : 'bg-dark-surface-container text-dark-on-surface-variant'
                      }`}
                    >
                      {item.downloadAccessRule}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    {disabledByRule ? (
                      <span className="w-full py-2 px-3 rounded bg-dark-surface-container text-dark-on-surface-variant font-label text-label-sm text-center">
                        Download Disabled
                      </span>
                    ) : !item.hasDownloadUrl ? (
                      <a
                        href={`${watchHref}${watchHref.includes('?') ? '&' : '?'}res=${encodeURIComponent(item.resolution)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full py-2 px-3 rounded bg-dark-surface-container border border-dark-outline-variant text-dark-on-surface hover:border-dark-primary font-label text-label-sm text-center"
                      >
                        Stream Only (Open Player)
                      </a>
                    ) : item.downloadAllowed ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleTriggerDownload(item)}
                        className="w-full py-2 px-4 rounded bg-dark-primary text-dark-on-primary hover:bg-dark-primary-container font-label text-label-md inline-flex items-center justify-center gap-2 disabled:opacity-50"
                      >
                        <span className="material-symbols-outlined text-title-sm" aria-hidden="true">
                          download
                        </span>
                        {isBusy ? 'Preparing Download...' : `Download ${item.resolution} (${item.fileSizeLabel})`}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (!authUser) onRequireAuth();
                          else onOpenPlans();
                        }}
                        className="w-full py-2 px-4 rounded bg-dark-surface-container border border-accent-gold/50 text-accent-gold hover:bg-accent-gold/10 font-label text-label-md"
                      >
                        {authUser ? `Upgrade to Download (${item.resolution})` : `Sign In to Download (${item.resolution})`}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
};
