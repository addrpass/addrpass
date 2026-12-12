// A stand-in for a retailer's own website and server.
//
// It is what a shop would build on top of AddrPass: a checkout page with a
// consent button, a return address that receives the one-time code, and a
// server that exchanges the code and reads the pass with the published SDK.
// Only the shop is invented. The consent screen, the API and the SDK are real.
import { randomBytes } from "node:crypto";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { AddrPassClient, type Address, type ShareScope } from "@addrpass/sdk";
import { API_URL, WEB_URL } from "./env";

export type Credentials = { clientId: string; clientSecret: string };

export type Order = {
  /** The shop's own reference for the order. It travels through consent as the OAuth state. */
  reference: string;
  asked: ShareScope;
  status: "awaiting consent" | "confirmed" | "declined" | "failed";
  /** The pass token: the only thing the shop keeps with the order. */
  shipTo?: string;
  /** The scope the shopper approved. */
  scope?: ShareScope;
  /** What the shop could read when the order was confirmed. */
  seen?: Partial<Address>;
  error?: string;
};

const FIELDS = ["recipient", "line1", "line2", "post_code", "city", "state", "country", "phone"] as const;

/** The React checkout page, bundled once per run. */
let reactBundle: Promise<string> | null = null;
function bundleReactCheckout() {
  reactBundle ??= build({
    entryPoints: [fileURLToPath(new URL("./react-checkout.tsx", import.meta.url))],
    bundle: true,
    write: false,
    format: "iife",
    platform: "browser",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    // The SDK is linked from packages/sdk-js; React is installed here.
    nodePaths: [fileURLToPath(new URL("../node_modules", import.meta.url))],
    logLevel: "silent",
  }).then((out) => out.outputFiles[0].text);
  return reactBundle;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export class Shop {
  readonly orders: Order[] = [];
  /** Server-to-server access with the shop's API key, as its back office would use days later. */
  backOffice!: AddrPassClient;
  /** Set by a test to use a reference with awkward characters for the next order. */
  nextReference: string | null = null;
  private app!: Credentials;

  private constructor(
    readonly name: string,
    private server: Server,
    readonly url: string,
  ) {}

  /** The return address the shop registers with its sign-in app. */
  get redirectUri() {
    return `${this.url}/addrpass/callback`;
  }

  /** Starts the shop's site. Its address is needed before the sign-in app can be registered. */
  static async open(name: string): Promise<Shop> {
    const server = createServer();
    await new Promise<void>((done) => server.listen(0, "localhost", done));
    const shop = new Shop(name, server, `http://localhost:${(server.address() as AddressInfo).port}`);
    server.on("request", (req, res) => {
      shop.handle(new URL(req.url ?? "/", shop.url), res).catch((err) => {
        res.writeHead(500, { "Content-Type": "text/plain" }).end(String(err));
      });
    });
    return shop;
  }

  /** Gives the shop the credentials it received when it registered. */
  connect(app: Credentials, key: Credentials) {
    this.app = app;
    this.backOffice = new AddrPassClient({ baseURL: API_URL, ...key });
  }

  async close() {
    this.server.closeAllConnections();
    await new Promise((done) => this.server.close(done));
  }

  order(reference: string) {
    return this.orders.find((o) => o.reference === reference);
  }

  get lastOrder(): Order {
    return this.orders[this.orders.length - 1];
  }

  /** The consent address the shop sends a customer to. */
  consentURL(order: Order) {
    const q = new URLSearchParams({ client_id: this.app.clientId, redirect_uri: this.redirectUri, scope: order.asked, state: order.reference });
    return `${WEB_URL}/authorize/?${q}`;
  }

  private page(res: ServerResponse, status: number, body: string) {
    res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(this.name)}</title></head><body><main>${body}</main></body></html>`);
  }

  private async handle(url: URL, res: ServerResponse) {
    if (url.pathname === "/checkout") return this.checkout(url, res);
    if (url.pathname === "/addrpass/callback") return this.callback(url, res);
    if (url.pathname === "/checkout-react") return this.reactCheckout(res);
    if (url.pathname === "/react-checkout.js") {
      res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" });
      return void res.end(await bundleReactCheckout());
    }
    this.page(res, 404, "<h1>Not found</h1>");
  }

  /** The checkout page. Each visit starts one order. */
  private checkout(url: URL, res: ServerResponse) {
    const asked = (url.searchParams.get("ask") ?? "delivery") as ShareScope;
    const order: Order = { reference: this.nextReference ?? `order-${randomBytes(8).toString("hex")}`, asked, status: "awaiting consent" };
    this.nextReference = null;
    this.orders.push(order);
    const consent = this.consentURL(order);
    this.page(
      res,
      200,
      `<h1>${esc(this.name)}</h1>
       <p>Basket: 1 × Trail tent, € 189.00</p>
       <h2>Delivery</h2>
       <p><a href="${esc(consent)}">Deliver with AddrPass</a></p>
       <p><button type="button" id="popup">Deliver with AddrPass in a pop-up</button></p>
       <script>
         document.getElementById("popup").addEventListener("click", function () {
           window.open(${JSON.stringify(consent)}, "addrpass_consent", "width=600,height=700");
           window.addEventListener("message", function reply(e) {
             if (e.origin !== ${JSON.stringify(WEB_URL)}) return;
             window.removeEventListener("message", reply);
             location.href = "/addrpass/callback?" + new URLSearchParams(e.data);
           });
         });
       </script>`,
    );
  }

  /** A checkout page built with the SDK's React button, as its guide shows. */
  private reactCheckout(res: ServerResponse) {
    const settings = { ...this.app, redirectUri: this.redirectUri, appURL: WEB_URL, apiURL: API_URL };
    this.page(
      res,
      200,
      `<h1>${esc(this.name)}</h1>
       <p>Basket: 1 × Trail tent, € 189.00</p>
       <h2>Delivery</h2>
       <div id="root"></div>
       <script>window.SHOP = ${JSON.stringify(settings)};</script>
       <script src="/react-checkout.js"></script>`,
    );
  }

  /** The return address. The customer arrives here with a one-time code, or with a refusal. */
  private async callback(url: URL, res: ServerResponse) {
    // The reply must belong to an order this shop started: the state check.
    const order = this.order(url.searchParams.get("state") ?? "");
    if (!order || order.status !== "awaiting consent") {
      return this.page(res, 400, `<h1>This reply does not belong to an open order</h1>`);
    }
    if (url.searchParams.get("error")) {
      order.status = "declined";
      return this.page(res, 200, `<h1>Address not shared</h1><p>You declined the request. Enter a delivery address by hand to continue.</p>`);
    }
    try {
      // One client per checkout: the SDK keeps the token of the last exchange.
      const client = new AddrPassClient({ baseURL: API_URL, ...this.app });
      const pass = await client.exchangeCode(url.searchParams.get("code") ?? "", this.redirectUri);
      const read = await client.resolve(pass.share_token);
      order.status = "confirmed";
      order.shipTo = pass.share_token;
      order.scope = pass.scope as ShareScope;
      order.seen = read.address;
    } catch (err) {
      order.status = "failed";
      order.error = err instanceof Error ? err.message : String(err);
      return this.page(res, 502, `<h1>The address could not be confirmed</h1><p role="alert">${esc(order.error)}</p>`);
    }
    const seen = order.seen as Record<string, string | undefined>;
    const rows = FIELDS.filter((f) => seen[f])
      .map((f) => `<dt>${f}</dt><dd data-field="${f}">${esc(String(seen[f]))}</dd>`)
      .join("");
    this.page(
      res,
      200,
      `<h1>Order confirmed</h1>
       <p>Order <code>${esc(order.reference)}</code></p>
       <h2>What ${esc(this.name)} can read</h2>
       <dl aria-label="Readable address">${rows}</dl>
       <h2>What ${esc(this.name)} stores</h2>
       <p>ship_to: <code>${esc(order.shipTo ?? "")}</code></p>`,
    );
  }
}
