import React, { useEffect, useRef, useState } from 'react';
import { LampIntroPhase, ThreeLampBoyScene } from './ThreeLampBoyScene';

export const CINASTAR_LAMP_LIT_KEY = 'cinastar_lamp_lit';
const LEGACY_LAMP_KEY = 'cinamax_admin_lamp_lit';
const OLD_ADMIN_LAMP_KEY = 'cinastar_admin_lamp_lit';

export function clearLampLitState(): void {
  try {
    window.sessionStorage.removeItem(CINASTAR_LAMP_LIT_KEY);
    window.sessionStorage.removeItem(OLD_ADMIN_LAMP_KEY);
    window.sessionStorage.removeItem(LEGACY_LAMP_KEY);
  } catch {
    // ignore storage errors
  }
}

interface CinematicLampIntroProps {
  onBackToStorefront?: () => void;
  titleLabel?: string;
  subtitleHint?: string;
  logoutNotice?: string | null;
  resetToken?: number;
  children: React.ReactNode;
}

export const CinematicLampIntro: React.FC<CinematicLampIntroProps> = ({
  onBackToStorefront,
  logoutNotice = null,
  resetToken = 0,
  children,
}) => {
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [isLit, setIsLit] = useState<boolean>(() => {
    if (logoutNotice) return false;
    try {
      return window.sessionStorage.getItem(CINASTAR_LAMP_LIT_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [isRevealed, setIsRevealed] = useState<boolean>(() => {
    if (logoutNotice) return false;
    try {
      return window.sessionStorage.getItem(CINASTAR_LAMP_LIT_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [isAnimating, setIsAnimating] = useState(false);
  const [phase, setPhase] = useState<LampIntroPhase>(() => (isLit ? 'revealed' : 'idle'));

  const revealTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mq.matches);
    const handler = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  useEffect(() => {
    if (resetToken > 0 || logoutNotice) {
      clearLampLitState();
      if (revealTimerRef.current) window.clearTimeout(revealTimerRef.current);
      setIsAnimating(false);
      setIsRevealed(false);
      setIsLit(false);
      setPhase('idle');
    }
  }, [resetToken, logoutNotice]);

  useEffect(() => {
    return () => {
      if (revealTimerRef.current) window.clearTimeout(revealTimerRef.current);
    };
  }, []);

  const handlePhaseChange = (nextPhase: LampIntroPhase) => {
    setPhase(nextPhase);
    if (nextPhase === 'ignited') {
      setIsLit(true);
      try {
        window.sessionStorage.setItem(CINASTAR_LAMP_LIT_KEY, '1');
      } catch {
        // ignore storage errors
      }
    }
  };

  const handleAnimationComplete = () => {
    setIsLit(true);
    setIsAnimating(false);
    setPhase('revealed');
    try {
      window.sessionStorage.setItem(CINASTAR_LAMP_LIT_KEY, '1');
    } catch {
      // ignore storage errors
    }
    if (revealTimerRef.current) window.clearTimeout(revealTimerRef.current);
    if (prefersReducedMotion) {
      setIsRevealed(true);
      return;
    }
    revealTimerRef.current = window.setTimeout(() => {
      setIsRevealed(true);
    }, 280);
  };

  const handleClickStart = () => {
    if (isAnimating || isLit) return;
    if (prefersReducedMotion) {
      setIsLit(true);
      setPhase('revealed');
      try {
        window.sessionStorage.setItem(CINASTAR_LAMP_LIT_KEY, '1');
      } catch {
        // ignore
      }
      setIsRevealed(true);
      return;
    }
    setIsAnimating(true);
    setPhase('appear');
  };

  const turnOffLamp = () => {
    if (revealTimerRef.current) window.clearTimeout(revealTimerRef.current);
    clearLampLitState();
    setIsAnimating(false);
    setIsRevealed(false);
    setIsLit(false);
    setPhase('idle');
  };

  const lightBloomActive = isLit || phase === 'ignited' || phase === 'revealed';

  return (
    <div className="relative min-h-[100dvh] w-full overflow-x-hidden bg-black text-dark-on-surface flex flex-col items-center justify-between select-none">
      {/* Fullscreen Three.js 3D Hanging Lamp + Articulated Human Boy Stage */}
      <div className="fixed inset-0 z-0 bg-black">
        <ThreeLampBoyScene
          activeAnimation={isAnimating}
          isLit={isLit}
          prefersReducedMotion={prefersReducedMotion}
          onPhaseChange={handlePhaseChange}
          onAnimationComplete={handleAnimationComplete}
        />
      </div>

      {/* Warm Golden-Yellow Screen Illumination Spread Overlay */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 z-[1] ${
          prefersReducedMotion ? '' : 'transition-opacity duration-700 ease-out'
        }`}
        style={{
          opacity: lightBloomActive ? 1 : 0,
          background:
            'radial-gradient(ellipse 960px 760px at 50% 24%, rgba(245, 197, 24, 0.30) 0%, rgba(212, 175, 55, 0.14) 36%, rgba(16, 13, 6, 0.90) 74%, #09090B 100%)',
        }}
      />

      {/* Post-Reveal Navigation Controls (Hidden during initial black-screen lamp state) */}
      <div
        className={`relative z-20 w-full max-w-6xl flex items-center justify-between pt-4 px-4 ${
          prefersReducedMotion ? '' : 'transition-opacity duration-500'
        } ${isRevealed ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'}`}
      >
        {onBackToStorefront ? (
          <button
            type="button"
            tabIndex={isRevealed ? 0 : -1}
            onClick={onBackToStorefront}
            className="px-3.5 py-2 rounded border bg-dark-surface-container/90 border-dark-outline-variant text-dark-on-surface-variant hover:text-dark-on-surface hover:border-dark-primary text-label-sm font-label whitespace-nowrap shrink-0 transition-colors"
          >
            ← Back to CinaStar
          </button>
        ) : (
          <span />
        )}

        {isRevealed && (
          <button
            type="button"
            onClick={turnOffLamp}
            className="px-3.5 py-2 rounded bg-dark-surface-container/90 border border-dark-outline-variant text-label-sm font-label text-dark-primary hover:border-dark-primary whitespace-nowrap shrink-0 transition-colors"
          >
            Turn Off Lamp
          </button>
        )}
      </div>

      {/* Initial Pure-Black Screen Action: ONLY the [ CLICK ] button directly underneath the hanging lamp */}
      {!isLit && !isAnimating && (
        <div className="fixed inset-x-0 top-[53%] sm:top-[52%] z-20 flex flex-col items-center justify-center px-4">
          <button
            type="button"
            onClick={handleClickStart}
            aria-label="Click to turn on the CinaStar lamp"
            className="group relative min-w-[148px] min-h-[50px] px-8 py-3 rounded-lg bg-[#09090B]/95 border-2 border-[#F5C518] text-[#F5C518] font-display text-base sm:text-lg tracking-[0.22em] uppercase shadow-[0_0_26px_rgba(245,197,24,0.28)] hover:shadow-[0_0_38px_rgba(245,197,24,0.52)] hover:bg-[#171306] active:scale-[0.97] transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F5C518] focus-visible:ring-offset-2 focus-visible:ring-offset-black cursor-pointer touch-manipulation"
          >
            <span className="relative z-10">[ CLICK ]</span>
            {!prefersReducedMotion && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -inset-[3px] rounded-[10px] border border-[#F5C518]/35 animate-pulse"
              />
            )}
          </button>
        </div>
      )}

      {/* Illuminated CinaStar Login Interface (Completely Hidden & Non-Interactive Until Reveal Finishes) */}
      <div
        aria-hidden={!isRevealed}
        inert={!isRevealed ? true : undefined}
        className={`relative z-10 w-full max-w-lg mx-auto my-auto px-4 py-6 ${
          prefersReducedMotion ? '' : 'transition-all duration-500 ease-out'
        } ${
          isRevealed
            ? 'opacity-100 translate-y-0 pointer-events-auto visible'
            : 'opacity-0 translate-y-6 pointer-events-none invisible select-none'
        }`}
      >
        {children}
      </div>

      <div
        className={`relative z-10 pb-4 text-center text-label-sm text-zinc-500 font-label ${
          isRevealed ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        {isRevealed ? 'CinaStar Studio · Universal Encrypted Session Gate' : ''}
      </div>
    </div>
  );
};
