import {
  AnalyticsIntegrationSettings,
  AnnouncementBarItem,
  CustomCssSettings,
  DisclaimerSettings,
  OverlayAudienceTarget,
  OverlayDeviceTarget,
  OverlayPageTarget,
  SitePopupItem,
} from '../src/types/platform';
import type { DatabaseState } from './store';

function cleanPlain(value: unknown, maxLen: number): string {
  return String(value ?? '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function sanitizeActionUrl(value: unknown, allowRelative = true): string {
  const raw = cleanPlain(value, 500);
  if (!raw) return '';
  if (allowRelative && raw.startsWith('/') && !raw.startsWith('//')) {
    return raw;
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

export function sanitizeHexColor(value: unknown, fallback: string): string {
  const raw = cleanPlain(value, 16);
  if (/^#[0-9a-fA-F]{6}$/.test(raw) || /^#[0-9a-fA-F]{3}$/.test(raw)) {
    return raw;
  }
  return fallback;
}

/**
 * Strictly sanitize admin-authored CSS so it cannot break out of <style>,
 * execute JavaScript expressions, inject HTML, or load untrusted data/js URLs.
 */
export function sanitizeCustomCss(rawCss: unknown): string {
  let css = String(rawCss ?? '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .slice(0, 60000);

  // Strip any HTML / style breakout tags
  css = css.replace(/<\s*\/?\s*(style|script|iframe|object|embed|link|meta|svg)[^>]*>/gi, '');
  css = css.replace(/[<>]/g, '');

  // Strip legacy / non-standard dangerous CSS execution vectors
  css = css.replace(/expression\s*\(/gi, '/* blocked-expression */(');
  css = css.replace(/-moz-binding\s*:/gi, '/* blocked-binding */:');
  css = css.replace(/behavior\s*:/gi, '/* blocked-behavior */:');
  css = css.replace(/javascript\s*:/gi, '/* blocked-js */:');
  css = css.replace(/vbscript\s*:/gi, '/* blocked-vbs */:');
  css = css.replace(/data\s*:\s*text\/html/gi, '/* blocked-data-html */');

  // Block external @import URLs (prevent third-party CSS exfiltration)
  css = css.replace(/@import\b[^;]*;?/gi, '/* @import disabled for security */');

  return css.trim();
}

export function createDefaultDisclaimerSettings(now = new Date().toISOString()): DisclaimerSettings {
  return {
    enabled: false,
    title: 'Important Platform Notice',
    message:
      'CinaStar is a curated digital streaming showcase. By continuing to browse CinaStar, you agree to our Terms of Use, Privacy Policy, and Content Guidelines.',
    acceptButtonLabel: 'I Understand',
    version: 1,
    updatedByEmail: null,
    updatedAt: now,
  };
}

export function createDefaultCustomCssSettings(now = new Date().toISOString()): CustomCssSettings {
  return {
    frontendEnabled: false,
    frontendCss: '',
    adminEnabled: false,
    adminCss: '',
    updatedByEmail: null,
    updatedAt: now,
  };
}

export function createDefaultAnalyticsSettings(now = new Date().toISOString()): AnalyticsIntegrationSettings {
  const envId = cleanPlain(process.env.GA4_MEASUREMENT_ID || '', 32);
  const validEnv = /^G-[A-Z0-9]{4,16}$/i.test(envId) ? envId.toUpperCase() : '';
  return {
    ga4Enabled: Boolean(validEnv),
    ga4MeasurementId: validEnv,
    ga4RequireConsent: true,
    updatedByEmail: null,
    updatedAt: now,
  };
}

export function normalizePageTargets(input: unknown): OverlayPageTarget[] {
  const valid: OverlayPageTarget[] = ['all', 'home', 'movies', 'series', 'categories', 'app'];
  if (!Array.isArray(input) || input.length === 0) return ['all'];
  const filtered = input.filter((p): p is OverlayPageTarget => valid.includes(p as OverlayPageTarget));
  return filtered.length > 0 ? filtered : ['all'];
}

export function normalizeDeviceTarget(input: unknown): OverlayDeviceTarget {
  return input === 'desktop' || input === 'mobile' ? input : 'all';
}

export function normalizeAudienceTarget(input: unknown): OverlayAudienceTarget {
  return input === 'guest' || input === 'user' || input === 'premium' ? input : 'all';
}

export function isOverlayCurrentlyActive(
  item: { status: 'active' | 'paused'; startsAt: string | null; expiresAt: string | null },
  nowMs = Date.now(),
): boolean {
  if (item.status !== 'active') return false;
  if (item.startsAt) {
    const startMs = Date.parse(item.startsAt);
    if (Number.isFinite(startMs) && nowMs < startMs) return false;
  }
  if (item.expiresAt) {
    const endMs = Date.parse(item.expiresAt);
    if (Number.isFinite(endMs) && nowMs > endMs) return false;
  }
  return true;
}

export function buildPublicGrowthConfig(
  db: DatabaseState,
  userId?: number | null,
  includeAdminCss = false,
): {
  announcements: AnnouncementBarItem[];
  popups: SitePopupItem[];
  disclaimer: DisclaimerSettings & { acceptedForCurrentUser: boolean };
  customCss: {
    frontendEnabled: boolean;
    frontendCss: string;
    adminEnabled?: boolean;
    adminCss?: string;
  };
  analytics: AnalyticsIntegrationSettings;
} {
  const nowMs = Date.now();
  const activeAnnouncements = (db.announcementBars || []).filter((a) => isOverlayCurrentlyActive(a, nowMs));
  const activePopups = (db.sitePopups || []).filter((p) => isOverlayCurrentlyActive(p, nowMs));
  const disc = db.disclaimerSettings;
  const acceptedForCurrentUser = Boolean(
    userId &&
      (db.userDisclaimerAcceptances || []).some(
        (acc) => acc.userId === userId && acc.version === disc.version,
      ),
  );

  return {
    announcements: activeAnnouncements,
    popups: activePopups,
    disclaimer: {
      ...disc,
      acceptedForCurrentUser,
    },
    customCss: {
      frontendEnabled: Boolean(db.customCssSettings.frontendEnabled),
      frontendCss: db.customCssSettings.frontendEnabled ? db.customCssSettings.frontendCss : '',
      ...(includeAdminCss
        ? {
            adminEnabled: Boolean(db.customCssSettings.adminEnabled),
            adminCss: db.customCssSettings.adminEnabled ? db.customCssSettings.adminCss : '',
          }
        : {}),
    },
    analytics: {
      ...db.analyticsSettings,
    },
  };
}
