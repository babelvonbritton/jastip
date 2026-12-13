// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import OrdersScreen from "@/features/orders/OrdersScreen";
import { JastipDatabase } from "@/lib/db/index";
import { OrdersStore, type OrdersData } from "@/lib/orders/store";
import { DEFAULT_META } from "@/lib/orders/types";

afterEach(cleanup);

let dbName = 0;

const emptyData: OrdersData = {
  activity: [],
  orders: [],
  buyers: [],
  products: [],
  invoices: [],
  folders: [],
  meta: DEFAULT_META,
  trashCount: 0,
};

describe("OrdersScreen sort picker (v1.3.2)", () => {
  it("renders Urutkan with the four sort options and persists the pick", async () => {
    const db = new JastipDatabase(`jastip-sort-view-test-${++dbName}`);
    await db.open();
    const store = OrdersStore.create(db);
    render(
      <OrdersScreen
        data={emptyData}
        store={store}
        onRefresh={async () => {}}
        onEdit={() => {}}
        onReorder={() => {}}
        onPay={() => {}}
        onCreateInvoice={() => {}}
        onOpenCalculator={() => {}}
        onEditBuyer={() => {}}
        onEditProduct={() => {}}
        onQuickAddOrder={() => {}}
        onOpenInvoice={() => {}}
        onOpenTrash={() => {}}
        customersResetNonce={0}
        productsResetNonce={0}
        lunasInvoiceIds={new Set()}
      />,
    );
    expect(screen.getByText("Urutkan")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Terbaru diubah/ }));
    for (const label of [
      "Terbaru diubah",
      "Terlama diubah",
      "Status pesanan",
      "Tanggal pesanan",
    ]) {
      expect(screen.getByRole("option", { name: new RegExp(label) })).toBeTruthy();
    }
    fireEvent.click(screen.getByRole("option", { name: /Status pesanan/ }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect((await store.getSettings()).orderSort).toBe("status");
    await db.delete();
  });
});
