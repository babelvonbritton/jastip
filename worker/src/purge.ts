import type { Sql } from "./db/types";

export interface PurgeResult {
  trashPayloadsPurged: number;
  tombstoneStubsPurged: number;
  conflictsPurged: number;
  sessionsPurged: number;
  mutationsPurged: number;
  auditPurged: number;
}

async function count(sql: Sql, text: string, params: unknown[]): Promise<number> {
  const rows = await sql.query<{ n: number }>(text, params);
  return Number(rows[0]?.n ?? 0);
}

// Runs the retention purge: trash, tombstones, conflicts, sessions, dedupe, audit.
export async function runPurge(sql: Sql, now: Date): Promise<PurgeResult> {
  const iso = (msAgo: number) => new Date(now.getTime() - msAgo).toISOString();
  const day = 24 * 3600_000;
  const trashPayloadsPurged = await count(
    sql,
    `WITH u AS (UPDATE records SET payload = NULL
                  WHERE deleted AND payload IS NOT NULL AND deleted_at < $1 RETURNING 1)
     SELECT count(*)::int AS n FROM u`,
    [iso(7 * day)],
  );
  const tombstoneStubsPurged = await count(
    sql,
    `WITH d AS (DELETE FROM records WHERE deleted AND deleted_at < $1 RETURNING 1)
     SELECT count(*)::int AS n FROM d`,
    [iso(90 * day)],
  );
  const conflictsPurged = await count(
    sql,
    `WITH d AS (DELETE FROM conflicts WHERE created_at < $1 RETURNING 1)
     SELECT count(*)::int AS n FROM d`,
    [iso(30 * day)],
  );
  const sessionsPurged = await count(
    sql,
    `WITH d AS (DELETE FROM sessions
                  WHERE expires_at < $1 OR absolute_expires_at < $1 RETURNING 1)
     SELECT count(*)::int AS n FROM d`,
    [now.toISOString()],
  );
  const mutationsPurged = await count(
    sql,
    `WITH d AS (DELETE FROM mutations WHERE created_at < $1 RETURNING 1)
     SELECT count(*)::int AS n FROM d`,
    [iso(30 * day)],
  );
  const auditPurged = await count(
    sql,
    `WITH d AS (DELETE FROM audit_log
                  WHERE at < $1
                     OR id NOT IN (SELECT id FROM audit_log
                                    ORDER BY at DESC, id DESC LIMIT 500)
                  RETURNING 1)
     SELECT count(*)::int AS n FROM d`,
    [iso(7 * day)],
  );
  return { trashPayloadsPurged, tombstoneStubsPurged, conflictsPurged, sessionsPurged, mutationsPurged, auditPurged };
}
