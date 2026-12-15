import React, { useEffect } from 'react';
import { VideoResolution } from '../types/platform';
import { CinaStarVideoPlayer, PlayerEpisodeRef } from './CinaStarVideoPlayer';

export type { PlayerEpisodeRef };

export interface PlayerSession {
  title: string;
  subtitle: string;
  posterUrl?: string | null;
  quality: string;
  durationMinutes: number;
  targetType?: 'movie' | 'series';
  targetId?: string;
  episodeCode?: string;
  trailerUrl?: string | null;
  streamUrl?: string | null;
  initialResolution?: VideoResolution | null;
  episodes?: PlayerEpisodeRef[];
  autoplayNext?: boolean;
  isTrailerMode?: boolean;
}

interface VideoPlayerModalProps {
  session: PlayerSession | null;
  defaultSubtitles?: boolean;
  isAuthenticated?: boolean;
  syncVersion?: number;
  onUpgradeRequired?: () => void;
  onSwitchEpisode?: (episodeCode: string) => void;
  onClose: () => void;
}

export const VideoPlayerModal: React.FC<VideoPlayerModalProps> = ({
  session,
  defaultSubtitles = true,
  isAuthenticated = false,
  syncVersion = 0,
  onUpgradeRequired,
  onSwitchEpisode,
  onClose,
}) => {
  useEffect(() => {
    if (!session) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [session, onClose]);

  if (!session) return null;

  const downloadHref =
    session.targetId && !session.isTrailerMode
      ? session.targetType === 'series' && session.episodeCode
        ? `/download/${encodeURIComponent(session.targetId)}?type=series&ep=${encodeURIComponent(session.episodeCode)}`
        : `/download/${encodeURIComponent(session.targetId)}`
      : undefined;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Playing ${session.title}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-dark-surface-container-lowest/95 flex items-center justify-center p-gutter-sm sm:p-gutter-lg overflow-y-auto"
    >
      <div className="max-w-5xl w-full">
        <CinaStarVideoPlayer
          title={session.title}
          subtitle={session.subtitle}
          posterUrl={session.posterUrl}
          targetType={session.targetType}
          targetId={session.targetId}
          episodeCode={session.episodeCode}
          initialResolution={session.initialResolution}
          trailerUrl={session.trailerUrl}
          isTrailerMode={session.isTrailerMode}
          directStreamUrl={session.streamUrl}
          defaultSubtitles={defaultSubtitles}
          isAuthenticated={isAuthenticated}
          syncVersion={syncVersion}
          autoplayNext={session.autoplayNext}
          episodes={session.episodes}
          downloadHref={downloadHref}
          compactHeader
          onSwitchEpisode={onSwitchEpisode}
          onUpgradeRequired={() => {
            onClose();
            onUpgradeRequired?.();
          }}
          headerRightSlot={
            <button
              type="button"
              aria-label="Close player"
              onClick={onClose}
              className="inline-flex items-center justify-center w-8 h-8 rounded bg-dark-surface-container-high text-dark-on-surface border border-dark-outline-variant hover:border-dark-primary"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                close
              </span>
            </button>
          }
        />
      </div>
    </div>
  );
};

