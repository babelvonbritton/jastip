import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { csvCell, csvQuotedCell, unescapeCsvCell } from "@/lib/csv";
import { loadZipGuarded, ZipTooLargeError } from "@/lib/zip-guard";
import { buildTransferCsv, parseTransferCsv } from "@/lib/export-import/format";
import { buildServiceWorker } from "@/../scripts/pwa.mjs";

describe("csv formula neutralization", () => {
  it("prefixes formula-leading strings, keeps numbers numeric", () => {
    expect(csvCell("=2+2")).toBe("'=2+2");
    expect(csvCell("  @SUM(A1)")).toBe("'  @SUM(A1)");
    expect(csvCell("-5")).toBe("'-5");
    expect(csvCell(-5)).toBe("-5");
    expect(csvQuotedCell("+cmd")).toBe("\"'+cmd\"");
    expect(csvCell("Biasa, saja")).toBe('"Biasa, saja"');
  });

  it("round-trips through transfer CSV import", () => {
    const csv = buildTransferCsv("customer", [
      { id: 1, name: "=2+2", city: "Jakarta", wa: "0812", note: "", custId: "CUST-1", createdDate: "2026-01-01", changeLog: [] },
    ]);
    expect(csv).toContain("'=2+2");
    const records = parseTransferCsv(csv, "customer");
    expect(records[0].name).toBe("=2+2");
    expect(unescapeCsvCell("'=x")).toBe("=x");
  });
});

describe("zip guard", () => {
  const limits = {
    maxCompressedBytes: 1024 * 1024,
    maxTotalUncompressedBytes: 4096,
    maxEntryBytes: 2048,
    maxEntries: 4,
  };

  it("accepts a small zip", async () => {
    const zip = new JSZip();
    zip.file("a.json", "{}");
    const buf = await zip.generateAsync({ type: "arraybuffer" });
    await expect(loadZipGuarded(buf, limits)).resolves.toBeTruthy();
  });

  it("rejects a bomb by uncompressed size before decompression", async () => {
    const zip = new JSZip();
    zip.file("big.json", "0".repeat(100_000));
    const buf = await zip.generateAsync({
      type: "arraybuffer",
      compression: "DEFLATE",
      compressionOptions: { level: 9 },
    });
    expect(buf.byteLength).toBeLessThan(4096);
    await expect(loadZipGuarded(buf, limits)).rejects.toBeInstanceOf(ZipTooLargeError);
  });

  it("rejects too many entries", async () => {
    const zip = new JSZip();
    for (let i = 0; i < 6; i++) zip.file(`f${i}.txt`, "x");
    const buf = await zip.generateAsync({ type: "arraybuffer" });
    await expect(loadZipGuarded(buf, limits)).rejects.toBeInstanceOf(ZipTooLargeError);
  });
});

describe("service worker update flow", () => {
  it("never force-activates on install; waits for the user message", () => {
    const sw = buildServiceWorker("9.9.9");
    const install = sw.slice(sw.indexOf('"install"'), sw.indexOf('"activate"'));
    expect(install).not.toContain("skipWaiting");
    expect(sw).toContain('type === "SKIP_WAITING"');
  });

  it("caches the shell only from successful navigations", () => {
    expect(buildServiceWorker("9.9.9")).toContain("if (!res.ok) return res;");
  });
});
