import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, formatCurrencyAmount } from '../api/client';
import {
  AuthUser,
  CurrencyContextPayload,
  PaymentMethodConfig,
  PaymentMethodType,
  PlanPriceQuote,
  PromotionalOffer,
  SubscriptionPlan,
  SupportedCurrencyCode,
} from '../types/platform';
import { OfferCountdown } from './OfferCountdown';
import { trackCinaStarEvent } from '../utils/analytics';

interface SubscriptionModalProps {
  open: boolean;
  plans: SubscriptionPlan[];
  offers?: PromotionalOffer[];
  serverNow?: string;
  currentUser: AuthUser | null;
  currencyContext?: CurrencyContextPayload | null;
  initialOfferId?: string | null;
  onClose: () => void;
  onRequireAuth: () => void;
  onOpenWalletTopUp: () => void;
  onUserUpdated: (user: AuthUser) => void;
  onOffersRefresh?: () => Promise<void> | void;
}

function makeKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `sub-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function offerDiscountSummary(offer: PromotionalOffer): string {
  if (offer.discountType === 'percentage') return `${offer.discountValue}% OFF`;
  if (offer.discountType === 'fixed') return `$${offer.discountValue.toFixed(2)} OFF`;
  return `Intro Price $${offer.discountValue.toFixed(2)}`;
}

export const SubscriptionModal: React.FC<SubscriptionModalProps> = ({
  open,
  plans,
  offers = [],
  serverNow: propServerNow,
  currentUser,
  currencyContext = null,
  initialOfferId = null,
  onClose,
  onRequireAuth,
  onOpenWalletTopUp,
  onUserUpdated,
  onOffersRefresh,
}) => {
  const [liveOffers, setLiveOffers] = useState<PromotionalOffer[]>(offers);
  const [livePlans, setLivePlans] = useState<SubscriptionPlan[]>(plans);
  const [serverNow, setServerNow] = useState<string | undefined>(propServerNow);
  const [selectedOfferId, setSelectedOfferId] = useState<string | null>(initialOfferId);
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState('');
  const [quotesByPlan, setQuotesByPlan] = useState<Record<number, PlanPriceQuote>>({});
  const [quoteError, setQuoteError] = useState<string | null>(null);

  const [checkoutMode, setCheckoutMode] = useState<'wallet' | 'gateway'>('wallet');
  const [gatewayMethod, setGatewayMethod] = useState<PaymentMethodType>('binance_pay');
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodConfig[]>([]);
  const [binanceConfigured, setBinanceConfigured] = useState(false);
  const [txReference, setTxReference] = useState('');
  const [proofUrl, setProofUrl] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => makeKey());
  const [pendingGatewayPlan, setPendingGatewayPlan] = useState<SubscriptionPlan | null>(null);
  const [gatewayResult, setGatewayResult] = useState<{
    referenceCode: string;
    checkoutUrl?: string | null;
    message: string;
  } | null>(null);

  const [busyPlanId, setBusyPlanId] = useState<number | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const proofInputRef = useRef<HTMLInputElement>(null);

  const activeCurrency: SupportedCurrencyCode =
    currentUser?.preferredCurrency || currencyContext?.suggestedCurrency || 'USD';

  const refreshPricingState = useCallback(async () => {
    try {
      const res = await api.getActiveOffers('pricing');
      setLiveOffers(res.offers || []);
      if (res.plans?.length) setLivePlans(res.plans);
      setServerNow(res.serverNow);
    } catch {
      setLiveOffers(offers);
      setLivePlans(plans);
      setServerNow(propServerNow);
    }
    if (currentUser) {
      try {
        const dash = await api.getUserDashboard();
        setPaymentMethods(dash.paymentMethods || []);
        setBinanceConfigured(Boolean(dash.binanceConfigured));
      } catch {
        // optional gateway preload
      }
    }
  }, [currentUser, offers, plans, propServerNow]);

  useEffect(() => {
    setLiveOffers(offers);
    setLivePlans(plans);
    setServerNow(propServerNow);
  }, [offers, plans, propServerNow]);

  useEffect(() => {
    if (!open) return;
    trackCinaStarEvent('subscription_plan_view', {
      offer_selected: Boolean(initialOfferId),
    });
    setFeedback(null);
    setGatewayResult(null);
    setPendingGatewayPlan(null);
    if (initialOfferId !== undefined) setSelectedOfferId(initialOfferId);
    void refreshPricingState();
  }, [open, initialOfferId, refreshPricingState]);

  const visiblePlans = useMemo(
    () => (livePlans.length ? livePlans : plans).filter((p) => p.isActive && p.isVisible !== false),
    [livePlans, plans],
  );

  const refreshQuotes = useCallback(
    async (nextCoupon: string, nextOfferId: string | null) => {
      if (!visiblePlans.length) return;
      setQuoting(true);
      setQuoteError(null);
      try {
        const entries = await Promise.all(
          visiblePlans.map(async (plan) => {
            const res = await api.quoteSubscription({
              planId: plan.id,
              offerId: nextOfferId,
              couponCode: nextCoupon || null,
            });
            return [plan.id, res.quote] as const;
          }),
        );
        const map: Record<number, PlanPriceQuote> = {};
        let firstCouponErr: string | null = null;
        for (const [id, q] of entries) {
          map[id] = q;
          if (!firstCouponErr && q.couponError) firstCouponErr = q.couponError;
        }
        setQuotesByPlan(map);
        if (nextCoupon && firstCouponErr) {
          setQuoteError(firstCouponErr);
        }
      } catch (err) {
        setQuoteError(err instanceof Error ? err.message : 'Unable to calculate offer pricing.');
      } finally {
        setQuoting(false);
      }
    },
    [visiblePlans],
  );

  useEffect(() => {
    if (!open || !visiblePlans.length) return;
    void refreshQuotes(appliedCoupon, selectedOfferId);
  }, [open, visiblePlans, appliedCoupon, selectedOfferId, refreshQuotes]);

  if (!open) return null;

  const handleApplyCoupon = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = couponInput.trim().toUpperCase();
    setAppliedCoupon(cleaned);
    void refreshQuotes(cleaned, selectedOfferId);
  };

  const handleClearCoupon = () => {
    setCouponInput('');
    setAppliedCoupon('');
    setQuoteError(null);
    void refreshQuotes('', selectedOfferId);
  };

  const handleWalletPurchase = async (plan: SubscriptionPlan) => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setBusyPlanId(plan.id);
    setFeedback(null);
    try {
      const quote = quotesByPlan[plan.id];
      const offerToUse = quote?.appliedOffer?.id || selectedOfferId || null;
      const res = await api.purchaseSubscription(plan.id, offerToUse, appliedCoupon || null);
      onUserUpdated(res.user);
      trackCinaStarEvent('subscription_purchase', {
        plan_name: plan.name,
        currency: 'USD',
        value: Number((res.quote?.finalPriceUsd ?? plan.price).toFixed(2)),
      });
      setFeedback({
        ok: true,
        text: `Activated ${plan.name} at $${(res.quote?.finalPriceUsd ?? plan.price).toFixed(2)} USD. Premium streaming is now active.`,
      });
      await refreshPricingState();
      await onOffersRefresh?.();
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to activate plan.',
      });
    } finally {
      setBusyPlanId(null);
    }
  };

  const handleGatewayCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !pendingGatewayPlan) {
      onRequireAuth();
      return;
    }
    setBusyPlanId(pendingGatewayPlan.id);
    setFeedback(null);
    setGatewayResult(null);
    try {
      const quote = quotesByPlan[pendingGatewayPlan.id];
      const offerToUse = quote?.appliedOffer?.id || selectedOfferId || null;
      const res = await api.checkoutSubscriptionGateway({
        planId: pendingGatewayPlan.id,
        methodType: gatewayMethod,
        offerId: offerToUse,
        couponCode: appliedCoupon || null,
        txReference: gatewayMethod === 'binance_pay' ? undefined : txReference.trim(),
        proofUrl,
        idempotencyKey,
      });
      setIdempotencyKey(makeKey());
      setTxReference('');
      setProofUrl(null);
      setGatewayResult({
        referenceCode: res.transaction.referenceCode,
        checkoutUrl: res.checkoutUrl,
        message:
          gatewayMethod === 'binance_pay'
            ? 'Binance Pay checkout created. Subscription activates automatically once payment webhook verifies.'
            : 'Payment proof submitted (Pending Verification). Your Premium plan activates immediately upon admin verification.',
      });
      setFeedback({
        ok: true,
        text: `Order ${res.transaction.referenceCode} recorded (${res.transaction.status}).`,
      });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to submit gateway checkout.',
      });
    } finally {
      setBusyPlanId(null);
    }
  };

  const handleUploadProof = async (file: File | undefined) => {
    if (!file) return;
    try {
      const asset = await api.uploadImage(file, 'proof');
      setProofUrl(asset.url);
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : 'Receipt upload failed.' });
    }
  };

  const activeGatewayConfig = paymentMethods.find((m) => m.methodType === gatewayMethod);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="CinaStar Premium Subscription Plans"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-dark-surface-container-lowest/90 backdrop-blur-sm flex items-center justify-center p-gutter-md overflow-y-auto"
    >
      <div className="max-w-5xl w-full bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-lg flex flex-col gap-gutter-md my-auto">
        <div className="flex items-start justify-between gap-gutter-md">
          <div className="flex flex-col gap-0.5">
            <span className="font-label text-label-sm uppercase tracking-wider text-dark-primary">
              CinaStar Membership Tiers
            </span>
            <h2 className="font-headline text-headline-md text-dark-on-surface">
              Upgrade to CinaStar Premium
            </h2>
            {currentUser && (
              <span className="font-body text-body-sm text-dark-on-surface-variant tabular-nums">
                Wallet Balance: {formatCurrencyAmount(currentUser.wallet.availableBalance, activeCurrency, currencyContext)}
                {activeCurrency !== 'USD' ? ` ($${currentUser.wallet.availableBalance.toFixed(2)} USD)` : ' USD'}
              </span>
            )}
          </div>
          <button
            type="button"
            aria-label="Close plans"
            onClick={onClose}
            className="w-8 h-8 rounded bg-dark-surface-container-high border border-dark-outline-variant text-dark-on-surface flex items-center justify-center"
          >
            <span className="material-symbols-outlined text-title-md" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        {/* Active Promotional Offers Spotlight */}
        {liveOffers.length > 0 && (
          <div className="rounded-lg bg-dark-surface-container-low border border-[#F5C518]/35 p-gutter-md flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-title-md text-[#F5C518]" aria-hidden="true">
                  local_offer
                </span>
                <span className="font-title text-title-sm text-dark-on-surface">
                  Live Promotional Offers
                </span>
              </div>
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
              {liveOffers.map((offer) => {
                const isSelected = selectedOfferId === offer.id;
                return (
                  <button
                    key={offer.id}
                    type="button"
                    onClick={() => setSelectedOfferId(isSelected ? null : offer.id)}
                    className={`text-left rounded-md border p-3 flex flex-col gap-2 transition-colors ${
                      isSelected
                        ? 'border-[#F5C518] bg-[#F5C518]/10'
                        : 'border-dark-outline-variant bg-dark-surface-container-lowest hover:border-[#F5C518]/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-title text-title-sm text-dark-on-surface truncate">
                          {offer.title}
                        </div>
                        <div className="font-body text-body-sm text-dark-on-surface-variant line-clamp-1">
                          {offer.description}
                        </div>
                      </div>
                      <span className="font-label text-label-sm text-[#F5C518] whitespace-nowrap shrink-0">
                        {offerDiscountSummary(offer)}
                      </span>
                    </div>
                    {offer.showCountdown && (
                      <OfferCountdown
                        expiresAt={offer.expiresAt}
                        serverNow={serverNow}
                        compact={true}
                        onExpired={() => {
                          void refreshPricingState();
                          void onOffersRefresh?.();
                        }}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Coupon & Checkout Mode Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-dark-surface-container-lowest border border-dark-outline-variant p-3">
          <form onSubmit={handleApplyCoupon} className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
            <input
              type="text"
              value={couponInput}
              onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
              placeholder="Enter promo / coupon code (e.g. CINASTAR20)"
              aria-label="Coupon code"
              className="flex-1 min-w-[180px] rounded bg-dark-surface-container border border-dark-outline-variant px-3 py-1.5 font-mono text-body-sm text-dark-on-surface uppercase"
            />
            <button
              type="submit"
              disabled={quoting}
              className="px-3.5 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm whitespace-nowrap"
            >
              {quoting ? 'Checking...' : 'Apply Code'}
            </button>
            {appliedCoupon && (
              <button
                type="button"
                onClick={handleClearCoupon}
                className="px-2.5 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
              >
                Clear ({appliedCoupon})
              </button>
            )}
          </form>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setCheckoutMode('wallet');
                setPendingGatewayPlan(null);
              }}
              className={`px-3 py-1.5 rounded font-label text-label-sm border ${
                checkoutMode === 'wallet'
                  ? 'bg-dark-primary text-dark-on-primary border-dark-primary'
                  : 'bg-dark-surface-container border-dark-outline-variant text-dark-on-surface-variant'
              }`}
            >
              Pay via Wallet
            </button>
            <button
              type="button"
              onClick={() => setCheckoutMode('gateway')}
              className={`px-3 py-1.5 rounded font-label text-label-sm border ${
                checkoutMode === 'gateway'
                  ? 'bg-dark-primary text-dark-on-primary border-dark-primary'
                  : 'bg-dark-surface-container border-dark-outline-variant text-dark-on-surface-variant'
              }`}
            >
              Direct Gateway / Bank
            </button>
          </div>
        </div>

        {quoteError && (
          <div className="rounded px-3 py-2 bg-dark-error-container text-dark-on-error-container font-body text-body-sm">
            {quoteError}
          </div>
        )}

        {feedback && (
          <div
            className={`rounded px-gutter-sm py-2 flex items-center justify-between gap-gutter-sm font-body text-body-sm ${
              feedback.ok
                ? 'bg-dark-primary-container/30 border border-dark-primary/40 text-dark-on-surface'
                : 'bg-dark-error-container text-dark-on-error-container'
            }`}
          >
            <span>{feedback.text}</span>
            {!feedback.ok && currentUser && (
              <button
                type="button"
                onClick={onOpenWalletTopUp}
                className="px-2.5 py-1 rounded bg-dark-surface-container-lowest text-dark-primary font-label text-label-sm whitespace-nowrap shrink-0"
              >
                Top Up Wallet
              </button>
            )}
          </div>
        )}

        {gatewayResult && (
          <div className="rounded-md bg-dark-primary-container/20 border border-dark-primary/40 p-3 flex flex-wrap items-center justify-between gap-2 text-body-sm">
            <span>{gatewayResult.message}</span>
            {gatewayResult.checkoutUrl && (
              <a
                href={gatewayResult.checkoutUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm whitespace-nowrap"
              >
                Open Binance Pay Checkout
              </a>
            )}
          </div>
        )}

        {/* Plan Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
          {visiblePlans.map((plan) => {
            const quote = quotesByPlan[plan.id];
            const baselineFinal = Math.round(plan.price * (1 - plan.discountPercent / 100) * 100) / 100;
            const finalPrice = quote ? quote.finalPriceUsd : baselineFinal;
            const hasDiscount = finalPrice < plan.price;
            const isActivePlan =
              currentUser?.activeSubscription?.planId === plan.id &&
              currentUser?.activeSubscription?.status === 'active';
            const totalSavings = quote ? quote.totalDiscountUsd : Math.max(0, Math.round((plan.price - finalPrice) * 100) / 100);

            return (
              <div
                key={plan.id}
                className={`rounded-lg border p-gutter-md flex flex-col justify-between gap-gutter-md ${
                  plan.isFeatured || plan.promoBadge
                    ? 'border-dark-primary bg-dark-surface-container-low'
                    : 'border-dark-outline-variant bg-dark-surface-container-lowest'
                }`}
              >
                <div className="flex flex-col gap-gutter-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-title text-title-md text-dark-on-surface">{plan.name}</span>
                    {plan.promoBadge && (
                      <span className="px-2 py-0.5 rounded-sm bg-dark-primary-container text-dark-on-primary-container font-label text-label-sm whitespace-nowrap">
                        {plan.promoBadge}
                      </span>
                    )}
                  </div>

                  <div className="flex items-baseline flex-wrap gap-2 pt-1 tabular-nums">
                    <span className="font-display text-headline-lg text-dark-on-surface">
                      {formatCurrencyAmount(finalPrice, activeCurrency, currencyContext)}
                    </span>
                    {hasDiscount && (
                      <span className="font-body text-body-sm text-dark-on-surface-variant line-through">
                        {formatCurrencyAmount(plan.price, activeCurrency, currencyContext)}
                      </span>
                    )}
                    <span className="font-body text-body-sm text-dark-on-surface-variant">
                      / {plan.durationDays}d{activeCurrency !== 'USD' ? ` ($${finalPrice.toFixed(2)} USD)` : ''}
                    </span>
                  </div>

                  {quote && (quote.appliedOffer || quote.appliedCoupon) && (
                    <div className="rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-1.5 text-label-sm font-body text-dark-on-surface-variant tabular-nums flex flex-col gap-0.5">
                      {quote.appliedOffer && (
                        <div className="flex justify-between text-[#F5C518]">
                          <span className="truncate">{quote.appliedOffer.title}</span>
                          <span>-${quote.offerDiscountUsd.toFixed(2)}</span>
                        </div>
                      )}
                      {quote.appliedCoupon && (
                        <div className="flex justify-between text-emerald-400">
                          <span>Coupon {quote.appliedCoupon.code}</span>
                          <span>-${quote.couponDiscountUsd.toFixed(2)}</span>
                        </div>
                      )}
                      <div className="flex justify-between text-dark-on-surface border-t border-dark-outline-variant/60 pt-0.5">
                        <span>Total Savings</span>
                        <span>-${totalSavings.toFixed(2)} USD</span>
                      </div>
                    </div>
                  )}

                  <p className="font-body text-body-sm text-dark-on-surface-variant">{plan.description}</p>

                  <ul className="mt-1 flex flex-col gap-1.5 border-t border-dark-outline-variant pt-2">
                    <li className="flex items-center gap-1.5 font-body text-body-sm text-dark-primary">
                      <span className="material-symbols-outlined text-title-sm text-dark-primary" aria-hidden="true">
                        high_quality
                      </span>
                      <span>
                        Quality up to {plan.qualityLimit} ({(plan.allowedResolutions || ['240p', '360p', '480p', '720p', '1080p', '2160p']).slice(-1)[0]})
                      </span>
                    </li>
                    <li className="flex items-center gap-1.5 font-body text-body-sm text-dark-on-surface">
                      <span className="material-symbols-outlined text-title-sm text-dark-primary" aria-hidden="true">
                        devices
                      </span>
                      <span>Up to {plan.maxDevices} concurrent devices</span>
                    </li>
                    <li className="flex items-center gap-1.5 font-body text-body-sm text-dark-on-surface">
                      <span className="material-symbols-outlined text-title-sm text-dark-primary" aria-hidden="true">
                        download_for_offline
                      </span>
                      <span>{plan.allowDownloads !== false ? 'Offline Downloads Included' : 'Online Streaming Only'}</span>
                    </li>
                    {plan.adFree !== false && (
                      <li className="flex items-center gap-1.5 font-body text-body-sm text-dark-on-surface">
                        <span className="material-symbols-outlined text-title-sm text-dark-primary" aria-hidden="true">
                          block
                        </span>
                        <span>Ad-Free Cinema Experience</span>
                      </li>
                    )}
                    {plan.exclusiveContentAccess && (
                      <li className="flex items-center gap-1.5 font-body text-body-sm text-dark-on-surface">
                        <span className="material-symbols-outlined text-title-sm text-dark-primary" aria-hidden="true">
                          workspace_premium
                        </span>
                        <span>Exclusive Vault Releases</span>
                      </li>
                    )}
                    {plan.prioritySupport && (
                      <li className="flex items-center gap-1.5 font-body text-body-sm text-dark-on-surface">
                        <span className="material-symbols-outlined text-title-sm text-dark-primary" aria-hidden="true">
                          support_agent
                        </span>
                        <span>Priority Support Desk</span>
                      </li>
                    )}
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-center gap-1.5 font-body text-body-sm text-dark-on-surface">
                        <span className="material-symbols-outlined text-title-sm text-dark-primary" aria-hidden="true">
                          check_circle
                        </span>
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {checkoutMode === 'wallet' ? (
                  <button
                    type="button"
                    disabled={busyPlanId === plan.id || isActivePlan}
                    onClick={() => handleWalletPurchase(plan)}
                    className="min-h-[44px] w-full rounded bg-dark-primary text-dark-on-primary hover:bg-dark-primary-container hover:text-dark-on-primary-container font-label text-label-md disabled:opacity-60 tabular-nums"
                  >
                    {isActivePlan
                      ? 'Current Active Plan'
                      : busyPlanId === plan.id
                        ? 'Activating...'
                        : currentUser
                          ? `Pay ${formatCurrencyAmount(finalPrice, activeCurrency, currencyContext)} via Wallet`
                          : 'Sign In to Subscribe'}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busyPlanId === plan.id}
                    onClick={() => {
                      if (!currentUser) {
                        onRequireAuth();
                        return;
                      }
                      setPendingGatewayPlan(plan);
                      setGatewayResult(null);
                    }}
                    className={`min-h-[44px] w-full rounded font-label text-label-md border ${
                      pendingGatewayPlan?.id === plan.id
                        ? 'bg-dark-primary text-dark-on-primary border-dark-primary'
                        : 'bg-dark-surface-container-high text-dark-on-surface border-dark-outline-variant hover:border-dark-primary'
                    }`}
                  >
                    {pendingGatewayPlan?.id === plan.id
                      ? 'Selected for Gateway Checkout'
                      : `Checkout ${formatCurrencyAmount(finalPrice, activeCurrency, currencyContext)} via Gateway`}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Gateway Checkout Panel */}
        {checkoutMode === 'gateway' && pendingGatewayPlan && currentUser && (
          <form
            onSubmit={handleGatewayCheckout}
            className="rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant p-gutter-md flex flex-col gap-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dark-outline-variant pb-2">
              <div>
                <span className="font-label text-label-sm text-dark-primary">Direct Plan Payment</span>
                <h3 className="font-title text-title-md text-dark-on-surface">
                  {pendingGatewayPlan.name} — $
                  {(quotesByPlan[pendingGatewayPlan.id]?.finalPriceUsd ?? pendingGatewayPlan.price).toFixed(2)} USD
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingGatewayPlan(null)}
                className="font-label text-label-sm text-dark-on-surface-variant hover:text-dark-primary"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(['binance_pay', 'bank', 'iban', 'qr'] as PaymentMethodType[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setGatewayMethod(m)}
                  className={`px-3 py-2 rounded border text-left font-label text-label-sm ${
                    gatewayMethod === m
                      ? 'bg-dark-primary text-dark-on-primary border-dark-primary'
                      : 'bg-dark-surface-container border-dark-outline-variant text-dark-on-surface'
                  }`}
                >
                  {m === 'binance_pay' ? 'Binance Pay' : m === 'iban' ? 'IBAN Transfer' : m === 'qr' ? 'QR Code' : 'Bank Transfer'}
                </button>
              ))}
            </div>

            {activeGatewayConfig && (
              <div className="rounded bg-dark-surface-container border border-dark-outline-variant p-3 text-body-sm text-dark-on-surface-variant flex flex-col gap-1">
                <span className="font-label text-dark-primary">{activeGatewayConfig.displayName}</span>
                <span>{activeGatewayConfig.instructions}</span>
                {activeGatewayConfig.accountNumber && (
                  <span className="font-mono text-dark-on-surface">Account: {activeGatewayConfig.accountNumber}</span>
                )}
                {activeGatewayConfig.iban && (
                  <span className="font-mono text-dark-on-surface">IBAN: {activeGatewayConfig.iban}</span>
                )}
              </div>
            )}

            {gatewayMethod === 'binance_pay' && !binanceConfigured && (
              <div className="rounded bg-dark-error-container text-dark-on-error-container px-3 py-2 text-body-sm">
                Binance Pay Merchant keys are not configured on this server. Choose Bank, IBAN, or QR transfer instead.
              </div>
            )}

            {gatewayMethod !== 'binance_pay' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm">Transfer Reference ID</span>
                  <input
                    type="text"
                    required
                    value={txReference}
                    onChange={(e) => setTxReference(e.target.value)}
                    placeholder="e.g. TXN-884210"
                    className="rounded bg-dark-surface-container border border-dark-outline-variant px-3 py-2 text-body-sm"
                  />
                </label>
                <div className="flex items-center gap-2">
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
                    className="px-3 py-2 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
                  >
                    {proofUrl ? 'Receipt Uploaded' : 'Upload Receipt (Optional)'}
                  </button>
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busyPlanId === pendingGatewayPlan.id || (gatewayMethod === 'binance_pay' && !binanceConfigured)}
                className="min-h-[42px] px-5 py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md disabled:opacity-50"
              >
                {busyPlanId === pendingGatewayPlan.id
                  ? 'Processing...'
                  : gatewayMethod === 'binance_pay'
                    ? 'Create Binance Pay Order'
                    : 'Submit for Verification'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
