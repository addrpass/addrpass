// Writes each article of the blog as a plain HTML page for Substack:
// open the file in a browser, select all, copy, and paste into the Substack
// editor. Headings, lists and links survive the paste.
//
//   node scripts/substack.mjs            → build/substack/*.html
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inline, POSTS } from "../src/lib/blog.ts";

const SITE = "https://addrpass.com";
const out = join(dirname(fileURLToPath(import.meta.url)), "..", "build", "substack");
mkdirSync(out, { recursive: true });

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const abs = (href) => (href.startsWith("/") ? SITE + href : href);
// A reference is a small number that links straight to the source: Substack keeps links, not anchors.
const text = (s, sources) =>
  inline(s)
    .map((part) => {
      if (typeof part === "string") return esc(part);
      if ("ref" in part) return `<sup><a href="${esc(sources[part.ref - 1].href)}">[${part.ref}]</a></sup>`;
      return `<a href="${esc(abs(part.href))}">${esc(part.label)}</a>`;
    })
    .join("");

function block(b, sources) {
  const t = (s) => text(s, sources);
  if ("h" in b) return `<h2>${esc(b.h)}</h2>`;
  if ("p" in b) return `<p>${t(b.p)}</p>`;
  if ("ul" in b) return `<ul>\n${b.ul.map((i) => `  <li>${t(i)}</li>`).join("\n")}\n</ul>`;
  if ("code" in b) return `<p><strong>${esc(b.title)}</strong></p>\n<pre><code>${esc(b.code)}</code></pre>`;
  // Substack has no tables: each row becomes a list item, with the column titles in front of the cells.
  const rows = b.table.map(([name, ...cells]) => {
    const said = cells.map((c, i) => (b.head && cells.length > 1 ? `<em>${esc(b.head[i + 1])}:</em> ${t(c)}` : t(c))).join(" ");
    return `  <li><strong>${t(name)}.</strong> ${said}</li>`;
  });
  return `<ul>\n${rows.join("\n")}\n</ul>`;
}

// The closing section of the site would arrive five times in the same inbox: on Substack it is one line.
const body = (p) => {
  const about = p.body.findIndex((b) => "h" in b && b.h === "About AddrPass");
  return about < 0 ? p.body : p.body.slice(0, about);
};

POSTS.forEach((p, n) => {
  const url = `${SITE}/blog/${p.slug}/`;
  const html = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>${esc(p.title)}</title>
<style>
  body { max-width: 680px; margin: 40px auto; padding: 0 20px; font: 18px/1.6 Georgia, serif; color: #1b1440; }
  h1 { font: 800 34px/1.15 system-ui, sans-serif; } h2 { font: 700 22px/1.3 system-ui, sans-serif; margin-top: 1.8em; }
  .meta { font: 13px system-ui, sans-serif; color: #65646e; border: 1px dashed #c9c4d8; padding: 10px 14px; border-radius: 8px; }
  a { color: #4a3e8a; }
</style>
<p class="meta">Substack fields, not part of the post.<br>
<strong>Title:</strong> ${esc(p.title)}<br>
<strong>Subtitle:</strong> ${esc(p.subtitle ?? p.summary)}<br>
Copy from the line below to the end.</p>
<hr>
${body(p).map((b) => block(b, p.sources)).join("\n")}
<h2>References</h2>
<ol>
${p.sources.map((s) => `  <li><a href="${esc(s.href)}">${esc(s.label)}</a></li>`).join("\n")}
</ol>
<hr>
<p><em><a href="${SITE}/">AddrPass</a> is open source and free for individuals. This article first appeared on the <a href="${url}">AddrPass blog</a>.</em></p>
</html>
`;
  const file = join(out, `${n + 1}-${p.slug}.html`);
  writeFileSync(file, html);
  console.log(file);
});
