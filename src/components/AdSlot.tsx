import React from 'react';
import { AdSlotSetting } from '../types/platform';

interface AdSlotProps {
  slot?: AdSlotSetting;
  isPremiumViewer?: boolean;
}

/**
 * Renders labeled, policy-compliant AdSense placement only when explicitly enabled by admin
 * and when the active viewer is not an ad-free Premium subscriber.
 */
export const AdSlot: React.FC<AdSlotProps> = ({ slot, isPremiumViewer = false }) => {
  if (!slot || !slot.isEnabled || isPremiumViewer) {
    return null;
  }

  return (
    <aside
      aria-label={`Advertisement: ${slot.slotName}`}
      className="max-w-7xl w-full mx-auto px-gutter-md sm:px-gutter-lg"
    >
      <div className="rounded-md border border-dark-outline-variant bg-dark-surface-container-low p-gutter-md flex flex-col sm:flex-row items-center justify-between gap-gutter-sm">
        <div className="flex flex-col gap-0.5">
          <span className="font-label text-label-sm uppercase tracking-wider text-dark-on-surface-variant">
            Advertisement · {slot.slotName}
          </span>
          <span className="font-body text-body-sm text-dark-on-surface-variant">
            {slot.adsensePublisherId && slot.adUnitId
              ? `Google AdSense Unit (${slot.adsensePublisherId} / ${slot.adUnitId})`
              : 'Ad slot enabled — configure Publisher ID and Ad Unit ID in Admin Console.'}
          </span>
        </div>
        {slot.adsensePublisherId && slot.adUnitId && (
          <ins
            className="adsbygoogle block min-h-[60px] min-w-[240px]"
            data-ad-client={slot.adsensePublisherId}
            data-ad-slot={slot.adUnitId}
            data-ad-format="auto"
            data-full-width-responsive="true"
          />
        )}
      </div>
    </aside>
  );
};
