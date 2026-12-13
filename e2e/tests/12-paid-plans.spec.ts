// Buying a paid plan, managing it and leaving it. Payments go to a stand-in
// Stripe inside the test API (apps/api/internal/stripetest): the pages a buyer
// is sent to are its pages, and its signed events reach the API the way
// Stripe's do. Nothing is charged.
import { API_URL, PASSWORD, codeFor, expect, must, newEmail, newPerson, storeAddress, issuePass, api, HOME, test } from "./support";

const plan = (page: import("./support").Page) => page.getByRole("region", { name: "Plan and usage" });
const STRIPE = `${API_URL}/__e2e/stripe`;

test("a free account buys Pro, paying yearly, and the limits lift", async ({ world }) => {
  const mara = await newPerson();
  const page = await world.browserOf(mara);

  await test.step("the account page offers both plans, monthly or yearly", async () => {
    await page.goto("/dashboard/account/");
    await expect(plan(page)).toContainText("You are on the free plan.");
    await expect(plan(page).getByRole("button", { name: "Manage billing" })).toHaveCount(0);
    await expect(plan(page)).toContainText("$9 a month");
    await expect(plan(page)).toContainText("$49 a month");
    await plan(page).getByLabel("Yearly, two months free").check();
    await expect(plan(page)).toContainText("$90 a year");
    await expect(plan(page)).toContainText("$490 a year");
  });

  await test.step("the buyer pays on the payment provider's page and comes back to the plan", async () => {
    await plan(page).getByRole("button", { name: "Get Pro" }).click();
    await expect(page).toHaveURL(new RegExp(`^${STRIPE}/pay/`));
    await expect(page.getByRole("main")).toContainText("addrpass_pro_yearly, $90.00 per year");
    await page.getByRole("link", { name: "Pay", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard\/account\/\?billing=success$/);
    await expect(plan(page).getByRole("status")).toHaveText("Payment received. The plan is active.");
    await expect(plan(page)).toContainText("You are on the pro plan.");
    await expect(plan(page)).toContainText("Billed yearly. Renews on");
    await expect(plan(page).getByRole("button", { name: "Get Pro" })).toHaveCount(0);
  });

  await test.step("what the free plan refused is now allowed", async () => {
    const home = await storeAddress(mara);
    for (const label of ["Office", "Parents", "Holiday home"]) await storeAddress(mara, { ...HOME, label });
    for (let i = 0; i < 11; i++) await issuePass(mara, home.id);
    const usage = await must(200, "GET", "/api/v1/billing/usage", { token: mara.token });
    expect(usage).toMatchObject({ plan: "pro", resolutions_limit: 1000, addresses_limit: -1, shares_limit: -1, hard_limit: false });
  });

  await test.step("a second subscription cannot be bought on top of the first", async () => {
    expect((await api("POST", "/api/v1/billing/checkout", { token: mara.token, body: { plan: "business", interval: "month" } })).status).toBe(409);
  });
});

test("a subscriber cancels: the plan stays until the paid period ends, then the account is free again", async ({ world }) => {
  const mara = await newPerson();
  const page = await world.browserOf(mara);
  await page.goto("/dashboard/account/");
  await plan(page).getByRole("button", { name: "Get Business" }).click();
  await page.getByRole("link", { name: "Pay", exact: true }).click();
  await expect(plan(page)).toContainText("You are on the business plan.");
  await expect(plan(page)).toContainText("Billed monthly. Renews on");

  await test.step("cancelling in the billing page keeps the plan for what was paid", async () => {
    await plan(page).getByRole("button", { name: "Manage billing" }).click();
    await expect(page).toHaveURL(new RegExp(`^${STRIPE}/portal/`));
    await page.getByRole("link", { name: "Cancel at the end of the period" }).click();
    await expect(page).toHaveURL(/\/dashboard\/account\/$/);
    await expect(plan(page)).toContainText("You are on the business plan.");
    await expect(plan(page)).toContainText(/Cancelled\. The plan stays until .+, then the account returns to Free\./);
  });

  await test.step("they change their mind before the period ends", async () => {
    await plan(page).getByRole("button", { name: "Manage billing" }).click();
    await page.getByRole("link", { name: "Keep the plan" }).click();
    await expect(plan(page)).toContainText("Billed monthly. Renews on");
  });

  await test.step("when the subscription ends the account is on the free plan and can buy again", async () => {
    await plan(page).getByRole("button", { name: "Manage billing" }).click();
    await page.getByRole("link", { name: "End now" }).click();
    await expect(plan(page)).toContainText("You are on the free plan.");
    await expect(plan(page)).toContainText("When a limit is reached, new reads are refused until next month.");
    await expect(plan(page).getByRole("button", { name: "Get Pro" })).toBeVisible();
    // Invoices of the ended subscription stay within reach.
    await expect(plan(page).getByRole("button", { name: "Manage billing" })).toBeVisible();
  });
});

test("a visitor picks Business on the pricing page, creates an account, and is brought to the purchase", async ({ world }) => {
  const page = await world.browserOf();
  const email = newEmail("Bram de Wit");
  await page.goto("/pricing/");
  await page.getByRole("link", { name: "Get Business" }).click();

  await test.step("without an account they are asked to sign in, and can create one instead", async () => {
    await expect(page).toHaveURL(/\/login\/\?return=/);
    await page.getByRole("link", { name: "Create one" }).click();
    await page.getByLabel("Name").fill("Bram de Wit");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Create account" }).click();
    await page.getByLabel("Code").fill(await codeFor(email));
    await page.getByRole("button", { name: "Confirm email" }).click();
  });

  await test.step("they land on the plan they chose and pay for it", async () => {
    await expect(page).toHaveURL(/\/dashboard\/account\/\?buy=business$/);
    await plan(page).getByRole("button", { name: "Get Business" }).click();
    await expect(page.getByRole("main")).toContainText("addrpass_business_monthly, $49.00 per month");
    await page.getByRole("link", { name: "Pay", exact: true }).click();
    await expect(plan(page)).toContainText("You are on the business plan.");
  });
});

test("a buyer who turns back at the payment page is charged nothing and keeps the free plan", async ({ world }) => {
  const mara = await newPerson();
  const page = await world.browserOf(mara);
  await page.goto("/dashboard/account/");
  await plan(page).getByRole("button", { name: "Get Pro" }).click();
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page).toHaveURL(/\/pricing\/\?billing=cancelled$/);
  expect(await must(200, "GET", "/api/v1/billing/usage", { token: mara.token })).toMatchObject({ plan: "free", subscription: { has_customer: true } });
});

test("deleting an account ends its subscription", async ({ world }) => {
  const mara = await newPerson();
  const page = await world.browserOf(mara);
  await page.goto("/dashboard/account/");
  await plan(page).getByRole("button", { name: "Get Pro" }).click();
  await expect(page).toHaveURL(new RegExp(`^${STRIPE}/pay/`));
  const session = page.url().split("/").pop()!;
  await page.getByRole("link", { name: "Pay", exact: true }).click();
  await expect(plan(page)).toContainText("You are on the pro plan.");

  await page.getByRole("button", { name: "Delete my account" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete your account?" });
  await dialog.getByLabel("Password").fill(PASSWORD);
  await dialog.getByRole("button", { name: "Delete account" }).click();
  await expect(page).not.toHaveURL(/dashboard/);

  // The payment page of that purchase reports the subscription it made: ended, so nothing more is charged.
  const res = await fetch(`${STRIPE}/pay/${session}?do=status`);
  expect(await res.text()).toBe("canceled");
});
