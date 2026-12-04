// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import InvoicePrintPaper, { invoiceFileName } from "@/features/invoices/InvoicePrintPaper";
import {
  buildPaymentLedger,
  invoiceTotals,
  weightGroups,
} from "@/lib/invoices/totals";
import { DEFAULT_SETTINGS } from "@/lib/orders/types";
import type { InvoiceRef, Order } from "@/lib/orders/types";

afterEach(cleanup);

// Anchor #INV201 (same as tests/invoice-totals.test.ts): PRD-001
// ¥1000 + PRD-002 ¥2000 at kurs 100 = subSell Rp300.000, paid
// Rp350.000 (DP + LUNAS), due -Rp50.000 -> LUNAS, Lainnya 500g.
function order(partial: Partial<Order> & { id: number }): Order {
  return {
    img: "",
    code: "",
    name: "",
    buyerId: null,
    buyerName: "",
    buyerCity: "",
    reseller: "",
    productId: null,
    qty: 1,
    jpy: 0,
    idr: 0,
    currency: "jpy",
    kursJualCustom: 0,
    kursBeli: 0,
    hargaBeli: 0,
    diskonModal: 0,
    extraFeeJpy: 0,
    extraFeeIdr: 0,
    extraFeeCurrency: "jpy",
    weight: 0,
    status: "ORDERED",
    date: "",
    note: "",
    invNo: null,
    batch: null,
    payments: [],
    statusLog: [],
    ...partial,
  };
}

const orders = [
  order({
    id: 7,
    code: "PRD-001",
    name: "Produk A",
    buyerName: "Pembeli A",
    buyerCity: "Kota Uji",
    jpy: 1000,
    kursBeli: 100,
    weight: 300,
    status: "OTW ID",
    date: "2026-03-20",
    invNo: 201,
    payments: [{ id: 1, amount: 150000, type: "DP", date: "2026-03-22", note: "DP via GoPay" }],
  }),
  order({
    id: 8,
    code: "PRD-002",
    name: "Produk B",
    buyerName: "Pembeli A",
    buyerCity: "Kota Uji",
    jpy: 2000,
    kursBeli: 100,
    weight: 200,
    status: "DELIVERED",
    date: "2026-03-20",
    invNo: 201,
    payments: [{ id: 1, amount: 200000, type: "LUNAS", date: "2026-03-28", note: "Lunas" }],
  }),
];

const inv: InvoiceRef = {
  id: 1,
  invNo: 201,
  buyerId: 1,
  buyerName: "Pembeli A",
  buyerCity: "Kota Uji",
  kursJual: 100,
  ongkir: 0,
  ongkir2: 0,
  ongkir3: 0,
  manualPrice: null,
  diskon: 0,
  batch: "Batch Uji",
  month: "2026-03",
  date: "2026-03-25",
  note: "Transfer ke BCA 123456789",
  orderIds: [7, 8],
};

const settings = {
  ...DEFAULT_SETTINGS,
  name: "Jastip Shuri",
  wa: "+6180089801917",
  city: "Tokyo",
  tag: "Jastip Terpercaya",
  kursJual: 100,
};

function renderPaper() {
  const kj = 100;
  return render(
    <InvoicePrintPaper
      inv={inv}
      orders={orders}
      settings={settings}
      logoData=""
      images={new Map()}
      t={invoiceTotals(inv, orders, kj)}
      groups={weightGroups(orders)}
      ledger={buildPaymentLedger(inv, orders)}
      kj={kj}
      paperRef={{ current: null }}
    />,
  );
}

describe("InvoicePrintPaper (old-format export/print paper)", () => {
  it("renders off-screen at 680px with the old header", () => {
    const { container } = renderPaper();
    const wrap = container.querySelector("#invoice-print-paper-wrap") as HTMLElement;
    expect(wrap.getAttribute("aria-hidden")).toBe("true");
    expect(wrap.style.left).toBe("-9999px");
    const paper = container.querySelector("#invoice-print-paper") as HTMLElement;
    expect(paper.className).toContain("w-[680px]");
    expect(paper.className).toContain("font-sans");
    // Shop name is sans (not the preview's serif), 2.1rem, maroon-deep.
    const name = screen.getByText("Jastip Shuri");
    expect(name.className).toContain("text-[2.1rem]");
    expect(name.className).not.toContain("font-serif");
    // Logo box is the old 150px square.
    expect(container.querySelector(".h-\\[150px\\]")).not.toBeNull();
    // DOM text is "Invoice" (the uppercase is CSS text-transform).
    expect(screen.getByText("Invoice")).toBeTruthy();
    expect(screen.getByText("Tanggal: 25 Maret 2026")).toBeTruthy();
    expect(screen.getByText("Batch Uji")).toBeTruthy();
  });

  it("shows the #INV amber chip and the anchor strip values", () => {
    const { container } = renderPaper();
    const chip = screen.getByText("#INV201");
    expect(chip.className).toContain("bg-amber-pale");
    // Yellow items-table header, like the old .ip-tbl thead.
    const th = container.querySelector("#invoice-print-paper thead th") as HTMLElement;
    expect(th.className).toContain("bg-amber-pale");
    expect(th.className).toContain("text-maroon-deep");
    // Strip + totals carry the anchor values.
    expect(screen.getAllByText("Rp300.000").length).toBeGreaterThanOrEqual(3);
    // "Rp350.000" in the strip, "−Rp350.000" in the totals block.
    expect(screen.getAllByText(/Rp350\.000/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Rp-50.000")).toBeTruthy();
    expect(screen.getByText("500g")).toBeTruthy();
    // Each code appears twice: the items table and the ledger.
    expect(screen.getAllByText("PRD-001").length).toBe(2);
    expect(screen.getAllByText("PRD-002").length).toBe(2);
  });

  it("shows the ledger, note bar and solid maroon footer", () => {
    const { container } = renderPaper();
    expect(screen.getByText("Riwayat Pembayaran")).toBeTruthy();
    expect(screen.getByText("DP")).toBeTruthy();
    // "LUNAS" twice: the ledger badge and the totals LUNAS grand row.
    expect(screen.getAllByText("LUNAS").length).toBe(2);
    const note = screen.getByText("Transfer ke BCA 123456789");
    expect(note.closest("div")?.className).toContain("bg-amber-pale");
    const footer = container.querySelector(
      "#invoice-print-paper > :last-child",
    ) as HTMLElement;
    expect(footer.className).toContain("bg-maroon");
    expect(footer.textContent).toContain("Terima kasih sudah belanja!");
    expect(footer.textContent).toContain("WA: +6180089801917");
  });
});

describe("invoiceFileName (old doCapture convention)", () => {
  it("invoice-INV{no}-{buyer spaces -> _}.{png|jpg}", () => {
    expect(invoiceFileName(201, "Pembeli A", "png")).toBe("invoice-INV201-Pembeli_A.png");
    expect(invoiceFileName(201, "Pembeli A", "jpg")).toBe("invoice-INV201-Pembeli_A.jpg");
    expect(invoiceFileName(96, "Akbar Hidayat", "jpg")).toBe(
      "invoice-INV96-Akbar_Hidayat.jpg",
    );
  });
});
