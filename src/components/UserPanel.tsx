import React, { useEffect, useRef, useState } from 'react';
import { api, formatCurrencyAmount, UserDashboardPayload } from '../api/client';
import { UserSection } from '../types/catalog';
import {
  AuthUser,
  CatalogMovie,
  CatalogSeries,
  CurrencyContextPayload,
  DepositReceipt,
  DownloadHistoryEntry,
  PaymentMethodType,
  PlanPriceQuote,
  PromotionalOffer,
  SubscriptionPlan,
  SupportedCurrencyCode,
  UserMfaSetupPayload,
  WithdrawalRequestRecord,
} from '../types/platform';
import { MediaImage } from './MediaImage';
import { NotificationBell } from './NotificationBell';
import { OfferCountdown } from './OfferCountdown';
import { PasswordInput } from './PasswordInput';
import { PlayerSession } from './VideoPlayerModal';

function makeIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `dep-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

interface UserPanelProps {
  section: UserSection;
  currentUser: AuthUser;
  movies: CatalogMovie[];
  series: CatalogSeries[];
  plans: SubscriptionPlan[];
  currencyContext?: CurrencyContextPayload | null;
  onCurrencyContextRefresh?: () => Promise<void>;
  onChangeSection: (section: UserSection) => void;
  onUserUpdated: (user: AuthUser) => void;
  onSyncWatchlists: (watchlistMovieIds: string[], followedSeriesIds: string[]) => void;
  onSelectMovie: (movieId: string) => void;
  onSelectSeries: (seriesId: string) => void;
  onPlaySession: (
    session: PlayerSession,
    target?: { type: 'movie' | 'series'; id: string; episodeCode?: string },
  ) => void;
  onBackToStorefront: () => void;
  onOpenAdmin: () => void;
  onLogout: () => void;
}

export const UserPanel: React.FC<UserPanelProps> = ({
  section,
  currentUser,
  movies,
  series,
  plans,
  currencyContext = null,
  onCurrencyContextRefresh,
  onChangeSection,
  onUserUpdated,
  onSyncWatchlists,
  onSelectMovie,
  onSelectSeries,
  onPlaySession,
  onBackToStorefront,
  onOpenAdmin,
  onLogout,
}) => {
  const [dashboard, setDashboard] = useState<UserDashboardPayload | null>(null);
  const [localCurrencyContext, setLocalCurrencyContext] = useState<CurrencyContextPayload | null>(null);
  const [downloads, setDownloads] = useState<DownloadHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Wallet Top-Up & Receipt state
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethodType>('bank');
  const [depositAmount, setDepositAmount] = useState('25');
  const [txRef, setTxRef] = useState('');
  const [proofUrl, setProofUrl] = useState<string | null>(null);
  const [submittingDeposit, setSubmittingDeposit] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => makeIdempotencyKey());
  const [binanceCheckout, setBinanceCheckout] = useState<{ checkoutUrl: string; qrcodeLink?: string } | null>(null);
  const [activeReceipt, setActiveReceipt] = useState<DepositReceipt | null>(null);

  // Member Withdrawals state
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequestRecord[]>([]);
  const [wdAmount, setWdAmount] = useState('10');
  const [wdMethod, setWdMethod] = useState<'bank' | 'iban' | 'binance_pay'>('bank');
  const [wdAccount, setWdAccount] = useState('');
  const [wdNote, setWdNote] = useState('');
  const [submittingWd, setSubmittingWd] = useState(false);

  // Promotions, Coupons & Gateway Checkout state
  const [selectedOfferId, setSelectedOfferId] = useState<string | null>(null);
  const [subCouponInput, setSubCouponInput] = useState('');
  const [appliedSubCoupon, setAppliedSubCoupon] = useState('');
  const [subQuotes, setSubQuotes] = useState<Record<number, PlanPriceQuote>>({});
  const [subQuoteErr, setSubQuoteErr] = useState<string | null>(null);
  const [subPayMode, setSubPayMode] = useState<'wallet' | 'gateway'>('wallet');
  const [subGatewayMethod, setSubGatewayMethod] = useState<PaymentMethodType>('binance_pay');
  const [subGatewayPlan, setSubGatewayPlan] = useState<SubscriptionPlan | null>(null);
  const [subGatewayRef, setSubGatewayRef] = useState('');
  const [subGatewayBusy, setSubGatewayBusy] = useState(false);
  const [subGatewayLink, setSubGatewayLink] = useState<string | null>(null);

  // Support / Title Request state
  const [reqSubject, setReqSubject] = useState('');
  const [reqType, setReqType] = useState<'title_request' | 'support'>('title_request');
  const [reqNotes, setReqNotes] = useState('');

  // Preferences, Password & TOTP MFA state
  const [prefName, setPrefName] = useState(currentUser.fullName);
  const [prefQuality, setPrefQuality] = useState(currentUser.preferredQuality);
  const [prefAudio, setPrefAudio] = useState(currentUser.preferredAudio);
  const [prefSubs, setPrefSubs] = useState(currentUser.subtitlesDefault);
  const [prefAutoplay, setPrefAutoplay] = useState(currentUser.autoplayNext);
  const [curPassword, setCurPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [mfaSetup, setMfaSetup] = useState<UserMfaSetupPayload | null>(null);
  const [mfaVerifyCode, setMfaVerifyCode] = useState('');
  const [mfaBackupCodes, setMfaBackupCodes] = useState<string[] | null>(null);
  const [disableMfaPassword, setDisableMfaPassword] = useState('');
  const [disableMfaCode, setDisableMfaCode] = useState('');
  const [mfaBusy, setMfaBusy] = useState(false);

  const [toast, setToast] = useState<{ text: string; isError?: boolean } | null>(null);
  const toastTimer = useRef<number | null>(null);
  const proofInputRef = useRef<HTMLInputElement>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const isStaff = ['super_admin', 'admin', 'moderator', 'support_agent'].includes(currentUser.role);
  const effectiveCurrencyContext = currencyContext ?? localCurrencyContext;
  const selectedCurrency: SupportedCurrencyCode =
    currentUser.preferredCurrency || effectiveCurrencyContext?.suggestedCurrency || 'USD';
  const enabledCurrencies = (effectiveCurrencyContext?.currencies || []).filter((c) => c.enabled);

  const showToast = (text: string, isError = false) => {
    setToast({ text, isError });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3500);
  };

  const loadDashboard = async () => {
    try {
      const [data, dlRes, wdRes, currRes] = await Promise.all([
        api.getUserDashboard(),
        api.getUserDownloads().catch(() => ({ downloads: [] })),
        api.getMyWithdrawals().catch(() => ({ withdrawals: [] })),
        currencyContext ? Promise.resolve(null) : api.getCurrencyContext().catch(() => null),
      ]);
      setDashboard(data);
      setDownloads(dlRes.downloads || []);
      setWithdrawals(wdRes.withdrawals || []);
      if (currRes?.currencyContext) setLocalCurrencyContext(currRes.currencyContext);
      onUserUpdated(data.user);
      onSyncWatchlists(data.watchlistMovieIds, data.followedSeriesIds);
      setPrefName(data.user.fullName);
      setPrefQuality(data.user.preferredQuality);
      setPrefAudio(data.user.preferredAudio);
      setPrefSubs(data.user.subtitlesDefault);
      setPrefAutoplay(data.user.autoplayNext);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load account dashboard.', true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onNotifSync = () => {
      void loadDashboard();
    };
    window.addEventListener('cinastar:notifications-sync', onNotifSync);
    return () => window.removeEventListener('cinastar:notifications-sync', onNotifSync);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileMenuOpen]);

  const handleWithdrawalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(wdAmount);
    if (!Number.isFinite(amt) || amt < 1) {
      showToast('Minimum withdrawal request is $1.00 USD.', true);
      return;
    }
    if (!wdAccount.trim() || wdAccount.trim().length < 4) {
      showToast('Enter a valid payout bank account, IBAN, or Binance Pay ID.', true);
      return;
    }
    setSubmittingWd(true);
    try {
      const res = await api.submitWithdrawal({
        amountUsd: amt,
        currency: selectedCurrency,
        payoutMethod: wdMethod,
        payoutAccount: wdAccount.trim(),
        note: wdNote.trim() || undefined,
      });
      onUserUpdated(res.user);
      setWdAccount('');
      setWdNote('');
      await loadDashboard();
      window.dispatchEvent(new CustomEvent('cinastar:notifications-sync'));
      showToast(`Withdrawal ${res.withdrawal.referenceCode} submitted for review.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Withdrawal request failed.', true);
    } finally {
      setSubmittingWd(false);
    }
  };

  const handleCurrencyChange = async (nextCurrency: SupportedCurrencyCode) => {
    try {
      const res = await api.saveUserPreferences({
        preferredCurrency: nextCurrency,
        countryCode: effectiveCurrencyContext?.detectedCountry || undefined,
      });
      onUserUpdated(res.user);
      if (onCurrencyContextRefresh) await onCurrencyContextRefresh();
      showToast(`Display currency switched to ${nextCurrency}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update currency.', true);
    }
  };

  const navItems: { id: UserSection; icon: string; label: string }[] = [
    { id: 'overview', icon: 'dashboard', label: 'Overview' },
    { id: 'wallet', icon: 'account_balance_wallet', label: 'Wallet & Top-Up' },
    { id: 'subscriptions', icon: 'workspace_premium', label: 'Premium Plans' },
    { id: 'watchlist', icon: 'bookmark', label: 'My Watchlist' },
    { id: 'history', icon: 'history', label: 'Watch History' },
    { id: 'notifications', icon: 'notifications', label: 'Notifications' },
    { id: 'requests', icon: 'support_agent', label: 'Tickets & Requests' },
    { id: 'preferences', icon: 'tune', label: 'Preferences' },
    { id: 'access', icon: 'shield_lock', label: 'Security & Limits' },
  ];

  const mobileBottomTabs: { id: UserSection; icon: string; label: string }[] = [
    { id: 'overview', icon: 'dashboard', label: 'Overview' },
    { id: 'wallet', icon: 'account_balance_wallet', label: 'Wallet' },
    { id: 'subscriptions', icon: 'workspace_premium', label: 'Premium' },
    { id: 'watchlist', icon: 'bookmark', label: 'Watchlist' },
  ];

  const unreadCount = dashboard?.notifications.filter((n) => !n.isRead).length || 0;
  const savedMovies = movies.filter((m) => dashboard?.watchlistMovieIds.includes(m.id));
  const followedSeries = series.filter((s) => dashboard?.followedSeriesIds.includes(s.id));
  const activePaymentMethod = dashboard?.paymentMethods.find((m) => m.methodType === selectedMethod);

  const handleUploadProof = async (file: File | undefined) => {
    if (!file) return;
    try {
      const asset = await api.uploadImage(file, 'proof');
      setProofUrl(asset.url);
      showToast('Payment receipt uploaded.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to upload receipt.', true);
    }
  };

  const handleUploadAvatar = async (file: File | undefined) => {
    if (!file) return;
    try {
      await api.uploadImage(file, 'avatar');
      await loadDashboard();
      showToast('Profile avatar updated.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Avatar upload failed.', true);
    }
  };

  const handleDepositSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(depositAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      showToast('Enter a valid deposit amount.', true);
      return;
    }

    setSubmittingDeposit(true);
    setBinanceCheckout(null);
    try {
      if (selectedMethod === 'binance_pay') {
        const res = await api.createBinanceOrder(amt, selectedCurrency, idempotencyKey);
        if (res.checkoutUrl) {
          setBinanceCheckout({ checkoutUrl: res.checkoutUrl, qrcodeLink: res.qrcodeLink });
          showToast('Binance Pay checkout link generated below.');
        }
      } else {
        const res = await api.submitDeposit({
          methodType: selectedMethod,
          amount: amt,
          currency: selectedCurrency,
          txReference: txRef.trim(),
          proofUrl,
          idempotencyKey,
        });
        setTxRef('');
        setProofUrl(null);
        setIdempotencyKey(makeIdempotencyKey());
        if (res.receipt) setActiveReceipt(res.receipt);
        showToast(
          res.idempotentReplay
            ? 'Deposit request already recorded (duplicate prevented).'
            : 'Deposit request submitted for administrator verification.',
        );
      }
      await loadDashboard();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Deposit submission failed.', true);
    } finally {
      setSubmittingDeposit(false);
    }
  };

  const refreshSubscriptionQuotes = async (nextCoupon: string, nextOfferId: string | null) => {
    const activePlans = plans.filter((p) => p.isActive && p.isVisible !== false);
    if (!activePlans.length) return;
    setSubQuoteErr(null);
    try {
      const pairs = await Promise.all(
        activePlans.map(async (p) => {
          const res = await api.quoteSubscription({
            planId: p.id,
            offerId: nextOfferId,
            couponCode: nextCoupon || null,
          });
          return [p.id, res.quote] as const;
        }),
      );
      const map: Record<number, PlanPriceQuote> = {};
      let firstErr: string | null = null;
      for (const [id, q] of pairs) {
        map[id] = q;
        if (!firstErr && q.couponError) firstErr = q.couponError;
      }
      setSubQuotes(map);
      if (nextCoupon && firstErr) setSubQuoteErr(firstErr);
    } catch {
      // keep baseline plan prices
    }
  };

  useEffect(() => {
    if (section === 'subscriptions' && plans.length > 0) {
      void refreshSubscriptionQuotes(appliedSubCoupon, selectedOfferId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, plans.length, selectedOfferId, appliedSubCoupon]);

  const handleSubscribe = async (planId: number) => {
    try {
      const quote = subQuotes[planId];
      const offerToUse = quote?.appliedOffer?.id || selectedOfferId || null;
      await api.purchaseSubscription(planId, offerToUse, appliedSubCoupon || null);
      await loadDashboard();
      await refreshSubscriptionQuotes(appliedSubCoupon, selectedOfferId);
      showToast('Premium subscription activated via wallet balance.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to purchase plan.', true);
    }
  };

  const handleSubscriptionGatewaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subGatewayPlan) return;
    setSubGatewayBusy(true);
    setSubGatewayLink(null);
    try {
      const quote = subQuotes[subGatewayPlan.id];
      const offerToUse = quote?.appliedOffer?.id || selectedOfferId || null;
      const res = await api.checkoutSubscriptionGateway({
        planId: subGatewayPlan.id,
        methodType: subGatewayMethod,
        offerId: offerToUse,
        couponCode: appliedSubCoupon || null,
        txReference: subGatewayMethod === 'binance_pay' ? undefined : subGatewayRef.trim(),
        idempotencyKey: makeIdempotencyKey(),
      });
      setSubGatewayRef('');
      if (res.checkoutUrl) setSubGatewayLink(res.checkoutUrl);
      await loadDashboard();
      showToast(
        subGatewayMethod === 'binance_pay'
          ? `Order ${res.transaction.referenceCode} created. Complete Binance Pay to activate.`
          : `Payment ${res.transaction.referenceCode} submitted (Pending Verification).`,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gateway checkout failed.', true);
    } finally {
      setSubGatewayBusy(false);
    }
  };

  const handleToggleWatchlistMovie = async (movieId: string) => {
    try {
      const res = await api.toggleWatchlist('movie', movieId);
      onSyncWatchlists(res.watchlistMovieIds, res.followedSeriesIds);
      await loadDashboard();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Update failed.', true);
    }
  };

  const handleToggleFollowSeries = async (seriesId: string) => {
    try {
      const res = await api.toggleWatchlist('series', seriesId);
      onSyncWatchlists(res.watchlistMovieIds, res.followedSeriesIds);
      await loadDashboard();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Update failed.', true);
    }
  };

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.saveUserPreferences({
        fullName: prefName,
        preferredQuality: prefQuality,
        preferredAudio: prefAudio,
        subtitlesDefault: prefSubs,
        autoplayNext: prefAutoplay,
      });
      onUserUpdated(res.user);
      showToast('Profile and playback preferences saved.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Save failed.', true);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.changePassword({ currentPassword: curPassword, newPassword });
      onUserUpdated(res.user);
      setCurPassword('');
      setNewPassword('');
      showToast('Password updated securely.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Password update failed.', true);
    }
  };

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.submitSupportTicket({
        subject: reqSubject,
        message: reqNotes,
        ticketType: reqType,
      });
      setReqSubject('');
      setReqNotes('');
      await loadDashboard();
      showToast('Submitted to CinaStar support desk.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Submission failed.', true);
    }
  };

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex flex-col lg:flex-row bg-dark-surface text-dark-on-surface">
      {/* Mobile App Bar */}
      <header className="lg:hidden sticky top-0 z-30 h-12 bg-dark-surface/95 border-b border-dark-outline-variant px-gutter-sm flex items-center justify-between gap-gutter-sm backdrop-blur-md">
        <div className="flex items-center gap-1 min-w-0">
          <button
            type="button"
            aria-label="Back to storefront"
            onClick={onBackToStorefront}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded text-dark-on-surface hover:text-dark-primary"
          >
            <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
              arrow_back
            </span>
          </button>
          <div className="flex flex-col min-w-0">
            <span className="font-title text-title-md text-dark-on-surface leading-tight truncate">
              {currentUser.fullName}
            </span>
            <span className="font-label text-label-sm text-dark-primary leading-tight truncate tabular-nums">
              {currentUser.roleLabel} · {formatCurrencyAmount(currentUser.wallet.availableBalance, selectedCurrency, effectiveCurrencyContext)}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <NotificationBell
            scope="user"
            onOpenUserNotifications={() => onChangeSection('notifications')}
          />
          <button
            type="button"
            aria-label="Toggle user menu"
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((p) => !p)}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded text-dark-on-surface"
          >
            <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
              {mobileMenuOpen ? 'close' : 'menu'}
            </span>
          </button>
        </div>
      </header>

      {/* Mobile Slide-Over Drawer with Backdrop & Scroll Lock */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-40 flex">
          <div
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 bg-black/75 backdrop-blur-xs"
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] h-full overflow-y-auto bg-dark-surface-container-low border-r border-dark-outline-variant p-gutter-md flex flex-col justify-between gap-gutter-md">
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-dark-outline-variant">
                <div className="flex flex-col min-w-0">
                  <span className="font-title text-title-md text-dark-on-surface truncate">
                    {currentUser.fullName}
                  </span>
                  <span className="font-label text-label-sm text-dark-primary truncate">
                    {currentUser.roleLabel}
                  </span>
                </div>
                <button
                  type="button"
                  aria-label="Close user drawer"
                  onClick={() => setMobileMenuOpen(false)}
                  className="w-9 h-9 rounded bg-dark-surface-container border border-dark-outline-variant flex items-center justify-center"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    close
                  </span>
                </button>
              </div>
              <nav aria-label="Mobile user sections" className="flex flex-col gap-1">
                {navItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onChangeSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`min-h-[44px] w-full text-left flex items-center justify-between px-gutter-sm rounded ${
                      section === item.id
                        ? 'bg-dark-primary-container text-dark-on-primary-container font-label'
                        : 'text-dark-on-surface-variant hover:bg-dark-surface-container'
                    }`}
                  >
                    <span className="flex items-center gap-gutter-sm">
                      <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                        {item.icon}
                      </span>
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'notifications' && unreadCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm tabular-nums">
                        {unreadCount}
                      </span>
                    )}
                  </button>
                ))}
              </nav>
            </div>
            <div className="pt-3 border-t border-dark-outline-variant flex flex-col gap-2">
              {isStaff && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenAdmin();
                  }}
                  className="w-full min-h-[44px] rounded bg-dark-surface-container-high border border-dark-outline-variant text-dark-primary font-label text-label-md"
                >
                  Admin Panel
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onBackToStorefront();
                }}
                className="w-full min-h-[44px] rounded bg-dark-surface-container border border-dark-outline-variant text-dark-on-surface font-label text-label-md"
              >
                Back to Storefront
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onLogout();
                }}
                className="w-full min-h-[44px] rounded bg-dark-error-container text-dark-on-error-container font-label text-label-md"
              >
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Independently Scrollable Desktop Left Sidebar */}
      <aside
        aria-label="Desktop member navigation"
        className="hidden lg:flex w-64 shrink-0 bg-dark-surface-container-low border-r border-dark-outline-variant lg:h-full flex-col overflow-hidden"
      >
        <div className="p-gutter-md pb-gutter-sm flex flex-col gap-gutter-md shrink-0">
          <button
            type="button"
            onClick={onBackToStorefront}
            className="flex items-center gap-gutter-sm text-left px-gutter-sm pt-1"
          >
            <div className="w-9 h-9 rounded bg-dark-primary-container text-dark-on-primary-container flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                movie_filter
              </span>
            </div>
            <div className="flex flex-col">
              <span className="font-title text-title-lg text-dark-on-surface">CinaStar</span>
              <span className="font-label text-label-sm text-dark-primary">Member Console</span>
            </div>
          </button>

          <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-sm flex flex-col gap-1">
            <div className="flex items-center gap-2">
              {currentUser.avatarUrl ? (
                <img
                  src={currentUser.avatarUrl}
                  alt={currentUser.fullName}
                  className="w-9 h-9 rounded-full object-cover border border-dark-outline-variant shrink-0"
                />
              ) : (
                <div className="w-9 h-9 rounded-full bg-dark-primary-container text-dark-on-primary-container flex items-center justify-center font-label text-label-md shrink-0">
                  {currentUser.fullName.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="font-title text-title-sm text-dark-on-surface truncate">
                  {currentUser.fullName}
                </div>
                <div className="font-body text-body-sm text-dark-on-surface-variant truncate">
                  {currentUser.email}
                </div>
              </div>
            </div>
            <div className="pt-1 flex items-center justify-between text-label-sm font-label">
              <span className="text-dark-primary">{currentUser.roleLabel}</span>
              <span className="text-dark-on-surface tabular-nums">
                {formatCurrencyAmount(currentUser.wallet.availableBalance, selectedCurrency, effectiveCurrencyContext)}
              </span>
            </div>
            {enabledCurrencies.length > 0 && (
              <label className="pt-1.5 mt-1 border-t border-dark-outline-variant/60 flex items-center justify-between gap-2">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Currency</span>
                <select
                  aria-label="Preferred display currency"
                  value={selectedCurrency}
                  onChange={(e) => handleCurrencyChange(e.target.value as SupportedCurrencyCode)}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2 py-0.5 font-label text-label-sm text-dark-on-surface"
                >
                  {enabledCurrencies.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} ({c.symbol.trim()})
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>

        <nav
          aria-label="User sections"
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar px-gutter-md py-gutter-xs flex flex-col gap-1"
        >
          {navItems.map((item) => {
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeSection(item.id)}
                className={`flex items-center justify-between px-gutter-sm py-2 rounded transition-colors shrink-0 ${
                  active
                    ? 'bg-dark-primary-container text-dark-on-primary-container font-label text-label-md'
                    : 'text-dark-on-surface-variant hover:bg-dark-surface-container hover:text-dark-on-surface font-body text-body-md'
                }`}
              >
                <span className="flex items-center gap-gutter-sm">
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                </span>
                {item.id === 'notifications' && unreadCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-gutter-md pt-gutter-sm border-t border-dark-outline-variant shrink-0 flex flex-col gap-gutter-xs">
          {isStaff && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="w-full py-2 px-gutter-sm rounded bg-dark-surface-container-high border border-dark-outline-variant text-dark-primary hover:border-dark-primary font-label text-label-md"
            >
              Open Admin Dashboard
            </button>
          )}
          <button
            type="button"
            onClick={onBackToStorefront}
            className="w-full py-2 px-gutter-sm rounded bg-dark-surface-container text-dark-on-surface border border-dark-outline-variant font-label text-label-md"
          >
            Back to Storefront
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="w-full py-2 px-gutter-sm rounded bg-dark-error-container text-dark-on-error-container font-label text-label-md"
          >
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 lg:h-full lg:overflow-y-auto overscroll-contain custom-scrollbar p-gutter-md sm:p-gutter-lg pb-24 lg:pb-gutter-xl flex flex-col gap-gutter-lg">
        <div className="hidden lg:flex items-center justify-between gap-gutter-sm border-b border-dark-outline-variant pb-gutter-sm">
          <div>
            <span className="font-label text-label-sm text-dark-primary">
              {currentUser.email} · {currentUser.roleLabel}
            </span>
            <div className="font-headline text-title-lg text-dark-on-surface">
              {navItems.find((n) => n.id === section)?.label || 'Member Console'}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <NotificationBell
              scope="user"
              onOpenUserNotifications={() => onChangeSection('notifications')}
            />
            <button
              type="button"
              onClick={onBackToStorefront}
              className="px-3 py-1.5 rounded bg-dark-surface-container border border-dark-outline-variant hover:border-dark-primary font-label text-label-sm"
            >
              Storefront
            </button>
          </div>
        </div>
        {toast && (
          <div
            className={`rounded-md px-gutter-md py-gutter-sm font-body text-body-sm border ${
              toast.isError
                ? 'bg-dark-error-container text-dark-on-error-container border-dark-error/40'
                : 'bg-dark-primary-container/25 text-dark-on-surface border-dark-primary/40'
            }`}
          >
            {toast.text}
          </div>
        )}

        {loading && !dashboard ? (
          <div className="p-gutter-xl text-center text-dark-on-surface-variant font-body">
            Loading account telemetry...
          </div>
        ) : null}

        {/* OVERVIEW */}
        {section === 'overview' && (
          <section className="flex flex-col gap-gutter-lg">
            <div className="flex flex-wrap items-center justify-between gap-gutter-md">
              <div>
                <h1 className="font-headline text-headline-md text-dark-on-surface">
                  Welcome back, {currentUser.fullName}
                </h1>
                <p className="font-body text-body-sm text-dark-on-surface-variant">
                  Account Role: {currentUser.roleLabel} · Status: {currentUser.status}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onChangeSection('wallet')}
                className="px-gutter-md py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md"
              >
                Top Up Wallet
              </button>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-gutter-md">
              <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Available Balance</span>
                <div className="font-display text-headline-md text-dark-primary tabular-nums pt-1">
                  {formatCurrencyAmount(currentUser.wallet.availableBalance, selectedCurrency, effectiveCurrencyContext)}
                </div>
                {selectedCurrency !== 'USD' && (
                  <div className="font-body text-label-sm text-dark-on-surface-variant tabular-nums">
                    ${currentUser.wallet.availableBalance.toFixed(2)} USD
                  </div>
                )}
              </div>
              <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Pending Deposits</span>
                <div className="font-display text-headline-md text-accent-gold tabular-nums pt-1">
                  {formatCurrencyAmount(currentUser.wallet.pendingBalance, selectedCurrency, effectiveCurrencyContext)}
                </div>
                {selectedCurrency !== 'USD' && (
                  <div className="font-body text-label-sm text-dark-on-surface-variant tabular-nums">
                    ${currentUser.wallet.pendingBalance.toFixed(2)} USD
                  </div>
                )}
              </div>
              <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Membership</span>
                <div className="font-title text-title-md text-dark-on-surface pt-1 truncate">
                  {currentUser.activeSubscription ? currentUser.activeSubscription.planName : 'Free Member'}
                </div>
              </div>
              <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Saved Watchlist</span>
                <div className="font-display text-headline-md text-dark-on-surface tabular-nums pt-1">
                  {savedMovies.length + followedSeries.length}
                </div>
              </div>
            </div>

            {(currentUser.activeSubscription || dashboard?.latestSubscription) && (() => {
              const activeSub = currentUser.activeSubscription;
              const latestSub = dashboard?.latestSubscription;
              const status = activeSub ? 'active' : (latestSub?.status || 'expired');
              const planName = activeSub?.planName || latestSub?.planName || 'Membership';
              const expiresAt = activeSub?.expiresAt || latestSub?.expiresAt || '';
              return (
                <div
                  className={`bg-dark-surface-container rounded-md border p-gutter-md flex flex-wrap items-center justify-between gap-gutter-sm ${
                    status === 'active'
                      ? 'border-dark-primary/40'
                      : status === 'suspended'
                        ? 'border-dark-error/40'
                        : 'border-dark-outline-variant'
                  }`}
                >
                  <div className="flex flex-col gap-1">
                    <span
                      className={`font-label text-label-md uppercase ${
                        status === 'active'
                          ? 'text-dark-primary'
                          : status === 'suspended'
                            ? 'text-dark-error'
                            : 'text-accent-gold'
                      }`}
                    >
                      {status === 'active'
                        ? 'Active Premium Access'
                        : status === 'suspended'
                          ? 'Subscription Suspended'
                          : `Subscription ${status}`}
                    </span>
                    <p className="font-body text-body-sm text-dark-on-surface-variant tabular-nums">
                      {planName}
                      {activeSub ? ` · Up to ${activeSub.qualityLimit}` : ''}
                      {expiresAt ? ` · ${status === 'active' ? 'Expires' : 'Ended'} ${expiresAt.slice(0, 10)}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {status === 'active' && expiresAt && (
                      <OfferCountdown
                        expiresAt={expiresAt}
                        serverNow={dashboard?.serverNow}
                        label="Remaining"
                        compact={true}
                        onExpired={() => void loadDashboard()}
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => onChangeSection('subscriptions')}
                      className="px-3 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-md"
                    >
                      {status === 'active' ? 'Manage Plan' : 'Renew / Upgrade'}
                    </button>
                  </div>
                </div>
              );
            })()}

            <div className="flex flex-col gap-gutter-sm">
              <h2 className="font-title text-title-lg text-dark-on-surface">Recent Watch Activity</h2>
              {!dashboard?.history.length ? (
                <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-lg text-dark-on-surface-variant font-body text-body-sm">
                  No playback history recorded yet. Start watching any movie or episode from the storefront.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-sm">
                  {dashboard.history.slice(0, 4).map((h) => (
                    <div
                      key={h.id}
                      className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-sm flex flex-col gap-2"
                    >
                      <div className="flex items-center justify-between gap-gutter-sm">
                        <div className="min-w-0">
                          <div className="font-title text-title-sm text-dark-on-surface truncate">
                            {h.title} {h.episodeCode ? `(${h.episodeCode})` : ''}
                          </div>
                          <div className="font-body text-body-sm text-dark-on-surface-variant truncate tabular-nums">
                            {h.subtitle} · {h.progressPercent}% watched
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            onPlaySession(
                              {
                                title: h.title,
                                subtitle: h.subtitle,
                                posterUrl: h.posterUrl,
                                quality: h.quality,
                                durationMinutes: 60,
                              },
                              { type: h.targetType, id: h.targetId, episodeCode: h.episodeCode },
                            )
                          }
                          className="px-3 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm shrink-0"
                        >
                          Resume
                        </button>
                      </div>
                      <div className="w-full h-1.5 rounded bg-dark-surface-container-lowest overflow-hidden">
                        <div
                          className="h-full bg-dark-primary"
                          style={{ width: `${Math.min(100, Math.max(4, h.progressPercent))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {downloads.length > 0 && (
              <div className="flex flex-col gap-gutter-sm">
                <h2 className="font-title text-title-lg text-dark-on-surface">Recent Offline Downloads</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-sm">
                  {downloads.slice(0, 4).map((dl) => (
                    <div
                      key={dl.id}
                      className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-sm flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-title text-title-sm text-dark-on-surface truncate">
                          {dl.title} {dl.episodeCode ? `(${dl.episodeCode})` : ''}
                        </div>
                        <div className="font-body text-body-sm text-dark-on-surface-variant tabular-nums">
                          {dl.resolution} · {dl.fileSizeLabel} · {dl.downloadedAt.slice(0, 10)}
                        </div>
                      </div>
                      <span className="font-label text-label-sm uppercase text-dark-primary shrink-0">
                        {dl.accessUsed}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* WALLET & TOP-UP */}
        {section === 'wallet' && (() => {
          const paymentControls = effectiveCurrencyContext?.paymentControls;
          const depositsDisabled = paymentControls && !paymentControls.depositsEnabled;
          const rate =
            selectedCurrency === 'USD'
              ? 1
              : effectiveCurrencyContext?.rates?.[selectedCurrency]?.rateFromUsd || (selectedCurrency === 'PKR' ? 278.5 : 84.2);
          const minUsd = paymentControls?.minDepositUsd ?? 0.01;
          const maxUsd = paymentControls?.maxDepositUsd ?? 10000;
          const parsedAmt = Number(depositAmount);
          const validPreview = Number.isFinite(parsedAmt) && parsedAmt > 0;
          const grossUsd = validPreview ? parsedAmt / rate : 0;
          const feePct = paymentControls?.gatewayFeePercent ?? 0;
          const flatFeeUsd = paymentControls?.gatewayFlatFeeUsd ?? 0;
          const feeUsd = validPreview ? Math.round(((grossUsd * feePct) / 100 + flatFeeUsd) * 100) / 100 : 0;
          const netUsd = Math.max(0, Math.round((grossUsd - feeUsd) * 100) / 100);
          const minLocal = Math.round(minUsd * rate * 100) / 100;
          const maxLocal = Math.round(maxUsd * rate * 100) / 100;

          return (
            <section className="flex flex-col gap-gutter-lg">
              <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                <div>
                  <h1 className="font-headline text-headline-md text-dark-on-surface">Wallet &amp; Top-Up</h1>
                  <p className="font-body text-body-sm text-dark-on-surface-variant tabular-nums">
                    Base ledger in USD · Display currency: {selectedCurrency} (1 USD = {rate.toFixed(2)} {selectedCurrency})
                  </p>
                </div>
                {enabledCurrencies.length > 0 && (
                  <label className="flex items-center gap-2">
                    <span className="font-label text-label-sm text-dark-on-surface-variant">Submit &amp; View In:</span>
                    <select
                      aria-label="Wallet currency selector"
                      value={selectedCurrency}
                      onChange={(e) => handleCurrencyChange(e.target.value as SupportedCurrencyCode)}
                      className="rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-1.5 font-label text-label-md"
                    >
                      {enabledCurrencies.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code} — {c.name} ({c.symbol.trim()})
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-md">
                <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md">
                  <span className="font-label text-label-sm text-dark-on-surface-variant">Available Balance</span>
                  <div className="font-display text-headline-lg text-dark-primary tabular-nums">
                    {formatCurrencyAmount(currentUser.wallet.availableBalance, selectedCurrency, effectiveCurrencyContext)}
                  </div>
                  {selectedCurrency !== 'USD' && (
                    <div className="font-body text-label-sm text-dark-on-surface-variant tabular-nums">
                      ${currentUser.wallet.availableBalance.toFixed(2)} USD base
                    </div>
                  )}
                </div>
                <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md">
                  <span className="font-label text-label-sm text-dark-on-surface-variant">Pending Verification</span>
                  <div className="font-display text-headline-lg text-accent-gold tabular-nums">
                    {formatCurrencyAmount(currentUser.wallet.pendingBalance, selectedCurrency, effectiveCurrencyContext)}
                  </div>
                  {selectedCurrency !== 'USD' && (
                    <div className="font-body text-label-sm text-dark-on-surface-variant tabular-nums">
                      ${currentUser.wallet.pendingBalance.toFixed(2)} USD base
                    </div>
                  )}
                </div>
                <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md">
                  <span className="font-label text-label-sm text-dark-on-surface-variant">Total Deposited</span>
                  <div className="font-display text-headline-lg text-dark-on-surface tabular-nums">
                    {formatCurrencyAmount(currentUser.wallet.totalDeposited, selectedCurrency, effectiveCurrencyContext)}
                  </div>
                  {selectedCurrency !== 'USD' && (
                    <div className="font-body text-label-sm text-dark-on-surface-variant tabular-nums">
                      ${currentUser.wallet.totalDeposited.toFixed(2)} USD base
                    </div>
                  )}
                </div>
              </div>

              {depositsDisabled && (
                <div className="rounded-md bg-dark-error-container text-dark-on-error-container px-gutter-md py-gutter-sm font-body text-body-sm">
                  Wallet deposits are temporarily paused by platform administrators. Please check back shortly.
                </div>
              )}

              {/* Submit Deposit Form */}
              <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-lg flex flex-col gap-gutter-md">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-title text-title-lg text-dark-on-surface">Submit Top-Up Request</h2>
                  <span className="font-label text-label-sm text-dark-on-surface-variant tabular-nums">
                    Global Range: {formatCurrencyAmount(minUsd, selectedCurrency, effectiveCurrencyContext)} – {formatCurrencyAmount(maxUsd, selectedCurrency, effectiveCurrencyContext)} (${minUsd.toFixed(2)} – ${maxUsd.toLocaleString()} USD)
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(['bank', 'iban', 'qr', 'binance_pay'] as PaymentMethodType[]).map((mType) => {
                    const cfg = dashboard?.paymentMethods.find((m) => m.methodType === mType);
                    if (!cfg) return null;
                    return (
                      <button
                        key={mType}
                        type="button"
                        onClick={() => {
                          setSelectedMethod(mType);
                          setBinanceCheckout(null);
                        }}
                        className={`p-2.5 rounded border text-left transition-colors ${
                          selectedMethod === mType
                            ? 'bg-dark-primary-container text-dark-on-primary-container border-dark-primary'
                            : 'bg-dark-surface-container-lowest border-dark-outline-variant text-dark-on-surface-variant hover:text-dark-on-surface'
                        }`}
                      >
                        <div className="font-label text-label-md">{cfg.displayName}</div>
                        <div className="font-body text-body-sm opacity-80 tabular-nums">
                          {formatCurrencyAmount(cfg.minAmount, selectedCurrency, effectiveCurrencyContext)} – {formatCurrencyAmount(cfg.maxAmount, selectedCurrency, effectiveCurrencyContext)}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {activePaymentMethod && (
                  <div className="bg-dark-surface-container-lowest rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-2 text-body-sm">
                    <span className="font-label text-label-md text-dark-primary">
                      {activePaymentMethod.displayName} Instructions
                    </span>
                    <p className="text-dark-on-surface-variant">{activePaymentMethod.instructions}</p>
                    {activePaymentMethod.bankName && (
                      <div>
                        <span className="text-dark-on-surface-variant">Bank: </span>
                        <span className="text-dark-on-surface">{activePaymentMethod.bankName}</span>
                      </div>
                    )}
                    {activePaymentMethod.accountHolder && (
                      <div>
                        <span className="text-dark-on-surface-variant">Account Holder: </span>
                        <span className="text-dark-on-surface">{activePaymentMethod.accountHolder}</span>
                      </div>
                    )}
                    {activePaymentMethod.accountNumber && (
                      <div>
                        <span className="text-dark-on-surface-variant">Account Number: </span>
                        <span className="text-dark-on-surface font-mono">{activePaymentMethod.accountNumber}</span>
                      </div>
                    )}
                    {activePaymentMethod.iban && (
                      <div>
                        <span className="text-dark-on-surface-variant">IBAN: </span>
                        <span className="text-dark-on-surface font-mono">{activePaymentMethod.iban}</span>
                      </div>
                    )}
                    {activePaymentMethod.qrImageUrl && (
                      <img
                        src={activePaymentMethod.qrImageUrl}
                        alt="Payment QR"
                        className="w-40 h-40 object-contain rounded border border-dark-outline-variant bg-white p-1"
                      />
                    )}
                    {selectedMethod === 'binance_pay' && !dashboard?.binanceConfigured && (
                      <div className="rounded bg-dark-error-container text-dark-on-error-container px-3 py-2">
                        Binance Pay Merchant API keys are not configured on the server yet. Please choose Bank, IBAN, or QR Code.
                      </div>
                    )}
                  </div>
                )}

                <form onSubmit={handleDepositSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-md text-dark-on-surface">
                      Amount ({selectedCurrency})
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      min={Math.max(0.01, minLocal)}
                      max={Math.max(10000, maxLocal)}
                      required
                      value={depositAmount}
                      onChange={(e) => setDepositAmount(e.target.value)}
                      className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-md text-dark-on-surface tabular-nums"
                    />
                  </label>

                  {selectedMethod !== 'binance_pay' && (
                    <>
                      <label className="flex flex-col gap-1">
                        <span className="font-label text-label-md text-dark-on-surface">
                          Bank / Transfer Reference ID
                        </span>
                        <input
                          type="text"
                          required
                          value={txRef}
                          onChange={(e) => setTxRef(e.target.value)}
                          placeholder="e.g. TXN-98431209"
                          className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-md text-dark-on-surface"
                        />
                      </label>
                      <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 pt-1">
                        <input
                          ref={proofInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={(e) => handleUploadProof(e.target.files?.[0])}
                        />
                        <button
                          type="button"
                          onClick={() => proofInputRef.current?.click()}
                          className="px-3 py-2 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-md hover:border-dark-primary"
                        >
                          {proofUrl
                            ? 'Receipt Uploaded (Replace)'
                            : paymentControls?.requireReceiptUploadForManual
                              ? 'Attach Payment Receipt (Required)'
                              : 'Attach Payment Receipt (Optional)'}
                        </button>
                        {proofUrl && (
                          <span className="font-body text-body-sm text-dark-primary truncate max-w-xs">
                            Attached: {proofUrl}
                          </span>
                        )}
                      </div>
                    </>
                  )}

                  {validPreview && (
                    <div className="sm:col-span-2 rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-body-sm tabular-nums">
                      <span className="text-dark-on-surface-variant">
                        Gross USD Equivalent: <strong className="text-dark-on-surface">${grossUsd.toFixed(2)}</strong>
                        {feeUsd > 0 ? ` · Fee (${feePct}% + $${flatFeeUsd.toFixed(2)}): -$${feeUsd.toFixed(2)}` : ' · Platform Fee: $0.00'}
                      </span>
                      <span className="font-label text-dark-primary">
                        Net Wallet Credit: ${netUsd.toFixed(2)} USD
                        {selectedMethod === 'binance_pay' ? ` (${grossUsd.toFixed(2)} USDT settlement)` : ''}
                      </span>
                    </div>
                  )}

                  <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="font-label text-label-sm text-dark-on-surface-variant font-mono truncate">
                      Idempotency Key: {idempotencyKey.slice(0, 14)}…
                    </span>
                    <button
                      type="submit"
                      disabled={
                        submittingDeposit ||
                        Boolean(depositsDisabled) ||
                        (selectedMethod === 'binance_pay' && !dashboard?.binanceConfigured)
                      }
                      className="min-h-[44px] px-gutter-lg py-2.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-lg disabled:opacity-50"
                    >
                      {submittingDeposit
                        ? 'Submitting...'
                        : selectedMethod === 'binance_pay'
                          ? 'Create Binance Pay Order'
                          : 'Submit Deposit Request'}
                    </button>
                  </div>
                </form>

                {binanceCheckout && (
                  <div className="rounded-md bg-dark-primary-container/20 border border-dark-primary/40 p-gutter-md flex flex-wrap items-center justify-between gap-gutter-sm">
                    <div className="flex flex-col gap-0.5">
                      <span className="font-label text-label-md text-dark-primary">Binance Pay Order Ready</span>
                      <span className="font-body text-body-sm text-dark-on-surface-variant">
                        Complete USDT checkout securely via Binance Pay. Balance credits automatically via signed webhook.
                      </span>
                    </div>
                    <a
                      href={binanceCheckout.checkoutUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-4 py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md"
                    >
                      Open Binance Checkout
                    </a>
                  </div>
                )}
              </div>

              {/* Deposit & Transaction Ledger */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-md">
                <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
                  <h3 className="font-title text-title-md text-dark-on-surface">Deposit Requests</h3>
                  {!dashboard?.deposits.length ? (
                    <p className="font-body text-body-sm text-dark-on-surface-variant">No deposits submitted yet.</p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {dashboard.deposits.map((dep) => (
                        <div
                          key={dep.id}
                          className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-2.5 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-label text-label-md text-dark-on-surface tabular-nums">
                              {dep.referenceCode} · ${dep.amount.toFixed(2)} USD
                              {dep.originalCurrency && dep.originalCurrency !== 'USD' && dep.originalAmount
                                ? ` (${dep.originalCurrency} ${dep.originalAmount.toFixed(2)})`
                                : ''}
                            </div>
                            <div className="font-body text-body-sm text-dark-on-surface-variant truncate">
                              {dep.displayName} {dep.reviewNote ? `· ${dep.reviewNote}` : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  const res = await api.getDepositReceipt(dep.referenceCode);
                                  setActiveReceipt(res.receipt);
                                } catch (err) {
                                  showToast(err instanceof Error ? err.message : 'Unable to load receipt.', true);
                                }
                              }}
                              className="px-2 py-0.5 rounded bg-dark-surface-container border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
                            >
                              Receipt
                            </button>
                            <span
                              className={`px-2 py-0.5 rounded font-label text-label-sm uppercase ${
                                dep.status === 'approved'
                                  ? 'bg-dark-primary-container text-dark-on-primary-container'
                                  : dep.status === 'rejected' || dep.status === 'failed'
                                    ? 'bg-dark-error-container text-dark-on-error-container'
                                    : 'bg-accent-gold/20 text-accent-gold'
                              }`}
                            >
                              {dep.status}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
                  <h3 className="font-title text-title-md text-dark-on-surface">Wallet Ledger</h3>
                  {!dashboard?.transactions.length ? (
                    <p className="font-body text-body-sm text-dark-on-surface-variant">No wallet transactions recorded yet.</p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {dashboard.transactions.map((tx) => (
                        <div
                          key={tx.id}
                          className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-2.5 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-label text-label-md text-dark-on-surface truncate">
                              {tx.note}
                            </div>
                            <div className="font-body text-body-sm text-dark-on-surface-variant tabular-nums">
                              {tx.referenceCode} · Balance: ${tx.balanceAfter.toFixed(2)} USD
                            </div>
                          </div>
                          <span className="font-label text-label-md tabular-nums text-dark-primary shrink-0">
                            {tx.txType.includes('debit') || tx.txType.includes('refund') || tx.txType.includes('reversal') ? '-' : '+'}${tx.amount.toFixed(2)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Member Withdrawal Request & History */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-md">
                <form
                  onSubmit={handleWithdrawalSubmit}
                  className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-3"
                >
                  <div>
                    <h3 className="font-title text-title-md text-dark-on-surface">Request Payout / Withdrawal</h3>
                    <p className="font-body text-body-sm text-dark-on-surface-variant tabular-nums">
                      Withdraw available USD balance (${currentUser.wallet.availableBalance.toFixed(2)} USD available). Funds are held safely while reviewed.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label className="flex flex-col gap-1">
                      <span className="font-label text-label-sm">Amount (USD)</span>
                      <input
                        type="number"
                        step="0.01"
                        min="1"
                        max={Math.max(1, currentUser.wallet.availableBalance)}
                        required
                        value={wdAmount}
                        onChange={(e) => setWdAmount(e.target.value)}
                        className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="font-label text-label-sm">Payout Method</span>
                      <select
                        value={wdMethod}
                        onChange={(e) => setWdMethod(e.target.value as 'bank' | 'iban' | 'binance_pay')}
                        className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                      >
                        <option value="bank">Bank Transfer</option>
                        <option value="iban">IBAN International</option>
                        <option value="binance_pay">Binance Pay ID / USDT</option>
                      </select>
                    </label>
                  </div>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-sm">Destination Account / IBAN / Pay ID</span>
                    <input
                      type="text"
                      required
                      minLength={4}
                      value={wdAccount}
                      onChange={(e) => setWdAccount(e.target.value)}
                      placeholder="Account number, IBAN, or Binance Pay ID"
                      className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-sm">Optional Note</span>
                    <input
                      type="text"
                      value={wdNote}
                      onChange={(e) => setWdNote(e.target.value)}
                      placeholder="Beneficiary name or bank branch"
                      className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={submittingWd || currentUser.wallet.availableBalance < 1}
                    className="self-end px-4 py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md disabled:opacity-50"
                  >
                    {submittingWd ? 'Submitting...' : 'Submit Withdrawal Request'}
                  </button>
                </form>

                <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
                  <h3 className="font-title text-title-md text-dark-on-surface">Withdrawal History</h3>
                  {withdrawals.length === 0 ? (
                    <p className="font-body text-body-sm text-dark-on-surface-variant">No withdrawal requests submitted yet.</p>
                  ) : (
                    <div className="flex flex-col gap-2 max-h-80 overflow-y-auto">
                      {withdrawals.map((wd) => (
                        <div
                          key={wd.id}
                          className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-2.5 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-label text-label-md text-dark-on-surface tabular-nums">
                              {wd.referenceCode} · ${wd.amountUsd.toFixed(2)} USD
                            </div>
                            <div className="font-body text-body-sm text-dark-on-surface-variant truncate">
                              {wd.payoutMethod.toUpperCase()} · {wd.payoutAccount}
                              {wd.reviewNote ? ` · ${wd.reviewNote}` : ''}
                            </div>
                          </div>
                          <span
                            className={`font-label text-label-sm uppercase shrink-0 ${
                              wd.status === 'approved'
                                ? 'text-emerald-400'
                                : wd.status === 'rejected'
                                  ? 'text-dark-error'
                                  : 'text-accent-gold'
                            }`}
                          >
                            {wd.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </section>
          );
        })()}

        {/* SUBSCRIPTIONS */}
        {section === 'subscriptions' && (() => {
          const activeOffers = (dashboard?.activeOffers || []).filter(
            (o: PromotionalOffer) => o.displayPlacements.includes('dashboard') || o.displayPlacements.includes('pricing'),
          );
          const visiblePlans = plans.filter((p) => p.isActive && p.isVisible !== false);
          return (
            <section className="flex flex-col gap-gutter-lg">
              <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                <div>
                  <h1 className="font-headline text-headline-md text-dark-on-surface">Premium Subscriptions &amp; Offers</h1>
                  <p className="font-body text-body-sm text-dark-on-surface-variant tabular-nums">
                    Wallet Balance: {formatCurrencyAmount(currentUser.wallet.availableBalance, selectedCurrency, effectiveCurrencyContext)}
                    {selectedCurrency !== 'USD' ? ` ($${currentUser.wallet.availableBalance.toFixed(2)} USD)` : ' USD'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onChangeSection('wallet')}
                  className="px-gutter-md py-2 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-md"
                >
                  Add Funds
                </button>
              </div>

              {activeOffers.length > 0 && (
                <div className="rounded-lg bg-dark-surface-container-low border border-[#F5C518]/35 p-gutter-md flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-title text-title-sm text-[#F5C518]">Live Member Offers</span>
                    {selectedOfferId && (
                      <button
                        type="button"
                        onClick={() => setSelectedOfferId(null)}
                        className="font-label text-label-sm text-dark-on-surface-variant hover:text-dark-primary"
                      >
                        Auto-Apply Best Offer
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {activeOffers.map((offer) => {
                      const chosen = selectedOfferId === offer.id;
                      return (
                        <button
                          key={offer.id}
                          type="button"
                          onClick={() => setSelectedOfferId(chosen ? null : offer.id)}
                          className={`text-left rounded-md border p-3 flex flex-col gap-1.5 ${
                            chosen
                              ? 'border-[#F5C518] bg-[#F5C518]/10'
                              : 'border-dark-outline-variant bg-dark-surface-container-lowest hover:border-[#F5C518]/50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-title text-title-sm text-dark-on-surface truncate">{offer.title}</span>
                            <span className="font-label text-label-sm text-[#F5C518] shrink-0">
                              {offer.discountType === 'percentage'
                                ? `${offer.discountValue}% OFF`
                                : offer.discountType === 'fixed'
                                  ? `$${offer.discountValue.toFixed(2)} OFF`
                                  : `Intro $${offer.discountValue.toFixed(2)}`}
                            </span>
                          </div>
                          <p className="font-body text-body-sm text-dark-on-surface-variant line-clamp-1">{offer.description}</p>
                          {offer.showCountdown && (
                            <OfferCountdown
                              expiresAt={offer.expiresAt}
                              serverNow={dashboard?.serverNow}
                              compact={true}
                              onExpired={() => void loadDashboard()}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Coupon & Checkout Mode Bar */}
              <div className="rounded-md bg-dark-surface-container border border-dark-outline-variant p-3 flex flex-wrap items-center justify-between gap-3">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setAppliedSubCoupon(subCouponInput.trim().toUpperCase());
                  }}
                  className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]"
                >
                  <input
                    type="text"
                    value={subCouponInput}
                    onChange={(e) => setSubCouponInput(e.target.value.toUpperCase())}
                    placeholder="Coupon code (e.g. CINASTAR20)"
                    aria-label="Subscription coupon code"
                    className="flex-1 min-w-[160px] rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-1.5 font-mono text-body-sm uppercase"
                  />
                  <button
                    type="submit"
                    className="px-3.5 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
                  >
                    Apply Code
                  </button>
                  {appliedSubCoupon && (
                    <button
                      type="button"
                      onClick={() => {
                        setSubCouponInput('');
                        setAppliedSubCoupon('');
                        setSubQuoteErr(null);
                      }}
                      className="px-2.5 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
                    >
                      Clear ({appliedSubCoupon})
                    </button>
                  )}
                </form>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSubPayMode('wallet');
                      setSubGatewayPlan(null);
                    }}
                    className={`px-3 py-1.5 rounded border font-label text-label-sm ${
                      subPayMode === 'wallet'
                        ? 'bg-dark-primary text-dark-on-primary border-dark-primary'
                        : 'bg-dark-surface-container-lowest border-dark-outline-variant text-dark-on-surface-variant'
                    }`}
                  >
                    Wallet Instant
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubPayMode('gateway')}
                    className={`px-3 py-1.5 rounded border font-label text-label-sm ${
                      subPayMode === 'gateway'
                        ? 'bg-dark-primary text-dark-on-primary border-dark-primary'
                        : 'bg-dark-surface-container-lowest border-dark-outline-variant text-dark-on-surface-variant'
                    }`}
                  >
                    Gateway / Bank
                  </button>
                </div>
              </div>

              {subQuoteErr && (
                <div className="rounded bg-dark-error-container text-dark-on-error-container px-3 py-2 text-body-sm">
                  {subQuoteErr}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
                {visiblePlans.map((plan) => {
                  const quote = subQuotes[plan.id];
                  const baselineFinal = Math.round(plan.price * (1 - plan.discountPercent / 100) * 100) / 100;
                  const finalPrice = quote ? quote.finalPriceUsd : baselineFinal;
                  const isActive = currentUser.activeSubscription?.planId === plan.id;
                  return (
                    <div
                      key={plan.id}
                      className={`rounded-lg border p-gutter-md flex flex-col justify-between gap-gutter-md ${
                        isActive
                          ? 'border-dark-primary bg-dark-surface-container'
                          : 'border-dark-outline-variant bg-dark-surface-container-low'
                      }`}
                    >
                      <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-title text-title-md text-dark-on-surface">{plan.name}</span>
                          {plan.promoBadge && (
                            <span className="px-2 py-0.5 rounded bg-dark-primary-container text-dark-on-primary-container font-label text-label-sm">
                              {plan.promoBadge}
                            </span>
                          )}
                        </div>
                        <div className="flex items-baseline flex-wrap gap-2 tabular-nums">
                          <span className="font-display text-headline-lg text-dark-on-surface">
                            {formatCurrencyAmount(finalPrice, selectedCurrency, effectiveCurrencyContext)}
                          </span>
                          {finalPrice < plan.price && (
                            <span className="text-body-sm text-dark-on-surface-variant line-through">
                              {formatCurrencyAmount(plan.price, selectedCurrency, effectiveCurrencyContext)}
                            </span>
                          )}
                          <span className="text-body-sm text-dark-on-surface-variant">
                            / {plan.durationDays}d{selectedCurrency !== 'USD' ? ` ($${finalPrice.toFixed(2)} USD)` : ''}
                          </span>
                        </div>
                        {quote && (quote.appliedOffer || quote.appliedCoupon) && (
                          <div className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-label-sm tabular-nums">
                            {quote.appliedOffer && (
                              <div className="flex justify-between text-[#F5C518]">
                                <span>{quote.appliedOffer.title}</span>
                                <span>-${quote.offerDiscountUsd.toFixed(2)}</span>
                              </div>
                            )}
                            {quote.appliedCoupon && (
                              <div className="flex justify-between text-emerald-400">
                                <span>Coupon {quote.appliedCoupon.code}</span>
                                <span>-${quote.couponDiscountUsd.toFixed(2)}</span>
                              </div>
                            )}
                          </div>
                        )}
                        <p className="font-body text-body-sm text-dark-on-surface-variant">{plan.description}</p>
                        <ul className="flex flex-col gap-1 pt-2 border-t border-dark-outline-variant">
                          <li className="font-body text-body-sm text-dark-primary flex items-center gap-1.5">
                            <span className="material-symbols-outlined text-title-sm" aria-hidden="true">
                              high_quality
                            </span>
                            <span>Up to {plan.qualityLimit} · {plan.maxDevices} devices</span>
                          </li>
                          <li className="font-body text-body-sm text-dark-on-surface flex items-center gap-1.5">
                            <span className="material-symbols-outlined text-title-sm text-dark-primary" aria-hidden="true">
                              download_for_offline
                            </span>
                            <span>{plan.allowDownloads !== false ? 'Offline Downloads Included' : 'Streaming Only'}</span>
                          </li>
                          {plan.features.map((f) => (
                            <li key={f} className="font-body text-body-sm text-dark-on-surface flex items-center gap-1.5">
                              <span className="material-symbols-outlined text-title-sm text-dark-primary" aria-hidden="true">
                                check_circle
                              </span>
                              <span>{f}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                      {subPayMode === 'wallet' ? (
                        <button
                          type="button"
                          disabled={isActive}
                          onClick={() => handleSubscribe(plan.id)}
                          className="min-h-[44px] w-full rounded bg-dark-primary text-dark-on-primary font-label text-label-md disabled:opacity-50 tabular-nums"
                        >
                          {isActive
                            ? 'Active Membership'
                            : `Activate for ${formatCurrencyAmount(finalPrice, selectedCurrency, effectiveCurrencyContext)}`}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setSubGatewayPlan(plan);
                            setSubGatewayLink(null);
                          }}
                          className="min-h-[44px] w-full rounded bg-dark-surface-container-high border border-dark-outline-variant hover:border-dark-primary font-label text-label-md tabular-nums"
                        >
                          Pay {formatCurrencyAmount(finalPrice, selectedCurrency, effectiveCurrencyContext)} via Gateway
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {subPayMode === 'gateway' && subGatewayPlan && (
                <form
                  onSubmit={handleSubscriptionGatewaySubmit}
                  className="rounded-lg bg-dark-surface-container border border-dark-primary/40 p-gutter-md flex flex-col gap-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-title text-title-md">
                      Gateway Checkout: {subGatewayPlan.name} (${(subQuotes[subGatewayPlan.id]?.finalPriceUsd ?? subGatewayPlan.price).toFixed(2)} USD)
                    </h2>
                    <button
                      type="button"
                      onClick={() => setSubGatewayPlan(null)}
                      className="font-label text-label-sm text-dark-on-surface-variant"
                    >
                      Close
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(['binance_pay', 'bank', 'iban', 'qr'] as PaymentMethodType[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setSubGatewayMethod(m)}
                        className={`px-3 py-2 rounded border font-label text-label-sm ${
                          subGatewayMethod === m
                            ? 'bg-dark-primary text-dark-on-primary border-dark-primary'
                            : 'bg-dark-surface-container-lowest border-dark-outline-variant'
                        }`}
                      >
                        {m === 'binance_pay' ? 'Binance Pay' : m === 'iban' ? 'IBAN' : m === 'qr' ? 'QR Code' : 'Bank'}
                      </button>
                    ))}
                  </div>
                  {subGatewayMethod !== 'binance_pay' && (
                    <label className="flex flex-col gap-1">
                      <span className="font-label text-label-sm">Transfer / Reference ID</span>
                      <input
                        type="text"
                        required
                        value={subGatewayRef}
                        onChange={(e) => setSubGatewayRef(e.target.value)}
                        placeholder="e.g. TXN-445109"
                        className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                      />
                    </label>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-body text-body-sm text-dark-on-surface-variant">
                      Subscription activates after webhook verification or admin confirmation.
                    </span>
                    <button
                      type="submit"
                      disabled={subGatewayBusy || (subGatewayMethod === 'binance_pay' && !dashboard?.binanceConfigured)}
                      className="px-4 py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md disabled:opacity-50"
                    >
                      {subGatewayBusy ? 'Submitting...' : 'Create Checkout Order'}
                    </button>
                  </div>
                  {subGatewayLink && (
                    <a
                      href={subGatewayLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="self-start px-4 py-2 rounded bg-[#F5C518] text-[#09090B] font-label text-label-sm"
                    >
                      Open Binance Pay Checkout
                    </a>
                  )}
                </form>
              )}

              {/* User Subscription History & Payment Transactions */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-md">
                <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-2">
                  <h2 className="font-title text-title-md text-dark-on-surface">Subscription History</h2>
                  {!dashboard?.subscriptionHistory?.length ? (
                    <p className="font-body text-body-sm text-dark-on-surface-variant">No subscription records yet.</p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {dashboard.subscriptionHistory.slice(0, 8).map((h) => (
                        <div
                          key={h.id}
                          className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-2.5 flex items-center justify-between gap-2 text-body-sm"
                        >
                          <div className="min-w-0">
                            <div className="font-label text-dark-on-surface truncate">
                              {h.planName} · {h.action}
                            </div>
                            <div className="text-dark-on-surface-variant truncate tabular-nums">
                              {h.createdAt.slice(0, 10)} · {h.paymentMethod}
                              {h.couponCode ? ` · ${h.couponCode}` : ''}
                            </div>
                          </div>
                          <span className="font-label text-dark-primary tabular-nums shrink-0">
                            ${h.finalPaidUsd.toFixed(2)} USD
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-2">
                  <h2 className="font-title text-title-md text-dark-on-surface">Subscription Payment Transactions</h2>
                  {!dashboard?.paymentTransactions?.length ? (
                    <p className="font-body text-body-sm text-dark-on-surface-variant">No payment orders recorded yet.</p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {dashboard.paymentTransactions.slice(0, 8).map((tx) => (
                        <div
                          key={tx.id}
                          className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-2.5 flex items-center justify-between gap-2 text-body-sm"
                        >
                          <div className="min-w-0">
                            <div className="font-label text-dark-on-surface truncate">
                              {tx.referenceCode} · {tx.planName || tx.txKind}
                            </div>
                            <div className="text-dark-on-surface-variant truncate tabular-nums">
                              {tx.paymentGateway} · ${tx.finalAmountUsd.toFixed(2)} USD · {tx.createdAt.slice(0, 10)}
                            </div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded font-label text-label-sm uppercase shrink-0 ${
                              tx.status === 'completed'
                                ? 'bg-dark-primary-container text-dark-on-primary-container'
                                : tx.status === 'pending'
                                  ? 'bg-accent-gold/20 text-accent-gold'
                                  : 'bg-dark-error-container text-dark-on-error-container'
                            }`}
                          >
                            {tx.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </section>
          );
        })()}

        {/* WATCHLIST */}
        {section === 'watchlist' && (
          <section className="flex flex-col gap-gutter-md">
            <h1 className="font-headline text-headline-md text-dark-on-surface">My Watchlist &amp; Followed Series</h1>
            {savedMovies.length + followedSeries.length === 0 ? (
              <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-xl text-center text-dark-on-surface-variant font-body">
                No bookmarked movies or followed series yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
                {savedMovies.map((m) => (
                  <div
                    key={m.id}
                    className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-sm flex items-center gap-gutter-sm"
                  >
                    <MediaImage
                      src={m.poster?.url}
                      alt={m.title}
                      className="w-16 h-24 rounded object-cover shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onSelectMovie(m.id)}
                        className="font-title text-title-md text-dark-on-surface hover:text-dark-primary truncate block"
                      >
                        {m.title}
                      </button>
                      <span className="font-body text-body-sm text-dark-on-surface-variant">
                        {m.year} · {m.genres.join(', ')}
                      </span>
                      <div className="pt-2 flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggleWatchlistMovie(m.id)}
                          className="text-label-sm font-label text-dark-error hover:underline"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
                {followedSeries.map((s) => (
                  <div
                    key={s.id}
                    className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-sm flex items-center gap-gutter-sm"
                  >
                    <MediaImage
                      src={s.poster?.url}
                      alt={s.title}
                      className="w-16 h-24 rounded object-cover shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onSelectSeries(s.id)}
                        className="font-title text-title-md text-dark-on-surface hover:text-dark-primary truncate block"
                      >
                        {s.title}
                      </button>
                      <span className="font-body text-body-sm text-dark-on-surface-variant">
                        {s.totalSeasonsLabel}
                      </span>
                      <div className="pt-2 flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggleFollowSeries(s.id)}
                          className="text-label-sm font-label text-dark-error hover:underline"
                        >
                          Unfollow
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* WATCH HISTORY */}
        {section === 'history' && (
          <section className="flex flex-col gap-gutter-md">
            <div className="flex items-center justify-between">
              <h1 className="font-headline text-headline-md text-dark-on-surface">Watch History</h1>
              <button
                type="button"
                onClick={async () => {
                  await api.clearHistory();
                  await loadDashboard();
                  showToast('Watch history cleared.');
                }}
                className="px-3 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-md"
              >
                Clear History
              </button>
            </div>
            {!dashboard?.history.length ? (
              <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-xl text-center text-dark-on-surface-variant">
                Your watch history is empty.
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {dashboard.history.map((h) => (
                  <div
                    key={h.id}
                    className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-sm flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between gap-gutter-sm">
                      <div className="min-w-0">
                        <div className="font-title text-title-sm text-dark-on-surface truncate">
                          {h.title} {h.episodeCode ? `(${h.episodeCode})` : ''}
                        </div>
                        <div className="font-body text-body-sm text-dark-on-surface-variant tabular-nums">
                          {h.subtitle} · {h.quality} · {h.progressPercent}% watched
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onPlaySession(
                            {
                              title: h.title,
                              subtitle: h.subtitle,
                              posterUrl: h.posterUrl,
                              quality: h.quality,
                              durationMinutes: 60,
                            },
                            { type: h.targetType, id: h.targetId, episodeCode: h.episodeCode },
                          )
                        }
                        className="px-3 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm shrink-0"
                      >
                        Resume
                      </button>
                    </div>
                    <div className="w-full h-1.5 rounded bg-dark-surface-container-lowest overflow-hidden">
                      <div
                        className="h-full bg-dark-primary"
                        style={{ width: `${Math.min(100, Math.max(4, h.progressPercent))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-gutter-md flex flex-col gap-2">
              <h2 className="font-title text-title-lg text-dark-on-surface">My Downloads</h2>
              {downloads.length === 0 ? (
                <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-lg text-center text-dark-on-surface-variant text-body-sm">
                  No downloaded titles recorded yet.
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {downloads.map((dl) => (
                    <div
                      key={dl.id}
                      className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-sm flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-title text-title-sm text-dark-on-surface truncate">
                          {dl.title} {dl.episodeCode ? `(${dl.episodeCode})` : ''}
                        </div>
                        <div className="font-body text-body-sm text-dark-on-surface-variant tabular-nums">
                          {dl.resolution} · {dl.fileSizeLabel} · {dl.downloadedAt.slice(0, 16).replace('T', ' ')} UTC
                        </div>
                      </div>
                      <span className="font-label text-label-sm uppercase text-dark-primary shrink-0">
                        {dl.accessUsed}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* NOTIFICATIONS */}
        {section === 'notifications' && (
          <section className="flex flex-col gap-gutter-md">
            <div className="flex items-center justify-between">
              <h1 className="font-headline text-headline-md text-dark-on-surface">Notifications</h1>
              <button
                type="button"
                onClick={async () => {
                  await api.markNotificationsRead();
                  await loadDashboard();
                  window.dispatchEvent(new CustomEvent('cinastar:notifications-sync'));
                }}
                className="px-3 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-md hover:border-dark-primary"
              >
                Mark All Read
              </button>
            </div>
            {!dashboard?.notifications.length ? (
              <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-xl text-center text-dark-on-surface-variant">
                No notifications yet.
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {dashboard.notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`rounded-md border p-gutter-sm flex flex-col gap-1 ${
                      n.isRead
                        ? 'bg-dark-surface-container-low border-dark-outline-variant'
                        : 'bg-dark-surface-container border-dark-primary/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-title text-title-sm text-dark-on-surface">{n.title}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-label text-label-sm text-dark-on-surface-variant uppercase">
                          {n.category} · {n.createdAt.slice(0, 16).replace('T', ' ')}
                        </span>
                        {!n.isRead && (
                          <button
                            type="button"
                            onClick={async () => {
                              await api.markSingleNotificationRead(n.id);
                              await loadDashboard();
                              window.dispatchEvent(new CustomEvent('cinastar:notifications-sync'));
                            }}
                            className="px-2 py-0.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-[10px] hover:border-dark-primary"
                          >
                            Mark Read
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            await api.deleteUserNotification(n.id);
                            await loadDashboard();
                            window.dispatchEvent(new CustomEvent('cinastar:notifications-sync'));
                          }}
                          className="px-2 py-0.5 rounded bg-dark-error-container text-dark-on-error-container font-label text-[10px]"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                    <p className="font-body text-body-sm text-dark-on-surface-variant">{n.message}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* SUPPORT TICKETS & TITLE REQUESTS */}
        {section === 'requests' && (
          <section className="flex flex-col gap-gutter-lg">
            <h1 className="font-headline text-headline-md text-dark-on-surface">
              Support Tickets &amp; Catalog Requests
            </h1>
            <form
              onSubmit={handleSubmitTicket}
              className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md text-dark-on-surface">Submission Type</span>
                  <select
                    value={reqType}
                    onChange={(e) => setReqType(e.target.value as 'title_request' | 'support')}
                    className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-md text-dark-on-surface"
                  >
                    <option value="title_request">Request New Movie / Series</option>
                    <option value="support">Account / Billing Support Ticket</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md text-dark-on-surface">Title or Subject</span>
                  <input
                    type="text"
                    required
                    value={reqSubject}
                    onChange={(e) => setReqSubject(e.target.value)}
                    placeholder="e.g. Requesting Monsoon Noir 4K"
                    className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-md text-dark-on-surface"
                  />
                </label>
              </div>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-dark-on-surface">Details</span>
                <textarea
                  rows={3}
                  required
                  value={reqNotes}
                  onChange={(e) => setReqNotes(e.target.value)}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-md text-dark-on-surface"
                />
              </label>
              <button
                type="submit"
                className="self-end px-gutter-lg py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md"
              >
                Submit
              </button>
            </form>

            <div className="flex flex-col gap-2">
              {dashboard?.tickets.map((t) => (
                <div
                  key={t.id}
                  className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-title text-title-sm text-dark-on-surface">{t.subject}</span>
                    <span className="font-label text-label-sm uppercase text-dark-primary">{t.status}</span>
                  </div>
                  <p className="font-body text-body-sm text-dark-on-surface-variant">{t.message}</p>
                  {t.adminReply && (
                    <div className="mt-2 rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-2 text-body-sm">
                      <span className="font-label text-dark-primary">Admin Reply: </span>
                      {t.adminReply}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* PREFERENCES & AVATAR */}
        {section === 'preferences' && (
          <section className="flex flex-col gap-gutter-lg">
            <h1 className="font-headline text-headline-md text-dark-on-surface">Profile &amp; Playback Preferences</h1>

            <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex items-center justify-between gap-gutter-md">
              <div className="flex items-center gap-gutter-sm">
                {currentUser.avatarUrl ? (
                  <img
                    src={currentUser.avatarUrl}
                    alt={currentUser.fullName}
                    className="w-12 h-12 rounded-full object-cover border border-dark-outline-variant"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-dark-primary-container text-dark-on-primary-container flex items-center justify-center font-title">
                    {currentUser.fullName.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div>
                  <div className="font-title text-title-md text-dark-on-surface">{currentUser.fullName}</div>
                  <div className="font-body text-body-sm text-dark-on-surface-variant">{currentUser.email}</div>
                </div>
              </div>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => handleUploadAvatar(e.target.files?.[0])}
              />
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                className="px-3 py-2 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-md"
              >
                Upload Avatar
              </button>
            </div>

            <form
              onSubmit={handleSavePreferences}
              className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm"
            >
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-dark-on-surface">Display Name</span>
                <input
                  type="text"
                  required
                  value={prefName}
                  onChange={(e) => setPrefName(e.target.value)}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-md text-dark-on-surface"
                />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md text-dark-on-surface">Preferred Quality</span>
                  <select
                    value={prefQuality}
                    onChange={(e) => setPrefQuality(e.target.value as '4K UHD' | '1080p FHD' | '720p HD')}
                    className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-md text-dark-on-surface"
                  >
                    <option value="4K UHD">4K UHD</option>
                    <option value="1080p FHD">1080p FHD</option>
                    <option value="720p HD">720p HD</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md text-dark-on-surface">Preferred Audio</span>
                  <select
                    value={prefAudio}
                    onChange={(e) => setPrefAudio(e.target.value)}
                    className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-md text-dark-on-surface"
                  >
                    <option value="Original">Original</option>
                    <option value="English">English</option>
                    <option value="Hindi">Hindi</option>
                  </select>
                </label>
              </div>
              <label className="flex items-center gap-2 pt-1">
                <input type="checkbox" checked={prefSubs} onChange={(e) => setPrefSubs(e.target.checked)} />
                <span className="font-body text-body-sm text-dark-on-surface">Enable subtitles by default</span>
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={prefAutoplay} onChange={(e) => setPrefAutoplay(e.target.checked)} />
                <span className="font-body text-body-sm text-dark-on-surface">Autoplay next web series episode</span>
              </label>
              <button
                type="submit"
                className="self-end px-gutter-lg py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md"
              >
                Save Preferences
              </button>
            </form>
          </section>
        )}

            {/* SECURITY, SESSIONS & ROLE LIMITS */}
        {section === 'access' && (
          <section className="flex flex-col gap-gutter-lg">
            <h1 className="font-headline text-headline-md text-dark-on-surface">
              Security, Sessions &amp; Two-Factor Authentication
            </h1>

            <form
              onSubmit={handlePasswordChange}
              className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm"
            >
              <div>
                <h2 className="font-title text-title-md text-dark-on-surface">Change Account Password</h2>
                <p className="font-body text-body-sm text-dark-on-surface-variant">
                  Updating your password automatically signs out all other active devices and Remember Me tokens.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">Current Password</span>
                  <PasswordInput
                    required
                    value={curPassword}
                    onChange={(e) => setCurPassword(e.target.value)}
                    inputClassName="w-full rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-md text-dark-on-surface focus:border-dark-primary focus:outline-none"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">New Password (min 8 chars)</span>
                  <PasswordInput
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    inputClassName="w-full rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-md text-dark-on-surface focus:border-dark-primary focus:outline-none"
                  />
                </label>
              </div>
              <button
                type="submit"
                className="self-end px-gutter-lg py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md"
              >
                Update Password
              </button>
            </form>

            {/* TOTP Multi-Factor Authentication */}
            <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-title text-title-md text-dark-on-surface">
                    Two-Factor Authentication (Authenticator App)
                  </h2>
                  <p className="font-body text-body-sm text-dark-on-surface-variant">
                    Protect {currentUser.role === 'super_admin' ? 'Super Admin privileges and ' : ''}your wallet with RFC-6238 TOTP codes.
                  </p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded font-label text-label-sm uppercase ${
                    currentUser.mfaEnabled
                      ? 'bg-dark-primary-container text-dark-on-primary-container'
                      : 'bg-dark-surface-container-lowest border border-dark-outline-variant text-dark-on-surface-variant'
                  }`}
                >
                  {currentUser.mfaEnabled ? '2FA Enabled' : '2FA Disabled'}
                </span>
              </div>

              {mfaBackupCodes && mfaBackupCodes.length > 0 && (
                <div className="rounded bg-dark-primary-container/20 border border-dark-primary/40 p-gutter-sm flex flex-col gap-2">
                  <div className="font-label text-label-md text-dark-primary">
                    Save Your One-Time Backup Recovery Codes
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-body-sm tabular-nums">
                    {mfaBackupCodes.map((code) => (
                      <div key={code} className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2 py-1 text-center">
                        {code}
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setMfaBackupCodes(null)}
                    className="self-end font-label text-label-sm text-dark-on-surface-variant hover:text-dark-primary"
                  >
                    Dismiss Backup Codes
                  </button>
                </div>
              )}

              {!currentUser.mfaEnabled ? (
                !mfaSetup ? (
                  <div>
                    <button
                      type="button"
                      disabled={mfaBusy}
                      onClick={async () => {
                        setMfaBusy(true);
                        try {
                          const res = await api.setupMfa();
                          setMfaSetup(res.setup);
                          setMfaVerifyCode('');
                        } catch (err) {
                          showToast(err instanceof Error ? err.message : 'Unable to start 2FA setup.', true);
                        } finally {
                          setMfaBusy(false);
                        }
                      }}
                      className="px-4 py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md disabled:opacity-50"
                    >
                      {mfaBusy ? 'Generating Secret...' : 'Setup Authenticator 2FA'}
                    </button>
                  </div>
                ) : (
                  <div className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-gutter-sm flex flex-col gap-3">
                    <div className="font-body text-body-sm text-dark-on-surface-variant">
                      Add this key to Google Authenticator, Authy, or 1Password, then enter a 6-digit code to activate:
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-body-sm">
                      <div className="rounded bg-dark-surface-container border border-dark-outline-variant p-2">
                        <div className="font-label text-label-sm text-dark-on-surface-variant">Manual Secret Key</div>
                        <div className="font-mono text-dark-primary break-all select-all">{mfaSetup.secret}</div>
                      </div>
                      <div className="rounded bg-dark-surface-container border border-dark-outline-variant p-2">
                        <div className="font-label text-label-sm text-dark-on-surface-variant">Authenticator URI</div>
                        <div className="font-mono text-label-sm text-dark-on-surface truncate select-all">
                          {mfaSetup.otpauthUrl}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={mfaVerifyCode}
                        onChange={(e) => setMfaVerifyCode(e.target.value)}
                        placeholder="Enter 6-digit code"
                        className="rounded bg-dark-surface-container border border-dark-outline-variant px-3 py-2 font-mono text-body-md tracking-widest"
                      />
                      <button
                        type="button"
                        disabled={mfaBusy || !mfaVerifyCode.trim()}
                        onClick={async () => {
                          setMfaBusy(true);
                          try {
                            const res = await api.enableMfa(mfaVerifyCode.trim());
                            onUserUpdated(res.user);
                            setMfaBackupCodes(res.backupCodes);
                            setMfaSetup(null);
                            setMfaVerifyCode('');
                            showToast('Two-Factor Authentication enabled.');
                          } catch (err) {
                            showToast(err instanceof Error ? err.message : 'Invalid TOTP code.', true);
                          } finally {
                            setMfaBusy(false);
                          }
                        }}
                        className="px-4 py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md disabled:opacity-50"
                      >
                        Enable 2FA
                      </button>
                      <button
                        type="button"
                        onClick={() => setMfaSetup(null)}
                        className="px-3 py-2 rounded bg-dark-surface-container border border-dark-outline-variant font-label text-label-md"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )
              ) : (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setMfaBusy(true);
                    try {
                      const res = await api.disableMfa(disableMfaPassword, disableMfaCode.trim());
                      onUserUpdated(res.user);
                      setDisableMfaPassword('');
                      setDisableMfaCode('');
                      showToast('Two-Factor Authentication disabled.');
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : 'Unable to disable 2FA.', true);
                    } finally {
                      setMfaBusy(false);
                    }
                  }}
                  className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end"
                >
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-sm">Current Password</span>
                    <PasswordInput
                      required
                      value={disableMfaPassword}
                      onChange={(e) => setDisableMfaPassword(e.target.value)}
                      inputClassName="w-full rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm text-dark-on-surface focus:border-dark-primary focus:outline-none"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-sm">TOTP / Backup Code</span>
                    <input
                      type="text"
                      required
                      value={disableMfaCode}
                      onChange={(e) => setDisableMfaCode(e.target.value)}
                      placeholder="123456"
                      className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm font-mono"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={mfaBusy}
                    className="min-h-[38px] px-4 py-2 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm disabled:opacity-50"
                  >
                    Disable 2FA
                  </button>
                </form>
              )}
            </div>

            <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-title text-title-md text-dark-on-surface">Active Devices &amp; Persistent Sessions</h2>
                {(dashboard?.sessions?.length || 0) > 1 && (
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await api.revokeOtherSessions();
                      await loadDashboard();
                      showToast(`Signed out ${res.revokedCount} other session(s).`);
                    }}
                    className="px-3 py-1 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
                  >
                    Sign Out All Other Devices
                  </button>
                )}
              </div>
              {dashboard?.sessions.map((s) => (
                <div
                  key={s.id}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-2.5 flex items-center justify-between gap-2 text-body-sm"
                >
                  <div className="min-w-0">
                    <div className="font-label text-dark-on-surface flex flex-wrap items-center gap-2">
                      <span>{s.deviceLabel || 'Browser Session'}</span>
                      <span className="text-label-sm text-dark-primary">
                        {s.rememberMe ? 'Remember Me (30d)' : 'Session Only'}
                      </span>
                      {s.id === currentUser.currentSessionId && (
                        <span className="text-label-sm text-emerald-400">(Current Device)</span>
                      )}
                    </div>
                    <div className="text-dark-on-surface-variant truncate tabular-nums">
                      IP: {s.ipAddress} · Last Active: {(s.lastActiveAt || s.createdAt).slice(0, 16).replace('T', ' ')} UTC · {s.userAgent}
                    </div>
                  </div>
                  {s.id !== currentUser.currentSessionId && (
                    <button
                      type="button"
                      onClick={async () => {
                        await api.revokeSession(s.id);
                        await loadDashboard();
                        showToast('Session revoked.');
                      }}
                      className="px-2.5 py-1 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm shrink-0"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-2">
              <h2 className="font-title text-title-md text-dark-on-surface">Recent Sign-In Activity</h2>
              {dashboard?.loginHistory.map((log, i) => (
                <div
                  key={`${log.attemptedAt}-${i}`}
                  className="flex items-center justify-between text-body-sm border-b border-dark-outline-variant/50 py-1.5"
                >
                  <span className="text-dark-on-surface-variant truncate tabular-nums">
                    {log.attemptedAt.slice(0, 19).replace('T', ' ')} UTC · {log.ipAddress}
                  </span>
                  <span className={log.wasSuccessful ? 'text-dark-primary font-label' : 'text-dark-error font-label'}>
                    {log.wasSuccessful ? 'Success' : 'Failed'}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Deposit Receipt Modal */}
        {activeReceipt && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Deposit receipt"
            onClick={(e) => {
              if (e.target === e.currentTarget) setActiveReceipt(null);
            }}
            className="fixed inset-0 z-50 bg-dark-surface-container-lowest/90 backdrop-blur-sm flex items-center justify-center p-gutter-md"
          >
            <div className="max-w-md w-full bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-lg flex flex-col gap-gutter-sm">
              <div className="flex items-center justify-between gap-2 border-b border-dark-outline-variant pb-2">
                <div>
                  <span className="font-label text-label-sm text-dark-primary">{activeReceipt.siteName} Payment Receipt</span>
                  <h3 className="font-title text-title-md text-dark-on-surface tabular-nums">{activeReceipt.receiptNumber}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveReceipt(null)}
                  className="w-8 h-8 rounded bg-dark-surface-container-high border border-dark-outline-variant flex items-center justify-center"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">close</span>
                </button>
              </div>
              <div className="grid grid-cols-2 gap-y-1.5 text-body-sm tabular-nums">
                <span className="text-dark-on-surface-variant">Reference:</span>
                <span className="text-right font-mono">{activeReceipt.referenceCode}</span>
                <span className="text-dark-on-surface-variant">Status:</span>
                <span className="text-right uppercase font-label text-dark-primary">{activeReceipt.status}</span>
                <span className="text-dark-on-surface-variant">Method:</span>
                <span className="text-right">{activeReceipt.methodDisplayName}</span>
                <span className="text-dark-on-surface-variant">Submitted:</span>
                <span className="text-right">
                  {activeReceipt.originalCurrency} {activeReceipt.originalAmount.toFixed(2)}
                </span>
                <span className="text-dark-on-surface-variant">Fee:</span>
                <span className="text-right">${activeReceipt.feeAmountUsd.toFixed(2)} USD</span>
                <span className="text-dark-on-surface-variant">Net Credit:</span>
                <span className="text-right font-label text-dark-primary">${activeReceipt.netCreditedUsd.toFixed(2)} USD</span>
                <span className="text-dark-on-surface-variant">Issued:</span>
                <span className="text-right">{activeReceipt.issuedAt.slice(0, 19).replace('T', ' ')} UTC</span>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-dark-outline-variant">
                <a
                  href={`/api/wallet/receipt/${encodeURIComponent(activeReceipt.referenceCode)}?format=html`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
                >
                  Printable HTML
                </a>
                <button
                  type="button"
                  onClick={() => {
                    const blob = new Blob([JSON.stringify(activeReceipt, null, 2)], { type: 'application/json' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `${activeReceipt.receiptNumber}.json`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="px-3 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
                >
                  Download JSON
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile user panel bar"
        className="lg:hidden fixed bottom-0 inset-x-0 h-14 bg-dark-surface-container-low/95 border-t border-dark-outline-variant backdrop-blur-md flex items-center justify-around z-30"
      >
        {mobileBottomTabs.map((t) => {
          const active = section === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onChangeSection(t.id)}
              className={`flex flex-col items-center justify-center flex-1 h-full ${
                active ? 'text-dark-primary' : 'text-dark-on-surface-variant'
              }`}
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                {t.icon}
              </span>
              <span className="font-label text-label-sm">{t.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
