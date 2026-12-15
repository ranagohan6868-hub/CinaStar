import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AdminOverviewPayload, api } from '../api/client';
import { AdminSection } from '../types/catalog';
import {
  AdminPromotionsOverview,
  AdminUserSubscriptionRow,
  OfferDisplayPlacement,
  OfferManualStatus,
  PaymentTransactionRecord,
  PlanBillingInterval,
  PromoCoupon,
  PromotionalOffer,
  PromotionalOfferType,
  SubscriptionPlan,
  VideoResolution,
} from '../types/platform';
import { OfferCountdown } from './OfferCountdown';

const VIDEO_RESOLUTIONS: VideoResolution[] = ['240p', '360p', '480p', '720p', '1080p', '1440p', '2160p'];
const PLACEMENTS: { id: OfferDisplayPlacement; label: string }[] = [
  { id: 'homepage', label: 'Homepage Banner' },
  { id: 'pricing', label: 'Plans & Pricing Modal' },
  { id: 'dashboard', label: 'User Dashboard' },
  { id: 'android', label: 'Android App / API' },
  { id: 'banner', label: 'Promo Strip' },
];

const OFFER_TYPES: { id: PromotionalOfferType; label: string }[] = [
  { id: 'percentage', label: 'Percentage Discount (%)' },
  { id: 'fixed', label: 'Fixed Amount Off ($)' },
  { id: 'intro_price', label: 'Introductory Offer Price ($)' },
  { id: 'limited_time', label: 'Limited-Time Flash Deal' },
  { id: 'seasonal', label: 'Seasonal Promotion' },
  { id: 'launch', label: 'New Launch Offer' },
  { id: 'custom', label: 'Custom Campaign' },
];

function toDatetimeLocalValue(iso: string | null | undefined, fallbackOffsetHours = 0): string {
  const date = iso && Number.isFinite(Date.parse(iso))
    ? new Date(Date.parse(iso))
    : new Date(Date.now() + fallbackOffsetHours * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function localInputToIso(val: string): string {
  const parsed = Date.parse(val);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : new Date().toISOString();
}

interface AdminPromotionsManagerProps {
  section: AdminSection;
  overview: AdminOverviewPayload;
  onChangeSection: (section: AdminSection) => void;
  onRefreshOverview: () => Promise<void>;
  onToast: (message: string, isError?: boolean) => void;
}

export const AdminPromotionsManager: React.FC<AdminPromotionsManagerProps> = ({
  section,
  overview,
  onChangeSection,
  onRefreshOverview,
  onToast,
}) => {
  const [promo, setPromo] = useState<AdminPromotionsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    message: string;
    danger?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);

  // Plan editor state
  const [editingPlanId, setEditingPlanId] = useState<number | null>(null);
  const [planSlug, setPlanSlug] = useState('');
  const [planName, setPlanName] = useState('');
  const [planDescription, setPlanDescription] = useState('');
  const [planPrice, setPlanPrice] = useState('14.99');
  const [planDiscount, setPlanDiscount] = useState('0');
  const [planDurationDays, setPlanDurationDays] = useState('30');
  const [planBillingInterval, setPlanBillingInterval] = useState<PlanBillingInterval>('monthly');
  const [planQuality, setPlanQuality] = useState('4K UHD');
  const [planMaxDevices, setPlanMaxDevices] = useState('3');
  const [planBadge, setPlanBadge] = useState('');
  const [planFeaturesText, setPlanFeaturesText] = useState(
    '4K UHD Streaming, Ad-Free Experience, Offline Downloads, Priority Support',
  );
  const [planResolutions, setPlanResolutions] = useState<VideoResolution[]>([...VIDEO_RESOLUTIONS]);
  const [planAllowDownloads, setPlanAllowDownloads] = useState(true);
  const [planAdFree, setPlanAdFree] = useState(true);
  const [planExclusive, setPlanExclusive] = useState(true);
  const [planPrioritySupport, setPlanPrioritySupport] = useState(false);
  const [planFeatured, setPlanFeatured] = useState(false);
  const [planVisible, setPlanVisible] = useState(true);
  const [planActive, setPlanActive] = useState(true);

  // Offer creator/editor state
  const [editingOfferId, setEditingOfferId] = useState<string | null>(null);
  const [offerTitle, setOfferTitle] = useState('');
  const [offerSlug, setOfferSlug] = useState('');
  const [offerDescription, setOfferDescription] = useState('');
  const [offerType, setOfferType] = useState<PromotionalOfferType>('limited_time');
  const [offerDiscountType, setOfferDiscountType] = useState<'percentage' | 'fixed' | 'final_price'>('percentage');
  const [offerDiscountValue, setOfferDiscountValue] = useState('25');
  const [offerOriginalPrice, setOfferOriginalPrice] = useState('');
  const [offerBannerUrl, setOfferBannerUrl] = useState('');
  const [offerPlanIds, setOfferPlanIds] = useState<number[]>([]);
  const [offerStartsAt, setOfferStartsAt] = useState(() => toDatetimeLocalValue(null, 0));
  const [offerExpiresAt, setOfferExpiresAt] = useState(() => toDatetimeLocalValue(null, 24 * 7));
  const [offerShowCountdown, setOfferShowCountdown] = useState(true);
  const [offerFeatured, setOfferFeatured] = useState(true);
  const [offerManualStatus, setOfferManualStatus] = useState<OfferManualStatus>('active');
  const [offerPlacements, setOfferPlacements] = useState<OfferDisplayPlacement[]>([
    'homepage',
    'pricing',
    'dashboard',
    'android',
  ]);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const bannerFileRef = useRef<HTMLInputElement>(null);

  // Offer filters & pagination
  const [offerSearch, setOfferSearch] = useState('');
  const [offerTypeFilter, setOfferTypeFilter] = useState<'all' | PromotionalOfferType>('all');
  const [offerStatusFilter, setOfferStatusFilter] = useState<'all' | 'active' | 'scheduled' | 'paused' | 'expired' | 'archived'>('all');
  const [offerSort, setOfferSort] = useState<'newest' | 'expiresSoon' | 'discount'>('newest');
  const [offerPage, setOfferPage] = useState(1);

  // Coupon state
  const [editingCouponId, setEditingCouponId] = useState<string | null>(null);
  const [couponCode, setCouponCode] = useState('');
  const [couponDescription, setCouponDescription] = useState('');
  const [couponDiscountType, setCouponDiscountType] = useState<'percentage' | 'fixed'>('percentage');
  const [couponDiscountValue, setCouponDiscountValue] = useState('20');
  const [couponMinUsd, setCouponMinUsd] = useState('0');
  const [couponMaxTotal, setCouponMaxTotal] = useState('');
  const [couponMaxPerUser, setCouponMaxPerUser] = useState('1');
  const [couponExpiresAt, setCouponExpiresAt] = useState(() => toDatetimeLocalValue(null, 24 * 30));
  const [couponHasExpiry, setCouponHasExpiry] = useState(true);
  const [couponPlanIds, setCouponPlanIds] = useState<number[]>([]);
  const [couponActive, setCouponActive] = useState(true);
  const [couponSearch, setCouponSearch] = useState('');

  // Subscriptions manager state
  const [subSearch, setSubSearch] = useState('');
  const [subStatusFilter, setSubStatusFilter] = useState<'all' | 'active' | 'suspended' | 'expired' | 'cancelled'>('all');
  const [subPage, setSubPage] = useState(1);
  const [grantUserId, setGrantUserId] = useState<string>('');
  const [grantPlanId, setGrantPlanId] = useState<string>('');
  const [grantDays, setGrantDays] = useState('30');

  // Transactions state
  const [txSearch, setTxSearch] = useState('');
  const [txStatusFilter, setTxStatusFilter] = useState<'all' | PaymentTransactionRecord['status']>('all');
  const [txGatewayFilter, setTxGatewayFilter] = useState<'all' | PaymentTransactionRecord['paymentGateway']>('all');
  const [txPage, setTxPage] = useState(1);

  // History sub-view state
  const [historyTab, setHistoryTab] = useState<'lifecycle' | 'redemptions'>('lifecycle');
  const [histSearch, setHistSearch] = useState('');
  const [histPage, setHistPage] = useState(1);

  const loadPromotions = async () => {
    try {
      const data = await api.adminGetPromotionsOverview();
      setPromo(data);
      if (!grantPlanId && data.plans.length > 0) setGrantPlanId(String(data.plans[0].id));
      if (!grantUserId && overview.users.length > 0) setGrantUserId(String(overview.users[0].id));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load plans & offers data.', true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPromotions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const syncAll = async () => {
    await Promise.all([loadPromotions(), onRefreshOverview()]);
  };

  const plansList = promo?.plans || overview.siteConfig.plans || [];
  const offersList = promo?.offers || [];
  const couponsList = promo?.coupons || [];
  const subsList = promo?.subscriptions || [];
  const txList = promo?.paymentTransactions || [];
  const historyList = promo?.subscriptionHistory || [];
  const redemptionsList = promo?.offerRedemptions || [];

  const subTabs: { id: AdminSection; label: string; badge?: number }[] = [
    { id: 'plans', label: 'Premium Plans', badge: plansList.length },
    { id: 'offers-all', label: 'Offer Management', badge: offersList.length },
    { id: 'offers-create', label: editingOfferId ? 'Edit Offer' : 'Create Offer' },
    { id: 'offers-scheduled', label: 'Scheduled', badge: offersList.filter((o) => o.computedStatus === 'scheduled').length },
    { id: 'offers-active', label: 'Active', badge: offersList.filter((o) => o.computedStatus === 'active').length },
    { id: 'offers-expired', label: 'Expired', badge: offersList.filter((o) => o.computedStatus === 'expired' || o.computedStatus === 'archived').length },
    { id: 'coupons', label: 'Coupons', badge: couponsList.length },
    { id: 'subscriptions-manager', label: 'Subscriptions', badge: subsList.filter((s) => s.status === 'active').length },
    { id: 'payment-transactions', label: 'Transactions', badge: txList.filter((t) => t.status === 'pending').length },
    { id: 'subscription-history', label: 'History & Audit', badge: historyList.length },
  ];

  // ================= PLAN HELPERS =================
  const resetPlanForm = () => {
    setEditingPlanId(null);
    setPlanSlug('');
    setPlanName('');
    setPlanDescription('');
    setPlanPrice('14.99');
    setPlanDiscount('0');
    setPlanDurationDays('30');
    setPlanBillingInterval('monthly');
    setPlanQuality('4K UHD');
    setPlanMaxDevices('3');
    setPlanBadge('');
    setPlanFeaturesText('4K UHD Streaming, Ad-Free Experience, Offline Downloads, Priority Support');
    setPlanResolutions([...VIDEO_RESOLUTIONS]);
    setPlanAllowDownloads(true);
    setPlanAdFree(true);
    setPlanExclusive(true);
    setPlanPrioritySupport(false);
    setPlanFeatured(false);
    setPlanVisible(true);
    setPlanActive(true);
  };

  const loadPlanForEdit = (p: SubscriptionPlan) => {
    setEditingPlanId(p.id);
    setPlanSlug(p.slug);
    setPlanName(p.name);
    setPlanDescription(p.description || '');
    setPlanPrice(String(p.price));
    setPlanDiscount(String(p.discountPercent));
    setPlanDurationDays(String(p.durationDays));
    setPlanBillingInterval(p.billingInterval || 'monthly');
    setPlanQuality(p.qualityLimit);
    setPlanMaxDevices(String(p.maxDevices));
    setPlanBadge(p.promoBadge || '');
    setPlanFeaturesText(p.features.join(', '));
    setPlanResolutions(p.allowedResolutions?.length ? p.allowedResolutions : [...VIDEO_RESOLUTIONS]);
    setPlanAllowDownloads(p.allowDownloads !== false);
    setPlanAdFree(p.adFree !== false);
    setPlanExclusive(p.exclusiveContentAccess !== false);
    setPlanPrioritySupport(Boolean(p.prioritySupport));
    setPlanFeatured(Boolean(p.isFeatured));
    setPlanVisible(p.isVisible !== false);
    setPlanActive(p.isActive);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.adminSavePlan({
        id: editingPlanId ?? undefined,
        slug: planSlug || undefined,
        name: planName,
        description: planDescription || `${planName} — ${planDurationDays} days ${planQuality} membership`,
        price: Number(planPrice),
        discountPercent: Number(planDiscount),
        durationDays: Number(planDurationDays),
        billingInterval: planBillingInterval,
        qualityLimit: planQuality,
        allowedResolutions: planResolutions,
        allowDownloads: planAllowDownloads,
        adFree: planAdFree,
        exclusiveContentAccess: planExclusive,
        prioritySupport: planPrioritySupport,
        isFeatured: planFeatured,
        isVisible: planVisible,
        isActive: planActive,
        maxDevices: Number(planMaxDevices) || 2,
        promoBadge: planBadge || null,
        features: planFeaturesText.split(',').map((s) => s.trim()).filter(Boolean),
      });
      resetPlanForm();
      await syncAll();
      onToast('Subscription plan saved and synchronized across CinaStar.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save plan.', true);
    }
  };

  // ================= OFFER HELPERS =================
  const resetOfferForm = () => {
    setEditingOfferId(null);
    setOfferTitle('');
    setOfferSlug('');
    setOfferDescription('');
    setOfferType('limited_time');
    setOfferDiscountType('percentage');
    setOfferDiscountValue('25');
    setOfferOriginalPrice('');
    setOfferBannerUrl('');
    setOfferPlanIds([]);
    setOfferStartsAt(toDatetimeLocalValue(null, 0));
    setOfferExpiresAt(toDatetimeLocalValue(null, 24 * 7));
    setOfferShowCountdown(true);
    setOfferFeatured(true);
    setOfferManualStatus('active');
    setOfferPlacements(['homepage', 'pricing', 'dashboard', 'android']);
  };

  const loadOfferForEdit = (o: PromotionalOffer) => {
    setEditingOfferId(o.id);
    setOfferTitle(o.title);
    setOfferSlug(o.slug);
    setOfferDescription(o.description || '');
    setOfferType(o.offerType);
    setOfferDiscountType(o.discountType);
    setOfferDiscountValue(String(o.discountValue));
    setOfferOriginalPrice(o.originalPriceUsd ? String(o.originalPriceUsd) : '');
    setOfferBannerUrl(o.bannerUrl || '');
    setOfferPlanIds(o.applicablePlanIds || []);
    setOfferStartsAt(toDatetimeLocalValue(o.startsAt));
    setOfferExpiresAt(toDatetimeLocalValue(o.expiresAt));
    setOfferShowCountdown(o.showCountdown !== false);
    setOfferFeatured(Boolean(o.isFeatured));
    setOfferManualStatus(o.manualStatus);
    setOfferPlacements(o.displayPlacements || ['homepage', 'pricing', 'dashboard', 'android']);
    onChangeSection('offers-create');
  };

  const handleUploadOfferBanner = async (file: File | undefined) => {
    if (!file) return;
    setUploadingBanner(true);
    try {
      const asset = await api.uploadImage(file, 'offers');
      setOfferBannerUrl(asset.url);
      onToast('Offer promotional banner uploaded.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Banner upload failed.', true);
    } finally {
      setUploadingBanner(false);
    }
  };

  const handleSaveOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.adminSaveOffer({
        id: editingOfferId || undefined,
        slug: offerSlug || undefined,
        title: offerTitle,
        description: offerDescription,
        offerType,
        discountType: offerDiscountType,
        discountValue: Number(offerDiscountValue),
        originalPriceUsd: offerOriginalPrice ? Number(offerOriginalPrice) : null,
        bannerUrl: offerBannerUrl.trim() || null,
        applicablePlanIds: offerPlanIds,
        startsAt: localInputToIso(offerStartsAt),
        expiresAt: localInputToIso(offerExpiresAt),
        showCountdown: offerShowCountdown,
        isFeatured: offerFeatured,
        manualStatus: offerManualStatus,
        displayPlacements: offerPlacements,
      });
      resetOfferForm();
      await syncAll();
      onChangeSection('offers-all');
      onToast('Promotional offer published and synchronized.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save promotional offer.', true);
    }
  };

  // ================= COUPON HELPERS =================
  const resetCouponForm = () => {
    setEditingCouponId(null);
    setCouponCode('');
    setCouponDescription('');
    setCouponDiscountType('percentage');
    setCouponDiscountValue('20');
    setCouponMinUsd('0');
    setCouponMaxTotal('');
    setCouponMaxPerUser('1');
    setCouponExpiresAt(toDatetimeLocalValue(null, 24 * 30));
    setCouponHasExpiry(true);
    setCouponPlanIds([]);
    setCouponActive(true);
  };

  const loadCouponForEdit = (c: PromoCoupon) => {
    setEditingCouponId(c.id);
    setCouponCode(c.code);
    setCouponDescription(c.description);
    setCouponDiscountType(c.discountType);
    setCouponDiscountValue(String(c.discountValue));
    setCouponMinUsd(String(c.minPurchaseUsd || 0));
    setCouponMaxTotal(c.maxUsesTotal ? String(c.maxUsesTotal) : '');
    setCouponMaxPerUser(c.maxUsesPerUser ? String(c.maxUsesPerUser) : '');
    setCouponHasExpiry(Boolean(c.expiresAt));
    if (c.expiresAt) setCouponExpiresAt(toDatetimeLocalValue(c.expiresAt));
    setCouponPlanIds(c.applicablePlanIds || []);
    setCouponActive(c.isActive);
  };

  const handleSaveCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.adminSaveCoupon({
        id: editingCouponId || undefined,
        code: couponCode.trim().toUpperCase(),
        description: couponDescription,
        discountType: couponDiscountType,
        discountValue: Number(couponDiscountValue),
        minPurchaseUsd: Number(couponMinUsd || 0),
        maxUsesTotal: couponMaxTotal ? Number(couponMaxTotal) : null,
        maxUsesPerUser: couponMaxPerUser ? Number(couponMaxPerUser) : null,
        expiresAt: couponHasExpiry ? localInputToIso(couponExpiresAt) : null,
        applicablePlanIds: couponPlanIds,
        isActive: couponActive,
      });
      resetCouponForm();
      await syncAll();
      onToast('Promotional coupon saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save coupon.', true);
    }
  };

  // Filtered offers list depending on active offers view
  const filteredOffers = useMemo(() => {
    const q = offerSearch.trim().toLowerCase();
    return offersList
      .filter((o) => {
        const status = o.computedStatus || o.manualStatus;
        if (section === 'offers-scheduled' && status !== 'scheduled') return false;
        if (section === 'offers-active' && status !== 'active') return false;
        if (section === 'offers-expired' && status !== 'expired' && status !== 'archived') return false;
        if (section === 'offers-all' && offerStatusFilter !== 'all' && status !== offerStatusFilter) return false;
        if (offerTypeFilter !== 'all' && o.offerType !== offerTypeFilter) return false;
        if (q && !o.title.toLowerCase().includes(q) && !o.description.toLowerCase().includes(q)) return false;
        return true;
      })
      .slice()
      .sort((a, b) => {
        if (offerSort === 'expiresSoon') return Date.parse(a.expiresAt) - Date.parse(b.expiresAt);
        if (offerSort === 'discount') return b.discountValue - a.discountValue;
        return Date.parse(b.createdAt) - Date.parse(a.createdAt);
      });
  }, [offersList, section, offerSearch, offerStatusFilter, offerTypeFilter, offerSort]);

  const PER_PAGE = 8;
  const offerTotalPages = Math.max(1, Math.ceil(filteredOffers.length / PER_PAGE));
  const pagedOffers = filteredOffers.slice((Math.min(offerPage, offerTotalPages) - 1) * PER_PAGE, Math.min(offerPage, offerTotalPages) * PER_PAGE);

  const filteredSubs = useMemo(() => {
    const q = subSearch.trim().toLowerCase();
    return subsList.filter((s) => {
      if (subStatusFilter !== 'all' && s.status !== subStatusFilter) return false;
      if (q && !s.userEmail.toLowerCase().includes(q) && !s.userName.toLowerCase().includes(q) && !s.planName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [subsList, subSearch, subStatusFilter]);
  const subTotalPages = Math.max(1, Math.ceil(filteredSubs.length / PER_PAGE));
  const pagedSubs = filteredSubs.slice((Math.min(subPage, subTotalPages) - 1) * PER_PAGE, Math.min(subPage, subTotalPages) * PER_PAGE);

  const filteredTx = useMemo(() => {
    const q = txSearch.trim().toLowerCase();
    return txList.filter((t) => {
      if (txStatusFilter !== 'all' && t.status !== txStatusFilter) return false;
      if (txGatewayFilter !== 'all' && t.paymentGateway !== txGatewayFilter) return false;
      if (
        q &&
        !t.referenceCode.toLowerCase().includes(q) &&
        !t.userEmail.toLowerCase().includes(q) &&
        !(t.planName || '').toLowerCase().includes(q) &&
        !(t.couponCode || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [txList, txSearch, txStatusFilter, txGatewayFilter]);
  const txTotalPages = Math.max(1, Math.ceil(filteredTx.length / PER_PAGE));
  const pagedTx = filteredTx.slice((Math.min(txPage, txTotalPages) - 1) * PER_PAGE, Math.min(txPage, txTotalPages) * PER_PAGE);

  const durationPresets: { label: string; days: string; interval: PlanBillingInterval }[] = [
    { label: 'Weekly (7d)', days: '7', interval: 'weekly' },
    { label: 'Monthly (30d)', days: '30', interval: 'monthly' },
    { label: 'Quarterly (90d)', days: '90', interval: 'quarterly' },
    { label: 'Half-Yearly (180d)', days: '180', interval: 'half_yearly' },
    { label: 'Yearly (365d)', days: '365', interval: 'yearly' },
    { label: 'Lifetime (100y)', days: '36500', interval: 'lifetime' },
  ];

  const renderStatusLabel = (status?: string) => {
    const st = status || 'active';
    const cls =
      st === 'active' || st === 'completed'
        ? 'text-dark-primary border-dark-primary/40 bg-dark-primary-container/25'
        : st === 'scheduled' || st === 'pending'
          ? 'text-[#F5C518] border-[#F5C518]/40 bg-[#F5C518]/10'
          : st === 'paused' || st === 'suspended'
            ? 'text-zinc-200 border-zinc-600 bg-zinc-800/70'
            : 'text-dark-on-error-container border-dark-error/40 bg-dark-error-container/70';
    return (
      <span className={`inline-block px-2 py-0.5 rounded border font-label text-label-sm uppercase ${cls}`}>
        {st}
      </span>
    );
  };

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Sub-navigation bar across all 10 Plans & Offers sections */}
      <div className="flex flex-wrap gap-1.5 bg-dark-surface-container-low p-1.5 rounded-lg border border-dark-outline-variant">
        {subTabs.map((t) => {
          const active = section === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onChangeSection(t.id)}
              className={`px-3 py-1.5 rounded font-label text-label-sm flex items-center gap-1.5 transition-colors ${
                active
                  ? 'bg-dark-primary text-dark-on-primary'
                  : 'text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container'
              }`}
            >
              <span>{t.label}</span>
              {typeof t.badge === 'number' && t.badge > 0 && (
                <span className="tabular-nums opacity-80 text-[11px]">({t.badge})</span>
              )}
            </button>
          );
        })}
      </div>

      {loading && !promo && (
        <div className="p-8 text-center text-dark-on-surface-variant">Loading Plans &amp; Offers Manager...</div>
      )}

      {/* ==================== 1. PREMIUM PLANS ==================== */}
      {section === 'plans' && (
        <div className="flex flex-col gap-gutter-lg">
          <form
            onSubmit={handleSavePlan}
            className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-title text-title-lg">
                {editingPlanId ? `Edit Plan: ${planName}` : 'Create or Update Premium Plan'}
              </h2>
              {editingPlanId && (
                <button
                  type="button"
                  onClick={resetPlanForm}
                  className="px-3 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-sm">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Plan Name</span>
                <input
                  type="text"
                  required
                  value={planName}
                  onChange={(e) => setPlanName(e.target.value)}
                  placeholder="Cinephile 4K Pro"
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Regular Price (USD)</span>
                <input
                  type="number"
                  step="0.01"
                  min={0.5}
                  required
                  value={planPrice}
                  onChange={(e) => setPlanPrice(e.target.value)}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Baseline Plan Discount (%)</span>
                <input
                  type="number"
                  min={0}
                  max={90}
                  value={planDiscount}
                  onChange={(e) => setPlanDiscount(e.target.value)}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Duration (Days)</span>
                <input
                  type="number"
                  required
                  min={1}
                  value={planDurationDays}
                  onChange={(e) => {
                    setPlanDurationDays(e.target.value);
                    setPlanBillingInterval('custom');
                  }}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Quality Tier Label</span>
                <input
                  type="text"
                  value={planQuality}
                  onChange={(e) => setPlanQuality(e.target.value)}
                  placeholder="4K UHD · HDR"
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Badge Text (Optional)</span>
                <input
                  type="text"
                  value={planBadge}
                  onChange={(e) => setPlanBadge(e.target.value)}
                  placeholder="Best Value / Launch Deal"
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-label text-label-sm text-dark-on-surface-variant mr-1">Billing Interval:</span>
              {durationPresets.map((pr) => (
                <button
                  key={pr.days}
                  type="button"
                  onClick={() => {
                    setPlanDurationDays(pr.days);
                    setPlanBillingInterval(pr.interval);
                  }}
                  className={`px-2.5 py-1 rounded font-label text-label-sm border ${
                    planDurationDays === pr.days
                      ? 'bg-dark-primary text-dark-on-primary border-dark-primary'
                      : 'bg-dark-surface-container-lowest border-dark-outline-variant text-dark-on-surface-variant'
                  }`}
                >
                  {pr.label}
                </button>
              ))}
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="font-label text-label-sm text-dark-on-surface-variant">
                Streaming &amp; Download Resolutions Unlocked
              </span>
              <div className="flex flex-wrap gap-2">
                {VIDEO_RESOLUTIONS.map((res) => {
                  const checked = planResolutions.includes(res);
                  return (
                    <label
                      key={res}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-label-sm font-label cursor-pointer ${
                        checked
                          ? 'bg-dark-primary-container text-dark-on-primary-container border-dark-primary'
                          : 'bg-dark-surface-container-lowest border-dark-outline-variant text-dark-on-surface-variant'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setPlanResolutions((prev) =>
                            prev.includes(res)
                              ? prev.length > 1
                                ? prev.filter((r) => r !== res)
                                : prev
                              : [...prev, res],
                          )
                        }
                        className="sr-only"
                      />
                      <span>{res}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-sm">
              <input
                type="text"
                value={planDescription}
                onChange={(e) => setPlanDescription(e.target.value)}
                placeholder="Short plan description shown on pricing cards"
                className="sm:col-span-2 rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
              <input
                type="number"
                min={1}
                max={10}
                value={planMaxDevices}
                onChange={(e) => setPlanMaxDevices(e.target.value)}
                placeholder="Max Devices"
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
              />
              <input
                type="text"
                value={planFeaturesText}
                onChange={(e) => setPlanFeaturesText(e.target.value)}
                placeholder="Comma-separated features"
                className="sm:col-span-3 rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </div>

            <div className="flex flex-wrap gap-4 pt-1 text-body-sm">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={planAdFree} onChange={(e) => setPlanAdFree(e.target.checked)} />
                <span>Ad-Free Viewing</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={planAllowDownloads} onChange={(e) => setPlanAllowDownloads(e.target.checked)} />
                <span>Offline Downloads</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={planExclusive} onChange={(e) => setPlanExclusive(e.target.checked)} />
                <span>Exclusive Vault Movies</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={planPrioritySupport} onChange={(e) => setPlanPrioritySupport(e.target.checked)} />
                <span>Priority Support</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={planFeatured} onChange={(e) => setPlanFeatured(e.target.checked)} />
                <span>Highlight / Featured</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={planVisible} onChange={(e) => setPlanVisible(e.target.checked)} />
                <span>Visible on Pricing</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={planActive} onChange={(e) => setPlanActive(e.target.checked)} />
                <span>Active for Checkout</span>
              </label>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                className="px-gutter-lg py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md"
              >
                {editingPlanId ? 'Update Plan' : 'Create Plan'}
              </button>
            </div>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
            {plansList.map((p) => {
              const effPrice = Math.round(p.price * (1 - p.discountPercent / 100) * 100) / 100;
              return (
                <div
                  key={p.id}
                  className={`bg-dark-surface-container rounded-lg border p-gutter-md flex flex-col justify-between gap-3 ${
                    p.isFeatured ? 'border-[#F5C518]/60' : 'border-dark-outline-variant'
                  }`}
                >
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-title text-title-md text-dark-on-surface">{p.name}</span>
                      {renderStatusLabel(p.isActive ? (p.isVisible === false ? 'hidden' : 'active') : 'disabled')}
                    </div>
                    <div className="font-display text-headline-md tabular-nums">
                      ${effPrice.toFixed(2)}
                      {p.discountPercent > 0 && (
                        <span className="ml-2 text-body-sm text-dark-on-surface-variant line-through">
                          ${p.price.toFixed(2)}
                        </span>
                      )}
                    </div>
                    <div className="text-body-sm text-dark-on-surface-variant">
                      {p.durationDays}d ({p.billingInterval || 'custom'}) · {p.qualityLimit} · {p.maxDevices} devices
                    </div>
                    <div className="text-label-sm text-dark-primary">
                      {p.adFree !== false ? 'Ad-Free' : 'Ads Enabled'} ·{' '}
                      {p.allowDownloads !== false ? 'Downloads On' : 'Stream Only'} ·{' '}
                      {p.exclusiveContentAccess !== false ? 'Exclusive Content' : 'Standard'}
                      {p.prioritySupport ? ' · Priority Support' : ''}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-2 border-t border-dark-outline-variant">
                    <button
                      type="button"
                      onClick={() => loadPlanForEdit(p)}
                      className="flex-1 py-1.5 px-2 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.adminSavePlan({ ...p, isActive: !p.isActive });
                        await syncAll();
                        onToast(`Plan "${p.name}" ${p.isActive ? 'disabled' : 'enabled'}.`);
                      }}
                      className="flex-1 py-1.5 px-2 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
                    >
                      {p.isActive ? 'Disable' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmAction({
                          title: `Delete Plan "${p.name}"?`,
                          message: 'Plans with active subscribers are protected and cannot be deleted.',
                          danger: true,
                          onConfirm: async () => {
                            await api.adminDeletePlan(p.id);
                            await syncAll();
                            onToast(`Plan "${p.name}" deleted.`);
                          },
                        })
                      }
                      className="py-1.5 px-2.5 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ==================== 2. CREATE / EDIT PROMOTIONAL OFFER ==================== */}
      {section === 'offers-create' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg">
          <form
            onSubmit={handleSaveOffer}
            className="lg:col-span-8 bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-title text-title-lg">
                {editingOfferId ? `Edit Offer: ${offerTitle}` : 'Launch New Promotional Offer'}
              </h2>
              {editingOfferId && (
                <button
                  type="button"
                  onClick={resetOfferForm}
                  className="px-3 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
                >
                  New Blank Offer
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
              <label className="flex flex-col gap-1 sm:col-span-2">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Offer Title</span>
                <input
                  type="text"
                  required
                  value={offerTitle}
                  onChange={(e) => setOfferTitle(e.target.value)}
                  placeholder="CinaStar Premiere Flash Sale — 40% Off All Plans"
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
              </label>

              <label className="flex flex-col gap-1 sm:col-span-2">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Promotional Message / Description</span>
                <textarea
                  rows={2}
                  value={offerDescription}
                  onChange={(e) => setOfferDescription(e.target.value)}
                  placeholder="Unlock ad-free 4K UHD streaming & offline downloads across web and Android before timer ends."
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Offer Campaign Type</span>
                <select
                  value={offerType}
                  onChange={(e) => setOfferType(e.target.value as PromotionalOfferType)}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                >
                  {OFFER_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Discount Calculation Mode</span>
                <select
                  value={offerDiscountType}
                  onChange={(e) => setOfferDiscountType(e.target.value as 'percentage' | 'fixed' | 'final_price')}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                >
                  <option value="percentage">Percentage Off (%)</option>
                  <option value="fixed">Fixed USD Off ($)</option>
                  <option value="final_price">Special Flat Offer Price ($)</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-dark-on-surface-variant">
                  {offerDiscountType === 'percentage'
                    ? 'Discount Percentage (%)'
                    : offerDiscountType === 'fixed'
                      ? 'Fixed Discount (USD)'
                      : 'Intro / Promotional Price (USD)'}
                </span>
                <input
                  type="number"
                  step="0.01"
                  min={0.1}
                  max={offerDiscountType === 'percentage' ? 95 : 10000}
                  required
                  value={offerDiscountValue}
                  onChange={(e) => setOfferDiscountValue(e.target.value)}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Initial Offer Status</span>
                <select
                  value={offerManualStatus}
                  onChange={(e) => setOfferManualStatus(e.target.value as OfferManualStatus)}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                >
                  <option value="active">Active (Live inside Start–Expiry window)</option>
                  <option value="scheduled">Scheduled (Auto-starts at Start Date)</option>
                  <option value="paused">Paused (Hidden from storefront)</option>
                  <option value="archived">Archived</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Start Date &amp; Time</span>
                <input
                  type="datetime-local"
                  required
                  value={offerStartsAt}
                  onChange={(e) => setOfferStartsAt(e.target.value)}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Expiry Date &amp; Time</span>
                <input
                  type="datetime-local"
                  required
                  value={offerExpiresAt}
                  onChange={(e) => setOfferExpiresAt(e.target.value)}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
                />
              </label>
            </div>

            {/* Banner Upload / URL */}
            <div className="flex flex-col gap-1.5 pt-1">
              <span className="font-label text-label-sm text-dark-on-surface-variant">
                Promotional Banner Image (Upload or URL)
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={offerBannerUrl}
                  onChange={(e) => setOfferBannerUrl(e.target.value)}
                  placeholder="/uploads/offers/... or https://..."
                  className="flex-1 min-w-[200px] rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
                <input
                  ref={bannerFileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => void handleUploadOfferBanner(e.target.files?.[0])}
                />
                <button
                  type="button"
                  disabled={uploadingBanner}
                  onClick={() => bannerFileRef.current?.click()}
                  className="px-3 py-2 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
                >
                  {uploadingBanner ? 'Uploading...' : 'Upload Banner Image'}
                </button>
              </div>
            </div>

            {/* Applicable Plans */}
            <div className="flex flex-col gap-1.5 pt-1">
              <span className="font-label text-label-sm text-dark-on-surface-variant">
                Applicable Plans (Leave all unchecked to apply to ALL active plans)
              </span>
              <div className="flex flex-wrap gap-2">
                {plansList.map((p) => {
                  const checked = offerPlanIds.includes(p.id);
                  return (
                    <label
                      key={p.id}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-label-sm font-label cursor-pointer ${
                        checked
                          ? 'bg-dark-primary-container text-dark-on-primary-container border-dark-primary'
                          : 'bg-dark-surface-container-lowest border-dark-outline-variant text-dark-on-surface-variant'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setOfferPlanIds((prev) =>
                            prev.includes(p.id) ? prev.filter((id) => id !== p.id) : [...prev, p.id],
                          )
                        }
                        className="sr-only"
                      />
                      <span>{p.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Display Placements */}
            <div className="flex flex-col gap-1.5 pt-1">
              <span className="font-label text-label-sm text-dark-on-surface-variant">
                Display Placements (Website + Android App Sync)
              </span>
              <div className="flex flex-wrap gap-2">
                {PLACEMENTS.map((pl) => {
                  const checked = offerPlacements.includes(pl.id);
                  return (
                    <label
                      key={pl.id}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-label-sm font-label cursor-pointer ${
                        checked
                          ? 'bg-dark-primary-container text-dark-on-primary-container border-dark-primary'
                          : 'bg-dark-surface-container-lowest border-dark-outline-variant text-dark-on-surface-variant'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setOfferPlacements((prev) =>
                            prev.includes(pl.id) ? prev.filter((x) => x !== pl.id) : [...prev, pl.id],
                          )
                        }
                        className="sr-only"
                      />
                      <span>{pl.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-dark-outline-variant">
              <div className="flex flex-wrap gap-4 text-body-sm">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={offerShowCountdown}
                    onChange={(e) => setOfferShowCountdown(e.target.checked)}
                  />
                  <span>Show Live Countdown Timer</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={offerFeatured}
                    onChange={(e) => setOfferFeatured(e.target.checked)}
                  />
                  <span>Feature as Primary Spotlight</span>
                </label>
              </div>
              <button
                type="submit"
                className="px-gutter-lg py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md"
              >
                {editingOfferId ? 'Save Offer Changes' : 'Publish Offer'}
              </button>
            </div>
          </form>

          {/* Live Preview Card */}
          <div className="lg:col-span-4 flex flex-col gap-3">
            <div className="bg-dark-surface-container rounded-lg border border-[#F5C518]/35 p-4 flex flex-col gap-3">
              <span className="font-label text-label-sm uppercase tracking-wider text-[#F5C518]">
                Live Storefront Offer Preview
              </span>
              {offerBannerUrl && (
                <img
                  src={offerBannerUrl}
                  alt="Offer banner preview"
                  className="w-full h-36 object-cover rounded border border-dark-outline-variant"
                />
              )}
              <div className="font-title text-title-md text-dark-on-surface">
                {offerTitle || 'Your Promotional Offer Title'}
              </div>
              <p className="font-body text-body-sm text-dark-on-surface-variant">
                {offerDescription || 'Promotional offer copy shown on Homepage, Pricing Modal, Dashboard, and Android App.'}
              </p>
              <div className="font-label text-label-md text-dark-primary tabular-nums">
                {offerDiscountType === 'percentage'
                  ? `Save ${offerDiscountValue || 0}%`
                  : offerDiscountType === 'fixed'
                    ? `Save $${Number(offerDiscountValue || 0).toFixed(2)} USD`
                    : `Special Price $${Number(offerDiscountValue || 0).toFixed(2)} USD`}
              </div>
              {offerShowCountdown && (
                <OfferCountdown
                  expiresAt={localInputToIso(offerExpiresAt)}
                  serverNow={promo?.serverNow}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== 3. OFFER LISTS (ALL / SCHEDULED / ACTIVE / EXPIRED) ==================== */}
      {(section === 'offers-all' ||
        section === 'offers-scheduled' ||
        section === 'offers-active' ||
        section === 'offers-expired') && (
        <div className="flex flex-col gap-gutter-md">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-dark-surface-container p-3 rounded-lg border border-dark-outline-variant">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <input
                type="search"
                value={offerSearch}
                onChange={(e) => {
                  setOfferSearch(e.target.value);
                  setOfferPage(1);
                }}
                placeholder="Search offers by title or description..."
                className="w-full sm:w-64 rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-1.5 text-body-sm"
              />
              <select
                value={offerTypeFilter}
                onChange={(e) => {
                  setOfferTypeFilter(e.target.value as 'all' | PromotionalOfferType);
                  setOfferPage(1);
                }}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
              >
                <option value="all">All Types</option>
                {OFFER_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
              {section === 'offers-all' && (
                <select
                  value={offerStatusFilter}
                  onChange={(e) => {
                    setOfferStatusFilter(e.target.value as typeof offerStatusFilter);
                    setOfferPage(1);
                  }}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
                >
                  <option value="all">All Statuses</option>
                  <option value="active">Active</option>
                  <option value="scheduled">Scheduled</option>
                  <option value="paused">Paused</option>
                  <option value="expired">Expired</option>
                  <option value="archived">Archived</option>
                </select>
              )}
              <select
                value={offerSort}
                onChange={(e) => setOfferSort(e.target.value as typeof offerSort)}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
              >
                <option value="newest">Sort: Newest</option>
                <option value="expiresSoon">Sort: Expiring Soon</option>
                <option value="discount">Sort: Highest Discount</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              {section === 'offers-expired' && (
                <button
                  type="button"
                  onClick={async () => {
                    const res = await api.adminArchiveExpiredOffers();
                    await syncAll();
                    onToast(`Archived ${res.archivedCount} expired offer(s).`);
                  }}
                  className="px-3 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
                >
                  Archive All Expired
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  resetOfferForm();
                  onChangeSection('offers-create');
                }}
                className="px-3 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
              >
                + Launch New Offer
              </button>
            </div>
          </div>

          {pagedOffers.length === 0 ? (
            <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-8 text-center text-dark-on-surface-variant">
              No promotional offers match this filter.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {pagedOffers.map((o) => {
                const st = o.computedStatus || o.manualStatus;
                return (
                  <div
                    key={o.id}
                    className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      {o.bannerUrl && (
                        <img
                          src={o.bannerUrl}
                          alt={o.title}
                          className="w-24 h-16 rounded object-cover border border-dark-outline-variant shrink-0"
                        />
                      )}
                      <div className="min-w-0 flex flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-title text-title-md text-dark-on-surface">{o.title}</span>
                          {renderStatusLabel(st)}
                          {o.isFeatured && (
                            <span className="font-label text-label-sm text-[#F5C518]">· Featured</span>
                          )}
                        </div>
                        <p className="font-body text-body-sm text-dark-on-surface-variant line-clamp-2">
                          {o.description}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 font-label text-label-sm text-dark-on-surface-variant tabular-nums">
                          <span className="text-dark-primary">
                            {o.discountType === 'percentage'
                              ? `${o.discountValue}% OFF`
                              : o.discountType === 'fixed'
                                ? `$${o.discountValue.toFixed(2)} OFF`
                                : `$${o.discountValue.toFixed(2)} Promo Price`}
                          </span>
                          <span>·</span>
                          <span>Window: {o.startsAt.slice(0, 16).replace('T', ' ')} → {o.expiresAt.slice(0, 16).replace('T', ' ')}</span>
                          <span>·</span>
                          <span>{o.displayPlacements.join(', ')}</span>
                        </div>
                        {o.showCountdown && st === 'active' && (
                          <div className="pt-1">
                            <OfferCountdown expiresAt={o.expiresAt} serverNow={promo?.serverNow} compact />
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => loadOfferForEdit(o)}
                        className="px-2.5 py-1.5 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
                      >
                        Edit
                      </button>
                      {o.manualStatus !== 'paused' ? (
                        <button
                          type="button"
                          onClick={async () => {
                            await api.adminSetOfferStatus(o.id, 'paused');
                            await syncAll();
                            onToast(`Paused offer "${o.title}".`);
                          }}
                          className="px-2.5 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
                        >
                          Pause
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={async () => {
                            await api.adminSetOfferStatus(o.id, 'active');
                            await syncAll();
                            onToast(`Activated offer "${o.title}".`);
                          }}
                          className="px-2.5 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
                        >
                          Resume
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          await api.adminDuplicateOffer(o.id);
                          await syncAll();
                          onToast(`Duplicated "${o.title}" as paused draft.`);
                        }}
                        className="px-2.5 py-1.5 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm"
                      >
                        Duplicate
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmAction({
                            title: `Delete Offer "${o.title}"?`,
                            message: 'This permanently removes the promotional offer campaign.',
                            danger: true,
                            onConfirm: async () => {
                              await api.adminDeleteOffer(o.id);
                              await syncAll();
                              onToast(`Deleted offer "${o.title}".`);
                            },
                          })
                        }
                        className="px-2.5 py-1.5 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {offerTotalPages > 1 && (
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                disabled={offerPage <= 1}
                onClick={() => setOfferPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1 rounded bg-dark-surface-container border border-dark-outline-variant font-label text-label-sm disabled:opacity-40"
              >
                Prev
              </button>
              <span className="font-label text-label-sm tabular-nums">
                Page {Math.min(offerPage, offerTotalPages)} of {offerTotalPages}
              </span>
              <button
                type="button"
                disabled={offerPage >= offerTotalPages}
                onClick={() => setOfferPage((p) => Math.min(offerTotalPages, p + 1))}
                className="px-3 py-1 rounded bg-dark-surface-container border border-dark-outline-variant font-label text-label-sm disabled:opacity-40"
              >
                Next
              </button>
            </div>
          )}
        </div>
      )}

      {/* ==================== 4. COUPON MANAGEMENT ==================== */}
      {section === 'coupons' && (
        <div className="flex flex-col gap-gutter-lg">
          <form
            onSubmit={handleSaveCoupon}
            className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-title text-title-lg">
                {editingCouponId ? `Edit Coupon: ${couponCode}` : 'Create Promo Coupon Code'}
              </h2>
              {editingCouponId && (
                <button
                  type="button"
                  onClick={resetCouponForm}
                  className="px-3 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-sm">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Coupon Code</span>
                <input
                  type="text"
                  required
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))}
                  placeholder="CINASTAR25"
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 font-mono text-body-sm uppercase"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Discount Type</span>
                <select
                  value={couponDiscountType}
                  onChange={(e) => setCouponDiscountType(e.target.value as 'percentage' | 'fixed')}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                >
                  <option value="percentage">Percentage (%)</option>
                  <option value="fixed">Fixed USD ($)</option>
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Discount Value</span>
                <input
                  type="number"
                  step="0.01"
                  min={0.1}
                  max={couponDiscountType === 'percentage' ? 95 : 10000}
                  required
                  value={couponDiscountValue}
                  onChange={(e) => setCouponDiscountValue(e.target.value)}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Minimum Order (USD)</span>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={couponMinUsd}
                  onChange={(e) => setCouponMinUsd(e.target.value)}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Max Total Uses (Blank = Unlimited)</span>
                <input
                  type="number"
                  min={1}
                  value={couponMaxTotal}
                  onChange={(e) => setCouponMaxTotal(e.target.value)}
                  placeholder="Unlimited"
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Max Uses Per User</span>
                <input
                  type="number"
                  min={1}
                  value={couponMaxPerUser}
                  onChange={(e) => setCouponMaxPerUser(e.target.value)}
                  placeholder="1"
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1 sm:col-span-2">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Internal Note / Description</span>
                <input
                  type="text"
                  value={couponDescription}
                  onChange={(e) => setCouponDescription(e.target.value)}
                  placeholder="Welcome VIP coupon for monthly or annual subscribers"
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Expiration Date</span>
                <input
                  type="datetime-local"
                  disabled={!couponHasExpiry}
                  value={couponExpiresAt}
                  onChange={(e) => setCouponExpiresAt(e.target.value)}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums disabled:opacity-40"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap gap-4 text-body-sm">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={couponHasExpiry} onChange={(e) => setCouponHasExpiry(e.target.checked)} />
                  <span>Enforce Expiration Date</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={couponActive} onChange={(e) => setCouponActive(e.target.checked)} />
                  <span>Coupon Active</span>
                </label>
              </div>
              <button
                type="submit"
                className="px-gutter-lg py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md"
              >
                {editingCouponId ? 'Update Coupon' : 'Save Coupon'}
              </button>
            </div>
          </form>

          <div className="flex items-center justify-between gap-2">
            <input
              type="search"
              value={couponSearch}
              onChange={(e) => setCouponSearch(e.target.value)}
              placeholder="Search coupon codes..."
              className="w-full sm:w-64 rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-1.5 text-body-sm"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {couponsList
              .filter((c) => !couponSearch.trim() || c.code.toLowerCase().includes(couponSearch.trim().toLowerCase()))
              .map((c) => (
                <div
                  key={c.id}
                  className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-4 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-title-md text-[#F5C518]">{c.code}</span>
                      {renderStatusLabel(c.isActive ? 'active' : 'disabled')}
                    </div>
                    <div className="text-body-sm text-dark-on-surface-variant">
                      {c.discountType === 'percentage' ? `${c.discountValue}% off` : `$${c.discountValue.toFixed(2)} off`}
                      {' · '}Used: {c.usedCount}{c.maxUsesTotal ? `/${c.maxUsesTotal}` : ''}
                      {c.minPurchaseUsd > 0 ? ` · Min $${c.minPurchaseUsd.toFixed(2)}` : ''}
                    </div>
                    {c.expiresAt && (
                      <div className="text-label-sm text-dark-on-surface-variant tabular-nums">
                        Expires: {c.expiresAt.slice(0, 16).replace('T', ' ')}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => loadCouponForEdit(c)}
                      className="px-2.5 py-1 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmAction({
                          title: `Delete Coupon "${c.code}"?`,
                          message: 'Users will no longer be able to redeem this code.',
                          danger: true,
                          onConfirm: async () => {
                            await api.adminDeleteCoupon(c.id);
                            await syncAll();
                            onToast(`Coupon "${c.code}" deleted.`);
                          },
                        })
                      }
                      className="px-2.5 py-1 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* ==================== 5. SUBSCRIPTION MANAGEMENT ==================== */}
      {section === 'subscriptions-manager' && (
        <div className="flex flex-col gap-gutter-md">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!grantUserId || !grantPlanId) return;
              try {
                await api.adminGrantSubscription({
                  userId: Number(grantUserId),
                  action: 'grant',
                  planId: Number(grantPlanId),
                  durationDays: Number(grantDays) || 30,
                });
                await syncAll();
                onToast('Manual subscription granted to member.');
              } catch (err) {
                onToast(err instanceof Error ? err.message : 'Unable to grant subscription.', true);
              }
            }}
            className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-4 grid grid-cols-1 sm:grid-cols-4 gap-2 items-end"
          >
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-dark-on-surface-variant">Member Account</span>
              <select
                value={grantUserId}
                onChange={(e) => setGrantUserId(e.target.value)}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-2 text-body-sm"
              >
                {overview.users.map((u) => (
                  <option key={u.id} value={String(u.id)}>
                    {u.fullName} ({u.email})
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-dark-on-surface-variant">Plan</span>
              <select
                value={grantPlanId}
                onChange={(e) => setGrantPlanId(e.target.value)}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-2 text-body-sm"
              >
                {plansList.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.name} (${p.price.toFixed(2)})
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-dark-on-surface-variant">Days</span>
              <input
                type="number"
                min={1}
                value={grantDays}
                onChange={(e) => setGrantDays(e.target.value)}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-2 text-body-sm tabular-nums"
              />
            </label>
            <button
              type="submit"
              className="min-h-[40px] rounded bg-dark-primary text-dark-on-primary font-label text-label-sm px-4"
            >
              Grant Subscription
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={subSearch}
              onChange={(e) => {
                setSubSearch(e.target.value);
                setSubPage(1);
              }}
              placeholder="Search user email, name, or plan..."
              className="w-full sm:w-64 rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-1.5 text-body-sm"
            />
            <select
              value={subStatusFilter}
              onChange={(e) => {
                setSubStatusFilter(e.target.value as typeof subStatusFilter);
                setSubPage(1);
              }}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
              <option value="expired">Expired</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>

          <div className="flex flex-col gap-2">
            {pagedSubs.map((s: AdminUserSubscriptionRow) => (
              <div
                key={s.id}
                className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-title text-title-sm text-dark-on-surface">
                      {s.userName} ({s.userEmail})
                    </span>
                    {renderStatusLabel(s.status)}
                  </div>
                  <div className="text-body-sm text-dark-on-surface-variant tabular-nums">
                    Plan: {s.planName} · Paid ${s.amountPaid.toFixed(2)} · Expires {s.expiresAt.slice(0, 10)}
                    {s.offerTitle ? ` · Offer: ${s.offerTitle}` : ''}
                    {s.couponCode ? ` · Coupon: ${s.couponCode}` : ''}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 shrink-0">
                  {s.status === 'active' && (
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmAction({
                          title: `Suspend ${s.userEmail}'s subscription?`,
                          message: 'Premium streaming privileges will pause until reactivated.',
                          onConfirm: async () => {
                            await api.adminSetSubscriptionStatus(s.id, { action: 'suspend' });
                            await syncAll();
                            onToast('Subscription suspended.');
                          },
                        })
                      }
                      className="px-2.5 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
                    >
                      Suspend
                    </button>
                  )}
                  {s.status === 'suspended' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await api.adminSetSubscriptionStatus(s.id, { action: 'reactivate' });
                        await syncAll();
                        onToast('Subscription reactivated.');
                      }}
                      className="px-2.5 py-1 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
                    >
                      Reactivate
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      await api.adminSetSubscriptionStatus(s.id, { action: 'extend', days: 30 });
                      await syncAll();
                      onToast('Extended subscription by 30 days.');
                    }}
                    className="px-2.5 py-1 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
                  >
                    +30d Extend
                  </button>
                  {s.status !== 'cancelled' && (
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmAction({
                          title: `Cancel subscription #${s.id}?`,
                          message: 'This revokes active premium access immediately.',
                          danger: true,
                          onConfirm: async () => {
                            await api.adminSetSubscriptionStatus(s.id, { action: 'cancel' });
                            await syncAll();
                            onToast('Subscription cancelled.');
                          },
                        })
                      }
                      className="px-2.5 py-1 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {subTotalPages > 1 && (
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                disabled={subPage <= 1}
                onClick={() => setSubPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1 rounded bg-dark-surface-container border border-dark-outline-variant font-label text-label-sm disabled:opacity-40"
              >
                Prev
              </button>
              <span className="font-label text-label-sm tabular-nums">
                Page {Math.min(subPage, subTotalPages)} of {subTotalPages}
              </span>
              <button
                type="button"
                disabled={subPage >= subTotalPages}
                onClick={() => setSubPage((p) => Math.min(subTotalPages, p + 1))}
                className="px-3 py-1 rounded bg-dark-surface-container border border-dark-outline-variant font-label text-label-sm disabled:opacity-40"
              >
                Next
              </button>
            </div>
          )}
        </div>
      )}

      {/* ==================== 6. PAYMENT TRANSACTIONS ==================== */}
      {section === 'payment-transactions' && (
        <div className="flex flex-col gap-gutter-md">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={txSearch}
              onChange={(e) => {
                setTxSearch(e.target.value);
                setTxPage(1);
              }}
              placeholder="Search reference, email, coupon, plan..."
              className="w-full sm:w-64 rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-1.5 text-body-sm"
            />
            <select
              value={txStatusFilter}
              onChange={(e) => {
                setTxStatusFilter(e.target.value as typeof txStatusFilter);
                setTxPage(1);
              }}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
            >
              <option value="all">All Statuses</option>
              <option value="pending">Pending Verification</option>
              <option value="completed">Completed</option>
              <option value="failed">Failed</option>
              <option value="refunded">Refunded</option>
            </select>
            <select
              value={txGatewayFilter}
              onChange={(e) => {
                setTxGatewayFilter(e.target.value as typeof txGatewayFilter);
                setTxPage(1);
              }}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
            >
              <option value="all">All Gateways</option>
              <option value="wallet">Wallet</option>
              <option value="binance_pay">Binance Pay</option>
              <option value="bank">Bank Transfer</option>
              <option value="iban">IBAN</option>
              <option value="qr">QR Pay</option>
            </select>
          </div>

          <div className="flex flex-col gap-2">
            {pagedTx.length === 0 ? (
              <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-8 text-center text-dark-on-surface-variant">
                No payment transactions match this filter.
              </div>
            ) : (
              pagedTx.map((t) => (
                <div
                  key={t.id}
                  className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-title-sm text-dark-on-surface">{t.referenceCode}</span>
                      {renderStatusLabel(t.status)}
                      <span className="font-label text-label-sm text-dark-on-surface-variant">
                        · {t.paymentGateway.toUpperCase()} {t.webhookVerified ? '· Verified' : '· Unverified'}
                      </span>
                    </div>
                    <div className="text-body-sm text-dark-on-surface-variant tabular-nums">
                      {t.userEmail} · {t.planName || t.txKind} · Final ${t.finalAmountUsd.toFixed(2)} USD
                      {t.discountAmountUsd > 0 ? ` (Saved $${t.discountAmountUsd.toFixed(2)})` : ''}
                      {t.couponCode ? ` · Coupon: ${t.couponCode}` : ''}
                    </div>
                    {t.notes && <div className="text-label-sm text-zinc-400">{t.notes}</div>}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {t.proofUrl && (
                      <a
                        href={t.proofUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm"
                      >
                        Receipt
                      </a>
                    )}
                    {t.status === 'pending' && (
                      <>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.adminVerifyPaymentTransaction(t.id, { decision: 'approve' });
                            await syncAll();
                            onToast(`Payment ${t.referenceCode} verified and subscription activated.`);
                          }}
                          className="px-2.5 py-1 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
                        >
                          Verify &amp; Activate
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.adminVerifyPaymentTransaction(t.id, { decision: 'fail', note: 'Payment verification failed' });
                            await syncAll();
                            onToast(`Payment ${t.referenceCode} marked failed.`);
                          }}
                          className="px-2.5 py-1 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
                        >
                          Mark Failed
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {txTotalPages > 1 && (
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                disabled={txPage <= 1}
                onClick={() => setTxPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1 rounded bg-dark-surface-container border border-dark-outline-variant font-label text-label-sm disabled:opacity-40"
              >
                Prev
              </button>
              <span className="font-label text-label-sm tabular-nums">
                Page {Math.min(txPage, txTotalPages)} of {txTotalPages}
              </span>
              <button
                type="button"
                disabled={txPage >= txTotalPages}
                onClick={() => setTxPage((p) => Math.min(txTotalPages, p + 1))}
                className="px-3 py-1 rounded bg-dark-surface-container border border-dark-outline-variant font-label text-label-sm disabled:opacity-40"
              >
                Next
              </button>
            </div>
          )}
        </div>
      )}

      {/* ==================== 7. SUBSCRIPTION HISTORY & OFFER REDEMPTIONS ==================== */}
      {section === 'subscription-history' && (
        <div className="flex flex-col gap-gutter-md">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1.5 bg-dark-surface-container-low p-1 rounded border border-dark-outline-variant">
              <button
                type="button"
                onClick={() => {
                  setHistoryTab('lifecycle');
                  setHistPage(1);
                }}
                className={`px-3 py-1 rounded font-label text-label-sm ${
                  historyTab === 'lifecycle' ? 'bg-dark-primary text-dark-on-primary' : 'text-dark-on-surface-variant'
                }`}
              >
                Subscription Lifecycle ({historyList.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setHistoryTab('redemptions');
                  setHistPage(1);
                }}
                className={`px-3 py-1 rounded font-label text-label-sm ${
                  historyTab === 'redemptions' ? 'bg-dark-primary text-dark-on-primary' : 'text-dark-on-surface-variant'
                }`}
              >
                Offer &amp; Coupon Redemptions ({redemptionsList.length})
              </button>
            </div>
            <input
              type="search"
              value={histSearch}
              onChange={(e) => {
                setHistSearch(e.target.value);
                setHistPage(1);
              }}
              placeholder="Search user, plan, coupon..."
              className="w-full sm:w-64 rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-1.5 text-body-sm"
            />
          </div>

          {historyTab === 'lifecycle' ? (
            <div className="flex flex-col gap-2">
              {historyList
                .filter(
                  (h) =>
                    !histSearch.trim() ||
                    h.userEmail.toLowerCase().includes(histSearch.trim().toLowerCase()) ||
                    h.planName.toLowerCase().includes(histSearch.trim().toLowerCase()),
                )
                .slice((histPage - 1) * PER_PAGE, histPage * PER_PAGE)
                .map((h) => (
                  <div
                    key={h.id}
                    className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-3 flex flex-wrap items-center justify-between gap-2 text-body-sm"
                  >
                    <div>
                      <div className="font-title text-title-sm text-dark-on-surface">
                        {h.userEmail} · {h.planName} · <span className="uppercase text-dark-primary">{h.action}</span>
                      </div>
                      <div className="text-dark-on-surface-variant tabular-nums">
                        Paid: ${h.finalPaidUsd.toFixed(2)} · Method: {h.paymentMethod} · Actor: {h.actorEmail}
                        {h.offerTitle ? ` · Offer: ${h.offerTitle}` : ''}
                        {h.couponCode ? ` · Coupon: ${h.couponCode}` : ''}
                      </div>
                    </div>
                    <span className="font-label text-label-sm text-dark-on-surface-variant tabular-nums">
                      {h.createdAt.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                ))}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {redemptionsList
                .filter(
                  (r) =>
                    !histSearch.trim() ||
                    r.userEmail.toLowerCase().includes(histSearch.trim().toLowerCase()) ||
                    (r.couponCode || '').toLowerCase().includes(histSearch.trim().toLowerCase()) ||
                    (r.offerTitle || '').toLowerCase().includes(histSearch.trim().toLowerCase()),
                )
                .slice((histPage - 1) * PER_PAGE, histPage * PER_PAGE)
                .map((r) => (
                  <div
                    key={r.id}
                    className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-3 flex flex-wrap items-center justify-between gap-2 text-body-sm"
                  >
                    <div>
                      <div className="font-title text-title-sm text-dark-on-surface">
                        {r.userEmail} · {r.planName}
                      </div>
                      <div className="text-dark-on-surface-variant tabular-nums">
                        {r.offerTitle ? `Offer: ${r.offerTitle} · ` : ''}
                        {r.couponCode ? `Coupon: ${r.couponCode} · ` : ''}
                        Saved ${r.discountUsd.toFixed(2)} (Paid ${r.finalPaidUsd.toFixed(2)} USD)
                      </div>
                    </div>
                    <span className="font-label text-label-sm text-dark-on-surface-variant tabular-nums">
                      {r.createdAt.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}

      {/* Confirmation Dialog */}
      {confirmAction && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="max-w-md w-full bg-dark-surface-container rounded-lg border border-dark-outline-variant p-5 flex flex-col gap-4">
            <h3 className="font-title text-title-lg text-dark-on-surface">{confirmAction.title}</h3>
            <p className="font-body text-body-sm text-dark-on-surface-variant">{confirmAction.message}</p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-3.5 py-2 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await confirmAction.onConfirm();
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'Action failed.', true);
                  } finally {
                    setConfirmAction(null);
                  }
                }}
                className={`px-3.5 py-2 rounded font-label text-label-sm ${
                  confirmAction.danger
                    ? 'bg-dark-error text-dark-on-error'
                    : 'bg-dark-primary text-dark-on-primary'
                }`}
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
