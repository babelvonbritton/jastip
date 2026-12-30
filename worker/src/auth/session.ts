import type { Sql } from "../db/types";
import { superAdminEmails, type Env } from "../env";
import { randomToken, sha256Hex } from "../crypto";

export type Role = "super_admin" | "full_access" | "read_only";

export interface SessionUser {
  email: string;
  role: Role;
  displayName: string | null;
  chipName: string | null;
  avatarUrl: string | null;
  sessionAbsoluteExpiresAt: string;
}

export const SESSION_COOKIE = "byshu_session";
const SLIDING_MS = 30 * 24 * 3600_000;
const ABSOLUTE_MS = 90 * 24 * 3600_000;
const TOUCH_AFTER_MS = 24 * 3600_000;

// Resolves the role fresh per request so changes and revocation apply
// immediately. Super admin comes only from the env allowlist; a stored
// super_admin role outside it demotes to full access.
export function effectiveRole(env: Env, email: string, storedRole: string): Role {
  if (superAdminEmails(env).includes(email)) return "super_admin";
  return storedRole === "full_access" || storedRole === "super_admin"
    ? "full_access"
    : "read_only";
}

export async function createSession(
  sql: Sql,
  email: string,
  userAgent: string | null,
  now: Date,
): Promise<string> {
  const token = randomToken(32);
  const expires = new Date(now.getTime() + SLIDING_MS);
  const absolute = new Date(now.getTime() + ABSOLUTE_MS);
  await sql.query(
    `INSERT INTO sessions (token_hash, email, expires_at, absolute_expires_at, user_agent)
     VALUES ($1, $2, $3, $4, $5)`,
    [await sha256Hex(token), email, expires.toISOString(), absolute.toISOString(), userAgent],
  );
  return token;
}

interface SessionRow {
  email: string;
  role: string;
  display_name: string | null;
  chip_name: string | null;
  avatar_url: string | null;
  expires_at: string;
  absolute_expires_at: string;
  last_seen_at: string;
}

// Looks up a session by cookie token, enforcing sliding and absolute expiry.
export async function lookupSession(
  sql: Sql,
  env: Env,
  token: string | undefined,
  now: Date,
): Promise<SessionUser | null> {
  if (!token) return null;
  const hash = await sha256Hex(token);
  const rows = await sql.query<SessionRow>(
    `SELECT s.email, a.role, COALESCE(a.chip_name, a.display_name) AS display_name, a.chip_name, a.avatar_url,
            s.expires_at, s.absolute_expires_at, s.last_seen_at
       FROM sessions s JOIN accounts a ON a.email = s.email
      WHERE s.token_hash = $1`,
    [hash],
  );
  const row = rows[0];
  if (!row) return null;
  const expires = new Date(row.expires_at).getTime();
  const absolute = new Date(row.absolute_expires_at).getTime();
  if (now.getTime() >= Math.min(expires, absolute)) {
    await sql.query("DELETE FROM sessions WHERE token_hash = $1", [hash]);
    return null;
  }
  if (now.getTime() - new Date(row.last_seen_at).getTime() > TOUCH_AFTER_MS) {
    const extended = new Date(Math.min(now.getTime() + SLIDING_MS, absolute));
    await sql.query(
      "UPDATE sessions SET expires_at = $2, last_seen_at = $3 WHERE token_hash = $1",
      [hash, extended.toISOString(), now.toISOString()],
    );
  }
  return {
    email: row.email,
    role: effectiveRole(env, row.email, row.role),
    displayName: row.display_name,
    chipName: row.chip_name,
    avatarUrl: row.avatar_url,
    sessionAbsoluteExpiresAt: new Date(absolute).toISOString(),
  };
}

export async function revokeSession(sql: Sql, token: string | undefined): Promise<void> {
  if (!token) return;
  await sql.query("DELETE FROM sessions WHERE token_hash = $1", [await sha256Hex(token)]);
}
