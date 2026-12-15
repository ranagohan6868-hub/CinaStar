import React, { useEffect, useMemo, useRef, useState } from 'react';

interface OfferCountdownProps {
  expiresAt: string;
  serverNow?: string;
  label?: string;
  compact?: boolean;
  onExpired?: () => void;
}

interface TimeParts {
  totalMs: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

function computeRemaining(expiresMs: number, offsetMs: number): TimeParts {
  const authoritativeNow = Date.now() + offsetMs;
  const diff = Math.max(0, expiresMs - authoritativeNow);
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  return { totalMs: diff, days, hours, minutes, seconds };
}

export const OfferCountdown: React.FC<OfferCountdownProps> = ({
  expiresAt,
  serverNow,
  label = 'Ends in',
  compact = false,
  onExpired,
}) => {
  const expiresMs = useMemo(() => Date.parse(expiresAt) || 0, [expiresAt]);
  const offsetMs = useMemo(() => {
    if (!serverNow) return 0;
    const srv = Date.parse(serverNow);
    return Number.isFinite(srv) ? srv - Date.now() : 0;
  }, [serverNow]);

  const [parts, setParts] = useState<TimeParts>(() => computeRemaining(expiresMs, offsetMs));
  const expiredNotifiedRef = useRef(false);

  useEffect(() => {
    expiredNotifiedRef.current = false;
    const next = computeRemaining(expiresMs, offsetMs);
    setParts(next);
    if (next.totalMs <= 0) {
      if (!expiredNotifiedRef.current) {
        expiredNotifiedRef.current = true;
        onExpired?.();
      }
      return;
    }

    const timer = window.setInterval(() => {
      const updated = computeRemaining(expiresMs, offsetMs);
      setParts(updated);
      if (updated.totalMs <= 0) {
        window.clearInterval(timer);
        if (!expiredNotifiedRef.current) {
          expiredNotifiedRef.current = true;
          onExpired?.();
        }
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [expiresMs, offsetMs, onExpired]);

  if (!expiresMs || parts.totalMs <= 0) {
    return (
      <span className="font-label text-label-sm text-dark-error tabular-nums">
        Offer Ended
      </span>
    );
  }

  const pad = (n: number) => String(n).padStart(2, '0');

  if (compact) {
    return (
      <div className="inline-flex items-center gap-1.5 font-mono text-label-sm text-[#F5C518] tabular-nums">
        <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
          schedule
        </span>
        <span>
          {parts.days > 0 ? `${parts.days}d ` : ''}
          {pad(parts.hours)}h:{pad(parts.minutes)}m:{pad(parts.seconds)}s
        </span>
      </div>
    );
  }

  const blocks = [
    { value: pad(parts.days), unit: 'Days' },
    { value: pad(parts.hours), unit: 'Hrs' },
    { value: pad(parts.minutes), unit: 'Min' },
    { value: pad(parts.seconds), unit: 'Sec' },
  ];

  return (
    <div className="inline-flex flex-wrap items-center gap-2">
      {label && (
        <span className="font-label text-label-sm text-dark-on-surface-variant">{label}</span>
      )}
      <div className="inline-flex items-center gap-1.5 tabular-nums">
        {blocks.map((b) => (
          <div
            key={b.unit}
            className="min-w-[44px] px-2 py-1 rounded bg-dark-surface-container-lowest border border-[#F5C518]/30 text-center"
          >
            <div className="font-mono text-title-sm text-[#F5C518] leading-none">{b.value}</div>
            <div className="font-label text-[10px] uppercase tracking-wider text-dark-on-surface-variant mt-0.5">
              {b.unit}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
