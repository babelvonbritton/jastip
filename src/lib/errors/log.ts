import type { JastipDatabase } from "../db/index";
import type { ErrorCode } from "./codes";

export interface ErrorLogEntry {
  id?: number;
  /** ISO timestamp of the failure. */
  at: string;
  code: ErrorCode;
  /** Where it happened, e.g. "restore.merge" or "order.save". */
  operation: string;
  errorName: string;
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
  }
}
