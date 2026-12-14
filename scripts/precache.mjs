// Build-asset precache injector (v1.4.0): runs as `postbuild`
// after `next build` and replaces the BUILD_ASSETS placeholder in
// out/sw.js with every hashed asset under out/_next/static, so the
// service worker precaches the lazy chunks too (html2canvas, jszip,
// jspdf) and their first use works offline. Fails the build loudly
// when the export or the placeholder is missing — a silent skip
// would regress offline exports without anyone noticing.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PLACEHOLDER = "/*__BUILD_ASSETS__*/[]";

// The asset list for the worker: paths relative to the worker's own
// location (base-path agnostic), source maps excluded.
export function buildAssetList(outDir) {
  const staticDir = join(outDir, "_next", "static");
  return readdirSync(staticDir, { recursive: true })
    .map((entry) => String(entry).split("\\").join("/"))
    .filter((entry) => /\.(js|css|woff2?|png|jpe?g|svg|webp)$/.test(entry))
    .map((entry) => `_next/static/${entry}`)
    .sort();
}

// Swap the placeholder for the real list; throws when the exported
// worker does not carry it (template drift must not ship silently).
export function injectBuildAssets(swSource, assets) {
  if (!swSource.includes(PLACEHOLDER)) {
    throw new Error("precache: BUILD_ASSETS placeholder missing in sw.js");
  }
  return swSource.replace(PLACEHOLDER, JSON.stringify(assets));
}

const isMain =
  process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const outDir = join(root, "out");
  const swPath = join(outDir, "sw.js");
  if (!existsSync(swPath)) {
    throw new Error(`precache: ${relative(root, swPath)} not found — run next build first`);
  }
  const assets = buildAssetList(outDir);
  writeFileSync(swPath, injectBuildAssets(readFileSync(swPath, "utf8"), assets));
  console.log(`precache: ${assets.length} build assets injected into out/sw.js`);
}
