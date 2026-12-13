// Runs in front of the landing pages (run_worker_first in wrangler.toml) and
// sends a visitor who asks for "/" to the page in their language: the one they
// chose before, else the one their browser asks for, else English. Every other
// file is served as it is. An address that names a language is always respected.
import { home, isLocale, LOCALES, type Locale } from "../src/lib/locales.ts";

type Env = { ASSETS: { fetch(request: Request): Promise<Response> } };

const COOKIE = "lang";
/** 400 days, the longest a browser keeps a cookie. */
const MAX_AGE = 400 * 24 * 60 * 60;

/** The language the visitor chose earlier. */
function chosen(request: Request): Locale | undefined {
  for (const pair of (request.headers.get("Cookie") ?? "").split(";")) {
    const [name, value] = pair.trim().split("=");
    if (name === COOKIE && isLocale(value)) return value;
  }
}

/** The first language of the browser, in its order of preference, that we have. A crawler states none and gets English. */
function preferred(request: Request): Locale {
  const wanted = (request.headers.get("Accept-Language") ?? "")
    .split(",")
    .map((part) => {
      const [tag, ...params] = part.trim().toLowerCase().split(";");
      const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      return { language: tag.trim().split("-")[0], q: q ? Number(q.slice(2)) || 0 : 1 };
    })
    .filter(({ q }) => q > 0)
    .sort((a, b) => b.q - a.q);
  return wanted.map(({ language }) => language).find(isLocale) ?? "en";
}

/** Not HttpOnly: the pages of the app read it too, see src/lib/i18n.tsx. */
const keep = (locale: Locale, url: URL) => `${COOKIE}=${locale}; Path=/; Max-Age=${MAX_AGE}; SameSite=Lax${url.protocol === "https:" ? "; Secure" : ""}`;

function redirect(to: string, url: URL, cookie?: string) {
  const headers = new Headers({ Location: to + url.search, "Cache-Control": "no-store" });
  if (cookie) headers.set("Set-Cookie", cookie);
  return new Response(null, { status: 302, headers });
}

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!LOCALES.some((l) => home(l) === url.pathname)) return env.ASSETS.fetch(request);

    // A choice from the language menu: remember it and drop it from the address.
    const choice = url.searchParams.get("lang");
    if (isLocale(choice)) {
      url.searchParams.delete("lang");
      return redirect(home(choice), url, keep(choice, url));
    }
    if (url.pathname !== "/") return env.ASSETS.fetch(request);

    // Each visit renews an earlier choice.
    const earlier = chosen(request);
    const locale = earlier ?? preferred(request);
    const cookie = earlier && keep(earlier, url);
    if (locale !== "en") return redirect(home(locale), url, cookie);
    const page = await env.ASSETS.fetch(request);
    const response = new Response(page.body, page);
    response.headers.append("Vary", "Accept-Language, Cookie");
    if (cookie) response.headers.set("Set-Cookie", cookie);
    return response;
  },
};

export default worker;
