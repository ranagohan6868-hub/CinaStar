import React, { useEffect } from 'react';
import { GalleryStill } from '../types/catalog';
import { MediaImage } from './MediaImage';

interface LightboxModalProps {
  images: GalleryStill[];
  activeIndex: number | null;
  onClose: () => void;
  onChangeIndex: (nextIndex: number) => void;
}

export const LightboxModal: React.FC<LightboxModalProps> = ({
  images,
  activeIndex,
  onClose,
  onChangeIndex,
}) => {
  const isOpen = activeIndex !== null && images[activeIndex] !== undefined;
  const activeImage = isOpen && activeIndex !== null ? images[activeIndex] : null;

  useEffect(() => {
    if (!isOpen || activeIndex === null) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight' && images.length > 1) {
        onChangeIndex((activeIndex + 1) % images.length);
      } else if (e.key === 'ArrowLeft' && images.length > 1) {
        onChangeIndex((activeIndex - 1 + images.length) % images.length);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, activeIndex, images.length, onClose, onChangeIndex]);

  if (!isOpen || !activeImage || activeIndex === null) return null;

  return (
    <div
      id="lightbox-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Gallery image preview"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-dark-surface-container-lowest/90 flex items-center justify-center p-gutter-lg"
    >
      <div className="relative max-w-4xl w-full bg-dark-surface-container-high rounded-lg border border-dark-outline-variant overflow-hidden flex flex-col">
        <div className="flex items-center justify-between gap-gutter-md px-gutter-md py-gutter-sm border-b border-dark-outline-variant">
          <div className="flex items-center gap-gutter-sm min-w-0">
            <span className="font-title text-title-md text-dark-on-surface truncate">
              {activeImage.title}
            </span>
            <span className="font-label text-label-md text-dark-primary shrink-0 tabular-nums">
              {activeIndex + 1} / {images.length}
            </span>
          </div>
          <div className="flex items-center gap-gutter-xs shrink-0">
            {images.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Previous still frame"
                  onClick={() => onChangeIndex((activeIndex - 1 + images.length) % images.length)}
                  className="inline-flex items-center justify-center w-8 h-8 rounded bg-dark-surface-container text-dark-on-surface border border-dark-outline-variant hover:border-dark-primary transition-colors duration-state-change"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    chevron_left
                  </span>
                </button>
                <button
                  type="button"
                  aria-label="Next still frame"
                  onClick={() => onChangeIndex((activeIndex + 1) % images.length)}
                  className="inline-flex items-center justify-center w-8 h-8 rounded bg-dark-surface-container text-dark-on-surface border border-dark-outline-variant hover:border-dark-primary transition-colors duration-state-change"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    chevron_right
                  </span>
                </button>
              </>
            )}
            <button
              id="lightbox-close"
              type="button"
              aria-label="Close preview"
              onClick={onClose}
              className="inline-flex items-center justify-center w-8 h-8 rounded bg-dark-surface-container text-dark-on-surface border border-dark-outline-variant hover:border-dark-primary transition-colors duration-state-change"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                close
              </span>
            </button>
          </div>
        </div>
        <div className="aspect-video bg-dark-surface-container-lowest">
          <MediaImage
            src={activeImage.url}
            alt={activeImage.alt}
            className="w-full h-full object-contain"
            fallbackLabel="Still Frame Unavailable"
          />
        </div>
        <div className="px-gutter-md py-gutter-sm border-t border-dark-outline-variant flex items-center justify-between gap-gutter-md bg-dark-surface-container">
          <div className="min-w-0 flex flex-col">
            {activeImage.caption && (
              <span className="font-body text-body-sm text-dark-on-surface truncate">
                {activeImage.caption}
              </span>
            )}
            <span className="font-body text-body-sm text-dark-on-surface-variant truncate">
              {activeImage.alt}
            </span>
          </div>
          <span className="font-label text-label-md text-dark-primary shrink-0 tabular-nums">
            {activeImage.dimensions} · {activeImage.resolution}
          </span>
        </div>
      </div>
    </div>
  );
};
