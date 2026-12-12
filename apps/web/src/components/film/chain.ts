/*
 * The film "The delivery chain": how a delivery is passed from the retailer to
 * a carrier, on to a partner, and scanned by a courier. One imperative
 * timeline, like flow.ts: every frame is a pure function of time. Each moment
 * is tied to the narration, to the start of a sentence or to a word in it, so
 * the picture follows the voice whatever the pace of the recording.
 */
import type { Caption, Film, Stage } from "./player";

const cl = (v: number) => Math.max(0, Math.min(1, v));
const seg = (t: number, a: number, b: number) => cl((t - a) / (b - a));
const eo = (x: number) => 1 - Math.pow(1 - x, 3);
const eio = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const lerp = (a: number, b: number, e: number) => a + (b - a) * e;
/** Rises from 0 to 1 and falls back, over d seconds from a. */
const bump = (t: number, a: number, d: number) => Math.sin(Math.PI * seg(t, a, a + d));

/* ---------- story: seven scenes and the end card ---------- */
const SCENES = [
  { lab: "The chain", hl: "One parcel. Many hands.", vo: "A parcel passes through many hands. The retailer. The carrier. A partner for the last mile. With AddrPass, each holds a pass. Not your address." },
  { lab: "Step 1 · Checkout", hl: "The retailer keeps a token.", vo: "At checkout, you approve the retailer's request. The retailer keeps a token with the order." },
  { lab: "Step 2 · Hand-over", hl: "The retailer passes on less than it holds.", vo: "To ship, the retailer passes the delivery on with one request. The carrier reads the zone. It sees the full address only when a courier scans." },
  { lab: "Step 3 · Last mile", hl: "The last mile can be passed on again.", vo: "For the last mile, the carrier can pass it on again, to a partner. Nobody passes on more than they hold." },
  { lab: "Step 4 · Delivery", hl: "Employed or contracted. Every scan is recorded.", vo: "Whoever delivers prints a label with a code, and sets a delivery window. The courier, employed or contracted, scans it in the delivery app. Every scan is recorded with the courier's ID." },
  { lab: "Step 5 · Your view", hl: "You see the whole chain.", vo: "You see the whole chain under your pass. Who holds access, and who passed it on. Cut one link. Or revoke the pass, and everyone loses access at once." },
  { lab: "Step 6 · Delivered", hl: "Delivered. Every link goes dark.", vo: "On delivery, the pass expires. Nobody in the chain can read the address." },
  { lab: "", hl: "", vo: "Retailers ship without storing addresses. Carriers route by zone. You see every hand-off. AddrPass. One pass. Every hand accounted for." },
];

/** Moments inside a sentence, named after the words being said: [scene, words]. */
const WORDS = {
  "approve": [1, "approve"],
  "token": [1, "token"],
  "passes": [2, "passes the delivery"],
  "zone": [2, "zone"],
  "courierScans": [2, "courier scans"],
  "passAgain": [3, "pass it on"],
  "partner": [3, "partner"],
  "label": [4, "label"],
  "window": [4, "delivery window"],
  "scans": [4, "scans"],
  "recorded": [4, "recorded"],
  "chain": [5, "whole chain"],
  "revoke": [5, "revoke"],
  "expires": [6, "expires"],
} as const;

/*
 * Timings in seconds, written by the narration build: CUES are the scene starts
 * and the end, TIMED the start of each sentence, MARKS the WORDS above.
 */
const CUES = [0.0, 13.11, 19.35, 29.95, 37.21, 51.48, 64.59, 70.18, 81.49];
const TIMED: Caption[] = [[0.35, "A parcel passes through many hands."], [2.93, "The retailer."], [4.11, "The carrier."], [5.24, "A partner for the last mile."], [7.66, "With AddrPass, each holds a pass."], [10.72, "Not your address."], [13.46, "At checkout, you approve the retailer's request."], [16.51, "The retailer keeps a token with the order."], [19.7, "To ship, the retailer passes the delivery on with one request."], [24.02, "The carrier reads the zone."], [25.89, "It sees the full address only when a courier scans."], [30.3, "For the last mile, the carrier can pass it on again, to a partner."], [34.42, "Nobody passes on more than they hold."], [37.56, "Whoever delivers prints a label with a code, and sets a delivery window."], [42.3, "The courier, employed or contracted, scans it in the delivery app."], [47.45, "Every scan is recorded with the courier's ID."], [51.83, "You see the whole chain under your pass."], [54.64, "Who holds access, and who passed it on."], [58.62, "Cut one link."], [60.07, "Or revoke the pass, and everyone loses access at once."], [64.94, "On delivery, the pass expires."], [67.48, "Nobody in the chain can read the address."], [70.53, "Retailers ship without storing addresses."], [72.59, "Carriers route by zone."], [74.27, "You see every hand-off."], [75.59, "AddrPass."], [76.57, "One pass."], [77.5, "Every hand accounted for."]];
const MARKS: Record<keyof typeof WORDS, number> = {"approve": 14.57, "token": 17.55, "passes": 21.26, "zone": 25.18, "courierScans": 28.08, "passAgain": 32.18, "partner": 33.55, "label": 39.02, "window": 40.86, "scans": 45.06, "recorded": 48.52, "chain": 52.34, "revoke": 60.7, "expires": 66.33};
const AUDIO = "/film/chain.mp3";

const sentences = (text: string) => text.match(/[^.!?]+[.!?]+/g)!.length;
const FIRST: number[] = [];
SCENES.reduce((n, s) => (FIRST.push(n), n + sentences(s.vo)), 0);
/** When sentence j of scene k begins. */
const at = (k: number, j: number) => TIMED[FIRST[k] + j][0];
const END = CUES[CUES.length - 1];

/* ---------- moments ---------- */
const M = MARKS;
/** The token flies: you to the retailer, the retailer to the carrier, the carrier to the partner. */
const FLY: [number, number][] = [
  [M.token - 0.9, M.token],
  [M.passes, M.passes + 0.9],
  [M.passAgain, Math.max(M.partner, M.passAgain + 0.8)],
];
const SCAN = M.scans;
const SHOWN = SCAN + 0.9;
/** The pass expires. */
const GONE = M.expires + 0.35;

/* ---------- stage ---------- */
const INK = "#1B1440";
const VIO = "#6C50D0";
const DEEP = "#4A3E8A";
const RED = "#B42318";
const GREEN = "#047857";
/** You, the retailer, the carrier, the partner, the courier. */
const X = [190, 600, 1000, 1380, 1690];
const NAMES = ["You", "Retailer", "Carrier", "Partner", "Courier"];
/** Where the parcel rests: at the retailer, the carrier and the partner, and at home. */
const REST = [770, 1185, 1545, 360];
const GROUND = 756;

const QR = `<svg width="170" height="170" viewBox="0 0 11 11" fill="${INK}"><path d="M0 0h3v3H0zM8 0h3v3H8zM0 8h3v3H0zM4 0h1v1H4zM6 0h1v2H6zM4 2h2v1H4zM0 4h2v1H0zM3 4h1v2H3zM5 4h2v1H5zM8 4h1v1H8zM10 4h1v2h-1zM1 6h1v1H1zM4 6h1v1H4zM6 6h2v1H6zM4 8h1v1H4zM6 8h1v2H6zM8 8h1v1H8zM10 8h1v1h-1zM4 10h1v1H4zM8 10h3v1H8zM9 6h1v1H9z"/></svg>`;
const LOGO = `<svg width="84" height="84" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="${INK}"/><circle cx="16" cy="13" r="4.2" fill="#fff"/><path d="M14 15.5L12.6 24h6.8L18 15.5Z" fill="#fff"/><circle cx="16" cy="13" r="1.6" fill="${VIO}"/></svg>`;

const MARKUP = `
<svg data-f="world" viewBox="0 0 1920 1080" aria-hidden="true"></svg>
<div class="abs" style="left:110px;top:56px;width:980px"><div class="lab" data-f="lab"></div><h2 class="hl" data-f="hl"></h2></div>
<div class="abs glass scr" data-f="c0"><div class="k">Hands on this parcel</div><div class="v" style="font-size:96px;line-height:1" data-f="n">0</div><div class="s" data-f="nl">&nbsp;</div></div>
<div class="abs glass scr" data-f="c1"><div class="k">Checkout request <span class="pill off" data-f="ok">Waiting for you</span></div><div class="v">Delivery address, for this order</div><div class="m" data-f="tok">ship_to: ap_tok_7X3K9M2P</div><div class="s" data-f="tokn">The order holds a token.</div></div>
<div class="abs glass scr" data-f="c2"><div class="k">Hand-over · one request</div><div class="m" data-f="r0">to: carrier</div><div class="m" data-f="r1">reads: zone</div><div class="m" data-f="r2">on a courier scan: full address</div></div>
<div class="abs glass scr" data-f="c3"><div class="k">Hand-over · again</div><div class="m" data-f="q0">to: partner</div><div class="m" data-f="q1">reads: zone · on a scan: full address</div><div class="s" data-f="q2">Never more than the carrier holds.</div></div>
<div class="abs glass scr" data-f="c4a" style="display:flex;gap:26px;align-items:center">${QR}<div><div class="k">Parcel label</div><div class="m" style="font-size:36px">AP-7X3K-9M2P</div><div class="s">Zone NL-AMS-101</div><div class="s">No name. No street.</div></div></div>
<div class="abs glass scr" data-f="c4b"><div class="k">Delivery app · courier 0417</div><div class="v" data-f="app">Scanning…</div><div class="s" data-f="apps">&nbsp;</div></div>
<div class="abs glass scr" data-f="c5"><div class="k head">Businesses holding access<span class="rv" data-f="rv2">Revoke pass</span></div><div class="hold" data-f="h0"><div><b>Carrier</b><small>Zone · passed on by Retailer</small></div><span class="rv" data-f="rv0">Revoke</span></div><div class="hold" data-f="h1"><div><b>Partner</b><small>Zone · passed on by Carrier</small></div><span class="rv" data-f="rv1">Revoke</span></div></div>
<div class="abs glass scr" data-f="c6"><div class="k">Your access log</div><div class="row" data-f="lg0">Carrier · zone read<span>12 Dec 06:10</span></div><div class="row" data-f="lg1">Partner · zone read<span>12 Dec 08:30</span></div><div class="row" data-f="lg2">Courier 0417 · scan<span>12 Dec 10:42</span></div><div class="row" data-f="lg3">Delivered · pass expired<span>12 Dec 10:47</span></div></div>
<div class="abs badge" data-f="bd1" style="left:${X[1]}px"></div>
<div class="abs badge" data-f="bd2" style="left:${X[2]}px"></div>
<div class="abs badge" data-f="bd3" style="left:${X[3]}px"></div>
<div class="abs badge" data-f="bd4" style="left:${X[4]}px"></div>
<div class="abs glass" data-f="end">
<div style="display:flex;align-items:center;gap:22px">${LOGO}<h2 style="font-size:70px">One pass. Every hand accounted for.</h2></div>
<div class="cols">
<div class="colx" data-f="e0"><h3>Retailers</h3><p>A token with the order.</p><p>Pass on only the zone.</p><p>One request per hand-over.</p></div>
<div class="colx" data-f="e1"><h3>Carriers</h3><p>Route by zone.</p><p>Pass the last mile on.</p><p>Every scan on record.</p></div>
<div class="colx" data-f="e2"><h3>People</h3><p>See the whole chain.</p><p>Revoke a link, or the pass.</p><p>Expiry on delivery.</p></div>
</div>
<div class="lab" style="font-size:30px">addrpass.com</div>
</div>
`;

/** Width of each party's pass, and of the one in flight. */
const WIDE = [230, 230, 230, 220, 250];
/* The words of the first film: the retailer stores a token, the carrier sees a zone, the courier sees the address. */
const BADGES = ["", "Stores: <b>token only</b>", "Sees: <b>zone only</b>", "Sees: <b>zone only</b>", "Sees address: <b>on a scan</b>"];
const CHIPS = ["AP-7X3K", "AP-7X3K", "ZONE ONLY", "ZONE ONLY", "09:00–13:00"];
const HANDS = [" ", "Retailer", "Retailer + carrier", "Retailer + carrier + partner"];

function world(uid: string) {
  const person = (x: number, body: string, cap: boolean) =>
    `<rect x="${x - 30}" y="716" width="24" height="86" rx="12" fill="${INK}"/><rect x="${x + 6}" y="716" width="24" height="86" rx="12" fill="${INK}"/><rect x="${x - 46}" y="606" width="92" height="140" rx="40" fill="${body}"/><circle cx="${x}" cy="566" r="36" fill="#FFE8DA" stroke="${INK}" stroke-width="6"/>${cap ? `<path d="M${x - 38} 556a38 38 0 0 1 76 0h24v12h-100z" fill="${body}"/>` : ""}<circle cx="${x - 12}" cy="570" r="4" fill="${INK}"/><circle cx="${x + 12}" cy="570" r="4" fill="${INK}"/><path d="M${x - 10} 584q10 8 20 0" fill="none" stroke="${INK}" stroke-width="4" stroke-linecap="round"/><rect x="${x + 40}" y="640" width="34" height="56" rx="7" fill="#fff" stroke="${INK}" stroke-width="5"/>`;
  const chip = (id: string, w: number) =>
    `<g data-f="${id}" opacity="0"><rect x="${-w / 2}" y="-30" width="${w}" height="60" rx="30" fill="${INK}"/><circle cx="${-w / 2 + 32}" cy="-3" r="9" fill="#fff"/><path d="M${-w / 2 + 28} 2l-3 14h14l-3-14z" fill="#fff"/><text x="18" y="9" text-anchor="middle" style="font-family:var(--font-mono)" font-weight="600" font-size="24" fill="#fff"></text></g>`;
  const scope = (id: string, text: string, w: number) =>
    `<g data-f="${id}" opacity="0"><rect x="${-w / 2}" y="-21" width="${w}" height="42" rx="21" fill="#fff" stroke="${VIO}" stroke-width="3"/><text y="7" text-anchor="middle" style="font-family:var(--font-mono)" font-weight="600" font-size="21" fill="${INK}">${text}</text></g>`;
  const name = (x: number, text: string, fill: string, ink: string) =>
    `<rect x="${x - 90}" y="822" width="180" height="46" rx="23" fill="${fill}"/><text x="${x}" y="854" text-anchor="middle" style="font-family:var(--font-body)" font-weight="800" font-size="25" fill="${ink}">${text}</text>`;
  /* A link lies on the road, from the edge of one pass to the edge of the next: that stretch of the road's curve. */
  const link = (i: number) => {
    const x = X[i - 1];
    const w = X[i] - x;
    const a = (WIDE[i - 1] / 2 + 8) / w;
    const b = 1 - (WIDE[i] / 2 + 8) / w;
    const point = (u: number, v: number) => `${(x + (w * (u + v)) / 2).toFixed(1)} ${(470 - 110 * (u + v - 2 * u * v)).toFixed(1)}`;
    return `<path data-f="ln${i}" d="M${point(a, a)}Q${point(a, b)} ${point(b, b)}" fill="none" stroke="${VIO}" stroke-width="7" stroke-linecap="round" opacity="0"/>`;
  };
  const road = "M" + X.map((x, i) => (i ? `Q${(X[i - 1] + x) / 2} 360 ${x} 470` : `${x} 470`)).join("");

  return `<defs><linearGradient id="hb${uid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FF9FB6"/><stop offset="1" stop-color="#FF7E6B"/></linearGradient><linearGradient id="hl2${uid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8E9BFF"/><stop offset="1" stop-color="#3B36B8"/></linearGradient><linearGradient id="hr${uid}" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4A3FC4"/><stop offset="1" stop-color="${INK}"/></linearGradient></defs>
<g transform="translate(0 700) scale(1.3334 .731)"><path d="M0 200C260 90 560 130 800 180S1220 110 1440 170V520H0Z" fill="url(#hb${uid})"/><path d="M0 330C220 320 430 380 660 460L760 520H0Z" fill="url(#hl2${uid})"/><path d="M1440 320C1210 340 1010 420 780 520H1440Z" fill="url(#hr${uid})"/></g>
<path d="${road}" fill="none" stroke="#fff" stroke-width="5" stroke-dasharray="4 18" stroke-linecap="round" opacity=".9"/>
${[1, 2, 3, 4].map(link).join("")}
${scope("p1", "delivery", 136)}${scope("p2", "zone", 96)}${scope("p3", "zone", 96)}
${X.map((x) => `<ellipse cx="${x}" cy="806" rx="150" ry="22" fill="rgba(255,255,255,.6)"/>`).join("")}
<path d="M28 706L96 640L164 706Z" fill="${INK}"/><rect x="42" y="704" width="108" height="98" fill="#fff" stroke="${INK}" stroke-width="6"/><rect x="82" y="746" width="30" height="56" fill="${VIO}"/>
<g data-f="lock" opacity="0"><circle cx="96" cy="610" r="34" fill="#fff" stroke="${GREEN}" stroke-width="6"/><rect x="82" y="606" width="28" height="22" rx="5" fill="${GREEN}"/><path d="M87 606v-8a9 9 0 0 1 18 0v8" fill="none" stroke="${GREEN}" stroke-width="5"/></g>
${person(236, VIO, false)}
<rect x="495" y="630" width="210" height="172" fill="#fff" stroke="${INK}" stroke-width="6"/><rect x="483" y="600" width="234" height="48" rx="10" fill="${INK}"/><text x="600" y="634" text-anchor="middle" style="font-family:var(--font-body)" font-weight="800" font-size="27" fill="#fff" letter-spacing="3">SHOP</text><rect x="520" y="676" width="70" height="60" fill="#EBE5FF" stroke="${INK}" stroke-width="5"/><rect x="624" y="676" width="54" height="126" fill="${VIO}"/>
<path d="M866 648L1000 584L1134 648Z" fill="${INK}"/><rect x="880" y="646" width="240" height="156" fill="#fff" stroke="${INK}" stroke-width="6"/><rect x="946" y="700" width="108" height="102" fill="#EBE5FF" stroke="${INK}" stroke-width="5"/><path d="M946 726h108M946 752h108M946 778h108" stroke="${INK}" stroke-width="3"/>
<path d="M1282 676L1380 624L1478 676Z" fill="${DEEP}"/><rect x="1292" y="674" width="176" height="128" fill="#fff" stroke="${INK}" stroke-width="6"/><rect x="1340" y="716" width="80" height="86" fill="#EBE5FF" stroke="${INK}" stroke-width="5"/><path d="M1340 738h80M1340 760h80M1340 782h80" stroke="${INK}" stroke-width="3"/>
<rect x="1768" y="690" width="140" height="84" rx="14" fill="#fff" stroke="${INK}" stroke-width="6"/><rect x="1768" y="716" width="140" height="18" fill="${VIO}"/><circle cx="1800" cy="780" r="20" fill="${INK}"/><circle cx="1880" cy="780" r="20" fill="${INK}"/>
${person(X[4], DEEP, true)}
${X.map((x, i) => name(x, NAMES[i], "#fff", INK)).join("")}
${[1, 2, 3].map((i) => `<g data-f="hi${i}" opacity="0">${name(X[i], NAMES[i], INK, "#fff")}</g>`).join("")}
<line data-f="beam" x1="1740" y1="668" x2="1575" y2="740" stroke="${VIO}" stroke-width="8" stroke-linecap="round" opacity="0"/>
<g data-f="pc" opacity="0"><rect x="-48" y="-44" width="96" height="88" rx="8" fill="#FFDDB0" stroke="${INK}" stroke-width="6"/><g data-f="pl" opacity="0"><rect x="-28" y="-24" width="56" height="40" rx="4" fill="#fff" stroke="${INK}" stroke-width="3"/><rect x="-20" y="-16" width="16" height="16" fill="${INK}"/><rect x="2" y="-14" width="20" height="5" fill="${INK}"/><rect x="2" y="-4" width="14" height="5" fill="${INK}"/></g></g>
<g data-f="a0" opacity="0"><rect x="-80" y="-50" width="160" height="100" rx="14" fill="#fff" stroke="${RED}" stroke-width="5"/><circle cx="-52" cy="-22" r="9" fill="${RED}"/><rect x="-34" y="-30" width="92" height="12" rx="6" fill="${INK}"/><rect x="-60" y="-2" width="118" height="12" rx="6" fill="#9C96AB"/><rect x="-60" y="22" width="84" height="12" rx="6" fill="#9C96AB"/></g>
${WIDE.map((w, i) => chip("k" + i, w)).join("")}${chip("tk", WIDE[0])}`;
}

/** A colour between violet and red, for a link that is about to be cut. */
const warn = (e: number) => `rgb(${Math.round(lerp(108, 180, e))} ${Math.round(lerp(80, 35, e))} ${Math.round(lerp(208, 24, e))})`;

function build(find: (name: string) => HTMLElement, uid: string): Stage {
  find("world").innerHTML = world(uid);

  const found = new Map<string, HTMLElement>();
  const q = (id: string) => found.get(id) ?? (found.set(id, find(id)), found.get(id)!);
  /** Places an SVG group. */
  const P = (id: string, x: number, y: number, s: number, o: number) => {
    q(id).setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${s.toFixed(3)})`);
    q(id).setAttribute("opacity", cl(o).toFixed(3));
  };
  /** Fades an overlay, with an optional rise. */
  const O = (id: string, o: number, dy?: number) => {
    q(id).style.opacity = cl(o).toFixed(3);
    if (dy !== undefined) q(id).style.translate = `0 ${dy.toFixed(1)}px`;
  };
  /** Sets text or markup only when it changes. */
  const said = new Map<string, string>();
  const say = (id: string, text: string, html = false) => {
    if (said.get(id) === text) return;
    said.set(id, text);
    if (html) q(id).innerHTML = text;
    else q(id).textContent = text;
  };
  const arc = (x1: number, x2: number, y: number, peak: number, e: number): [number, number] => [lerp(x1, x2, e), y - peak * 4 * e * (1 - e)];
  const rise = (t: number, a: number, d = 0.4) => eo(seg(t, a, a + d));

  const lengths = [1, 2, 3, 4].map((i) => (q("ln" + i) as unknown as SVGPathElement).getTotalLength());
  lengths.forEach((len, i) => q("ln" + (i + 1)).setAttribute("stroke-dasharray", len.toFixed(1)));
  q("tk").querySelector("text")!.textContent = CHIPS[0];

  let scene = -1;

  function render(t: number) {
    let k = 0;
    for (let i = SCENES.length - 1; i > 0; i--) {
      if (t >= CUES[i]) {
        k = i;
        break;
      }
    }
    if (k !== scene) {
      q("lab").textContent = SCENES[k].lab;
      q("hl").textContent = SCENES[k].hl;
      scene = k;
    }
    const tin = rise(t, CUES[k], 0.5);
    O("lab", tin);
    O("hl", tin, (1 - tin) * 18);

    /* The overview ends where step 1 begins. */
    const wipe = seg(t, CUES[1] - 0.1, CUES[1] + 0.3);
    const steps = t >= CUES[1] + 0.3;
    const dark = seg(t, GONE, GONE + 0.5);
    const expired = t >= GONE;
    const en = rise(t, CUES[7] + 0.1, 0.5);

    /* Overview: the hands are counted, each holds a pass, the address stays home. */
    const hands = t >= at(0, 3) ? 3 : t >= at(0, 2) ? 2 : t >= at(0, 1) ? 1 : 0;
    say("n", String(hands));
    say("nl", t >= at(0, 5) ? "Each holds a pass, not your address." : t >= at(0, 4) ? "Each holds a pass." : HANDS[hands]);
    [1, 2, 3].forEach((i) => q("hi" + i).setAttribute("opacity", (seg(t, at(0, i), at(0, i) + 0.25) * (1 - seg(t, at(0, i + 1), at(0, i + 1) + 0.25))).toFixed(3)));
    const home = eio(seg(t, at(0, 5) + 0.45, at(0, 5) + 1.2));
    P("a0", lerp(X[0], 96, home), lerp(430, 700, home), 1 - 0.6 * home, rise(t, at(0, 5), 0.3) * (1 - seg(t, at(0, 5) + 1.15, at(0, 5) + 1.3)));
    q("lock").setAttribute("opacity", rise(t, at(0, 5) + 1.15).toFixed(3));

    /* Passes. In the overview the three businesses show theirs at once; in the steps each arrives by hand-over. */
    const held = [rise(t, CUES[1] + 0.3), rise(t, FLY[0][1]), rise(t, FLY[1][1]), rise(t, FLY[2][1]), rise(t, M.window)];
    CHIPS.forEach((text, i) => {
      const early = i >= 1 && i <= 3 ? rise(t, at(0, 4) + 0.15 * (i - 1)) * (1 - wipe) : 0;
      const on = steps ? held[i] : early;
      P("k" + i, X[i], 420, 0.7 + 0.3 * on, on);
      const shown = expired ? "EXPIRED" : text;
      if (said.get("k" + i) === shown) return;
      said.set("k" + i, shown);
      q("k" + i).querySelector("text")!.textContent = shown;
      q("k" + i).querySelector("rect")!.setAttribute("fill", expired ? "#8A859A" : INK);
    });
    let flying = false;
    FLY.forEach(([a, b], i) => {
      const e = seg(t, a, b);
      if (e <= 0 || e >= 1) return;
      /* A low arc: the token passes under the row of badges. */
      const [x, y] = arc(X[i], X[i + 1], 420, 24, eio(e));
      P("tk", x, y, 1, 1);
      flying = true;
    });
    if (!flying) q("tk").setAttribute("opacity", "0");

    /* Links: drawn as the pass is handed on; red for a moment when the narration speaks of cutting them. */
    const drawn = [eio(seg(t, FLY[0][0], FLY[0][1])), eio(seg(t, FLY[1][0], FLY[1][1])), eio(seg(t, FLY[2][0], FLY[2][1])), eio(seg(t, SCAN, SCAN + 0.8))];
    const whole = bump(t, M.chain, 1.1);
    const cut = bump(t, at(5, 2) + 0.1, 1.2);
    const all = bump(t, M.revoke, 1.7);
    drawn.forEach((e, i) => {
      const ln = q("ln" + (i + 1));
      const alarm = Math.max(all, i === 2 ? cut : 0);
      ln.setAttribute("stroke-dashoffset", (lengths[i] * (1 - e)).toFixed(1));
      ln.setAttribute("opacity", (e > 0 ? 1 - dark : 0).toFixed(3));
      ln.setAttribute("stroke", warn(alarm));
      ln.setAttribute("stroke-width", (7 + 5 * Math.max(whole, alarm)).toFixed(1));
    });
    /* What each hand-over carries. They swell one after another on "nobody passes on more than they hold". */
    [1, 2, 3].forEach((i) => {
      const on = rise(t, FLY[i - 1][1] + 0.15) * (1 - dark);
      P("p" + i, (X[i - 1] + X[i]) / 2, 415, (0.7 + 0.3 * on) * (1 + 0.22 * bump(t, at(3, 1) + 0.35 * (i - 1), 0.7)), on);
    });

    /* The parcel: across the chain in the overview, then hand by hand, then home. */
    let px = REST[0];
    let py = GROUND;
    let po = 0;
    const hop = (a: number, from: number, to: number, peak = 30, d = 0.7) => {
      if (t < a) return;
      const e = eio(seg(t, a, a + d));
      [px, py] = arc(from, to, GROUND, peak, e);
    };
    if (!steps) {
      po = rise(t, at(0, 1) - 0.3, 0.3) * (1 - wipe);
      hop(at(0, 2) - 0.5, REST[0], REST[1]);
      hop(at(0, 3) - 0.5, REST[1], REST[2]);
    } else {
      po = rise(t, CUES[2] + 0.2, 0.3);
      hop(FLY[1][1] - 0.1, REST[0], REST[1], 30, 0.9);
      hop(FLY[2][1] - 0.1, REST[1], REST[2], 30, 0.9);
      hop(CUES[6] + 0.1, REST[2], REST[3], 190, at(6, 0) + 0.9 - CUES[6]);
    }
    P("pc", px, py, 1, po);
    q("pl").setAttribute("opacity", (steps ? rise(t, M.label, 0.3) : 0).toFixed(3));
    const scan = seg(t, SCAN, SCAN + 0.15) * (1 - seg(t, SHOWN, SHOWN + 0.2));
    q("beam").setAttribute("opacity", (scan * (0.6 + 0.4 * Math.sin(t * 18))).toFixed(3));

    /* What each party can read. */
    const told = [0, FLY[0][1] + 0.4, M.zone, FLY[2][1] + 0.4, M.courierScans];
    [1, 2, 3, 4].forEach((i) => {
      say("bd" + i, expired ? "Nothing readable" : BADGES[i], true);
      O("bd" + i, rise(t, told[i]) * (1 - seg(t, CUES[7], CUES[7] + 0.3)));
    });

    /* Cards, top right: one per scene, two in step 4. */
    const card = (id: string, a: number, b: number) => {
      const on = rise(t, a, 0.35) * (1 - seg(t, b - 0.25, b));
      O(id, on, (1 - on) * 14);
    };
    card("c0", CUES[0] + 0.3, CUES[1] - 0.1);
    card("c1", CUES[1] + 0.4, CUES[2] - 0.1);
    card("c2", CUES[2] + 0.4, CUES[3] - 0.1);
    card("c3", CUES[3] + 0.4, CUES[4] - 0.1);
    card("c4a", CUES[4] + 0.4, at(4, 1));
    card("c4b", at(4, 1) + 0.1, CUES[5] - 0.1);
    card("c5", CUES[5] + 0.4, CUES[6] - 0.1);
    card("c6", CUES[6] + 0.4, CUES[7] - 0.1);

    const approved = t >= M.approve + 0.5;
    say("ok", approved ? "Approved" : "Waiting for you");
    q("ok").className = approved ? "pill" : "pill off";
    O("tok", rise(t, at(1, 1)));
    O("tokn", rise(t, M.token));
    O("r0", rise(t, at(2, 0) + 0.5));
    O("r1", rise(t, at(2, 1)));
    O("r2", rise(t, at(2, 2)));
    O("q0", rise(t, at(3, 0) + 0.5));
    O("q1", rise(t, M.partner));
    O("q2", rise(t, at(3, 1)));
    const shown = t >= SHOWN;
    say("app", shown ? "Keizersgracht 221-B, Amsterdam" : "Scanning…");
    say("apps", t >= M.recorded ? "Scan recorded · courier 0417 · 10:42" : shown ? "Delivery window 09:00–13:00" : "Point the camera at the label");
    O("h0", rise(t, at(5, 1)));
    O("h1", rise(t, at(5, 1) + 0.5));
    q("rv1").style.scale = (1 + 0.16 * cut).toFixed(3);
    q("rv2").style.scale = (1 + 0.16 * all).toFixed(3);
    [CUES[6] + 0.7, CUES[6] + 1.0, CUES[6] + 1.3, GONE].forEach((a, i) => O("lg" + i, rise(t, a, 0.3)));

    /* End card. */
    O("end", en, (1 - en) * 24);
    [0, 1, 2].forEach((i) => {
      const e = rise(t, at(7, i), 0.5);
      O("e" + i, e, (1 - e) * 18);
    });
    q("world").style.opacity = (1 - en * 0.5).toFixed(3);
    /* The end card carries the last words itself. */
    return en > 0.5 && t > END - 0.2;
  }

  return {
    render,
    enter() {
      scene = -1;
    },
    /* The chain complete: every pass handed on, the label scanned. */
    still: () => CUES[5] - 0.6,
  };
}

export const CHAIN: Film = {
  markup: MARKUP,
  tracks: [{ id: "chain", name: "The delivery chain", length: END, audio: AUDIO || undefined, captions: TIMED }],
  build,
};
