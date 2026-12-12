import type { FilmTrack } from "@/components/film/flow";

export type Step = {
  n: number;
  track: FilmTrack;
  name: string;
  line: string;
  duration: string;
  body: string;
  parties: { party: string; holds: string; reads: string }[];
};

export const STEPS: Step[] = [
  {
    n: 1,
    track: "s1",
    name: "Share",
    line: "The owner stores one address and issues a pass.",
    duration: "0:16",
    body: "The owner adds an address once. It is encrypted before it is stored. The owner then creates a pass and sets what it reveals, how long it lasts and how many times it can be read. The pass is shared as a link or a QR code.",
    parties: [
      { party: "Owner", holds: "Address, encrypted", reads: "All fields" },
      { party: "AddrPass", holds: "Ciphertext and the pass", reads: "Nothing without the account key" },
    ],
  },
  {
    n: 2,
    track: "s2",
    name: "Retailer",
    line: "The retailer keeps a token with the order.",
    duration: "0:15",
    body: "At checkout the customer approves a request. The retailer receives a token and keeps it with the order. It holds no street, no postcode and no phone number. A breach of its database exposes no addresses.",
    parties: [
      { party: "Retailer", holds: "Token with the order", reads: "Fields of the approved scope" },
      { party: "Retailer database", holds: "ship_to: token", reads: "No address" },
    ],
  },
  {
    n: 3,
    track: "s3",
    name: "Label",
    line: "The carrier reads a zone. The label carries a code.",
    duration: "0:17",
    body: "The retailer passes the token to its carrier. The carrier can read the delivery zone, which is enough to sort and route. The label shows a code and the zone. It shows no name and no street.",
    parties: [
      { party: "Carrier", holds: "Token from the retailer", reads: "City, postcode, country" },
      { party: "Label", holds: "Code and zone", reads: "No name, no street" },
    ],
  },
  {
    n: 4,
    track: "s4",
    name: "Delivery",
    line: "The courier scans. The address appears once.",
    duration: "0:18",
    body: "On the route the courier scans the label in the delivery app. The full address appears for that courier, for that parcel, inside the delivery window. Each scan is logged with its time.",
    parties: [
      { party: "Courier", holds: "Scan in the delivery app", reads: "Full address, one parcel" },
      { party: "Scan log", holds: "Courier, parcel, time", reads: "Kept for disputes" },
    ],
  },
  {
    n: 5,
    track: "s5",
    name: "Expiry",
    line: "After delivery the token expires.",
    duration: "0:14",
    body: "When the parcel is delivered the token expires. The retailer, the carrier and the courier can no longer read the address. The owner sees every access in one log and can revoke any pass early.",
    parties: [
      { party: "Retailer, carrier, courier", holds: "Expired token", reads: "Nothing" },
      { party: "Owner", holds: "Access log", reads: "Every read, by party and time" },
    ],
  },
];

/** The second film: how a delivery is passed along the chain. Its sound label follows the recording. */
export const CHAIN_FILM = { duration: "1:21", sound: "Narrated" };

/** The chain of one delivery: who receives it from whom, what each can read and what each can pass on. */
export const CHAIN_PARTIES = [
  { party: "Retailer", from: "The customer, at checkout", reads: "Fields of the approved scope", passes: "The zone, and the address on a courier scan" },
  { party: "Carrier", from: "The retailer", reads: "City, postcode, country", passes: "The same or less, to a partner" },
  { party: "Partner", from: "The carrier", reads: "City, postcode, country", passes: "The same or less" },
  { party: "Courier", from: "The business that printed the label", reads: "Full address, on a scan inside the delivery window", passes: "Nothing" },
];

export const CHAIN_RULES = [
  "A hand-over is one request from the sender's server, made with its API key. It names the receiver by Business ID, which the receiver copies from its console.",
  "The receiver gets the same access or less. A request for more is refused.",
  "AddrPass does not notify the receiver. The sender passes the token on with the shipment booking.",
  "The business that prints the label is the one whose couriers can scan it. A partner that delivers prints a label of its own.",
  "A courier needs no account. The delivery app sends a courier ID with each scan, and each scan is recorded in the owner's access log.",
  "A delivery window is at most 72 hours.",
  "The owner sees every business holding access and who passed it on. The owner can revoke one business or the whole pass. Revoking one business leaves the businesses it passed the delivery on to in place. Revoking the pass removes all of them.",
  "On delivery the pass expires for every party.",
];

export const AUDIENCES = [
  {
    id: "people",
    kicker: "For people",
    title: "Your address stays yours.",
    cta: { label: "Create a pass", href: "/register" },
    points: [
      "One address, stored once and encrypted.",
      "Each shop receives a token. Not a copy.",
      "No name or street on the parcel.",
      "Every access appears in your log.",
      "Revoke a pass at any time.",
    ],
  },
  {
    id: "retailers",
    kicker: "For retailers",
    title: "Ship orders. Store no addresses.",
    cta: { label: "Read the docs", href: "/how-it-works" },
    points: [
      "Orders hold a token. No address fields.",
      "A breach exposes tokens, not homes.",
      "Less personal data to secure and audit.",
      "Two API calls. Any size of shop.",
      "The customer always ships to a current address.",
    ],
  },
  {
    id: "carriers",
    kicker: "For carriers",
    title: "Clean labels. A record for every door.",
    cta: { label: "Read the docs", href: "/how-it-works#step-4" },
    points: [
      "The label is a code and a zone. Less to print.",
      "No personal data visible in the street or the depot.",
      "The address appears in the driver app, for that delivery.",
      "Each scan is time-stamped. Evidence in a dispute.",
      "The record protects the courier and the customer.",
    ],
  },
];

export const WHO = [
  ["Owner", "The address, encrypted", "Everything, and the log", "Until deleted"],
  ["Retailer", "A token", "Nothing, or the scope the owner approved", "Until expiry"],
  ["Carrier", "A token", "Delivery zone", "Until expiry"],
  ["Courier", "A scan in the delivery app", "Full address, for one parcel", "Delivery window"],
  ["Passer-by", "The label", "A code and a zone", "Never more"],
];

export const SCOPES = [
  ["Full", "Street, city, postcode, country, phone", "Family and friends"],
  ["Delivery", "Street, city, postcode, country", "Retailers, and couriers at the door"],
  ["Zone", "City, postcode, country", "Carrier routing and shipping quotes"],
  ["Verify", "Country", "Eligibility checks"],
];

export const SPEC = [
  ["Token", "144-bit random value, URL-safe"],
  ["Sharing", "Link, QR code, checkout consent (OAuth 2.0)"],
  ["Controls", "Scope, expiry, access limit, PIN, revocation"],
  ["Delivery", "Label code and zone. Scan inside a delivery window. Expiry on delivery."],
  ["Audit", "Log entry per access and per scan. Signed webhooks."],
  ["Storage", "AES-256-GCM, one key per account. Servers in Germany."],
  ["API", "REST, OpenAPI 3. SDK for TypeScript and React."],
  ["Licence", "AGPL-3.0 core, MIT SDK. Self-hosting by Docker Compose."],
];

export const PLANS = [
  {
    name: "Free",
    price: "$0",
    per: "forever",
    cta: "Start free",
    featured: false,
    points: ["3 addresses", "10 active passes", "50 resolutions a month", "QR codes, PIN, access log"],
  },
  {
    name: "Pro",
    price: "$9",
    per: "per month",
    cta: "Get Pro",
    featured: true,
    points: ["Unlimited addresses and passes", "1,000 resolutions a month", "Webhook on access", "API keys"],
  },
  {
    name: "Business",
    price: "$29",
    per: "per month",
    cta: "Get Business",
    featured: false,
    points: ["10,000 resolutions a month", "OAuth apps for checkout", "Delegation to carriers", "Labels and delivery scans"],
  },
];
