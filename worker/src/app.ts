import type { Sql } from "./db/types";
import { idBlockSize, superAdminEmails, syncEnabled, type Env } from "./env";
import { SECURITY_HEADERS, cookie, error, json, parseCookies, readJson, MAX_PUSH_BODY_BYTES } from "./http";
import { rateLimit } from "./ratelimit";
import { randomToken } from "./crypto";
import { exchangeCode, googleAuthUrl, verifyIdToken } from "./auth/google";
import {
  SESSION_COOKIE,
  createSession,
  effectiveRole,
  lookupSession,
  revokeSession,
  type Role,
  type SessionUser,
} from "./auth/session";
import { applyPush, validateItem } from "./sync/push";
import { pullDelta } from "./sync/pull";
import { ID_KINDS, allocateIdBlock } from "./sync/ids";
import {
  ImageStorageUnavailable,
  MAX_IMAGE_BYTES,
  claimImage,
  confirmImage,
  imageDownloadUrl,
  type ImageDeps,
} from "./images";
import { runPurge, type PurgeResult } from "./purge";
import { collectUsage } from "./usage";
import { recordActivity } from "./activity";

export interface Deps {
  env: Env;
  sql: Sql;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

interface Ctx {
  req: Request;
  url: URL;
  env: Env;
  sql: Sql;
  fetchImpl: typeof fetch;
  now: Date;
  user: SessionUser;
  params: Record<string, string>;
}

type Access = "public" | "user" | "full" | "super";
type Handler = (ctx: Ctx) => Promise<Response>;

const OAUTH_COOKIE = "byshu_oauth";
const IMAGE_HASH = /^[a-f0-9]{64}$/;

// Builds image-lifecycle dependencies from the request context.
function imageDeps(ctx: Ctx): ImageDeps {
  return { env: ctx.env, sql: ctx.sql, fetchImpl: ctx.fetchImpl, now: ctx.now };
}

async function audit(
  sql: Sql,
  actor: string,
  action: string,
  target: string | null,
  detail: Record<string, unknown> = {},
): Promise<void> {
  await sql.query(
    "INSERT INTO audit_log (actor_email, action, target_email, detail) VALUES ($1,$2,$3,$4)",
    [actor, action, target, JSON.stringify(detail)],
  );
}


// Sends a rejected login back into the app with the failure reason.
function rejectRedirect(
  returnTo: string | undefined,
  reason: string,
  detail?: string,
): Response {
  const base = returnTo && returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/";
  const sep = base.includes("?") ? "&" : "?";
  const extra = detail ? `&sync_detail=${encodeURIComponent(detail)}` : "";
  return new Response(null, {
    status: 302,
    headers: { ...SECURITY_HEADERS, location: `${base}${sep}sync_error=${reason}${extra}` },
  });
}

// Builds the whole API surface; tests wire PGlite and a fake Google fetch.
export function createApp(deps: Deps): {
  fetch(req: Request): Promise<Response>;
  scheduled(): Promise<PurgeResult>;
} {
  const fetchImpl: typeof fetch =
    deps.fetchImpl ?? ((input, init) => fetch(input, init));
  const now = () => (deps.now ? deps.now() : new Date());

  const routes: { method: string; pattern: RegExp; access: Access; handler: Handler }[] = [];
  const route = (method: string, path: string, access: Access, handler: Handler) => {
    const pattern = new RegExp(
      "^" + path.replace(/:[a-z]+/g, (m) => `(?<${m.slice(1)}>[^/]+)`) + "$",
    );
    routes.push({ method, pattern, access, handler });
  };

  route("GET", "/api/config", "public", async (ctx) =>
    json({ enabled: syncEnabled(ctx.env), version: 1 }),
  );

  route("GET", "/api/auth/login", "public", async (ctx) => {
    const state = randomToken(16);
    const verifier = randomToken(32);
    const returnTo = ctx.url.searchParams.get("return_to") ?? "/";
    const safeReturn = returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/";
    const redirectUri = `${ctx.url.origin}/api/auth/callback`;
    const target = await googleAuthUrl({
      clientId: ctx.env.GOOGLE_CLIENT_ID ?? "",
      redirectUri,
      state,
      codeVerifier: verifier,
    });
    return new Response(null, {
      status: 302,
      headers: {
        ...SECURITY_HEADERS,
        location: target,
        "set-cookie": cookie(OAUTH_COOKIE, JSON.stringify({ state, verifier, returnTo: safeReturn }), 600),
      },
    });
  });

  route("GET", "/api/auth/callback", "public", async (ctx) => {
    const code = ctx.url.searchParams.get("code");
    const state = ctx.url.searchParams.get("state");
    let saved: { state?: string; verifier?: string; returnTo?: string } = {};
    try {
      saved = JSON.parse(parseCookies(ctx.req)[OAUTH_COOKIE] ?? "{}") as typeof saved;
    } catch {
      saved = {};
    }
    if (!code || !state || state !== saved.state || !saved.verifier) {
      return error(400, "bad_oauth_state");
    }
    const failDetail = (stage: string, err: unknown): string => {
      const raw = err instanceof Error ? err.message : "";
      if (/^[a-z_]+(:[a-z_]+)?$/.test(raw)) return `${stage}:${raw}`;
      const name = err instanceof Error ? err.name : "Error";
      return `${stage}:${/^[A-Za-z]+$/.test(name) ? name : "Error"}`;
    };
    let idToken: string;
    try {
      idToken = await exchangeCode({
        code,
        clientId: ctx.env.GOOGLE_CLIENT_ID ?? "",
        clientSecret: ctx.env.GOOGLE_CLIENT_SECRET ?? "",
        redirectUri: `${ctx.url.origin}/api/auth/callback`,
        codeVerifier: saved.verifier,
        fetchImpl: ctx.fetchImpl,
      });
    } catch (err) {
      return rejectRedirect(saved.returnTo, "google_auth_failed", failDetail("exchange", err));
    }
    let identity;
    try {
      identity = await verifyIdToken(idToken, ctx.env.GOOGLE_CLIENT_ID ?? "", ctx.fetchImpl, ctx.now);
    } catch (err) {
      return rejectRedirect(saved.returnTo, "google_auth_failed", failDetail("verify", err));
    }
    const isSuper = superAdminEmails(ctx.env).includes(identity.email);
    const existing = await ctx.sql.query<{ role: string }>(
      "SELECT role FROM accounts WHERE email = $1",
      [identity.email],
    );
    if (!isSuper && !existing[0]) return rejectRedirect(saved.returnTo, "not_allowlisted");
    const role: Role = isSuper ? "super_admin" : effectiveRole(ctx.env, identity.email, existing[0].role);
    await ctx.sql.query(
      `INSERT INTO accounts (email, role, display_name, avatar_url, last_login_at)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (email) DO UPDATE SET
         role = EXCLUDED.role,
         display_name = COALESCE(EXCLUDED.display_name, accounts.display_name),
         avatar_url = COALESCE(EXCLUDED.avatar_url, accounts.avatar_url),
         last_login_at = EXCLUDED.last_login_at`,
      [identity.email, role, identity.name ?? null, identity.picture ?? null, ctx.now.toISOString()],
    );
    const token = await createSession(
      ctx.sql,
      identity.email,
      ctx.req.headers.get("user-agent"),
      ctx.now,
    );
    return new Response(null, {
      status: 302,
      headers: {
        ...SECURITY_HEADERS,
        location: saved.returnTo ?? "/",
        "set-cookie": cookie(SESSION_COOKIE, token, 90 * 24 * 3600),
      },
    });
  });

  route("POST", "/api/auth/logout", "user", async (ctx) => {
    await revokeSession(ctx.sql, parseCookies(ctx.req)[SESSION_COOKIE]);
    return json({ ok: true }, 200, { "set-cookie": cookie(SESSION_COOKIE, "", 0) });
  });

  route("GET", "/api/auth/me", "user", async (ctx) =>
    json({
      email: ctx.user.email,
      role: ctx.user.role,
      display_name: ctx.user.displayName,
      chip_name: ctx.user.chipName,
      avatar_url: ctx.user.avatarUrl,
      session_absolute_expires_at: ctx.user.sessionAbsoluteExpiresAt,
    }),
  );

  route("GET", "/api/prefs", "user", async (ctx) => {
    const rows = await ctx.sql.query<{ payload: Record<string, unknown>; updated_at: string }>(
      "SELECT payload, updated_at FROM user_prefs WHERE email = $1",
      [ctx.user.email],
    );
    return json({
      prefs: rows[0]?.payload ?? null,
      updated_at: rows[0]?.updated_at ?? null,
    });
  });

  route("GET", "/api/usage", "user", async (ctx) =>
    json(await collectUsage(ctx.sql, ctx.now)),
  );

  route("POST", "/api/activity", "user", async (ctx) => {
    const body = await readJson(ctx.req);
    const deviceId = body?.device_id;
    if (typeof deviceId !== "string" || !deviceId || deviceId.length > 128) {
      return error(400, "bad_request");
    }
    const outcome = await recordActivity(
      ctx.sql,
      ctx.user.email,
      deviceId,
      ctx.req.headers.get("user-agent"),
      ctx.now,
    );
    return json({ ok: true, last_seen_at: outcome.lastSeenAt, audited: outcome.audited });
  });

  route("PUT", "/api/prefs", "user", async (ctx) => {
    const body = await readJson(ctx.req);
    const prefs = body?.prefs;
    if (!prefs || typeof prefs !== "object" || Array.isArray(prefs)) {
      return error(400, "bad_prefs");
    }
    const prefEntries = Object.entries(prefs as Record<string, unknown>);
    if (
      prefEntries.length > 32 ||
      prefEntries.some(
        ([k, v]) =>
          k.length > 64 ||
          (typeof v === "string" && v.length > 256) ||
          (typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean" && v !== null),
      )
    ) {
      return error(400, "bad_prefs");
    }
    const rows = await ctx.sql.query<{ updated_at: string }>(
      `INSERT INTO user_prefs (email, payload, updated_at) VALUES ($1,$2,$3)
       ON CONFLICT (email) DO UPDATE SET payload = EXCLUDED.payload,
         updated_at = EXCLUDED.updated_at
       RETURNING updated_at`,
      [ctx.user.email, JSON.stringify(prefs), ctx.now.toISOString()],
    );
    return json({ ok: true, updated_at: rows[0].updated_at });
  });

  route("POST", "/api/sync/push", "full", async (ctx) => {
    const body = await readJson(ctx.req, MAX_PUSH_BODY_BYTES);
    if (!body || typeof body.device_id !== "string" || !body.device_id || body.device_id.length > 128) {
      return error(400, "bad_request");
    }
    if (!Number.isInteger(body.epoch) || !Array.isArray(body.items) || body.items.length > 500) {
      return error(400, "bad_request");
    }
    const items = body.items.map(validateItem);
    if (items.some((i) => i === null)) return error(400, "bad_item");
    const outcome = await applyPush(ctx.sql, {
      email: ctx.user.email,
      deviceId: body.device_id,
      epoch: body.epoch as number,
      items: items as NonNullable<(typeof items)[number]>[],
      now: ctx.now,
    });
    if ("epochMismatch" in outcome) {
      return error(409, "epoch_mismatch", { epoch: outcome.epochMismatch });
    }
    return json(outcome);
  });

  route("GET", "/api/sync/settings", "user", async (ctx) => {
    const rows = await ctx.sql.query<Record<string, unknown>>(
      `SELECT kind, id, rev, server_seq, updated_at, deleted, payload
         FROM records WHERE kind = 'settings' AND id = 1`,
    );
    return json({ record: rows[0] ?? null });
  });

  route("GET", "/api/sync/pull", "user", async (ctx) => {
    const since = Number(ctx.url.searchParams.get("since") ?? "0");
    const limit = Math.min(Math.max(Number(ctx.url.searchParams.get("limit") ?? "500"), 1), 1000);
    if (!Number.isInteger(since) || since < 0) return error(400, "bad_cursor");
    return json(await pullDelta(ctx.sql, since, limit));
  });

  route("POST", "/api/sync/epoch", "super", async (ctx) => {
    const epoch = await ctx.sql.transaction(async (tx) => {
      await tx.query("SELECT pg_advisory_xact_lock($1)", [727272]);
      const rows = await tx.query<{ epoch: number }>(
        "UPDATE sync_state SET epoch = epoch + 1 WHERE id = 1 RETURNING epoch",
      );
      await tx.query("DELETE FROM records");
      await tx.query("DELETE FROM conflicts");
      await tx.query("DELETE FROM mutations");
      await tx.query("DELETE FROM id_counters");
      await tx.query("DELETE FROM id_blocks");
      // Holds images through the orphan grace window for the replacement upload.
      await tx.query("UPDATE images SET claimed_at = $1", [ctx.now.toISOString()]);
      return Number(rows[0].epoch);
    });
    await audit(ctx.sql, ctx.user.email, "epoch_bump", null, { epoch });
    return json({ epoch });
  });

  route("POST", "/api/sync/id-blocks", "full", async (ctx) => {
    const body = await readJson(ctx.req);
    const kind = body?.kind;
    const deviceId = body?.device_id;
    if (typeof kind !== "string" || !ID_KINDS.includes(kind as (typeof ID_KINDS)[number])) {
      return error(400, "bad_kind");
    }
    if (typeof deviceId !== "string" || !deviceId || deviceId.length > 128) return error(400, "bad_request");
    return json(await allocateIdBlock(ctx.sql, kind, deviceId, idBlockSize(ctx.env)));
  });

  route("POST", "/api/images/presign", "full", async (ctx) => {
    const body = await readJson(ctx.req);
    const hash = body?.hash;
    if (typeof hash !== "string" || !IMAGE_HASH.test(hash)) return error(400, "bad_hash");
    const bytes = body?.bytes;
    if (!Number.isInteger(bytes) || (bytes as number) < 1 || (bytes as number) > MAX_IMAGE_BYTES) {
      return error(400, "bad_bytes");
    }
    try {
      return json(await claimImage(imageDeps(ctx), hash, bytes as number));
    } catch (err) {
      if (err instanceof ImageStorageUnavailable) {
        return error(503, "image_storage_unavailable");
      }
      throw err;
    }
  });

  route("POST", "/api/images/:hash/confirm", "full", async (ctx) => {
    if (!IMAGE_HASH.test(ctx.params.hash)) return error(400, "bad_hash");
    try {
      const outcome = await confirmImage(imageDeps(ctx), ctx.params.hash);
      if (outcome === "not_found") return error(404, "image_not_found");
      if (outcome === "missing") return error(409, "image_object_missing");
      if (outcome === "mismatch") return error(422, "image_hash_mismatch");
      if (outcome === "not_raster") return error(422, "image_not_raster");
      return json({ confirmed: true, exists: true });
    } catch (err) {
      if (err instanceof ImageStorageUnavailable) {
        return error(503, "image_storage_unavailable");
      }
      throw err;
    }
  });

  route("GET", "/api/images/:hash/url", "user", async (ctx) => {
    if (!IMAGE_HASH.test(ctx.params.hash)) return error(400, "bad_hash");
    try {
      const outcome = await imageDownloadUrl(imageDeps(ctx), ctx.params.hash);
      if (outcome === "not_found") return error(404, "image_not_found");
      if (outcome === "not_confirmed") return error(409, "image_not_confirmed");
      return json(outcome);
    } catch (err) {
      if (err instanceof ImageStorageUnavailable) {
        return error(503, "image_storage_unavailable");
      }
      throw err;
    }
  });

  route("GET", "/api/conflicts", "user", async (ctx) => {
    const unresolvedOnly = ctx.url.searchParams.get("unresolved") === "1";
    const rows = await ctx.sql.query(
      `SELECT (to_jsonb(c) - 'loser_email' - 'resolved_by') || jsonb_build_object(
                'loser_name',
                COALESCE(la.chip_name, la.display_name, split_part(c.loser_email, '@', 1)),
                'resolved_by_name',
                COALESCE(ra.chip_name, ra.display_name, split_part(c.resolved_by, '@', 1))) AS conflict
         FROM conflicts c
         LEFT JOIN accounts la ON la.email = c.loser_email
         LEFT JOIN accounts ra ON ra.email = c.resolved_by
        ${unresolvedOnly ? "WHERE c.resolved_at IS NULL" : ""}
        ORDER BY c.created_at DESC LIMIT 200`,
    );
    return json({ conflicts: rows.map((r) => r.conflict) });
  });

  route("GET", "/api/admin/audit", "super", async (ctx) => {
    const rows = await ctx.sql.query(
      `SELECT l.id, l.at, l.action, l.detail,
              l.actor_email,
              COALESCE(aa.chip_name, aa.display_name, split_part(l.actor_email, '@', 1)) AS actor_name,
              l.target_email,
              COALESCE(ta.chip_name, ta.display_name, split_part(l.target_email, '@', 1)) AS target_name
         FROM audit_log l
         LEFT JOIN accounts aa ON aa.email = l.actor_email
         LEFT JOIN accounts ta ON ta.email = l.target_email
        WHERE l.at >= now() - interval '7 days'
        ORDER BY l.at DESC, l.id DESC LIMIT 500`,
    );
    return json({ audit: rows });
  });

  route("POST", "/api/conflicts/:id/resolve", "full", async (ctx) => {
    const body = await readJson(ctx.req);
    const action = body?.action;
    if (action !== "apply" && action !== "dismiss") return error(400, "bad_action");
    const outcome = await ctx.sql.transaction(async (tx) => {
      await tx.query("SELECT pg_advisory_xact_lock($1)", [727272]);
      const rows = await tx.query<{
        kind: string;
        record_id: number;
        losing_payload: Record<string, unknown> | null;
        losing_deleted: boolean;
        resolved_at: string | null;
      }>("SELECT * FROM conflicts WHERE id = $1 FOR UPDATE", [Number(ctx.params.id)]);
      const conflict = rows[0];
      if (!conflict) return { status: 404 as const };
      if (conflict.resolved_at) return { status: 409 as const };
      const seqRows = await tx.query<{ seq: number }>("SELECT nextval('server_seq_seq') AS seq");
      const seq = Number(seqRows[0].seq);
      if (action === "apply") {
        const state = await tx.query<{ epoch: number }>("SELECT epoch FROM sync_state WHERE id = 1");
        await tx.query(
          `INSERT INTO records (kind, id, rev, server_seq, updated_at, updated_by, device_id,
                                deleted, deleted_at, payload, epoch)
           VALUES ($1,$2,1,$3,$4,$5,NULL,$6,$7,$8,$9)
           ON CONFLICT (kind, id) DO UPDATE SET
             rev = records.rev + 1, server_seq = EXCLUDED.server_seq,
             updated_at = EXCLUDED.updated_at, updated_by = EXCLUDED.updated_by,
             deleted = EXCLUDED.deleted, deleted_at = EXCLUDED.deleted_at,
             payload = EXCLUDED.payload, epoch = EXCLUDED.epoch`,
          [
            conflict.kind,
            conflict.record_id,
            seq,
            ctx.now.toISOString(),
            ctx.user.email,
            conflict.losing_deleted,
            conflict.losing_deleted ? ctx.now.toISOString() : null,
            conflict.losing_payload ? JSON.stringify(conflict.losing_payload) : null,
            Number(state[0].epoch),
          ],
        );
      }
      const seq2 = await tx.query<{ seq: number }>("SELECT nextval('server_seq_seq') AS seq");
      await tx.query(
        `UPDATE conflicts SET resolved_at = $2, resolution = $3, resolved_by = $4, server_seq = $5
          WHERE id = $1`,
        [Number(ctx.params.id), ctx.now.toISOString(), action === "apply" ? "applied" : "dismissed", ctx.user.email, Number(seq2[0].seq)],
      );
      return { status: 200 as const };
    });
    if (outcome.status === 404) return error(404, "conflict_not_found");
    if (outcome.status === 409) return error(409, "already_resolved");
    await audit(ctx.sql, ctx.user.email, `conflict_${action}`, null, { conflict_id: Number(ctx.params.id) });
    return json({ ok: true });
  });

  route("GET", "/api/admin/accounts", "super", async (ctx) => {
    const rows = await ctx.sql.query<Record<string, unknown>>(
      `SELECT a.email, a.role, a.display_name, a.chip_name, a.avatar_url,
              a.added_by, a.created_at, a.last_login_at,
              d.last_seen_at AS last_active_at, d.label AS last_active_label
         FROM accounts a
         LEFT JOIN LATERAL (
           SELECT last_seen_at, label FROM devices
            WHERE email = a.email ORDER BY last_seen_at DESC LIMIT 1
         ) d ON true
        ORDER BY a.created_at`,
    );
    const accounts: Record<string, unknown>[] = rows.map((r) => ({
      ...r,
      role: effectiveRole(ctx.env, String(r.email), String(r.role)),
    }));
    for (const email of superAdminEmails(ctx.env)) {
      if (!accounts.some((a) => a.email === email)) {
        accounts.unshift({
          email,
          role: "super_admin",
          display_name: null,
          chip_name: null,
          avatar_url: null,
          added_by: null,
          created_at: null,
          last_login_at: null,
          last_active_at: null,
          last_active_label: null,
        });
      }
    }
    return json({ accounts });
  });

  route("POST", "/api/admin/accounts", "super", async (ctx) => {
    const body = await readJson(ctx.req);
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const role = body?.role;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return error(400, "bad_email");
    if (role !== "full_access" && role !== "read_only") return error(400, "bad_role");
    if (superAdminEmails(ctx.env).includes(email)) return error(409, "super_admin_seeded");
    const inserted = await ctx.sql.query<{ email: string }>(
      `INSERT INTO accounts (email, role, added_by) VALUES ($1,$2,$3)
       ON CONFLICT (email) DO NOTHING RETURNING email`,
      [email, role, ctx.user.email],
    );
    if (!inserted[0]) return error(409, "account_exists");
    await audit(ctx.sql, ctx.user.email, "account_add", email, { role });
    return json({ email, role }, 201);
  });

  route("PATCH", "/api/admin/accounts", "super", async (ctx) => {
    const body = await readJson(ctx.req);
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return error(400, "bad_email");
    if (body && "chip_name" in body) {
      const raw = body.chip_name;
      if (raw !== null && typeof raw !== "string") return error(400, "bad_chip_name");
      const chipName = typeof raw === "string" ? raw.trim().slice(0, 24) : "";
      const seeded = superAdminEmails(ctx.env).includes(email);
      if (!seeded) {
        const existing = await ctx.sql.query<{ email: string }>(
          "SELECT email FROM accounts WHERE email = $1",
          [email],
        );
        if (!existing[0]) return error(404, "account_not_found");
      }
      const rows = await ctx.sql.query<{ email: string }>(
        `INSERT INTO accounts (email, role, chip_name, added_by)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (email) DO UPDATE SET chip_name = EXCLUDED.chip_name
         RETURNING email`,
        [email, seeded ? "super_admin" : "read_only", chipName || null, ctx.user.email],
      );
      if (!rows[0]) return error(404, "account_not_found");
      await audit(ctx.sql, ctx.user.email, "account_chip", email, {
        chip_name: chipName || null,
      });
      return json({ email, chip_name: chipName || null });
    }
    const role = body?.role;
    if (role !== "full_access" && role !== "read_only") return error(400, "bad_role");
    if (superAdminEmails(ctx.env).includes(email)) return error(409, "super_admin_seeded");
    const updated = await ctx.sql.query<{ email: string }>(
      "UPDATE accounts SET role = $2 WHERE email = $1 RETURNING email",
      [email, role],
    );
    if (!updated[0]) return error(404, "account_not_found");
    await audit(ctx.sql, ctx.user.email, "account_role", email, { role });
    return json({ email, role });
  });

  route("DELETE", "/api/admin/accounts", "super", async (ctx) => {
    const body = await readJson(ctx.req);
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    if (superAdminEmails(ctx.env).includes(email)) return error(409, "super_admin_seeded");
    const deleted = await ctx.sql.query<{ email: string }>(
      "DELETE FROM accounts WHERE email = $1 RETURNING email",
      [email],
    );
    if (!deleted[0]) return error(404, "account_not_found");
    await audit(ctx.sql, ctx.user.email, "account_remove", email, {});
    return json({ ok: true });
  });

  return {
    async fetch(req: Request): Promise<Response> {
      const url = new URL(req.url);
      const matched = routes.find((r) => r.method === req.method && r.pattern.test(url.pathname));
      if (!matched) return error(404, "not_found");
      const enabled = syncEnabled(deps.env);
      if (!enabled && url.pathname !== "/api/config") return error(503, "sync_disabled");
      const params = matched.pattern.exec(url.pathname)?.groups ?? {};
      const ctx: Ctx = {
        req,
        url,
        env: deps.env,
        sql: deps.sql,
        fetchImpl,
        now: now(),
        user: { email: "", role: "read_only", displayName: null, chipName: null, avatarUrl: null, sessionAbsoluteExpiresAt: "" },
        params,
      };
      const clientIp =
        req.headers.get("cf-connecting-ip") ??
        req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
        "unknown";
      const limitClass = url.pathname.startsWith("/api/auth/")
        ? { key: `auth:${clientIp}`, limit: 30 }
        : url.pathname === "/api/sync/push"
          ? { key: `push:${clientIp}`, limit: 120 }
          : url.pathname.startsWith("/api/images/")
            ? { key: `images:${clientIp}`, limit: 300 }
            : url.pathname.startsWith("/api/admin/")
              ? { key: `admin:${clientIp}`, limit: 120 }
              : { key: `api:${clientIp}`, limit: 600 };
      const verdict = rateLimit(limitClass.key, limitClass.limit, ctx.now.getTime());
      if (!verdict.allowed) {
        return error(429, "rate_limited", {
          retry_after_seconds: verdict.retryAfterSeconds,
        });
      }
      try {
      if (matched.access !== "public") {
        if (req.method !== "GET" && !req.headers.get("x-byshu-client")) {
          return error(403, "csrf_header_required");
        }
        const user = await lookupSession(
          deps.sql,
          deps.env,
          parseCookies(req)[SESSION_COOKIE],
          ctx.now,
        );
        if (!user) return error(401, "unauthorized");
        ctx.user = user;
        if (matched.access === "full" && user.role === "read_only") {
          return error(403, "read_only");
        }
        if (matched.access === "super" && user.role !== "super_admin") {
          return error(403, "super_admin_only");
        }
      }
        return await matched.handler(ctx);
      } catch (err) {
        console.error("worker error", err);
        return error(500, "internal_error");
      }
    },
    scheduled(): Promise<PurgeResult> {
      return runPurge(deps.sql, now(), { env: deps.env, fetchImpl });
    },
  };
}
