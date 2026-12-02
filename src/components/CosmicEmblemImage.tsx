import { useState } from 'react';
import type { CosmicMode } from '../types/cosmic.ts';

interface CosmicEmblemImageProps {
  mode?: CosmicMode;
  className?: string;
  alt?: string;
}

export function CosmicEmblemImage({
  mode = 'normal',
  className = 'h-full w-full rounded-full object-cover',
  alt = 'COSMIC AI',
}: CosmicEmblemImageProps) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    const isBadmash = mode === 'badmash';
    const primary = isBadmash ? '#f43f5e' : '#38bdf8';
    const secondary = isBadmash ? '#a855f7' : '#6366f1';
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex items-center justify-center bg-[#070c1a] ${className}`}
      >
        <svg viewBox="0 0 120 120" className="h-[78%] w-[78%]" fill="none">
          <defs>
            <radialGradient id={`cosmicCore-${mode}`} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={primary} stopOpacity="0.95" />
              <stop offset="55%" stopColor={secondary} stopOpacity="0.55" />
              <stop offset="100%" stopColor={secondary} stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx="60" cy="60" r="46" stroke={primary} strokeOpacity="0.45" strokeWidth="1.5" />
          <circle
            cx="60"
            cy="60"
            r="34"
            stroke={secondary}
            strokeOpacity="0.6"
            strokeWidth="1.5"
            strokeDasharray="6 4"
          />
          <circle cx="60" cy="60" r="24" fill={`url(#cosmicCore-${mode})`} />
          <path
            d="M42 60c0-10 8-18 18-18s18 8 18 18-8 18-18 18"
            stroke="#e2e8f0"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <circle cx="60" cy="60" r="5" fill="#ffffff" />
        </svg>
      </div>
    );
  }

  return (
    <img
      src="/assets/cosmic-emblem.png"
      alt={alt}
      draggable={false}
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
