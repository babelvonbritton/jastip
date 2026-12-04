// @vitest-environment jsdom
// Trash detail peek (v0.10.1): the whole trash row opens a modal
// with the snapshot's fields per kind + Pulihkan / Hapus Permanen
// inside the modal — against the real seed via fake-indexeddb.

import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { JastipDatabase } from "@/lib/db/index";
import { OrdersStore } from "@/lib/orders/store";
import TrashView from "@/features/trash/TrashView";

let dbName = 0;

async function freshStore(): Promise<{ store: OrdersStore; db: JastipDatabase }> {
  const db = new JastipDatabase(`jastip-v0101-test-${++dbName}`);
  const store = OrdersStore.create(db);
  await store.load(); // seeds: 8 orders, 1 invoice #INV1 (orders 7, 8)
  return { store, db };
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

async function openTrash(store: OrdersStore) {
  render(<TrashView store={store} onRefresh={async () => {}} onBack={() => {}} open />);
}

// rowLabel matches the row's aria-label ("Detail <label>"); dialogName
// matches the modal title (<label> — no "Detail" prefix).
async function openDetail(rowLabel: RegExp, dialogName: RegExp) {
  await waitFor(() =>
    expect(screen.getByRole("button", { name: rowLabel })).toBeTruthy(),
  );
  fireEvent.click(screen.getByRole("button", { name: rowLabel }));
  await waitFor(() =>
    expect(screen.getByRole("dialog", { name: dialogName })).toBeTruthy(),
  );
}

describe("Trash detail peek", () => {
  it("order row opens a modal with code, buyer, price, status, dates", async () => {
    const { store } = await freshStore();
    await store.deleteToTrash([1]); // B-121 Lip Tint Peripera, Kirana, ¥500
    await openTrash(store);
    await openDetail(/Detail Lip Tint Peripera — Kirana/, /Lip Tint Peripera — Kirana/);
    const dlg = screen.getByRole("dialog", { name: /Lip Tint Peripera — Kirana/ });
    // Scope to the modal: the row behind it repeats the name and
    // the "Dihapus" line.
    const modal = within(dlg);
    // Price: ¥500 → Rp65.000 at the default kurs 130.
    expect(modal.getByText("B-121")).toBeTruthy();
    expect(modal.getByText("Kirana")).toBeTruthy();
    expect(modal.getByText(/¥500 → Rp65\.000/)).toBeTruthy();
    expect(modal.getByText("ARRIVED JP WH")).toBeTruthy();
    expect(modal.getByText("1 Apr 2025")).toBeTruthy();
    expect(modal.getByText("166g")).toBeTruthy();
    expect(modal.getByText(/Dihapus/)).toBeTruthy();
    expect(modal.getByText(/Sisa 7 hari/)).toBeTruthy();
  });

  it("order photo thumb shows when the images store has one", async () => {
    const { store, db } = await freshStore();
    await db.images.put("data:image/jpeg;base64,AAAA", 1);
    await store.deleteToTrash([1]);
    await openTrash(store);
    await openDetail(/Detail Lip Tint Peripera — Kirana/, /Lip Tint Peripera — Kirana/);
    // The thumb loads async from the images store after the modal
    // opens, so wait for it instead of asserting immediately.
    await waitFor(() => expect(screen.getByAltText("Foto item")).toBeTruthy());
    const thumb = screen.getByAltText("Foto item") as HTMLImageElement;
    expect(thumb.src).toContain("data:image/jpeg;base64,AAAA");
  });

  it("buyer row shows name, ID, city, WA, note", async () => {
    const { store } = await freshStore();
    await store.deleteBuyerToTrash(1); // Kirana, Kyoto, CUST-20250101-001
    await openTrash(store);
    await openDetail(/Detail Kirana/, /Kirana/);
    expect(screen.getByText("CUST-20250101-001")).toBeTruthy();
    expect(screen.getByText("Kyoto")).toBeTruthy();
    // Empty WA / note render as the em-dash placeholder.
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
  });

  it("product row shows code, price, weight", async () => {
    const { store } = await freshStore();
    await store.deleteProductToTrash(1); // B-121, ¥500, 166g
    await openTrash(store);
    await openDetail(/Detail Lip Tint Peripera/, /Lip Tint Peripera/);
    expect(screen.getByText("B-121")).toBeTruthy();
    expect(screen.getByText("Rp65.000")).toBeTruthy();
    expect(screen.getByText("166g")).toBeTruthy();
  });

  it("invoice row shows number, buyer, batch, totals", async () => {
    const { store } = await freshStore();
    await store.deleteInvoiceToTrash(1); // #INV1 Sinta, Batch 1 - Maret 2025
    await openTrash(store);
    await openDetail(/Detail #INV1 — Sinta/, /#INV1 — Sinta/);
    // Totals load async (invoice orders are fetched after the modal
    // opens), so wait for the anchor total.
    await waitFor(() => expect(screen.getByText("Rp273.000")).toBeTruthy());
    expect(screen.getByText("Batch 1 - Maret 2025")).toBeTruthy();
    expect(screen.getByText("2 pesanan")).toBeTruthy();
    // Seed #INV1 anchor: grand Rp273.000, paid Rp400.000, due −Rp127.000.
    expect(screen.getByText("Rp400.000")).toBeTruthy();
    expect(screen.getByText("Rp-127.000")).toBeTruthy();
  });

  it("Pulihkan inside the modal restores and closes it", async () => {
    const { store } = await freshStore();
    await store.deleteToTrash([1]);
    await openTrash(store);
    await openDetail(/Detail Lip Tint Peripera — Kirana/, /Lip Tint Peripera — Kirana/);
    const dlg = screen.getByRole("dialog", { name: /Lip Tint Peripera — Kirana/ });
    fireEvent.click(within(dlg).getByRole("button", { name: "Pulihkan" }));
    // The modal closes with the 220ms exit animation after the
    // restore resolves; wait for the dialog's `open` to drop.
    await waitFor(() => expect(dlg.hasAttribute("open")).toBe(false));
    const data = await store.loadFull();
    expect(data.orders.some((o) => o.id === 1)).toBe(true);
    expect(await store.listTrash()).toHaveLength(0);
  });

  it("Hapus Permanen inside the modal asks for confirmation, then deletes", async () => {
    const { store } = await freshStore();
    await store.deleteToTrash([1]);
    await openTrash(store);
    await openDetail(/Detail Lip Tint Peripera — Kirana/, /Lip Tint Peripera — Kirana/);
    const dlg = screen.getByRole("dialog", { name: /Lip Tint Peripera — Kirana/ });
    fireEvent.click(within(dlg).getByRole("button", { name: "Hapus Permanen" }));
    await waitFor(() =>
      expect(screen.getByRole("dialog", { name: "Hapus Permanen?" })).toBeTruthy(),
    );
    const confirm = screen.getByRole("dialog", { name: "Hapus Permanen?" });
    fireEvent.click(within(confirm).getByRole("button", { name: "Hapus Permanen" }));
    await waitFor(() => expect(screen.getByText("Sampah kosong")).toBeTruthy());
    expect(await store.listTrash()).toHaveLength(0);
  });
});
