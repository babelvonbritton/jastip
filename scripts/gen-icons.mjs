// One-off icon renderer: rasterizes public/icons/byshu-logo.jpg
// (the shop's full logo photo, 2026-12-04 — the whole lockup:
// maple-leaf + shopping-bag mark, "By Shu", "KYOTO | JAPAN .JP")
// into the PWA PNGs. Run with `node scripts/gen-icons.mjs`
// whenever the logo changes; the PNGs are committed, the script is
// not part of the build (prebuild only runs pwa.mjs), so a rebuild
// never wipes the icons. Needs `sharp` — it is a transitive
// dependency in this repo (if it ever disappears, `npm i -D sharp`
// restores it).
//
// The source is the FULL logo, never cropped — the photo is
// 640x641, so it is normalized to a 1:1 square with a 1px cover
// crop (the only adjustment allowed). The old vector source
// (public/icons/icon.svg, maroon package glyph) was deleted when
// the logo changed; do not reintroduce it. The favicon
// (public/favicon.ico) is rendered from the same full image with
// PIL, not by this script.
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

const src = join(outDir, "byshu-logo.jpg");
// Cream paper of the photo, for the maskable padding.
const CREAM = { r: 248, g: 244, b: 238 };

// Every resize uses fit "cover" so the 640x641 photo is normalized
// to a 1:1 square with a 1px crop — the only crop this pipeline
// ever makes.
async function png(size, file) {
  const buf = await sharp(src)
    .resize(size, size, { fit: "cover" })
    .png()
    .toBuffer();
  await writeFile(join(root, "public", file), buf);
  console.log(`gen-icons: ${file} (${buf.length} bytes)`);
}

await png(192, "icons/icon-192.png");
await png(512, "icons/icon-512.png");
await png(180, "apple-touch-icon.png");

// Maskable variant: the WHOLE logo fits inside the 80% safe zone
// (410px of 512) with cream padding around it — the artwork is
// scaled down, never cropped. (sharp's composite takes an overlay
// smaller than its canvas, so the padding is a real cream base.)
const logo410 = await sharp(src)
  .resize(410, 410, { fit: "cover" })
  .png()
  .toBuffer();
const maskable = await sharp({
  create: {
    width: 512,
    height: 512,
    channels: 3,
    background: CREAM,
  },
})
  .composite([{ input: logo410, left: 51, top: 51 }])
  .png()
  .toBuffer();
await writeFile(join(root, "public", "icons/icon-maskable-512.png"), maskable);
console.log(`gen-icons: icons/icon-maskable-512.png (${maskable.length} bytes)`);
