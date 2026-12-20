export function LogoMark({ size = 36, className = "" }: { size?: number; className?: string }) {
  return (
    <svg
      className={`logo-mark ${className}`}
      width={size}
      height={size}
      viewBox="0 0 512 512"
      role="img"
      aria-label="OR Console"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id="or-bg" x1="64" y1="32" x2="450" y2="492" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#071229" />
          <stop offset="0.52" stopColor="#10275d" />
          <stop offset="1" stopColor="#1e4fd4" />
        </linearGradient>
        <linearGradient id="or-warm" x1="88" y1="178" x2="256" y2="356" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffc15a" />
          <stop offset="0.52" stopColor="#ff7a2f" />
          <stop offset="1" stopColor="#f04424" />
        </linearGradient>
        <linearGradient id="or-ice" x1="270" y1="180" x2="430" y2="370" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#cfe1ff" />
        </linearGradient>
        <radialGradient id="or-warm-glow" cx="0" cy="0" r="1" gradientTransform="translate(114 390) rotate(-47) scale(224)" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ff8a3d" stopOpacity="0.5" />
          <stop offset="1" stopColor="#ff8a3d" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="or-blue-glow" cx="0" cy="0" r="1" gradientTransform="translate(414 112) rotate(135) scale(226)" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#5ca6ff" stopOpacity="0.42" />
          <stop offset="1" stopColor="#5ca6ff" stopOpacity="0" />
        </radialGradient>
        <filter id="or-shadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="12" stdDeviation="14" floodColor="#030817" floodOpacity="0.38" />
        </filter>
      </defs>
      <rect x="20" y="20" width="472" height="472" rx="126" fill="url(#or-bg)" />
      <rect x="22" y="22" width="468" height="468" rx="124" fill="url(#or-warm-glow)" />
      <rect x="22" y="22" width="468" height="468" rx="124" fill="url(#or-blue-glow)" />
      <rect x="25" y="25" width="462" height="462" rx="121" fill="none" stroke="#ffffff" strokeOpacity="0.16" strokeWidth="3" />
      <path d="M82 334C58 235 107 138 204 101" fill="none" stroke="#d7e7ff" strokeOpacity="0.17" strokeWidth="10" strokeLinecap="round" />
      <circle cx="82" cy="334" r="12" fill="#a9ceff" />
      <circle cx="204" cy="101" r="9" fill="#ffc076" />
      <g filter="url(#or-shadow)">
        <circle cx="164" cy="264" r="79" fill="none" stroke="url(#or-warm)" strokeWidth="47" />
        <path d="M278 182V344" fill="none" stroke="url(#or-ice)" strokeWidth="47" strokeLinecap="round" />
        <path d="M278 203H347C389 203 396 283 347 283H278" fill="none" stroke="url(#or-ice)" strokeWidth="45" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M329 283L407 346" fill="none" stroke="url(#or-ice)" strokeWidth="47" strokeLinecap="round" />
      </g>
    </svg>
  );
}
