import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { JastipDatabase } from "@/lib/db/index";
import { SyncEngine } from "@/lib/sync/engine";
import { chipName, conflictDiff } from "@/features/settings/SyncSection";

// In-memory stand-in for the Worker API contract: records with
// rev/server_seq, id blocks, prefs, presigned images.
class FakeServer {
  enabled = true;
  role = "super_admin";
  records = new Map<string, Record<string, unknown>>();
  seq = 0;
  epoch = 1;
  blocks = new Map<string, number>();
  prefs: Record<string, unknown> | null = null;
  images = new Map<string, Blob>();
  calls: string[] = [];

  fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const method = init?.method ?? "GET";
    this.calls.push(`${method} ${url}`);
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      });
    if (url.startsWith("https://storage.test/")) {
      const hash = url.split("/").pop()!;
      if (method === "PUT") {
        this.images.set(hash, init!.body as Blob);
        return new Response(null, { status: 200 });
      }
      const blob = this.images.get(hash);
      return blob ? new Response(blob) : new Response(null, { status: 404 });
    }
    if (url === "/api/config") return json({ enabled: this.enabled, version: 1 });
    if (!this.enabled) return json({ error: "sync_disabled" }, 503);
    if (url === "/api/auth/me") {
      return json({
        email: "shu@example.com",
        role: this.role,
        display_name: "Shu",
        avatar_url: null,
      });
    }
    if (url === "/api/prefs" && method === "GET") {
      return json({ prefs: this.prefs, updated_at: null });
    }
    if (url === "/api/prefs" && method === "PUT") {
      this.prefs = JSON.parse(String(init!.body)).prefs;
      return json({ ok: true, updated_at: new Date().toISOString() });
    }
    if (url === "/api/sync/id-blocks") {
      const { kind } = JSON.parse(String(init!.body));
      const start = (this.blocks.get(kind) ?? 0) + 1;
      this.blocks.set(kind, start + 999);
      return json({ kind, range_start: start, range_end: start + 999 });
    }
    if (url === "/api/sync/push") {
      if (this.role === "read_only") return json({ error: "read_only" }, 403);
      const body = JSON.parse(String(init!.body));
      if (body.epoch !== this.epoch) {
        return json({ error: "epoch_mismatch", epoch: this.epoch }, 409);
      }
      const results = body.items.map((item: Record<string, unknown>) => {
        const key = `${item.kind}:${item.id}`;
        const existing = this.records.get(key);
        if (
          existing &&
          String(item.updated_at) < String(existing.updated_at)
        ) {
          return {
            client_mutation_id: item.client_mutation_id,
            kind: item.kind,
            id: item.id,
            status: "conflict_lost",
            rev: Number(existing.rev),
            server_seq: Number(existing.server_seq),
          };
        }
        const rev = Number(existing?.rev ?? 0) + 1;
        const seq = ++this.seq;
        this.records.set(key, {
          kind: item.kind,
          id: item.id,
          rev,
          server_seq: seq,
          updated_at: item.updated_at,
          deleted: item.deleted === true,
          deleted_at: item.deleted ? new Date().toISOString() : null,
          payload: item.payload,
          epoch: this.epoch,
          updated_by_name: "Shu",
        });
        return {
          client_mutation_id: item.client_mutation_id,
          kind: item.kind,
          id: item.id,
          status: "applied",
          rev,
          server_seq: seq,
        };
      });
      return json({ epoch: this.epoch, results });
    }
    if (url === "/api/sync/settings") {
      return json({ record: this.records.get("settings:1") ?? null });
    }
    if (url.startsWith("/api/sync/pull")) {
      const since = Number(new URLSearchParams(url.split("?")[1]).get("since") ?? 0);
      const records = [...this.records.values()]
        .filter((r) => Number(r.server_seq) > since)
        .sort((a, b) => Number(a.server_seq) - Number(b.server_seq));
      return json({
        epoch: this.epoch,
        records,
        conflicts: [],
        next_cursor: records.length
          ? Number(records[records.length - 1].server_seq)
          : since,
        has_more: false,
      });
    }
    if (url === "/api/images/presign") {
      const { hash } = JSON.parse(String(init!.body));
      return json(
        this.images.has(hash)
          ? { exists: true }
          : { exists: false, upload_url: `https://storage.test/${hash}` },
      );
    }
    const imageMatch = /^\/api\/images\/([a-f0-9]+)\/url$/.exec(url);
    if (imageMatch) {
      return json({ download_url: `https://storage.test/${imageMatch[1]}` });
    }
    return json({ error: "not_found" }, 404);
  };
}

let dbCounter = 0;
async function freshDb(): Promise<JastipDatabase> {
  const db = new JastipDatabase(`sync-test-${++dbCounter}`);
  await db.open();
  return db;
}

const META = {
  settings: {
    name: "ByShu",
    wa: "",
    city: "",
    tag: "",
    kursJual: 130,
    kursBeli: 125,
    lastBackup: null,
    darkMode: false,
    halamanAwal: "toko",
    tourBerandaSeen: true,
    orderSort: "updated-desc",
    batchPrintMode: "all",
  },
  logoData: "",
  nextOrderId: 2,
  nextInvId: 1,
  nextBuyerId: 1,
  nextProductId: 1,
  nextFolderId: 1,
  _schemaVersion: 4,
  ops: {},
  opsBatch: {},
  _opsMode: "folder",
};

describe("sync engine", () => {
  it("switch off by default: zero api calls, zero outbox", async () => {
    const server = new FakeServer();
    const db = await freshDb();
    const engine = new SyncEngine(server.fetch as typeof fetch);
    await engine.init(db);
    await db.orders.put({ id: 1, name: "A" } as never);
    await new Promise((r) => setTimeout(r, 50));
    expect(server.calls).toEqual([]);
    expect(await db.outbox.count()).toBe(0);
    expect(engine.getState().phase).toBe("off");
  });

  it("enable pushes snapshot, claims id blocks, pushes prefs", async () => {
    const server = new FakeServer();
    const db = await freshDb();
    await db.meta.put(META as never, "meta");
    await db.orders.put({
      id: 1,
      name: "Pesanan A",
      status: "ORDERED",
      updatedAt: "2026-12-20T00:00:00.000Z",
    } as never);
    const engine = new SyncEngine(server.fetch as typeof fetch);
    await engine.init(db);
    await engine.enable();
    expect(engine.getState().phase).toBe("on");
    expect(server.records.has("order:1")).toBe(true);
    expect(server.records.has("settings:1")).toBe(true);
    expect(server.prefs).toMatchObject({ darkMode: false, halamanAwal: "toko" });
    expect(await db.outbox.count()).toBe(0);
    const meta = await db.meta.get("meta");
    expect(Number(meta!.nextOrderId)).toBeGreaterThanOrEqual(2);
  });

  it("server disabled keeps switch off with a message", async () => {
    const server = new FakeServer();
    server.enabled = false;
    const db = await freshDb();
    const engine = new SyncEngine(server.fetch as typeof fetch);
    await engine.init(db);
    await engine.enable();
    expect(engine.getState().phase).toBe("off");
    expect(engine.getState().message).toContain("belum diaktifkan");
  });

  it("second device pulls records and preferences", async () => {
    const server = new FakeServer();
    server.prefs = { darkMode: true, halamanAwal: "beranda" };
    server.records.set("order:7", {
      kind: "order",
      id: 7,
      rev: 1,
      server_seq: ++server.seq,
      updated_at: "2026-12-20T00:00:00.000Z",
      deleted: false,
      payload: { id: 7, name: "Dari HP lain", status: "ORDERED" },
      epoch: 1,
    });
    const db = await freshDb();
    await db.meta.put(META as never, "meta");
    await db.syncMeta.put({ key: "switchOn", value: true });
    await db.syncMeta.put({ key: "initialDone", value: true });
    const engine = new SyncEngine(server.fetch as typeof fetch);
    await engine.init(db);
    const order = await db.orders.get(7);
    expect((order as unknown as Record<string, unknown>).name).toBe("Dari HP lain");
    const meta = await db.meta.get("meta");
    const settings = meta!.settings as Record<string, unknown>;
    expect(settings.darkMode).toBe(true);
    expect(settings.halamanAwal).toBe("beranda");
  });

  it("mutation while on queues outbox and pushes on sync", async () => {
    const server = new FakeServer();
    const db = await freshDb();
    await db.meta.put(META as never, "meta");
    const engine = new SyncEngine(server.fetch as typeof fetch);
    await engine.init(db);
    await engine.enable();
    await db.buyers.put({ id: 5, name: "Customer B" } as never);
    await new Promise((r) => setTimeout(r, 50));
    expect(await db.outbox.count()).toBe(1);
    await engine.syncNow();
    expect(server.records.has("buyer:5")).toBe(true);
    expect(await db.outbox.count()).toBe(0);
  });

  it("read-only pulls but never records outbox", async () => {
    const server = new FakeServer();
    server.role = "read_only";
    const db = await freshDb();
    await db.meta.put(META as never, "meta");
    await db.syncMeta.put({ key: "initialDone", value: true });
    const engine = new SyncEngine(server.fetch as typeof fetch);
    await engine.init(db);
    await engine.enable();
    expect(engine.isReadOnly()).toBe(true);
    await db.orders.put({ id: 3, name: "X" } as never);
    await new Promise((r) => setTimeout(r, 50));
    expect(await db.outbox.count()).toBe(0);
  });

  it("sync failure lands in the error log with safe detail", async () => {
    const server = new FakeServer();
    const db = await freshDb();
    await db.meta.put(META as never, "meta");
    const failing = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === "/api/sync/push") {
        return new Response(JSON.stringify({ error: "internal_error" }), {
          status: 500,
          headers: { "content-type": "application/json" },
        });
      }
      return server.fetch(input, init);
    }) as typeof fetch;
    const engine = new SyncEngine(failing);
    await engine.init(db);
    await engine.enable();
    expect(engine.getState().phase).toBe("error");
    expect(engine.getState().message).toContain("SYNC_PUSH");
    expect(engine.getState().lastError?.code).toBe("SYNC_PUSH");
    await new Promise((r) => setTimeout(r, 50));
    const entries = await db.errorLog.toArray();
    const syncEntry = entries.find((e) => e.code === "SYNC_PUSH");
    expect(syncEntry?.operation).toBe("sync.push");
    expect(syncEntry?.detail).toContain("HTTP 500");
    expect(syncEntry?.detail).toContain("internal_error");
    expect(syncEntry?.detail).toContain("/api/sync/push");
    expect(JSON.stringify(syncEntry)).not.toContain("example.com");
  });


  it("empty device enabling after Shu adopts her profile, never overwrites", async () => {
    const server = new FakeServer();
    const shuDb = await freshDb();
    await shuDb.meta.put(META as never, "meta");
    const shu = new SyncEngine(server.fetch as typeof fetch);
    await shu.init(shuDb);
    await shu.enable();
    expect(
      (server.records.get("settings:1")!.payload as Record<string, unknown>)
        .settings,
    ).toMatchObject({ name: "ByShu" });

    const emptyDb = await freshDb();
    const empty = new SyncEngine(server.fetch as typeof fetch);
    await empty.init(emptyDb);
    await empty.enable();
    const payload = server.records.get("settings:1")!.payload as Record<
      string,
      unknown
    >;
    expect(payload.settings).toMatchObject({ name: "ByShu" });
    const meta = await emptyDb.meta.get("meta");
    expect((meta!.settings as Record<string, unknown>).name).toBe("ByShu");
  });

  it("Shu enabling after an empty-device login overwrites the default", async () => {
    const server = new FakeServer();
    const emptyDb = await freshDb();
    const empty = new SyncEngine(server.fetch as typeof fetch);
    await empty.init(emptyDb);
    await empty.enable();
    const seeded = server.records.get("settings:1")!;
    expect(
      (seeded.payload as Record<string, unknown>).settings,
    ).toMatchObject({ name: "" });
    expect(seeded.updated_at).toBe(new Date(0).toISOString());

    const shuDb = await freshDb();
    await shuDb.meta.put(META as never, "meta");
    const shu = new SyncEngine(server.fetch as typeof fetch);
    await shu.init(shuDb);
    await shu.enable();
    const payload = server.records.get("settings:1")!.payload as Record<
      string,
      unknown
    >;
    expect(payload.settings).toMatchObject({ name: "ByShu" });
  });

  it("a later customized settings edit still wins via LWW", async () => {
    const server = new FakeServer();
    const shuDb = await freshDb();
    await shuDb.meta.put(META as never, "meta");
    const shu = new SyncEngine(server.fetch as typeof fetch);
    await shu.init(shuDb);
    await shu.enable();

    const otherDb = await freshDb();
    const other = new SyncEngine(server.fetch as typeof fetch);
    await other.init(otherDb);
    await other.enable();
    const meta = (await otherDb.meta.get("meta")) as Record<string, unknown>;
    const settings = meta.settings as Record<string, unknown>;
    settings.name = "ByShu Baru";
    meta.settingsUpdatedAt = new Date(Date.now() + 60_000).toISOString();
    await otherDb.meta.put(meta as never, "meta");
    await new Promise((r) => setTimeout(r, 50));
    await other.syncNow();
    const payload = server.records.get("settings:1")!.payload as Record<
      string,
      unknown
    >;
    expect(payload.settings).toMatchObject({ name: "ByShu Baru" });
    await shu.syncNow();
    const shuMeta = await shuDb.meta.get("meta");
    expect((shuMeta!.settings as Record<string, unknown>).name).toBe(
      "ByShu Baru",
    );
  });

  it("image upload survives a receiver-sensitive fetch", async () => {
    const server = new FakeServer();
    const receiverSensitive = function (
      this: unknown,
      input: RequestInfo | URL,
      init?: RequestInit,
    ): Promise<Response> {
      if (this !== undefined && this !== globalThis) {
        throw new TypeError("Illegal invocation");
      }
      return server.fetch(input, init);
    };
    const db = await freshDb();
    await db.meta.put(META as never, "meta");
    await db.orders.put({
      id: 1,
      name: "Pesanan Bergambar",
      status: "ORDERED",
      updatedAt: "2026-12-20T00:00:00.000Z",
      img: "data:image/jpeg;base64,/9j/4AAQSkZJRg==",
    } as never);
    const engine = new SyncEngine(receiverSensitive as typeof fetch);
    await engine.init(db);
    await engine.enable();
    expect(engine.getState().phase).toBe("on");
    expect(server.images.size).toBe(1);
  });

  it("chip name override wins over Google name and email fallback", () => {
    expect(chipName("Shu", "admin@example.com", "Admin")).toBe("Admin");
    expect(chipName("Rein", "rein@example.com", "tech support")).toBe(
      "tech support",
    );
    expect(chipName("Shu", "admin@example.com", null)).toBe("Shu");
    expect(chipName(null, "admin@example.com", null)).toBe("admin");
  });

  it("conflict diff labels changed fields only", () => {
    const diff = conflictDiff(
      { id: 1, status: "DELIVERED", qty: 2, note: "a" },
      { id: 1, status: "ORDERED", qty: 2, note: "b" },
    );
    expect(diff).toEqual([
      { label: "Status", current: "DELIVERED", losing: "ORDERED" },
      { label: "Catatan", current: "a", losing: "b" },
    ]);
  });
});
