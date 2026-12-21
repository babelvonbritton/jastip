import Dexie, { type Table } from "dexie";
import type { LegacyBuyer, LegacyOrder, LegacyProduct, LegacyTrashEntry } from "./types";
import type { ErrorLogEntry } from "../errors/log";
import type { ActivityEntry } from "../activity";
import type {
  SyncConflictEntry,
  SyncMetaEntry,
  SyncOutboxEntry,
  SyncRevEntry,
} from "../sync/types";

// IndexedDB schema for JastipDB v14, mirroring the single-file app's stores
// (v10) plus fine-grained indexes (v11), the durable error log (v12)
// and the dashboard activity log (v13).
// Same database name; the version bumps are additive, Dexie keeps the
// data. No global instance: callers create one with
// createJastipDatabase and pass it to a repository.
//
// Every index serves a query the app actually runs (granular, not coarse):
// orders — status subtab counts ([status+date]), trim-to-recent (date),
// buyer history (buyerId), product lookup (productId), invoice pin (invNo);
// buyers — picker search/sort (name, city); products — autocomplete
// (code, name); invoices — "which invoice holds order X" (*orderIds) and
// date sort; trash — kind list and expiry purge ([kind+deletedAt],
// expiresAt). meta/images/folders stay key-only: they are only ever
// read by key. List screens still load-then-filter in memory, exactly
// like the old app; the indexes cover the structured lookups.
export class JastipDatabase extends Dexie {
  orders!: Table<LegacyOrder, string | number>;
  invoices!: Table<Record<string, unknown>, string | number>;
  buyers!: Table<LegacyBuyer, string | number>;
  meta!: Table<Record<string, unknown>, string>;
  images!: Table<string, string | number>;
  products!: Table<LegacyProduct, string | number>;
  folders!: Table<Record<string, unknown>, string | number>;
  trash!: Table<LegacyTrashEntry, string>;
  errorLog!: Table<ErrorLogEntry, number>;
  activity!: Table<ActivityEntry, number>;
  outbox!: Table<SyncOutboxEntry, string>;
  conflicts!: Table<SyncConflictEntry, number>;
  syncMeta!: Table<SyncMetaEntry, string>;
  syncRev!: Table<SyncRevEntry, string>;

  constructor(name = "JastipDB") {
    super(name);
    const v12 = {
      orders: "id, status, date, [status+date], buyerId, productId, invNo",
      invoices: "id, *orderIds, date",
      buyers: "id, name, city",
      meta: "",
      images: "",
      products: "id, code, name",
      folders: "id",
      trash: "id, kind, deletedAt, expiresAt, [kind+deletedAt]",
      errorLog: "++id, at, code, operation",
    };
    this.version(12).stores(v12);
    // v13 adds only the activity log table; every existing store
    // keeps its shape, so the upgrade is additive.
    this.version(13).stores({ ...v12, activity: "++id, at, kind" });
    // v14 adds only the cloud-sync tables (outbox, conflict copies,
    // sync metadata, per-record server revisions). Additive like
    // v13: with the sync switch off they stay empty and unused.
    this.version(14).stores({
      ...v12,
      activity: "++id, at, kind",
      outbox: "key, kind, queuedAt",
      conflicts: "id, resolvedAt",
      syncMeta: "key",
      syncRev: "key, kind",
    });
  }
}

export function createJastipDatabase(name = "JastipDB"): JastipDatabase {
  return new JastipDatabase(name);
}

// The Dexie schema version; IndexedDB stores it ×10 (v14 → IDB
// 140). The Setting screen's "IDB Schema" line shows the Dexie
// version (v14), not the raw ×10 value.
export const DEXIE_SCHEMA_VERSION = 14;
