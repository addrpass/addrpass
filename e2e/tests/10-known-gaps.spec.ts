// Places where AddrPass says one thing and does another, today.
//
// Each test names the sentence it rests on with promise(says, where): a line
// of the website, the dashboard, the pricing page or the SDK's own guide. The
// set-up of a test has to succeed like in any other test. Only the last
// step, the promised behaviour, is expected to fail, and in the way written
// next to it.
//
// A test here passes while its gap is open. It fails the day the product
// keeps its word, so that it is moved to the journey it belongs to, and it
// fails when the product starts to fail differently. See notYet in support.ts.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { AddrPassClient } from "@addrpass/sdk";
import {
  API_URL,
  PASSWORD,
  WEB_URL,
  anOrder,
  api,
  codeFor,
  download,
  expect,
  fromNow,
  holders,
  holdersBlock,
  issuePass,
  must,
  newBusiness,
  newEmail,
  newPerson,
  onPlan,
  pause,
  promise,
  readQR,
  signInApp,
  storeAddress,
  test,
  withRateLimits,
} from "./support";

const here = fileURLToPath(new URL("..", import.meta.url));

test.describe("known gap", { tag: "@gap" }, () => {
  // ─── Checkout ─────────────────────────────────────────────────────────────

  test("a first-time customer creates an account at the shop's request and comes back to it", promise("Two API calls. Any size of shop.", "landing page, For retailers"), async ({ world, notYet }) => {
    const { site } = await world.shop("Tulip Outdoor");
    const page = await world.browserOf();
    const email = newEmail("New Customer");

    await page.goto(`${site.url}/checkout`);
    await page.getByRole("link", { name: "Deliver with AddrPass" }).click();
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await page.getByRole("link", { name: "Create one" }).click();
    await page.getByLabel("Name").fill("New Customer");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("heading", { name: "Confirm your email" })).toBeVisible();
    await page.getByLabel("Code").fill(await codeFor(email));
    await page.getByRole("button", { name: "Confirm email" }).click();

    // Today the new customer lands on the dashboard. The shop's request is gone, and so is the order.
    await notYet(/Received string:\s+"http:\/\/localhost:\d+\/dashboard\/"/, () => expect(page).toHaveURL(/\/authorize\/\?client_id=/, { timeout: 3000 }));
  });

  test("the shopper sees which shop holds the pass they gave at checkout", promise("Businesses holding access", "dashboard, pass detail"), async ({ world, notYet }) => {
    const { mara } = await anOrder(world);
    const page = await world.browserOf(mara);
    await page.goto("/dashboard/passes/");
    await page.getByRole("button", { name: "Home" }).click();
    await expect(holdersBlock(page)).toBeVisible();
    await expect(holdersBlock(page)).not.toContainText("Loading");

    // Today the panel says nobody holds it and that anyone with the link can read it. Neither is true for this pass.
    await notYet(/None\. Anyone with the link can read this pass within its scope\./, async () => {
      await expect(holdersBlock(page)).not.toContainText("Anyone with the link can read this pass", { timeout: 2000 });
      await expect(holders(page).filter({ hasText: "Tulip Outdoor" })).toHaveCount(1, { timeout: 2000 });
    });
  });

  test(
    "the shop's console lists the access its customer gave at checkout",
    promise("A grant appears when a customer consents on your checkout, or a partner passes a delivery on to you.", "dashboard, Business"),
    async ({ world, notYet }) => {
      const { tulip } = await anOrder(world);
      const page = await world.browserOf(tulip.owner);
      await page.goto("/dashboard/business/");
      const granted = page.getByRole("region", { name: "Access granted to Tulip Outdoor" });
      await expect(granted).toBeVisible();

      await notYet(/Nobody has granted this business access yet/, async () => {
        await expect(granted).not.toContainText("Nobody has granted this business access yet", { timeout: 2000 });
        await expect(granted.getByRole("row").filter({ hasText: "Delivery" })).toHaveCount(1, { timeout: 2000 });
      });
    },
  );

  test(
    "the SDK's React button completes a checkout on the shop's page",
    promise("SDK for TypeScript and React.", "landing page, Specification; packages/sdk-js/README.md, Frontend Usage (React)"),
    async ({ world, notYet }) => {
      const { site } = await world.shop("Tulip Outdoor");
      const mara = await newPerson();
      await storeAddress(mara);
      const page = await world.browserOf(mara);

      await page.goto(`${site.url}/checkout-react`);
      const opened = page.waitForEvent("popup");
      await page.getByRole("button", { name: "Share via AddrPass" }).click();
      const popup = await opened;
      await expect(popup.getByRole("heading", { name: "Tulip Outdoor requests a delivery address" })).toBeVisible();
      await popup.getByRole("button", { name: "Share address" }).click();

      // The button redeems the code from the browser. That needs the shop's secret in the page, and the
      // API does not answer the page of another website: the customer approved, and the shop gets nothing.
      await notYet(/Could not share: Failed to fetch/, () => expect(page.getByRole("status")).toHaveText(/^Address shared: \S+/, { timeout: 4000 }));
    },
  );

  test("the shop's order reference comes back from consent unchanged", promise('state: "order_12345"', "packages/sdk-js/README.md, OAuth2 Authorization Code Flow"), async ({ world, notYet }) => {
    const { site, app } = await world.shop();
    const mara = await newPerson();
    const home = await storeAddress(mara);
    const reference = "order 12/3+A&paid=1#x";
    const consent = await must(200, "POST", "/api/v1/oauth/consent", {
      token: mara.token,
      body: { client_id: app.clientId, redirect_uri: site.redirectUri, scope: "delivery", state: reference, address_id: home.id },
    });

    // The reference is pasted into the return address as it is: "+" turns into a space, "&paid=1" into a field of its own.
    await notYet(/Received: "order 12\/3 A"/, async () => expect(new URL(consent.redirect_url).searchParams.get("state")).toBe(reference));
  });

  test("a return address that already has a query keeps it", promise("Redirect addresses", "dashboard, Sign-in apps"), async ({ world, notYet }) => {
    const { site, business } = await world.shop();
    const returnTo = `${site.redirectUri}?shop=nl`;
    const app = await signInApp(business, returnTo, "Tulip Outdoor NL");
    const mara = await newPerson();
    const home = await storeAddress(mara);
    const consent = await must(200, "POST", "/api/v1/oauth/consent", {
      token: mara.token,
      body: { client_id: app.clientId, redirect_uri: returnTo, scope: "delivery", state: "order-1", address_id: home.id },
    });

    // Today the answer is glued on with a second "?", so the code ends up inside the shop's own field.
    await notYet(/Received: "nl\?code=/, async () => {
      const back = new URL(consent.redirect_url).searchParams;
      expect(back.get("shop")).toBe("nl");
      expect(back.get("code")).toBe(consent.code);
    });
  });

  // ─── Delivery ─────────────────────────────────────────────────────────────

  test(
    "a shop that was given only the delivery zone can still have the parcel delivered",
    promise("Retailer: Nothing, or the scope the owner approved. Courier: Full address, for one parcel.", "landing page, Who sees what"),
    async ({ world, notYet }) => {
      // The customer approved the zone: the shop never sees the street.
      const { tulip, passToken } = await anOrder(world, "zone");
      const swift = await newBusiness("Swift Parcel");

      // What the shop reads is also the most it can hand on, so no courier can ever be shown the door.
      await notYet(/400 cannot delegate higher scope than the share/, async () => {
        await tulip.server.createDelegation({ share_token: passToken, to_business_id: swift.id, scope: "zone", scan_scope: "delivery" });
        const { label } = await swift.server.createLabel({ share_token: passToken, window_start: fromNow(-1), window_end: fromNow(120) });
        expect((await swift.server.scanLabel(label.reference_code, "0417")).address.line1).toBe("Keizersgracht 12");
      });
    },
  );

  test(
    "a shop's webhook is told when its order is delivered",
    promise("Use a webhook to react in your own system: mark an order as delivered, or alert on a refused read.", "dashboard, Webhooks"),
    async ({ world, notYet }) => {
      const { tulip, passToken } = await anOrder(world);
      const swift = await newBusiness("Swift Parcel");
      const inbox = await world.inbox();
      await must(201, "POST", "/api/v1/webhooks", { token: tulip.owner.token, body: { url: inbox.url, events: ["access", "scan", "delivered"] } });
      await tulip.server.createDelegation({ share_token: passToken, to_business_id: swift.id, scope: "zone", scan_scope: "delivery" });
      const { label } = await swift.server.createLabel({ share_token: passToken, window_start: fromNow(-1), window_end: fromNow(120) });
      await swift.server.scanLabel(label.reference_code, "0417");
      await swift.server.markDelivered(label.reference_code, "0417");

      // Events go to the webhooks of the address owner only. The shop, whose order it is, hears nothing.
      await notYet(/expected 1 "delivered" webhook call\(s\), got 0 \(all calls: none\)/, () => inbox.received("delivered", 1, 1500));
    },
  );

  test("a business withdraws the access it passed on to a partner", promise("revokeDelegation(id)", "packages/sdk-js, AddrPassClient"), async ({ world, notYet }) => {
    const { tulip, passToken } = await anOrder(world);
    const swift = await newBusiness("Swift Parcel");
    const grant = await tulip.server.createDelegation({ share_token: passToken, to_business_id: swift.id, scope: "zone" });
    expect((await swift.server.resolve(passToken)).scope).toBe("zone");

    // The call exists in the SDK. The API accepts it from the address owner only.
    await notYet(/401 invalid token/, async () => {
      await tulip.server.revokeDelegation(grant.id);
      await expect(swift.server.resolve(passToken)).rejects.toMatchObject({ status: 403 });
    });
  });

  // ─── The owner's record ───────────────────────────────────────────────────

  test("a refused read is in the owner's log", promise("Every read, courier scan and refusal across your passes, newest first.", "dashboard, Activity"), async ({ world, notYet }) => {
    const mara = await newPerson();
    const home = await storeAddress(mara);
    const pass = await issuePass(mara, home.id, { pin: "4821" });
    const read = (pin: string) => api("GET", `/api/v1/resolve/${pass.token}`, { headers: { "X-AddrPass-Pin": pin } });
    expect((await read("0000")).status).toBe(403);
    expect((await read("4821")).status).toBe(200);

    const page = await world.browserOf(mara);
    await page.goto("/dashboard/activity/");
    await page.getByRole("checkbox", { name: "Refused attempts only" }).check();

    // Refused scans are logged. Refused reads are not: a wrong PIN, a stranger's server, a missing key leave no trace.
    await notYet(/No refused attempt\./, () => expect(page.getByRole("table")).not.toContainText("No refused attempt.", { timeout: 2000 }));
  });

  test("a refused read reaches the owner's webhook", promise("Read: A pass was read, or a read was refused", "dashboard, Webhooks, events"), async ({ world, notYet }) => {
    const mara = await newPerson();
    await onPlan(mara, "pro");
    const home = await storeAddress(mara);
    const pass = await issuePass(mara, home.id, { pin: "4821" });
    const inbox = await world.inbox();
    await must(201, "POST", "/api/v1/webhooks", { token: mara.token, body: { url: inbox.url, events: ["access"] } });
    expect((await api("GET", `/api/v1/resolve/${pass.token}`, { headers: { "X-AddrPass-Pin": "0000" } })).status).toBe(403);

    await notYet(/expected 1 "access" webhook call\(s\), got 0/, () => inbox.received("access", 1, 1500));
  });

  // ─── Plans ────────────────────────────────────────────────────────────────

  test(
    "a pass that has expired no longer takes one of the ten active places",
    promise("Active passes: 10", "pricing page; the dashboard calls the same passes Expired and hides them under Active passes only"),
    async ({ notYet }) => {
      const mara = await newPerson();
      const home = await storeAddress(mara);
      let last = await issuePass(mara, home.id, { expires_at: fromNow(1 / 60).toISOString() });
      for (let i = 1; i < 10; i++) last = await issuePass(mara, home.id, { expires_at: fromNow(1 / 60).toISOString() });
      await pause(1300);
      expect((await api("GET", `/api/v1/resolve/${last.token}`)).body).toEqual({ error: "share has expired" });

      // Ten parcels delivered, and a free account can never give a shop its address again.
      await notYet(/got 402 \{"error":"pass limit reached for your plan"\}/, () =>
        must(201, "POST", "/api/v1/shares", { token: mara.token, body: { address_id: home.id, access_type: "public", scope: "delivery" } }),
      );
    },
  );

  test(
    "a courier company's plan covers its own scans: the parcel is delivered although the customer's free reads are used up",
    promise("Business: 10,000 resolutions a month. Labels and delivery scans.", "pricing page"),
    async ({ world, notYet }) => {
      const { mara, home, tulip, passToken } = await anOrder(world);
      const swift = await newBusiness("Swift Parcel"); // on the Business plan
      await tulip.server.createDelegation({ share_token: passToken, to_business_id: swift.id, scope: "zone", scan_scope: "delivery" });
      const { label } = await swift.server.createLabel({ share_token: passToken, window_start: fromNow(-1), window_end: fromNow(120) });

      // Meanwhile the customer's month runs out. It takes nothing but a link of theirs that others open.
      const link = await issuePass(mara, home.id, { scope: "verify" });
      let opened = 0;
      while (opened < 60 && (await api("GET", `/api/v1/resolve/${link.token}`)).status === 200) opened++;
      expect(opened).toBe(49); // the shop's read at checkout was the first of the fifty

      // Every read and scan by a business is counted against the customer. The courier stands at the door and is told to upgrade.
      await notYet(/402 resolution limit reached/, async () => {
        expect((await swift.server.scanLabel(label.reference_code, "0417")).address.line1).toBe("Keizersgracht 12");
      });
    },
  );

  test(
    "what the pricing page sells with a paid plan is kept for that plan",
    promise("Webhooks and API keys: Not included (Free). Checkout consent, carriers, labels, scans: Not included (Free, Pro).", "pricing page"),
    async ({ notYet }) => {
      const owner = await newPerson("Free Rider"); // on the free plan
      const business = await must(201, "POST", "/api/v1/businesses", { token: owner.token, body: { name: "Free Rider Logistics" } });

      // Nothing checks the plan: a free account creates keys, checkout apps, webhooks and labels.
      await notYet(/Expected value: 201/, async () => {
        const made = await api("POST", `/api/v1/businesses/${business.id}/api-keys`, { token: owner.token, body: { name: "server" } });
        expect([402, 403]).toContain(made.status);
      });
    },
  );

  // ─── Scale ────────────────────────────────────────────────────────────────

  test("a shop confirms more than ten orders in a minute", promise("Two API calls. Any size of shop.", "landing page, For retailers"), async ({ world, notYet }) => {
    const { site, app } = await world.shop();
    const codes: string[] = [];
    for (const [name, orders] of [["Mara Jansen", 6], ["Noor El Amrani", 5]] as const) {
      const shopper = await newPerson(name);
      const home = await storeAddress(shopper);
      for (let i = 0; i < orders; i++) {
        const consent = await must(200, "POST", "/api/v1/oauth/consent", {
          token: shopper.token,
          body: { client_id: app.clientId, redirect_uri: site.redirectUri, scope: "delivery", state: `order-${codes.length + 1}`, address_id: home.id },
        });
        codes.push(consent.code);
      }
    }

    await withRateLimits(async () => {
      const confirmed: string[] = [];
      // Redeeming a code shares the limit of the sign-in form: ten a minute for each address, and a shop's server has one.
      await notYet(/429 rate limit exceeded/, async () => {
        for (const code of codes) confirmed.push((await new AddrPassClient({ baseURL: API_URL, ...app }).exchangeCode(code, site.redirectUri)).share_token);
      });
      expect(confirmed).toHaveLength(10);
    });
  });

  // ─── The SDK ──────────────────────────────────────────────────────────────

  test("the package loads with require()", promise('"require": "./dist/index.cjs"', "packages/sdk-js/package.json, exports"), async ({ notYet }) => {
    // The build writes dist/index.js. The file the package points to is never made.
    await notYet(/Cannot find module/, async () => {
      execFileSync(process.execPath, ["-e", 'require("@addrpass/sdk")'], { cwd: here, stdio: "pipe", encoding: "utf8" });
    });
  });

  test(
    "one SDK client reads two customers' orders, each at the scope that customer approved",
    promise("exchangeCode() kept the access token on the client", "packages/sdk-js/README.md, OAuth2 Authorization Code Flow"),
    async ({ world, notYet }) => {
      const { site, app } = await world.shop();
      const approve = async (name: string, scope: "delivery" | "verify") => {
        const shopper = await newPerson(name);
        const home = await storeAddress(shopper);
        return must(200, "POST", "/api/v1/oauth/consent", {
          token: shopper.token,
          body: { client_id: app.clientId, redirect_uri: site.redirectUri, scope, state: "order-1", address_id: home.id },
        });
      };
      // One client for the shop's server, made once, as the guide shows.
      const client = new AddrPassClient({ baseURL: API_URL, ...app });
      const first = await client.exchangeCode((await approve("Mara Jansen", "delivery")).code, site.redirectUri);
      expect((await client.resolve(first.share_token)).address.line1).toBe("Keizersgracht 12");
      const second = await client.exchangeCode((await approve("Noor El Amrani", "verify")).code, site.redirectUri);
      expect((await client.resolve(second.share_token)).scope).toBe("verify");

      // The client now holds the second customer's token, and reads the first order with the second customer's limits.
      await notYet(/Expected: "delivery"\s+Received: "verify"/, async () => expect((await client.resolve(first.share_token)).scope).toBe("delivery"));
    },
  );

  // ─── Running your own installation ────────────────────────────────────────

  test(
    "the consent address the SDK builds leads to the consent screen of this installation",
    promise("Self-hosting by Docker Compose.", "landing page, Specification"),
    async ({ world, notYet }) => {
      const { site, app } = await world.shop("Tulip Outdoor");
      const mara = await newPerson();
      await storeAddress(mara);
      const page = await world.browserOf(mara);
      const address = new AddrPassClient({ baseURL: API_URL, ...app }).getAuthorizationURL({ redirectUri: site.redirectUri, scope: "delivery", state: "order-1" });

      // The SDK guesses the website by removing "api." from the API's address. Anywhere else it points at the API.
      await notYet(/Expected: 200\s+Received: 404/, async () => {
        expect((await page.goto(address))?.status()).toBe(200);
        await expect(page.getByRole("heading", { name: "Tulip Outdoor requests a delivery address" })).toBeVisible({ timeout: 3000 });
      });
    },
  );

  test("the pass link and the QR code of an installation lead to that installation", promise("Self-hosting by Docker Compose.", "landing page, Specification"), async ({ notYet }) => {
    const mara = await newPerson();
    const home = await storeAddress(mara);
    const made = await must(201, "POST", "/api/v1/shares", { token: mara.token, body: { address_id: home.id, access_type: "public", scope: "zone" } });
    const scanned = readQR(await download(`${API_URL}/api/v1/qr/${made.share.token}`));

    // Both are written with addrpass.com, where a pass of this installation does not exist.
    await notYet(/Expected: "http:\/\/localhost:\d+"\s+Received: "https:\/\/addrpass\.com"/, async () => {
      expect(new URL(made.url).origin).toBe(WEB_URL);
      expect(new URL(scanned).origin).toBe(WEB_URL);
    });
  });

  test("the checkout widget an installation serves talks to that installation", promise("Self-hosting by Docker Compose.", "landing page, Specification"), async ({ notYet }) => {
    const widget = await download(`${API_URL}/widget.js`);
    const origins = [...new Set(widget.toString("utf8").match(/https?:\/\/[a-z0-9.:-]+/g))].sort();

    await notYet(/"https:\/\/addrpass\.com"/, async () => expect(origins).toEqual([API_URL, WEB_URL].sort()));
  });

  // ─── The website ──────────────────────────────────────────────────────────

  test(
    "a wrong address on the website shows a page that says so",
    promise("This page could not be found.", "the page the site builds for wrong addresses (404.html); apps/web/wrangler.toml never serves it"),
    async ({ world, notYet }) => {
      const page = await world.browserOf();
      const answer = await page.goto("/no-such-page/");
      expect(answer?.status()).toBe(404);

      // The visitor gets an empty white page.
      await notYet(/Received string:\s+""/, () => expect(page.locator("body")).toContainText("could not be found", { timeout: 2000 }));
    },
  );
});
