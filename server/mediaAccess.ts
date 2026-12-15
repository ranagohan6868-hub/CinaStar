import crypto from 'crypto';
import dns from 'dns';
import fs from 'fs';
import net from 'net';
import path from 'path';
import type { Request, Response } from 'express';
import {
  CatalogAccessSummary,
  CatalogMovie,
  CatalogSeries,
  DownloadAccessLevel,
  ResolvedSourceAccess,
  ResolutionAccessLevel,
  SourceTestResult,
  VIDEO_RESOLUTIONS,
  VideoResolution,
  VideoSourceCategory,
  VideoSourceItem,
} from '../src/types/platform';
import { EpisodeItem } from '../src/types/catalog';
import {
  APPLICATION_CEILING_MB,
  DEFAULT_ALLOWED_EMBED_DOMAINS,
  DatabaseState,
  StoredStorageSettings,
  StoredUserRecord,
  createDefaultResolutionRules,
  createDefaultStorageSettings,
} from './store';
import {
  detectServerUploadLimits,
  logStorageEvent,
  probeVideoFileMetadata,
  resolveStoragePaths,
} from './hostingConfig';

export const PRIVATE_VIDEOS_DIR = path.resolve(process.cwd(), 'storage', 'private_videos');
export const CHUNKS_TMP_DIR = path.join(PRIVATE_VIDEOS_DIR, '_chunks');

const ALLOWED_VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mkv', '.mov', '.avi', '.m4v', '.m3u8', '.mpd']);

export function getActiveStorageDirs(settings?: StoredStorageSettings): {
  privateDir: string;
  chunksDir: string;
} {
  const effective = settings || createDefaultStorageSettings();
  const resolved = resolveStoragePaths(effective);
  return {
    privateDir: resolved.resolvedLocalPath,
    chunksDir: resolved.resolvedTempChunkPath,
  };
}

let runtimeTokenSecret: string | null = null;
function getMediaTokenSecret(): string {
  if (process.env.MEDIA_TOKEN_SECRET && process.env.MEDIA_TOKEN_SECRET.trim().length >= 16) {
    return process.env.MEDIA_TOKEN_SECRET.trim();
  }
  if (!runtimeTokenSecret) {
    runtimeTokenSecret = crypto.randomBytes(32).toString('hex');
  }
  return runtimeTokenSecret;
}

export interface MediaTokenPayload {
  kind: 'stream' | 'download';
  userId: number | null;
  targetType: 'movie' | 'series';
  targetId: string;
  episodeCode: string | null;
  resolution: VideoResolution;
  sourceId?: string;
  exp: number;
}

export function signMediaToken(payload: Omit<MediaTokenPayload, 'exp'>, ttlSeconds = 1800): string {
  const fullPayload: MediaTokenPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const body = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getMediaTokenSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyMediaToken(token: string): MediaTokenPayload | null {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto.createHmac('sha256', getMediaTokenSecret()).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expected);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as MediaTokenPayload;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    if (!['stream', 'download'].includes(parsed.kind)) return null;
    if (!VIDEO_RESOLUTIONS.includes(parsed.resolution)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function formatBytesLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${Math.round(bytes / (1024 * 1024))} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function sanitizeStorageKey(key: string): string | null {
  const clean = path.basename(String(key || '').trim());
  if (!clean || clean.includes('..') || clean.startsWith('_')) return null;
  const ext = path.extname(clean).toLowerCase();
  if (!ALLOWED_VIDEO_EXTENSIONS.has(ext)) return null;
  return clean;
}

export function getMimeTypeForVideoFormat(format: string | undefined, category?: VideoSourceCategory): string {
  const fmt = String(format || '').toLowerCase();
  if (fmt === 'm3u8' || category === 'hls') return 'application/vnd.apple.mpegurl';
  if (fmt === 'mpd' || category === 'dash') return 'application/dash+xml';
  if (fmt === 'webm') return 'video/webm';
  if (fmt === 'mkv') return 'video/x-matroska';
  if (fmt === 'mov') return 'video/quicktime';
  if (fmt === 'avi') return 'video/x-msvideo';
  if (fmt === 'm4v') return 'video/x-m4v';
  if (fmt === 'embed' || category === 'embed') return 'text/html';
  return 'video/mp4';
}

export function isEmbedDomainAllowed(rawUrl: string | null | undefined, allowedDomains?: string[]): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    const list = (allowedDomains && allowedDomains.length > 0 ? allowedDomains : DEFAULT_ALLOWED_EMBED_DOMAINS)
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean);
    return list.some((domain) => host === domain || host.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
  if (net.isIPv4(clean)) return isPrivateIpv4(clean);
  if (net.isIPv6(clean)) {
    if (clean === '::1' || clean === '::') return true;
    if (clean.startsWith('::ffff:')) {
      return isPrivateIpv4(clean.slice(7));
    }
    const firstWord = parseInt(clean.split(':')[0] || '0', 16);
    if ((firstWord & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
    if ((firstWord & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    if ((firstWord & 0xff00) === 0xff00) return true; // multicast
    return false;
  }
  return true;
}

export async function assertSafeExternalUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP and HTTPS protocols are allowed.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Embedded credentials in URLs are not permitted.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Loopback and internal hostnames are blocked for security.');
  }
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Private, loopback, or link-local IP addresses are blocked.');
    }
    return parsed;
  }
  const records = await dns.promises.lookup(host, { all: true });
  if (!records || records.length === 0) {
    throw new Error('Hostname could not be resolved.');
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error('Hostname resolves to a blocked private or internal IP address.');
    }
  }
  return parsed;
}

export async function testVideoSourceUrl(
  rawUrl: string,
  sourceCategory: VideoSourceCategory,
  allowedEmbedDomains?: string[],
): Promise<SourceTestResult> {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { ok: false, playable: false, sourceCategory, message: 'Source URL is empty.' };
  }

  if (trimmed.startsWith('/uploads/') && !trimmed.includes('..')) {
    const rel = trimmed.replace(/^\/uploads\//, '');
    const fullPath = path.resolve(process.cwd(), 'uploads', rel);
    const uploadsRoot = path.resolve(process.cwd(), 'uploads');
    if (fullPath.startsWith(uploadsRoot + path.sep) && fs.existsSync(fullPath)) {
      const stat = fs.statSync(fullPath);
      return {
        ok: true,
        playable: true,
        sourceCategory,
        httpStatus: 200,
        contentType: getMimeTypeForVideoFormat(path.extname(fullPath).slice(1), sourceCategory),
        contentLength: stat.size,
        acceptRanges: true,
        message: 'Local upload asset verified and accessible.',
      };
    }
    return { ok: false, playable: false, sourceCategory, message: 'Local upload file not found.' };
  }

  if (sourceCategory === 'embed' && !isEmbedDomainAllowed(trimmed, allowedEmbedDomains)) {
    return {
      ok: false,
      playable: false,
      sourceCategory,
      message: 'Embed URL must use HTTPS and match a domain in Admin Allowed Embed Domains.',
    };
  }

  try {
    let currentUrl = await assertSafeExternalUrl(trimmed);
    const warnings: string[] = [];
    let response: globalThis.Response | null = null;

    for (let hop = 0; hop <= 3; hop++) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 6500);
      try {
        const headers: Record<string, string> = {
          'User-Agent': 'CinaStar-SourceVerifier/1.0',
        };
        if (sourceCategory === 'mp4') {
          headers.Range = 'bytes=0-4095';
        }
        response = await fetch(currentUrl.toString(), {
          method: 'GET',
          headers,
          redirect: 'manual',
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }

      if (response.status >= 300 && response.status < 400) {
        const loc = response.headers.get('location');
        if (!loc || hop === 3) {
          return {
            ok: false,
            playable: false,
            sourceCategory,
            httpStatus: response.status,
            message: 'Too many redirects or missing Location header.',
          };
        }
        const resolvedNext = new URL(loc, currentUrl).toString();
        if (sourceCategory === 'embed' && !isEmbedDomainAllowed(resolvedNext, allowedEmbedDomains)) {
          return {
            ok: false,
            playable: false,
            sourceCategory,
            httpStatus: response.status,
            message: 'Redirect target is not in Allowed Embed Domains.',
          };
        }
        currentUrl = await assertSafeExternalUrl(resolvedNext);
        continue;
      }
      break;
    }

    if (!response) {
      return { ok: false, playable: false, sourceCategory, message: 'No response received from source server.' };
    }

    const httpStatus = response.status;
    const contentType = response.headers.get('content-type');
    const acceptRanges = (response.headers.get('accept-ranges') || '').toLowerCase().includes('bytes') || httpStatus === 206;
    const contentLengthHeader = response.headers.get('content-length');
    const contentLength = contentLengthHeader ? Number(contentLengthHeader) : null;
    const corsHeader = response.headers.get('access-control-allow-origin');

    // Read small prefix safely
    const reader = response.body?.getReader();
    let sampleText = '';
    if (reader) {
      let bytes = 0;
      const chunks: Uint8Array[] = [];
      while (bytes < 12288) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        chunks.push(value);
        bytes += value.byteLength;
      }
      await reader.cancel().catch(() => undefined);
      sampleText = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8', 0, Math.min(bytes, 4096));
    }

    if (httpStatus < 200 || httpStatus >= 400) {
      return {
        ok: false,
        playable: false,
        sourceCategory,
        httpStatus,
        contentType,
        message: `Source server returned HTTP ${httpStatus}.`,
      };
    }

    if (sourceCategory === 'hls') {
      if (!sampleText.includes('#EXTM3U')) {
        return {
          ok: false,
          playable: false,
          sourceCategory,
          httpStatus,
          contentType,
          corsHeader,
          message: 'URL responded, but content is not a valid #EXTM3U HLS playlist.',
        };
      }
      if (!corsHeader) {
        warnings.push('No Access-Control-Allow-Origin header detected; browser HLS playback requires CORS.');
      }
    } else if (sourceCategory === 'dash') {
      if (!sampleText.includes('<MPD')) {
        return {
          ok: false,
          playable: false,
          sourceCategory,
          httpStatus,
          contentType,
          corsHeader,
          message: 'URL responded, but content is not a valid <MPD MPEG-DASH manifest.',
        };
      }
      if (!corsHeader) {
        warnings.push('No Access-Control-Allow-Origin header detected; browser DASH playback requires CORS.');
      }
    } else if (sourceCategory === 'mp4' && !acceptRanges) {
      warnings.push('Server did not advertise byte-range support; seeking may be limited.');
    }

    return {
      ok: true,
      playable: true,
      sourceCategory,
      httpStatus,
      contentType,
      contentLength: Number.isFinite(contentLength) ? contentLength : null,
      acceptRanges,
      corsHeader,
      warnings,
      message:
        sourceCategory === 'embed'
          ? 'Allowlisted HTTPS embed player verified.'
          : `${sourceCategory.toUpperCase()} source reachable (HTTP ${httpStatus}).`,
    };
  } catch (err) {
    return {
      ok: false,
      playable: false,
      sourceCategory,
      message: err instanceof Error ? err.message : 'Unable to reach video source.',
    };
  }
}

export function validateVideoFileSignature(filePath: string, ext: string): boolean {
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(128);
    const bytesRead = fs.readSync(fd, buf, 0, 128, 0);
    if (bytesRead < 4) return false;
    if (ext === '.m3u8') {
      return buf.subarray(0, bytesRead).toString('utf8').includes('#EXTM3U');
    }
    if (ext === '.mpd') {
      return buf.subarray(0, bytesRead).toString('utf8').includes('<MPD');
    }
    if (ext === '.mp4' || ext === '.mov' || ext === '.m4v') {
      // ISO Base Media / QuickTime atoms: ftyp, moov, wide, free, mdat
      const headAscii = buf.subarray(0, Math.min(bytesRead, 32)).toString('ascii');
      const atom4 = buf.subarray(4, 8).toString('ascii');
      return (
        ['ftyp', 'moov', 'wide', 'free', 'mdat', 'pnot'].includes(atom4) ||
        headAscii.includes('ftyp') ||
        headAscii.includes('moov')
      );
    }
    if (ext === '.avi') {
      // RIFF....AVI
      return (
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii').startsWith('AVI')
      );
    }
    if (ext === '.webm' || ext === '.mkv') {
      // EBML header: 0x1A 0x45 0xDF 0xA3
      return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
    }
    return false;
  } catch {
    return false;
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

export interface ChunkUploadSession {
  uploadId: string;
  fileName: string;
  ext: string;
  totalChunks: number;
  totalBytes: number;
  chunkSizeBytes: number;
  receivedChunks: Set<number>;
  resolution: VideoResolution;
  userId: number | null;
  createdAt: number;
  updatedAt: number;
}

interface PersistedChunkMeta {
  uploadId: string;
  fileName: string;
  ext: string;
  totalChunks: number;
  totalBytes: number;
  chunkSizeBytes?: number;
  resolution: VideoResolution;
  userId?: number | null;
  createdAt: number;
  updatedAt: number;
}

const chunkSessions = new Map<string, ChunkUploadSession>();
const uploadInitBuckets = new Map<string, number[]>();

function isUploadInitRateLimited(actorId: number | null, maxPerHour: number): boolean {
  if (maxPerHour <= 0) return false;
  const key = `vid_init:${actorId ?? 'anon'}`;
  const now = Date.now();
  const cutoff = now - 3600 * 1000;
  const list = (uploadInitBuckets.get(key) || []).filter((ts) => ts >= cutoff);
  if (list.length >= maxPerHour) {
    uploadInitBuckets.set(key, list);
    return true;
  }
  list.push(now);
  uploadInitBuckets.set(key, list);
  return false;
}

function isSafeUploadId(uploadId: string): boolean {
  return /^vid_\d+_[a-f0-9]{12,32}$/.test(uploadId);
}

function getChunkPartFilename(chunkIndex: number): string {
  return `part_${chunkIndex.toString().padStart(7, '0')}`;
}

function findExistingPartFile(uploadDir: string, chunkIndex: number): string | null {
  const padded7 = path.join(uploadDir, `part_${chunkIndex.toString().padStart(7, '0')}`);
  if (fs.existsSync(padded7)) return padded7;
  const padded5 = path.join(uploadDir, `part_${chunkIndex.toString().padStart(5, '0')}`);
  if (fs.existsSync(padded5)) return padded5;
  return null;
}

function getRetentionMs(settings?: StoredStorageSettings): number {
  const hours = Math.max(1, Math.min(720, Number(settings?.chunkRetentionHours || 24)));
  return hours * 3600 * 1000;
}

function writeSessionMeta(chunksDir: string, session: ChunkUploadSession): void {
  const dir = path.join(chunksDir, session.uploadId);
  fs.mkdirSync(dir, { recursive: true });
  const meta: PersistedChunkMeta = {
    uploadId: session.uploadId,
    fileName: session.fileName,
    ext: session.ext,
    totalChunks: session.totalChunks,
    totalBytes: session.totalBytes,
    chunkSizeBytes: session.chunkSizeBytes,
    resolution: session.resolution,
    userId: session.userId,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
  };
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta), 'utf8');
}

function loadSessionFromDisk(uploadId: string, settings?: StoredStorageSettings): ChunkUploadSession | null {
  if (!isSafeUploadId(uploadId)) return null;
  const cached = chunkSessions.get(uploadId);
  if (cached) return cached;

  const { chunksDir } = getActiveStorageDirs(settings);
  const uploadDir = path.join(chunksDir, uploadId);
  const metaPath = path.join(uploadDir, 'meta.json');
  if (!fs.existsSync(metaPath)) return null;
  try {
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as PersistedChunkMeta;
    const retentionMs = getRetentionMs(settings);
    if (Date.now() - meta.updatedAt > retentionMs && Date.now() - meta.createdAt > retentionMs) {
      fs.rmSync(uploadDir, { recursive: true, force: true });
      return null;
    }
    const received = new Set<number>();
    for (const file of fs.readdirSync(uploadDir)) {
      const m = file.match(/^part_(\d+)$/);
      if (m) {
        const idx = Number(m[1]);
        if (idx >= 0 && idx < meta.totalChunks) received.add(idx);
      }
    }
    const session: ChunkUploadSession = {
      uploadId: meta.uploadId,
      fileName: meta.fileName,
      ext: meta.ext,
      totalChunks: meta.totalChunks,
      totalBytes: meta.totalBytes,
      chunkSizeBytes: meta.chunkSizeBytes || 4 * 1024 * 1024,
      resolution: meta.resolution,
      userId: meta.userId ?? null,
      createdAt: meta.createdAt,
      updatedAt: meta.updatedAt,
      receivedChunks: received,
    };
    chunkSessions.set(uploadId, session);
    return session;
  } catch {
    return null;
  }
}

export function upsertDbUploadSession(
  db: DatabaseState,
  session: ChunkUploadSession,
  patch: Partial<{
    status: 'uploading' | 'paused' | 'completed' | 'failed' | 'cancelled';
    uploadedBytes: number;
    storageKey: string | null;
    errorMessage: string | null;
  }> = {},
): void {
  const { chunksDir } = getActiveStorageDirs(db.storageSettings);
  const uploadDir = path.join(chunksDir, session.uploadId);
  let uploadedBytes = patch.uploadedBytes ?? 0;
  if (patch.uploadedBytes === undefined && fs.existsSync(uploadDir)) {
    for (const idx of session.receivedChunks) {
      const p = findExistingPartFile(uploadDir, idx);
      if (p) uploadedBytes += fs.statSync(p).size;
    }
  }
  const receivedArr = Array.from(session.receivedChunks).sort((a, b) => a - b);
  const existingIdx = db.uploadSessions.findIndex((s) => s.uploadId === session.uploadId);
  const prev = existingIdx >= 0 ? db.uploadSessions[existingIdx] : null;

  const entry = {
    uploadId: session.uploadId,
    fileName: session.fileName,
    ext: session.ext,
    resolution: session.resolution,
    storageProvider: db.storageSettings.activeProvider,
    totalBytes: session.totalBytes,
    uploadedBytes: patch.status === 'completed' ? session.totalBytes : uploadedBytes,
    totalChunks: session.totalChunks,
    receivedChunksCount: patch.status === 'completed' ? session.totalChunks : receivedArr.length,
    receivedChunks: patch.status === 'completed' ? [] : receivedArr,
    chunkSizeBytes: session.chunkSizeBytes,
    status: patch.status || prev?.status || 'uploading',
    storageKey: patch.storageKey !== undefined ? patch.storageKey : prev?.storageKey || null,
    errorMessage: patch.errorMessage !== undefined ? patch.errorMessage : prev?.errorMessage || null,
    createdAt: prev?.createdAt || new Date(session.createdAt).toISOString(),
    updatedAt: new Date(session.updatedAt).toISOString(),
  };

  if (existingIdx >= 0) {
    db.uploadSessions[existingIdx] = entry;
  } else {
    db.uploadSessions.unshift(entry);
    if (db.uploadSessions.length > 100) db.uploadSessions.length = 100;
  }
}

export function cleanupStaleUploadChunks(db?: DatabaseState, forceAll = false): {
  removedFolders: number;
  freedBytes: number;
} {
  const settings = db?.storageSettings || createDefaultStorageSettings();
  const { chunksDir } = getActiveStorageDirs(settings);
  if (!fs.existsSync(chunksDir)) return { removedFolders: 0, freedBytes: 0 };

  const cutoff = Date.now() - getRetentionMs(settings);
  let removedFolders = 0;
  let freedBytes = 0;

  const dirSize = (p: string): number => {
    let bytes = 0;
    try {
      for (const item of fs.readdirSync(p, { withFileTypes: true })) {
        const full = path.join(p, item.name);
        if (item.isDirectory()) bytes += dirSize(full);
        else if (item.isFile()) bytes += fs.statSync(full).size;
      }
    } catch {
      // non-fatal
    }
    return bytes;
  };

  try {
    for (const entry of fs.readdirSync(chunksDir)) {
      const dir = path.join(chunksDir, entry);
      const stat = fs.statSync(dir);
      if (entry === '_incoming') {
        if (stat.isDirectory()) {
          for (const f of fs.readdirSync(dir)) {
            const fp = path.join(dir, f);
            const fstat = fs.statSync(fp);
            if (forceAll || fstat.mtimeMs < Date.now() - 3600 * 1000) {
              freedBytes += fstat.size;
              fs.rmSync(fp, { force: true });
            }
          }
        }
        continue;
      }
      if (stat.isDirectory() && (forceAll || stat.mtimeMs < cutoff)) {
        freedBytes += dirSize(dir);
        chunkSessions.delete(entry);
        fs.rmSync(dir, { recursive: true, force: true });
        removedFolders += 1;
        if (db) {
          const rec = db.uploadSessions.find((s) => s.uploadId === entry);
          if (rec && (rec.status === 'uploading' || rec.status === 'paused')) {
            rec.status = 'cancelled';
            rec.errorMessage = forceAll ? 'Chunks purged by administrator' : 'Expired abandoned chunk session';
            rec.updatedAt = new Date().toISOString();
          }
        }
      }
    }
  } catch {
    // Non-fatal cleanup
  }
  return { removedFolders, freedBytes };
}

export function initChunkedVideoUpload(
  db: DatabaseState,
  actor: { id: number; email: string } | null,
  fileName: string,
  totalBytes: number,
  totalChunks: number,
  resolution: VideoResolution,
  chunkSizeBytes?: number,
): { ok: true; session: ChunkUploadSession } | { ok: false; error: string } {
  const cleanName = path.basename(fileName || 'video.mp4').replace(/[^a-zA-Z0-9._-]/g, '_');
  const ext = path.extname(cleanName).toLowerCase();
  if (!ALLOWED_VIDEO_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      error: 'Unsupported video extension. Allowed: mp4, mkv, mov, avi, webm, m4v, m3u8, mpd',
    };
  }

  const rateLimit = Number(db.storageSettings.uploadRateLimitPerHour || 0);
  if (isUploadInitRateLimited(actor?.id ?? null, rateLimit)) {
    logStorageEvent(db, {
      userId: actor?.id ?? null,
      userEmail: actor?.email,
      severity: 'warning',
      operation: 'upload_init',
      message: `Upload rate limit exceeded (${rateLimit}/hour)`,
    });
    return { ok: false, error: `Hourly upload limit reached (${rateLimit} uploads/hour). Adjust in Storage Settings if needed.` };
  }

  const capacity = detectServerUploadLimits(db.storageSettings);
  if (!Number.isFinite(totalBytes) || totalBytes <= 0) {
    return { ok: false, error: 'Video size must be greater than 0 bytes.' };
  }
  if (totalBytes > capacity.effectiveMaxUploadBytes) {
    const errMsg = `Video size (${formatBytesLabel(totalBytes)}) exceeds current ${capacity.limitingFactorLabel} (${capacity.effectiveMaxUploadFormatted}). ${capacity.recommendedAction}`;
    logStorageEvent(db, {
      userId: actor?.id ?? null,
      userEmail: actor?.email,
      severity: 'warning',
      operation: 'upload_init',
      message: errMsg,
      details: `requestedBytes=${totalBytes}, effectiveMaxBytes=${capacity.effectiveMaxUploadBytes}, ceilingMb=${capacity.configuredMaxUploadMb}`,
    });
    return { ok: false, error: errMsg };
  }

  const maxAllowedCeilingBytes = Math.min(Number.MAX_SAFE_INTEGER, APPLICATION_CEILING_MB * 1024 * 1024);
  if (totalBytes > maxAllowedCeilingBytes) {
    return { ok: false, error: `Video size exceeds theoretical ceiling (${APPLICATION_CEILING_MB.toLocaleString()} MB).` };
  }

  if (!Number.isInteger(totalChunks) || totalChunks < 1 || totalChunks > 1_000_000) {
    return { ok: false, error: 'Invalid chunk count (must be between 1 and 1,000,000).' };
  }

  const { privateDir, chunksDir } = getActiveStorageDirs(db.storageSettings);
  fs.mkdirSync(privateDir, { recursive: true });
  fs.mkdirSync(chunksDir, { recursive: true });
  cleanupStaleUploadChunks(db, false);

  const uploadId = `vid_${Date.now()}_${crypto.randomBytes(8).toString('hex')}`;
  const now = Date.now();
  const effectiveChunkBytes =
    chunkSizeBytes && Number.isFinite(chunkSizeBytes) && chunkSizeBytes > 0
      ? chunkSizeBytes
      : capacity.effectiveChunkSizeMb * 1024 * 1024;

  const session: ChunkUploadSession = {
    uploadId,
    fileName: cleanName,
    ext,
    totalChunks,
    totalBytes,
    chunkSizeBytes: effectiveChunkBytes,
    receivedChunks: new Set<number>(),
    resolution,
    userId: actor?.id ?? null,
    createdAt: now,
    updatedAt: now,
  };
  writeSessionMeta(chunksDir, session);
  chunkSessions.set(uploadId, session);
  upsertDbUploadSession(db, session, { status: 'uploading', uploadedBytes: 0 });
  return { ok: true, session };
}

export function getChunkedUploadStatus(
  uploadId: string,
  db?: DatabaseState,
): {
  uploadId: string;
  fileName: string;
  resolution: VideoResolution;
  status: 'uploading' | 'paused' | 'completed' | 'failed' | 'cancelled';
  totalBytes: number;
  totalChunks: number;
  chunkSizeBytes: number;
  receivedChunks: number[];
  uploadedBytes: number;
} | null {
  const session = loadSessionFromDisk(uploadId, db?.storageSettings);
  if (!session) return null;
  const { chunksDir } = getActiveStorageDirs(db?.storageSettings);
  const uploadDir = path.join(chunksDir, uploadId);
  let uploadedBytes = 0;
  for (const idx of session.receivedChunks) {
    const partPath = findExistingPartFile(uploadDir, idx);
    if (partPath && fs.existsSync(partPath)) {
      uploadedBytes += fs.statSync(partPath).size;
    }
  }
  const dbRecord = db?.uploadSessions.find((s) => s.uploadId === session.uploadId);
  return {
    uploadId: session.uploadId,
    fileName: session.fileName,
    resolution: session.resolution,
    status: dbRecord?.status || 'uploading',
    totalBytes: session.totalBytes,
    totalChunks: session.totalChunks,
    chunkSizeBytes: session.chunkSizeBytes,
    receivedChunks: Array.from(session.receivedChunks).sort((a, b) => a - b),
    uploadedBytes,
  };
}

export function writeChunkPartFromTempFile(
  db: DatabaseState,
  uploadId: string,
  chunkIndex: number,
  tempFilePath: string,
): { ok: true; received: number; total: number; uploadedBytes: number } | { ok: false; error: string } {
  const session = loadSessionFromDisk(uploadId, db.storageSettings);
  if (!session) {
    if (fs.existsSync(tempFilePath)) fs.rmSync(tempFilePath, { force: true });
    return { ok: false, error: 'Upload session not found or expired' };
  }
  if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= session.totalChunks) {
    if (fs.existsSync(tempFilePath)) fs.rmSync(tempFilePath, { force: true });
    return { ok: false, error: 'Invalid chunk index' };
  }

  const { chunksDir } = getActiveStorageDirs(db.storageSettings);
  const uploadDir = path.join(chunksDir, uploadId);
  fs.mkdirSync(uploadDir, { recursive: true });
  const partPath = path.join(uploadDir, getChunkPartFilename(chunkIndex));

  try {
    fs.renameSync(tempFilePath, partPath);
  } catch {
    fs.copyFileSync(tempFilePath, partPath);
    fs.rmSync(tempFilePath, { force: true });
  }

  session.receivedChunks.add(chunkIndex);
  session.updatedAt = Date.now();
  writeSessionMeta(chunksDir, session);

  let uploadedBytes = 0;
  for (const idx of session.receivedChunks) {
    const p = findExistingPartFile(uploadDir, idx);
    if (p) uploadedBytes += fs.statSync(p).size;
  }
  upsertDbUploadSession(db, session, { status: 'uploading', uploadedBytes });

  return { ok: true, received: session.receivedChunks.size, total: session.totalChunks, uploadedBytes };
}

export function writeChunkPart(
  uploadId: string,
  chunkIndex: number,
  buffer: Buffer,
  db?: DatabaseState,
): { ok: true; received: number; total: number } | { ok: false; error: string } {
  const session = loadSessionFromDisk(uploadId, db?.storageSettings);
  if (!session) return { ok: false, error: 'Upload session not found or expired' };
  if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= session.totalChunks) {
    return { ok: false, error: 'Invalid chunk index' };
  }
  const { chunksDir } = getActiveStorageDirs(db?.storageSettings);
  const partPath = path.join(chunksDir, uploadId, getChunkPartFilename(chunkIndex));
  fs.writeFileSync(partPath, buffer);
  session.receivedChunks.add(chunkIndex);
  session.updatedAt = Date.now();
  if (db) {
    upsertDbUploadSession(db, session, { status: 'uploading' });
  }
  return { ok: true, received: session.receivedChunks.size, total: session.totalChunks };
}

export function pauseChunkedVideoUpload(uploadId: string, db?: DatabaseState): boolean {
  const session = loadSessionFromDisk(uploadId, db?.storageSettings);
  if (!session) return false;
  session.updatedAt = Date.now();
  if (db) {
    upsertDbUploadSession(db, session, { status: 'paused' });
  }
  return true;
}

export function cancelChunkedVideoUpload(uploadId: string, db?: DatabaseState): boolean {
  if (!isSafeUploadId(uploadId)) return false;
  chunkSessions.delete(uploadId);
  const { chunksDir } = getActiveStorageDirs(db?.storageSettings);
  const uploadDir = path.join(chunksDir, uploadId);
  let existed = false;
  if (fs.existsSync(uploadDir)) {
    fs.rmSync(uploadDir, { recursive: true, force: true });
    existed = true;
  }
  if (db) {
    const rec = db.uploadSessions.find((s) => s.uploadId === uploadId);
    if (rec) {
      rec.status = 'cancelled';
      rec.updatedAt = new Date().toISOString();
    }
  }
  return existed;
}

function appendPartStreaming(outStream: fs.WriteStream, partPath: string): Promise<number> {
  return new Promise((resolve, reject) => {
    let bytes = 0;
    const reader = fs.createReadStream(partPath);
    reader.on('data', (chunk) => {
      bytes += chunk.length;
      if (!outStream.write(chunk)) {
        reader.pause();
        outStream.once('drain', () => reader.resume());
      }
    });
    reader.on('end', () => resolve(bytes));
    reader.on('error', (err) => reject(err));
  });
}

export async function completeChunkedVideoUpload(
  uploadId: string,
  db?: DatabaseState,
  actor?: { id: number; email: string } | null,
): Promise<
  | {
      ok: true;
      storageKey: string;
      fileName: string;
      fileSizeBytes: number;
      fileSizeLabel: string;
      format: 'mp4' | 'webm' | 'mkv' | 'mov' | 'avi' | 'm4v' | 'm3u8' | 'mpd';
      probedMetadata?: { durationSec?: number; width?: number; height?: number; codec?: string } | null;
    }
  | { ok: false; error: string }
> {
  const settings = db?.storageSettings || createDefaultStorageSettings();
  const { privateDir, chunksDir } = getActiveStorageDirs(settings);
  const session = loadSessionFromDisk(uploadId, settings);
  if (!session) return { ok: false, error: 'Upload session not found or expired' };
  if (session.receivedChunks.size !== session.totalChunks) {
    return {
      ok: false,
      error: `Missing chunks: received ${session.receivedChunks.size} of ${session.totalChunks}`,
    };
  }

  const capacity = detectServerUploadLimits(settings);
  const storageKey = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${session.resolution}${session.ext}`;
  const finalPath = path.join(privateDir, storageKey);
  const uploadDir = path.join(chunksDir, uploadId);
  fs.mkdirSync(privateDir, { recursive: true });

  try {
    const outStream = fs.createWriteStream(finalPath);
    let totalWritten = 0;
    try {
      for (let i = 0; i < session.totalChunks; i++) {
        const partPath = findExistingPartFile(uploadDir, i);
        if (!partPath || !fs.existsSync(partPath)) {
          throw new Error(`Missing chunk part ${i}`);
        }
        totalWritten += await appendPartStreaming(outStream, partPath);
        if (totalWritten > capacity.effectiveMaxUploadBytes) {
          throw new Error(`Assembled file exceeds ${capacity.limitingFactorLabel} (${capacity.effectiveMaxUploadFormatted})`);
        }
      }
      await new Promise<void>((resolve, reject) => {
        outStream.on('finish', resolve);
        outStream.on('error', reject);
        outStream.end();
      });
    } catch (err) {
      outStream.destroy();
      throw err;
    }

    if (!validateVideoFileSignature(finalPath, session.ext)) {
      if (fs.existsSync(finalPath)) fs.unlinkSync(finalPath);
      const errMsg = 'File signature verification failed for video container (malicious or corrupted file blocked)';
      if (db) {
        upsertDbUploadSession(db, session, { status: 'failed', errorMessage: errMsg });
        logStorageEvent(db, {
          userId: actor?.id ?? null,
          userEmail: actor?.email,
          severity: 'warning',
          operation: 'signature_validation',
          uploadId,
          message: errMsg,
          details: `fileName=${session.fileName}`,
        });
      }
      return { ok: false, error: errMsg };
    }

    const probedMetadata = settings.enableBackgroundProbe ? probeVideoFileMetadata(finalPath) : null;
    if (db) {
      upsertDbUploadSession(db, session, {
        status: 'completed',
        uploadedBytes: totalWritten,
        storageKey,
        errorMessage: null,
      });
    }

    const format = session.ext.replace('.', '') as
      | 'mp4'
      | 'webm'
      | 'mkv'
      | 'mov'
      | 'avi'
      | 'm4v'
      | 'm3u8'
      | 'mpd';
    return {
      ok: true,
      storageKey,
      fileName: session.fileName,
      fileSizeBytes: totalWritten,
      fileSizeLabel: formatBytesLabel(totalWritten),
      format,
      probedMetadata,
    };
  } catch (err) {
    if (fs.existsSync(finalPath)) fs.unlinkSync(finalPath);
    const errMsg = err instanceof Error ? err.message : 'Failed to assemble video upload';
    if (db) {
      upsertDbUploadSession(db, session, { status: 'failed', errorMessage: errMsg });
      logStorageEvent(db, {
        userId: actor?.id ?? null,
        userEmail: actor?.email,
        severity: 'error',
        operation: 'upload_assemble',
        uploadId,
        message: errMsg,
      });
    }
    return { ok: false, error: errMsg };
  } finally {
    chunkSessions.delete(uploadId);
    fs.rmSync(uploadDir, { recursive: true, force: true });
  }
}

export function findTargetItem(
  db: DatabaseState,
  targetType: 'movie' | 'series',
  targetIdOrSlug: string,
  episodeCode?: string | null,
): {
  movie: CatalogMovie | null;
  series: CatalogSeries | null;
  episode: EpisodeItem | null;
} {
  if (targetType === 'movie') {
    const movie =
      db.movies.find(
        (m) => (m.id === targetIdOrSlug || m.slug === targetIdOrSlug || m.code === targetIdOrSlug) && !m.deletedAt,
      ) || null;
    return { movie, series: null, episode: null };
  }
  const series =
    db.series.find((s) => s.id === targetIdOrSlug || s.slug === targetIdOrSlug || s.code === targetIdOrSlug) || null;
  if (!series) return { movie: null, series: null, episode: null };
  let episode: EpisodeItem | null = null;
  for (const season of series.seasons || []) {
    const found = episodeCode
      ? season.episodes.find((e) => e.code === episodeCode || e.id === episodeCode)
      : season.episodes[0];
    if (found) {
      episode = found;
      break;
    }
  }
  return { movie: null, series, episode };
}

function userHasActivePremium(db: DatabaseState, user: StoredUserRecord | null): {
  hasPremium: boolean;
  allowedResolutions: VideoResolution[];
  allowDownloads: boolean;
} {
  if (!user) {
    return { hasPremium: false, allowedResolutions: ['240p', '360p', '480p', '720p'], allowDownloads: true };
  }
  if (['super_admin', 'admin', 'moderator'].includes(user.role)) {
    return { hasPremium: true, allowedResolutions: [...VIDEO_RESOLUTIONS], allowDownloads: true };
  }
  const nowMs = Date.now();
  const activeSub = db.subscriptions.find(
    (s) => s.userId === user.id && s.status === 'active' && new Date(s.expiresAt).getTime() > nowMs,
  );
  if (activeSub) {
    const plan = db.plans.find((p) => p.id === activeSub.planId);
    const allowed =
      activeSub.allowedResolutions && activeSub.allowedResolutions.length > 0
        ? activeSub.allowedResolutions
        : plan?.allowedResolutions && plan.allowedResolutions.length > 0
          ? plan.allowedResolutions
          : [...VIDEO_RESOLUTIONS];
    const allowDl = activeSub.allowDownloads ?? plan?.allowDownloads ?? true;
    return { hasPremium: true, allowedResolutions: allowed, allowDownloads: allowDl };
  }
  if (user.role === 'premium_user') {
    return { hasPremium: true, allowedResolutions: [...VIDEO_RESOLUTIONS], allowDownloads: true };
  }
  return { hasPremium: false, allowedResolutions: ['240p', '360p', '480p', '720p'], allowDownloads: true };
}

/**
 * 4-tier strict backend priority access resolver:
 * 1. Super Admin override -> full access to all active sources
 * 2. Individual Movie / Episode resolution access rules
 * 3. Global Resolution Settings
 * 4. User Role & Active Subscription defaults
 */
export function resolveTargetAccess(
  db: DatabaseState,
  user: StoredUserRecord | null,
  targetType: 'movie' | 'series',
  targetIdOrSlug: string,
  episodeCode?: string | null,
): CatalogAccessSummary | null {
  const { movie, series, episode } = findTargetItem(db, targetType, targetIdOrSlug, episodeCode);
  if (targetType === 'movie' && !movie) return null;
  if (targetType === 'series' && !series) return null;

  const isSuperAdmin = user?.role === 'super_admin';
  const isStaff = Boolean(user && ['super_admin', 'admin', 'moderator'].includes(user.role));
  const entitlement = userHasActivePremium(db, user);

  const globalRules = db.globalResolutionSettings?.rules || createDefaultResolutionRules();
  const globalDownloadsEnabled = db.globalResolutionSettings?.downloadsGlobalEnabled !== false;

  const titleDownloadsEnabled =
    targetType === 'movie'
      ? movie!.downloadsEnabled !== false
      : series!.downloadsEnabled !== false && episode?.downloadsEnabled !== false;

  const titlePremiumFallback =
    targetType === 'movie' ? Boolean(movie!.isPremium) : Boolean(episode?.isPremium ?? series!.isPremium);

  const itemRules = targetType === 'movie' ? movie!.resolutionAccess : episode?.resolutionAccess;
  const rawSources: VideoSourceItem[] = (
    targetType === 'movie' ? movie!.videoSources || [] : episode?.videoSources || []
  ).filter((s) => s.status === 'active');

  const subtitles = targetType === 'movie' ? movie!.subtitles || [] : episode?.subtitles || [];
  const trailerUrl = targetType === 'movie' ? movie!.trailerUrl || null : series!.trailerUrl || null;
  const titleName =
    targetType === 'movie'
      ? movie!.title
      : episode
        ? `${series!.title} · ${episode.code}: ${episode.title}`
        : series!.title;

  let resumePositionSec = 0;
  let durationSec = 0;
  if (user) {
    const canonicalId = targetType === 'movie' ? movie!.id : series!.id;
    const hist = user.history.find(
      (h) =>
        h.targetType === targetType &&
        h.targetId === canonicalId &&
        (!episode || !h.episodeCode || h.episodeCode === episode.code),
    );
    if (hist) {
      resumePositionSec = Number(hist.progressSeconds || 0);
      durationSec = Number(hist.durationSeconds || 0);
    }
  }

  const allowedEmbedDomains =
    db.website.allowedEmbedDomains && db.website.allowedEmbedDomains.length > 0
      ? db.website.allowedEmbedDomains
      : DEFAULT_ALLOWED_EMBED_DOMAINS;

  const sortedSources = [...rawSources].sort((a, b) => {
    const resDiff = VIDEO_RESOLUTIONS.indexOf(a.resolution) - VIDEO_RESOLUTIONS.indexOf(b.resolution);
    if (resDiff !== 0) return resDiff;
    const defDiff = Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault));
    if (defDiff !== 0) return defDiff;
    return Number(a.priority ?? 10) - Number(b.priority ?? 10);
  });

  const resolutions: ResolvedSourceAccess[] = sortedSources.map((src) => {
    const perItemRule = itemRules?.[src.resolution];
    const globalRule = globalRules[src.resolution] || { watchAccess: 'free', downloadAccess: 'free' };

    const watchAccessRule: ResolutionAccessLevel =
      perItemRule?.watchAccess ||
      (titlePremiumFallback && ['1080p', '1440p', '2160p'].includes(src.resolution)
        ? 'premium'
        : globalRule.watchAccess);

    const downloadAccessRule: DownloadAccessLevel = !globalDownloadsEnabled || !titleDownloadsEnabled
      ? 'disabled'
      : perItemRule?.downloadAccess ||
        (titlePremiumFallback && ['1080p', '1440p', '2160p'].includes(src.resolution)
          ? 'premium'
          : globalRule.downloadAccess);

    const sourceType: 'upload' | 'url' | 'embed' =
      src.sourceType === 'upload' ? 'upload' : src.sourceType === 'embed' ? 'embed' : 'url';
    const sourceCategory: VideoSourceCategory =
      src.sourceCategory ||
      (sourceType === 'embed' || src.videoFormat === 'embed'
        ? 'embed'
        : src.videoFormat === 'm3u8'
          ? 'hls'
          : src.videoFormat === 'mpd'
            ? 'dash'
            : 'mp4');
    const embedAllowed =
      sourceType === 'embed'
        ? isEmbedDomainAllowed(src.embedUrl || src.externalUrl || src.streamUrl, allowedEmbedDomains)
        : true;
    const hasDownloadUrl = Boolean(
      (sourceType === 'upload' && src.storageKey) ||
        src.downloadUrl ||
        (sourceType === 'url' &&
          ['mp4', 'webm', 'mkv'].includes(src.videoFormat) &&
          (src.streamUrl || src.externalUrl)),
    );

    let watchAllowed = false;
    let lockReason: string | null = null;

    if (isSuperAdmin) {
      watchAllowed = sourceType !== 'embed' || embedAllowed;
      if (!watchAllowed) lockReason = 'Embed domain is not in Allowed Embed Domains';
    } else if (!src.watchEnabled) {
      watchAllowed = false;
      lockReason = 'Streaming disabled by administrator for this quality';
    } else if (sourceType === 'embed' && !embedAllowed) {
      watchAllowed = false;
      lockReason = 'Embed source domain is not authorized by site policy';
    } else if (isStaff) {
      watchAllowed = true;
    } else if (watchAccessRule === 'free') {
      watchAllowed = true;
    } else if (entitlement.hasPremium && entitlement.allowedResolutions.includes(src.resolution)) {
      watchAllowed = true;
    } else {
      watchAllowed = false;
      lockReason = `Requires Premium plan for ${src.resolution} playback`;
    }

    let downloadAllowed = false;
    if (!hasDownloadUrl || sourceType === 'embed') {
      downloadAllowed = false;
    } else if (isSuperAdmin && src.downloadEnabled) {
      downloadAllowed = true;
    } else if (!globalDownloadsEnabled || !titleDownloadsEnabled || !src.downloadEnabled || downloadAccessRule === 'disabled') {
      downloadAllowed = false;
    } else if (isStaff) {
      downloadAllowed = true;
    } else if (downloadAccessRule === 'free') {
      downloadAllowed = true;
    } else if (
      downloadAccessRule === 'premium' &&
      entitlement.hasPremium &&
      entitlement.allowDownloads &&
      entitlement.allowedResolutions.includes(src.resolution)
    ) {
      downloadAllowed = true;
    }

    return {
      resolution: src.resolution,
      sourceId: src.id,
      sourceType,
      sourceCategory,
      sourceLabel: src.sourceLabel || `${src.resolution} ${sourceCategory.toUpperCase()}`,
      providerName: src.providerName || (sourceType === 'upload' ? 'CinaStar Vault' : 'Primary Server'),
      fileSizeBytes: src.fileSizeBytes,
      fileSizeLabel: src.fileSizeLabel,
      videoFormat: src.videoFormat,
      mimeType: getMimeTypeForVideoFormat(src.videoFormat, sourceCategory),
      language: src.language,
      audioQuality: src.audioQuality,
      priority: Number(src.priority ?? 10),
      isDefault: Boolean(src.isDefault),
      hasDownloadUrl,
      embedAllowed,
      watchAccessRule,
      downloadAccessRule,
      watchAllowed,
      downloadAllowed,
      lockReason,
    };
  });

  return {
    targetType,
    targetId: targetType === 'movie' ? movie!.id : series!.id,
    slug: targetType === 'movie' ? movie!.slug : series!.slug,
    episodeCode: episode?.code || null,
    title: titleName,
    year: targetType === 'movie' ? movie!.year : series!.year,
    duration: targetType === 'movie' ? movie!.duration : episode?.duration || '',
    languages: targetType === 'movie' ? movie!.languages : series!.language || 'Original',
    rating: targetType === 'movie' ? movie!.imdbRating || movie!.rating : series!.rating,
    synopsis: targetType === 'movie' ? movie!.synopsis : episode?.synopsis || series!.synopsis,
    posterUrl: targetType === 'movie' ? movie!.poster?.url || null : series!.poster?.url || null,
    backdropUrl: targetType === 'movie' ? movie!.backdrop?.url || null : episode?.thumbnail?.url || series!.backdrop?.url || null,
    trailerUrl,
    defaultQuality: targetType === 'movie' ? movie!.defaultQuality || 'auto' : 'auto',
    allowedEmbedDomains,
    downloadsEnabled: globalDownloadsEnabled && titleDownloadsEnabled,
    resumePositionSec,
    durationSec,
    subtitles,
    resolutions,
  };
}

export function findVideoSourceForToken(db: DatabaseState, payload: MediaTokenPayload): VideoSourceItem | null {
  const { movie, episode } = findTargetItem(db, payload.targetType, payload.targetId, payload.episodeCode);
  const sources = (payload.targetType === 'movie' ? movie?.videoSources || [] : episode?.videoSources || []).filter(
    (s) => s.status === 'active',
  );
  if (payload.sourceId) {
    const exact = sources.find((s) => s.id === payload.sourceId);
    if (exact) return exact;
  }
  return sources.find((s) => s.resolution === payload.resolution) || null;
}

export function streamLocalVideoFile(
  req: Request,
  res: Response,
  filePath: string,
  contentType: string,
  downloadFileName: string | null,
): void {
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Video file not found in private storage' });
    return;
  }
  const stat = fs.statSync(filePath);
  const total = stat.size;
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=300');

  if (downloadFileName) {
    const safeName = path.basename(downloadFileName).replace(/[^a-zA-Z0-9._ -]/g, '_');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
  }

  const rangeHeader = req.headers.range;
  if (rangeHeader && typeof rangeHeader === 'string' && !downloadFileName) {
    const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
    if (!match) {
      res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
      return;
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(total - 1, Number(match[2])) : Math.min(total - 1, start + 2 * 1024 * 1024 - 1);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) {
      res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
      return;
    }
    const chunkSize = end - start + 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
    res.setHeader('Content-Length', String(chunkSize));
    res.setHeader('Content-Type', contentType);
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.status(200);
  res.setHeader('Content-Length', String(total));
  res.setHeader('Content-Type', contentType);
  fs.createReadStream(filePath).pipe(res);
}
