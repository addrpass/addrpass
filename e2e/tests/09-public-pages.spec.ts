// The pages anyone can open without an account: what they say, that they
// load cleanly, and that they fit a phone.
import { expect, newPerson, test, type Page } from "./support";

const PAGES = [
  { path: "/", title: /AddrPass/, heading: "Share a token. Not an address." },
  { path: "/nl/", title: /^AddrPass\. Deel een token/, heading: "Deel een token. Geen adres." },
  { path: "/de/", title: /^AddrPass\. Teilen Sie ein Token/, heading: "Teilen Sie ein Token. Keine Adresse." },
  { path: "/fr/", title: /^AddrPass\. Partagez un jeton/, heading: "Partagez un jeton. Pas une adresse." },
  { path: "/es/", title: /^AddrPass\. Comparta un token/, heading: "Comparta un token. No una dirección." },
  { path: "/pricing/", title: /Pricing/, heading: "Free for individuals. From $9 a month." },
  { path: "/how-it-works/", title: /How it works/, heading: "How it works." },
  { path: "/privacy/", title: /Privacy Policy/, heading: "Privacy Policy" },
  { path: "/blog/", title: /Blog/, heading: "The case for a private address." },
  { path: "/blog/china-privacy-waybill/", title: /China took the address off the parcel label/, heading: "China took the address off the parcel label." },
  { path: "/login/", title: /AddrPass/, heading: "Sign in" },
  { path: "/register/", title: /AddrPass/, heading: "Create an account" },
  { path: "/forgot/", title: /AddrPass/, heading: "Reset password" },
  { path: "/resolve/", title: /AddrPass/, heading: "No pass in this link" },
  { path: "/request/", title: /AddrPass/, heading: "No request in this link" },
];

/** Everything that went wrong while a page loaded: script errors, console errors and requests that failed. */
function troubleOn(page: Page) {
  const trouble: string[] = [];
  page.on("pageerror", (err) => trouble.push(`script error: ${err.message}`));
  page.on("console", (msg) => msg.type() === "error" && trouble.push(`console: ${msg.text()}`));
  page.on("requestfailed", (req) => trouble.push(`failed: ${req.url()}`));
  page.on("response", (res) => res.status() >= 400 && trouble.push(`${res.status()}: ${res.url()}`));
  return trouble;
}

for (const { path, title, heading } of PAGES) {
  test(`${path} loads cleanly, with one main heading, and fits a phone`, { tag: "@phone" }, async ({ world }) => {
    const page = await world.browserOf();
    const trouble = troubleOn(page);
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading, { useInnerText: true });
    await expect(page).toHaveTitle(title);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await page.waitForLoadState("networkidle");
    expect(trouble).toEqual([]);
    // Nothing is wider than the screen: no sideways scrolling.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  });
}

test("the landing page speaks to people, retailers and carriers, and leads to sign-up", async ({ world }) => {
  const page = await world.browserOf();
  await page.goto("/");
  for (const audience of ["Your address stays yours.", "Ship orders. Store no addresses.", "Clean labels. A record for every door."]) {
    await expect(page.getByRole("heading", { name: audience })).toBeVisible();
  }
  for (const section of ["One token. Three parties.", "Who sees what.", "Four scopes.", "Specification."]) {
    await expect(page.getByRole("heading", { name: section })).toBeVisible();
  }
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Sign in" })).toBeVisible();
  await nav.getByRole("link", { name: "Get started" }).click();
  await expect(page.getByRole("heading", { name: "Create an account" })).toBeVisible();
});

test("the menu reaches every public page, on a phone through the menu button", { tag: "@phone" }, async ({ world }) => {
  const page = await world.browserOf();
  const open = async (name: string) => {
    const nav = page.getByRole("navigation", { name: "Main" });
    const menu = nav.getByRole("button", { name: "Open menu" });
    if (await menu.isVisible()) await menu.click();
    await nav.getByRole("link", { name, exact: true }).click();
  };
  await page.goto("/");
  await open("Pricing");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Free for individuals. From $9 a month.");
  await open("Docs");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("How it works.");
  await page.getByRole("contentinfo").getByRole("link", { name: "Privacy", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Privacy Policy");
});

test("every article has its cover, on the blog, on its own page and in a link preview", async ({ world }) => {
  const page = await world.browserOf();
  await page.goto("/blog/");
  const covers = page.getByRole("main").locator("img");
  await expect(covers).toHaveCount(5);
  const articles = await page.getByRole("main").locator('a[href^="/blog/"]').evaluateAll((all) => all.map((a) => a.getAttribute("href")!));
  expect(articles).toHaveLength(5);
  for (const path of articles) {
    await page.goto(path);
    const slug = path.split("/")[2];
    const picture = page.getByRole("article").getByRole("img");
    await expect(picture).toHaveAttribute("src", `/covers/${slug}.jpg`);
    await expect(picture).toHaveAttribute("alt", /.{20,}/);
    await expect.poll(() => picture.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1456);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", `https://addrpass.com/covers/${slug}.jpg`);
  }
});

test("the bar stays in view, and each of its links leads somewhere else", { tag: "@phone" }, async ({ world }) => {
  const page = await world.browserOf();
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main" });
  const menu = nav.getByRole("button", { name: "Open menu" });
  const follow = async (name: string, heading: string) => {
    if (await menu.isVisible()) await menu.click();
    await nav.getByRole("link", { name, exact: true }).click();
    await expect(page.getByRole("heading", { name: heading })).toBeInViewport();
    await expect(nav).toBeInViewport();
  };
  await follow("How it works", "The flow in one minute.");
  await follow("Solutions", "One token. Three parties.");
  // The same link works again after the visitor has scrolled away.
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await follow("Solutions", "One token. Three parties.");
  await follow("Blog", "The case for a private address.");
});

test("the film of the delivery chain plays, with captions and a transcript", async ({ world }) => {
  const page = await world.browserOf();
  await page.goto("/");
  const section = page.getByRole("region", { name: "Passing a delivery on." });
  const film = section.getByRole("group", { name: "AddrPass film: the delivery chain" });
  const time = film.getByRole("status");
  const caption = film.locator('[data-f="subt"]');
  await expect(time).toHaveText(/^0:00 \/ 1:\d\d$/);

  // Playing moves the film on.
  await film.getByRole("button", { name: "Play" }).last().click();
  await expect(time).not.toHaveText(/^0:00 /);
  await film.getByRole("button", { name: "Pause" }).click();

  // The slider shows any moment: one second in, the first sentence is on screen.
  await film.getByRole("slider", { name: "Position" }).fill("1");
  await expect(caption).toHaveText("A parcel passes through many hands.");

  // The transcript holds every sentence, and a line jumps to its moment.
  await film.getByText("Transcript").click();
  const lines = film.getByRole("listitem");
  await expect(lines.first()).toContainText("A parcel passes through many hands.");
  await expect(lines.last()).toContainText("Every hand accounted for.");
  await lines.filter({ hasText: "Cut one link." }).getByRole("button").click();
  await expect(caption).toHaveText("Cut one link.");
  await expect(time).not.toHaveText(/^0:0\d /);
});

test("a jump to a moment of a narrated film holds when Play is pressed", async ({ world }) => {
  const page = await world.browserOf();
  await page.goto("/");
  // By the slider, before the film has played at all.
  const flow = page.getByRole("group", { name: "AddrPass film and step videos", exact: true });
  await flow.getByRole("slider", { name: "Position" }).fill("40");
  await flow.getByRole("button", { name: "Play" }).last().click();
  await expect(flow.getByRole("status")).toHaveText(/^0:4[1-9] /);
  await flow.getByRole("button", { name: "Pause" }).click();

  // By a line of the transcript, after some of the film has played.
  const chain = page.getByRole("group", { name: "AddrPass film: the delivery chain", exact: true });
  await chain.getByRole("button", { name: "Play" }).last().click();
  await expect(chain.getByRole("status")).not.toHaveText(/^0:00 /);
  await chain.getByRole("button", { name: "Pause" }).click();
  await chain.getByText("Transcript").click();
  await chain.getByRole("listitem").filter({ hasText: "You see the whole chain under your pass." }).getByRole("button").click();
  await expect(chain.getByRole("status")).toHaveText(/^0:51 /);
  await chain.getByRole("button", { name: "Play" }).last().click();
  await expect(chain.getByRole("status")).toHaveText(/^0:5[3-9] /);
  await chain.getByRole("button", { name: "Pause" }).click();
});

test("a film whose sound cannot be fetched plays with its captions", async ({ world }) => {
  const page = await world.browserOf();
  await page.route("**/film/chain.mp3", (route) => route.abort());
  await page.goto("/");
  const film = page.getByRole("group", { name: "AddrPass film: the delivery chain", exact: true });
  const time = film.getByRole("status");
  const seconds = async () => Number((await time.innerText()).slice(2, 4));
  await film.getByRole("button", { name: "Play" }).last().click();
  await expect(film.getByText("The sound did not load. The film plays with captions.")).toBeVisible();
  await expect(film.locator('[data-f="subt"]')).toHaveText("A parcel passes through many hands.");
  await expect(time).toHaveText(/^0:02 /);
  // A pause holds the position, however long it lasts.
  await film.getByRole("button", { name: "Pause" }).click();
  const held = await seconds();
  await page.waitForTimeout(2_500);
  await film.getByRole("button", { name: "Play" }).last().click();
  await expect(film.getByRole("button", { name: "Pause" })).toBeVisible();
  expect(await seconds()).toBeLessThanOrEqual(held + 1);
  await film.getByRole("button", { name: "Pause" }).click();
});

test("a film that has played to its end stops, and plays again from the start", async ({ world }) => {
  const page = await world.browserOf();
  await page.goto("/");
  for (const name of ["AddrPass film and step videos", "AddrPass film: the delivery chain"]) {
    const film = page.getByRole("group", { name, exact: true });
    const slider = film.getByRole("slider", { name: "Position" });
    const time = film.getByRole("status");
    // Two seconds before the end.
    await slider.fill(String(Number(await slider.getAttribute("max")) - 2));
    await film.getByRole("button", { name: "Play" }).last().click();
    await expect(film.getByRole("button", { name: "Pause" })).toBeVisible();
    // At the end the film stops by itself: the button offers to play again.
    await expect(film.getByRole("button", { name: "Pause" })).toHaveCount(0, { timeout: 8_000 });
    await film.getByRole("button", { name: "Play" }).last().click();
    await expect(time).toHaveText(/^0:0\d /);
    await film.getByRole("button", { name: "Pause" }).click();
  }
});

test("the docs say who can pass a delivery on, and to whom", async ({ world }) => {
  const page = await world.browserOf();
  await page.goto("/");
  await page.getByRole("region", { name: "Passing a delivery on." }).getByRole("link", { name: "Read the guide" }).click();
  await expect(page).toHaveURL(/\/how-it-works\/#chain$/);
  const guide = page.getByRole("region", { name: "Passing a delivery on" });
  await expect(guide.getByRole("group", { name: "AddrPass film: the delivery chain" })).toBeVisible();
  const row = (name: string) => guide.getByRole("row").filter({ has: page.getByRole("rowheader", { name, exact: true }) }).getByRole("cell");
  await expect(row("Retailer")).toHaveText(["The customer, at checkout", "Fields of the approved scope", "The zone, and the address on a courier scan"]);
  await expect(row("Carrier")).toHaveText(["The retailer", "City, postcode, country", "The same or less, to a partner"]);
  await expect(row("Partner")).toHaveText(["The carrier", "City, postcode, country", "The same or less"]);
  await expect(row("Courier")).toHaveText(["The business that printed the label", "Full address, on a scan inside the delivery window", "Nothing"]);
  // The rules the delivery tests hold the product to.
  for (const rule of ["A request for more is refused.", "A partner that delivers prints a label of its own.", "A delivery window is at most 72 hours.", "On delivery the pass expires for every party."]) {
    await expect(guide.getByRole("listitem").filter({ hasText: rule })).toHaveCount(1);
  }
  await expect(guide.getByText("POST /api/v1/delegations")).toBeVisible();
  // The side menu leads to the guide.
  await page.goto("/how-it-works/");
  await page.getByRole("navigation", { name: "On this page" }).getByRole("link", { name: "Passing a delivery on" }).click();
  await expect(page).toHaveURL(/#chain$/);
  await expect(guide.getByRole("heading", { name: "Passing a delivery on" })).toBeInViewport();
});

test("the pricing page states the limits of each plan", async ({ world }) => {
  const page = await world.browserOf();
  await page.goto("/pricing/");
  const row = (name: string) => page.getByRole("row").filter({ has: page.getByRole("rowheader", { name, exact: true }) }).getByRole("cell");
  // The same numbers the limit tests hold the product to.
  await expect(row("Addresses")).toHaveText(["3", "Unlimited", "Unlimited"]);
  await expect(row("Active passes")).toHaveText(["10", "Unlimited", "Unlimited"]);
  await expect(row("Resolutions a month")).toHaveText(["250", "1,000", "10,000"]);
  await expect(row("Address requests")).toHaveText(["3 open, 100 answers each", "Unlimited", "Unlimited"]);
  await expect(row("At the limit")).toHaveText(["Reads are refused", "Still served, no extra charge", "Still served, no extra charge"]);
  // The same prices the payment provider charges (apps/api/internal/service/subscription.go).
  await expect(row("Price a month")).toHaveText(["$0", "$9", "$49"]);
  await expect(row("Price a year")).toHaveText(["$0", "$90, two months free", "$490, two months free"]);
});

test("a signed-in visitor is recognised on the public pages", async ({ world }) => {
  const mara = await newPerson();
  const page = await world.browserOf(mara);
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Dashboard" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Sign in" })).toHaveCount(0);
  await nav.getByRole("link", { name: "Dashboard" }).click();
  await expect(page.getByRole("heading", { name: /^Welcome/ })).toBeVisible();
});

test("an address without the closing slash still opens, with its query kept", async ({ world }) => {
  const page = await world.browserOf();
  await page.goto("/pricing");
  await expect(page).toHaveURL(/\/pricing\/$/);
  // The form the API puts in QR codes and pass links.
  await page.goto("/resolve?t=not-a-real-token");
  await expect(page).toHaveURL(/\/resolve\/\?t=not-a-real-token$/);
  await expect(page.getByRole("heading", { name: "This pass cannot be read" })).toBeVisible();
});

const LANGUAGES = [
  { lang: "en", name: "English", path: "/", chain: "AddrPass film: the delivery chain", play: "Play", pause: "Pause", first: "A parcel passes through many hands." },
  { lang: "nl", name: "Nederlands", path: "/nl/", chain: "AddrPass-film: de bezorgketen", play: "Afspelen", pause: "Pauze", first: "Een pakket gaat door vele handen." },
  { lang: "de", name: "Deutsch", path: "/de/", chain: "AddrPass-Film: die Lieferkette", play: "Abspielen", pause: "Pause", first: "Ein Paket geht durch viele Hände." },
  { lang: "fr", name: "Français", path: "/fr/", chain: "Film AddrPass : la chaîne de livraison", play: "Lire", pause: "Pause", first: "Un colis passe par plusieurs mains." },
  { lang: "es", name: "Español", path: "/es/", chain: "Vídeo de AddrPass: la cadena de entrega", play: "Reproducir", pause: "Pausar", first: "Un paquete pasa por muchas manos." },
];

for (const { lang, name, path, chain, play, pause, first } of LANGUAGES) {
  test(`the landing page in ${name} states its language, lists the others, and its film speaks it`, async ({ world }) => {
    const page = await world.browserOf();
    await page.goto(path);
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `https://addrpass.com${path}`);
    for (const other of LANGUAGES) {
      await expect(page.locator(`link[rel="alternate"][hreflang="${other.lang}"]`)).toHaveAttribute("href", `https://addrpass.com${other.path}`);
    }
    // The picture a shared link shows is there.
    const picture = await page.locator('meta[property="og:image"]').getAttribute("content");
    expect((await page.request.get(new URL(picture!).pathname)).status()).toBe(200);

    const film = page.getByRole("group", { name: chain, exact: true });
    await film.getByRole("button", { name: play }).last().click();
    await expect(film.locator('[data-f="subt"]')).toHaveText(first);
    await expect(film.getByRole("status")).not.toHaveText(/^0:00 /);
    await film.getByRole("button", { name: pause }).click();
  });
}

test("a visitor changes the language from the bar, on a phone from the menu", { tag: "@phone" }, async ({ world }) => {
  const page = await world.browserOf();
  await page.goto("/");
  const choose = async (menu: string, language: string, name: string) => {
    const nav = page.getByRole("navigation").first();
    const button = nav.getByRole("button", { name: menu });
    if (await button.isVisible()) {
      // The bar fits the screen: the menu button is within reach.
      await expect(button).toBeInViewport({ ratio: 1 });
      await button.click();
    } else {
      await nav.locator("summary").filter({ visible: true }).click();
    }
    await nav.getByRole("link", { name: language, exact: true }).filter({ visible: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name, { useInnerText: true });
  };
  await choose("Open menu", "Deutsch", "Teilen Sie ein Token. Keine Adresse.");
  await expect(page).toHaveURL(/\/de\/$/);
  await choose("Menü öffnen", "Français", "Partagez un jeton. Pas une adresse.");
  await choose("Ouvrir le menu", "English", "Share a token. Not an address.");
  await expect(page).toHaveURL(/:\d+\/$/);
});

test.describe("a visitor whose browser asks for Dutch", () => {
  test.use({ locale: "nl-NL" });

  test("gets Dutch at the front door, and keeps another language once they pick it", async ({ world }) => {
    const page = await world.browserOf();
    const lang = page.locator("html");
    await page.goto("/?utm_source=mail");
    await expect(page).toHaveURL(/\/nl\/\?utm_source=mail$/);

    // The link to a language is respected, and is not a choice.
    await page.goto("/de/");
    await expect(lang).toHaveAttribute("lang", "de");
    await page.goto("/");
    await expect(page).toHaveURL(/\/nl\/$/);

    // English too can be picked, over the language of the browser.
    for (const { name, lang: picked, path } of [LANGUAGES[3], LANGUAGES[0]]) {
      await page.getByRole("contentinfo").getByRole("link", { name, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`:\\d+${path}$`));
      await page.goto("/");
      await expect(page).toHaveURL(new RegExp(`:\\d+${path}$`));
      await expect(lang).toHaveAttribute("lang", picked);
    }
    const [cookie] = (await page.context().cookies()).filter((c) => c.name === "lang");
    expect(cookie.value).toBe("en");
    expect(cookie.expires).toBeGreaterThan(Date.now() / 1000 + 300 * 24 * 3600);
  });

  test("comes back to Dutch from the English pages", async ({ world }) => {
    const page = await world.browserOf();
    await page.goto("/login/");
    await page.getByRole("link", { name: "AddrPass" }).first().click();
    await expect(page).toHaveURL(/\/nl\/$/);
    await page.goto("/pricing/");
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "AddrPass" }).click();
    await expect(page).toHaveURL(/\/nl\/$/);
    await page.goto("/pricing/");
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Solutions" }).click();
    await expect(page).toHaveURL(/\/nl\/#audiences$/);
  });
});

test("the language of the browser follows its order of preference", async ({ world }) => {
  const page = await world.browserOf();
  for (const [accept, location] of [
    ["fr-CH, fr;q=0.9, en;q=0.8", "/fr/"],
    ["tr, es;q=0.5, de;q=0.7", "/de/"],
    ["nl;q=0, tr", undefined],
    ["tr, en;q=0.9, nl;q=0.8", undefined],
    ["", undefined],
  ] as const) {
    const res = await page.request.get("/", { maxRedirects: 0, headers: { "Accept-Language": accept } });
    expect([accept, res.status(), res.headers().location]).toEqual([accept, location ? 302 : 200, location]);
  }
});
