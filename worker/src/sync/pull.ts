import type { Sql } from "../db/types";

export interface PullPage {
  epoch: number;
  records: Record<string, unknown>[];
  conflicts: Record<string, unknown>[];
  next_cursor: number;
  has_more: boolean;
}

interface DeltaRow {
  seq: number;
  type: "record" | "conflict";
  data: Record<string, unknown>;
}

// Delta pull across records and conflicts on one shared sequence, so
// a single cursor covers data changes, new conflict copies, and
// conflict resolutions alike. Attribution travels as a short display
// name for UI chips, never as an email address.
export async function pullDelta(sql: Sql, since: number, limit: number): Promise<PullPage> {
  const state = await sql.query<{ epoch: number }>("SELECT epoch FROM sync_state WHERE id = 1");
  const rows = await sql.query<DeltaRow>(
    `SELECT seq, type, data FROM (
       SELECT r.server_seq AS seq, 'record' AS type,
              (to_jsonb(r) - 'updated_by') || jsonb_build_object(
                'updated_by_name',
                COALESCE(a.chip_name, a.display_name, split_part(r.updated_by, '@', 1))) AS data
         FROM records r LEFT JOIN accounts a ON a.email = r.updated_by
        WHERE r.server_seq > $1
       UNION ALL
       SELECT c.server_seq AS seq, 'conflict' AS type,
              (to_jsonb(c) - 'loser_email' - 'resolved_by') || jsonb_build_object(
                'loser_name',
                COALESCE(la.chip_name, la.display_name, split_part(c.loser_email, '@', 1)),
                'resolved_by_name',
                COALESCE(ra.chip_name, ra.display_name, split_part(c.resolved_by, '@', 1))) AS data
         FROM conflicts c
         LEFT JOIN accounts la ON la.email = c.loser_email
         LEFT JOIN accounts ra ON ra.email = c.resolved_by
        WHERE c.server_seq > $1
     ) t ORDER BY seq LIMIT $2`,
    [since, limit + 1],
  );
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  return {
    epoch: Number(state[0].epoch),
    records: page.filter((r) => r.type === "record").map((r) => r.data),
    conflicts: page.filter((r) => r.type === "conflict").map((r) => r.data),
    next_cursor: page.length ? Number(page[page.length - 1].seq) : since,
    has_more: hasMore,
  };
}
