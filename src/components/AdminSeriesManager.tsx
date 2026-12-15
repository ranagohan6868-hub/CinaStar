import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { EpisodeItem, SeasonItem } from '../types/catalog';
import {
  CatalogSeries,
  GlobalResolutionSettings,
  SubtitleTrackItem,
  VideoSourceItem,
} from '../types/platform';
import { MediaImage } from './MediaImage';
import { SubtitleTracksManager, VideoSourcesManager } from './VideoSourcesManager';

interface AdminSeriesManagerProps {
  series: CatalogSeries[];
  initialSeriesId?: string;
  globalDefaults?: GlobalResolutionSettings;
  onSeriesChanged: (next: CatalogSeries[]) => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

function createBlankSeries(): CatalogSeries {
  const slug = `series-${Date.now()}`;
  return {
    id: slug,
    code: `#SR-${Math.floor(200 + Math.random() * 800)}`,
    slug,
    title: 'Untitled Series',
    year: String(new Date().getFullYear()),
    rating: '8.4',
    qualityTier: '4K UHD · Dolby',
    cardBadge: '4K UHD',
    genres: ['Thriller', 'Drama'],
    synopsis: 'New original series on CinaStar.',
    totalSeasonsLabel: '1 Season',
    poster: null,
    backdrop: null,
    isFeatured: false,
    isPremium: false,
    isPublished: true,
    downloadsEnabled: true,
    autoplayNext: true,
    trailerUrl: '',
    seasons: [
      {
        id: `sn-1-${Date.now()}`,
        seasonNumber: 1,
        label: 'Season 1',
        spotlightKicker: 'SERIES PREMIERE',
        spotlightTitle: 'Season 1',
        spotlightDescription: 'Opening chapter.',
        promoBanner: null,
        episodes: [],
      },
    ],
  };
}

export const AdminSeriesManager: React.FC<AdminSeriesManagerProps> = ({
  series,
  initialSeriesId,
  globalDefaults,
  onSeriesChanged,
  onRefresh,
  onToast,
}) => {
  const [selectedSeriesId, setSelectedSeriesId] = useState<string>(
    initialSeriesId || series[0]?.id || '',
  );
  const [draft, setDraft] = useState<CatalogSeries | null>(() => {
    const match = series.find((s) => s.id === (initialSeriesId || series[0]?.id));
    return match ? JSON.parse(JSON.stringify(match)) : null;
  });
  const [selectedSeasonId, setSelectedSeasonId] = useState<string>('');
  const [editingEpisodeId, setEditingEpisodeId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const posterInputRef = useRef<HTMLInputElement>(null);
  const backdropInputRef = useRef<HTMLInputElement>(null);
  const seasonBannerInputRef = useRef<HTMLInputElement>(null);
  const episodeThumbInputRef = useRef<HTMLInputElement>(null);
  const targetThumbEpRef = useRef<string | null>(null);

  useEffect(() => {
    const match = series.find((s) => s.id === selectedSeriesId) || series[0];
    if (match) {
      const copy: CatalogSeries = JSON.parse(JSON.stringify(match));
      setDraft(copy);
      setSelectedSeasonId(copy.seasons[0]?.id || '');
      setEditingEpisodeId(copy.seasons[0]?.episodes[0]?.id || null);
    } else {
      setDraft(null);
    }
  }, [selectedSeriesId, series]);

  const activeSeason: SeasonItem | undefined =
    draft?.seasons.find((sn) => sn.id === selectedSeasonId) || draft?.seasons[0];
  const activeEpisode: EpisodeItem | undefined =
    activeSeason?.episodes.find((ep) => ep.id === editingEpisodeId) || activeSeason?.episodes[0];

  const updateSeason = (seasonId: string, updater: (sn: SeasonItem) => SeasonItem) => {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            seasons: prev.seasons.map((sn) => (sn.id === seasonId ? updater(sn) : sn)),
          }
        : prev,
    );
  };

  const updateEpisode = (seasonId: string, epId: string, updater: (ep: EpisodeItem) => EpisodeItem) => {
    updateSeason(seasonId, (sn) => ({
      ...sn,
      episodes: sn.episodes.map((ep) => (ep.id === epId ? updater(ep) : ep)),
    }));
  };

  const handleSave = async () => {
    if (!draft) return;
    if (!draft.title.trim()) {
      onToast('Series title is required.', true);
      return;
    }
    setSaving(true);
    try {
      const normalized: CatalogSeries = {
        ...draft,
        totalSeasonsLabel: `${draft.seasons.length} Season${draft.seasons.length === 1 ? '' : 's'}`,
        cardBadge: draft.qualityTier.split(' · ')[0] || draft.qualityTier || '4K UHD',
      };
      const res = await api.adminSaveSeries(normalized);
      onSeriesChanged(res.series);
      setSelectedSeriesId(normalized.id);
      await onRefresh();
      onToast(`Saved "${normalized.title}" (${normalized.seasons.length} seasons).`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save series.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleCreateSeries = () => {
    const fresh = createBlankSeries();
    setDraft(fresh);
    setSelectedSeasonId(fresh.seasons[0].id);
    setEditingEpisodeId(null);
  };

  const handleDeleteSeries = async () => {
    if (!draft) return;
    const isExisting = series.some((s) => s.id === draft.id);
    if (!isExisting) {
      setSelectedSeriesId(series[0]?.id || '');
      return;
    }
    try {
      const res = await api.adminDeleteSeries(draft.id);
      onSeriesChanged(res.series);
      setSelectedSeriesId(res.series[0]?.id || '');
      await onRefresh();
      onToast(`Deleted series "${draft.title}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete series.', true);
    }
  };

  const handleAddSeason = () => {
    if (!draft) return;
    const nextNum = draft.seasons.reduce((mx, s) => Math.max(mx, s.seasonNumber), 0) + 1;
    const newSeason: SeasonItem = {
      id: `sn-${nextNum}-${Date.now()}`,
      seasonNumber: nextNum,
      label: `Season ${nextNum}`,
      spotlightKicker: 'NEW SEASON',
      spotlightTitle: `Season ${nextNum}`,
      spotlightDescription: `Season ${nextNum} episodes on CinaStar.`,
      promoBanner: draft.backdrop,
      episodes: [],
    };
    setDraft({
      ...draft,
      seasons: [...draft.seasons, newSeason],
      totalSeasonsLabel: `${draft.seasons.length + 1} Seasons`,
    });
    setSelectedSeasonId(newSeason.id);
    setEditingEpisodeId(null);
  };

  const handleAddEpisode = () => {
    if (!draft || !activeSeason) return;
    const nextEpNum = activeSeason.episodes.reduce((mx, e) => Math.max(mx, e.episodeNumber), 0) + 1;
    const sStr = String(activeSeason.seasonNumber).padStart(2, '0');
    const eStr = String(nextEpNum).padStart(2, '0');
    const newEp: EpisodeItem = {
      id: `ep-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      code: `S${sStr}E${eStr}`,
      episodeNumber: nextEpNum,
      title: `Episode ${nextEpNum}`,
      duration: '46m',
      releaseDate: new Date().toISOString().slice(0, 10),
      synopsis: `Episode ${nextEpNum} of ${draft.title}.`,
      thumbnail: activeSeason.promoBanner || draft.backdrop || null,
      isPremium: Boolean(draft.isPremium),
      isPublished: true,
      downloadsEnabled: draft.downloadsEnabled !== false,
      videoSources: [],
      subtitles: [],
      resolutionAccess: {},
    };
    updateSeason(activeSeason.id, (sn) => ({ ...sn, episodes: [...sn.episodes, newEp] }));
    setEditingEpisodeId(newEp.id);
  };

  const uploadImgTo = async (
    file: File | undefined,
    dims: string,
    onDone: (asset: NonNullable<CatalogSeries['poster']>) => void,
  ) => {
    if (!file) return;
    try {
      const asset = await api.uploadImage(file, 'catalog', dims);
      onDone(asset);
      onToast(`Uploaded artwork (${asset.dimensions}).`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Upload failed.', true);
    }
  };

  return (
    <div className="flex flex-col gap-gutter-md">
      <input
        ref={posterInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          uploadImgTo(e.target.files?.[0], '800x1200', (asset) =>
            setDraft((prev) => (prev ? { ...prev, poster: asset } : prev)),
          );
          e.target.value = '';
        }}
      />
      <input
        ref={backdropInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          uploadImgTo(e.target.files?.[0], '1920x1080', (asset) =>
            setDraft((prev) => (prev ? { ...prev, backdrop: asset } : prev)),
          );
          e.target.value = '';
        }}
      />
      <input
        ref={seasonBannerInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          if (activeSeason) {
            uploadImgTo(e.target.files?.[0], '1920x1080', (asset) =>
              updateSeason(activeSeason.id, (sn) => ({ ...sn, promoBanner: asset })),
            );
          }
          e.target.value = '';
        }}
      />
      <input
        ref={episodeThumbInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const epId = targetThumbEpRef.current;
          if (activeSeason && epId) {
            uploadImgTo(e.target.files?.[0], '1280x720', (asset) =>
              updateEpisode(activeSeason.id, epId, (ep) => ({ ...ep, thumbnail: asset })),
            );
          }
          e.target.value = '';
        }}
      />

      {/* Top Selector & Actions */}
      <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-sm flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select series"
            value={draft?.id || selectedSeriesId}
            onChange={(e) => setSelectedSeriesId(e.target.value)}
            className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
          >
            {series.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title} ({s.seasons.length} Seasons)
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleCreateSeries}
            className="px-3 py-2 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
          >
            + New Series
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {draft && (
            <button
              type="button"
              onClick={handleDeleteSeries}
              className="px-3 py-2 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
            >
              Delete Series
            </button>
          )}
          <button
            type="button"
            disabled={!draft || saving}
            onClick={handleSave}
            className="px-gutter-lg py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Series & Episodes'}
          </button>
        </div>
      </div>

      {!draft ? (
        <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-xl text-center text-dark-on-surface-variant">
          No web series found. Click &ldquo;+ New Series&rdquo; above to create one.
        </div>
      ) : (
        <>
          {/* Series Core Metadata + Artwork */}
          <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md grid grid-cols-1 lg:grid-cols-4 gap-gutter-md">
            <div className="lg:col-span-3 grid grid-cols-1 sm:grid-cols-3 gap-gutter-sm">
              <label className="sm:col-span-2 flex flex-col gap-1">
                <span className="font-label text-label-sm">Series Title</span>
                <input
                  type="text"
                  value={draft.title}
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm">URL Slug</span>
                <input
                  type="text"
                  value={draft.slug}
                  onChange={(e) => setDraft({ ...draft, slug: e.target.value })}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm">Release Year</span>
                <input
                  type="text"
                  value={draft.year}
                  onChange={(e) => setDraft({ ...draft, year: e.target.value })}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm">IMDb Rating</span>
                <input
                  type="text"
                  value={draft.rating}
                  onChange={(e) => setDraft({ ...draft, rating: e.target.value })}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm">Quality Tier</span>
                <input
                  type="text"
                  value={draft.qualityTier}
                  onChange={(e) => setDraft({ ...draft, qualityTier: e.target.value })}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
              </label>
              <label className="sm:col-span-2 flex flex-col gap-1">
                <span className="font-label text-label-sm">Genres (Comma-separated)</span>
                <input
                  type="text"
                  value={draft.genres.join(', ')}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      genres: e.target.value
                        .split(',')
                        .map((g) => g.trim())
                        .filter(Boolean),
                    })
                  }
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm">Trailer URL</span>
                <input
                  type="url"
                  value={draft.trailerUrl || ''}
                  onChange={(e) => setDraft({ ...draft, trailerUrl: e.target.value })}
                  placeholder="https://..."
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
              </label>
              <label className="sm:col-span-3 flex flex-col gap-1">
                <span className="font-label text-label-sm">Synopsis</span>
                <textarea
                  rows={2}
                  value={draft.synopsis}
                  onChange={(e) => setDraft({ ...draft, synopsis: e.target.value })}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
              </label>
              <div className="sm:col-span-3 flex flex-wrap gap-4 pt-1 text-body-sm">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={draft.isPublished !== false}
                    onChange={(e) => setDraft({ ...draft, isPublished: e.target.checked })}
                  />
                  <span>Published</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.isFeatured)}
                    onChange={(e) => setDraft({ ...draft, isFeatured: e.target.checked })}
                  />
                  <span>Featured Series</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.isPremium)}
                    onChange={(e) => setDraft({ ...draft, isPremium: e.target.checked })}
                  />
                  <span>Premium Base Tier</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={draft.downloadsEnabled !== false}
                    onChange={(e) => setDraft({ ...draft, downloadsEnabled: e.target.checked })}
                  />
                  <span>Enable Episode Downloads</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={draft.autoplayNext !== false}
                    onChange={(e) => setDraft({ ...draft, autoplayNext: e.target.checked })}
                  />
                  <span>Auto-play Next Episode</span>
                </label>
              </div>
            </div>

            {/* Poster & Backdrop Quick Slots */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <div className="w-16 aspect-[2/3] rounded overflow-hidden bg-dark-surface-container-lowest border border-dark-outline-variant shrink-0">
                  <MediaImage src={draft.poster?.url} alt={draft.title} className="w-full h-full object-cover" />
                </div>
                <button
                  type="button"
                  onClick={() => posterInputRef.current?.click()}
                  className="flex-1 py-2 px-3 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
                >
                  {draft.poster ? 'Replace Poster' : 'Upload Poster'}
                </button>
              </div>
              <div className="aspect-video rounded overflow-hidden bg-dark-surface-container-lowest border border-dark-outline-variant">
                <MediaImage src={draft.backdrop?.url} alt={draft.title} className="w-full h-full object-cover" />
              </div>
              <button
                type="button"
                onClick={() => backdropInputRef.current?.click()}
                className="py-1.5 px-3 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
              >
                {draft.backdrop ? 'Replace Backdrop (16:9)' : 'Upload Backdrop (16:9)'}
              </button>
            </div>
          </div>

          {/* Seasons Selector & Editor */}
          <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-md">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dark-outline-variant pb-2">
              <div className="flex flex-wrap gap-1.5">
                {draft.seasons.map((sn) => (
                  <button
                    key={sn.id}
                    type="button"
                    onClick={() => {
                      setSelectedSeasonId(sn.id);
                      setEditingEpisodeId(sn.episodes[0]?.id || null);
                    }}
                    className={`px-3 py-1.5 rounded font-label text-label-sm ${
                      activeSeason?.id === sn.id
                        ? 'bg-dark-primary text-dark-on-primary'
                        : 'bg-dark-surface-container-lowest border border-dark-outline-variant'
                    }`}
                  >
                    {sn.label} ({sn.episodes.length})
                  </button>
                ))}
                <button
                  type="button"
                  onClick={handleAddSeason}
                  className="px-3 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
                >
                  + Add Season
                </button>
              </div>
              {activeSeason && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => seasonBannerInputRef.current?.click()}
                    className="px-3 py-1.5 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm"
                  >
                    Upload Season Banner
                  </button>
                  <button
                    type="button"
                    onClick={handleAddEpisode}
                    className="px-3 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
                  >
                    + Add Episode
                  </button>
                </div>
              )}
            </div>

            {activeSeason && (
              <>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-sm">
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-sm">Season Label</span>
                    <input
                      type="text"
                      value={activeSeason.label}
                      onChange={(e) =>
                        updateSeason(activeSeason.id, (sn) => ({ ...sn, label: e.target.value }))
                      }
                      className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-1.5 text-body-sm"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-sm">Spotlight Kicker</span>
                    <input
                      type="text"
                      value={activeSeason.spotlightKicker}
                      onChange={(e) =>
                        updateSeason(activeSeason.id, (sn) => ({ ...sn, spotlightKicker: e.target.value }))
                      }
                      className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-1.5 text-body-sm"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-sm">Spotlight Description</span>
                    <input
                      type="text"
                      value={activeSeason.spotlightDescription}
                      onChange={(e) =>
                        updateSeason(activeSeason.id, (sn) => ({
                          ...sn,
                          spotlightDescription: e.target.value,
                        }))
                      }
                      className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-1.5 text-body-sm"
                    />
                  </label>
                </div>

                {/* Episodes List */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-sm">
                  {activeSeason.episodes.map((ep) => {
                    const isSelected = activeEpisode?.id === ep.id;
                    return (
                      <div
                        key={ep.id}
                        className={`rounded p-2.5 flex items-center gap-3 border ${
                          isSelected
                            ? 'bg-dark-primary-container/15 border-dark-primary'
                            : 'bg-dark-surface-container-lowest border-dark-outline-variant'
                        }`}
                      >
                        <div className="w-28 aspect-video rounded overflow-hidden shrink-0 bg-dark-surface">
                          <MediaImage
                            src={ep.thumbnail?.url}
                            alt={ep.title}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="font-title text-title-sm truncate">
                            {ep.code} · {ep.title}
                          </div>
                          <div className="text-label-sm text-dark-on-surface-variant tabular-nums">
                            {ep.duration} · {(ep.videoSources || []).length} source(s)
                            {ep.isPremium ? ' · Premium' : ''}
                          </div>
                          <div className="flex flex-wrap gap-2 mt-1">
                            <button
                              type="button"
                              onClick={() => setEditingEpisodeId(ep.id)}
                              className="text-label-sm font-label text-dark-primary hover:underline"
                            >
                              {isSelected ? 'Editing Below' : 'Edit Episode & Video'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                targetThumbEpRef.current = ep.id;
                                episodeThumbInputRef.current?.click();
                              }}
                              className="text-label-sm font-label text-dark-on-surface-variant hover:underline"
                            >
                              Thumbnail
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateSeason(activeSeason.id, (sn) => ({
                                  ...sn,
                                  episodes: sn.episodes.filter((x) => x.id !== ep.id),
                                }))
                              }
                              className="text-label-sm font-label text-dark-error hover:underline"
                            >
                              Remove
                            </button>
                            {series.some((s) => s.id === draft.id) && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    const res = await api.adminTrashEpisode(draft.id, ep.code);
                                    setDraft(res.series);
                                    await onRefresh();
                                    onToast(`Episode ${ep.code} moved to Trash.`);
                                  } catch (err) {
                                    onToast(
                                      err instanceof Error ? err.message : 'Unable to move episode to Trash.',
                                      true,
                                    );
                                  }
                                }}
                                className="text-label-sm font-label text-accent-gold hover:underline"
                              >
                                Move to Trash
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Selected Episode Editor + Video Sources */}
                {activeEpisode && (
                  <div className="rounded-md bg-dark-surface-container-low border border-dark-primary/40 p-gutter-md flex flex-col gap-gutter-md">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dark-outline-variant pb-2">
                      <h4 className="font-title text-title-md text-dark-on-surface">
                        Editing Episode: {activeEpisode.code} — {activeEpisode.title}
                      </h4>
                      <div className="flex flex-wrap gap-3 text-body-sm">
                        <label className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={activeEpisode.isPublished !== false}
                            onChange={(e) =>
                              updateEpisode(activeSeason.id, activeEpisode.id, (ep) => ({
                                ...ep,
                                isPublished: e.target.checked,
                              }))
                            }
                          />
                          <span>Published</span>
                        </label>
                        <label className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={Boolean(activeEpisode.isPremium)}
                            onChange={(e) =>
                              updateEpisode(activeSeason.id, activeEpisode.id, (ep) => ({
                                ...ep,
                                isPremium: e.target.checked,
                              }))
                            }
                          />
                          <span>Premium Episode</span>
                        </label>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                      <label className="flex flex-col gap-1">
                        <span className="font-label text-label-sm">Episode Code</span>
                        <input
                          type="text"
                          value={activeEpisode.code}
                          onChange={(e) =>
                            updateEpisode(activeSeason.id, activeEpisode.id, (ep) => ({
                              ...ep,
                              code: e.target.value,
                            }))
                          }
                          className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
                        />
                      </label>
                      <label className="sm:col-span-2 flex flex-col gap-1">
                        <span className="font-label text-label-sm">Episode Title</span>
                        <input
                          type="text"
                          value={activeEpisode.title}
                          onChange={(e) =>
                            updateEpisode(activeSeason.id, activeEpisode.id, (ep) => ({
                              ...ep,
                              title: e.target.value,
                            }))
                          }
                          className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="font-label text-label-sm">Duration</span>
                        <input
                          type="text"
                          value={activeEpisode.duration}
                          onChange={(e) =>
                            updateEpisode(activeSeason.id, activeEpisode.id, (ep) => ({
                              ...ep,
                              duration: e.target.value,
                            }))
                          }
                          className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
                        />
                      </label>
                      <label className="sm:col-span-4 flex flex-col gap-1">
                        <span className="font-label text-label-sm">Episode Synopsis</span>
                        <textarea
                          rows={2}
                          value={activeEpisode.synopsis}
                          onChange={(e) =>
                            updateEpisode(activeSeason.id, activeEpisode.id, (ep) => ({
                              ...ep,
                              synopsis: e.target.value,
                            }))
                          }
                          className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
                        />
                      </label>
                    </div>

                    <VideoSourcesManager
                      title={`Video Sources & Access Rules (${activeEpisode.code})`}
                      videoSources={(activeEpisode.videoSources as VideoSourceItem[]) || []}
                      resolutionAccess={activeEpisode.resolutionAccess || {}}
                      globalDefaults={globalDefaults}
                      downloadsEnabled={activeEpisode.downloadsEnabled !== false}
                      onChangeDownloadsEnabled={(val) =>
                        updateEpisode(activeSeason.id, activeEpisode.id, (ep) => ({
                          ...ep,
                          downloadsEnabled: val,
                        }))
                      }
                      onChangeVideoSources={(next) =>
                        updateEpisode(activeSeason.id, activeEpisode.id, (ep) => ({
                          ...ep,
                          videoSources: next,
                        }))
                      }
                      onChangeResolutionAccess={(next) =>
                        updateEpisode(activeSeason.id, activeEpisode.id, (ep) => ({
                          ...ep,
                          resolutionAccess: next,
                        }))
                      }
                      onToast={onToast}
                    />

                    <SubtitleTracksManager
                      subtitles={(activeEpisode.subtitles as SubtitleTrackItem[]) || []}
                      onChange={(next) =>
                        updateEpisode(activeSeason.id, activeEpisode.id, (ep) => ({
                          ...ep,
                          subtitles: next,
                        }))
                      }
                    />
                  </div>
                )}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
};
