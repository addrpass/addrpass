// The limits of the free plan, what a paid plan lifts, and the rate limits
// that protect sign-in. The numbers are the ones on the pricing page.
import { API_URL, HOME, alertOn, api, expect, issuePass, must, newPerson, onPlan, passLink, signIn, storeAddress, test, withRateLimits } from "./support";

const usage = (page: import("./support").Page) => page.getByRole("region", { name: "Plan and usage" });

test("the free plan holds three addresses", async ({ world }) => {
  const mara = await newPerson();
  for (const label of ["Home", "Office", "Parents"]) await storeAddress(mara, { ...HOME, label });
  const page = await world.browserOf(mara);

  await page.goto("/dashboard/addresses/");
  await page.getByRole("button", { name: "New address" }).click();
  const dialog = page.getByRole("dialog", { name: "New address" });
  await dialog.getByLabel("Label").fill("Holiday home");
  await dialog.getByLabel("Address line 1").fill("Strandweg 1");
  await dialog.getByLabel("Postcode").fill("2586 JK");
  await dialog.getByLabel("City").fill("Den Haag");
  await dialog.getByLabel("Country code").fill("NL");
  await dialog.getByRole("button", { name: "Save address" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("address limit reached for your plan");
  expect(await must(200, "GET", "/api/v1/addresses", { token: mara.token })).toHaveLength(3);

  await page.goto("/dashboard/account/");
  await expect(usage(page)).toContainText("You are on the free plan.");
  await expect(usage(page).getByRole("img", { name: "3 of 3 used" })).toBeVisible();
});

test("the free plan holds ten active passes, and revoking one makes room", async ({ world }) => {
  const mara = await newPerson();
  const home = await storeAddress(mara);
  const passes = [];
  for (let i = 0; i < 10; i++) passes.push(await issuePass(mara, home.id));
  const page = await world.browserOf(mara);

  await page.goto("/dashboard/passes/");
  await page.getByRole("button", { name: "New pass" }).click();
  const dialog = page.getByRole("dialog", { name: "New pass" });
  await dialog.getByRole("button", { name: "Create pass" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("pass limit reached for your plan");

  await must(200, "PATCH", `/api/v1/shares/${passes[0].id}/revoke`, { token: mara.token });
  await dialog.getByRole("button", { name: "Create pass" }).click();
  await expect(dialog).toBeHidden();
  expect(await must(200, "GET", "/api/v1/shares", { token: mara.token })).toHaveLength(11);
});

test("the free plan allows 250 reads a month; the next reader is turned away", async ({ world }) => {
  const mara = await newPerson();
  const home = await storeAddress(mara);
  const pass = await issuePass(mara, home.id);
  for (let i = 0; i < 250; i++) expect((await api("GET", `/api/v1/resolve/${pass.token}`)).status, `read ${i + 1}`).toBe(200);

  await test.step("the next reader sees no address", async () => {
    const reader = await world.browserOf();
    await reader.goto(passLink(pass.token));
    await expect(reader.getByRole("heading", { name: "This pass cannot be read" })).toBeVisible();
    await expect(alertOn(reader)).toContainText("resolution limit reached");
    await expect(reader.locator("address")).toHaveCount(0);
  });

  await test.step("the owner sees the month is used up, and the refused read was not counted", async () => {
    const page = await world.browserOf(mara);
    await page.goto("/dashboard/account/");
    await expect(usage(page)).toContainText("When a limit is reached, new reads are refused until next month.");
    await expect(usage(page).getByRole("img", { name: "250 of 250 used" })).toBeVisible();
  });
});

test("a paid plan is not stopped at the free limits", async ({ world }) => {
  const mara = await newPerson();
  await onPlan(mara, "pro");
  const home = await storeAddress(mara);
  for (const label of ["Office", "Parents", "Holiday home"]) await storeAddress(mara, { ...HOME, label });
  let pass = await issuePass(mara, home.id);
  for (let i = 0; i < 10; i++) pass = await issuePass(mara, home.id);
  for (let i = 0; i < 251; i++) expect((await api("GET", `/api/v1/resolve/${pass.token}`)).status, `read ${i + 1}`).toBe(200);

  const page = await world.browserOf(mara);
  await page.goto("/dashboard/account/");
  await expect(usage(page)).toContainText("You are on the pro plan.");
  await expect(usage(page)).toContainText("Reads above the included amount are still served, at no extra charge.");
  await expect(usage(page).getByRole("img", { name: "251 of 1000 used" })).toBeVisible();
  await expect(usage(page)).toContainText("no limit");
});

test("with the rate limits on, an ordinary first visit works from start to finish", async ({ world }) => {
  const page = await world.browserOf();
  await withRateLimits(async () => {
    const email = `first.visit.${Date.now().toString(36)}@example.com`;
    await page.goto("/register/");
    await page.getByLabel("Name").fill("First Visit");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill("correct horse 42");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("heading", { name: "Confirm your email" })).toBeVisible();
    const [mail] = await must(200, "GET", `/__e2e/mail?to=${encodeURIComponent(email)}`);
    await page.getByLabel("Code").fill(mail.subject.slice(0, 6));
    await page.getByRole("button", { name: "Confirm email" }).click();
    await expect(page.getByRole("heading", { name: "Welcome, First" })).toBeVisible();
    for (const section of ["addresses", "passes", "activity", "account"]) {
      await page.goto(`/dashboard/${section}/`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(alertOn(page)).toHaveCount(0);
    }
  });
});

test("ten sign-in attempts a minute from one address; after that the page asks to wait", async ({ world }) => {
  const mara = await newPerson("Mara Jansen");
  const page = await world.browserOf();
  // Every attempt is made from the browser, so that all of them come from the same address.
  const attempt = (password: string) =>
    page.evaluate(
      async ([url, email, password]) => {
        const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
        return { status: res.status, retryAfter: res.headers.get("Retry-After") };
      },
      [`${API_URL}/api/v1/auth/login`, mara.email, password],
    );

  await withRateLimits(async () => {
    await page.goto("/login/");
    for (let i = 1; i <= 10; i++) expect((await attempt("a wrong guess")).status, `attempt ${i}`).toBe(401);

    await test.step("the eleventh is refused whatever the password", async () => {
      expect((await attempt(mara.password)).status).toBe(429);
      await signIn(page, mara.email);
      await expect(alertOn(page)).toHaveText("Too many requests. Wait a minute and try again.");
    });
  });

  // The limit holds an address back for a minute. It does not lock the account.
  await test.step("the wrong guesses did not lock the account: without the limit the right password works", async () => {
    await signIn(page, mara.email);
    await expect(page.getByRole("heading", { name: "Welcome, Mara" })).toBeVisible();
  });
});
