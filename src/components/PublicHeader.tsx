import React, { useState } from 'react';
import { PublicNavTab } from '../types/catalog';
import { AuthUser, WebsiteSettings } from '../types/platform';
import { CinaStarEmblem } from './CinaStarLogo';
import { NotificationBell } from './NotificationBell';

interface PublicHeaderProps {
  activeTab: PublicNavTab | 'app';
  currentUser: AuthUser | null;
  website: WebsiteSettings;
  needsAdminSetup: boolean;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onNavigateTab: (tab: PublicNavTab) => void;
  onOpenAndroidApp?: () => void;
  onOpenAuth: (mode?: 'login' | 'register' | 'admin-claim') => void;
  onOpenUserPanel: () => void;
  onOpenUserNotifications?: () => void;
  onNavigateUrl?: (url: string) => void;
  onOpenAdmin: () => void;
  onOpenPlans: () => void;
  onLogout?: () => void;
}

export const PublicHeader: React.FC<PublicHeaderProps> = ({
  activeTab,
  currentUser,
  website,
  needsAdminSetup,
  searchQuery,
  onSearchChange,
  onNavigateTab,
  onOpenAndroidApp,
  onOpenAuth,
  onOpenUserPanel,
  onOpenUserNotifications,
  onNavigateUrl,
  onOpenAdmin,
  onOpenPlans,
  onLogout,
}) => {
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isStaff = Boolean(
    currentUser && ['super_admin', 'admin', 'moderator', 'support_agent'].includes(currentUser.role),
  );

  const navItems: { id: PublicNavTab; label: string }[] = [
    { id: 'home', label: 'Home' },
    { id: 'movies', label: 'Movies' },
    { id: 'series', label: 'Web Series' },
    { id: 'categories', label: 'Categories' },
  ];

  const handleNavClick = (tab: PublicNavTab) => {
    onNavigateTab(tab);
    setMobileMenuOpen(false);
  };

  return (
    <header className="sticky top-0 z-30 bg-dark-surface/95 border-b border-dark-outline-variant backdrop-blur-sm">
      {website.announcementEnabled && website.announcementText && (
        <div className="bg-dark-primary text-dark-on-primary px-gutter-md py-1.5 text-center font-label text-label-sm sm:text-label-md">
          {website.announcementText}
        </div>
      )}
      <div className="max-w-7xl mx-auto px-gutter-md sm:px-gutter-lg py-gutter-sm flex items-center justify-between gap-gutter-md">
        <div className="flex items-center gap-gutter-xl">
          <button
            type="button"
            onClick={() => handleNavClick('home')}
            className="flex items-center gap-gutter-sm text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary rounded shrink-0"
          >
            {website.logoUrl ? (
              <img
                src={website.logoUrl}
                alt={website.siteName}
                className="w-8 h-8 sm:w-9 sm:h-9 rounded object-cover border border-dark-outline-variant shrink-0"
              />
            ) : (
              <CinaStarEmblem size={34} />
            )}
            <span className="font-title text-title-lg text-dark-on-surface whitespace-nowrap shrink-0">
              {website.siteName}
            </span>
          </button>

          <nav aria-label="Primary catalog" className="hidden md:flex items-center gap-gutter-lg">
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => handleNavClick(item.id)}
                  className={`whitespace-nowrap shrink-0 transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary rounded px-1 py-0.5 ${
                    isActive
                      ? 'font-label text-label-lg text-dark-primary'
                      : 'font-body text-body-md text-dark-on-surface-variant hover:text-dark-on-surface'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={onOpenPlans}
              className="whitespace-nowrap shrink-0 font-label text-label-md text-accent-gold hover:underline"
            >
              Premium
            </button>
            {onOpenAndroidApp && (
              <button
                type="button"
                aria-current={activeTab === 'app' ? 'page' : undefined}
                onClick={onOpenAndroidApp}
                className={`whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-colors rounded px-1 py-0.5 ${
                  activeTab === 'app'
                    ? 'font-label text-label-lg text-dark-primary'
                    : 'font-body text-body-md text-dark-on-surface-variant hover:text-dark-on-surface'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  android
                </span>
                <span>Get App</span>
              </button>
            )}
          </nav>
        </div>

        <div className="flex items-center gap-gutter-sm sm:gap-gutter-md shrink-0">
          <div className="relative hidden lg:flex items-center w-52 xl:w-64">
            <span
              className="material-symbols-outlined absolute left-3 text-dark-on-surface-variant text-title-md pointer-events-none"
              aria-hidden="true"
            >
              search
            </span>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search movies, series..."
              aria-label="Search catalog"
              className="w-full rounded bg-dark-surface-container-lowest border border-dark-outline-variant pl-9 pr-3 py-1.5 text-body-sm text-dark-on-surface placeholder:text-dark-on-surface-variant/70 focus:border-dark-primary focus:ring-1 focus:ring-dark-primary focus:outline-none"
            />
          </div>

          <button
            type="button"
            aria-label="Search catalog"
            onClick={() => {
              setMobileSearchOpen((prev) => !prev);
              setMobileMenuOpen(false);
            }}
            className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded bg-dark-surface-container text-dark-on-surface border border-dark-outline-variant"
          >
            <span className="material-symbols-outlined text-title-md" aria-hidden="true">
              {mobileSearchOpen ? 'close' : 'search'}
            </span>
          </button>

          {needsAdminSetup && !currentUser && (
            <button
              type="button"
              onClick={() => onOpenAuth('admin-claim')}
              className="hidden sm:inline-flex items-center gap-1 px-gutter-md py-1.5 rounded bg-accent-gold/15 text-accent-gold border border-accent-gold/40 font-label text-label-md whitespace-nowrap shrink-0"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                verified_user
              </span>
              <span>Owner Setup</span>
            </button>
          )}

          {currentUser ? (
            <>
              <NotificationBell
                scope="user"
                onOpenUserNotifications={onOpenUserNotifications || onOpenUserPanel}
                onNavigateUrl={onNavigateUrl}
              />

              <button
                type="button"
                aria-label="Open User Panel"
                onClick={onOpenUserPanel}
                className="sm:hidden inline-flex items-center justify-center w-9 h-9 rounded bg-dark-primary text-dark-on-primary"
              >
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  person
                </span>
              </button>

              <button
                type="button"
                onClick={onOpenUserPanel}
                className="hidden sm:inline-flex items-center gap-1.5 px-gutter-md py-1.5 rounded bg-dark-primary text-dark-on-primary hover:bg-dark-primary-container hover:text-dark-on-primary-container transition-colors whitespace-nowrap shrink-0"
              >
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  account_balance_wallet
                </span>
                <span className="font-label text-label-md tabular-nums">
                  {currentUser.fullName.split(' ')[0]} · ${currentUser.wallet.availableBalance.toFixed(2)}
                </span>
              </button>

              {isStaff && (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="hidden sm:inline-flex items-center gap-1.5 px-gutter-md py-1.5 rounded bg-dark-surface-container-high text-dark-on-surface border border-dark-outline-variant hover:border-dark-primary transition-colors whitespace-nowrap shrink-0"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    admin_panel_settings
                  </span>
                  <span className="font-label text-label-md">Admin</span>
                </button>
              )}

              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  aria-label="Sign out"
                  title="Sign out"
                  className="hidden sm:inline-flex items-center gap-1 px-3 py-1.5 rounded bg-dark-surface-container text-dark-on-surface-variant border border-dark-outline-variant hover:border-dark-error hover:text-dark-error transition-colors whitespace-nowrap shrink-0"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    logout
                  </span>
                  <span className="font-label text-label-sm">Sign Out</span>
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="hidden sm:inline-flex items-center gap-1.5 px-gutter-md py-1.5 rounded bg-dark-primary text-dark-on-primary hover:bg-dark-primary-container hover:text-dark-on-primary-container transition-colors whitespace-nowrap shrink-0"
              >
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  login
                </span>
                <span className="font-label text-label-md">Sign In</span>
              </button>
              <button
                type="button"
                aria-label="Sign In"
                onClick={() => onOpenAuth('login')}
                className="sm:hidden inline-flex items-center justify-center w-9 h-9 rounded bg-dark-primary text-dark-on-primary"
              >
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  login
                </span>
              </button>
            </>
          )}

          <button
            type="button"
            aria-label="Open navigation"
            aria-expanded={mobileMenuOpen}
            onClick={() => {
              setMobileMenuOpen((prev) => !prev);
              setMobileSearchOpen(false);
            }}
            className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded bg-dark-surface-container text-dark-on-surface border border-dark-outline-variant"
          >
            <span className="material-symbols-outlined text-title-md" aria-hidden="true">
              {mobileMenuOpen ? 'close' : 'menu'}
            </span>
          </button>
        </div>
      </div>

      {mobileSearchOpen && (
        <div className="lg:hidden px-gutter-md pb-gutter-sm border-t border-dark-outline-variant pt-gutter-sm bg-dark-surface">
          <div className="relative flex items-center">
            <span
              className="material-symbols-outlined absolute left-3 text-dark-on-surface-variant text-title-md pointer-events-none"
              aria-hidden="true"
            >
              search
            </span>
            <input
              type="search"
              autoFocus
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search movies, series..."
              aria-label="Search catalog mobile"
              className="w-full rounded bg-dark-surface-container-lowest border border-dark-outline-variant pl-9 pr-3 py-2 text-body-sm text-dark-on-surface"
            />
          </div>
        </div>
      )}

      {mobileMenuOpen && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden px-gutter-md py-gutter-sm border-t border-dark-outline-variant bg-dark-surface-container-low flex flex-col gap-1"
        >
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`min-h-[44px] text-left px-gutter-sm py-2.5 rounded transition-colors ${
                  isActive
                    ? 'bg-dark-primary-container text-dark-on-primary-container font-label text-label-lg'
                    : 'text-dark-on-surface-variant hover:bg-dark-surface-container hover:text-dark-on-surface font-body text-body-md'
                }`}
              >
                {item.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onOpenPlans();
            }}
            className="min-h-[44px] text-left px-gutter-sm py-2.5 rounded text-accent-gold font-label text-label-md"
          >
            Premium Subscription Plans
          </button>
          {onOpenAndroidApp && (
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenAndroidApp();
              }}
              className="min-h-[44px] flex items-center gap-2 text-left px-gutter-sm py-2.5 rounded text-dark-on-surface hover:bg-dark-surface-container font-label text-label-md"
            >
              <span className="material-symbols-outlined text-title-md text-dark-primary" aria-hidden="true">
                android
              </span>
              <span>Android App &amp; QR Download</span>
            </button>
          )}
          {currentUser ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenUserPanel();
                }}
                className="mt-1 min-h-[44px] flex items-center justify-between px-gutter-sm py-2.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-md"
              >
                <span>User Panel · {currentUser.fullName}</span>
                <span className="tabular-nums">${currentUser.wallet.availableBalance.toFixed(2)}</span>
              </button>
              {isStaff && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenAdmin();
                  }}
                  className="min-h-[44px] flex items-center gap-2 px-gutter-sm py-2.5 rounded bg-dark-surface-container-high text-dark-on-surface border border-dark-outline-variant font-label text-label-md"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    admin_panel_settings
                  </span>
                  <span>Admin Dashboard</span>
                </button>
              )}
              {onLogout && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onLogout();
                  }}
                  className="min-h-[44px] flex items-center gap-2 px-gutter-sm py-2.5 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-md"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    logout
                  </span>
                  <span>Sign Out</span>
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenAuth(needsAdminSetup ? 'admin-claim' : 'login');
              }}
              className="mt-1 min-h-[44px] px-gutter-sm py-2.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-md"
            >
              {needsAdminSetup ? 'Sign In / Owner Admin Setup' : 'Sign In or Create Account'}
            </button>
          )}
        </nav>
      )}
    </header>
  );
};
