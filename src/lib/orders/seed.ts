// First-run seed data, copied exactly from the old app's Storage._seed()
// (v18.16.9). Seeds only when the database is truly empty.

import type { Buyer, InvoiceRef, Order, Product } from "./types";

export interface SeedData {
  buyers: Buyer[];
  products: Product[];
  orders: Order[];
  invoice: InvoiceRef;
}

function orderBase(partial: Partial<Order> & { id: number }): Order {
  return {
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
    img: "",
    ...partial,
  };
}

export const SEED: SeedData = {
  buyers: [
    { id: 1, name: "Kirana", city: "Kyoto", wa: "", note: "", custId: "CUST-20250101-001", createdDate: "2025-01-01", changeLog: [] },
    { id: 2, name: "Ayu", city: "Jakarta", wa: "", note: "", custId: "CUST-20250101-002", createdDate: "2025-01-01", changeLog: [] },
    { id: 3, name: "Rina", city: "Bandung", wa: "", note: "", custId: "CUST-20250101-003", createdDate: "2025-01-01", changeLog: [] },
    { id: 4, name: "Sinta", city: "Surabaya", wa: "", note: "", custId: "CUST-20250101-004", createdDate: "2025-01-01", changeLog: [] },
  ],
  products: [
    { id: 1, code: "B-121", name: "Lip Tint Peripera", currency: "jpy", jpy: 500, idr: 0, hargaBeli: 0, kursBeli: 124, weight: 166, note: "", img: "" },
    { id: 2, code: "B-122", name: "Moisturizer Laneige", currency: "jpy", jpy: 3397, idr: 0, hargaBeli: 0, kursBeli: 125, weight: 0, note: "", img: "" },
    { id: 3, code: "B-201", name: "Blush Rom&nd", currency: "jpy", jpy: 500, idr: 0, hargaBeli: 0, kursBeli: 126, weight: 220, note: "", img: "" },
    { id: 4, code: "B-202", name: "Eyeliner Heroine Make", currency: "jpy", jpy: 499, idr: 0, hargaBeli: 0, kursBeli: 125, weight: 266, note: "", img: "" },
    { id: 5, code: "B-301", name: "Sunscreen Anessa", currency: "jpy", jpy: 400, idr: 0, hargaBeli: 0, kursBeli: 124, weight: 0, note: "", img: "" },
    { id: 6, code: "B-302", name: "Lip Cream Laneige", currency: "jpy", jpy: 798, idr: 0, hargaBeli: 0, kursBeli: 124, weight: 150, note: "", img: "" },
    { id: 7, code: "B-401", name: "Toner Hada Labo", currency: "jpy", jpy: 1200, idr: 0, hargaBeli: 0, kursBeli: 126, weight: 300, note: "", img: "" },
    { id: 8, code: "B-402", name: "Serum Some By Mi", currency: "jpy", jpy: 900, idr: 0, hargaBeli: 0, kursBeli: 125, weight: 200, note: "", img: "" },
  ],
  orders: [
    orderBase({ id: 1, code: "B-121", name: "Lip Tint Peripera", buyerId: 1, buyerName: "Kirana", buyerCity: "Kyoto", productId: 1, jpy: 500, kursBeli: 124, weight: 166, status: "ARRIVED JP WH", date: "2025-04-01" }),
    orderBase({ id: 2, code: "B-122", name: "Moisturizer Laneige", buyerId: 1, buyerName: "Kirana", buyerCity: "Kyoto", productId: 2, jpy: 3397, kursBeli: 125, weight: 0, status: "OTW JP WH", date: "2025-04-01" }),
    orderBase({ id: 3, code: "B-201", name: "Blush Rom&nd", buyerId: 2, buyerName: "Ayu", buyerCity: "Jakarta", productId: 3, jpy: 500, kursBeli: 126, weight: 220, status: "ARRIVED JP WH", date: "2025-04-02" }),
    orderBase({ id: 4, code: "B-202", name: "Eyeliner Heroine Make", buyerId: 2, buyerName: "Ayu", buyerCity: "Jakarta", productId: 4, jpy: 499, kursBeli: 125, weight: 266, status: "ARRIVED JP WH", date: "2025-04-02" }),
    orderBase({ id: 5, code: "B-301", name: "Sunscreen Anessa", buyerId: 3, buyerName: "Rina", buyerCity: "Bandung", productId: 5, jpy: 400, kursBeli: 124, weight: 0, status: "ORDERED", date: "2025-04-05" }),
    orderBase({ id: 6, code: "B-302", name: "Lip Cream Laneige", buyerId: 3, buyerName: "Rina", buyerCity: "Bandung", productId: 6, jpy: 798, kursBeli: 124, weight: 150, status: "WAITING SELLER", date: "2025-04-05" }),
    orderBase({
      id: 7, code: "B-401", name: "Toner Hada Labo", buyerId: 4, buyerName: "Sinta", buyerCity: "Surabaya", productId: 7,
      jpy: 1200, kursBeli: 126, weight: 300, status: "OTW ID", date: "2025-03-20", invNo: 1,
      payments: [{ id: 1, amount: 200000, type: "DP", date: "2025-03-22", note: "DP via GoPay" }],
    }),
    orderBase({
      id: 8, code: "B-402", name: "Serum Some By Mi", buyerId: 4, buyerName: "Sinta", buyerCity: "Surabaya", productId: 8,
      jpy: 900, kursBeli: 125, weight: 200, status: "DELIVERED", date: "2025-03-20", invNo: 1,
      payments: [{ id: 1, amount: 200000, type: "LUNAS", date: "2025-03-28", note: "Lunas" }],
    }),
  ],
  invoice: {
    id: 1, invNo: 1, buyerId: 4, buyerName: "Sinta", buyerCity: "Surabaya",
    kursJual: 130, ongkir: 0, ongkir2: 0, ongkir3: 0, manualPrice: null, diskon: 0,
    batch: "Batch 1 - Maret 2025",
    month: "2025-03", date: "2025-03-25", note: "Transfer ke BCA 123456789",
    orderIds: [7, 8],
  },
};
