// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import InvoicePrintPaper from "@/features/invoices/InvoicePrintPaper";
import {
  BatchPrintPaper,
  batchPrintSections,
} from "@/features/omzet/BatchPrintPaper";
import { buildBatchMap } from "@/lib/omzet/profit";
import {
  buildPaymentLedger,
  invoiceTotals,
  weightGroups,
} from "@/lib/invoices/totals";
import { DEFAULT_SETTINGS } from "@/lib/orders/types";
import type { InvoiceRef, Order } from "@/lib/orders/types";

afterEach(cleanup);

// Paper outputs must ALWAYS render the light invoice design, never
// the site theme (v1.0.10: the papers followed dark mode — they use
// theme classes, so a .paper-light scope on the paper root
// re-declares the full light palette there). jsdom cannot apply the
// stylesheet, so these tests assert the scope marker is present on
// every paper root; the real dark-mode rendering is covered by the
// Playwright smoke (dark site -> light paper, light preview, light
// PNG/JPG exports).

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
    batch: "Batch Uji",
    month: "2026-12",
    date: "2026-12-02",
    note: "",
    orderIds: [],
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
    payments: [{ id: 1, amount: 150000, type: "DP", date: "2026-03-22", note: "" }],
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
    payments: [{ id: 1, amount: 200000, type: "LUNAS", date: "2026-03-28", note: "" }],
  }),
];

const inv = invoice({
  id: 1,
  invNo: 201,
  buyerId: 1,
  buyerName: "Pembeli A",
  buyerCity: "Kota Uji",
  kursJual: 100,
  orderIds: [7, 8],
});

describe("paper-light scope (v1.0.10)", () => {
  it("globals.css defines .paper-light with the light palette", () => {
    const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");
    expect(css).toContain(".paper-light");
    expect(css).toContain("--color-cream: #fffcf5;");
    expect(css).toContain("--color-ink: #111827;");
    expect(css).toContain("--color-paper: #faf7f0;");
    expect(css).toContain("color-scheme: light;");
    // Direct properties too: the paper root inherits its text color
    // from the app shell, and an inherited computed color is already
    // resolved outside the scope — variables alone leave it dark.
    expect(css).toContain("color: #111827;");
    expect(css).toContain("background-color: #fffcf5;");
  });

  it("print paper root carries paper-light", () => {
    const kj = 100;
    const { container } = render(
      <InvoicePrintPaper
        inv={inv}
        orders={orders}
        settings={{ ...DEFAULT_SETTINGS, kursJual: 100 }}
        logoData=""
        images={new Map()}
        t={invoiceTotals(inv, orders, kj)}
        groups={weightGroups(orders)}
        ledger={buildPaymentLedger(inv, orders)}
        kj={kj}
        paperRef={{ current: null }}
      />,
    );
    const paper = container.querySelector("#invoice-print-paper") as HTMLElement;
    expect(paper.className).toContain("paper-light");
  });

  it("batch print paper root carries paper-light in both column modes", () => {
    const ordersById = new Map(orders.map((o) => [o.id, o]));
    const { byBatch } = buildBatchMap([inv], ordersById, 100, 100);
    const bd = byBatch["Batch Uji"];
    for (const mode of ["all", "3col"] as const) {
      const { container, unmount } = render(
        <BatchPrintPaper
          mode={mode}
          bk="Batch Uji"
          bd={bd}
          sections={batchPrintSections(bd, ordersById)}
          kursJual={100}
          kursBeli={100}
          paperRef={{ current: null }}
        />,
      );
      const paper = container.querySelector(
        '[data-testid="batch-print-paper"]',
      ) as HTMLElement;
      expect(paper.className).toContain("paper-light");
      unmount();
    }
  });

  it("on-screen preview root carries paper-light (source guard — the preview needs a store to render)", () => {
    const src = readFileSync(
      join(process.cwd(), "src/features/invoices/InvoicePreview.tsx"),
      "utf8",
    );
    expect(src).toContain('id="invoice-paper"');
    expect(src).toContain("paper-light");
  });
});
