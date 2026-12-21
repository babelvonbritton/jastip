"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AppIcon, type IconName } from "./icons";
import { useSyncState } from "@/lib/sync/useSyncState";

export type TabId = "beranda" | "toko" | "invoice" | "omzet" | "setting";

// Bottom navigation: a compact floating glass pill (max 342px,
// centered, radius 24px) with 4 tabs (Beranda, Toko, Invoice,
// Omzet — Setting moved to the dashboard header gear in v1.3.0,
// kept only on the desktop rail) in compact slots around a wider
// center slot for the "+"
// FAB that opens the quick-add menu. Since v1.2.0 the active tab
// is marked unibody-style: the chip springs up in place with an
// amber pulse ring while the glass pill itself swells a smooth
// dome around it — one continuous outline. Switching tabs melts
// the old dome down while the new one swells up; the top edge is
// drawn as the upper envelope of both domes so overlapping domes
// fuse instead of kinking. The dome geometry is recomputed per
// animation frame into the --bs custom property; globals.css
// applies it as border-shape + clip-path (clip-path because Chrome
// does not clip backdrop-filter or box-shadow to border-shape —
// without it the glass blur spills out as a rectangle). Browsers
// without border-shape keep the plain glass pill with the risen
// chip and pulse. The FAB slide and menu slide+fade use the
// .fab/.fab-menu classes in globals.css. Kalkulator is a screen in
// the old app, not a nav tab.
// On desktop (≥1024px, v1.0.9) the same component restyles into a
// fixed left rail (globals.css): logo, FAB on top, then the 4 tabs;
// the menu opens to the right of the FAB and the rail never shrinks.
// The dome shadow layer is mobile-only (hidden on the rail).
// Tabs are buttons switching the shell's active screen — the old app
// shows one screen at a time, never a long scrolling page.
// When the FAB menu opens (Part C, v0.7.0), the pill shrinks toward
// the FAB and hides — same 0.25s ease as the menu appearing, so both
// run simultaneously; the shadow layer shrinks with it and the FAB
// stays visible as the close control.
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
  { id: "toko", label: "Toko", icon: "store" },
  { id: "invoice", label: "Invoice", icon: "invoice" },
  { id: "omzet", label: "Omzet", icon: "chart" },
];
// Desktop rail only: on mobile Setting opens from the Beranda
// header gear, so this item is hidden below 1024px (globals.css).
const settingTab: { id: TabId; label: string; icon: IconName } = {
  id: "setting",
  label: "Setting",
  icon: "cog",
};

// Same four quick-add actions as the old app's FAB menu. All four
// open their real modals now (via onAddOrder / onAddInvoice /
// onAddBuyer / onAddProduct); "Tambah Produk" landed in v0.7.0.
const fabOptions: { label: string; action: "add-order" | "add-product" | "add-invoice" | "add-buyer"; icon: IconName }[] = [
  { label: "Tambah Pesanan", action: "add-order", icon: "package" },
  { label: "Tambah Produk", action: "add-product", icon: "cart" },
  { label: "Buat Invoice Baru", action: "add-invoice", icon: "clipboard" },
  { label: "Tambah Pembeli", action: "add-buyer", icon: "user" },
];

// Unibody dome geometry: the nav box is 76px tall, the pill body
// occupies the lower 60px (top edge at y=16) and the dome swells
// 16px into the headroom. Corner radius is constant in every state
// so the pill corners never change shape; the compact slots plus
// end padding keep the dome finished before the corner curve.
const DOME_TOP = 16;
const DOME_H = 16;
const DOME_HALF = 40;
const DOME_CORNER = 24;

function mq(query: string): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(query).matches
  );
}

type Bump = { cx: number; h: number };

// Dome height above the pill top edge at x: a raised-cosine profile
// softened at the crest, taking whichever bump is higher so two
// overlapping domes merge into one smooth envelope during the melt.
function profileAt(bumps: Bump[], x: number): number {
  let h = 0;
  for (const b of bumps) {
    const dx = Math.abs(x - b.cx);
    if (dx < DOME_HALF) {
      const v =
        b.h *
        Math.pow(0.5 * (1 + Math.cos((Math.PI * (x - b.cx)) / DOME_HALF)), 0.75);
      if (v > h) h = v;
    }
  }
  return h;
}

function domeShape(W: number, H: number, bumps: Bump[]): string {
  const f = (n: number) => Math.round(n * 10) / 10;
  const cr = DOME_CORNER;
  const yL = DOME_TOP - profileAt(bumps, cr);
  const yR = DOME_TOP - profileAt(bumps, W - cr);
  const parts: string[] = [
    `from 0 ${f(DOME_TOP + cr)}px`,
    `arc to ${f(cr)}px ${f(yL)}px of ${cr}px cw`,
  ];
  const pts: [number, number][] = [];
  for (let x = cr; x <= W - cr; x += 5) {
    pts.push([x, DOME_TOP - profileAt(bumps, x)]);
  }
  pts.push([W - cr, yR]);
  for (let i = 1; i < pts.length; i++) {
    const mx = (pts[i - 1][0] + pts[i][0]) / 2;
    const my = (pts[i - 1][1] + pts[i][1]) / 2;
    if (i === 1) parts.push(`line to ${f(mx)}px ${f(my)}px`);
    else
      parts.push(
        `curve to ${f(mx)}px ${f(my)}px with ${f(pts[i - 1][0])}px ${f(pts[i - 1][1])}px`,
      );
  }
  parts.push(
    `line to ${f(W - cr)}px ${f(yR)}px`,
    `arc to ${f(W)}px ${f(DOME_TOP + cr)}px of ${cr}px cw`,
    `vline to ${f(H - cr)}px`,
    `arc to ${f(W - cr)}px ${f(H)}px of ${cr}px cw`,
    `hline to ${cr}px`,
    `arc to 0 ${f(H - cr)}px of ${cr}px cw`,
    "close",
  );
  return "shape(" + parts.join(",") + ")";
}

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
  const syncState = useSyncState();
  const readOnly = syncState.account?.role === "read_only" && syncState.phase !== "off";
  const dockRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const domeRef = useRef({ cx: null as number | null, raf: 0 });

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const renderDome = useCallback((bumps: Bump[]) => {
    const dock = dockRef.current;
    const nav = navRef.current;
    if (!dock || !nav) return;
    dock.style.setProperty(
      "--bs",
      domeShape(nav.offsetWidth, nav.offsetHeight, bumps),
    );
  }, []);

  const measureDome = useCallback(
    (animate: boolean) => {
      const nav = navRef.current;
      if (!nav || mq("(min-width: 1024px)")) return;
      const st = domeRef.current;
      const btn = nav.querySelector<HTMLElement>(".nav-item.active");
      if (!btn) return;
      // Setting is rail-only; on mobile its button is hidden and
      // has no slot, so the dome subsides flat instead of swelling
      // around a zero-width point.
      if (btn.offsetWidth === 0) {
        st.cx = nav.offsetWidth / 2;
        renderDome([{ cx: st.cx, h: 0 }]);
        return;
      }
      const to = btn.offsetLeft + btn.offsetWidth / 2;
      cancelAnimationFrame(st.raf);
      if (!animate || st.cx === null || st.cx === to || mq("(prefers-reduced-motion: reduce)")) {
        st.cx = to;
        renderDome([{ cx: to, h: DOME_H }]);
        return;
      }
      const from = st.cx;
      const dur = 440;
      const t0 = performance.now();
      const frame = (now: number) => {
        const t = Math.min(1, (now - t0) / dur);
        const s = 1.4;
        const grow = 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2);
        const shrink = Math.pow(1 - t, 3);
        const bumps = [
          { cx: from, h: DOME_H * shrink },
          { cx: to, h: DOME_H * grow },
        ]
          .sort((a, b) => a.cx - b.cx)
          .filter((b) => b.h > 0.2);
        renderDome(bumps);
        if (t < 1) st.raf = requestAnimationFrame(frame);
        else {
          st.cx = to;
          renderDome([{ cx: to, h: DOME_H }]);
        }
      };
      st.raf = requestAnimationFrame(frame);
    },
    [renderDome],
  );

  useEffect(() => {
    measureDome(true);
  }, [activeTab, readOnly, measureDome]);

  useEffect(() => {
    const onResize = () => measureDome(false);
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
    };
  }, [measureDome]);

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
        className={`nav-item${isActive ? " active" : ""}${item.id === "setting" ? " nav-item-rail-only" : ""}`}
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
      {readOnly ? null : (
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
      )}
      {readOnly ? null : (
      <button
        type="button"
        aria-label="Tambah baru"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={`fab${open ? " fab-open" : ""}`}
      >
        <AppIcon name="plus" size={22} />
      </button>
      )}
      <div ref={dockRef} data-tour="nav" className={`bottom-dock${open ? " menu-open" : ""}`}>
        <div className="nav-shadow" aria-hidden="true" />
        <nav
          ref={navRef}
          aria-label="Navigasi utama"
          className={`bottom-nav${open ? " menu-open" : ""}${readOnly ? " no-fab" : ""}`}
        >
          {tabs.slice(0, 2).map(tabButton)}
          {readOnly ? null : <span className="nav-fab-slot" aria-hidden="true" />}
          {tabs.slice(2).map(tabButton)}
          {tabButton(settingTab)}
        </nav>
      </div>
    </>
  );
}
