// Draws the cover of each blog article. Three files of one drawing:
// public/covers/slug.jpg                      1456 × 762 (1.91:1), for the website
// build/substack/covers/N-slug-preview.png    the same, for Substack
// build/substack/covers/N-slug.png            1456 × 1048, the whole drawing
// The first two are the band from y = 143 to y = 905, so everything that matters
// sits inside it. No titles: Substack sets the title beside the picture.
//
//   node scripts/covers.mjs
//
// Uses the browser of the end-to-end tests (npm run setup in e2e/).
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(join(here, "../../../e2e/package.json"))("@playwright/test");
const out = join(here, "..", "build", "substack", "covers");
const site = join(here, "..", "public", "covers");
mkdirSync(out, { recursive: true });
mkdirSync(site, { recursive: true });

const INK = "#1b1440", VIOLET = "#6c50d0", DEEP = "#4a3e8a", WASH = "#ebe5ff", CORAL = "#ff7e6b";

/** Sky, then three hills. `s` the sky from top to horizon, `h` the hills: back, left, right. */
const scene = (s, h) => `
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">${s.map((c, i) => `<stop offset="${i / (s.length - 1)}" stop-color="${c}"/>`).join("")}</linearGradient>
    ${h.map(([a, b], i) => `<linearGradient id="h${i}" x1="0" y1="0" x2="${i ? 1 : 0}" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`).join("")}
    <filter id="soft" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="28" stdDeviation="30" flood-color="${INK}" flood-opacity=".28"/></filter>
    <filter id="low" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="${INK}" flood-opacity=".2"/></filter>
  </defs>
  <rect width="1456" height="1048" fill="url(#sky)"/>
  <path d="M0 690 C 262 570 566 620 808 675 S 1232 600 1456 665 V1048 H0Z" fill="url(#h0)"/>
  <path d="M0 760 C 260 720 520 830 850 1048 H0Z" fill="url(#h1)"/>
  <path d="M1456 715 C 1225 750 1010 865 770 1048 H1456Z" fill="url(#h2)"/>`;

/** The pass: a ticket with a notch on each side, as in the mark. */
const pass = (x, y, w, h, r = 34, n = 26) => {
  const m = y + h / 2;
  return `M${x + r} ${y}H${x + w - r}a${r} ${r} 0 0 1 ${r} ${r}V${m - n}a${n} ${n} 0 0 0 0 ${2 * n}V${y + h - r}a${r} ${r} 0 0 1 -${r} ${r}H${x + r}a${r} ${r} 0 0 1 -${r} -${r}V${m + n}a${n} ${n} 0 0 0 0 -${2 * n}V${y + r}a${r} ${r} 0 0 1 ${r} -${r}Z`;
};
/** A code that looks like one: three finder squares and a fixed pattern. It cannot be scanned. */
const code = (x, y, size, c = INK) => {
  const n = 21, u = size / n;
  let d = "";
  let seed = 7;
  for (let r = 0; r < n; r++)
    for (let k = 0; k < n; k++) {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      if ((r < 8 && (k < 8 || k > 12)) || (r > 12 && k < 8)) continue;
      if (seed / 2147483648 > 0.5) d += `M${x + k * u} ${y + r * u}h${u + 0.3}v${u + 0.3}h-${u + 0.3}z`;
    }
  const eye = (a, b) => `<rect x="${a + u / 2}" y="${b + u / 2}" width="${6 * u}" height="${6 * u}" rx="${u}" fill="none" stroke="${c}" stroke-width="${u}"/><rect x="${a + 2 * u}" y="${b + 2 * u}" width="${3 * u}" height="${3 * u}" rx="${u * 0.5}" fill="${c}"/>`;
  return `<path d="${d}" fill="${c}"/>${eye(x, y)}${eye(x + 14 * u, y)}${eye(x, y + 14 * u)}`;
};
const house = (x, y, k, { wall = "#fff", roof = INK, door = VIOLET, pane = "#ffddb0", extra = "" } = {}) => `
  <g transform="translate(${x} ${y}) scale(${k})" ${extra}>
    <path d="M-62 -70V0H62V-70Z" fill="${wall}"/><path d="M-84 -62L0 -136L84 -62Z" fill="${roof}" stroke="${roof}" stroke-width="10" stroke-linejoin="round"/>
    <rect x="-40" y="-44" width="28" height="44" rx="5" fill="${door}"/><rect x="8" y="-46" width="34" height="28" rx="5" fill="${pane}"/>
  </g>`;
const pin = (x, y, k, fill, dot = "#fff", o = 1) => `<g transform="translate(${x} ${y}) scale(${k})" opacity="${o}"><path d="M0 0C-12 -20 -34 -36 -34 -64a34 34 0 1 1 68 0C34 -36 12 -20 0 0Z" fill="${fill}"/><circle cy="-64" r="13" fill="${dot}"/></g>`;
const t = (x, y, size, s, { f = "mono", w = 600, c = INK, a = "start", ls = 0 } = {}) =>
  `<text x="${x}" y="${y}" font-family="${{ mono: "JetBrains Mono", body: "Nunito", display: "Bricolage Grotesque", zh: "PingFang SC" }[f]}" font-weight="${w}" font-size="${size}" fill="${c}" text-anchor="${a}" letter-spacing="${ls}">${s}</text>`;
const dots = (x, y, n, r, gap, c = DEEP) => Array.from({ length: n }, (_, i) => `<circle cx="${x + i * gap}" cy="${y}" r="${r}" fill="${c}"/>`).join("");

const DAWN = [["#ff9fb6", "#ff7e6b"], ["#8e9bff", "#3b36b8"], ["#4a3fc4", "#1b1440"]];

const COVERS = {
  // Card and phone are covered. The address is still written out.
  "the-last-thing-you-hand-over-in-full": () => {
    const small = (y, label, body) => `<g filter="url(#low)"><path d="${pass(318, y, 820, 132, 28, 20)}" fill="#fff" fill-opacity=".82"/></g>${t(376, y + 76, 24, label, { c: DEEP, ls: 2 })}${body}`;
    return scene(["#bfcbff", "#e4c9f4", "#ffc9d8", "#ffddb0"], DAWN) +
      small(176, "CARD", dots(560, 242, 12, 11, 34) + t(992, 254, 34, "4471", { c: DEEP })) +
      small(332, "PHONE", dots(560, 398, 12, 11, 34) + t(992, 410, 34, "0417", { c: DEEP })) +
      `<g filter="url(#soft)"><rect x="248" y="500" width="960" height="360" rx="34" fill="#fff"/></g>` +
      t(318, 572, 24, "ADDRESS", { c: "#b42318", ls: 2 }) +
      t(316, 662, 70, "Anna Example", { f: "display", w: 800, ls: -1.5 }) +
      t(316, 742, 56, "12 Station Road, flat 3", { f: "display", w: 700, ls: -1 }) +
      t(316, 814, 56, "1012 AB Amsterdam", { f: "display", w: 700, ls: -1 });
  },
  // The label as the standard wants it: part of the name, the number and the door are covered.
  "china-privacy-waybill": () =>
    scene(["#ffd9c2", "#ffc3b8", "#ffb0a4"], [["#ff8f7c", "#f0604f"], ["#e0705f", "#8d2f45"], ["#7a2c55", "#2a1440"]]) +
    `<g filter="url(#soft)">
      <path d="M300 250L728 150L1156 250V800L728 906L300 800Z" fill="#c98f5c"/>
      <path d="M300 250L728 350L1156 250L728 150Z" fill="#e6b885"/><path d="M300 250L728 350V906L300 800Z" fill="#d9a56f"/><path d="M1156 250L728 350V906L1156 800Z" fill="#b97f4d"/>
      <path d="M482 207L910 308V420L860 432V320L432 219Z" fill="#f6dcb8" opacity=".85"/></g>
    <g transform="matrix(1 .2336 0 1 338 318)"><rect width="352" height="398" rx="14" fill="#fff"/>
      ${code(26, 26, 142)}
      ${t(196, 62, 22, "ZONE", { c: DEEP, ls: 2 })}${t(194, 122, 54, "310-07", { f: "display", w: 800, ls: -2 }).replace('font-size="54"', 'font-size="42"')}
      <path d="M26 196H326" stroke="${WASH}" stroke-width="4"/>
      ${t(26, 250, 38, "王", { f: "zh" })}<rect x="72" y="218" width="84" height="38" rx="8" fill="${INK}"/>
      ${t(26, 310, 32, "138", {})}<rect x="92" y="282" width="138" height="34" rx="8" fill="${INK}"/>${t(240, 310, 32, "21", {})}
      ${t(26, 368, 32, "文三路", { f: "zh" })}<rect x="134" y="340" width="152" height="34" rx="8" fill="${INK}"/></g>`,
  // Seven characters stay where they are. The house behind them changes.
  "japan-digital-address": () => {
    const chars = ["A", "B", "C", "1", "2", "D", "6"];
    const x = (i) => 188 + i * 148 + (i > 2 ? 46 : 0);
    return scene(["#dfe4ff", "#e6dcff", "#f9d9ea"], [["#f5b5cf", "#e88bb0"], ["#8e9bff", "#4a46c8"], ["#5a4fd0", "#231a58"]]) +
      `<path d="M728 452C728 590 1060 560 1060 668" fill="none" stroke="${VIOLET}" stroke-width="8" stroke-linecap="round"/>
       <path d="M728 452C728 590 396 560 396 668" fill="none" stroke="${DEEP}" stroke-width="6" stroke-dasharray="4 20" stroke-linecap="round" opacity=".6"/>` +
      chars.map((c, i) => `<g filter="url(#low)"><rect x="${x(i)}" y="232" width="132" height="190" rx="26" fill="#fff"/></g>${t(x(i) + 66, 366, 108, c, { f: "display", w: 800, a: "middle" })}`).join("") +
      `<rect x="${x(2) + 144}" y="320" width="34" height="13" rx="6.5" fill="${INK}"/><circle cx="728" cy="452" r="17" fill="${VIOLET}"/>` +
      `<g filter="url(#low)">${house(1060, 880, 1.45)}</g>` +
      `<g transform="translate(396 880) scale(1.45)" fill="#fff" fill-opacity=".14" stroke="#fff" stroke-width="5" stroke-dasharray="12 11" stroke-linejoin="round" stroke-linecap="round"><path d="M-62 -62V0H62V-62"/><path d="M-84 -62L0 -136L84 -62Z"/></g>`;
  },
  // The grid says where. The slip on top says who may ask, and until when.
  "india-dhruva-consent": () => {
    const g = ["FC98", "J327", "K456", "LMPT"], s = 150, x0 = 126, y0 = 224;
    let grid = "";
    g.forEach((row, r) => [...row].forEach((c, k) => {
      const on = r === 1 && k === 1;
      grid += `<rect x="${x0 + k * s + 5}" y="${y0 + r * s + 5}" width="${s - 10}" height="${s - 10}" rx="20" fill="${on ? VIOLET : "#fff"}" fill-opacity="${on ? 1 : 0.6}"/>`;
      grid += on
        ? Array.from({ length: 16 }, (_, i) => `<rect x="${x0 + k * s + 17 + (i % 4) * 29.5}" y="${y0 + r * s + 17 + Math.floor(i / 4) * 29.5}" width="26" height="26" rx="6" fill="${i === 6 ? "#ffddb0" : "#fff"}" fill-opacity="${i === 6 ? 1 : 0.24}"/>`).join("")
        : t(x0 + k * s + s / 2, y0 + r * s + s / 2 + 22, 60, c, { f: "display", w: 800, a: "middle", c: DEEP });
    }));
    const line = (y, a, b) => `${t(716, y, 25, a, { c: DEEP, ls: 1 })}${t(1226, y, 30, b, { f: "body", w: 800, a: "end" })}<path d="M716 ${y + 26}H1226" stroke="${WASH}" stroke-width="4"/>`;
    return scene(["#ffe9c4", "#ffd6a0", "#ffc08a"], [["#ffa768", "#f2793f"], ["#3fa58c", "#176457"], ["#1f7a68", "#123a44"]]) + grid +
      `<g filter="url(#soft)"><path d="${pass(700, 274, 630, 500, 38, 30)}" fill="#fff"/></g><g transform="translate(44 -8)">` +
      t(714, 384, 62, "name@suffix", { f: "display", w: 800, ls: -1.5 }) +
      line(462, "FOR", "One shop") + line(540, "PURPOSE", "One delivery") + line(618, "UNTIL", "Friday, 18:00") +
      `<rect x="716" y="676" width="250" height="68" rx="18" fill="${INK}"/>${t(841, 720, 29, "Allow", { f: "body", w: 800, a: "middle", c: "#fff" })}
       <rect x="984" y="678" width="242" height="64" rx="17" fill="#fff" stroke="${INK}" stroke-width="4"/>${t(1105, 720, 29, "Revoke", { f: "body", w: 800, a: "middle" })}</g>`;
  },
  // One house, and every copy of its address still points at it.
  "what-a-leaked-address-costs": () => {
    const P = [[190, 300, 1], [330, 215, 0.8], [318, 440, 1.25], [470, 330, 1.05], [520, 520, 1.35], [628, 250, 0.85], [835, 262, 0.9], [925, 505, 1.4], [985, 335, 1.05], [1128, 455, 1.2], [1130, 230, 0.8], [1270, 325, 1]];
    return scene(["#120d30", "#2c2478", "#6a4aa8", "#c9719c"], [["#8a4a93", "#4b2a78"], ["#3b36b8", "#1b1440"], ["#2c2478", "#0f0a28"]]) +
      Array.from({ length: 34 }, (_, i) => `<circle cx="${(i * 397) % 1456}" cy="${(i * 173) % 420}" r="${1.6 + (i % 3)}" fill="#fff" opacity="${0.25 + (i % 4) * 0.12}"/>`).join("") +
      P.map(([x, y]) => `<path d="M${x} ${y + 12}Q${(x + 728) / 2} ${y + 190} 728 640" fill="none" stroke="#ffddb0" stroke-width="3.5" stroke-dasharray="2 13" stroke-linecap="round" opacity=".55"/>`).join("") +
      P.map(([x, y, k], i) => pin(x, y, k, i % 3 === 1 ? "#ffc9d8" : CORAL, "#1b1440")).join("") +
      `<radialGradient id="glow"><stop offset="0" stop-color="#ffddb0" stop-opacity=".55"/><stop offset="1" stop-color="#ffddb0" stop-opacity="0"/></radialGradient><circle cx="728" cy="770" r="290" fill="url(#glow)"/>` +
      house(728, 882, 1.75, { wall: "#f3f1fb", roof: "#1b1440", door: "#4a3e8a", pane: "#ffc46b" });
  },
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1456, height: 1048 } });
const clip = { x: 0, y: 143, width: 1456, height: 762 };
let n = 0;
for (const [slug, draw] of Object.entries(COVERS)) {
  await page.setContent(`<!doctype html><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@700;800&family=JetBrains+Mono:wght@600&family=Nunito:wght@800&display=block"><style>body{margin:0}svg{display:block}</style><svg xmlns="http://www.w3.org/2000/svg" width="1456" height="1048">${draw()}</svg>`, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  const file = join(out, `${++n}-${slug}.png`);
  await page.screenshot({ path: file });
  await page.screenshot({ path: file.replace(".png", "-preview.png"), clip });
  await page.screenshot({ path: join(site, `${slug}.jpg`), type: "jpeg", quality: 86, clip });
  console.log(file);
}
await browser.close();
