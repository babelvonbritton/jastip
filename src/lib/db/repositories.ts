import type { JastipDatabase } from "./index";

// Data access goes through these interfaces with the Dexie client
// injected, never through a global database instance.

export interface OrderRepository {
  count(): Promise<number>;
}

export class DexieOrderRepository implements OrderRepository {
  constructor(private readonly db: JastipDatabase) {}

  count(): Promise<number> {
    return this.db.orders.count();
  }
}

export interface MetaRepository {
  lastBackupAt(): Promise<string | null>;
}

export class DexieMetaRepository implements MetaRepository {
  constructor(private readonly db: JastipDatabase) {}

  // The old app stores the whole meta object under the key "meta";
  // settings.lastBackup is the ISO timestamp of the last backup.
  async lastBackupAt(): Promise<string | null> {
    const meta = await this.db.meta.get("meta");
    const settings = meta?.settings as { lastBackup?: unknown } | undefined;
    return typeof settings?.lastBackup === "string" ? settings.lastBackup : null;
  }
}
