/** The dawn hills behind marketing pages. Decorative. */
export default function Landscape({ id = "h", className = "mk-hills" }: { id?: string; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 1440 520" preserveAspectRatio="none" className={className}>
      <defs>
        <linearGradient id={`${id}-b`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FF9FB6" />
          <stop offset="1" stopColor="#FF7E6B" />
        </linearGradient>
        <linearGradient id={`${id}-l`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8E9BFF" />
          <stop offset="1" stopColor="#3B36B8" />
        </linearGradient>
        <linearGradient id={`${id}-r`} x1="1" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4A3FC4" />
          <stop offset="1" stopColor="#1B1440" />
        </linearGradient>
      </defs>
      <path d="M0 200 C 260 90, 560 130, 800 180 S 1220 110 1440 170 V520 H0Z" fill={`url(#${id}-b)`} />
      <path d="M0 250 C 220 220, 430 310, 660 430 L 760 520 H0Z" fill={`url(#${id}-l)`} />
      <path d="M1440 220 C 1210 250, 1010 360, 780 520 H1440Z" fill={`url(#${id}-r)`} />
    </svg>
  );
}
