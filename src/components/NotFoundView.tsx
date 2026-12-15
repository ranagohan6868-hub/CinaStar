import React, { useEffect, useState } from 'react';
import { MaintenanceSettings } from '../types/platform';

interface NotFoundViewProps {
  mode?: '404' | 'maintenance';
  siteName: string;
  maintenance?: MaintenanceSettings | null;
  onGoHome?: () => void;
  onOpenAdminSignIn?: () => void;
}

function formatCountdown(targetIso: string | null | undefined, nowMs: number): string | null {
  if (!targetIso) return null;
  const endMs = new Date(targetIso).getTime();
  if (!Number.isFinite(endMs)) return null;
  const diff = endMs - nowMs;
  if (diff <= 0) return null;
  const totalSec = Math.floor(diff / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${d > 0 ? `${d}d ` : ''}${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
}

export const NotFoundView: React.FC<NotFoundViewProps> = ({
  mode = '404',
  siteName,
  maintenance,
  onGoHome,
  onOpenAdminSignIn,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (mode !== 'maintenance' || !maintenance?.estimatedEndAt) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [mode, maintenance?.estimatedEndAt]);

  const countdown = mode === 'maintenance' ? formatCountdown(maintenance?.estimatedEndAt, nowMs) : null;

  return (
    <main className="flex-1 flex items-center justify-center p-gutter-lg min-h-[70vh]">
      <div className="max-w-lg w-full bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-xl text-center flex flex-col items-center gap-gutter-md">
        <div className="w-14 h-14 rounded-lg bg-dark-primary-container/20 border border-dark-primary/40 text-dark-primary flex items-center justify-center">
          <span className="material-symbols-outlined text-headline-lg" aria-hidden="true">
            {mode === 'maintenance' ? 'engineering' : 'search_off'}
          </span>
        </div>
        <h1 className="font-headline text-headline-lg text-dark-on-surface">
          {mode === 'maintenance'
            ? maintenance?.title || `${siteName} Scheduled Maintenance`
            : '404 — Page Not Found'}
        </h1>
        <p className="font-body text-body-md text-dark-on-surface-variant">
          {mode === 'maintenance'
            ? maintenance?.message ||
              'Our team is upgrading streaming infrastructure and catalog archives. Public access will resume shortly.'
            : 'The catalog page or title link you requested could not be located.'}
        </p>

        {mode === 'maintenance' && countdown && (
          <div className="w-full rounded-md bg-dark-surface-container-lowest border border-dark-outline-variant px-gutter-md py-gutter-sm flex flex-col gap-0.5">
            <span className="font-label text-label-sm text-dark-on-surface-variant uppercase tracking-wider">
              Estimated Return
            </span>
            <span className="font-display text-headline-md text-dark-primary tabular-nums">{countdown}</span>
          </div>
        )}

        {mode === 'maintenance' && maintenance?.contactEmail && (
          <p className="font-body text-body-sm text-dark-on-surface-variant">
            Urgent support:{' '}
            <a href={`mailto:${maintenance.contactEmail}`} className="text-dark-primary hover:underline">
              {maintenance.contactEmail}
            </a>
          </p>
        )}

        <div className="flex flex-wrap items-center justify-center gap-gutter-sm pt-1">
          {mode === '404' && onGoHome && (
            <button
              type="button"
              onClick={onGoHome}
              className="px-gutter-lg py-2.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-lg"
            >
              Return to Homepage
            </button>
          )}
          {mode === 'maintenance' && onOpenAdminSignIn && (
            <button
              type="button"
              onClick={onOpenAdminSignIn}
              className="px-gutter-lg py-2.5 rounded bg-dark-surface-container-high border border-dark-outline-variant text-dark-on-surface font-label text-label-md hover:border-dark-primary"
            >
              Administrator Sign In
            </button>
          )}
        </div>
      </div>
    </main>
  );
};
