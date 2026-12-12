// A stand-in for the endpoint a webhook subscriber runs: it records every call
// and can check the signature the way the documentation tells a subscriber to.
import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export type Call = {
  /** Value of the X-AddrPass-Event header. */
  event: string;
  /** Value of the X-AddrPass-Signature header. */
  signature: string;
  /** The body exactly as it arrived: the signature covers these bytes. */
  raw: string;
  body: Record<string, any>;
};

export class Inbox {
  readonly calls: Call[] = [];

  private constructor(
    private server: Server,
    readonly url: string,
  ) {}

  static async open(): Promise<Inbox> {
    const server = createServer();
    await new Promise<void>((done) => server.listen(0, "localhost", done));
    const inbox = new Inbox(server, `http://localhost:${(server.address() as AddressInfo).port}/hooks/addrpass`);
    server.on("request", (req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        let body: Record<string, any> = {};
        try {
          body = JSON.parse(raw);
        } catch {
          /* kept as raw text */
        }
        inbox.calls.push({ event: String(req.headers["x-addrpass-event"] ?? ""), signature: String(req.headers["x-addrpass-signature"] ?? ""), raw, body });
        res.writeHead(200).end("ok");
      });
    });
    return inbox;
  }

  async close() {
    this.server.closeAllConnections();
    await new Promise((done) => this.server.close(done));
  }

  /** True when the call was signed with this secret: HMAC-SHA256 of the body, as "sha256=<hex>". */
  static signedWith(secret: string, call: Call) {
    const expected = Buffer.from("sha256=" + createHmac("sha256", secret).update(call.raw).digest("hex"));
    const got = Buffer.from(call.signature);
    return expected.length === got.length && timingSafeEqual(expected, got);
  }

  /** Waits until a call of this kind has arrived and returns the calls of that kind. */
  async received(event: string, count = 1, timeoutMs = 8000): Promise<Call[]> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const found = this.calls.filter((c) => c.event === event);
      if (found.length >= count) return found;
      if (Date.now() > deadline) {
        throw new Error(`expected ${count} "${event}" webhook call(s), got ${found.length} (all calls: ${this.calls.map((c) => c.event).join(", ") || "none"})`);
      }
      await new Promise((r) => setTimeout(r, 100));
    }
  }
}
