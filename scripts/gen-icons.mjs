// One-off icon renderer (v0.12.0): rasterizes public/icons/icon.svg
// into the PWA PNGs. Run with `node scripts/gen-icons.mjs` whenever
// the logo changes; the PNGs are committed, the script is not part
// of the build. Needs `sharp` — it is a transitive dependency in
// this repo (if it ever disappears, `npm i -D sharp` restores it).
import { readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
let sharp;
try {
  sharp = require("sharp");
} catch {
  console.error("gen-icons: sharp is not installed (try: npm i -D sharp)");
  process.exit(1);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "public", "icons");
await mkdir(outDir, { recursive: true });

const svg = readFileSync(join(outDir, "icon.svg"), "utf8");

// Maskable variant: full-bleed maroon, glyph inside the 80% safe
// zone (240px of 512), no rounded corners — the OS masks it.
const maskable = svg
  .replace('<rect width="512" height="512" rx="112" fill="#7c2d12"/>', '<rect width="512" height="512" fill="#7c2d12"/>')
  .replace('translate(100,100) scale(13)', 'translate(136,136) scale(10)');

async function png(input, size, file) {
  const buf = await sharp(Buffer.from(input)).resize(size, size).png().toBuffer();
  await writeFile(join(root, "public", file), buf);
  console.log(`gen-icons: ${file} (${buf.length} bytes)`);
}

await png(svg, 192, "icons/icon-192.png");
await png(svg, 512, "icons/icon-512.png");
await png(maskable, 512, "icons/icon-maskable-512.png");
await png(svg, 180, "apple-touch-icon.png");
