// Produk helpers (old ProductManager): list filter, sell-price
// math, save price split, reorder purchase-price prefill. Seed
// anchors: 8 products B-121..B-402; B-121 ¥500 → Rp65.000 at kj 130,
// B-122 ¥3397 → Rp441.610; B-401/B-402 own seed orders #7/#8.

import { describe, expect, it } from "vitest";
import {
  filterProducts,
  productOrderCount,
  productPriceRp,
  purchasePricePrefill,
  splitProductPrice,
} from "@/features/products/products";
import { SEED } from "@/lib/orders/seed";
import type { Product } from "@/lib/orders/types";

const KJ = 130;

function idrProduct(partial: Partial<Product> = {}): Product {
  return {
    id: 99,
    code: "B-999",
    name: "B-999",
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
    expect(filterProducts(SEED.products, "b-401").map((p) => p.code)).toEqual(["B-401"]);
    expect(filterProducts(SEED.products, "Serum").map((p) => p.code)).toEqual(["B-402"]);
    expect(filterProducts(SEED.products, "laneige").map((p) => p.code)).toEqual(["B-122", "B-302"]);
    expect(filterProducts(SEED.products, "zzz")).toHaveLength(0);
  });

  it("empty query returns all 8 seed products sorted by code", () => {
    expect(filterProducts(SEED.products, "").map((p) => p.code)).toEqual([
      "B-121",
      "B-122",
      "B-201",
      "B-202",
      "B-301",
      "B-302",
      "B-401",
      "B-402",
    ]);
  });
});

describe("productPriceRp", () => {
  it("converts JPY at kurs jual", () => {
    const b121 = SEED.products.find((p) => p.code === "B-121")!;
    expect(productPriceRp(b121, KJ)).toBe(65000);
    const b122 = SEED.products.find((p) => p.code === "B-122")!;
    expect(productPriceRp(b122, KJ)).toBe(441610);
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
  it("counts seed orders per product", () => {
    expect(productOrderCount(SEED.orders, 7)).toBe(1);
    expect(productOrderCount(SEED.orders, 1)).toBe(1);
    expect(productOrderCount(SEED.orders, 999)).toBe(0);
  });
});
