// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import CustomersView from "@/features/buyers/CustomersView";
import ProductsView from "@/features/products/ProductsView";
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

async function freshStore(): Promise<OrdersStore> {
  const db = new JastipDatabase(`jastip-transfer-view-test-${++dbName}`);
  await db.open();
  return OrdersStore.create(db);
}

describe("Export/Import buttons", () => {
  it("Customer menu shows Export + Import, Import hidden from read-only", async () => {
    const store = await freshStore();
    render(
      <CustomersView
        data={emptyData}
        store={store}
        onRefresh={async () => {}}
        onEditBuyer={() => {}}
        onQuickAddOrder={() => {}}
        onOpenInvoice={() => {}}
        resetNonce={0}
      />,
    );
    const exportBtn = screen.getByTestId("export-customer");
    const importBtn = screen.getByTestId("import-customer");
    expect(exportBtn.textContent).toContain("Export");
    expect(importBtn.textContent).toContain("Import");
    expect(exportBtn.hasAttribute("data-mutation")).toBe(false);
    expect(importBtn.hasAttribute("data-mutation")).toBe(true);
    expect(exportBtn.querySelector("polyline")?.getAttribute("points")).toBe(
      "8 17 12 21 16 17",
    );
    expect(importBtn.querySelector("polyline")?.getAttribute("points")).toBe(
      "16 16 12 12 8 16",
    );
  });

  it("Produk menu shows Export + Import, Import hidden from read-only", async () => {
    const store = await freshStore();
    render(
      <ProductsView
        data={emptyData}
        store={store}
        onRefresh={async () => {}}
        onEditProduct={() => {}}
        onReorder={() => {}}
        resetNonce={0}
      />,
    );
    const exportBtn = screen.getByTestId("export-produk");
    const importBtn = screen.getByTestId("import-produk");
    expect(exportBtn.textContent).toContain("Export");
    expect(importBtn.textContent).toContain("Import");
    expect(exportBtn.hasAttribute("data-mutation")).toBe(false);
    expect(importBtn.hasAttribute("data-mutation")).toBe(true);
  });
});
