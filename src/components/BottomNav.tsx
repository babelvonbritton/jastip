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
// Tabs are buttons switching the shell's active screen — the old app
// shows one screen at a time, never a long scrolling page.
// All icons come from the shared old-app set (src/components/icons.tsx).
const tabs: { id: TabId; label: string; icon: IconName }[] = [
  { id: "beranda", label: "Beranda", icon: "home" },
  { id: "invoice", label: "Invoice", icon: "invoice" },
  { id: "omzet", label: "Omzet", icon: "chart" },
  { id: "setting", label: "Setting", icon: "cog" },
];

// Same four quick-add actions as the old app's FAB menu. "Tambah
// Pesanan", "Buat Invoice Baru" and "Tambah Pembeli" open their real
// modals (via onAddOrder / onAddInvoice / onAddBuyer); "Tambah
// Produk" jumps to its "Segera hadir" entry on the Beranda screen
// (via onJumpToModule) until its slice lands.
const fabOptions: (
  | { label: string; action: "add-order" | "add-invoice" | "add-buyer"; icon: IconName }
  | { label: string; moduleId: string; icon: IconName }
)[] = [
  { label: "Tambah Pesanan", action: "add-order", icon: "package" },
  { label: "Tambah Produk", moduleId: "modul-produk", icon: "cart" },
  { label: "Buat Invoice Baru", action: "add-invoice", icon: "clipboard" },
  { label: "Tambah Pembeli", action: "add-buyer", icon: "user" },
];

export default function BottomNav({
  activeTab,
  onSelectTab,
  onJumpToModule,
  onAddOrder,
  onAddInvoice,
  onAddBuyer,
}: {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  onJumpToModule: (id: string) => void;
  onAddOrder?: () => void;
  onAddInvoice?: () => void;
  onAddBuyer?: () => void;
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
    if ("action" in option) {
      if (option.action === "add-order" && onAddOrder) onAddOrder();
      if (option.action === "add-invoice" && onAddInvoice) onAddInvoice();
      if (option.action === "add-buyer" && onAddBuyer) onAddBuyer();
    } else {
      onJumpToModule(option.moduleId);
    }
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
