import type { Sql } from "./db/types";

const AUDIT_GAP_MS = 3600_000;

// Coarse browser/OS label from a user-agent string.
export function deviceLabel(userAgent: string | null): string {
  const ua = userAgent ?? "";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /SamsungBrowser/.test(ua)
      ? "Samsung Internet"
      : /OPR\/|Opera/.test(ua)
        ? "Opera"
        : /Firefox\//.test(ua)
          ? "Firefox"
          : /Chrome\/|Chromium\//.test(ua)
            ? "Chrome"
            : /Safari\//.test(ua)
              ? "Safari"
              : "Browser";
  const os = /Android/.test(ua)
    ? "Android"
    : /iPhone|iPad|iPod/.test(ua)
      ? "iOS"
      : /Windows/.test(ua)
        ? "Windows"
        : /Macintosh|Mac OS/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "";
  return os ? `${browser} · ${os}` : browser;
}

// Records device last-seen; audits entry at most once per account per hour.
export async function recordActivity(
  sql: Sql,
  email: string,
  deviceId: string,
  userAgent: string | null,
  now: Date,
): Promise<{ lastSeenAt: string; audited: boolean }> {
  const label = deviceLabel(userAgent);
  const at = now.toISOString();
  const audited = await sql.transaction(async (tx) => {
    await tx.query(
      `INSERT INTO devices (device_id, email, label, last_seen_at) VALUES ($1,$2,$3,$4)
       ON CONFLICT (device_id) DO UPDATE SET
         email = EXCLUDED.email, label = EXCLUDED.label,
         last_seen_at = EXCLUDED.last_seen_at`,
      [deviceId, email, label, at],
    );
    const recent = await tx.query<{ at: string }>(
      `SELECT at FROM audit_log
        WHERE actor_email = $1 AND action = 'masuk' AND at > $2
        ORDER BY at DESC LIMIT 1`,
      [email, new Date(now.getTime() - AUDIT_GAP_MS).toISOString()],
    );
    if (recent[0]) return false;
    await tx.query(
      "INSERT INTO audit_log (at, actor_email, action, target_email, detail) VALUES ($1,$2,'masuk',NULL,$3)",
      [at, email, JSON.stringify({ device_label: label })],
    );
    return true;
  });
  return { lastSeenAt: at, audited };
}
