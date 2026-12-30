import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { JastipDatabase } from "@/lib/db/index";
import {
  PENDING_EPOCH_MESSAGE,
  SUPER_ADMIN_EPOCH_MESSAGE,
  SyncEngine,
} from "@/lib/sync/engine";
import {
  createSyncApi,
  syncErrorDetail,
  syncErrorMessage,
  SyncApiError,
} from "@/lib/sync/api";
import {
  auditText,
  chipName,
  conflictDiff,
  lastActiveText,
} from "@/features/settings/SyncSection";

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
  activityPings = 0;
  failActivity = false;
  offline = false;
  failEpoch = false;

  fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const method = init?.method ?? "GET";
    this.calls.push(`${method} ${url}`);
    if (this.offline) throw new TypeError("Failed to fetch");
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
        email: "owner@example.com",
        role: this.role,
        display_name: "Pemilik",
        avatar_url: null,
        session_absolute_expires_at: "2027-03-30T00:00:00.000Z",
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
          updated_by_name: "Pemilik",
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
    if (url === "/api/sync/epoch") {
      if (this.role !== "super_admin") {
        return json({ error: "super_admin_only" }, 403);
      }
      if (this.failEpoch) return json({ error: "internal_error" }, 500);
      this.epoch++;
      return json({ epoch: this.epoch });
    }
    if (url === "/api/activity") {
      this.activityPings++;
      if (this.failActivity) return json({ error: "not_found" }, 404);
      return json({ ok: true, last_seen_at: new Date().toISOString(), audited: true });
    }
    if (url === "/api/sync/settings") {
      const record = this.records.get("settings:1");
      return json({
        record: record && record.epoch === this.epoch ? record : null,
      });
    }
    if (url.startsWith("/api/sync/pull")) {
      const since = Number(new URLSearchParams(url.split("?")[1]).get("since") ?? 0);
      const records = [...this.records.values()]
        .filter((r) => r.epoch === this.epoch)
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
    const confirmMatch = /^\/api\/images\/([a-f0-9]+)\/confirm$/.exec(url);
    if (confirmMatch) {
      return this.images.has(confirmMatch[1])
        ? json({ confirmed: true, exists: true })
        : json({ error: "image_object_missing" }, 409);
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

  it("server disabled is transient and never turns the switch off", async () => {
    const server = new FakeServer();
    server.enabled = false;
    const db = await freshDb();
    await db.meta.put(META as never, "meta");
    const engine = new SyncEngine(server.fetch as typeof fetch);
    await engine.init(db);
    await engine.enable();
    expect(engine.getState().phase).toBe("error");
    expect(engine.isOn()).toBe(true);
    expect((await db.syncMeta.get("switchOn"))?.value).toBe(true);
    expect(engine.getState().message).toContain("belum diaktifkan");
    server.enabled = true;
    await engine.syncNow();
    expect(engine.getState().phase).toBe("on");
    expect(engine.getState().sessionAbsoluteExpiresAt).toBe(
      "2027-03-30T00:00:00.000Z",
    );
  });

  it("disabled server at startup keeps a synced switch on", async () => {
    const server = new FakeServer();
    server.enabled = false;
    const db = await freshDb();
    await db.syncMeta.put({ key: "switchOn", value: true });
    await db.syncMeta.put({ key: "everSynced", value: true });
    await db.syncMeta.put({ key: "initialDone", value: true });
    const engine = new SyncEngine(server.fetch as typeof fetch);
    await engine.init(db);
    expect(engine.getState().phase).toBe("error");
    expect(engine.isOn()).toBe(true);
    expect((await db.syncMeta.get("switchOn"))?.value).toBe(true);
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


  it("empty device enabling after the owner adopts the shop profile, never overwrites", async () => {
    const server = new FakeServer();
    const ownerDb = await freshDb();
    await ownerDb.meta.put(META as never, "meta");
    const owner = new SyncEngine(server.fetch as typeof fetch);
    await owner.init(ownerDb);
    await owner.enable();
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

  it("owner enabling after an empty-device login overwrites the default", async () => {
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

    const ownerDb = await freshDb();
    await ownerDb.meta.put(META as never, "meta");
    const owner = new SyncEngine(server.fetch as typeof fetch);
    await owner.init(ownerDb);
    await owner.enable();
    const payload = server.records.get("settings:1")!.payload as Record<
      string,
      unknown
    >;
    expect(payload.settings).toMatchObject({ name: "ByShu" });
  });

  it("a later customized settings edit still wins via LWW", async () => {
    const server = new FakeServer();
    const ownerDb = await freshDb();
    await ownerDb.meta.put(META as never, "meta");
    const owner = new SyncEngine(server.fetch as typeof fetch);
    await owner.init(ownerDb);
    await owner.enable();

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
    await owner.syncNow();
    const shuMeta = await ownerDb.meta.get("meta");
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

  it("activity ping fires on entry, background sync throttles, manual sync always pings", async () => {
    const server = new FakeServer();
    const db = await freshDb();
    await db.meta.put(META as never, "meta");
    const engine = new SyncEngine(server.fetch as typeof fetch);
    await engine.init(db);
    expect(server.activityPings).toBe(0);
    await engine.enable();
    await new Promise((r) => setTimeout(r, 20));
    expect(server.activityPings).toBe(1);
    await engine.syncNow();
    await new Promise((r) => setTimeout(r, 20));
    expect(server.activityPings).toBe(1);
    await engine.syncNow(true);
    await new Promise((r) => setTimeout(r, 20));
    expect(server.activityPings).toBe(2);
    await db.syncMeta.put({
      key: "lastActivityPingAt",
      value: Date.now() - 6 * 60_000,
    });
    const reloaded = new SyncEngine(server.fetch as typeof fetch);
    await reloaded.init(db);
    await new Promise((r) => setTimeout(r, 20));
    expect(server.activityPings).toBe(3);
  });

  it("failed activity ping keeps no throttle timestamp and retries on manual sync", async () => {
    const server = new FakeServer();
    server.failActivity = true;
    const db = await freshDb();
    await db.meta.put(META as never, "meta");
    const engine = new SyncEngine(server.fetch as typeof fetch);
    await engine.init(db);
    await engine.enable();
    await new Promise((r) => setTimeout(r, 20));
    expect(server.activityPings).toBe(1);
    expect(engine.getState().lastActivityPingAt).toBe(0);
    expect(await db.syncMeta.get("lastActivityPingAt")).toBeUndefined();
    server.failActivity = false;
    await engine.syncNow(true);
    await new Promise((r) => setTimeout(r, 20));
    expect(server.activityPings).toBe(2);
    expect(engine.getState().lastActivityPingAt).toBeGreaterThan(0);
    const stored = await db.syncMeta.get("lastActivityPingAt");
    expect(Number(stored?.value)).toBeGreaterThan(0);
    await engine.syncNow();
    await new Promise((r) => setTimeout(r, 20));
    expect(server.activityPings).toBe(2);
  });

  it("masuk audit line and last-active text read plainly", () => {
    expect(
      auditText({
        id: 1,
        at: "2026-12-23T14:00:00.000Z",
        action: "masuk",
        detail: { device_label: "Chrome · Android" },
        actor_name: "Admin",
        actor_email: "owner@example.com",
        target_name: null,
        target_email: null,
      }),
    ).toBe("masuk ke aplikasi (Chrome · Android)");
    const base = {
      email: "owner@example.com",
      role: "super_admin",
      display_name: null,
      chip_name: null,
      avatar_url: null,
      added_by: null,
      created_at: "2026-12-21T00:00:00.000Z",
      last_login_at: null,
      last_active_at: null,
      last_active_label: null,
    };
    expect(lastActiveText(base)).toBe("Belum pernah masuk");
    expect(
      lastActiveText({
        ...base,
        last_active_at: new Date().toISOString(),
        last_active_label: "Chrome · Android",
      }),
    ).toMatch(/^Terakhir aktif hari ini \d{2}[.:]\d{2} · Chrome · Android$/);
  });

  it("chip name override wins over Google name and email fallback", () => {
    expect(chipName("Pemilik", "admin@example.com", "Admin")).toBe("Admin");
    expect(chipName("Teknisi", "support@example.com", "tech support")).toBe(
      "tech support",
    );
    expect(chipName("Pemilik", "admin@example.com", null)).toBe("Pemilik");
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
  it("offline wipe pending epoch survives reload and bumps before pull", async () => {
    const server = new FakeServer();
    const db = await freshDb();
    await db.meta.put(META as never, "meta");
    await db.orders.put({
      id: 1,
      name: "Pesanan Lama",
      status: "ORDERED",
      updatedAt: "2026-12-20T00:00:00.000Z",
    } as never);
    const engine = new SyncEngine(server.fetch as typeof fetch);
    await engine.init(db);
    await engine.enable();
    expect(server.records.has("order:1")).toBe(true);

    server.offline = true;
    await engine.markPendingEpochBump();
    await db.orders.clear();
    await engine.notifyDatasetReplaced();
    expect(engine.getState().pendingEpochBump).toBe(true);
    expect(engine.getState().message).toBe(PENDING_EPOCH_MESSAGE);
    expect((await db.syncMeta.get("pendingEpochBump"))?.value).toBe(true);
    expect(engine.getState().lastError?.code).toBe("SYNC_PUSH");
    expect(engine.getState().lastError?.operation).toBe("sync.epoch");
    expect(engine.getState().lastError?.detail).toContain("/api/sync/epoch");

    await engine.syncNow();
    expect(await db.orders.count()).toBe(0);
    expect(server.epoch).toBe(1);

    const reloaded = new SyncEngine(server.fetch as typeof fetch);
    await reloaded.init(db);
    expect(reloaded.getState().pendingEpochBump).toBe(true);
    expect(reloaded.getState().message).toBe(PENDING_EPOCH_MESSAGE);
    expect(await db.orders.count()).toBe(0);

    server.offline = false;
    server.calls.length = 0;
    await reloaded.syncNow();
    const epochAt = server.calls.indexOf("POST /api/sync/epoch");
    const pushAt = server.calls.findIndex((c) => c.startsWith("POST /api/sync/push"));
    const pullAt = server.calls.findIndex((c) => c.startsWith("GET /api/sync/pull"));
    expect(epochAt).toBeGreaterThanOrEqual(0);
    expect(epochAt).toBeLessThan(pushAt);
    expect(epochAt).toBeLessThan(pullAt);
    expect(server.epoch).toBe(2);
    expect(await db.orders.count()).toBe(0);
    expect(reloaded.getState().pendingEpochBump).toBe(false);
    expect(reloaded.getState().message).toBeNull();
    expect(reloaded.getState().phase).toBe("on");
    expect((await db.syncMeta.get("pendingEpochBump"))?.value).toBe(false);
  });

  it("failed epoch bump keeps the flag and never pulls old data back", async () => {
    const server = new FakeServer();
    const db = await freshDb();
    await db.meta.put(META as never, "meta");
    await db.orders.put({
      id: 1,
      name: "Pesanan Lama",
      status: "ORDERED",
      updatedAt: "2026-12-20T00:00:00.000Z",
    } as never);
    const engine = new SyncEngine(server.fetch as typeof fetch);
    await engine.init(db);
    await engine.enable();

    await engine.markPendingEpochBump();
    await db.orders.clear();
    server.failEpoch = true;
    server.calls.length = 0;
    await engine.notifyDatasetReplaced();
    expect(engine.getState().pendingEpochBump).toBe(true);
    expect(engine.getState().message).toBe(PENDING_EPOCH_MESSAGE);
    expect(server.calls.some((c) => c.startsWith("GET /api/sync/pull"))).toBe(false);
    expect(await db.orders.count()).toBe(0);
    expect(server.epoch).toBe(1);
    await new Promise((r) => setTimeout(r, 50));
    const entries = await db.errorLog.toArray();
    const epochEntry = entries.find((e) => e.operation === "sync.epoch");
    expect(epochEntry?.code).toBe("SYNC_PUSH");
    expect(epochEntry?.detail).toContain("HTTP 500");

    server.failEpoch = false;
    await engine.syncNow();
    expect(server.epoch).toBe(2);
    expect(await db.orders.count()).toBe(0);
    expect(engine.getState().pendingEpochBump).toBe(false);
  });

  it("adopting a server epoch resets image hashes and re-downloads photos", async () => {
    const g = globalThis as Record<string, unknown>;
    g.FileReader = class {
      result: string | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      error: unknown = null;
      readAsDataURL(blob: Blob) {
        blob.arrayBuffer().then(
          (buf) => {
            this.result = `data:${blob.type || "image/jpeg"};base64,${Buffer.from(buf).toString("base64")}`;
            this.onload?.();
          },
          (err) => {
            this.error = err;
            this.onerror?.();
          },
        );
      }
    };
    try {
      const server = new FakeServer();
      server.epoch = 2;
      const hash =
        "1412c823dddce56e0f0ed27c1a2fcf269f4dac8c0cf9b02241e0fbfd861187ed";
      server.images.set(hash, new Blob([new Uint8Array([0xff, 0xd8, 0xff]), "jpeg-bytes"], { type: "image/jpeg" }));
      server.records.set("order:9", {
        kind: "order",
        id: 9,
        rev: 1,
        server_seq: ++server.seq,
        updated_at: "2026-12-21T00:00:00.000Z",
        deleted: false,
        payload: {
          id: 9,
          name: "Dari Epoch Baru",
          status: "ORDERED",
          _syncImages: { img: hash },
        },
        epoch: 2,
      });
      const db = await freshDb();
      await db.meta.put(META as never, "meta");
      await db.orders.put({ id: 1, name: "Lama", status: "ORDERED" } as never);
      await db.syncMeta.put({ key: "switchOn", value: true });
      await db.syncMeta.put({ key: "initialDone", value: true });
      await db.syncMeta.put({ key: "epoch", value: 1 });
      await db.syncMeta.put({
        key: "imageHashes",
        value: { "9": hash, "1": "stale1", logo: "stalelogo" },
      });
      const engine = new SyncEngine(server.fetch as typeof fetch);
      await engine.init(db);
      expect(await db.orders.get(1)).toBeUndefined();
      expect(await db.orders.get(9)).toBeDefined();
      const image = await db.images.get(9);
      expect(String(image)).toContain("data:image/jpeg;base64,");
      const hashes = (await db.syncMeta.get("imageHashes"))?.value as Record<
        string,
        string
      >;
      expect(hashes).not.toHaveProperty("1");
      expect(hashes).not.toHaveProperty("logo");
      expect((await db.syncMeta.get("epoch"))?.value).toBe(2);
    } finally {
      delete g.FileReader;
    }
  });

  it("api timeout rejects with a diagnosable timeout error", async () => {
    const hanging = ((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(init.signal!.reason),
        );
      })) as typeof fetch;
    const api = createSyncApi(hanging, 20);
    const err = await api.me().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SyncApiError);
    expect((err as SyncApiError).code).toBe("timeout");
    expect((err as SyncApiError).status).toBe(0);
    expect(syncErrorDetail(err)).toContain("timeout");
    expect(syncErrorDetail(err)).toContain("/api/auth/me");
    expect(syncErrorMessage(err, "SYNC_AUTH")).toContain("timeout");
  });

  it("engine surfaces a session timeout instead of hanging", async () => {
    const server = new FakeServer();
    const hangingMe = ((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === "/api/auth/me") {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(init.signal!.reason),
          );
        });
      }
      return server.fetch(input, init);
    }) as typeof fetch;
    const db = await freshDb();
    await db.meta.put(META as never, "meta");
    const engine = new SyncEngine(hangingMe, { apiTimeoutMs: 20 });
    await engine.init(db);
    await engine.enable();
    expect(engine.getState().phase).toBe("error");
    expect(engine.getState().message).toContain("timeout");
    expect(engine.getState().lastError?.detail).toContain("timeout");
    expect(engine.getState().lastError?.detail).toContain("/api/auth/me");
    await new Promise((r) => setTimeout(r, 50));
    const entries = await db.errorLog.toArray();
    expect(entries.some((e) => e.detail?.includes("timeout"))).toBe(true);
  });

  it("image download timeout surfaces as a coded sync error", async () => {
    const server = new FakeServer();
    server.epoch = 2;
    const hash = "def456";
    server.records.set("order:9", {
      kind: "order",
      id: 9,
      rev: 1,
      server_seq: ++server.seq,
      updated_at: "2026-12-21T00:00:00.000Z",
      deleted: false,
      payload: {
        id: 9,
        name: "Foto Lambat",
        status: "ORDERED",
        _syncImages: { img: hash },
      },
      epoch: 2,
    });
    const hangingStorage = ((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith("https://storage.test/")) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(init.signal!.reason),
          );
        });
      }
      return server.fetch(input, init);
    }) as typeof fetch;
    const db = await freshDb();
    await db.meta.put(META as never, "meta");
    await db.syncMeta.put({ key: "switchOn", value: true });
    await db.syncMeta.put({ key: "initialDone", value: true });
    await db.syncMeta.put({ key: "epoch", value: 2 });
    const engine = new SyncEngine(hangingStorage, { imageTimeoutMs: 20 });
    await engine.init(db);
    expect(engine.getState().phase).toBe("error");
    expect(engine.getState().lastError?.code).toBe("SYNC_IMAGE");
    expect(engine.getState().lastError?.detail).toContain("timeout");
    expect(engine.getState().message).toContain("timeout");
  });

  it("rejects a downloaded photo whose bytes do not match its hash", async () => {
    const server = new FakeServer();
    server.epoch = 2;
    const hash =
      "0111dbc398b94eacda6759809c050530868ee7e313b3381c2f95ce8b55331c50";
    server.images.set(hash, new Blob([new Uint8Array([0xff, 0xd8, 0xff]), "tampered"], { type: "image/jpeg" }));
    server.records.set("order:9", {
      kind: "order",
      id: 9,
      rev: 1,
      server_seq: ++server.seq,
      updated_at: "2026-12-21T00:00:00.000Z",
      deleted: false,
      payload: {
        id: 9,
        name: "Foto Rusak",
        status: "ORDERED",
        _syncImages: { img: hash },
      },
      epoch: 2,
    });
    const db = await freshDb();
    await db.meta.put(META as never, "meta");
    await db.syncMeta.put({ key: "switchOn", value: true });
    await db.syncMeta.put({ key: "initialDone", value: true });
    await db.syncMeta.put({ key: "epoch", value: 2 });
    const engine = new SyncEngine(server.fetch as typeof fetch);
    await engine.init(db);
    expect(engine.getState().phase).toBe("error");
    expect(engine.getState().lastError?.code).toBe("SYNC_IMAGE");
    expect(engine.getState().lastError?.detail).toContain("image_hash_mismatch");
    expect(await db.images.get(9)).toBeUndefined();
  });


  it("full-access epoch bump 403 holds honestly without hammering, manual and role change retry", async () => {
    const server = new FakeServer();
    server.role = "full_access";
    const db = await freshDb();
    await db.meta.put(META as never, "meta");
    await db.orders.put({
      id: 1,
      name: "Pesanan Lama",
      status: "ORDERED",
      updatedAt: "2026-12-20T00:00:00.000Z",
    } as never);
    const engine = new SyncEngine(server.fetch as typeof fetch);
    await engine.init(db);
    await engine.enable();
    expect(server.records.has("order:1")).toBe(true);

    await engine.markPendingEpochBump();
    await db.orders.clear();
    server.calls.length = 0;
    await engine.notifyDatasetReplaced();
    const epochCalls = () =>
      server.calls.filter((c) => c === "POST /api/sync/epoch").length;
    expect(epochCalls()).toBe(1);
    expect(engine.getState().pendingEpochBump).toBe(true);
    expect(engine.getState().message).toBe(SUPER_ADMIN_EPOCH_MESSAGE);
    expect(engine.getState().phase).toBe("on");
    expect(server.epoch).toBe(1);
    expect(await db.orders.count()).toBe(0);
    expect((await db.syncMeta.get("epochBumpBlocked"))?.value).toEqual({
      email: "owner@example.com",
      role: "full_access",
    });
    await new Promise((r) => setTimeout(r, 50));
    const epochLogs = (await db.errorLog.toArray()).filter(
      (e) => e.operation === "sync.epoch",
    );
    expect(epochLogs).toHaveLength(1);
    expect(epochLogs[0].code).toBe("SYNC_PUSH");
    expect(epochLogs[0].detail).toContain("super_admin_only");

    await engine.syncNow();
    await engine.syncNow();
    expect(epochCalls()).toBe(1);
    expect(engine.getState().message).toBe(SUPER_ADMIN_EPOCH_MESSAGE);
    expect(await db.orders.count()).toBe(0);

    await engine.syncNow(true);
    expect(epochCalls()).toBe(2);
    expect(engine.getState().pendingEpochBump).toBe(true);
    await new Promise((r) => setTimeout(r, 50));
    expect(
      (await db.errorLog.toArray()).filter((e) => e.operation === "sync.epoch"),
    ).toHaveLength(1);

    server.role = "super_admin";
    await engine.syncNow();
    expect(epochCalls()).toBe(3);
    expect(server.epoch).toBe(2);
    expect(engine.getState().pendingEpochBump).toBe(false);
    expect(engine.getState().message).toBeNull();
    expect((await db.syncMeta.get("epochBumpBlocked"))?.value).toBeNull();
    expect(await db.orders.count()).toBe(0);
  });

  it("blocked pending bump adopts a newer server epoch instead of deadlocking", async () => {
    const server = new FakeServer();
    server.role = "full_access";
    const db = await freshDb();
    await db.meta.put(META as never, "meta");
    await db.orders.put({
      id: 1,
      name: "Pesanan Lama",
      status: "ORDERED",
      updatedAt: "2026-12-20T00:00:00.000Z",
    } as never);
    const engine = new SyncEngine(server.fetch as typeof fetch);
    await engine.init(db);
    await engine.enable();

    await engine.markPendingEpochBump();
    await db.orders.put({
      id: 5,
      name: "Hasil Ganti Lokal",
      status: "ORDERED",
      updatedAt: "2026-12-21T00:00:00.000Z",
    } as never);
    await db.orders.delete(1);
    await engine.notifyDatasetReplaced();
    expect(engine.getState().message).toBe(SUPER_ADMIN_EPOCH_MESSAGE);
    expect(engine.getState().pendingEpochBump).toBe(true);

    server.epoch = 2;
    server.records.clear();
    server.records.set("order:9", {
      kind: "order",
      id: 9,
      rev: 1,
      server_seq: ++server.seq,
      updated_at: "2026-12-22T00:00:00.000Z",
      deleted: false,
      payload: { id: 9, name: "Dari Epoch Baru", status: "ORDERED" },
      epoch: 2,
    });
    server.calls.length = 0;
    await engine.syncNow();
    expect(server.calls).not.toContain("POST /api/sync/epoch");
    expect(engine.getState().pendingEpochBump).toBe(false);
    expect(engine.getState().message).toBeNull();
    expect((await db.syncMeta.get("epoch"))?.value).toBe(2);
    expect((await db.syncMeta.get("pendingEpochBump"))?.value).toBe(false);
    expect((await db.syncMeta.get("epochBumpBlocked"))?.value).toBeNull();
    expect(await db.orders.get(5)).toBeUndefined();
    expect(await db.orders.get(9)).toBeDefined();
  });


  it("reconciles a mutation whose enqueue was lost, via the dirty stamp", async () => {
    const server = new FakeServer();
    const db = await freshDb();
    await db.meta.put(META as never, "meta");
    const engine = new SyncEngine(server.fetch as typeof fetch);
    await engine.init(db);
    await engine.enable();
    // Simulate app death between mutation commit and deferred enqueue:
    // record carries a dirty stamp, outbox is empty, no syncRev.
    await db.buyers.put({
      id: 9,
      name: "Hilang Enqueue",
      _syncDirty: new Date().toISOString(),
    } as never);
    await db.outbox.clear();
    await engine.syncNow();
    expect(server.records.has("buyer:9")).toBe(true);
    const payload = server.records.get("buyer:9")!.payload as Record<string, unknown>;
    expect(payload._syncDirty).toBeUndefined();
    const row = (await db.buyers.get(9)) as unknown as Record<string, unknown>;
    expect(row._syncDirty).toBeUndefined();
  });


  it("edits while off after syncing are stamped and pushed on re-enable", async () => {
    const server = new FakeServer();
    const db = await freshDb();
    await db.meta.put(META as never, "meta");
    await db.orders.put({ id: 1, name: "Pesanan" } as never);
    await db.buyers.put({ id: 1, name: "Customer" } as never);
    await db.products.put({ id: 1, name: "Produk" } as never);
    await db.invoices.put({ id: 1, invNo: 1 } as never);
    await db.folders.put({ id: 1, name: "Folder" } as never);
    const engine = new SyncEngine(server.fetch as typeof fetch);
    await engine.init(db);
    await engine.enable();
    await engine.disable();
    server.calls.length = 0;
    await db.orders.update(1, { name: "Pesanan diubah" } as never);
    await db.buyers.update(1, { name: "Customer diubah" } as never);
    await db.products.update(1, { name: "Produk diubah" } as never);
    await db.invoices.update(1, { invNo: 2 } as never);
    await db.folders.update(1, { name: "Folder diubah" } as never);
    await db.meta.update("meta", {
      settings: { ...META.settings, name: "Toko Diubah" },
    } as never);
    await new Promise((r) => setTimeout(r, 50));
    expect(server.calls).toEqual([]);
    expect(await db.outbox.count()).toBe(0);
    for (const table of ["orders", "buyers", "products", "invoices", "folders"]) {
      const row = (await db.table(table).get(1)) as Record<string, unknown>;
      expect(typeof row._syncDirty).toBe("string");
    }
    await engine.enable();
    expect((server.records.get("order:1")!.payload as Record<string, unknown>).name).toBe("Pesanan diubah");
    expect((server.records.get("buyer:1")!.payload as Record<string, unknown>).name).toBe("Customer diubah");
    expect((server.records.get("product:1")!.payload as Record<string, unknown>).name).toBe("Produk diubah");
    expect((server.records.get("invoice:1")!.payload as Record<string, unknown>).invNo).toBe(2);
    expect((server.records.get("folder:1")!.payload as Record<string, unknown>).name).toBe("Folder diubah");
    expect(
      ((server.records.get("settings:1")!.payload as Record<string, unknown>)
        .settings as Record<string, unknown>).name,
    ).toBe("Toko Diubah");
    expect(await db.outbox.count()).toBe(0);
  });

  it("photo-only change while off after syncing stamps its owner", async () => {
    const server = new FakeServer();
    const db = await freshDb();
    await db.meta.put(META as never, "meta");
    await db.orders.put({ id: 1, name: "Pesanan" } as never);
    const engine = new SyncEngine(server.fetch as typeof fetch);
    await engine.init(db);
    await engine.enable();
    await engine.disable();
    server.calls.length = 0;
    await db.images.put(
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=",
      1,
    );
    await new Promise((r) => setTimeout(r, 50));
    expect(server.calls).toEqual([]);
    expect(await db.outbox.count()).toBe(0);
    const row = (await db.orders.get(1)) as unknown as Record<string, unknown>;
    expect(typeof row._syncDirty).toBe("string");
    await engine.enable();
    expect(server.images.size).toBe(1);
    expect(await db.outbox.count()).toBe(0);
  });

  it("never-synced device off: no stamps, no outbox, no api calls", async () => {
    const server = new FakeServer();
    const db = await freshDb();
    await db.meta.put(META as never, "meta");
    const engine = new SyncEngine(server.fetch as typeof fetch);
    await engine.init(db);
    await db.buyers.put({ id: 1, name: "Customer" } as never);
    await db.products.put({ id: 1, name: "Produk" } as never);
    await db.images.put("data:image/png;base64,AAAA", "prod-1");
    await new Promise((r) => setTimeout(r, 50));
    expect(server.calls).toEqual([]);
    expect(await db.outbox.count()).toBe(0);
    const buyer = (await db.buyers.get(1)) as unknown as Record<string, unknown>;
    const product = (await db.products.get(1)) as unknown as Record<string, unknown>;
    expect(buyer._syncDirty).toBeUndefined();
    expect(product._syncDirty).toBeUndefined();
  });

  it("read-only never stamps, even after syncing then switching off", async () => {
    const server = new FakeServer();
    server.role = "read_only";
    const db = await freshDb();
    await db.meta.put(META as never, "meta");
    await db.syncMeta.put({ key: "initialDone", value: true });
    const engine = new SyncEngine(server.fetch as typeof fetch);
    await engine.init(db);
    await engine.enable();
    expect(engine.isReadOnly()).toBe(true);
    await engine.disable();
    await db.buyers.put({ id: 1, name: "Customer" } as never);
    await new Promise((r) => setTimeout(r, 50));
    expect(await db.outbox.count()).toBe(0);
    const buyer = (await db.buyers.get(1)) as unknown as Record<string, unknown>;
    expect(buyer._syncDirty).toBeUndefined();
  });

  it("allocates a fresh id block before the counter reaches the block end", async () => {
    const server = new FakeServer();
    server.blocks.set("order", 1000);
    const db = await freshDb();
    await db.meta.put({ ...META, nextOrderId: 950 } as never, "meta");
    await db.syncMeta.put({ key: "initialDone", value: true });
    await db.syncMeta.put({
      key: "blocks",
      value: { order: { start: 1, end: 1000 } },
    });
    const engine = new SyncEngine(server.fetch as typeof fetch);
    await engine.init(db);
    await engine.enable();
    const meta = await db.meta.get("meta");
    expect(Number(meta!.nextOrderId)).toBeGreaterThanOrEqual(1001);
  });
});
