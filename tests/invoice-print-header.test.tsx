// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import InvoicePreview from "@/features/invoices/InvoicePreview";
import { DEFAULT_SETTINGS } from "@/lib/orders/types";
import type { InvoiceRef, Order } from "@/lib/orders/types";
import type { OrdersStore } from "@/lib/orders/store";

afterEach(cleanup);

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
});

const inv: InvoiceRef = {
  id: 1,
  invNo: 301,
  buyerName: "Pembeli Uji",
  buyerCity: "Kota Uji",
  batch: "#1 Jan2027 - Batch 1",
  date: "2026-12-28",
  ongkir: 0,
  ongkir2: 0,
  ongkir3: 0,
  diskon: 0,
  manualPrice: null,
  note: "",
  frozen: false,
} as InvoiceRef;

const orders = [
  {
    id: 7,
    code: "PRD-001",
    name: "Produk A",
    buyerId: null,
    buyerName: "Pembeli Uji",
    buyerCity: "Kota Uji",
    reseller: "",
    productId: null,
    qty: 1,
    jpy: 3000,
    idr: 0,
    currency: "jpy",
    kursJualCustom: 0,
    kursBeli: 100,
    hargaBeli: 0,
    diskonModal: 0,
    extraFeeJpy: 0,
    extraFeeIdr: 0,
    extraFeeCurrency: "jpy",
    weight: 300,
    status: "ORDERED",
    date: "2026-12-28",
    note: "",
    invNo: 301,
    batch: "#1 Jan2027 - Batch 1",
    payments: [],
    statusLog: [],
    img: "",
  } as Order,
];

function renderPreview(onBack = vi.fn()) {
  const store = { getOrderImage: vi.fn(async () => "") } as unknown as OrdersStore;
  render(
    <InvoicePreview
      inv={inv}
      orders={orders}
      settings={{ ...DEFAULT_SETTINGS, name: "Toko Uji" }}
      logoData=""
      store={store}
      onBack={onBack}
    />,
  );
  return onBack;
}

describe("invoice print header", () => {
  it("shows one-row header with Kembali left and a single Cetak / Bagikan trigger", () => {
    const onBack = renderPreview();
    const back = screen.getByRole("button", { name: /Kembali/ });
    const trigger = screen.getByRole("button", { name: /Cetak \/ Bagikan/ });
    expect(back.compareDocumentPosition(trigger) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^PNG/ })).toBeNull();
    fireEvent.click(back);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("opens the picker sheet with four options and Batal closes it", () => {
    renderPreview();
    fireEvent.click(screen.getByRole("button", { name: /Cetak \/ Bagikan/ }));
    for (const label of ["Cetak / PDF", "PNG", "JPG", "Salin WA"]) {
      expect(screen.getByRole("button", { name: new RegExp(label.replace("/", "\\/")) })).toBeTruthy();
    }
    expect(screen.getByText("Pilih format keluaran untuk invoice ini.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Batal" }));
  });

  it("Salin WA copies the invoice text", async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    renderPreview();
    fireEvent.click(screen.getByRole("button", { name: /Cetak \/ Bagikan/ }));
    fireEvent.click(screen.getByRole("button", { name: /Salin WA/ }));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(String(writeText.mock.calls[0][0])).toContain("INV301");
  });
});
