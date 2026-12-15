import React, { useCallback, useEffect, useState } from 'react';
import { api, SuperAdminOverviewPayload } from '../api/client';
import { AdminSection } from '../types/catalog';
import { AppUpdateState, MaintenanceActivityLog, MaintenanceSettings } from '../types/platform';

/* ==================== SUPER ADMIN CENTRALIZED CONTROL HUB ==================== */

interface AdminSuperAdminCenterViewProps {
  onNavigateSection: (sec: AdminSection) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export const AdminSuperAdminCenterView: React.FC<AdminSuperAdminCenterViewProps> = ({
  onNavigateSection,
  onToast,
}) => {
  const [data, setData] = useState<SuperAdminOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.adminGetSuperAdminOverview();
      setData(res);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load Super Admin hub.', true);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) {
    return (
      <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-xl text-center text-dark-on-surface-variant">
        Loading Super Admin Control Hub...
      </div>
    );
  }

  if (!data) {
    return (
      <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-xl text-center text-dark-error">
        Super Admin access required or overview unavailable.
      </div>
    );
  }

  const quickModules: Array<{ section: AdminSection; title: string; subtitle: string }> = [
    { section: 'users', title: 'Users, Roles & MFA', subtitle: 'Manage accounts, role RBAC & safe account deletion' },
    { section: 'currencies-payments', title: 'Currencies & Payments', subtitle: 'USD/PKR/INR rates, deposit rules & refunds' },
    { section: 'deposits', title: 'Deposit Queue & Gateways', subtitle: 'Verify receipts, Binance Pay & manual gateways' },
    { section: 'trash', title: 'Trash & Media Recovery', subtitle: `${data.trashCount} item(s) waiting in recovery` },
    { section: 'support-chat', title: 'Support & AI Chatbot', subtitle: `${data.onlineAgentsCount} online agent(s) · ${data.openChatsCount} active chat(s)` },
    { section: 'maintenance-updates', title: 'Maintenance & Updates', subtitle: data.maintenance.enabled ? 'Maintenance mode ACTIVE' : 'Live storefront nominal' },
    { section: 'storage', title: 'Storage & Hosting', subtitle: `${data.hostingProfile} · ${data.environment}` },
    { section: 'cms', title: 'Site, Branding & Legal CMS', subtitle: 'Announcements, branding & legal pages' },
    { section: 'security', title: 'Security & Audit Logs', subtitle: `${data.activeSessionsCount} active session(s)` },
  ];

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Global Runtime Telemetry */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-gutter-sm">
        <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-3">
          <div className="font-label text-label-sm text-dark-on-surface-variant">Platform Release</div>
          <div className="font-display text-headline-sm tabular-nums text-dark-on-surface">{data.version}</div>
          <div className="text-label-sm text-dark-on-surface-variant">
            {data.environment} · {data.hostingProfile}
          </div>
        </div>
        <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-3">
          <div className="font-label text-label-sm text-dark-on-surface-variant">Sessions &amp; MFA</div>
          <div className="font-display text-headline-sm tabular-nums text-dark-primary">
            {data.activeSessionsCount}
          </div>
          <div className="text-label-sm text-dark-on-surface-variant tabular-nums">
            {data.rememberMeTokensCount} Remember-Me · {data.mfaEnabledAdminsCount} MFA admins
          </div>
        </div>
        <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-3">
          <div className="font-label text-label-sm text-dark-on-surface-variant">Trash &amp; Live Support</div>
          <div className="font-display text-headline-sm tabular-nums text-dark-on-surface">
            {data.trashCount} / {data.openChatsCount}
          </div>
          <div className="text-label-sm text-dark-on-surface-variant tabular-nums">
            {data.trashCount} in Trash · {data.onlineAgentsCount} agents online
          </div>
        </div>
        <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-3">
          <div className="font-label text-label-sm text-dark-on-surface-variant">Deployment Health</div>
          <div
            className={`font-display text-headline-sm ${
              data.deploymentValidation.ok ? 'text-emerald-400' : 'text-accent-gold'
            }`}
          >
            {data.deploymentValidation.ok ? 'Healthy' : 'Attention'}
          </div>
          <div className="text-label-sm text-dark-on-surface-variant">
            Gemini: {data.geminiConfigured ? 'Ready' : 'No Env Key'} · Binance:{' '}
            {data.binanceConfigured ? 'Ready' : 'Manual'}
          </div>
        </div>
      </div>

      {/* Live Currency & Env Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-md">
        <section className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-2">
          <div className="flex items-center justify-between border-b border-dark-outline-variant pb-2">
            <h3 className="font-title text-title-md">Active Currencies &amp; Deposit Policy</h3>
            <button
              type="button"
              onClick={() => onNavigateSection('currencies-payments')}
              className="font-label text-label-sm text-dark-primary hover:underline"
            >
              Configure
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2 pt-1 tabular-nums text-body-sm">
            {data.currencies.map((cur) => (
              <div
                key={cur.code}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-2.5"
              >
                <div className="font-title text-title-sm">
                  {cur.code} ({cur.symbol.trim()})
                </div>
                <div className="text-label-sm text-dark-on-surface-variant">
                  1 USD = {data.exchangeRates[cur.code]?.rateFromUsd ?? 1}
                </div>
                <div className="text-label-sm text-dark-primary">
                  {cur.enabled ? 'Enabled' : 'Disabled'}
                </div>
              </div>
            ))}
          </div>
          <div className="text-body-sm text-dark-on-surface-variant tabular-nums pt-1">
            Deposit limits: ${data.paymentControls.minDepositUsd.toFixed(2)} – $
            {data.paymentControls.maxDepositUsd.toFixed(2)} USD · Flag threshold: $
            {data.paymentControls.suspiciousThresholdUsd.toFixed(2)} USD
          </div>
        </section>

        <section className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-2">
          <div className="flex items-center justify-between border-b border-dark-outline-variant pb-2">
            <h3 className="font-title text-title-md">Environment Integration Readiness</h3>
            <button
              type="button"
              onClick={() => void load()}
              className="font-label text-label-sm text-dark-primary hover:underline"
            >
              Re-check
            </button>
          </div>
          <div className="divide-y divide-dark-outline-variant text-body-sm">
            <div className="py-2 flex justify-between">
              <span>Gemini AI Chatbot (`GEMINI_API_KEY`)</span>
              <span className={data.geminiConfigured ? 'text-emerald-400' : 'text-accent-gold'}>
                {data.geminiConfigured ? 'Configured in Server Env' : 'Missing in Server .env'}
              </span>
            </div>
            <div className="py-2 flex justify-between">
              <span>Binance Pay Gateway (`BINANCE_PAY_API_KEY`)</span>
              <span className={data.binanceConfigured ? 'text-emerald-400' : 'text-dark-on-surface-variant'}>
                {data.binanceConfigured ? 'Configured in Server Env' : 'Missing in Server .env'}
              </span>
            </div>
            <div className="py-2 flex justify-between">
              <span>SMTP Mailer (`SMTP_HOST`)</span>
              <span className={data.smtpConfigured ? 'text-emerald-400' : 'text-dark-on-surface-variant'}>
                {data.smtpConfigured ? 'Configured in Server Env' : 'Missing in Server .env'}
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* Quick Control Directory */}
      <section className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-3">
        <h3 className="font-title text-title-md">Centralized Platform Controls</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {quickModules.map((mod) => (
            <button
              key={mod.section}
              type="button"
              onClick={() => onNavigateSection(mod.section)}
              className="text-left rounded-md bg-dark-surface-container-lowest border border-dark-outline-variant hover:border-dark-primary p-3 transition-colors flex flex-col gap-1"
            >
              <span className="font-title text-title-sm text-dark-on-surface">{mod.title}</span>
              <span className="font-body text-body-sm text-dark-on-surface-variant">{mod.subtitle}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};

/* ==================== MAINTENANCE MODE & UPDATES CENTER ==================== */

interface AdminMaintenanceAndUpdatesViewProps {
  onRefreshAll: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

export const AdminMaintenanceAndUpdatesView: React.FC<AdminMaintenanceAndUpdatesViewProps> = ({
  onRefreshAll,
  onToast,
}) => {
  const [maintenance, setMaintenance] = useState<MaintenanceSettings | null>(null);
  const [logs, setLogs] = useState<MaintenanceActivityLog[]>([]);
  const [appUpdates, setAppUpdates] = useState<AppUpdateState | null>(null);
  const [diskMigrations, setDiskMigrations] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [mRes, uRes] = await Promise.all([api.adminGetMaintenance(), api.adminGetUpdates()]);
      setMaintenance(mRes.maintenance);
      setLogs(mRes.logs);
      setAppUpdates(uRes.appUpdates);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load maintenance & updates.', true);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!maintenance) return;
    setBusy('maintenance');
    try {
      const res = await api.adminSaveMaintenance(maintenance);
      setMaintenance(res.maintenance);
      setLogs(res.logs);
      await onRefreshAll();
      onToast(
        res.maintenance.enabled
          ? 'Maintenance mode enabled (HTTP 503 + Retry-After active for public routes).'
          : 'Maintenance mode disabled; storefront is live.',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update maintenance mode.', true);
    } finally {
      setBusy(null);
    }
  };

  const handleCheckUpdates = async () => {
    setBusy('updates');
    try {
      const res = await api.adminCheckUpdates();
      setAppUpdates(res.appUpdates);
      setDiskMigrations(res.diskMigrations);
      onToast(
        res.appUpdates.pendingMigrations.length > 0
          ? `Found ${res.appUpdates.pendingMigrations.length} pending SQL migration(s).`
          : 'Platform release & schema migrations are up to date.',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to check updates.', true);
    } finally {
      setBusy(null);
    }
  };

  const handleDownloadBackup = async () => {
    setBusy('backup');
    try {
      const res = await api.adminRecordBackup();
      setAppUpdates(res.appUpdates);
      const blob = new Blob([JSON.stringify(res.backupManifest, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cinastar-backup-manifest-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onToast('Backup manifest recorded and downloaded.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to generate backup manifest.', true);
    } finally {
      setBusy(null);
    }
  };

  if (loading && !maintenance) {
    return (
      <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-xl text-center text-dark-on-surface-variant">
        Loading maintenance &amp; update center...
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Maintenance Control Form */}
      {maintenance && (
        <form
          onSubmit={handleSaveMaintenance}
          className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-md"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dark-outline-variant pb-2">
            <div>
              <h2 className="font-title text-title-lg text-dark-on-surface">
                Maintenance Mode Gate ({maintenance.enabled ? 'ACTIVE — Public Blocked' : 'Inactive — Public Live'})
              </h2>
              <p className="font-body text-body-sm text-dark-on-surface-variant">
                Returns HTTP 503 Service Unavailable with a Retry-After header for public API routes while optionally allowing authenticated staff bypass.
              </p>
            </div>
            <button
              type="submit"
              disabled={busy === 'maintenance'}
              className="px-4 py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm disabled:opacity-50"
            >
              {busy === 'maintenance' ? 'Saving...' : 'Save Maintenance Settings'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-sm">
            <label className="flex items-center gap-2 text-body-md font-title md:col-span-2">
              <input
                type="checkbox"
                checked={maintenance.enabled}
                onChange={(e) => setMaintenance({ ...maintenance, enabled: e.target.checked })}
              />
              <span>Enable Scheduled Maintenance Mode</span>
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Notice Title</span>
              <input
                type="text"
                required
                value={maintenance.title}
                onChange={(e) => setMaintenance({ ...maintenance, title: e.target.value })}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Support Contact Email</span>
              <input
                type="email"
                value={maintenance.contactEmail}
                onChange={(e) => setMaintenance({ ...maintenance, contactEmail: e.target.value })}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>

            <label className="md:col-span-2 flex flex-col gap-1">
              <span className="font-label text-label-sm">Public Maintenance Message</span>
              <textarea
                rows={2}
                value={maintenance.message}
                onChange={(e) => setMaintenance({ ...maintenance, message: e.target.value })}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Estimated End Time (Countdown Target)</span>
              <input
                type="datetime-local"
                value={maintenance.estimatedEndAt ? maintenance.estimatedEndAt.slice(0, 16) : ''}
                onChange={(e) =>
                  setMaintenance({
                    ...maintenance,
                    estimatedEndAt: e.target.value ? new Date(e.target.value).toISOString() : null,
                  })
                }
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">HTTP Retry-After Header (Seconds)</span>
              <input
                type="number"
                min={60}
                max={86400}
                value={maintenance.retryAfterSeconds}
                onChange={(e) => setMaintenance({ ...maintenance, retryAfterSeconds: Number(e.target.value) })}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
              />
            </label>

            <label className="flex items-center gap-2 text-body-sm md:col-span-2">
              <input
                type="checkbox"
                checked={maintenance.allowStaffBypass}
                onChange={(e) => setMaintenance({ ...maintenance, allowStaffBypass: e.target.checked })}
              />
              <span>Allow signed-in Staff &amp; Admins to preview storefront while maintenance is active</span>
            </label>
          </div>
        </form>
      )}

      {/* App Version, Backups & Migrations */}
      {appUpdates && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-md">
          <section className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dark-outline-variant pb-2">
              <div>
                <h3 className="font-title text-title-md">Release &amp; SQL Migrations</h3>
                <p className="text-body-sm text-dark-on-surface-variant tabular-nums">
                  Version {appUpdates.currentVersion} ({appUpdates.channel}) · Build{' '}
                  {appUpdates.buildTimestamp.slice(0, 16).replace('T', ' ')}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy === 'updates'}
                  onClick={handleCheckUpdates}
                  className="px-3 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary disabled:opacity-50"
                >
                  {busy === 'updates' ? 'Checking...' : 'Check Updates'}
                </button>
                <button
                  type="button"
                  disabled={busy === 'backup'}
                  onClick={handleDownloadBackup}
                  className="px-3 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm disabled:opacity-50"
                >
                  {busy === 'backup' ? 'Generating...' : 'Record & Download Backup'}
                </button>
              </div>
            </div>

            <div className="text-body-sm text-dark-on-surface-variant tabular-nums">
              Last backup: {appUpdates.lastBackupAt ? appUpdates.lastBackupAt.slice(0, 19).replace('T', ' ') : 'Never'} ·
              Last update check:{' '}
              {appUpdates.lastUpdateCheckAt ? appUpdates.lastUpdateCheckAt.slice(0, 19).replace('T', ' ') : 'Never'}
            </div>

            <div className="flex flex-col gap-1.5 text-body-sm">
              <div className="font-label text-label-sm text-dark-on-surface">
                Applied Migrations ({appUpdates.migrationsApplied.length})
              </div>
              {appUpdates.migrationsApplied.map((mig) => (
                <div
                  key={mig}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 tabular-nums text-emerald-300"
                >
                  {mig}
                </div>
              ))}
              {appUpdates.pendingMigrations.length > 0 && (
                <>
                  <div className="font-label text-label-sm text-accent-gold pt-1">
                    Pending Disk Migrations ({appUpdates.pendingMigrations.length})
                  </div>
                  {appUpdates.pendingMigrations.map((mig) => (
                    <div
                      key={mig}
                      className="rounded bg-accent-gold/10 border border-accent-gold/40 px-2.5 py-1.5 tabular-nums text-accent-gold"
                    >
                      {mig}
                    </div>
                  ))}
                </>
              )}
              {diskMigrations.length > 0 && (
                <div className="text-label-sm text-dark-on-surface-variant pt-1">
                  Scanned {diskMigrations.length} SQL migration file(s) in `/database/migrations`.
                </div>
              )}
            </div>
          </section>

          <section className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-3">
            <h3 className="font-title text-title-md border-b border-dark-outline-variant pb-2">
              Release Rollback &amp; Maintenance Audit History
            </h3>
            <div className="flex flex-col gap-2">
              {appUpdates.updateHistory.map((item) => (
                <div
                  key={item.id}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-2.5 text-body-sm"
                >
                  <div className="flex justify-between font-title">
                    <span>{item.version}</span>
                    <span className="text-label-sm text-dark-on-surface-variant tabular-nums">
                      {item.appliedAt.slice(0, 10)}
                    </span>
                  </div>
                  <p className="text-dark-on-surface-variant">{item.notes}</p>
                  <p className="text-label-sm text-dark-primary mt-1">Rollback: {item.rollbackSteps}</p>
                </div>
              ))}
            </div>

            {logs.length > 0 && (
              <div className="border-t border-dark-outline-variant pt-2 flex flex-col gap-1.5">
                <div className="font-label text-label-sm text-dark-on-surface-variant">Recent Maintenance Activity</div>
                {logs.slice(0, 6).map((lg) => (
                  <div
                    key={lg.id}
                    className="flex items-center justify-between text-label-sm text-dark-on-surface-variant tabular-nums"
                  >
                    <span>
                      {lg.enabled ? 'ENABLED' : 'DISABLED'} · {lg.title} ({lg.actorEmail})
                    </span>
                    <span>{lg.createdAt.slice(0, 16).replace('T', ' ')}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
