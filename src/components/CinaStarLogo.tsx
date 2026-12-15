import React from 'react';

interface CinaStarLogoProps {
  size?: number;
  className?: string;
}

export const CinaStarEmblem: React.FC<CinaStarLogoProps> = ({ size = 34, className = '' }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <rect width="64" height="64" rx="14" fill="#111114" />
      <rect x="1.5" y="1.5" width="61" height="61" rx="12.5" stroke="#F5C518" strokeOpacity="0.45" strokeWidth="2" />
      <circle cx="32" cy="32" r="20" stroke="#F5C518" strokeOpacity="0.22" strokeWidth="1.5" />
      <path d="M32 12L36.8 25.2L50 30L36.8 34.8L32 48L27.2 34.8L14 30L27.2 25.2L32 12Z" fill="#F5C518" />
      <polygon points="30,26 36.5,30 30,34" fill="#09090B" />
    </svg>
  );
};
