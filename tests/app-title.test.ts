// App title (v0.12.1): the site title is "ByShu - JP" everywhere it
// surfaces — browser tab (metadata), PWA install name (manifest name
// + short_name), iOS home-screen title — never the old name.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { metadata } from "@/app/layout";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");

describe("app title", () => {
  it("metadata title is ByShu - JP", () => {
    expect(metadata.title).toBe("ByShu - JP");
  });

  it("committed manifest name + short_name are ByShu - JP", () => {
    const manifest = JSON.parse(
      readFileSync(join(root, "public/manifest.webmanifest"), "utf8"),
    );
    expect(manifest.name).toBe("ByShu - JP");
    expect(manifest.short_name).toBe("ByShu - JP");
  });

  it("layout carries the iOS home-screen title as ByShu - JP", () => {
    const src = readFileSync(join(root, "src/app/layout.tsx"), "utf8");
    expect(src).toContain('apple-mobile-web-app-title" content="ByShu - JP"');
  });
});
