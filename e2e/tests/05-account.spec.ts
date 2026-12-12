// An account from first visit to deletion: sign up, confirm the email
// address, sign in and out, recover and change the password, delete.
import { PASSWORD, alertOn, api, codeFor, expect, issuePass, mailTo, must, newEmail, newPerson, openSection, signIn, storeAddress, test } from "./support";

test("a visitor creates an account, confirms the email address and reaches the dashboard", { tag: "@phone" }, async ({ world }) => {
  const page = await world.browserOf();
  const email = newEmail("Nea Visser");

  await test.step("the visitor registers", async () => {
    await page.goto("/");
    await page.getByRole("link", { name: "Create a pass" }).first().click();
    await expect(page.getByRole("heading", { name: "Create an account" })).toBeVisible();
    await page.getByLabel("Name").fill("Nea Visser");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Create account" }).click();
  });

  await test.step("a 6-digit code is emailed and asked for", async () => {
    await expect(page.getByRole("heading", { name: "Confirm your email" })).toBeVisible();
    await expect(page.getByText(email)).toBeVisible();
    const [mail] = await mailTo(email);
    expect(mail.subject).toMatch(/^\d{6} is your AddrPass verification code$/);
    expect(mail.text).toContain(mail.subject.slice(0, 6));
  });

  await test.step("until then the dashboard stays closed", async () => {
    await page.goto("/dashboard/");
    await expect(page.getByRole("heading", { name: "Confirm your email" })).toBeVisible();
  });

  await test.step("a wrong code is refused, the right one opens the dashboard", async () => {
    const code = await codeFor(email);
    await page.getByLabel("Code").fill(code === "000000" ? "111111" : "000000");
    await page.getByRole("button", { name: "Confirm email" }).click();
    await expect(alertOn(page)).toContainText("That code is not valid or has expired.");
    await page.getByLabel("Code").fill(code);
    await page.getByRole("button", { name: "Confirm email" }).click();
    await expect(page.getByRole("heading", { name: "Welcome, Nea" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Get started" })).toBeVisible();
  });

  await test.step("the account page shows the confirmed address", async () => {
    await openSection(page, "Account and plan");
    await expect(page.getByRole("region", { name: "Profile" })).toContainText(email);
    await expect(page.getByRole("region", { name: "Profile" })).toContainText("Confirmed");
    await expect(page.getByRole("region", { name: "Plan and usage" })).toContainText("free");
  });
});

test("an account that is not confirmed can store and share nothing", async () => {
  const email = newEmail("Unconfirmed");
  const { token } = await must(201, "POST", "/api/v1/auth/register", { body: { email, password: PASSWORD, name: "Unconfirmed" } });
  const refused = { status: 403, body: { error: "email_not_verified" } };
  expect(await api("POST", "/api/v1/addresses", { token, body: { line1: "x", city: "x", post_code: "x", country: "NL" } })).toEqual(refused);
  expect(await api("GET", "/api/v1/shares", { token })).toEqual(refused);
  expect(await api("POST", "/api/v1/businesses", { token, body: { name: "x" } })).toEqual(refused);
});

test("a code stops working after five wrong guesses", async () => {
  const email = newEmail("Guesser");
  const { token } = await must(201, "POST", "/api/v1/auth/register", { body: { email, password: PASSWORD, name: "Guesser" } });
  const code = await codeFor(email);
  const wrong = code === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++) expect((await api("POST", "/api/v1/auth/verify-email", { token, body: { code: wrong } })).status).toBe(400);
  expect((await api("POST", "/api/v1/auth/verify-email", { token, body: { code } })).status).toBe(400);
});

test("a second code cannot be requested within a minute of the first", async ({ world }) => {
  const page = await world.browserOf();
  const email = newEmail("Impatient");
  await page.goto("/register/");
  await page.getByLabel("Name").fill("Impatient");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Confirm your email" })).toBeVisible();
  await page.getByRole("button", { name: "Send a new code" }).click();
  await expect(alertOn(page)).toBeVisible();
  expect(await mailTo(email)).toHaveLength(1);
  // The first code still works.
  await page.getByLabel("Code").fill(await codeFor(email));
  await page.getByRole("button", { name: "Confirm email" }).click();
  await expect(page.getByRole("heading", { name: "Welcome, Impatient" })).toBeVisible();
});

test("an email address can hold one account", async ({ world }) => {
  const mara = await newPerson();
  const page = await world.browserOf();
  await page.goto("/register/");
  await page.getByLabel("Name").fill("Somebody Else");
  await page.getByLabel("Email").fill(mara.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(alertOn(page)).toHaveText("email already taken");
});

test("signing out and in again, with the session remembered in between", { tag: "@phone" }, async ({ world }) => {
  const mara = await newPerson("Mara Jansen");
  const page = await world.browserOf();

  await test.step("a wrong password is refused without saying which part was wrong", async () => {
    await page.goto("/login/");
    await signIn(page, mara.email, "not the password");
    await expect(alertOn(page)).toHaveText("invalid email or password");
    await signIn(page, "nobody@example.com", PASSWORD);
    await expect(alertOn(page)).toHaveText("invalid email or password");
  });

  await test.step("the right one opens the dashboard", async () => {
    await signIn(page, mara.email);
    await expect(page.getByRole("heading", { name: "Welcome, Mara" })).toBeVisible();
  });

  await test.step("the session survives a reload and is recognised on the public pages", async () => {
    await page.reload();
    await expect(page.getByRole("heading", { name: "Welcome, Mara" })).toBeVisible();
    await page.goto("/pricing/");
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Create a pass" })).toHaveAttribute("href", /\/dashboard/);
    await page.goto("/login/");
    await expect(page.getByRole("heading", { name: "Welcome, Mara" })).toBeVisible();
  });

  await test.step("after signing out the dashboard asks for a sign-in again", async () => {
    const menu = page.getByRole("button", { name: "Menu", exact: true });
    if (await menu.isVisible()) await menu.click();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/localhost:\d+\/$/);
    await page.goto("/dashboard/passes/");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  });
});

test("a forgotten password is reset with an emailed code", async ({ world }) => {
  const mara = await newPerson();
  const page = await world.browserOf();
  const fresh = "a new horse battery 9";

  await page.goto("/login/");
  await page.getByRole("link", { name: "Forgot password" }).click();
  await expect(page.getByRole("heading", { name: "Reset password" })).toBeVisible();
  await page.getByLabel("Email").fill(mara.email);
  await page.getByRole("button", { name: "Send reset code" }).click();
  await expect(page.getByText("a 6-digit code is on its way")).toBeVisible();

  const code = await codeFor(mara.email, "password reset");
  await test.step("a wrong code changes nothing", async () => {
    await page.getByLabel("Code").fill(code === "000000" ? "111111" : "000000");
    await page.getByLabel("New password").fill(fresh);
    await page.getByRole("button", { name: "Set new password" }).click();
    await expect(alertOn(page)).toHaveText("That code is not valid or has expired.");
  });
  await page.getByLabel("Code").fill(code);
  await page.getByRole("button", { name: "Set new password" }).click();
  await expect(page.getByText("Your password is changed. Sign in with the new one.")).toBeVisible();

  await page.getByRole("link", { name: "Back to sign in" }).click();
  await signIn(page, mara.email, mara.password);
  await expect(alertOn(page)).toHaveText("invalid email or password");
  await signIn(page, mara.email, fresh);
  await expect(page.getByRole("heading", { name: /^Welcome/ })).toBeVisible();
});

test("asking to reset an address that has no account looks the same and sends nothing", async ({ world }) => {
  const page = await world.browserOf();
  const email = newEmail("Nobody Here");
  await page.goto("/forgot/");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send reset code" }).click();
  await expect(page.getByText("a 6-digit code is on its way")).toBeVisible();
  expect(await mailTo(email)).toEqual([]);
});

test("the name and the password are changed from the account page", async ({ world }) => {
  const mara = await newPerson("Mara Jansen");
  const page = await world.browserOf(mara);
  const fresh = "a new horse battery 9";
  await page.goto("/dashboard/account/");

  const profile = page.getByRole("region", { name: "Profile" });
  await profile.getByLabel("Name").fill("Mara de Vries");
  await profile.getByRole("button", { name: "Save name" }).click();
  await expect(profile.getByRole("status")).toHaveText("Saved");

  const password = page.getByRole("region", { name: "Password" });
  await test.step("the current password is required", async () => {
    await password.getByLabel("Current password").fill("not the password");
    await password.getByLabel("New password").fill(fresh);
    await password.getByRole("button", { name: "Change password" }).click();
    await expect(password.getByRole("alert")).toHaveText("current password is incorrect");
  });
  await password.getByLabel("Current password").fill(mara.password);
  await password.getByLabel("New password").fill(fresh);
  await password.getByRole("button", { name: "Change password" }).click();
  await expect(password.getByRole("status")).toHaveText("Password changed");

  expect((await api("POST", "/api/v1/auth/login", { body: { email: mara.email, password: mara.password } })).status).toBe(401);
  const again = await must(200, "POST", "/api/v1/auth/login", { body: { email: mara.email, password: fresh } });
  expect(again.user.name).toBe("Mara de Vries");
});

test("deleting the account removes everything and stops every pass at once", async ({ world }) => {
  const mara = await newPerson();
  const home = await storeAddress(mara);
  const pass = await issuePass(mara, home.id);
  expect((await api("GET", `/api/v1/resolve/${pass.token}`)).status).toBe(200);

  const page = await world.browserOf(mara);
  await page.goto("/dashboard/account/");
  await page.getByRole("button", { name: "Delete my account" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete your account?" });

  await test.step("the password is asked for, and a wrong one deletes nothing", async () => {
    await dialog.getByLabel("Password").fill("not the password");
    await dialog.getByRole("button", { name: "Delete account" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("password is incorrect");
    expect((await api("GET", `/api/v1/resolve/${pass.token}`)).status).toBe(200);
  });

  await dialog.getByLabel("Password").fill(mara.password);
  await dialog.getByRole("button", { name: "Delete account" }).click();
  await expect(page).toHaveURL(/localhost:\d+\/$/);

  expect((await api("GET", `/api/v1/resolve/${pass.token}`)).status).toBe(404);
  expect((await api("POST", "/api/v1/auth/login", { body: { email: mara.email, password: mara.password } })).status).toBe(401);
  expect((await api("GET", "/api/v1/auth/me", { token: mara.token })).status).not.toBe(200);
  // Nothing of the person stays behind in the database.
  expect((await api("GET", `/__e2e/stored?text=${encodeURIComponent(mara.email)}`)).body).toEqual([]);
});
