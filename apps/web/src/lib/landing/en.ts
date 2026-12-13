import { AUDIENCES, PLANS, SCOPES, SPEC, STEPS, WHO } from "@/lib/content";

const en = {
  meta: {
    title: "AddrPass. Share a token, not an address.",
    description:
      "Share a token, not an address. One token replaces your address at the shop, at the carrier and on the label. The courier reads it at the door. Then it expires.",
    og: "en_US",
  },
  nav: {
    main: "Main",
    how: "How it works",
    people: "People",
    retailers: "Retailers",
    carriers: "Carriers",
    pricing: "Pricing",
    docs: "Docs",
    signIn: "Sign in",
    dashboard: "Dashboard",
    create: "Create a pass",
    /** The button in the bar. It shares a phone's width with the logo and the menu, so it is short. */
    start: "Create a pass",
    open: "Open menu",
    close: "Close menu",
    language: "Language",
  },
  hero: {
    kicker: "For people, retailers and carriers",
    title: ["Share a token.", "Not an address."],
    lead: "One token replaces your address at the shop, at the carrier and on the label. The courier reads it at the door. Then it expires.",
    watch: "Watch the film",
    free: "Free. 3 addresses. No card required.",
  },
  preview: {
    aria: "Product preview",
    stored: "Stored · Home",
    country: "Netherlands",
    encrypted: "Encrypted at rest",
    pass: "Pass",
    active: "Active",
    facts: [
      ["Scope", "Delivery"],
      ["Expires", "On delivery"],
      ["Accesses", "2 of 5"],
    ],
    log: ["12 Dec 10:42 · Courier 0417 · scan", "11 Dec 16:02 · Retailer · token"],
    qr: "QR code of the pass",
  },
  film: {
    title: "The flow in one minute.",
    film: "Film",
    narrated: "Narrated",
    captioned: "Captioned",
    aria: "AddrPass film and step videos",
  },
  steps: {
    title: "Five steps.",
    play: "Play",
    step: "step",
    items: STEPS.map((s) => ({ name: s.name, line: s.line })),
  },
  audiences: {
    title: "One token. Three parties.",
    /** In this order: people, retailers, carriers. */
    items: AUDIENCES.map((a) => ({ kicker: a.kicker, title: a.title, cta: a.cta.label, points: a.points })),
  },
  chain: {
    title: "Passing a delivery on.",
    lead: "Retailer to carrier, carrier to partner, courier at the door. Each hand-over is one request, and never for more than the sender holds.",
    aria: "AddrPass film: the delivery chain",
    guide: "Read the guide",
  },
  who: { title: "Who sees what.", head: ["Party", "Holds", "Can read", "For how long"], rows: WHO },
  scopes: {
    title: "Four scopes.",
    lead: "Each pass returns only the fields its scope allows. The recipient receives nothing else.",
    head: ["Scope", "Fields returned", "Typical recipient"],
    rows: SCOPES,
  },
  spec: { title: "Specification.", rows: SPEC },
  pricing: {
    title: "Free for individuals. From $9 a month.",
    mostUsed: "Most used",
    /** In this order: Free, Pro, Business. */
    plans: PLANS.map((p) => ({ name: p.name, price: p.price, per: p.per, cta: p.cta, points: p.points })),
  },
  closing: { title: "One address. Many passes.", free: "Free. No card required." },
  footer: { product: "Product", developers: "Developers", company: "Company", aria: "Footer", privacy: "Privacy", credit: ["An ", " product. AGPL-3.0."] },
};

export type Landing = typeof en;
export default en;
