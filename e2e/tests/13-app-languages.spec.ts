// The app in other languages: the dashboard, and the pages around signing in,
// answering a request and reading a pass. The English texts are the keys of
// the translations (apps/web/src/lib/words), so these tests read them there.
import deFile from "../../apps/web/src/lib/words/de";
import esFile from "../../apps/web/src/lib/words/es";
import frFile from "../../apps/web/src/lib/words/fr";
import nlFile from "../../apps/web/src/lib/words/nl";
import { anOrder, expect, issuePass, must, newPerson, passLink, PASSWORD, storeAddress, test, WEB_URL, type Page } from "./support";

type Words = Record<string, string>;
// The web app is not an ES module package, so Node wraps the default export once more.
const wordsOf = (file: unknown) => ((file as { default?: Words }).default ?? file) as Words;
const [nl, de, fr, es] = [nlFile, deFile, frFile, esFile].map(wordsOf);
const WORDS: Record<string, Words> = { nl, de, fr, es };

test("every translation keeps the placeholders of the English text", () => {
  const holes = (text: string) => [...new Set(text.match(/\{\w+\}/g))].sort();
  expect(Object.keys(nl).length).toBeGreaterThan(500);
  for (const [lang, words] of Object.entries(WORDS))
    for (const [key, text] of Object.entries(words)) expect([lang, key, holes(text)]).toEqual([lang, key, holes(key)]);
});

/** Texts on the page that are still English although there are words for them. "Business" is also the name of a plan. */
const english = (page: Page, words: Record<string, string>) =>
  page.evaluate((known) => {
    const seen: string[] = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) if (!walk.currentNode.parentElement?.closest("script, style, address")) seen.push(walk.currentNode.textContent!.trim());
    for (const el of Array.from(document.querySelectorAll("[aria-label], [placeholder], [alt]"))) for (const a of ["aria-label", "placeholder", "alt"]) seen.push(el.getAttribute(a) ?? "");
    return seen.filter((text) => known.includes(text));
  }, Object.entries(words).filter(([key, text]) => key !== text && key !== "Business" && !Object.values(words).includes(key)).map(([key]) => key));

for (const [lang, words] of Object.entries(WORDS)) {
  test.describe(`a visitor whose browser asks for ${lang}`, () => {
    test.use({ locale: lang });

    test(`finds every page of the app in ${lang}, and it fits the screen`, { tag: "@phone" }, async ({ world }) => {
      const visitor = await world.browserOf();
      const { tulip } = await anOrder(world);
      const owner = await newPerson("Iris Bakker");
      const home = await storeAddress(owner, { label: "Grachtenhuis", line1: "Keizersgracht 12", post_code: "1015 CS", city: "Amsterdam", country: "NL" });
      const pass = await issuePass(owner, home.id);
      const { request } = await must<{ request: { token: string } }>(201, "POST", "/api/v1/requests", { token: owner.token, body: { title: "Bruiloft", note: "", scope: "delivery" } });

      const check = async (page: Page, path: string) => {
        await page.goto(path);
        await expect(page.locator("html")).toHaveAttribute("lang", lang);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await page.waitForLoadState("networkidle");
        expect([path, await english(page, words)]).toEqual([path, []]);
        expect([path, await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)]).toEqual([path, 0]);
      };
      for (const path of ["/login/", "/register/", "/forgot/", "/resolve/", "/request/", passLink(pass.token), `${WEB_URL}/request/?t=${request.token}`]) await check(visitor, path);

      const mine = await world.browserOf(owner);
      for (const path of ["", "addresses/", `passes/?pass=${pass.id}`, "requests/", "activity/", "account/", "business/", "business/keys/", "business/webhooks/"]) await check(mine, `/dashboard/${path}`);
      const shop = await world.browserOf(tulip.owner);
      for (const path of ["business/", "business/keys/", "business/apps/", "business/deliveries/"]) await check(shop, `/dashboard/${path}`);
    });
  });
}

test.describe("the language of the app", () => {
  test.use({ locale: "nl-NL" });

  test("follows the browser, and a choice made in the app holds everywhere", async ({ world }) => {
    const person = await newPerson("Mara Jansen");
    const page = await world.browserOf();
    await page.goto("/login/");
    await page.getByLabel(nl["Email"]).fill(person.email);
    await page.getByLabel(nl["Password"]).fill("not the password");
    await page.getByRole("button", { name: nl["Sign in"] }).click();
    await expect(page.getByRole("main").getByRole("alert")).toHaveText(nl["invalid email or password"]);

    // Changing the language keeps what was typed.
    await page.getByLabel(nl["Language"]).selectOption("de");
    await expect(page.getByRole("heading", { name: de["Sign in"] })).toBeVisible();
    await expect(page.getByLabel(de["Email"])).toHaveValue(person.email);
    await page.getByLabel(de["Password"]).fill(PASSWORD);
    await page.getByRole("button", { name: de["Sign in"] }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Willkommen, Mara" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Willkommen, Mara" })).toBeVisible();
    await page.goto("/");
    await expect(page).toHaveURL(/\/de\/$/);

    // English is a choice like the others.
    await page.goto("/dashboard/");
    await page.getByRole("complementary").getByLabel(de["Language"]).selectOption("en");
    await expect(page.getByRole("heading", { level: 1, name: "Welcome, Mara" })).toBeVisible();
    await page.goto("/");
    await expect(page).toHaveURL(/:\d+\/$/);
  });

  test("is the one chosen on the landing page", async ({ world }) => {
    const page = await world.browserOf();
    await page.goto("/");
    await page.getByRole("contentinfo").getByRole("link", { name: "Français", exact: true }).click();
    await expect(page).toHaveURL(/\/fr\/$/);
    await page.goto("/register/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(fr["Create an account"]);
  });
});
