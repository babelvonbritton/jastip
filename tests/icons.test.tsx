// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AppIcon, type IconName } from "@/components/icons";
import InvoiceCard from "@/features/invoices/InvoiceCard";
import InvoicesScreen from "@/features/invoices/InvoicesScreen";
import { invoiceTotals } from "@/lib/invoices/totals";
import OmzetScreen from "@/features/omzet/OmzetScreen";
import OrdersScreen from "@/features/orders/OrdersScreen";
import { DEFAULT_META } from "@/lib/orders/types";
import type { OrdersData, OrdersStore } from "@/lib/orders/store";

afterEach(cleanup);

// Both screens observe a sentinel for infinite scroll; jsdom has no
// IntersectionObserver, so stub it — the tabs render regardless.
class IoStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
(globalThis as unknown as { IntersectionObserver: typeof IoStub }).IntersectionObserver = IoStub;

const data: OrdersData = {
  orders: [],
  buyers: [],
  products: [],
  invoices: [],
  folders: [],
  meta: DEFAULT_META,
  trashCount: 0,
};
const store = {} as OrdersStore;
const noop = () => {};
const noopAsync = async () => {};

describe("AppIcon", () => {
  it("renders an svg for every icon name the tabs use", () => {
    const names: IconName[] = [
      "package",
      "user",
      "cart",
      "trending",
      "layers",
      "currency",
      "calendar",
      "printer",
      "image",
      "camera",
      "phone",
      "back",
      "save",
      "invoice",
      "tag",
      "download",
      "trash",
      "close",
      "mail",
      "truck",
      "refresh",
      "payment",
      "edit",
      "chart",
      "cog",
    ];
    for (const name of names) {
      const { container, unmount } = render(<AppIcon name={name} size={14} />);
      expect(container.querySelector("svg")).not.toBeNull();
      unmount();
    }
  });
});

describe("Beranda main view tabs", () => {
  it("each renders its old-app icon; status and pay tabs stay text-only", () => {
    render(
      <OrdersScreen
        data={data}
        store={store}
        onRefresh={noopAsync}
        onEdit={noop}
        onReorder={noop}
        onPay={noop}
        onCreateInvoice={noop}
        onOpenCalculator={noop}
        onEditBuyer={noop}
        onEditProduct={noop}
        onQuickAddOrder={noop}
        onOpenInvoice={noop}
        customersResetNonce={0}
        productsResetNonce={0}
        lunasInvoiceIds={new Set()}
        onOpenTrash={noop}
      />,
    );
    const mainTabs = within(screen.getByLabelText("Tampilan utama")).getAllByRole("tab");
    expect(mainTabs.map((t) => t.textContent)).toEqual(["Pesanan", "Customer", "Produk"]);
    for (const tab of mainTabs) expect(tab.querySelector("svg")).not.toBeNull();

    // The old app has no icons on the status subtabs or the pay filter.
    for (const tab of within(screen.getByLabelText("Filter status")).getAllByRole("tab")) {
      expect(tab.querySelector("svg")).toBeNull();
    }
    for (const tab of within(screen.getByLabelText("Filter pembayaran")).getAllByRole("tab")) {
      expect(tab.querySelector("svg")).toBeNull();
    }
  });
});

describe("Invoice card buttons", () => {
  it("Ubah Status and Bayar Ongkir render their old-app icons", () => {
    // Seed #INV1 has no ongkir, so this card uses an invoice with
    // ongkir set — otherwise the Bayar Ongkir button never renders.
    const inv = {
      id: 1,
      invNo: 1,
      buyerId: 4,
      buyerName: "Sinta",
      buyerCity: "Surabaya",
      kursJual: 130,
      ongkir: 15000,
      ongkir2: 0,
      ongkir3: 0,
      manualPrice: null,
      diskon: 0,
      batch: "Batch 1 - Maret 2025",
      month: "2025-03",
      date: "2025-03-25",
      note: "",
      orderIds: [7],
    };
    const orders = [
      {
        img: "",
        code: "B-401",
        name: "Toner Hada Labo",
        buyerId: 4,
        buyerName: "Sinta",
        buyerCity: "Surabaya",
        reseller: "",
        productId: null,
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
        id: 7,
      },
    ];
    const totals = invoiceTotals(
      inv as Parameters<typeof invoiceTotals>[0],
      orders as Parameters<typeof invoiceTotals>[1],
      130,
    );
    expect(totals.hasOngkir).toBe(true);
    render(
      <InvoiceCard
        inv={inv as Parameters<typeof InvoiceCard>[0]["inv"]}
        totals={totals}
        orders={orders as Parameters<typeof InvoiceCard>[0]["orders"]}
        checked={false}
        onToggleCheck={noop}
        onView={noop}
        onEdit={noop}
        onDelete={noop}
        onStatus={noop}
        onOngkir={noop}
        onFolderMenu={noop}
      />,
    );
    for (const name of ["Ubah Status", "Bayar Ongkir"]) {
      const btn = screen.getByRole("button", { name });
      expect(btn.querySelector("svg")).not.toBeNull();
    }
  });
});

describe("Invoice list Salin button", () => {
  it("renders the old mail icon once the Belum Lunas summary appears", () => {
    // The seed #INV1 is overpaid, so its summary never shows — this
    // unpaid invoice (same order, no payments) makes it appear.
    const unpaidData: OrdersData = {
      ...data,
      orders: [
        {
          img: "",
          code: "B-401",
          name: "Toner Hada Labo",
          buyerId: 4,
          buyerName: "Sinta",
          buyerCity: "Surabaya",
          reseller: "",
          productId: null,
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
          id: 7,
        },
      ],
      invoices: [
        {
          id: 1,
          invNo: 1,
          buyerId: 4,
          buyerName: "Sinta",
          buyerCity: "Surabaya",
          kursJual: 130,
          ongkir: 0,
          ongkir2: 0,
          ongkir3: 0,
          manualPrice: null,
          diskon: 0,
          batch: "Batch 1 - Maret 2025",
          month: "2025-03",
          date: "2025-03-25",
          note: "",
          orderIds: [7],
        },
      ],
    };
    render(
      <InvoicesScreen
        data={unpaidData}
        store={store}
        onRefresh={async () => unpaidData}
        onEdit={noop}
        previewRequest={null}
        onPreviewRequestConsumed={noop}
        onOpenTrash={noop}
      />,
    );
    fireEvent.click(screen.getByRole("tab", { name: "Belum Lunas" }));
    const salin = screen.getByRole("button", { name: "Salin" });
    expect(salin.querySelector("svg")).not.toBeNull();
  });
});

describe("Omzet view tabs", () => {
  it("each renders its old-app icon; the ops toggle too, profit subtabs stay text-only", () => {
    // ProfitView renders its subtabs only when at least one invoice
    // exists, so the Omzet data carries one seed-like invoice + order.
    const omzetData: OrdersData = {
      ...data,
      orders: [
        {
          img: "",
          code: "B-401",
          name: "Toner Hada Labo",
          buyerId: 4,
          buyerName: "Sinta",
          buyerCity: "Surabaya",
          reseller: "",
          productId: null,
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
          id: 7,
        },
      ],
      invoices: [
        {
          id: 1,
          invNo: 1,
          buyerId: 4,
          buyerName: "Sinta",
          buyerCity: "Surabaya",
          kursJual: 130,
          ongkir: 0,
          ongkir2: 0,
          ongkir3: 0,
          manualPrice: null,
          diskon: 0,
          batch: "Batch 1 - Maret 2025",
          month: "2025-03",
          date: "2025-03-25",
          note: "",
          orderIds: [7],
        },
      ],
    };
    render(<OmzetScreen data={omzetData} store={store} onRefresh={async () => omzetData} onOpenTrash={noop} />);
    const viewTabs = screen.getAllByRole("tab", { name: /Profit|Operasional|Mutasi/ });
    expect(viewTabs.map((t) => t.textContent)).toEqual(["Profit", "Operasional", "Mutasi"]);
    for (const tab of viewTabs) expect(tab.querySelector("svg")).not.toBeNull();

    for (const tab of screen.getAllByRole("tab", { name: /Invoice Ini|Per Batch|Per Bulan|Semua/ })) {
      expect(tab.querySelector("svg")).toBeNull();
    }

    fireEvent.click(screen.getByRole("tab", { name: "Operasional" }));
    const modeTabs = within(screen.getByLabelText("Mode operasional")).getAllByRole("tab");
    expect(modeTabs.map((t) => t.textContent)).toEqual(["Per Bulan", "Per Batch"]);
    for (const tab of modeTabs) expect(tab.querySelector("svg")).not.toBeNull();
  });
});
