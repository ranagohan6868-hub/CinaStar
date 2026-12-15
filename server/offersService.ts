import {
  OfferComputedStatus,
  PlanPriceQuote,
  PromoCoupon,
  PromotionalOffer,
  SubscriptionPlan,
} from '../src/types/platform';
import type { DatabaseState } from './store';

export function computeOfferStatus(offer: PromotionalOffer, nowMs = Date.now()): OfferComputedStatus {
  if (offer.manualStatus === 'archived') return 'archived';
  if (offer.manualStatus === 'paused') return 'paused';
  const startsMs = Date.parse(offer.startsAt);
  const expiresMs = Date.parse(offer.expiresAt);
  if (Number.isFinite(expiresMs) && expiresMs <= nowMs) {
    return 'expired';
  }
  if (Number.isFinite(startsMs) && startsMs > nowMs) {
    return 'scheduled';
  }
  if (offer.manualStatus === 'scheduled') {
    // Scheduled offer whose start timestamp has arrived becomes active automatically
    return 'active';
  }
  return 'active';
}

export function serializeOfferWithStatus(offer: PromotionalOffer, nowMs = Date.now()): PromotionalOffer {
  return {
    ...offer,
    computedStatus: computeOfferStatus(offer, nowMs),
  };
}

export function getPublicVisibleOffers(db: DatabaseState, nowMs = Date.now()): PromotionalOffer[] {
  return (db.promotionalOffers || [])
    .map((o) => serializeOfferWithStatus(o, nowMs))
    .filter((o) => o.computedStatus === 'active')
    .sort((a, b) => {
      if (a.isFeatured !== b.isFeatured) return a.isFeatured ? -1 : 1;
      return Date.parse(a.expiresAt) - Date.parse(b.expiresAt);
    });
}

export function isOfferEligibleForPlan(offer: PromotionalOffer, planId: number): boolean {
  if (!Array.isArray(offer.applicablePlanIds) || offer.applicablePlanIds.length === 0) {
    return true;
  }
  return offer.applicablePlanIds.includes(planId);
}

function roundUsd(value: number): number {
  return Math.max(0, Math.round(value * 100) / 100);
}

function computeOfferPriceDelta(basePrice: number, offer: PromotionalOffer): number {
  const referenceOriginal =
    offer.originalPriceUsd && offer.originalPriceUsd > basePrice ? offer.originalPriceUsd : basePrice;
  if (offer.discountType === 'percentage') {
    const pct = Math.min(95, Math.max(0, Number(offer.discountValue || 0)));
    return roundUsd((basePrice * pct) / 100);
  }
  if (offer.discountType === 'fixed') {
    return roundUsd(Math.min(basePrice - 0.5, Math.max(0, Number(offer.discountValue || 0))));
  }
  if (offer.discountType === 'final_price') {
    const target = Math.max(0.5, Number(offer.discountValue || basePrice));
    return target < referenceOriginal ? roundUsd(Math.max(0, basePrice - target)) : 0;
  }
  return 0;
}

export function quotePlanSubscription(params: {
  db: DatabaseState;
  plan: SubscriptionPlan;
  userId?: number | null;
  offerId?: string | null;
  couponCode?: string | null;
  nowMs?: number;
}): PlanPriceQuote {
  const nowMs = params.nowMs ?? Date.now();
  const serverNow = new Date(nowMs).toISOString();
  const originalPriceUsd = roundUsd(params.plan.price);
  const planBaselineDiscountUsd =
    params.plan.discountPercent > 0
      ? roundUsd((originalPriceUsd * Math.min(90, params.plan.discountPercent)) / 100)
      : 0;
  const subtotalAfterPlanUsd = Math.max(0.5, roundUsd(originalPriceUsd - planBaselineDiscountUsd));

  let appliedOffer: PromotionalOffer | null = null;
  let offerDiscountUsd = 0;
  let offerError: string | null = null;

  const requestedOfferId = typeof params.offerId === 'string' ? params.offerId.trim() : '';
  if (requestedOfferId) {
    const candidate = (params.db.promotionalOffers || []).find((o) => o.id === requestedOfferId);
    if (!candidate) {
      offerError = 'Promotional offer was not found.';
    } else {
      const status = computeOfferStatus(candidate, nowMs);
      if (status === 'expired') {
        offerError = 'This promotional offer has expired and is no longer valid.';
      } else if (status === 'paused' || status === 'archived') {
        offerError = `This promotional offer is currently ${status}.`;
      } else if (status === 'scheduled') {
        offerError = 'This promotional offer has not started yet.';
      } else if (!isOfferEligibleForPlan(candidate, params.plan.id)) {
        offerError = 'This promotional offer does not apply to the selected plan.';
      } else {
        appliedOffer = serializeOfferWithStatus(candidate, nowMs);
        offerDiscountUsd = computeOfferPriceDelta(subtotalAfterPlanUsd, candidate);
      }
    }
  } else {
    // Automatically pick the highest-saving active offer eligible for this plan
    const activeEligible = getPublicVisibleOffers(params.db, nowMs).filter((o) =>
      isOfferEligibleForPlan(o, params.plan.id),
    );
    for (const candidate of activeEligible) {
      const delta = computeOfferPriceDelta(subtotalAfterPlanUsd, candidate);
      if (delta > offerDiscountUsd) {
        offerDiscountUsd = delta;
        appliedOffer = candidate;
      }
    }
  }

  const afterOfferUsd = Math.max(0.5, roundUsd(subtotalAfterPlanUsd - offerDiscountUsd));
  if (subtotalAfterPlanUsd - afterOfferUsd !== offerDiscountUsd) {
    offerDiscountUsd = roundUsd(subtotalAfterPlanUsd - afterOfferUsd);
  }

  let appliedCoupon: PromoCoupon | null = null;
  let couponDiscountUsd = 0;
  let couponError: string | null = null;

  const normalizedCode = typeof params.couponCode === 'string' ? params.couponCode.trim().toUpperCase() : '';
  if (normalizedCode) {
    const coupon = (params.db.promoCoupons || []).find((c) => c.code.toUpperCase() === normalizedCode);
    if (!coupon) {
      couponError = `Coupon code "${normalizedCode}" is invalid.`;
    } else if (!coupon.isActive) {
      couponError = `Coupon "${coupon.code}" is currently inactive.`;
    } else if (coupon.expiresAt && Date.parse(coupon.expiresAt) <= nowMs) {
      couponError = `Coupon "${coupon.code}" has expired.`;
    } else if (coupon.maxUsesTotal !== null && coupon.usedCount >= coupon.maxUsesTotal) {
      couponError = `Coupon "${coupon.code}" has reached its maximum redemption limit.`;
    } else if (coupon.applicablePlanIds.length > 0 && !coupon.applicablePlanIds.includes(params.plan.id)) {
      couponError = `Coupon "${coupon.code}" does not apply to ${params.plan.name}.`;
    } else if (afterOfferUsd < coupon.minPurchaseUsd) {
      couponError = `Coupon "${coupon.code}" requires a minimum purchase of $${coupon.minPurchaseUsd.toFixed(2)}.`;
    } else if (
      params.userId &&
      coupon.maxUsesPerUser !== null &&
      (params.db.offerRedemptions || []).filter(
        (r) => r.userId === params.userId && (r.couponCode || '').toUpperCase() === coupon.code.toUpperCase(),
      ).length >= coupon.maxUsesPerUser
    ) {
      couponError = `You have already used coupon "${coupon.code}" the maximum allowed times.`;
    } else {
      appliedCoupon = coupon;
      if (coupon.discountType === 'percentage') {
        const pct = Math.min(95, Math.max(0, Number(coupon.discountValue || 0)));
        couponDiscountUsd = roundUsd((afterOfferUsd * pct) / 100);
      } else {
        couponDiscountUsd = roundUsd(Math.max(0, Number(coupon.discountValue || 0)));
      }
      const nextFinal = Math.max(0.5, roundUsd(afterOfferUsd - couponDiscountUsd));
      couponDiscountUsd = roundUsd(afterOfferUsd - nextFinal);
    }
  }

  const finalPriceUsd = Math.max(0.5, roundUsd(afterOfferUsd - couponDiscountUsd));
  const totalDiscountUsd = roundUsd(originalPriceUsd - finalPriceUsd);

  return {
    planId: params.plan.id,
    planName: params.plan.name,
    originalPriceUsd,
    planBaselineDiscountUsd,
    subtotalAfterPlanUsd,
    appliedOffer: appliedOffer
      ? {
          id: appliedOffer.id,
          title: appliedOffer.title,
          offerType: appliedOffer.offerType,
          discountType: appliedOffer.discountType,
          discountValue: appliedOffer.discountValue,
          expiresAt: appliedOffer.expiresAt,
        }
      : null,
    offerDiscountUsd,
    appliedCoupon: appliedCoupon
      ? {
          id: appliedCoupon.id,
          code: appliedCoupon.code,
          discountType: appliedCoupon.discountType,
          discountValue: appliedCoupon.discountValue,
        }
      : null,
    couponDiscountUsd,
    couponError,
    offerError,
    totalDiscountUsd,
    finalPriceUsd,
    serverNow,
  };
}
