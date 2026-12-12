"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AppIcon, type IconName } from "./icons";

export type TabId = "beranda" | "invoice" | "omzet" | "setting";

// Bottom navigation: a floating glass pill (12px margins, radius
// 24px) with 4 tabs (Beranda, Invoice, Omzet, Setting) and a center
// "+" FAB that opens the quick-add menu. Since v1.1.0 the active tab
// is marked by a wave notch: a dip in the pill's top edge glides to
// the active tab with the tab's icon riding in a maroon circle
// nestled in the dip (replacing the v18.16.9 rising chip). The
// circle passes behind the FAB when crossing the center. The notch
// geometry is recomputed per animation frame into the --bs custom
// property; globals.css applies it as border-shape + clip-path
// (clip-path because Chrome does not clip backdrop-filter or
// box-shadow to border-shape — without it the glass blur spills out
// as a rectangle at the corners and across the dip). Browsers
// without border-shape keep the plain glass pill with the circle
// gliding above it. The FAB slide and menu slide+fade use the
// .fab/.fab-menu classes in globals.css. Kalkulator is a screen in
// the old app, not a nav tab.
// On desktop (≥1024px, v1.0.9) the same component restyles into a
// fixed left rail (globals.css): logo, FAB on top, then the 4 tabs;
// the menu opens to the right of the FAB and the rail never shrinks.
// The wave circle/shadow are mobile-only (hidden on the rail).
// Tabs are buttons switching the shell's active screen — the old app
// shows one screen at a time, never a long scrolling page.
// When the FAB menu opens (Part C, v0.7.0), the pill shrinks toward
// the FAB and hides — same 0.25s ease as the menu appearing, so both
// run simultaneously; the wave circle and shadow shrink with it and
// the FAB stays visible as the close control.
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

// Wave notch geometry: arc radius = circle 48/2 + 6px gap; the
// circle center rests 10px above the pill's top edge (dip depth
// 20px) and crests 3px higher mid-glide before settling.
const WAVE_R = 30;
const WAVE_LIFT = 10;
const WAVE_CREST = 3;
const WAVE_CORNER = 24;

function mq(query: string): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(query).matches
  );
}

function waveShape(W: number, H: number, cx: number, lift: number): string {
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const f = (n: number) => Math.round(n * 10) / 10;
  const half = Math.sqrt(Math.max(0, WAVE_R * WAVE_R - lift * lift));
  const jx1 = cx - half;
  const jx2 = cx + half;
  const crL = clamp(jx1 - 8, 10, WAVE_CORNER);
  const crR = clamp(W - jx2 - 8, 10, WAVE_CORNER);
  const bx1 = Math.max(crL, jx1 - 16);
  const bx2 = Math.min(W - crR, jx2 + 16);
  const thA = Math.atan2(lift, -half) - 0.35;
  const p3x = cx + WAVE_R * Math.cos(thA);
  const p3y = -lift + WAVE_R * Math.sin(thA);
  const p4x = cx - WAVE_R * Math.cos(thA);
  const p4y = p3y;
  const tx = Math.sin(thA);
  const ty = -Math.cos(thA);
  const d1 = clamp((p3x - bx1) * 0.55, 5, 15);
  const d2 = clamp((bx2 - p4x) * 0.55, 5, 15);
  return (
    "shape(" +
    `from 0 ${f(crL)}px,` +
    `arc to ${f(crL)}px 0 of ${f(crL)}px cw,` +
    `hline to ${f(bx1)}px,` +
    `curve to ${f(p3x)}px ${f(p3y)}px with ${f(bx1 + d1)}px 0 / ${f(p3x - tx * d1)}px ${f(p3y - ty * d1)}px,` +
    `arc to ${f(p4x)}px ${f(p4y)}px of ${WAVE_R}px ccw,` +
    `curve to ${f(bx2)}px 0 with ${f(p4x + tx * d2)}px ${f(p4y + Math.cos(thA) * d2)}px / ${f(bx2 - d2)}px 0,` +
    `hline to ${f(W - crR)}px,` +
    `arc to ${f(W)}px ${f(crR)}px of ${f(crR)}px cw,` +
    `vline to ${f(H - WAVE_CORNER)}px,` +
    `arc to ${f(W - WAVE_CORNER)}px ${f(H)}px of ${WAVE_CORNER}px cw,` +
    `hline to ${WAVE_CORNER}px,` +
    `arc to 0 ${f(H - WAVE_CORNER)}px of ${WAVE_CORNER}px cw,` +
    "close)"
  );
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
  const dockRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const circleRef = useRef<HTMLDivElement>(null);
  const waveRef = useRef({ cx: null as number | null, lift: WAVE_LIFT, shrink: 0, raf: 0 });

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const renderWave = useCallback(() => {
    const dock = dockRef.current;
    const nav = navRef.current;
    const circle = circleRef.current;
    const st = waveRef.current;
    if (!dock || !nav || !circle || st.cx === null) return;
    const W = nav.offsetWidth;
    dock.style.setProperty("--bs", waveShape(W, nav.offsetHeight, st.cx, st.lift));
    const cx = st.cx + (W / 2 - st.cx) * st.shrink;
    circle.style.opacity = String(1 - st.shrink);
    circle.style.visibility = st.shrink >= 1 ? "hidden" : "visible";
    circle.style.transform =
      `translate(${cx}px, ${-st.lift}px) translate(-50%, -50%) scale(${1 - st.shrink * 0.8})`;
  }, []);

  const measureWave = useCallback(
    (animate: boolean) => {
      const nav = navRef.current;
      if (!nav || mq("(min-width: 1024px)")) return;
      const st = waveRef.current;
      const btn = nav.querySelector<HTMLElement>(".nav-item.active");
      if (!btn) return;
      const to = btn.offsetLeft + btn.offsetWidth / 2;
      cancelAnimationFrame(st.raf);
      if (!animate || st.cx === null || mq("(prefers-reduced-motion: reduce)")) {
        st.cx = to;
        st.lift = WAVE_LIFT;
        renderWave();
        return;
      }
      const items = nav.querySelectorAll<HTMLElement>(".nav-item");
      const first = items[0].offsetLeft + items[0].offsetWidth / 2;
      const lastBtn = items[items.length - 1];
      const last = lastBtn.offsetLeft + lastBtn.offsetWidth / 2;
      const from = st.cx;
      const dur = Math.min(680, Math.max(420, 380 + Math.abs(to - from) * 0.9));
      const t0 = performance.now();
      const frame = (now: number) => {
        const t = Math.min(1, (now - t0) / dur);
        const s = 1.25;
        const e = 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2);
        st.cx = Math.min(last + 8, Math.max(first - 8, from + (to - from) * e));
        st.lift = WAVE_LIFT + WAVE_CREST * Math.sin(Math.PI * t);
        renderWave();
        if (t < 1) st.raf = requestAnimationFrame(frame);
        else {
          st.cx = to;
          st.lift = WAVE_LIFT;
          renderWave();
        }
      };
      st.raf = requestAnimationFrame(frame);
    },
    [renderWave],
  );

  useEffect(() => {
    measureWave(true);
  }, [activeTab, measureWave]);

  useEffect(() => {
    const st = waveRef.current;
    const to = open ? 1 : 0;
    if (mq("(min-width: 1024px)") || mq("(prefers-reduced-motion: reduce)")) {
      st.shrink = to;
      renderWave();
      return;
    }
    cancelAnimationFrame(st.raf);
    const from = st.shrink;
    if (from === to) return;
    const t0 = performance.now();
    const frame = (now: number) => {
      const t = Math.min(1, (now - t0) / 250);
      st.shrink = from + (to - from) * t;
      renderWave();
      if (t < 1) st.raf = requestAnimationFrame(frame);
    };
    st.raf = requestAnimationFrame(frame);
  }, [open, renderWave]);

  useEffect(() => {
    const onResize = () => measureWave(false);
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
    };
  }, [measureWave]);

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

  const activeItem = tabs.find((item) => item.id === activeTab) ?? tabs[0];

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
      <div ref={dockRef} className={`bottom-dock${open ? " menu-open" : ""}`}>
        <div className="nav-shadow" aria-hidden="true" />
        <nav
          ref={navRef}
          aria-label="Navigasi utama"
          className={`bottom-nav${open ? " menu-open" : ""}`}
        >
          {tabs.slice(0, 2).map(tabButton)}
          <span className="nav-fab-slot" aria-hidden="true" />
          {tabs.slice(2).map(tabButton)}
        </nav>
        <div ref={circleRef} className="wave-circle" aria-hidden="true">
          <span key={activeTab} className="wave-pop">
            <AppIcon name={activeItem.icon} size={20} />
          </span>
        </div>
      </div>
    </>
  );
}
