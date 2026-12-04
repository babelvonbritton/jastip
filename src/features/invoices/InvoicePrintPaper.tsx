// The old-app invoice paper (v18.16.9 buildInvoicePreview + .ip-*
// CSS), rendered off-screen for PNG/JPG export and window.print.
// The on-screen preview (#invoice-paper) keeps its compact layout;
// this paper is the export/print format only. It reuses the totals,
// weight groups and ledger InvoicePreview already computed, so no
// money math lives here. Theme hex tokens only, so html2canvas can
// render it — no default-palette oklch utilities and no color-mix
// opacity modifiers (explicit rgba where alpha is needed).

import type { RefObject } from "react";
import { itemSell, rp } from "@/lib/orders/money";
import type { AppSettings, InvoiceRef, Order } from "@/lib/orders/types";
import { STATUS_BADGE } from "@/features/orders/OrderCard";
import {
  formatInvoiceDate,
  invoiceItemDue,
  ledgerBadgeClass,
  type InvoiceTotals,
  type PaymentLedgerEntry,
  type WeightGroup,
} from "@/lib/invoices/totals";

// Old export filename: invoice-INV{invNo}-{buyerName, spaces -> _}.{png|jpg}
export function invoiceFileName(invNo: number, buyerName: string, ext: "png" | "jpg"): string {
  return `invoice-INV${invNo}-${(buyerName || "").replace(/\s+/g, "_")}.${ext}`;
}

function PackageIcon({ size, className }: { size: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      width={size}
      height={size}
      aria-hidden="true"
      className={className}
    >
      <line x1="16.5" y1="9.4" x2="7.5" y2="4.21" />
      <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
      <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
      <line x1="12" y1="22.08" x2="12" y2="12" />
    </svg>
  );
}

function ShopIcon({ size, className }: { size: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      width={size}
      height={size}
      aria-hidden="true"
      className={className}
    >
      <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
      <line x1="3" y1="6" x2="21" y2="6" />
      <path d="M16 10a4 4 0 0 1-8 0" />
    </svg>
  );
}

function BookmarkIcon({ size, className }: { size: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      width={size}
      height={size}
      aria-hidden="true"
      className={className}
    >
      <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
    </svg>
  );
}

function InfoBox({
  label,
  value,
  valueClassName,
}: {
  label: React.ReactNode;
  value: string;
  valueClassName?: string;
}) {
  return (
    <div>
      <h4 className="mb-[0.2rem] text-[0.62rem] font-extrabold uppercase tracking-[0.07em] text-muted">
        {label}
      </h4>
      <p className={`text-[0.82rem] font-bold text-ink ${valueClassName ?? ""}`}>{value}</p>
    </div>
  );
}

const thCls =
  "bg-amber-pale px-[0.55rem] py-[0.42rem] text-left text-[0.61rem] font-extrabold uppercase tracking-[0.06em] text-maroon-deep";
const tdCls = "border-b border-line px-[0.55rem] py-[0.48rem] align-middle";

export default function InvoicePrintPaper({
  inv,
  orders,
  settings,
  logoData,
  images,
  t,
  groups,
  ledger,
  kj,
  paperRef,
}: {
  inv: InvoiceRef;
  orders: Order[];
  settings: AppSettings;
  logoData: string;
  images: Map<number, string>;
  t: InvoiceTotals;
  groups: WeightGroup[];
  ledger: PaymentLedgerEntry[];
  kj: number;
  paperRef: RefObject<HTMLDivElement | null>;
}) {
  const totalWeight = groups.reduce((s, g) => s + g.grams, 0);
  const hasPartialFreeze = !inv.frozen && (inv.frozenItems?.length ?? 0) > 0;
  const buyerCity = inv.buyerCity || "";
  const shopName = settings.name || "Jastip";

  return (
    // Laid out but off-screen (old doCapture did the same with its
    // clone): html2canvas captures it directly, print pulls it back
    // on-page via the @media print rules in globals.css.
    <div
      id="invoice-print-paper-wrap"
      aria-hidden="true"
      style={{ position: "absolute", left: -9999, top: 0, width: 680 }}
    >
      <div
        id="invoice-print-paper"
        ref={paperRef}
        className="paper-light w-[680px] overflow-hidden rounded-[14px] bg-cream font-sans text-ink"
      >
        <div className="flex items-start justify-between border-b-[3px] border-amber-brand bg-cream px-[1.6rem] pb-[1.4rem] pt-[1.6rem]">
          <div className="flex shrink-0 items-start gap-4">
            <div className="flex h-[150px] w-[150px] shrink-0 items-center justify-center overflow-hidden rounded-[14px] border-[1.5px] border-line bg-cream">
              {logoData ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={logoData} alt="" className="h-full w-full object-cover" />
              ) : (
                <ShopIcon size={56} className="text-maroon" />
              )}
            </div>
            <div className="flex flex-col justify-center gap-[0.15rem]">
              <p className="text-[2.1rem] font-extrabold leading-[1.15] tracking-[-0.04em] text-maroon-deep">
                {shopName}
              </p>
              {settings.wa ? (
                <p className="text-[1.02rem] font-semibold leading-[1.6] tracking-[0.01em] text-muted">
                  {settings.wa}
                </p>
              ) : null}
              {settings.city ? (
                <p className="text-[1.02rem] font-semibold leading-[1.6] tracking-[0.01em] text-muted">
                  {settings.city}
                </p>
              ) : null}
              {settings.tag ? (
                <p className="text-[1.02rem] font-semibold italic leading-[1.6] tracking-[0.01em] text-muted">
                  {settings.tag}
                </p>
              ) : null}
            </div>
          </div>
          <div className="flex min-w-0 flex-col items-end text-right">
            <p className="mb-[0.35rem] font-serif text-[1.4rem] font-semibold uppercase leading-none tracking-[0.04em] text-maroon-deep">
              Invoice
            </p>
            <p className="mb-[0.6rem]">
              <span className="inline-block rounded-[5px] bg-amber-pale px-[0.45rem] py-[0.1rem] text-[0.76rem] font-extrabold text-maroon">
                #INV{inv.invNo}
              </span>
              {inv.frozen ? (
                <span className="ml-[0.3rem] inline-flex items-center gap-1 rounded-[5px] border border-line bg-paper px-[0.4rem] py-[0.1rem] align-middle text-[0.58rem] font-bold text-muted">
                  Arsip{inv.frozenAt ? ` ${inv.frozenAt}` : ""}
                </span>
              ) : hasPartialFreeze ? (
                <span className="ml-[0.3rem] inline-flex items-center gap-1 rounded-[5px] border border-[#0284c7] bg-[#e0f2fe] px-[0.4rem] py-[0.1rem] align-middle text-[0.58rem] font-bold text-[#0284c7]">
                  Sebagian diarsipkan
                </span>
              ) : null}
            </p>
            <p className="mb-[0.2rem] text-[0.93rem] font-bold text-ink">
              Kepada: <span className="font-serif text-maroon-deep">{inv.buyerName || "—"}</span>
            </p>
            {buyerCity ? (
              <p className="mb-[0.2rem] max-w-[300px] text-[0.73rem] font-medium leading-[1.4] text-muted">
                {buyerCity}
              </p>
            ) : null}
            {inv.batch ? (
              <p className="mb-[0.1rem] text-[0.78rem] font-semibold text-ink2">
                <PackageIcon size={14} className="mr-1 inline-block align-middle" />
                {inv.batch}
              </p>
            ) : null}
            <p className="text-[0.76rem] font-medium text-muted">
              Tanggal: {formatInvoiceDate(inv.date)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-[1.2rem] border-b border-line bg-[#fdfbfb] px-[1.4rem] py-[0.9rem]">
          <InfoBox label="Total Barang" value={rp(t.subSell)} />
          {t.subShip > 0 ? <InfoBox label="Total Shipping JP-ID" value={rp(t.subShip)} /> : null}
          <InfoBox label="Total Tagihan" value={rp(t.grand)} valueClassName="text-maroon-deep" />
          {t.totalPaid > 0 ? (
            <>
              <InfoBox label="Dibayar" value={rp(t.totalPaid)} valueClassName="text-green-brand" />
              <InfoBox
                label="Sisa"
                value={rp(t.due)}
                valueClassName={t.due > 0 ? "text-maroon" : "text-green-brand"}
              />
            </>
          ) : (
            <InfoBox label="Sisa" value={rp(t.due)} valueClassName="text-maroon" />
          )}
          {groups.length === 1 ? (
            <InfoBox
              label={
                groups[0].key === "__other__" ? "Total Berat" : groups[0].label
              }
              value={`${totalWeight.toLocaleString("id-ID")}g`}
            />
          ) : groups.length > 1 ? (
            <div className="min-w-[9rem]">
              <h4 className="mb-[0.2rem] text-[0.62rem] font-extrabold uppercase tracking-[0.07em] text-muted">
                Total Berat{" "}
                <span className="font-medium opacity-60">({totalWeight.toLocaleString("id-ID")}g)</span>
              </h4>
              {groups.map((g) => (
                <div
                  key={g.key}
                  className="flex justify-between gap-[0.8rem] text-[0.67rem] leading-[1.7]"
                >
                  <span className="text-muted">{g.label}</span>
                  <span className="font-bold text-ink">{g.grams.toLocaleString("id-ID")}g</span>
                </div>
              ))}
            </div>
          ) : null}
        </div>

        <div className="px-[1.4rem] py-[1rem]">
          <table className="mb-[1.1rem] w-full border-collapse text-[0.77rem]">
            <thead>
              <tr>
                <th className={`${thCls} rounded-l-[6px]`}>No</th>
                <th className={thCls}>Foto</th>
                <th className={thCls}>Status</th>
                <th className={thCls}>Kode</th>
                <th className={thCls}>Qty</th>
                <th className={thCls}>Berat</th>
                <th className={thCls}>Harga (¥)</th>
                <th className={thCls}>Harga (Rp)</th>
                <th className={`${thCls} rounded-r-[6px] text-right`}>Sisa</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o, i) => {
                const { sell, extra } = itemSell(o, kj);
                const due = invoiceItemDue(o, kj, t.isLunas);
                const img = images.get(o.id);
                return (
                  <tr
                    key={o.id}
                    className={o._archived || o.archived ? "bg-paper opacity-[0.52]" : ""}
                  >
                    <td className={`${tdCls} font-bold text-muted`}>{i + 1}</td>
                    <td className={tdCls}>
                      {img ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={img}
                          alt=""
                          className="h-[51px] w-[51px] rounded-[9px] border border-line object-cover"
                        />
                      ) : (
                        <span className="flex h-[51px] w-[51px] items-center justify-center rounded-[9px] border border-line bg-amber-pale">
                          <PackageIcon size={20} className="text-ink2" />
                        </span>
                      )}
                    </td>
                    <td className={tdCls}>
                      <span
                        className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${STATUS_BADGE[o.status]}`}
                      >
                        {o.status}
                      </span>
                    </td>
                    <td className={`${tdCls} text-[0.7rem] font-extrabold text-maroon-deep`}>
                      {o.code || "—"}
                      {o._archived || o.archived ? (
                        <span className="ml-1 rounded bg-paper px-1 py-0.5 align-middle text-[9px] font-bold text-muted ring-1 ring-line">
                          Arsip
                        </span>
                      ) : null}
                      {extra > 0 ? (
                        <>
                          <br />
                          <span className="text-[0.55rem] font-semibold text-teal-brand">
                            Shipping JP-ID
                          </span>
                        </>
                      ) : null}
                    </td>
                    <td className={`${tdCls} text-center font-bold text-muted`}>
                      {o.qty > 0 ? o.qty : 1}
                    </td>
                    <td className={`${tdCls} text-muted`}>{o.weight || 0}g</td>
                    <td className={`${tdCls} text-muted`}>¥{(o.jpy || 0).toLocaleString("id-ID")}</td>
                    <td className={tdCls}>
                      {rp(sell)}
                      {extra > 0 ? (
                        <>
                          <br />
                          <span className="text-[11px] font-bold text-teal-brand">{rp(extra)}</span>
                        </>
                      ) : null}
                    </td>
                    <td
                      className={`${tdCls} text-right font-bold ${o._archived || o.archived ? "text-muted" : "text-maroon-deep"}`}
                    >
                      {rp(due)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div className="mb-[1.1rem] flex justify-end">
            <div className="w-[240px]">
              <div className="flex justify-between py-[0.22rem] text-[0.78rem] text-ink2">
                <span>Total Barang</span>
                <span>{rp(t.subSell)}</span>
              </div>
              {t.subShip > 0 ? (
                <div className="flex justify-between py-[0.22rem] text-[0.78rem] text-ink2">
                  <span>Total Shipping JP-ID</span>
                  <span>{rp(t.subShip)}</span>
                </div>
              ) : null}
              {inv.manualPrice != null ? (
                <div className="flex justify-between py-[0.22rem] text-[0.78rem] text-ink2">
                  <span>Harga Khusus</span>
                  <span className="font-bold text-maroon">{rp(inv.manualPrice)}</span>
                </div>
              ) : (
                <>
                  {inv.ongkir ? (
                    <div className="flex justify-between py-[0.22rem] text-[0.78rem] text-ink2">
                      <span>{inv.ongkir2 || inv.ongkir3 ? "Ongkir JP-ID" : "Ongkir"}</span>
                      <span>{rp(inv.ongkir)}</span>
                    </div>
                  ) : null}
                  {inv.ongkir3 ? (
                    <div className="flex justify-between py-[0.22rem] text-[0.78rem] text-ink2">
                      <span>Ongkir Domestik JP</span>
                      <span>{rp(inv.ongkir3)}</span>
                    </div>
                  ) : null}
                  {inv.ongkir2 ? (
                    <div className="flex justify-between py-[0.22rem] text-[0.78rem] text-ink2">
                      <span>Ongkir Domestik</span>
                      <span>{rp(inv.ongkir2)}</span>
                    </div>
                  ) : null}
                  {inv.diskon ? (
                    <div className="flex justify-between py-[0.22rem] text-[0.78rem] text-ink2">
                      <span>Diskon</span>
                      <span className="text-green-brand">−{rp(inv.diskon)}</span>
                    </div>
                  ) : null}
                </>
              )}
              <div className="mb-[0.22rem] mt-[0.22rem] flex justify-between border-t-2 border-amber-brand pb-[0.22rem] pt-[0.5rem] text-[0.9rem] font-extrabold text-maroon-deep">
                <span>TOTAL</span>
                <span>{rp(t.grand)}</span>
              </div>
              {t.totalPaid > 0 ? (
                <>
                  {t.paid > 0 && t.ongkirPaid > 0 ? (
                    <>
                      <div className="flex justify-between py-[0.22rem] text-[0.59rem] text-muted">
                        <span>Dibayar (pesanan)</span>
                        <span>−{rp(t.paid)}</span>
                      </div>
                      <div className="flex justify-between py-[0.22rem] text-[0.59rem] text-muted">
                        <span>Dibayar (ongkir)</span>
                        <span>−{rp(t.ongkirPaid)}</span>
                      </div>
                    </>
                  ) : null}
                  <div className="flex justify-between py-[0.22rem] text-[0.78rem] text-green-brand">
                    <span>Total Dibayar</span>
                    <span>−{rp(t.totalPaid)}</span>
                  </div>
                </>
              ) : null}
              {t.due > 0 ? (
                <div className="mt-[0.22rem] flex justify-between border-t-2 border-amber-brand pb-[0.22rem] pt-[0.5rem] text-[0.9rem] font-extrabold text-maroon">
                  <span>SISA</span>
                  <span>{rp(t.due)}</span>
                </div>
              ) : (
                <div className="mt-[0.22rem] flex justify-between border-t-2 border-amber-brand pb-[0.22rem] pt-[0.5rem] text-[0.9rem] font-extrabold text-green-brand">
                  <span>LUNAS</span>
                  <span>{rp(0)}</span>
                </div>
              )}
            </div>
          </div>

          {ledger.length > 0 ? (
            <div className="mb-[1rem]">
              <p className="mb-[0.3rem] text-[0.62rem] font-extrabold uppercase tracking-[0.06em] text-muted">
                Riwayat Pembayaran
              </p>
              <table className="w-full border-collapse text-[0.74rem]">
                <thead>
                  <tr>
                    <th className="bg-green-pale px-[0.55rem] py-[0.32rem] text-left text-[0.6rem] font-extrabold uppercase text-[#065f46]">
                      Item
                    </th>
                    <th className="bg-green-pale px-[0.55rem] py-[0.32rem] text-left text-[0.6rem] font-extrabold uppercase text-[#065f46]">
                      Tanggal
                    </th>
                    <th className="bg-green-pale px-[0.55rem] py-[0.32rem] text-left text-[0.6rem] font-extrabold uppercase text-[#065f46]">
                      Tipe
                    </th>
                    <th className="bg-green-pale px-[0.55rem] py-[0.32rem] text-right text-[0.6rem] font-extrabold uppercase text-[#065f46]">
                      Jumlah
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.map((p, i) => (
                    <tr
                      key={`${p.source}-${i}`}
                      className={p.source === "ongkir" ? "bg-[rgba(59,130,246,0.05)]" : ""}
                    >
                      <td className="border-b border-line px-[0.55rem] py-[0.35rem] text-ink2">
                        {p.orderCode}
                      </td>
                      <td className="border-b border-line px-[0.55rem] py-[0.35rem] text-muted">
                        {p.date}
                      </td>
                      <td className="border-b border-line px-[0.55rem] py-[0.35rem]">
                        <span
                          className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${ledgerBadgeClass(p.type)}`}
                        >
                          {p.type}
                        </span>
                      </td>
                      <td className="border-b border-line px-[0.55rem] py-[0.35rem] text-right font-bold text-ink">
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
            <div className="mb-[1rem] flex items-start gap-1.5 rounded-lg bg-amber-pale px-[0.85rem] py-[0.65rem] text-[0.73rem] leading-[1.6] text-muted">
              <BookmarkIcon size={13} className="mt-[0.15rem] shrink-0" />
              <span>{inv.note}</span>
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-center gap-1.5 bg-maroon px-[1.4rem] py-[0.75rem] text-center text-[0.7rem] text-[rgba(255,255,255,0.72)]">
          <span>
            {shopName}
            {settings.wa ? ` · WA: ${settings.wa}` : ""} · Terima kasih sudah belanja!
          </span>
          <ShopIcon size={13} className="shrink-0" />
        </div>
      </div>
    </div>
  );
}
