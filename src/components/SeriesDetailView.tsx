import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import {
  AdSlotSetting,
  CatalogAccessSummary,
  CatalogSeries,
  VideoResolution,
} from '../types/platform';
import { AdSlot } from './AdSlot';
import { EpisodeCard } from './CatalogCards';
import { MediaImage } from './MediaImage';
import { PlayerEpisodeRef, PlayerSession } from './VideoPlayerModal';

interface SeriesDetailViewProps {
  series: CatalogSeries;
  allSeries: CatalogSeries[];
  followedSeriesIds: string[];
  episodesAdSlot?: AdSlotSetting;
  isPremiumViewer?: boolean;
  isAuthenticated?: boolean;
  syncVersion?: number;
  onRequireAuth?: () => void;
  onOpenPlans?: () => void;
  onToggleFollow: (seriesId: string) => void;
  onSelectSeries: (seriesId: string) => void;
  onPlaySession: (
    session: PlayerSession,
    target?: { type: 'movie' | 'series'; id: string; episodeCode?: string },
  ) => void;
}

export const SeriesDetailView: React.FC<SeriesDetailViewProps> = ({
  series,
  allSeries,
  followedSeriesIds,
  episodesAdSlot,
  isPremiumViewer = false,
  isAuthenticated = false,
  syncVersion = 0,
  onRequireAuth,
  onOpenPlans,
  onToggleFollow,
  onSelectSeries,
  onPlaySession,
}) => {
  const [activeSeasonId, setActiveSeasonId] = useState<string>(series.seasons[0]?.id || '');
  const [selectedEpCode, setSelectedEpCode] = useState<string>(
    series.seasons[0]?.episodes[0]?.code || '',
  );
  const [epAccess, setEpAccess] = useState<CatalogAccessSummary | null>(null);
  const [dlMessage, setDlMessage] = useState<{ text: string; isError?: boolean } | null>(null);

  useEffect(() => {
    const firstSeason = series.seasons[0];
    setActiveSeasonId(firstSeason?.id || '');
    setSelectedEpCode(firstSeason?.episodes[0]?.code || '');
  }, [series.id, series.seasons]);

  const activeSeason =
    series.seasons.find((s) => s.id === activeSeasonId) || series.seasons[0];
  const isFollowed = followedSeriesIds.includes(series.id);
  const firstEpisode = activeSeason?.episodes[0];

  const allSeasonEpisodeRefs: PlayerEpisodeRef[] = useMemo(
    () =>
      (activeSeason?.episodes || []).map((ep) => ({
        code: ep.code,
        title: ep.title,
        duration: ep.duration,
        thumbnailUrl: ep.thumbnail?.url || series.backdrop?.url,
      })),
    [activeSeason, series.backdrop?.url],
  );

  useEffect(() => {
    if (!selectedEpCode) {
      setEpAccess(null);
      return;
    }
    let cancelled = false;
    api
      .getCatalogAccess('series', series.id, selectedEpCode)
      .then((res) => {
        if (!cancelled) setEpAccess(res.access);
      })
      .catch(() => {
        if (!cancelled) setEpAccess(null);
      });
    return () => {
      cancelled = true;
    };
  }, [series.id, selectedEpCode, isPremiumViewer, isAuthenticated, syncVersion]);

  const handleEpisodeDownload = async (epCode: string, resolution: VideoResolution, sourceId?: string) => {
    setDlMessage(null);
    try {
      const res = await api.authorizeDownload({
        targetType: 'series',
        targetId: series.id,
        episodeCode: epCode,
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
      setDlMessage({ text: `Download started: ${epCode} (${resolution} · ${res.fileSizeLabel})` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Download unavailable.';
      setDlMessage({ text: msg, isError: true });
      const status = (err as { status?: number }).status;
      if (status === 401 && onRequireAuth) onRequireAuth();
      else if (status === 403 && onOpenPlans && msg.toLowerCase().includes('premium')) onOpenPlans();
    }
  };

  const seriesWatchHref = (epCode: string) =>
    `/watch/${encodeURIComponent(series.slug || series.id)}?type=series&ep=${encodeURIComponent(epCode)}`;
  const seriesDownloadHref = (epCode: string) =>
    `/download/${encodeURIComponent(series.slug || series.id)}?type=series&ep=${encodeURIComponent(epCode)}`;

  return (
    <main className="flex-1 flex flex-col gap-gutter-xl pb-section">
      {/* Series Hero Backdrop */}
      <section className="relative bg-dark-surface-container-lowest border-b border-dark-outline-variant overflow-hidden">
        <div className="absolute inset-0">
          <MediaImage
            src={series.backdrop?.url || series.poster?.url}
            alt={`${series.title} series backdrop`}
            loading="eager"
            className="w-full h-full object-cover opacity-35"
            fallbackLabel=""
          />
          <div className="absolute inset-0 bg-gradient-to-t from-dark-surface via-dark-surface/80 to-dark-surface/30" />
        </div>

        <div className="relative max-w-7xl mx-auto px-gutter-md sm:px-gutter-lg py-gutter-xl sm:py-section grid grid-cols-1 md:grid-cols-12 gap-gutter-xl items-end">
          <div className="md:col-span-4 lg:col-span-3 max-w-[260px] md:max-w-none">
            <div className="aspect-[2/3] rounded-md bg-dark-surface-container border border-dark-outline-variant overflow-hidden">
              <MediaImage
                src={series.poster?.url}
                alt={`${series.title} official series poster`}
                loading="eager"
                className="w-full h-full object-cover"
                fallbackLabel="Poster Unavailable"
              />
            </div>
          </div>

          <div className="md:col-span-8 lg:col-span-9 flex flex-col gap-gutter-md">
            <div className="flex flex-wrap items-center gap-gutter-sm">
              <span className="px-2 py-0.5 rounded-sm bg-dark-primary-container text-dark-on-primary-container font-label text-label-md">
                Web Series
              </span>
              {series.isPremium && (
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
                {series.rating} IMDb
              </span>
              <span className="px-2 py-0.5 rounded-sm bg-dark-surface-container text-dark-on-surface-variant border border-dark-outline-variant font-label text-label-md tabular-nums">
                {series.totalSeasonsLabel}
              </span>
              <span className="px-2 py-0.5 rounded-sm bg-dark-surface-container text-dark-on-surface-variant border border-dark-outline-variant font-label text-label-md">
                {series.qualityTier}
              </span>
            </div>

            <h1 className="font-display text-display-lg-mobile sm:text-display-lg text-dark-on-surface text-balance">
              {series.title}
            </h1>

            <p className="font-body text-body-lg text-dark-on-surface-variant max-w-prose text-pretty">
              {series.synopsis}
            </p>

            <div className="flex flex-wrap items-center gap-gutter-sm pt-gutter-xs">
              {firstEpisode && (
                <>
                  <a
                    href={seriesWatchHref(firstEpisode.code)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-2.5 rounded bg-dark-primary text-dark-on-primary font-label hover:bg-dark-primary-container hover:text-dark-on-primary-container transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary whitespace-nowrap shrink-0"
                  >
                    <span
                      className="material-symbols-outlined text-title-lg"
                      style={{ fontVariationSettings: "'FILL' 1" }}
                      aria-hidden="true"
                    >
                      play_arrow
                    </span>
                    <span className="text-label-lg">Watch {firstEpisode.code}</span>
                  </a>

                  <a
                    href={seriesDownloadHref(firstEpisode.code)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-2.5 rounded bg-dark-surface-container-high text-dark-on-surface border border-dark-outline-variant hover:border-dark-primary font-label whitespace-nowrap shrink-0"
                  >
                    <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                      download
                    </span>
                    <span className="text-label-lg">Download {firstEpisode.code}</span>
                  </a>
                </>
              )}

              {series.trailerUrl && (
                <button
                  type="button"
                  onClick={() =>
                    onPlaySession({
                      title: series.title,
                      subtitle: `${series.year} · Official Series Trailer`,
                      posterUrl: series.backdrop?.url || series.poster?.url,
                      quality: 'Trailer HD',
                      durationMinutes: 3,
                      trailerUrl: series.trailerUrl,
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
                onClick={() => onToggleFollow(series.id)}
                className={`inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-2.5 rounded border font-label transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary whitespace-nowrap shrink-0 ${
                  isFollowed
                    ? 'bg-dark-primary-container/20 text-dark-primary border-dark-primary'
                    : 'bg-dark-surface-container-high text-dark-on-surface border-dark-outline-variant hover:border-dark-primary hover:text-dark-primary'
                }`}
              >
                <span
                  className="material-symbols-outlined text-title-lg"
                  style={isFollowed ? { fontVariationSettings: "'FILL' 1" } : undefined}
                  aria-hidden="true"
                >
                  {isFollowed ? 'bookmark_added' : 'bookmark_add'}
                </span>
                <span className="text-label-lg">
                  {isFollowed ? 'Following Series' : 'Follow Series'}
                </span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Season Selector & Episodes */}
      {activeSeason && (
        <section className="max-w-7xl w-full mx-auto px-gutter-md sm:px-gutter-lg flex flex-col gap-gutter-lg">
          <div className="flex flex-wrap items-center justify-between gap-gutter-md">
            <div className="flex flex-wrap items-center gap-gutter-md">
              <h2 className="font-headline text-headline-md text-dark-on-surface">
                Seasons &amp; Episodes
              </h2>
              {allSeries.length > 1 && (
                <div className="flex items-center gap-2">
                  {allSeries.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => onSelectSeries(s.id)}
                      className={`px-2.5 py-1 rounded font-label text-label-sm border transition-colors ${
                        s.id === series.id
                          ? 'bg-dark-surface-container-high text-dark-primary border-dark-primary'
                          : 'bg-dark-surface-container-lowest text-dark-on-surface-variant border-dark-outline-variant hover:text-dark-on-surface'
                      }`}
                    >
                      {s.title}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div
              role="tablist"
              aria-label="Select season"
              className="inline-flex bg-dark-surface-container p-1 rounded-md border border-dark-outline-variant gap-1"
            >
              {series.seasons.map((season) => {
                const isSelected = season.id === activeSeason.id;
                return (
                  <button
                    key={season.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => {
                      setActiveSeasonId(season.id);
                      setSelectedEpCode(season.episodes[0]?.code || '');
                    }}
                    className={`px-gutter-md py-1.5 rounded font-label text-label-md transition-colors duration-state-change whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'bg-dark-primary text-dark-on-primary'
                        : 'text-dark-on-surface-variant hover:text-dark-on-surface'
                    }`}
                  >
                    {season.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Season Promotional Banner */}
          <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant overflow-hidden grid grid-cols-1 md:grid-cols-12 items-center">
            <div className="md:col-span-5 aspect-video bg-dark-surface-container-lowest">
              <MediaImage
                src={activeSeason.promoBanner?.url || series.backdrop?.url}
                alt={`${activeSeason.label} promotional banner`}
                className="w-full h-full object-cover"
                fallbackLabel="Promo Banner Unavailable"
              />
            </div>
            <div className="md:col-span-7 p-gutter-lg flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-dark-primary">
                {activeSeason.spotlightKicker}
              </span>
              <h3 className="font-title text-title-lg text-dark-on-surface">
                {activeSeason.spotlightTitle}
              </h3>
              <p className="font-body text-body-md text-dark-on-surface-variant text-pretty">
                {activeSeason.spotlightDescription}
              </p>
            </div>
          </div>

          {/* Episode Thumbnails Grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md items-stretch">
            {activeSeason.episodes.map((ep) => (
              <div key={ep.id} className="flex flex-col gap-1.5">
                <EpisodeCard
                  episode={ep}
                  seriesTitle={series.title}
                  showSynopsis
                  onPlay={() =>
                    window.open(seriesWatchHref(ep.code), '_blank', 'noopener,noreferrer')
                  }
                />
                <div className="flex items-center gap-1.5">
                  <a
                    href={seriesWatchHref(ep.code)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 py-1.5 px-3 rounded font-label text-label-sm bg-dark-primary text-dark-on-primary text-center hover:bg-dark-primary-container"
                  >
                    Watch {ep.code}
                  </a>
                  <a
                    href={seriesDownloadHref(ep.code)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="py-1.5 px-3 rounded font-label text-label-sm border bg-dark-surface-container border-dark-outline-variant text-dark-on-surface hover:border-dark-primary text-center"
                  >
                    Download
                  </a>
                  {(ep.videoSources || []).length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedEpCode(ep.code)}
                      className={`py-1.5 px-2.5 rounded font-label text-label-sm border text-center ${
                        selectedEpCode === ep.code
                          ? 'bg-dark-primary-container text-dark-on-primary-container border-dark-primary'
                          : 'bg-dark-surface-container border-dark-outline-variant text-dark-on-surface-variant hover:border-dark-primary'
                      }`}
                    >
                      Tracks
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Selected Episode Resolutions & Downloads */}
          {epAccess && epAccess.resolutions.length > 0 && (
            <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-title text-title-md text-dark-on-surface">
                  {selectedEpCode} — Available Resolutions &amp; Downloads
                </h3>
                {dlMessage && (
                  <span
                    className={`text-body-sm ${
                      dlMessage.isError ? 'text-dark-error' : 'text-dark-primary'
                    }`}
                  >
                    {dlMessage.text}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {epAccess.resolutions.map((r) => (
                  <div
                    key={r.sourceId || r.resolution}
                    className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-title text-title-sm text-dark-primary">
                        {r.resolution} · {r.sourceCategory.toUpperCase()} · {r.fileSizeLabel}
                      </div>
                      <div className="text-label-sm text-dark-on-surface-variant">
                        {r.providerName} · Watch: {r.watchAccessRule.toUpperCase()} · DL: {r.downloadAccessRule.toUpperCase()}
                      </div>
                    </div>
                    {epAccess.downloadsEnabled && r.downloadAccessRule !== 'disabled' && r.hasDownloadUrl && (
                      <button
                        type="button"
                        onClick={() => handleEpisodeDownload(selectedEpCode, r.resolution, r.sourceId)}
                        className="px-2.5 py-1 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm shrink-0"
                      >
                        Download
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
      <AdSlot slot={episodesAdSlot} isPremiumViewer={isPremiumViewer} />
    </main>
  );
};
