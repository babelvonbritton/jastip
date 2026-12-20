import { describe, expect, it } from "vitest";
import {
  groupActivityByDay,
  pruneActivity,
  relativeTimeId,
  shortName,
  type ActivityEntry,
} from "@/lib/activity";
import { computeDashboard, rpCompact } from "@/lib/dashboard";
import type { InvoiceRef, Order } from "@/lib/orders/types";

function order(partial: Partial<Order>): Order {
  return {
    id: 1,
    code: "PRD-001",
    buyerId: 1,
    buyerName: "Pembeli A",
    buyerCity: "Jakarta",
    productId: null,
    qty: 1,
    jpy: 1000,
    idr: 0,
    currency: "jpy",
    kursJualCustom: 130,
    kursBeli: 125,
    hargaBeli: 0,
    diskonModal: 0,
    extraFeeJpy: 0,
    extraFeeIdr: 0,
    extraFeeCurrency: "jpy",
    weight: 0,
    status: "ORDERED",
    date: "2026-12-10",
    note: "",
    invNo: null,
    batch: "🛒",
    payments: [],
    statusLog: [],
    img: "",
    ...partial,
  };
}

function invoice(partial: Partial<InvoiceRef>): InvoiceRef {
  return {
    id: 1,
    invNo: 1,
    buyerId: 1,
    buyerName: "Pembeli A",
    buyerCity: "Jakarta",
    kursJual: 130,
    ongkir: 0,
    ongkir2: 0,
    ongkir3: 0,
    manualPrice: null,
    diskon: 0,
    batch: "Batch 14",
    month: "2026-12",
    date: "2026-12-10",
    note: "",
    orderIds: [],
    ...partial,
  };
}

describe("computeDashboard", () => {
  const now = new Date(2026, 11, 14, 10, 0, 0);
  const orders = [
    order({ id: 1, status: "UNPURCHASED", batch: "🛒", date: "2026-12-13" }),
    order({
      id: 2,
      status: "OTW ID",
      invNo: 1,
      batch: null,
      payments: [
        { id: 1, amount: 130000, type: "LUNAS", date: "2026-12-11", note: "" },
      ],
    }),
    order({ id: 3, status: "DELIVERED", invNo: 1, batch: null }),
    order({ id: 4, status: "CANCELED", batch: "🛒" }),
    order({ id: 5, status: "ORDERED", archived: true, batch: "🛒" }),
  ];
  const invoices = [invoice({ orderIds: [2, 3] })];
  const stats = computeDashboard({
    orders,
    invoices,
    kursJual: 130,
    kursBeli: 125,
    now,
  });

  it("counts attention cards like their filtered lists", () => {
    // Batch 14 (order 2 unfinished) + Batch Umum (order 1).
    expect(stats.batchBelumTuntas).toBe(2);
    expect(stats.tanpaInvoice).toBe(2); // orders 1 and 4, archived hidden
    expect(stats.belumLunasCount).toBe(3); // orders 1, 3 and 4 unpaid
    expect(stats.belumLunasAmount).toBe(390000);
    expect(stats.invoiceBelumLunas).toBe(1); // order 3 unpaid on the invoice
  });

  it("counts the ten pipeline stages, archived excluded", () => {
    expect(stats.pipeline.map((s) => s.label)).toEqual([
      "Belum Dibeli",
      "Ordered",
      "Waiting",
      "OTW JP",
      "WR JP",
      "OTW ID",
      "WR ID",
      "OTW CS",
      "OTW HC",
      "Arrived HC",
    ]);
    expect(stats.pipeline[0].count).toBe(1);
    expect(stats.pipeline[1].count).toBe(0);
    expect(stats.pipeline[5].count).toBe(1);
  });

  it("builds batch cards with delivered progress", () => {
    const batch14 = stats.batches.find((b) => b.key === "Batch 14");
    expect(batch14).toMatchObject({ total: 2, delivered: 1, unfinished: 1 });
    const umum = stats.batches.find((b) => b.key === "🛒");
    expect(umum?.name).toBe("🛒 Batch Umum");
    expect(umum?.total).toBe(1); // canceled order excluded
  });

  it("sums current-month omzet and profit from invoices", () => {
    expect(stats.monthLabel).toBe("Desember");
    expect(stats.monthOmzet).toBe(260000);
    expect(stats.monthProfit).toBe(10000); // 2 x (130000 - 125000)
  });

  it("lists the three latest active orders", () => {
    expect(stats.latestOrders.map((o) => o.id)).toEqual([1, 3, 2]);
  });
});

describe("rpCompact", () => {
  it("compacts millions, keeps smaller values full", () => {
    expect(rpCompact(3200000)).toBe("Rp 3,2 jt");
    expect(rpCompact(18400000)).toBe("Rp 18,4 jt");
    expect(rpCompact(485000)).toBe("Rp 485.000");
  });
});

describe("activity retention and formatting", () => {
  const now = new Date(2026, 11, 14, 12, 0, 0);
  const entry = (daysAgo: number, id: number): ActivityEntry => ({
    id,
    at: new Date(now.getTime() - daysAgo * 86400000).toISOString(),
    kind: "edit",
    text: `entry ${id}`,
  });

  it("purges older than 7 days and caps at 50 newest", () => {
    const entries = [
      entry(8, 1),
      entry(7.5, 2),
      ...Array.from({ length: 55 }, (_, i) => entry(i / 100, 100 + i)),
    ];
    const pruned = pruneActivity(entries, now);
    expect(pruned).toHaveLength(50);
    expect(pruned.some((e) => e.id === 1)).toBe(false);
    expect(pruned[0].id).toBe(100);
  });

  it("shortens long names with an ellipsis, numbers untouched", () => {
    expect(shortName("Skincare set edisi terbatas musim dingin")).toBe(
      "Skincare set edisi terbatas…",
    );
    expect(shortName("Figure")).toBe("Figure");
  });

  it("formats relative Indonesian time", () => {
    expect(relativeTimeId(new Date(now.getTime() - 30000).toISOString(), now)).toBe(
      "baru saja",
    );
    expect(
      relativeTimeId(new Date(now.getTime() - 5 * 60000).toISOString(), now),
    ).toBe("5 menit lalu");
    expect(
      relativeTimeId(new Date(now.getTime() - 2 * 3600000).toISOString(), now),
    ).toBe("2 jam lalu");
    expect(relativeTimeId(entry(1, 1).at, now)).toBe("Kemarin");
    expect(relativeTimeId(entry(3, 1).at, now)).toBe("3 hari lalu");
  });

  it("groups by day with Indonesian labels", () => {
    const groups = groupActivityByDay(
      [entry(0, 1), entry(1, 2), entry(3, 3)],
      now,
    );
    expect(groups.map((g) => g.label)).toEqual([
      "Hari ini",
      "Kemarin",
      expect.stringContaining("Desember"),
    ]);
  });
});
