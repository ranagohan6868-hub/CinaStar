import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { EpisodeItem } from '../src/types/catalog';
import {
  CatalogMovie,
  CatalogSeries,
  MediaTrashItem,
  VideoSourceItem,
} from '../src/types/platform';
import { deleteS3Object } from './hostingConfig';
import { getActiveStorageDirs, sanitizeStorageKey } from './mediaAccess';
import { DatabaseState, saveStore } from './store';

function collectMovieFileReferences(movie: CatalogMovie): {
  paths: string[];
  bytes: number;
  provider: 'local' | 's3' | 'external' | 'none';
} {
  const paths = new Set<string>();
  let bytes = 0;
  let provider: 'local' | 's3' | 'external' | 'none' = 'none';

  for (const src of movie.videoSources || []) {
    if (src.storageKey) {
      paths.add(`video:${src.storageKey}`);
      if (src.storageProvider === 's3') provider = 's3';
      else if (provider === 'none') provider = 'local';
    }
    if (src.s3Key) {
      paths.add(`s3:${src.s3Key}`);
      provider = 's3';
    }
    bytes += Number(src.fileSizeBytes || 0);
  }
  for (const img of [movie.poster?.url, movie.backdrop?.url, movie.thumbnail?.url]) {
    if (img && img.startsWith('/uploads/')) paths.add(img);
  }
  for (const g of movie.gallery || []) {
    if (g.url && g.url.startsWith('/uploads/')) paths.add(g.url);
  }
  return { paths: Array.from(paths), bytes, provider };
}

function collectSeriesFileReferences(series: CatalogSeries): {
  paths: string[];
  bytes: number;
  provider: 'local' | 's3' | 'external' | 'none';
} {
  const paths = new Set<string>();
  let bytes = 0;
  let provider: 'local' | 's3' | 'external' | 'none' = 'none';

  for (const img of [series.poster?.url, series.backdrop?.url]) {
    if (img && img.startsWith('/uploads/')) paths.add(img);
  }
  for (const sn of series.seasons || []) {
    if (sn.promoBanner?.url && sn.promoBanner.url.startsWith('/uploads/')) {
      paths.add(sn.promoBanner.url);
    }
    for (const ep of sn.episodes || []) {
      if (ep.thumbnail?.url && ep.thumbnail.url.startsWith('/uploads/')) {
        paths.add(ep.thumbnail.url);
      }
      for (const src of ep.videoSources || []) {
        if (src.storageKey) {
          paths.add(`video:${src.storageKey}`);
          if (src.storageProvider === 's3') provider = 's3';
          else if (provider === 'none') provider = 'local';
        }
        if (src.s3Key) {
          paths.add(`s3:${src.s3Key}`);
          provider = 's3';
        }
        bytes += Number(src.fileSizeBytes || 0);
      }
    }
  }
  return { paths: Array.from(paths), bytes, provider };
}

function computeBytesLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function computeAutoPurgeAt(db: DatabaseState): string | null {
  if (!db.trashSettings.autoCleanupEnabled) return null;
  const days = Math.max(1, Number(db.trashSettings.retentionDays || 30));
  return new Date(Date.now() + days * 86400 * 1000).toISOString();
}

export function isPathReferencedInActiveCatalog(db: DatabaseState, refPath: string): boolean {
  for (const m of db.movies) {
    if (m.deletedAt) continue;
    for (const src of m.videoSources || []) {
      if (refPath === `video:${src.storageKey}` || refPath === `s3:${src.s3Key}`) return true;
    }
    for (const img of [m.poster?.url, m.backdrop?.url, m.thumbnail?.url]) {
      if (img && img === refPath) return true;
    }
    for (const g of m.gallery || []) {
      if (g.url && g.url === refPath) return true;
    }
  }
  for (const sr of db.series) {
    if (sr.deletedAt) continue;
    for (const img of [sr.poster?.url, sr.backdrop?.url]) {
      if (img && img === refPath) return true;
    }
    for (const sn of sr.seasons || []) {
      if (sn.promoBanner?.url === refPath) return true;
      for (const ep of sn.episodes || []) {
        if (ep.thumbnail?.url === refPath) return true;
        for (const src of ep.videoSources || []) {
          if (refPath === `video:${src.storageKey}` || refPath === `s3:${src.s3Key}`) return true;
        }
      }
    }
  }
  for (const pm of db.paymentMethods) {
    if (pm.qrImageUrl === refPath) return true;
  }
  if (db.website.logoUrl === refPath || db.website.faviconUrl === refPath || db.seo.ogImageUrl === refPath) {
    return true;
  }
  return false;
}

export function moveMovieToTrash(
  db: DatabaseState,
  movie: CatalogMovie,
  actor: { id: number | null; email: string },
  reason?: string,
): MediaTrashItem {
  const now = new Date().toISOString();
  movie.deletedAt = now;
  movie.status = 'deleted';
  movie.isPublished = false;
  movie.updatedAt = now;

  // Prevent duplicate trash records for the same movie
  db.trashItems = db.trashItems.filter((t) => !(t.itemType === 'movie' && t.originalId === movie.id));

  const refs = collectMovieFileReferences(movie);
  const item: MediaTrashItem = {
    id: `tr_mov_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    itemType: 'movie',
    originalId: movie.id,
    parentId: null,
    parentTitle: null,
    title: movie.title,
    subtitle: `${movie.year} · ${movie.qualityTier}`,
    fileSizeBytes: refs.bytes,
    fileSizeLabel: computeBytesLabel(refs.bytes),
    storageProvider: refs.provider,
    referencedPaths: refs.paths,
    deletedByUserId: actor.id,
    deletedByEmail: actor.email,
    deleteReason: reason || null,
    deletedAt: now,
    autoPurgeAt: computeAutoPurgeAt(db),
    snapshot: JSON.parse(JSON.stringify(movie)),
  };
  db.trashItems.unshift(item);
  return item;
}

export function moveSeriesToTrash(
  db: DatabaseState,
  series: CatalogSeries,
  actor: { id: number | null; email: string },
  reason?: string,
): MediaTrashItem {
  const now = new Date().toISOString();
  series.deletedAt = now;
  series.isPublished = false;
  series.updatedAt = now;

  db.trashItems = db.trashItems.filter((t) => !(t.itemType === 'series' && t.originalId === series.id));

  const refs = collectSeriesFileReferences(series);
  const item: MediaTrashItem = {
    id: `tr_ser_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    itemType: 'series',
    originalId: series.id,
    parentId: null,
    parentTitle: null,
    title: series.title,
    subtitle: `${series.year} · ${series.totalSeasonsLabel}`,
    fileSizeBytes: refs.bytes,
    fileSizeLabel: computeBytesLabel(refs.bytes),
    storageProvider: refs.provider,
    referencedPaths: refs.paths,
    deletedByUserId: actor.id,
    deletedByEmail: actor.email,
    deleteReason: reason || null,
    deletedAt: now,
    autoPurgeAt: computeAutoPurgeAt(db),
    snapshot: JSON.parse(JSON.stringify(series)),
  };
  db.trashItems.unshift(item);
  return item;
}

export function moveEpisodeToTrash(
  db: DatabaseState,
  series: CatalogSeries,
  seasonNumber: number,
  episode: EpisodeItem,
  actor: { id: number | null; email: string },
  reason?: string,
): MediaTrashItem {
  const now = new Date().toISOString();
  const paths: string[] = [];
  let bytes = 0;
  let provider: 'local' | 's3' | 'external' | 'none' = 'none';
  if (episode.thumbnail?.url && episode.thumbnail.url.startsWith('/uploads/')) {
    paths.push(episode.thumbnail.url);
  }
  for (const src of episode.videoSources || []) {
    if (src.storageKey) {
      paths.push(`video:${src.storageKey}`);
      if (src.storageProvider === 's3') provider = 's3';
      else if (provider === 'none') provider = 'local';
    }
    if (src.s3Key) {
      paths.push(`s3:${src.s3Key}`);
      provider = 's3';
    }
    bytes += Number(src.fileSizeBytes || 0);
  }

  const item: MediaTrashItem = {
    id: `tr_ep_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    itemType: 'episode',
    originalId: episode.code || episode.id,
    parentId: series.id,
    parentTitle: series.title,
    title: `${series.title} · ${episode.code}: ${episode.title}`,
    subtitle: `Season ${seasonNumber} · ${episode.duration}`,
    fileSizeBytes: bytes,
    fileSizeLabel: computeBytesLabel(bytes),
    storageProvider: provider,
    referencedPaths: paths,
    deletedByUserId: actor.id,
    deletedByEmail: actor.email,
    deleteReason: reason || null,
    deletedAt: now,
    autoPurgeAt: computeAutoPurgeAt(db),
    snapshot: { seriesId: series.id, seasonNumber, episode: JSON.parse(JSON.stringify(episode)) },
  };
  db.trashItems.unshift(item);
  return item;
}

export function moveVideoSourceToTrash(
  db: DatabaseState,
  targetType: 'movie' | 'episode',
  targetId: string,
  targetTitle: string,
  source: VideoSourceItem,
  actor: { id: number | null; email: string },
  episodeCode?: string,
): MediaTrashItem {
  const now = new Date().toISOString();
  const refs: string[] = [];
  if (source.storageKey) refs.push(`video:${source.storageKey}`);
  if (source.s3Key) refs.push(`s3:${source.s3Key}`);
  const item: MediaTrashItem = {
    id: `tr_vid_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    itemType: 'video_file',
    originalId: source.id,
    parentId: episodeCode ? `${targetId}::${episodeCode}` : targetId,
    parentTitle: targetTitle,
    title: source.fileName || `${targetTitle} (${source.resolution})`,
    subtitle: `${source.resolution} · ${source.videoFormat.toUpperCase()} · ${source.providerName || source.sourceType}`,
    fileSizeBytes: Number(source.fileSizeBytes || 0),
    fileSizeLabel: source.fileSizeLabel || computeBytesLabel(Number(source.fileSizeBytes || 0)),
    storageProvider: source.storageProvider || (source.sourceType === 'upload' ? 'local' : 'external'),
    referencedPaths: refs,
    deletedByUserId: actor.id,
    deletedByEmail: actor.email,
    deleteReason: null,
    deletedAt: now,
    autoPurgeAt: computeAutoPurgeAt(db),
    snapshot: { targetType, targetId, episodeCode: episodeCode || null, source: JSON.parse(JSON.stringify(source)) },
  };
  db.trashItems.unshift(item);
  return item;
}

export function moveImageAssetToTrash(
  db: DatabaseState,
  meta: {
    movieId?: string;
    seriesId?: string;
    title: string;
    slot: string;
    imageUrl: string;
    sizeBytes?: number;
    snapshot: unknown;
  },
  actor: { id: number | null; email: string },
): MediaTrashItem {
  const now = new Date().toISOString();
  const item: MediaTrashItem = {
    id: `tr_img_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    itemType: 'image_asset',
    originalId: `${meta.movieId || meta.seriesId || 'asset'}:${meta.slot}`,
    parentId: meta.movieId || meta.seriesId || null,
    parentTitle: meta.title,
    title: `${meta.title} (${meta.slot})`,
    subtitle: meta.imageUrl,
    fileSizeBytes: Number(meta.sizeBytes || 0),
    fileSizeLabel: computeBytesLabel(Number(meta.sizeBytes || 0)),
    storageProvider: 'local',
    referencedPaths: meta.imageUrl.startsWith('/uploads/') ? [meta.imageUrl] : [],
    deletedByUserId: actor.id,
    deletedByEmail: actor.email,
    deleteReason: null,
    deletedAt: now,
    autoPurgeAt: computeAutoPurgeAt(db),
    snapshot: meta.snapshot,
  };
  db.trashItems.unshift(item);
  return item;
}

export function restoreTrashItem(
  db: DatabaseState,
  trashId: string,
): { ok: true; message: string } | { ok: false; error: string } {
  const idx = db.trashItems.findIndex((t) => t.id === trashId);
  if (idx < 0) return { ok: false, error: 'Trash item not found.' };
  const item = db.trashItems[idx];
  const now = new Date().toISOString();

  if (item.itemType === 'movie') {
    const movie = db.movies.find((m) => m.id === item.originalId);
    if (movie) {
      movie.deletedAt = null;
      movie.status = 'published';
      movie.isPublished = true;
      movie.updatedAt = now;
    } else if (item.snapshot && typeof item.snapshot === 'object') {
      const restored = item.snapshot as CatalogMovie;
      restored.deletedAt = null;
      restored.status = 'published';
      restored.isPublished = true;
      restored.updatedAt = now;
      db.movies.unshift(restored);
    }
    db.trashItems.splice(idx, 1);
    return { ok: true, message: `Restored movie "${item.title}" to active catalog.` };
  }

  if (item.itemType === 'series') {
    const series = db.series.find((s) => s.id === item.originalId);
    if (series) {
      series.deletedAt = null;
      series.isPublished = true;
      series.updatedAt = now;
    } else if (item.snapshot && typeof item.snapshot === 'object') {
      const restored = item.snapshot as CatalogSeries;
      restored.deletedAt = null;
      restored.isPublished = true;
      restored.updatedAt = now;
      db.series.unshift(restored);
    }
    db.trashItems.splice(idx, 1);
    return { ok: true, message: `Restored series "${item.title}" to active catalog.` };
  }

  if (item.itemType === 'episode') {
    const snap = item.snapshot as { seriesId: string; seasonNumber: number; episode: EpisodeItem };
    const series = db.series.find((s) => s.id === snap.seriesId && !s.deletedAt);
    if (!series) {
      return { ok: false, error: 'Parent series is deleted or missing; restore the parent series first.' };
    }
    let season = series.seasons.find((sn) => sn.seasonNumber === snap.seasonNumber);
    if (!season) {
      season = {
        id: `sn-${snap.seasonNumber}-${Date.now()}`,
        seasonNumber: snap.seasonNumber,
        label: `Season ${snap.seasonNumber}`,
        spotlightKicker: 'Restored Season',
        spotlightTitle: series.title,
        spotlightDescription: series.synopsis,
        promoBanner: null,
        episodes: [],
      };
      series.seasons.push(season);
    }
    if (!season.episodes.some((e) => e.code === snap.episode.code)) {
      season.episodes.push(snap.episode);
    }
    db.trashItems.splice(idx, 1);
    return { ok: true, message: `Restored episode "${snap.episode.title}".` };
  }

  if (item.itemType === 'video_file') {
    const snap = item.snapshot as {
      targetType: 'movie' | 'episode';
      targetId: string;
      episodeCode: string | null;
      source: VideoSourceItem;
    };
    if (snap.targetType === 'movie') {
      const movie = db.movies.find((m) => m.id === snap.targetId && !m.deletedAt);
      if (!movie) return { ok: false, error: 'Target movie is deleted; restore the movie first.' };
      movie.videoSources = movie.videoSources || [];
      if (!movie.videoSources.some((s) => s.id === snap.source.id)) {
        movie.videoSources.push(snap.source);
      }
      movie.updatedAt = now;
    } else {
      const series = db.series.find((s) => s.id === snap.targetId && !s.deletedAt);
      let attached = false;
      for (const sn of series?.seasons || []) {
        const ep = sn.episodes.find((e) => e.code === snap.episodeCode);
        if (ep) {
          ep.videoSources = ep.videoSources || [];
          if (!ep.videoSources.some((s) => s.id === snap.source.id)) {
            ep.videoSources.push(snap.source);
          }
          attached = true;
          break;
        }
      }
      if (!attached) return { ok: false, error: 'Target episode not found in active series.' };
    }
    db.trashItems.splice(idx, 1);
    return { ok: true, message: `Restored video source "${item.title}".` };
  }

  if (item.itemType === 'image_asset') {
    const snap = item.snapshot as {
      targetType?: 'movie' | 'series';
      targetId?: string;
      slot?: 'poster' | 'backdrop' | 'thumbnail' | 'gallery';
      asset?: unknown;
    };
    if (snap?.targetType === 'movie' && snap.targetId) {
      const m = db.movies.find((x) => x.id === snap.targetId && !x.deletedAt);
      if (!m) return { ok: false, error: 'Parent movie not active.' };
      if (snap.slot === 'poster') m.poster = snap.asset as CatalogMovie['poster'];
      else if (snap.slot === 'backdrop') m.backdrop = snap.asset as CatalogMovie['backdrop'];
      else if (snap.slot === 'thumbnail') m.thumbnail = snap.asset as CatalogMovie['thumbnail'];
      else if (snap.slot === 'gallery' && snap.asset) {
        m.gallery = [...(m.gallery || []), snap.asset as CatalogMovie['gallery'][number]];
      }
      db.trashItems.splice(idx, 1);
      return { ok: true, message: `Restored image asset "${item.title}".` };
    }
  }

  return { ok: false, error: 'Unsupported trash item snapshot type.' };
}

export async function permanentlyDeleteTrashItem(
  db: DatabaseState,
  trashId: string,
): Promise<{
  ok: true;
  deletedFiles: string[];
  preservedSharedFiles: string[];
} | { ok: false; error: string }> {
  const idx = db.trashItems.findIndex((t) => t.id === trashId);
  if (idx < 0) return { ok: false, error: 'Trash item not found.' };
  const item = db.trashItems[idx];

  // Remove item from trash and from soft-deleted catalog arrays first, so active-ref check only checks remaining active records
  db.trashItems.splice(idx, 1);
  if (item.itemType === 'movie') {
    const mIdx = db.movies.findIndex((m) => m.id === item.originalId && Boolean(m.deletedAt));
    if (mIdx >= 0) db.movies.splice(mIdx, 1);
  } else if (item.itemType === 'series') {
    const sIdx = db.series.findIndex((s) => s.id === item.originalId && Boolean(s.deletedAt));
    if (sIdx >= 0) db.series.splice(sIdx, 1);
  }

  const deletedFiles: string[] = [];
  const preservedSharedFiles: string[] = [];
  const { privateDir } = getActiveStorageDirs(db.storageSettings);

  for (const ref of item.referencedPaths || []) {
    if (isPathReferencedInActiveCatalog(db, ref)) {
      preservedSharedFiles.push(ref);
      continue;
    }
    // Also check if another item still in Trash references the same physical file
    const usedByOtherTrash = db.trashItems.some((other) => (other.referencedPaths || []).includes(ref));
    if (usedByOtherTrash) {
      preservedSharedFiles.push(ref);
      continue;
    }

    if (ref.startsWith('video:')) {
      const safeKey = sanitizeStorageKey(ref.slice('video:'.length));
      if (safeKey) {
        const fullPath = path.join(privateDir, safeKey);
        if (fs.existsSync(fullPath)) {
          fs.unlinkSync(fullPath);
          deletedFiles.push(safeKey);
        }
      }
    } else if (ref.startsWith('s3:')) {
      const s3Key = ref.slice('s3:'.length);
      if (s3Key) {
        const res = await deleteS3Object(db.storageSettings, s3Key);
        if (res.ok) deletedFiles.push(`s3://${s3Key}`);
      }
    } else if (ref.startsWith('/uploads/') && !ref.includes('..')) {
      const rel = ref.replace(/^\/uploads\//, '');
      const fullPath = path.resolve(process.cwd(), 'uploads', rel);
      const uploadsRoot = path.resolve(process.cwd(), 'uploads');
      if (fullPath.startsWith(uploadsRoot) && fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
        deletedFiles.push(ref);
      }
    }
  }

  saveStore();
  return { ok: true, deletedFiles, preservedSharedFiles };
}

export async function runAutoTrashCleanup(db: DatabaseState): Promise<{ purgedCount: number }> {
  if (!db.trashSettings.autoCleanupEnabled) return { purgedCount: 0 };
  const nowMs = Date.now();
  const expiredIds = db.trashItems
    .filter((item) => item.autoPurgeAt && Date.parse(item.autoPurgeAt) <= nowMs)
    .map((item) => item.id);
  let purgedCount = 0;
  for (const id of expiredIds) {
    const res = await permanentlyDeleteTrashItem(db, id);
    if (res.ok) purgedCount += 1;
  }
  db.trashSettings.lastCleanupAt = new Date().toISOString();
  if (purgedCount > 0) saveStore();
  return { purgedCount };
}
