import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { cleanStr } from './auth';
import { formatBytesLabel } from './mediaAccess';
import type { DatabaseState } from './store';
import type { ApkReleaseItem, AppDownloadConfig, AppDownloadInfo } from '../src/types/platform';

export const APK_STORAGE_DIR = path.resolve(process.cwd(), 'storage', 'apk_releases');

export function createDefaultAppDownloadConfig(now = new Date().toISOString()): AppDownloadConfig {
  return {
    appName: 'CinaStar',
    packageId: 'studio.cinastar.app',
    minAndroidVersion: 'Android 8.0+',
    officialDownloadUrl: '',
    updatedAt: now,
  };
}

export function isValidApkBinary(buf: Buffer, originalName: string): boolean {
  const ext = path.extname(originalName || '').toLowerCase();
  if (ext !== '.apk') return false;
  if (!buf || buf.length < 22) return false;
  // Standard APK is a ZIP archive beginning with PK\x03\x04
  return buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05) && (buf[3] === 0x04 || buf[3] === 0x06);
}

export function saveUploadedApkRelease(
  db: DatabaseState,
  options: {
    buffer: Buffer;
    originalFileName: string;
    versionName: string;
    versionCode: number;
    minAndroidVersion?: string;
    releaseNotes?: string;
    activate?: boolean;
    uploadedByEmail: string;
  },
): ApkReleaseItem {
  fs.mkdirSync(APK_STORAGE_DIR, { recursive: true });
  const safeVersion = cleanStr(options.versionName || '1.0.0', 32).replace(/[^0-9A-Za-z._-]/g, '') || '1.0.0';
  const safeBase = `cinastar-v${safeVersion}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.apk`;
  const targetPath = path.resolve(APK_STORAGE_DIR, safeBase);
  if (!targetPath.startsWith(APK_STORAGE_DIR + path.sep)) {
    throw new Error('APK storage path confinement violation.');
  }

  fs.writeFileSync(targetPath, options.buffer);
  const sha256 = crypto.createHash('sha256').update(options.buffer).digest('hex');
  const shouldActivate = options.activate !== false || !db.apkReleases.some((r) => r.isActive);

  if (shouldActivate) {
    db.apkReleases.forEach((r) => {
      r.isActive = false;
    });
  }

  const release: ApkReleaseItem = {
    id: `apk_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    versionName: safeVersion,
    versionCode: Math.max(1, Math.floor(Number(options.versionCode) || 1)),
    fileName: `CinaStar-v${safeVersion}.apk`,
    fileSizeBytes: options.buffer.length,
    fileSizeLabel: formatBytesLabel(options.buffer.length),
    sha256,
    minAndroidVersion: cleanStr(options.minAndroidVersion || db.appDownloadConfig.minAndroidVersion || 'Android 8.0+', 48),
    releaseNotes: cleanStr(options.releaseNotes || 'Production Android build connected to CinaStar API.', 1000),
    releaseDate: new Date().toISOString(),
    isActive: shouldActivate,
    uploadedByEmail: options.uploadedByEmail,
    storageKey: safeBase,
  };

  db.apkReleases.unshift(release);
  if (db.apkReleases.length > 25) {
    db.apkReleases.length = 25;
  }
  return release;
}

export function resolveActiveApkRelease(db: DatabaseState): ApkReleaseItem | null {
  const candidates = db.apkReleases.filter((r) => r.isActive);
  const list = candidates.length > 0 ? candidates : db.apkReleases;
  for (const rel of list) {
    const safeKey = path.basename(rel.storageKey || '');
    const fullPath = path.resolve(APK_STORAGE_DIR, safeKey);
    if (safeKey && fullPath.startsWith(APK_STORAGE_DIR + path.sep) && fs.existsSync(fullPath)) {
      return rel;
    }
  }
  return null;
}

export function getApkDiskPath(release: ApkReleaseItem): string | null {
  const safeKey = path.basename(release.storageKey || '');
  if (!safeKey) return null;
  const fullPath = path.resolve(APK_STORAGE_DIR, safeKey);
  if (!fullPath.startsWith(APK_STORAGE_DIR + path.sep) || !fs.existsSync(fullPath)) {
    return null;
  }
  return fullPath;
}

export function removeApkReleaseFile(db: DatabaseState, releaseId: string): boolean {
  const idx = db.apkReleases.findIndex((r) => r.id === releaseId);
  if (idx < 0) return false;
  const [removed] = db.apkReleases.splice(idx, 1);
  const diskPath = getApkDiskPath(removed);
  if (diskPath) {
    fs.unlinkSync(diskPath);
  }
  if (removed.isActive && db.apkReleases.length > 0) {
    const next = db.apkReleases.find((r) => getApkDiskPath(r) !== null);
    if (next) next.isActive = true;
  }
  return true;
}

export function buildPublicAppDownloadInfo(db: DatabaseState, originUrl?: string): AppDownloadInfo {
  const activeRelease = resolveActiveApkRelease(db);
  const canonicalBase = (db.seo.canonicalBaseUrl || 'https://cinastar.studio').replace(/\/+$/, '');
  const baseOrigin = (originUrl && /^https?:\/\//i.test(originUrl) ? originUrl : canonicalBase).replace(/\/+$/, '');
  const apkAvailable = Boolean(activeRelease);
  const downloadEndpoint = '/api/app/apk/download';
  const configuredOfficial = cleanStr(db.appDownloadConfig.officialDownloadUrl || '', 500);
  const publicLanding = `${baseOrigin}/app`;

  return {
    appName: db.appDownloadConfig.appName || 'CinaStar',
    packageId: db.appDownloadConfig.packageId || 'studio.cinastar.app',
    minAndroidVersion: activeRelease?.minAndroidVersion || db.appDownloadConfig.minAndroidVersion || 'Android 8.0+',
    officialDownloadUrl: configuredOfficial || publicLanding,
    apkAvailable,
    downloadEndpoint,
    latestRelease: activeRelease
      ? {
          id: activeRelease.id,
          versionName: activeRelease.versionName,
          versionCode: activeRelease.versionCode,
          fileName: activeRelease.fileName,
          fileSizeBytes: activeRelease.fileSizeBytes,
          fileSizeLabel: activeRelease.fileSizeLabel,
          sha256: activeRelease.sha256,
          minAndroidVersion: activeRelease.minAndroidVersion,
          releaseNotes: activeRelease.releaseNotes,
          releaseDate: activeRelease.releaseDate,
          isActive: activeRelease.isActive,
          uploadedByEmail: activeRelease.uploadedByEmail,
        }
      : null,
    mobileWebUrl: baseOrigin,
  };
}
