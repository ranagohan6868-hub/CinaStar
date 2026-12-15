import React, { useCallback, useEffect, useState } from 'react';
import { AdminOverviewPayload, api } from '../api/client';
import {
  CurrencyConfig,
  CurrencyContextPayload,
  DepositRequestRecord,
  ExchangeRateRecord,
  PaymentControlSettings,
  SupportedCurrencyCode,
} from '../types/platform';

interface AdminCurrenciesPaymentsViewProps {
  overview: AdminOverviewPayload;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

export const AdminCurrenciesPaymentsView: React.FC<AdminCurrenciesPaymentsViewProps> = ({
  overview,
  onRefresh,
  onToast,
}) => {
  const [ctx, setCtx] = useState<CurrencyContextPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [currenciesDraft, setCurrenciesDraft] = useState<CurrencyConfig[]>(overview.currencies || []);
  const [ratesDraft, setRatesDraft] = useState<Record<SupportedCurrencyCode, ExchangeRateRecord> | null>(
    overview.exchangeRates || null,
  );
  const [controlsDraft, setControlsDraft] = useState<PaymentControlSettings | null>(overview.paymentControls || null);
  const [rateOverrides, setRateOverrides] = useState<Record<SupportedCurrencyCode, { rate: string; manual: boolean }>>({
    USD: { rate: '1', manual: false },
    PKR: { rate: '278.5', manual: false },
    INR: { rate: '84.2', manual: false },
  });

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [refundTarget, setRefundTarget] = useState<DepositRequestRecord | null>(null);
  const [refundReason, setRefundReason] = useState('Customer requested deposit reversal');
  const [allowNegative, setAllowNegative] = useState(false);

  const loadContext = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    try {
      const res = await api.getCurrencyContext(forceRefresh);
      const next = res.currencyContext;
      setCtx(next);
      setCurrenciesDraft(next.currencies);
      setRatesDraft(next.rates);
      setControlsDraft(next.paymentControls);
      setRateOverrides({
        USD: { rate: String(next.rates.USD?.rateFromUsd ?? 1), manual: Boolean(next.rates.USD?.manualOverride) },
        PKR: { rate: String(next.rates.PKR?.rateFromUsd ?? 278.5), manual: Boolean(next.rates.PKR?.manualOverride) },
        INR: { rate: String(next.rates.INR?.rateFromUsd ?? 84.2), manual: Boolean(next.rates.INR?.manualOverride) },
      });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load currency configuration.', true);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadContext(false);
  }, [loadContext]);

  const handleSaveCurrencies = async () => {
    setBusyAction('currencies');
    try {
      const res = await api.adminSaveCurrencies(
        currenciesDraft.map((c) => ({ code: c.code, enabled: c.enabled, symbol: c.symbol })),
      );
      setCurrenciesDraft(res.currencies);
      await Promise.all([loadContext(false), onRefresh()]);
      onToast('Supported currencies updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save currencies.', true);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncRates = async () => {
    setBusyAction('sync');
    try {
      const res = await api.adminSyncExchangeRates();
      setRatesDraft(res.exchangeRates);
      await Promise.all([loadContext(false), onRefresh()]);
      onToast(res.message || `Exchange rates synced (${res.source}).`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Exchange rate sync failed.', true);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveSingleRate = async (code: SupportedCurrencyCode) => {
    if (code === 'USD') return;
    const entry = rateOverrides[code];
    const parsed = Number(entry.rate);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      onToast(`Enter a valid positive rate for ${code}.`, true);
      return;
    }
    setBusyAction(`rate-${code}`);
    try {
      const res = await api.adminSaveExchangeRate(code, parsed, entry.manual);
      setRatesDraft(res.exchangeRates);
      await Promise.all([loadContext(false), onRefresh()]);
      onToast(`Saved ${code} rate (1 USD = ${parsed} ${code}).`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : `Unable to save ${code} rate.`, true);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveControls = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!controlsDraft) return;
    setBusyAction('controls');
    try {
      const res = await api.adminSavePaymentControls(controlsDraft);
      setControlsDraft(res.paymentControls);
      await Promise.all([loadContext(false), onRefresh()]);
      onToast('Global payment & deposit controls saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save payment controls.', true);
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportCsv = async () => {
    setBusyAction('csv');
    try {
      const resp = await fetch('/api/admin/deposits/export.csv', {
        credentials: 'include',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      });
      if (!resp.ok) throw new Error(`Export failed (${resp.status})`);
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cinastar-deposits-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onToast('Deposits CSV downloaded.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to export CSV.', true);
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmRefund = async () => {
    if (!refundTarget) return;
    if (!refundReason.trim()) {
      onToast('Refund audit reason is required.', true);
      return;
    }
    setBusyAction('refund');
    try {
      await api.adminRefundDeposit(refundTarget.id, refundReason.trim(), allowNegative);
      setRefundTarget(null);
      await onRefresh();
      onToast(`Deposit ${refundTarget.referenceCode} reversed and wallet ledger updated.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Deposit refund failed.', true);
    } finally {
      setBusyAction(null);
    }
  };

  const flaggedDeposits = overview.deposits.filter((d) => d.flaggedSuspicious);
  const refundableDeposits = overview.deposits.filter((d) => d.status === 'approved').slice(0, 15);

  if (loading && !controlsDraft) {
    return (
      <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-xl text-center text-dark-on-surface-variant">
        Loading currency and global payment controls...
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Top Toolbar */}
      <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-wrap items-center justify-between gap-gutter-sm">
        <div>
          <h2 className="font-title text-title-lg text-dark-on-surface">Multi-Currency &amp; Exchange Rates</h2>
          <p className="font-body text-body-sm text-dark-on-surface-variant tabular-nums">
            Base ledger currency: {ctx?.baseCurrency || 'USD'} · Detected request country:{' '}
            {ctx?.detectedCountry || 'Global'} · Suggested: {ctx?.suggestedCurrency || 'USD'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busyAction === 'sync'}
            onClick={handleSyncRates}
            className="px-3.5 py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm disabled:opacity-50 whitespace-nowrap"
          >
            {busyAction === 'sync' ? 'Syncing Rates...' : 'Sync Live Exchange Rates'}
          </button>
          <button
            type="button"
            disabled={busyAction === 'csv'}
            onClick={handleExportCsv}
            className="px-3.5 py-2 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary disabled:opacity-50 whitespace-nowrap"
          >
            {busyAction === 'csv' ? 'Exporting...' : 'Download Deposits CSV'}
          </button>
        </div>
      </div>

      {/* Supported Currencies & Live Rates */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-md">
        <section className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
          <div className="flex items-center justify-between border-b border-dark-outline-variant pb-2">
            <h3 className="font-title text-title-md">Supported Display Currencies</h3>
            <button
              type="button"
              disabled={busyAction === 'currencies'}
              onClick={handleSaveCurrencies}
              className="px-3 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm disabled:opacity-50"
            >
              {busyAction === 'currencies' ? 'Saving...' : 'Save Currencies'}
            </button>
          </div>
          <div className="divide-y divide-dark-outline-variant">
            {currenciesDraft.map((cur) => (
              <div key={cur.code} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-title text-title-sm text-dark-on-surface">
                    {cur.code} · {cur.name}
                  </div>
                  <div className="font-body text-body-sm text-dark-on-surface-variant">
                    {cur.isDefault ? 'Platform Base Currency (Always Enabled)' : `Country hints: ${cur.countryHints.join(', ') || 'Manual'}`}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1.5 text-body-sm">
                    <span className="text-dark-on-surface-variant">Symbol</span>
                    <input
                      type="text"
                      maxLength={6}
                      value={cur.symbol}
                      onChange={(e) =>
                        setCurrenciesDraft((prev) =>
                          prev.map((item) => (item.code === cur.code ? { ...item, symbol: e.target.value } : item)),
                        )
                      }
                      className="w-16 rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2 py-1 text-body-sm tabular-nums"
                    />
                  </label>
                  <label className="flex items-center gap-1.5 font-label text-label-sm">
                    <input
                      type="checkbox"
                      disabled={cur.isDefault}
                      checked={cur.enabled}
                      onChange={(e) =>
                        setCurrenciesDraft((prev) =>
                          prev.map((item) => (item.code === cur.code ? { ...item, enabled: e.target.checked } : item)),
                        )
                      }
                    />
                    <span>Enabled</span>
                  </label>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
          <div className="border-b border-dark-outline-variant pb-2">
            <h3 className="font-title text-title-md">Exchange Rates (1 USD Base)</h3>
            <p className="font-body text-body-sm text-dark-on-surface-variant">
              Enable manual override to lock a custom rate that automatic live API sync will preserve.
            </p>
          </div>
          <div className="divide-y divide-dark-outline-variant">
            {(['USD', 'PKR', 'INR'] as SupportedCurrencyCode[]).map((code) => {
              const rateRec = ratesDraft?.[code];
              const ov = rateOverrides[code];
              return (
                <div key={code} className="py-3 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-title text-title-sm text-dark-on-surface tabular-nums">
                      1 USD = {rateRec?.rateFromUsd ?? ov.rate} {code}
                    </span>
                    <span className="text-label-sm text-dark-on-surface-variant tabular-nums">
                      Source: {rateRec?.source || 'fallback'}
                      {rateRec?.lastApiSyncAt ? ` · Last API sync ${rateRec.lastApiSyncAt.slice(0, 16).replace('T', ' ')}` : ''}
                    </span>
                  </div>
                  {code !== 'USD' && (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="number"
                        step="0.0001"
                        min="0.0001"
                        aria-label={`Rate for ${code}`}
                        value={ov.rate}
                        onChange={(e) =>
                          setRateOverrides((prev) => ({
                            ...prev,
                            [code]: { ...prev[code], rate: e.target.value },
                          }))
                        }
                        className="w-36 rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm tabular-nums"
                      />
                      <label className="flex items-center gap-1.5 text-body-sm">
                        <input
                          type="checkbox"
                          checked={ov.manual}
                          onChange={(e) =>
                            setRateOverrides((prev) => ({
                              ...prev,
                              [code]: { ...prev[code], manual: e.target.checked },
                            }))
                          }
                        />
                        <span>Manual Lock</span>
                      </label>
                      <button
                        type="button"
                        disabled={busyAction === `rate-${code}`}
                        onClick={() => handleSaveSingleRate(code)}
                        className="ml-auto px-3 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary disabled:opacity-50"
                      >
                        {busyAction === `rate-${code}` ? 'Saving...' : `Apply ${code}`}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Global Payment Rules & Limits */}
      {controlsDraft && (
        <form
          onSubmit={handleSaveControls}
          className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-md"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dark-outline-variant pb-2">
            <div>
              <h3 className="font-title text-title-md">Global Payment &amp; Anti-Fraud Controls</h3>
              <p className="font-body text-body-sm text-dark-on-surface-variant">
                Enforced server-side across all manual gateways and Binance Pay orders ($0.01 – $10,000 USD supported).
              </p>
            </div>
            <button
              type="submit"
              disabled={busyAction === 'controls'}
              className="px-4 py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm disabled:opacity-50"
            >
              {busyAction === 'controls' ? 'Saving...' : 'Save Payment Rules'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-sm">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Minimum Deposit (USD)</span>
              <input
                type="number"
                step="0.01"
                min="0.01"
                max="10000"
                value={controlsDraft.minDepositUsd}
                onChange={(e) => setControlsDraft({ ...controlsDraft, minDepositUsd: Number(e.target.value) })}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Maximum Deposit (USD)</span>
              <input
                type="number"
                step="1"
                min="1"
                max="10000"
                value={controlsDraft.maxDepositUsd}
                onChange={(e) => setControlsDraft({ ...controlsDraft, maxDepositUsd: Number(e.target.value) })}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Gateway Fee (%)</span>
              <input
                type="number"
                step="0.01"
                min="0"
                max="25"
                value={controlsDraft.gatewayFeePercent}
                onChange={(e) => setControlsDraft({ ...controlsDraft, gatewayFeePercent: Number(e.target.value) })}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Flat Fee (USD)</span>
              <input
                type="number"
                step="0.01"
                min="0"
                max="50"
                value={controlsDraft.gatewayFlatFeeUsd}
                onChange={(e) => setControlsDraft({ ...controlsDraft, gatewayFlatFeeUsd: Number(e.target.value) })}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Suspicious Flag Threshold (USD)</span>
              <input
                type="number"
                step="1"
                min="10"
                max="10000"
                value={controlsDraft.suspiciousThresholdUsd}
                onChange={(e) =>
                  setControlsDraft({ ...controlsDraft, suspiciousThresholdUsd: Number(e.target.value) })
                }
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Max Pending Per User</span>
              <input
                type="number"
                step="1"
                min="1"
                max="50"
                value={controlsDraft.maxPendingDepositsPerUser}
                onChange={(e) =>
                  setControlsDraft({ ...controlsDraft, maxPendingDepositsPerUser: Number(e.target.value) })
                }
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Rate Auto-Sync Interval (Min)</span>
              <input
                type="number"
                step="5"
                min="15"
                max="1440"
                value={controlsDraft.rateRefreshIntervalMinutes}
                onChange={(e) =>
                  setControlsDraft({ ...controlsDraft, rateRefreshIntervalMinutes: Number(e.target.value) })
                }
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
              />
            </label>
            <div className="flex flex-col justify-center gap-2 pt-2">
              <label className="flex items-center gap-2 text-body-sm">
                <input
                  type="checkbox"
                  checked={controlsDraft.depositsEnabled}
                  onChange={(e) => setControlsDraft({ ...controlsDraft, depositsEnabled: e.target.checked })}
                />
                <span>Accept New Deposits</span>
              </label>
              <label className="flex items-center gap-2 text-body-sm">
                <input
                  type="checkbox"
                  checked={controlsDraft.autoRefreshRates}
                  onChange={(e) => setControlsDraft({ ...controlsDraft, autoRefreshRates: e.target.checked })}
                />
                <span>Auto-Refresh Live Rates</span>
              </label>
              <label className="flex items-center gap-2 text-body-sm">
                <input
                  type="checkbox"
                  checked={controlsDraft.requireReceiptUploadForManual}
                  onChange={(e) =>
                    setControlsDraft({ ...controlsDraft, requireReceiptUploadForManual: e.target.checked })
                  }
                />
                <span>Require Receipt Proof (Manual)</span>
              </label>
            </div>
          </div>
        </form>
      )}

      {/* Suspicious Activity & Refundable Approved Deposits */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-md">
        <section className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
          <h3 className="font-title text-title-md text-dark-on-surface border-b border-dark-outline-variant pb-2">
            Flagged &amp; High-Risk Deposits ({flaggedDeposits.length})
          </h3>
          {!flaggedDeposits.length ? (
            <p className="text-body-sm text-dark-on-surface-variant py-4">
              No deposits currently flagged by threshold or velocity checks.
            </p>
          ) : (
            <div className="divide-y divide-dark-outline-variant">
              {flaggedDeposits.map((dep) => (
                <div key={dep.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-title text-title-sm text-accent-gold tabular-nums">
                      {dep.referenceCode} · ${dep.amount.toFixed(2)} USD ({dep.status})
                    </div>
                    <div className="text-body-sm text-dark-on-surface-variant truncate">
                      {dep.userEmail} · {dep.flagReason || 'Threshold / velocity review'}
                    </div>
                  </div>
                  <a
                    href={`/api/wallet/receipt/${encodeURIComponent(dep.referenceCode)}?format=html`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm shrink-0"
                  >
                    Receipt
                  </a>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
          <h3 className="font-title text-title-md text-dark-on-surface border-b border-dark-outline-variant pb-2">
            Approved Deposits &amp; Refund Reversals
          </h3>
          {!refundableDeposits.length ? (
            <p className="text-body-sm text-dark-on-surface-variant py-4">
              No approved deposits available for reversal.
            </p>
          ) : (
            <div className="divide-y divide-dark-outline-variant">
              {refundableDeposits.map((dep) => (
                <div key={dep.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-title text-title-sm tabular-nums">
                      {dep.referenceCode} · ${dep.amount.toFixed(2)} USD
                      {dep.originalCurrency && dep.originalCurrency !== 'USD' && dep.originalAmount
                        ? ` (${dep.originalAmount.toFixed(2)} ${dep.originalCurrency})`
                        : ''}
                    </div>
                    <div className="text-body-sm text-dark-on-surface-variant truncate">
                      {dep.userEmail} · Fee ${(dep.feeAmount || 0).toFixed(2)} · {dep.createdAt.slice(0, 10)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <a
                      href={`/api/wallet/receipt/${encodeURIComponent(dep.referenceCode)}?format=html`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
                    >
                      Receipt
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        setRefundTarget(dep);
                        setRefundReason('Refunded by administrator');
                        setAllowNegative(false);
                      }}
                      className="px-2.5 py-1 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
                    >
                      Refund
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Inline Refund Confirmation Modal */}
      {refundTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
            <h3 className="font-title text-title-lg text-dark-on-surface">
              Reverse &amp; Refund {refundTarget.referenceCode}
            </h3>
            <p className="font-body text-body-sm text-dark-on-surface-variant tabular-nums">
              Debits ${refundTarget.amount.toFixed(2)} USD from {refundTarget.userEmail} and records an immutable ledger
              reversal entry.
            </p>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Audit Reason</span>
              <input
                type="text"
                required
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <label className="flex items-center gap-2 text-body-sm">
              <input
                type="checkbox"
                checked={allowNegative}
                onChange={(e) => setAllowNegative(e.target.checked)}
              />
              <span>Allow negative wallet balance if funds were already spent</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="px-3.5 py-2 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyAction === 'refund'}
                onClick={handleConfirmRefund}
                className="px-3.5 py-2 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm disabled:opacity-50"
              >
                {busyAction === 'refund' ? 'Reversing...' : 'Confirm Refund Reversal'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
