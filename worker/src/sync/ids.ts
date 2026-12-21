import type { Sql } from "../db/types";
import { RECORD_KINDS } from "./push";

export const ID_KINDS = [...RECORD_KINDS, "invoice_no"] as const;

// Atomically allocates the next ID block for a kind, so two devices
// creating records offline can never collide on numeric IDs.
export async function allocateIdBlock(
  sql: Sql,
  kind: string,
  deviceId: string,
  size: number,
): Promise<{ kind: string; range_start: number; range_end: number }> {
  return sql.transaction(async (tx) => {
    const rows = await tx.query<{ start: number }>(
      `INSERT INTO id_counters (kind, next_id) VALUES ($1, $2 + 1)
       ON CONFLICT (kind) DO UPDATE SET next_id = id_counters.next_id + $2
       RETURNING next_id - $2 AS start`,
      [kind, size],
    );
    const start = Number(rows[0].start);
    const range = { kind, range_start: start, range_end: start + size - 1 };
    await tx.query(
      "INSERT INTO id_blocks (kind, device_id, range_start, range_end) VALUES ($1,$2,$3,$4)",
      [kind, deviceId, range.range_start, range.range_end],
    );
    return range;
  });
}
