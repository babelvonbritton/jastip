import type { Sql } from "./db/types";

const OWN_TABLES = [
  "records",
  "conflicts",
  "mutations",
  "images",
  "accounts",
  "sessions",
  "devices",
  "audit_log",
  "id_blocks",
  "id_counters",
  "sync_state",
  "user_prefs",
];

function toNumber(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value) : (value as number);
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

// Real database size in bytes, or null when Postgres cannot report it.
async function databaseBytes(sql: Sql): Promise<number | null> {
  try {
    const rows = await sql.query<{ bytes: unknown }>(
      "SELECT pg_database_size(current_database()) AS bytes",
    );
    const bytes = toNumber(rows[0]?.bytes);
    if (bytes !== null) return bytes;
  } catch {
  }
  try {
    const rows = await sql.query<{ bytes: unknown }>(
      `SELECT COALESCE(SUM(pg_total_relation_size(quote_ident(tablename))), 0) AS bytes
         FROM pg_tables
        WHERE schemaname = 'public' AND tablename = ANY($1)`,
      [OWN_TABLES],
    );
    return toNumber(rows[0]?.bytes);
  } catch {
    return null;
  }
}

// Measured database and image-storage usage for the settings card.
export async function collectUsage(sql: Sql, now: Date) {
  const [dbBytes, imageRows, recordRows, conflictRows] = await Promise.all([
    databaseBytes(sql),
    sql.query<{ count: unknown; bytes: unknown; unknown_bytes: unknown }>(
      `SELECT COUNT(*) AS count,
              COALESCE(SUM(bytes), 0) AS bytes,
              COUNT(*) FILTER (WHERE bytes IS NULL) AS unknown_bytes
         FROM images WHERE status = 'confirmed'`,
    ),
    sql.query<{ kind: string; live: unknown; tombstone: unknown }>(
      `SELECT kind,
              COUNT(*) FILTER (WHERE NOT deleted) AS live,
              COUNT(*) FILTER (WHERE deleted) AS tombstone
         FROM records
        GROUP BY kind
        ORDER BY kind`,
    ),
    sql.query<{ total: unknown; unresolved: unknown }>(
      `SELECT COUNT(*) AS total,
              COUNT(*) FILTER (WHERE resolved_at IS NULL) AS unresolved
         FROM conflicts`,
    ),
  ]);
  const image = imageRows[0];
  const unknownBytes = toNumber(image?.unknown_bytes) ?? 0;
  return {
    db_bytes: dbBytes,
    image_bytes: unknownBytes > 0 ? null : toNumber(image?.bytes),
    image_count: toNumber(image?.count) ?? 0,
    image_unknown_bytes: unknownBytes,
    records: recordRows.map((row) => ({
      kind: row.kind,
      live: toNumber(row.live) ?? 0,
      tombstone: toNumber(row.tombstone) ?? 0,
    })),
    conflicts: {
      total: toNumber(conflictRows[0]?.total) ?? 0,
      unresolved: toNumber(conflictRows[0]?.unresolved) ?? 0,
    },
    fetched_at: now.toISOString(),
  };
}
