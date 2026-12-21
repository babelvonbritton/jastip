import type { Sql } from "../db/types";

export const RECORD_KINDS = ["order", "buyer", "product", "invoice", "folder", "settings"] as const;
const CLOCK_TOLERANCE_MS = 5 * 60_000;
const SEQ_LOCK = 727272;

export interface PushItem {
  client_mutation_id: string;
  kind: string;
  id: number;
  base_rev: number;
  updated_at: string;
  deleted?: boolean;
  payload: Record<string, unknown> | null;
}

export interface PushResult {
  client_mutation_id: string;
  kind: string;
  id: number;
  status: "applied" | "conflict_won" | "conflict_lost" | "duplicate";
  rev: number;
  server_seq: number;
  conflict_id?: number;
}

interface RecordRow {
  rev: number;
  server_seq: number;
  updated_at: string;
  updated_by: string | null;
  device_id: string | null;
  deleted: boolean;
  payload: Record<string, unknown> | null;
}

// Validates one push item's shape before anything is applied, so a
// malformed batch is rejected whole instead of half-applied.
export function validateItem(raw: unknown): PushItem | null {
  if (!raw || typeof raw !== "object") return null;
  const i = raw as Record<string, unknown>;
  if (typeof i.client_mutation_id !== "string" || !i.client_mutation_id) return null;
  if (!RECORD_KINDS.includes(i.kind as (typeof RECORD_KINDS)[number])) return null;
  if (!Number.isInteger(i.id) || (i.id as number) < 1) return null;
  if (!Number.isInteger(i.base_rev) || (i.base_rev as number) < 0) return null;
  if (typeof i.updated_at !== "string" || Number.isNaN(Date.parse(i.updated_at))) return null;
  if (i.payload !== null && (typeof i.payload !== "object" || Array.isArray(i.payload))) return null;
  return {
    client_mutation_id: i.client_mutation_id,
    kind: i.kind as string,
    id: i.id as number,
    base_rev: i.base_rev as number,
    updated_at: i.updated_at,
    deleted: i.deleted === true,
    payload: (i.payload as Record<string, unknown> | null) ?? null,
  };
}

async function nextSeq(tx: Sql): Promise<number> {
  const rows = await tx.query<{ seq: number }>("SELECT nextval('server_seq_seq') AS seq");
  return Number(rows[0].seq);
}

async function storeConflict(
  tx: Sql,
  item: { kind: string; id: number },
  loser: {
    payload: Record<string, unknown> | null;
    deleted: boolean;
    email: string | null;
    device: string | null;
    updatedAt: string;
  },
  winningRev: number,
): Promise<number> {
  const seq = await nextSeq(tx);
  const rows = await tx.query<{ id: number }>(
    `INSERT INTO conflicts (kind, record_id, losing_payload, losing_deleted, winning_rev,
                            loser_email, loser_device, loser_updated_at, server_seq)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [
      item.kind,
      item.id,
      loser.payload ? JSON.stringify(loser.payload) : null,
      loser.deleted,
      winningRev,
      loser.email,
      loser.device,
      loser.updatedAt,
      seq,
    ],
  );
  return Number(rows[0].id);
}

// Applies one push batch in a single transaction. The advisory lock
// serializes sequence allocation with commit order, which is what
// makes the pull cursor safe against concurrent pushes.
export async function applyPush(
  sql: Sql,
  opts: { email: string; deviceId: string; epoch: number; items: PushItem[]; now: Date },
): Promise<{ epoch: number; results: PushResult[] } | { epochMismatch: number }> {
  return sql.transaction(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock($1)", [SEQ_LOCK]);
    const state = await tx.query<{ epoch: number }>("SELECT epoch FROM sync_state WHERE id = 1");
    const epoch = Number(state[0].epoch);
    if (opts.epoch !== epoch) return { epochMismatch: epoch };

    await tx.query(
      `INSERT INTO devices (device_id, email, last_seen_at) VALUES ($1,$2,$3)
       ON CONFLICT (device_id) DO UPDATE SET email = EXCLUDED.email, last_seen_at = EXCLUDED.last_seen_at`,
      [opts.deviceId, opts.email, opts.now.toISOString()],
    );

    const results: PushResult[] = [];
    for (const item of opts.items) {
      const dupe = await tx.query<{ result: PushResult }>(
        "SELECT result FROM mutations WHERE client_mutation_id = $1",
        [item.client_mutation_id],
      );
      if (dupe[0]) {
        results.push({ ...dupe[0].result, status: "duplicate" });
        continue;
      }

      // Clamp a far-future client clock so one wrong device cannot
      // win every conflict forever.
      const clamped = new Date(
        Math.min(Date.parse(item.updated_at), opts.now.getTime() + CLOCK_TOLERANCE_MS),
      ).toISOString();
      const deleted = item.deleted === true;

      const existingRows = await tx.query<RecordRow>(
        `SELECT rev, server_seq, updated_at, updated_by, device_id, deleted, payload
           FROM records WHERE kind = $1 AND id = $2 FOR UPDATE`,
        [item.kind, item.id],
      );
      const existing = existingRows[0];
      let result: PushResult;

      const writeRecord = async (rev: number, updatedAt: string): Promise<number> => {
        const seq = await nextSeq(tx);
        await tx.query(
          `INSERT INTO records (kind, id, rev, server_seq, updated_at, updated_by, device_id,
                                deleted, deleted_at, payload, epoch)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
           ON CONFLICT (kind, id) DO UPDATE SET
             rev = EXCLUDED.rev, server_seq = EXCLUDED.server_seq,
             updated_at = EXCLUDED.updated_at, updated_by = EXCLUDED.updated_by,
             device_id = EXCLUDED.device_id, deleted = EXCLUDED.deleted,
             deleted_at = CASE
               WHEN EXCLUDED.deleted AND records.deleted THEN records.deleted_at
               WHEN EXCLUDED.deleted THEN EXCLUDED.deleted_at
               ELSE NULL END,
             payload = EXCLUDED.payload, epoch = EXCLUDED.epoch`,
          [
            item.kind,
            item.id,
            rev,
            seq,
            updatedAt,
            opts.email,
            opts.deviceId,
            deleted,
            deleted ? opts.now.toISOString() : null,
            item.payload ? JSON.stringify(item.payload) : null,
            epoch,
          ],
        );
        return seq;
      };

      if (!existing) {
        const rev = item.base_rev + 1;
        const seq = await writeRecord(rev, clamped);
        result = { client_mutation_id: item.client_mutation_id, kind: item.kind, id: item.id, status: "applied", rev, server_seq: seq };
      } else if (item.base_rev === Number(existing.rev)) {
        const rev = Number(existing.rev) + 1;
        const updatedAt = new Date(
          Math.max(Date.parse(clamped), Date.parse(existing.updated_at)),
        ).toISOString();
        const seq = await writeRecord(rev, updatedAt);
        result = { client_mutation_id: item.client_mutation_id, kind: item.kind, id: item.id, status: "applied", rev, server_seq: seq };
      } else {
        const incomingKey = `${clamped}|${opts.deviceId}`;
        const existingKey = `${new Date(existing.updated_at).toISOString()}|${existing.device_id ?? ""}`;
        const incomingWins = item.base_rev > Number(existing.rev) || incomingKey > existingKey;
        if (incomingWins) {
          const rev = Math.max(Number(existing.rev), item.base_rev) + 1;
          const conflictId = await storeConflict(
            tx,
            item,
            {
              payload: existing.payload,
              deleted: existing.deleted,
              email: existing.updated_by,
              device: existing.device_id,
              updatedAt: new Date(existing.updated_at).toISOString(),
            },
            rev,
          );
          const seq = await writeRecord(rev, clamped);
          result = { client_mutation_id: item.client_mutation_id, kind: item.kind, id: item.id, status: "conflict_won", rev, server_seq: seq, conflict_id: conflictId };
        } else {
          const conflictId = await storeConflict(
            tx,
            item,
            {
              payload: item.payload,
              deleted,
              email: opts.email,
              device: opts.deviceId,
              updatedAt: clamped,
            },
            Number(existing.rev),
          );
          result = {
            client_mutation_id: item.client_mutation_id,
            kind: item.kind,
            id: item.id,
            status: "conflict_lost",
            rev: Number(existing.rev),
            server_seq: Number(existing.server_seq),
            conflict_id: conflictId,
          };
        }
      }

      await tx.query(
        `INSERT INTO id_counters (kind, next_id) VALUES ($1, $2)
         ON CONFLICT (kind) DO UPDATE SET next_id = GREATEST(id_counters.next_id, EXCLUDED.next_id)`,
        [item.kind, item.id + 1],
      );
      await tx.query(
        "INSERT INTO mutations (client_mutation_id, email, result) VALUES ($1,$2,$3)",
        [item.client_mutation_id, opts.email, JSON.stringify(result)],
      );
      results.push(result);
    }
    return { epoch, results };
  });
}
