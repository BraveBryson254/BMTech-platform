// Resolves the app's "@/..." imports and extensionless relative imports to TypeScript files,
// and stubs "server-only", so CLI scripts can reuse server code under plain Node.
import { existsSync, statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const SRC = new URL("../../src/", import.meta.url);
const EXT = [".ts", ".tsx", "/index.ts"];

function withExt(url) {
  const p = fileURLToPath(url);
  if (existsSync(p) && statSync(p).isFile()) return url;
  for (const e of EXT) if (existsSync(p + e)) return pathToFileURL(p + e).href;
  return null;
}

export async function resolve(spec, ctx, next) {
  if (spec === "server-only") return { url: "data:text/javascript,", shortCircuit: true };
  if (spec.startsWith("@/")) {
    const hit = withExt(new URL(spec.slice(2), SRC).href);
    if (hit) return { url: hit, shortCircuit: true };
  }
  if ((spec.startsWith("./") || spec.startsWith("../")) && ctx.parentURL?.startsWith("file:")) {
    const hit = withExt(new URL(spec, ctx.parentURL).href);
    if (hit) return { url: hit, shortCircuit: true };
  }
  try {
    return await next(spec, ctx);
  } catch (err) {
    // Packages without an exports map (e.g. next/headers) need the .js suffix under ESM.
    if (err?.code === "ERR_MODULE_NOT_FOUND" && !spec.startsWith(".") && !spec.endsWith(".js")) return next(`${spec}.js`, ctx);
    throw err;
  }
}
