import { describe, expect, it } from "vitest";
import { item, makeHarness, jsonOf } from "./helpers";
import { sha256HexBytes } from "../src/crypto";

describe("usage", () => {
  it("reports measured figures for any authenticated role", async () => {
    const h = await makeHarness();
    const admin = await h.seedSession("owner@example.com", "super_admin");
    await h.push(admin, "device-a", 1, [
      item({ id: 1 }),
      item({ id: 2, kind: "buyer", payload: { id: 2, name: "B" } }),
      item({ id: 3, deleted: true, payload: { id: 3 } }),
    ]);
    const content = new Uint8Array(12345).fill(7); content.set([0xff,0xd8,0xff,0xe0]);
    const hash = await sha256HexBytes(content);
    await h.call("POST", "/api/images/presign", {
      cookie: admin,
      body: { hash, bytes: content.byteLength },
    });
    h.objects.set(`images/${hash}`, content);
    await h.call("POST", `/api/images/${hash}/confirm`, { cookie: admin, body: {} });

    const ro = await h.seedSession("helper@example.com", "read_only");
    const res = await h.call("GET", "/api/usage", { cookie: ro });
    expect(res.status).toBe(200);
    const body = await jsonOf(res);
    expect(typeof body.db_bytes).toBe("number");
    expect(body.db_bytes).toBeGreaterThan(0);
    expect(body.image_bytes).toBe(12345);
    expect(body.image_count).toBe(1);
    expect(body.image_unknown_bytes).toBe(0);
    expect(body.records).toEqual([
      { kind: "buyer", live: 1, tombstone: 0 },
      { kind: "order", live: 1, tombstone: 1 },
    ]);
    expect(body.conflicts).toEqual({ total: 0, unresolved: 0 });
    expect(typeof body.fetched_at).toBe("string");
  });

  it("rejects unauthenticated usage requests", async () => {
    const h = await makeHarness();
    const res = await h.call("GET", "/api/usage");
    expect(res.status).toBe(401);
    expect((await jsonOf(res)).error).toBe("unauthorized");
  });

  it("never poses a partial image sum as the total", async () => {
    const h = await makeHarness();
    const admin = await h.seedSession("owner@example.com", "super_admin");
    await h.sql.query(
      `INSERT INTO images (hash, object_key, bytes, status)
       VALUES ($1, $2, NULL, 'confirmed')`,
      ["b".repeat(64), `images/${"b".repeat(64)}`],
    );
    const body = await jsonOf(await h.call("GET", "/api/usage", { cookie: admin }));
    expect(body.image_bytes).toBeNull();
    expect(body.image_count).toBe(1);
    expect(body.image_unknown_bytes).toBe(1);
  });

  it("does not count a pending image claim as stored usage", async () => {
    const h = await makeHarness();
    const admin = await h.seedSession("owner@example.com", "super_admin");
    await h.call("POST", "/api/images/presign", {
      cookie: admin,
      body: { hash: "d".repeat(64), bytes: 999 },
    });
    const body = await jsonOf(await h.call("GET", "/api/usage", { cookie: admin }));
    expect(body.image_bytes).toBe(0);
    expect(body.image_count).toBe(0);
  });
});
