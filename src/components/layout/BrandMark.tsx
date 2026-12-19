import { useId } from 'react';

export function BrandMark() {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const glowId = `${uid}-glow`;
  const outerId = `${uid}-outer`;
  const innerId = `${uid}-inner`;

  return (
    <svg
      viewBox="0 0 512 512"
      width="100%"
      height="100%"
      fill="none"
      style={{ display: 'block' }}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <radialGradient id={glowId} cx="50%" cy="50%" r="48%">
          <stop offset="0%" stopColor="#EA6A47" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#EA6A47" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={outerId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#E4E8EF" />
        </linearGradient>
        <linearGradient id={innerId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FF784E" />
          <stop offset="100%" stopColor="#DE4922" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" fill={`url(#${glowId})`} />
      <path
        d="M 368.05 173.72 A 128 128 0 1 0 362.08 344.92"
        stroke={`url(#${outerId})`}
        strokeWidth="44"
        strokeLinecap="round"
      />
      <path
        d="M 315.50 205.47 A 68 68 0 1 0 326.37 294.03"
        stroke={`url(#${innerId})`}
        strokeWidth="40"
        strokeLinecap="round"
      />
    </svg>
  );
}
