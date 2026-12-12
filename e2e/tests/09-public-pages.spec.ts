// The pages anyone can open without an account: what they say, that they
// load cleanly, and that they fit a phone.
import { expect, newPerson, test, type Page } from "./support";

const PAGES = [
  { path: "/", title: /AddrPass/, heading: "Share a token. Not an address." },
  { path: "/pricing/", title: /Pricing/, heading: "Free for individuals. From $9 a month." },
  { path: "/how-it-works/", title: /How it works/, heading: "How it works." },
  { path: "/privacy/", title: /Privacy Policy/, heading: "Privacy Policy" },
  { path: "/login/", title: /AddrPass/, heading: "Sign in" },
  { path: "/register/", title: /AddrPass/, heading: "Create an account" },
  { path: "/forgot/", title: /AddrPass/, heading: "Reset password" },
  { path: "/resolve/", title: /AddrPass/, heading: "No pass in this link" },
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
  await nav.getByRole("link", { name: "Create a pass" }).click();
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
  await page.getByRole("contentinfo").getByRole("link", { name: "Privacy" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Privacy Policy");
});

test("the pricing page states the limits of each plan", async ({ world }) => {
  const page = await world.browserOf();
  await page.goto("/pricing/");
  const row = (name: string) => page.getByRole("row").filter({ has: page.getByRole("rowheader", { name, exact: true }) }).getByRole("cell");
  // The same numbers the limit tests hold the product to.
  await expect(row("Addresses")).toHaveText(["3", "Unlimited", "Unlimited"]);
  await expect(row("Active passes")).toHaveText(["10", "Unlimited", "Unlimited"]);
  await expect(row("Resolutions a month")).toHaveText(["50", "1,000", "10,000"]);
  await expect(row("At the limit")).toHaveText(["Requests are refused", "Billed as overage", "Billed as overage"]);
});

test("a signed-in visitor is recognised on the public pages", async ({ world }) => {
  const mara = await newPerson();
  const page = await world.browserOf(mara);
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Dashboard" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Sign in" })).toHaveCount(0);
  await nav.getByRole("link", { name: "Create a pass" }).click();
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
