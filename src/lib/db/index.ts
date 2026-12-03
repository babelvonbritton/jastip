import Dexie, { type Table } from "dexie";
import type { LegacyBuyer, LegacyOrder, LegacyProduct, LegacyTrashEntry } from "./types";

// IndexedDB schema for JastipDB v11, mirroring the single-file app's stores
// (v10) plus fine-grained indexes. Same database name; the version bump
// from 10 adds the indexes, Dexie keeps the data. No global instance:
// callers create one with createJastipDatabase and pass it to a repository.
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

  constructor(name = "JastipDB") {
    super(name);
    this.version(11).stores({
      orders: "id, status, date, [status+date], buyerId, productId, invNo",
      invoices: "id, *orderIds, date",
      buyers: "id, name, city",
      meta: "",
      images: "",
      products: "id, code, name",
      folders: "id",
      trash: "id, kind, deletedAt, expiresAt, [kind+deletedAt]",
    });
  }
}

export function createJastipDatabase(name = "JastipDB"): JastipDatabase {
  return new JastipDatabase(name);
}

// The Dexie schema version; IndexedDB stores it ×10 (v11 → IDB 110),
// which is what the Setting screen's "IDB Schema" line shows.
export const DEXIE_SCHEMA_VERSION = 11;
