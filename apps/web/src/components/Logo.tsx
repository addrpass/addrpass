export function Mark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label="AddrPass">
      <rect width="32" height="32" rx="8" fill="#1B1440" />
      <circle cx="16" cy="13" r="4.2" fill="#fff" />
      <path d="M14 15.5L12.6 24h6.8L18 15.5Z" fill="#fff" />
      <circle cx="16" cy="13" r="1.6" fill="#6C50D0" />
    </svg>
  );
}

export function Arrow() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 8h10M9 4l4 4-4 4" />
    </svg>
  );
}
