import { itemModal, itemSell } from "../orders/money";
import type { Buyer, InvoiceRef, Order } from "../orders/types";
import { csvQuotedCell } from "../csv";

export interface ProfitOfInv {
  tJPY: number;
  tSell: number;
  tModal: number;
  tPK: number;
  tExtra: number;
  net: number;
  ongkirNet: number;
  orders: Order[];
}

export function profitOfInv(
  inv: InvoiceRef,
  orders: Order[],
  kursJual: number,
  kursBeli: number,
): ProfitOfInv {
  let tJPY = 0;
  let tSell = 0;
  let tModal = 0;
  let tPK = 0;
  let tExtra = 0;
  for (const o of orders) {
    const j = o.jpy || 0;
    const kb = o.kursBeli || kursBeli;
    const { sell, extra } = itemSell(o, kursJual);
    const modal = itemModal(o, kb);
    tJPY += j;
    tSell += sell;
    tModal += modal;
    tPK += sell - modal;
    tExtra += extra;
  }
  const ongkirNet =
    inv.manualPrice != null
      ? inv.manualPrice
      : (inv.ongkir || 0) + (inv.ongkir2 || 0) + (inv.ongkir3 || 0) - (inv.diskon || 0);
  return { tJPY, tSell, tModal, tPK, tExtra, net: tPK + tExtra + ongkirNet, ongkirNet, orders };
}

export interface BatchAggregate {
  invs: InvoiceRef[];
  tJPY: number;
  tSell: number;
  tModal: number;
  tPK: number;
  tNet: number;
  tExtra: number;
  tOngkir: number;
  tOngkir2: number;
  tOngkir3: number;
  tDiskon: number;
  tManualPrice: number;
  manualPriceCount: number;
  month: string;
}

export interface BatchMap {
  byBatch: Record<string, BatchAggregate>;
  batchKeys: string[];
}

export function buildBatchMap(
  invoices: InvoiceRef[],
  ordersById: Map<number, Order>,
  kursJual: number,
  kursBeli: number,
): BatchMap {
  const byBatch: Record<string, BatchAggregate> = {};
  for (const inv of invoices) {
    const bk = inv.batch || "#INV" + inv.invNo;
    if (!byBatch[bk]) {
      byBatch[bk] = {
        invs: [],
        tJPY: 0,
        tSell: 0,
        tModal: 0,
        tPK: 0,
        tNet: 0,
        tExtra: 0,
        tOngkir: 0,
        tOngkir2: 0,
        tOngkir3: 0,
        tDiskon: 0,
        tManualPrice: 0,
        manualPriceCount: 0,
        month: inv.month || "",
      };
    }
    const orders = inv.orderIds
      .map((id) => ordersById.get(id))
      .filter(Boolean) as Order[];
    const p = profitOfInv(inv, orders, kursJual, kursBeli);
    const bd = byBatch[bk];
    bd.invs.push(inv);
    bd.tJPY += p.tJPY;
    bd.tSell += p.tSell;
    bd.tModal += p.tModal;
    bd.tPK += p.tPK;
    bd.tNet += p.net;
    bd.tExtra += p.tExtra;
    if (inv.manualPrice != null) {
      bd.tManualPrice += inv.manualPrice;
      bd.manualPriceCount++;
    } else {
      bd.tOngkir += inv.ongkir || 0;
      bd.tOngkir2 += inv.ongkir2 || 0;
      bd.tOngkir3 += inv.ongkir3 || 0;
      bd.tDiskon += inv.diskon || 0;
    }
  }
  const batchKeys = Object.keys(byBatch).sort((a, b) => {
    const mA = byBatch[a].month || "";
    const mB = byBatch[b].month || "";
    if (mB !== mA) return mB.localeCompare(mA);
    return b.localeCompare(a);
  });
  return { byBatch, batchKeys };
}

export interface MonthAggregate {
  invs: InvoiceRef[];
  tJPY: number;
  tPK: number;
  tNet: number;
  batches: { key: string; net: number; invCount: number }[];
}

export function buildMonthlyAggregates(batchMap: BatchMap): Record<string, MonthAggregate> {
  const byM: Record<string, MonthAggregate> = {};
  for (const bk of batchMap.batchKeys) {
    const bd = batchMap.byBatch[bk];
    const m = bd.month || "0000-00";
    if (!byM[m]) byM[m] = { invs: [], tJPY: 0, tPK: 0, tNet: 0, batches: [] };
    byM[m].tJPY += bd.tJPY;
    byM[m].tPK += bd.tPK;
    byM[m].tNet += bd.tNet;
    byM[m].invs = byM[m].invs.concat(bd.invs);
    byM[m].batches.push({ key: bk, net: bd.tNet, invCount: bd.invs.length });
  }
  return byM;
}

const MONTHS_LONG = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

export function formatMonthKey(key: string): string {
  const parts = (key || "").split("-");
  if (parts.length !== 2) return key || "";
  const month = MONTHS_LONG[(parseInt(parts[1], 10) || 1) - 1];
  if (!month) return key;
  return `${month} ${parts[0]}`;
}

export function monthKeyOf(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}


export type OpsCurrency = "idr" | "jpy";

export interface OpsEntry {
  hc: number;
  shippingHC: number;
  subsidiOngkir: number;
  diskon: number;
  logistik: number;
  gantiRugi: number;
  biayaAdmin: number;
  legal: number;
  cur_hc: OpsCurrency;
  cur_ship: OpsCurrency;
  cur_subongkir: OpsCurrency;
  cur_logistik: OpsCurrency;
  cur_admin: OpsCurrency;
  cur_legal: OpsCurrency;
  cur_gantirugi: OpsCurrency;
  cur_diskon: OpsCurrency;
}

// OpsManager.getOps default: every field 0, every currency IDR.
export function defaultOps(): OpsEntry {
  return {
    hc: 0,
    shippingHC: 0,
    subsidiOngkir: 0,
    diskon: 0,
    logistik: 0,
    gantiRugi: 0,
    biayaAdmin: 0,
    legal: 0,
    cur_hc: "idr",
    cur_ship: "idr",
    cur_subongkir: "idr",
    cur_logistik: "idr",
    cur_admin: "idr",
    cur_legal: "idr",
    cur_gantirugi: "idr",
    cur_diskon: "idr",
  };
}

const OPS_NUM_KEYS = [
  "hc",
  "shippingHC",
  "subsidiOngkir",
  "diskon",
  "logistik",
  "gantiRugi",
  "biayaAdmin",
  "legal",
] as const;

const OPS_CUR_KEYS = [
  "cur_hc",
  "cur_ship",
  "cur_subongkir",
  "cur_logistik",
  "cur_admin",
  "cur_legal",
  "cur_gantirugi",
  "cur_diskon",
] as const;

export function normalizeOps(raw: unknown): OpsEntry {
  const out = defaultOps();
  if (raw === null || typeof raw !== "object") return out;
  const rec = raw as Record<string, unknown>;
  for (const k of OPS_NUM_KEYS) {
    const v = Number(rec[k]);
    if (Number.isFinite(v)) out[k] = v;
  }
  for (const k of OPS_CUR_KEYS) {
    if (rec[k] === "jpy" || rec[k] === "idr") out[k] = rec[k];
  }
  return out;
}

export interface OpsResult {
  totalOps: number;
  profit: number;
  fee: number;
  net: number;
}

export function buildOpsResult(ops: OpsEntry, omzet: number, isBatch: boolean): OpsResult {
  const totalOps =
    (ops.hc || 0) +
    (ops.shippingHC || 0) +
    (ops.subsidiOngkir || 0) +
    (ops.diskon || 0) +
    (ops.logistik || 0) +
    (ops.gantiRugi || 0) +
    (ops.biayaAdmin || 0) +
    (ops.legal || 0);
  const profit = omzet - totalOps;
  const fee = isBatch ? Math.round(profit * 0.15) : 0;
  return { totalOps, profit, fee, net: profit - fee };
}


export function buyerDisplayName(
  buyers: Buyer[],
  buyerId: number | null | undefined,
  fallback: string,
): string {
  if (buyerId) {
    const b = buyers.find((x) => x.id === buyerId);
    if (b) return b.name;
  }
  return fallback || "";
}

export interface MutationEntry {
  id: string;
  orderId: number | null;
  payId: number;
  source: "item" | "ongkir";
  orderCode: string;
  type: string;
  amount: number;
  date: string;
  at: string;
  note: string;
  method: string;
  actualDate: string;
  status: string;
  customerName: string;
  invId: number | null;
  invNo: number | null;
  hasProof: boolean;
}

export interface MutationLedger {
  entries: MutationEntry[];
  totalMasuk: number;
  totalKeluar: number;
}

export function buildMutationLedger(
  inv: InvoiceRef | null,
  orders: Order[],
  buyers: Buyer[],
): MutationLedger {
  const entries: MutationEntry[] = [];
  for (const o of orders) {
    for (const p of o.payments ?? []) {
      entries.push({
        id: `o${o.id}-${p.id}`,
        orderId: o.id,
        payId: p.id,
        source: "item",
        orderCode: o.code || "—",
        type: p.type || "LUNAS",
        amount: p.amount || 0,
        date: p.date || "",
        at: p.at || (p.date || "1970-01-01") + "T00:00:00",
        note: p.note || "",
        method: p.method || "",
        actualDate: p.actualDate || "",
        status: p.status || "COMPLETED",
        customerName: buyerDisplayName(buyers, o.buyerId, o.buyerName) || "—",
        invId: inv ? inv.id : null,
        invNo: inv ? inv.invNo : null,
        hasProof: !!p.hasProof,
      });
    }
  }
  for (const p of inv?.ongkirPayments ?? []) {
    entries.push({
      id: `ik${inv ? inv.id : 0}-${p.id}`,
      orderId: null,
      payId: p.id,
      source: "ongkir",
      orderCode: "Ongkir",
      type: "ONGKIR",
      amount: p.amount || 0,
      date: p.date || "",
      at: p.at || (p.date || "1970-01-01") + "T00:00:00",
      note: p.note || "",
      method: p.method || "",
      actualDate: p.actualDate || "",
      status: p.status || "COMPLETED",
      customerName: inv ? buyerDisplayName(buyers, inv.buyerId, inv.buyerName) || "—" : "—",
      invId: inv ? inv.id : null,
      invNo: inv ? inv.invNo : null,
      hasProof: false,
    });
  }
  entries.sort((a, b) => {
    if (a.at !== b.at) return a.at < b.at ? -1 : 1;
    return (a.payId || 0) - (b.payId || 0);
  });
  let totalMasuk = 0;
  let totalKeluar = 0;
  for (const e of entries) {
    if (e.amount >= 0) totalMasuk += e.amount;
    else totalKeluar += -e.amount;
  }
  return { entries, totalMasuk, totalKeluar };
}

export function buildGlobalMutationLedger(
  invoices: InvoiceRef[],
  ordersById: Map<number, Order>,
  buyers: Buyer[],
): MutationLedger {
  let allEntries: MutationEntry[] = [];
  for (const inv of invoices) {
    const orders = inv.orderIds
      .map((id) => ordersById.get(id))
      .filter(Boolean) as Order[];
    allEntries = allEntries.concat(buildMutationLedger(inv, orders, buyers).entries);
  }
  allEntries.sort((a, b) => {
    if (a.at !== b.at) return a.at < b.at ? -1 : 1;
    return (a.payId || 0) - (b.payId || 0);
  });
  let totalMasuk = 0;
  let totalKeluar = 0;
  for (const e of allEntries) {
    if (e.amount >= 0) totalMasuk += e.amount;
    else totalKeluar += -e.amount;
  }
  return { entries: allEntries, totalMasuk, totalKeluar };
}

export type MutationRangeMode = "month" | "3months" | "all";

export type MutFilter = "all" | "in" | "out" | "reversed";

export function matchMutationDirection(e: MutationEntry, filter: MutFilter): boolean {
  if (filter === "in" && e.amount < 0) return false;
  if (filter === "out" && e.amount >= 0) return false;
  if (filter === "reversed" && e.status !== "REVERSED") return false;
  return true;
}

export function mutationRangeBounds(
  mode: MutationRangeMode,
  monthOffset: number,
  now = new Date(),
): { start: Date; end: Date } | null {
  if (mode === "all") return null;
  if (mode === "3months") {
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const start = new Date(now.getFullYear(), now.getMonth() - 2, 1);
    return { start, end };
  }
  const y = now.getFullYear();
  const m = now.getMonth() + monthOffset;
  return { start: new Date(y, m, 1), end: new Date(y, m + 1, 1) };
}

export function filterEntriesByRange(
  entries: MutationEntry[],
  mode: MutationRangeMode,
  monthOffset: number,
  now = new Date(),
): MutationEntry[] {
  const bounds = mutationRangeBounds(mode, monthOffset, now);
  if (!bounds) return entries;
  return entries.filter((e) => {
    const t = e.at ? new Date(e.at) : null;
    return t !== null && !Number.isNaN(t.getTime()) && t >= bounds.start && t < bounds.end;
  });
}

// PaymentManager._mutationMonthLabel: "Juli 2026" for the active offset.
export function mutationMonthLabel(monthOffset: number, now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
  return `${MONTHS_LONG[d.getMonth()]} ${d.getFullYear()}`;
}

export function buildBatchCsv(
  batch: BatchAggregate,
  ordersById: Map<number, Order>,
  kursJual: number,
  kursBeli: number,
): string {
  const rows = [
    "Invoice,Customer,Kode,Qty,Yen,Kurs Beli,Jual (Rp),Biaya Tambahan (Rp),Modal (Rp),Profit (Rp)",
  ];
  for (const inv of batch.invs) {
    const orders = inv.orderIds
      .map((id) => ordersById.get(id))
      .filter(Boolean) as Order[];
    for (const o of orders) {
      const j = o.jpy || 0;
      const kb = o.kursBeli || kursBeli;
      const { sell, extra, qty } = itemSell(o, kursJual);
      const modal = itemModal(o, kb);
      const pk = sell + extra - modal;
      const q = csvQuotedCell;
      rows.push(
        [
          q("#INV" + inv.invNo),
          q(inv.buyerName || ""),
          q(o.code || ""),
          qty,
          j,
          kb,
          sell,
          extra,
          modal,
          pk,
        ].join(","),
      );
    }
  }
  rows.push("");
  rows.push(`"TOTAL",,,,,,,,${batch.tNet}`);
  return rows.join("\n");
}

export function buildMutationCsv(entries: MutationEntry[]): string {
  const q = csvQuotedCell;
  const rows = [
    "Customer,Invoice,Tanggal Input,Waktu Input,Waktu Pembayaran,Item,Tipe,Metode,Jumlah,Status,Catatan",
  ];
  for (const e of entries) {
    const d = e.at ? new Date(e.at) : null;
    const dateInput = d ? d.toLocaleDateString("id-ID") : "";
    const timeInput = d
      ? d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })
      : "";
    rows.push(
      [
        q(e.customerName),
        q(e.invNo),
        q(dateInput),
        q(timeInput),
        q(e.actualDate),
        q(e.orderCode),
        q(e.type),
        q(e.method),
        e.amount,
        q(e.status),
        q(e.note),
      ].join(","),
    );
  }
  return rows.join("\n");
}

// exportMutationCSV filename: the active range as a slug.
export function mutationCsvFilename(
  mode: MutationRangeMode,
  monthOffset: number,
  now = new Date(),
): string {
  if (mode === "all") return "mutasi-semua.csv";
  if (mode === "3months")
    return `mutasi-3bulan-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}.csv`;
  return `mutasi-${mutationMonthLabel(monthOffset, now).toLowerCase().replace(" ", "-")}.csv`;
}
