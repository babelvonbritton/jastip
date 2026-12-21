"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import BackupBar from "@/components/BackupBar";
import { AppIcon } from "@/components/icons";
import { ScrollHint, useScrollEdges } from "@/components/ScrollHint";
import { relativeTimeId, type ActivityEntry } from "@/lib/activity";
import { batchDisplayName, batchKeyOf, computeDashboard, rpCompact } from "@/lib/dashboard";
import { itemSell, rp } from "@/lib/orders/money";
import type { OrdersData, OrdersStore } from "@/lib/orders/store";
import type { Order, OrderStatus, PayFilter, StatusFilter } from "@/lib/orders/types";
import { activityDotClass } from "./ActivityListView";
import MomijiField from "./MomijiField";
import { syncEngine } from "@/lib/sync/engine";
import { useSyncState } from "@/lib/sync/useSyncState";


// Downward scroll cue above the dome navbar (Rein, 2026-12-21):
// the vertical analogue of the pipeline strip's horizontal fade +
// chevron. Visible only while more dashboard sits below, fading
// out as the bottom approaches; the fade layer is click-through
// and only the arrow itself takes taps, so the navbar underneath
// is never blocked. Hidden on desktop, where the nav is a rail.
function DashboardScrollCue({ active }: { active: boolean }) {
  const [opacity, setOpacity] = useState(0);

  useEffect(() => {
    if (!active) {
      setOpacity(0);
      return;
    }
    const update = () => {
      const doc = document.documentElement;
      const remaining =
        doc.scrollHeight - window.innerHeight - window.scrollY;
      setOpacity(remaining <= 24 ? 0 : Math.min(1, remaining / 160));
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(update)
        : null;
    ro?.observe(document.body);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      ro?.disconnect();
    };
  }, [active]);

  if (!active || opacity <= 0) return null;

  return (
    <div
      aria-hidden={opacity < 0.05}
      className="pointer-events-none fixed inset-x-0 z-[390] flex justify-center lg:hidden"
      style={{
        bottom: "calc(env(safe-area-inset-bottom, 0px) + 92px)",
        opacity,
      }}
    >
      <div
        aria-hidden="true"
        className="absolute inset-x-0 -bottom-10 h-24"
        style={{
          background:
            "linear-gradient(to bottom, transparent, var(--color-paper) 78%)",
        }}
      />
      <button
        type="button"
        data-testid="dashboard-scroll-cue"
        aria-label="Gulir ke bawah, masih ada isi Beranda"
        className="pointer-events-auto relative flex h-9 w-9 items-center justify-center rounded-full bg-maroon text-white shadow-lg motion-safe:animate-scroll-cue-bob motion-safe:transition-transform motion-safe:active:scale-95"
        onClick={() =>
          window.scrollBy({
            top: Math.round(window.innerHeight * 0.8),
            behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
              .matches
              ? "auto"
              : "smooth",
          })
        }
      >
        <AppIcon name="chevron-down" size={18} />
      </button>
    </div>
  );
}

// Beranda dashboard (v1.3.0): the shop summary home. Every stat is
// a shortcut to its filtered data; the momiji field mounts only
// while this screen is active.
export default function DashboardScreen({
  data,
  store,
  active,
  onRefresh,
  onOpenTrash,
  onOpenSetting,
  onOpenToko,
  onOpenInvoiceUnpaid,
  onOpenOmzet,
  onOpenOrder,
  onOpenActivity,
  onOpenActivityEntry,
}: {
  data: OrdersData;
  store: OrdersStore;
  active: boolean;
  onRefresh: () => Promise<void>;
  onOpenTrash: () => void;
  onOpenSetting: () => void;
  onOpenToko: (request: {
    status?: StatusFilter;
    pay?: PayFilter;
    batch?: string;
  }) => void;
  onOpenInvoiceUnpaid: () => void;
  onOpenOmzet: () => void;
  onOpenOrder: (order: Order) => void;
  onOpenActivity: () => void;
  onOpenActivityEntry: (entry: ActivityEntry) => void;
}) {
  const { orders, invoices, meta, trashCount, activity } = data;
  const kursJual = meta.settings.kursJual || 130;
  const kursBeli = meta.settings.kursBeli || 125;
  const stats = useMemo(
    () => computeDashboard({ orders, invoices, kursJual, kursBeli }),
    [orders, invoices, kursJual, kursBeli],
  );
  const pipelineScroll = useScrollEdges();
  const syncState = useSyncState();
  const syncOn = syncState.phase !== "off";
  const batchSectionRef = useRef<HTMLDivElement>(null);

  const shopName = meta.settings.name || "Jastip";
  const initials = shopName
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
  const dateLabel = new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date());
  const lastBackupLabel = meta.settings.lastBackup
    ? new Intl.DateTimeFormat("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(meta.settings.lastBackup))
    : "—";

  const attention: {
    value: string;
    label: string;
    onClick: () => void;
  }[] = [
    {
      value: String(stats.batchBelumTuntas),
      label: "Batch belum tuntas",
      onClick: () =>
        batchSectionRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }),
    },
    {
      value: String(stats.tanpaInvoice),
      label: "Tanpa invoice",
      onClick: () => onOpenToko({ status: "noinv" }),
    },
    {
      value: rpCompact(stats.belumLunasAmount),
      label: `Belum lunas · ${stats.belumLunasCount} pesanan`,
      onClick: () => onOpenToko({ pay: "unpaid" }),
    },
    {
      value: String(stats.invoiceBelumLunas),
      label: "Invoice belum lunas",
      onClick: onOpenInvoiceUnpaid,
    },
  ];

  const sectionTitle =
    "mb-2 mt-5 text-xs font-extrabold uppercase tracking-wide text-muted";
  const cardBtn =
    "tap-pulse rounded-2xl border border-line bg-cream p-3.5 text-left shadow-sm motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]";

  return (
    <section id="beranda" aria-labelledby="judul-beranda" className="relative">
      {active ? <MomijiField /> : null}
      <DashboardScrollCue active={active} />
      <div className="relative z-10">
        <header className="sticky top-0 z-40 -mx-4 border-b border-line bg-paper/95 px-4 py-2 backdrop-blur-sm">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-maroon font-serif text-sm font-bold text-white"
            >
              {meta.logoData ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={meta.logoData} alt="" className="h-full w-full object-cover" />
              ) : (
                initials
              )}
            </span>
            <div className="min-w-0 flex-1">
              <h1
                id="judul-beranda"
                className="font-serif text-lg font-bold leading-6 text-maroon-deep"
              >
                Beranda
              </h1>
              <p className="truncate text-xs leading-4 text-muted">
                {shopName} · {dateLabel}
              </p>
            </div>
            {syncOn ? (
              <button
                type="button"
                onClick={() => void syncEngine.syncNow(true)}
                aria-label="Sinkronkan sekarang"
                title="Sinkronkan sekarang"
                className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line bg-cream text-maroon motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-95"
              >
                <AppIcon
                  name="refresh"
                  size={18}
                  className={syncState.phase === "syncing" ? "animate-spin" : ""}
                />
                {syncState.queueCount > 0 || syncState.conflictCount > 0 ? (
                  <span
                    aria-label="Ada antrean atau konflik"
                    className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-amber ring-2 ring-cream"
                  />
                ) : null}
              </button>
            ) : null}
            <button
              type="button"
              data-tour="gear"
              onClick={onOpenSetting}
              aria-label="Pengaturan"
              title="Pengaturan"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line bg-cream text-maroon motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-95"
            >
              <AppIcon name="cog" size={19} />
            </button>
          </div>
        </header>

        <BackupBar
          store={store}
          lastBackupLabel={lastBackupLabel}
          trashCount={trashCount}
          trashBounce={0}
          onRefresh={onRefresh}
          onOpenTrash={onOpenTrash}
        />

        <h2 className={sectionTitle}>Perlu perhatian</h2>
        <div data-tour="attention" className="grid grid-cols-2 gap-2.5">
          {attention.map((card) => (
            <button key={card.label} type="button" onClick={card.onClick} className={cardBtn}>
              <span className="block font-serif text-[22px] font-bold leading-tight text-maroon">
                {card.value}
              </span>
              <span className="mt-0.5 block text-xs text-muted">{card.label}</span>
            </button>
          ))}
        </div>

        <h2 className={sectionTitle}>Alur pesanan aktif</h2>
        <div
          data-tour="pipeline"
          className="relative rounded-2xl border border-line bg-cream p-3.5 shadow-sm"
        >
          <div
            ref={pipelineScroll.scrollRef}
            className="no-scrollbar flex overflow-x-auto"
            role="list"
            aria-label="Tahap pesanan aktif"
          >
            {stats.pipeline.map((stage, i) => (
              <button
                key={stage.status}
                type="button"
                role="listitem"
                onClick={() => onOpenToko({ status: stage.status as OrderStatus })}
                className="tap-pulse relative w-16 shrink-0 rounded-xl text-center motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-95"
              >
                {i > 0 ? (
                  <span
                    aria-hidden="true"
                    className={`absolute left-0 top-[18px] w-1/2 ${
                      stage.linkBefore === "dashed"
                        ? "border-t-2 border-dashed border-line"
                        : "h-0.5 bg-line"
                    }`}
                  />
                ) : null}
                {i < stats.pipeline.length - 1 ? (
                  <span
                    aria-hidden="true"
                    className={`absolute right-0 top-[18px] w-1/2 ${
                      stats.pipeline[i + 1].linkBefore === "dashed"
                        ? "border-t-2 border-dashed border-line"
                        : "h-0.5 bg-line"
                    }`}
                  />
                ) : null}
                <span
                  className={`relative mx-auto flex h-9 w-9 items-center justify-center rounded-full text-sm font-extrabold ${
                    stage.count > 0
                      ? "bg-amber-pale text-maroon"
                      : "bg-paper text-muted"
                  }`}
                >
                  {stage.count}
                </span>
                <span className="mt-1 block text-[11px] font-semibold leading-tight text-muted">
                  {stage.label}
                </span>
              </button>
            ))}
          </div>
          <ScrollHint
            fadeTo="var(--color-cream)"
            atStart={pipelineScroll.atStart}
            atEnd={pipelineScroll.atEnd}
          />
        </div>

        <div className="mb-2 mt-5 flex items-center justify-between">
          <h2 className="text-xs font-extrabold uppercase tracking-wide text-muted">
            Aktivitas terakhir
          </h2>
          <button
            type="button"
            onClick={onOpenActivity}
            className="tap-pulse inline-flex items-center gap-0.5 rounded-lg px-1 py-1 text-[13px] font-bold text-maroon motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-95"
          >
            Lihat semua
            <AppIcon name="chevron-right" size={14} />
          </button>
        </div>
        <div
          data-tour="activity"
          className="rounded-2xl border border-line bg-cream px-4 py-1 shadow-sm"
        >
          {activity.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted">
              Belum ada aktivitas minggu ini.
            </p>
          ) : (
            activity.slice(0, 5).map((entry, i) => (
              <button
                key={entry.id ?? i}
                type="button"
                onClick={() => onOpenActivityEntry(entry)}
                className="tap-pulse flex w-full items-start gap-2.5 border-b border-line py-2.5 text-left last:border-b-0 motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.99]"
              >
                <span
                  aria-hidden="true"
                  className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${activityDotClass(entry.kind)}`}
                />
                <span className="line-clamp-2 min-w-0 flex-1 text-sm leading-relaxed text-ink">
                  {entry.text}
                </span>
                <span className="shrink-0 pt-0.5 text-xs text-muted">
                  {relativeTimeId(entry.at)}
                </span>
              </button>
            ))
          )}
        </div>

        <div ref={batchSectionRef} className="scroll-mt-32">
          <h2 className={sectionTitle}>Batch aktif</h2>
          {stats.batches.length === 0 ? (
            <p className="rounded-2xl border border-line bg-cream px-4 py-4 text-center text-sm text-muted shadow-sm">
              Semua batch sudah tuntas.
            </p>
          ) : (
            <div className="space-y-2.5">
              {stats.batches.slice(0, 5).map((batch) => (
                <button
                  key={batch.key}
                  type="button"
                  onClick={() => onOpenToko({ batch: batch.key })}
                  className={`${cardBtn} block w-full`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate font-serif text-[15px] font-bold text-maroon-deep">
                      {batch.name}
                    </span>
                    <span className="shrink-0 rounded-full bg-amber-pale px-2 py-0.5 text-[11px] font-extrabold text-maroon">
                      {batch.unfinished} belum tuntas
                    </span>
                  </span>
                  <span className="mt-0.5 block text-xs text-muted">
                    {batch.total} pesanan · {batch.buyers} pembeli · {rp(batch.amount)}
                  </span>
                  <span
                    className="mt-2.5 block h-2 overflow-hidden rounded-full bg-line"
                    role="progressbar"
                    aria-valuenow={batch.delivered}
                    aria-valuemin={0}
                    aria-valuemax={batch.total}
                    aria-label={`${batch.name}: ${batch.delivered} dari ${batch.total} terkirim`}
                  >
                    <span
                      className="block h-full rounded-full bg-teal-brand motion-safe:transition-all motion-safe:duration-300"
                      style={{
                        width: `${batch.total ? Math.round((batch.delivered / batch.total) * 100) : 0}%`,
                      }}
                    />
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <h2 className={sectionTitle}>Bulan ini</h2>
        <div className="grid grid-cols-2 gap-2.5">
          <button type="button" onClick={onOpenOmzet} className={cardBtn}>
            <span className="block font-serif text-[22px] font-bold leading-tight text-maroon">
              {rpCompact(stats.monthOmzet)}
            </span>
            <span className="mt-0.5 block text-xs capitalize text-muted">
              Omzet {stats.monthLabel}
            </span>
          </button>
          <button type="button" onClick={onOpenOmzet} className={cardBtn}>
            <span className="block font-serif text-[22px] font-bold leading-tight text-maroon">
              {rpCompact(stats.monthProfit)}
            </span>
            <span className="mt-0.5 block text-xs capitalize text-muted">
              Profit {stats.monthLabel}
            </span>
          </button>
        </div>

        <h2 className={sectionTitle}>Pesanan terbaru</h2>
        <div className="rounded-2xl border border-line bg-cream px-4 py-1 shadow-sm">
          {stats.latestOrders.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted">Belum ada pesanan.</p>
          ) : (
            stats.latestOrders.map((order) => (
              <button
                key={order.id}
                type="button"
                onClick={() => onOpenOrder(order)}
                className="tap-pulse flex w-full items-center gap-3 border-b border-line py-3 text-left last:border-b-0 motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.99]"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-ink">
                    {order.buyerName}
                  </span>
                  <span className="block truncate text-xs text-muted">
                    {order.code || order.name || `Pesanan #${order.id}`} ·{" "}
                    {batchDisplayName(batchKeyOf(order, invoices))}
                  </span>
                </span>
                <span className="shrink-0 text-sm font-bold text-maroon">
                  {rpCompact(
                    (() => {
                      const { sell, extra } = itemSell(order, kursJual);
                      return sell + extra;
                    })(),
                  )}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
