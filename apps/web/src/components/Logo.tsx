export function Mark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label="AddrPass">
      <rect width="32" height="32" rx="8" fill="#1B1440" />
      <path d="M8 6h16a2 2 0 0 1 2 2v5.5a2.5 2.5 0 0 0 0 5V24a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-5.5a2.5 2.5 0 0 0 0-5V8a2 2 0 0 1 2-2Z" fill="#fff" />
      <rect x="10" y="8.5" width="5" height="5" rx="1.3" fill="#1B1440" />
      <rect x="11.7" y="10.2" width="1.6" height="1.6" rx=".4" fill="#fff" />
      <rect x="17" y="8.5" width="5" height="5" rx="1.3" fill="#1B1440" />
      <rect x="18.7" y="10.2" width="1.6" height="1.6" rx=".4" fill="#fff" />
      <rect x="10" y="18.5" width="5" height="5" rx="1.3" fill="#1B1440" />
      <rect x="11.7" y="20.2" width="1.6" height="1.6" rx=".4" fill="#fff" />
      <rect x="18.2" y="19.7" width="2.6" height="2.6" rx=".7" fill="#1B1440" />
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
