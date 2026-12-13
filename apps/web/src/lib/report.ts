// Reports API calls that fail in the browser to Sentry. A request that is
// blocked (CORS, offline API, a network that cannot reach it) never shows up
// in the API's logs, so without this the only witness is the visitor's
// console. No SDK: one envelope POST to the public DSN, a handful per page.
//
// Nothing about the visitor is sent: no path (it can hold a pass token), no
// query string, no user agent. Only the API route, the failure and the page's
// own route.

// A DSN is public by design: it only lets a browser send events.
const DSN = process.env.NEXT_PUBLIC_SENTRY_DSN ?? "";
const MAX_PER_PAGE = 5;
const sent = new Set<string>();

function endpoint(): string | null {
  const m = /^https:\/\/([^@]+)@([^/]+)\/(\d+)$/.exec(DSN.trim());
  if (!m) return null;
  const [, key, host, project] = m;
  return `https://${host}/api/${project}/envelope/?sentry_key=${key}&sentry_version=7`;
}

function eventId(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

/** Ids and tokens out, so one outage is one issue and no token leaves the page. */
export function routeOf(path: string): string {
  return path
    .split("?")[0]
    .split("/")
    .map((part) => (/^[0-9a-f-]{16,}$/i.test(part) || /^[A-Za-z0-9_-]{12,}$/.test(part) ? ":id" : part))
    .join("/");
}

export function reportApiFailure(opts: {
  path: string;
  method: string;
  /** "network" when fetch threw, else the HTTP status. */
  failure: "network" | number;
}): void {
  if (typeof window === "undefined") return;
  // A visitor who is offline is not an outage.
  if (opts.failure === "network" && navigator.onLine === false) return;
  if (window.location.hostname !== "addrpass.com") return;
  const url = endpoint();
  if (!url) return;
  const route = routeOf(opts.path);
  const key = `${opts.method} ${route} ${opts.failure}`;
  if (sent.has(key) || sent.size >= MAX_PER_PAGE) return;
  sent.add(key);
  const id = eventId();
  const event = {
    event_id: id,
    timestamp: Date.now() / 1000,
    platform: "javascript",
    level: "error",
    environment: "production",
    message: { formatted: `API call failed in the browser: ${key}` },
    fingerprint: ["api-failure", opts.method, route, String(opts.failure)],
    tags: { surface: "web", endpoint: route, failure: String(opts.failure) },
    extra: { page: window.location.pathname },
  };
  const body =
    JSON.stringify({ event_id: id, sent_at: new Date().toISOString() }) +
    "\n" +
    JSON.stringify({ type: "event" }) +
    "\n" +
    JSON.stringify(event);
  try {
    void fetch(url, { method: "POST", body, keepalive: true }).catch(() => {});
  } catch {
    // Reporting must never break the page.
  }
}
