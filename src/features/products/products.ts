import type { Order, Product } from "@/lib/orders/types";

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

export function productPriceRp(p: Product, kursJual: number): number {
  return p.currency === "idr" && p.idr ? p.idr : Math.round((p.jpy || 0) * kursJual);
}

export function productOrderCount(orders: Order[], productId: number): number {
  return orders.filter((o) => o.productId === productId && !o.archived).length;
}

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

export function purchasePricePrefill(p: Product): { currency: "idr"; input: string } {
  return { currency: "idr", input: p.hargaBeli > 0 ? String(p.hargaBeli) : "" };
}
