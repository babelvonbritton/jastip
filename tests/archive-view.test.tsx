// @vitest-environment jsdom
// Arsip screen (v0.11.0): archived list + unarchive, archive-old
// card with confirm, photo-cleanup card with confirm — against a
// fresh store built inline via fake-indexeddb (no seed).
import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { JastipDatabase } from "@/lib/db/index";
import { OrdersStore, type SaveOrderInput } from "@/lib/orders/store";
import { archiveCutoff, photoCleanupCutoff } from "@/lib/archive";
import { todayLocal } from "@/lib/orders/money";
import ArchiveView from "@/features/archive/ArchiveView";

let dbName = 0;

async function freshStore(): Promise<{ store: OrdersStore; db: JastipDatabase }> {
  const db = new JastipDatabase(`jastip-v0110-view-${++dbName}`);
  const store = OrdersStore.create(db);
  // No store.load(): the store starts empty and every order below is
  // built inline, so nothing here depends on seed data.
  return { store, db };
}

function newOrderInput(partial: Partial<SaveOrderInput> = {}): SaveOrderInput {
  return {
    editId: null,
    buyerId: null,
    buyerPickerValue: "",
    buyerName: "Pembeli A",
    buyerCity: "Kota Uji",
    code: "PRD-001",
    priceCurrency: "jpy",
    priceInput: 1000,
    qty: 1,
    kursJualCustom: 100,
    kursBeli: 100,
    hargaBeliInput: 0,
    hargaBeliCurrency: "idr",
    diskonModal: 0,
    extraFeeCurrency: "jpy",
    extraFeeInput: 0,
    weight: 100,
    reseller: "",
    status: "ORDERED",
    date: todayLocal(),
    invNo: null,
    note: "",
    img: "",
    photoDeleted: false,
    dibayar: 0,
    prevPaid: 0,
    productId: null,
    ...partial,
  };
}

async function makeOldOrders(store: OrdersStore, count: number) {
  const ids: number[] = [];
  for (let i = 0; i < count; i++) {
    const { order } = await store.saveOrder(
      newOrderInput({ code: `PRD-00${i + 1}`, date: "2024-06-01" }),
    );
    ids.push(order.id);
  }
  return ids;
}

afterEach(() => {
  cleanup();
});

// jsdom has no <dialog>.showModal: stub it (open/close via the
// attribute, which is what dialog.open reflects) so modal flows can
// be exercised.
beforeEach(() => {
  const proto = HTMLDialogElement.prototype as HTMLDialogElement & {
    showModal?: () => void;
    close?: () => void;
  };
  if (typeof proto.showModal !== "function") {
    proto.showModal = function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    };
  }
  if (typeof proto.close !== "function") {
    proto.close = function (this: HTMLDialogElement) {
      this.removeAttribute("open");
    };
  }
});

async function openArchive(store: OrdersStore) {
  render(<ArchiveView store={store} onRefresh={async () => {}} onBack={() => {}} open />);
  // The heading renders immediately, but the badges + list load async
  // — wait for the loading state to clear, not just the heading.
  await waitFor(() => expect(screen.queryByText("Memuat...")).toBeNull());
}

describe("ArchiveView", () => {
  it("shows the empty state + the archive-old count from inline orders", async () => {
    const { store, db } = await freshStore();
    try {
      await makeOldOrders(store, 2);
      await openArchive(store);
      expect(screen.getByText("Belum ada pesanan terarsip.")).toBeTruthy();
      // Both inline orders (2024-06-01) are older than the 1-year cutoff.
      await waitFor(() =>
        expect(
          screen.getByText(`2 pesanan siap diarsipkan (sebelum ${archiveCutoff()})`),
        ).toBeTruthy(),
      );
      expect(screen.getByText("Tidak ada foto lama untuk dibersihkan")).toBeTruthy();
    } finally {
      await db.delete();
    }
  });

  it("lists archived orders and unarchives one from its row", async () => {
    const { store, db } = await freshStore();
    try {
      const { order } = await store.saveOrder(newOrderInput());
      await store.archiveOrders([order.id]);
      await openArchive(store);
      await waitFor(() => expect(screen.getByText(/PRD-001/)).toBeTruthy());
      expect(screen.getByText(/¥1.000 → Rp100.000/)).toBeTruthy();
      expect(screen.getByText(/Diarsipkan/)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: /Batalkan arsip PRD-001/ }));
      await waitFor(() => expect(screen.getByText("Belum ada pesanan terarsip.")).toBeTruthy());
      expect((await store.listArchivedOrders()).length).toBe(0);
    } finally {
      await db.delete();
    }
  });

  it("archives old orders through the confirm modal", async () => {
    const { store, db } = await freshStore();
    try {
      await makeOldOrders(store, 2);
      await openArchive(store);
      fireEvent.click(screen.getByRole("button", { name: "Arsipkan Pesanan Lama" }));
      const dialog = await waitFor(() =>
        screen.getByRole("dialog", { name: "Arsip Pesanan Lama?" }),
      );
      expect(within(dialog).getByText(/2 pesanan/)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Ya, Arsipkan" }));
      // The heading splits the count into its own <span>, so match it alone.
      await waitFor(() => expect(screen.getByText("(2)")).toBeTruthy());
      expect(screen.getByText("Tidak ada pesanan yang perlu diarsipkan")).toBeTruthy();
    } finally {
      await db.delete();
    }
  });

  it("cleans up old photos through the confirm modal with the breakdown", async () => {
    const { store, db } = await freshStore();
    try {
      const { order } = await store.saveOrder(
        newOrderInput({
          code: "OLD-PHOTO",
          date: "2024-06-01",
          productId: null,
          img: "data:image/jpeg;base64,photo",
        }),
      );
      await store.addPayment(
        order.id,
        { amount: 50000, type: "DP", date: "2024-06-02", note: "", method: "Transfer Bank" },
        "data:image/jpeg;base64,proof",
      );
      await openArchive(store);
      await waitFor(() =>
        expect(
          screen.getByText(`2 foto siap dibersihkan (sebelum ${photoCleanupCutoff()})`),
        ).toBeTruthy(),
      );
      fireEvent.click(screen.getByRole("button", { name: "Bersihkan Foto Lama" }));
      await waitFor(() =>
        expect(screen.getByRole("dialog", { name: "Bersihkan Foto Lama?" })).toBeTruthy(),
      );
      expect(screen.getByText(/1 foto produk pesanan/)).toBeTruthy();
      expect(screen.getByText(/1 foto bukti transaksi/)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Ya, Hapus Foto" }));
      await waitFor(() =>
        expect(screen.getByText("Tidak ada foto lama untuk dibersihkan")).toBeTruthy(),
      );
      expect(await store.getOrderImage(order.id)).toBe("");
    } finally {
      await db.delete();
    }
  });
});
