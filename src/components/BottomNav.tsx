"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AppIcon, type IconName } from "./icons";
import { useSyncState } from "@/lib/sync/useSyncState";
import { isEffectivelyReadOnly } from "@/lib/sync/types";

export type TabId = "beranda" | "toko" | "invoice" | "omzet" | "setting";

const tabs: { id: TabId; label: string; icon: IconName }[] = [
  { id: "beranda", label: "Beranda", icon: "home" },
  { id: "toko", label: "Toko", icon: "store" },
  { id: "invoice", label: "Invoice", icon: "invoice" },
  { id: "omzet", label: "Keuangan", icon: "chart" },
];
const settingTab: { id: TabId; label: string; icon: IconName } = {
  id: "setting",
  label: "Setting",
  icon: "cog",
};

const fabOptions: { label: string; action: "add-order" | "add-product" | "add-invoice" | "add-buyer"; icon: IconName }[] = [
  { label: "Tambah Pesanan", action: "add-order", icon: "package" },
  { label: "Tambah Produk", action: "add-product", icon: "cart" },
  { label: "Buat Invoice Baru", action: "add-invoice", icon: "clipboard" },
  { label: "Tambah Pembeli", action: "add-buyer", icon: "user" },
];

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
  logoData?: string;
}) {
  const [open, setOpen] = useState(false);
  const syncState = useSyncState();
  const readOnly = isEffectivelyReadOnly(syncState);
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
      <span className="rail-logo" data-testid="rail-logo" aria-hidden="true">
        {logoData ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logoData} alt="" className="h-full w-full object-cover" />
        ) : (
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
