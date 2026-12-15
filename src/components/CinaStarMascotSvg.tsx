import React from 'react';

interface CinaStarMascotSvgProps {
  size?: number;
  className?: string;
  pose?: 'polite' | 'reach';
}

/**
 * Reusable Official CinaStar Lamp Boy 2D Emblem / Fallback Sprite
 * Matches the 3D mascot: pure white spherical head, white humanoid body,
 * small yellow (#F5C518) square patches, formal black necktie, and black-and-yellow briefcase.
 */
export const CinaStarMascotSvg: React.FC<CinaStarMascotSvgProps> = ({
  size = 44,
  className = '',
  pose = 'polite',
}) => {
  const reaching = pose === 'reach';
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 80 112"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {/* Left Arm + Black-and-Yellow Professional Briefcase */}
      <path
        d="M27 52 L17 70"
        stroke="#FFFFFF"
        strokeWidth="6.5"
        strokeLinecap="round"
      />
      <rect x="20" y="54" width="4" height="4" fill="#F5C518" />
      <circle cx="16.5" cy="71.5" r="3.5" fill="#FFFFFF" />
      {/* Briefcase Handle + Body */}
      <path d="M12.5 73 C12.5 69.5 18.5 69.5 18.5 73" stroke="#14151B" strokeWidth="2.2" fill="none" />
      <rect x="6" y="74" width="19" height="15" rx="2.5" fill="#13141B" stroke="#2D2F3B" strokeWidth="1" />
      <rect x="6" y="74" width="19" height="5" rx="1.5" fill="#F5C518" />
      <rect x="13.5" y="78" width="4" height="3" rx="0.6" fill="#E6B822" />

      {/* Right Arm (Reaching or Polite Rest) */}
      <path
        d={reaching ? 'M53 52 L60 16' : 'M53 52 L61 70'}
        stroke="#FFFFFF"
        strokeWidth="6.5"
        strokeLinecap="round"
      />
      <rect x={reaching ? 53 : 54} y={reaching ? 36 : 55} width="4" height="4" fill="#F5C518" />
      <circle cx={reaching ? 60 : 61.5} cy={reaching ? 14.5 : 71.5} r="3.5" fill="#FFFFFF" />

      {/* White Legs & Clean White Feet */}
      <path d="M35 76 L33 98" stroke="#FFFFFF" strokeWidth="7" strokeLinecap="round" />
      <path d="M45 76 L47 98" stroke="#FFFFFF" strokeWidth="7" strokeLinecap="round" />
      <ellipse cx="32.5" cy="100.5" rx="5.5" ry="3.2" fill="#FFFFFF" />
      <ellipse cx="47.5" cy="100.5" rx="5.5" ry="3.2" fill="#FFFFFF" />

      {/* White Humanoid Torso */}
      <rect x="27" y="45" width="26" height="34" rx="11" fill="#FFFFFF" />
      {/* Yellow Square Patches on Torso */}
      <rect x="29" y="51" width="5" height="5" rx="0.5" fill="#F5C518" />
      <rect x="46" y="61" width="5" height="5" rx="0.5" fill="#F5C518" />
      <rect x="30" y="68" width="4.5" height="4.5" rx="0.5" fill="#F5C518" />

      {/* Formal Black Necktie + Gold Clip */}
      <polygon points="37.5,46 42.5,46 41.2,50 38.8,50" fill="#111218" />
      <polygon points="38.8,50 41.2,50 43,66 40,71 37,66" fill="#111218" />
      <rect x="38.5" y="58" width="3.8" height="1.4" fill="#F5C518" />

      {/* White Neck + Smooth Pure White Spherical Head */}
      <rect x="36.5" y="39" width="7" height="7" rx="2" fill="#FFFFFF" />
      <circle cx="40" cy="24" r="17" fill="#FFFFFF" />

      {/* Yellow Square Patches on Spherical Head (Consistent Framing) */}
      <rect x="27" y="13" width="4.5" height="4.5" rx="0.5" fill="#F5C518" />
      <rect x="48" y="12" width="4.5" height="4.5" rx="0.5" fill="#F5C518" />
      <rect x="24" y="25" width="4.5" height="4.5" rx="0.5" fill="#F5C518" />
      <rect x="51" y="26" width="4" height="4" rx="0.5" fill="#F5C518" />

      {/* Polite Intelligent Eyes & Calm Micro-Smile */}
      <ellipse cx="34.5" cy="24" rx="2.1" ry="2.7" fill="#14161D" />
      <ellipse cx="45.5" cy="24" rx="2.1" ry="2.7" fill="#14161D" />
      <circle cx="33.8" cy="23" r="0.7" fill="#FFFFFF" />
      <circle cx="44.8" cy="23" r="0.7" fill="#FFFFFF" />
      <path d="M37 30 Q40 32.2 43 30" stroke="#14161D" strokeWidth="1.4" strokeLinecap="round" fill="none" />
    </svg>
  );
};
