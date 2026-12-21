import { Pool, neonConfig } from "@neondatabase/serverless";
import type { Sql } from "./types";

// Neon adapter over the serverless Pool (WebSocket), which gives real
// interactive transactions in Workers; one pool per request.
export function createNeonSql(connectionString: string): Sql & { end(): Promise<void> } {
  neonConfig.webSocketConstructor = WebSocket;
  const pool = new Pool({ connectionString });
  const wrap = (client: { query: (t: string, p?: unknown[]) => Promise<{ rows: unknown[] }> }): Sql => ({
    async query<T>(text: string, params: unknown[] = []): Promise<T[]> {
      const res = await client.query(text, params);
      return res.rows as T[];
    },
    async transaction<T>(fn: (tx: Sql) => Promise<T>): Promise<T> {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        const out = await fn(wrap(c));
        await c.query("COMMIT");
        return out;
      } catch (err) {
        await c.query("ROLLBACK").catch(() => undefined);
        throw err;
      } finally {
        c.release();
      }
    },
  });
  return { ...wrap(pool), end: () => pool.end() };
}
