// The batch print papers (v1.4.0, superseding the v1.0.2 JPG-only
// paper): the off-screen documents captured for JPG and PDF export
// from Omzet Per Batch, in the two column modes Rein approved —
// "all" (the full 5-column table, no images) and "3col" (Gambar |
// Nama Produk | Harga Beli (¥), from the old app's 18.18 export).
// The live card body cannot be captured — its tables sit inside
// overflow-x-auto scrollers with ScrollHint overlays — so these
// papers render the batch statically at full width and are captured
// off-screen instead. Hex tokens only, so html2canvas renders them
// (no default-palette oklch utilities), and always the light
// format, like the invoice paper, deterministic in either theme.
// Blocks carry data attributes so the PDF flow can measure heights
// and paginate whole rows (src/lib/omzet/print-pages.ts); the page
// paper renders one planned page with the same blocks, so JPG and
// PDF designs match by construction.

import type { RefObject } from "react";
import { AppIcon } from "@/components/icons";
import { itemModal, itemModalYen, itemSell, rp, yen } from "@/lib/orders/money";
import type { BatchPrintMode, InvoiceRef, Order } from "@/lib/orders/types";
import type { BatchAggregate } from "@/lib/omzet/profit";
import {
  PRINT_PAD_BOTTOM,
  PRINT_PAD_SIDE,
  PRINT_PAD_TOP,
  PRINT_PAPER_WIDTH,
  PRINT_SECTION_GAP,
  type PrintPagePlan,
  type PrintSectionHeights,
} from "@/lib/omzet/print-pages";

// Batch export filename (old convention batch-{key}.{ext}): the key
// is sanitized to filesystem-safe ASCII — the default 🛒 batch used
// to come out as `batch-🛒.jpg`, which Android's download manager
// mangled to `batch-___1.jpg`. An empty result falls back to "umum".
export function batchFileName(bk: string, ext: "jpg" | "pdf" | "csv"): string {
  const clean = bk
    .replace(/\s+/g, "_")
    .replace(/[^A-Za-z0-9._-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^\.+|\.+$/g, "");
  return `batch-${clean || "umum"}.${ext}`;
}

export interface BatchPrintSection {
  inv: InvoiceRef;
  orders: Order[];
}

// The invoices that actually print: an invoice with no resolvable
// orders contributes no section (same skip as the on-screen card).
export function batchPrintSections(
  bd: BatchAggregate,
  ordersById: Map<number, Order>,
): BatchPrintSection[] {
  return bd.invs
    .map((inv) => ({
      inv,
      orders: inv.orderIds
        .map((id) => ordersById.get(id))
        .filter(Boolean) as Order[],
    }))
    .filter((s) => s.orders.length > 0);
}

interface PaperProps {
  mode: BatchPrintMode;
  bk: string;
  bd: BatchAggregate;
  sections: BatchPrintSection[];
  kursJual: number;
  kursBeli: number;
  images?: Map<number, string>;
}

// The on-screen Chip's look in fixed hex (light paper only), so the
// capture is deterministic in either theme.
function PaperChip({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "net" | "kurs";
}) {
  const bg = tone === "net" ? "#7c2d12" : tone === "kurs" ? "#0d9488" : "#fffcf5";
  const fg = tone ? "#ffffff" : "#111827";
  const labelFg = tone ? "#ffffff" : "#6b7280";
  return (
    <div
      className="min-w-0 rounded-lg border px-3 py-2.5"
      style={{ backgroundColor: bg, color: fg, borderColor: tone ? "transparent" : "#e7e0d4" }}
    >
      <div
        className="text-[10px] font-bold uppercase tracking-[0.06em]"
        style={{ color: labelFg }}
      >
        {label}
      </div>
      <div className="text-base font-extrabold">{value}</div>
    </div>
  );
}

function TitleBlock({ mode, bk, bd, sections }: PaperProps) {
  const invLinks = bd.invs.map((i) => `#INV${i.invNo} (${i.buyerName})`).join(" · ");
  const productCount = sections.reduce((a, s) => a + s.orders.length, 0);
  return (
    <div data-block="title" style={{ paddingBottom: 12 }}>
      <div className="text-[15px] font-extrabold text-[#431407]">{bk}</div>
      <div className="text-xs text-[#6b7280]">
        {mode === "3col"
          ? `${bd.invs.length} invoice · ${productCount} produk`
          : `${bd.invs.length} invoice · ¥${bd.tJPY.toLocaleString("id-ID")} · ${invLinks}`}
      </div>
    </div>
  );
}

function ChipsBlock({ bd }: { bd: BatchAggregate }) {
  return (
    <div data-block="chips" style={{ paddingBottom: 12 }}>
      <div className="grid grid-cols-2 gap-2">
        <PaperChip
          label="Total ¥ / Modal"
          value={`¥${bd.tJPY.toLocaleString("id-ID")} / ${rp(bd.tModal)}`}
        />
        <PaperChip label="Net Profit" value={rp(bd.tNet)} tone="net" />
        <PaperChip label="Profit Kurs" value={rp(bd.tPK)} tone="kurs" />
        {bd.tOngkir > 0 ? <PaperChip label="Ongkir JP-ID" value={`+${rp(bd.tOngkir)}`} /> : null}
        {bd.tDiskon > 0 ? <PaperChip label="Diskon" value={`−${rp(bd.tDiskon)}`} /> : null}
        {bd.tOngkir2 > 0 ? (
          <PaperChip label="Ongkir Domestik" value={`+${rp(bd.tOngkir2)}`} />
        ) : null}
        {bd.tOngkir3 > 0 ? (
          <PaperChip label="Ongkir Domestik JP" value={`+${rp(bd.tOngkir3)}`} />
        ) : null}
        {bd.tExtra > 0 ? <PaperChip label="Shipping JP-ID" value={`+${rp(bd.tExtra)}`} /> : null}
        {bd.manualPriceCount > 0 ? (
          <PaperChip
            label={`Harga Khusus${bd.manualPriceCount > 1 ? ` (${bd.manualPriceCount} inv)` : ""}`}
            value={rp(bd.tManualPrice)}
          />
        ) : null}
      </div>
    </div>
  );
}

const ALL_COLS = [156, 123, 123, 123, 123];
const ALL_HEAD = ["Kode", "¥ / KB", "Jual", "Modal", "Profit"];
const COL3_COLS = [74, 456, 118];
const COL3_HEAD = ["Gambar", "Nama Produk", "Harga Beli (¥)"];

function HeadRow({ head, moneyFrom }: { head: string[]; moneyFrom: number }) {
  return (
    <thead>
      <tr>
        {head.map((h, i) => (
          <th
            key={h}
            className={`whitespace-nowrap bg-[#fef3c7] px-2.5 py-1.5 text-[10px] font-extrabold uppercase tracking-[0.06em] text-[#431407] ${
              i >= moneyFrom ? "text-right" : "text-left"
            }`}
          >
            {h}
          </th>
        ))}
      </tr>
    </thead>
  );
}

function AllRow({
  o,
  kursJual,
  kursBeli,
}: {
  o: Order;
  kursJual: number;
  kursBeli: number;
}) {
  const j = o.jpy || 0;
  const kb = o.kursBeli || kursBeli;
  const { sell, extra, qty } = itemSell(o, kursJual);
  const modal = itemModal(o, kb);
  const pk = sell + extra - modal;
  return (
    <tr className="border-b border-[#e7e0d4] last:border-b-0">
      <td className="break-words px-2.5 py-1.5 text-[#6b7280]">
        {o.code || "—"}
        {qty > 1 ? <span className="text-[#431407]"> ×{qty}</span> : null}
        {extra > 0 ? (
          <span className="block text-[11px] text-[#0d9488]">
            +Shipping JP-ID {rp(extra)}
          </span>
        ) : null}
      </td>
      <td className="whitespace-nowrap px-2.5 py-1.5 text-[#6b7280]">
        ¥{j.toLocaleString("id-ID")} · KB {kb}
      </td>
      <td className="whitespace-nowrap px-2.5 py-1.5 text-right">{rp(sell)}</td>
      <td className="whitespace-nowrap px-2.5 py-1.5 text-right text-[#6b7280]">
        {rp(modal)}
        {Number(o.diskonModal) > 0 ? (
          <span className="block text-[11px] text-[#0d9488]">
            −{o.diskonModal}% Diskon Modal
          </span>
        ) : null}
      </td>
      <td
        className={`whitespace-nowrap px-2.5 py-1.5 text-right font-bold ${
          pk >= 0 ? "text-[#059669]" : "text-[#dc2626]"
        }`}
      >
        {rp(pk)}
      </td>
    </tr>
  );
}

function Col3Row({
  o,
  kursBeli,
  image,
}: {
  o: Order;
  kursBeli: number;
  image?: string;
}) {
  const qty = o.qty > 0 ? o.qty : 1;
  const primary = o.code || o.name || "—";
  const secondary = o.name && o.name !== primary ? o.name : "";
  return (
    <tr className="border-b border-[#e7e0d4] last:border-b-0">
      <td className="px-2.5 py-2 align-middle">
        {image ? (
          // Plain img on purpose: the paper is captured by
          // html2canvas, next/image optimization does not apply.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={image}
            alt=""
            width={54}
            height={54}
            className="block h-[54px] w-[54px] rounded-lg object-cover"
          />
        ) : (
          <span
            className="flex h-[54px] w-[54px] items-center justify-center rounded-lg border-[1.5px] border-dashed"
            style={{ backgroundColor: "#fffbeb", borderColor: "#f59e0b", color: "#b45309" }}
          >
            <AppIcon name="package" size={24} />
          </span>
        )}
      </td>
      <td className="break-words px-2.5 py-2 align-middle">
        <span className="font-bold text-[#111827]">{primary}</span>
        {qty > 1 ? <span className="font-bold text-[#431407]"> ×{qty}</span> : null}
        {secondary ? (
          <span className="block text-[11px] text-[#6b7280]">{secondary}</span>
        ) : null}
      </td>
      <td className="whitespace-nowrap px-2.5 py-2 text-right align-middle font-bold">
        {yen(itemModalYen(o, kursBeli))}
        {Number(o.diskonModal) > 0 ? (
          <span className="block text-[11px] font-normal text-[#0d9488]">
            −{o.diskonModal}% Diskon Modal
          </span>
        ) : null}
      </td>
    </tr>
  );
}

// One invoice section (or one page's slice of it): the invoice head
// plus its table. Column widths are fixed px under table-layout
// fixed, identical in every section, so columns align across
// sections and a long name wraps down inside its own column
// instead of shifting its neighbours (Rein's correction).
function SectionBlock({
  props,
  section,
  rowStart,
  rowEnd,
  topGap,
}: {
  props: PaperProps;
  section: BatchPrintSection;
  rowStart: number;
  rowEnd: number;
  topGap: boolean;
}) {
  const { mode, kursJual, kursBeli, images } = props;
  const cols = mode === "3col" ? COL3_COLS : ALL_COLS;
  const rows = section.orders.slice(rowStart, rowEnd);
  return (
    <div data-section style={topGap ? { marginTop: PRINT_SECTION_GAP } : undefined}>
      <div
        data-block="invHead"
        className="text-xs font-extrabold text-[#6b7280]"
        style={{ paddingBottom: 4 }}
      >
        #INV{section.inv.invNo} – {section.inv.buyerName}
      </div>
      <table
        style={{
          width: cols.reduce((a, b) => a + b, 0),
          tableLayout: "fixed",
          borderCollapse: "collapse",
        }}
        className="text-[13px]"
      >
        <colgroup>
          {cols.map((w, i) => (
            <col key={i} style={{ width: w }} />
          ))}
        </colgroup>
        <HeadRow head={mode === "3col" ? COL3_HEAD : ALL_HEAD} moneyFrom={2} />
        <tbody>
          {rows.map((o) =>
            mode === "3col" ? (
              <Col3Row key={o.id} o={o} kursBeli={kursBeli} image={images?.get(o.id)} />
            ) : (
              <AllRow key={o.id} o={o} kursJual={kursJual} kursBeli={kursBeli} />
            ),
          )}
        </tbody>
      </table>
    </div>
  );
}

function TotalFooter({ sections, kursBeli }: { sections: BatchPrintSection[]; kursBeli: number }) {
  const total = sections.reduce(
    (a, s) => a + s.orders.reduce((b, o) => b + itemModalYen(o, kursBeli), 0),
    0,
  );
  return (
    <div data-block="total" style={{ paddingTop: 14 }}>
      <div
        className="flex items-baseline justify-between"
        style={{ borderTop: "2px solid #e7e0d4", paddingTop: 10 }}
      >
        <span className="text-[13px] font-extrabold text-[#431407]">Total Harga Beli</span>
        <span className="text-base font-extrabold text-[#431407]">{yen(total)}</span>
      </div>
    </div>
  );
}

const paperStyle = {
  width: PRINT_PAPER_WIDTH,
  padding: `${PRINT_PAD_TOP}px ${PRINT_PAD_SIDE}px ${PRINT_PAD_BOTTOM}px`,
} as const;

// The full single paper: captured whole for JPG, and measured for
// PDF pagination. Laid out but off-screen (same as the invoice
// print paper): html2canvas captures it directly.
export function BatchPrintPaper({
  paperRef,
  ...props
}: PaperProps & { paperRef: RefObject<HTMLDivElement | null> }) {
  return (
    <div
      aria-hidden="true"
      style={{ position: "absolute", left: -9999, top: 0, width: PRINT_PAPER_WIDTH }}
    >
      <div
        ref={paperRef}
        data-testid="batch-print-paper"
        className="paper-light bg-[#fffcf5] font-sans text-[#111827]"
        style={paperStyle}
      >
        <TitleBlock {...props} />
        {props.mode === "all" ? <ChipsBlock bd={props.bd} /> : null}
        {props.sections.map((section, i) => (
          <SectionBlock
            key={section.inv.id}
            props={props}
            section={section}
            rowStart={0}
            rowEnd={section.orders.length}
            topGap={i > 0}
          />
        ))}
        {props.mode === "3col" ? (
          <TotalFooter sections={props.sections} kursBeli={props.kursBeli} />
        ) : null}
      </div>
    </div>
  );
}

// One planned PDF page, rendered with the same blocks as the full
// paper so the two designs cannot drift apart.
export function BatchPrintPage({
  plan,
  ...props
}: PaperProps & { plan: PrintPagePlan }) {
  return (
    <div
      data-print-page
      className="paper-light bg-[#fffcf5] font-sans text-[#111827]"
      style={paperStyle}
    >
      {plan.includeTitle ? <TitleBlock {...props} /> : null}
      {plan.includeChips ? <ChipsBlock bd={props.bd} /> : null}
      {plan.segments.map((segment, i) => (
        <SectionBlock
          key={`${segment.sectionIndex}-${segment.rowStart}`}
          props={props}
          section={props.sections[segment.sectionIndex]}
          rowStart={segment.rowStart}
          rowEnd={segment.rowEnd}
          topGap={i > 0}
        />
      ))}
      {plan.includeTotal ? (
        <TotalFooter sections={props.sections} kursBeli={props.kursBeli} />
      ) : null}
    </div>
  );
}

export interface BatchPrintHeights {
  titleHeight: number;
  chipsHeight: number;
  sections: PrintSectionHeights[];
  totalHeight: number;
}

// Read the block heights the paginator packs: title, chips, each
// section's invoice head / table head / row heights, total footer.
// Gaps live inside the measured blocks (padding), so offsetHeight
// is the whole charge; the between-section gap is charged by the
// paginator itself.
export function measureBatchPrint(paper: HTMLElement): BatchPrintHeights {
  const heightOf = (selector: string) =>
    paper.querySelector<HTMLElement>(selector)?.offsetHeight ?? 0;
  const sections = [...paper.querySelectorAll<HTMLElement>("[data-section]")].map(
    (sectionEl) => ({
      invHead:
        sectionEl.querySelector<HTMLElement>('[data-block="invHead"]')?.offsetHeight ?? 0,
      thead: sectionEl.querySelector<HTMLElement>("thead")?.offsetHeight ?? 0,
      rows: [...sectionEl.querySelectorAll<HTMLElement>("tbody tr")].map(
        (tr) => tr.offsetHeight,
      ),
    }),
  );
  return {
    titleHeight: heightOf('[data-block="title"]'),
    chipsHeight: heightOf('[data-block="chips"]'),
    sections,
    totalHeight: heightOf('[data-block="total"]'),
  };
}

// Product photos are data URLs, but a just-mounted img may not be
// decoded yet when html2canvas reads it — wait for every image in
// the paper before capturing.
export async function waitForPaperImages(root: HTMLElement): Promise<void> {
  const imgs = [...root.querySelectorAll("img")];
  await Promise.all(
    imgs.map((img) =>
      img.complete ? Promise.resolve() : img.decode().catch(() => undefined),
    ),
  );
}
