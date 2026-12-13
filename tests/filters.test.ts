import { describe, expect, it } from "vitest";
import {
  EMPTY_ADVANCED,
  applyOrderFilters,
  countActiveAdvanced,
  lunasInvoiceIds,
  sortOrders,
  trimToRecent,
  unpaidSummary,
  type FilterInput,
} from "@/lib/orders/filters";
import type { Buyer, InvoiceRef, Order } from "@/lib/orders/types";
import { STATUSES, STATUS_LABELS, SUBTABS } from "@/lib/orders/types";

function order(partial: Partial<Order> = {}): Order {
  return {
    id: 1,
    code: "PRD-001",
    name: "Produk A",
    buyerId: 1,
    buyerName: "Pembeli A",
    buyerCity: "Kota Uji",
    reseller: "",
    productId: 1,
    qty: 1,
    jpy: 1000,
    idr: 0,
    currency: "jpy",
    kursJualCustom: 0,
    kursBeli: 100,
    hargaBeli: 0,
    diskonModal: 0,
    extraFeeJpy: 0,
    extraFeeIdr: 0,
    extraFeeCurrency: "jpy",
    weight: 100,
    status: "ORDERED",
    date: "2026-03-20",
    note: "",
    invNo: null,
    batch: null,
    payments: [],
    statusLog: [],
    img: "",
    ...partial,
  };
}

const BUYERS: Buyer[] = [
  { id: 1, name: "Pembeli A", city: "Kota Uji", wa: "", note: "", custId: "CUST-UJI-001", createdDate: "2026-01-01", changeLog: [] },
  { id: 2, name: "Pembeli B", city: "Kota Lain", wa: "", note: "", custId: "CUST-UJI-002", createdDate: "2026-01-01", changeLog: [] },
];

const PRODUCTS = [
  { id: 1, code: "PRD-001", name: "Produk A" },
  { id: 2, code: "PRD-002", name: "Produk B" },
];

function input(partial: Partial<FilterInput> = {}): FilterInput {
  return {
    orders: [],
    buyers: BUYERS,
    products: PRODUCTS,
    invoices: [],
    search: "",
    advanced: EMPTY_ADVANCED,
    status: "all",
    pay: "all",
    kursJual: 100,
    ...partial,
  };
}

describe("applyOrderFilters", () => {
  const orders = [
    order({ id: 1, status: "ORDERED", date: "2026-04-05" }),
    order({ id: 2, status: "DELIVERED", date: "2026-03-20", invNo: 201, code: "PRD-002", productId: 2 }),
    order({ id: 3, status: "CANCELED", date: "2026-04-01", buyerId: 2, buyerName: "Pembeli B", buyerCity: "Kota Lain", code: "PRD-002", productId: 2 }),
  ];

  it("filters by status subtab", () => {
    expect(applyOrderFilters(input({ orders, status: "DELIVERED" })).map((o) => o.id)).toEqual([2]);
    expect(applyOrderFilters(input({ orders, status: "noinv" })).map((o) => o.id)).toEqual([1, 3]);
  });

  it("filters by pay state", () => {
    const paid = order({ id: 9, jpy: 1000, payments: [{ id: 1, amount: 100000, type: "LUNAS", date: "2026-03-28", note: "" }] });
    expect(applyOrderFilters(input({ orders: [paid, orders[0]], pay: "paid" })).map((o) => o.id)).toEqual([9]);
    expect(applyOrderFilters(input({ orders: [paid, orders[0]], pay: "unpaid" })).map((o) => o.id)).toEqual([1]);
  });

  it("counts a fully-lunas parent invoice as lunas for the pay filter", () => {
    const inv: InvoiceRef = {
      id: 1, invNo: 201, buyerId: 1, buyerName: "Pembeli A", buyerCity: "Kota Uji",
      kursJual: 100, ongkir: 0, ongkir2: 0, ongkir3: 0, manualPrice: null, diskon: 0, batch: "Batch Uji", month: "2026-03",
      date: "2026-03-25", note: "", orderIds: [7, 8],
    };
    const a = order({ id: 7, jpy: 1000, invNo: 201, payments: [{ id: 1, amount: 50000, type: "DP", date: "2026-03-22", note: "" }] });
    const b = order({ id: 8, jpy: 2000, invNo: 201, payments: [{ id: 1, amount: 200000, type: "LUNAS", date: "2026-03-28", note: "" }] });
    // Invoice total is fully paid only when BOTH orders are; order 7 is
    // short, so the invoice is not lunas and order 7 stays unpaid.
    expect(applyOrderFilters(input({ orders: [a, b], invoices: [inv], pay: "unpaid" })).map((o) => o.id)).toEqual([7]);
    const aPaid = order({ ...a, payments: [{ id: 1, amount: 100000, type: "LUNAS", date: "2026-03-28", note: "" }] });
    expect(applyOrderFilters(input({ orders: [aPaid, b], invoices: [inv], pay: "paid" })).map((o) => o.id)).toEqual([7, 8]);
  });



  it("requires every search term to match somewhere", () => {
    expect(applyOrderFilters(input({ orders, search: "kota uji prd-001" })).map((o) => o.id)).toEqual([1]);
    expect(applyOrderFilters(input({ orders, search: "kota uji prd-002" })).map((o) => o.id)).toEqual([2]);
    expect(applyOrderFilters(input({ orders, search: "kota lain prd-001" })).map((o) => o.id)).toEqual([]);
    expect(applyOrderFilters(input({ orders, search: "#3" })).map((o) => o.id)).toEqual([3]);
    expect(applyOrderFilters(input({ orders, search: "pembeli b kota lain" })).map((o) => o.id)).toEqual([3]);
  });

  it("applies advanced product/buyer/city filters together", () => {
    expect(
      applyOrderFilters(input({ orders, advanced: { product: "prd-002", buyer: "pembeli b", city: "kota lain" } })).map((o) => o.id),
    ).toEqual([3]);
    expect(countActiveAdvanced({ product: "x", buyer: "", city: "y" })).toBe(2);
  });
});

describe("lunasInvoiceIds follows the frozen kurs (kurs rule)", () => {
  const inv: InvoiceRef = {
    id: 1, invNo: 201, buyerId: 1, buyerName: "Pembeli A", buyerCity: "Kota Uji",
    kursJual: 100, ongkir: 0, ongkir2: 0, ongkir3: 0, manualPrice: null, diskon: 0, batch: "Batch Uji", month: "2026-03",
    date: "2026-03-25", note: "", orderIds: [7, 8],
  };

  it("never lets a later Settings change flip lunas", () => {
    // Both orders were formed at kurs 100 (stored kursJualCustom)
    // and are fully paid at it: ¥1000 → Rp100.000 and ¥2000 →
    // Rp200.000. The live kurs is now 150 — the invoice is still
    // lunas, because the frozen kurs decides (v1.0.1 freeze rule).
    const a = order({ id: 7, jpy: 1000, invNo: 201, kursJualCustom: 100, payments: [{ id: 1, amount: 100000, type: "LUNAS", date: "2026-03-28", note: "" }] });
    const b = order({ id: 8, jpy: 2000, invNo: 201, kursJualCustom: 100, payments: [{ id: 1, amount: 200000, type: "LUNAS", date: "2026-03-28", note: "" }] });
    expect(lunasInvoiceIds([inv], [a, b], 150)).toEqual(new Set([1]));
    expect(lunasInvoiceIds([inv], [a, b], 200)).toEqual(new Set([1]));
    // Same through the pay filter: both orders are lunas at the live kurs.
    expect(applyOrderFilters(input({ orders: [a, b], invoices: [inv], pay: "paid", kursJual: 150 })).map((o) => o.id)).toEqual([7, 8]);
    // Underpaid at the frozen kurs: not lunas at any live kurs.
    const c = order({ id: 7, jpy: 1000, invNo: 201, kursJualCustom: 100, payments: [{ id: 1, amount: 50000, type: "DP", date: "2026-03-22", note: "" }] });
    expect(lunasInvoiceIds([inv], [c, b], 150)).toEqual(new Set());
    expect(lunasInvoiceIds([inv], [c, b], 200)).toEqual(new Set());
  });

  it("lets a per-order custom kurs win over the live kurs", () => {
    const a = order({ id: 7, jpy: 1000, invNo: 201, kursJualCustom: 120, payments: [{ id: 1, amount: 120000, type: "LUNAS", date: "2026-03-28", note: "" }] });
    const b = order({ id: 8, jpy: 1000, invNo: 201, payments: [{ id: 1, amount: 200000, type: "LUNAS", date: "2026-03-28", note: "" }] });
    // At live kurs 200 the custom-kurs order still sells at 120, and
    // the plain order sells at exactly its 200.000 payment.
    expect(lunasInvoiceIds([inv], [a, b], 200)).toEqual(new Set([1]));
  });
});

describe("sortOrders", () => {
  it("sorts by status priority, then date descending", () => {
    const sorted = sortOrders(
      [
        order({ id: 1, status: "DELIVERED", date: "2026-04-05" }),
        order({ id: 2, status: "ORDERED", date: "2026-04-01" }),
        order({ id: 3, status: "ORDERED", date: "2026-04-05" }),
      ],
      "status",
    );
    expect(sorted.map((o) => o.id)).toEqual([3, 2, 1]);
  });
});

// OTW HC (v0.12.0, ported from old v18.17.0): directly after OTW CS
// in every selector, equal hierarchy, never a terminal status.
describe("OTW HC", () => {
  it("sits directly after OTW CS in STATUSES, labels, and subtabs", () => {
    expect(STATUSES.indexOf("OTW HC")).toBe(STATUSES.indexOf("OTW CS") + 1);
    expect(STATUS_LABELS["OTW HC"]).toBe("OTW HC");
    const values = SUBTABS.map((s) => s.value);
    expect(values.indexOf("OTW HC")).toBe(values.indexOf("OTW CS") + 1);
  });

  it("sorts right after OTW CS and before DELIVERED", () => {
    const sorted = sortOrders(
      [
        order({ id: 1, status: "DELIVERED", date: "2026-04-05" }),
        order({ id: 2, status: "OTW HC", date: "2026-04-01" }),
        order({ id: 3, status: "OTW CS", date: "2026-04-05" }),
        order({ id: 4, status: "OTW HC", date: "2026-04-05" }),
      ],
      "status",
    );
    expect(sorted.map((o) => o.id)).toEqual([3, 4, 2, 1]);
  });

  it("filters by the OTW HC subtab", () => {
    const orders = [
      order({ id: 1, status: "OTW HC", date: "2026-04-05" }),
      order({ id: 2, status: "OTW CS", date: "2026-04-05" }),
      order({ id: 3, status: "DELIVERED", date: "2026-04-05" }),
    ];
    expect(
      applyOrderFilters(input({ orders, status: "OTW HC" })).map((o) => o.id),
    ).toEqual([1]);
  });
});

describe("order sort modes (v1.3.2)", () => {
  const orders = [
    order({ id: 1, date: "2026-04-01", updatedAt: "2026-04-10T08:00:00.000Z" }),
    order({ id: 2, date: "2026-04-05", updatedAt: "2026-04-09T08:00:00.000Z" }),
    order({ id: 3, date: "2026-04-03", updatedAt: "2026-04-11T08:00:00.000Z" }),
  ];

  it("defaults to latest updated first, oldest at the bottom", () => {
    expect(sortOrders(orders).map((o) => o.id)).toEqual([3, 1, 2]);
    expect(sortOrders(orders, "updated-desc").map((o) => o.id)).toEqual([3, 1, 2]);
  });

  it("supports oldest updated first and order-date newest first", () => {
    expect(sortOrders(orders, "updated-asc").map((o) => o.id)).toEqual([2, 1, 3]);
    expect(sortOrders(orders, "date-desc").map((o) => o.id)).toEqual([2, 3, 1]);
  });

  it("breaks updatedAt ties by id, newest id first by default", () => {
    const tied = [
      order({ id: 4, updatedAt: "2026-04-10T08:00:00.000Z" }),
      order({ id: 9, updatedAt: "2026-04-10T08:00:00.000Z" }),
      order({ id: 7, updatedAt: "2026-04-10T08:00:00.000Z" }),
    ];
    expect(sortOrders(tied).map((o) => o.id)).toEqual([9, 7, 4]);
    expect(sortOrders(tied, "updated-asc").map((o) => o.id)).toEqual([4, 7, 9]);
  });

  it("falls back to statusLog/payment timestamps, then date, for legacy records", () => {
    const legacy = [
      order({ id: 1, date: "2026-04-01" }),
      order({
        id: 2,
        date: "2026-04-01",
        statusLog: [{ status: "OTW ID", at: "2026-04-08T10:00:00.000Z", note: "" }],
      }),
      order({
        id: 3,
        date: "2026-04-01",
        payments: [
          { id: 1, amount: 1000, type: "DP", date: "2026-04-09", note: "", at: "2026-04-09T10:00:00.000Z" },
        ],
      }),
      order({ id: 4, date: "2026-04-06", statusLog: [{ status: "ORDERED", at: "", note: "" }] }),
    ];
    expect(sortOrders(legacy).map((o) => o.id)).toEqual([3, 2, 4, 1]);
  });
});

describe("trimToRecent", () => {
  it("keeps recent, undated, and invoice-pinned orders only", () => {
    const inv: InvoiceRef = {
      id: 1, invNo: 201, buyerId: 1, buyerName: "Pembeli A", buyerCity: "Kota Uji",
      kursJual: 100, ongkir: 0, ongkir2: 0, ongkir3: 0, manualPrice: null, diskon: 0, batch: "Batch Uji", month: "2026-03",
      date: "2026-03-25", note: "", orderIds: [3],
    };
    const kept = trimToRecent(
      [
        order({ id: 1, date: "2026-11-01" }),
        order({ id: 2, date: "2025-01-01" }),
        order({ id: 3, date: "2025-01-01" }),
        order({ id: 4, date: "" }),
      ],
      [inv],
      "2026-06-03",
    );
    expect(kept.map((o) => o.id)).toEqual([1, 3, 4]);
  });
});

describe("unpaidSummary", () => {
  it("sums max(0, price - paid) per order, without the invoice override", () => {
    const total = unpaidSummary(
      [
        order({ id: 1, jpy: 1000, payments: [{ id: 1, amount: 50000, type: "DP", date: "2026-03-22", note: "" }] }),
        order({ id: 2, jpy: 1000, payments: [{ id: 1, amount: 200000, type: "LUNAS", date: "2026-03-28", note: "" }] }),
      ],
      100,
    );
    expect(total).toBe(50000);
  });
});
