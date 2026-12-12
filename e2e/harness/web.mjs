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
import { fileURLToPath } from "node:url";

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

function send(res, status, file) {
  res.writeHead(status, {
    "Content-Type": TYPES[extname(file)] || "application/octet-stream",
    "Content-Length": statSync(file).size,
    "Cache-Control": "no-store",
  });
  createReadStream(file).pipe(res);
}

createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  let path;
  try {
    path = normalize(decodeURIComponent(url.pathname));
  } catch {
    path = "/";
  }
  const target = join(root, path);
  if (!target.startsWith(root)) {
    res.writeHead(400).end();
    return;
  }
  if (path.endsWith("/")) {
    if (isFile(join(target, "index.html"))) return send(res, 200, join(target, "index.html"));
  } else if (isFile(target)) {
    return send(res, 200, target);
  } else if (isFile(join(target, "index.html"))) {
    res.writeHead(307, { Location: `${url.pathname}/${url.search}` }).end();
    return;
  }
  if (notFoundPage && isFile(join(root, "404.html"))) return send(res, 404, join(root, "404.html"));
  res.writeHead(404).end();
}).listen(port, "localhost", () => console.log(`web: serving ${distDir} on http://localhost:${port}`));
