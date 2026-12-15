// Google Analytics 4 (gtag.js) Telemetry Helper — Zero PII Policy
// Never passes user emails, IDs, passwords, tokens, or IP addresses.

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    __cinastarGa4Id?: string;
    __cinastarGa4RequireConsent?: boolean;
  }
}

export const CONSENT_STORAGE_KEY = 'cinastar_cookie_consent_v1';
const LEGACY_CONSENT_KEYS = ['cinastar_cookie_consent', 'cinamax_cookie_consent_v1', 'cinamax_cookie_consent'];

export function hasAnalyticsConsent(requireConsent = true): boolean {
  if (!requireConsent) return true;
  if (typeof window === 'undefined') return false;
  try {
    const raw =
      window.localStorage.getItem(CONSENT_STORAGE_KEY) ||
      LEGACY_CONSENT_KEYS.map((k) => window.localStorage.getItem(k)).find(Boolean) ||
      null;
    if (!raw) return false;
    if (raw === 'accepted' || raw === 'all') return true;
    if (raw.startsWith('{')) {
      const parsed = JSON.parse(raw) as { choice?: string };
      return parsed.choice === 'all' || parsed.choice === 'accepted';
    }
    return false;
  } catch {
    return false;
  }
}

export function trackCinaStarEvent(
  eventName: string,
  params?: Record<string, string | number | boolean | undefined>,
): void {
  if (typeof window === 'undefined' || typeof window.gtag !== 'function') return;
  if (!window.__cinastarGa4Id) return;
  if (!hasAnalyticsConsent(window.__cinastarGa4RequireConsent !== false)) return;

  // Strip any accidental PII keys defensively
  const sanitizedParams: Record<string, string | number | boolean> = {};
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined) continue;
      if (/email|password|token|secret|phone|ip|userId/i.test(k)) continue;
      sanitizedParams[k] = typeof v === 'string' ? v.slice(0, 120) : v;
    }
  }
  try {
    window.gtag('event', eventName, sanitizedParams);
  } catch {
    // ignore analytics dispatch errors
  }
}

export function trackCinaStarPageView(pagePath: string, pageTitle: string): void {
  if (typeof window === 'undefined' || typeof window.gtag !== 'function') return;
  if (!window.__cinastarGa4Id) return;
  if (!hasAnalyticsConsent(window.__cinastarGa4RequireConsent !== false)) return;
  try {
    window.gtag('event', 'page_view', {
      page_path: pagePath.slice(0, 200),
      page_title: pageTitle.slice(0, 140),
    });
  } catch {
    // ignore analytics dispatch errors
  }
}
