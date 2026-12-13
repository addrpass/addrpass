/**
 * The articles of the blog. This file imports nothing, so that
 * scripts/substack.mjs can read it with plain node.
 *
 * In a paragraph, a list item or a table cell:
 *   [words](address)  is a link
 *   [^3]              is a reference to source 3 of the article
 */

export type Block =
  | { h: string }
  | { p: string }
  | { ul: string[] }
  /** A table. With head, the first row is column titles; without, the first cell of each row is its title. */
  | { table: string[][]; head?: string[] }
  | { code: string; title: string };

export type Post = {
  slug: string;
  kind: "Essay" | "Case study";
  /** Where the case is from. */
  place?: string;
  title: string;
  /** One or two sentences: the card on the index, the description of the page. */
  summary: string;
  /** The subtitle on Substack, which allows 200 characters. Without one, the summary is used. */
  subtitle?: string;
  /** ISO date. */
  date: string;
  minutes: number;
  /** What the cover shows, for those who do not see it. The picture is drawn by scripts/covers.mjs. */
  cover: string;
  body: Block[];
  /** Numbered from 1, in this order: [^1] is the first. */
  sources: { label: string; href: string }[];
};

/** The closing section of every article: where the project lives. */
const ABOUT: Block[] = [
  { h: "About AddrPass" },
  { p: "[AddrPass](/) is an open-source service for sharing a token in place of an address. It is free for individuals, and [paid plans](/pricing/) start at 9 dollars a month. The [documentation](/how-it-works/) explains the flow step by step, and the [API reference](https://github.com/addrpass/addrpass/blob/main/apps/api/openapi.yaml) describes every endpoint. The [source code](https://github.com/addrpass/addrpass) is published under AGPL-3.0, and the [TypeScript SDK](https://www.npmjs.com/package/@addrpass/sdk) under MIT. AddrPass is built by [Omelas](https://omelas.tech)." },
];

export const POSTS: Post[] = [
  {
    slug: "the-last-thing-you-hand-over-in-full",
    kind: "Essay",
    title: "Your address is the last thing you still hand over in full.",
    summary:
      "Card numbers became tokens. Email and phone numbers got relays. The home address is still typed in full, copied by every party and printed on the box. Three countries show that this is changing.",
    date: "2026-12-13",
    minutes: 7,
    cover: "A card number and a phone number covered by dots, above an address written out in full.",
    body: [
      { p: "Consider what a shop receives when a customer orders a pair of shoes. It no longer receives the card number; it receives a token that is valid for that shop alone. Visa issued its ten billionth such token in 2024, and by its own count 29% of the transactions it processes now run on tokens instead of card numbers.[^1]" },
      { p: "An email address can be a relay that its owner switches off. In a ride-hailing app, the driver calls a masked number that stops working when the ride ends. One after another, the identifiers that used to be copied into every database have been replaced by references that remain under the owner's control." },
      { p: "The home address is the exception. The customer types it in full, and the shop stores it, usually for years. The shop passes it to a carrier, the carrier passes it to a partner, and in the end it is printed in plain text on a box that waits in a van, in a depot and in a hallway before it reaches the paper bin." },
      { h: "An address cannot be rotated" },
      { p: "A leaked password can be changed in a minute, and a leaked card is replaced within a week. A leaked address remains correct until its owner moves house. This is what sets it apart from every other field in a customer record, and it is why a leaked address is the kind of leak that follows people home. The evidence is collected in [What a leaked address costs](/blog/what-a-leaked-address-costs/)." },
      { h: "What made the card token work" },
      { p: "The card industry did more than substitute one number for another. The standard behind payment tokens, EMV Payment Tokenisation, describes a token as a value that is constrained by design in how and where it can be used: it can be provisioned to a specific device, a specific merchant or a specific use case. The standard calls these Token Domain Restriction Controls, and says what they are for: they reduce the value of payment information stolen in a data compromise.[^2]" },
      { p: "The principle carries over to an address without change. A token is useful to the party it was issued to, for the purpose it was issued for, and for as long as it is needed. To anyone else it is a random string." },
      {
        head: ["", "Card token (EMV)", "Address token (AddrPass)"],
        table: [
          ["Replaces", "The card number", "The street, postcode, name and phone number"],
          ["Bound to", "A device, a merchant or a use case", "A business and a scope"],
          ["Lifetime", "Until the token is deleted or replaced", "Until delivery, an expiry time, a read limit or revocation"],
          ["A stolen copy", "Fails outside its domain", "Fails without the business's credentials, and after delivery"],
          ["The owner sees", "A statement", "A log entry for every read"],
        ],
      },
      { h: "Three countries already moved" },
      { p: "Three large parcel markets have each addressed a part of the problem, and each case is documented in public sources." },
      {
        ul: [
          "[China](/blog/china-privacy-waybill/) took the address off the label. Its carriers handled 174.5 billion parcels in 2024,[^4] and a national standard says that the label must not show the name, phone number and address in full.[^3]",
          "[Japan](/blog/japan-digital-address/) turned the address into a code. Japan Post offers every resident a seven-character code that stands for the address and stays the same when they move.[^5] Its largest marketplace has let buyers and sellers ship to each other without seeing an address since 2016.[^6]",
          "[India](/blog/india-dhruva-consent/) is writing consent into the address itself. Its proposed address infrastructure is built on a label that a business may resolve only with a time-bound token of the owner's consent, which the owner can revoke.[^7]",
        ],
      },
      { h: "Each solved one stretch of the road" },
      { p: "Read side by side, the three cases describe a single system that has not yet been assembled. China hides the address from a passer-by, but the shop still stores it. Japan replaces typing with a code, but the shop that looks up the code still receives the address behind it. India designs consent, time limits and revocation, but as a policy that is not yet law." },
      {
        table: [
          ["The shop stores no address", "Not solved in China, Japan or India. In each, the shop ends up holding the address."],
          ["The label shows no address", "Solved in China, at national scale."],
          ["The owner can revoke", "Part of the design in India. Not in China or Japan."],
          ["Works in any country", "None. Each system belongs to one postal operator or one platform."],
        ],
      },
      { h: "What AddrPass is, in technical terms" },
      { p: "[AddrPass](/) joins these parts into one service. An address is stored once, sealed with AES-256-GCM under a data key that belongs to the owner's account, and that key is itself wrapped by a key that is kept outside the database. Each sealed value is bound to its own database row, so a ciphertext copied to another row does not open." },
      { p: "A pass is a token: 18 bytes from the system's random source, 144 bits, written as 24 URL-safe characters. Nothing in it is derived from the address. It carries a scope, and may carry an expiry time, a limit on the number of reads and a PIN." },
      { code: `{\n  "order": 4471,\n  "ship_to": "ap_tok_7X3K9M2P"\n}`, title: "What the shop stores" },
      { p: "In the AddrPass flow the carrier reads a delivery zone, which is enough to sort and route. The label carries a code. The courier scans it at the door and sees the full address for that parcel, inside a delivery window of at most 72 hours. On delivery the token expires, and every read is in a log that the owner can see. The documentation shows [the whole flow, with the API calls](/how-it-works/)." },
      { p: "The limitation is adoption. A token is useful only where a shop accepts it at checkout and a carrier can print and scan its label. Each of the three national systems had a postal operator or a dominant platform to bring both sides along, and AddrPass has neither. That is why the [source code](https://github.com/addrpass/addrpass) is open and the interface is a plain API: a carrier or a postal operator can run the service without asking our permission." },
      { p: "We do not claim that the idea is new; the three cases above show that it is not. Our claim is narrower and, we believe, more useful: the hidden label and the address code work at national scale, a government has specified the consent model, and none of it is yet available outside those three countries." },
      ...ABOUT,
    ],
    sources: [
      { label: "Visa: Visa issues 10 billionth token (press release, 4 June 2024)", href: "https://usa.visa.com/about-visa/newsroom/press-releases.releaseId.20701.html" },
      { label: "EMVCo: EMV Payment Tokenisation, quick reference guide (PDF)", href: "https://emvco.com/wp-content/uploads/2024/10/FINAL_TOKENISATION-QRG-1.pdf" },
      { label: "China News: what the waybill standard GB/T 41833-2022 hides (21 April 2023, in Chinese)", href: "https://www.chinanews.com.cn/cj/2023/04-21/9993906.shtml" },
      { label: "Xinhua, on gov.cn: China's express delivery sector posts fast growth in 2024 (8 January 2025)", href: "https://english.www.gov.cn/archive/statistics/202501/08/content_WS677de2e8c6d0868f4e8ee991.html" },
      { label: "CircleID: Japan Post launches digital codes to replace traditional addresses (28 May 2025)", href: "https://circleid.com/posts/japan-post-launches-digital-codes-to-replace-traditional-addresses" },
      { label: "Impress Netshop: Mercari opens anonymous shipping to all users (19 January 2016, in Japanese)", href: "https://netshop.impress.co.jp/node/2509" },
      { label: "Department of Posts, India: DHRUVA, the Digital Address DPI. Policy document (May 2025, PDF)", href: "https://www.indiapost.gov.in/documents/offerings/intiatives/IP_30052025_Digipin_English.pdf" },
    ],
  },
  {
    slug: "china-privacy-waybill",
    kind: "Case study",
    place: "China",
    title: "China took the address off the parcel label.",
    summary:
      "In 2017 Chinese carriers began printing labels that only the courier's app can read. Since 2023 a national standard says that a label must not show a name, phone number and address in full. The market handles more than 170 billion parcels a year.",
    subtitle:
      "Since 2023 a national standard says a parcel label must not show a name, phone number and address in full, in a market of more than 170 billion parcels a year.",
    date: "2026-12-13",
    minutes: 7,
    cover: "A parcel with a label on which parts of the name, the phone number and the address are covered.",
    body: [
      { h: "The problem" },
      { p: "By the mid-2010s a Chinese parcel label was a small file of personal data: a full name, a mobile number and a street address, in plain print, on the outside of a box. Anyone who handled the box, or found it in the bin, could read all three. When Cainiao announced its answer, it said that the aim was to prevent the theft of personal data.[^1]" },
      { h: "What was built" },
      { p: "In March 2017 Cainiao, the logistics company of Alibaba, began testing what it called an invisible waybill in five north-western provinces, with the stated aim of offering it nationwide by the end of that year. The name, address and phone number of the recipient were encrypted on the label. The only way to read them was an app made for delivery drivers. At launch the service was free, because a price would have slowed adoption.[^1]" },
      { p: "Others followed in the same year. SF Express introduced a sealed label of its own. Cainiao promoted its version together with the national post's EMS and with Best Express. JD.com replaced personal information on its labels with smiley faces.[^2]" },
      { h: "From feature to standard" },
      { p: "For several years the practice was voluntary and uneven. A study published in 2022 found that carriers hid different fields in different ways, and that one carrier could be inconsistent with itself.[^5]" },
      { p: "A national standard for electronic waybills, GB/T 41833-2022, was released on 12 October 2022 and has applied since 1 February 2023.[^4] The market regulator presented it to the press that April. Under it the label must not show personal information in full, and it recommends encrypting all of it.[^3][^6] It is a recommended national standard, which is what the prefix GB/T means, and not a statute." },
      { h: "Technical detail" },
      { p: "The standard is specific about what a printed label may show:[^3]" },
      {
        head: ["Field", "What must be hidden"],
        table: [
          ["Name of sender and recipient", "At least one character"],
          ["Phone number", "At least six digits"],
          ["Address", "The unit, flat and room number"],
        ],
      },
      { p: "The street and the building remain visible, and this is deliberate. A sorting line and a delivery route need the building; only the final step needs the door, and that step takes place in the courier's app." },
      { p: "The phone number is handled by relay. Chinese press reports describe labels that carry a virtual number, a main number and an extension, which connects the courier to the customer and stops working some days later. The same reports list the costs: numbers that expire before a delayed parcel arrives, calls that the customer's spam filter blocks, and parcels that are hard to tell apart when the visible part of two labels is the same.[^7]" },
      { p: "The complaints show that hiding a field is not enough. The hidden value has to stay reachable for exactly as long as the delivery lasts, and the label still has to identify one parcel without doubt." },
      { h: "The scale" },
      { p: "China's State Post Bureau counted 174.5 billion express parcels in 2024, a rise of 21% in one year.[^8] That is close to 480 million parcels a day. Whatever the shortcomings of the individual schemes, the central question has been answered at the largest scale available: a parcel can be sorted, routed and delivered without a readable name, number and door on the box." },
      { p: "Two features of the Chinese case stand out. The carriers themselves named the printed label as the leak and competed on hiding it, and the national standard followed five years after the first labels. And the work divides cleanly: sorting needs a zone, only the last hundred metres need the door, and the courier's app is the one point where both the reader and the moment are known." },
      { h: "What it leaves open" },
      {
        ul: [
          "The shop still stores every address. The label is hidden from the street, but the database behind it is unchanged, and so is the damage of a breach.",
          "The customer has no log and no off switch. The customer cannot see who read the address, and cannot withdraw it.",
          "Each carrier built its own version. The 2022 study found no common behaviour between them.[^5]",
          "It exists inside one country's carriers and platforms. A shop in Rotterdam or Lyon cannot buy it.",
        ],
      },
      { h: "Where AddrPass fits" },
      { p: "The [AddrPass](/) label applies the same idea and takes it one step further: it shows no part of the name, the phone number or the street. It carries two codes. The reference code names one parcel, in the form AP-XXXX-XXXX. The zone code is built from the country, the first three letters of the city and the first three characters of the postcode, for example DE-MUC-803, which is what a sorting line needs." },
      { p: "The carrier holds a token with the zone scope. With it the API returns the city, the state, the postcode and the country, and nothing else. The street is returned to one request only: a scan of the label by the carrier that printed it, inside the delivery window." },
      {
        code: `POST /api/v1/labels\nAuthorization: Bearer <carrier token>\n\n{ "share_token": "ap_tok_7X3K9M2P",\n  "window_start": "2026-12-12T09:00:00Z",\n  "window_end": "2026-12-12T13:00:00Z" }\n\nPOST /api/v1/labels/{reference}/scan\nAuthorization: Bearer <carrier token>\n\n{ "courier_id": "0417" }`,
        title: "Print a label, then scan it at the door",
      },
      {
        ul: [
          "A delivery window is at most 72 hours. A scan before it opens or after it closes is refused.",
          "Every scan is written to the owner's log with the courier ID and the time, the refused ones included.",
          "When the parcel is marked as delivered, the token expires for the shop, the carrier and the courier at once. This is the answer to the relay number that expires too early: the lifetime is the delivery, not a guess in days.",
        ],
      },
      { p: "What stands behind the label differs as well. The shop holds a token and no address, and the interface is an [open API](https://github.com/addrpass/addrpass/blob/main/apps/api/openapi.yaml) that any carrier can adopt, not a feature of one company's network. The documentation describes [how a label is printed and scanned](/how-it-works/#step-3)." },
      ...ABOUT,
    ],
    sources: [
      { label: "China Daily: What's on the label? Only driver will know (11 April 2017)", href: "https://global.chinadaily.com.cn/a/201704/11/WS59bb85efa310d4d9ab7e98b2.html" },
      { label: "CGTN: Delivery companies launch 'Invisible Information Card' to protect users' privacy (19 October 2017)", href: "https://news.cgtn.com/news/3455444d31597a6333566d54/index.html" },
      { label: "China News: what the waybill standard hides (21 April 2023, in Chinese)", href: "https://www.chinanews.com.cn/cj/2023/04-21/9993906.shtml" },
      { label: "National standards library: GB/T 41833-2022, dates of release and implementation (in Chinese)", href: "https://ndls.org.cn/standard/detail/0215b99f25b7226e3e0df807e19277c3" },
      { label: "Study of privacy waybills in the courier industry (2022, abstract)", href: "https://doaj.org/article/6461b4fbf2a8409fb8325c6a35489753" },
      { label: "That's Shanghai: China implements new national standard on electronic waybills (10 April 2023)", href: "https://www.thatsmags.com/shanghai/post/35818/china-implements-new-national-standard-on-electronic-waybills" },
      { label: "Jiemian News: couriers and customers on privacy waybills and virtual numbers (in Chinese)", href: "https://www.jiemian.com/article/9223059.html" },
      { label: "Xinhua, on gov.cn: China's express delivery sector posts fast growth in 2024 (8 January 2025)", href: "https://english.www.gov.cn/archive/statistics/202501/08/content_WS677de2e8c6d0868f4e8ee991.html" },
    ],
  },
  {
    slug: "japan-digital-address",
    kind: "Case study",
    place: "Japan",
    title: "Japan turned the address into a seven-character code.",
    summary:
      "Japan Post offers every resident a short code that stands for their address and stays the same when they move. Japan's largest marketplace has shipped parcels between strangers without showing either address since 2016. Both are in daily use.",
    subtitle:
      "Japan Post offers every resident a short code that stands for their address, and Japan's largest marketplace has shipped parcels between strangers without showing an address since 2016.",
    date: "2026-12-13",
    minutes: 7,
    cover: "The code ABC-12D6. A dotted line leads to the outline of an old house, a solid line to the new one.",
    body: [
      { h: "The problem" },
      { p: "A Japanese address is long, has several valid spellings and is tedious to type. It also changes: people move, and every shop, bank and insurer that holds the old address has to be told." },
      { h: "What was built: the Digital Address" },
      { p: "On 26 May 2025 Japan Post launched the Digital Address. A resident registers with Japan Post's membership service, Yu ID, and receives a code of seven letters and digits. The code stands for the full address. On a website that supports it, the customer types the seven characters and the shop obtains the address from Japan Post.[^1][^2]" },
      { p: "The code belongs to the person and not to the building. When the person moves, they change the address behind the code once. The code stays the same.[^2] The service is free.[^1]" },
      { p: "In January 2026 Japan Post formed a consortium to spread the system, with Rakuten Group, the hotel operator Apa Group, Aflac Life Insurance Japan and other companies. The communications ministry and the Digital Agency take part as observers. Japan Post's aim is to establish the service in Japanese society within about ten years.[^3]" },
      { h: "Technical detail: the lookup" },
      { p: "A business reaches the system through one interface, the Postcode and Digital Address API.[^4]" },
      {
        table: [
          ["Access", "A business account at Japan Post, opened with a Yu ID. Sign-in by OAuth 2.0 and OpenID Connect."],
          ["Price", "Free. Requests are rate-limited; the limits are not published."],
          ["Input", "A Digital Address, a postcode or a business number, to one search operation."],
          ["Output for a person's code", "The full address: postcode, prefecture, city, district, block, building and room number."],
          ["Output for a business code", "Address, company name, phone number, website and corporate number. Available since 19 March 2026."],
          ["Format of the code", "Seven letters and digits, written in Japan Post's examples as ABC-12D6."],
          ["Terms", "A business may not pass the API on to another company."],
        ],
      },
      { p: "The reply is the complete address, down to the room number; there is a single level of detail. And the public guide describes how the business is authenticated, and does not describe a step in which the owner of the code approves a lookup. The control over who may ask is the business account and the terms of use." },
      { p: "Early commentary drew attention to the same point. One review of the launch noted that anyone who learns the code may learn the address.[^1] Another, by a Japanese specialist in digital identity, noted that consent to the shared use of the registered data was ticked in advance at sign-up, an opt-out model.[^5] Japan Post still asks for the postcode, the address and the name on the item: the code alone does not send mail.[^1]" },
      { h: "What was built earlier: anonymous shipping" },
      { p: "The second Japanese case is older and goes further. Mercari is Japan's largest marketplace for second-hand goods, where strangers sell to strangers. In a normal sale of that kind, the seller learns the buyer's home address and the buyer learns the seller's." },
      { p: "Mercari built shipping services with the carriers Yamato and Japan Post in which neither side passes a name or an address to the other. It opened the option to all users on 18 January 2016, after a trial that began in September 2014, because users said they were uneasy about giving their address to a stranger.[^6]" },
      { p: "The mechanism is a hand-over of a reference. When an item sells, the app gives the seller a QR code. At launch the seller took the parcel to a Yamato counter and held the code to a terminal there, which printed the shipping slip.[^6] Today Mercari describes the same thing as a delivery code that it issues, used for sending and for receiving, with no address to write.[^7] The two users never exchange an address; the reference is sufficient." },
      { h: "What the two services establish" },
      { p: "A short code can stand for an address in a national postal system, and the operator behind it has set itself a horizon of about ten years. The reference is most useful when it follows the person: an address that updates in one place is worth more to a shop than an address typed correctly once. Retail, hotel and insurance companies have joined the consortium." },
      { p: "Mercari adds that the wish for address privacy is ordinary. Mercari's users are not privacy campaigners; they are people selling a jacket." },
      { h: "What it leaves open" },
      {
        ul: [
          "The Digital Address is a convenience, not a privacy control. What is described publicly is a lookup: code in, full address out. A shop that looks up the code can store the address.",
          "A permanent code that reveals an address is a thing to protect, and one code is given to every shop.",
          "Mercari's anonymous shipping works only inside Mercari. The moment a person orders from another shop, the address is typed in full again.",
          "Both are available in Japan only.",
        ],
      },
      { h: "Where AddrPass fits" },
      { p: "[AddrPass](/) retains both Japanese ideas and adds the controls that they lack. Like the Digital Address, a pass keeps pointing at the right address when the owner moves. Unlike it, there is not one code for everyone. Each shop receives a token of its own, 144 random bits, so one can be revoked without touching the others, and a token that leaks from one shop says nothing at another." },
      { p: "Where the Japanese lookup has one level of detail, a pass has four. The API removes the other fields before it answers:" },
      {
        head: ["Scope", "Fields returned", "Typical reader"],
        table: [
          ["Full", "Recipient, street, city, state, postcode, country, phone", "Family and friends"],
          ["Delivery", "Recipient, street, city, state, postcode, country. No phone.", "A shop, and the courier at the door"],
          ["Zone", "City, state, postcode, country", "A carrier, for sorting and quotes"],
          ["Verify", "Country", "An eligibility check"],
        ],
      },
      { p: "And where the Japanese lookup authenticates the business only, AddrPass asks the owner. At checkout the shop starts an OAuth 2.0 authorisation code flow. The customer sees which shop is asking and for which scope, and approves. The shop receives a code that is valid for ten minutes and can be used once, and exchanges it for the token. A pass can also carry an expiry time, a limit on the number of reads and a PIN, which is stored only as a bcrypt hash. Like Mercari's shipping, the other side never needs to see the address. Unlike it, it is not tied to one marketplace: a shop integrates through the API or the [TypeScript SDK](https://www.npmjs.com/package/@addrpass/sdk). The documentation lists [what each scope returns](/how-it-works/#scopes)." },
      ...ABOUT,
    ],
    sources: [
      { label: "Gigazine: Japan Post launches the Digital Address (26 May 2025)", href: "https://gigazine.net/gsc_news/en/20250526-japanpost-digital-address" },
      { label: "CircleID: Japan Post launches digital codes to replace traditional addresses (28 May 2025)", href: "https://circleid.com/posts/japan-post-launches-digital-codes-to-replace-traditional-addresses" },
      { label: "Jiji Press: Will 7-character digital addresses catch on in Japan? (30 March 2026)", href: "https://english.adnkronos.com/2026/03/30/tokyo-report-will-7-character-digital-addresses-catch-on-in-japan/" },
      { label: "Japan Post: Postcode and Digital Address API, guide for businesses (in Japanese)", href: "https://guide-biz.da.pf.japanpost.jp/api/" },
      { label: "Nat Sakimura: How to obtain a Digital Address (27 May 2025)", href: "https://www.sakimura.org/en/2025/05/7038/" },
      { label: "Impress Netshop: Mercari opens anonymous shipping to all users (19 January 2016, in Japanese)", href: "https://netshop.impress.co.jp/node/2509" },
      { label: "Mercari: anonymous shipping, protecting customers' personal information (in Japanese)", href: "https://jp-news.mercari.com/info/45689" },
    ],
  },
  {
    slug: "india-dhruva-consent",
    kind: "Case study",
    place: "India",
    title: "India is writing consent into the address.",
    summary:
      "India's Department of Posts has proposed a national address infrastructure in which an address is shared like a permission: by consent, with one party, for a set time, and revocable. It is the clearest statement yet by a government that an address should work this way.",
    subtitle:
      "India's Department of Posts has proposed an address infrastructure in which an address is shared like a permission: by consent, with one party, for a set time, and revocable.",
    date: "2026-12-13",
    minutes: 7,
    cover: "A grid of sixteen letters and digits, and a consent slip for name@suffix: one shop, one delivery, until Friday, with the buttons Allow and Revoke.",
    body: [
      { h: "The problem" },
      { p: "India has a great many addresses that do not fit a form. Many are descriptions: a landmark, a lane, a neighbour's shop. Banks, shops and public services each keep their own version, typed by hand, and none of them is told when it changes." },
      { h: "What is proposed" },
      { p: "The Department of Posts answered in two layers. The first is DIGIPIN: an open, ten-character code that names a square of land of about four metres by four, anywhere in India. It says where a place is. It says nothing about who lives there.[^2]" },
      { p: "The second layer is DHRUVA, short for Digital Hub for Reference and Unique Virtual Address, is a proposed public infrastructure for addresses. Under it a person holds a Digital Address: a label written like an email address, name@suffix, which stands for their written address and its DIGIPIN. The policy document compares it to a payment ID in India's UPI system, which spares people from retyping an account number.[^1]" },
      { p: "The policy calls its model Address-as-a-Service. A company does not copy the address; it requests it. The document says that users regulate when their address can be accessed and for how long, and that they can revoke access to their Digital Address. One of its own examples is a user who shared an address with a logistics company for one transaction and withdraws the consent to retain or reuse it.[^1]" },
      { h: "Technical detail: DIGIPIN" },
      { p: "DIGIPIN is a pure function of latitude and longitude. No database is involved, so it works offline, and the technical document states that it stores no personal information.[^2] The reference code is published under the Apache 2.0 licence.[^3]" },
      {
        table: [
          ["Bounding box", "Longitude 63.5 to 99.5 degrees east, latitude 2.5 to 38.5 degrees north"],
          ["Coordinate system", "EPSG:4326 (WGS 84)"],
          ["Subdivision", "A grid of 4 by 4 at each level, ten levels deep"],
          ["Alphabet", "16 symbols: 2 3 4 5 6 7 8 9 C F J K L M P T"],
          ["Code", "Ten symbols, one for each level"],
          ["Number of cells", "16 to the power of 10, about 1.1 trillion"],
          ["Cell size", "9 degrees at level 1, about 3.8 metres at level 10"],
        ],
      },
      { p: "The box spans 36 degrees in each direction, so ten rounds of division by four leave a cell that is square in degrees. The grid is fixed to the ground, not to roads or names, so a code does not change when a street is renamed.[^2]" },
      { h: "Technical detail: resolving a label" },
      { p: "The policy document names the parties and describes the flow in eight steps.[^1]" },
      {
        head: ["Party", "Role"],
        table: [
          ["Central Mapper", "Allocates the suffixes, so that a label can be routed to the provider that holds it."],
          ["Address Information Provider (AIP)", "Keeps the registry of labels and the address behind each one. Must be authorised under law."],
          ["Address Information Agent (AIA)", "The user's interface: creates and updates labels, and runs the consent process."],
          ["Address Information User (AIU)", "The business that needs the address: a shop, a carrier, a bank."],
        ],
      },
      {
        ul: [
          "The user gives a label to a business, for example at checkout.",
          "Before it can read anything, the business asks the user's agent for proof of permission.",
          "The agent authenticates the user, captures consent for that business and that purpose, and issues a time-bound token that represents the approval.",
          "The business presents the token to the provider. The provider checks it and returns the address.",
        ],
      },
      { p: "Anyone who has built an OAuth integration will recognise this. The label is a public identifier. The consent token is a short-lived grant, issued to one party for one purpose. The provider is a resource server that answers only to a valid grant." },
      { h: "Where it stands" },
      { p: "DHRUVA is a proposal, not a running service. The Department of Posts published the policy document in May 2025.[^1] On 1 December 2025 it put draft amendments to the Post Office Act, 2023 to public consultation, to give the system a legal basis.[^4] We found no sign that a bill has been introduced since. A review by the Takshashila Institution, an Indian policy institute, questioned parts of the design.[^5] The document itself says that the system is meant to follow India's data protection law, with consent that is informed and revocable.[^1]" },
      { h: "Why a proposal still counts" },
      { p: "The government of a country of 1.4 billion people has described the consent-based address as infrastructure, in the same family as its payment and identity systems. The design it chose has four parts: a reference instead of a copy, consent by the owner, a time limit and revocation. It also treats a stale address as a cost to businesses, so a reference that stays current is something companies want, and not only something customers ask for." },
      { h: "What it leaves open" },
      {
        ul: [
          "It is not law yet, and nothing has been delivered through it.",
          "It is a national system of authorised providers. It will take years, and it will stop at the border.",
          "Once the provider has returned the address, the business holds it. Withdrawing consent then depends on the business deleting its copy.",
          "The flow ends when the business has the address. The parcel label and the courier, where China started, are not part of it.",
        ],
      },
      { h: "Where AddrPass fits" },
      { p: "[AddrPass](/) implements the same model as working software, and its parts correspond one to one." },
      {
        head: ["DHRUVA (proposed)", "AddrPass (running)"],
        table: [
          ["Digital Address label, name@suffix", "A pass, shared as a link or a QR code"],
          ["Address Information User", "A business with an OAuth application and API keys"],
          ["Consent captured by the agent", "The consent screen at checkout, OAuth 2.0 authorisation code flow"],
          ["Time-bound consent token", "A token with a scope, an expiry and a read limit. 144 random bits."],
          ["Purpose", "One of four scopes: full, delivery, zone, verify"],
          ["Revocation by the user", "Revoke one business or the whole pass. The log shows every read."],
          ["Provider's registry", "A vault sealed with AES-256-GCM, one data key for each account"],
        ],
      },
      { p: "Two things go further than the proposal. A business can pass a delivery on to a carrier with the same access or less, never more, and the owner sees every business in that chain. And the shop keeps the token with the order, not the address, so there is nothing to retain. It requires neither a licence nor new legislation, and the software exists today. The [source code](https://github.com/addrpass/addrpass) is published under AGPL-3.0, so a postal operator that wanted a DHRUVA of its own could start from it. The documentation describes [how a shop integrates at checkout](/how-it-works/#step-2)." },
      ...ABOUT,
    ],
    sources: [
      { label: "Department of Posts, India: DHRUVA, the Digital Address DPI. Policy document (May 2025, PDF)", href: "https://www.indiapost.gov.in/documents/offerings/intiatives/IP_30052025_Digipin_English.pdf" },
      { label: "Department of Posts, India: DIGIPIN, National Level Addressing Grid. Technical document, final version (March 2025, PDF)", href: "https://www.indiapost.gov.in/documents/offerings/intiatives/DIGIPIN_Technical_document.pdf" },
      { label: "India Post: DIGIPIN reference implementation (GitHub, Apache 2.0)", href: "https://github.com/INDIAPOST-gov/digipin" },
      { label: "Government of India, Press Information Bureau: draft amendments to the Post Office Act for DHRUVA (1 December 2025)", href: "https://pib.gov.in/PressReleasePage.aspx?PRID=2197163" },
      { label: "Takshashila Institution: feedback on the DHRUVA policy document (31 July 2025)", href: "https://takshashila.org.in/content/publications/20250731-Recommended-DIGIPIN.html" },
    ],
  },
  {
    slug: "what-a-leaked-address-costs",
    kind: "Case study",
    place: "France, South Korea, United States",
    title: "What a leaked address costs.",
    summary:
      "A shop database with more than 270,000 home addresses. A delivery box in the background of a photo. A public programme in more than forty US states that issues substitute addresses to people in danger. Three cases of what happens because an address cannot be changed.",
    subtitle:
      "A shop database with more than 270,000 home addresses, a delivery box in a photo, and a programme of substitute addresses: three cases of what follows because an address cannot be changed.",
    date: "2026-12-13",
    minutes: 7,
    cover: "A house at night, with a dozen map pins in the sky that all point to it.",
    body: [
      { p: "Most leaked data loses its value quickly: passwords are reset and cards are reissued. An address is different, because the only way to change it is to move. The three cases below show what that means in practice." },
      { h: "A shop database: Ledger, 2020" },
      { p: "Ledger is a French company that sells hardware wallets for cryptocurrency. On 25 June 2020 an unauthorised party read its e-commerce and marketing database. Ledger learned of it on 14 July from a researcher in its bug bounty programme, and announced it on 29 July. It said that about a million email addresses were exposed, and that for a subset of 9,500 customers the name, postal address, phone number and ordered products were exposed too.[^1]" },
      { p: "In December 2020 the database was published on a forum,[^3] and it held more than the first count: 1,075,382 newsletter subscribers, and the details of 272,853 buyers, home addresses included.[^2]" },
      { p: "The list was dangerous because of what it implied: it indicated who was likely to own cryptocurrency, and where they lived. Customers reported phishing, then messages that demanded payment and threatened a visit to their home. One campaign asked for 500 dollars not to break in.[^4]" },
      { h: "Technical detail: how it was read" },
      { p: "Ledger's own account is one sentence long: an unauthorised third party had access to a portion of the e-commerce and marketing database through an API key. The key was deactivated. No payment information and no passwords were involved.[^1]" },
      { p: "The wallets themselves were sound, and the breach was an ordinary one: one credential with read access to a database that held, for past orders, the address each had been shipped to. The harm came from a field that a shop needs for a few days, to ship a box, and then kept. The customers could change their email address. They could not change where they lived." },
      { p: "Such incidents continue. In August 2025 the French retailer Auchan told several hundred thousand customers that an attack had exposed loyalty account data, postal addresses included.[^5] In December 2025 Leroy Merlin told its French customers the same.[^6]" },
      { h: "A label: Seoul, 2021" },
      { p: "In March 2021 a man killed a woman, her sister and their mother in their flat in Nowon-gu, Seoul. According to Korean press reports of the investigation, he had been stalking the eldest daughter, and he testified that he found out where she lived from a delivery box that was visible in a photo she had sent in a chat.[^7]" },
      { p: "After the case was reported, Korean media described people buying shredders for parcel labels and passing around instructions for removing the print.[^7] An address on a box is public to everyone who sees the box, and to everyone who sees a picture of it." },
      { h: "A public programme: the United States" },
      { p: "More than forty US states run an Address Confidentiality Program, often under the name Safe at Home.[^8] A person who has fled domestic violence, stalking or a similar crime receives a legal substitute address from the state, to use as their home, work or school address. Mail sent to it is forwarded at no cost.[^9]" },
      { p: "These programmes show that the idea works: a stand-in address, issued by a trusted party, with forwarding behind it. They are also proof of a gap. The protection is available after the harm, by application, to people in the listed categories." },
      { h: "What the three cases share" },
      {
        ul: [
          "In each, the address was held or shown by someone who no longer needed it, or never did.",
          "In each, the owner could not know who had it and could not take it back.",
          "In each, the fix that people reached for was manual: a shredder, a form, a move.",
        ],
      },
      { h: "The same breach, with tokens" },
      { p: "What [AddrPass](/) would change in a breach of this kind, and what it would not:" },
      {
        head: ["What the attacker obtains", "Shop that stores addresses", "Shop that stores tokens"],
        table: [
          ["A copy of the orders table", "Every address ever shipped to", "Tokens. Those of delivered orders have expired. The others open nothing without the shop's API credentials."],
          ["The shop's API key as well", "The same", "The addresses of orders that are still open, at the scope the customer approved. Each read is logged and the owner sees it."],
          ["Years of order history", "Years of addresses", "Nothing: the token of a delivered order has expired."],
        ],
      },
      { p: "With the shop's API key as well, a stolen credential can still read whatever that credential is permitted to read. What changes is the extent of the exposure: the orders in transit this week, not every customer since the shop opened. And it is visible. The owner's log shows each read with its time, a webhook can report it as it happens, signed with HMAC-SHA256, and the owner can revoke." },
      { h: "Where AddrPass fits" },
      { p: "AddrPass removes the copies. A shop that ships with a token has no column of home addresses to lose. A label that carries a reference code and a zone code shows no address to a passer-by or in a photograph. And the stand-in address of the confidentiality programmes becomes something that anyone can have before harm occurs, and not only afterwards. The documentation shows [what each party holds at each step](/how-it-works/)." },
      { p: "The address itself is stored sealed with AES-256-GCM, under a data key for each account that is wrapped by a key kept outside the database. A copy of the AddrPass database alone is ciphertext." },
      { p: "It does not keep an address secret from the courier at the door, nor should it: someone has to find the house. The point is that the address is shown to one person, for one parcel, at one time, and that the event is recorded." },
      ...ABOUT,
    ],
    sources: [
      { label: "Ledger: Addressing the July 2020 e-commerce and marketing data breach (29 July 2020)", href: "https://www.ledger.com/addressing-the-july-2020-e-commerce-and-marketing-data-breach" },
      { label: "Threatpost: Ledger dump, active attacks follow (21 December 2020)", href: "https://threatpost.com/ledger-dump-active-attacks-follow/162477/" },
      { label: "Have I Been Pwned: Ledger breach", href: "https://haveibeenpwned.com/Breach/Ledger" },
      { label: "Bitdefender: Hacker publishes stolen email and mailing addresses of 270,000 Ledger users (21 December 2020)", href: "https://www.bitdefender.com/en-us/blog/hotforsecurity/hacker-publishes-stolen-email-and-mailing-addresses-of-270000-ledger-cryptocurrency-wallet-users" },
      { label: "Security Affairs: Auchan discloses data breach (26 August 2025)", href: "https://securityaffairs.com/181556/data-breach/auchan-discloses-data-breach-data-of-hundreds-of-thousands-of-customers-exposed.html" },
      { label: "Bitdefender: Leroy Merlin notifies French customers after cyberattack (4 December 2025)", href: "https://www.bitdefender.com/en-us/blog/hotforsecurity/leroy-merlin-breach-alert-french-customers-notified-after-cyberattack-exposes-personal-data" },
      { label: "Asia Business Daily: Rising anxiety over stalking crimes after the Kim Tae-hyun case (10 April 2021)", href: "https://view.asiae.co.kr/en/article/2021041012321490178" },
      { label: "New York Department of State: about the Address Confidentiality Program", href: "https://dos.ny.gov/about-program" },
      { label: "New York Department of State: Address Confidentiality Program, questions and answers", href: "https://dos.ny.gov/address-confidentiality-program-frequently-asked-questions" },
    ],
  },
];

/** The cover of an article, 1.91:1 as link previews want it. */
export const cover = (p: Post) => ({ src: `/covers/${p.slug}.jpg`, width: 1456, height: 762 });

export const post = (slug: string) => POSTS.find((p) => p.slug === slug);

export type Inline = string | { label: string; href: string } | { ref: number };

/** A paragraph as text, links and references. */
export function inline(text: string): Inline[] {
  const parts: Inline[] = [];
  const mark = /\[\^(\d+)\]|\[([^\]]+)\]\(([^)]+)\)/g;
  let at = 0;
  for (const m of text.matchAll(mark)) {
    if (m.index > at) parts.push(text.slice(at, m.index));
    parts.push(m[1] ? { ref: Number(m[1]) } : { label: m[2], href: m[3] });
    at = m.index + m[0].length;
  }
  if (at < text.length) parts.push(text.slice(at));
  return parts;
}

/** 13 December 2026. */
export const longDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
