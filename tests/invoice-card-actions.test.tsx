// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import InvoiceCard from "@/features/invoices/InvoiceCard";
import { invoiceTotals } from "@/lib/invoices/totals";
import type { InvoiceRef, Order } from "@/lib/orders/types";

const inv = {
  id: 1, invNo: 301, buyerId: 1, buyerName: "Pembeli A", buyerCity: "Kota Uji",
  kursJual: 130, ongkir: 160500, ongkir2: 0, ongkir3: 0, manualPrice: null,
  diskon: 0, batch: "Batch Uji", month: "2027-01", date: "2026-12-28", note: "",
  orderIds: [7], folderId: 3,
} as unknown as InvoiceRef;
const orders = [{
  id: 7, code: "PRD-001", name: "Produk A", buyerId: 1, buyerName: "Pembeli A",
  qty: 1, jpy: 1000, idr: 0, currency: "jpy", kursBeli: 100, weight: 100,
  status: "OTW HC", date: "2026-12-20", invNo: 301, batch: "Batch Uji",
  payments: [{ id: 1, amount: 400000, type: "DP", date: "2026-12-21" }], statusLog: [],
}] as unknown as Order[];

// Hierarki aksi kartu invoice sesuai mockup yang disetujui.
describe("Invoice card action hierarchy", () => {
  it("shows sisa hero, labeled primary, secondary pair, and overflow menu", () => {
    const onDelete = vi.fn();
    render(
      <InvoiceCard
        inv={inv}
        totals={invoiceTotals(inv, orders, 130)}
        orders={orders}
        checked={false}
        folderName="Titipan Januari"
        foldersExist
        onToggleCheck={() => {}}
        onView={() => {}}
        onEdit={() => {}}
        onDelete={onDelete}
        onStatus={() => {}}
        onOngkir={() => {}}
        onFolderMenu={() => {}}
      />,
    );
    expect(screen.getByText("Sisa")).toBeTruthy();
    expect(screen.getByText("Titipan Januari")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Lihat invoice/ }).textContent).toContain("Lihat Invoice");
    expect(screen.getByRole("button", { name: "Ubah Status" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Bayar Ongkir" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Hapus invoice/ })).toBeNull();
    const trigger = screen.getByRole("button", { name: /Aksi lain invoice/ });
    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("menu").className).toContain("animate-menu-pop-in");
    expect(screen.getByRole("button", { name: /Edit invoice/ }).textContent).toContain("Edit Invoice");
    expect(screen.getByRole("button", { name: /Opsi folder invoice/ }).textContent).toContain("Pindah ke Folder");
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: /Hapus invoice/ }));
    expect(screen.getByRole("menu").className).toContain("animate-menu-pop-out");
    act(() => { vi.advanceTimersByTime(160); });
    expect(onDelete).toHaveBeenCalledOnce();
    expect(screen.queryByRole("menu")).toBeNull();
    vi.useRealTimers();
  });
});
