import React, { useEffect } from 'react';
import {
  AnalyticsIntegrationSettings,
  PlatformSeoSettings,
  PublicSiteConfig,
  WebsiteSettings,
} from '../types/platform';
import { hasAnalyticsConsent, trackCinaStarPageView } from '../utils/analytics';

interface SeoHeadProps {
  title: string;
  description: string;
  canonicalPath: string;
  ogImage?: string | null;
  seo: PlatformSeoSettings;
  website: WebsiteSettings;
  schemaType?: 'WebSite' | 'Movie' | 'TVSeries' | 'MobileApplication';
  schemaExtra?: Record<string, unknown>;
  noIndex?: boolean;
  keywords?: string;
  breadcrumbs?: Array<{ name: string; url: string }>;
  isAdminRoute?: boolean;
  customCss?: PublicSiteConfig['customCss'];
  analytics?: AnalyticsIntegrationSettings;
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string): void {
  if (!content) {
    const existing = document.head.querySelector(`meta[${attr}="${key}"]`);
    if (existing) existing.remove();
    return;
  }
  let el = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function sanitizeCssClient(raw: string): string {
  return String(raw || '')
    .replace(/<\/style>/gi, '')
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<\/?\w+[^>]*>/g, '')
    .replace(/expression\s*\([^)]*\)/gi, '')
    .replace(/javascript\s*:/gi, '')
    .replace(/@import[^;\n]*;?/gi, '')
    .replace(/behavior\s*:\s*url\([^)]*\)/gi, '')
    .slice(0, 60000);
}

function injectOrUpdateGa4(analytics: AnalyticsIntegrationSettings | undefined): void {
  if (typeof window === 'undefined') return;
  const measurementId = analytics?.ga4MeasurementId?.trim() || '';
  const validId = /^G-[A-Z0-9]{6,20}$/.test(measurementId);
  const requireConsent = analytics?.ga4RequireConsent !== false;
  const enabled = Boolean(analytics?.ga4Enabled && validId && hasAnalyticsConsent(requireConsent));

  if (!enabled) {
    window.__cinastarGa4Id = undefined;
    return;
  }

  window.__cinastarGa4Id = measurementId;
  window.__cinastarGa4RequireConsent = requireConsent;

  const scriptId = 'cinastar-ga4-gtag';
  if (!document.getElementById(scriptId)) {
    const s = document.createElement('script');
    s.id = scriptId;
    s.async = true;
    s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
    document.head.appendChild(s);

    window.dataLayer = window.dataLayer || [];
    window.gtag = function gtagFallback(...args: unknown[]) {
      window.dataLayer!.push(args);
    };
    window.gtag('js', new Date());
    window.gtag('config', measurementId, { send_page_view: false, anonymize_ip: true });
  }
}

export const SeoHead: React.FC<SeoHeadProps> = ({
  title,
  description,
  canonicalPath,
  ogImage,
  seo,
  website,
  schemaType = 'WebSite',
  schemaExtra,
  noIndex = false,
  keywords,
  breadcrumbs,
  isAdminRoute = false,
  customCss,
  analytics,
}) => {
  useEffect(() => {
    document.title = title;
    const base = (seo.canonicalBaseUrl || window.location.origin).replace(/\/+$/, '');
    const canonicalUrl = `${base}${canonicalPath.startsWith('/') ? canonicalPath : `/${canonicalPath}`}`;
    const desc = description || seo.metaDescription;
    const image = ogImage || seo.ogImageUrl || '';
    const finalKeywords = keywords || seo.keywords || '';

    upsertMeta('name', 'description', desc);
    upsertMeta('name', 'keywords', finalKeywords);
    upsertMeta('name', 'robots', !noIndex && seo.robotsAllowIndexing ? 'index, follow' : 'noindex, nofollow');
    upsertMeta('property', 'og:title', title);
    upsertMeta('property', 'og:description', desc);
    upsertMeta('property', 'og:url', canonicalUrl);
    upsertMeta('property', 'og:site_name', website.siteName);
    upsertMeta('name', 'twitter:title', title);
    upsertMeta('name', 'twitter:description', desc);
    if (image) {
      upsertMeta('property', 'og:image', image);
      upsertMeta('name', 'twitter:image', image);
    }

    // Search Engine Verification Meta Tags
    upsertMeta('name', 'google-site-verification', seo.googleVerificationMeta?.trim() || '');
    upsertMeta('name', 'msvalidate.01', seo.bingVerificationMeta?.trim() || '');

    let canonicalLink = document.head.querySelector('link[rel="canonical"]');
    if (!canonicalLink) {
      canonicalLink = document.createElement('link');
      canonicalLink.setAttribute('rel', 'canonical');
      document.head.appendChild(canonicalLink);
    }
    canonicalLink.setAttribute('href', canonicalUrl);

    if (website.faviconUrl) {
      let fav = document.head.querySelector('link[rel="icon"]');
      if (!fav) {
        fav = document.createElement('link');
        fav.setAttribute('rel', 'icon');
        document.head.appendChild(fav);
      }
      fav.setAttribute('href', website.faviconUrl);
    }

    // Dynamic theme colors from Admin Website Customization
    if (/^#[0-9a-fA-F]{6}$/.test(website.primaryColor)) {
      document.documentElement.style.setProperty('--color-dark-primary', website.primaryColor);
    }
    if (/^#[0-9a-fA-F]{6}$/.test(website.secondaryColor)) {
      document.documentElement.style.setProperty('--color-dark-primary-container', website.secondaryColor);
    }

    // Scoped Sanitized Custom CSS Injection
    const frontendStyleId = 'cinastar-custom-frontend-css';
    const adminStyleId = 'cinastar-custom-admin-css';
    let frontEl = document.getElementById(frontendStyleId) as HTMLStyleElement | null;
    let adminEl = document.getElementById(adminStyleId) as HTMLStyleElement | null;

    if (!isAdminRoute && customCss?.frontendEnabled && customCss.frontendCss?.trim()) {
      if (!frontEl) {
        frontEl = document.createElement('style');
        frontEl.id = frontendStyleId;
        document.head.appendChild(frontEl);
      }
      frontEl.textContent = sanitizeCssClient(customCss.frontendCss);
    } else if (frontEl) {
      frontEl.remove();
    }

    if (isAdminRoute && customCss?.adminEnabled && customCss.adminCss?.trim()) {
      if (!adminEl) {
        adminEl = document.createElement('style');
        adminEl.id = adminStyleId;
        document.head.appendChild(adminEl);
      }
      adminEl.textContent = sanitizeCssClient(customCss.adminCss);
    } else if (adminEl) {
      adminEl.remove();
    }

    // Structured Data (Schema.org JSON-LD: Primary + Organization + BreadcrumbList)
    let ldScript = document.getElementById('cinastar-json-ld') as HTMLScriptElement | null;
    if (noIndex) {
      if (ldScript) ldScript.remove();
    } else {
      if (!ldScript) {
        ldScript = document.createElement('script');
        ldScript.id = 'cinastar-json-ld';
        ldScript.type = 'application/ld+json';
        document.head.appendChild(ldScript);
      }
      const graph: Array<Record<string, unknown>> = [
        {
          '@type': schemaType,
          name: title,
          description: desc,
          url: canonicalUrl,
          ...(schemaExtra || {}),
        },
        {
          '@type': 'Organization',
          name: seo.organizationName || website.siteName || 'CinaStar',
          url: base,
          ...(seo.organizationLogoUrl || website.logoUrl
            ? { logo: seo.organizationLogoUrl || website.logoUrl }
            : {}),
        },
      ];
      if (breadcrumbs && breadcrumbs.length > 0) {
        graph.push({
          '@type': 'BreadcrumbList',
          itemListElement: breadcrumbs.map((crumb, idx) => ({
            '@type': 'ListItem',
            position: idx + 1,
            name: crumb.name,
            item: crumb.url.startsWith('http') ? crumb.url : `${base}${crumb.url}`,
          })),
        });
      }
      ldScript.textContent = JSON.stringify({
        '@context': 'https://schema.org',
        '@graph': graph,
      });
    }

    // Consent-aware GA4 script setup & page view
    injectOrUpdateGa4(analytics);
    if (!isAdminRoute) {
      trackCinaStarPageView(window.location.pathname + window.location.search, title);
    }
  }, [
    title,
    description,
    canonicalPath,
    ogImage,
    seo,
    website,
    schemaType,
    schemaExtra,
    noIndex,
    keywords,
    breadcrumbs,
    isAdminRoute,
    customCss,
    analytics,
  ]);

  useEffect(() => {
    const onConsent = () => {
      injectOrUpdateGa4(analytics);
    };
    window.addEventListener('cinastar:consent-changed', onConsent);
    return () => window.removeEventListener('cinastar:consent-changed', onConsent);
  }, [analytics]);

  return null;
};
