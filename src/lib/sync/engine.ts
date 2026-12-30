import type { JastipDatabase } from "../db/index";
import { DEFAULT_SETTINGS, type MetaRecord } from "../orders/types";
import { normalizeMeta } from "../db/repositories";
import type { ErrorCode } from "../errors/codes";
import { DexieErrorLogRepository, reportError } from "../errors/log";
import { toast } from "../toast";
import { sha256Hex, sniffRasterImage } from "../orders/images";
import {
  createSyncApi,
  isTimeoutError,
  syncErrorDetail,
  syncErrorMessage,
  withTimeout,
  IMAGE_TIMEOUT_MS,
  SyncApiError,
  type FetchImpl,
  type PushItemWire,
  type SyncApi,
} from "./api";
import {
  ID_KINDS,
  INITIAL_SYNC_STATE,
  PREF_KEYS,
  SHOP_SETTING_KEYS,
  recordKey,
  type IdKind,
  type SyncAccount,
  type SyncConflictEntry,
  type SyncKind,
  type SyncOutboxEntry,
  type SyncRole,
  type SyncState,
} from "./types";

const TABLE_FOR: Record<Exclude<SyncKind, "settings">, string> = {
  order: "orders",
  buyer: "buyers",
  product: "products",
  invoice: "invoices",
  folder: "folders",
};
const KIND_FOR_TABLE: Record<string, SyncKind> = {
  orders: "order",
  buyers: "buyer",
  products: "product",
  invoices: "invoice",
  folders: "folder",
};
const PUSH_BATCH = 200;
const DEBOUNCE_MS = 2000;
const ERROR_LOG_THROTTLE_MS = 10 * 60_000;
const ACTIVITY_PING_GAP_MS = 5 * 60_000;
const ID_BLOCK_LOW_WATER = 100;

export const PENDING_EPOCH_MESSAGE =
  "Data lokal sudah diganti, tetapi data cloud lama belum terhapus. " +
  "Penggantian menunggu sinkronisasi aktif dan koneksi internet; " +
  "sinkronisasi ditahan agar data lama tidak kembali.";

export const SUPER_ADMIN_EPOCH_MESSAGE =
  "Data lokal sudah diganti, tetapi data cloud belum terhapus karena " +
  "penggantian data cloud hanya bisa dilakukan akun super admin. " +
  "Masuk dengan akun super admin di perangkat ini untuk menyelesaikan " +
  "penggantian; sinkronisasi ditahan agar data lama tidak kembali.";

type Listener = (state: SyncState) => void;

interface IdBlock {
  start: number;
  end: number;
}

function randomId(): string {
  const c = globalThis.crypto;
  if (c && "randomUUID" in c) return c.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

// Data URL to Blob for the presigned upload.
export function dataUrlToBlob(dataUrl: string): Blob {
  const [head, body = ""] = dataUrl.split(",", 2);
  const mime = /data:([^;]+)/.exec(head)?.[1] ?? "image/jpeg";
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

// Blob to data URL for the local images table.
export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export function isFactoryDefaultShop(meta: MetaRecord): boolean {
  const settings = meta.settings as unknown as Record<string, unknown>;
  const defaults = DEFAULT_SETTINGS as unknown as Record<string, unknown>;
  return (
    SHOP_SETTING_KEYS.every((k) => settings[k] === defaults[k]) &&
    !meta.logoData &&
    Object.keys(meta.ops ?? {}).length === 0 &&
    Object.keys(meta.opsBatch ?? {}).length === 0 &&
    meta._opsMode === "folder"
  );
}

export function settingsStamp(meta: MetaRecord): string {
  if (meta.settingsUpdatedAt) return meta.settingsUpdatedAt;
  if (isFactoryDefaultShop(meta)) return new Date(0).toISOString();
  return new Date().toISOString();
}

export class SyncEngine {
  private db: JastipDatabase | null = null;
  private api: SyncApi;
  private fetchImpl: FetchImpl;
  private state: SyncState = { ...INITIAL_SYNC_STATE };
  private listeners = new Set<Listener>();
  private switchOn = false;
  private deviceId = "";
  private epoch = 1;
  private cursor = 0;
  private initialDone = false;
  private blocks: Partial<Record<IdKind, IdBlock>> = {};
  private imageHashes: Record<string, string> = {};
  private invoiceCounters = { id: 0, no: 0 };
  private suppress = 0;
  private hooksInstalled = false;
  private syncPromise: Promise<void> | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private prefsTimer: ReturnType<typeof setTimeout> | null = null;
  private loggedAt = new Map<string, number>();
  private skipSettingsSnapshot = false;
  private lastActivityPingAt = 0;
  private activityPingInFlight = false;
  private pendingEpochBump = false;
  private everSynced = false;
  private lastKnownRole: SyncRole | null = null;
  private epochBumpBlocked: { email: string; role: SyncRole } | null = null;
  onDataChanged: (() => void) | null = null;

  constructor(
    fetchImpl: FetchImpl = fetch,
    opts: { apiTimeoutMs?: number; imageTimeoutMs?: number } = {},
  ) {
    this.fetchImpl = withTimeout(
      (input, init) => fetchImpl(input, init),
      opts.imageTimeoutMs ?? IMAGE_TIMEOUT_MS,
    );
    this.api = createSyncApi(this.fetchImpl, opts.apiTimeoutMs);
  }

  getState(): SyncState {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private setState(patch: Partial<SyncState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener(this.state);
  }

  // Whether the recorded super-admin block applies to the current account.
  private epochBumpBlockedForCurrent(): boolean {
    const account = this.state.account;
    return (
      !!this.epochBumpBlocked &&
      !!account &&
      this.epochBumpBlocked.email === account.email &&
      this.epochBumpBlocked.role === account.role
    );
  }

  // Pending epoch state outranks transient sync messages.
  private messageOrPending(fallback: string | null): string | null {
    if (!this.pendingEpochBump) return fallback;
    return this.epochBumpBlocked &&
      (!this.state.account || this.epochBumpBlockedForCurrent())
      ? SUPER_ADMIN_EPOCH_MESSAGE
      : PENDING_EPOCH_MESSAGE;
  }

  reportFailure(
    code: ErrorCode,
    operation: string,
    err: unknown,
    opts: { background?: boolean } = {},
  ): void {
    const detail = syncErrorDetail(err);
    const errorName = err instanceof Error ? err.name || "Error" : "Error";
    this.setState({
      lastError: {
        at: new Date().toISOString(),
        code,
        operation,
        errorName,
        detail,
      },
    });
    if (!this.db) return;
    const offline = err instanceof SyncApiError && err.code === "offline";
    if (opts.background && offline) return;
    const key = `${code}:${operation}:${detail}`;
    const now = Date.now();
    if (opts.background && now - (this.loggedAt.get(key) ?? 0) < ERROR_LOG_THROTTLE_MS) {
      return;
    }
    this.loggedAt.set(key, now);
    void reportError(
      new DexieErrorLogRepository(this.db),
      code,
      operation,
      err,
      detail,
    );
  }

  // Read-only follows the last known role once this device has synced.
  isReadOnly(): boolean {
    const role =
      this.state.account?.role ?? (this.everSynced ? this.lastKnownRole : null);
    return role === "read_only";
  }

  // Persists the verified account and its role for later gating.
  private async recordAccount(
    account: SyncAccount,
    sessionAbsoluteExpiresAt?: string | null,
  ): Promise<void> {
    this.everSynced = true;
    this.lastKnownRole = account.role;
    const expiry =
      sessionAbsoluteExpiresAt ?? this.state.sessionAbsoluteExpiresAt;
    this.setState({
      account,
      everSynced: true,
      lastKnownRole: account.role,
      sessionAbsoluteExpiresAt: expiry,
    });
    await Promise.all([
      this.metaSet("account", account),
      this.metaSet("everSynced", true),
      this.metaSet("lastKnownRole", account.role),
      this.metaSet("sessionAbsoluteExpiresAt", expiry),
    ]);
  }

  isOn(): boolean {
    return this.switchOn;
  }

  private async metaGet<T>(key: string, fallback: T): Promise<T> {
    const row = await this.db!.syncMeta.get(key);
    return row ? (row.value as T) : fallback;
  }

  private async metaSet(key: string, value: unknown): Promise<void> {
    await this.db!.syncMeta.put({ key, value });
  }

  async init(db: JastipDatabase): Promise<void> {
    this.db = db;
    this.installHooks();
    this.switchOn = await this.metaGet("switchOn", false);
    this.deviceId = await this.metaGet("deviceId", "");
    if (!this.deviceId) {
      this.deviceId = randomId();
      await this.metaSet("deviceId", this.deviceId);
    }
    this.epoch = await this.metaGet("epoch", 1);
    this.cursor = await this.metaGet("cursor", 0);
    this.initialDone = await this.metaGet("initialDone", false);
    this.blocks = await this.metaGet("blocks", {});
    this.imageHashes = await this.metaGet("imageHashes", {});
    this.invoiceCounters = await this.metaGet("invoiceCounters", { id: 0, no: 0 });
    const account = await this.metaGet<SyncAccount | null>("account", null);
    this.everSynced = await this.metaGet("everSynced", false);
    this.lastKnownRole = await this.metaGet<SyncRole | null>("lastKnownRole", null);
    if (!this.everSynced && (account || this.initialDone)) {
      this.everSynced = true;
      this.lastKnownRole = account?.role ?? this.lastKnownRole;
      await this.metaSet("everSynced", true);
      if (this.lastKnownRole) await this.metaSet("lastKnownRole", this.lastKnownRole);
    }
    const lastSyncAt = await this.metaGet<string | null>("lastSyncAt", null);
    const sessionAbsoluteExpiresAt = await this.metaGet<string | null>(
      "sessionAbsoluteExpiresAt",
      null,
    );
    this.lastActivityPingAt = await this.metaGet("lastActivityPingAt", 0);
    this.pendingEpochBump = await this.metaGet("pendingEpochBump", false);
    this.epochBumpBlocked = await this.metaGet("epochBumpBlocked", null);
    await this.refreshCounts();
    this.setState({
      account,
      everSynced: this.everSynced,
      lastKnownRole: this.lastKnownRole,
      lastSyncAt,
      pendingEpochBump: this.pendingEpochBump,
      lastActivityPingAt: this.lastActivityPingAt,
      sessionAbsoluteExpiresAt,
    });
    this.setState({ message: this.messageOrPending(null) });

    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const error = params.get("sync_error");
      const errorDetail = params.get("sync_detail");
      const returned = params.get("sync") === "return";
      if (error || returned) {
        params.delete("sync_error");
        params.delete("sync_detail");
        params.delete("sync");
        const query = params.toString();
        window.history.replaceState(
          null,
          "",
          window.location.pathname + (query ? `?${query}` : ""),
        );
      }
      if (error) {
        const err = new SyncApiError(
          403,
          error,
          errorDetail ? { detail: errorDetail } : {},
          "/api/auth/callback",
        );
        this.reportFailure("SYNC_AUTH", "sync.login", err);
        this.setState({
          phase: this.switchOn ? "needs-login" : "off",
          account: null,
          message: syncErrorMessage(err, "SYNC_AUTH"),
        });
        return;
      }
      if (returned) {
        this.switchOn = true;
        await this.metaSet("switchOn", true);
      }
      window.addEventListener("online", () => {
        if (this.switchOn) void this.syncNow();
      });
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible" && this.switchOn) {
          void this.syncNow();
        }
      });
      setInterval(() => {
        if (
          this.switchOn &&
          typeof document !== "undefined" &&
          document.visibilityState === "visible"
        ) {
          void this.syncNow();
        }
      }, 5 * 60_000);
    }
    if (this.switchOn) {
      await this.verifySession();
    } else {
      this.setState({ phase: "off" });
    }
  }

  private async verifySession(): Promise<void> {
    try {
      const me = await this.api.me();
      await this.recordAccount(accountFromMe(me), me.session_absolute_expires_at ?? null);
      this.setState({ phase: "on", message: null });
      await this.syncNow();
    } catch (err) {
      if (err instanceof SyncApiError && err.code === "unauthorized") {
        this.reportFailure("SYNC_AUTH", "sync.session", err, { background: true });
        this.setState({
          phase: "needs-login",
          account: null,
          message: this.messageOrPending(this.state.message),
        });
        await this.metaSet("account", null);
      } else if (err instanceof SyncApiError && err.code === "sync_disabled") {
        this.reportFailure("SYNC_CONFIG", "sync.session", err, { background: true });
        this.setState({
          phase: "error",
          message: this.messageOrPending(syncErrorMessage(err, "SYNC_CONFIG")),
        });
      } else {
        this.reportFailure("SYNC_AUTH", "sync.session", err, { background: true });
        this.setState({
          phase: "error",
          message: this.messageOrPending(syncErrorMessage(err, "SYNC_AUTH")),
        });
      }
    }
  }

  async enable(): Promise<void> {
    if (!this.db) return;
    this.setState({ phase: "checking", message: null });
    try {
      const config = await this.api.config();
      if (!config.enabled) throw new SyncApiError(503, "sync_disabled");
    } catch (err) {
      this.reportFailure("SYNC_CONFIG", "sync.enable", err);
      this.switchOn = true;
      await this.metaSet("switchOn", true);
      this.setState({
        phase: "error",
        message: this.messageOrPending(syncErrorMessage(err, "SYNC_CONFIG")),
      });
      return;
    }
    this.switchOn = true;
    await this.metaSet("switchOn", true);
    await this.verifySession();
  }

  async disable(): Promise<void> {
    this.switchOn = false;
    if (this.db) await this.metaSet("switchOn", false);
    this.setState({
      phase: "off",
      message: this.messageOrPending(null),
      progress: null,
    });
  }

  login(): void {
    if (typeof window === "undefined") return;
    window.location.href = `/api/auth/login?return_to=${encodeURIComponent("/?sync=return")}`;
  }

  async logout(): Promise<void> {
    try {
      await this.api.logout();
    } catch (err) {
      this.reportFailure("SYNC_AUTH", "sync.logout", err);
    }
    this.switchOn = false;
    if (this.db) {
      await this.metaSet("switchOn", false);
      await this.metaSet("account", null);
    }
    this.setState({
      phase: "off",
      account: null,
      sessionAbsoluteExpiresAt: null,
      message: this.messageOrPending(null),
    });
  }

  private async refreshCounts(): Promise<void> {
    if (!this.db) return;
    const [queueCount, conflicts] = await Promise.all([
      this.db.outbox.count(),
      this.db.conflicts.filter((c) => !c.resolvedAt).count(),
    ]);
    this.setState({ queueCount, conflictCount: conflicts });
  }

  private async logActivity(text: string): Promise<void> {
    try {
      await this.db!.activity.add({
        at: new Date().toISOString(),
        kind: "data",
        text,
      });
    } catch (err) {
      this.reportFailure("UNKNOWN", "sync.activity", err, { background: true });
    }
  }

  private defer(fn: () => void, trans?: { on(event: string, cb: () => void): void }): void {
    if (trans && typeof trans.on === "function") trans.on("complete", fn);
    else setTimeout(fn, 0);
  }

  private installHooks(): void {
    if (!this.db || this.hooksInstalled) return;
    this.hooksInstalled = true;
    const db = this.db;
    for (const [table, kind] of Object.entries(KIND_FOR_TABLE)) {
      const t = db.table(table);
      t.hook("creating", (primKey, obj, trans) => {
        const id = Number((obj as Record<string, unknown>).id ?? primKey);
        if (id < 1) return;
        const stamp = this.stampDirty(obj as Record<string, unknown>);
        this.defer(() => void this.enqueue(kind, id, false, null, stamp), trans);
      });
      t.hook("updating", (mods, primKey, _obj, trans) => {
        const id = Number(primKey);
        if (id < 1) return;
        if (Object.keys(mods).every((k) => k === "_syncDirty")) return;
        const stamp = this.stampDirty(mods as Record<string, unknown>);
        this.defer(() => {
          if (stamp) {
            void t
              .update(id, { _syncDirty: stamp } as never)
              .catch((err: unknown) =>
                this.reportFailure("SYNC_PUSH", "sync.stamp", err, {
                  background: true,
                }),
              );
          }
          void this.enqueue(kind, id, false, null, stamp);
        }, trans);
      });
      t.hook("deleting", (primKey, obj, trans) => {
        const id = Number(primKey);
        if (id >= 1) {
          const snapshot = obj as Record<string, unknown>;
          this.defer(() => void this.enqueue(kind, id, true, snapshot), trans);
        }
      });
    }
    db.trash.hook("creating", (_primKey, obj, trans) => {
      const entry = obj as unknown as Record<string, unknown>;
      const kind = entry.kind as SyncKind;
      const id = Number(entry.origId ?? (entry.data as Record<string, unknown>)?.id);
      if (kind && id >= 1) {
        const data = entry.data as Record<string, unknown>;
        this.stampDirty(entry);
        const deletedAt = String(entry.deletedAt ?? "");
        this.defer(() => void this.enqueue(kind, id, true, data, deletedAt), trans);
      }
    });
    db.meta.hook("updating", (mods, primKey, obj, trans) => {
      if (primKey !== "meta") return;
      const before = obj as unknown as Record<string, unknown>;
      const after = mods as Record<string, unknown>;
      this.defer(() => this.onMetaChanged(before, after), trans);
    });
    db.meta.hook("creating", (primKey, obj, trans) => {
      if (primKey !== "meta") return;
      const after = obj as unknown as Record<string, unknown>;
      this.defer(() => this.onMetaChanged({}, after), trans);
    });
    const imageChanged = (key: string | number, record: boolean) => {
      delete this.imageHashes[String(key)];
      void this.metaSet("imageHashes", this.imageHashes).catch((err: unknown) =>
        this.reportFailure("SYNC_IMAGE", "sync.image.hash", err, { background: true }),
      );
      const owner = imageOwner(String(key));
      if (!owner || !record) return;
      void this.stampOwnerDirty(owner).catch((err: unknown) =>
        this.reportFailure("SYNC_IMAGE", "sync.image.stamp", err, { background: true }),
      );
      void this.enqueue(owner.kind, owner.id, false);
    };
    db.images.hook("creating", (primKey, _obj, trans) => {
      const record = this.canStamp();
      this.defer(() => imageChanged(primKey as string, record), trans);
    });
    db.images.hook("updating", (_mods, primKey, _obj, trans) => {
      const record = this.canStamp();
      this.defer(() => imageChanged(primKey as string, record), trans);
    });
    db.images.hook("deleting", (primKey, _obj, trans) => {
      const record = this.canStamp();
      this.defer(() => imageChanged(primKey as string, record), trans);
    });
  }

  private onMetaChanged(
    before: Record<string, unknown>,
    after: Record<string, unknown>,
  ): void {
    if (this.suppress > 0) return;
    const beforeSettings = (before.settings ?? {}) as Record<string, unknown>;
    const afterSettings: Record<string, unknown> = {
      ...beforeSettings,
      ...((after.settings as Record<string, unknown>) ?? {}),
    };
    for (const [key, value] of Object.entries(after)) {
      if (key.startsWith("settings.")) afterSettings[key.slice(9)] = value;
    }
    const dotted = (prefix: string) =>
      Object.keys(after).some((k) => k.startsWith(prefix));
    const shopChanged =
      SHOP_SETTING_KEYS.some((k) => beforeSettings[k] !== afterSettings[k]) ||
      dotted("ops.") ||
      dotted("opsBatch.") ||
      JSON.stringify(before.ops ?? {}) !== JSON.stringify(after.ops ?? before.ops ?? {}) ||
      JSON.stringify(before.opsBatch ?? {}) !==
        JSON.stringify(after.opsBatch ?? before.opsBatch ?? {}) ||
      before._opsMode !== (after._opsMode ?? before._opsMode) ||
      before.logoData !== (after.logoData ?? before.logoData);
    if (shopChanged && !this.isReadOnly()) {
      if (this.switchOn) {
        const stamp =
          typeof after.settingsUpdatedAt === "string"
            ? after.settingsUpdatedAt
            : new Date().toISOString();
        void this.enqueue("settings", 1, false, null, stamp);
      } else if (this.everSynced && this.db) {
        void this.db.meta
          .update("meta", { settingsUpdatedAt: new Date().toISOString() } as never)
          .catch((err: unknown) =>
            this.reportFailure("SYNC_PUSH", "sync.settings.stamp", err, {
              background: true,
            }),
          );
      }
    }
    const prefsChanged = PREF_KEYS.some(
      (k) => beforeSettings[k] !== afterSettings[k],
    );
    if (prefsChanged && this.switchOn) this.schedulePrefsPush();
  }

  // Dirty stamps continue while off once this device has synced.
  private canStamp(): boolean {
    return (
      (this.switchOn || this.everSynced) &&
      this.suppress === 0 &&
      !this.isReadOnly()
    );
  }

  // Marks a record dirty in the same write as the mutation itself.
  private stampDirty(target: Record<string, unknown>): string | undefined {
    if (!this.canStamp()) return undefined;
    const stamp = new Date().toISOString();
    target._syncDirty = stamp;
    return stamp;
  }

  // Marks a photo's owner dirty so reconcile queues it later.
  private async stampOwnerDirty(owner: {
    kind: SyncKind;
    id: number;
  }): Promise<void> {
    if (!this.db || owner.kind === "settings") return;
    const table = TABLE_FOR[owner.kind];
    await this.db.table(table).update(owner.id, {
      _syncDirty: new Date().toISOString(),
    } as never);
  }

  // Re-queues mutations whose enqueue was lost, from dirty stamps.
  private async reconcileOutbox(): Promise<void> {
    const db = this.db!;
    const queued = new Map(
      (await db.outbox.toArray()).map((e) => [e.key, e.updatedAt]),
    );
    const revs = new Map((await db.syncRev.toArray()).map((r) => [r.key, r]));
    const want = async (
      kind: SyncKind,
      id: number,
      deleted: boolean,
      payload: Record<string, unknown> | null,
      stamp: string,
    ) => {
      const key = recordKey(kind, id);
      const held = queued.get(key);
      if (held && held >= stamp) return;
      await this.enqueueInner(kind, id, deleted, payload, stamp);
      queued.set(key, stamp);
    };
    for (const [table, kind] of Object.entries(KIND_FOR_TABLE)) {
      const rows = (await db.table(table).toArray()) as Record<string, unknown>[];
      for (const row of rows) {
        const id = Number(row.id);
        if (id < 1) continue;
        const key = recordKey(kind, id);
        const dirty = typeof row._syncDirty === "string" ? row._syncDirty : "";
        const rev = revs.get(key);
        const rowStamp = recordUpdatedAt(row);
        if (dirty && (!rev || dirty > rev.updatedAt || rev.deleted)) {
          await want(kind, id, false, null, dirty);
        } else if (rev && !rev.deleted && rowStamp > rev.updatedAt) {
          await want(kind, id, false, null, rowStamp);
        } else if (!rev && this.initialDone && !queued.has(key)) {
          await want(kind, id, false, null, recordUpdatedAt(row));
        }
      }
    }
    for (const entry of await db.trash.toArray()) {
      const e = entry as unknown as Record<string, unknown>;
      const kind = e.kind as SyncKind;
      const id = Number(e.origId ?? (e.data as Record<string, unknown>)?.id);
      if (!kind || id < 1) continue;
      const key = recordKey(kind, id);
      const deletedAt = String(e.deletedAt ?? "");
      const dirty = typeof e._syncDirty === "string" ? e._syncDirty : "";
      const rev = revs.get(key);
      if ((dirty || deletedAt) && (!rev || !rev.deleted || deletedAt > rev.updatedAt)) {
        await want(kind, id, true, e.data as Record<string, unknown>, dirty || deletedAt);
      }
    }
    const rawMeta = await db.meta.get("meta");
    const meta = normalizeMeta(rawMeta as Record<string, unknown> | undefined);
    const stamp = settingsStamp(meta);
    const settingsRev = revs.get(recordKey("settings", 1));
    if (!settingsRev || stamp > settingsRev.updatedAt) {
      await want("settings", 1, false, null, stamp);
    }
  }

  private canRecord(): boolean {
    return this.switchOn && this.suppress === 0 && !this.isReadOnly();
  }

  async enqueue(
    kind: SyncKind,
    id: number,
    deleted: boolean,
    payload?: Record<string, unknown> | null,
    updatedAt?: string,
  ): Promise<void> {
    if (!this.db || !this.canRecord()) return;
    try {
      await this.enqueueInner(kind, id, deleted, payload, updatedAt);
    } catch (err) {
      this.reportFailure("SYNC_PUSH", "sync.enqueue", err, { background: true });
    }
  }

  private async enqueueInner(
    kind: SyncKind,
    id: number,
    deleted: boolean,
    payload?: Record<string, unknown> | null,
    updatedAt?: string,
  ): Promise<void> {
    if (!this.db) return;
    const key = recordKey(kind, id);
    const existing = await this.db.outbox.get(key);
    await this.db.outbox.put({
      key,
      kind,
      id,
      deleted,
      payload: deleted ? (payload ?? existing?.payload ?? null) : null,
      updatedAt: updatedAt || new Date().toISOString(),
      queuedAt: existing?.queuedAt ?? new Date().toISOString(),
      mutationId: randomId(),
    });
    await this.refreshCounts();
    this.scheduleSync();
  }

  private scheduleSync(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => void this.syncNow(), DEBOUNCE_MS);
  }

  private schedulePrefsPush(): void {
    if (this.prefsTimer) clearTimeout(this.prefsTimer);
    this.prefsTimer = setTimeout(() => void this.pushPrefs(), DEBOUNCE_MS);
  }

  async syncNow(manual = false): Promise<void> {
    if (!this.db || !this.switchOn) return;
    if (!this.state.account) {
      await this.verifySession();
      return;
    }
    if (this.syncPromise) return this.syncPromise;
    const run = async () => {
      const locks = (
        globalThis.navigator as Navigator & {
          locks?: {
            request(
              name: string,
              opts: { ifAvailable: boolean },
              cb: (lock: unknown) => Promise<void>,
            ): Promise<void>;
          };
        }
      )?.locks;
      if (locks) {
        await locks.request("byshu-sync", { ifAvailable: true }, async (lock) => {
          if (lock) await this.syncPass(manual);
        });
      } else {
        await this.syncPass(manual);
      }
    };
    this.syncPromise = run().finally(() => {
      this.syncPromise = null;
    });
    return this.syncPromise;
  }

  // Throttled entry ping; background only, never blocks sync. The
  // throttle timestamp is kept only after a successful ping, so a
  // failed ping retries on the next sync instead of staying silent.
  private pingActivity(manual = false): void {
    if (!this.db || !this.switchOn || !this.state.account || !this.deviceId) return;
    if (this.activityPingInFlight) return;
    const now = Date.now();
    if (!manual && now - this.lastActivityPingAt < ACTIVITY_PING_GAP_MS) return;
    this.activityPingInFlight = true;
    void this.api
      .activity(this.deviceId)
      .then(() => {
        this.lastActivityPingAt = now;
        this.setState({ lastActivityPingAt: now });
        return this.metaSet("lastActivityPingAt", now);
      })
      .catch((err: unknown) =>
        this.reportFailure("SYNC_ACTIVITY", "sync.activity", err, { background: true }),
      )
      .finally(() => {
        this.activityPingInFlight = false;
      });
  }

  private async syncPass(manual: boolean): Promise<void> {
    this.setState({ phase: "syncing", message: this.messageOrPending(null) });
    let stage: ErrorCode = "SYNC_AUTH";
    let operation = "sync.session";
    try {
      if (this.pendingEpochBump) {
        stage = "SYNC_PUSH";
        operation = "sync.epoch";
        if (!(await this.resolvePendingEpochBump(manual))) return;
        stage = "SYNC_AUTH";
        operation = "sync.session";
      }
      const me = await this.api.me();
      const account = accountFromMe(me);
      const roleChanged = this.state.account?.role !== account.role;
      await this.recordAccount(account, me.session_absolute_expires_at ?? null);
      this.pingActivity(manual);
      if (roleChanged && account.role === "read_only") {
        const held = await this.db!.outbox.count();
        if (held > 0) {
          this.setState({
            message: `Mode hanya lihat aktif. ${held} perubahan tertahan tidak dikirim.`,
          });
        }
      }
      stage = "SYNC_PREFS";
      operation = "sync.prefs.pull";
      await this.pullPrefs();
      if (!this.initialDone && account.role !== "read_only") {
        stage = "SYNC_PULL";
        operation = "sync.settings.check";
        await this.adoptServerSettingsIfNewer();
        stage = "SYNC_PUSH";
        operation = "sync.snapshot";
        await this.initialSnapshot();
      }
      let pushed = 0;
      if (account.role !== "read_only") {
        stage = "SYNC_PUSH";
        operation = "sync.push";
        await this.ensureIdBlocks();
        await this.reconcileOutbox();
        pushed = await this.pushOutbox();
      }
      stage = "SYNC_PULL";
      operation = "sync.pull";
      const pulled = await this.pullDelta();
      const now = new Date().toISOString();
      await this.metaSet("lastSyncAt", now);
      await this.refreshCounts();
      this.setState({
        phase: "on",
        lastSyncAt: now,
        message: this.messageOrPending(null),
        progress: null,
        lastError: null,
      });
      if (manual) {
        toast(
          pushed + pulled === 0
            ? "Sudah terbaru"
            : `Sinkron selesai · ${pushed} terkirim, ${pulled} diterima`,
        );
      }
      if (pulled > 0) this.onDataChanged?.();
    } catch (err) {
      const imageFailure =
        err instanceof SyncApiError &&
        (err.code === "image_upload_failed" ||
          err.code === "image_download_failed" ||
          err.path.startsWith("/api/images"));
      const code: ErrorCode = imageFailure ? "SYNC_IMAGE" : stage;
      this.reportFailure(code, operation, err, { background: !manual });
      if (err instanceof SyncApiError && err.code === "unauthorized") {
        this.setState({
          phase: "needs-login",
          account: null,
          message: this.messageOrPending(syncErrorMessage(err, code)),
          progress: null,
        });
        await this.metaSet("account", null);
      } else if (err instanceof SyncApiError && err.code === "sync_disabled") {
        this.setState({
          phase: "error",
          message: this.messageOrPending(syncErrorMessage(err, "SYNC_CONFIG")),
          progress: null,
        });
      } else {
        this.setState({
          phase: "error",
          message: this.messageOrPending(syncErrorMessage(err, code)),
          progress: null,
        });
        if (manual) toast(this.messageOrPending(syncErrorMessage(err, code))!);
      }
      await this.refreshCounts();
    }
  }

  private async adoptServerSettingsIfNewer(): Promise<void> {
    this.assertNoPendingEpochBump();
    const { record } = await this.api.serverSettings();
    if (!record || record.deleted === true || !record.payload) return;
    const raw = await this.db!.meta.get("meta");
    const meta = normalizeMeta(raw as Record<string, unknown> | undefined);
    const serverStamp = String(record.updated_at ?? "");
    const localStamp = settingsStamp(meta);
    if (!isFactoryDefaultShop(meta) && localStamp > serverStamp) return;
    this.suppress++;
    try {
      await this.applySettingsPayload(
        record.payload as Record<string, unknown>,
        serverStamp,
      );
    } finally {
      this.suppress--;
    }
    await this.db!.syncRev.put({
      key: recordKey("settings", 1),
      kind: "settings",
      id: 1,
      rev: Number(record.rev),
      updatedAt: serverStamp,
      deleted: false,
    });
    this.skipSettingsSnapshot = true;
    this.onDataChanged?.();
  }

  private async initialSnapshot(): Promise<void> {
    const db = this.db!;
    const entries: SyncOutboxEntry[] = [];
    const queue = (
      kind: SyncKind,
      id: number,
      deleted: boolean,
      payload: Record<string, unknown> | null,
      updatedAt: string,
    ) => {
      entries.push({
        key: recordKey(kind, id),
        kind,
        id,
        deleted,
        payload,
        updatedAt,
        queuedAt: new Date().toISOString(),
        mutationId: randomId(),
      });
    };
    for (const [table, kind] of Object.entries(KIND_FOR_TABLE)) {
      const rows = (await db.table(table).toArray()) as Record<string, unknown>[];
      for (const row of rows) {
        const id = Number(row.id);
        if (id >= 1) queue(kind, id, false, null, recordUpdatedAt(row));
      }
    }
    const trash = await db.trash.toArray();
    for (const entry of trash) {
      const kind = entry.kind as SyncKind;
      const id = Number(
        (entry as Record<string, unknown>).origId ??
          (entry.data as Record<string, unknown>)?.id,
      );
      if (kind && id >= 1 && !entries.some((e) => e.key === recordKey(kind, id))) {
        queue(
          kind,
          id,
          true,
          entry.data as Record<string, unknown>,
          String((entry as Record<string, unknown>).deletedAt ?? recordUpdatedAt(entry.data)),
        );
      }
    }
    if (!this.skipSettingsSnapshot) {
      const rawMeta = await db.meta.get("meta");
      const meta = normalizeMeta(rawMeta as Record<string, unknown> | undefined);
      queue("settings", 1, false, null, settingsStamp(meta));
    }
    this.skipSettingsSnapshot = false;
    this.suppress++;
    try {
      await db.outbox.bulkPut(entries);
    } finally {
      this.suppress--;
    }
    await this.refreshCounts();
    this.setState({
      progress: { label: "Mengunggah data awal", done: 0, total: entries.length },
    });
  }

  private async pushOutbox(): Promise<number> {
    this.assertNoPendingEpochBump();
    const db = this.db!;
    let pushed = 0;
    for (;;) {
      const batch = await db.outbox.orderBy("queuedAt").limit(PUSH_BATCH).toArray();
      if (batch.length === 0) break;
      const items: PushItemWire[] = [];
      for (const entry of batch) {
        items.push(await this.buildPushItem(entry));
      }
      let outcome;
      try {
        outcome = await this.api.push(this.deviceId, this.epoch, items);
      } catch (err) {
        if (err instanceof SyncApiError && err.code === "epoch_mismatch") {
          await this.adoptServerEpoch(Number(err.body.epoch ?? this.epoch + 1));
          return pushed;
        }
        throw err;
      }
      const byMutation = new Map(batch.map((e) => [e.mutationId, e]));
      for (const result of outcome.results) {
        const entry = byMutation.get(result.client_mutation_id);
        if (!entry) continue;
        await db.syncRev.put({
          key: entry.key,
          kind: entry.kind,
          id: entry.id,
          rev: result.rev,
          updatedAt: entry.updatedAt,
          deleted: entry.deleted,
        });
        const current = await db.outbox.get(entry.key);
        if (current && current.mutationId === entry.mutationId) {
          await db.outbox.delete(entry.key);
        }
        await this.clearDirty(entry);
        pushed++;
        if (result.status === "conflict_lost" || result.status === "conflict_won") {
          await this.logActivity(
            `Konflik sinkronisasi pada ${kindLabel(entry.kind)} #${entry.id} — versi lain disimpan untuk ditinjau`,
          );
        }
      }
      await this.refreshCounts();
      const total = this.state.progress?.total ?? 0;
      if (total > 0) {
        this.setState({
          progress: {
            label: "Mengunggah data awal",
            done: Math.min(pushed, total),
            total,
          },
        });
      }
      if (batch.length < PUSH_BATCH) break;
    }
    if (!this.initialDone && (await db.outbox.count()) === 0) {
      this.initialDone = true;
      await this.metaSet("initialDone", true);
      await this.logActivity("Sinkronisasi cloud aktif — data awal terunggah");
    }
    return pushed;
  }

  // Clears the dirty stamp a successful push has covered.
  private async clearDirty(entry: SyncOutboxEntry): Promise<void> {
    if (entry.kind === "settings") return;
    const table = entry.deleted ? this.db!.trash : this.db!.table(TABLE_FOR[entry.kind]);
    const key = entry.deleted ? `${entry.kind}:${entry.id}` : entry.id;
    const row = (await table.get(key as never)) as Record<string, unknown> | undefined;
    const dirty = row?._syncDirty;
    if (typeof dirty !== "string" || dirty > entry.updatedAt) return;
    this.suppress++;
    try {
      await table.update(key as never, { _syncDirty: undefined } as never);
    } finally {
      this.suppress--;
    }
  }

  private async buildPushItem(entry: SyncOutboxEntry): Promise<PushItemWire> {
    const db = this.db!;
    const rev = await db.syncRev.get(entry.key);
    let payload: Record<string, unknown> | null = null;
    if (entry.kind === "settings") {
      payload = await this.settingsPayload();
    } else if (entry.deleted) {
      payload = entry.payload ? stripSyncImages(entry.payload) : null;
      if (payload) await this.attachImageRefs(entry.kind, entry.id, payload);
    } else {
      const row = (await db
        .table(TABLE_FOR[entry.kind])
        .get(entry.id)) as Record<string, unknown> | undefined;
      if (row) {
        payload = stripSyncImages(row);
        await this.attachImageRefs(entry.kind, entry.id, payload);
      }
    }
    return {
      client_mutation_id: entry.mutationId,
      kind: entry.kind,
      id: entry.id,
      base_rev: rev?.rev ?? 0,
      updated_at: entry.updatedAt,
      deleted: entry.deleted || payload === null,
      payload,
    };
  }

  private async attachImageRefs(
    kind: SyncKind,
    id: number,
    payload: Record<string, unknown>,
  ): Promise<void> {
    const refs: Record<string, string> = {};
    const consider = async (refName: string, imageKey: string, inline: unknown) => {
      const stored = ((await this.db!.images.get(imageKey)) ??
        (/^\d+$/.test(imageKey)
          ? await this.db!.images.get(Number(imageKey))
          : undefined)) as string | undefined;
      const dataUrl =
        stored ?? (typeof inline === "string" && inline.startsWith("data:") ? inline : "");
      if (!dataUrl) return;
      refs[refName] = await this.uploadImage(imageKey, dataUrl);
    };
    if (kind === "order") {
      await consider("img", String(id), payload.img);
      const payments = Array.isArray(payload.payments) ? payload.payments : [];
      for (const payment of payments as Record<string, unknown>[]) {
        if (payment.hasProof || payment.proofImg) {
          await consider(
            `proof:${payment.id}`,
            `pay-${id}-${payment.id}`,
            payment.proofImg,
          );
        }
        delete payment.proofImg;
      }
    } else if (kind === "product") {
      await consider("img", `prod-${id}`, payload.img);
    }
    if (typeof payload.img === "string" && payload.img.startsWith("data:")) {
      payload.img = "";
    }
    if (Object.keys(refs).length > 0) payload._syncImages = refs;
    else delete payload._syncImages;
  }

  private async uploadImage(imageKey: string, dataUrl: string): Promise<string> {
    const blob = dataUrlToBlob(dataUrl);
    const hash = await sha256Hex(await blob.arrayBuffer());
    if (this.imageHashes[imageKey] !== hash) {
      const presign = await this.api.presignUpload(hash, blob.size);
      if (!presign.exists) {
        if (!presign.upload_url) {
          throw new SyncApiError(0, "image_upload_failed", {}, "/api/images/presign");
        }
        let res: Response;
        try {
          res = await this.fetchImpl(presign.upload_url, {
            method: "PUT",
            body: blob,
            headers: {
              "content-type": blob.type || "image/jpeg",
              "x-amz-checksum-sha256": btoa(
                String.fromCharCode(
                  ...(hash.match(/../g) ?? []).map((h) => parseInt(h, 16)),
                ),
              ),
            },
          });
        } catch (err) {
          throw new SyncApiError(
            0,
            isTimeoutError(err) ? "timeout" : "offline",
            {},
            "/api/images/presign",
          );
        }
        if (!res.ok) {
          throw new SyncApiError(res.status, "image_upload_failed", {}, "/api/images/presign");
        }
        await this.api.confirmImage(hash);
      }
      this.imageHashes[imageKey] = hash;
      await this.metaSet("imageHashes", this.imageHashes);
    }
    return hash;
  }

  private async settingsPayload(): Promise<Record<string, unknown>> {
    const raw = await this.db!.meta.get("meta");
    const meta = normalizeMeta(raw as Record<string, unknown> | undefined);
    const payload: Record<string, unknown> = {
      settings: Object.fromEntries(
        SHOP_SETTING_KEYS.map((k) => [k, meta.settings[k]]),
      ),
      ops: meta.ops,
      opsBatch: meta.opsBatch,
      _opsMode: meta._opsMode,
    };
    if (meta.logoData) {
      payload.logoHash = await this.uploadImage("logo", meta.logoData);
    }
    return payload;
  }

  private async pullDelta(): Promise<number> {
    this.assertNoPendingEpochBump();
    const db = this.db!;
    let applied = 0;
    let newConflicts = 0;
    for (;;) {
      const page = await this.api.pull(this.cursor, 500);
      if (page.epoch !== this.epoch) {
        await this.adoptServerEpoch(page.epoch);
        return applied;
      }
      const events = [
        ...page.records.map((r) => ({ seq: Number(r.server_seq), record: r })),
        ...page.conflicts.map((c) => ({ seq: Number(c.server_seq), conflict: c })),
      ].sort((a, b) => a.seq - b.seq);
      let stopped = false;
      for (const event of events) {
        if ("record" in event && event.record) {
          const kind = event.record.kind as SyncKind;
          const id = Number(event.record.id);
          const dirty = await db.outbox.get(recordKey(kind, id));
          const known = await db.syncRev.get(recordKey(kind, id));
          if (dirty && Number(event.record.rev) !== (known?.rev ?? 0)) {
            stopped = true;
            break;
          }
          await this.applyRecord(event.record);
          applied++;
        } else if ("conflict" in event && event.conflict) {
          const isNew = await this.applyConflict(event.conflict);
          if (isNew) newConflicts++;
        }
        this.cursor = event.seq;
      }
      await this.metaSet("cursor", this.cursor);
      if (stopped || !page.has_more) break;
    }
    if (newConflicts > 0) {
      await this.logActivity(
        `${newConflicts} konflik sinkronisasi baru — tinjau di Pengaturan`,
      );
      toast("Ada konflik sinkronisasi yang perlu ditinjau");
    }
    await this.refreshCounts();
    return applied;
  }

  private async applyRecord(record: Record<string, unknown>): Promise<void> {
    const db = this.db!;
    const kind = record.kind as SyncKind;
    const id = Number(record.id);
    const deleted = record.deleted === true;
    const payload = (record.payload ?? null) as Record<string, unknown> | null;
    this.suppress++;
    try {
      if (kind === "settings") {
        if (payload && !deleted) {
          await this.applySettingsPayload(payload, String(record.updated_at ?? ""));
        }
      } else if (deleted) {
        await db.table(TABLE_FOR[kind]).delete(id);
        if (payload) {
          const deletedAt = String(record.deleted_at ?? new Date().toISOString());
          await db.trash.put({
            id: `${kind}:${id}`,
            kind,
            origId: id,
            data: normalizePulledPayload(payload, id),
            deletedAt,
            expiresAt: new Date(
              new Date(deletedAt).getTime() + 7 * 24 * 3600_000,
            ).toISOString(),
            meta: {},
          } as never);
        }
      } else if (payload) {
        await db.table(TABLE_FOR[kind]).put(normalizePulledPayload(payload, id) as never);
        await db.trash.delete(`${kind}:${id}`);
        await this.downloadImages(kind, id, payload);
      }
      await db.syncRev.put({
        key: recordKey(kind, id),
        kind,
        id,
        rev: Number(record.rev),
        updatedAt: String(record.updated_at ?? ""),
        deleted,
      });
    } finally {
      this.suppress--;
    }
  }

  // Fetches image bytes with a transfer timeout and verifies the hash.
  private async fetchImageBlob(url: string, expectedHash: string): Promise<Blob> {
    let res: Response;
    try {
      res = await this.fetchImpl(url);
    } catch (err) {
      throw new SyncApiError(
        0,
        isTimeoutError(err) ? "timeout" : "offline",
        {},
        "/api/images/:hash/url",
      );
    }
    if (!res.ok) {
      throw new SyncApiError(
        res.status,
        "image_download_failed",
        {},
        "/api/images/:hash/url",
      );
    }
    let blob: Blob;
    try {
      blob = await res.blob();
    } catch (err) {
      if (isTimeoutError(err)) {
        throw new SyncApiError(0, "timeout", {}, "/api/images/:hash/url");
      }
      throw err;
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (!sniffRasterImage(bytes)) {
      throw new SyncApiError(0, "image_not_raster", {}, "/api/images/:hash/url");
    }
    if ((await sha256Hex(bytes)) !== expectedHash) {
      throw new SyncApiError(0, "image_hash_mismatch", {}, "/api/images/:hash/url");
    }
    return blob;
  }

  private async downloadImages(
    kind: SyncKind,
    id: number,
    payload: Record<string, unknown>,
  ): Promise<void> {
    const refs = (payload._syncImages ?? {}) as Record<string, string>;
    for (const [refName, hash] of Object.entries(refs)) {
      const imageKey =
        refName === "img"
          ? kind === "product"
            ? `prod-${id}`
            : String(id)
          : `pay-${id}-${refName.slice("proof:".length)}`;
      if (this.imageHashes[imageKey] === hash) continue;
      const existing =
        (await this.db!.images.get(imageKey)) ??
        (/^\d+$/.test(imageKey)
          ? await this.db!.images.get(Number(imageKey))
          : undefined);
      if (existing) {
        const existingHash = await sha256Hex(
          await dataUrlToBlob(existing as string).arrayBuffer(),
        );
        if (existingHash === hash) {
          this.imageHashes[imageKey] = hash;
          continue;
        }
      }
      const { download_url } = await this.api.imageUrl(hash);
      const dataUrl = await blobToDataUrl(
        await this.fetchImageBlob(download_url, hash),
      );
      await this.db!.images.put(
        dataUrl as never,
        (/^\d+$/.test(imageKey) ? Number(imageKey) : imageKey) as never,
      );
      this.imageHashes[imageKey] = hash;
    }
    await this.metaSet("imageHashes", this.imageHashes);
  }

  private async applySettingsPayload(
    payload: Record<string, unknown>,
    stamp?: string,
  ): Promise<void> {
    const raw = await this.db!.meta.get("meta");
    const meta = normalizeMeta(raw as Record<string, unknown> | undefined);
    const shop = (payload.settings ?? {}) as Record<string, unknown>;
    for (const key of SHOP_SETTING_KEYS) {
      if (shop[key] !== undefined) {
        (meta.settings as unknown as Record<string, unknown>)[key] = shop[key];
      }
    }
    if (payload.ops && typeof payload.ops === "object") {
      meta.ops = payload.ops as Record<string, unknown>;
    }
    if (payload.opsBatch && typeof payload.opsBatch === "object") {
      meta.opsBatch = payload.opsBatch as Record<string, unknown>;
    }
    if (typeof payload._opsMode === "string") meta._opsMode = payload._opsMode;
    if (typeof payload.logoHash === "string" && payload.logoHash) {
      if (this.imageHashes.logo !== payload.logoHash) {
        const { download_url } = await this.api.imageUrl(payload.logoHash);
        meta.logoData = await blobToDataUrl(
          await this.fetchImageBlob(download_url, payload.logoHash),
        );
        this.imageHashes.logo = payload.logoHash;
        await this.metaSet("imageHashes", this.imageHashes);
      }
    }
    if (stamp) meta.settingsUpdatedAt = stamp;
    await this.db!.meta.put(
      meta as unknown as Record<string, unknown>,
      "meta",
    );
  }

  private async applyConflict(
    conflict: Record<string, unknown>,
  ): Promise<boolean> {
    const entry: SyncConflictEntry = {
      id: Number(conflict.id),
      kind: conflict.kind as SyncKind,
      recordId: Number(conflict.record_id),
      losingPayload: (conflict.losing_payload ?? null) as Record<
        string,
        unknown
      > | null,
      losingDeleted: conflict.losing_deleted === true,
      winningRev: Number(conflict.winning_rev),
      loserName: (conflict.loser_name as string) ?? null,
      loserDevice: (conflict.loser_device as string) ?? null,
      loserUpdatedAt: String(conflict.loser_updated_at ?? ""),
      createdAt: String(conflict.created_at ?? ""),
      resolvedAt: (conflict.resolved_at as string) ?? null,
      resolution: (conflict.resolution as string) ?? null,
      resolvedByName: (conflict.resolved_by_name as string) ?? null,
    };
    const existing = await this.db!.conflicts.get(entry.id);
    await this.db!.conflicts.put(entry);
    return !existing && !entry.resolvedAt;
  }

  async listConflicts(): Promise<SyncConflictEntry[]> {
    if (!this.db) return [];
    const all = await this.db.conflicts.toArray();
    return all
      .filter((c) => !c.resolvedAt)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async currentPayload(
    kind: SyncKind,
    id: number,
  ): Promise<Record<string, unknown> | null> {
    if (!this.db || kind === "settings") return null;
    const row = await this.db.table(TABLE_FOR[kind]).get(id);
    return (row as Record<string, unknown>) ?? null;
  }

  async resolveConflict(id: number, action: "apply" | "dismiss"): Promise<void> {
    try {
      await this.api.resolveConflict(id, action);
    } catch (err) {
      this.reportFailure("SYNC_CONFLICT", `sync.conflict.${action}`, err);
      throw err;
    }
    await this.syncNow();
    this.onDataChanged?.();
  }

  async discardOutbox(): Promise<void> {
    if (!this.db) return;
    await this.db.outbox.clear();
    await this.refreshCounts();
    this.setState({ message: this.messageOrPending(null) });
  }

  // Blocks data movement while a dataset replacement waits for its epoch bump.
  private assertNoPendingEpochBump(): void {
    if (this.pendingEpochBump) {
      throw new SyncApiError(0, "pending_epoch", {}, "/api/sync/epoch");
    }
  }

  // Persists the pending epoch bump before a local dataset replacement.
  async markPendingEpochBump(): Promise<boolean> {
    if (!this.db || this.isReadOnly()) return false;
    if (!this.switchOn && !this.initialDone && !this.state.account) return false;
    await this.metaSet("pendingEpochBump", true);
    this.pendingEpochBump = true;
    this.setState({ pendingEpochBump: true, message: PENDING_EPOCH_MESSAGE });
    return true;
  }

  // Clears tables and writes sync meta in one transaction.
  private async resetTables(
    names: string[],
    meta: Record<string, unknown>,
  ): Promise<void> {
    const db = this.db!;
    const tables = names.map((name) => db.table(name));
    this.suppress++;
    try {
      await db.transaction("rw", [...tables, db.syncMeta], async () => {
        await Promise.all(tables.map((table) => table.clear()));
        await db.syncMeta.bulkPut(
          Object.entries(meta).map(([key, value]) => ({ key, value })),
        );
      });
    } finally {
      this.suppress--;
    }
  }

  // Completes a pending epoch bump; the flag clears only after server success.
  private async completePendingEpochBump(): Promise<void> {
    const { epoch } = await this.api.bumpEpoch();
    await this.resetTables(["syncRev", "outbox", "conflicts"], {
      epoch,
      cursor: 0,
      initialDone: false,
      pendingEpochBump: false,
      epochBumpBlocked: null,
    });
    this.epoch = epoch;
    this.cursor = 0;
    this.initialDone = false;
    this.pendingEpochBump = false;
    this.epochBumpBlocked = null;
    this.setState({ pendingEpochBump: false, message: null });
    await this.refreshCounts();
  }

  // Adopts a newer server epoch, superseding a held local replacement.
  private async adoptIfServerEpochAdvanced(): Promise<boolean> {
    const page = await this.api.pull(this.cursor, 1);
    if (page.epoch <= this.epoch) return false;
    this.pendingEpochBump = false;
    this.epochBumpBlocked = null;
    await this.metaSet("pendingEpochBump", false);
    await this.metaSet("epochBumpBlocked", null);
    this.setState({ pendingEpochBump: false, message: null });
    await this.adoptServerEpoch(page.epoch);
    return true;
  }

  // Resolves a pending epoch bump; false means sync stays held this pass.
  private async resolvePendingEpochBump(manual: boolean): Promise<boolean> {
    if (!manual && this.epochBumpBlockedForCurrent()) {
      const account = accountFromMe(await this.api.me());
      this.setState({ account });
      await this.metaSet("account", account);
      if (this.epochBumpBlockedForCurrent()) {
        if (await this.adoptIfServerEpochAdvanced()) return true;
        this.setState({
          phase: "on",
          message: SUPER_ADMIN_EPOCH_MESSAGE,
          progress: null,
        });
        return false;
      }
    }
    try {
      await this.completePendingEpochBump();
      return true;
    } catch (err) {
      if (
        !(
          err instanceof SyncApiError &&
          err.status === 403 &&
          err.code === "super_admin_only"
        )
      ) {
        throw err;
      }
      const account = this.state.account;
      this.epochBumpBlocked = account
        ? { email: account.email, role: account.role }
        : null;
      await this.metaSet("epochBumpBlocked", this.epochBumpBlocked);
      this.reportFailure("SYNC_PUSH", "sync.epoch", err, { background: true });
      if (await this.adoptIfServerEpochAdvanced()) return true;
      this.setState({
        phase: "on",
        message: SUPER_ADMIN_EPOCH_MESSAGE,
        progress: null,
      });
      if (manual) toast(SUPER_ADMIN_EPOCH_MESSAGE);
      return false;
    }
  }

  private async adoptServerEpoch(epoch: number): Promise<void> {
    this.assertNoPendingEpochBump();
    await this.resetTables(
      [
        "orders",
        "buyers",
        "products",
        "invoices",
        "folders",
        "trash",
        "images",
        "outbox",
        "conflicts",
        "syncRev",
      ],
      { epoch, cursor: 0, initialDone: true, imageHashes: {} },
    );
    this.epoch = epoch;
    this.cursor = 0;
    this.initialDone = true;
    this.imageHashes = {};
    await this.logActivity("Data diganti dari perangkat lain — salinan lokal diperbarui");
    await this.pullDelta();
    this.onDataChanged?.();
  }

  async notifyDatasetReplaced(): Promise<void> {
    if (!this.db || this.isReadOnly()) return;
    if (!this.pendingEpochBump && !(await this.markPendingEpochBump())) return;
    if (this.switchOn && this.state.account) await this.syncNow();
    if (this.pendingEpochBump) toast(this.messageOrPending(PENDING_EPOCH_MESSAGE)!);
  }

  async notifyDatasetMerged(): Promise<void> {
    if (!this.db || !this.switchOn || this.isReadOnly()) return;
    try {
      this.initialDone = false;
      await this.metaSet("initialDone", false);
    } catch (err) {
      this.reportFailure("SYNC_PUSH", "sync.merge_notify", err);
      throw err;
    }
    await this.syncNow();
  }

  private async ensureIdBlocks(): Promise<void> {
    const db = this.db!;
    const raw = await db.meta.get("meta");
    const meta = normalizeMeta(raw as Record<string, unknown> | undefined);
    const counters: Record<string, number> = {
      order: meta.nextOrderId,
      buyer: meta.nextBuyerId,
      product: meta.nextProductId,
      folder: meta.nextFolderId,
      invoice: Math.max(this.invoiceCounters.id, meta.nextInvId),
      invoice_no: Math.max(this.invoiceCounters.no, meta.nextInvId),
    };
    let metaChanged = false;
    for (const kind of ID_KINDS) {
      let block = this.blocks[kind];
      if (!block || counters[kind] > block.end - ID_BLOCK_LOW_WATER) {
        const allocated = await this.api.idBlock(kind, this.deviceId);
        block = { start: allocated.range_start, end: allocated.range_end };
        this.blocks[kind] = block;
        if (counters[kind] < block.start) counters[kind] = block.start;
      }
    }
    if (counters.order !== meta.nextOrderId) { meta.nextOrderId = counters.order; metaChanged = true; }
    if (counters.buyer !== meta.nextBuyerId) { meta.nextBuyerId = counters.buyer; metaChanged = true; }
    if (counters.product !== meta.nextProductId) { meta.nextProductId = counters.product; metaChanged = true; }
    if (counters.folder !== meta.nextFolderId) { meta.nextFolderId = counters.folder; metaChanged = true; }
    this.invoiceCounters = { id: counters.invoice, no: counters.invoice_no };
    await this.metaSet("blocks", this.blocks);
    await this.metaSet("invoiceCounters", this.invoiceCounters);
    if (metaChanged) {
      this.suppress++;
      try {
        await db.meta.put(meta as unknown as Record<string, unknown>, "meta");
      } finally {
        this.suppress--;
      }
    }
  }

  nextInvoiceIds(): { id: number; invNo: number } | null {
    if (!this.switchOn || this.isReadOnly()) return null;
    if (this.invoiceCounters.id === 0 || this.invoiceCounters.no === 0) return null;
    const ids = { id: this.invoiceCounters.id, invNo: this.invoiceCounters.no };
    this.invoiceCounters = { id: ids.id + 1, no: ids.invNo + 1 };
    void this.metaSet("invoiceCounters", this.invoiceCounters).catch(
      (err: unknown) =>
        this.reportFailure("SYNC_PUSH", "sync.invoice_ids", err, { background: true }),
    );
    const block = this.blocks.invoice;
    const noBlock = this.blocks.invoice_no;
    if (
      (block && this.invoiceCounters.id > block.end - ID_BLOCK_LOW_WATER) ||
      (noBlock && this.invoiceCounters.no > noBlock.end - ID_BLOCK_LOW_WATER)
    ) {
      void this.syncNow();
    }
    return ids;
  }

  private async pullPrefs(): Promise<void> {
    const { prefs } = await this.api.getPrefs();
    if (!prefs) {
      await this.pushPrefs();
      return;
    }
    const raw = await this.db!.meta.get("meta");
    const meta = normalizeMeta(raw as Record<string, unknown> | undefined);
    let changed = false;
    for (const key of PREF_KEYS) {
      if (prefs[key] !== undefined && meta.settings[key] !== prefs[key]) {
        (meta.settings as unknown as Record<string, unknown>)[key] = prefs[key];
        changed = true;
      }
    }
    if (changed) {
      this.suppress++;
      try {
        await this.db!.meta.put(meta as unknown as Record<string, unknown>, "meta");
      } finally {
        this.suppress--;
      }
      this.onDataChanged?.();
    }
  }

  async pushPrefs(): Promise<void> {
    if (!this.db || !this.switchOn || !this.state.account) return;
    const raw = await this.db.meta.get("meta");
    const meta = normalizeMeta(raw as Record<string, unknown> | undefined);
    const prefs = Object.fromEntries(PREF_KEYS.map((k) => [k, meta.settings[k]]));
    try {
      await this.api.putPrefs(prefs);
    } catch (err) {
      this.reportFailure("SYNC_PREFS", "sync.prefs.push", err, { background: true });
    }
  }

  // Account management passthroughs (super admin only server-side).
  adminApi(): SyncApi {
    return this.api;
  }

  fetchUsage() {
    return this.api.usage();
  }
}

function accountFromMe(me: {
  email: string;
  role: string;
  display_name: string | null;
  chip_name?: string | null;
  avatar_url: string | null;
}): SyncAccount {
  return {
    email: me.email,
    role: me.role as SyncRole,
    displayName: me.display_name,
    chipName: me.chip_name ?? null,
    avatarUrl: me.avatar_url,
  };
}

// Best local change stamp for snapshot ordering.
function recordUpdatedAt(row: Record<string, unknown>): string {
  for (const key of ["updatedAt", "createdDate", "createdAt", "date"]) {
    const value = row[key];
    if (typeof value === "string" && value && !Number.isNaN(Date.parse(value))) {
      return new Date(value).toISOString();
    }
  }
  return new Date(0).toISOString();
}

// Removes sync-only image references before a payload lands locally.
function stripSyncImages(
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const copy = { ...payload };
  delete copy._syncImages;
  delete copy._syncDirty;
  return copy;
}

const BLOCKED_PAYLOAD_KEYS = new Set([
  "__proto__",
  "constructor",
  "prototype",
  "_syncDirty",
]);

// Deep-cleans a pulled payload under size and shape caps.
function cleanPulledValue(value: unknown, depth: number): unknown {
  if (depth > 6) return null;
  if (typeof value === "string") return value.slice(0, 50_000);
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "boolean" || value === null) return value;
  if (Array.isArray(value)) {
    return value.slice(0, 1000).map((v) => cleanPulledValue(v, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>).slice(0, 200)) {
      if (BLOCKED_PAYLOAD_KEYS.has(key)) continue;
      out[key] = cleanPulledValue(v, depth + 1);
    }
    return out;
  }
  return null;
}

// Normalizes a pulled record payload before it lands in IndexedDB.
function normalizePulledPayload(
  payload: Record<string, unknown>,
  id: number,
): Record<string, unknown> {
  const clean = cleanPulledValue(stripSyncImages(payload), 0) as Record<
    string,
    unknown
  >;
  clean.id = id;
  for (const key of ["img", "logoData", "proofImg"]) {
    const v = clean[key];
    if (typeof v === "string" && /^https?:\/\//i.test(v)) clean[key] = "";
  }
  return clean;
}

// Which record owns an images-table key.
function imageOwner(key: string): { kind: SyncKind; id: number } | null {
  if (/^\d+$/.test(key)) return { kind: "order", id: Number(key) };
  const product = /^prod-(\d+)$/.exec(key);
  if (product) return { kind: "product", id: Number(product[1]) };
  const proof = /^pay-(\d+)-\d+$/.exec(key);
  if (proof) return { kind: "order", id: Number(proof[1]) };
  return null;
}

export function kindLabel(kind: SyncKind): string {
  switch (kind) {
    case "order": return "pesanan";
    case "buyer": return "customer";
    case "product": return "produk";
    case "invoice": return "invoice";
    case "folder": return "folder";
    case "settings": return "pengaturan toko";
  }
}

// The app-wide engine instance the shell initializes once.
export const syncEngine = new SyncEngine();
