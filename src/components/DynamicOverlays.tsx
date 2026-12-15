import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/client';
import {
  AnnouncementBarItem,
  AuthUser,
  OverlayAudienceTarget,
  OverlayDeviceTarget,
  OverlayPageTarget,
  PublicSiteConfig,
  SitePopupItem,
} from '../types/platform';

function matchesOverlayTargets(
  item: {
    status: 'active' | 'paused';
    startsAt: string | null;
    expiresAt: string | null;
    deviceTarget: OverlayDeviceTarget;
    pageTargets: OverlayPageTarget[];
    audienceTarget: OverlayAudienceTarget;
  },
  pageKey: Exclude<OverlayPageTarget, 'all'>,
  isMobile: boolean,
  currentUser: AuthUser | null,
): boolean {
  if (item.status !== 'active') return false;

  const now = Date.now();
  if (item.startsAt) {
    const startTs = Date.parse(item.startsAt);
    if (Number.isFinite(startTs) && startTs > now) return false;
  }
  if (item.expiresAt) {
    const expTs = Date.parse(item.expiresAt);
    if (Number.isFinite(expTs) && expTs <= now) return false;
  }

  if (item.deviceTarget === 'mobile' && !isMobile) return false;
  if (item.deviceTarget === 'desktop' && isMobile) return false;

  const pages = item.pageTargets || ['all'];
  if (!pages.includes('all') && !pages.includes(pageKey)) return false;

  const isPremium = Boolean(
    currentUser &&
      (['super_admin', 'admin', 'moderator', 'premium_user'].includes(currentUser.role) ||
        currentUser.activeSubscription),
  );
  if (item.audienceTarget === 'guest' && currentUser) return false;
  if (item.audienceTarget === 'user' && !currentUser) return false;
  if (item.audienceTarget === 'premium' && !isPremium) return false;

  return true;
}

function isSafeHref(url: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return trimmed.startsWith('/') || /^https?:\/\//i.test(trimmed);
}

function useIsMobileViewport(): boolean {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false,
  );
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return isMobile;
}

/* ==================== 1. ANNOUNCEMENT BARS ==================== */

interface AnnouncementBarSlotProps {
  position: AnnouncementBarItem['position'];
  siteConfig: PublicSiteConfig;
  currentUser: AuthUser | null;
  pageKey: Exclude<OverlayPageTarget, 'all'>;
  onNavigateUrl?: (url: string) => void;
}

export const AnnouncementBarSlot: React.FC<AnnouncementBarSlotProps> = ({
  position,
  siteConfig,
  currentUser,
  pageKey,
  onNavigateUrl,
}) => {
  const isMobile = useIsMobileViewport();
  const [dismissedIds, setDismissedIds] = useState<string[]>(() => {
    if (typeof window === 'undefined') return [];
    const ids: string[] = [];
    try {
      for (const bar of siteConfig.announcements || []) {
        if (window.sessionStorage.getItem(`cinastar_ann_dismissed_${bar.id}`) === '1') {
          ids.push(bar.id);
        }
      }
    } catch {
      // ignore storage failures
    }
    return ids;
  });

  const activeBars = useMemo(
    () =>
      (siteConfig.announcements || []).filter(
        (bar) =>
          bar.position === position &&
          !dismissedIds.includes(bar.id) &&
          matchesOverlayTargets(bar, pageKey, isMobile, currentUser),
      ),
    [siteConfig.announcements, position, dismissedIds, pageKey, isMobile, currentUser],
  );

  if (!activeBars.length) return null;

  const dismissBar = (id: string) => {
    try {
      window.sessionStorage.setItem(`cinastar_ann_dismissed_${id}`, '1');
    } catch {
      // ignore storage failures
    }
    setDismissedIds((prev) => [...prev, id]);
  };

  return (
    <div className={position === 'top_sticky' ? 'sticky top-0 z-40' : 'relative z-20'}>
      {activeBars.map((bar) => {
        const alignClass =
          bar.alignment === 'left'
            ? 'justify-start text-left'
            : bar.alignment === 'right'
              ? 'justify-end text-right'
              : 'justify-center text-center';
        const sizeClass =
          bar.fontSize === 'lg' ? 'text-body-md' : bar.fontSize === 'md' ? 'text-body-sm' : 'text-label-md';
        const weightClass =
          bar.fontWeight === 'bold'
            ? 'font-bold'
            : bar.fontWeight === 'medium'
              ? 'font-medium'
              : 'font-normal';

        return (
          <div
            key={bar.id}
            role="region"
            aria-label={bar.title}
            className="w-full px-gutter-md py-2 border-b border-black/15"
            style={{ backgroundColor: bar.backgroundColor || '#F5C518', color: bar.textColor || '#09090B' }}
          >
            <div className={`max-w-7xl mx-auto flex items-center gap-3 ${alignClass} relative pr-8`}>
              <div className={`flex flex-wrap items-center gap-2 ${sizeClass} ${weightClass}`}>
                {bar.icon && (
                  <span className="material-symbols-outlined text-title-sm" aria-hidden="true">
                    {bar.icon}
                  </span>
                )}
                <span>{bar.message}</span>
                {bar.ctaLabel && isSafeHref(bar.ctaUrl) && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = bar.ctaUrl.trim();
                      if (target.startsWith('/') && onNavigateUrl) onNavigateUrl(target);
                      else window.open(target, '_blank', 'noopener,noreferrer');
                    }}
                    className="underline font-bold hover:opacity-80 whitespace-nowrap"
                  >
                    {bar.ctaLabel}
                  </button>
                )}
              </div>

              {bar.dismissible && (
                <button
                  type="button"
                  aria-label={`Dismiss ${bar.title}`}
                  onClick={() => dismissBar(bar.id)}
                  className="absolute right-0 top-1/2 -translate-y-1/2 w-6 h-6 rounded flex items-center justify-center hover:bg-black/10"
                >
                  <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                    close
                  </span>
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};

/* ==================== 2. DISCLAIMER & POPUPS OVERLAYS ==================== */

interface DynamicOverlaysProps {
  siteConfig: PublicSiteConfig;
  currentUser: AuthUser | null;
  pageKey: Exclude<OverlayPageTarget, 'all'>;
  isAdminRoute: boolean;
  isPlayerRoute: boolean;
  onNavigateUrl?: (url: string) => void;
  onDisclaimerAccepted?: () => void;
}

export const DynamicOverlays: React.FC<DynamicOverlaysProps> = ({
  siteConfig,
  currentUser,
  pageKey,
  isAdminRoute,
  isPlayerRoute,
  onNavigateUrl,
  onDisclaimerAccepted,
}) => {
  const isMobile = useIsMobileViewport();
  const disclaimer = siteConfig.disclaimer;

  const [localAcceptedVer, setLocalAcceptedVer] = useState<number>(() => {
    if (typeof window === 'undefined' || !disclaimer) return 0;
    try {
      return window.localStorage.getItem(`cinastar_disclaimer_ack_v${disclaimer.version}`) === '1'
        ? disclaimer.version
        : 0;
    } catch {
      return 0;
    }
  });
  const [acceptingDisclaimer, setAcceptingDisclaimer] = useState(false);

  const disclaimerNeeded = Boolean(
    !isAdminRoute &&
      disclaimer?.enabled &&
      !disclaimer.acceptedForCurrentUser &&
      localAcceptedVer < disclaimer.version,
  );

  useEffect(() => {
    if (!disclaimer) return;
    try {
      if (window.localStorage.getItem(`cinastar_disclaimer_ack_v${disclaimer.version}`) === '1') {
        setLocalAcceptedVer(disclaimer.version);
      }
    } catch {
      // ignore storage errors
    }
  }, [disclaimer]);

  const handleAcceptDisclaimer = async () => {
    if (!disclaimer) return;
    setAcceptingDisclaimer(true);
    try {
      await api.acceptDisclaimer(disclaimer.version);
    } catch {
      // Fall back to local cache if unauthenticated/offline
    }
    try {
      window.localStorage.setItem(`cinastar_disclaimer_ack_v${disclaimer.version}`, '1');
    } catch {
      // ignore
    }
    setLocalAcceptedVer(disclaimer.version);
    setAcceptingDisclaimer(false);
    onDisclaimerAccepted?.();
  };

  // Lock page scroll only while blocking disclaimer is displayed
  useEffect(() => {
    if (!disclaimerNeeded) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [disclaimerNeeded]);

  // Popup logic (strictly 1 popup, never stacked with disclaimer or inside player/admin)
  const [activePopup, setActivePopup] = useState<SitePopupItem | null>(null);
  const shownPopupIdsRef = useRef<Set<string>>(new Set());

  const candidatePopup = useMemo(() => {
    if (isAdminRoute || isPlayerRoute || disclaimerNeeded) return null;
    const list = (siteConfig.popups || []).filter((p) =>
      matchesOverlayTargets(p, pageKey, isMobile, currentUser),
    );
    for (const p of list) {
      if (shownPopupIdsRef.current.has(p.id)) continue;
      try {
        if (p.frequency === 'once_session' && window.sessionStorage.getItem(`cinastar_pop_${p.id}`) === '1') {
          continue;
        }
        if (p.frequency === 'once_day') {
          const ts = Number(window.localStorage.getItem(`cinastar_pop_day_${p.id}`) || '0');
          if (ts && Date.now() - ts < 24 * 60 * 60 * 1000) continue;
        }
      } catch {
        // ignore storage errors
      }
      return p;
    }
    return null;
  }, [siteConfig.popups, isAdminRoute, isPlayerRoute, disclaimerNeeded, pageKey, isMobile, currentUser]);

  useEffect(() => {
    if (!candidatePopup) {
      setActivePopup(null);
      return;
    }
    const delayMs = Math.max(0, (candidatePopup.delaySeconds || 0) * 1000);
    const timer = window.setTimeout(() => {
      shownPopupIdsRef.current.add(candidatePopup.id);
      try {
        if (candidatePopup.frequency === 'once_session') {
          window.sessionStorage.setItem(`cinastar_pop_${candidatePopup.id}`, '1');
        } else if (candidatePopup.frequency === 'once_day') {
          window.localStorage.setItem(`cinastar_pop_day_${candidatePopup.id}`, String(Date.now()));
        }
      } catch {
        // ignore
      }
      setActivePopup(candidatePopup);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [candidatePopup]);

  useEffect(() => {
    if (!activePopup || !activePopup.autoCloseSeconds || activePopup.autoCloseSeconds <= 0) return;
    const timer = window.setTimeout(() => {
      setActivePopup(null);
    }, activePopup.autoCloseSeconds * 1000);
    return () => window.clearTimeout(timer);
  }, [activePopup]);

  if (disclaimerNeeded && disclaimer) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={disclaimer.title}
        className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
      >
        <div className="max-w-lg w-full rounded-xl bg-dark-surface-container border border-dark-primary/40 shadow-2xl p-6 flex flex-col gap-4">
          <div className="flex items-center gap-2.5 text-dark-primary">
            <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
              gavel
            </span>
            <h2 className="font-title text-title-lg text-dark-on-surface">{disclaimer.title}</h2>
          </div>
          <div className="font-body text-body-md text-dark-on-surface-variant whitespace-pre-line max-h-64 overflow-y-auto pr-1 leading-relaxed">
            {disclaimer.message}
          </div>
          <div className="flex items-center justify-between gap-3 pt-2 border-t border-dark-outline-variant/60">
            <span className="font-label text-label-sm text-dark-on-surface-variant tabular-nums">
              Notice Version v{disclaimer.version}
            </span>
            <button
              type="button"
              disabled={acceptingDisclaimer}
              onClick={handleAcceptDisclaimer}
              className="px-5 py-2.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-md hover:brightness-105 disabled:opacity-50"
            >
              {acceptingDisclaimer ? 'Confirming...' : disclaimer.acceptButtonLabel || 'I Understand'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!activePopup) return null;

  const widthClass =
    activePopup.width === 'sm' ? 'max-w-xs' : activePopup.width === 'lg' ? 'max-w-lg' : 'max-w-md';
  const radiusClass =
    activePopup.borderRadius === 'sm'
      ? 'rounded'
      : activePopup.borderRadius === 'md'
        ? 'rounded-md'
        : activePopup.borderRadius === 'xl'
          ? 'rounded-2xl'
          : 'rounded-xl';

  const positionContainerClass =
    activePopup.position === 'bottom_right'
      ? 'fixed bottom-4 right-4 z-50'
      : activePopup.position === 'bottom_left'
        ? 'fixed bottom-4 left-4 z-50'
        : activePopup.position === 'top_center'
          ? 'fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 w-full flex justify-center pointer-events-none'
          : 'fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4';

  const card = (
    <div
      role="dialog"
      aria-modal={activePopup.position === 'center'}
      aria-label={activePopup.title}
      className={`pointer-events-auto w-full ${widthClass} ${radiusClass} border border-white/15 shadow-2xl overflow-hidden flex flex-col`}
      style={{
        backgroundColor: activePopup.backgroundColor || '#141418',
        color: activePopup.textColor || '#F5F5F7',
      }}
    >
      {activePopup.imageUrl && (
        <img src={activePopup.imageUrl} alt={activePopup.title} className="w-full h-40 object-cover" />
      )}
      <div className="p-5 flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-title text-title-lg leading-snug">{activePopup.title}</h3>
          {activePopup.showCloseButton && (
            <button
              type="button"
              aria-label="Close popup"
              onClick={() => setActivePopup(null)}
              className="w-7 h-7 rounded flex items-center justify-center hover:bg-white/10 shrink-0"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                close
              </span>
            </button>
          )}
        </div>
        <p className="font-body text-body-sm opacity-90 whitespace-pre-line">{activePopup.message}</p>
        {activePopup.ctaLabel && isSafeHref(activePopup.ctaUrl) && (
          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={() => {
                const target = activePopup.ctaUrl.trim();
                setActivePopup(null);
                if (target.startsWith('/') && onNavigateUrl) onNavigateUrl(target);
                else window.open(target, '_blank', 'noopener,noreferrer');
              }}
              className="px-4 py-2 rounded font-label text-label-md font-semibold hover:brightness-105"
              style={{
                backgroundColor: activePopup.buttonColor || '#F5C518',
                color: activePopup.buttonTextColor || '#09090B',
              }}
            >
              {activePopup.ctaLabel}
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return <div className={positionContainerClass}>{card}</div>;
};
