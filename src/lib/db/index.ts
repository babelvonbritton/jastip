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
    this.version(13).stores({ ...v12, activity: "++id, at, kind" });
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

export const DEXIE_SCHEMA_VERSION = 14;
