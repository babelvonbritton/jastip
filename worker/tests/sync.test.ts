import { describe, expect, it } from "vitest";
import { item, makeHarness, jsonOf } from "./helpers";
import { sha256HexBytes } from "../src/crypto";

describe("push/pull", () => {
  it("round-trips a record between two devices", async () => {
    const h = await makeHarness();
    const a = await h.seedSession("owner@example.com", "super_admin");
    const b = await h.seedSession("support@example.com", "super_admin");
    const push = await h.push(a, "device-a", 1, [item()]);
    expect(push.status).toBe(200);
    const body = await jsonOf(push);
    expect(body.results[0].status).toBe("applied");
    expect(body.results[0].rev).toBe(1);

    const pulled = await h.pull(b);
    const records = pulled.records as Record<string, unknown>[];
    expect(records).toHaveLength(1);
    expect((records[0].payload as Record<string, unknown>).code).toBe("AAA");
    expect(pulled.next_cursor).toBe(body.results[0].server_seq);

    const again = await h.pull(b, pulled.next_cursor as number);
    expect(again.records).toHaveLength(0);
  });

  it("dedupes an idempotent re-push by client_mutation_id", async () => {
    const h = await makeHarness();
    const a = await h.seedSession("owner@example.com", "super_admin");
    const it1 = item();
    await h.push(a, "device-a", 1, [it1]);
    const retry = await h.push(a, "device-a", 1, [it1]);
    const body = await jsonOf(retry);
    expect(body.results[0].status).toBe("duplicate");
    expect(body.results[0].rev).toBe(1);
    const pulled = await h.pull(a);
    expect(pulled.records).toHaveLength(1);
  });

  it("rejects read-only push with 403 but allows pull", async () => {
    const h = await makeHarness();
    const ro = await h.seedSession("helper@example.com", "read_only");
    const push = await h.push(ro, "device-ro", 1, [item()]);
    expect(push.status).toBe(403);
    expect((await jsonOf(push)).error).toBe("read_only");
    const pulled = await h.pull(ro);
    expect(pulled.records).toHaveLength(0);
  });

  it("rejects a stale-epoch push with 409", async () => {
    const h = await makeHarness();
    const a = await h.seedSession("owner@example.com", "super_admin");
    const bump = await h.call("POST", "/api/sync/epoch", { cookie: a, body: {} });
    expect((await jsonOf(bump)).epoch).toBe(2);
    const stale = await h.push(a, "device-a", 1, [item()]);
    expect(stale.status).toBe(409);
    expect((await jsonOf(stale)).epoch).toBe(2);
    const fresh = await h.push(a, "device-a", 2, [item()]);
    expect(fresh.status).toBe(200);
  });

  it("rejects an epoch bump from full access, allows super admin", async () => {
    const h = await makeHarness();
    const full = await h.seedSession("helper@example.com", "full_access");
    const denied = await h.call("POST", "/api/sync/epoch", { cookie: full, body: {} });
    expect(denied.status).toBe(403);
    expect((await jsonOf(denied)).error).toBe("super_admin_only");
    const pulled = await h.pull(full);
    expect(pulled.epoch).toBe(1);
    const admin = await h.seedSession("owner@example.com", "super_admin");
    const bump = await h.call("POST", "/api/sync/epoch", { cookie: admin, body: {} });
    expect(bump.status).toBe(200);
    expect((await jsonOf(bump)).epoch).toBe(2);
  });
});

describe("conflicts", () => {
  it("keeps the loser as a conflict copy on concurrent edits", async () => {
    const h = await makeHarness();
    const a = await h.seedSession("owner@example.com", "super_admin");
    const b = await h.seedSession("support@example.com", "super_admin");
    await h.push(a, "device-a", 1, [item({ updated_at: "2026-12-21T01:00:00.000Z" })]);
    const editA = item({
      base_rev: 1,
      updated_at: "2026-12-21T02:00:00.000Z",
      payload: { id: 1, code: "FROM-A" },
    });
    const editB = item({
      base_rev: 1,
      updated_at: "2026-12-21T03:00:00.000Z",
      payload: { id: 1, code: "FROM-B" },
    });
    const first = await jsonOf(await h.push(a, "device-a", 1, [editA]));
    expect(first.results[0].status).toBe("applied");
    const second = await jsonOf(await h.push(b, "device-b", 1, [editB]));
    expect(second.results[0].status).toBe("conflict_won");

    const pulled = await h.pull(a);
    const records = pulled.records as Record<string, unknown>[];
    expect((records[0].payload as Record<string, unknown>).code).toBe("FROM-B");
    const conflicts = pulled.conflicts as Record<string, unknown>[];
    expect(conflicts).toHaveLength(1);
    expect((conflicts[0].losing_payload as Record<string, unknown>).code).toBe("FROM-A");
    expect(conflicts[0].loser_name).toBe("owner");
    expect(conflicts[0].loser_email).toBeUndefined();
    expect(records[0].updated_by_name).toBe("support");
    expect(records[0].updated_by).toBeUndefined();
  });

  it("newer updatedAt wins even when it arrives first", async () => {
    const h = await makeHarness();
    const a = await h.seedSession("owner@example.com", "super_admin");
    const b = await h.seedSession("support@example.com", "super_admin");
    await h.push(a, "device-a", 1, [item({ updated_at: "2026-12-21T01:00:00.000Z" })]);
    await h.push(b, "device-b", 1, [
      item({ base_rev: 1, updated_at: "2026-12-21T05:00:00.000Z", payload: { id: 1, code: "NEWER" } }),
    ]);
    const late = await jsonOf(await h.push(a, "device-a", 1, [
        item({ base_rev: 1, updated_at: "2026-12-21T04:00:00.000Z", payload: { id: 1, code: "OLDER" } }),
      ])
    );
    expect(late.results[0].status).toBe("conflict_lost");
    const pulled = await h.pull(a);
    const records = pulled.records as Record<string, unknown>[];
    expect((records[0].payload as Record<string, unknown>).code).toBe("NEWER");
    const conflicts = pulled.conflicts as Record<string, unknown>[];
    expect((conflicts[0].losing_payload as Record<string, unknown>).code).toBe("OLDER");
  });

  it("clamps a far-future client clock", async () => {
    const h = await makeHarness();
    const a = await h.seedSession("owner@example.com", "super_admin");
    const b = await h.seedSession("support@example.com", "super_admin");
    await h.push(a, "device-a", 1, [item({ updated_at: "2026-12-21T01:00:00.000Z" })]);
    await h.push(a, "device-a", 1, [
      item({ base_rev: 1, updated_at: "2030-01-01T00:00:00.000Z", payload: { id: 1, code: "FUTURE" } }),
    ]);
    const pulled = await h.pull(b);
    const records = pulled.records as Record<string, unknown>[];
    const stored = new Date(String(records[0].updated_at)).getTime();
    expect(stored).toBeLessThanOrEqual(Date.parse("2026-12-21T00:05:00.000Z"));
  });

  it("delete-vs-edit conflict copy can be applied to resurrect", async () => {
    const h = await makeHarness();
    const a = await h.seedSession("owner@example.com", "super_admin");
    const b = await h.seedSession("support@example.com", "super_admin");
    await h.push(a, "device-a", 1, [item({ updated_at: "2026-12-21T01:00:00.000Z" })]);
    await h.push(b, "device-b", 1, [
      item({ base_rev: 1, updated_at: "2026-12-21T03:00:00.000Z", deleted: true, payload: { id: 1, code: "AAA" } }),
    ]);
    const edit = await jsonOf(await h.push(a, "device-a", 1, [
        item({ base_rev: 1, updated_at: "2026-12-21T02:00:00.000Z", payload: { id: 1, code: "EDITED" } }),
      ])
    );
    expect(edit.results[0].status).toBe("conflict_lost");

    const resolve = await h.call("POST", `/api/conflicts/${edit.results[0].conflict_id}/resolve`, {
      cookie: a,
      body: { action: "apply" },
    });
    expect(resolve.status).toBe(200);
    const pulled = await h.pull(b);
    const records = pulled.records as Record<string, unknown>[];
    expect(records[0].deleted).toBe(false);
    expect((records[0].payload as Record<string, unknown>).code).toBe("EDITED");
    const conflicts = pulled.conflicts as Record<string, unknown>[];
    expect(conflicts[0].resolution).toBe("applied");
  });

  it("read-only can view conflicts but not resolve them", async () => {
    const h = await makeHarness();
    const a = await h.seedSession("owner@example.com", "super_admin");
    const ro = await h.seedSession("helper@example.com", "read_only");
    await h.push(a, "device-a", 1, [item({ updated_at: "2026-12-21T01:00:00.000Z" })]);
    await h.push(a, "device-a", 1, [
      item({ base_rev: 0, updated_at: "2026-12-21T00:30:00.000Z", payload: { id: 1, code: "OLD" } }),
    ]);
    const list = await h.call("GET", "/api/conflicts?unresolved=1", { cookie: ro });
    expect(list.status).toBe(200);
    const conflicts = (await jsonOf(list)).conflicts as Record<string, unknown>[];
    expect(conflicts).toHaveLength(1);
    const resolve = await h.call("POST", `/api/conflicts/${conflicts[0].id}/resolve`, {
      cookie: ro,
      body: { action: "dismiss" },
    });
    expect(resolve.status).toBe(403);
  });
});

describe("id blocks", () => {
  it("allocates non-overlapping blocks and stays above pushed ids", async () => {
    const h = await makeHarness();
    const a = await h.seedSession("owner@example.com", "super_admin");
    const b = await h.seedSession("support@example.com", "super_admin");
    await h.push(a, "device-a", 1, [item({ id: 5000, payload: { id: 5000 } })]);
    const alloc = async (cookie: string, device: string) =>
      jsonOf(
        await h.call("POST", "/api/sync/id-blocks", {
          cookie,
          body: { kind: "order", device_id: device },
        }),
      );
    const first = await alloc(a, "device-a");
    const second = await alloc(b, "device-b");
    expect(first.range_start).toBeGreaterThan(5000);
    expect(second.range_start).toBe(first.range_end + 1);
    const inv = await jsonOf(
      await h.call("POST", "/api/sync/id-blocks", {
        cookie: a,
        body: { kind: "invoice_no", device_id: "device-a" },
      }),
    );
    expect(inv.range_start).toBe(1);
  });
});

describe("images", () => {
  it("confirms after upload, dedupes by hash, read-only gets download only", async () => {
    const h = await makeHarness();
    const a = await h.seedSession("owner@example.com", "super_admin");
    const ro = await h.seedSession("helper@example.com", "read_only");
    const content = new Uint8Array([0xff,0xd8,0xff,0xe0,1,2,3,4,5,6,7,8,9,10,11,12]);
    const hash = await sha256HexBytes(content);
    const first = await jsonOf(
      await h.call("POST", "/api/images/presign", {
        cookie: a,
        body: { hash, bytes: content.byteLength },
      }),
    );
    expect(first.exists).toBe(false);
    expect(first.upload_url).toContain("X-Amz-Signature=");
    expect(first.upload_url).toContain("content-length%3Bhost");
    expect(first.upload_url).toContain(`byshu-images/images/${hash}`);
    const pendingDownload = await h.call("GET", `/api/images/${hash}/url`, { cookie: ro });
    expect(pendingDownload.status).toBe(409);
    expect((await jsonOf(pendingDownload)).error).toBe("image_not_confirmed");
    h.objects.set(`images/${hash}`, content);
    const confirm = await h.call("POST", `/api/images/${hash}/confirm`, {
      cookie: a,
      body: {},
    });
    expect(confirm.status).toBe(200);
    expect((await jsonOf(confirm)).confirmed).toBe(true);
    const second = await jsonOf(
      await h.call("POST", "/api/images/presign", {
        cookie: a,
        body: { hash, bytes: content.byteLength },
      }),
    );
    expect(second.exists).toBe(true);
    const roUpload = await h.call("POST", "/api/images/presign", {
      cookie: ro,
      body: { hash: "b".repeat(64), bytes: 1 },
    });
    expect(roUpload.status).toBe(403);
    const download = await h.call("GET", `/api/images/${hash}/url`, { cookie: ro });
    expect(download.status).toBe(200);
    expect((await jsonOf(download)).download_url).toContain("X-Amz-Signature=");
  });

  it("re-presigns after an interrupted upload instead of locking the hash", async () => {
    const h = await makeHarness();
    const a = await h.seedSession("owner@example.com", "super_admin");
    const content = new Uint8Array([0xff,0xd8,0xff,0xe0,9,9,9,9,9,9,9,9,9,9,9,9]);
    const hash = await sha256HexBytes(content);
    const body = { hash, bytes: content.byteLength };
    const first = await jsonOf(
      await h.call("POST", "/api/images/presign", { cookie: a, body }),
    );
    expect(first.exists).toBe(false);
    const retry = await jsonOf(
      await h.call("POST", "/api/images/presign", { cookie: a, body }),
    );
    expect(retry.exists).toBe(false);
    expect(retry.upload_url).toContain("X-Amz-Signature=");
    h.objects.set(`images/${hash}`, content);
    const healed = await jsonOf(
      await h.call("POST", "/api/images/presign", { cookie: a, body }),
    );
    expect(healed.exists).toBe(true);
  });

  it("rejects mismatched content at confirm and allows a clean re-upload", async () => {
    const h = await makeHarness();
    const a = await h.seedSession("owner@example.com", "super_admin");
    const content = new Uint8Array([0xff,0xd8,0xff,0xe0,5,5,5,5,5,5,5,5,5,5,5,5]);
    const hash = await sha256HexBytes(content);
    await h.call("POST", "/api/images/presign", {
      cookie: a,
      body: { hash, bytes: content.byteLength },
    });
    h.objects.set(`images/${hash}`, new Uint8Array([0xff,0xd8,0xff,0xe0,7,7,7,7,7,7,7,7,7,7,7,7]));
    const confirm = await h.call("POST", `/api/images/${hash}/confirm`, {
      cookie: a,
      body: {},
    });
    expect(confirm.status).toBe(422);
    expect((await jsonOf(confirm)).error).toBe("image_hash_mismatch");
    expect(h.objects.has(`images/${hash}`)).toBe(false);
    const retry = await jsonOf(
      await h.call("POST", "/api/images/presign", {
        cookie: a,
        body: { hash, bytes: content.byteLength },
      }),
    );
    expect(retry.exists).toBe(false);
    h.objects.set(`images/${hash}`, content);
    const healed = await h.call("POST", `/api/images/${hash}/confirm`, {
      cookie: a,
      body: {},
    });
    expect(healed.status).toBe(200);
  });

  it("rejects non-raster objects at confirm and removes object and claim", async () => {
    const h = await makeHarness();
    const a = await h.seedSession("owner@example.com", "super_admin");
    const payloads = [
      new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 3, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0]),
      new TextEncoder().encode('<svg onload="alert(1)"></svg>'),
      new TextEncoder().encode("#!/bin/sh\necho hi\n"),
    ];
    for (const payload of payloads) {
      const hash = await sha256HexBytes(payload);
      await h.call("POST", "/api/images/presign", {
        cookie: a,
        body: { hash, bytes: payload.byteLength },
      });
      h.objects.set(`images/${hash}`, payload);
      const confirm = await h.call("POST", `/api/images/${hash}/confirm`, {
        cookie: a,
        body: {},
      });
      expect(confirm.status).toBe(422);
      expect((await jsonOf(confirm)).error).toBe("image_not_raster");
      expect(h.objects.has(`images/${hash}`)).toBe(false);
      const rows = await h.sql.query("SELECT hash FROM images WHERE hash = $1", [hash]);
      expect(rows).toHaveLength(0);
      const download = await h.call("GET", `/api/images/${hash}/url`, { cookie: a });
      expect(download.status).toBe(404);
    }
    expect(h.objectStore.ranges).toContain("bytes=0-15");
  });

  it("fails closed when the sniff fetch fails, keeping the pending claim", async () => {
    const h = await makeHarness();
    const a = await h.seedSession("owner@example.com", "super_admin");
    const content = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
    const hash = await sha256HexBytes(content);
    await h.call("POST", "/api/images/presign", {
      cookie: a,
      body: { hash, bytes: content.byteLength },
    });
    h.objects.set(`images/${hash}`, content);
    h.objectStore.failGets = true;
    const confirm = await h.call("POST", `/api/images/${hash}/confirm`, {
      cookie: a,
      body: {},
    });
    expect(confirm.status).toBe(503);
    expect((await jsonOf(confirm)).error).toBe("image_storage_unavailable");
    expect(h.objects.has(`images/${hash}`)).toBe(true);
    const rows = await h.sql.query<{ status: string }>(
      "SELECT status FROM images WHERE hash = $1",
      [hash],
    );
    expect(rows[0]?.status).toBe("pending");
    h.objectStore.failGets = false;
    const retry = await h.call("POST", `/api/images/${hash}/confirm`, {
      cookie: a,
      body: {},
    });
    expect(retry.status).toBe(200);
  });

  it("fails closed with a coded 503 when storage settings are missing", async () => {
    const h = await makeHarness({ AWS_SECRET_ACCESS_KEY: undefined });
    const a = await h.seedSession("owner@example.com", "super_admin");
    const hash = "c".repeat(64);
    const presign = await h.call("POST", "/api/images/presign", {
      cookie: a,
      body: { hash, bytes: 10 },
    });
    expect(presign.status).toBe(503);
    expect((await jsonOf(presign)).error).toBe("image_storage_unavailable");
    const confirm = await h.call("POST", `/api/images/${hash}/confirm`, {
      cookie: a,
      body: {},
    });
    expect(confirm.status).toBe(503);
    const download = await h.call("GET", `/api/images/${hash}/url`, { cookie: a });
    expect(download.status).toBe(503);
    const rows = await h.sql.query("SELECT hash FROM images");
    expect(rows).toHaveLength(0);
  });
});

describe("server settings check", () => {
  it("returns null before any profile exists, then the record", async () => {
    const h = await makeHarness();
    const a = await h.seedSession("owner@example.com", "super_admin");
    const before = await jsonOf(
      await h.call("GET", "/api/sync/settings", { cookie: a }),
    );
    expect(before.record).toBeNull();
    await h.push(a, "device-a", 1, [
      item({ kind: "settings", id: 1, payload: { settings: { name: "ByShu" } } }),
    ]);
    const after = await jsonOf(
      await h.call("GET", "/api/sync/settings", { cookie: a }),
    );
    expect(after.record.payload.settings.name).toBe("ByShu");
    expect(after.record.updated_at).toBeTruthy();
  });
});
