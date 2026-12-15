import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api } from '../api/client';
import { ApkReleaseItem, AppDownloadConfig, AppDownloadInfo } from '../types/platform';

interface AdminAndroidAppViewProps {
  onRefreshAll: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

export const AdminAndroidAppView: React.FC<AdminAndroidAppViewProps> = ({
  onRefreshAll,
  onToast,
}) => {
  const [releases, setReleases] = useState<Array<Omit<ApkReleaseItem, 'storageKey'>>>([]);
  const [config, setConfig] = useState<AppDownloadConfig>({
    appName: 'CinaStar',
    packageId: 'studio.cinastar.app',
    minAndroidVersion: 'Android 8.0+ (API 26)',
    officialDownloadUrl: '',
    updatedAt: '',
  });
  const [appInfo, setAppInfo] = useState<AppDownloadInfo | null>(null);
  const [loading, setLoading] = useState(true);

  const [apkFile, setApkFile] = useState<File | null>(null);
  const [versionName, setVersionName] = useState('1.0.0');
  const [versionCode, setVersionCode] = useState('1');
  const [minAndroidVersion, setMinAndroidVersion] = useState('Android 8.0+ (API 26)');
  const [releaseNotes, setReleaseNotes] = useState('Initial CinaStar Android release with shared API & streaming player.');
  const [activateOnUpload, setActivateOnUpload] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);

  const [qrPreviewUrl, setQrPreviewUrl] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.adminGetAppReleases();
      setReleases(res.releases || []);
      setConfig(res.config);
      setAppInfo(res.appInfo);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load Android release state.', true);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://cinastar.studio';
  const qrTarget = appInfo?.apkAvailable
    ? `${origin}${appInfo.downloadEndpoint}`
    : config.officialDownloadUrl || `${origin}/app`;

  useEffect(() => {
    QRCode.toDataURL(qrTarget, {
      width: 240,
      margin: 2,
      color: { dark: '#09090B', light: '#FFF9E6' },
    })
      .then(setQrPreviewUrl)
      .catch(() => setQrPreviewUrl(null));
  }, [qrTarget]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const res = await api.adminSaveAppConfig(config);
      setConfig(res.config);
      setAppInfo(res.appInfo);
      await onRefreshAll();
      onToast('Android app configuration updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save app configuration.', true);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleUploadApk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apkFile) {
      onToast('Select a signed .apk file first.', true);
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('apk', apkFile);
      fd.append('versionName', versionName.trim() || '1.0.0');
      fd.append('versionCode', String(parseInt(versionCode, 10) || 1));
      fd.append('minAndroidVersion', minAndroidVersion.trim() || config.minAndroidVersion);
      fd.append('releaseNotes', releaseNotes.trim());
      fd.append('activate', String(activateOnUpload));

      const res = await api.adminUploadApk(fd);
      setReleases(res.releases);
      setAppInfo(res.appInfo);
      setApkFile(null);
      await onRefreshAll();
      onToast(`Uploaded APK v${res.release.versionName} (${res.release.fileSizeLabel}).`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'APK upload failed.', true);
    } finally {
      setUploading(false);
    }
  };

  const handleActivate = async (id: string) => {
    try {
      await api.adminActivateApkRelease(id);
      await loadData();
      await onRefreshAll();
      onToast('Active Android APK release updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Activation failed.', true);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.adminDeleteApkRelease(id);
      await loadData();
      await onRefreshAll();
      onToast('APK release deleted.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed.', true);
    }
  };

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Top Status + QR Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md">
        <form
          onSubmit={handleSaveConfig}
          className="lg:col-span-8 bg-dark-surface-container rounded-lg border border-dark-outline-variant p-5 flex flex-col gap-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-title text-title-lg">Android Application &amp; APK Distribution</h2>
              <p className="font-body text-body-sm text-dark-on-surface-variant">
                Configure Android package identity, external mirror URL, and active `.apk` binary served at{' '}
                <code className="font-mono text-dark-primary">/app</code> and{' '}
                <code className="font-mono text-dark-primary">/api/app/apk/download</code>.
              </p>
            </div>
            <a
              href="/app"
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary whitespace-nowrap"
            >
              Open Public /app Page
            </a>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Android App Name</span>
              <input
                type="text"
                value={config.appName}
                onChange={(e) => setConfig({ ...config, appName: e.target.value })}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Android Package ID</span>
              <input
                type="text"
                value={config.packageId}
                onChange={(e) => setConfig({ ...config, packageId: e.target.value })}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 font-mono text-body-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Minimum Android Version</span>
              <input
                type="text"
                value={config.minAndroidVersion}
                onChange={(e) => setConfig({ ...config, minAndroidVersion: e.target.value })}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">External HTTPS APK URL (Optional Fallback)</span>
              <input
                type="url"
                value={config.officialDownloadUrl}
                onChange={(e) => setConfig({ ...config, officialDownloadUrl: e.target.value })}
                placeholder="https://cdn.cinastar.studio/releases/cinastar-v1.0.0.apk"
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingConfig}
              className="px-5 py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md"
            >
              {savingConfig ? 'Saving...' : 'Save Android Config'}
            </button>
          </div>
        </form>

        {/* Live QR Preview */}
        <div className="lg:col-span-4 bg-dark-surface-container rounded-lg border border-dark-outline-variant p-5 flex flex-col items-center justify-center gap-3 text-center">
          <div className="font-label text-label-sm uppercase tracking-wider text-dark-primary">
            Dynamic Distribution QR
          </div>
          {qrPreviewUrl ? (
            <div className="rounded-xl border-2 border-[#F5C518]/50 bg-[#FFF9E6] p-2">
              <img src={qrPreviewUrl} alt="CinaStar APK QR Code" className="w-40 h-40 object-contain" />
            </div>
          ) : (
            <div className="w-44 h-44 rounded bg-dark-surface-container-lowest flex items-center justify-center text-body-sm">
              QR Loading...
            </div>
          )}
          <div className="font-mono text-label-sm text-dark-on-surface-variant break-all">{qrTarget}</div>
          {qrPreviewUrl && (
            <a
              href={qrPreviewUrl}
              download="cinastar-apk-qr.png"
              className="px-3 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
            >
              Download QR Code PNG
            </a>
          )}
        </div>
      </div>

      {/* Upload Real Signed APK */}
      <form
        onSubmit={handleUploadApk}
        className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-5 flex flex-col gap-4"
      >
        <div>
          <h3 className="font-title text-title-md">Upload Signed Android APK Release</h3>
          <p className="font-body text-body-sm text-dark-on-surface-variant">
            Files are verified for valid ZIP/APK binary headers (<code className="font-mono">PK</code> signature),
            hashed with SHA-256, and stored outside the public webroot in <code className="font-mono">storage/apk_releases/</code>.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <label className="sm:col-span-2 flex flex-col gap-1">
            <span className="font-label text-label-sm">Signed .APK File (max 250 MB)</span>
            <input
              type="file"
              accept=".apk,application/vnd.android.package-archive"
              onChange={(e) => setApkFile(e.target.files?.[0] || null)}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-1.5 text-body-sm"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Version Name</span>
            <input
              type="text"
              required
              value={versionName}
              onChange={(e) => setVersionName(e.target.value)}
              placeholder="1.0.0"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Version Code</span>
            <input
              type="number"
              min={1}
              required
              value={versionCode}
              onChange={(e) => setVersionCode(e.target.value)}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Minimum Android Target</span>
            <input
              type="text"
              value={minAndroidVersion}
              onChange={(e) => setMinAndroidVersion(e.target.value)}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Release Notes</span>
            <input
              type="text"
              value={releaseNotes}
              onChange={(e) => setReleaseNotes(e.target.value)}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-body-sm text-dark-on-surface-variant">
            <input
              type="checkbox"
              checked={activateOnUpload}
              onChange={(e) => setActivateOnUpload(e.target.checked)}
            />
            <span>Activate immediately on public /app download page</span>
          </label>

          <button
            type="submit"
            disabled={uploading || !apkFile}
            className="px-5 py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md disabled:opacity-50"
          >
            {uploading ? 'Verifying & Uploading APK...' : 'Upload & Publish APK'}
          </button>
        </div>
      </form>

      {/* Release History */}
      <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-title text-title-md">Uploaded APK Releases ({releases.length})</h3>
          <span className="font-mono text-label-sm text-dark-on-surface-variant">
            Shared Mobile API: /api/v1/catalog · /api/v1/app/latest
          </span>
        </div>

        {loading ? (
          <p className="text-body-sm text-dark-on-surface-variant">Loading releases...</p>
        ) : releases.length === 0 ? (
          <p className="text-body-sm text-dark-on-surface-variant">
            No `.apk` binaries uploaded yet. Build the Capacitor project in <code className="font-mono">android/</code> via
            Android Studio / Gradle and upload your signed release above.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {releases.map((rel) => (
              <div
                key={rel.id}
                className="rounded-md bg-dark-surface-container-lowest border border-dark-outline-variant p-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex flex-col gap-0.5 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-title text-title-sm text-dark-on-surface">
                      v{rel.versionName} (Build {rel.versionCode})
                    </span>
                    {rel.isActive && (
                      <span className="font-label text-label-sm text-emerald-400">· Active Release</span>
                    )}
                  </div>
                  <div className="text-label-sm text-dark-on-surface-variant">
                    {rel.fileName} · {rel.fileSizeLabel} · {rel.minAndroidVersion} · Uploaded by {rel.uploadedByEmail}
                  </div>
                  <div className="font-mono text-label-sm text-dark-on-surface-variant truncate">
                    SHA-256: {rel.sha256}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {!rel.isActive && (
                    <button
                      type="button"
                      onClick={() => handleActivate(rel.id)}
                      className="px-3 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
                    >
                      Activate
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDelete(rel.id)}
                    className="px-3 py-1.5 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
