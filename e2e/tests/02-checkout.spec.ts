// A shopper gives a shop a pass at checkout instead of typing an address.
// The shop is a stand-in (harness/shop.ts); the consent screen, the API and the
// SDK the shop's server uses are the real ones.
import { AddrPassClient } from "@addrpass/sdk";
import { API_URL, PASSWORD, WEB_URL, activity, alertOn, api, codeFor, expect, must, newBusiness, newEmail, newPerson, openSection, refusal, signIn, storeAddress, test } from "./support";

test("a shopper approves a shop's request and the shop confirms the order with a token", { tag: "@phone" }, async ({ world }) => {
  const { site } = await world.shop("Tulip Outdoor");
  const mara = await newPerson("Mara Jansen");
  await storeAddress(mara);
  const page = await world.browserOf(); // the shopper arrives at the shop signed out of AddrPass

  await test.step("the shop sends the shopper to AddrPass, who signs in first", async () => {
    await page.goto(`${site.url}/checkout`);
    await page.getByRole("link", { name: "Deliver with AddrPass" }).click();
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await signIn(page, mara.email);
  });

  await test.step("the consent screen says who asks, for what, and what stays hidden", async () => {
    await expect(page.getByRole("heading", { name: "Tulip Outdoor requests a delivery address" })).toBeVisible();
    await expect(page.getByText(`Signed in as ${mara.email}`)).toBeVisible();
    await expect(page.getByRole("radio", { name: /Home/ })).toBeChecked();
    const terms = page.locator("dl");
    await expect(terms).toContainText("Street, city, postcode, country");
    await expect(terms).toContainText("Phone");
    await expect(terms).toContainText("A token. Not the address.");
    await page.getByRole("button", { name: "Share address" }).click();
  });

  await test.step("the shopper is back at the shop and the order is confirmed", async () => {
    await expect(page.getByRole("heading", { name: "Order confirmed" })).toBeVisible();
    expect(new URL(page.url()).origin).toBe(site.url);
    const readable = page.locator("dl");
    await expect(readable).toContainText("Mara Jansen");
    await expect(readable).toContainText("Keizersgracht 12");
    await expect(readable).toContainText("1015 CS");
    await expect(page.locator("body")).not.toContainText("1234 5678");
  });

  await test.step("the shop holds a token and the approved scope, and never saw the phone number", async () => {
    const order = site.lastOrder;
    expect(order.status).toBe("confirmed");
    expect(order.scope).toBe("delivery");
    expect(order.shipTo).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    expect(order.seen).toMatchObject({ recipient: "Mara Jansen", line1: "Keizersgracht 12", line2: "3rd floor", post_code: "1015 CS", city: "Amsterdam", country: "NL" });
    expect(order.seen?.phone ?? "").toBe("");
  });

  await test.step("the shopper finds the pass and the shop's read in the dashboard", async () => {
    await page.goto(`${WEB_URL}/dashboard/passes/`);
    const row = page.getByRole("row").filter({ hasText: "Home" });
    await expect(row).toContainText("Delivery");
    await expect(row).toContainText("Active");
    await openSection(page, "Activity");
    await expect(activity(page, "Tulip Outdoor", "Read")).toContainText("Allowed");
  });
});

test("a first-time customer creates an account at the shop's request and comes back to it", async ({ world }) => {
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

  // The shop's request, with the order it belongs to, is still there.
  await expect(page).toHaveURL(/\/authorize\/\?client_id=/);
  await expect(page.getByRole("heading", { name: "Tulip Outdoor requests a delivery address" })).toBeVisible();
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
  expect(new URL(page.url()).searchParams.get("state")).toBeTruthy();
});

test("the shopper declines: the shop is told and no pass exists", async ({ world }) => {
  const { site } = await world.shop();
  const mara = await newPerson();
  await storeAddress(mara);
  const page = await world.browserOf(mara);

  await page.goto(`${site.url}/checkout`);
  await page.getByRole("link", { name: "Deliver with AddrPass" }).click();
  await page.getByRole("button", { name: "Decline" }).click();

  await expect(page.getByRole("heading", { name: "Address not shared" })).toBeVisible();
  expect(site.lastOrder.status).toBe("declined");
  expect(await must(200, "GET", "/api/v1/shares", { token: mara.token })).toEqual([]);
});

test("the shopper shares less than the shop asked for", async ({ world }) => {
  const { site } = await world.shop();
  const mara = await newPerson();
  await storeAddress(mara);
  const page = await world.browserOf(mara);

  await page.goto(`${site.url}/checkout`);
  await page.getByRole("link", { name: "Deliver with AddrPass" }).click();
  const share = page.getByRole("combobox", { name: "Share" });
  // The shopper may narrow the request, never widen it.
  await expect(share.locator("option")).toHaveText(["Country", "Delivery zone", "Delivery address (requested)"]);
  await share.selectOption("zone");
  await expect(page.locator("dl")).toContainText("City, postcode, country");
  await expect(page.locator("dl")).toContainText("Street, phone");
  await page.getByRole("button", { name: "Share address" }).click();

  await expect(page.getByRole("heading", { name: "Order confirmed" })).toBeVisible();
  const order = site.lastOrder;
  expect(order.scope).toBe("zone");
  expect(order.seen).toMatchObject({ post_code: "1015 CS", city: "Amsterdam", country: "NL" });
  expect(order.seen?.line1 ?? "").toBe("");
  expect(order.seen?.recipient ?? "").toBe("");
  await expect(page.locator("body")).not.toContainText("Keizersgracht");
});

test("a shopper with two addresses chooses which one the shop gets", async ({ world }) => {
  const { site } = await world.shop();
  const mara = await newPerson();
  await storeAddress(mara);
  await storeAddress(mara, { label: "Office", recipient: "Mara Jansen", line1: "Stationsplein 9", post_code: "3013 AJ", city: "Rotterdam", country: "NL" });
  const page = await world.browserOf(mara);

  await page.goto(`${site.url}/checkout`);
  await page.getByRole("link", { name: "Deliver with AddrPass" }).click();
  await page.getByRole("radio", { name: /Office/ }).check();
  await page.getByRole("button", { name: "Share address" }).click();

  await expect(page.getByRole("heading", { name: "Order confirmed" })).toBeVisible();
  expect(site.lastOrder.seen).toMatchObject({ line1: "Stationsplein 9", city: "Rotterdam" });
});

test("consent in a pop-up window hands the code to the shop's page", async ({ world }) => {
  const { site } = await world.shop();
  const mara = await newPerson();
  await storeAddress(mara);
  const page = await world.browserOf(mara);

  await page.goto(`${site.url}/checkout`);
  const opened = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Deliver with AddrPass in a pop-up" }).click();
  const popup = await opened;
  await expect(popup.getByRole("heading", { name: "Tulip Outdoor requests a delivery address" })).toBeVisible();
  await popup.getByRole("button", { name: "Share address" }).click();

  await expect(page.getByRole("heading", { name: "Order confirmed" })).toBeVisible();
  await expect.poll(() => popup.isClosed()).toBe(true);
  expect(site.lastOrder.status).toBe("confirmed");
});

test("a shopper who has stored no address yet adds one and returns to the request", async ({ world }) => {
  const { site } = await world.shop();
  const mara = await newPerson();
  const page = await world.browserOf(mara);

  await page.goto(`${site.url}/checkout`);
  await page.getByRole("link", { name: "Deliver with AddrPass" }).click();
  await expect(page.getByText("No address is stored yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Share address" })).toBeDisabled();
  const request = page.url();

  await storeAddress(mara); // in the dashboard, in another tab
  await page.goto(request);
  await page.getByRole("button", { name: "Share address" }).click();
  await expect(page.getByRole("heading", { name: "Order confirmed" })).toBeVisible();
});

test("a consent code is redeemed once, by the shop it was issued to", async ({ world }) => {
  const { site, app } = await world.shop("Tulip Outdoor");
  const nosy = await world.shop("Nosy Logistics");
  const mara = await newPerson();
  const home = await storeAddress(mara);
  const consent = await must(200, "POST", "/api/v1/oauth/consent", {
    token: mara.token,
    body: { client_id: app.clientId, redirect_uri: site.redirectUri, scope: "delivery", state: "order-1", address_id: home.id },
  });
  const as = (credentials: { clientId: string; clientSecret: string }) => new AddrPassClient({ baseURL: API_URL, ...credentials });

  await test.step("another shop cannot redeem it", async () => {
    await expect(as(nosy.app).exchangeCode(consent.code, site.redirectUri)).rejects.toMatchObject({ status: 400 });
  });
  await test.step("a wrong secret is refused", async () => {
    await expect(as({ clientId: app.clientId, clientSecret: "aps_not_the_secret" }).exchangeCode(consent.code, site.redirectUri)).rejects.toMatchObject({ status: 401 });
  });
  await test.step("a different return address is refused", async () => {
    await expect(as(app).exchangeCode(consent.code, "https://elsewhere.example/callback")).rejects.toMatchObject({ status: 400 });
  });
  await test.step("the shop redeems it", async () => {
    const pass = await as(app).exchangeCode(consent.code, site.redirectUri);
    expect(pass.scope).toBe("delivery");
    expect(pass.share_token).toBeTruthy();
  });
  await test.step("the same code does not work a second time", async () => {
    await expect(as(app).exchangeCode(consent.code, site.redirectUri)).rejects.toMatchObject(refusal(400, "authorization code already used"));
  });
});

test("a request with an unknown application or return address never reaches the shopper", async ({ world }) => {
  const { site, app } = await world.shop();
  const mara = await newPerson();
  await storeAddress(mara);
  const page = await world.browserOf(mara);
  const request = (clientId: string, redirectUri: string) => `/authorize/?${new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, scope: "delivery", state: "x" })}`;

  await page.goto(request(app.clientId, "https://collector.example/callback"));
  await expect(page.getByRole("heading", { name: "Request not valid" })).toBeVisible();
  await expect(alertOn(page)).toContainText("redirect address was not recognised");
  await expect(page.getByRole("button", { name: "Share address" })).toHaveCount(0);

  await page.goto(request("ap_no_such_app", site.redirectUri));
  await expect(page.getByRole("heading", { name: "Request not valid" })).toBeVisible();
});

test("the token a shop stores opens nothing for anyone else", async ({ world }) => {
  const { site, business: tulip } = await world.shop("Tulip Outdoor");
  const mara = await newPerson();
  await storeAddress(mara);
  const page = await world.browserOf(mara);
  await page.goto(`${site.url}/checkout`);
  await page.getByRole("link", { name: "Deliver with AddrPass" }).click();
  await page.getByRole("button", { name: "Share address" }).click();
  await expect(page.getByRole("heading", { name: "Order confirmed" })).toBeVisible();
  const token = site.lastOrder.shipTo!;

  await test.step("someone who finds the token in a leaked order table", async () => {
    const thief = await world.browserOf();
    await thief.goto(`${WEB_URL}/resolve/?t=${token}`);
    await expect(thief.getByRole("heading", { name: "This pass cannot be read" })).toBeVisible();
    await expect(alertOn(thief)).toHaveText("This pass can be read only by the business it was issued to.");
    expect((await api("GET", `/api/v1/resolve/${token}`)).status).toBe(401);
  });

  await test.step("another business with valid credentials of its own", async () => {
    const nosy = await newBusiness("Nosy Logistics");
    await expect(nosy.server.resolve(token)).rejects.toMatchObject(refusal(403, "business is not delegated for this share"));
  });

  await test.step("the shop itself reads it again days later with its API key", async () => {
    const read = await tulip.server.resolve(token);
    expect(read.scope).toBe("delivery");
    expect(read.address.line1).toBe("Keizersgracht 12");
    expect(read.address.phone ?? "").toBe("");
  });
});
