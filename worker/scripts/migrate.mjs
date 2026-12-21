// Versioned migration runner (Ergane-style): applies pending
// migrations/*.sql in filename order, each in its own transaction,
// recording applied names in schema_migrations. Run by Rein with
// DATABASE_URL (direct, not pooled) in his own shell environment;
// the connection string never enters git or chat.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export async function applyMigrations(client, migrations) {
  await client.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       name text PRIMARY KEY,
       applied_at timestamptz NOT NULL DEFAULT now()
     )`,
  );
  const done = new Set(
    (await client.query("SELECT name FROM schema_migrations")).rows.map(
      (r) => r.name,
    ),
  );
  const applied = [];
  for (const { name, sql } of migrations) {
    if (done.has(name)) continue;
    await client.query("BEGIN");
    try {
      if (client.exec) await client.exec(sql);
      else await client.query(sql);
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [
        name,
      ]);
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw new Error(`migration ${name} failed: ${err.message}`);
    }
    applied.push(name);
  }
  return applied;
}

export function loadMigrations(dir) {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((name) => ({ name, sql: readFileSync(join(dir, name), "utf8") }));
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is not set (use the direct connection string).");
    process.exit(1);
  }
  const { Pool } = await import("@neondatabase/serverless");
  const pool = new Pool({ connectionString: url });
  const client = await pool.connect();
  try {
    const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");
    const applied = await applyMigrations(client, loadMigrations(dir));
    console.log(
      applied.length
        ? `Applied: ${applied.join(", ")}`
        : "Already up to date; nothing to apply.",
    );
  } finally {
    client.release();
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
