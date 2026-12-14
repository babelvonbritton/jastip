// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  BatchPrintPage,
  BatchPrintPaper,
  batchFileName,
  batchPrintSections,
} from "@/features/omzet/BatchPrintPaper";
import { buildBatchMap } from "@/lib/omzet/profit";
import type { InvoiceRef, Order } from "@/lib/orders/types";

afterEach(cleanup);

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

function invoice(partial: Partial<InvoiceRef> & { id: number }): InvoiceRef {
  return {
    invNo: 0,
    buyerId: 0,
    buyerName: "",
    buyerCity: "",
    kursJual: 130,
    ongkir: 0,
    ongkir2: 0,
    ongkir3: 0,
    manualPrice: null,
    diskon: 0,
    batch: "🛒",
    month: "2026-12",
    date: "2026-12-02",
    note: "",
    orderIds: [],
    ...partial,
  };
}

// Two invoices in the default batch: one with a long product name
// (the v1.0.1 marquee case) and one with a modal discount.
const orders = [
  order({ id: 7, code: "Chiikawa Clinic Nurse Kabutomushi", buyerName: "Pembeli B", jpy: 1650, kursBeli: 126, invNo: 264 }),
  order({ id: 8, code: "PRD-002", name: "Produk B", buyerName: "Pembeli A", jpy: 1000, kursBeli: 100, invNo: 252, diskonModal: 10, qty: 2 }),
];
const invoices = [
  invoice({ id: 264, invNo: 264, buyerName: "Pembeli B", orderIds: [7] }),
  invoice({ id: 252, invNo: 252, buyerName: "Pembeli A", orderIds: [8] }),
];
const ordersById = new Map(orders.map((o) => [o.id, o]));
const { byBatch } = buildBatchMap(invoices, ordersById, 130, 125);
const bd = byBatch["🛒"];
const sections = batchPrintSections(bd, ordersById);

describe("batchFileName", () => {
  it("sanitizes the default 🛒 batch to a readable ASCII name", () => {
    expect(batchFileName("🛒", "jpg")).toBe("batch-umum.jpg");
    expect(batchFileName("🛒", "pdf")).toBe("batch-umum.pdf");
    expect(batchFileName("🛒", "csv")).toBe("batch-umum.csv");
  });

  it("keeps the old convention for plain keys", () => {
    expect(batchFileName("Batch 1", "jpg")).toBe("batch-Batch_1.jpg");
    expect(batchFileName("Januari 2026", "pdf")).toBe("batch-Januari_2026.pdf");
    expect(batchFileName("Januari 2026", "csv")).toBe("batch-Januari_2026.csv");
  });
});

describe("BatchPrintPaper semua kolom (v1.4.0)", () => {
  it("renders the full batch statically: aligned 5-column tables, no scrollers, no buttons", () => {
    const { container } = render(
      <BatchPrintPaper
        mode="all"
        bk="🛒"
        bd={bd}
        sections={sections}
        kursJual={130}
        kursBeli={125}
        paperRef={{ current: null }}
      />,
    );
    const paper = screen.getByTestId("batch-print-paper");
    expect(paper).toBeTruthy();
    // Full 712px paper with the export margins, laid out off-screen.
    expect((paper as HTMLElement).style.width).toBe("712px");
    expect((paper as HTMLElement).style.padding).toBe("30px 32px 34px");
    expect(paper.className).toContain("paper-light");
    // No interactive elements and no horizontal scrollers: the old
    // capture clipped the tables at the visible edge and baked the
    // fade + ">" in.
    expect(within(paper).queryByRole("button")).toBeNull();
    expect(container.querySelector(".overflow-x-auto")).toBeNull();
    expect(container.textContent).not.toContain("›");
    // Every invoice table has all five columns at the SAME fixed
    // widths, so columns align across sections and a long name
    // wraps inside Kode instead of shifting its neighbours.
    const tables = container.querySelectorAll("table");
    expect(tables.length).toBe(2);
    for (const t of tables) {
      const heads = [...t.querySelectorAll("th")].map((th) => th.textContent);
      expect(heads).toEqual(["Kode", "¥ / KB", "Jual", "Modal", "Profit"]);
      const widths = [...t.querySelectorAll("col")].map(
        (c) => (c as HTMLElement).style.width,
      );
      expect(widths).toEqual(["156px", "123px", "123px", "123px", "123px"]);
      expect((t as HTMLElement).style.tableLayout).toBe("fixed");
    }
    // The long name is fully present (wrapping cell, never cut).
    expect(container.textContent).toContain("Chiikawa Clinic Nurse Kabutomushi");
    // Money flows through the same math as the on-screen rows:
    // ¥1650 @130 = Rp214.500, modal 1650×126 = Rp207.900.
    expect(container.textContent).toContain("Rp214.500");
    expect(container.textContent).toContain("Rp207.900");
    expect(container.textContent).toContain("#INV264 – Pembeli B");
    expect(container.textContent).toContain("#INV252 – Pembeli A");
    // Subtitle keeps today's invoice-links form.
    expect(container.textContent).toContain("2 invoice · ¥2.650");
  });
});

describe("BatchPrintPaper 3 kolom (v1.4.0)", () => {
  it("renders Gambar | Nama Produk | Harga Beli (¥) with photo, placeholder and total", () => {
    const photo = "data:image/png;base64,iVBORw0KGgo=";
    const { container } = render(
      <BatchPrintPaper
        mode="3col"
        bk="🛒"
        bd={bd}
        sections={sections}
        kursJual={130}
        kursBeli={125}
        images={new Map([[7, photo]])}
        paperRef={{ current: null }}
      />,
    );
    expect(container.textContent).toContain("2 invoice · 2 produk");
    const tables = container.querySelectorAll("table");
    expect(tables.length).toBe(2);
    for (const t of tables) {
      const heads = [...t.querySelectorAll("th")].map((th) => th.textContent);
      expect(heads).toEqual(["Gambar", "Nama Produk", "Harga Beli (¥)"]);
      const widths = [...t.querySelectorAll("col")].map(
        (c) => (c as HTMLElement).style.width,
      );
      expect(widths).toEqual(["74px", "456px", "118px"]);
    }
    // Order 7 has a photo; order 8 falls back to the placeholder.
    const imgs = container.querySelectorAll("img");
    expect(imgs.length).toBe(1);
    expect(imgs[0].getAttribute("src")).toBe(photo);
    // Code is the primary label, product name small underneath,
    // quantity marked.
    expect(container.textContent).toContain("PRD-002");
    expect(container.textContent).toContain("Produk B");
    expect(container.textContent).toContain("×2");
    // Harga Beli in Yen: ¥1650 plain; ¥1000 −10% ×2 = ¥1.800.
    expect(container.textContent).toContain("¥1.650");
    expect(container.textContent).toContain("¥1.800");
    expect(container.textContent).toContain("−10% Diskon Modal");
    // Footer total: 1650 + 1800 = ¥3.450.
    expect(container.textContent).toContain("Total Harga Beli");
    expect(container.textContent).toContain("¥3.450");
    // No chips in this mode.
    expect(container.textContent).not.toContain("Net Profit");
  });

  it("a PDF page repeats the section heads and honours the plan flags", () => {
    const { container } = render(
      <BatchPrintPage
        plan={{
          includeTitle: false,
          includeChips: false,
          segments: [{ sectionIndex: 1, rowStart: 0, rowEnd: 1 }],
          includeTotal: true,
        }}
        mode="3col"
        bk="🛒"
        bd={bd}
        sections={sections}
        kursJual={130}
        kursBeli={125}
        images={new Map()}
      />,
    );
    const page = container.querySelector("[data-print-page]") as HTMLElement;
    expect(page.className).toContain("paper-light");
    // Continuation page: no title/subtitle, but the invoice and
    // column heads repeat above the rows.
    expect(container.textContent).not.toContain("2 invoice");
    expect(container.textContent).toContain("#INV252 – Pembeli A");
    expect(container.textContent).toContain("Harga Beli (¥)");
    expect(container.textContent).toContain("Total Harga Beli");
  });
});
