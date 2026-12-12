// A person collects addresses with one link: a host for invitations, a club,
// a small seller. Each answer is a pass that only the collector can read. The
// address stays with the person who gave it: it follows them when they move,
// every read is in their log, and they can withdraw it.
import { readFileSync } from "node:fs";
import { HOME, PASSWORD, WEB_URL, addAddressOnPage, alertOn, api, codeFor, expect, must, newEmail, newPerson, onPlan, openSection, passDetail, storeAddress, test, type Page, type Person } from "./support";

const detail = (page: Page) => page.getByRole("complementary", { name: "Request detail" });
const answerOf = (page: Page, name: string) => detail(page).getByRole("listitem").filter({ hasText: name });

/** A request made by its collector, as the dashboard does it. */
async function aRequest(collector: Person, title = "Wedding invitations", extra: Record<string, unknown> = {}) {
  const made = await must(201, "POST", "/api/v1/requests", { token: collector.token, body: { title, scope: "delivery", ...extra } });
  return { ...(made.request as { id: string; token: string }), link: `${WEB_URL}/request/?t=${made.request.token}` };
}

/** A guest with a stored address answers a request, as the request page does it. */
async function anAnswer(request: { token: string }, name: string, address: Partial<typeof HOME> = HOME) {
  const guest = await newPerson(name);
  const home = await storeAddress(guest, address);
  const pass = await must(200, "POST", `/api/v1/request-links/${request.token}/answer`, { token: guest.token, body: { address_id: home.id } });
  return { guest, home, pass: pass as { id: string; token: string } };
}

test("a host asks for addresses with one link, and a guest without an account answers", async ({ world }) => {
  const mara = await newPerson("Mara Jansen");
  const host = await world.browserOf(mara);
  const guest = await world.browserOf(); // has never heard of AddrPass
  const email = newEmail("Ada Visser");
  let link = "";

  await test.step("the host creates a request and gets a link to send", async () => {
    await host.goto("/dashboard/");
    await openSection(host, "Requests");
    await host.getByRole("button", { name: "Create a request" }).click();
    const dialog = host.getByRole("dialog", { name: "New request" });
    await dialog.getByLabel("What it is for").fill("Wedding invitations");
    await dialog.getByLabel("Note to the people you ask (optional)").fill("We would like to send you an invitation.");
    await dialog.getByRole("button", { name: "Create request" }).click();
    await expect(dialog).toBeHidden();
    await expect(detail(host)).toContainText("Open");
    await expect(detail(host)).toContainText("Nobody has answered yet.");
    link = await detail(host).getByLabel("Link to send").inputValue();
    expect(link).toContain("/request/?t=");
  });

  await test.step("the guest sees who asks, for what, and what the host will be able to do", async () => {
    await guest.goto(link);
    await expect(guest.getByRole("heading", { name: "Mara Jansen asks for your address" })).toBeVisible();
    await expect(guest.getByText("Wedding invitations")).toBeVisible();
    await expect(guest.getByText("We would like to send you an invitation.")).toBeVisible();
    const terms = guest.locator("dl");
    await expect(terms).toContainText("Street, city, postcode, country");
    await expect(terms).toContainText("Only Mara Jansen, signed in.");
    await expect(terms).toContainText("Read it and copy it");
    // Enough of the host's email to recognise it, never all of it.
    await expect(guest.locator("body")).toContainText(`${mara.email[0]}•••@example.com`);
    await expect(guest.locator("body")).not.toContainText(mara.email);
  });

  await test.step("the guest creates an account and is brought back to the request", async () => {
    await guest.getByRole("link", { name: "Create an account" }).click();
    await guest.getByLabel("Name").fill("Ada Visser");
    await guest.getByLabel("Email").fill(email);
    await guest.getByLabel("Password").fill(PASSWORD);
    await guest.getByRole("button", { name: "Create account" }).click();
    await expect(guest.getByRole("heading", { name: "Confirm your email" })).toBeVisible();
    await guest.getByLabel("Code").fill(await codeFor(email));
    await guest.getByRole("button", { name: "Confirm email" }).click();
    await expect(guest.getByRole("heading", { name: "Mara Jansen asks for your address" })).toBeVisible();
    expect(guest.url()).toBe(link);
  });

  await test.step("the guest stores an address and shares it with the host", async () => {
    await guest.getByRole("button", { name: "Add your address" }).click();
    await addAddressOnPage(guest, { ...HOME, line1: "Prinsengracht 40" });
    await expect(guest.getByRole("radio", { name: /Home/ })).toBeChecked();
    await guest.getByRole("button", { name: "Share with Mara Jansen" }).click();
    await expect(guest.getByRole("status")).toContainText('Shared. Mara Jansen can read "Home".');
  });

  await test.step("the host sees a new answer, without the address until it is opened", async () => {
    await host.reload();
    const row = host.getByRole("row").filter({ hasText: "Wedding invitations" });
    await expect(row).toContainText("1 new");
    await row.getByRole("button", { name: "Wedding invitations" }).click();
    await expect(answerOf(host, "Ada Visser")).toContainText("New");
    await expect(host.locator("body")).not.toContainText("Prinsengracht");
  });

  await test.step("the host opens it: the street, not the phone number", async () => {
    await host.getByRole("button", { name: "Show the address of Ada Visser" }).click();
    const shown = answerOf(host, "Ada Visser").locator("address");
    await expect(shown).toContainText("Prinsengracht 40");
    await expect(shown).toContainText("1015 CS Amsterdam");
    await expect(host.locator("body")).not.toContainText("1234 5678");
    await expect(answerOf(host, "Ada Visser").locator(".status")).toHaveText("Read");
  });

  await test.step("the guest sees who holds the pass, and the host's read in its log", async () => {
    await guest.goto("/dashboard/passes/");
    const row = guest.getByRole("row").filter({ hasText: "Home" });
    await expect(row).toContainText("Held by Mara Jansen");
    await row.getByRole("button", { name: "Home" }).click();
    await expect(passDetail(guest)).toContainText('Your answer to "Wedding invitations".');
    await expect(passDetail(guest)).toContainText("It has no link.");
    await expect(passDetail(guest).getByLabel("Pass link")).toHaveCount(0);
    await expect(passDetail(guest).getByRole("listitem").filter({ hasText: "Mara Jansen" })).toContainText("Read");
  });
});

test("the answer is not a link: nobody but the collector reads it", async () => {
  const mara = await newPerson("Mara Jansen");
  const request = await aRequest(mara);
  const { guest, pass } = await anAnswer(request, "Ada Visser");
  const eve = await newPerson("Eve Other");

  expect((await api("GET", `/api/v1/resolve/${pass.token}`)).status).toBe(401);
  expect((await api("GET", `/api/v1/requests/${request.id}`, { token: eve.token })).status).toBe(404);
  expect((await api("GET", `/api/v1/requests/${request.id}/answers/${pass.id}`, { token: eve.token })).status).toBe(404);
  expect((await api("GET", `/api/v1/requests/${request.id}/export`, { token: eve.token })).status).toBe(404);
  expect((await api("GET", `/api/v1/requests/${request.id}/answers/${pass.id}`, { token: guest.token })).status).toBe(404);

  // The list of answers carries names, never an address.
  const list = await must(200, "GET", `/api/v1/requests/${request.id}`, { token: mara.token });
  expect(JSON.stringify(list)).not.toContain("Keizersgracht");
  expect(list.answers).toMatchObject([{ name: "Ada Visser", state: "new" }]);
});

test("when a guest moves the host is told, and the export has the new address", async ({ world }) => {
  const mara = await newPerson("Mara Jansen");
  const request = await aRequest(mara);
  const ada = await anAnswer(request, "Ada Visser");
  await anAnswer(request, "Bram de Wit", { ...HOME, recipient: "Bram de Wit", line1: "Lange Voorhout 8", post_code: "2514 ED", city: "Den Haag" });
  await must(200, "GET", `/api/v1/requests/${request.id}/answers/${ada.pass.id}`, { token: mara.token });
  await must(200, "PUT", `/api/v1/addresses/${ada.home.id}`, { token: ada.guest.token, body: { line1: "Herengracht 99", post_code: "1017 BS" } });

  const host = await world.browserOf(mara);
  await host.goto("/dashboard/requests/");
  const row = host.getByRole("row").filter({ hasText: "Wedding invitations" });
  await expect(row).toContainText("1 new, 1 changed");
  await row.getByRole("button", { name: "Wedding invitations" }).click();
  await expect(answerOf(host, "Ada Visser").locator(".status")).toHaveText("Changed");
  await expect(answerOf(host, "Bram de Wit").locator(".status")).toHaveText("New");

  const downloading = host.waitForEvent("download");
  await detail(host).getByRole("button", { name: "Export as CSV" }).click();
  const file = await downloading;
  expect(file.suggestedFilename()).toBe("Wedding-invitations.csv");
  const lines = readFileSync(await file.path(), "utf8").trim().split("\n");
  expect(lines).toEqual([
    "Name,Recipient,Address line 1,Address line 2,Postcode,City,State,Country,Phone,Answered",
    expect.stringMatching(/^Ada Visser,Mara Jansen,Herengracht 99,3rd floor,1017 BS,Amsterdam,,NL,,/),
    expect.stringMatching(/^Bram de Wit,Bram de Wit,Lange Voorhout 8,3rd floor,2514 ED,Den Haag,,NL,,/),
  ]);

  // Everything is read now, and each guest finds the export in their own log.
  await expect(answerOf(host, "Ada Visser").locator(".status")).toHaveText("Read");
  await expect(answerOf(host, "Bram de Wit").locator(".status")).toHaveText("Read");
  const log = await must(200, "GET", `/api/v1/shares/${ada.pass.id}/accesses`, { token: ada.guest.token });
  expect(log.map((l: { event: string; reader_name: string }) => [l.event, l.reader_name])).toEqual([["export", "Mara Jansen"], ["resolve", "Mara Jansen"]]);
});

test("a guest withdraws, and the host can no longer read the address", async ({ world }) => {
  const mara = await newPerson("Mara Jansen");
  const request = await aRequest(mara);
  const { guest } = await anAnswer(request, "Ada Visser");
  const host = await world.browserOf(mara);
  const page = await world.browserOf(guest);

  await host.goto("/dashboard/requests/");
  await host.getByRole("button", { name: "Wedding invitations" }).click();
  await expect(host.getByRole("button", { name: "Show the address of Ada Visser" })).toBeVisible();

  await test.step("the guest revokes the pass", async () => {
    await page.goto("/dashboard/passes/");
    await page.getByRole("button", { name: "Home" }).click();
    await passDetail(page).getByRole("button", { name: "Revoke pass" }).click();
    const confirm = page.getByRole("dialog", { name: "Revoke this pass?" });
    await expect(confirm).toContainText("Mara Jansen loses access at once.");
    await confirm.getByRole("button", { name: "Revoke pass" }).click();
    await expect(passDetail(page)).toContainText("Revoked");
  });

  await test.step("the host's open page is refused, and then shows the answer as withdrawn", async () => {
    await host.getByRole("button", { name: "Show the address of Ada Visser" }).click();
    await expect(detail(host).getByRole("alert")).toHaveText("This answer was withdrawn. The address can no longer be read.");
    await expect(answerOf(host, "Ada Visser").locator(".status")).toHaveText("Withdrawn");
    await expect(host.getByRole("button", { name: "Show the address of Ada Visser" })).toHaveCount(0);
    await expect(detail(host).getByRole("button", { name: "Export as CSV" })).toBeDisabled();
    await expect(host.locator("address")).toHaveCount(0);
  });

  await test.step("answering the link again gives the host access again", async () => {
    await page.goto(request.link);
    await page.getByRole("button", { name: "Share with Mara Jansen" }).click();
    await expect(page.getByRole("status")).toContainText("Shared.");
    await host.reload();
    await host.getByRole("button", { name: "Wedding invitations" }).click();
    await expect(host.getByRole("button", { name: "Show the address of Ada Visser" })).toBeVisible();
  });
});

test("a closed request takes no answers and keeps the ones it has; deleting it ends all access", async ({ world }) => {
  const mara = await newPerson("Mara Jansen");
  const request = await aRequest(mara);
  const { guest, pass } = await anAnswer(request, "Ada Visser");
  const late = await newPerson("Late Guest");
  await storeAddress(late);
  const host = await world.browserOf(mara);

  await test.step("the host closes the request", async () => {
    await host.goto("/dashboard/requests/");
    await host.getByRole("button", { name: "Wedding invitations" }).click();
    await detail(host).getByRole("button", { name: "Close request" }).click();
    await host.getByRole("dialog", { name: "Close this request?" }).getByRole("button", { name: "Close request" }).click();
    await expect(detail(host)).toContainText("Closed");
    await expect(detail(host).getByLabel("Link to send")).toHaveCount(0);
  });

  await test.step("a late guest is told, signed in or not", async () => {
    const signedOut = await world.browserOf();
    await signedOut.goto(request.link);
    await expect(signedOut.getByText("This request is closed. It takes no new answers.")).toBeVisible();
    await expect(signedOut.getByRole("link", { name: "Create an account" })).toHaveCount(0);

    const page = await world.browserOf(late);
    await page.goto(request.link);
    await expect(page.getByText("This request is closed. It takes no new answers.")).toBeVisible();
    await expect(page.getByRole("button", { name: /Share/ })).toHaveCount(0);
    const refused = await api("POST", `/api/v1/request-links/${request.token}/answer`, { token: late.token, body: { address_id: "00000000-0000-0000-0000-000000000000" } });
    expect(refused).toMatchObject({ status: 410, body: { error: "this request is closed" } });
  });

  await test.step("the answer given before is still readable", async () => {
    await host.getByRole("button", { name: "Show the address of Ada Visser" }).click();
    await expect(answerOf(host, "Ada Visser").locator("address")).toContainText("Keizersgracht 12");
  });

  await test.step("the host deletes the request: the guest's pass is revoked and keeps its log", async () => {
    await detail(host).getByRole("button", { name: "Delete request" }).click();
    await host.getByRole("dialog", { name: "Delete this request?" }).getByRole("button", { name: "Delete request" }).click();
    await expect(host.getByText("No request yet")).toBeVisible();

    const passes = await must(200, "GET", "/api/v1/shares", { token: guest.token });
    expect(passes).toMatchObject([{ id: pass.id, active: false, held_by: "Mara Jansen" }]);
    expect(await must(200, "GET", `/api/v1/shares/${pass.id}/accesses`, { token: guest.token })).toHaveLength(1);

    const gone = await world.browserOf();
    await gone.goto(request.link);
    await expect(gone.getByRole("heading", { name: "This request no longer exists" })).toBeVisible();
  });
});

test("the limits are the collector's: three open requests and 100 answers each on the free plan", async ({ world }) => {
  const mara = await newPerson("Mara Jansen");
  const request = await aRequest(mara);
  const host = await world.browserOf(mara);

  await test.step("a fourth open request is refused in plain words", async () => {
    await aRequest(mara, "Book club");
    await aRequest(mara, "Christmas cards");
    await host.goto("/dashboard/requests/");
    await expect(host.getByText("Your plan allows 3 open requests with up to 100 answers each.")).toBeVisible();
    await host.getByRole("button", { name: "New request" }).click();
    const dialog = host.getByRole("dialog", { name: "New request" });
    await dialog.getByLabel("What it is for").fill("Club members");
    await dialog.getByRole("button", { name: "Create request" }).click();
    await expect(dialog.getByRole("alert")).toContainText("Your plan has no room for another open request.");
    expect(await must(200, "GET", "/api/v1/requests", { token: mara.token })).toHaveLength(3);
  });

  await test.step("a guest who has used all ten of their own passes can still answer", async () => {
    const guest = await newPerson("Ada Visser");
    const home = await storeAddress(guest);
    for (let i = 0; i < 10; i++) await must(201, "POST", "/api/v1/shares", { token: guest.token, body: { address_id: home.id, access_type: "public" } });
    expect((await api("POST", "/api/v1/shares", { token: guest.token, body: { address_id: home.id, access_type: "public" } })).status).toBe(402);
    await must(200, "POST", `/api/v1/request-links/${request.token}/answer`, { token: guest.token, body: { address_id: home.id } });
    expect((await must(200, "GET", "/api/v1/billing/usage", { token: guest.token })).shares_used).toBe(10);
  });

  await test.step("reads count for the collector, not for the guest", async () => {
    const { guest, pass } = await anAnswer(request, "Bram de Wit");
    await must(200, "GET", `/api/v1/requests/${request.id}/answers/${pass.id}`, { token: mara.token });
    expect((await must(200, "GET", "/api/v1/billing/usage", { token: mara.token })).resolutions_used).toBe(1);
    expect((await must(200, "GET", "/api/v1/billing/usage", { token: guest.token })).resolutions_used).toBe(0);
  });

  await test.step("a paid plan lifts the limit on open requests", async () => {
    await onPlan(mara, "pro");
    await must(201, "POST", "/api/v1/requests", { token: mara.token, body: { title: "Club members" } });
  });
});

test("a guest who is signed in answers with an address they already have", { tag: "@phone" }, async ({ world }) => {
  const mara = await newPerson("Mara Jansen");
  const request = await aRequest(mara, "Book club", { scope: "zone" });
  const guest = await newPerson("Ada Visser");
  await storeAddress(guest, { ...HOME, label: "Office", line1: "Zuidas 1" });
  await storeAddress(guest);
  const page = await world.browserOf(guest);

  await page.goto(request.link);
  await expect(page.getByRole("heading", { name: "Mara Jansen asks for your city and postcode" })).toBeVisible();
  await expect(page.locator("dl")).toContainText("Street, phone");
  await page.getByRole("radio", { name: /Office/ }).check();
  await page.getByRole("button", { name: "Share with Mara Jansen" }).click();
  await expect(page.getByRole("status")).toContainText('Shared. Mara Jansen can read "Office".');
  await expect(alertOn(page)).toHaveCount(0);

  // The host of a zone request never sees the street.
  const list = await must(200, "GET", `/api/v1/requests/${request.id}`, { token: mara.token });
  const read = await must(200, "GET", `/api/v1/requests/${request.id}/answers/${list.answers[0].share_id}`, { token: mara.token });
  expect(read.address).toMatchObject({ city: "Amsterdam", post_code: "1015 CS", country: "NL" });
  expect(read.address.line1 ?? "").toBe("");

  // The guest's own request page tells the host apart from a guest.
  const host = await world.browserOf(mara);
  await host.goto(request.link);
  await expect(host.getByText("This is your own request.")).toBeVisible();
});
