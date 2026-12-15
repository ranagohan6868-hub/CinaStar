import React, { useEffect, useState } from 'react';
import { CinaStarEmblem } from './CinaStarLogo';

interface MediaImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  fallbackLabel?: string;
  fallbackIcon?: string;
  posterTitle?: string;
  posterYear?: string;
  posterSubtitle?: string;
  loading?: 'lazy' | 'eager';
}

export const MediaImage: React.FC<MediaImageProps> = ({
  src,
  alt,
  className = 'w-full h-full object-cover',
  fallbackLabel = 'CinaStar Cinema',
  posterTitle,
  posterYear,
  posterSubtitle,
  loading = 'lazy',
}) => {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [src]);

  if (!src || hasError) {
    return (
      <div
        className="w-full h-full relative overflow-hidden bg-dark-surface-container-lowest flex flex-col items-center justify-center p-gutter-md text-center select-none"
        style={{
          backgroundImage:
            'radial-gradient(circle at 50% 28%, rgba(245, 197, 24, 0.14), rgba(9, 9, 11, 0.96) 72%)',
        }}
      >
        <div className="absolute inset-2 border border-dark-primary/15 rounded-sm pointer-events-none" />
        <CinaStarEmblem size={32} className="mb-2 opacity-90" />
        {posterTitle ? (
          <div className="flex flex-col items-center gap-1 max-w-[90%]">
            {posterYear && (
              <span className="font-label text-label-sm text-dark-primary tabular-nums">{posterYear}</span>
            )}
            <span className="font-title text-title-sm sm:text-title-md text-dark-on-surface line-clamp-3 text-balance">
              {posterTitle}
            </span>
            {posterSubtitle && (
              <span className="font-body text-body-sm text-dark-on-surface-variant line-clamp-1">
                {posterSubtitle}
              </span>
            )}
          </div>
        ) : fallbackLabel ? (
          <span className="font-label text-label-sm text-dark-on-surface-variant">{fallbackLabel}</span>
        ) : null}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading={loading}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setHasError(true)}
      className={className}
    />
  );
};
