import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { applyMigrations, loadMigrations } from "../scripts/migrate.mjs";

function client(db: PGlite) {
  return {
    query: async (text: string, params?: unknown[]) =>
      (await db.query(text, params)) as { rows: Record<string, unknown>[] },
    exec: (sql: string) => db.exec(sql),
  };
}

describe("versioned migrations", () => {
  it("applies 0001_init once, then reports up to date", async () => {
    const db = new PGlite();
    const dir = new URL("../migrations/", import.meta.url).pathname;
    const migrations = loadMigrations(dir);
    expect(migrations.map((m: { name: string }) => m.name)).toEqual([
      "0001_init.sql",
      "0002_user_prefs.sql",
      "0003_chip_name.sql",
      "0004_indexes.sql",
      "0005_image_status.sql",
      "0006_activity.sql",
    ]);
    expect(await applyMigrations(client(db), migrations)).toEqual([
      "0001_init.sql",
      "0002_user_prefs.sql",
      "0003_chip_name.sql",
      "0004_indexes.sql",
      "0005_image_status.sql",
      "0006_activity.sql",
    ]);
    expect(await applyMigrations(client(db), migrations)).toEqual([]);
    const rows = await db.query(
      "SELECT name FROM schema_migrations ORDER BY name",
    );
    expect(rows.rows).toEqual([
      { name: "0001_init.sql" },
      { name: "0002_user_prefs.sql" },
      { name: "0003_chip_name.sql" },
      { name: "0004_indexes.sql" },
      { name: "0005_image_status.sql" },
      { name: "0006_activity.sql" },
    ]);
  });

  it("rolls back a failing migration and does not record it", async () => {
    const db = new PGlite();
    await expect(
      applyMigrations(client(db), [
        { name: "0001_ok.sql", sql: "CREATE TABLE t_ok (id int)" },
        { name: "0002_bad.sql", sql: "CREATE TABLE t_bad (" },
      ]),
    ).rejects.toThrow("0002_bad.sql");
    const rows = await db.query(
      "SELECT name FROM schema_migrations ORDER BY name",
    );
    expect(rows.rows).toEqual([{ name: "0001_ok.sql" }]);
  });
});
