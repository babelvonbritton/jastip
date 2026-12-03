// Pure helpers for the Produk slice (old ProductManager): list
// filtering, sell-price math, save price split, reorder prefill.
// No DOM, no React — unit-testable.

import type { Order, Product } from "@/lib/orders/types";

// List filter (old renderProductsView): the query matches the code
// OR the name (lowercase). Sorted by code via localeCompare.
export function filterProducts(products: Product[], query: string): Product[] {
  const q = (query || "").trim().toLowerCase();
  const out = products.filter((p) => {
    if (!q) return true;
    return (
      (p.code || "").toLowerCase().includes(q) || (p.name || "").toLowerCase().includes(q)
    );
  });
  return out.sort((a, b) => (a.code || "").localeCompare(b.code || ""));
}

// Sell price in Rp (old renderProductsView): an IDR product uses its
// idr price when set; otherwise the JPY price converts at kurs jual.
export function productPriceRp(p: Product, kursJual: number): number {
  return p.currency === "idr" && p.idr ? p.idr : Math.round((p.jpy || 0) * kursJual);
}

// Orders that use this product (old renderProductsView orderCount).
// Archived orders don't count — the old app deleted them, so its
// counts were active-only.
export function productOrderCount(orders: Order[], productId: number): number {
  return orders.filter((o) => o.productId === productId && !o.archived).length;
}

// Price split on save (old saveProduct): the modal input is one
// number in the switched currency. An IDR input converts back to JPY
// at the current kurs jual; a JPY input stores as-is with idr 0.
export function splitProductPrice(
  currency: "jpy" | "idr",
  priceInput: number,
  kursJual: number,
): { jpy: number; idr: number } {
  if (currency === "idr") {
    return { jpy: kursJual > 0 ? Math.round(priceInput / kursJual) : 0, idr: priceInput };
  }
  return { jpy: priceInput, idr: 0 };
}

// Purchase-price prefill for reorder (old prefillProductPurchasePrice):
// the product's hargaBeli is stored in Rp, so the buy-price input
// switches to Rp and takes that value (empty when 0).
export function purchasePricePrefill(p: Product): { currency: "idr"; input: string } {
  return { currency: "idr", input: p.hargaBeli > 0 ? String(p.hargaBeli) : "" };
}
