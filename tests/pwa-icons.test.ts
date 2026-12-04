// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// PWA icons come from the shop's FULL logo photo (v1.0.10,
// corrected at Rein's word: no crop — the whole lockup):
// public/icons/byshu-logo.jpg, rasterized by scripts/gen-icons.mjs
// (one-off, not part of the build — a rebuild never wipes the
// PNGs). The maskable icon fits the whole image inside the safe
// zone with cream padding. The old vector source
// public/icons/icon.svg is gone.

const ROOT = process.cwd();

function pngSize(file: string): [number, number] {
  const b = readFileSync(file);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

describe("PWA icons (v1.0.10)", () => {
  it("source + PNGs + favicon exist, old vector source is gone", () => {
    for (const f of [
      "public/icons/byshu-logo.jpg",
      "public/icons/icon-192.png",
      "public/icons/icon-512.png",
      "public/icons/icon-maskable-512.png",
      "public/apple-touch-icon.png",
      "public/favicon.ico",
    ]) {
      expect(existsSync(join(ROOT, f)), f).toBe(true);
    }
    expect(existsSync(join(ROOT, "public/icons/icon.svg"))).toBe(false);
  });

  it("PNGs have the declared dimensions", () => {
    expect(pngSize(join(ROOT, "public/icons/icon-192.png"))).toEqual([192, 192]);
    expect(pngSize(join(ROOT, "public/icons/icon-512.png"))).toEqual([512, 512]);
    expect(pngSize(join(ROOT, "public/icons/icon-maskable-512.png"))).toEqual([512, 512]);
    expect(pngSize(join(ROOT, "public/apple-touch-icon.png"))).toEqual([180, 180]);
  });

  it("manifest lists the three PNGs", () => {
    const m = JSON.parse(
      readFileSync(join(ROOT, "public/manifest.webmanifest"), "utf8"),
    ) as { icons: { src: string }[] };
    expect(m.icons.map((i) => i.src)).toEqual([
      "icons/icon-192.png",
      "icons/icon-512.png",
      "icons/icon-maskable-512.png",
    ]);
  });

  it("layout references the favicon and gen-icons reads the photo crop", () => {
    expect(readFileSync(join(ROOT, "src/app/layout.tsx"), "utf8")).toContain(
      "/favicon.ico",
    );
    const gen = readFileSync(join(ROOT, "scripts/gen-icons.mjs"), "utf8");
    expect(gen).toContain("byshu-logo.jpg");
    // The script must not READ the old vector source anymore (its
    // header comment may still name it as the deleted predecessor).
    expect(gen).not.toContain('join(outDir, "icon.svg")');
  });
});
