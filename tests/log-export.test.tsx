// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import JSZip from "jszip";
import { afterEach, describe, expect, it } from "vitest";
import ErrorLogSection from "@/features/settings/ErrorLogSection";
import {
  auditExportRecord,
  buildLogZip,
  errorExportRecord,
} from "@/lib/logs/export";
import type { ErrorLogEntry } from "@/lib/errors/log";
import type { OrdersStore } from "@/lib/orders/store";

afterEach(() => cleanup());

const errorEntries: ErrorLogEntry[] = Array.from({ length: 8 }, (_, i) => ({
  id: i + 1,
  at: `2026-12-21T0${i}:00:00.000Z`,
  code: "SYNC_PUSH",
  operation: `sync.push.${i}`,
  errorName: "Error",
  detail: "HTTP 500",
}));

describe("log export files", () => {
  it("audit ZIP holds JSON + CSV with chip names and emails", async () => {
    const record = auditExportRecord(
      {
        id: 7,
        at: "2026-12-21T08:00:00.000Z",
        action: "account_add",
        detail: { role: "read_only" },
        actor_name: "tech support",
        actor_email: "rein@example.com",
        target_name: "Admin",
        target_email: "shu@example.com",
      },
      "tech support",
      "Admin",
      "menambah Admin sebagai Hanya lihat",
    );
    const { blob, filename, count } = await buildLogZip("catatan-akses", [record]);
    expect(count).toBe(1);
    expect(filename).toMatch(/^catatan-akses-byshu-\d{8}\.zip$/);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const json = JSON.parse(await zip.file("catatan-akses.json")!.async("string"));
    expect(json.app).toBe("byshu");
    expect(json.kind).toBe("catatan-akses");
    expect(json.records[0].aktor).toBe("tech support");
    expect(json.records[0].at).toBe("2026-12-21T08:00:00.000Z");
    expect(json.records[0].waktu_lokal).toBeTruthy();
    const csv = await zip.file("catatan-akses.csv")!.async("string");
    expect(json.records[0].aktor_email).toBe("rein@example.com");
    expect(json.records[0].target_email).toBe("shu@example.com");
    expect(csv).toContain("tech support");
    expect(csv).toContain("rein@example.com");
    expect(csv).toContain("shu@example.com");
  });

  it("error ZIP records carry code, operation, detail, app version", async () => {
    const { blob, filename } = await buildLogZip(
      "log-error",
      errorEntries.map(errorExportRecord),
    );
    expect(filename).toMatch(/^log-error-byshu-\d{8}\.zip$/);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const json = JSON.parse(await zip.file("log-error.json")!.async("string"));
    expect(json.records).toHaveLength(8);
    expect(json.records[0].kode).toBe("SYNC_PUSH");
    expect(json.records[0].detail).toBe("HTTP 500");
    expect(json.records[0].versi_app).toMatch(/^\d+\.\d+\.\d+$/);
    const csv = await zip.file("log-error.csv")!.async("string");
    expect(csv.split("\n")).toHaveLength(9);
  });
});

describe("error log section", () => {
  it("shows 5 inline, Lihat semua opens the rest, Export offered", async () => {
    const store = {
      listErrorLog: async () => errorEntries,
      clearErrorLog: async () => undefined,
      reportError: () => undefined,
    } as unknown as OrdersStore;
    render(<ErrorLogSection store={store} />);
    await waitFor(() =>
      expect(screen.getByText(/8 catatan \(maksimal 250 catatan atau 7 hari terakhir\)/)).toBeTruthy(),
    );
    // 5 inline + all 8 inside the closed Lihat semua dialog.
    expect(screen.getAllByText(/sync\.push\./)).toHaveLength(13);
    expect(screen.getByText("Export")).toBeTruthy();
    fireEvent.click(screen.getByText("Lihat semua"));
    await waitFor(() =>
      expect(screen.getByLabelText("Cari log error")).toBeTruthy(),
    );
  });
});
