// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import DashboardScreen from "@/features/dashboard/DashboardScreen";
import BerandaTour, { TOUR_STEPS } from "@/features/dashboard/BerandaTour";
import SettingsView from "@/features/settings/SettingsView";
import { JastipDatabase } from "@/lib/db/index";
import { OrdersStore, type OrdersData } from "@/lib/orders/store";
import { DEFAULT_META } from "@/lib/orders/types";
import AppUpdateProvider from "@/components/AppUpdateProvider";

afterEach(cleanup);

let dbName = 0;
async function freshStore() {
  const db = new JastipDatabase(`jastip-dash-view-test-${++dbName}`);
  await db.open();
  return OrdersStore.create(db);
}

const emptyData: OrdersData = {
  activity: [],
  orders: [],
  buyers: [],
  products: [],
  invoices: [],
  folders: [],
  meta: {
    ...DEFAULT_META,
    settings: { ...DEFAULT_META.settings, name: "ByShu" },
  },
  trashCount: 0,
};

describe("DashboardScreen", () => {
  it("renders all sections, gear, and empty activity state", async () => {
    const store = await freshStore();
    render(
      <AppUpdateProvider>
        <DashboardScreen
          data={emptyData}
          store={store}
          active
          onRefresh={async () => {}}
          onOpenTrash={() => {}}
          onOpenSetting={() => {}}
          onOpenToko={() => {}}
          onOpenInvoiceUnpaid={() => {}}
          onOpenOmzet={() => {}}
          onOpenOrder={() => {}}
          onOpenActivity={() => {}}
          onOpenActivityEntry={() => {}}
        />
      </AppUpdateProvider>,
    );
    for (const label of [
      "Perlu perhatian",
      "Batch belum tuntas",
      "Tanpa invoice",
      "Invoice belum lunas",
      "Alur pesanan aktif",
      "Aktivitas terakhir",
      "Belum ada aktivitas minggu ini.",
      "Batch aktif",
      "Bulan ini",
      "Pesanan terbaru",
    ]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(screen.getByRole("button", { name: "Pengaturan" })).toBeTruthy();
    expect(screen.getByText("Lihat semua")).toBeTruthy();
  });

  it("attention and pipeline cards shortcut to filtered Toko", async () => {
    const store = await freshStore();
    const onOpenToko = vi.fn();
    const onOpenInvoiceUnpaid = vi.fn();
    render(
      <AppUpdateProvider>
        <DashboardScreen
          data={emptyData}
          store={store}
          active={false}
          onRefresh={async () => {}}
          onOpenTrash={() => {}}
          onOpenSetting={() => {}}
          onOpenToko={onOpenToko}
          onOpenInvoiceUnpaid={onOpenInvoiceUnpaid}
          onOpenOmzet={() => {}}
          onOpenOrder={() => {}}
          onOpenActivity={() => {}}
          onOpenActivityEntry={() => {}}
        />
      </AppUpdateProvider>,
    );
    fireEvent.click(screen.getByText("Tanpa invoice"));
    expect(onOpenToko).toHaveBeenCalledWith({ status: "noinv" });
    fireEvent.click(screen.getByText("OTW ID"));
    expect(onOpenToko).toHaveBeenCalledWith({ status: "OTW ID" });
    fireEvent.click(screen.getByText("Invoice belum lunas"));
    expect(onOpenInvoiceUnpaid).toHaveBeenCalled();
  });
});

describe("BerandaTour", () => {
  it("walks six steps with Lewati always visible, ends with Mulai pakai", () => {
    const onDone = vi.fn();
    render(<BerandaTour onDone={onDone} />);
    expect(TOUR_STEPS).toHaveLength(6);
    expect(screen.getByText("Beranda baru, khusus buat kamu")).toBeTruthy();
    for (let i = 0; i < 5; i++) {
      expect(screen.getByText("Lewati")).toBeTruthy();
      fireEvent.click(screen.getByText("Lanjut"));
    }
    expect(screen.getByText(/Pengaturan ada di pojok atas/)).toBeTruthy();
    fireEvent.click(screen.getByText("Mulai pakai"));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("Lewati ends the tour immediately", () => {
    const onDone = vi.fn();
    render(<BerandaTour onDone={onDone} />);
    fireEvent.click(screen.getByText("Lewati"));
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});

describe("SettingsView halaman awal", () => {
  it("persists the landing choice and offers tour replay", async () => {
    const store = await freshStore();
    const onReplayTour = vi.fn();
    render(
      <AppUpdateProvider>
        <SettingsView
          data={emptyData}
          store={store}
          onRefresh={async () => {}}
          onOpenArchive={() => {}}
          onReplayTour={onReplayTour}
        />
      </AppUpdateProvider>,
    );
    expect(screen.getByText("Halaman Awal")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Beranda" }));
    await vi.waitFor(async () => {
      const settings = await store.getSettings();
      expect(settings.halamanAwal).toBe("beranda");
    });
    fireEvent.click(screen.getByText("Lihat panduan Beranda"));
    expect(onReplayTour).toHaveBeenCalled();
  });
});
