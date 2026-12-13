/** Pale hills at the foot of a positioned box. Decorative. `height` in pixels. */
export default function Landscape({ height }: { height: number }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 1440 420" preserveAspectRatio="none" className="hills" style={{ height }}>
      <path d="M0 150C180 60 330 70 520 140S900 210 1090 110 1330 60 1440 100V420H0Z" fill="#E6E0FA" />
      <path d="M0 240C160 170 300 150 470 200S800 310 1000 220 1290 130 1440 170V420H0Z" fill="#D5CCF4" />
      <path d="M0 270C200 250 360 280 560 330S930 330 1130 260 1350 220 1440 240V420H0Z" fill="#BDB1EA" />
      <path d="M0 360C260 310 480 330 760 375S1230 370 1440 320V420H0Z" fill="#8F7FD3" />
    </svg>
  );
}
