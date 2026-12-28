// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL_SYNC_STATE, type SyncState } from "@/lib/sync/types";

const syncMock = vi.hoisted(() => ({ state: null as SyncState | null }));
vi.mock("@/lib/sync/useSyncState", () => ({
  useSyncState: () => syncMock.state,
}));

import InvoiceBatchView from "@/features/invoices/InvoiceBatchView";
import type { OrdersStore } from "@/lib/orders/store";
import type { InvoiceRef, Order } from "@/lib/orders/types";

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

const order = {
  id: 1, code: "PRD-001", name: "Produk A", buyerId: 1, buyerName: "Pembeli A",
  buyerCity: "Kota Uji", productId: 1, qty: 1, jpy: 1000, idr: 0, currency: "jpy",
  kursJualCustom: 0, kursBeli: 100, hargaBeli: 0, diskonModal: 0, extraFeeJpy: 0,
  extraFeeIdr: 0, extraFeeCurrency: "jpy", weight: 100, status: "DELIVERED",
  date: "2026-03-20", note: "", invNo: 201, batch: "Batch Uji", payments: [],
  statusLog: [], img: "",
} as Order;

const invoice = {
  id: 1, invNo: 201, buyerId: 1, buyerName: "Pembeli A", buyerCity: "Kota Uji",
  kursJual: 130, ongkir: 0, ongkir2: 0, ongkir3: 0, manualPrice: null, diskon: 0,
  batch: "Batch Uji", month: "2026-03", date: "2026-03-21", note: "", orderIds: [1],
} as InvoiceRef;

const store = { exportInvoiceBatch: vi.fn() } as unknown as OrdersStore;

function renderView() {
  return render(
    <InvoiceBatchView
      invoices={[invoice]}
      orders={[order]}
      kursJual={130}
      search=""
      onView={() => {}}
      store={store}
      onRefresh={async () => {}}
    />,
  );
}

describe("Export Batch button role gating", () => {
  beforeEach(() => setRole(null));

  it("hidden for read-only", () => {
    setRole("read_only");
    renderView();
    expect(screen.queryByRole("button", { name: /Export Batch/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Import Invoice Batch/ })).toBeNull();
  });

  it("shown for super admin, full access, and never-synced", () => {
    for (const role of ["super_admin", "full_access", null] as const) {
      cleanup();
      setRole(role);
      renderView();
      expect(screen.getByRole("button", { name: /Export Batch/ })).toBeTruthy();
      expect(screen.getByRole("button", { name: /Import Invoice Batch/ })).toBeTruthy();
    }
  });

  it("hidden for read-only even after sync is turned off", () => {
    setRole("read_only", { syncOff: true });
    renderView();
    expect(screen.queryByRole("button", { name: /Export Batch/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Import Invoice Batch/ })).toBeNull();
  });

  it("shown for full and super after sync is turned off", () => {
    for (const role of ["super_admin", "full_access"] as const) {
      cleanup();
      setRole(role, { syncOff: true });
      renderView();
      expect(screen.getByRole("button", { name: /Export Batch/ })).toBeTruthy();
      expect(screen.getByRole("button", { name: /Import Invoice Batch/ })).toBeTruthy();
    }
  });
});
