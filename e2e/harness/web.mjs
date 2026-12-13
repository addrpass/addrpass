// Builds the website against the local API, then serves the static export the
// way the production host (Cloudflare Workers static assets) serves it:
// a directory with an index.html answers at its path with a trailing slash,
// and the same path without the slash is redirected to it. A file is sent
// whole, with its length: like that host, this server does not serve byte
// ranges, so a page that jumps inside a sound cannot count on them.
//
// The build goes to apps/web/build/e2e, so apps/web/out, the directory that is
// deployed, is never replaced by a copy that talks to localhost.
import { spawnSync } from "node:child_process";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import worker from "../../apps/web/worker/index.ts";

const webDir = resolve(fileURLToPath(new URL("../../apps/web", import.meta.url)));
const distDir = "build/e2e";
const root = join(webDir, distDir);
const port = Number(process.env.PORT || 4310);
const apiURL = process.env.API_URL || "http://localhost:4311";

if (process.env.E2E_SKIP_BUILD && existsSync(join(root, "index.html"))) {
  console.log("web: using the existing build (E2E_SKIP_BUILD is set)");
} else {
  console.log(`web: building the site against ${apiURL}`);
  const built = spawnSync("npx", ["next", "build"], {
    cwd: webDir,
    stdio: "inherit",
    env: { ...process.env, NEXT_DIST_DIR: distDir, NEXT_PUBLIC_API_URL: apiURL, NEXT_TELEMETRY_DISABLED: "1" },
  });
  if (built.status !== 0) process.exit(built.status ?? 1);
}

// The production host shows 404.html for an unknown path only when the hosting
// settings ask for it. This server follows the same settings file.
const wrangler = readFileSync(join(webDir, "wrangler.toml"), "utf8");
const notFoundPage = /^\s*not_found_handling\s*=\s*"404-page"/m.test(wrangler);
// The paths that go through the website's worker, which picks the language.
const workerFirst = JSON.parse(wrangler.match(/^\s*run_worker_first\s*=\s*(\[.*\])/m)[1]);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".vtt": "text/vtt",
};

const isFile = (p) => existsSync(p) && statSync(p).isFile();

const file = (status, path) =>
  new Response(Readable.toWeb(createReadStream(path)), {
    status,
    headers: {
      "Content-Type": TYPES[extname(path)] || "application/octet-stream",
      "Content-Length": String(statSync(path).size),
      "Cache-Control": "no-store",
    },
  });

/** The static files, as the host answers for them. */
function assets(request) {
  const url = new URL(request.url);
  let path;
  try {
    path = normalize(decodeURIComponent(url.pathname));
  } catch {
    path = "/";
  }
  const target = join(root, path);
  if (!target.startsWith(root)) {
    return new Response(null, { status: 400 });
  }
  if (path.endsWith("/")) {
    if (isFile(join(target, "index.html"))) return file(200, join(target, "index.html"));
  } else if (isFile(target)) {
    return file(200, target);
  } else if (isFile(join(target, "index.html"))) {
    return new Response(null, { status: 307, headers: { Location: `${url.pathname}/${url.search}` } });
  }
  if (notFoundPage && isFile(join(root, "404.html"))) return file(404, join(root, "404.html"));
  return new Response(null, { status: 404 });
}

createServer(async (req, res) => {
  const request = new Request(new URL(req.url, `http://localhost:${port}`), { method: req.method, headers: req.headers });
  const { pathname } = new URL(request.url);
  const answer = workerFirst.includes(pathname)
    ? await worker.fetch(request, { ASSETS: { fetch: async (r) => assets(r) } })
    : assets(request);
  res.writeHead(answer.status, Object.fromEntries(answer.headers));
  if (answer.body && req.method !== "HEAD") Readable.fromWeb(answer.body).on("error", () => res.destroy()).pipe(res);
  else res.end();
}).listen(port, "localhost", () => console.log(`web: serving ${distDir} on http://localhost:${port}`));
