import Dexie, { type Table } from "dexie";
import type { LegacyOrder, LegacyProduct, LegacyTrashEntry } from "./types";

// IndexedDB schema for JastipDB v10, mirroring the single-file app's stores.
// Same database name and version, so a future migration can open the old
// database directly. No global instance: callers create one with
// createJastipDatabase and pass it to a repository.
export class JastipDatabase extends Dexie {
  orders!: Table<LegacyOrder, string>;
  invoices!: Table<Record<string, unknown>, string>;
  buyers!: Table<Record<string, unknown>, string>;
  meta!: Table<Record<string, unknown>, string>;
  images!: Table<unknown, string>;
  products!: Table<LegacyProduct, string>;
  folders!: Table<Record<string, unknown>, string>;
  trash!: Table<LegacyTrashEntry, string>;

  constructor(name = "JastipDB") {
    super(name);
    this.version(10).stores({
      orders: "id",
      invoices: "id",
      buyers: "id",
      meta: "",
      images: "",
      products: "id",
      folders: "id",
      trash: "id",
    });
  }
}

export function createJastipDatabase(name = "JastipDB"): JastipDatabase {
  return new JastipDatabase(name);
}
