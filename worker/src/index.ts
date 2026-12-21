import { createApp } from "./app";
import { createNeonSql } from "./db/neon";
import { syncEnabled, type Env } from "./env";
import { json } from "./http";

// Worker entry: dormant config answer without touching Neon when sync
// is disabled, so a pre-secrets deploy cannot disturb the website.
export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (!syncEnabled(env)) {
      const url = new URL(req.url);
      if (url.pathname === "/api/config") return json({ enabled: false, version: 1 });
      return json({ error: "sync_disabled" }, 503);
    }
    const sql = createNeonSql(env.DATABASE_URL ?? "");
    try {
      return await createApp({ env, sql }).fetch(req);
    } finally {
      await sql.end().catch(() => undefined);
    }
  },
  async scheduled(_event: ScheduledEvent, env: Env): Promise<void> {
    if (!syncEnabled(env)) return;
    const sql = createNeonSql(env.DATABASE_URL ?? "");
    try {
      const result = await createApp({ env, sql }).scheduled();
      console.log("purge", JSON.stringify(result));
    } finally {
      await sql.end().catch(() => undefined);
    }
  },
};
