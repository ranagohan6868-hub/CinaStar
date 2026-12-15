import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api } from '../api/client';
import { AppDownloadInfo, PromotionalOffer, WebsiteSettings } from '../types/platform';
import { CinaStarEmblem } from './CinaStarLogo';
import { OfferCountdown } from './OfferCountdown';
import { trackCinaStarEvent } from '../utils/analytics';

interface AndroidAppDownloadPageProps {
  website: WebsiteSettings;
  onBrowseMovies: () => void;
  onBackHome: () => void;
  onOpenPlans?: (offer?: PromotionalOffer) => void;
}

export const AndroidAppDownloadPage: React.FC<AndroidAppDownloadPageProps> = ({
  website,
  onBrowseMovies,
  onBackHome,
  onOpenPlans,
}) => {
  const [appInfo, setAppInfo] = useState<AppDownloadInfo | null>(null);
  const [androidOffers, setAndroidOffers] = useState<PromotionalOffer[]>([]);
  const [offerServerNow, setOfferServerNow] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [qrMode, setQrMode] = useState<'apk' | 'mobile'>('apk');
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const loadAndroidOffers = async () => {
    try {
      const res = await api.getActiveOffers('android');
      setAndroidOffers(res.offers || []);
      setOfferServerNow(res.serverNow);
    } catch {
      setAndroidOffers([]);
    }
  };

  useEffect(() => {
    trackCinaStarEvent('android_app_qr_open', { source: 'android_app_page' });
    let active = true;
    Promise.all([
      api.getAppLatest().catch(() => null),
      api.getActiveOffers('android').catch(() => null),
    ])
      .then(([appRes, offerRes]) => {
        if (!active) return;
        if (appRes?.appInfo) {
          setAppInfo(appRes.appInfo);
          setQrMode(appRes.appInfo.apkAvailable || appRes.appInfo.officialDownloadUrl ? 'apk' : 'mobile');
        }
        if (offerRes) {
          setAndroidOffers(offerRes.offers || []);
          setOfferServerNow(offerRes.serverNow);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://cinastar.studio';
  const mobileUrl = `${origin}/app`;
  const directApkUrl = appInfo?.apkAvailable
    ? `${origin}${appInfo.downloadEndpoint}`
    : appInfo?.officialDownloadUrl || mobileUrl;
  const activeQrTarget = qrMode === 'apk' && (appInfo?.apkAvailable || appInfo?.officialDownloadUrl) ? directApkUrl : mobileUrl;

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(activeQrTarget, {
      width: 300,
      margin: 2,
      color: {
        dark: '#09090B',
        light: '#FFF9E6',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeQrTarget]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(activeQrTarget);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `${appInfo?.appName || website.siteName || 'CinaStar'} Android App`,
          text: 'Download CinaStar for Android or open the mobile streaming experience.',
          url: activeQrTarget,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    await handleCopyLink();
  };

  const latest = appInfo?.latestRelease || null;
  const hasRealApk = Boolean(appInfo?.apkAvailable && latest);

  return (
    <main className="flex-1 max-w-6xl w-full mx-auto px-gutter-md sm:px-gutter-lg py-8 sm:py-12 flex flex-col gap-10">
      {/* Hero Banner */}
      <section className="rounded-2xl bg-gradient-to-br from-[#141418] via-[#111114] to-[#09090B] border border-[#F5C518]/25 p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        <div className="lg:col-span-7 flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <CinaStarEmblem size={44} />
            <span className="font-label text-label-md uppercase tracking-widest text-[#F5C518]">
              Official Android App · {appInfo?.packageId || 'studio.cinastar.app'}
            </span>
          </div>

          <h1 className="font-display text-display-sm sm:text-display-md text-dark-on-surface leading-tight">
            Stream CinaStar on Android Anywhere
          </h1>

          <p className="font-body text-body-md sm:text-body-lg text-dark-on-surface-variant max-w-2xl">
            Watch the same live CinaStar catalog, manage your watchlist, and enjoy smooth adaptive video playback inside a
            dedicated native Android application synchronized directly with the platform API.
          </p>

          {/* Metadata Strip (Zero-pill discipline) */}
          <div className="font-label text-label-md text-dark-on-surface-variant flex flex-wrap items-center gap-2 pt-1">
            <span>{latest ? `Version ${latest.versionName}` : 'Build v1.0.0 Capacitor Android'}</span>
            <span>·</span>
            <span>{appInfo?.minAndroidVersion || 'Android 8.0+'}</span>
            <span>·</span>
            <span>{latest ? latest.fileSizeLabel : 'Signed APK Pending Upload'}</span>
          </div>

          {/* Primary Actions */}
          <div className="flex flex-wrap items-center gap-3 pt-2">
            {hasRealApk ? (
              <a
                href={appInfo!.downloadEndpoint}
                download={latest!.fileName}
                onClick={() =>
                  trackCinaStarEvent('apk_download_click', {
                    version: latest!.versionName,
                  })
                }
                className="min-h-[46px] px-6 py-2.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-md inline-flex items-center gap-2 hover:brightness-105 whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  android
                </span>
                Download APK (v{latest!.versionName} · {latest!.fileSizeLabel})
              </a>
            ) : appInfo?.officialDownloadUrl ? (
              <a
                href={appInfo.officialDownloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[46px] px-6 py-2.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-md inline-flex items-center gap-2 hover:brightness-105 whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  download
                </span>
                Download Official APK
              </a>
            ) : (
              <button
                type="button"
                onClick={onBrowseMovies}
                className="min-h-[46px] px-6 py-2.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-md inline-flex items-center gap-2 hover:brightness-105 whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  play_circle
                </span>
                Launch Mobile Web Streaming
              </button>
            )}

            <button
              type="button"
              onClick={handleCopyLink}
              className="min-h-[46px] px-4 py-2.5 rounded bg-dark-surface-container-high border border-dark-outline-variant hover:border-dark-primary font-label text-label-md whitespace-nowrap"
            >
              {copied ? 'Link Copied' : 'Copy Link'}
            </button>

            <button
              type="button"
              onClick={handleNativeShare}
              className="min-h-[46px] px-4 py-2.5 rounded bg-dark-surface-container-lowest border border-dark-outline-variant hover:border-dark-primary font-label text-label-md whitespace-nowrap"
            >
              Share
            </button>
          </div>

          {!loading && !hasRealApk && (
            <div className="rounded-md bg-dark-surface-container-lowest border border-dark-outline-variant p-3.5 text-body-sm text-dark-on-surface-variant">
              Administrator status: no signed `.apk` binary has been uploaded yet. Administrators can compile the native
              Android project (`android/`) and upload the release APK in <span className="text-dark-primary">Admin → Android App &amp; QR</span>.
            </div>
          )}

          {latest && (
            <div className="rounded-md bg-dark-surface-container-lowest border border-dark-outline-variant p-3.5 text-label-sm font-mono text-dark-on-surface-variant flex flex-col gap-1">
              <div>SHA-256: {latest.sha256}</div>
              <div>Released: {new Date(latest.releaseDate).toLocaleDateString()} · {latest.releaseNotes}</div>
            </div>
          )}
        </div>

        {/* Dynamic Live QR Card */}
        <div className="lg:col-span-5 flex flex-col items-center">
          <div className="w-full max-w-xs rounded-2xl bg-[#18181C] border border-[#F5C518]/30 p-5 flex flex-col items-center gap-4 shadow-xl">
            <div className="flex items-center gap-2 text-label-sm font-label text-[#F5C518]">
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                qr_code_2
              </span>
              <span>Scan With Android Camera</span>
            </div>

            {qrDataUrl ? (
              <div className="rounded-xl overflow-hidden border-2 border-[#F5C518]/50 bg-[#FFF9E6] p-2">
                <img
                  src={qrDataUrl}
                  alt={`QR code to open or download ${appInfo?.appName || 'CinaStar'}`}
                  className="w-52 h-52 object-contain"
                />
              </div>
            ) : (
              <div className="w-56 h-56 rounded-xl bg-dark-surface-container flex items-center justify-center text-body-sm text-dark-on-surface-variant">
                Generating QR...
              </div>
            )}

            {(hasRealApk || appInfo?.officialDownloadUrl) && (
              <div className="flex items-center gap-2 w-full">
                <button
                  type="button"
                  onClick={() => setQrMode('apk')}
                  className={`flex-1 py-1.5 rounded text-label-sm font-label border ${
                    qrMode === 'apk'
                      ? 'bg-dark-primary text-dark-on-primary border-dark-primary'
                      : 'bg-dark-surface-container text-dark-on-surface-variant border-dark-outline-variant'
                  }`}
                >
                  Direct APK QR
                </button>
                <button
                  type="button"
                  onClick={() => setQrMode('mobile')}
                  className={`flex-1 py-1.5 rounded text-label-sm font-label border ${
                    qrMode === 'mobile'
                      ? 'bg-dark-primary text-dark-on-primary border-dark-primary'
                      : 'bg-dark-surface-container text-dark-on-surface-variant border-dark-outline-variant'
                  }`}
                >
                  Web App QR
                </button>
              </div>
            )}

            <div className="w-full flex items-center justify-between gap-2 text-label-sm">
              <span className="font-mono text-dark-on-surface-variant truncate" title={activeQrTarget}>
                {activeQrTarget}
              </span>
              {qrDataUrl && (
                <a
                  href={qrDataUrl}
                  download="cinastar-android-qr.png"
                  className="font-label text-dark-primary hover:underline shrink-0"
                >
                  Save PNG
                </a>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Active Android / Cross-Platform Promotional Offers */}
      {androidOffers.length > 0 && (
        <section className="flex flex-col gap-3">
          {androidOffers.slice(0, 2).map((offer) => (
            <div
              key={offer.id}
              className="rounded-xl bg-dark-surface-container border border-[#F5C518]/35 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
            >
              <div className="flex flex-col gap-1">
                <span className="font-label text-label-sm uppercase tracking-wider text-[#F5C518]">
                  Mobile &amp; Web Offer ·{' '}
                  {offer.discountType === 'percentage'
                    ? `${offer.discountValue}% OFF`
                    : offer.discountType === 'fixed'
                      ? `$${offer.discountValue.toFixed(2)} OFF`
                      : `Intro $${offer.discountValue.toFixed(2)}`}
                </span>
                <h2 className="font-title text-title-lg text-dark-on-surface">{offer.title}</h2>
                <p className="font-body text-body-sm text-dark-on-surface-variant">{offer.description}</p>
              </div>
              <div className="flex flex-wrap items-center gap-3 shrink-0">
                {offer.showCountdown && (
                  <OfferCountdown
                    expiresAt={offer.expiresAt}
                    serverNow={offerServerNow}
                    onExpired={() => void loadAndroidOffers()}
                  />
                )}
                {onOpenPlans && (
                  <button
                    type="button"
                    onClick={() => onOpenPlans(offer)}
                    className="min-h-[42px] px-4 py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md whitespace-nowrap"
                  >
                    Claim Offer
                  </button>
                )}
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Capabilities & Install Guide */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
        <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-5 flex flex-col gap-2">
          <span className="material-symbols-outlined text-headline-sm text-dark-primary" aria-hidden="true">
            sync
          </span>
          <h2 className="font-title text-title-md">Shared Live Catalog</h2>
          <p className="font-body text-body-sm text-dark-on-surface-variant">
            Every CSV movie batch, category update, and curated feature published in CinaStar Admin syncs immediately
            to both web and Android over `/api/v1`.
          </p>
        </div>

        <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-5 flex flex-col gap-2">
          <span className="material-symbols-outlined text-headline-sm text-dark-primary" aria-hidden="true">
            smart_display
          </span>
          <h2 className="font-title text-title-md">Adaptive Streaming Player</h2>
          <p className="font-body text-body-sm text-dark-on-surface-variant">
            Supports MP4 Range streaming, HLS, DASH, authorized embeds, speed controls, and resume playback across
            mobile screens.
          </p>
        </div>

        <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-5 flex flex-col gap-2">
          <span className="material-symbols-outlined text-headline-sm text-dark-primary" aria-hidden="true">
            install_mobile
          </span>
          <h2 className="font-title text-title-md">3-Step APK Install Guide</h2>
          <ol className="font-body text-body-sm text-dark-on-surface-variant list-decimal pl-4 space-y-1">
            <li>Scan the QR code or tap Download APK.</li>
            <li>Open the downloaded `.apk` and allow “Install unknown apps” for your browser.</li>
            <li>Sign in with your CinaStar account to sync watchlist &amp; wallet.</li>
          </ol>
        </div>
      </section>

      <div className="flex justify-center">
        <button
          type="button"
          onClick={onBackHome}
          className="px-4 py-2 rounded bg-dark-surface-container border border-dark-outline-variant hover:border-dark-primary font-label text-label-md"
        >
          ← Back to CinaStar Catalog
        </button>
      </div>
    </main>
  );
};
