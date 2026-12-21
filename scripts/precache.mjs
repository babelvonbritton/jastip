// Injects hashed build assets into out/sw.js (postbuild).
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PLACEHOLDER = "/*__BUILD_ASSETS__*/[]";

// Lists precacheable build assets relative to the service worker.
export function buildAssetList(outDir) {
  const staticDir = join(outDir, "_next", "static");
  return readdirSync(staticDir, { recursive: true })
    .map((entry) => String(entry).split("\\").join("/"))
    .filter((entry) => /\.(js|css|woff2?|png|jpe?g|svg|webp)$/.test(entry))
    .map((entry) => `_next/static/${entry}`)
    .sort();
}

// Swaps the BUILD_ASSETS placeholder for the asset list; throws if absent.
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
