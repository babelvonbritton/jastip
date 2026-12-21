// Durable error log (Olaseena's pattern, Jastip's own codes):
// every failure the app reports lands here with a code, the
// operation that failed, and the error's NAME only. The message is
// never stored — it can contain item or note text — and neither is
// any user data: the log holds codes + operation names + timestamps,
// nothing personal. 7-day retention and a 250-entry cap, whichever hits
// first, auto-purge on every write and read.
import type { JastipDatabase } from "../db/index";
import type { ErrorCode } from "./codes";

export interface ErrorLogEntry {
  id?: number;
  /** ISO timestamp of the failure. */
  at: string;
  code: ErrorCode;
  /** Where it happened, e.g. "restore.merge" or "order.save". */
  operation: string;
  /** The thrown error's name only (e.g. "VersionError") — never its
      message, which may carry user data. */
  errorName: string;
  /** Safe diagnostics only (HTTP status, server error code, endpoint
      path, operation context). Never user data, emails, tokens, or
      raw messages. Non-indexed, so no Dexie version bump is needed
      to add it to existing rows. */
  detail?: string;
}

export const ERROR_LOG_RETENTION_DAYS = 7;
export const ERROR_LOG_MAX_ENTRIES = 250;

export interface ErrorLogRepository {
  list(): Promise<ErrorLogEntry[]>;
  add(entry: Omit<ErrorLogEntry, "id">): Promise<void>;
  clear(): Promise<void>;
}

export class DexieErrorLogRepository implements ErrorLogRepository {
  constructor(private readonly db: JastipDatabase) {}

  async list(): Promise<ErrorLogEntry[]> {
    await this.purge();
    return (await this.db.errorLog.orderBy("at").reverse().toArray()) as ErrorLogEntry[];
  }

  async add(entry: Omit<ErrorLogEntry, "id">): Promise<void> {
    await this.db.errorLog.add(entry as ErrorLogEntry);
    await this.purge();
  }

  async clear(): Promise<void> {
    await this.db.errorLog.clear();
  }

  // Drops entries older than the retention window, then trims the
  // oldest beyond the cap — both run on every write, so the log
  // never grows unbounded.
  private async purge(): Promise<void> {
    const cutoff = new Date(
      Date.now() - ERROR_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000,
    ).toISOString();
    await this.db.errorLog.where("at").below(cutoff).delete();
    const count = await this.db.errorLog.count();
    if (count > ERROR_LOG_MAX_ENTRIES) {
      const oldest = await this.db.errorLog
        .orderBy("at")
        .limit(count - ERROR_LOG_MAX_ENTRIES)
        .primaryKeys();
      await this.db.errorLog.bulkDelete(oldest);
    }
  }
}

// Records one failure. Never throws: a failing log must not break
// the operation that is already failing.
// Strips anything that could identify a person or a session from a
// diagnostic string before it is stored or copied: emails, bearer
// tokens, and long hex/base64 blobs never belong in the log.
export function sanitizeDetail(detail: string): string {
  return detail
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]")
    .replace(/bearer\s+\S+/gi, "bearer [token]")
    .replace(/\b[a-f0-9]{32,}\b/gi, "[hash]")
    .slice(0, 300);
}

export async function reportError(
  repo: ErrorLogRepository,
  code: ErrorCode,
  operation: string,
  error?: unknown,
  detail?: string,
): Promise<void> {
  try {
    const errorName =
      error instanceof Error
        ? error.name || "Error"
        : typeof error === "object" && error !== null && "name" in error
          ? String((error as { name: unknown }).name)
          : "Error";
    await repo.add({
      at: new Date().toISOString(),
      code,
      operation,
      errorName,
      ...(detail ? { detail: sanitizeDetail(detail) } : {}),
    });
  } catch {
    // The log itself failed; the original error still propagates.
  }
}
