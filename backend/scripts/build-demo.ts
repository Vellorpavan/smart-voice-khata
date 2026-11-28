/**
 * Builds the browser demo into docs/ for GitHub Pages.
 *
 *   bun run demo:build
 *
 * The demo imports the real kernel from backend/src/ledger, so this bundle is
 * the same money logic that runs on the server — not a reimplementation.
 *
 * Safety: the bundle is built into a temp directory and verified before
 * docs/ is touched. A failed build can never destroy the published site.
 */

import { cp, mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";

const root = new URL("../../", import.meta.url).pathname;
const out = join(root, "docs");
const staging = join(root, ".demo-build");

await rm(staging, { recursive: true, force: true });
await mkdir(staging, { recursive: true });

const result = await Bun.build({
  entrypoints: [join(root, "demo/src/main.ts")],
  outdir: staging,
  target: "browser",
  format: "esm",
  minify: false,
  sourcemap: "none",
  naming: "main.js",
});

if (!result.success) {
  console.error("Demo build failed:");
  for (const log of result.logs) console.error(log);
  await rm(staging, { recursive: true, force: true });
  process.exit(1);
}

await cp(join(root, "demo/index.html"), join(staging, "index.html"));
await cp(join(root, "demo/styles.css"), join(staging, "styles.css"));
await cp(join(root, "demo/favicon.svg"), join(staging, "favicon.svg"));

const bundle = await Bun.file(join(staging, "main.js")).text();
const forbidden = ["node:crypto", "node:fs", "node:path", "require(", "process.env"];
const found = forbidden.filter((needle) => bundle.includes(needle));
if (found.length > 0) {
  console.error(`Demo bundle references server-only APIs: ${found.join(", ")}`);
  await rm(staging, { recursive: true, force: true });
  process.exit(1);
}

// Only now is the old site replaced. Staging is complete and verified.
await rm(out, { recursive: true, force: true });
await rename(staging, out);

const sizeKb = (bundle.length / 1024).toFixed(1);
console.log(`Built docs/ — main.js ${sizeKb} kB, no server-only imports.`);
