// PWA builders (v0.12.0): the manifest + service worker are
// generated per build from the configured base path — the same build
// must work at /jastip now and at a domain root later.
import { describe, expect, it } from "vitest";
import { buildManifest, buildServiceWorker } from "@/../scripts/pwa.mjs";

describe("buildManifest", () => {
  it("derives start_url/scope from the /jastip base path", () => {
    const m = buildManifest("/jastip");
    expect(m.name).toBe("Jastip Invoice Pro");
    expect(m.short_name).toBe("Jastip");
    expect(m.display).toBe("standalone");
    expect(m.start_url).toBe("/jastip/");
    expect(m.scope).toBe("/jastip/");
    expect(m.id).toBe("/jastip/");
    expect(m.theme_color).toBe("#7c2d12");
    expect(m.background_color).toBe("#faf7f0");
  });

  it("serves from the root when the base path is empty — no /jastip anywhere", () => {
    const m = buildManifest("");
    expect(m.start_url).toBe("/");
    expect(m.scope).toBe("/");
    expect(m.id).toBe("/");
    expect(JSON.stringify(m)).not.toContain("/jastip");
  });

  it("declares 192/512 + maskable icons, all relative", () => {
    const m = buildManifest("/jastip");
    const bySize = new Map(m.icons.map((i) => [`${i.sizes}/${i.purpose ?? ""}`, i.src]));
    expect(bySize.get("192x192/")).toBe("icons/icon-192.png");
    expect(bySize.get("512x512/")).toBe("icons/icon-512.png");
    expect(bySize.get("512x512/maskable")).toBe("icons/icon-maskable-512.png");
    for (const icon of m.icons) expect(icon.src.startsWith("/")).toBe(false);
  });
});

describe("buildServiceWorker", () => {
  it("versions the cache from the app version and never hardcodes a base path", () => {
    const sw = buildServiceWorker("0.12.0");
    expect(sw).toContain('const CACHE = "jastip-v0.12.0"');
    expect(sw).not.toContain("/jastip");
    expect(sw).toContain("skipWaiting");
    expect(sw).toContain("clients.claim");
  });

  it("is network-first for navigations and cache-first for hashed assets", () => {
    const sw = buildServiceWorker("0.12.0");
    expect(sw).toContain('mode === "navigate"');
    expect(sw).toContain("caches.match");
    expect(sw).toContain("/_next/static/");
    // Precached shell is relative to the worker location (base-agnostic).
    expect(sw).toContain('PRECACHE = ["./", "manifest.webmanifest"');
  });

  it("leaves non-GET and cross-origin requests alone", () => {
    const sw = buildServiceWorker("0.12.0");
    expect(sw).toContain('method !== "GET"');
    expect(sw).toContain("url.origin !== self.location.origin");
  });

  it("only caches the app shell under './' — never another document", () => {
    const sw = buildServiceWorker("0.12.0");
    expect(sw).toContain("scopePath");
    expect(sw).toContain('url.pathname === scopePath');
    expect(sw).toContain('scopePath + "index.html"');
  });

  it("precaches the hashed chunks parsed from the shell HTML at install", () => {
    const sw = buildServiceWorker("0.12.0");
    expect(sw).toContain("_next\\/static\\/");
    expect(sw).toContain("cache.add(u)");
    expect(sw).toContain("skipWaiting");
  });
});
