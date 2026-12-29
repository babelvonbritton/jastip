"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "@/lib/toast";
import { itemSell, rp } from "@/lib/orders/money";
import type { AppSettings, InvoiceRef, Order } from "@/lib/orders/types";
import type { OrdersStore } from "@/lib/orders/store";
import { STATUS_BADGE } from "@/features/orders/OrderCard";
import { AppIcon } from "@/components/icons";
import {
  buildPaymentLedger,
  buildWaText,
  formatInvoiceDate,
  invoiceItemDue,
  invoiceTotals,
  ledgerBadgeClass,
  weightGroups,
} from "@/lib/invoices/totals";
import { ScrollHint, useScrollEdges } from "@/components/ScrollHint";
import Modal from "@/components/Modal";
import InvoicePrintPaper, { invoiceFileName } from "./InvoicePrintPaper";

const printBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-[12px] px-4 py-2.5 text-sm font-bold motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-60";

export default function InvoicePreview({
  inv,
  orders,
  settings,
  logoData,
  store,
  onBack,
}: {
  inv: InvoiceRef;
  orders: Order[];
  settings: AppSettings;
  logoData: string;
  store: OrdersStore;
  onBack: () => void;
}) {
  const printPaperRef = useRef<HTMLDivElement>(null);
  const tableScroll = useScrollEdges();
  const [images, setImages] = useState<Map<number, string>>(new Map());
  const [capturing, setCapturing] = useState<"png" | "jpg" | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const kj = settings.kursJual || 130;
  const t = invoiceTotals(inv, orders, kj);
  const groups = weightGroups(orders);
  const totalWeight = groups.reduce((s, g) => s + g.grams, 0);
  const ledger = buildPaymentLedger(inv, orders);
  const buyerCity = inv.buyerCity || "";
  const hasPartialFreeze = !inv.frozen && (inv.frozenItems?.length ?? 0) > 0;

  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      orders.map(async (o) => {
        const img = await store.getOrderImage(o.id);
        return [o.id, img] as const;
      }),
    ).then((pairs) => {
      if (cancelled) return;
      setImages(new Map(pairs.filter(([, img]) => img)));
    });
    return () => {
      cancelled = true;
    };
  }, [orders, store]);

  async function capture(kind: "png" | "jpg") {
    const paper = printPaperRef.current;
    if (!paper) return;
    setCapturing(kind);
    try {
      const html2canvas = (await import("html2canvas")).default;
      const canvas = await html2canvas(paper, {
        scale: 2,
        backgroundColor: "#ffffff",
        width: 680,
      });
      const url = canvas.toDataURL(kind === "png" ? "image/png" : "image/jpeg", 0.92);
      const a = document.createElement("a");
      a.href = url;
      a.download = invoiceFileName(inv.invNo, inv.buyerName, kind);
      a.click();
      toast(`Gambar invoice ${kind.toUpperCase()} diunduh.`);
    } catch {
      toast("Gagal membuat gambar invoice.");
    } finally {
      setCapturing(null);
    }
  }

  async function copyWa() {
    const txt = buildWaText(inv, orders, settings, kj);
    try {
      await navigator.clipboard.writeText(txt);
      toast("Teks WA disalin!");
    } catch {
      toast("Tidak bisa otomatis, salin manual dari teks invoice");
    }
  }

  return (
    <div className="animate-screen-enter">
      <div className="no-print mb-3 mt-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className={`${printBtn} bg-paper text-ink2 ring-1 ring-line`}
        >
          <AppIcon name="back" size={18} />
          Kembali
        </button>
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          disabled={capturing !== null}
          className={`${printBtn} bg-maroon text-white`}
        >
          <AppIcon name="printer" size={18} />
          {capturing !== null ? "Memuat…" : "Cetak / Bagikan"}
        </button>
      </div>

      <Modal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title="Cetak / Bagikan Invoice"
        headerless
        autofocusClose={false}
        bodyClassName="px-4 pb-5 pt-2.5"
      >
        <div className="mx-auto mb-3.5 h-[5px] w-11 rounded-full bg-line" aria-hidden="true" />
        <h2 className="text-base font-bold text-ink">Cetak / Bagikan Invoice</h2>
        <p className="mb-3 mt-0.5 text-xs text-muted">Pilih format keluaran untuk invoice ini.</p>
        <div className="flex flex-col gap-2.5">
          <PrintOption
            icon="printer"
            iconClass="bg-maroon-dark"
            label="Cetak / PDF"
            caption="Cetak langsung atau simpan sebagai PDF"
            onClick={() => {
              setPickerOpen(false);
              window.setTimeout(() => window.print(), 240);
            }}
          />
          <PrintOption
            icon="image"
            iconClass="bg-teal-brand"
            label="PNG"
            caption="Gambar tajam untuk dikirim sebagai foto"
            disabled={capturing !== null}
            onClick={() => {
              setPickerOpen(false);
              void capture("png");
            }}
          />
          <PrintOption
            icon="camera"
            iconClass="bg-blue-brand"
            label="JPG"
            caption="Gambar lebih ringan untuk dikirim"
            disabled={capturing !== null}
            onClick={() => {
              setPickerOpen(false);
              void capture("jpg");
            }}
          />
          <PrintOption
            icon="phone"
            iconClass="bg-maroon"
            label="Salin WA"
            caption="Salin teks invoice untuk ditempel di WhatsApp"
            onClick={() => {
              setPickerOpen(false);
              void copyWa();
            }}
          />
        </div>
        <button
          type="button"
          onClick={() => setPickerOpen(false)}
          className="mt-3.5 w-full py-2.5 text-sm font-bold text-maroon motion-safe:transition-transform motion-safe:active:scale-[0.98]"
        >
          Batal
        </button>
      </Modal>

      <div
        id="invoice-paper"
        className="paper-light mx-auto max-w-[680px] rounded-[14px] bg-cream p-4 shadow-md sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-paper ring-1 ring-line">
              {logoData ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={logoData} alt="" className="h-full w-full object-cover" />
              ) : (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="22" height="22" aria-hidden="true" className="text-maroon">
                  <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                  <line x1="3" y1="6" x2="21" y2="6" />
                  <path d="M16 10a4 4 0 0 1-8 0" />
                </svg>
              )}
            </div>
            <div className="min-w-0">
              <p className="font-serif text-base font-bold leading-5 text-maroon-deep">
                {settings.name || "Jastip"}
              </p>
              {settings.wa ? <p className="text-xs text-muted">{settings.wa}</p> : null}
              {settings.city ? <p className="text-xs text-muted">{settings.city}</p> : null}
              {settings.tag ? <p className="text-xs italic text-muted">{settings.tag}</p> : null}
            </div>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-[11px] font-bold uppercase tracking-wide text-muted">Invoice</p>
            <p className="font-serif text-lg font-bold leading-6 text-maroon-deep">
              #INV{inv.invNo}
              {inv.frozen ? (
                <span className="ml-1.5 rounded bg-paper px-1.5 py-0.5 align-middle text-[10px] font-bold text-muted ring-1 ring-line">
                  Arsip{inv.frozenAt ? ` ${inv.frozenAt}` : ""}
                </span>
              ) : hasPartialFreeze ? (
                <span className="ml-1.5 rounded bg-paper px-1.5 py-0.5 align-middle text-[10px] font-bold text-muted ring-1 ring-line">
                  Sebagian diarsipkan
                </span>
              ) : null}
            </p>
            <p className="mt-0.5 text-xs text-ink2">
              Kepada: <span className="font-bold text-ink">{inv.buyerName || "—"}</span>
            </p>
            {buyerCity ? <p className="text-xs text-muted">{buyerCity}</p> : null}
            {inv.batch ? <p className="text-xs text-muted">{inv.batch}</p> : null}
            <p className="text-xs text-muted">Tanggal: {formatInvoiceDate(inv.date)}</p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
          <div className="rounded-lg bg-paper px-3 py-2">
            <h4 className="text-[11px] font-semibold text-muted">Total Barang</h4>
            <p className="text-sm font-bold text-ink">{rp(t.subSell)}</p>
          </div>
          {t.subShip > 0 ? (
            <div className="rounded-lg bg-paper px-3 py-2">
              <h4 className="text-[11px] font-semibold text-muted">Total Shipping JP-ID</h4>
              <p className="text-sm font-bold text-ink">{rp(t.subShip)}</p>
            </div>
          ) : null}
          <div className="rounded-lg bg-paper px-3 py-2">
            <h4 className="text-[11px] font-semibold text-muted">Total Tagihan</h4>
            <p className="text-sm font-bold text-maroon-deep">{rp(t.grand)}</p>
          </div>
          {t.totalPaid > 0 ? (
            <>
              <div className="rounded-lg bg-paper px-3 py-2">
                <h4 className="text-[11px] font-semibold text-muted">Dibayar</h4>
                <p className="text-sm font-bold text-green-brand">{rp(t.totalPaid)}</p>
              </div>
              <div className="rounded-lg bg-paper px-3 py-2">
                <h4 className="text-[11px] font-semibold text-muted">Sisa</h4>
                <p className={`text-sm font-bold ${t.due > 0 ? "text-maroon" : "text-green-brand"}`}>
                  {rp(t.due)}
                </p>
              </div>
            </>
          ) : (
            <div className="rounded-lg bg-paper px-3 py-2">
              <h4 className="text-[11px] font-semibold text-muted">Sisa</h4>
              <p className="text-sm font-bold text-maroon">{rp(t.due)}</p>
            </div>
          )}
          {groups.length === 1 ? (
            <div className="rounded-lg bg-paper px-3 py-2">
              <h4 className="text-[11px] font-semibold text-muted">
                {groups[0].key === "__other__" ? "Total Berat" : groups[0].label}
              </h4>
              <p className="text-sm font-bold text-ink">{totalWeight.toLocaleString("id-ID")}g</p>
            </div>
          ) : groups.length > 1 ? (
            <div className="rounded-lg bg-paper px-3 py-2">
              <h4 className="text-[11px] font-semibold text-muted">
                Total Berat <span className="font-medium opacity-60">({totalWeight.toLocaleString("id-ID")}g)</span>
              </h4>
              {groups.map((g) => (
                <div key={g.key} className="flex justify-between gap-2 text-[11px] leading-5">
                  <span className="text-muted">{g.label}</span>
                  <span className="font-bold text-ink">{g.grams.toLocaleString("id-ID")}g</span>
                </div>
              ))}
            </div>
          ) : null}
        </div>

        <div className="relative mt-4">
          <div ref={tableScroll.scrollRef} className="overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-xs">
            <thead>
              <tr className="border-b border-line text-left text-muted">
                <th className="py-1.5 pr-2 font-semibold">No</th>
                <th className="py-1.5 pr-2 font-semibold">Foto</th>
                <th className="py-1.5 pr-2 font-semibold">Status</th>
                <th className="py-1.5 pr-2 font-semibold">Kode</th>
                <th className="py-1.5 pr-2 text-center font-semibold">Qty</th>
                <th className="py-1.5 pr-2 font-semibold">Berat</th>
                <th className="py-1.5 pr-2 font-semibold">Harga (¥)</th>
                <th className="py-1.5 pr-2 font-semibold">Harga (Rp)</th>
                <th className="py-1.5 font-semibold">Sisa</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o, i) => {
                const { extra } = itemSell(o, kj);
                const due = invoiceItemDue(o, kj, t.isLunas);
                const img = images.get(o.id);
                return (
                  <tr key={o.id} className={`border-b border-line ${o._archived || o.archived ? "opacity-60" : ""}`}>
                    <td className="py-2 pr-2 font-bold text-muted">{i + 1}</td>
                    <td className="py-2 pr-2">
                      {img ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={img} alt="" className="h-9 w-9 rounded object-cover" />
                      ) : (
                        <span className="flex h-9 w-9 items-center justify-center rounded bg-paper text-muted ring-1 ring-line">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="16" height="16" aria-hidden="true">
                            <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                            <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
                            <line x1="12" y1="22.08" x2="12" y2="12" />
                          </svg>
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-2">
                      <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${STATUS_BADGE[o.status]}`}>
                        {o.status}
                      </span>
                    </td>
                    <td className="py-2 pr-2 font-extrabold text-maroon-deep">
                      {o.code || "—"}
                      {o._archived || o.archived ? (
                        <span className="ml-1 rounded bg-paper px-1 py-0.5 align-middle text-[9px] font-bold text-muted ring-1 ring-line">
                          Arsip
                        </span>
                      ) : null}
                      {extra > 0 ? (
                        <>
                          <br />
                          <span className="text-[10px] font-semibold text-teal-brand">
                            Shipping JP-ID
                          </span>
                        </>
                      ) : null}
                    </td>
                    <td className="py-2 pr-2 text-center font-bold text-muted">
                      {o.qty > 0 ? o.qty : 1}
                    </td>
                    <td className="py-2 pr-2 text-muted">{o.weight || 0}g</td>
                    <td className="py-2 pr-2 text-muted">¥{(o.jpy || 0).toLocaleString("id-ID")}</td>
                    <td className="py-2 pr-2">
                      <InvoiceItemPrice order={o} kj={kj} />
                    </td>
                    <td className="py-2 font-bold text-ink">{rp(due)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
          <ScrollHint
            fadeTo="var(--color-cream)"
            atStart={tableScroll.atStart}
            atEnd={tableScroll.atEnd}
            flush
            arrows={false}
          />
        </div>

        <div className="mt-3 flex justify-end">
          <div className="w-full max-w-[280px] text-xs">
            <div className="flex justify-between py-1">
              <span className="text-muted">Total Barang</span>
              <span className="font-bold text-ink">{rp(t.subSell)}</span>
            </div>
            {t.subShip > 0 ? (
              <div className="flex justify-between py-1">
                <span className="text-muted">Total Shipping JP-ID</span>
                <span className="font-bold text-ink">{rp(t.subShip)}</span>
              </div>
            ) : null}
            {inv.manualPrice != null ? (
              <div className="flex justify-between py-1">
                <span className="text-muted">Harga Khusus</span>
                <span className="font-bold text-maroon">{rp(inv.manualPrice)}</span>
              </div>
            ) : (
              <>
                {inv.ongkir ? (
                  <div className="flex justify-between py-1">
                    <span className="text-muted">{inv.ongkir2 || inv.ongkir3 ? "Ongkir JP-ID" : "Ongkir"}</span>
                    <span className="font-bold text-ink">{rp(inv.ongkir)}</span>
                  </div>
                ) : null}
                {inv.ongkir3 ? (
                  <div className="flex justify-between py-1">
                    <span className="text-muted">Ongkir Domestik JP</span>
                    <span className="font-bold text-ink">{rp(inv.ongkir3)}</span>
                  </div>
                ) : null}
                {inv.ongkir2 ? (
                  <div className="flex justify-between py-1">
                    <span className="text-muted">Ongkir Domestik</span>
                    <span className="font-bold text-ink">{rp(inv.ongkir2)}</span>
                  </div>
                ) : null}
                {inv.diskon ? (
                  <div className="flex justify-between py-1">
                    <span className="text-muted">Diskon</span>
                    <span className="font-bold text-green-brand">−{rp(inv.diskon)}</span>
                  </div>
                ) : null}
              </>
            )}
            <div className="flex justify-between border-t border-line py-1.5 text-sm font-extrabold text-maroon-deep">
              <span>TOTAL</span>
              <span>{rp(t.grand)}</span>
            </div>
            {t.totalPaid > 0 ? (
              <>
                {t.paid > 0 && t.ongkirPaid > 0 ? (
                  <>
                    <div className="flex justify-between py-0.5 text-[11px] text-muted">
                      <span>Dibayar (pesanan)</span>
                      <span>−{rp(t.paid)}</span>
                    </div>
                    <div className="flex justify-between py-0.5 text-[11px] text-muted">
                      <span>Dibayar (ongkir)</span>
                      <span>−{rp(t.ongkirPaid)}</span>
                    </div>
                  </>
                ) : null}
                <div className="flex justify-between py-1 font-bold text-green-brand">
                  <span>Total Dibayar</span>
                  <span>−{rp(t.totalPaid)}</span>
                </div>
              </>
            ) : null}
            {t.due > 0 ? (
              <div className="flex justify-between border-t border-line py-1.5 text-sm font-extrabold text-maroon">
                <span>SISA</span>
                <span>{rp(t.due)}</span>
              </div>
            ) : (
              <div className="flex justify-between border-t border-line py-1.5 text-sm font-extrabold text-green-brand">
                <span>LUNAS</span>
                <span>{rp(0)}</span>
              </div>
            )}
          </div>
        </div>

        {ledger.length > 0 ? (
          <div className="mt-4">
            <p className="mb-1.5 text-xs font-bold text-maroon-deep">Riwayat Pembayaran</p>
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-line text-left text-muted">
                  <th className="py-1.5 pr-2 font-semibold">Item</th>
                  <th className="py-1.5 pr-2 font-semibold">Tanggal</th>
                  <th className="py-1.5 pr-2 font-semibold">Tipe</th>
                  <th className="py-1.5 text-right font-semibold">Jumlah</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((p, i) => (
                  <tr
                    key={`${p.source}-${i}`}
                    className={`border-b border-line ${p.source === "ongkir" ? "bg-teal-pale/40" : ""}`}
                  >
                    <td className="py-1.5 pr-2 text-ink2">{p.orderCode}</td>
                    <td className="py-1.5 pr-2 text-muted">{p.date}</td>
                    <td className="py-1.5 pr-2">
                      <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${ledgerBadgeClass(p.type)}`}>
                        {p.type}
                      </span>
                    </td>
                    <td className="py-1.5 text-right font-bold text-ink">
                      {p.amount < 0 ? "−" : ""}
                      {rp(Math.abs(p.amount))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {inv.note ? (
          <p className="mt-4 rounded-lg bg-paper px-3 py-2 text-xs leading-5 text-ink2">{inv.note}</p>
        ) : null}

        <p className="mt-4 border-t border-line pt-3 text-center text-xs text-muted">
          {settings.name || "Jastip"}
          {settings.wa ? ` · WA: ${settings.wa}` : ""} · Terima kasih sudah belanja!
        </p>
      </div>

      <InvoicePrintPaper
        inv={inv}
        orders={orders}
        settings={settings}
        logoData={logoData}
        images={images}
        t={t}
        groups={groups}
        ledger={ledger}
        kj={kj}
        paperRef={printPaperRef}
      />
    </div>
  );
}

function PrintOption({
  icon,
  iconClass,
  label,
  caption,
  disabled,
  onClick,
}: {
  icon: "printer" | "image" | "camera" | "phone";
  iconClass: string;
  label: string;
  caption: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex w-full items-center gap-3.5 rounded-[14px] border border-line bg-paper px-3.5 py-3 text-left motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.99] disabled:opacity-60"
    >
      <span className={`flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[11px] text-white ${iconClass}`}>
        <AppIcon name={icon} size={21} />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-bold text-ink">{label}</span>
        <span className="block text-xs text-muted">{caption}</span>
      </span>
      <span className="ml-auto shrink-0 text-muted">
        <AppIcon name="chevron-right" size={18} />
      </span>
    </button>
  );
}

function InvoiceItemPrice({ order, kj }: { order: Order; kj: number }) {
  const { sell, extra } = itemSell(order, kj);
  return (
    <span>
      {rp(sell)}
      {extra > 0 ? (
        <>
          <br />
          <span className="text-[11px] font-bold text-teal-brand">{rp(extra)}</span>
        </>
      ) : null}
    </span>
  );
}
