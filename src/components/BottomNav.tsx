"use client";

import { useEffect, useState } from "react";

// Bottom navigation matching the v18.16.9 app: a floating pill (12px
// margins, radius 24px) with 4 tabs (Beranda, Invoice, Omzet, Setting)
// and a center "+" FAB that opens the quick-add menu. The pill, the
// active-tab rise, the FAB slide and the menu slide+fade all use the
// .bottom-nav/.fab/.fab-menu classes in globals.css, mirrored from the
// old file. Kalkulator is a screen in the old app, not a nav tab.
const tabs = [
  {
    label: "Beranda",
    href: "#beranda",
    active: true,
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="20" height="20" aria-hidden="true">
        <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        <polyline points="9 22 9 12 15 12 15 22" />
      </svg>
    ),
  },
  {
    label: "Invoice",
    href: "#modul-invoice",
    active: false,
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="20" height="20" aria-hidden="true">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <line x1="16" y1="13" x2="8" y2="13" />
        <line x1="16" y1="17" x2="8" y2="17" />
      </svg>
    ),
  },
  {
    label: "Omzet",
    href: "#modul-omzet",
    active: false,
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="20" height="20" aria-hidden="true">
        <line x1="12" y1="20" x2="12" y2="10" />
        <line x1="18" y1="20" x2="18" y2="4" />
        <line x1="6" y1="20" x2="6" y2="16" />
      </svg>
    ),
  },
  {
    label: "Setting",
    href: "#modul-pengaturan",
    active: false,
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="20" height="20" aria-hidden="true">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
      </svg>
    ),
  },
];

// Same four quick-add actions as the old app's FAB menu. "Tambah
// Pesanan" and "Buat Invoice Baru" open their real modals (via
// onAddOrder / onAddInvoice); the other two still jump to their
// "Segera hadir" entries until their slices land.
const fabOptions = [
  {
    label: "Tambah Pesanan",
    href: "#modul-pesanan",
    action: "add-order" as const,
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="18" height="18" aria-hidden="true">
        <line x1="16.5" y1="9.4" x2="7.5" y2="4.21" />
        <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
        <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
        <line x1="12" y1="22.08" x2="12" y2="12" />
      </svg>
    ),
  },
  {
    label: "Tambah Produk",
    href: "#modul-produk",
    action: null,
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="18" height="18" aria-hidden="true">
        <circle cx="9" cy="21" r="1" />
        <circle cx="20" cy="21" r="1" />
        <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
      </svg>
    ),
  },
  {
    label: "Buat Invoice Baru",
    href: "#modul-invoice",
    action: "add-invoice" as const,
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="18" height="18" aria-hidden="true">
        <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
        <rect x="8" y="2" width="8" height="4" rx="1" ry="1" />
      </svg>
    ),
  },
  {
    label: "Tambah Pembeli",
    href: "#modul-pembeli",
    action: null,
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="18" height="18" aria-hidden="true">
        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
        <circle cx="12" cy="7" r="4" />
      </svg>
    ),
  },
];

export default function BottomNav({
  onAddOrder,
  onAddInvoice,
}: {
  onAddOrder?: () => void;
  onAddInvoice?: () => void;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open ]);

  function handleOption(option: (typeof fabOptions)[number]) {
    setOpen(false);
    if (option.action === "add-order" && onAddOrder) onAddOrder();
    if (option.action === "add-invoice" && onAddInvoice) onAddInvoice();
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
        {fabOptions.map((option) =>
          (option.action === "add-order" && onAddOrder) ||
          (option.action === "add-invoice" && onAddInvoice) ? (
            <button
              key={option.label}
              type="button"
              role="menuitem"
              onClick={() => handleOption(option)}
              className="fab-opt"
            >
              <span aria-hidden="true">{option.icon}</span>
              {option.label}
            </button>
          ) : (
            <a
              key={option.label}
              href={option.href}
              role="menuitem"
              onClick={() => setOpen(false)}
              className="fab-opt"
            >
              <span aria-hidden="true">{option.icon}</span>
              {option.label}
            </a>
          ),
        )}
      </div>
      <button
        type="button"
        aria-label="Tambah baru"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={`fab${open ? " fab-open" : ""}`}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="22" height="22" aria-hidden="true">
          <line x1="12" y1="5" x2="12" y2="19" />
          <line x1="5" y1="12" x2="19" y2="12" />
        </svg>
      </button>
      <nav aria-label="Navigasi utama" className={`bottom-nav${open ? " menu-open" : ""}`}>
        {tabs.slice(0, 2).map((item) => (
          <a
            key={item.label}
            href={item.href}
            aria-current={item.active ? "page" : undefined}
            className={`nav-item${item.active ? " active" : ""}`}
          >
            <span aria-hidden="true" className="ni">
              {item.icon}
            </span>
            {item.label}
          </a>
        ))}
        <span className="nav-fab-slot" aria-hidden="true" />
        {tabs.slice(2).map((item) => (
          <a
            key={item.label}
            href={item.href}
            aria-current={item.active ? "page" : undefined}
            className={`nav-item${item.active ? " active" : ""}`}
          >
            <span aria-hidden="true" className="ni">
              {item.icon}
            </span>
            {item.label}
          </a>
        ))}
      </nav>
    </>
  );
}
