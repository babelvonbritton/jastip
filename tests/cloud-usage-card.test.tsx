// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import SyncSection, {
  CloudUsageCard,
  formatBytes,
} from "@/features/settings/SyncSection";
import { syncEngine } from "@/lib/sync/engine";
import { SyncApiError, type UsageWire } from "@/lib/sync/api";

const usage: UsageWire = {
  db_bytes: 12 * 1024 * 1024,
  image_bytes: 250 * 1024 * 1024,
  image_count: 40,
  image_unknown_bytes: 0,
  records: [
    { kind: "order", live: 120, tombstone: 3 },
    { kind: "buyer", live: 30, tombstone: 0 },
  ],
  conflicts: { total: 2, unresolved: 1 },
  fetched_at: "2026-12-21T08:00:00.000Z",
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("cloud usage card", () => {
  it("is absent while sync is off and makes zero /api calls", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const usageSpy = vi.spyOn(syncEngine, "fetchUsage");
    render(<SyncSection onRefresh={async () => undefined} />);
    expect(screen.queryByText("Kapasitas Cloud")).toBeNull();
    expect(screen.queryByText("Kapasitas Penyimpanan")).toBeNull();
    expect(usageSpy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("shows measured figures with real ratios when connected", async () => {
    vi.spyOn(syncEngine, "fetchUsage").mockResolvedValue(usage);
    render(<CloudUsageCard refreshKey={null} />);
    await waitFor(() => expect(screen.getByText("Database")).toBeTruthy());
    expect(screen.getByText(/12 MB dari 1 GB/)).toBeTruthy();
    expect(screen.getByText(/Foto \(40 berkas\)/)).toBeTruthy();
    expect(screen.getByText(/250 MB dari 5 GB/)).toBeTruthy();
    expect(screen.getByText(/Pesanan 120 · Customer 30/)).toBeTruthy();
    expect(screen.getByText(/Record terhapus \(tombstone\) 3/)).toBeTruthy();
    expect(screen.getByText(/Konflik belum ditinjau 1/)).toBeTruthy();
    expect(screen.queryByText(/Batas paket/)).toBeNull();
    expect(screen.getByText(/Diambil/)).toBeTruthy();
  });

  it("shows a copyable error and no figures when the fetch fails", async () => {
    vi.spyOn(syncEngine, "fetchUsage").mockRejectedValue(
      new SyncApiError(404, "http_404", {}, "/api/usage"),
    );
    vi.spyOn(syncEngine, "reportFailure").mockImplementation(() => undefined);
    render(<CloudUsageCard refreshKey={null} />);
    await waitFor(() =>
      expect(screen.getByText(/SYNC_USAGE/)).toBeTruthy(),
    );
    expect(screen.getByText("Salin detail")).toBeTruthy();
    expect(screen.queryByText("Database")).toBeNull();
    expect(screen.queryByText(/dari 1 GB/)).toBeNull();
  });

  it("formats bytes without inventing precision", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1536)).toBe("1,5 KB");
    expect(formatBytes(5 * 1024 * 1024 * 1024)).toBe("5 GB");
  });
});
