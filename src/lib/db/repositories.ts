import type { JastipDatabase } from "./index";
import type { LegacyBuyer, LegacyOrder, LegacyProduct, LegacyTrashEntry } from "./types";
import type {
  AppSettings,
  Buyer,
  InvoiceFolder,
  InvoiceRef,
  MetaRecord,
  Order,
  Product,
} from "../orders/types";
import { DEFAULT_META } from "../orders/types";

// Data access goes through these interfaces with the Dexie client
// injected, never through a global database instance.
//
// Image split (mirrors the old Storage.saveOrder): order records are
// stored LEAN (img: '') and the photo lives in the images store keyed
// by order id; product photos are keyed 'prod-<id>'; payment proofs
// are keyed 'pay-<orderId>-<paymentId>'.

function num(v: unknown, fallback = 0): number {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? n : fallback;
}

function str(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

export function normalizeOrder(raw: LegacyOrder): Order {
  const r = raw as Record<string, unknown>;
  return {
    id: num(r.id),
    code: str(r.code),
    name: str(r.name),
    buyerId: r.buyerId == null ? null : num(r.buyerId),
    buyerName: str(r.buyerName),
    buyerCity: str(r.buyerCity),
    reseller: str(r.reseller),
    productId: r.productId == null ? null : num(r.productId),
    qty: num(r.qty, 1),
    jpy: num(r.jpy),
    idr: num(r.idr),
    currency: r.currency === "idr" ? "idr" : "jpy",
    kursJualCustom: num(r.kursJualCustom),
    kursBeli: num(r.kursBeli),
    hargaBeli: num(r.hargaBeli),
    diskonModal: num(r.diskonModal),
    extraFeeJpy: num(r.extraFeeJpy),
    extraFeeIdr: num(r.extraFeeIdr),
    extraFeeCurrency: r.extraFeeCurrency === "idr" ? "idr" : "jpy",
    weight: num(r.weight),
    status: (r.status as Order["status"]) ?? "ORDERED",
    date: str(r.date),
    note: str(r.note),
    invNo: r.invNo == null ? null : num(r.invNo),
    batch: r.batch == null ? null : str(r.batch),
    payments: Array.isArray(r.payments)
      ? (r.payments as Record<string, unknown>[]).map((p) => ({
          id: num(p.id),
          amount: num(p.amount),
          type: (p.type as Order["payments"][number]["type"]) ?? "DP",
          date: str(p.date),
          note: str(p.note),
          method: str(p.method),
          actualDate: str(p.actualDate),
          status: (p.status as "COMPLETED" | "REVERSED" | undefined) ?? "COMPLETED",
          at: str(p.at),
          hasProof: Boolean(p.hasProof),
        }))
      : [],
    statusLog: Array.isArray(r.statusLog)
      ? (r.statusLog as Record<string, unknown>[]).map((s) => ({
          status: (s.status as Order["statusLog"][number]["status"]) ?? "ORDERED",
          at: str(s.at),
          note: str(s.note),
        }))
      : [],
    img: str(r.img),
    _archived: Boolean(r._archived),
    archived: Boolean(r.archived),
    archivedAt: str(r.archivedAt) || undefined,
    updatedAt: str(r.updatedAt) || undefined,
  };
}

export function normalizeBuyer(raw: Record<string, unknown>): Buyer {
  const log = Array.isArray(raw.changeLog)
    ? (raw.changeLog as Record<string, unknown>[])
        .filter((e) => e && typeof e === "object")
        .map((e) => ({ field: str(e.field), at: str(e.at) }))
    : [];
  return {
    id: num(raw.id),
    name: str(raw.name),
    city: str(raw.city),
    wa: str(raw.wa),
    note: str(raw.note),
    custId: str(raw.custId),
    createdDate: str(raw.createdDate),
    changeLog: log,
  };
}

export function normalizeProduct(raw: Record<string, unknown>): Product {
  return {
    id: num(raw.id),
    code: str(raw.code),
    name: str(raw.name),
    currency: raw.currency === "idr" ? "idr" : "jpy",
    jpy: num(raw.jpy),
    idr: num(raw.idr),
    hargaBeli: num(raw.hargaBeli),
    kursBeli: num(raw.kursBeli),
    weight: num(raw.weight),
    note: str(raw.note),
    img: str(raw.img),
    kursJual: raw.kursJual == null ? undefined : num(raw.kursJual),
  };
}

export function normalizeInvoice(raw: Record<string, unknown>): InvoiceRef {
  return {
    id: num(raw.id),
    invNo: num(raw.invNo),
    buyerId: num(raw.buyerId),
    buyerName: str(raw.buyerName),
    buyerCity: str(raw.buyerCity),
    kursJual: num(raw.kursJual, 130),
    ongkir: num(raw.ongkir),
    ongkir2: num(raw.ongkir2),
    ongkir3: num(raw.ongkir3),
    manualPrice: raw.manualPrice == null ? null : num(raw.manualPrice),
    diskon: num(raw.diskon),
    batch: str(raw.batch),
    month: str(raw.month),
    date: str(raw.date),
    note: str(raw.note),
    orderIds: Array.isArray(raw.orderIds) ? (raw.orderIds as unknown[]).map((x) => num(x)) : [],
    ongkirPayments: Array.isArray(raw.ongkirPayments)
      ? (raw.ongkirPayments as Record<string, unknown>[]).map((p) => ({
          id: num(p.id),
          amount: num(p.amount),
          date: str(p.date),
          note: str(p.note),
          status: str(p.status),
          at: str(p.at),
        }))
      : undefined,
    folderId:
      raw.folderId == null ? null : num(raw.folderId) || null,
    merged: Boolean(raw.merged),
    mergedInto: raw.mergedInto == null ? undefined : num(raw.mergedInto),
    mergedAt: str(raw.mergedAt) || undefined,
    frozen: Boolean(raw.frozen),
    frozenAt: str(raw.frozenAt) || undefined,
    frozenItems: Array.isArray(raw.frozenItems)
      ? (raw.frozenItems as Record<string, unknown>[]).map((f) => ({
          id: num(f.id),
          status: (f.status as Order["status"]) ?? "ORDERED",
        }))
      : undefined,
  };
}

export function normalizeFolder(raw: Record<string, unknown>): InvoiceFolder {
  return {
    id: num(raw.id),
    name: str(raw.name),
    createdAt: str(raw.createdAt),
  };
}

export function normalizeMeta(raw: Record<string, unknown> | undefined): MetaRecord {
  const settings = (raw?.settings ?? {}) as Record<string, unknown>;
  const stamp = raw?.settingsUpdatedAt;
  return {
    ...DEFAULT_META,
    ...(raw as object),
    settingsUpdatedAt:
      typeof stamp === "string" && !Number.isNaN(Date.parse(stamp))
        ? stamp
        : undefined,
    settings: {
      ...DEFAULT_META.settings,
      ...(settings as object),
      lastBackup:
        typeof settings.lastBackup === "string" ? settings.lastBackup : null,
      halamanAwal: settings.halamanAwal === "beranda" ? "beranda" : "toko",
      tourBerandaSeen: settings.tourBerandaSeen === true,
      orderSort: (
        ["updated-desc", "updated-asc", "status", "date-desc"] as const
      ).includes(settings.orderSort as never)
        ? (settings.orderSort as AppSettings["orderSort"])
        : "updated-desc",
      // Old backups predate the field: anything but "3col" is the
      // full-table default.
      batchPrintMode: settings.batchPrintMode === "3col" ? "3col" : "all",
    },
  } as MetaRecord;
}

export interface OrderRepository {
  count(): Promise<number>;
  listAll(): Promise<Order[]>;
  // Archived orders (flag-based, v0.11.0). No Dexie index: IndexedDB
  // keys cannot be booleans, so this filters the full table in
  // memory — the same pattern the list screens already use.
  listArchived(): Promise<Order[]>;
  get(id: number): Promise<Order | undefined>;
  put(order: Order): Promise<void>;
  putMany(orders: Order[]): Promise<void>;
  deleteRecordOnly(id: number): Promise<void>;
  deleteRecord(id: number): Promise<void>;
  clear(): Promise<void>;
}

export class DexieOrderRepository implements OrderRepository {
  constructor(private readonly db: JastipDatabase) {}

  count(): Promise<number> {
    return this.db.orders.count();
  }

  async listAll(): Promise<Order[]> {
    return (await this.db.orders.toArray()).map(normalizeOrder);
  }

  async listArchived(): Promise<Order[]> {
    return (await this.listAll()).filter((o) => o.archived);
  }

  async get(id: number): Promise<Order | undefined> {
    const raw = await this.db.orders.get(id);
    return raw ? normalizeOrder(raw) : undefined;
  }

  async put(order: Order): Promise<void> {
    const img = order.img || "";
    const lean = { ...order, img: "" } as unknown as LegacyOrder;
    if (img) {
      await this.db.transaction("rw", [this.db.orders, this.db.images], async () => {
        await this.db.orders.put(lean);
        await this.db.images.put(img, order.id);
      });
    } else {
      await this.db.orders.put(lean);
    }
  }

  async putMany(orders: Order[]): Promise<void> {
    await this.db.orders.bulkPut(
      orders.map((o) => ({ ...o, img: "" }) as unknown as LegacyOrder),
    );
  }

  async deleteRecordOnly(id: number): Promise<void> {
    await this.db.orders.delete(id);
  }

  async deleteRecord(id: number): Promise<void> {
    const order = await this.get(id);
    await this.db.transaction("rw", [this.db.orders, this.db.images], async () => {
      await this.db.orders.delete(id);
      await this.db.images.delete(id);
      if (order) {
        for (const p of order.payments ?? []) {
          await this.db.images.delete(`pay-${id}-${p.id}`);
        }
      }
    });
  }

  async clear(): Promise<void> {
    await this.db.orders.clear();
  }
}

export interface BuyerRepository {
  listAll(): Promise<Buyer[]>;
  put(buyer: Buyer): Promise<void>;
  putMany(buyers: Buyer[]): Promise<void>;
  delete(id: number): Promise<void>;
  clear(): Promise<void>;
}

export class DexieBuyerRepository implements BuyerRepository {
  constructor(private readonly db: JastipDatabase) {}

  async listAll(): Promise<Buyer[]> {
    return (await this.db.buyers.toArray()).map((r) =>
      normalizeBuyer(r as Record<string, unknown>),
    );
  }

  async put(buyer: Buyer): Promise<void> {
    await this.db.buyers.put(buyer as unknown as LegacyBuyer);
  }

  async putMany(buyers: Buyer[]): Promise<void> {
    await this.db.buyers.bulkPut(buyers as unknown as LegacyBuyer[]);
  }

  async delete(id: number): Promise<void> {
    await this.db.buyers.delete(id);
  }

  async clear(): Promise<void> {
    await this.db.buyers.clear();
  }
}

export interface ProductRepository {
  listAll(): Promise<Product[]>;
  get(id: number): Promise<Product | undefined>;
  put(product: Product): Promise<void>;
  putMany(products: Product[]): Promise<void>;
  delete(id: number): Promise<void>;
  clear(): Promise<void>;
}

export class DexieProductRepository implements ProductRepository {
  constructor(private readonly db: JastipDatabase) {}

  async listAll(): Promise<Product[]> {
    return (await this.db.products.toArray()).map((r) =>
      normalizeProduct(r as Record<string, unknown>),
    );
  }

  async get(id: number): Promise<Product | undefined> {
    const raw = await this.db.products.get(id);
    return raw ? normalizeProduct(raw as unknown as Record<string, unknown>) : undefined;
  }

  async put(product: Product): Promise<void> {
    await this.db.products.put(product as unknown as LegacyProduct);
  }

  async putMany(products: Product[]): Promise<void> {
    await this.db.products.bulkPut(products as unknown as LegacyProduct[]);
  }

  async delete(id: number): Promise<void> {
    await this.db.products.delete(id);
  }

  async clear(): Promise<void> {
    await this.db.products.clear();
  }
}

export interface InvoiceRepository {
  listAll(): Promise<InvoiceRef[]>;
  put(invoice: InvoiceRef): Promise<void>;
  putMany(invoices: InvoiceRef[]): Promise<void>;
  deleteRecord(id: number): Promise<void>;
  clear(): Promise<void>;
}

export class DexieInvoiceRepository implements InvoiceRepository {
  constructor(private readonly db: JastipDatabase) {}

  async listAll(): Promise<InvoiceRef[]> {
    return (await this.db.invoices.toArray()).map((r) =>
      normalizeInvoice(r as Record<string, unknown>),
    );
  }

  async put(invoice: InvoiceRef): Promise<void> {
    await this.db.invoices.put(invoice as unknown as Record<string, unknown>);
  }

  async putMany(invoices: InvoiceRef[]): Promise<void> {
    await this.db.invoices.bulkPut(
      invoices as unknown as Record<string, unknown>[],
    );
  }

  async deleteRecord(id: number): Promise<void> {
    await this.db.invoices.delete(id);
  }

  async clear(): Promise<void> {
    await this.db.invoices.clear();
  }
}

export interface MetaRepository {
  lastBackupAt(): Promise<string | null>;
  getMeta(): Promise<MetaRecord>;
  putMeta(meta: MetaRecord): Promise<void>;
}

export class DexieMetaRepository implements MetaRepository {
  constructor(private readonly db: JastipDatabase) {}

  // The old app stores the whole meta object under the key "meta";
  // settings.lastBackup is the ISO timestamp of the last backup.
  async lastBackupAt(): Promise<string | null> {
    const meta = await this.db.meta.get("meta");
    const settings = meta?.settings as { lastBackup?: unknown } | undefined;
    return typeof settings?.lastBackup === "string" ? settings.lastBackup : null;
  }

  async getMeta(): Promise<MetaRecord> {
    const raw = await this.db.meta.get("meta");
    return normalizeMeta(raw as Record<string, unknown> | undefined);
  }

  async putMeta(meta: MetaRecord): Promise<void> {
    await this.db.meta.put(meta as unknown as Record<string, unknown>, "meta");
  }
}

export interface TrashRepository {
  count(): Promise<number>;
  listAll(): Promise<LegacyTrashEntry[]>;
  get(id: string): Promise<LegacyTrashEntry | undefined>;
  put(entry: LegacyTrashEntry): Promise<void>;
  delete(id: string): Promise<void>;
  clear(): Promise<void>;
}

// One invoice folder: name + creation time; membership lives on the
// invoice's folderId (old FolderManager).
export interface FoldersRepository {
  listAll(): Promise<InvoiceFolder[]>;
  put(folder: InvoiceFolder): Promise<void>;
  delete(id: number): Promise<void>;
  clear(): Promise<void>;
}

export class DexieTrashRepository implements TrashRepository {
  constructor(private readonly db: JastipDatabase) {}

  count(): Promise<number> {
    return this.db.trash.count();
  }

  listAll(): Promise<LegacyTrashEntry[]> {
    return this.db.trash.toArray();
  }

  async get(id: string): Promise<LegacyTrashEntry | undefined> {
    return this.db.trash.get(id);
  }

  async put(entry: LegacyTrashEntry): Promise<void> {
    await this.db.trash.put(entry);
  }

  async delete(id: string): Promise<void> {
    await this.db.trash.delete(id);
  }

  async clear(): Promise<void> {
    await this.db.trash.clear();
  }
}

export class DexieFoldersRepository implements FoldersRepository {
  constructor(private readonly db: JastipDatabase) {}

  async listAll(): Promise<InvoiceFolder[]> {
    const rows = await this.db.folders.toArray();
    return rows.map((r) => ({
      id: num(r.id),
      name: str(r.name),
      createdAt: str(r.createdAt),
    }));
  }

  async put(folder: InvoiceFolder): Promise<void> {
    await this.db.folders.put(folder as unknown as Record<string, unknown>);
  }

  async delete(id: number): Promise<void> {
    await this.db.folders.delete(id);
  }

  async clear(): Promise<void> {
    await this.db.folders.clear();
  }
}

export interface ImageRepository {
  get(key: string | number): Promise<string>;
  put(key: string | number, dataUrl: string): Promise<void>;
  delete(key: string | number): Promise<void>;
  clear(): Promise<void>;
  // Total stored bytes, counting each base64 value at 0.75 byte per
  // char (the old Storage.getStorageInfo estimate).
  totalBytes(): Promise<number>;
}

export function proofKey(orderId: number, payId: number): string {
  return `pay-${orderId}-${payId}`;
}

export class DexieImageRepository implements ImageRepository {
  constructor(private readonly db: JastipDatabase) {}

  async get(key: string | number): Promise<string> {
    return (await this.db.images.get(key)) ?? "";
  }

  async put(key: string | number, dataUrl: string): Promise<void> {
    if (dataUrl) await this.db.images.put(dataUrl, key);
  }

  async delete(key: string | number): Promise<void> {
    await this.db.images.delete(key);
  }

  async clear(): Promise<void> {
    await this.db.images.clear();
  }

  async totalBytes(): Promise<number> {
    const values = await this.db.images.toArray();
    return values.reduce(
      (sum, v) => sum + (typeof v === "string" ? Math.ceil(v.length * 0.75) : 0),
      0,
    );
  }
}
