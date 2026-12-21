// @vitest-environment jsdom
// Read-only (Hanya Lihat) UI cleanup (v1.6.5): mutation affordances
// carry data-mutation so html.read-only-mode hides them, the navbar
// drops the FAB slot and redistributes its four tabs, and the order
// form opens as a detail view. Full-access rendering is unchanged.
import "fake-indexeddb/auto";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL_SYNC_STATE, type SyncState } from "@/lib/sync/types";

const syncMock = vi.hoisted(() => ({ state: null as SyncState | null }));
vi.mock("@/lib/sync/useSyncState", () => ({
  useSyncState: () => syncMock.state,
}));

import BottomNav from "@/components/BottomNav";
import OrderCard from "@/features/orders/OrderCard";
import OrderFormModal from "@/features/orders/OrderFormModal";
import TrashView from "@/features/trash/TrashView";
import SettingsView from "@/features/settings/SettingsView";
import { JastipDatabase } from "@/lib/db/index";
import { OrdersStore, type OrdersData } from "@/lib/orders/store";
import { DEFAULT_META, type Order, type Product } from "@/lib/orders/types";

afterEach(cleanup);

function setRole(role: "read_only" | "full_access" | null) {
  syncMock.state = {
    ...INITIAL_SYNC_STATE,
    phase: role ? "on" : "off",
    account: role
      ? { email: "uji@contoh.id", role, displayName: "Uji", chipName: null, avatarUrl: null }
      : null,
  };
}
beforeEach(() => setRole(null));

const order: Order = {
  id: 7, code: "PRD-001", name: "Produk A", buyerId: 1, buyerName: "Pembeli A",
  buyerCity: "Kota Uji", productId: 1, qty: 1, jpy: 1000, idr: 0, currency: "jpy",
  kursJualCustom: 0, kursBeli: 100, hargaBeli: 0, diskonModal: 0, extraFeeJpy: 0,
  extraFeeIdr: 0, extraFeeCurrency: "jpy", weight: 300, status: "OTW ID",
  date: "2026-03-20", note: "", invNo: 201, batch: "Batch Uji", payments: [],
  statusLog: [], img: "",
};
const product: Product = {
  id: 1, code: "PRD-001", name: "Produk A", currency: "jpy", jpy: 1000, idr: 0,
  hargaBeli: 0, kursBeli: 100, weight: 300, note: "", img: "",
};
const emptyData: OrdersData = {
  activity: [], orders: [order], buyers: [], products: [product], invoices: [],
  folders: [], meta: DEFAULT_META, trashCount: 0,
};

let dbName = 0;
async function freshStore(): Promise<OrdersStore> {
  const db = new JastipDatabase(`jastip-readonly-ui-test-${++dbName}`);
  await db.open();
  return OrdersStore.create(db);
}

describe("BottomNav without FAB (read-only)", () => {
  it("full-access keeps FAB, slot, and no no-fab class", () => {
    setRole("full_access");
    const { container } = render(<BottomNav activeTab="beranda" onSelectTab={() => {}} />);
    expect(screen.getByRole("button", { name: "Tambah baru" })).toBeTruthy();
    expect(container.querySelector(".nav-fab-slot")).not.toBeNull();
    expect(container.querySelector("nav.bottom-nav")?.className).not.toContain("no-fab");
  });

  it("read-only drops FAB and slot so four tabs redistribute evenly", () => {
    setRole("read_only");
    const { container } = render(<BottomNav activeTab="beranda" onSelectTab={() => {}} />);
    expect(screen.queryByRole("button", { name: "Tambah baru" })).toBeNull();
    expect(container.querySelector(".nav-fab-slot")).toBeNull();
    expect(container.querySelector("nav.bottom-nav")?.className).toContain("no-fab");
    const items = [...container.querySelectorAll("nav.bottom-nav .nav-item")];
    expect(items.map((el) => el.textContent)).toEqual([
      "Beranda", "Toko", "Invoice", "Omzet", "Setting",
    ]);
  });
});

describe("OrderCard read-only affordances", () => {
  it("checkbox and Ulang carry data-mutation", () => {
    const store = { getOrderImage: vi.fn(async () => "") } as unknown as OrdersStore;
    render(
      <OrderCard
        order={order} kursJual={130} kursBeli={125} invoiceLunas={false}
        statusFilter="all" products={[product]} checked={false}
        onToggleCheck={() => {}} onEdit={() => {}} onReorder={() => {}}
        onPay={() => {}} onCreateInvoice={() => {}} onTrashed={() => {}}
        store={store}
      />,
    );
    expect(screen.getByRole("checkbox").hasAttribute("data-mutation")).toBe(true);
    expect(screen.getByText(/Ulang/).closest("button")?.hasAttribute("data-mutation")).toBe(true);
    expect(screen.getByText("Bayar").closest("button")?.hasAttribute("data-mutation")).toBe(true);
  });
});

describe("Order form as detail view", () => {
  it("read-only title is Detail Pesanan and Simpan is data-mutation", async () => {
    setRole("read_only");
    const store = await freshStore();
    render(
      <OrderFormModal
        form={{ mode: "edit", order }} data={emptyData} store={store}
        onClose={() => {}} onSaved={async () => {}}
      />,
    );
    await waitFor(() => expect(screen.getByText("Detail Pesanan")).toBeTruthy());
    expect(screen.getByText("Simpan Pesanan").closest("button")?.hasAttribute("data-mutation")).toBe(true);
    expect(document.querySelector("form.mutation-form")).not.toBeNull();
  });

  it("full-access title stays Edit Pesanan", async () => {
    setRole("full_access");
    const store = await freshStore();
    render(
      <OrderFormModal
        form={{ mode: "edit", order }} data={emptyData} store={store}
        onClose={() => {}} onSaved={async () => {}}
      />,
    );
    await waitFor(() => expect(screen.getByText("Edit Pesanan")).toBeTruthy());
  });
});

describe("Trash and Settings read-only affordances", () => {
  it("Sampah restore/empty buttons carry data-mutation", async () => {
    const store = await freshStore();
    render(<TrashView store={store} onRefresh={async () => {}} onBack={() => {}} open />);
    await waitFor(() => expect(screen.getByText("Pulihkan Semua")).toBeTruthy());
    expect(screen.getByText("Pulihkan Semua").closest("button")?.hasAttribute("data-mutation")).toBe(true);
    expect(screen.getAllByText("Kosongkan Sampah")[0].closest("button")?.hasAttribute("data-mutation")).toBe(true);
  });

  it("Pengaturan: upload/restore/danger hidden, export kept, fields disabled", async () => {
    setRole("read_only");
    const store = await freshStore();
    const { container } = render(
      <SettingsView
        data={emptyData} store={store} onRefresh={async () => {}}
        onOpenArchive={() => {}}
      />,
    );
    expect(screen.getByText("Upload Logo").closest("button")?.hasAttribute("data-mutation")).toBe(true);
    expect(screen.getByText("Pulihkan dari ZIP").closest("[data-mutation]")).not.toBeNull();
    expect(screen.getByText(/Hapus Pesanan, Invoice/).closest("[data-mutation]")).not.toBeNull();
    expect(screen.getByText("Export ZIP").closest("[data-mutation]")).toBeNull();
    expect(screen.getByText("Export CSV").closest("[data-mutation]")).toBeNull();
    for (const id of ["s-name", "s-wa", "s-city", "s-tag", "s-kj", "s-kb"]) {
      expect((container.querySelector(`#${id}`) as HTMLInputElement)?.disabled).toBe(true);
    }
  });

  it("Pengaturan full-access fields stay enabled", async () => {
    setRole("full_access");
    const store = await freshStore();
    const { container } = render(
      <SettingsView
        data={emptyData} store={store} onRefresh={async () => {}}
        onOpenArchive={() => {}}
      />,
    );
    expect((container.querySelector("#s-name") as HTMLInputElement)?.disabled).toBe(false);
  });
});
