/**
 * Turns `STATIC_PREVIEW=1 next build` output (out/) into a self-contained review copy
 * in preview/ that works under any URL prefix:
 * - every route becomes a top-level <route>.html, so one relative base works everywhere;
 * - /_next/ becomes ./n/ and /images/ becomes ./images/;
 * - internal links navigate as plain documents, and router prefetches (RSC fetches,
 *   which need a server) are parked so they never resolve.
 *   Any same-origin fetch outside the preview folder is parked the same way.
 * Review builds only: production deploys use `next build` unchanged.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const SRC = "out";
const DEST = "preview";
const SKIP = new Set(["404", "_not-found"]);

if (!existsSync(SRC)) throw new Error("Run `npm run preview:static` first.");
rmSync(DEST, { recursive: true, force: true });
mkdirSync(DEST);

const routes = readdirSync(SRC).filter(
  (d) => !SKIP.has(d) && !d.startsWith("_") && existsSync(join(SRC, d, "index.html")),
);
const pageFor = (path) => {
  const slug = path.replace(/^\/|\/$/g, "");
  return slug === "" ? "./index.html" : routes.includes(slug) ? `./${slug}.html` : null;
};

/** Capture-phase handler: runs before React/Next so links load the flat page instead. */
const NAV_SCRIPT = `<script>var f=fetch,d=location.href.replace(/[^/]*$/,"");window.fetch=function(u,o){var x=new URL(u instanceof Request?u.url:String(u),location.href).href;return x.indexOf(location.origin)===0&&(x.indexOf(d)!==0||/_rsc=|__next\\./.test(x))?new Promise(function(){}):f.apply(this,arguments)};addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a[href]");if(!a||e.button||e.metaKey||e.ctrlKey||e.shiftKey)return;var h=a.getAttribute("href");if(!/^\\.\\/[\\w-]+\\.html(#|$)/.test(h))return;e.preventDefault();e.stopImmediatePropagation();location.href=h},true)</script>`;

const rewrite = (html) =>
  html
    .replaceAll("/_next/", "./n/")
    .replace(/(["\s])\/(images|brand)\//g, "$1./$2/")
    .replace(/"\/(favicon\.ico|icon\.png|apple-icon\.png|opengraph-image\.png)/g, '"./$1')
    .replace(/href="(\/[^"#]*)(#[^"]*)?"/g, (all, path, hash = "") => {
      const page = pageFor(path);
      return page ? `href="${page}${hash}"` : all;
    })
    .replace("<head>", `<head>${NAV_SCRIPT}`);

writeFileSync(join(DEST, "index.html"), rewrite(readFileSync(join(SRC, "index.html"), "utf8")));
for (const r of routes) {
  writeFileSync(join(DEST, `${r}.html`), rewrite(readFileSync(join(SRC, r, "index.html"), "utf8")));
}

cpSync(join(SRC, "_next"), join(DEST, "n"), { recursive: true });
for (const asset of ["images", "brand", "favicon.ico", "icon.png", "apple-icon.png", "opengraph-image.png"]) {
  if (existsSync(join(SRC, asset))) cpSync(join(SRC, asset), join(DEST, asset), { recursive: true });
}

// Build manifests are only used by the server router; "_" names are also reserved by the host.
for (const d of readdirSync(join(DEST, "n", "static"))) {
  if (!["chunks", "media"].includes(d)) rmSync(join(DEST, "n", "static", d), { recursive: true });
}

// The Turbopack runtime holds the chunk base path.
const chunks = join(DEST, "n", "static", "chunks");
for (const f of readdirSync(chunks).filter((f) => f.endsWith(".js"))) {
  const p = join(chunks, f);
  const js = readFileSync(p, "utf8");
  if (js.includes('"/_next/')) writeFileSync(p, js.replaceAll('"/_next/', '"./n/'));
}

const count = (dir) =>
  readdirSync(dir).reduce((n, f) => n + (statSync(join(dir, f)).isDirectory() ? count(join(dir, f)) : 1), 0);
console.log(`preview/: ${routes.length + 1} pages, ${count(DEST)} files`);
