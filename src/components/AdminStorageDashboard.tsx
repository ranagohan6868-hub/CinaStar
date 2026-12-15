import React, { useEffect, useState } from 'react';
import { api } from '../api/client';
import {
  AppEnvironment,
  AuthUser,
  DeploymentValidationResult,
  HostingProfileId,
  StorageOverviewPayload,
  StorageProviderType,
} from '../types/platform';

interface AdminStorageDashboardProps {
  currentAdmin: AuthUser;
  onToast: (msg: string, isError?: boolean) => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 10 || idx <= 1 ? Math.round(val) : val.toFixed(2)} ${units[idx]}`;
}

export const AdminStorageDashboard: React.FC<AdminStorageDashboardProps> = ({ currentAdmin, onToast }) => {
  const [data, setData] = useState<StorageOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [validating, setValidating] = useState(false);
  const [testingS3, setTestingS3] = useState(false);
  const [validation, setValidation] = useState<DeploymentValidationResult | null>(null);
  const [s3TestResult, setS3TestResult] = useState<{ ok: boolean; status: number; message: string } | null>(null);

  // Editable form state
  const [appEnvironment, setAppEnvironment] = useState<AppEnvironment>('production');
  const [hostingProfile, setHostingProfile] = useState<HostingProfileId>('auto');
  const [activeProvider, setActiveProvider] = useState<StorageProviderType>('local');
  const [localStoragePath, setLocalStoragePath] = useState('storage/private-videos');
  const [tempChunkPath, setTempChunkPath] = useState('storage/private-videos/_chunks');
  const [configuredMaxUploadMb, setConfiguredMaxUploadMb] = useState<string>('99999999999');
  const [chunkSizeMb, setChunkSizeMb] = useState<number>(4);
  const [chunkRetentionHours, setChunkRetentionHours] = useState<number>(24);
  const [proxyBodyLimitMb, setProxyBodyLimitMb] = useState<number>(0);
  const [uploadRateLimitPerHour, setUploadRateLimitPerHour] = useState<number>(60);
  const [storageQuotaGb, setStorageQuotaGb] = useState<number>(0);
  const [enableBackgroundProbe, setEnableBackgroundProbe] = useState<boolean>(true);

  const [s3Endpoint, setS3Endpoint] = useState('');
  const [s3Region, setS3Region] = useState('us-east-1');
  const [s3Bucket, setS3Bucket] = useState('');
  const [s3PublicBaseUrl, setS3PublicBaseUrl] = useState('');
  const [s3ForcePathStyle, setS3ForcePathStyle] = useState(false);
  const [s3MaxObjectSizeGb, setS3MaxObjectSizeGb] = useState(5000);

  const canManageSettings = ['super_admin', 'admin'].includes(currentAdmin.role);

  const hydrateForm = (overview: StorageOverviewPayload) => {
    const s = overview.settings;
    setAppEnvironment(s.appEnvironment);
    setHostingProfile(s.hostingProfile);
    setActiveProvider(s.activeProvider);
    setLocalStoragePath(s.localStoragePath);
    setTempChunkPath(s.tempChunkPath);
    setConfiguredMaxUploadMb(String(s.configuredMaxUploadMb));
    setChunkSizeMb(s.chunkSizeMb);
    setChunkRetentionHours(s.chunkRetentionHours);
    setProxyBodyLimitMb(s.proxyBodyLimitMb);
    setUploadRateLimitPerHour(s.uploadRateLimitPerHour);
    setStorageQuotaGb(s.storageQuotaGb);
    setEnableBackgroundProbe(s.enableBackgroundProbe);
    setS3Endpoint(s.s3.endpoint);
    setS3Region(s.s3.region);
    setS3Bucket(s.s3.bucket);
    setS3PublicBaseUrl(s.s3.publicBaseUrl);
    setS3ForcePathStyle(s.s3.forcePathStyle);
    setS3MaxObjectSizeGb(s.s3.maxObjectSizeGb);
  };

  const loadOverview = async () => {
    setLoading(true);
    try {
      const overview = await api.adminGetStorageOverview();
      setData(overview);
      hydrateForm(overview);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load storage & hosting overview.', true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageSettings) {
      onToast('Only Admin or Super Admin can modify hosting/storage settings.', true);
      return;
    }
    const maxMb = Number(configuredMaxUploadMb);
    if (!Number.isFinite(maxMb) || maxMb < 1 || maxMb > 99999999999) {
      onToast('Configured Max Upload must be between 1 MB and 99,999,999,999 MB.', true);
      return;
    }
    setSaving(true);
    try {
      const updated = await api.adminSaveStorageSettings({
        appEnvironment,
        hostingProfile,
        activeProvider,
        localStoragePath: localStoragePath.trim(),
        tempChunkPath: tempChunkPath.trim(),
        configuredMaxUploadMb: Math.round(maxMb),
        chunkSizeMb: Math.max(1, Math.min(64, Math.round(chunkSizeMb))),
        chunkRetentionHours: Math.max(1, Math.min(720, Math.round(chunkRetentionHours))),
        proxyBodyLimitMb: Math.max(0, Math.round(proxyBodyLimitMb)),
        uploadRateLimitPerHour: Math.max(1, Math.round(uploadRateLimitPerHour)),
        storageQuotaGb: Math.max(0, Math.round(storageQuotaGb)),
        enableBackgroundProbe,
        s3: {
          endpoint: s3Endpoint.trim(),
          region: s3Region.trim() || 'us-east-1',
          bucket: s3Bucket.trim(),
          publicBaseUrl: s3PublicBaseUrl.trim(),
          forcePathStyle: s3ForcePathStyle,
          maxObjectSizeGb: Math.max(1, Math.min(5000, Math.round(s3MaxObjectSizeGb))),
        },
      });
      setData(updated);
      hydrateForm(updated);
      onToast('Hosting & video storage settings saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save storage settings.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleValidateDeployment = async () => {
    setValidating(true);
    try {
      const res = await api.adminValidateDeployment();
      setValidation(res.validation);
      onToast(
        res.validation.ok
          ? 'Deployment health & storage checks passed.'
          : 'Deployment validation found warnings or failures.',
        !res.validation.ok,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Validation check failed.', true);
    } finally {
      setValidating(false);
    }
  };

  const handleTestS3 = async () => {
    setTestingS3(true);
    setS3TestResult(null);
    try {
      const res = await api.adminTestS3({
        endpoint: s3Endpoint.trim(),
        region: s3Region.trim() || 'us-east-1',
        bucket: s3Bucket.trim(),
        forcePathStyle: s3ForcePathStyle,
      });
      setS3TestResult(res);
      onToast(res.message, !res.ok);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'S3 connection test failed.';
      setS3TestResult({ ok: false, status: 500, message: msg });
      onToast(msg, true);
    } finally {
      setTestingS3(false);
    }
  };

  const handleCleanupChunks = async (forceAll: boolean) => {
    setCleaning(true);
    try {
      const res = await api.adminCleanupChunks(forceAll);
      onToast(`Purged ${res.removedFolders} chunk session(s), freed ${formatBytes(res.freedBytes)}.`);
      await loadOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Chunk cleanup failed.', true);
    } finally {
      setCleaning(false);
    }
  };

  const handleExportBackup = async () => {
    try {
      const manifest = await api.adminDownloadBackupManifest();
      const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cinastar-backup-manifest-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onToast('Exported backup manifest JSON.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to export backup manifest.', true);
    }
  };

  const handleDeleteFile = async (storageKey: string, isOrphan: boolean) => {
    try {
      await api.adminDeleteStoredFile(storageKey, !isOrphan);
      onToast(`Removed stored file "${storageKey}".`);
      await loadOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to delete stored file.', true);
    }
  };

  const handleDeleteSession = async (uploadId: string) => {
    try {
      await api.adminDeleteUploadSession(uploadId);
      onToast(`Removed upload session ${uploadId}.`);
      await loadOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to delete upload session.', true);
    }
  };

  const handleClearLogs = async () => {
    try {
      await api.adminClearStorageLogs();
      onToast('Cleared storage error & audit logs.');
      await loadOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to clear logs.', true);
    }
  };

  if (loading && !data) {
    return (
      <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-lg text-center text-dark-on-surface-variant">
        Detecting hosting environment, disk space, and upload bottlenecks...
      </div>
    );
  }

  if (!data) return null;

  const { settings, capacity, uploadSessions, storedFiles, externalSources, logs, hostingProfiles } = data;
  const diskUsedPercent =
    capacity.diskTotalBytes > 0
      ? Math.min(100, Math.round(((capacity.diskTotalBytes - capacity.diskFreeBytes) / capacity.diskTotalBytes) * 100))
      : 0;

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Top KPI Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-md">
        <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-1">
          <span className="font-label text-label-sm uppercase tracking-wider text-dark-on-surface-variant">
            Hosting &amp; Runtime
          </span>
          <div className="font-title text-title-lg text-dark-on-surface truncate">
            {hostingProfiles.find((p) => p.id === settings.detectedHostingProfile)?.label || settings.detectedHostingProfile}
          </div>
          <div className="text-body-sm text-dark-primary">
            {settings.appEnvironment.toUpperCase()} · {settings.activeProvider === 's3' ? 'S3 Object Storage' : 'Private Local Vault'}
          </div>
        </div>

        <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-1">
          <span className="font-label text-label-sm uppercase tracking-wider text-dark-on-surface-variant">
            Real Effective Upload Limit
          </span>
          <div className="font-headline text-headline-sm text-dark-primary tabular-nums">
            {capacity.effectiveMaxUploadFormatted}
          </div>
          <div className="text-body-sm text-dark-on-surface-variant truncate">
            App ceiling: {capacity.configuredMaxUploadFormatted}
          </div>
        </div>

        <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-1">
          <span className="font-label text-label-sm uppercase tracking-wider text-dark-on-surface-variant">
            Disk Free ({diskUsedPercent}% used)
          </span>
          <div className="font-headline text-headline-sm text-dark-on-surface tabular-nums">
            {formatBytes(capacity.diskFreeBytes)}
          </div>
          <div className="text-body-sm text-dark-on-surface-variant tabular-nums">
            Total volume: {formatBytes(capacity.diskTotalBytes)}
          </div>
        </div>

        <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-1">
          <span className="font-label text-label-sm uppercase tracking-wider text-dark-on-surface-variant">
            Private Videos &amp; Chunks
          </span>
          <div className="font-headline text-headline-sm text-dark-on-surface tabular-nums">
            {storedFiles.length} Files ({formatBytes(capacity.diskUsedByVideosBytes)})
          </div>
          <div className="text-body-sm text-dark-on-surface-variant tabular-nums">
            Chunks: {formatBytes(capacity.diskUsedByChunksBytes)} · {uploadSessions.length} sessions
          </div>
        </div>
      </div>

      {/* Bottleneck Banner */}
      <div
        className={`rounded-md border p-gutter-md flex flex-wrap items-center justify-between gap-3 ${
          capacity.canAcceptTheoreticalCeiling
            ? 'bg-emerald-500/10 border-emerald-500/35'
            : 'bg-accent-gold/10 border-accent-gold/40'
        }`}
      >
        <div className="flex flex-col gap-0.5 min-w-0">
          <span className="font-title text-title-sm text-dark-on-surface">
            Active Infrastructure Bottleneck: {capacity.limitingFactorLabel} ({capacity.effectiveMaxUploadFormatted})
          </span>
          <span className="text-body-sm text-dark-on-surface-variant">{capacity.recommendedAction}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={validating}
            onClick={handleValidateDeployment}
            className="px-3 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary disabled:opacity-50"
          >
            {validating ? 'Checking...' : 'Validate Deployment'}
          </button>
          <button
            type="button"
            onClick={handleExportBackup}
            className="px-3 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
          >
            Export Backup Manifest
          </button>
        </div>
      </div>

      {/* Deployment Validation Output */}
      {validation && (
        <section className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-3">
          <div className="flex items-center justify-between border-b border-dark-outline-variant pb-2">
            <h2 className="font-title text-title-md text-dark-on-surface">
              Deployment Validation ({validation.hostingProfile} · {validation.environment})
            </h2>
            <span className={`font-label text-label-sm ${validation.ok ? 'text-emerald-400' : 'text-dark-error'}`}>
              {validation.ok ? 'PASSED' : 'ACTION REQUIRED'}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {validation.checks.map((chk) => (
              <div
                key={chk.id}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-2.5 flex items-start justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="font-label text-label-sm text-dark-on-surface">{chk.label}</div>
                  <div className="text-body-sm text-dark-on-surface-variant">{chk.details}</div>
                </div>
                <span
                  className={`font-label text-label-sm shrink-0 uppercase ${
                    chk.status === 'pass'
                      ? 'text-emerald-400'
                      : chk.status === 'warn'
                        ? 'text-accent-gold'
                        : 'text-dark-error'
                  }`}
                >
                  {chk.status}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Multi-Hosting & Extreme Upload Configuration Form */}
      <form
        onSubmit={handleSaveSettings}
        className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-md"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dark-outline-variant pb-2">
          <div>
            <h2 className="font-title text-title-md text-dark-on-surface">
              Hosting Profile, Upload Ceiling &amp; Storage Provider
            </h2>
            <p className="text-body-sm text-dark-on-surface-variant">
              Configure app-level ceiling up to 99,999,999,999 MB. Chunked uploads automatically slice large videos to bypass single-request limits; true maximums remain bounded by server disk space, storage quota, and active provider limits.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setConfiguredMaxUploadMb('99999999999')}
            className="px-2.5 py-1 rounded bg-dark-surface-container-lowest border border-dark-primary text-dark-primary font-label text-label-sm"
          >
            Set Max Ceiling (99,999,999,999 MB)
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Environment Profile</span>
            <select
              value={appEnvironment}
              disabled={!canManageSettings}
              onChange={(e) => setAppEnvironment(e.target.value as AppEnvironment)}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-2 text-body-sm"
            >
              <option value="development">Development (XAMPP / Local)</option>
              <option value="staging">Staging (Pre-Production)</option>
              <option value="production">Production (Live HTTPS)</option>
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Hosting Environment Profile</span>
            <select
              value={hostingProfile}
              disabled={!canManageSettings}
              onChange={(e) => setHostingProfile(e.target.value as HostingProfileId)}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-2 text-body-sm"
            >
              {hostingProfiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} ({p.runtime})
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Active Video Storage Provider</span>
            <select
              value={activeProvider}
              disabled={!canManageSettings}
              onChange={(e) => setActiveProvider(e.target.value as StorageProviderType)}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-2 text-body-sm"
            >
              <option value="local">Private Local / VPS Disk Storage</option>
              <option value="s3">S3-Compatible Object Storage (AWS / R2 / Wasabi / Spaces)</option>
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Configured Max Upload (MB, up to 99,999,999,999)</span>
            <input
              type="number"
              min={1}
              max={99999999999}
              step={1}
              disabled={!canManageSettings}
              value={configuredMaxUploadMb}
              onChange={(e) => setConfiguredMaxUploadMb(e.target.value)}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-2 text-body-sm tabular-nums"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Chunk Size (1–64 MB)</span>
            <input
              type="number"
              min={1}
              max={64}
              disabled={!canManageSettings}
              value={chunkSizeMb}
              onChange={(e) => setChunkSizeMb(Number(e.target.value) || 4)}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-2 text-body-sm tabular-nums"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Storage Quota Cap (GB, 0 = disk limit)</span>
            <input
              type="number"
              min={0}
              disabled={!canManageSettings}
              value={storageQuotaGb}
              onChange={(e) => setStorageQuotaGb(Number(e.target.value) || 0)}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-2 text-body-sm tabular-nums"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Private Video Storage Path (Outside Web Root)</span>
            <input
              type="text"
              disabled={!canManageSettings}
              value={localStoragePath}
              onChange={(e) => setLocalStoragePath(e.target.value)}
              placeholder="storage/private-videos"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-2 text-body-sm"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Temporary Chunk Buffer Directory</span>
            <input
              type="text"
              disabled={!canManageSettings}
              value={tempChunkPath}
              onChange={(e) => setTempChunkPath(e.target.value)}
              placeholder="storage/private-videos/_chunks"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-2 text-body-sm"
            />
          </label>

          <div className="grid grid-cols-3 gap-2">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Chunk TTL (h)</span>
              <input
                type="number"
                min={1}
                max={720}
                disabled={!canManageSettings}
                value={chunkRetentionHours}
                onChange={(e) => setChunkRetentionHours(Number(e.target.value) || 24)}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2 py-2 text-body-sm tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Proxy Cap (MB)</span>
              <input
                type="number"
                min={0}
                disabled={!canManageSettings}
                value={proxyBodyLimitMb}
                onChange={(e) => setProxyBodyLimitMb(Number(e.target.value) || 0)}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2 py-2 text-body-sm tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Rate/hr</span>
              <input
                type="number"
                min={1}
                disabled={!canManageSettings}
                value={uploadRateLimitPerHour}
                onChange={(e) => setUploadRateLimitPerHour(Number(e.target.value) || 60)}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2 py-2 text-body-sm tabular-nums"
              />
            </label>
          </div>
        </div>

        {/* S3 Object Storage Configuration */}
        <div className="border-t border-dark-outline-variant/60 pt-3 flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-title text-title-sm text-dark-on-surface">
              S3-Compatible Object Storage (AWS S3, Cloudflare R2, DigitalOcean Spaces, Wasabi)
            </span>
            <span className={`font-label text-label-sm ${settings.s3.hasCredentials ? 'text-emerald-400' : 'text-accent-gold'}`}>
              {settings.s3.hasCredentials
                ? 'S3_ACCESS_KEY_ID & S3_SECRET_ACCESS_KEY loaded from server env'
                : 'Set S3_ACCESS_KEY_ID & S3_SECRET_ACCESS_KEY in server .env to enable S3 uploads'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            <label className="flex flex-col gap-1 lg:col-span-2">
              <span className="font-label text-label-sm">S3 Endpoint URL</span>
              <input
                type="url"
                disabled={!canManageSettings}
                value={s3Endpoint}
                onChange={(e) => setS3Endpoint(e.target.value)}
                placeholder="https://s3.us-east-1.amazonaws.com"
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Bucket Name</span>
              <input
                type="text"
                disabled={!canManageSettings}
                value={s3Bucket}
                onChange={(e) => setS3Bucket(e.target.value)}
                placeholder="cinastar-private-media"
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Region</span>
              <input
                type="text"
                disabled={!canManageSettings}
                value={s3Region}
                onChange={(e) => setS3Region(e.target.value)}
                placeholder="us-east-1"
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Max Object Size (GB)</span>
              <input
                type="number"
                min={1}
                max={5000}
                disabled={!canManageSettings}
                value={s3MaxObjectSizeGb}
                onChange={(e) => setS3MaxObjectSizeGb(Number(e.target.value) || 5000)}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm tabular-nums"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-body-sm font-label">
                <input
                  type="checkbox"
                  disabled={!canManageSettings}
                  checked={s3ForcePathStyle}
                  onChange={(e) => setS3ForcePathStyle(e.target.checked)}
                />
                <span>Use Path-Style S3 URLs (R2 / MinIO)</span>
              </label>
              <label className="flex items-center gap-2 text-body-sm font-label">
                <input
                  type="checkbox"
                  disabled={!canManageSettings}
                  checked={enableBackgroundProbe}
                  onChange={(e) => setEnableBackgroundProbe(e.target.checked)}
                />
                <span>Background ffprobe Metadata Inspection</span>
              </label>
            </div>
            <button
              type="button"
              disabled={testingS3}
              onClick={handleTestS3}
              className="px-3 py-1.5 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
            >
              {testingS3 ? 'Testing S3...' : 'Test S3 Connection'}
            </button>
          </div>
          {s3TestResult && (
            <div
              className={`rounded border px-3 py-2 text-body-sm ${
                s3TestResult.ok
                  ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
                  : 'bg-dark-error-container border-dark-error/40 text-dark-on-error-container'
              }`}
            >
              S3 Probe (HTTP {s3TestResult.status}): {s3TestResult.message}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dark-outline-variant pt-3">
          <span className="text-body-sm text-dark-on-surface-variant">
            Resolved Vault: {settings.resolvedLocalPath} {settings.outsideWebRoot ? '(Protected Outside Web Root)' : ''}
          </span>
          {canManageSettings && (
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Hosting & Storage Config'}
            </button>
          )}
        </div>
      </form>

      {/* Real Server & Infrastructure Limit Detection Matrix */}
      <section className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-title text-title-md text-dark-on-surface">
              Real Server &amp; Infrastructure Limit Detection
            </h2>
            <p className="text-body-sm text-dark-on-surface-variant">
              Live hardware, OS, PHP/Node, proxy, database, and storage provider checks.
            </p>
          </div>
          <span className="font-label text-label-sm text-dark-on-surface-variant">
            ffprobe: {capacity.ffprobeAvailable ? 'Available' : 'Not Installed'} · ffmpeg: {capacity.ffmpegAvailable ? 'Available' : 'Not Installed'}
          </span>
        </div>

        <div className="overflow-x-auto rounded border border-dark-outline-variant bg-dark-surface-container-lowest">
          <table className="w-full text-left border-collapse text-body-sm">
            <thead>
              <tr className="border-b border-dark-outline-variant text-dark-on-surface-variant font-label text-label-sm">
                <th className="p-2.5">Layer</th>
                <th className="p-2.5">Directive / Metric</th>
                <th className="p-2.5">Detected Value</th>
                <th className="p-2.5">Chunking Bypass</th>
                <th className="p-2.5">Status</th>
                <th className="p-2.5">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dark-outline-variant/50">
              {capacity.checks.map((chk) => (
                <tr key={chk.key}>
                  <td className="p-2.5 font-label uppercase text-label-sm text-dark-on-surface-variant">{chk.layer}</td>
                  <td className="p-2.5 font-medium text-dark-on-surface">{chk.label}</td>
                  <td className="p-2.5 tabular-nums text-dark-primary">{chk.rawValue}</td>
                  <td className="p-2.5 text-label-sm">{chk.bypassedByChunking ? 'Yes (Chunked)' : 'No'}</td>
                  <td className="p-2.5 font-label text-label-sm uppercase">
                    <span
                      className={
                        chk.status === 'bottleneck'
                          ? 'text-dark-error'
                          : chk.status === 'warning'
                            ? 'text-accent-gold'
                            : chk.status === 'ok' || chk.status === 'bypassed'
                              ? 'text-emerald-400'
                              : 'text-dark-on-surface-variant'
                      }
                    >
                      {chk.status}
                    </span>
                  </td>
                  <td className="p-2.5 text-dark-on-surface-variant">{chk.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Active & Interrupted Upload Sessions */}
      <section className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-title text-title-md text-dark-on-surface">
              Upload Sessions &amp; Resumable Chunk Queue ({uploadSessions.length})
            </h2>
            <p className="text-body-sm text-dark-on-surface-variant">
              Interrupted uploads stay isolated in {settings.resolvedTempChunkPath} until assembled or purged.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={cleaning}
              onClick={() => handleCleanupChunks(false)}
              className="px-3 py-1.5 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
            >
              Purge Expired Chunks
            </button>
            {canManageSettings && (
              <button
                type="button"
                disabled={cleaning}
                onClick={() => handleCleanupChunks(true)}
                className="px-3 py-1.5 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
              >
                Purge All Incomplete Chunks
              </button>
            )}
          </div>
        </div>

        {uploadSessions.length === 0 ? (
          <div className="rounded border border-dark-outline-variant bg-dark-surface-container-lowest p-4 text-body-sm text-dark-on-surface-variant">
            No active or interrupted upload sessions recorded.
          </div>
        ) : (
          <div className="overflow-x-auto rounded border border-dark-outline-variant bg-dark-surface-container-lowest">
            <table className="w-full text-left border-collapse text-body-sm">
              <thead>
                <tr className="border-b border-dark-outline-variant text-dark-on-surface-variant font-label text-label-sm">
                  <th className="p-2.5">File &amp; Resolution</th>
                  <th className="p-2.5">Progress</th>
                  <th className="p-2.5">Provider</th>
                  <th className="p-2.5">Status</th>
                  <th className="p-2.5">Updated</th>
                  <th className="p-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dark-outline-variant/50">
                {uploadSessions.map((sess) => {
                  const pct = sess.totalChunks > 0 ? Math.round((sess.receivedChunksCount / sess.totalChunks) * 100) : 0;
                  return (
                    <tr key={sess.uploadId}>
                      <td className="p-2.5">
                        <div className="font-medium text-dark-on-surface truncate max-w-xs">{sess.fileName}</div>
                        <div className="text-label-sm text-dark-on-surface-variant tabular-nums">
                          {sess.resolution} · {formatBytes(sess.totalBytes)} · {sess.uploadId}
                        </div>
                      </td>
                      <td className="p-2.5 tabular-nums">
                        {sess.receivedChunksCount}/{sess.totalChunks} chunks ({pct}%)
                      </td>
                      <td className="p-2.5 uppercase font-label text-label-sm">{sess.storageProvider}</td>
                      <td className="p-2.5 uppercase font-label text-label-sm text-dark-primary">{sess.status}</td>
                      <td className="p-2.5 text-label-sm text-dark-on-surface-variant tabular-nums">
                        {new Date(sess.updatedAt).toLocaleString()}
                      </td>
                      <td className="p-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteSession(sess.uploadId)}
                          className="px-2.5 py-1 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Stored Private Video Files Inventory */}
      <section className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-title text-title-md text-dark-on-surface">
              Stored Private Video Files ({storedFiles.length})
            </h2>
            <p className="text-body-sm text-dark-on-surface-variant">
              Token-protected private uploads. Orphaned files have no linked active movie or episode source.
            </p>
          </div>
        </div>

        {storedFiles.length === 0 ? (
          <div className="rounded border border-dark-outline-variant bg-dark-surface-container-lowest p-4 text-body-sm text-dark-on-surface-variant">
            No private uploaded video files present on storage yet.
          </div>
        ) : (
          <div className="overflow-x-auto rounded border border-dark-outline-variant bg-dark-surface-container-lowest">
            <table className="w-full text-left border-collapse text-body-sm">
              <thead>
                <tr className="border-b border-dark-outline-variant text-dark-on-surface-variant font-label text-label-sm">
                  <th className="p-2.5">Storage Key</th>
                  <th className="p-2.5">Size</th>
                  <th className="p-2.5">Provider</th>
                  <th className="p-2.5">Linked Titles</th>
                  <th className="p-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dark-outline-variant/50">
                {storedFiles.map((f) => (
                  <tr key={f.storageKey}>
                    <td className="p-2.5">
                      <div className="font-medium text-dark-on-surface">{f.fileName}</div>
                      <div className="text-label-sm text-dark-on-surface-variant">{f.fullPathMasked}</div>
                    </td>
                    <td className="p-2.5 tabular-nums">{f.sizeLabel}</td>
                    <td className="p-2.5 uppercase font-label text-label-sm">{f.provider}</td>
                    <td className="p-2.5 text-body-sm">
                      {f.isOrphan ? (
                        <span className="text-accent-gold font-label text-label-sm">Unlinked Orphan</span>
                      ) : (
                        <span>
                          {[
                            ...f.linkedMovies.map((m) => `${m.title} (${m.resolution})`),
                            ...f.linkedEpisodes.map((e) => `${e.episodeCode} ${e.title} (${e.resolution})`),
                          ].join(', ')}
                        </span>
                      )}
                    </td>
                    <td className="p-2.5 text-right">
                      {canManageSettings && (
                        <button
                          type="button"
                          onClick={() => handleDeleteFile(f.storageKey, f.isOrphan)}
                          className="px-2.5 py-1 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
                        >
                          {f.isOrphan ? 'Delete Orphan' : 'Force Delete'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* External Video Links & Storage Error Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-md">
        <section className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-2.5">
          <h2 className="font-title text-title-md text-dark-on-surface">
            External Video &amp; Embed Sources ({externalSources.length})
          </h2>
          {externalSources.length === 0 ? (
            <div className="rounded border border-dark-outline-variant bg-dark-surface-container-lowest p-3 text-body-sm text-dark-on-surface-variant">
              No external URL, HLS, DASH, or embed sources attached yet.
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto flex flex-col gap-1.5">
              {externalSources.map((src, idx) => (
                <div
                  key={`${src.targetId}-${src.sourceId}-${idx}`}
                  className="rounded border border-dark-outline-variant bg-dark-surface-container-lowest p-2.5 flex items-center justify-between gap-2 text-body-sm"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-dark-on-surface truncate">
                      {src.title} {src.episodeCode ? `· ${src.episodeCode}` : ''} ({src.resolution})
                    </div>
                    <div className="text-label-sm text-dark-on-surface-variant truncate">{src.url}</div>
                  </div>
                  <span className="font-label text-label-sm uppercase text-dark-primary shrink-0">
                    {src.videoFormat}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-title text-title-md text-dark-on-surface">Storage &amp; Upload Logs ({logs.length})</h2>
            {canManageSettings && logs.length > 0 && (
              <button
                type="button"
                onClick={handleClearLogs}
                className="font-label text-label-sm text-dark-error hover:underline"
              >
                Clear Logs
              </button>
            )}
          </div>
          {logs.length === 0 ? (
            <div className="rounded border border-dark-outline-variant bg-dark-surface-container-lowest p-3 text-body-sm text-dark-on-surface-variant">
              No upload errors or infrastructure rejections logged.
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto flex flex-col gap-1.5">
              {logs.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded border border-dark-outline-variant bg-dark-surface-container-lowest p-2.5 flex flex-col gap-0.5 text-body-sm"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-label text-label-sm uppercase ${
                        entry.severity === 'error'
                          ? 'text-dark-error'
                          : entry.severity === 'warning'
                            ? 'text-accent-gold'
                            : 'text-dark-primary'
                      }`}
                    >
                      {entry.severity} · {entry.operation}
                    </span>
                    <span className="text-label-sm text-dark-on-surface-variant tabular-nums">
                      {new Date(entry.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <div className="text-dark-on-surface">{entry.message}</div>
                  {entry.details && <div className="text-label-sm text-dark-on-surface-variant">{entry.details}</div>}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
