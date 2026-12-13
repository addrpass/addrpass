// A person shares an address with someone they know: a link or a QR code,
// with the controls the product promises (scope, expiry, access limit, PIN,
// revocation), and a log of every read.
import { HOME, addAddressOnPage, alertOn, api, createPassOnPage, download, expect, fromNow, issuePass, newPerson, openSection, passDetail, passLink, pause, readQR, sharedAddress, storeAddress, test } from "./support";

test("a person stores an address, issues a pass, and a friend opens the link", { tag: "@phone" }, async ({ world }) => {
  const mara = await newPerson("Mara Jansen");
  const page = await world.browserOf(mara);
  let link = "";

  await test.step("the owner stores an address", async () => {
    await page.goto("/dashboard/");
    await expect(page.getByRole("heading", { name: "Welcome, Mara" })).toBeVisible();
    await page.getByRole("button", { name: "Add an address" }).click();
    await addAddressOnPage(page);
    await openSection(page, "Addresses");
    await expect(page.getByRole("listitem").filter({ hasText: "Home" })).toContainText("Keizersgracht 12");
  });

  await test.step("the owner issues a pass that shows the delivery zone only", async () => {
    await openSection(page, "Passes");
    link = await createPassOnPage(page, { scope: "zone" });
    expect(link).toContain("/resolve/?t=");
    await expect(passDetail(page)).toContainText("Active");
  });

  await test.step("the overview lists the pass and leads to it", async () => {
    await openSection(page, "Overview");
    const row = page.getByRole("region", { name: "Passes", exact: true }).getByRole("row").filter({ hasText: "Home" });
    await expect(row).toContainText("Zone");
    await row.getByRole("link", { name: "Home" }).click();
    expect(await passDetail(page).getByLabel("Pass link").inputValue()).toBe(link);
  });

  await test.step("the friend sees the city and postcode, and nothing else", async () => {
    const friend = await world.browserOf();
    await friend.goto(link);
    await expect(friend.getByRole("heading", { name: "Shared address" })).toBeVisible();
    await expect(sharedAddress(friend)).toContainText("1015 CS Amsterdam");
    await expect(sharedAddress(friend)).toContainText("NL");
    await expect(friend.getByText("Delivery zone only. No street.")).toBeVisible();
    await expect(friend.locator("body")).not.toContainText("Keizersgracht");
    await expect(friend.locator("body")).not.toContainText("1234 5678");
    await expect(friend.getByText("This view was recorded.")).toBeVisible();
  });

  await test.step("the owner sees the read in the log", async () => {
    await openSection(page, "Activity");
    const row = page.getByRole("row").filter({ hasText: "Read" }).first();
    await expect(row).toContainText("Allowed");
    await expect(row).toContainText("Home");
  });
});

test("each scope shows exactly its own fields", async ({ world }) => {
  const mara = await newPerson();
  const home = await storeAddress(mara);
  const friend = await world.browserOf();
  const shown = {
    full: ["Keizersgracht 12", "3rd floor", "1015 CS Amsterdam", "NL", "+31 6 1234 5678"],
    delivery: ["Keizersgracht 12", "3rd floor", "1015 CS Amsterdam", "NL"],
    zone: ["1015 CS Amsterdam", "NL"],
    verify: ["NL"],
  } as const;
  const everything = shown.full;

  for (const scope of ["full", "delivery", "zone", "verify"] as const) {
    await test.step(`a ${scope} pass`, async () => {
      const pass = await issuePass(mara, home.id, { scope });
      await friend.goto(passLink(pass.token));
      await expect(friend.getByRole("heading", { name: "Shared address" })).toBeVisible();
      const lines = await sharedAddress(friend).locator("span").allTextContents();
      expect(lines).toEqual([...shown[scope]]);
      for (const withheld of everything.filter((line) => !(shown[scope] as readonly string[]).includes(line))) {
        await expect(friend.locator("body")).not.toContainText(withheld);
      }
    });
  }
});

test("a pass with a PIN shows nothing until the right PIN is given", async ({ world }) => {
  const mara = await newPerson();
  const page = await world.browserOf(mara);
  await storeAddress(mara);
  await page.goto("/dashboard/passes/");
  const link = await createPassOnPage(page, { scope: "delivery", pin: "4812" });
  await expect(passDetail(page)).toContainText("Required");

  const friend = await world.browserOf();
  await friend.goto(link);
  await expect(friend.getByRole("heading", { name: "This pass requires a PIN" })).toBeVisible();
  await expect(friend.locator("body")).not.toContainText("Keizersgracht");

  await friend.getByLabel("PIN").fill("0000");
  await friend.getByRole("button", { name: "Show address" }).click();
  await expect(alertOn(friend)).toHaveText("The PIN was not accepted.");
  await expect(friend.locator("body")).not.toContainText("Keizersgracht");

  await friend.getByLabel("PIN").fill("4812");
  await friend.getByRole("button", { name: "Show address" }).click();
  await expect(sharedAddress(friend)).toContainText("Keizersgracht 12");
  // The PIN travels in a header: it never becomes part of the address of the page.
  expect(friend.url()).not.toContain("4812");

  await test.step("the owner sees one read in the log", async () => {
    await page.goto("/dashboard/activity/");
    await expect(page.getByRole("row").filter({ hasText: "Allowed" })).toHaveCount(1);
  });
});

test("a pass limited to one read stops after the first reader", async ({ world }) => {
  const mara = await newPerson();
  const page = await world.browserOf(mara);
  await storeAddress(mara);
  await page.goto("/dashboard/passes/");
  const link = await createPassOnPage(page, { limit: 1 });

  const first = await world.browserOf();
  await first.goto(link);
  await expect(sharedAddress(first)).toContainText("Keizersgracht 12");

  const second = await world.browserOf();
  await second.goto(link);
  await expect(second.getByRole("heading", { name: "This pass cannot be read" })).toBeVisible();
  await expect(alertOn(second)).toHaveText("maximum accesses reached");
  await expect(second.locator("body")).not.toContainText("Keizersgracht");

  await page.reload();
  await expect(page.getByRole("row").filter({ hasText: "Home" })).toContainText("Used up");
  await expect(page.getByRole("row").filter({ hasText: "Home" })).toContainText("1/1");
});

test("a pass stops working when it expires", async ({ world }) => {
  const mara = await newPerson();
  const home = await storeAddress(mara);
  const pass = await issuePass(mara, home.id, { expires_at: fromNow(0.05).toISOString() });

  const friend = await world.browserOf();
  await friend.goto(passLink(pass.token));
  await expect(sharedAddress(friend)).toContainText("Keizersgracht 12");

  await pause(3500);
  await friend.reload();
  await expect(friend.getByRole("heading", { name: "This pass cannot be read" })).toBeVisible();
  await expect(alertOn(friend)).toHaveText("share has expired");

  const page = await world.browserOf(mara);
  await page.goto("/dashboard/passes/");
  await expect(page.getByRole("row").filter({ hasText: "Home" })).toContainText("Expired");
  await page.getByLabel("Active passes only").check();
  await expect(page.getByText("No active pass.")).toBeVisible();
});

test("the owner revokes a pass and the link stops working at once", async ({ world }) => {
  const mara = await newPerson();
  const page = await world.browserOf(mara);
  await storeAddress(mara);
  await page.goto("/dashboard/passes/");
  const link = await createPassOnPage(page);

  const friend = await world.browserOf();
  await friend.goto(link);
  await expect(sharedAddress(friend)).toContainText("Keizersgracht 12");

  await passDetail(page).getByRole("button", { name: "Revoke pass" }).click();
  const confirm = page.getByRole("dialog", { name: "Revoke this pass?" });
  await expect(confirm).toContainText("Everyone holding it loses access at once");
  await confirm.getByRole("button", { name: "Revoke pass" }).click();
  await expect(passDetail(page)).toContainText("Revoked");

  await friend.reload();
  await expect(friend.getByRole("heading", { name: "This pass cannot be read" })).toBeVisible();
  await expect(alertOn(friend)).toHaveText("share has been revoked");

  await test.step("the owner deletes the revoked pass and its log", async () => {
    await passDetail(page).getByRole("button", { name: "Delete pass and its log" }).click();
    await page.getByRole("dialog", { name: "Delete this pass?" }).getByRole("button", { name: "Delete pass" }).click();
    await expect(page.getByText("No pass issued yet")).toBeVisible();
    const stranger = await world.browserOf();
    await stranger.goto(link);
    await expect(stranger.getByRole("heading", { name: "This pass cannot be read" })).toBeVisible();
    await expect(alertOn(stranger)).toHaveText("share not found");
  });
});

test("the QR code of a pass holds the pass and nothing about the address", async ({ world }) => {
  const mara = await newPerson();
  const page = await world.browserOf(mara);
  await storeAddress(mara);
  await page.goto("/dashboard/passes/");
  const link = await createPassOnPage(page);
  const token = new URL(link).searchParams.get("t")!;

  const image = passDetail(page).getByRole("img", { name: "QR code of this pass" });
  await expect(image).toBeVisible();
  const scanned = readQR(await download((await image.getAttribute("src"))!));
  const target = new URL(scanned);
  expect(target.pathname.replace(/\/$/, "")).toBe("/resolve");
  expect(target.searchParams.get("t")).toBe(token);
  expect(scanned).not.toContain("Keizersgracht");
  expect(scanned).not.toContain("1015");
});

test("an address that changes is what every pass shows from then on", async ({ world }) => {
  const mara = await newPerson();
  const page = await world.browserOf(mara);
  const home = await storeAddress(mara);
  const pass = await issuePass(mara, home.id);

  await page.goto("/dashboard/addresses/");
  await page.getByRole("button", { name: "Edit Home" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit address" });
  await expect(dialog).toContainText("Passes already issued show the new address.");
  await dialog.getByLabel("Address line 1").fill("Prinsengracht 7");
  await dialog.getByLabel("Postcode").fill("1016 HT");
  await dialog.getByRole("button", { name: "Save address" }).click();
  await expect(dialog).toBeHidden();

  const friend = await world.browserOf();
  await friend.goto(passLink(pass.token));
  await expect(sharedAddress(friend)).toContainText("Prinsengracht 7");
  await expect(sharedAddress(friend)).toContainText("1016 HT");
  await expect(friend.locator("body")).not.toContainText("Keizersgracht");
});

test("deleting an address ends every pass issued for it", async ({ world }) => {
  const mara = await newPerson();
  const page = await world.browserOf(mara);
  const home = await storeAddress(mara);
  const pass = await issuePass(mara, home.id);

  await page.goto("/dashboard/addresses/");
  await page.getByRole("button", { name: "Delete Home" }).click();
  const confirm = page.getByRole("dialog", { name: "Delete this address?" });
  await expect(confirm).toContainText("Anyone holding one of those passes loses access.");
  await confirm.getByRole("button", { name: "Delete address" }).click();
  await expect(page.getByText("No address stored yet")).toBeVisible();

  expect((await api("GET", `/api/v1/resolve/${pass.token}`)).status).toBe(404);
});

test("a copy of the database shows no street, name or phone number", async () => {
  const mara = await newPerson();
  await storeAddress(mara, { ...HOME, recipient: "Mara Zeldzaam", line1: "Zonnebloemstraat 4471", phone: "+31 6 9988 7766" });
  for (const text of ["Zonnebloemstraat", "Zeldzaam", "9988 7766"]) {
    const found = await api("GET", `/__e2e/stored?text=${encodeURIComponent(text)}`);
    expect(found.status).toBe(200);
    expect(found.body, `"${text}" can be read in the database`).toEqual([]);
  }
  // The check itself works: the account's email address is stored in readable form.
  expect((await api("GET", `/__e2e/stored?text=${encodeURIComponent(mara.email)}`)).body).toContain("users.email");
});
