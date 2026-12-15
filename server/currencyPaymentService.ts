import type { Request } from 'express';
import {
  CurrencyConfig,
  CurrencyContextPayload,
  DepositReceipt,
  DepositRequestRecord,
  ExchangeRateRecord,
  SupportedCurrencyCode,
} from '../src/types/platform';
import { DatabaseState, StoredUserRecord, saveStore } from './store';

export const SUPPORTED_CURRENCY_CODES: SupportedCurrencyCode[] = ['USD', 'PKR', 'INR'];

export function toMinorUnits(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount * 100);
}

export function fromMinorUnits(minor: number): number {
  return Math.round(minor) / 100;
}

export function roundCurrency(amount: number, decimals = 2): number {
  if (!Number.isFinite(amount)) return 0;
  const factor = Math.pow(10, decimals);
  return Math.round((amount + Number.EPSILON) * factor) / factor;
}

export function normalizeCurrencyCode(raw: unknown): SupportedCurrencyCode {
  const code = String(raw || 'USD').trim().toUpperCase();
  if (code === 'PKR') return 'PKR';
  if (code === 'INR') return 'INR';
  return 'USD';
}

export function detectCountryFromRequest(req: Request): string | null {
  const headerCandidates = [
    req.headers['cf-ipcountry'],
    req.headers['x-vercel-ip-country'],
    req.headers['x-appengine-country'],
    req.headers['x-country-code'],
  ];
  for (const h of headerCandidates) {
    const val = typeof h === 'string' ? h.trim().toUpperCase() : '';
    if (val && val !== 'XX' && val !== 'UNKNOWN' && /^[A-Z]{2}$/.test(val)) {
      return val;
    }
  }
  const acceptLang = String(req.headers['accept-language'] || '').toLowerCase();
  if (acceptLang.includes('-pk') || acceptLang.startsWith('ur')) return 'PK';
  if (acceptLang.includes('-in') || acceptLang.startsWith('hi')) return 'IN';
  if (acceptLang.includes('-us')) return 'US';
  return null;
}

export function suggestCurrencyForCountry(
  db: DatabaseState,
  countryCode: string | null,
): SupportedCurrencyCode {
  if (countryCode) {
    const match = db.currencies.find(
      (c) => c.enabled && c.countryHints.some((hint) => hint.toUpperCase() === countryCode.toUpperCase()),
    );
    if (match) return match.code;
  }
  const def = db.currencies.find((c) => c.isDefault && c.enabled);
  if (def) return def.code;
  return db.paymentControls.baseCurrency || 'USD';
}

export function buildCurrencyContext(
  db: DatabaseState,
  req: Request,
  user?: StoredUserRecord | null,
): CurrencyContextPayload {
  const detectedCountry = user?.countryCode || detectCountryFromRequest(req);
  const suggestedCurrency = user?.preferredCurrency
    ? normalizeCurrencyCode(user.preferredCurrency)
    : suggestCurrencyForCountry(db, detectedCountry);
  return {
    baseCurrency: db.paymentControls.baseCurrency || 'USD',
    suggestedCurrency,
    detectedCountry,
    currencies: db.currencies,
    rates: db.exchangeRates,
    paymentControls: db.paymentControls,
  };
}

let lastLiveSyncAttemptMs = 0;

export async function refreshLiveExchangeRates(
  db: DatabaseState,
  force = false,
): Promise<{ ok: boolean; updated: SupportedCurrencyCode[]; source: string; message: string }> {
  const nowMs = Date.now();
  const minIntervalMs = Math.max(5, db.paymentControls.rateRefreshIntervalMinutes || 60) * 60 * 1000;
  if (!force && !db.paymentControls.autoRefreshRates) {
    return { ok: true, updated: [], source: 'cache', message: 'Auto-refresh is paused by payment controls.' };
  }
  if (!force && nowMs - lastLiveSyncAttemptMs < minIntervalMs) {
    return { ok: true, updated: [], source: 'cache', message: 'Using cached exchange rates within TTL window.' };
  }

  lastLiveSyncAttemptMs = nowMs;
  const endpoint = process.env.EXCHANGE_RATE_API_URL?.trim() || 'https://open.er-api.com/v6/latest/USD';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const resp = await fetch(endpoint, { signal: controller.signal });
    if (!resp.ok) {
      throw new Error(`Exchange rate feed returned HTTP ${resp.status}`);
    }
    const data = (await resp.json()) as {
      result?: string;
      rates?: Record<string, number>;
      conversion_rates?: Record<string, number>;
    };
    const rateMap = data.rates || data.conversion_rates;
    if (!rateMap) {
      throw new Error('Exchange rate feed payload missing rates table.');
    }

    const nowIso = new Date().toISOString();
    const updated: SupportedCurrencyCode[] = [];
    for (const code of SUPPORTED_CURRENCY_CODES) {
      if (code === 'USD') {
        db.exchangeRates.USD = {
          currency: 'USD',
          rateFromUsd: 1,
          source: 'api',
          manualOverride: false,
          updatedAt: nowIso,
          lastApiSyncAt: nowIso,
        };
        continue;
      }
      const existing = db.exchangeRates[code];
      if (existing?.manualOverride && !force) {
        continue;
      }
      const liveVal = Number(rateMap[code]);
      if (Number.isFinite(liveVal) && liveVal > 0) {
        db.exchangeRates[code] = {
          currency: code,
          rateFromUsd: roundCurrency(liveVal, 6),
          source: 'api',
          manualOverride: false,
          updatedAt: nowIso,
          lastApiSyncAt: nowIso,
        };
        updated.push(code);
      }
    }
    saveStore();
    return {
      ok: true,
      updated,
      source: 'api',
      message: `Live rates synced from ${new URL(endpoint).hostname} at ${nowIso}.`,
    };
  } catch (err) {
    return {
      ok: false,
      updated: [],
      source: 'fallback',
      message: err instanceof Error ? err.message : 'Unable to fetch live exchange rates; retaining existing cached/fallback rates.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export function getEffectiveRateFromUsd(db: DatabaseState, currency: SupportedCurrencyCode): ExchangeRateRecord {
  const existing = db.exchangeRates[currency];
  if (existing && Number.isFinite(existing.rateFromUsd) && existing.rateFromUsd > 0) {
    return existing;
  }
  const fallbackMap: Record<SupportedCurrencyCode, number> = {
    USD: 1,
    PKR: 278.5,
    INR: 84.4,
  };
  return {
    currency,
    rateFromUsd: fallbackMap[currency],
    source: 'fallback',
    manualOverride: false,
    updatedAt: new Date().toISOString(),
    lastApiSyncAt: null,
  };
}

export function convertToUsdBase(
  db: DatabaseState,
  amountInCurrency: number,
  currency: SupportedCurrencyCode,
): {
  originalAmount: number;
  originalCurrency: SupportedCurrencyCode;
  rateFromUsd: number;
  baseGrossUsd: number;
  feeUsd: number;
  netCreditedUsd: number;
} {
  const cleanAmount = roundCurrency(amountInCurrency, 2);
  const rateRec = getEffectiveRateFromUsd(db, currency);
  const baseGrossUsd =
    currency === 'USD'
      ? cleanAmount
      : fromMinorUnits(Math.round((cleanAmount / rateRec.rateFromUsd) * 100));

  const feePct = Math.max(0, Number(db.paymentControls.gatewayFeePercent || 0));
  const flatFee = Math.max(0, Number(db.paymentControls.gatewayFlatFeeUsd || 0));
  const feeMinor = Math.round((baseGrossUsd * (feePct / 100) + flatFee) * 100);
  const grossMinor = toMinorUnits(baseGrossUsd);
  const netMinor = Math.max(0, grossMinor - feeMinor);

  return {
    originalAmount: cleanAmount,
    originalCurrency: currency,
    rateFromUsd: rateRec.rateFromUsd,
    baseGrossUsd,
    feeUsd: fromMinorUnits(feeMinor),
    netCreditedUsd: fromMinorUnits(netMinor),
  };
}

export function validateDepositBounds(
  db: DatabaseState,
  originalAmount: number,
  currency: SupportedCurrencyCode,
):
  | {
      ok: true;
      conversion: ReturnType<typeof convertToUsdBase>;
      flaggedSuspicious: boolean;
      flagReason: string | null;
    }
  | { ok: false; error: string } {
  const curConfig: CurrencyConfig | undefined = db.currencies.find((c) => c.code === currency);
  if (!curConfig || !curConfig.enabled) {
    return { ok: false, error: `Currency ${currency} is currently disabled by administrator.` };
  }
  if (!db.paymentControls.depositsEnabled) {
    return { ok: false, error: 'Wallet deposits are temporarily disabled by the administrator.' };
  }
  if (!Number.isFinite(originalAmount) || originalAmount <= 0) {
    return { ok: false, error: 'Deposit amount must be greater than zero.' };
  }

  const conversion = convertToUsdBase(db, originalAmount, currency);
  const minUsd = Math.max(0.01, Number(db.paymentControls.minDepositUsd || 0.01));
  const maxUsd = Math.min(10000, Math.max(minUsd, Number(db.paymentControls.maxDepositUsd || 10000)));
  const minInCur = roundCurrency(minUsd * conversion.rateFromUsd, 2);
  const maxInCur = roundCurrency(maxUsd * conversion.rateFromUsd, 2);

  if (toMinorUnits(conversion.baseGrossUsd) < toMinorUnits(minUsd)) {
    return {
      ok: false,
      error: `Minimum deposit is $${minUsd.toFixed(2)} USD (approx ${curConfig.symbol} ${minInCur.toFixed(2)} ${currency}).`,
    };
  }
  if (toMinorUnits(conversion.baseGrossUsd) > toMinorUnits(maxUsd)) {
    return {
      ok: false,
      error: `Maximum deposit per transaction is $${maxUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD (approx ${curConfig.symbol} ${maxInCur.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}).`,
    };
  }
  if (toMinorUnits(conversion.netCreditedUsd) <= 0) {
    return { ok: false, error: 'Deposit amount does not cover configured gateway processing fees.' };
  }

  const threshold = Number(db.paymentControls.suspiciousThresholdUsd || 2500);
  const flaggedSuspicious = conversion.baseGrossUsd >= threshold;
  const flagReason = flaggedSuspicious
    ? `High-value deposit >= $${threshold.toFixed(2)} USD requires supervisor verification.`
    : null;

  return { ok: true, conversion, flaggedSuspicious, flagReason };
}

export function buildDepositReceipt(db: DatabaseState, deposit: DepositRequestRecord): DepositReceipt {
  const user = db.users.find((u) => u.id === deposit.userId);
  return {
    referenceCode: deposit.referenceCode,
    receiptNumber: `RCPT-${deposit.referenceCode}`,
    issuedAt: deposit.reviewedAt || deposit.createdAt,
    status: deposit.status,
    userName: user?.fullName || deposit.userName || 'CinaStar Member',
    userEmail: user?.email || deposit.userEmail || 'member@cinastar.studio',
    methodDisplayName: deposit.displayName,
    methodType: deposit.methodType,
    originalAmount: Number(deposit.originalAmount ?? deposit.amount),
    originalCurrency: normalizeCurrencyCode(deposit.originalCurrency || 'USD'),
    exchangeRateUsed: Number(deposit.exchangeRateUsed || 1),
    feeAmountUsd: Number(deposit.feeAmount || 0),
    netCreditedUsd: Number(deposit.amount),
    settlementCurrency: deposit.settlementCurrency || (deposit.methodType === 'binance_pay' ? 'USDT' : deposit.originalCurrency || 'USD'),
    settlementAmount: Number(deposit.settlementAmount ?? deposit.originalAmount ?? deposit.amount),
    txReference: deposit.txReference,
    reviewNote: deposit.reviewNote,
    siteName: db.website.siteName || 'CinaStar',
  };
}

export function exportDepositsCsv(db: DatabaseState): string {
  const headers = [
    'ID',
    'Reference',
    'UserEmail',
    'Method',
    'Status',
    'OriginalAmount',
    'OriginalCurrency',
    'RateFromUSD',
    'FeeUSD',
    'NetCreditedUSD',
    'SettlementCurrency',
    'SettlementAmount',
    'FlaggedSuspicious',
    'CreatedAt',
    'ReviewedAt',
  ];
  const esc = (v: unknown): string => {
    const s = String(v ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const rows = db.deposits.map((d) => [
    d.id,
    d.referenceCode,
    d.userEmail || db.users.find((u) => u.id === d.userId)?.email || '',
    d.methodType,
    d.status,
    d.originalAmount ?? d.amount,
    d.originalCurrency || 'USD',
    d.exchangeRateUsed ?? 1,
    d.feeAmount ?? 0,
    d.amount,
    d.settlementCurrency || 'USD',
    d.settlementAmount ?? d.amount,
    d.flaggedSuspicious ? 'YES' : 'NO',
    d.createdAt,
    d.reviewedAt || '',
  ]);
  return [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
}
