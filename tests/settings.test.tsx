// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JastipDatabase } from "@/lib/db/index";
import { OrdersStore } from "@/lib/orders/store";
import { SEED } from "@/lib/orders/seed";
import type { Order } from "@/lib/orders/types";
import { buildFullCsv, FULL_CSV_HEADER } from "@/lib/orders/csv";
import { applyDarkMode, formatKursDiff } from "@/lib/settings";
import SettingsView from "@/features/settings/SettingsView";

let dbName = 0;

async function freshStore(): Promise<{ store: OrdersStore; db: JastipDatabase }> {
  const db = new JastipDatabase(`jastip-settings-test-${++dbName}`);
  await db.open();
  return { store: OrdersStore.create(db), db };
}

afterEach(() => {
  cleanup();
  document.documentElement.classList.remove("dark");
  window.localStorage.clear();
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

describe("formatKursDiff", () => {
  it("shows +Rp5 / ¥ for 130 vs 125", () => {
    expect(formatKursDiff(130, 125)).toBe("+Rp5 / ¥");
  });
  it("shows +Rp0 / ¥ when equal", () => {
    expect(formatKursDiff(130, 130)).toBe("+Rp0 / ¥");
  });
  it("shows −Rp3 / ¥ when kurs beli is higher", () => {
    expect(formatKursDiff(125, 128)).toBe("−Rp3 / ¥");
  });
});

describe("applyDarkMode", () => {
  it("toggles .dark on <html> and mirrors to localStorage", () => {
    applyDarkMode(true);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(window.localStorage.getItem("jastip_dark")).toBe("1");
    applyDarkMode(false);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(window.localStorage.getItem("jastip_dark")).toBe("0");
  });
});

describe("buildFullCsv", () => {
  it("matches the old 20-column export: header, invoiced rows, then un-invoiced", () => {
    const { csv, filename } = buildFullCsv(
      SEED.orders,
      [SEED.invoice],
      SEED.buyers,
      130,
      125,
    );
    const lines = csv.split("\n");
    expect(lines[0]).toBe(FULL_CSV_HEADER);
    expect(lines).toHaveLength(1 + SEED.orders.length);
    expect(filename).toMatch(/^jastip-export-\d{8}\.csv$/);
    // B-401: invoiced, invoice kurs 130, modal 1200×126, profit 4800.
    expect(lines[1]).toContain(
      "INV1,Batch 1 - Maret 2025,Sarah,CUST-20250101-004,B-401,1,1200,130,126,156000,0,151200,4800,OTW ID,20/03/2025,,300,200000,",
    );
    expect(lines[1].endsWith(",0")).toBe(true);
    // B-402: profit 4500.
    expect(lines[2]).toContain(
      "INV1,Batch 1 - Maret 2025,Sarah,CUST-20250101-004,B-402,1,900,130,125,117000,0,112500,4500,DELIVERED,20/03/2025,,200,200000,",
    );
    // First un-invoiced order: default kurs, DD/MM/YYYY date.
    expect(lines[3]).toContain(
      ",,Felencia,CUST-20250101-001,B-121,1,500,130,124,65000,0,62000,3000,ARRIVED JP WH,01/04/2025,,166,0,",
    );
  });

  it("quotes fields containing a comma", () => {
    const order = {
      ...SEED.orders[0],
      buyerName: "A, B",
    } as Order;
    const { csv } = buildFullCsv([order], [], SEED.buyers, 130, 125);
    expect(csv.split("\n")[1]).toContain('"A, B"');
  });
});

describe("settings store", () => {
  it("saveSettings merges and persists; unrelated fields survive", async () => {
    const { store } = await freshStore();
    await store.load();
    const saved = await store.saveSettings({ name: "Toko Uji", kursJual: 140, darkMode: true });
    expect(saved.name).toBe("Toko Uji");
    expect(saved.kursJual).toBe(140);
    expect(saved.darkMode).toBe(true);
    expect(saved.wa).toBe("");
    const again = await store.load();
    expect(again.meta.settings.name).toBe("Toko Uji");
    expect(again.meta.settings.kursJual).toBe(140);
    expect(again.meta.settings.darkMode).toBe(true);
  });

  it("getStorageInfo measures data + photos against the 250 MB limit", async () => {
    const { store } = await freshStore();
    await store.load();
    const info = await store.getStorageInfo();
    expect(info.limitMB).toBe(250);
    expect(info.usedMB).toBeGreaterThan(0);
    expect(info.imgMB).toBe(0);
    expect(info.percent).toBeGreaterThanOrEqual(0);
    expect(info.percent).toBeLessThan(1);
    expect(info.dataMB + info.imgMB).toBeCloseTo(info.usedMB, 2);
  });

  it("exportCsv downloads with a BOM and the old filename", async () => {
    const { store } = await freshStore();
    await store.load();
    const { blob, filename } = await store.exportCsv();
    expect(blob.type).toBe("text/csv;charset=utf-8");
    expect(filename).toMatch(/^jastip-export-\d{8}\.csv$/);
    const text = await blob.text();
    // blob.text() decodes UTF-8 and strips the BOM signature, so the
    // BOM is verified on the raw bytes instead: EF BB BF, then the
    // header.
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect(bytes[0]).toBe(0xef);
    expect(bytes[1]).toBe(0xbb);
    expect(bytes[2]).toBe(0xbf);
    expect(text.startsWith(FULL_CSV_HEADER)).toBe(true);
  });

  it("clearAllData wipes everything, keeps settings, and does not re-seed", async () => {
    const { store } = await freshStore();
    await store.load();
    await store.saveSettings({ name: "Toko Uji", kursJual: 140 });
    await store.saveLogo("data:image/png;base64,AAAA");
    await store.clearAllData();
    const counts = await store.counts();
    expect(counts).toEqual({ orders: 0, invoices: 0, buyers: 0, products: 0, trash: 0 });
    const after = await store.load();
    expect(after.orders).toHaveLength(0);
    expect(after.meta.settings.name).toBe("Toko Uji");
    expect(after.meta.settings.kursJual).toBe(140);
    expect(after.meta.logoData).toBe("data:image/png;base64,AAAA");
    expect(after.meta.nextOrderId).toBe(1);
    expect(after.meta.nextInvId).toBe(1);
    expect(after.meta.nextBuyerId).toBe(1);
    expect(after.meta.nextProductId).toBe(1);
  });

  it("deleting every order one by one does not re-seed either", async () => {
    const { store } = await freshStore();
    // load() seeds on first run; loadFull() does not seed, so seed
    // first, then read the full untrimmed list (load() itself trims
    // to the recent 6 months, so only the 2 invoice-pinned seeds show).
    await store.load();
    const seeded = await store.loadFull();
    expect(seeded.orders).toHaveLength(8);
    await store.deleteToTrash(seeded.orders.map((o) => o.id));
    const after = await store.load();
    expect(after.orders).toHaveLength(0);
  });
});

describe("SettingsView", () => {
  it("shows full counts, the kurs diff, and the app info", async () => {
    const { store } = await freshStore();
    const data = await store.load();
    render(<SettingsView data={data} store={store} onRefresh={async () => {}} onOpenArchive={() => {}} />);
    await waitFor(() => expect(screen.getByText(/8 pesanan · 1 invoice/)).toBeTruthy());
    expect(screen.getByText(/Selisih Kurs:/)).toBeTruthy();
    expect(screen.getByText("+Rp5 / ¥")).toBeTruthy();
    expect(screen.getByText("v12")).toBeTruthy();
    expect(screen.getByText(/Alzam A\. Hak cipta dilindungi/)).toBeTruthy();
    expect(screen.queryByText(/Dibuat oleh/)).toBeNull();
    expect(screen.getByText("Kebijakan Privasi")).toBeTruthy();
    expect(screen.getByText("Syarat & Ketentuan")).toBeTruthy();
  });

  it("dark toggle flips .dark and persists in meta.settings", async () => {
    const { store } = await freshStore();
    const data = await store.load();
    render(<SettingsView data={data} store={store} onRefresh={async () => {}} onOpenArchive={() => {}} />);
    const toggle = screen.getByRole("switch", { name: "Mode Gelap" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(document.documentElement.classList.contains("dark")).toBe(true),
    );
    const again = await store.load();
    expect(again.meta.settings.darkMode).toBe(true);
  });

  it("editing the shop name enables Simpan and shows Tersimpan", async () => {
    const { store } = await freshStore();
    const data = await store.load();
    render(<SettingsView data={data} store={store} onRefresh={async () => {}} onOpenArchive={() => {}} />);
    const save = screen.getByRole("button", { name: /Simpan/ });
    expect(save.hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByLabelText("Nama Toko"), {
      target: { value: "Toko Uji" },
    });
    expect(save.hasAttribute("disabled")).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(screen.getByText("Tersimpan")).toBeTruthy());
    const again = await store.load();
    expect(again.meta.settings.name).toBe("Toko Uji");
  });

  it("danger zone: confirm 1 -> Lanjut keeps confirm 2 open (no stale close)", async () => {
    const { store } = await freshStore();
    const data = await store.load();
    render(<SettingsView data={data} store={store} onRefresh={async () => {}} onOpenArchive={() => {}} />);
    fireEvent.click(
      screen.getByRole("button", { name: "Hapus Pesanan, Invoice & Customer" }),
    );
    await waitFor(() => expect(screen.getByText("Hapus Semua Data?")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Lanjut" }));
    await waitFor(() => expect(screen.getByText("Hapus Permanen?")).toBeTruthy());
    // Past BOTH 220ms exit animations: modal 2 must still be OPEN.
    // (Presence alone proves nothing — a closed <dialog> stays in the
    // DOM. The open property is the assertion.) Before the Modal fix,
    // modal 1's stale onClose (fired when its open prop flipped)
    // reset the step to null and modal 2 closed again.
    await new Promise((r) => setTimeout(r, 600));
    const dlg2 = screen.getByText("Hapus Permanen?").closest("dialog");
    expect(dlg2).not.toBeNull();
    expect((dlg2 as HTMLDialogElement).open).toBe(true);
    expect(screen.getByRole("button", { name: "Hapus Tanpa Backup" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Backup & Lanjut Hapus" })).toBeTruthy();
  });

  it("privacy page opens and goes back", async () => {
    const { store } = await freshStore();
    const data = await store.load();
    render(<SettingsView data={data} store={store} onRefresh={async () => {}} onOpenArchive={() => {}} />);
    fireEvent.click(screen.getByText("Kebijakan Privasi"));
    await waitFor(() =>
      expect(
        screen.getByText(/Aplikasi ini menyimpan semua data di perangkatmu sendiri/),
      ).toBeTruthy(),
    );
    fireEvent.click(screen.getByText("Kembali ke Setting"));
    await waitFor(() => expect(screen.getByText("Info Toko")).toBeTruthy());
  });

  // Arsip's primary home (v0.12.0): the Settings section opens the
  // same ArchiveView the buried Beranda module entry used to open.
  it("Arsip section shows the archived count and opens the Arsip screen", async () => {
    const { store } = await freshStore();
    const data = await store.load();
    const onOpenArchive = vi.fn();
    render(
      <SettingsView data={data} store={store} onRefresh={async () => {}} onOpenArchive={onOpenArchive} />,
    );
    await waitFor(() => expect(screen.getByText("Belum ada pesanan terarsip")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Buka Arsip" }));
    expect(onOpenArchive).toHaveBeenCalledTimes(1);
  });

  // Hapus Logo (v0.12.0): destructive actions need a confirm — the
  // logo used to be cleared on a single tap with no dialog.
  it("Hapus Logo asks for confirmation before clearing the logo", async () => {
    const { store } = await freshStore();
    await store.saveLogo("data:image/png;base64,AAAA");
    const data = await store.load();
    render(<SettingsView data={data} store={store} onRefresh={async () => {}} onOpenArchive={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Hapus Logo" }));
    await waitFor(() => expect(screen.getByText("Hapus Logo?")).toBeTruthy());
    // Cancel keeps the logo: the profile stays clean (Simpan disabled).
    // (The dialog stays mounted through its 220ms exit animation, so
    // the assertion is on dialog.open, not on the text disappearing.)
    fireEvent.click(screen.getByRole("button", { name: "Batal" }));
    await new Promise((r) => setTimeout(r, 600));
    const dlg = screen.queryByText("Hapus Logo?")?.closest("dialog");
    expect(dlg == null || (dlg as HTMLDialogElement).open === false).toBe(true);
    expect(screen.getByRole("button", { name: /Simpan/ }).hasAttribute("disabled")).toBe(true);
    // Confirm marks the profile dirty (Simpan enabled) for the save.
    fireEvent.click(screen.getByRole("button", { name: "Hapus Logo" }));
    await waitFor(() => expect(screen.getByText("Hapus Logo?")).toBeTruthy());
    fireEvent.click(
      screen.getAllByRole("button", { name: "Hapus Logo" }).find((b) => b.closest("dialog"))!,
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Simpan/ }).hasAttribute("disabled")).toBe(false),
    );
  });
});
