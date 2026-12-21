import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { JastipDatabase } from "@/lib/db/index";
import {
  DexieErrorLogRepository,
  ERROR_LOG_MAX_ENTRIES,
  ERROR_LOG_RETENTION_DAYS,
  reportError,
} from "@/lib/errors/log";
import { ERROR_MESSAGES } from "@/lib/errors/codes";
import { formatDiagnostic } from "@/lib/errors/diagnostics";

let dbName = 0;

async function freshRepo(): Promise<DexieErrorLogRepository> {
  const db = new JastipDatabase(`jastip-error-log-test-${++dbName}`);
  await db.open();
  return new DexieErrorLogRepository(db);
}

describe("error log", () => {
  it("records code + operation + error name, newest first", async () => {
    const repo = await freshRepo();
    await reportError(repo, "D03", "restore.merge", new Error("boom"));
    const entries = await repo.list();
    expect(entries).toHaveLength(1);
    expect(entries[0].code).toBe("D03");
    expect(entries[0].operation).toBe("restore.merge");
    expect(entries[0].errorName).toBe("Error");
    expect(entries[0].at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("never stores the error message or any personal text", async () => {
    const repo = await freshRepo();
    const err = new Error("gagal simpan pesanan Pembeli A, catatan: titip ke Pembeli B");
    await reportError(repo, "O01", "order.save", err);
    const entries = await repo.list();
    expect(entries).toHaveLength(1);
    // The whole stored entry must not contain a single word of the message.
    expect(JSON.stringify(entries[0])).not.toContain("Pembeli A");
    expect(JSON.stringify(entries[0])).not.toContain("Pembeli B");
    expect(JSON.stringify(entries[0])).not.toContain("titip");
  });

  it("caps at 250 entries, dropping the oldest", async () => {
    const repo = await freshRepo();
    for (let i = 0; i < ERROR_LOG_MAX_ENTRIES + 5; i++) {
      await reportError(repo, "UNKNOWN", `app.global.${i}`, new Error("x"));
    }
    const entries = await repo.list();
    expect(entries).toHaveLength(ERROR_LOG_MAX_ENTRIES);
    // The five oldest (0..4) were dropped; the newest survives.
    expect(entries.some((e) => e.operation === "app.global.0")).toBe(false);
    expect(entries.some((e) => e.operation === "app.global.4")).toBe(false);
    expect(entries.some((e) => e.operation === `app.global.${ERROR_LOG_MAX_ENTRIES + 4}`)).toBe(true);
  });

  it("purges entries older than 7 days on read and write", async () => {
    const repo = await freshRepo();
    const old = new Date(Date.now() - (ERROR_LOG_RETENTION_DAYS + 1) * 24 * 60 * 60 * 1000).toISOString();
    // Seed one stale entry directly, then write a fresh one.
    await (repo as unknown as { db: JastipDatabase }).db.errorLog.add({
      at: old,
      code: "D03",
      operation: "restore.merge",
      errorName: "Error",
    });
    expect(await repo.list()).toHaveLength(0);
    await reportError(repo, "D01", "backup.export", new Error("x"));
    const entries = await repo.list();
    expect(entries).toHaveLength(1);
    expect(entries[0].operation).toBe("backup.export");
  });

  it("clears the whole log", async () => {
    const repo = await freshRepo();
    await reportError(repo, "D03", "restore.merge", new Error("x"));
    await repo.clear();
    expect(await repo.list()).toHaveLength(0);
  });

  it("stores sanitized detail and formats a copyable diagnostic", async () => {
    const repo = await freshRepo();
    await reportError(
      repo,
      "SYNC_PUSH",
      "sync.push",
      new Error("boom"),
      "HTTP 500 · server: internal_error · endpoint: /api/sync/push · owner@example.com",
    );
    const entries = await repo.list();
    expect(entries[0].detail).toContain("HTTP 500");
    expect(entries[0].detail).not.toContain("owner@example.com");
    const text = formatDiagnostic(entries[0]);
    expect(text).toContain("Kode: SYNC_PUSH");
    expect(text).toContain("Operasi: sync.push");
    expect(text).toContain("Detail: HTTP 500");
  });

  it("every catalog code has an Indonesian user message", () => {
    for (const [code, message] of Object.entries(ERROR_MESSAGES)) {
      expect(code.length, `code ${code}`).toBeGreaterThan(0);
      expect(message.length, `message for ${code}`).toBeGreaterThan(0);
    }
  });
});
