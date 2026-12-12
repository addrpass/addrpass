// The published SDK, used the way its guide shows. The journeys already run
// every call of a business through it; this file covers the rest of its surface.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { AddrPassClient, PIN_HEADER } from "@addrpass/sdk";
import { API_URL, HOME, anOrder, download, expect, issuePass, newPerson, readQR, refusal, storeAddress, test, withRateLimits } from "./support";

const here = fileURLToPath(new URL("..", import.meta.url));
const anyone = () => new AddrPassClient({ baseURL: API_URL });

test("the package loads by import in plain Node, as its guide shows", () => {
  const program = `import { AddrPassClient, PIN_HEADER } from "@addrpass/sdk"; console.log(typeof AddrPassClient, PIN_HEADER);`;
  const out = execFileSync(process.execPath, ["--input-type=module", "-e", program], { cwd: here, encoding: "utf8" });
  expect(out.trim()).toBe("function X-AddrPass-Pin");
  expect(PIN_HEADER).toBe("X-AddrPass-Pin");
});

test("a person manages their addresses and passes with their own token", async () => {
  const mara = await newPerson();
  const me = new AddrPassClient({ baseURL: API_URL, apiKey: mara.token });

  const home = await me.createAddress(HOME);
  expect(await me.listAddresses()).toHaveLength(1);
  await me.updateAddress(home.id, { ...HOME, line1: "Prinsengracht 7" });
  expect((await me.getAddress(home.id)).line1).toBe("Prinsengracht 7");

  const { share } = await me.createShare({ address_id: home.id, scope: "zone" });
  expect((await me.listShares()).map((s) => s.id)).toEqual([share.id]);

  const read = await anyone().resolve(share.token);
  expect(read.scope).toBe("zone");
  expect(read.address).toMatchObject({ city: "Amsterdam", post_code: "1015 CS", country: "NL" });
  expect(read.address.line1 ?? "").toBe("");
  expect(await me.getAccessLogs(share.id)).toHaveLength(1);

  await test.step("the QR address the SDK gives is an image of that pass", async () => {
    expect(readQR(await download(me.qrCodeURL(share.token)))).toContain(share.token);
  });

  await me.revokeShare(share.id);
  await expect(anyone().resolve(share.token)).rejects.toMatchObject(refusal(410, "share has been revoked"));
  await me.deleteShare(share.id);
  await expect(anyone().resolve(share.token)).rejects.toMatchObject(refusal(404, "share not found"));
  await me.deleteAddress(home.id);
  expect(await me.listAddresses()).toEqual([]);
});

test("a pass with a PIN is read by giving the PIN", async () => {
  const mara = await newPerson();
  const home = await storeAddress(mara);
  const pass = await issuePass(mara, home.id, { pin: "4821" });

  await expect(anyone().resolve(pass.token)).rejects.toMatchObject(refusal(403, "invalid pin"));
  await expect(anyone().resolve(pass.token, "0000")).rejects.toMatchObject(refusal(403, "invalid pin"));
  expect((await anyone().resolve(pass.token, "4821")).address.line1).toBe("Keizersgracht 12");
  expect((await anyone().resolve(pass.token, { pin: "4821" })).address.city).toBe("Amsterdam");
});

test("a refusal reaches the caller as an Error with the status and the API's own words", async ({ world }) => {
  const { passToken } = await anOrder(world);
  // A business-only pass, read without credentials and with wrong ones.
  await expect(anyone().resolve(passToken)).rejects.toMatchObject(refusal(401, "this share requires business authentication"));
  const wrong = new AddrPassClient({ baseURL: API_URL, clientId: "ap_nobody", clientSecret: "aps_nothing" });
  const failure = await wrong.resolve(passToken).catch((err) => err);
  expect(failure).toBeInstanceOf(Error);
  expect(failure).toMatchObject(refusal(401, "invalid client credentials"));
});

test("a server signs in once and keeps its token for the reads that follow", async ({ world }) => {
  const { tulip, passToken } = await anOrder(world);
  // With the limits on, a server that signed in for every read would be stopped at the eleventh.
  await withRateLimits(async () => {
    const server = new AddrPassClient({ baseURL: API_URL, ...tulip.key });
    for (let i = 1; i <= 15; i++) expect((await server.resolve(passToken)).scope, `read ${i}`).toBe("delivery");
  });
});

test("the consent address for addrpass.com carries the app, the return address, the scope and the order", () => {
  const client = new AddrPassClient({ clientId: "ap_demo", clientSecret: "aps_demo" });
  const url = new URL(client.getAuthorizationURL({ redirectUri: "https://shop.example/addrpass/callback", scope: "zone", state: "order 12/3&x=1" }));
  expect(url.origin + url.pathname).toBe("https://addrpass.com/authorize");
  expect(Object.fromEntries(url.searchParams)).toEqual({
    client_id: "ap_demo",
    redirect_uri: "https://shop.example/addrpass/callback",
    scope: "zone",
    state: "order 12/3&x=1",
  });
});
