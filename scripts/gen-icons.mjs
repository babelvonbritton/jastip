// Renders the PWA icons from the full logo photo; run manually when it changes.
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
const CREAM = { r: 248, g: 244, b: 238 };

// Renders one square PNG icon (cover-fit; artwork never cropped).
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
