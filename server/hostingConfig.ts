import { execFileSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  AppEnvironment,
  DeploymentCheckItem,
  DeploymentValidationResult,
  EffectiveCapacitySummary,
  ExternalVideoSourceSummary,
  HostingProfileId,
  ServerLimitItem,
  StorageErrorLogEntry,
  StorageOverviewPayload,
  StorageProviderType,
  StorageSettingsConfig,
  StoredVideoFileItem,
  UploadSessionSummary,
  VideoResolution,
} from '../src/types/platform';
import { APPLICATION_CEILING_MB, DatabaseState, StoredStorageSettings } from './store';

export const HOSTING_PROFILES_CATALOG: StorageOverviewPayload['hostingProfiles'] = [
  {
    id: 'auto',
    label: 'Auto-Detect Hosting Environment',
    runtime: 'Adaptive (Node.js / PHP)',
    recommendedProvider: 'local',
    notes: 'Automatically inspects OS, reverse proxy headers, server paths, and runtime capabilities.',
  },
  {
    id: 'xampp-local',
    label: 'XAMPP Local Development (Windows)',
    runtime: 'Apache + PHP 8.2+ / Local Vite+Node',
    recommendedProvider: 'local',
    notes: 'Ideal for Windows local testing; supports chunked uploads bypassing default PHP single-request caps.',
  },
  {
    id: 'hostinger-shared',
    label: 'Hostinger Shared Hosting (hPanel)',
    runtime: 'LiteSpeed / Apache + PHP 8.2+ PDO',
    recommendedProvider: 's3',
    notes: 'Shared PHP process limits single requests; use 4 MB chunks or S3-compatible object storage for multi-GB videos.',
  },
  {
    id: 'hostinger-vps',
    label: 'Hostinger VPS (KVM Linux)',
    runtime: 'Node.js / Nginx / Apache + MySQL 8+',
    recommendedProvider: 'local',
    notes: 'Full VPS disk and streaming freedom; store private videos outside public_html.',
  },
  {
    id: 'cpanel-hosting',
    label: 'cPanel Hosting',
    runtime: 'Apache / LiteSpeed + PHP 8.2+ / CloudLinux',
    recommendedProvider: 's3',
    notes: 'Respects CloudLinux LVE memory & disk quotas; keeps video vault outside public_html.',
  },
  {
    id: 'apache-hosting',
    label: 'Apache HTTP Server',
    runtime: 'Apache 2.4+ (mod_rewrite + LimitRequestBody)',
    recommendedProvider: 'local',
    notes: 'Includes .htaccess protection for uploads and private directories.',
  },
  {
    id: 'nginx-hosting',
    label: 'Nginx Reverse Proxy + Node/PHP-FPM',
    runtime: 'Nginx + Node.js Express or PHP-FPM',
    recommendedProvider: 'local',
    notes: 'Configure client_max_body_size >= chunk size and proxy_request_buffering off for streaming.',
  },
  {
    id: 'linux-vps',
    label: 'Linux VPS (Ubuntu / Debian / AlmaLinux)',
    runtime: 'Node.js + systemd + Nginx/Apache',
    recommendedProvider: 'local',
    notes: 'Recommended dedicated mount (e.g. /var/cinastar_vault) outside web root with systemd service.',
  },
  {
    id: 'dedicated-server',
    label: 'Dedicated Bare-Metal Server',
    runtime: 'Node.js + MySQL 8 + NVMe RAID',
    recommendedProvider: 'local',
    notes: 'High-throughput disk I/O with optional ffmpeg background inspection & multi-TB storage.',
  },
  {
    id: 'cloud-hosting',
    label: 'Cloud Container / PaaS / Kubernetes',
    runtime: 'Node.js Stateless Container + S3',
    recommendedProvider: 's3',
    notes: 'Ephemeral container filesystems reset on redeploy; configure S3-compatible object storage for durable media.',
  },
];

const DEFAULT_PRIVATE_DIR = path.resolve(process.cwd(), 'storage', 'private_videos');
const LOGS_DIR = path.resolve(process.cwd(), 'logs');
const STORAGE_LOG_FILE = path.join(LOGS_DIR, 'storage-errors.log');

export function detectHostingProfile(): Exclude<HostingProfileId, 'auto'> {
  if (process.env.K_SERVICE || process.env.CLOUD_RUN_JOB || process.env.RAILWAY_ENVIRONMENT || process.env.RENDER) {
    return 'cloud-hosting';
  }
  if (os.platform() === 'win32') {
    return 'xampp-local';
  }
  const cwd = process.cwd().toLowerCase();
  if (cwd.includes('public_html') && cwd.includes('u') && fs.existsSync('/home')) {
    return 'hostinger-shared';
  }
  if (fs.existsSync('/usr/local/cpanel')) {
    return 'cpanel-hosting';
  }
  if (fs.existsSync('/etc/nginx')) {
    return 'nginx-hosting';
  }
  if (fs.existsSync('/etc/apache2') || fs.existsSync('/etc/httpd')) {
    return 'apache-hosting';
  }
  const totalMemGb = os.totalmem() / (1024 * 1024 * 1024);
  if (totalMemGb >= 32) {
    return 'dedicated-server';
  }
  return 'linux-vps';
}

export function resolveStoragePaths(settings: StoredStorageSettings): {
  resolvedLocalPath: string;
  resolvedTempChunkPath: string;
  outsideWebRoot: boolean;
} {
  const projectRoot = path.resolve(process.cwd());
  const publicUploadsRoot = path.resolve(projectRoot, 'uploads');
  const distRoot = path.resolve(projectRoot, 'dist');

  const resolveCandidate = (raw: string, fallback: string): string => {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return fallback;
    const resolved = path.isAbsolute(trimmed) ? path.resolve(trimmed) : path.resolve(projectRoot, trimmed);
    // Security: block placing private video vault inside public uploads/ or dist/
    if (
      resolved === publicUploadsRoot ||
      resolved.startsWith(publicUploadsRoot + path.sep) ||
      resolved === distRoot ||
      resolved.startsWith(distRoot + path.sep)
    ) {
      return fallback;
    }
    return resolved;
  };

  const resolvedLocalPath = resolveCandidate(settings.localStoragePath, DEFAULT_PRIVATE_DIR);
  const resolvedTempChunkPath = resolveCandidate(
    settings.tempChunkPath,
    path.join(resolvedLocalPath, '_chunks'),
  );
  const outsideWebRoot = !resolvedLocalPath.startsWith(distRoot) && !resolvedLocalPath.startsWith(publicUploadsRoot);

  return { resolvedLocalPath, resolvedTempChunkPath, outsideWebRoot };
}

export function formatMbCapacityLabel(mb: number): string {
  if (!Number.isFinite(mb) || mb <= 0) return '0 MB';
  if (mb >= 1024 * 1024 * 1024) {
    return `${(mb / (1024 * 1024 * 1024)).toLocaleString(undefined, { maximumFractionDigits: 2 })} PB`;
  }
  if (mb >= 1024 * 1024) {
    return `${(mb / (1024 * 1024)).toLocaleString(undefined, { maximumFractionDigits: 2 })} TB`;
  }
  if (mb >= 1024) {
    return `${(mb / 1024).toLocaleString(undefined, { maximumFractionDigits: 2 })} GB`;
  }
  return `${Math.round(mb).toLocaleString()} MB`;
}

export function getDirectorySizeBytes(dirPath: string): number {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dirPath, entry.name);
      if (entry.name === '_chunks') continue;
      if (entry.isDirectory()) {
        total += getDirectorySizeBytes(full);
      } else if (entry.isFile()) {
        total += fs.statSync(full).size;
      }
    }
  } catch {
    // non-fatal
  }
  return total;
}

function getTreeSizeIncludingSubdirs(dirPath: string): number {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        total += getTreeSizeIncludingSubdirs(full);
      } else if (entry.isFile()) {
        total += fs.statSync(full).size;
      }
    }
  } catch {
    // non-fatal
  }
  return total;
}

export function getDiskStats(targetDir: string): { totalBytes: number; freeBytes: number } {
  try {
    fs.mkdirSync(targetDir, { recursive: true });
    const stats = fs.statfsSync(targetDir);
    const bsize = Number(stats.bsize || 4096);
    const totalBytes = Number(stats.blocks || 0) * bsize;
    const freeBytes = Number(stats.bavail ?? stats.bfree ?? 0) * bsize;
    return {
      totalBytes: Number.isFinite(totalBytes) ? totalBytes : 0,
      freeBytes: Number.isFinite(freeBytes) ? freeBytes : 0,
    };
  } catch {
    return { totalBytes: 0, freeBytes: 0 };
  }
}

let cachedMediaBinaries: { ffmpeg: boolean; ffprobe: boolean; checkedAt: number } | null = null;
export function detectMediaBinaries(): { ffmpeg: boolean; ffprobe: boolean } {
  if (cachedMediaBinaries && Date.now() - cachedMediaBinaries.checkedAt < 60_000) {
    return { ffmpeg: cachedMediaBinaries.ffmpeg, ffprobe: cachedMediaBinaries.ffprobe };
  }
  const probeBin = (bin: 'ffmpeg' | 'ffprobe'): boolean => {
    try {
      execFileSync(bin, ['-version'], { stdio: 'ignore', timeout: 1500 });
      return true;
    } catch {
      return false;
    }
  };
  const ffmpeg = probeBin('ffmpeg');
  const ffprobe = probeBin('ffprobe');
  cachedMediaBinaries = { ffmpeg, ffprobe, checkedAt: Date.now() };
  return { ffmpeg, ffprobe };
}

export function hasS3EnvCredentials(): boolean {
  const key = String(process.env.S3_ACCESS_KEY_ID || '').trim();
  const secret = String(process.env.S3_SECRET_ACCESS_KEY || '').trim();
  return key.length >= 4 && secret.length >= 8;
}

export function buildStorageSettingsResponse(settings: StoredStorageSettings): StorageSettingsConfig {
  const { resolvedLocalPath, resolvedTempChunkPath, outsideWebRoot } = resolveStoragePaths(settings);
  const detected = detectHostingProfile();
  return {
    appEnvironment: settings.appEnvironment,
    hostingProfile: settings.hostingProfile,
    detectedHostingProfile: settings.hostingProfile === 'auto' ? detected : settings.hostingProfile,
    runtimeEngine: 'express-node',
    activeProvider: settings.activeProvider,
    localStoragePath: settings.localStoragePath,
    resolvedLocalPath,
    tempChunkPath: settings.tempChunkPath,
    resolvedTempChunkPath,
    outsideWebRoot,
    configuredMaxUploadMb: settings.configuredMaxUploadMb,
    chunkSizeMb: settings.chunkSizeMb,
    chunkRetentionHours: settings.chunkRetentionHours,
    proxyBodyLimitMb: settings.proxyBodyLimitMb,
    uploadRateLimitPerHour: settings.uploadRateLimitPerHour,
    storageQuotaGb: settings.storageQuotaGb,
    enableBackgroundProbe: settings.enableBackgroundProbe,
    s3: {
      ...settings.s3,
      hasCredentials: hasS3EnvCredentials() && Boolean(settings.s3.bucket && settings.s3.endpoint),
    },
    updatedAt: settings.updatedAt,
  };
}

export function detectServerUploadLimits(settings: StoredStorageSettings): EffectiveCapacitySummary {
  const { resolvedLocalPath, resolvedTempChunkPath } = resolveStoragePaths(settings);
  const publicUploadsDir = path.resolve(process.cwd(), 'uploads');
  const disk = getDiskStats(resolvedLocalPath);
  const diskUsedByVideosBytes = getDirectorySizeBytes(resolvedLocalPath);
  const diskUsedByChunksBytes = getTreeSizeIncludingSubdirs(resolvedTempChunkPath);
  const diskUsedByPublicUploadsBytes = getTreeSizeIncludingSubdirs(publicUploadsDir);
  const bins = detectMediaBinaries();

  const isS3Active = settings.activeProvider === 's3';
  const s3Ready = isS3Active && hasS3EnvCredentials() && Boolean(settings.s3.bucket && settings.s3.endpoint);
  const reserveBufferMb = 100;
  const rawFreeMb = Math.floor(disk.freeBytes / (1024 * 1024));
  const usableDiskMb = Math.max(0, rawFreeMb - reserveBufferMb);
  const configuredMb = Math.max(50, Math.min(APPLICATION_CEILING_MB, Number(settings.configuredMaxUploadMb || APPLICATION_CEILING_MB)));

  const quotaLimitBytes = settings.storageQuotaGb > 0 ? settings.storageQuotaGb * 1024 * 1024 * 1024 : null;
  const quotaRemainingBytes =
    quotaLimitBytes !== null ? Math.max(0, quotaLimitBytes - diskUsedByVideosBytes) : null;
  const quotaRemainingMb = quotaRemainingBytes !== null ? Math.floor(quotaRemainingBytes / (1024 * 1024)) : null;

  const s3MaxObjectMb = Math.max(1024, (settings.s3.maxObjectSizeGb || 5000) * 1024);

  const effectiveChunkSizeMb =
    settings.proxyBodyLimitMb > 0 && settings.chunkSizeMb > settings.proxyBodyLimitMb
      ? Math.max(1, settings.proxyBodyLimitMb)
      : settings.chunkSizeMb;

  // Determine the lowest applicable infrastructure ceiling honestly
  const candidates: Array<{ key: string; label: string; limitMb: number }> = [
    { key: 'app_ceiling', label: 'Configured Application Ceiling', limitMb: configuredMb },
  ];

  if (!isS3Active) {
    candidates.push({
      key: 'disk_space',
      label: 'Available Local Disk Space',
      limitMb: usableDiskMb,
    });
    if (quotaRemainingMb !== null) {
      candidates.push({
        key: 'storage_quota',
        label: 'Configured Storage Vault Quota',
        limitMb: quotaRemainingMb,
      });
    }
  } else {
    candidates.push({
      key: 's3_object_limit',
      label: s3Ready ? 'S3-Compatible Object Limit (5 TB)' : 'S3 Credentials Missing (Not Ready)',
      limitMb: s3Ready ? s3MaxObjectMb : 0,
    });
    if (quotaRemainingMb !== null) {
      candidates.push({
        key: 'storage_quota',
        label: 'Configured Storage Vault Quota',
        limitMb: quotaRemainingMb,
      });
    }
  }

  // Node.js max single upload bounded cleanly by chunk engine unless disk/S3 is smaller
  const bottleneck = candidates.reduce((min, cur) => (cur.limitMb < min.limitMb ? cur : min), candidates[0]);
  const effectiveMaxUploadMb = Math.max(0, bottleneck.limitMb);
  const effectiveMaxUploadBytes = Math.min(Number.MAX_SAFE_INTEGER, effectiveMaxUploadMb * 1024 * 1024);

  const checks: ServerLimitItem[] = [
    {
      key: 'app_ceiling',
      label: 'Configured App Maximum Upload Size',
      layer: 'application',
      limitMb: configuredMb,
      rawValue: `${configuredMb.toLocaleString()} MB (${formatMbCapacityLabel(configuredMb)})`,
      bypassedByChunking: false,
      isBottleneck: bottleneck.key === 'app_ceiling',
      status: bottleneck.key === 'app_ceiling' ? 'bottleneck' : 'ok',
      notes: 'Admin-configurable application ceiling (up to 99,999,999,999 MB). Actual uploads are capped by real disk/provider space.',
    },
    {
      key: 'disk_space',
      label: 'Server Filesystem Free Disk Space',
      layer: 'filesystem',
      limitMb: usableDiskMb,
      rawValue: `${rawFreeMb.toLocaleString()} MB free / ${Math.round(disk.totalBytes / (1024 * 1024)).toLocaleString()} MB total`,
      bypassedByChunking: false,
      isBottleneck: bottleneck.key === 'disk_space',
      status: usableDiskMb < 500 ? 'warning' : bottleneck.key === 'disk_space' ? 'bottleneck' : 'ok',
      notes: isS3Active
        ? 'Bypassed for S3 direct-to-object-storage uploads; local disk holds only temporary buffers.'
        : 'Real OS disk capacity reported by statfsSync (100 MB system safety buffer reserved).',
    },
    {
      key: 'nodejs_streaming',
      label: 'Node.js Express Streaming Chunk Limit',
      layer: 'nodejs',
      limitMb: null,
      rawValue: `${effectiveChunkSizeMb} MB per chunk (disk-buffered O(1) RAM assembly)`,
      bypassedByChunking: true,
      isBottleneck: false,
      status: 'ok',
      notes: 'Chunks write directly to disk and assemble sequentially via streams without loading multi-GB files into memory.',
    },
    {
      key: 'proxy_body_limit',
      label: 'Reverse Proxy / Web Server Body Limit',
      layer: 'proxy',
      limitMb: settings.proxyBodyLimitMb > 0 ? settings.proxyBodyLimitMb : null,
      rawValue: settings.proxyBodyLimitMb > 0 ? `${settings.proxyBodyLimitMb} MB per HTTP request` : 'Unrestricted / Chunk-Safe',
      bypassedByChunking: true,
      isBottleneck: false,
      status: settings.proxyBodyLimitMb > 0 && settings.chunkSizeMb > settings.proxyBodyLimitMb ? 'warning' : 'bypassed',
      notes:
        settings.proxyBodyLimitMb > 0
          ? `Chunking auto-caps each HTTP request to <= ${effectiveChunkSizeMb} MB so multi-GB files upload reliably.`
          : 'Configure Proxy Body Limit in Storage Settings if Apache/Nginx/Cloudflare caps individual POST requests.',
    },
    {
      key: 'php_limits',
      label: 'PHP 8.2+ Runtime Limits (XAMPP / Shared Hosting)',
      layer: 'php',
      limitMb: null,
      rawValue: 'Runtime: Node.js active · PHP endpoints enforce chunking (<= 4 MB/request)',
      bypassedByChunking: true,
      isBottleneck: false,
      status: 'bypassed',
      notes: 'Live PHP ini_get() limits (upload_max_filesize, post_max_size, memory_limit) inspect automatically when served by PHP Apache/LiteSpeed.',
    },
    {
      key: 'storage_provider',
      label: isS3Active ? 'S3-Compatible Object Storage Limit' : 'Private Local Filesystem Constraints',
      layer: 'storage',
      limitMb: isS3Active ? s3MaxObjectMb : null,
      rawValue: isS3Active
        ? s3Ready
          ? `${settings.s3.maxObjectSizeGb.toLocaleString()} GB max object (${settings.s3.bucket})`
          : 'Not configured (missing S3_BUCKET / S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY)'
        : os.platform() === 'win32'
          ? 'NTFS supported (>16 TB); FAT32 drives cap single files at 4 GB'
          : 'POSIX ext4/XFS/APFS large-file storage outside web root',
      bypassedByChunking: false,
      isBottleneck: bottleneck.key === 's3_object_limit',
      status: isS3Active && !s3Ready ? 'warning' : bottleneck.key === 's3_object_limit' ? 'bottleneck' : 'ok',
      notes: isS3Active
        ? 'Direct presigned browser-to-S3 uploads bypass web server disk and proxy body limits.'
        : 'Stored inside private directory outside web root with safe randomized filenames.',
    },
    {
      key: 'database_bigint',
      label: 'MySQL / MariaDB Schema Size Ceiling',
      layer: 'database',
      limitMb: null,
      rawValue: 'BIGINT UNSIGNED (up to 18.4 EB per media record)',
      bypassedByChunking: false,
      isBottleneck: false,
      status: 'ok',
      notes: 'Binary chunks reside on disk/S3 rather than MySQL BLOB packets, so max_allowed_packet never blocks large video uploads.',
    },
  ];

  if (quotaRemainingMb !== null) {
    checks.push({
      key: 'storage_quota',
      label: 'Admin Configured Vault Storage Quota',
      layer: 'application',
      limitMb: quotaRemainingMb,
      rawValue: `${quotaRemainingMb.toLocaleString()} MB remaining of ${settings.storageQuotaGb.toLocaleString()} GB`,
      bypassedByChunking: false,
      isBottleneck: bottleneck.key === 'storage_quota',
      status: quotaRemainingMb < 500 ? 'warning' : bottleneck.key === 'storage_quota' ? 'bottleneck' : 'ok',
      notes: 'Enforced before initializing new uploads to prevent server disk exhaustion.',
    });
  }

  let recommendedAction = 'Storage capacity is healthy for chunked video uploads.';
  if (isS3Active && !s3Ready) {
    recommendedAction = 'Complete S3 bucket, endpoint, and environment variable credentials (S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY), or switch active provider to Local Storage.';
  } else if (bottleneck.key === 'disk_space') {
    recommendedAction = `Effective limit is bounded by real server disk space (${formatMbCapacityLabel(effectiveMaxUploadMb)} free). Connect S3-compatible object storage or attach larger block volume to exceed local disk capacity.`;
  } else if (bottleneck.key === 'app_ceiling' && configuredMb < APPLICATION_CEILING_MB) {
    recommendedAction = `Effective limit matches your configured ceiling (${formatMbCapacityLabel(configuredMb)}). Increase up to 99,999,999,999 MB if hardware/S3 allows.`;
  }

  return {
    configuredMaxUploadMb: configuredMb,
    configuredMaxUploadFormatted: `${configuredMb.toLocaleString()} MB (${formatMbCapacityLabel(configuredMb)})`,
    effectiveMaxUploadMb,
    effectiveMaxUploadBytes,
    effectiveMaxUploadFormatted: `${effectiveMaxUploadMb.toLocaleString()} MB (${formatMbCapacityLabel(effectiveMaxUploadMb)})`,
    effectiveChunkSizeMb,
    limitingFactorKey: bottleneck.key,
    limitingFactorLabel: bottleneck.label,
    canAcceptTheoreticalCeiling: effectiveMaxUploadMb >= APPLICATION_CEILING_MB,
    recommendedAction,
    diskTotalBytes: disk.totalBytes,
    diskFreeBytes: disk.freeBytes,
    diskUsedByVideosBytes,
    diskUsedByChunksBytes,
    diskUsedByPublicUploadsBytes,
    quotaLimitBytes,
    quotaRemainingBytes,
    ffmpegAvailable: bins.ffmpeg,
    ffprobeAvailable: bins.ffprobe,
    checks,
  };
}

export function logStorageEvent(
  db: DatabaseState,
  entry: {
    userId: number | null;
    userEmail?: string | null;
    severity: 'info' | 'warning' | 'error';
    operation: string;
    provider?: string;
    uploadId?: string | null;
    message: string;
    details?: string | null;
  },
): void {
  const createdAt = new Date().toISOString();
  const record: StorageErrorLogEntry = {
    id: db.nextIds.storageLog++,
    userId: entry.userId,
    userEmail: entry.userEmail || null,
    severity: entry.severity,
    operation: entry.operation,
    provider: entry.provider || db.storageSettings.activeProvider,
    uploadId: entry.uploadId || null,
    message: entry.message.slice(0, 1000),
    details: entry.details ? entry.details.slice(0, 1000) : null,
    createdAt,
  };
  db.storageLogs.unshift(record);
  if (db.storageLogs.length > 250) db.storageLogs.length = 250;

  try {
    fs.mkdirSync(LOGS_DIR, { recursive: true });
    const line = `[${createdAt}] [${entry.severity.toUpperCase()}] [${record.provider}] [${entry.operation}] ${entry.uploadId ? `uploadId=${entry.uploadId} ` : ''}${entry.message}${entry.details ? ` | ${entry.details}` : ''}\n`;
    fs.appendFileSync(STORAGE_LOG_FILE, line, 'utf8');
  } catch {
    // non-fatal disk log error
  }
}

export function listStoredVideoFiles(db: DatabaseState): StoredVideoFileItem[] {
  const { resolvedLocalPath } = resolveStoragePaths(db.storageSettings);
  const items: StoredVideoFileItem[] = [];

  const linkedMap = new Map<
    string,
    {
      movies: StoredVideoFileItem['linkedMovies'];
      episodes: StoredVideoFileItem['linkedEpisodes'];
    }
  >();

  const ensureEntry = (key: string) => {
    let cur = linkedMap.get(key);
    if (!cur) {
      cur = { movies: [], episodes: [] };
      linkedMap.set(key, cur);
    }
    return cur;
  };

  for (const m of db.movies) {
    if (m.deletedAt) continue;
    for (const src of m.videoSources || []) {
      const k = src.s3Key || src.storageKey;
      if (src.sourceType === 'upload' && k) {
        ensureEntry(k).movies.push({
          id: m.id,
          title: m.title,
          resolution: src.resolution,
          sourceId: src.id,
        });
      }
    }
  }
  for (const sr of db.series) {
    for (const sn of sr.seasons || []) {
      for (const ep of sn.episodes || []) {
        for (const src of ep.videoSources || []) {
          const k = src.s3Key || src.storageKey;
          if (src.sourceType === 'upload' && k) {
            ensureEntry(k).episodes.push({
              seriesId: sr.id,
              episodeCode: ep.code,
              title: `${sr.title} · ${ep.code}`,
              resolution: src.resolution,
              sourceId: src.id,
            });
          }
        }
      }
    }
  }

  if (fs.existsSync(resolvedLocalPath)) {
    for (const entry of fs.readdirSync(resolvedLocalPath, { withFileTypes: true })) {
      if (!entry.isFile() || entry.name.startsWith('.')) continue;
      const full = path.join(resolvedLocalPath, entry.name);
      const stat = fs.statSync(full);
      const links = linkedMap.get(entry.name) || { movies: [], episodes: [] };
      const bytes = stat.size;
      const mb = bytes / (1024 * 1024);
      const sizeLabel =
        mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

      items.push({
        storageKey: entry.name,
        fileName: entry.name,
        sizeBytes: bytes,
        sizeLabel,
        provider: 'local',
        fullPathMasked: `storage_vault/${entry.name}`,
        modifiedAt: stat.mtime.toISOString(),
        linkedMovies: links.movies,
        linkedEpisodes: links.episodes,
        isOrphan: links.movies.length === 0 && links.episodes.length === 0,
      });
    }
  }

  // Include S3 keys linked in movie_sources
  for (const [key, links] of linkedMap.entries()) {
    if (items.some((i) => i.storageKey === key)) continue;
    items.push({
      storageKey: key,
      fileName: path.basename(key),
      sizeBytes: 0,
      sizeLabel: 'S3 Object',
      provider: 's3',
      fullPathMasked: `s3://${db.storageSettings.s3.bucket || 'bucket'}/${key}`,
      modifiedAt: new Date().toISOString(),
      linkedMovies: links.movies,
      linkedEpisodes: links.episodes,
      isOrphan: false,
    });
  }

  return items.sort((a, b) => Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt));
}

export function listExternalVideoSources(db: DatabaseState): ExternalVideoSourceSummary[] {
  const list: ExternalVideoSourceSummary[] = [];
  for (const m of db.movies) {
    if (m.deletedAt) continue;
    for (const src of m.videoSources || []) {
      if (src.sourceType === 'upload') continue;
      const url = src.embedUrl || src.streamUrl || src.externalUrl || '';
      if (!url) continue;
      list.push({
        targetType: 'movie',
        targetId: m.id,
        title: m.title,
        sourceId: src.id,
        resolution: src.resolution,
        sourceType: src.sourceType,
        videoFormat: src.videoFormat,
        providerName: src.providerName || 'External',
        url,
        status: src.status,
      });
    }
  }
  for (const sr of db.series) {
    for (const sn of sr.seasons || []) {
      for (const ep of sn.episodes || []) {
        for (const src of ep.videoSources || []) {
          if (src.sourceType === 'upload') continue;
          const url = src.embedUrl || src.streamUrl || src.externalUrl || '';
          if (!url) continue;
          list.push({
            targetType: 'episode',
            targetId: sr.id,
            episodeCode: ep.code,
            title: `${sr.title} · ${ep.code}`,
            sourceId: src.id,
            resolution: src.resolution,
            sourceType: src.sourceType,
            videoFormat: src.videoFormat,
            providerName: src.providerName || 'External',
            url,
            status: src.status,
          });
        }
      }
    }
  }
  return list;
}

// ==================== AWS Signature V4 Presigner (Zero External SDK) ====================
function hmacSha256(key: string | Buffer, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function sha256Hex(data: string): string {
  return crypto.createHash('sha256').update(data, 'utf8').digest('hex');
}

function encodeS3Path(key: string): string {
  return key
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

export function presignS3Url(
  settings: StoredStorageSettings,
  method: 'PUT' | 'GET' | 'HEAD' | 'DELETE',
  objectKey: string,
  expiresSeconds = 900,
): { url: string; headers: Record<string, string> } | null {
  const accessKeyId = String(process.env.S3_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = String(process.env.S3_SECRET_ACCESS_KEY || '').trim();
  const bucket = settings.s3.bucket.trim();
  const endpointRaw = settings.s3.endpoint.trim();
  const region = settings.s3.region.trim() || 'us-east-1';

  if (!accessKeyId || !secretAccessKey || !bucket || !endpointRaw) {
    return null;
  }

  let parsedEndpoint: URL;
  try {
    parsedEndpoint = new URL(endpointRaw);
  } catch {
    return null;
  }

  const cleanKey = objectKey.replace(/^\/+/, '');
  const usePathStyle = settings.s3.forcePathStyle;
  const host = usePathStyle ? parsedEndpoint.host : `${bucket}.${parsedEndpoint.host}`;
  const canonicalUri = usePathStyle ? `/${bucket}/${encodeS3Path(cleanKey)}` : `/${encodeS3Path(cleanKey)}`;

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;

  const queryEntries: Array<[string, string]> = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${accessKeyId}/${credentialScope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(Math.max(60, Math.min(3600, expiresSeconds)))],
    ['X-Amz-SignedHeaders', 'host'],
  ];
  queryEntries.sort((a, b) => a[0].localeCompare(b[0]));
  const canonicalQuery = queryEntries
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');

  const canonicalHeaders = `host:${host}\n`;
  const canonicalRequest = `${method}\n${canonicalUri}\n${canonicalQuery}\n${canonicalHeaders}\nhost\nUNSIGNED-PAYLOAD`;
  const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${credentialScope}\n${sha256Hex(canonicalRequest)}`;

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  const finalUrl = `${parsedEndpoint.protocol}//${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
  return { url: finalUrl, headers: {} };
}

export async function deleteS3Object(
  settings: StoredStorageSettings,
  objectKey: string,
): Promise<{ ok: boolean; error?: string }> {
  const signed = presignS3Url(settings, 'DELETE', objectKey, 180);
  if (!signed) {
    return { ok: false, error: 'S3 credentials or endpoint missing; skipped remote delete.' };
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const resp = await fetch(signed.url, { method: 'DELETE', signal: controller.signal });
      if (resp.status >= 200 && resp.status < 300) {
        return { ok: true };
      }
      if (resp.status === 404) {
        return { ok: true };
      }
      return { ok: false, error: `S3 DELETE returned HTTP ${resp.status}` };
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'S3 DELETE failed' };
  }
}

export async function testS3Connection(settings: StoredStorageSettings): Promise<{
  ok: boolean;
  message: string;
  httpStatus?: number;
}> {
  if (!settings.s3.endpoint || !settings.s3.bucket) {
    return { ok: false, message: 'S3 Endpoint and Bucket Name are required.' };
  }
  if (!hasS3EnvCredentials()) {
    return {
      ok: false,
      message: 'S3 credentials missing in server environment (set S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY in .env).',
    };
  }
  const signed = presignS3Url(settings, 'HEAD', '__cinastar_health_probe__', 120);
  if (!signed) {
    return { ok: false, message: 'Invalid S3 endpoint URL format.' };
  }
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 5000);
    try {
      const resp = await fetch(signed.url, { method: 'HEAD', signal: controller.signal });
      if (resp.status === 200 || resp.status === 404) {
        return {
          ok: true,
          httpStatus: resp.status,
          message: `S3 bucket "${settings.s3.bucket}" reachable and SigV4 signature accepted (HTTP ${resp.status}).`,
        };
      }
      return {
        ok: false,
        httpStatus: resp.status,
        message: `S3 endpoint responded with HTTP ${resp.status}. Verify bucket name, region, path-style setting, and IAM permissions.`,
      };
    } finally {
      clearTimeout(t);
    }
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Unable to connect to S3 endpoint.',
    };
  }
}

export function validateHostingDeployment(db: DatabaseState): DeploymentValidationResult {
  const cfg = buildStorageSettingsResponse(db.storageSettings);
  const cap = detectServerUploadLimits(db.storageSettings);
  const checks: DeploymentCheckItem[] = [];

  // 1. Private storage directory writable
  let privateWritable = false;
  try {
    fs.mkdirSync(cfg.resolvedLocalPath, { recursive: true });
    fs.accessSync(cfg.resolvedLocalPath, fs.constants.W_OK | fs.constants.R_OK);
    privateWritable = true;
  } catch {
    privateWritable = false;
  }
  checks.push({
    id: 'private_dir',
    label: 'Private Video Storage Directory Writable',
    status: privateWritable ? 'pass' : 'fail',
    details: privateWritable
      ? `${cfg.resolvedLocalPath} (${cfg.outsideWebRoot ? 'outside public web root' : 'isolated storage'})`
      : `Directory ${cfg.resolvedLocalPath} is not writable.`,
  });

  // 2. Public uploads security guard
  const uploadsHtaccess = path.resolve(process.cwd(), 'uploads', '.htaccess');
  const rootHtaccess = path.resolve(process.cwd(), '.htaccess');
  checks.push({
    id: 'apache_guards',
    label: 'Apache / Upload Directory Execution Protections',
    status: fs.existsSync(uploadsHtaccess) && fs.existsSync(rootHtaccess) ? 'pass' : 'warn',
    details:
      fs.existsSync(uploadsHtaccess) && fs.existsSync(rootHtaccess)
        ? 'Both /.htaccess and /uploads/.htaccess present to deny PHP/script execution.'
        : 'Missing .htaccess file; required when deploying onto Apache/XAMPP/Hostinger.',
  });

  // 3. Disk headroom
  checks.push({
    id: 'disk_space',
    label: 'Available Storage Space',
    status: cap.diskFreeBytes > 500 * 1024 * 1024 ? 'pass' : 'warn',
    details: `${formatMbCapacityLabel(Math.floor(cap.diskFreeBytes / (1024 * 1024)))} free (${cap.limitingFactorLabel}).`,
  });

  // 4. Token secret strength
  const hasSecret = Boolean(process.env.MEDIA_TOKEN_SECRET && process.env.MEDIA_TOKEN_SECRET.trim().length >= 16);
  checks.push({
    id: 'media_secret',
    label: 'MEDIA_TOKEN_SECRET Signing Key',
    status: cfg.appEnvironment === 'production' && !hasSecret ? 'warn' : 'pass',
    details: hasSecret
      ? 'Persistent MEDIA_TOKEN_SECRET configured in environment variables.'
      : 'Using ephemeral per-boot random secret; configure MEDIA_TOKEN_SECRET in .env before production rollout.',
  });

  // 5. S3 Provider readiness if active
  if (cfg.activeProvider === 's3') {
    checks.push({
      id: 's3_provider',
      label: 'S3-Compatible Object Storage Configuration',
      status: cfg.s3.hasCredentials ? 'pass' : 'fail',
      details: cfg.s3.hasCredentials
        ? `Ready (${cfg.s3.bucket} @ ${cfg.s3.endpoint})`
        : 'Active provider is S3, but S3_BUCKET / S3_ENDPOINT / S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY are incomplete.',
    });
  }

  // 6. Database store persistence check
  const storePath = path.resolve(process.cwd(), 'storage', 'cinamax-db.json');
  checks.push({
    id: 'database_store',
    label: 'Catalog & Metadata Persistence',
    status: fs.existsSync(storePath) ? 'pass' : 'warn',
    details: `${db.movies.length} movies and ${db.series.length} series indexed cleanly.`,
  });

  return {
    ok: !checks.some((c) => c.status === 'fail'),
    environment: cfg.appEnvironment,
    hostingProfile: cfg.detectedHostingProfile,
    runtimeEngine: 'express-node',
    checkedAt: new Date().toISOString(),
    checks,
  };
}

export function buildStorageBackupManifest(db: DatabaseState) {
  return {
    generatedAt: new Date().toISOString(),
    appEnvironment: db.storageSettings.appEnvironment,
    hostingProfile: db.storageSettings.hostingProfile,
    storageSettings: buildStorageSettingsResponse(db.storageSettings),
    totals: {
      moviesCount: db.movies.length,
      seriesCount: db.series.length,
      storedFilesCount: listStoredVideoFiles(db).length,
      externalSourcesCount: listExternalVideoSources(db).length,
    },
    storedFiles: listStoredVideoFiles(db),
    movies: db.movies.map((m) => ({
      id: m.id,
      slug: m.slug,
      title: m.title,
      status: m.status,
      videoSources: m.videoSources || [],
    })),
    series: db.series.map((s) => ({
      id: s.id,
      slug: s.slug,
      title: s.title,
      seasons: s.seasons.map((sn) => ({
        seasonNumber: sn.seasonNumber,
        episodes: sn.episodes.map((ep) => ({
          code: ep.code,
          title: ep.title,
          videoSources: ep.videoSources || [],
        })),
      })),
    })),
  };
}

export function probeVideoFileMetadata(filePath: string): {
  durationSec?: number;
  width?: number;
  height?: number;
  codec?: string;
} | null {
  const bins = detectMediaBinaries();
  if (!bins.ffprobe) return null;
  try {
    const out = execFileSync(
      'ffprobe',
      ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
      { encoding: 'utf8', timeout: 5000 },
    );
    const parsed = JSON.parse(out) as {
      format?: { duration?: string };
      streams?: Array<{ codec_type?: string; codec_name?: string; width?: number; height?: number }>;
    };
    const vStream = (parsed.streams || []).find((s) => s.codec_type === 'video');
    return {
      durationSec: parsed.format?.duration ? Math.round(Number(parsed.format.duration)) : undefined,
      width: vStream?.width,
      height: vStream?.height,
      codec: vStream?.codec_name,
    };
  } catch {
    return null;
  }
}

export function buildStorageOverview(db: DatabaseState, sessions: UploadSessionSummary[]): StorageOverviewPayload {
  return {
    settings: buildStorageSettingsResponse(db.storageSettings),
    capacity: detectServerUploadLimits(db.storageSettings),
    uploadSessions: sessions,
    storedFiles: listStoredVideoFiles(db),
    externalSources: listExternalVideoSources(db),
    logs: db.storageLogs.slice(0, 100),
    hostingProfiles: HOSTING_PROFILES_CATALOG,
  };
}
