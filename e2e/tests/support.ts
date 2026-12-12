// Shared by every journey: the people and businesses of the tests, and the
// short cuts that put them in place.
//
// A journey goes through the real pages for the steps it is about. The steps
// around it (an account that already exists, a business that already has its
// keys) are made directly over the API, to keep each journey about one thing.
import { test as base, expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { AddrPassClient, type Address, type Share, type ShareScope } from "@addrpass/sdk";
import jsQR from "jsqr";
import { PNG } from "pngjs";
import { API_URL, WEB_URL } from "../harness/env";
import { Inbox } from "../harness/inbox";
import { Shop, type Credentials } from "../harness/shop";

export { expect, API_URL, WEB_URL, Inbox, Shop };
export type { Page };

export const PASSWORD = "correct horse 42";

// ─── The API, called directly ───────────────────────────────────────────────

export type Reply<T = any> = { status: number; body: T };
type CallOptions = { token?: string; body?: unknown; headers?: Record<string, string> };

/** One call to the API. Never throws on an error status: the reply is the result. */
export async function api<T = any>(method: string, path: string, opts: CallOptions = {}): Promise<Reply<T>> {
  const res = await fetch(API_URL + path, {
    method,
    headers: {
      ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      ...opts.headers,
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let body: any = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON: the text is the body */
  }
  return { status: res.status, body };
}

/** The same call, for a set-up step that has to succeed. */
export async function must<T = any>(status: number, method: string, path: string, opts: CallOptions = {}): Promise<T> {
  const reply = await api<T>(method, path, opts);
  if (reply.status !== status) throw new Error(`${method} ${path}: expected ${status}, got ${reply.status} ${JSON.stringify(reply.body)}`);
  return reply.body;
}

// ─── Email ──────────────────────────────────────────────────────────────────

export type Mail = { to: string; subject: string; text: string; sent_at: string };

/** Every message the API would have sent to this address, oldest first. Nothing is really sent. */
export async function mailTo(email: string): Promise<Mail[]> {
  return must<Mail[]>(200, "GET", `/__e2e/mail?to=${encodeURIComponent(email)}`);
}

/** The 6-digit code of the latest message of this kind to the address. */
export async function codeFor(email: string, kind: "verification" | "password reset" = "verification"): Promise<string> {
  const deadline = Date.now() + 5000;
  for (;;) {
    const mails = (await mailTo(email)).filter((m) => m.subject.includes(`${kind} code`));
    const code = mails.at(-1)?.subject.match(/^(\d{6}) /)?.[1];
    if (code) return code;
    if (Date.now() > deadline) throw new Error(`no ${kind} code was sent to ${email}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

// ─── People ─────────────────────────────────────────────────────────────────

export type Person = { name: string; email: string; password: string; token: string; id: string };

let serial = 0;
/** An address at example.com that no other test uses. */
export function newEmail(name: string) {
  const slug = name.toLowerCase().replace(/[^a-z]+/g, ".").replace(/^\.|\.$/g, "");
  return `${slug}.${Date.now().toString(36)}${(serial++).toString(36)}@example.com`;
}

/** A person with a confirmed account. */
export async function newPerson(name = "Mara Jansen"): Promise<Person> {
  const email = newEmail(name);
  const reg = await must(201, "POST", "/api/v1/auth/register", { body: { email, password: PASSWORD, name } });
  await must(200, "POST", "/api/v1/auth/verify-email", { token: reg.token, body: { code: await codeFor(email) } });
  return { name, email, password: PASSWORD, token: reg.token, id: reg.user.id };
}

export type Plan = "free" | "pro" | "business" | "enterprise";

/** Puts an account on a plan. Outside a test only a payment does this. */
export async function onPlan(person: Person, plan: Plan) {
  await must(200, "POST", "/__e2e/plan", { body: { email: person.email, plan } });
}

export const HOME = {
  label: "Home",
  recipient: "Mara Jansen",
  line1: "Keizersgracht 12",
  line2: "3rd floor",
  post_code: "1015 CS",
  city: "Amsterdam",
  state: "",
  country: "NL",
  phone: "+31 6 1234 5678",
};

export async function storeAddress(person: Person, address: Partial<typeof HOME> = HOME): Promise<Address> {
  return must<Address>(201, "POST", "/api/v1/addresses", { token: person.token, body: address });
}

export type PassOptions = { scope?: ShareScope; access_type?: "public" | "authenticated"; pin?: string; expires_at?: string; max_accesses?: number };

/** A pass issued by its owner, as the dashboard does it. */
export async function issuePass(person: Person, addressId: string, options: PassOptions = {}): Promise<Share> {
  const made = await must<{ share: Share }>(201, "POST", "/api/v1/shares", { token: person.token, body: { address_id: addressId, access_type: "public", scope: "delivery", ...options } });
  return made.share;
}

/** The link the dashboard shows for a pass. */
export const passLink = (token: string) => `${WEB_URL}/resolve/?t=${token}`;

// ─── Businesses ─────────────────────────────────────────────────────────────

export type Business = {
  id: string;
  name: string;
  owner: Person;
  key: Credentials;
  /** The business's own server, using the published SDK with its API key. */
  server: AddrPassClient;
};

/**
 * A registered business with one API key. Its owner is on the Business plan,
 * the plan the pricing page sells checkout consent, carriers, labels and scans with.
 */
export async function newBusiness(name: string, scopes?: ShareScope[]): Promise<Business> {
  const owner = await newPerson(`${name} Owner`);
  await onPlan(owner, "business");
  const business = await must(201, "POST", "/api/v1/businesses", { token: owner.token, body: { name } });
  const made = await must(201, "POST", `/api/v1/businesses/${business.id}/api-keys`, { token: owner.token, body: { name: "server", ...(scopes ? { scopes } : {}) } });
  const key = { clientId: made.api_key.client_id, clientSecret: made.client_secret };
  return { id: business.id, name, owner, key, server: new AddrPassClient({ baseURL: API_URL, ...key }) };
}

/** Registers a sign-in app for the business and returns its credentials. */
export async function signInApp(business: Business, redirectUri: string, name = business.name): Promise<Credentials> {
  const made = await must(201, "POST", `/api/v1/businesses/${business.id}/oauth-apps`, { token: business.owner.token, body: { name, redirect_uris: [redirectUri] } });
  return { clientId: made.app.client_id, clientSecret: made.client_secret };
}

/**
 * A checkout without the browser: the shopper approves the request on the
 * consent screen, and the shop's server redeems the code and reads the pass,
 * the two calls of the SDK's guide. Returns what the shop then holds.
 */
export async function checkout(shopper: Person, addressId: string, app: Credentials, redirectUri: string, scope: ShareScope = "delivery") {
  const consent = await must(200, "POST", "/api/v1/oauth/consent", {
    token: shopper.token,
    body: { client_id: app.clientId, redirect_uri: redirectUri, scope, state: "order-1", address_id: addressId },
  });
  const client = new AddrPassClient({ baseURL: API_URL, ...app });
  const pass = await client.exchangeCode(consent.code, redirectUri);
  const read = await client.resolve(pass.share_token);
  return { passToken: pass.share_token, scope: pass.scope as ShareScope, seen: read.address };
}

/** A placed order: a shopper with a stored address has approved the shop's request at checkout. */
export async function anOrder(world: World, scope: ShareScope = "delivery") {
  const mara = await newPerson("Mara Jansen");
  const home = await storeAddress(mara);
  const { site, business: tulip, app } = await world.shop("Tulip Outdoor");
  const { passToken } = await checkout(mara, home.id, app, site.redirectUri, scope);
  return { mara, home, tulip, app, site, passToken };
}

/** What an SDK call is refused with. */
export const refusal = (status: number, message?: string | RegExp) => ({ status, ...(message ? { message: typeof message === "string" ? message : expect.stringMatching(message) } : {}) });

// ─── Rate limits ────────────────────────────────────────────────────────────

/**
 * Runs a step with the API's rate limits switched on, every counter starting
 * from zero. They are off for the rest of the suite: all tests come from one
 * address, which no real visitor shares with 200 others.
 */
export async function withRateLimits<T>(step: () => Promise<T>): Promise<T> {
  await must(200, "POST", "/__e2e/limits", { body: { enabled: true } });
  try {
    return await step();
  } finally {
    await must(200, "POST", "/__e2e/limits", { body: { enabled: false } });
  }
}

// ─── Images ─────────────────────────────────────────────────────────────────

/** The text a phone camera would read from the QR code in a PNG image. */
export function readQR(png: Buffer): string {
  const image = PNG.sync.read(png);
  const found = jsQR(new Uint8ClampedArray(image.data.buffer, image.data.byteOffset, image.data.length), image.width, image.height);
  if (!found) throw new Error("no QR code was found in the image");
  return found.data;
}

export async function download(url: string): Promise<Buffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

// ─── Time ───────────────────────────────────────────────────────────────────

export const fromNow = (minutes: number) => new Date(Date.now() + minutes * 60_000);
export const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ─── The world of one test ──────────────────────────────────────────────────

export type World = {
  /** A browser of their own for one party. Signed in to AddrPass when a person is given. */
  browserOf(person?: Person): Promise<Page>;
  /** A shop's website and server, with its business, sign-in app and API key registered. */
  shop(name?: string): Promise<{ site: Shop; business: Business; app: Credentials }>;
  /** A webhook endpoint that records what it receives. */
  inbox(): Promise<Inbox>;
};

/**
 * The last step of a known-gap test: a check of something the product says
 * in its own words and does not do yet. The test names the sentence with
 * `promise(says, where)`.
 *
 * Everything before `notYet` is set-up and has to succeed like in any other
 * test. The check given to `notYet` must fail, and in the way `today`
 * describes. So a known-gap test
 *
 *   - passes while the gap is open,
 *   - fails once the product keeps its word: the check then moves to the journeys,
 *   - fails when the product starts to fail in another way than recorded.
 */
export type NotYet = (today: RegExp, promised: () => Promise<unknown>) => Promise<void>;

export const test = base.extend<{ world: World; notYet: NotYet }>({
  world: async ({ browser }, use) => {
    const contexts: BrowserContext[] = [];
    const closers: (() => Promise<unknown>)[] = [];
    const stopped: string[] = [];
    await use({
      async browserOf(person) {
        const context = await newContext(browser, person);
        contexts.push(context);
        await keepOnThisMachine(context, stopped);
        return context.newPage();
      },
      async shop(name = "Tulip Outdoor") {
        const site = await Shop.open(name);
        closers.push(() => site.close());
        const business = await newBusiness(name);
        const app = await signInApp(business, site.redirectUri);
        site.connect(app, business.key);
        return { site, business, app };
      },
      async inbox() {
        const inbox = await Inbox.open();
        closers.push(() => inbox.close());
        return inbox;
      },
    });
    for (const context of contexts) await context.close();
    for (const close of closers) await close();
    expect(stopped, "a page of this test tried to reach another machine; the request was stopped").toEqual([]);
  },

  notYet: [
    async ({}, use, testInfo) => {
      const sentence = testInfo.annotations.find((a) => a.type === "promise")?.description;
      let checked = false;
      await use(async (today, promised) => {
        if (!sentence) throw new Error("notYet belongs to a test that names its promise: test(title, promise(says, where), ...)");
        checked = true;
        let failure: unknown;
        let kept = false;
        try {
          await promised();
          kept = true;
        } catch (err) {
          failure = err;
        }
        if (kept) throw new Error(`This gap is closed: the product now does what it says. ${sentence}. Move the check into the journey files and delete it here.`);
        const said = failureText(failure);
        if (!today.test(said)) throw new Error(`${sentence} still does not hold, but it now fails in another way.\nRecorded: ${today}\nNow: ${said}`);
        const firstLine = said.split("\n").find((line) => line.trim())?.trim() ?? "";
        testInfo.annotations.push({ type: "today", description: firstLine.slice(0, 240) });
      });
      if (sentence && !checked && testInfo.errors.length === 0) throw new Error("a test that names a promise has to end with its notYet check");
    },
    { auto: true },
  ],
});

function newContext(browser: Browser, person?: Person) {
  if (!person) return browser.newContext();
  // The session of the web app is a token in the browser's local storage.
  return browser.newContext({
    storageState: { cookies: [], origins: [{ origin: WEB_URL, localStorage: [{ name: "addrpass_token", value: person.token }] }] },
  });
}

const THIS_MACHINE = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Pages of a test reach this machine only. A request to anywhere else, the
 * real addrpass.com included, is stopped before it leaves and fails the test.
 */
async function keepOnThisMachine(context: BrowserContext, stopped: string[]) {
  await context.route(
    (url) => /^https?:$/.test(url.protocol) && !THIS_MACHINE.has(url.hostname),
    (route) => {
      stopped.push(route.request().url());
      return route.abort("blockedbyclient");
    },
  );
}

// ─── Steps on the pages ─────────────────────────────────────────────────────

/** Opens a section of the dashboard through its menu, as a person does. On a phone the menu is opened first. */
export async function openSection(page: Page, name: string) {
  const menu = page.getByRole("button", { name: "Menu", exact: true });
  if (await menu.isVisible()) await menu.click();
  const link = page.getByRole("navigation", { name: "Dashboard" }).getByRole("link", { name, exact: true });
  await link.click();
  // The menu marks the section that is open. Until then the page shown is still the one that was left.
  await expect(page.locator('nav[aria-label="Dashboard"] a[aria-current="page"]').filter({ hasText: name }).first()).toBeAttached();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

/** Fills and submits the sign-in form. */
export async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Stores an address through the dashboard's form. */
export async function addAddressOnPage(page: Page, address: Partial<typeof HOME> = HOME) {
  const dialog = page.getByRole("dialog", { name: "New address" });
  await dialog.getByLabel("Label").fill(address.label ?? "");
  await dialog.getByLabel("Address line 1").fill(address.line1 ?? "");
  if (address.line2) await dialog.getByLabel("Address line 2 (optional)").fill(address.line2);
  await dialog.getByLabel("Postcode").fill(address.post_code ?? "");
  await dialog.getByLabel("City").fill(address.city ?? "");
  await dialog.getByLabel("Country code").fill(address.country ?? "");
  if (address.phone) await dialog.getByLabel("Phone (optional)").fill(address.phone);
  await dialog.getByRole("button", { name: "Save address" }).click();
  await expect(dialog).toBeHidden();
}

/** Issues a pass through the dashboard's form and returns its link. The pass page must be open. */
export async function createPassOnPage(page: Page, options: { scope?: ShareScope; expires?: "1" | "7" | "14" | "30" | ""; limit?: number; pin?: string } = {}) {
  await page.getByRole("button", { name: "New pass" }).click();
  const dialog = page.getByRole("dialog", { name: "New pass" });
  if (options.scope) await dialog.getByLabel("Scope").selectOption(options.scope);
  if (options.expires !== undefined) await dialog.getByLabel("Expires").selectOption(options.expires);
  if (options.limit) await dialog.getByLabel("Access limit (optional)").fill(String(options.limit));
  if (options.pin) await dialog.getByLabel("PIN (optional)").fill(options.pin);
  await dialog.getByRole("button", { name: "Create pass" }).click();
  await expect(dialog).toBeHidden();
  return passDetail(page).getByLabel("Pass link").inputValue();
}

/** Rows of the Activity page for one party and one kind of event. */
export function activity(page: Page, who: string, what: "Read" | "Scan at the door" | "Marked delivered") {
  return page
    .getByRole("row")
    .filter({ has: page.getByRole("rowheader").filter({ hasText: who }) })
    .filter({ has: page.getByRole("cell", { name: what === "Read" ? /^Read$/ : new RegExp(`^${what}`) }) });
}

/** The error message a page shows. (The framework keeps an empty announcer with the same role outside the page's content.) */
export const alertOn = (page: Page) => page.getByRole("main").getByRole("alert");

/** The panel that shows the selected pass. */
export const passDetail = (page: Page) => page.getByRole("complementary", { name: "Pass detail" });

/** The part of the pass detail that says which businesses hold access. */
export const holdersBlock = (page: Page) =>
  passDetail(page)
    .locator("div")
    .filter({ has: page.getByRole("heading", { name: "Businesses holding access" }) })
    .last();

/** The businesses listed as holding access to the selected pass. */
export const holders = (page: Page) => holdersBlock(page).getByRole("listitem");

/** The address block of the page a pass link opens. */
export const sharedAddress = (page: Page) => page.locator("address");

// ─── Known gaps ─────────────────────────────────────────────────────────────

/** Names the sentence a known-gap test rests on: what the product says, and where it says it. */
export const promise = (says: string, where: string) => ({ annotation: { type: "promise", description: `"${says}" (${where})` } });

/** What a failed check said, without colour codes and with the status of an API refusal in front. */
function failureText(failure: unknown): string {
  const status = (failure as { status?: number } | null)?.status;
  const message = failure instanceof Error ? failure.message : String(failure);
  return `${status ? `${status} ` : ""}${message}`.replace(/\u001b\[[0-9;]*m/g, "");
}
