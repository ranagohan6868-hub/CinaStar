import React from 'react';
import { PublicNavTab } from '../types/catalog';
import { WebsiteSettings } from '../types/platform';
import { CinaStarEmblem } from './CinaStarLogo';

export type LegalPageSlug = 'about' | 'contact' | 'privacy' | 'terms' | 'cookies' | 'dmca';

interface SiteFooterProps {
  website: WebsiteSettings;
  onNavigateTab: (tab: PublicNavTab) => void;
  onOpenLegalPage: (page: LegalPageSlug) => void;
  onOpenSubscriptionModal: () => void;
  onOpenAndroidApp?: () => void;
}

export const SiteFooter: React.FC<SiteFooterProps> = ({
  website,
  onNavigateTab,
  onOpenLegalPage,
  onOpenSubscriptionModal,
  onOpenAndroidApp,
}) => {
  return (
    <footer className="mt-auto border-t border-dark-outline-variant bg-dark-surface-container-low">
      <div className="max-w-7xl mx-auto px-gutter-md sm:px-gutter-lg py-gutter-xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-lg">
        <div className="flex flex-col gap-gutter-sm">
          <div className="flex items-center gap-gutter-sm">
            {website.logoUrl ? (
              <img
                src={website.logoUrl}
                alt={website.siteName}
                className="w-8 h-8 rounded object-cover border border-dark-outline-variant"
              />
            ) : (
              <CinaStarEmblem size={32} />
            )}
            <span className="font-title text-title-lg text-dark-on-surface">{website.siteName}</span>
          </div>
          <p className="font-body text-body-sm text-dark-on-surface-variant text-pretty">
            {website.tagline}
          </p>
          <span className="font-body text-body-sm text-dark-on-surface-variant">
            {website.contactEmail}
          </span>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="font-label text-label-md text-dark-on-surface mb-1">Catalog</span>
          <button
            type="button"
            onClick={() => onNavigateTab('home')}
            className="text-left font-body text-body-sm text-dark-on-surface-variant hover:text-dark-primary"
          >
            Home Showcase
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('movies')}
            className="text-left font-body text-body-sm text-dark-on-surface-variant hover:text-dark-primary"
          >
            Movies Directory
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('series')}
            className="text-left font-body text-body-sm text-dark-on-surface-variant hover:text-dark-primary"
          >
            Web Series &amp; Episodes
          </button>
          <button
            type="button"
            onClick={onOpenSubscriptionModal}
            className="text-left font-body text-body-sm text-dark-primary hover:underline"
          >
            Premium Plans
          </button>
          {onOpenAndroidApp && (
            <button
              type="button"
              onClick={onOpenAndroidApp}
              className="text-left font-body text-body-sm text-dark-on-surface-variant hover:text-dark-primary inline-flex items-center gap-1"
            >
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                qr_code_2
              </span>
              <span>Android App &amp; QR</span>
            </button>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="font-label text-label-md text-dark-on-surface mb-1">Company &amp; Support</span>
          <button
            type="button"
            onClick={() => onOpenLegalPage('about')}
            className="text-left font-body text-body-sm text-dark-on-surface-variant hover:text-dark-primary"
          >
            About Us
          </button>
          <button
            type="button"
            onClick={() => onOpenLegalPage('contact')}
            className="text-left font-body text-body-sm text-dark-on-surface-variant hover:text-dark-primary"
          >
            Contact Support
          </button>
          <button
            type="button"
            onClick={() => onOpenLegalPage('dmca')}
            className="text-left font-body text-body-sm text-dark-on-surface-variant hover:text-dark-primary"
          >
            DMCA &amp; Copyright
          </button>
          <a
            href="/sitemap.xml"
            target="_blank"
            rel="noreferrer"
            className="font-body text-body-sm text-dark-on-surface-variant hover:text-dark-primary"
          >
            XML Sitemap
          </a>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="font-label text-label-md text-dark-on-surface mb-1">Legal &amp; Compliance</span>
          <button
            type="button"
            onClick={() => onOpenLegalPage('privacy')}
            className="text-left font-body text-body-sm text-dark-on-surface-variant hover:text-dark-primary"
          >
            Privacy Policy
          </button>
          <button
            type="button"
            onClick={() => onOpenLegalPage('terms')}
            className="text-left font-body text-body-sm text-dark-on-surface-variant hover:text-dark-primary"
          >
            Terms &amp; Conditions
          </button>
          <button
            type="button"
            onClick={() => onOpenLegalPage('cookies')}
            className="text-left font-body text-body-sm text-dark-on-surface-variant hover:text-dark-primary"
          >
            Cookie Policy
          </button>
          <div className="flex items-center gap-gutter-sm pt-2">
            {website.socialLinks?.youtube && (
              <a
                href={website.socialLinks.youtube}
                target="_blank"
                rel="noreferrer"
                className="font-label text-label-sm text-dark-on-surface-variant hover:text-dark-primary"
              >
                YouTube
              </a>
            )}
            {website.socialLinks?.instagram && (
              <a
                href={website.socialLinks.instagram}
                target="_blank"
                rel="noreferrer"
                className="font-label text-label-sm text-dark-on-surface-variant hover:text-dark-primary"
              >
                Instagram
              </a>
            )}
            {website.socialLinks?.x && (
              <a
                href={website.socialLinks.x}
                target="_blank"
                rel="noreferrer"
                className="font-label text-label-sm text-dark-on-surface-variant hover:text-dark-primary"
              >
                X
              </a>
            )}
          </div>
        </div>
      </div>
      <div className="border-t border-dark-outline-variant py-gutter-sm px-gutter-md sm:px-gutter-lg max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-gutter-sm text-body-sm text-dark-on-surface-variant">
        <span>{website.footerText}</span>
        <span>{website.contactAddress}</span>
      </div>
    </footer>
  );
};
