"use client";

import { useEffect, useState } from "react";
import { AppIcon, type IconName } from "./icons";

export type TabId = "beranda" | "invoice" | "omzet" | "setting";

// Bottom navigation matching the v18.16.9 app: a floating pill (12px
// margins, radius 24px) with 4 tabs (Beranda, Invoice, Omzet, Setting)
// and a center "+" FAB that opens the quick-add menu. The pill, the
// active-tab rise, the FAB slide and the menu slide+fade all use the
// .bottom-nav/.fab/.fab-menu classes in globals.css, mirrored from the
// old file. Kalkulator is a screen in the old app, not a nav tab.
// On desktop (≥1024px, v1.0.9) the same component restyles into a
// fixed left rail (globals.css): logo, FAB on top, then the 4 tabs;
// the menu opens to the right of the FAB and the rail never shrinks.
// Tabs are buttons switching the shell's active screen — the old app
// shows one screen at a time, never a long scrolling page.
// When the FAB menu opens (Part C, v0.7.0), the pill shrinks toward
// the FAB and hides — same 0.25s ease as the menu appearing, so both
// run simultaneously; the FAB stays visible as the close control.
// The FAB also rises (-30px, .fab-open) and its "+" icon alone
// rotates 45° into a symmetric "×" (v0.8.0, .fab svg rule) — the
// rise and the rotation compose because they live on different
// elements; neither overwrites the other.
// Outside taps close via the full-screen .fab-backdrop button,
// Escape via the keydown listener below, picking an action via
// handleOption. All icons come from the shared old-app set
// (src/components/icons.tsx).
const tabs: { id: TabId; label: string; icon: IconName }[] = [
  { id: "beranda", label: "Beranda", icon: "home" },
  { id: "invoice", label: "Invoice", icon: "invoice" },
  { id: "omzet", label: "Omzet", icon: "chart" },
  { id: "setting", label: "Setting", icon: "cog" },
];

// Same four quick-add actions as the old app's FAB menu. All four
// open their real modals now (via onAddOrder / onAddInvoice /
// onAddBuyer / onAddProduct); "Tambah Produk" landed in v0.7.0.
const fabOptions: { label: string; action: "add-order" | "add-product" | "add-invoice" | "add-buyer"; icon: IconName }[] = [
  { label: "Tambah Pesanan", action: "add-order", icon: "package" },
  { label: "Tambah Produk", action: "add-product", icon: "cart" },
  { label: "Buat Invoice Baru", action: "add-invoice", icon: "clipboard" },
  { label: "Tambah Pembeli", action: "add-buyer", icon: "user" },
];

export default function BottomNav({
  activeTab,
  onSelectTab,
  onAddOrder,
  onAddInvoice,
  onAddBuyer,
  onAddProduct,
  logoData,
}: {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  onAddOrder?: () => void;
  onAddInvoice?: () => void;
  onAddBuyer?: () => void;
  onAddProduct?: () => void;
  // Shop logo data URL from Settings (meta.logoData, "" when none);
  // the rail shows it on desktop, else the basket placeholder.
  logoData?: string;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  function handleOption(option: (typeof fabOptions)[number]) {
    setOpen(false);
    if (option.action === "add-order" && onAddOrder) onAddOrder();
    if (option.action === "add-product" && onAddProduct) onAddProduct();
    if (option.action === "add-invoice" && onAddInvoice) onAddInvoice();
    if (option.action === "add-buyer" && onAddBuyer) onAddBuyer();
  }

  function tabButton(item: (typeof tabs)[number]) {
    const isActive = item.id === activeTab;
    return (
      <button
        key={item.label}
        type="button"
        aria-current={isActive ? "page" : undefined}
        onClick={() => onSelectTab(item.id)}
        className={`nav-item${isActive ? " active" : ""}`}
      >
        <span aria-hidden="true" className="ni">
          <AppIcon name={item.icon} size={20} />
        </span>
        {item.label}
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        aria-label="Tutup menu tambah"
        onClick={() => setOpen(false)}
        className={`fab-backdrop${open ? " open" : ""}`}
        tabIndex={-1}
      />
      {/* Rail logo (desktop only — hidden below 1024px by CSS):
          the shop logo when set, else the same shopping-basket
          placeholder as the invoice paper. Display only. */}
      <span className="rail-logo" data-testid="rail-logo" aria-hidden="true">
        {logoData ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logoData} alt="" className="h-full w-full object-cover" />
        ) : (
          // Color comes from .rail-logo in CSS (maroon in light mode,
          // the light terracotta token in dark mode).
          <AppIcon name="shop" size={26} />
        )}
      </span>
      <div className={`fab-menu${open ? " open" : ""}`} role="menu" aria-label="Tambah baru">
        {fabOptions.map((option) => (
          <button
            key={option.label}
            type="button"
            role="menuitem"
            onClick={() => handleOption(option)}
            className="fab-opt"
          >
            <span aria-hidden="true">
              <AppIcon name={option.icon} size={18} />
            </span>
            {option.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        aria-label="Tambah baru"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={`fab${open ? " fab-open" : ""}`}
      >
        <AppIcon name="plus" size={22} />
      </button>
      <nav aria-label="Navigasi utama" className={`bottom-nav${open ? " menu-open" : ""}`}>
        {tabs.slice(0, 2).map(tabButton)}
        <span className="nav-fab-slot" aria-hidden="true" />
        {tabs.slice(2).map(tabButton)}
      </nav>
    </>
  );
}
