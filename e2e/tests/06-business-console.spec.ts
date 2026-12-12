// A business sets itself up in the dashboard, without help: it registers,
// creates the credentials for its server and its checkout button, and
// subscribes to events. Each step is then used for real.
import { AddrPassClient } from "@addrpass/sdk";
import { API_URL, Inbox, Shop, WEB_URL, api, expect, issuePass, must, newBusiness, newPerson, onPlan, openSection, refusal, storeAddress, test } from "./support";

test("a shop registers, creates its credentials in the dashboard, and a checkout works with them", async ({ world }) => {
  const owner = await newPerson("Tess de Boer");
  await onPlan(owner, "business"); // the plan checkout consent comes with
  const page = await world.browserOf(owner);
  const site = await Shop.open("Tulip Outdoor");
  const key = { clientId: "", clientSecret: "" };
  const app = { clientId: "", clientSecret: "" };

  try {
    await test.step("the owner registers the business", async () => {
      await page.goto("/dashboard/");
      await openSection(page, "Business");
      await expect(page.getByRole("heading", { name: "Register a business" })).toBeVisible();
      await page.getByLabel("Business name").fill("Tulip Outdoor");
      await page.getByRole("button", { name: "Register business" }).click();
      await expect(page.getByRole("heading", { name: "Tulip Outdoor", exact: true })).toBeVisible();
      expect(await page.getByLabel("Business ID").inputValue()).toMatch(/^[0-9a-f-]{36}$/);
      await expect(page.getByText("Nobody has granted this business access yet.")).toBeVisible();
    });

    await test.step("an API key is created, and its secret is shown once", async () => {
      await openSection(page, "API keys");
      await page.getByRole("button", { name: "Create a key" }).click();
      const dialog = page.getByRole("dialog", { name: "New API key" });
      await dialog.getByLabel("Name").fill("Production server");
      await dialog.getByRole("button", { name: "Create key" }).click();
      const created = page.getByRole("dialog", { name: "API key created" });
      await expect(created).toContainText("It is shown once and cannot be read again.");
      key.clientId = await created.getByLabel("Client ID").inputValue();
      key.clientSecret = await created.getByLabel("Client secret").inputValue();
      await created.getByRole("button", { name: "Done" }).click();
      const row = page.getByRole("row").filter({ hasText: "Production server" });
      await expect(row).toContainText(key.clientId);
      await expect(row).toContainText("Active");
      await page.reload();
      await expect(page.getByRole("row").filter({ hasText: "Production server" })).toBeVisible();
      await expect(page.locator("body")).not.toContainText(key.clientSecret);
    });

    await test.step("a sign-in app is created for the checkout button", async () => {
      await openSection(page, "Sign-in apps");
      await page.getByRole("button", { name: "Create an app" }).click();
      const dialog = page.getByRole("dialog", { name: "New sign-in app" });
      await expect(dialog.getByLabel("Name shown to customers")).toHaveValue("Tulip Outdoor");
      await dialog.getByLabel("Redirect addresses").fill(site.redirectUri);
      await dialog.getByRole("button", { name: "Create app" }).click();
      const created = page.getByRole("dialog", { name: "Sign-in app created" });
      app.clientId = await created.getByLabel("Client ID").inputValue();
      app.clientSecret = await created.getByLabel("Client secret").inputValue();
      await created.getByRole("button", { name: "Done" }).click();
      // The page tells the shop where to send a customer.
      await expect(page.getByRole("region", { name: "Send a customer to consent" }).locator("code")).toContainText(`${WEB_URL}/authorize/?client_id=${app.clientId}`);
    });

    await test.step("a customer checks out through the button the shop built with them", async () => {
      site.connect(app, key);
      const mara = await newPerson("Mara Jansen");
      await storeAddress(mara);
      const shopper = await world.browserOf(mara);
      await shopper.goto(`${site.url}/checkout`);
      await shopper.getByRole("link", { name: "Deliver with AddrPass" }).click();
      await expect(shopper.getByRole("heading", { name: "Tulip Outdoor requests a delivery address" })).toBeVisible();
      await shopper.getByRole("button", { name: "Share address" }).click();
      await expect(shopper.getByRole("heading", { name: "Order confirmed" })).toBeVisible();
      // Later, the shop's server reads the pass with the API key.
      expect((await site.backOffice.resolve(site.lastOrder.shipTo!)).address.line1).toBe("Keizersgracht 12");
    });

    await test.step("revoking the app stops the button; passes already granted stay valid", async () => {
      await page.getByRole("button", { name: "Revoke Tulip Outdoor" }).click();
      await page.getByRole("dialog", { name: "Revoke this app?" }).getByRole("button", { name: "Revoke app" }).click();
      await expect(page.getByRole("row").filter({ hasText: app.clientId })).toContainText("Revoked");

      const late = await world.browserOf(await newPerson("Late Shopper"));
      await late.goto(`${site.url}/checkout`);
      await late.getByRole("link", { name: "Deliver with AddrPass" }).click();
      await expect(late.getByRole("heading", { name: "Request not valid" })).toBeVisible();
      expect((await site.backOffice.resolve(site.orders[0].shipTo!)).address.line1).toBe("Keizersgracht 12");
    });

    await test.step("revoking the API key refuses the server from then on", async () => {
      await openSection(page, "API keys");
      await page.getByRole("button", { name: "Revoke Production server" }).click();
      const confirm = page.getByRole("dialog", { name: "Revoke this key?" });
      await expect(confirm).toContainText("stops working at once");
      await confirm.getByRole("button", { name: "Revoke key" }).click();
      await expect(page.getByRole("row").filter({ hasText: "Production server" })).toContainText("Revoked");
      await expect(new AddrPassClient({ baseURL: API_URL, ...key }).resolve(site.orders[0].shipTo!)).rejects.toMatchObject(refusal(401, "invalid client credentials"));
    });
  } finally {
    await site.close();
  }
});

test("a key reads no more than the scopes it was created with", async ({ world }) => {
  const mara = await newPerson();
  const home = await storeAddress(mara);
  const pass = await issuePass(mara, home.id, { scope: "full" });
  const owner = await newPerson("Zone Planner Owner");
  await onPlan(owner, "business");
  const page = await world.browserOf(owner);

  await page.goto("/dashboard/business/");
  await page.getByLabel("Business name").fill("Zone Planner");
  await page.getByRole("button", { name: "Register business" }).click();
  const businessId = await page.getByLabel("Business ID").inputValue();
  // The address owner gives this business the delivery address.
  await must(201, "POST", "/api/v1/delegations", { token: mara.token, body: { share_id: pass.id, to_business_id: businessId, scope: "delivery" } });

  const createKey = async (name: string, scope: "Zone" | "Delivery") => {
    await page.getByRole("button", { name: "New API key", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "New API key" });
    await dialog.getByLabel("Name").fill(name);
    for (const box of ["Full", "Delivery", "Zone", "Verify"]) await dialog.getByRole("checkbox", { name: new RegExp(`^${box}`) }).setChecked(box === scope);
    await dialog.getByRole("button", { name: "Create key" }).click();
    const created = page.getByRole("dialog", { name: "API key created" });
    const key = { clientId: await created.getByLabel("Client ID").inputValue(), clientSecret: await created.getByLabel("Client secret").inputValue() };
    await created.getByRole("button", { name: "Done" }).click();
    return new AddrPassClient({ baseURL: API_URL, ...key });
  };
  await openSection(page, "API keys");
  const routing = await createKey("Routing", "Zone");
  const dispatch = await createKey("Dispatch", "Delivery");
  await expect(page.getByRole("row").filter({ hasText: "Routing" })).toContainText("Zone");

  await test.step("the routing key gets the zone, although the business was granted more", async () => {
    const read = await routing.resolve(pass.token);
    expect(read.scope).toBe("zone");
    expect(read.address).toMatchObject({ city: "Amsterdam", post_code: "1015 CS" });
    expect(read.address.line1 ?? "").toBe("");
    expect(read.address.phone ?? "").toBe("");
  });

  await test.step("the dispatch key gets what the owner granted, and no more than that", async () => {
    const read = await dispatch.resolve(pass.token);
    expect(read.scope).toBe("delivery");
    expect(read.address.line1).toBe("Keizersgracht 12");
    expect(read.address.phone ?? "").toBe("");
  });
});

test("a webhook is created in the dashboard, receives signed calls and shows its deliveries", async ({ world }) => {
  const mara = await newPerson();
  const home = await storeAddress(mara);
  const pass = await issuePass(mara, home.id);
  await onPlan(mara, "pro"); // the plan webhooks come with
  const inbox = await world.inbox();
  const page = await world.browserOf(mara);
  let secret = "";

  await test.step("the subscriber registers an endpoint and gets a signing secret, once", async () => {
    await page.goto("/dashboard/business/webhooks/");
    await page.getByRole("button", { name: "Create a webhook" }).click();
    const dialog = page.getByRole("dialog", { name: "New webhook" });
    await dialog.getByLabel("Endpoint address").fill(inbox.url);
    await dialog.getByRole("checkbox", { name: /Courier scan/ }).check();
    await dialog.getByRole("checkbox", { name: /Delivered/ }).check();
    await dialog.getByRole("button", { name: "Create webhook" }).click();
    const created = page.getByRole("dialog", { name: "Webhook created" });
    secret = await created.getByLabel("Signing secret").inputValue();
    expect(secret.length).toBeGreaterThan(20);
    await created.getByRole("button", { name: "Done" }).click();
    const row = page.getByRole("row").filter({ hasText: inbox.url });
    await expect(row).toContainText("Read, Courier scan, Delivered");
    await expect(row).toContainText("Active");
  });

  await test.step("a read of the pass arrives at the endpoint, signed with that secret", async () => {
    expect((await api("GET", `/api/v1/resolve/${pass.token}`)).status).toBe(200);
    const [call] = await inbox.received("access");
    expect(Inbox.signedWith(secret, call)).toBe(true);
    expect(call.body).toMatchObject({ event: "access", data: { scope: "delivery" } });
    expect(call.raw).not.toContain("Keizersgracht");
  });

  await test.step("the dashboard lists the delivery with its result", async () => {
    await page.reload();
    await page.getByRole("button", { name: inbox.url, exact: true }).click();
    const recent = page.getByRole("region", { name: "Recent deliveries" });
    await expect(recent.getByRole("listitem").first()).toContainText("Read");
    await expect(recent.getByRole("listitem").first()).toContainText("Delivered · 200");
  });

  await test.step("after the webhook is deleted nothing more is sent", async () => {
    await page.getByRole("button", { name: `Delete webhook ${inbox.url}` }).click();
    await page.getByRole("dialog", { name: "Delete this webhook?" }).getByRole("button", { name: "Delete webhook" }).click();
    await expect(page.getByText("No webhook yet")).toBeVisible();
    const before = inbox.calls.length;
    expect((await api("GET", `/api/v1/resolve/${pass.token}`)).status).toBe(200);
    await new Promise((r) => setTimeout(r, 700));
    expect(inbox.calls.length).toBe(before);
  });
});

test("the business pages ask for a registered business first", async ({ world }) => {
  const owner = await newPerson();
  const page = await world.browserOf(owner);
  for (const section of ["API keys", "Sign-in apps", "Deliveries"]) {
    await page.goto("/dashboard/");
    await openSection(page, section);
    await expect(page.getByRole("link", { name: /Register a business/ })).toBeVisible();
  }
});

test("one person cannot see or manage another person's business", async () => {
  const tulip = await newBusiness("Tulip Outdoor");
  const stranger = await newPerson("Stranger");
  for (const path of ["api-keys", "oauth-apps", "labels", "grants"]) {
    expect((await api("GET", `/api/v1/businesses/${tulip.id}/${path}`, { token: stranger.token })).status).toBe(404);
  }
  expect((await api("POST", `/api/v1/businesses/${tulip.id}/api-keys`, { token: stranger.token, body: { name: "mine now" } })).status).toBe(404);
  expect((await api("POST", `/api/v1/businesses/${tulip.id}/oauth-apps`, { token: stranger.token, body: { name: "x", redirect_uris: ["https://x.example/cb"] } })).status).toBe(404);
});
