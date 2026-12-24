import { describe, expect, it } from "vitest";
import { makeHarness, jsonOf } from "./helpers";
import { rateLimit, resetRateLimits } from "../src/ratelimit";
import { normalizePayload, validateItem } from "../src/sync/push";
import { readJson } from "../src/http";

describe("rate limiting", () => {
  it("allows up to the limit then refuses with retry guidance", () => {
    resetRateLimits();
    const now = 1_000_000;
    for (let i = 0; i < 3; i++) expect(rateLimit("k", 3, now).allowed).toBe(true);
    const refused = rateLimit("k", 3, now);
    expect(refused.allowed).toBe(false);
    expect(refused.retryAfterSeconds).toBeGreaterThan(0);
    expect(rateLimit("k", 3, now + 60_000).allowed).toBe(true);
  });

  it("answers 429 with security headers once the auth budget is spent", async () => {
    const h = await makeHarness();
    let last: Response | null = null;
    for (let i = 0; i < 31; i++) last = await h.call("GET", "/api/auth/login");
    expect(last!.status).toBe(429);
    expect(last!.headers.get("x-content-type-options")).toBe("nosniff");
    expect(last!.headers.get("x-frame-options")).toBe("DENY");
    expect((await jsonOf(last!)).error).toBe("rate_limited");
  });
});

describe("payload limits and normalization", () => {
  it("rejects oversize JSON bodies", async () => {
    const req = new Request("https://x.example/api", {
      method: "POST",
      body: JSON.stringify({ pad: "x".repeat(100_000) }),
    });
    expect(await readJson(req)).toBeNull();
  });

  it("strips dangerous keys, external images, and bad image refs", () => {
    const clean = normalizePayload({
      id: 1,
      name: "Produk",
      img: "https://evil.example/beacon.png",
      _syncDirty: "2026-01-01",
      _syncImages: { img: "not-a-hash", proof: "a".repeat(64) },
      nested: JSON.parse('{"__proto__":{"polluted":true},"ok":1}'),
    })!;
    expect(clean.img).toBe("");
    expect(clean._syncDirty).toBeUndefined();
    expect(clean._syncImages).toEqual({ proof: "a".repeat(64) });
    expect((clean.nested as Record<string, unknown>).ok).toBe(1);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("rejects payloads past the per-item cap", () => {
    expect(normalizePayload({ note: "x".repeat(300_000) })).toBeNull();
    expect(
      validateItem({
        client_mutation_id: "m1",
        kind: "order",
        id: 1,
        base_rev: 0,
        updated_at: new Date().toISOString(),
        payload: { note: "x".repeat(300_000) },
      }),
    ).toBeNull();
  });

  it("binds presigned uploads to content length and checksum", async () => {
    const h = await makeHarness();
    const cookie = await h.login("owner@example.com");
    const res = await h.call("POST", "/api/images/presign", {
      cookie,
      body: { hash: "b".repeat(64), bytes: 1234 },
    });
    expect(res.status).toBe(200);
    const body = await jsonOf(res);
    const url = new URL(body.upload_url);
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toContain("content-length");
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toContain("x-amz-checksum-sha256");
  });

  it("rejects image claims past the compressed-photo cap", async () => {
    const h = await makeHarness();
    const cookie = await h.login("owner@example.com");
    const res = await h.call("POST", "/api/images/presign", {
      cookie,
      body: { hash: "c".repeat(64), bytes: 32 * 1024 * 1024 },
    });
    expect(res.status).toBe(400);
  });
});
