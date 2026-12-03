// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import OrderCard from "@/features/orders/OrderCard";
import type { OrdersStore } from "@/lib/orders/store";
import type { Order } from "@/lib/orders/types";

afterEach(cleanup);

// 1x1 red PNG data URL.
const PHOTO =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

function makeOrder(over: Partial<Order> = {}): Order {
  return {
    id: 7,
    code: "B-401",
    name: "Toner COSRX",
    buyerId: 4,
    buyerName: "Sarah",
    buyerCity: "Surabaya",
    productId: 7,
    qty: 1,
    jpy: 1200,
    idr: 0,
    currency: "jpy",
    kursJualCustom: 0,
    kursBeli: 126,
    hargaBeli: 0,
    diskonModal: 0,
    extraFeeJpy: 0,
    extraFeeIdr: 0,
    extraFeeCurrency: "jpy",
    weight: 300,
    status: "OTW ID",
    date: "2025-03-20",
    note: "",
    invNo: 1,
    batch: "Batch 1 - Maret 2025",
    payments: [],
    statusLog: [],
    img: "",
    ...over,
  };
}

function renderCard(order: Order, store: OrdersStore) {
  const ui = (o: Order) => (
    <OrderCard
      order={o}
      kursJual={130}
      kursBeli={125}
      invoiceLunas={false}
      statusFilter="all"
      products={[]}
      checked={false}
      onToggleCheck={() => {}}
      onEdit={() => {}}
      onReorder={() => {}}
      onPay={() => {}}
      onCreateInvoice={() => {}}
      onTrashed={() => {}}
      store={store}
    />
  );
  const result = render(ui(order));
  return { ...result, rerenderOrder: (o: Order) => result.rerender(ui(o)) };
}

describe("OrderCard photo refresh after a save", () => {
  it("re-fetches the photo when the parent hands it a fresh order object (edit save)", async () => {
    const getOrderImage = vi.fn(async () => "");
    const store = { getOrderImage } as unknown as OrdersStore;
    const first = makeOrder();
    const { rerenderOrder } = renderCard(first, store);
    await waitFor(() => expect(getOrderImage).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("button", { name: "Tambah foto" })).toBeTruthy();

    // The edit save wrote the photo to the images store; the parent
    // reload returns a new order object (same id, img still '').
    getOrderImage.mockResolvedValueOnce(PHOTO);
    rerenderOrder(makeOrder());
    const viewBtn = await screen.findByRole("button", { name: "Lihat foto B-401" });
    expect(viewBtn.querySelector("img")?.getAttribute("src")).toBe(PHOTO);
    expect(getOrderImage).toHaveBeenCalledTimes(2);
  });

  it("shows the placeholder again when the re-fetch finds no photo (deleted photo stays deleted)", async () => {
    const getOrderImage = vi.fn(async () => PHOTO);
    const store = { getOrderImage } as unknown as OrdersStore;
    const { rerenderOrder } = renderCard(makeOrder(), store);
    await screen.findByRole("button", { name: "Lihat foto B-401" });

    getOrderImage.mockResolvedValueOnce("");
    rerenderOrder(makeOrder());
    await waitFor(() => expect(getOrderImage).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("button", { name: "Tambah foto" })).toBeTruthy();
  });
});
