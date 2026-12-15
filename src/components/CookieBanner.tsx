import React, { useEffect, useState } from 'react';
import { LegalPageSlug } from './SiteFooter';

interface CookieBannerProps {
  onOpenCookiePolicy: (slug: LegalPageSlug) => void;
}

const CONSENT_KEY = 'cinastar_cookie_consent_v1';
const LEGACY_CONSENT_KEY = 'cinamax_cookie_consent_v1';

export const CookieBanner: React.FC<CookieBannerProps> = ({ onOpenCookiePolicy }) => {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      const saved =
        window.localStorage.getItem(CONSENT_KEY) ||
        window.localStorage.getItem(LEGACY_CONSENT_KEY);
      if (!saved) setVisible(true);
    } catch {
      setVisible(true);
    }
  }, []);

  const recordConsent = (choice: 'essential' | 'all') => {
    try {
      window.localStorage.setItem(CONSENT_KEY, JSON.stringify({ choice, at: new Date().toISOString() }));
    } catch {
      // Ignore storage failures
    }
    window.dispatchEvent(new CustomEvent('cinastar:consent-changed'));
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <div
      role="region"
      aria-label="Cookie notice"
      className="fixed bottom-gutter-md left-gutter-md right-gutter-md sm:left-auto sm:max-w-md z-40 bg-dark-surface-container border border-dark-outline-variant rounded-lg p-gutter-md shadow-xl flex flex-col gap-gutter-sm"
    >
      <div className="flex items-start gap-gutter-sm">
        <span className="material-symbols-outlined text-dark-primary text-title-lg shrink-0" aria-hidden="true">
          cookie
        </span>
        <div className="flex flex-col gap-1">
          <span className="font-title text-title-md text-dark-on-surface">Cookie &amp; Privacy Notice</span>
          <p className="font-body text-body-sm text-dark-on-surface-variant">
            Essential session cookies keep your account secure. Ad personalization cookies run only with your consent.{' '}
            <button
              type="button"
              onClick={() => onOpenCookiePolicy('cookies')}
              className="text-dark-primary hover:underline font-label"
            >
              Read Cookie Policy
            </button>
          </p>
        </div>
      </div>
      <div className="flex items-center gap-gutter-sm justify-end">
        <button
          type="button"
          onClick={() => recordConsent('essential')}
          className="px-gutter-md py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant text-dark-on-surface font-label text-label-md hover:border-dark-primary"
        >
          Essential Only
        </button>
        <button
          type="button"
          onClick={() => recordConsent('all')}
          className="px-gutter-md py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-md hover:bg-dark-primary-container hover:text-dark-on-primary-container"
        >
          Accept All
        </button>
      </div>
    </div>
  );
};
