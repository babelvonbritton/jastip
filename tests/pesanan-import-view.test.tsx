// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL_SYNC_STATE, type SyncState } from "@/lib/sync/types";

const syncMock = vi.hoisted(() => ({ state: null as SyncState | null }));
vi.mock("@/lib/sync/useSyncState", () => ({
  useSyncState: () => syncMock.state,
}));

import PesananImportBar from "@/features/orders/PesananImportBar";
import type { OrdersStore } from "@/lib/orders/store";

afterEach(cleanup);

function setRole(
  role: "super_admin" | "full_access" | "read_only" | null,
  opts: { syncOff?: boolean } = {},
) {
  syncMock.state = {
    ...INITIAL_SYNC_STATE,
    phase: role && !opts.syncOff ? "on" : "off",
    account:
      role && !opts.syncOff
        ? { email: "uji@example.com", role, displayName: "Uji", chipName: null, avatarUrl: null }
        : null,
    everSynced: role !== null,
    lastKnownRole: role,
  };
}

const preview = {
  fileName: "pesanan-keranjang-20261228.zip",
  source: "zip" as const,
  batch: "🛒",
  total: 2,
  newCount: 1,
  identicalCount: 0,
  newBuyerCount: 1,
  conflicts: [
    {
      key: "k1",
      title: "PRD-001 · Pembeli A",
      diffs: [{ field: "status", label: "Status", mine: "ORDERED", file: "DELIVERED" }],
    },
  ],
  records: [],
  images: new Map(),
};

function makeStore() {
  return {
    previewPesananImport: vi.fn(async () => preview),
    applyPesananImport: vi.fn(async () => ({ added: 1, updated: 1, skipped: 0 })),
  } as unknown as OrdersStore & {
    previewPesananImport: ReturnType<typeof vi.fn>;
    applyPesananImport: ReturnType<typeof vi.fn>;
  };
}

describe("Import Pesanan button role gating", () => {
  beforeEach(() => setRole(null));

  it("hidden for read-only, including after sync is turned off", () => {
    setRole("read_only");
    render(<PesananImportBar store={makeStore()} onRefresh={async () => {}} />);
    expect(screen.queryByRole("button", { name: /Import Pesanan/ })).toBeNull();
    cleanup();
    setRole("read_only", { syncOff: true });
    render(<PesananImportBar store={makeStore()} onRefresh={async () => {}} />);
    expect(screen.queryByRole("button", { name: /Import Pesanan/ })).toBeNull();
  });

  it("shown for super admin, full access, and never-synced", () => {
    for (const role of ["super_admin", "full_access", null] as const) {
      cleanup();
      setRole(role, { syncOff: true });
      render(<PesananImportBar store={makeStore()} onRefresh={async () => {}} />);
      expect(screen.getByRole("button", { name: /Import Pesanan/ })).toBeTruthy();
    }
  });

  it("previews conflicts and applies the chosen side", async () => {
    const store = makeStore();
    const { container } = render(
      <PesananImportBar store={store} onRefresh={async () => {}} />,
    );
    const input = container.querySelector('input[type="file"]')!;
    fireEvent.change(input, {
      target: { files: [new File(["x"], "pesanan.zip")] },
    });
    await waitFor(() => expect(screen.getByTestId("import-pesanan-conflict")).toBeTruthy());
    expect(screen.getByText(/1 customer belum ada/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Semua: dari file" }));
    fireEvent.click(screen.getByTestId("import-pesanan-apply"));
    await waitFor(() => expect(store.applyPesananImport).toHaveBeenCalled());
    expect(store.applyPesananImport.mock.calls[0][1]).toEqual({ k1: "file" });
    await waitFor(() => expect(screen.getByText("baru masuk")).toBeTruthy());
  });
});
