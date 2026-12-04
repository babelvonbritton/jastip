// Produk helpers (old ProductManager): list filter, sell-price
// math, save price split, reorder purchase-price prefill. All values
// below are minimal inline fixtures — no demo data. Anchors:
// PRD-001 ¥500 → Rp65.000 at kj 130, PRD-002 ¥3397 → Rp441.610.

import { describe, expect, it } from "vitest";
import {
  filterProducts,
  productOrderCount,
  productPriceRp,
  purchasePricePrefill,
  splitProductPrice,
} from "@/features/products/products";
import type { Order, Product } from "@/lib/orders/types";

const KJ = 130;

function product(partial: Partial<Product> & { id: number }): Product {
  return {
    code: "",
    name: "",
    currency: "jpy",
    jpy: 0,
    idr: 0,
    hargaBeli: 0,
    kursBeli: 0,
    weight: 0,
    note: "",
    img: "",
    ...partial,
  };
}

const products = [
  product({ id: 1, code: "PRD-001", name: "Produk A", jpy: 500, kursBeli: 100 }),
  product({ id: 2, code: "PRD-002", name: "Produk B", jpy: 3397, kursBeli: 100 }),
  product({ id: 3, code: "PRD-003", name: "Produk C", jpy: 1000, kursBeli: 100 }),
];

function idrProduct(partial: Partial<Product> = {}): Product {
  return {
    id: 99,
    code: "PRD-009",
    name: "PRD-009",
    currency: "idr",
    jpy: 0,
    idr: 250000,
    hargaBeli: 0,
    kursBeli: 0,
    weight: 0,
    note: "",
    img: "",
    ...partial,
  };
}

describe("filterProducts", () => {
  it("matches code or name, case-insensitive, sorted by code", () => {
    expect(filterProducts(products, "prd-002").map((p) => p.code)).toEqual(["PRD-002"]);
    expect(filterProducts(products, "Produk B").map((p) => p.code)).toEqual(["PRD-002"]);
    expect(filterProducts(products, "produk").map((p) => p.code)).toEqual([
      "PRD-001",
      "PRD-002",
      "PRD-003",
    ]);
    expect(filterProducts(products, "zzz")).toHaveLength(0);
  });

  it("empty query returns all 3 inline products sorted by code", () => {
    expect(filterProducts(products, "").map((p) => p.code)).toEqual([
      "PRD-001",
      "PRD-002",
      "PRD-003",
    ]);
  });
});

describe("productPriceRp", () => {
  it("converts JPY at kurs jual", () => {
    const p1 = products.find((p) => p.code === "PRD-001")!;
    expect(productPriceRp(p1, KJ)).toBe(65000);
    const p2 = products.find((p) => p.code === "PRD-002")!;
    expect(productPriceRp(p2, KJ)).toBe(441610);
  });

  it("uses idr when currency is idr and idr is set, else falls back to JPY", () => {
    expect(productPriceRp(idrProduct(), KJ)).toBe(250000);
    expect(productPriceRp(idrProduct({ idr: 0, jpy: 500 }), KJ)).toBe(65000);
  });
});

describe("splitProductPrice", () => {
  it("IDR input converts back to JPY at kurs jual", () => {
    expect(splitProductPrice("idr", 130000, 130)).toEqual({ jpy: 1000, idr: 130000 });
    expect(splitProductPrice("idr", 1000, 130)).toEqual({ jpy: 8, idr: 1000 });
  });

  it("JPY input stores as-is with idr 0; zero kurs guards the divide", () => {
    expect(splitProductPrice("jpy", 500, 130)).toEqual({ jpy: 500, idr: 0 });
    expect(splitProductPrice("idr", 100, 0)).toEqual({ jpy: 0, idr: 100 });
  });
});

describe("purchasePricePrefill", () => {
  it("switches the buy-price input to Rp with the stored hargaBeli", () => {
    expect(purchasePricePrefill(idrProduct({ hargaBeli: 60000 }))).toEqual({
      currency: "idr",
      input: "60000",
    });
    expect(purchasePricePrefill(idrProduct({ hargaBeli: 0 }))).toEqual({
      currency: "idr",
      input: "",
    });
  });
});

describe("productOrderCount", () => {
  it("counts inline orders per product", () => {
    const orders = [
      { productId: 7 } as unknown as Order,
      { productId: 1 } as unknown as Order,
    ];
    expect(productOrderCount(orders, 7)).toBe(1);
    expect(productOrderCount(orders, 1)).toBe(1);
    expect(productOrderCount(orders, 999)).toBe(0);
  });
});
