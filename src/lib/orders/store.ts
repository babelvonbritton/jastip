// Business logic for the Beranda slice: loading (with the old app's
// trim-to-recent rules), saveOrder, payments, delete-to-trash,
// bulk status, and legacy ZIP export. Pure orchestration over the
// repositories — no DOM, no React — so it is unit-testable with
// fake-indexeddb.

import type { JastipDatabase } from "../db/index";
import {
  DexieBuyerRepository,
  DexieFoldersRepository,
  DexieImageRepository,
  DexieInvoiceRepository,
  DexieMetaRepository,
  DexieOrderRepository,
  DexieProductRepository,
  DexieTrashRepository,
  normalizeBuyer,
  normalizeFolder,
  normalizeInvoice,
  normalizeOrder,
  normalizeProduct,
  proofKey,
  type BuyerRepository,
  type FoldersRepository,
  type ImageRepository,
  type InvoiceRepository,
  type MetaRepository,
  type OrderRepository,
  type ProductRepository,
  type TrashRepository,
} from "../db/repositories";
import type {
  LegacyBackupData,
  LegacyOrder,
  LegacyProduct,
  LegacyTrashEntry,
} from "../db/types";
import { buildLegacyBackup, parseLegacyBackup } from "../backup/legacy";
import {
  failProgress,
  finishProgress,
  hideProgress,
  showProgress,
  updateProgress,
} from "../progress";
import {
  legacyArray,
  summarizeBackup,
  type BackupSummary,
  type RestoreResult,
} from "../backup/restore";
import { dbOpenCode, loadErrorCode, type ErrorCode } from "../errors/codes";
import {
  DexieErrorLogRepository,
  reportError as reportErrorToLog,
  type ErrorLogEntry,
  type ErrorLogRepository,
} from "../errors/log";
import type { OpsEntry } from "../omzet/profit";
import type {
  AppSettings,
  Buyer,
  InvoiceFolder,
  InvoiceRef,
  MetaRecord,
  Order,
  OrderStatus,
  Payment,
  Product,
} from "./types";
import { buildFullCsv } from "./csv";
import {
  DexieActivityRepository,
  shortName,
  type ActivityEntry,
  type ActivityKind,
  type ActivityRefType,
  type ActivityRepository,
} from "../activity";
import { invoiceTotals } from "../invoices/totals";
import { STATUS_LABELS } from "./types";
import { freezeOrderKurs, freezeOrdersKurs, isLunas, itemSell, recentCutoff, rp, todayLocal } from "./money";
import { trimToRecent } from "./filters";
import { syncEngine } from "../sync/engine";
import { PREF_KEYS } from "../sync/types";
import {
  archiveCutoff,
  archivableOrders,
  ordersBefore,
  photoCleanupCutoff,
} from "../archive";
import {
  buildTransferZip,
  dataUrlToBytes,
  imageFilenameFor,
  parseTransferFile,
  TransferError,
  type CustomerRecord,
  type ParsedTransferFile,
  type ProductRecord,
  type TransferKind,
} from "../export-import/format";
import {
  planCustomerImport,
  planProductImport,
  type FieldDiff,
  type ImportChoice,
} from "../export-import/merge";

export type { FieldDiff, ImportChoice, TransferKind };

// Result of a Customer/Produk export, for the success summary.
export interface TransferExportResult {
  blob: Blob;
  filename: string;
  count: number;
  failed: number;
  sizeBytes: number;
}

// One import conflict as the UI shows it: identity key, card title,
// and the differing fields (mine vs file).
export interface ImportConflictView {
  key: string;
  title: string;
  diffs: FieldDiff[];
}

// A validated import file awaiting the user's decisions; nothing in
// the database has changed yet. records/images ride along so apply
// needs no second file read.
export interface ImportPreview {
  kind: TransferKind;
  fileName: string;
  source: ParsedTransferFile["source"];
  total: number;
  newCount: number;
  identicalCount: number;
  conflicts: ImportConflictView[];
  records: CustomerRecord[] | ProductRecord[];
  images: Map<string, string>;
}

// Counts for the import success summary.
export interface ImportSummary {
  added: number;
  updated: number;
  skipped: number;
}

export interface OrdersData {
  activity: ActivityEntry[];
  orders: Order[];
  buyers: Buyer[];
  products: Product[];
  invoices: InvoiceRef[];
  folders: InvoiceFolder[];
  meta: MetaRecord;
  trashCount: number;
}

// One photo-cleanup target from scanOldPhotos: the order id, whether
// its own photo exists, and the payment ids whose proofs exist.
export interface OldPhotoTarget {
  orderId: number;
  hasOwnPhoto: boolean;
  proofPayIds: number[];
}

// Result of scanOldPhotos (old _scanOldPhotos): the targets plus the
// counts shown in the confirm dialog. The scan result is what
// cleanupOldPhotos executes, so the confirmed numbers are exactly
// the executed numbers.
export interface OldPhotoScan {
  targets: OldPhotoTarget[];
  orderPhotoCount: number;
  proofPhotoCount: number;
  cutoff: string;
}

// Invoice form input (old modal-new-invoice fields). manualPrice is
// already converted to IDR by the form (¥ x kursJual when the ¥
// switch is active); null means "no harga khusus".
export interface SaveInvoiceInput {
  buyerId: number;
  orderIds: number[];
  manualPrice: number | null;
  ongkir: number;
  ongkir2: number;
  ongkir3: number;
  diskon: number;
  batch: string;
  month: string;
  note: string;
}

export interface SaveOrderInput {
  editId: number | null;
  buyerId: number | null;
  buyerPickerValue: string;
  buyerName: string;
  buyerCity: string;
  code: string;
  priceCurrency: "jpy" | "idr";
  priceInput: number;
  qty: number;
  kursJualCustom: number;
  kursBeli: number;
  hargaBeliInput: number;
  hargaBeliCurrency: "jpy" | "idr";
  diskonModal: number;
  extraFeeCurrency: "jpy" | "idr";
  extraFeeInput: number;
  weight: number;
  reseller: string;
  status: OrderStatus;
  date: string;
  invNo: number | null;
  note: string;
  img: string;
  photoDeleted: boolean;
  dibayar: number;
  prevPaid: number;
  productId: number | null;
}

// Buyer form input (old buyer modal fields).
export interface SaveBuyerInput {
  editId: number | null;
  name: string;
  city: string;
  wa: string;
  note: string;
}

export type SaveBuyerResult =
  | { ok: true; buyer: Buyer }
  | { ok: false; reason: "duplicate" | "empty" | "not-found" };

// Product form input (old product modal fields). jpy/idr arrive
// already split by the modal (splitProductPrice); imgB64 is a new
// photo data URL (undefined = unchanged), imgDeleted marks the
// existing photo for removal.
export interface SaveProductInput {
  editId: number | null;
  code: string;
  currency: "jpy" | "idr";
  jpy: number;
  idr: number;
  hargaBeli: number;
  weight: number;
  kursJual: number;
  note: string;
  imgB64?: string;
  imgDeleted: boolean;
}

export type SaveProductResult =
  | { ok: true; product: Product }
  | { ok: false; reason: "empty" | "not-found" };

// Change-log field labels, in the old app's order.
const BUYER_CHANGE_FIELDS: { key: "name" | "city" | "wa" | "note"; label: string }[] = [
  { key: "name", label: "Nama" },
  { key: "city", label: "Kota" },
  { key: "wa", label: "WhatsApp" },
  { key: "note", label: "Catatan" },
];

export interface AddPaymentInput {
  amount: number;
  type: "DP" | "LUNAS" | "PELUNASAN" | "REFUND";
  date: string;
  note: string;
  method: string;
}

const TRASH_RETENTION_DAYS = 7;

function custIdFor(id: number, d = new Date()): string {
  const ds = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return `CUST-${ds}-${String(id).padStart(3, "0")}`;
}

// A user-facing validation failure (empty name, duplicate buyer):
// the UI toasts its message, and it is NOT a system error, so the
// error log never records one. Anything else a store method throws
// is a system failure and gets logged with its code.
export class UserError extends Error {
  readonly userFacing = true;
}

// Marks an error already recorded by an inner guard, so a nested
// guard (e.g. the ZIP build inside the export) does not log the
// same failure twice under two codes. The global window handlers
// check the same mark before logging an uncaught error.
const REPORTED = Symbol("jastip-error-reported");

export function errorAlreadyReported(err: unknown): boolean {
  return !!err && typeof err === "object" && REPORTED in err;
}

export class OrdersStore {
  // Set by create() so multi-table writes (import apply) can run in
  // one Dexie transaction; repository-only construction still works,
  // just without the transaction wrapper.
  private db?: JastipDatabase;

  constructor(
    private readonly ordersRepo: OrderRepository,
    private readonly buyersRepo: BuyerRepository,
    private readonly productsRepo: ProductRepository,
    private readonly invoicesRepo: InvoiceRepository,
    private readonly metaRepo: MetaRepository,
    private readonly trashRepo: TrashRepository,
    private readonly imagesRepo: ImageRepository,
    private readonly errorsRepo: ErrorLogRepository,
    private readonly foldersRepo: FoldersRepository,
    private readonly activityRepo: ActivityRepository,
  ) {}

  static create(db: JastipDatabase): OrdersStore {
    const store = new OrdersStore(
      new DexieOrderRepository(db),
      new DexieBuyerRepository(db),
      new DexieProductRepository(db),
      new DexieInvoiceRepository(db),
      new DexieMetaRepository(db),
      new DexieTrashRepository(db),
      new DexieImageRepository(db),
      new DexieErrorLogRepository(db),
      new DexieFoldersRepository(db),
      new DexieActivityRepository(db),
    );
    store.db = db;
    return store;
  }

  // Single write path for order mutations (v1.3.2): stamps
  // updatedAt so the list can sort latest-updated first. Migration
  // backfills and backup import deliberately bypass this and call
  // the repository directly, preserving the recorded timestamps.
  private async putOrder(order: Order): Promise<void> {
    order.updatedAt = new Date().toISOString();
    await this.ordersRepo.put(order);
  }

  private async putOrders(orders: Order[]): Promise<void> {
    const now = new Date().toISOString();
    for (const order of orders) order.updatedAt = now;
    await this.ordersRepo.putMany(orders);
  }

  // Read-only enforcement, store layer: every shop-data mutation
  // refuses while the account is Hanya Lihat, whatever UI path
  // reached it. Export/print/preferences stay open.
  private assertWritable(): void {
    if (syncEngine.isReadOnly()) {
      throw new UserError("Mode hanya lihat: perubahan tidak diizinkan.");
    }
  }

  // Runs fn, logging any non-validation failure with its code and
  // operation before rethrowing. The caller still sees the original
  // error; the log write itself never throws.
  // Runs fn with the blocking progress overlay live: any failure
  // leaves the overlay on the error state (with Tutup) instead of
  // stuck on a running step. The inner method owns show/update and
  // its own finish/hide on success; this only covers the failure.
  private async withProgress<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      failProgress(
        err instanceof Error ? err.message : "Terjadi kesalahan.",
      );
      throw err;
    }
  }

  private async guarded<T>(
    code: ErrorCode | ((err: unknown) => ErrorCode),
    operation: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (
        !(err instanceof UserError) &&
        !(err && typeof err === "object" && REPORTED in err)
      ) {
        (err as Record<symbol, boolean>)[REPORTED] = true;
        // Awaited on purpose: the entry must be durable before the
        // failure propagates, or a UI refresh racing the write (e.g.
        // the Log Error section reloading after a failed restore)
        // would show an empty log for a failure that did happen.
        const detail = (err as { detail?: unknown } | null)?.detail;
        await reportErrorToLog(
          this.errorsRepo,
          typeof code === "function" ? code(err) : code,
          operation,
          err,
          typeof detail === "string" ? detail : undefined,
        );
      }
      throw err;
    }
  }

  // Records a failure from outside the guarded methods (global
  // window error / unhandledrejection handlers, restore UI). The
  // DB-open code mapping from the old app lives in codes.ts.
  reportError(code: ErrorCode, operation: string, error?: unknown): void {
    void reportErrorToLog(this.errorsRepo, code, operation, error);
  }

  reportDbOpenError(error: unknown): void {
    void reportErrorToLog(this.errorsRepo, dbOpenCode(error), "db.open", error);
  }

  listErrorLog(): Promise<ErrorLogEntry[]> {
    return this.errorsRepo.list();
  }

  clearErrorLog(): Promise<void> {
    return this.errorsRepo.clear();
  }

  // Activity diary write (v1.3.0): never throws — a failing diary
  // must not break the shop operation it describes.
  private async logActivity(
    kind: ActivityKind,
    text: string,
    refType?: ActivityRefType,
    refId?: number | string,
  ): Promise<void> {
    try {
      await this.activityRepo.add({
        at: new Date().toISOString(),
        kind,
        text,
        refType,
        refId,
      });
    } catch {
      // The diary itself failed; the operation already succeeded.
    }
  }

  listActivity(): Promise<ActivityEntry[]> {
    return this.activityRepo.list();
  }

  // Load with the old app's rules: trim the in-memory orders to the
  // recent window (invoices are never trimmed). A fresh database
  // starts empty — there is no starter data.
  // A load failure is logged (db.load) with the DB-open code mapping.
  async load(): Promise<OrdersData> {
    return this.guarded(loadErrorCode, "db.load", () => this.loadInner());
  }

  private async loadInner(): Promise<OrdersData> {
    // App-open retention purge for the activity diary (7 days / 50).
    await this.activityRepo.purge().catch(() => undefined);
    const [orders, buyers, products, invoices, folders, meta, trashCount, activity] = await Promise.all([
      this.ordersRepo.listAll(),
      this.buyersRepo.listAll(),
      this.productsRepo.listAll(),
      this.invoicesRepo.listAll(),
      this.foldersRepo.listAll(),
      this.metaRepo.getMeta(),
      this.trashRepo.count(),
      this.activityRepo.list(),
    ]);
    // Kurs freeze (v1.0.1): stamp the current Settings kurs onto any
    // order that lacks a stored one, once, and persist it — after this
    // no order follows a later Settings change. Runs on the full
    // table, not the trimmed in-memory list.
    const frozen = freezeOrdersKurs(
      orders,
      meta.settings.kursJual || 130,
      meta.settings.kursBeli || 125,
    );
    if (frozen.changed.length > 0) await this.ordersRepo.putMany(frozen.changed);
    return {
      activity,
      orders: trimToRecent(frozen.orders, invoices, recentCutoff(6)),
      buyers,
      products,
      invoices,
      folders,
      meta,
      trashCount,
    };
  }

  // Full, untrimmed data for backup export (the old loadAllOrders()).
  async loadFull(): Promise<OrdersData> {
    const [orders, buyers, products, invoices, folders, meta, trashCount, activity] = await Promise.all([
      this.ordersRepo.listAll(),
      this.buyersRepo.listAll(),
      this.productsRepo.listAll(),
      this.invoicesRepo.listAll(),
      this.foldersRepo.listAll(),
      this.metaRepo.getMeta(),
      this.trashRepo.count(),
      this.activityRepo.list(),
    ]);
    // Same one-time kurs freeze as load(): an export must carry the
    // frozen kurs, even when loadFull runs without a prior load().
    const frozen = freezeOrdersKurs(
      orders,
      meta.settings.kursJual || 130,
      meta.settings.kursBeli || 125,
    );
    if (frozen.changed.length > 0) await this.ordersRepo.putMany(frozen.changed);
    return { activity, orders: frozen.orders, buyers, products, invoices, folders, meta, trashCount };
  }

  async getOrderImage(orderId: number): Promise<string> {
    return this.imagesRepo.get(orderId);
  }

  // Product photo for the order-form autocomplete preview (key
  // 'prod-<id>', same split as the old Storage.getImage).
  async getProductImage(productId: number): Promise<string> {
    return this.imagesRepo.get(`prod-${productId}`);
  }

  async getPaymentProof(orderId: number, payId: number): Promise<string> {
    return this.imagesRepo.get(proofKey(orderId, payId));
  }

  // Orders for a trashed invoice's detail peek (the snapshot only
  // carries orderIds; the orders themselves still exist, unlinked).
  async getOrdersByIds(ids: number[]): Promise<Order[]> {
    const out: Order[] = [];
    for (const id of ids) {
      const o = await this.ordersRepo.get(id);
      if (o) out.push(o);
    }
    return out;
  }

  // Shop settings (kurs defaults) for the trash detail peek's price
  // math — the snapshots carry kursJualCustom, not the global kurs.
  async getSettings(): Promise<AppSettings> {
    return (await this.metaRepo.getMeta()).settings;
  }

  // The old OrderManager.saveOrder(), ported verbatim in behavior:
  // buyer-name validation, price/extra-fee currency conversion, hargaBeli
  // resolution, invNo reconciliation, product/buyer auto-create, Dibayar
  // handling, photo deletion. Returns warnings (e.g. invoice not found)
  // for the UI to toast.
  async saveOrder(input: SaveOrderInput): Promise<{ order: Order; warnings: string[] }> {
    this.assertWritable();
    return this.guarded("O01", "order.save", () => this.saveOrderInner(input));
  }

  private async saveOrderInner(input: SaveOrderInput): Promise<{ order: Order; warnings: string[] }> {
    const warnings: string[] = [];
    const buyerName = input.buyerName.trim();
    if (!buyerName) throw new UserError("Nama customer wajib diisi!");
    const [orders, buyers, products, invoices, meta] = await Promise.all([
      this.ordersRepo.listAll(),
      this.buyersRepo.listAll(),
      this.productsRepo.listAll(),
      this.invoicesRepo.listAll(),
      this.metaRepo.getMeta(),
    ]);
    const kj = meta.settings.kursJual || 130;
    // Kurs freeze (v1.0.1): the kurs an order is saved with is final.
    // A new order with an empty kurs field takes the current Settings
    // default; an edit with an empty field keeps the order's previous
    // stored kurs — it must never silently pick up a changed default.
    const prev = input.editId != null ? orders.find((x) => x.id === input.editId) : undefined;
    const prevKursJual = prev?.kursJualCustom ?? 0;
    const kjCustom =
      input.kursJualCustom > 0
        ? input.kursJualCustom
        : prevKursJual > 0
          ? prevKursJual
          : kj;
    const kb = input.kursBeli || prev?.kursBeli || meta.settings.kursBeli || 125;
    const kjEff = kjCustom;
    const qty = Math.max(1, Math.round(input.qty || 1));
    const codeVal = input.code.trim();

    // Harga: IDR mode converts to JPY via the effective kurs.
    const jpyVal = input.priceCurrency === "idr" ? (kjEff > 0 ? Math.round(input.priceInput / kjEff) : 0) : input.priceInput;
    const idrVal = input.priceCurrency === "idr" ? input.priceInput : 0;
    // Shipping JP-ID: same pattern as the price.
    const extraFeeJpyVal = input.extraFeeCurrency === "idr" ? (kjEff > 0 ? Math.round(input.extraFeeInput / kjEff) : 0) : input.extraFeeInput;
    const extraFeeIdrVal = input.extraFeeCurrency === "idr" ? input.extraFeeInput : 0;

    // Harga beli: explicit input wins (¥ x kurs beli, or Rp as-is). With
    // no input, a product linked by id AND code yields 0 — the old code
    // only falls back to the catalog-by-code hargaBeli when nothing is
    // linked. (The suggestion picker normally pre-fills the input, so
    // the explicit path wins in practice.)
    let hargaBeli = 0;
    if (input.hargaBeliInput) {
      hargaBeli = input.hargaBeliCurrency === "jpy" ? Math.round(input.hargaBeliInput * kb) : input.hargaBeliInput;
    } else {
      const linked = input.productId != null
        ? products.find((p) => p.id === input.productId && p.code === codeVal)
        : undefined;
      if (!linked) {
        const catalog = products.find((p) => p.code === codeVal);
        const catalogCost = catalog ? catalog.hargaBeli || 0 : 0;
        if (catalogCost > 0) hargaBeli = catalogCost;
      }
    }
    const diskonModal = Math.min(100, Math.max(0, input.diskonModal || 0));

    const order: Order = {
      id: 0,
      buyerId: input.buyerId ?? null,
      buyerName,
      buyerCity: input.buyerCity.trim(),
      code: codeVal,
      name: "",
      jpy: jpyVal,
      idr: idrVal,
      currency: input.priceCurrency,
      qty,
      kursJualCustom: kjCustom,
      extraFeeJpy: extraFeeJpyVal,
      extraFeeIdr: extraFeeIdrVal,
      extraFeeCurrency: input.extraFeeCurrency,
      hargaBeli,
      diskonModal,
      weight: input.weight || 0,
      kursBeli: kb,
      reseller: input.reseller.trim(),
      status: input.status,
      date: input.date || todayLocal(),
      invNo: input.invNo,
      batch: null,
      note: input.note.trim(),
      img: input.img,
      payments: [],
      statusLog: [],
      productId: input.productId,
    };

    let prevInvNo: number | null = null;
    const invSyncTargets: InvoiceRef[] = [];
    if (input.editId != null) {
      if (!prev) throw new Error("Pesanan tidak ditemukan.");
      order.id = input.editId;
      order.payments = prev.payments || [];
      order.batch = prev.batch ?? null;
      order.archived = prev.archived ?? false;
      order.archivedAt = prev.archivedAt;
      prevInvNo = prev.invNo ?? null;
      order.statusLog = prev.statusLog || [];
      if (prev.status && prev.status !== input.status) {
        order.statusLog = order.statusLog.concat([
          { status: input.status, at: new Date().toISOString(), note: "" },
        ]);
      }
      if (prev.status !== input.status && order.invNo) {
        const invSnap = invoices.find((iv) => iv.invNo === order.invNo);
        if (invSnap?.frozenItems) {
          const fi = invSnap.frozenItems.find((f) => f.id === order.id);
          if (fi) {
            fi.status = input.status;
            invSyncTargets.push(invSnap);
          }
        }
      }
    } else {
      order.id = meta.nextOrderId++;
      order.statusLog = [{ status: input.status, at: new Date().toISOString(), note: "Pesanan dibuat" }];
    }

    // invNo reconciliation: an order belongs to exactly one invoice.
    if (order.invNo !== prevInvNo) {
      if (order.invNo) {
        const targetInv = invoices.find((x) => x.invNo === order.invNo);
        if (targetInv) {
          if (!targetInv.orderIds.includes(order.id)) targetInv.orderIds.push(order.id);
          invSyncTargets.push(targetInv);
          for (const other of invoices) {
            if (other.id !== targetInv.id && other.orderIds.includes(order.id)) {
              other.orderIds = other.orderIds.filter((id) => id !== order.id);
              invSyncTargets.push(other);
            }
          }
          order.batch = null;
        } else {
          warnings.push(`Invoice #INV${order.invNo} tidak ditemukan — No. Invoice dikosongkan.`);
          order.invNo = null;
          order.batch = "🛒";
        }
      } else {
        if (prevInvNo) {
          const oldInv = invoices.find((x) => x.invNo === prevInvNo);
          if (oldInv?.orderIds) {
            oldInv.orderIds = oldInv.orderIds.filter((id) => id !== order.id);
            invSyncTargets.push(oldInv);
          }
        }
        order.batch = "🛒";
      }
    }

    // Auto-create/link product when productId is still null.
    if (!order.productId && codeVal) {
      const existProd = products.find((p) => p.code === codeVal);
      if (existProd) {
        order.productId = existProd.id;
      } else {
        const newP: Product = {
          id: meta.nextProductId++,
          code: codeVal,
          name: "",
          jpy: order.jpy,
          idr: order.idr,
          currency: order.currency,
          weight: order.weight,
          hargaBeli: order.hargaBeli,
          kursBeli: kb,
          note: "",
          img: "",
          kursJual: order.kursJualCustom || 0,
        };
        await this.productsRepo.put(newP);
        order.productId = newP.id;
        if (order.img) await this.imagesRepo.put(`prod-${newP.id}`, order.img);
      }
    }

    // Auto-create buyer for a manual name with no picker selection.
    if (!input.buyerPickerValue && buyerName) {
      if (!buyers.find((b) => b.name === buyerName)) {
        const newB: Buyer = {
          id: meta.nextBuyerId++,
          name: buyerName,
          city: order.buyerCity,
          wa: "",
          note: "",
          custId: custIdFor(meta.nextBuyerId - 1),
          createdDate: todayLocal(),
          changeLog: [],
        };
        await this.buyersRepo.put(newB);
        order.buyerId = newB.id;
      }
    }

    // Dibayar: new orders get an initial payment; edits add the
    // difference as a new payment when the total grew.
    if (input.editId == null) {
      if (input.dibayar > 0) {
        order.payments = [
          { id: 1, amount: input.dibayar, type: "DP", date: todayLocal(), note: "Pembayaran awal (dari form pesanan)", status: "COMPLETED", at: new Date().toISOString() },
        ];
      }
    } else {
      const selisih = input.dibayar - input.prevPaid;
      if (selisih > 0) {
        const existing = order.payments || [];
        const newPayId = existing.length ? Math.max(...existing.map((p) => p.id)) + 1 : 1;
        existing.push({
          id: newPayId,
          amount: selisih,
          type: "DP",
          date: todayLocal(),
          note: "Ditambahkan via form edit pesanan",
          status: "COMPLETED",
          at: new Date().toISOString(),
        });
        order.payments = existing;
      }
    }

    // Photo deletion flag clears the image from the record and IDB.
    if (input.photoDeleted) {
      order.img = "";
      await this.imagesRepo.delete(order.id);
    }

    await this.putOrder(order);
    for (const iv of invSyncTargets) await this.invoicesRepo.put(iv);
    await this.metaRepo.putMeta(meta);
    const orderLabel = shortName(order.code || order.name || `Pesanan #${order.id}`);
    const orderTotal = (() => {
      const { sell, extra } = itemSell(order, kj);
      return sell + extra;
    })();
    if (input.editId == null) {
      await this.logActivity(
        "new",
        `Pesanan baru dari ${shortName(buyerName)}: ${orderLabel}, ${rp(orderTotal)}`,
        "order",
        order.id,
      );
      if (input.dibayar > 0) {
        await this.logActivity(
          "money",
          `Pembayaran ${rp(input.dibayar)} dari ${shortName(buyerName)}`,
          "order",
          order.id,
        );
      }
    } else if (prev) {
      const prevSell = itemSell(prev, kj);
      const prevTotal = prevSell.sell + prevSell.extra;
      const parts: string[] = [];
      if (prev.status !== order.status)
        parts.push(`Status ${orderLabel} berubah jadi ${STATUS_LABELS[order.status]}`);
      if (prevTotal !== orderTotal)
        parts.push(`Harga ${orderLabel} diubah ${rp(prevTotal)} jadi ${rp(orderTotal)}`);
      if (prev.qty !== order.qty)
        parts.push(`Jumlah ${orderLabel} diubah ${prev.qty} jadi ${order.qty}`);
      if (prev.buyerName !== order.buyerName)
        parts.push(
          `Customer ${orderLabel} diubah ${shortName(prev.buyerName)} jadi ${shortName(order.buyerName)}`,
        );
      await this.logActivity(
        prev.status !== order.status ? "status" : "edit",
        parts.length ? parts.join("; ") : `Pesanan ${orderLabel} diubah`,
        "order",
        order.id,
      );
      const selisih = input.dibayar - input.prevPaid;
      if (selisih > 0) {
        await this.logActivity(
          "money",
          `Pembayaran ${rp(selisih)} dari ${shortName(buyerName)}`,
          "order",
          order.id,
        );
      }
    }
    return { order, warnings };
  }

  // Add a payment (the old PaymentManager flow): REFUND is stored
  // negative; the proof photo goes to the images store under its
  // 'pay-<orderId>-<payId>' key and only hasProof flags the record.
  async addPayment(
    orderId: number,
    input: AddPaymentInput,
    proofB64 = "",
  ): Promise<Order> {
    this.assertWritable();
    return this.guarded("P01", "payment.add", () => this.addPaymentInner(orderId, input, proofB64));
  }

  private async addPaymentInner(
    orderId: number,
    input: AddPaymentInput,
    proofB64 = "",
  ): Promise<Order> {
    const order = await this.ordersRepo.get(orderId);
    if (!order) throw new Error("Pesanan tidak ditemukan.");
    const existing = order.payments || [];
    const newId = existing.length ? Math.max(...existing.map((p) => p.id)) + 1 : 1;
    const signedAmount = input.type === "REFUND" ? -Math.abs(input.amount) : Math.abs(input.amount);
    const payment: Payment = {
      id: newId,
      amount: signedAmount,
      type: input.type,
      date: input.date || todayLocal(),
      note: input.note.trim(),
      method: input.method || "",
      actualDate: input.date || todayLocal(),
      status: "COMPLETED",
      at: new Date().toISOString(),
      hasProof: Boolean(proofB64),
    };
    order.payments = [...existing, payment];
    await this.putOrder(order);
    if (proofB64) await this.imagesRepo.put(proofKey(orderId, newId), proofB64);
    const meta = await this.metaRepo.getMeta();
    const lunas = isLunas(order, meta.settings.kursJual || 130);
    const payLabel = shortName(order.code || order.name || `Pesanan #${order.id}`);
    await this.logActivity(
      "money",
      input.type === "REFUND"
        ? `Refund ${rp(Math.abs(signedAmount))} untuk ${shortName(order.buyerName)} (${payLabel})`
        : `Pembayaran ${rp(signedAmount)} dari ${shortName(order.buyerName)}${lunas ? `, pesanan ${payLabel} lunas` : ""}`,
      "order",
      order.id,
    );
    return order;
  }

  // Immutable ledger reversal (old deletePayment): the original entry
  // is marked REVERSED and a REVERSAL entry with the flipped amount is
  // appended, so paid = sum(amount) stays correct.
  async reversePayment(orderId: number, payId: number): Promise<Order> {
    this.assertWritable();
    return this.guarded("P02", "payment.reverse", () => this.reversePaymentInner(orderId, payId));
  }

  private async reversePaymentInner(orderId: number, payId: number): Promise<Order> {
    const order = await this.ordersRepo.get(orderId);
    if (!order) throw new Error("Pesanan tidak ditemukan.");
    const target = (order.payments || []).find((p) => p.id === payId);
    if (!target || target.status === "REVERSED") return order;
    const existing = order.payments || [];
    const newId = existing.length ? Math.max(...existing.map((p) => p.id)) + 1 : 1;
    target.status = "REVERSED";
    existing.push({
      id: newId,
      amount: -target.amount,
      type: "REVERSAL",
      date: todayLocal(),
      note: `Reversal #${target.id}`,
      method: target.method || "",
      actualDate: todayLocal(),
      status: "COMPLETED",
      at: new Date().toISOString(),
    });
    order.payments = existing;
    await this.putOrder(order);
    await this.logActivity(
      "money",
      `Pembayaran ${rp(Math.abs(target.amount))} dibatalkan (${shortName(order.code || order.name || `Pesanan #${order.id}`)})`,
      "order",
      order.id,
    );
    return order;
  }

  // Delete to trash (old deleteOrder): the order record moves to the
  // trash store with a 7-day expiry; its photo and payment proofs stay
  // in the images store until permanent purge.
  async deleteToTrash(ids: number[]): Promise<void> {
    this.assertWritable();
    return this.guarded("O02", "order.delete", () => this.deleteToTrashInner(ids));
  }

  private async deleteToTrashInner(ids: number[]): Promise<void> {
    const now = new Date();
    const expires = new Date(now.getTime() + TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    const deleted: Order[] = [];
    for (const id of ids) {
      const order = await this.ordersRepo.get(id);
      if (!order) continue;
      deleted.push(order);
      const entry: LegacyTrashEntry = {
        id: `order:${id}`,
        kind: "order",
        origId: id,
        data: { ...order, img: "" },
        deletedAt: now.toISOString(),
        expiresAt: expires.toISOString(),
        meta: {},
      };
      await this.trashRepo.put(entry);
      await this.ordersRepo.deleteRecordOnly(id);
    }
    if (deleted.length === 1) {
      const o = deleted[0];
      await this.logActivity(
        "delete",
        `Pesanan ${shortName(o.code || o.name || `#${o.id}`)} dihapus`,
        "order",
        o.id,
      );
    } else if (deleted.length > 1) {
      await this.logActivity("delete", `${deleted.length} pesanan dihapus`);
    }
  }

  // Save a buyer (old BuyerManager.saveBuyer): duplicate check first
  // (case-insensitive, excluding the edited id), name required. A new
  // buyer gets id = nextBuyerId++ and custId 'CUST-YYYYMMDD-NNN'. An
  // edit keeps id/custId/createdDate, appends a changeLog entry per
  // changed field (Nama / Kota / WhatsApp / Catatan), and propagates a
  // name change to orders & invoices (match by buyerId OR old name;
  // repairs a missing buyerId). All writes go through the full Dexie
  // data, not the trimmed in-memory list, so historical orders
  // outside the 6-month window sync too.
  async saveBuyer(input: SaveBuyerInput): Promise<SaveBuyerResult> {
    this.assertWritable();
    return this.guarded("B01", "buyer.save", () => this.saveBuyerInner(input));
  }

  private async saveBuyerInner(input: SaveBuyerInput): Promise<SaveBuyerResult> {
    const name = input.name.trim();
    if (!name) return { ok: false, reason: "empty" };
    const [buyers, orders, invoices, meta] = await Promise.all([
      this.buyersRepo.listAll(),
      this.ordersRepo.listAll(),
      this.invoicesRepo.listAll(),
      this.metaRepo.getMeta(),
    ]);
    const duplicate = buyers.some(
      (b) => b.name && b.name.toLowerCase() === name.toLowerCase() && b.id !== input.editId,
    );
    if (duplicate) return { ok: false, reason: "duplicate" };
    const now = new Date().toISOString();
    if (input.editId == null) {
      const buyer: Buyer = {
        id: meta.nextBuyerId++,
        name,
        city: input.city.trim(),
        wa: input.wa.trim(),
        note: input.note.trim(),
        custId: custIdFor(meta.nextBuyerId - 1),
        createdDate: todayLocal(),
        changeLog: [],
      };
      await this.buyersRepo.put(buyer);
      await this.metaRepo.putMeta(meta);
      await this.logActivity("new", `Customer baru: ${shortName(name)}`, "buyer", buyer.id);
      return { ok: true, buyer };
    }
    const old = buyers.find((b) => b.id === input.editId);
    if (!old) return { ok: false, reason: "not-found" };
    const next: Buyer = {
      ...old,
      name,
      city: input.city.trim(),
      wa: input.wa.trim(),
      note: input.note.trim(),
    };
    const changed = BUYER_CHANGE_FIELDS.filter((f) => (old[f.key] || "") !== next[f.key]);
    next.changeLog = [...(old.changeLog || []), ...changed.map((f) => ({ field: f.label, at: now }))];
    if (old.name !== name) {
      const oldName = old.name;
      for (const o of orders) {
        if (o.buyerId === next.id || (!o.buyerId && o.buyerName === oldName)) {
          o.buyerName = name;
          if (!o.buyerId) o.buyerId = next.id;
          await this.putOrder(o);
        }
      }
      for (const inv of invoices) {
        if (inv.buyerId === next.id || (!inv.buyerId && inv.buyerName === oldName)) {
          inv.buyerName = name;
          if (!inv.buyerId) inv.buyerId = next.id;
          await this.invoicesRepo.put(inv);
        }
      }
    }
    await this.buyersRepo.put(next);
    if (changed.length > 0) {
      const fieldNames: Record<string, string> = {
        Nama: "nama",
        Kota: "kota",
        WhatsApp: "nomor WhatsApp",
        Catatan: "catatan",
      };
      await this.logActivity(
        "edit",
        `Info ${shortName(name)} diperbarui (${changed.map((f) => fieldNames[f.label] ?? f.label).join(", ")})`,
        "buyer",
        next.id,
      );
    }
    return { ok: true, buyer: next };
  }

  // Active orders for a buyer (old deleteBuyer): buyer match (buyerId
  // OR name fallback when buyerId is null) AND status not DELIVERED /
  // CANCELED. Counted from the full Dexie data, not the trimmed list,
  // so the delete warning never misses an old active order.
  async countActiveOrdersForBuyer(buyerId: number): Promise<number> {
    const [orders, buyers] = await Promise.all([
      this.ordersRepo.listAll(),
      this.buyersRepo.listAll(),
    ]);
    const buyer = buyers.find((b) => b.id === buyerId);
    const name = buyer?.name ?? "";
    return orders.filter((o) => {
      const mine = o.buyerId === buyerId || (!o.buyerId && !!name && o.buyerName === name);
      return mine && !o.archived && o.status !== "DELIVERED" && o.status !== "CANCELED";
    }).length;
  }

  // Delete a buyer to trash (old deleteBuyer + TrashManager.trash):
  // the buyer record moves to the trash store with a 7-day expiry;
  // its orders are NOT deleted. No fly-to-trash animation in the
  // rebuild (toast only, like the order delete flow).
  async deleteBuyerToTrash(id: number): Promise<void> {
    this.assertWritable();
    return this.guarded("B02", "buyer.delete", () => this.deleteBuyerToTrashInner(id));
  }

  private async deleteBuyerToTrashInner(id: number): Promise<void> {
    const buyers = await this.buyersRepo.listAll();
    const buyer = buyers.find((b) => b.id === id);
    if (!buyer) return;
    const now = new Date();
    const expires = new Date(now.getTime() + TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    const entry: LegacyTrashEntry = {
      id: `buyer:${id}`,
      kind: "buyer",
      origId: id,
      data: { ...buyer },
      deletedAt: now.toISOString(),
      expiresAt: expires.toISOString(),
      meta: {},
    };
    await this.trashRepo.put(entry);
    await this.buyersRepo.delete(id);
    await this.logActivity("delete", `Customer ${shortName(buyer.name)} dihapus`, "buyer", id);
  }

  // Save a product (old ProductManager.saveProduct): code required.
  // There is NO name field in the old modal — name is set to the code
  // on every save, so editing a product whose name differs from its
  // code overwrites its name with the code. Ported as-is. A new product gets id = nextProductId++; an
  // edit keeps id and kursBeli (the order-derived buy rate, not a
  // modal field) and the lean record (img stays ''). The photo lives
  // in the images store under 'prod-<id>'.
  async saveProduct(input: SaveProductInput): Promise<SaveProductResult> {
    this.assertWritable();
    return this.guarded("UNKNOWN", "product.save", () => this.saveProductInner(input));
  }

  private async saveProductInner(input: SaveProductInput): Promise<SaveProductResult> {
    const code = input.code.trim();
    if (!code) return { ok: false, reason: "empty" };
    const [products, meta] = await Promise.all([
      this.productsRepo.listAll(),
      this.metaRepo.getMeta(),
    ]);
    const base: Product = {
      id: 0,
      code,
      name: code,
      currency: input.currency,
      jpy: input.jpy,
      idr: input.idr,
      hargaBeli: input.hargaBeli || 0,
      kursBeli: 0,
      weight: input.weight || 0,
      note: input.note.trim(),
      img: "",
      kursJual: input.kursJual || 0,
    };
    let id: number;
    let oldProduct: Product | undefined;
    if (input.editId == null) {
      id = meta.nextProductId++;
      base.id = id;
      await this.productsRepo.put(base);
      await this.metaRepo.putMeta(meta);
    } else {
      const old = products.find((p) => p.id === input.editId);
      if (!old) return { ok: false, reason: "not-found" };
      oldProduct = old;
      id = old.id;
      base.id = id;
      base.kursBeli = old.kursBeli || 0;
      await this.productsRepo.put(base);
    }
    if (input.imgDeleted) await this.imagesRepo.delete(`prod-${id}`);
    else if (input.imgB64) await this.imagesRepo.put(`prod-${id}`, input.imgB64);
    if (!oldProduct) {
      await this.logActivity("new", `Produk baru: ${shortName(code)}`, "product", id);
    } else {
      const priceOf = (prod: Product) =>
        prod.currency === "idr" && prod.idr ? rp(prod.idr) : `¥${prod.jpy.toLocaleString("id-ID")}`;
      const changed =
        oldProduct.code !== base.code ||
        oldProduct.jpy !== base.jpy ||
        oldProduct.idr !== base.idr ||
        oldProduct.hargaBeli !== base.hargaBeli ||
        oldProduct.weight !== base.weight ||
        oldProduct.note !== base.note;
      if (changed) {
        await this.logActivity(
          "edit",
          priceOf(oldProduct) !== priceOf(base)
            ? `Harga produk ${shortName(code)} diubah ${priceOf(oldProduct)} jadi ${priceOf(base)}`
            : `Produk ${shortName(code)} diubah`,
          "product",
          id,
        );
      }
    }
    return { ok: true, product: base };
  }

  // Orders using a product (old deleteProduct warning count).
  // Counted from the full Dexie data, not the trimmed list, so the
  // delete warning never misses an old order.
  async countOrdersForProduct(productId: number): Promise<number> {
    const orders = await this.ordersRepo.listAll();
    return orders.filter((o) => o.productId === productId && !o.archived).length;
  }

  // Delete a product to trash (old deleteProduct + TrashManager.trash):
  // the product record moves to the trash store with a 7-day expiry,
  // img stripped from the trashed copy; its photo stays in the images
  // store until permanent purge. Its orders are NOT deleted.
  async deleteProductToTrash(id: number): Promise<void> {
    this.assertWritable();
    return this.guarded("UNKNOWN", "product.delete", () => this.deleteProductToTrashInner(id));
  }

  private async deleteProductToTrashInner(id: number): Promise<void> {
    const products = await this.productsRepo.listAll();
    const product = products.find((p) => p.id === id);
    if (!product) return;
    const now = new Date();
    const expires = new Date(now.getTime() + TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    const entry: LegacyTrashEntry = {
      id: `product:${id}`,
      kind: "product",
      origId: id,
      data: { ...product, img: "" },
      deletedAt: now.toISOString(),
      expiresAt: expires.toISOString(),
      meta: {},
    };
    await this.trashRepo.put(entry);
    await this.productsRepo.delete(id);
    await this.logActivity("delete", `Produk ${shortName(product.code)} dihapus`, "product", id);
  }

  // Bulk status (old _applyStatus): only orders whose status actually
  // changes get a statusLog entry ('Bulk update') and a write; frozen
  // invoice snapshots follow the new status.
  async applyBulkStatus(ids: number[], newStatus: OrderStatus): Promise<{ changed: number }> {
    this.assertWritable();
    return this.guarded("O01", "order.bulkStatus", () => this.applyBulkStatusInner(ids, newStatus));
  }

  private async applyBulkStatusInner(ids: number[], newStatus: OrderStatus): Promise<{ changed: number }> {
    const [orders, invoices] = await Promise.all([
      this.ordersRepo.listAll(),
      this.invoicesRepo.listAll(),
    ]);
    let changed = 0;
    const modifiedInvoices = new Map<number, InvoiceRef>();
    for (const id of ids) {
      const order = orders.find((o) => o.id === id);
      if (!order || order.status === newStatus || order._archived || order.archived) continue;
      order.status = newStatus;
      order.statusLog = (order.statusLog || []).concat([
        { status: newStatus, at: new Date().toISOString(), note: "Bulk update" },
      ]);
      if (order.invNo) {
        const inv = invoices.find((iv) => iv.invNo === order.invNo);
        if (inv?.frozenItems) {
          const fi = inv.frozenItems.find((f) => f.id === order.id);
          if (fi) {
            fi.status = newStatus;
            modifiedInvoices.set(inv.id, inv);
          }
        }
      }
      await this.putOrder(order);
      changed++;
    }
    for (const inv of modifiedInvoices.values()) await this.invoicesRepo.put(inv);
    if (changed > 0) {
      await this.logActivity(
        "status",
        `Status ${changed} pesanan diubah jadi ${STATUS_LABELS[newStatus]}`,
      );
    }
    return { changed };
  }

  // ── Arsip (v0.11.0) ──────────────────────────────────────────
  // Flag-based, unlike the old app's freeze-and-delete: an archived
  // order stays in the orders table (invoice totals, profit and
  // Mutasi keep it), hidden from the active list, and "Batalkan
  // Arsip" brings it back. Photos survive archiving — only the
  // separate photo cleanup deletes them, like the old app.

  // Archived orders, newest-archived first (mirrors the trash list's
  // deletedAt-desc order).
  async listArchivedOrders(): Promise<Order[]> {
    const archived = await this.ordersRepo.listArchived();
    return archived.sort(
      (a, b) =>
        (b.archivedAt || "").localeCompare(a.archivedAt || "") ||
        (b.date || "").localeCompare(a.date || ""),
    );
  }

  // Archive the selected orders (old archiveSelectedOrders, flag
  // version: no invoice freeze, no photo delete — both would make
  // the archive irreversible).
  async archiveOrders(ids: number[]): Promise<{ archived: number }> {
    this.assertWritable();
    return this.guarded("ARCHIVE", "order.archive", () =>
      this.withProgress(() => this.archiveOrdersInner(ids)),
    );
  }

  private async archiveOrdersInner(ids: number[]): Promise<{ archived: number }> {
    showProgress({
      title: "Mengarsipkan Pesanan...",
      step: "Menyiapkan arsip",
      percent: 5,
    });
    const today = todayLocal();
    let archived = 0;
    for (const id of ids) {
      const order = await this.ordersRepo.get(id);
      if (!order || order.archived) continue;
      order.archived = true;
      order.archivedAt = today;
      await this.putOrder(order);
      archived++;
      updateProgress({
        step: "Mengarsipkan pesanan...",
        percent: 5 + Math.round((archived / ids.length) * 85),
        count: `${archived} dari ${ids.length} pesanan`,
      });
    }
    finishProgress({
      step: `Selesai — ${archived} pesanan diarsipkan.`,
      count: `${archived} dari ${ids.length} dipilih`,
    });
    if (archived > 0)
      await this.logActivity("status", `${archived} pesanan diarsipkan`);
    return { archived };
  }

  async unarchiveOrders(ids: number[]): Promise<{ restored: number }> {
    this.assertWritable();
    return this.guarded("ARCHIVE", "order.unarchive", () => this.unarchiveOrdersInner(ids));
  }

  private async unarchiveOrdersInner(ids: number[]): Promise<{ restored: number }> {
    let restored = 0;
    for (const id of ids) {
      const order = await this.ordersRepo.get(id);
      if (!order || !order.archived) continue;
      order.archived = false;
      order.archivedAt = undefined;
      await this.putOrder(order);
      restored++;
    }
    if (restored > 0)
      await this.logActivity("status", `${restored} pesanan dikembalikan dari arsip`);
    return { restored };
  }

  // How many orders are old enough to archive (old
  // updateArchiveCount, which used an IDB date-index count because
  // the old state was a partial load — the rebuild reads the full
  // table, so the count comes from the same list the archive runs).
  async countArchivable(): Promise<{ count: number; cutoff: string }> {
    const cutoff = archiveCutoff();
    const orders = await this.ordersRepo.listAll();
    return { count: archivableOrders(orders, cutoff).length, cutoff };
  }

  // Archive every order older than 1 year (old archiveOldOrders,
  // flag version: one bulkPut — the overlay exists because the
  // operation still blocks the UI while it runs, and the old app
  // showed the same staged overlay for it).
  async archiveOldOrders(): Promise<{ archived: number; cutoff: string }> {
    this.assertWritable();
    return this.guarded("ARCHIVE", "order.archiveOld", () =>
      this.withProgress(() => this.archiveOldOrdersInner()),
    );
  }

  private async archiveOldOrdersInner(): Promise<{ archived: number; cutoff: string }> {
    showProgress({
      title: "Mengarsipkan Pesanan Lama...",
      step: "Mencari pesanan lama...",
      percent: 10,
    });
    const cutoff = archiveCutoff();
    const today = todayLocal();
    const orders = await this.ordersRepo.listAll();
    const targets = archivableOrders(orders, cutoff);
    updateProgress({
      step: `Mengarsipkan ${targets.length} pesanan...`,
      percent: 60,
      count: `Batas ${cutoff}`,
    });
    for (const o of targets) {
      o.archived = true;
      o.archivedAt = today;
    }
    if (targets.length) await this.putOrders(targets);
    finishProgress({
      step: `Selesai — ${targets.length} pesanan lama diarsipkan.`,
      count: `Batas ${cutoff}`,
    });
    if (targets.length > 0)
      await this.logActivity("status", `${targets.length} pesanan lama diarsipkan`);
    return { archived: targets.length, cutoff };
  }

  // Photo-cleanup scan (old _scanOldPhotos): order photos + payment
  // proofs on orders older than 6 months. Read-only; the returned
  // scan is what cleanupOldPhotos executes, so the confirmed numbers
  // are exactly the executed numbers.
  async scanOldPhotos(): Promise<OldPhotoScan> {
    return this.guarded("S02", "photo.scan", () => this.scanOldPhotosInner());
  }

  private async scanOldPhotosInner(): Promise<OldPhotoScan> {
    const cutoff = photoCleanupCutoff();
    const orders = await this.ordersRepo.listAll();
    const targets: OldPhotoTarget[] = [];
    let orderPhotoCount = 0;
    let proofPhotoCount = 0;
    for (const o of ordersBefore(orders, cutoff)) {
      const hasOwnPhoto = !!(await this.imagesRepo.get(o.id));
      const proofPayIds = (o.payments ?? [])
        .filter((p) => p.hasProof)
        .map((p) => p.id);
      if (hasOwnPhoto || proofPayIds.length) {
        targets.push({ orderId: o.id, hasOwnPhoto, proofPayIds });
        if (hasOwnPhoto) orderPhotoCount++;
        proofPhotoCount += proofPayIds.length;
      }
    }
    return { targets, orderPhotoCount, proofPhotoCount, cutoff };
  }

  // Execute a photo-cleanup scan (old cleanupOldPhotos): delete the
  // images and reset hasProof on the affected payments, so the UI
  // stops offering proof thumbnails. Order and payment records
  // themselves are untouched.
  async cleanupOldPhotos(scan: OldPhotoScan): Promise<{ orderPhotos: number; proofs: number }> {
    this.assertWritable();
    return this.guarded("CLEANUP", "photo.cleanup", () =>
      this.withProgress(() => this.cleanupOldPhotosInner(scan)),
    );
  }

  private async cleanupOldPhotosInner(scan: OldPhotoScan): Promise<{
    orderPhotos: number;
    proofs: number;
  }> {
    showProgress({
      title: "Membersihkan Foto Lama...",
      step: "Menghapus foto lama...",
      percent: 5,
      count: `${scan.targets.length} pesanan`,
    });
    let orderPhotos = 0;
    let proofs = 0;
    for (let i = 0; i < scan.targets.length; i++) {
      const t = scan.targets[i];
      const order = await this.ordersRepo.get(t.orderId);
      if (!order) continue;
      // The order record only changes when a proof flag flips (the
      // order photo lives in the images store; the record stores
      // img '' already) — save only then, like the old app.
      let changed = false;
      if (t.hasOwnPhoto) {
        await this.imagesRepo.delete(t.orderId);
        orderPhotos++;
      }
      if (t.proofPayIds.length) {
        for (const payId of t.proofPayIds) {
          await this.imagesRepo.delete(proofKey(t.orderId, payId));
        }
        for (const p of order.payments ?? []) {
          if (t.proofPayIds.includes(p.id) && p.hasProof) {
            p.hasProof = false;
            changed = true;
          }
        }
        proofs += t.proofPayIds.length;
      }
      if (changed) await this.ordersRepo.put(order);
      updateProgress({
        step: "Menghapus foto lama...",
        percent: 5 + Math.round(((i + 1) / scan.targets.length) * 85),
        count: `${i + 1} dari ${scan.targets.length} pesanan`,
      });
    }
    finishProgress({
      step: `Selesai — ${orderPhotos} foto pesanan dan ${proofs} bukti bayar dihapus.`,
      count: `${orderPhotos + proofs} foto dihapus`,
    });
    return { orderPhotos, proofs };
  }

  // nextInvNo — the old rule: latest invNo + 1 from the actual data,
  // never a counter, so numbers can never duplicate.
  nextInvNo(invoices: InvoiceRef[]): number {
    return invoices.length ? Math.max(...invoices.map((x) => x.invNo || 0)) + 1 : 1;
  }

  // Create an invoice (old createInvoice): the buyer must exist, at
  // least one order must be picked. Selected orders are tagged with
  // the new invNo (batch marker cleared) and detached from any other
  // invoice that still holds them, so an order belongs to exactly one
  // invoice. Returns the saved invoice.
  async createInvoice(input: SaveInvoiceInput): Promise<InvoiceRef> {
    this.assertWritable();
    return this.guarded("I01", "invoice.create", () => this.createInvoiceInner(input));
  }

  private async createInvoiceInner(input: SaveInvoiceInput): Promise<InvoiceRef> {
    const [orders, invoices, buyers, meta] = await Promise.all([
      this.ordersRepo.listAll(),
      this.invoicesRepo.listAll(),
      this.buyersRepo.listAll(),
      this.metaRepo.getMeta(),
    ]);
    const buyer = buyers.find((b) => b.id === input.buyerId);
    if (!buyer) throw new Error("Pilih customer!");
    if (input.orderIds.length === 0) throw new Error("Pilih minimal 1 pesanan!");
    const syncIds = syncEngine.nextInvoiceIds();
    const invNo = syncIds?.invNo ?? this.nextInvNo(invoices);
    meta.nextInvId = Math.max(meta.nextInvId, invNo + 1);
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const inv: InvoiceRef = {
      id: syncIds?.id ?? (invoices.length ? Math.max(...invoices.map((x) => x.id)) + 1 : 1),
      invNo,
      buyerId: buyer.id,
      buyerName: buyer.name,
      buyerCity: buyer.city || "",
      kursJual: meta.settings.kursJual,
      ongkir: input.ongkir,
      ongkir2: input.ongkir2,
      ongkir3: input.ongkir3,
      manualPrice: input.manualPrice,
      diskon: input.diskon,
      batch: input.batch.trim() || `Batch ${invNo}`,
      month: input.month || month,
      date: todayLocal(now),
      note: input.note.trim(),
      orderIds: input.orderIds.slice(),
    };
    const touchedInvoices = new Map<number, InvoiceRef>();
    const updatedOrders: Order[] = [];
    for (const oid of input.orderIds) {
      const order = orders.find((o) => o.id === oid);
      if (!order) continue;
      order.invNo = invNo;
      order.batch = null;
      for (const other of invoices) {
        if (other.id === inv.id) continue;
        const at = other.orderIds.indexOf(oid);
        if (at !== -1) {
          other.orderIds.splice(at, 1);
          touchedInvoices.set(other.id, other);
        }
      }
      updatedOrders.push(order);
    }
    await this.invoicesRepo.put(inv);
    for (const o of updatedOrders) await this.putOrder(o);
    for (const iv of touchedInvoices.values()) await this.invoicesRepo.put(iv);
    await this.metaRepo.putMeta(meta);
    await this.logActivity(
      "new",
      `Invoice #INV${invNo} dibuat untuk ${shortName(buyer.name)}`,
      "invoice",
      inv.id,
    );
    return inv;
  }

  // Update an invoice (old updateInvoice): orders unchecked from the
  // invoice go back to "tanpa invoice" with the default 🛒 batch
  // marker; newly checked ones are tagged and detached elsewhere.
  // The old kursJual is dropped — an invoice always follows the
  // per-order custom kurs or the general setting.
  async updateInvoice(id: number, input: SaveInvoiceInput): Promise<InvoiceRef> {
    this.assertWritable();
    return this.guarded("I03", "invoice.update", () => this.updateInvoiceInner(id, input));
  }

  private async updateInvoiceInner(id: number, input: SaveInvoiceInput): Promise<InvoiceRef> {
    const [orders, invoices, buyers] = await Promise.all([
      this.ordersRepo.listAll(),
      this.invoicesRepo.listAll(),
      this.buyersRepo.listAll(),
    ]);
    const inv = invoices.find((x) => x.id === id);
    if (!inv) throw new Error("Invoice tidak ditemukan.");
    const buyer = buyers.find((b) => b.id === input.buyerId);
    if (!buyer) throw new Error("Pilih customer!");
    const beforeInv = { ...inv, orderIds: [...inv.orderIds] };
    const untagged: Order[] = [];
    for (const oid of inv.orderIds) {
      if (input.orderIds.includes(oid)) continue;
      const order = orders.find((o) => o.id === oid);
      if (order) {
        order.invNo = null;
        order.batch = "🛒";
        untagged.push(order);
      }
    }
    const touchedInvoices = new Map<number, InvoiceRef>();
    const retagged: Order[] = [];
    for (const oid of input.orderIds) {
      const order = orders.find((o) => o.id === oid);
      if (!order) continue;
      order.invNo = inv.invNo;
      order.batch = null;
      for (const other of invoices) {
        if (other.id === inv.id) continue;
        const at = other.orderIds.indexOf(oid);
        if (at !== -1) {
          other.orderIds.splice(at, 1);
          touchedInvoices.set(other.id, other);
        }
      }
      retagged.push(order);
    }
    if (input.orderIds.length > 0) inv.orderIds = input.orderIds.slice();
    inv.buyerId = buyer.id;
    inv.buyerName = buyer.name;
    inv.buyerCity = buyer.city || "";
    inv.ongkir = input.ongkir;
    inv.ongkir2 = input.ongkir2;
    inv.ongkir3 = input.ongkir3;
    inv.manualPrice = input.manualPrice;
    inv.diskon = input.diskon;
    inv.batch = input.batch.trim();
    inv.month = input.month;
    inv.note = input.note.trim();
    await this.invoicesRepo.put(inv);
    for (const o of [...retagged, ...untagged]) await this.putOrder(o);
    for (const iv of touchedInvoices.values()) await this.invoicesRepo.put(iv);
    const invParts: string[] = [];
    if (beforeInv.batch !== inv.batch)
      invParts.push(
        `Batch invoice #INV${inv.invNo} diubah ${shortName(beforeInv.batch || "-")} jadi ${shortName(inv.batch || "-")}`,
      );
    if (
      beforeInv.ongkir !== inv.ongkir ||
      beforeInv.ongkir2 !== inv.ongkir2 ||
      beforeInv.ongkir3 !== inv.ongkir3 ||
      beforeInv.diskon !== inv.diskon ||
      beforeInv.manualPrice !== inv.manualPrice
    )
      invParts.push(`Ongkir/diskon invoice #INV${inv.invNo} diubah`);
    if (beforeInv.orderIds.length !== inv.orderIds.length)
      invParts.push(
        `Isi invoice #INV${inv.invNo} diubah ${beforeInv.orderIds.length} jadi ${inv.orderIds.length} pesanan`,
      );
    await this.logActivity(
      "edit",
      invParts.length ? invParts.join("; ") : `Invoice #INV${inv.invNo} diubah`,
      "invoice",
      inv.id,
    );
    return inv;
  }

  // Delete an invoice to trash (old deleteInvoice): its orders are
  // unlinked (invNo cleared, 🛒 batch marker) and remembered in the
  // trash entry so a restore can re-link the ones still un-invoiced.
  async deleteInvoiceToTrash(id: number): Promise<void> {
    this.assertWritable();
    return this.guarded("I02", "invoice.delete", () => this.deleteInvoiceToTrashInner(id));
  }

  private async deleteInvoiceToTrashInner(id: number): Promise<void> {
    const [orders, invoices] = await Promise.all([
      this.ordersRepo.listAll(),
      this.invoicesRepo.listAll(),
    ]);
    const inv = invoices.find((x) => x.id === id);
    if (!inv) return;
    const now = new Date();
    const expires = new Date(now.getTime() + TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    const unlinked: Order[] = [];
    for (const oid of inv.orderIds) {
      const order = orders.find((o) => o.id === oid);
      if (order) {
        order.invNo = null;
        order.batch = "🛒";
        unlinked.push(order);
      }
    }
    const entry: LegacyTrashEntry = {
      id: `invoice:${id}`,
      kind: "invoice",
      origId: id,
      data: { ...inv },
      deletedAt: now.toISOString(),
      expiresAt: expires.toISOString(),
      meta: { unlinkedOrderIds: unlinked.map((o) => o.id) },
    };
    await this.trashRepo.put(entry);
    await this.invoicesRepo.deleteRecord(id);
    for (const o of unlinked) await this.putOrder(o);
    await this.logActivity("delete", `Invoice #INV${inv.invNo} dihapus`, "invoice", id);
  }

  // ── Sampah (old TrashManager) ───────────────────────────────
  // List, restore, permanent delete, empty, and the 7-day
  // auto-purge (old purgeExpired — called on boot and when the
  // trash screen opens). Restore mirrors the old restore() per
  // kind, including re-linking orders unlinked by an invoice
  // delete and re-filing invoices unfiled by a folder delete.

  async listTrash(): Promise<LegacyTrashEntry[]> {
    const entries = await this.trashRepo.listAll();
    return entries.sort((a, b) =>
      String(b.deletedAt || "").localeCompare(String(a.deletedAt || "")),
    );
  }

  async purgeExpiredTrash(): Promise<number> {
    return this.guarded("S01", "trash.purge", () => this.purgeExpiredTrashInner());
  }

  private async purgeExpiredTrashInner(): Promise<number> {
    const now = Date.now();
    const expired = (await this.trashRepo.listAll()).filter(
      (e) => new Date(String(e.expiresAt || "")).getTime() <= now,
    );
    for (const e of expired) await this.deleteTrashForeverInner(e.id);
    return expired.length;
  }

  // Restore one trashed item. Returns false when the live record
  // already exists (nothing restored) or the entry is unknown.
  async restoreTrash(id: string): Promise<boolean> {
    this.assertWritable();
    return this.guarded("S01", "trash.restore", () => this.restoreTrashInner(id));
  }

  private async restoreTrashInner(id: string, log = true): Promise<boolean> {
    const item = await this.trashRepo.get(id);
    if (!item) return false;
    const kind = item.kind;
    const data = (item.data ?? {}) as Record<string, unknown>;
    const liveId = Number(data.id);
    const liveExists =
      kind === "order"
        ? (await this.ordersRepo.listAll()).some((x) => x.id === liveId)
        : kind === "invoice"
          ? (await this.invoicesRepo.listAll()).some((x) => x.id === liveId)
          : kind === "product"
            ? (await this.productsRepo.listAll()).some((x) => x.id === liveId)
            : kind === "buyer"
              ? (await this.buyersRepo.listAll()).some((x) => x.id === liveId)
              : kind === "folder"
                ? (await this.foldersRepo.listAll()).some((x) => x.id === liveId)
                : true;
    if (liveExists) return false;
    const meta = (item.meta ?? {}) as Record<string, unknown>;
    if (kind === "order") {
      const order = normalizeOrder(data as unknown as LegacyOrder);
      // Kurs freeze (v1.0.1): a trashed order from before the freeze
      // may lack a stored kurs; stamp the current Settings kurs on
      // restore so it never follows a later change.
      const meta = await this.metaRepo.getMeta();
      const restored = freezeOrderKurs(
        order,
        meta.settings.kursJual || 130,
        meta.settings.kursBeli || 125,
      ).order;
      if (restored.invNo) {
        const invoices = await this.invoicesRepo.listAll();
        if (!invoices.some((i) => i.invNo === restored.invNo)) {
          restored.invNo = null;
          restored.batch = "🛒";
        }
      }
      await this.putOrder(restored);
    } else if (kind === "invoice") {
      const inv = normalizeInvoice(data);
      await this.invoicesRepo.put(inv);
      const unlinked = (meta.unlinkedOrderIds as number[] | undefined) ?? [];
      const orders = await this.ordersRepo.listAll();
      for (const oid of unlinked) {
        const o = orders.find((x) => x.id === oid);
        if (o && !o.invNo) {
          o.invNo = inv.invNo;
          o.batch = null;
          await this.putOrder(o);
        }
      }
    } else if (kind === "product") {
      await this.productsRepo.put(normalizeProduct(data as unknown as LegacyProduct));
    } else if (kind === "buyer") {
      await this.buyersRepo.put(normalizeBuyer(data));
    } else if (kind === "folder") {
      const folder = normalizeFolder(data);
      await this.foldersRepo.put(folder);
      const memberIds = (meta.memberInvoiceIds as number[] | undefined) ?? [];
      const invoices = await this.invoicesRepo.listAll();
      for (const iid of memberIds) {
        const iv = invoices.find((x) => x.id === iid);
        if (iv && !iv.folderId) {
          iv.folderId = folder.id;
          await this.invoicesRepo.put(iv);
        }
      }
    } else {
      return false;
    }
    await this.trashRepo.delete(id);
    if (log) {
      const label =
        kind === "order"
          ? `Pesanan ${shortName(String(data.code || data.name || `#${liveId}`))} dipulihkan dari Sampah`
          : kind === "invoice"
            ? `Invoice #INV${String(data.invNo ?? liveId)} dipulihkan dari Sampah`
            : kind === "buyer"
              ? `Customer ${shortName(String(data.name || ""))} dipulihkan dari Sampah`
              : kind === "product"
                ? `Produk ${shortName(String(data.code || ""))} dipulihkan dari Sampah`
                : `Folder ${shortName(String(data.name || ""))} dipulihkan dari Sampah`;
      await this.logActivity(
        "status",
        label,
        kind === "order" || kind === "invoice" || kind === "buyer" || kind === "product"
          ? kind
          : undefined,
        liveId,
      );
    }
    return true;
  }

  async restoreAllTrash(): Promise<number> {
    this.assertWritable();
    return this.guarded("S01", "trash.restoreAll", async () => {
      const ids = (await this.trashRepo.listAll()).map((e) => e.id);
      let restored = 0;
      for (const id of ids) {
        if (await this.restoreTrashInner(id, false)) restored++;
      }
      if (restored > 0)
        await this.logActivity("status", `${restored} item dipulihkan dari Sampah`);
      return restored;
    });
  }

  async deleteTrashForever(id: string): Promise<void> {
    this.assertWritable();
    return this.guarded("S01", "trash.deleteForever", () =>
      this.deleteTrashForeverInner(id),
    );
  }

  private async deleteTrashForeverInner(id: string): Promise<void> {
    const item = await this.trashRepo.get(id);
    if (!item) return;
    const d = (item.data ?? {}) as Record<string, unknown>;
    try {
      if (item.kind === "order") {
        await this.imagesRepo.delete(Number(d.id));
        const payments = (d.payments as { id: number; hasProof?: boolean }[] | undefined) ?? [];
        for (const p of payments) {
          if (p.hasProof) await this.imagesRepo.delete(proofKey(Number(d.id), p.id));
        }
      } else if (item.kind === "product") {
        await this.imagesRepo.delete(`prod-${d.id}`);
      }
    } catch {
      // Image cleanup is best-effort; the trash entry still goes.
    }
    await this.trashRepo.delete(id);
  }

  async emptyTrash(): Promise<number> {
    this.assertWritable();
    return this.guarded("S01", "trash.empty", async () => {
      const ids = (await this.trashRepo.listAll()).map((e) => e.id);
      for (const id of ids) await this.deleteTrashForeverInner(id);
      return ids.length;
    });
  }

  // ── Invoice folders (old FolderManager) ─────────────────────
  // A folder only groups invoices visually; it never touches
  // money math. One invoice lives in at most one folder
  // (folderId null = at root).

  async createFolder(name: string): Promise<InvoiceFolder> {
    this.assertWritable();
    return this.guarded("I01", "folder.create", async () => {
      const trimmed = name.trim();
      if (!trimmed) throw new UserError("Nama folder tidak boleh kosong.");
      const meta = await this.metaRepo.getMeta();
      const folder: InvoiceFolder = {
        id: meta.nextFolderId++,
        name: trimmed,
        createdAt: new Date().toISOString(),
      };
      await this.foldersRepo.put(folder);
      await this.metaRepo.putMeta(meta);
      await this.logActivity("new", `Folder ${shortName(trimmed)} dibuat`, "batch", folder.id);
      return folder;
    });
  }

  async renameFolder(id: number, name: string): Promise<void> {
    this.assertWritable();
    return this.guarded("I01", "folder.rename", async () => {
      const trimmed = name.trim();
      if (!trimmed) throw new UserError("Nama folder tidak boleh kosong.");
      const folders = await this.foldersRepo.listAll();
      const folder = folders.find((f) => f.id === id);
      if (!folder) throw new UserError("Folder tidak ditemukan.");
      const oldName = folder.name;
      folder.name = trimmed;
      await this.foldersRepo.put(folder);
      if (oldName !== trimmed)
        await this.logActivity(
          "edit",
          `Folder ${shortName(oldName)} diubah jadi ${shortName(trimmed)}`,
          "batch",
          id,
        );
    });
  }

  // Delete a folder to trash (old deleteFolder): its invoices go
  // back to root first, and their ids are remembered in the trash
  // entry so a restore can re-file the ones still at root.
  async deleteFolderToTrash(id: number): Promise<void> {
    this.assertWritable();
    return this.guarded("I02", "folder.delete", async () => {
      const folders = await this.foldersRepo.listAll();
      const folder = folders.find((f) => f.id === id);
      if (!folder) return;
      const invoices = await this.invoicesRepo.listAll();
      const members = invoices.filter((iv) => iv.folderId === id);
      const now = new Date();
      const expires = new Date(now.getTime() + TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000);
      const entry: LegacyTrashEntry = {
        id: `folder:${id}`,
        kind: "folder",
        origId: id,
        data: { ...folder },
        deletedAt: now.toISOString(),
        expiresAt: expires.toISOString(),
        meta: { memberInvoiceIds: members.map((iv) => iv.id) },
      };
      await this.trashRepo.put(entry);
      for (const iv of members) {
        iv.folderId = null;
        await this.invoicesRepo.put(iv);
      }
      await this.foldersRepo.delete(id);
      await this.logActivity("delete", `Folder ${shortName(folder.name)} dihapus`, "batch", id);
    });
  }

  async moveInvoiceToFolder(invId: number, folderId: number | null): Promise<void> {
    this.assertWritable();
    return this.guarded("I03", "invoice.folder", async () => {
      const invoices = await this.invoicesRepo.listAll();
      const inv = invoices.find((x) => x.id === invId);
      if (!inv) throw new UserError("Invoice tidak ditemukan.");
      if (folderId != null) {
        const folders = await this.foldersRepo.listAll();
        if (!folders.some((f) => f.id === folderId)) {
          throw new UserError("Folder tidak ditemukan.");
        }
      }
      inv.folderId = folderId;
      await this.invoicesRepo.put(inv);
    });
  }

  // ── Gabung invoice (old MergeManager.executeMerge) ──────────
  // Target receives the source's orderIds, ongkir, diskon, note and
  // ongkir payments (ids renumbered); the source is marked
  // merged:true and hidden from the list; the source's orders are
  // tagged to the target's invoice number. Validation failures are
  // UserErrors (toast, not logged); a mid-write failure is MERGE.
  // Undo (old merge snapshot) is NOT ported — see STAGE_LOG.
  async mergeInvoices(targetId: number, sourceId: number): Promise<InvoiceRef> {
    this.assertWritable();
    return this.guarded("MERGE", "invoice.merge", () =>
      this.mergeInvoicesInner(targetId, sourceId),
    );
  }

  private async mergeInvoicesInner(targetId: number, sourceId: number): Promise<InvoiceRef> {
    const invoices = await this.invoicesRepo.listAll();
    const target = invoices.find((x) => x.id === targetId);
    const source = invoices.find((x) => x.id === sourceId);
    if (!target || !source) throw new UserError("Invoice tidak ditemukan.");
    if (target.id === source.id) {
      throw new UserError("Tidak bisa menggabungkan invoice dengan dirinya sendiri.");
    }
    if (target.merged) throw new UserError("Invoice tujuan sudah pernah di-merge sebelumnya.");
    if (source.merged) throw new UserError("Invoice sumber sudah pernah di-merge sebelumnya.");
    if (target.buyerId !== source.buyerId) {
      throw new UserError("Invoice harus milik customer yang sama.");
    }
    const tgtIds = new Set(target.orderIds ?? []);
    if ((source.orderIds ?? []).some((id) => tgtIds.has(id))) {
      throw new UserError(
        "Ditemukan pesanan yang sama di kedua invoice — data tidak konsisten, merge dibatalkan demi keamanan.",
      );
    }
    const orders = await this.ordersRepo.listAll();
    const tgtOngkirMaxId = (target.ongkirPayments ?? []).length
      ? Math.max(...(target.ongkirPayments ?? []).map((p) => p.id))
      : 0;
    const newTarget: InvoiceRef = {
      ...target,
      orderIds: [...(target.orderIds ?? []), ...(source.orderIds ?? [])],
      frozenItems: [...(target.frozenItems ?? []), ...(source.frozenItems ?? [])],
      ongkirPayments: [
        ...(target.ongkirPayments ?? []),
        ...(source.ongkirPayments ?? []).map((p, idx) => ({ ...p, id: tgtOngkirMaxId + idx + 1 })),
      ],
      ongkir: (target.ongkir || 0) + (source.ongkir || 0),
      ongkir2: (target.ongkir2 || 0) + (source.ongkir2 || 0),
      ongkir3: (target.ongkir3 || 0) + (source.ongkir3 || 0),
      diskon: (target.diskon || 0) + (source.diskon || 0),
      note: [target.note, source.note].filter(Boolean).join(" | "),
    };
    const newSource: InvoiceRef = {
      ...source,
      orderIds: [],
      frozenItems: [],
      ongkirPayments: [],
      merged: true,
      mergedInto: target.invNo,
      mergedAt: new Date().toISOString(),
    };
    const updatedOrders: Order[] = [];
    for (const oid of source.orderIds ?? []) {
      const o = orders.find((x) => x.id === oid);
      if (o) {
        o.invNo = target.invNo;
        updatedOrders.push(o);
      }
    }
    await this.invoicesRepo.put(newTarget);
    await this.invoicesRepo.put(newSource);
    for (const o of updatedOrders) await this.putOrder(o);
    await this.logActivity(
      "edit",
      `Invoice #INV${source.invNo} digabung ke #INV${target.invNo}`,
      "invoice",
      target.id,
    );
    return newTarget;
  }

  // ── Pindah Batch (old InvoiceManager.executeBatchMove) ──────
  // Only the batch and/or month fields change — orderIds, ongkir,
  // diskon, payments and everything else are untouched. An empty
  // field means "don't change it". Merged invoices are skipped; a
  // write failure is BATCHMOVE (old catalog L3476).
  async moveInvoicesBatch(ids: number[], newBatch: string, newMonth: string): Promise<number> {
    this.assertWritable();
    return this.guarded("BATCHMOVE", "invoice.batchMove", async () => {
      const invoices = await this.invoicesRepo.listAll();
      const updated: InvoiceRef[] = [];
      for (const id of ids) {
        const inv = invoices.find((x) => x.id === id);
        if (!inv || inv.merged) continue;
        const next = { ...inv };
        if (newBatch) next.batch = newBatch;
        if (newMonth) next.month = newMonth;
        updated.push(next);
      }
      if (!updated.length) throw new UserError("Tidak ada invoice yang bisa diperbarui.");
      for (const inv of updated) await this.invoicesRepo.put(inv);
      await this.logActivity(
        "edit",
        newBatch
          ? `Batch ${updated.length} invoice diubah jadi ${shortName(newBatch)}`
          : `Bulan ${updated.length} invoice diubah jadi ${newMonth}`,
        "batch",
        newBatch || newMonth,
      );
      return updated.length;
    });
  }

  // ── Simpan sebagai Invoice Baru / split (old saveAsSplitInvoice)
  // ──
  // Split an edited default-batch (🛒) invoice: the still-checked
  // orders become a NEW invoice with the form's batch/month/
  // ongkir/diskon/manual-price/note; the old invoice keeps only
  // the unchecked orders, its ongkir/diskon/manual-price restored
  // to the values from before the form opened, and its batch stays
  // 🛒. An old invoice left empty is deleted permanently (not to
  // trash — like the old app).
  async splitInvoice(input: {
    invoiceId: number;
    buyerId: number;
    selectedOrderIds: number[];
    batch: string;
    month: string;
    note: string;
    ongkir: number;
    ongkir2: number;
    ongkir3: number;
    diskon: number;
    manualPrice: number | null;
    originalOrderIds: number[];
    originalOngkir: number;
    originalOngkir2: number;
    originalOngkir3: number;
    originalDiskon: number;
    originalManualPrice: number | null;
  }): Promise<InvoiceRef> {
    this.assertWritable();
    return this.guarded("I01", "invoice.split", () => this.splitInvoiceInner(input));
  }

  private async splitInvoiceInner(input: {
    invoiceId: number;
    buyerId: number;
    selectedOrderIds: number[];
    batch: string;
    month: string;
    note: string;
    ongkir: number;
    ongkir2: number;
    ongkir3: number;
    diskon: number;
    manualPrice: number | null;
    originalOrderIds: number[];
    originalOngkir: number;
    originalOngkir2: number;
    originalOngkir3: number;
    originalDiskon: number;
    originalManualPrice: number | null;
  }): Promise<InvoiceRef> {
    const [orders, invoices, buyers, meta] = await Promise.all([
      this.ordersRepo.listAll(),
      this.invoicesRepo.listAll(),
      this.buyersRepo.listAll(),
      this.metaRepo.getMeta(),
    ]);
    const inv = invoices.find((x) => x.id === input.invoiceId);
    if (!inv) throw new UserError("Invoice tidak ditemukan.");
    const buyer = buyers.find((b) => b.id === input.buyerId);
    if (!buyer) throw new UserError("Pilih customer!");
    const selected = input.selectedOrderIds.filter((id) =>
      orders.some((o) => o.id === id),
    );
    if (selected.length === 0) {
      throw new UserError("Pilih minimal 1 pesanan untuk invoice baru!");
    }
    const newBatch = input.batch.trim();
    if (!newBatch) throw new UserError("Isi Nama Batch untuk invoice baru!");
    const syncIds = syncEngine.nextInvoiceIds();
    const invNo = syncIds?.invNo ?? this.nextInvNo(invoices);
    meta.nextInvId = Math.max(meta.nextInvId, invNo + 1);
    const now = new Date();
    const month =
      input.month || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const newInv: InvoiceRef = {
      id: syncIds?.id ?? (invoices.length ? Math.max(...invoices.map((x) => x.id)) + 1 : 1),
      invNo,
      buyerId: buyer.id,
      buyerName: buyer.name,
      buyerCity: buyer.city || "",
      kursJual: meta.settings.kursJual,
      ongkir: input.ongkir,
      ongkir2: input.ongkir2,
      ongkir3: input.ongkir3,
      manualPrice: input.manualPrice,
      diskon: input.diskon,
      batch: newBatch,
      month,
      date: todayLocal(now),
      note: input.note.trim(),
      orderIds: selected.slice(),
    };
    const unchecked = input.originalOrderIds.filter((id) => !selected.includes(id));
    const newInvOrders: Order[] = [];
    for (const oid of selected) {
      const o = orders.find((x) => x.id === oid);
      if (o) {
        o.invNo = invNo;
        o.batch = null;
        newInvOrders.push(o);
      }
    }
    const touched = new Map<number, InvoiceRef>();
    for (const oid of selected) {
      for (const other of invoices) {
        if (other.id === inv.id) continue;
        const at = other.orderIds.indexOf(oid);
        if (at !== -1) {
          other.orderIds.splice(at, 1);
          touched.set(other.id, other);
        }
      }
    }
    inv.orderIds = unchecked;
    inv.ongkir = input.originalOngkir;
    inv.ongkir2 = input.originalOngkir2;
    inv.ongkir3 = input.originalOngkir3;
    inv.diskon = input.originalDiskon;
    inv.manualPrice = input.originalManualPrice;
    // batch TIDAK diubah — tetap 🛒 (default awal).
    const deletedOld = unchecked.length === 0;
    await this.invoicesRepo.put(newInv);
    for (const o of newInvOrders) await this.putOrder(o);
    for (const iv of touched.values()) await this.invoicesRepo.put(iv);
    if (deletedOld) {
      await this.invoicesRepo.deleteRecord(inv.id);
    } else {
      await this.invoicesRepo.put(inv);
    }
    await this.metaRepo.putMeta(meta);
    await this.logActivity(
      "new",
      `Invoice #INV${invNo} dibuat untuk ${shortName(buyer.name)} (batch ${shortName(newBatch)})`,
      "invoice",
      newInv.id,
    );
    return newInv;
  }

  // Bayar Ongkir (old addOngkirPayment): appends a COMPLETED ongkir
  // payment, dated today. Returns the updated invoice.
  async addOngkirPayment(invId: number, amount: number, note: string): Promise<InvoiceRef> {
    this.assertWritable();
    return this.guarded("P01", "invoice.ongkirPayment", () => this.addOngkirPaymentInner(invId, amount, note));
  }

  private async addOngkirPaymentInner(invId: number, amount: number, note: string): Promise<InvoiceRef> {
    const inv = (await this.invoicesRepo.listAll()).find((x) => x.id === invId);
    if (!inv) throw new Error("Invoice tidak ditemukan.");
    const payments = inv.ongkirPayments ?? [];
    const nextId = payments.length ? Math.max(...payments.map((p) => p.id)) + 1 : 1;
    inv.ongkirPayments = [
      ...payments,
      {
        id: nextId,
        amount,
        date: todayLocal(),
        note: note.trim(),
        status: "COMPLETED",
        at: new Date().toISOString(),
      },
    ];
    await this.invoicesRepo.put(inv);
    const [orders, meta] = await Promise.all([
      this.ordersRepo.listAll(),
      this.metaRepo.getMeta(),
    ]);
    const items = inv.orderIds
      .map((oid) => orders.find((o) => o.id === oid))
      .filter(Boolean) as Order[];
    const totals = invoiceTotals(inv, items, meta.settings.kursJual || 130);
    await this.logActivity(
      "money",
      `Pembayaran ongkir ${rp(amount)} untuk invoice #INV${inv.invNo}${totals.isLunas ? ", invoice lunas" : ""}`,
      "invoice",
      inv.id,
    );
    return inv;
  }

  // Remove one ongkir payment (old deleteOngkirPayment).
  async deleteOngkirPayment(invId: number, payId: number): Promise<InvoiceRef> {
    this.assertWritable();
    return this.guarded("P02", "invoice.ongkirPayment.delete", () => this.deleteOngkirPaymentInner(invId, payId));
  }

  private async deleteOngkirPaymentInner(invId: number, payId: number): Promise<InvoiceRef> {
    const inv = (await this.invoicesRepo.listAll()).find((x) => x.id === invId);
    if (!inv) throw new Error("Invoice tidak ditemukan.");
    const removed = (inv.ongkirPayments ?? []).find((p) => p.id === payId);
    inv.ongkirPayments = (inv.ongkirPayments ?? []).filter((p) => p.id !== payId);
    await this.invoicesRepo.put(inv);
    if (removed)
      await this.logActivity(
        "money",
        `Pembayaran ongkir ${rp(removed.amount)} dihapus dari invoice #INV${inv.invNo}`,
        "invoice",
        inv.id,
      );
    return inv;
  }

  // Legacy ZIP export over the FULL data (untrimmed), with images
  // inlined from the images store — the same payload the old exportZIP
  // builds. noImages produces the _TanpaFoto variant.
  async exportZip(noImages = false): Promise<{ blob: Blob; filename: string }> {
    return this.guarded("D01", "backup.export", () =>
      this.withProgress(() => this.exportZipInner(noImages)),
    );
  }

  private async exportZipInner(noImages = false): Promise<{ blob: Blob; filename: string }> {
    // Old export stages (v18.16.9 L12656-57): 5/15/35/52/65/92/100.
    showProgress({
      title: "Mengekspor Backup...",
      step: "Menyiapkan data backup",
      percent: 5,
    });
    const data = await this.loadFull();
    updateProgress({ step: "Mengumpulkan data & gambar", percent: 15 });
    const orders = await Promise.all(
      data.orders.map(async (o) => ({
        ...o,
        img: noImages ? "" : await this.imagesRepo.get(o.id),
        payments: await Promise.all(
          (o.payments || []).map(async (p) => ({
            ...p,
            proofImg: p.hasProof && !noImages ? await this.imagesRepo.get(proofKey(o.id, p.id)) : "",
          })),
        ),
      })),
    );
    const products = await Promise.all(
      data.products.map(async (p) => ({
        ...p,
        img: noImages ? "" : await this.imagesRepo.get(`prod-${p.id}`),
      })),
    );
    const trash = await this.trashRepo.listAll();
    updateProgress({ step: "Membuat file backup.json", percent: 35 });
    const payload: LegacyBackupData = {
      orders: orders as unknown as LegacyBackupData["orders"],
      products: products as unknown as LegacyBackupData["products"],
      trash,
      buyers: data.buyers,
      invoices: data.invoices,
      folders: data.folders,
      meta: data.meta,
      settings: data.meta.settings,
    };
    // The ZIP build itself gets its own code (D06): the outer D01
    // guard skips it, because the inner guard already marked the
    // error as reported. The compress phase (52 → 92) rides JSZip's
    // metadata callback; the overlay hides once the blob is ready
    // and the caller triggers the download.
    const result = await this.guarded("D06", "backup.zip.build", () =>
      buildLegacyBackup(payload, {
        noImages,
        onCompressProgress: (p) =>
          updateProgress({
            step: "Mengompresi backup.json",
            percent: 52 + Math.round(p * 0.4),
          }),
      }),
    );
    updateProgress({ step: "Menyimpan file ZIP", percent: 100 });
    hideProgress();
    return result;
  }

  async markBackedUp(): Promise<string> {
    const meta = await this.metaRepo.getMeta();
    const now = new Date().toISOString();
    meta.settings.lastBackup = now;
    await this.metaRepo.putMeta(meta);
    await this.logActivity("data", "Backup data dibuat");
    return now;
  }

  // OpsManager.saveOpsEntry: one ops record (per month or per batch)
  // is written into meta on every change, like the old app's
  // Storage.saveMeta() after each keystroke. The screen keeps its own
  // local copy for display, so no refresh is needed after a save.
  async saveOps(mode: "month" | "batch", key: string, ops: OpsEntry): Promise<void> {
    this.assertWritable();
    const meta = await this.metaRepo.getMeta();
    if (mode === "batch") meta.opsBatch[key] = ops;
    else meta.ops[key] = ops;
    meta.settingsUpdatedAt = new Date().toISOString();
    await this.metaRepo.putMeta(meta);
  }

  // OpsManager.setOpsMode: the Per Bulan / Per Batch toggle survives
  // a reload because it is stored in meta, like the old _opsMode.
  async saveOpsMode(mode: string): Promise<void> {
    this.assertWritable();
    const meta = await this.metaRepo.getMeta();
    meta._opsMode = mode;
    meta.settingsUpdatedAt = new Date().toISOString();
    await this.metaRepo.putMeta(meta);
  }

  // ── Setting slice ──────────────────────────────────────────────
  // The old Storage.saveMeta() after each settings change, split into
  // one merge per concern so a caller never overwrites the rest.

  // Merge a settings patch into meta.settings (profile, kurs, dark
  // mode) and return the saved settings.
  async saveSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    const shopKeys = Object.keys(patch).filter(
      (k) => !(PREF_KEYS as readonly string[]).includes(k) && k !== "lastBackup",
    );
    if (shopKeys.length > 0) this.assertWritable();
    return this.guarded("T01", "settings.save", () => this.saveSettingsInner(patch));
  }

  private async saveSettingsInner(patch: Partial<AppSettings>): Promise<AppSettings> {
    const meta = await this.metaRepo.getMeta();
    const before = meta.settings;
    meta.settings = { ...meta.settings, ...patch };
    const shopEdited = Object.keys(patch).some(
      (k) =>
        !(PREF_KEYS as readonly string[]).includes(k) &&
        k !== "lastBackup" &&
        (before as unknown as Record<string, unknown>)[k] !==
          (patch as Record<string, unknown>)[k],
    );
    if (shopEdited) meta.settingsUpdatedAt = new Date().toISOString();
    await this.metaRepo.putMeta(meta);
    const kursParts: string[] = [];
    if (patch.kursJual != null && patch.kursJual !== before.kursJual)
      kursParts.push(`kurs jual ${before.kursJual} jadi ${patch.kursJual}`);
    if (patch.kursBeli != null && patch.kursBeli !== before.kursBeli)
      kursParts.push(`kurs beli ${before.kursBeli} jadi ${patch.kursBeli}`);
    if (kursParts.length > 0)
      await this.logActivity("edit", `Kurs diubah: ${kursParts.join(", ")}`);
    return meta.settings;
  }

  // Store the shop logo (already compressed by the caller, 400px /
  // 0.9 like the old app); the invoice paper reads meta.logoData.
  async saveLogo(dataUrl: string): Promise<void> {
    this.assertWritable();
    return this.guarded("T01", "settings.saveLogo", () => this.saveLogoInner(dataUrl));
  }

  private async saveLogoInner(dataUrl: string): Promise<void> {
    const meta = await this.metaRepo.getMeta();
    meta.logoData = dataUrl;
    meta.settingsUpdatedAt = new Date().toISOString();
    await this.metaRepo.putMeta(meta);
  }

  // Full counts for the Setting quick-stats row (orders here are the
  // untrimmed Dexie counts; the Beranda list itself trims to 6 months).
  async counts(): Promise<{
    orders: number;
    invoices: number;
    buyers: number;
    products: number;
    trash: number;
  }> {
    const [orders, buyers, products, invoices, trash] = await Promise.all([
      this.ordersRepo.count(),
      this.buyersRepo.listAll(),
      this.productsRepo.listAll(),
      this.invoicesRepo.listAll(),
      this.trashRepo.count(),
    ]);
    return {
      orders,
      invoices: invoices.length,
      buyers: buyers.length,
      products: products.length,
      trash,
    };
  }

  // The old Storage.getStorageInfo, same estimate: the in-memory data
  // as JSON plus the images store at 0.75 byte per base64 char, against
  // the old app's 250 MB limit. Numbers, not the old string fields.
  async getStorageInfo(): Promise<{
    usedMB: number;
    dataMB: number;
    imgMB: number;
    percent: number;
    limitMB: number;
  }> {
    const data = await this.loadFull();
    const metaBytes = new TextEncoder().encode(
      JSON.stringify({
        orders: data.orders,
        buyers: data.buyers,
        products: data.products,
        invoices: data.invoices,
        meta: data.meta,
      }),
    ).length;
    const imgBytes = await this.imagesRepo.totalBytes();
    const usedMB = (metaBytes + imgBytes) / (1024 * 1024);
    const imgMB = imgBytes / (1024 * 1024);
    return {
      usedMB: Number(usedMB.toFixed(2)),
      dataMB: Number((usedMB - imgMB).toFixed(2)),
      imgMB: Number(imgMB.toFixed(2)),
      percent: Number(Math.min(100, (usedMB / STORAGE_LIMIT_MB) * 100).toFixed(1)),
      limitMB: STORAGE_LIMIT_MB,
    };
  }

  // The old DataManager.exportCSV: the 20-column full export (see
  // buildFullCsv), downloaded with a BOM like the old Blob.
  async exportCsv(): Promise<{ blob: Blob; filename: string }> {
    return this.guarded("D02", "backup.exportCsv", () =>
      this.withProgress(() => this.exportCsvInner()),
    );
  }

  private async exportCsvInner(): Promise<{ blob: Blob; filename: string }> {
    showProgress({
      title: "Mengekspor CSV...",
      step: "Menyiapkan data",
      percent: 10,
    });
    const data = await this.loadFull();
    updateProgress({ step: "Menyusun file CSV", percent: 60 });
    const { csv, filename } = buildFullCsv(
      data.orders,
      data.invoices,
      data.buyers,
      data.meta.settings.kursJual,
      data.meta.settings.kursBeli,
    );
    updateProgress({ step: "Menyimpan file CSV", percent: 100 });
    hideProgress();
    return {
      blob: new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }),
      filename,
    };
  }

  // ── Customer/Produk export-import (v1.6.0) ─────────────────────
  // Export is read-only work (Hanya Lihat may export); import is a
  // mutation and refuses read-only accounts at this layer too.
  // Failures hide the progress overlay and rethrow so the UI can
  // show the diagnosable error card with Salin detail; guarded()
  // has already logged code + operation + safe detail by then.

  private async withTransferProgress<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      hideProgress();
      throw err;
    }
  }

  private assertImportAllowed(): void {
    if (syncEngine.isReadOnly()) {
      throw new TransferError(
        "Akun hanya lihat tidak boleh import. Tidak ada data yang berubah.",
        "read_only account",
      );
    }
  }

  // Runs fn inside one Dexie transaction over the named tables when
  // the store was built with a database, so an import apply is
  // all-or-nothing; repository writes join the ambient transaction.
  private async inTransaction<T>(tables: string[], fn: () => Promise<T>): Promise<T> {
    if (!this.db) return fn();
    return this.db.transaction(
      "rw",
      tables.map((name) => this.db!.table(name)),
      fn,
    );
  }

  // Exports every customer or produk as one ZIP (JSON + CSV, produk
  // photos as files under images/). The caller downloads the blob.
  async exportTransfer(kind: TransferKind): Promise<TransferExportResult> {
    const code = kind === "customer" ? "EXPORT_CUSTOMER" : "EXPORT_PRODUK";
    return this.guarded(code, `export.${kind}`, () =>
      this.withTransferProgress(() => this.exportTransferInner(kind)),
    );
  }

  private async exportTransferInner(kind: TransferKind): Promise<TransferExportResult> {
    const label = kind === "customer" ? "customer" : "produk";
    showProgress({
      title: `Mengexport ${label}`,
      step: `Membaca data ${label}`,
      percent: 5,
      stages: [
        `Membaca data ${label}`,
        `Menyusun ${kind}.json dan ${kind}.csv`,
        "Mengompres ZIP",
        "Menyimpan file",
      ],
      stageIndex: 0,
    });
    let records: CustomerRecord[] | ProductRecord[];
    const images = new Map<string, Uint8Array>();
    let failed = 0;
    if (kind === "customer") {
      const buyers = (await this.buyersRepo.listAll()).sort((a, b) => a.id - b.id);
      records = buyers.map((b) => ({
        id: b.id,
        name: b.name,
        city: b.city,
        wa: b.wa,
        note: b.note,
        custId: b.custId,
        createdDate: b.createdDate,
        changeLog: b.changeLog ?? [],
      }));
    } else {
      const products = (await this.productsRepo.listAll()).sort((a, b) => a.id - b.id);
      const taken = new Set<string>();
      const out: ProductRecord[] = [];
      for (const p of products) {
        const dataUrl = (await this.imagesRepo.get(`prod-${p.id}`)) || p.img || "";
        let image = "";
        if (dataUrl) {
          const decoded = dataUrlToBytes(dataUrl);
          if (decoded) {
            image = imageFilenameFor(p.code, p.id, decoded.ext, taken);
            images.set(image, decoded.bytes);
          } else {
            failed++;
            void reportErrorToLog(
              this.errorsRepo,
              "EXPORT_PRODUK",
              "export.produk",
              new Error("ImageDecodeError"),
              `image decode failed for product id ${p.id}`,
            );
          }
        }
        out.push({
          id: p.id,
          code: p.code,
          name: p.name,
          currency: p.currency,
          jpy: p.jpy,
          idr: p.idr,
          hargaBeli: p.hargaBeli,
          kursBeli: p.kursBeli,
          weight: p.weight,
          note: p.note,
          ...(p.kursJual !== undefined ? { kursJual: p.kursJual } : {}),
          image,
        });
      }
      records = out;
    }
    updateProgress({
      step: `Menyusun ${kind}.json dan ${kind}.csv`,
      percent: 30,
      stageIndex: 1,
      count: `${records.length} ${label}`,
    });
    const { blob, filename } = await buildTransferZip(kind, records, images, {
      onCompressProgress: (p) =>
        updateProgress({
          step: "Mengompres ZIP",
          percent: 35 + Math.round(p * 0.55),
          stageIndex: 2,
        }),
    });
    updateProgress({ step: "Menyimpan file", percent: 100, stageIndex: 3 });
    hideProgress();
    await this.logActivity("data", `Export ${label}: ${records.length} ${label}`);
    return { blob, filename, count: records.length, failed, sizeBytes: blob.size };
  }

  // Resolves each incoming produk record's photo to a data URL (ZIP),
  // an explicit no-photo (JSON), or unknown (CSV carries no photos).
  private incomingProductImages(preview: {
    source: ParsedTransferFile["source"];
    records: CustomerRecord[] | ProductRecord[];
    images: Map<string, string>;
  }): (string | null)[] {
    return (preview.records as ProductRecord[]).map((record) => {
      if (preview.source === "csv") return null;
      return record.image ? (preview.images.get(record.image) ?? "") : "";
    });
  }

  // Local produk photos keyed by product id (images store first,
  // legacy inline img second), for conflict photo comparison.
  private async productImageMap(products: Product[]): Promise<Map<number, string>> {
    const map = new Map<number, string>();
    for (const p of products) {
      map.set(p.id, (await this.imagesRepo.get(`prod-${p.id}`)) || p.img || "");
    }
    return map;
  }

  // Reads and validates an import file and plans the merge against
  // local data. Nothing changes until applyImport.
  async previewImport(kind: TransferKind, file: File): Promise<ImportPreview> {
    const code = kind === "customer" ? "IMPORT_CUSTOMER" : "IMPORT_PRODUK";
    return this.guarded(code, `import.${kind}`, () =>
      this.withTransferProgress(() => this.previewImportInner(kind, file)),
    );
  }

  private async previewImportInner(kind: TransferKind, file: File): Promise<ImportPreview> {
    this.assertImportAllowed();
    const label = kind === "customer" ? "customer" : "produk";
    showProgress({
      title: `Mengimport ${label}`,
      step: `Membaca ${file.name}`,
      percent: 5,
      stages: [
        `Membaca ${file.name}`,
        "Memeriksa format file",
        "Memeriksa data",
        "Menunggu keputusan konflik",
      ],
      stageIndex: 0,
    });
    const parsed = await parseTransferFile(file, kind);
    const formatLabel =
      parsed.source === "zip" ? "JSON di dalam ZIP" : parsed.source.toUpperCase();
    updateProgress({
      step: `Format ${formatLabel} ditemukan, ${parsed.records.length} ${label}`,
      percent: 45,
      stageIndex: 1,
    });
    let newCount: number;
    let identicalCount: number;
    let conflicts: ImportConflictView[];
    if (kind === "customer") {
      const plan = planCustomerImport(
        await this.buyersRepo.listAll(),
        parsed.records as CustomerRecord[],
      );
      newCount = plan.news.length;
      identicalCount = plan.identical;
      conflicts = plan.conflicts.map((c) => ({ key: c.key, title: c.title, diffs: c.diffs }));
    } else {
      const products = await this.productsRepo.listAll();
      const plan = planProductImport(
        products,
        await this.productImageMap(products),
        parsed.records as ProductRecord[],
        this.incomingProductImages(parsed),
      );
      newCount = plan.news.length;
      identicalCount = plan.identical;
      conflicts = plan.conflicts.map((c) => ({ key: c.key, title: c.title, diffs: c.diffs }));
    }
    updateProgress({
      step: `Memeriksa data: ${newCount} baru, ${conflicts.length + identicalCount} sudah ada`,
      percent: 80,
      stageIndex: 2,
    });
    updateProgress({ step: "Menunggu keputusan konflik", percent: 100, stageIndex: 3 });
    hideProgress();
    return {
      kind,
      fileName: file.name,
      source: parsed.source,
      total: parsed.records.length,
      newCount,
      identicalCount,
      conflicts,
      records: parsed.records,
      images: parsed.images,
    };
  }

  // Applies a previewed import with the user's per-conflict choices
  // (default: keep mine). Re-plans against current data first, then
  // writes everything in one transaction through the repositories,
  // so sync outbox hooks and the activity log capture the changes.
  async applyImport(
    preview: ImportPreview,
    choices: Record<string, ImportChoice>,
  ): Promise<ImportSummary> {
    const code = preview.kind === "customer" ? "IMPORT_CUSTOMER" : "IMPORT_PRODUK";
    return this.guarded(code, `import.${preview.kind}`, () =>
      this.withTransferProgress(() => this.applyImportInner(preview, choices)),
    );
  }

  private async applyImportInner(
    preview: ImportPreview,
    choices: Record<string, ImportChoice>,
  ): Promise<ImportSummary> {
    this.assertImportAllowed();
    const kind = preview.kind;
    const label = kind === "customer" ? "customer" : "produk";
    showProgress({
      title: `Mengimport ${label}`,
      step: "Memeriksa ulang data",
      percent: 10,
      stages: ["Memeriksa ulang data", "Menyimpan hasil import", "Selesai"],
      stageIndex: 0,
    });
    const summary =
      kind === "customer"
        ? await this.applyCustomerImport(preview, choices)
        : await this.applyProductImport(preview, choices);
    updateProgress({ step: "Selesai", percent: 100, stageIndex: 2 });
    hideProgress();
    await this.logActivity(
      "data",
      `Import ${label}: ${summary.added} baru, ${summary.updated} diperbarui, ${summary.skipped} dilewati`,
    );
    return summary;
  }

  // Customer apply: new records get fresh local ids (custId kept),
  // file-chosen conflicts overwrite in place and propagate a name
  // change to orders and invoices like saveBuyer does.
  private async applyCustomerImport(
    preview: ImportPreview,
    choices: Record<string, ImportChoice>,
  ): Promise<ImportSummary> {
    const [buyers, orders, invoices, meta] = await Promise.all([
      this.buyersRepo.listAll(),
      this.ordersRepo.listAll(),
      this.invoicesRepo.listAll(),
      this.metaRepo.getMeta(),
    ]);
    const plan = planCustomerImport(buyers, preview.records as CustomerRecord[]);
    const puts: Buyer[] = [];
    for (const record of plan.news) {
      const id = meta.nextBuyerId++;
      puts.push({
        id,
        name: record.name,
        city: record.city,
        wa: record.wa,
        note: record.note,
        custId: record.custId || custIdFor(id),
        createdDate: record.createdDate || todayLocal(),
        changeLog: record.changeLog,
      });
    }
    let updated = 0;
    const renamed: { id: number; oldName: string; newName: string }[] = [];
    for (const conflict of plan.conflicts) {
      if (choices[conflict.key] !== "file") continue;
      const record = conflict.incoming;
      puts.push({
        id: conflict.existing.id,
        name: record.name,
        city: record.city,
        wa: record.wa,
        note: record.note,
        custId: record.custId || conflict.existing.custId,
        createdDate: record.createdDate || conflict.existing.createdDate,
        changeLog: record.changeLog,
      });
      if (conflict.existing.name !== record.name) {
        renamed.push({
          id: conflict.existing.id,
          oldName: conflict.existing.name,
          newName: record.name,
        });
      }
      updated++;
    }
    const changedOrders: Order[] = [];
    const changedInvoices: InvoiceRef[] = [];
    for (const rename of renamed) {
      for (const order of orders) {
        if (order.buyerId === rename.id || (!order.buyerId && order.buyerName === rename.oldName)) {
          order.buyerName = rename.newName;
          if (!order.buyerId) order.buyerId = rename.id;
          changedOrders.push(order);
        }
      }
      for (const invoice of invoices) {
        if (invoice.buyerId === rename.id || (!invoice.buyerId && invoice.buyerName === rename.oldName)) {
          invoice.buyerName = rename.newName;
          if (!invoice.buyerId) invoice.buyerId = rename.id;
          changedInvoices.push(invoice);
        }
      }
    }
    updateProgress({ step: "Menyimpan hasil import", percent: 55, stageIndex: 1 });
    await this.inTransaction(["buyers", "orders", "invoices", "meta"], async () => {
      if (puts.length > 0) await this.buyersRepo.putMany(puts);
      if (changedOrders.length > 0) await this.putOrders(changedOrders);
      for (const invoice of changedInvoices) await this.invoicesRepo.put(invoice);
      await this.metaRepo.putMeta(meta);
    });
    return {
      added: plan.news.length,
      updated,
      skipped: plan.identical + (plan.conflicts.length - updated),
    };
  }

  // Produk apply: new records get fresh local ids (code kept),
  // file-chosen conflicts overwrite in place; a CSV import carries
  // no photos, so existing photos survive it untouched.
  private async applyProductImport(
    preview: ImportPreview,
    choices: Record<string, ImportChoice>,
  ): Promise<ImportSummary> {
    const [products, meta] = await Promise.all([
      this.productsRepo.listAll(),
      this.metaRepo.getMeta(),
    ]);
    const incomingImages = this.incomingProductImages(preview);
    const records = preview.records as ProductRecord[];
    const imageOf = new Map<ProductRecord, string | null>();
    records.forEach((record, i) => imageOf.set(record, incomingImages[i]));
    const plan = planProductImport(
      products,
      await this.productImageMap(products),
      records,
      incomingImages,
    );
    const puts: Product[] = [];
    const imagePuts: { id: number; dataUrl: string }[] = [];
    const imageDeletes: number[] = [];
    const toProduct = (id: number, record: ProductRecord): Product => ({
      id,
      code: record.code,
      name: record.name || record.code,
      currency: record.currency,
      jpy: record.jpy,
      idr: record.idr,
      hargaBeli: record.hargaBeli,
      kursBeli: record.kursBeli,
      weight: record.weight,
      note: record.note,
      img: "",
      ...(record.kursJual !== undefined ? { kursJual: record.kursJual } : {}),
    });
    for (const record of plan.news) {
      const id = meta.nextProductId++;
      puts.push(toProduct(id, record));
      const image = imageOf.get(record);
      if (image) imagePuts.push({ id, dataUrl: image });
    }
    let updated = 0;
    for (const conflict of plan.conflicts) {
      if (choices[conflict.key] !== "file") continue;
      const record = conflict.incoming;
      puts.push(toProduct(conflict.existing.id, record));
      const image = imageOf.get(record);
      if (image === "") imageDeletes.push(conflict.existing.id);
      else if (image) imagePuts.push({ id: conflict.existing.id, dataUrl: image });
      updated++;
    }
    updateProgress({ step: "Menyimpan hasil import", percent: 55, stageIndex: 1 });
    await this.inTransaction(["products", "images", "meta"], async () => {
      if (puts.length > 0) await this.productsRepo.putMany(puts);
      for (const put of imagePuts) await this.imagesRepo.put(`prod-${put.id}`, put.dataUrl);
      for (const id of imageDeletes) await this.imagesRepo.delete(`prod-${id}`);
      await this.metaRepo.putMeta(meta);
    });
    return {
      added: plan.news.length,
      updated,
      skipped: plan.identical + (plan.conflicts.length - updated),
    };
  }

  // The old DataManager._doDeleteAll, after the double confirmation:
  // PERMANENT (not to trash) — every order, invoice, buyer, product,
  // folder, photo and trash entry is cleared and the id counters reset
  // to 1. Settings, kurs, logo and ops survive in meta, so the next
  // load starts empty again.
  async clearAllData(): Promise<void> {
    this.assertWritable();
    await this.guarded("S01", "data.wipe", () => this.clearAllDataInner());
    await syncEngine.notifyDatasetReplaced().catch(() => undefined);
  }

  private async clearAllDataInner(): Promise<void> {
    await Promise.all([
      this.ordersRepo.clear(),
      this.invoicesRepo.clear(),
      this.buyersRepo.clear(),
      this.productsRepo.clear(),
      this.imagesRepo.clear(),
      this.trashRepo.clear(),
      this.foldersRepo.clear(),
      this.activityRepo.clear(),
    ]);
    const meta = await this.metaRepo.getMeta();
    meta.nextOrderId = 1;
    meta.nextInvId = 1;
    meta.nextBuyerId = 1;
    meta.nextProductId = 1;
    meta.nextFolderId = 1;
    await this.metaRepo.putMeta(meta);
  }

  // ── Visual ZIP restore (v0.9.0) ───────────────────────────────
  // The old ImportManager.previewJSON / _mergeIntoState /
  // replaceFromBackup, over the Dexie repositories. The UI parses
  // the file first (previewRestore), shows the summary, and only
  // then calls merge or replace with the parsed data.

  async previewRestore(file: File): Promise<{ summary: BackupSummary; data: LegacyBackupData }> {
    return this.guarded("D03", "restore.preview", () =>
      this.withProgress(async () => {
        showProgress({
          title: "Mengimpor Data...",
          step: "Membaca file backup...",
          percent: 5,
        });
        const data = await parseLegacyBackup(file);
        updateProgress({ step: "Memeriksa isi backup...", percent: 60 });
        const current = await this.loadFull();
        const result = {
          summary: summarizeBackup(data, file, { ...current, trash: current.trashCount }),
          data,
        };
        hideProgress();
        return result;
      }),
    );
  }

  async restoreMerge(data: LegacyBackupData): Promise<RestoreResult> {
    this.assertWritable();
    const result = await this.guarded("D03", "restore.merge", () =>
      this.withProgress(() => this.restoreMergeInner(data)),
    );
    await syncEngine.notifyDatasetMerged().catch(() => undefined);
    return result;
  }

  private async restoreMergeInner(data: LegacyBackupData): Promise<RestoreResult> {
    showProgress({
      title: "Mengimpor Data...",
      step: "Membaca data backup...",
      percent: 5,
    });
    const [orders, buyers, products, invoices, meta, trash] = await Promise.all([
      this.ordersRepo.listAll(),
      this.buyersRepo.listAll(),
      this.productsRepo.listAll(),
      this.invoicesRepo.listAll(),
      this.metaRepo.getMeta(),
      this.trashRepo.listAll(),
    ]);
    const added = { orders: 0, invoices: 0, buyers: 0, products: 0, trash: 0 };
    const skipped = { orders: 0, invoices: 0, buyers: 0, products: 0, trash: 0 };
    const pendingImages: { key: string | number; imgData: string }[] = [];
    const pendingProofs: { orderId: number; payId: number; imgData: string }[] = [];

    // 1. Buyers — dedupe by custId (name fallback); a duplicate
    // remaps to the existing buyer, a new one gets a fresh id.
    updateProgress({ step: "Menggabungkan pembeli...", percent: 20 });
    const buyerIdMap = new Map<number | string, number>();
    const newBuyers: Buyer[] = [];
    for (const raw of legacyArray(data.buyers)) {
      const b = normalizeBuyer(raw);
      const key = b.custId ? `c:${b.custId}` : `n:${b.name}`;
      const dup = [...buyers, ...newBuyers].find(
        (x) => (x.custId ? `c:${x.custId}` : `n:${x.name}`) === key,
      );
      if (dup) {
        buyerIdMap.set(raw.id as number | string, dup.id);
        skipped.buyers++;
        continue;
      }
      b.id = meta.nextBuyerId++;
      buyerIdMap.set(raw.id as number | string, b.id);
      newBuyers.push(b);
      added.buyers++;
    }

    // 2. Orders — idempotent: an id that already exists is skipped,
    // current data is never overwritten. New orders get a fresh id
    // with buyerId remapped; photos move to the images store.
    const orderIdMap = new Map<number | string, number>();
    const newOrders: Order[] = [];
    const liveOrderIds = new Set(orders.map((o) => o.id));
    for (const raw of legacyArray(data.orders)) {
      const rawId = raw.id as number | string;
      if (liveOrderIds.has(Number(rawId))) {
        orderIdMap.set(rawId, Number(rawId));
        skipped.orders++;
        continue;
      }
      const imgData = typeof raw.img === "string" ? raw.img : "";
      const rawPayments = legacyArray(raw.payments);
      const o = normalizeOrder(raw as unknown as LegacyOrder);
      o.id = meta.nextOrderId++;
      orderIdMap.set(rawId, o.id);
      if (o.buyerId != null && buyerIdMap.has(o.buyerId)) {
        o.buyerId = buyerIdMap.get(o.buyerId)!;
      } else if (o.buyerId == null) {
        const byName = [...buyers, ...newBuyers].find((x) => x.name === o.buyerName);
        if (byName) o.buyerId = byName.id;
      }
      o.img = "";
      for (const p of o.payments ?? []) {
        const rawPay = rawPayments.find((rp) => Number(rp.id) === p.id);
        const proof = rawPay && typeof rawPay.proofImg === "string" ? rawPay.proofImg : "";
        if (proof) {
          p.hasProof = true;
          pendingProofs.push({ orderId: o.id, payId: p.id, imgData: proof });
        }
      }
      if (!o.statusLog || o.statusLog.length === 0) {
        o.statusLog = [
          {
            status: o.status || "ORDERED",
            at: o.date ? `${o.date}T00:00:00.000Z` : new Date().toISOString(),
            note: "Restore dari JSON",
          },
        ];
      }
      newOrders.push(o);
      added.orders++;
      if (imgData) pendingImages.push({ key: o.id, imgData });
    }

    // 3. Products — dedupe by code+name; a duplicate remaps, and a
    // backup photo restores onto a duplicate that has none.
    updateProgress({ step: "Menggabungkan produk...", percent: 50 });
    const productIdMap = new Map<number | string, number>();
    const newProducts: Product[] = [];
    for (const raw of legacyArray(data.products)) {
      const p = normalizeProduct(raw);
      const key = `${p.code}\0${p.name}`;
      const dup = [...products, ...newProducts].find((x) => `${x.code}\0${x.name}` === key);
      const imgData = typeof raw.img === "string" ? raw.img : "";
      if (dup) {
        productIdMap.set(raw.id as number | string, dup.id);
        skipped.products++;
        if (imgData && !(await this.imagesRepo.get(`prod-${dup.id}`))) {
          pendingImages.push({ key: `prod-${dup.id}`, imgData });
        }
        continue;
      }
      p.id = meta.nextProductId++;
      productIdMap.set(raw.id as number | string, p.id);
      p.img = "";
      newProducts.push(p);
      added.products++;
      if (imgData) pendingImages.push({ key: `prod-${p.id}`, imgData });
    }

    // Product references in the newly merged orders follow the map.
    for (const o of newOrders) {
      if (o.productId != null && productIdMap.has(o.productId)) {
        o.productId = productIdMap.get(o.productId)!;
      }
    }

    // 4. Invoices — skip when the number already exists; otherwise a
    // fresh id with orderIds / buyerId remapped to local ids.
    const invoiceIdMap = new Map<number | string, number>();
    const newInvoices: InvoiceRef[] = [];
    for (const raw of legacyArray(data.invoices)) {
      const inv = normalizeInvoice(raw);
      const existing = [...invoices, ...newInvoices].find((i) => i.invNo === inv.invNo);
      if (existing) {
        invoiceIdMap.set(raw.id as number | string, existing.id);
        skipped.invoices++;
        continue;
      }
      inv.id = meta.nextInvId++;
      invoiceIdMap.set(raw.id as number | string, inv.id);
      // Merge ignores folders (v0.10.0): a merged-in invoice lands
      // at root, so it can never hide inside a folder that does
      // not exist locally.
      inv.folderId = null;
      inv.orderIds = (inv.orderIds ?? []).map((oid) =>
        orderIdMap.has(oid) ? orderIdMap.get(oid)! : oid,
      );
      if (inv.buyerId && buyerIdMap.has(inv.buyerId)) {
        inv.buyerId = buyerIdMap.get(inv.buyerId)!;
      } else if (!inv.buyerId) {
        const byName = [...buyers, ...newBuyers].find((x) => x.name === inv.buyerName);
        if (byName) inv.buyerId = byName.id;
      }
      newInvoices.push(inv);
      added.invoices++;
    }

    // A merged order whose invNo belongs to an invoice that already
    // exists joins that invoice's orderIds — otherwise it would show
    // as invoiced but never appear in the invoice paper.
    const modifiedInvoices = new Map<number, InvoiceRef>();
    for (const o of newOrders) {
      if (o.invNo == null) continue;
      const inv = [...invoices, ...newInvoices].find((i) => i.invNo === o.invNo);
      if (!inv || (inv.orderIds ?? []).includes(o.id)) continue;
      inv.orderIds = [...(inv.orderIds ?? []), o.id];
      modifiedInvoices.set(inv.id, inv);
    }

    // 5. Settings & logo only when the shop has no name yet (old
    // rule); the current profile is never overwritten by a merge.
    const backupSettings = (data.settings ?? {}) as Record<string, unknown>;
    if (backupSettings && !meta.settings.name) {
      meta.settings = { ...meta.settings, ...(backupSettings as Partial<AppSettings>) };
    }
    const backupMeta = (data.meta ?? {}) as Record<string, unknown>;
    if (typeof backupMeta.logoData === "string" && backupMeta.logoData && !meta.logoData) {
      meta.logoData = backupMeta.logoData;
    }

    // 6. Trash — a live twin wins, an existing trash id is skipped;
    // counters stay ahead of restored trash ids so they are never reused.
    // The live check includes the records just merged above.
    const liveByKind: Record<string, { id: number }[]> = {
      order: [...orders, ...newOrders],
      invoice: [...invoices, ...newInvoices],
      product: [...products, ...newProducts],
      buyer: [...buyers, ...newBuyers],
    };
    const existingTrashIds = new Set(trash.map((t) => t.id));
    const newTrash: LegacyTrashEntry[] = [];
    for (const raw of legacyArray(data.trash)) {
      const entry = raw as unknown as LegacyTrashEntry;
      if (!entry || !entry.data || entry.data.id == null) {
        skipped.trash++;
        continue;
      }
      const live = liveByKind[entry.kind];
      if (!live || live.some((x) => x.id === Number(entry.data.id))) {
        skipped.trash++;
        continue;
      }
      if (existingTrashIds.has(entry.id)) {
        skipped.trash++;
        continue;
      }
      const copy: LegacyTrashEntry = {
        ...entry,
        data: { ...entry.data },
        meta: { ...((entry.meta as Record<string, unknown> | undefined) ?? {}) },
      };
      if (entry.kind === "order") {
        const d = copy.data as unknown as LegacyOrder;
        if (d.img) pendingImages.push({ key: Number(d.id), imgData: d.img as string });
        (d.payments ?? []).forEach((p) => {
          if (p.proofImg) {
            pendingProofs.push({
              orderId: Number(d.id),
              payId: Number(p.id),
              imgData: p.proofImg as string,
            });
            p.hasProof = true;
            delete p.proofImg;
          }
        });
        d.img = "";
      }
      if (entry.kind === "product") {
        const d = copy.data as unknown as LegacyProduct;
        if (d.img) pendingImages.push({ key: `prod-${d.id}`, imgData: d.img as string });
        d.img = "";
      }
      const tMeta = copy.meta as Record<string, unknown>;
      if (Array.isArray(tMeta.unlinkedOrderIds)) {
        tMeta.unlinkedOrderIds = tMeta.unlinkedOrderIds.map(
          (oid) => orderIdMap.get(oid as number | string) ?? oid,
        );
      }
      if (Array.isArray(tMeta.memberInvoiceIds)) {
        tMeta.memberInvoiceIds = tMeta.memberInvoiceIds.map(
          (iid) => invoiceIdMap.get(iid as number | string) ?? iid,
        );
      }
      const nextKey = {
        order: "nextOrderId",
        invoice: "nextInvId",
        product: "nextProductId",
        buyer: "nextBuyerId",
      }[entry.kind] as "nextOrderId" | "nextInvId" | "nextProductId" | "nextBuyerId" | undefined;
      if (nextKey && typeof entry.data.id === "number") {
        meta[nextKey] = Math.max(meta[nextKey], entry.data.id + 1);
      }
      newTrash.push(copy);
      added.trash++;
    }

    // Kurs freeze (v1.0.1): imported orders keep their backup kurs
    // when present; ones without a stored kurs take the current
    // Settings kurs at import time and never follow a later change.
    const frozenMerge = freezeOrdersKurs(
      newOrders,
      meta.settings.kursJual || 130,
      meta.settings.kursBeli || 125,
    );
    await this.buyersRepo.putMany(newBuyers);
    await this.ordersRepo.putMany(frozenMerge.orders);
    await this.productsRepo.putMany(newProducts);
    await this.invoicesRepo.putMany(newInvoices);
    for (const inv of modifiedInvoices.values()) await this.invoicesRepo.put(inv);
    for (const t of newTrash) await this.trashRepo.put(t);
    for (const img of pendingImages) await this.imagesRepo.put(img.key, img.imgData);
    for (const proof of pendingProofs) {
      await this.imagesRepo.put(proofKey(proof.orderId, proof.payId), proof.imgData);
    }
    await this.metaRepo.putMeta(meta);
    const addedTotal =
      added.orders + added.invoices + added.buyers + added.products + added.trash;
    const skippedTotal =
      skipped.orders + skipped.invoices + skipped.buyers + skipped.products + skipped.trash;
    finishProgress({
      step: "Restore selesai.",
      count: `${addedTotal} ditambahkan · ${skippedTotal} dilewati`,
    });
    await this.logActivity("data", "Backup dipulihkan (digabung)");
    return { mode: "merge", added, skipped };
  }

  async restoreReplace(data: LegacyBackupData): Promise<RestoreResult> {
    this.assertWritable();
    const result = await this.guarded("D03", "restore.replace", () =>
      this.withProgress(() => this.restoreReplaceInner(data)),
    );
    await syncEngine.notifyDatasetReplaced().catch(() => undefined);
    return result;
  }

  // Replace clears everything first (settings, kurs and logo survive,
  // like the danger zone), then imports the backup with its original
  // ids — the database is empty, so nothing collides.
  private async restoreReplaceInner(data: LegacyBackupData): Promise<RestoreResult> {
    showProgress({
      title: "Mengimpor Data...",
      step: "Menghapus data lama...",
      percent: 5,
    });
    await this.clearAllDataInner();
    updateProgress({ step: "Menyalin data backup...", percent: 30 });
    const meta = await this.metaRepo.getMeta();
    const pendingImages: { key: string | number; imgData: string }[] = [];
    const pendingProofs: { orderId: number; payId: number; imgData: string }[] = [];
    const added = { orders: 0, invoices: 0, buyers: 0, products: 0, trash: 0 };

    const orders: Order[] = [];
    for (const raw of legacyArray(data.orders)) {
      const imgData = typeof raw.img === "string" ? raw.img : "";
      const rawPayments = legacyArray(raw.payments);
      const o = normalizeOrder(raw as unknown as LegacyOrder);
      o.img = "";
      for (const p of o.payments ?? []) {
        const rawPay = rawPayments.find((rp) => Number(rp.id) === p.id);
        const proof = rawPay && typeof rawPay.proofImg === "string" ? rawPay.proofImg : "";
        if (proof) {
          p.hasProof = true;
          pendingProofs.push({ orderId: o.id, payId: p.id, imgData: proof });
        }
      }
      if (!o.statusLog || o.statusLog.length === 0) {
        o.statusLog = [
          {
            status: o.status || "ORDERED",
            at: o.date ? `${o.date}T00:00:00.000Z` : new Date().toISOString(),
            note: "Restore dari JSON",
          },
        ];
      }
      orders.push(o);
      added.orders++;
      if (imgData) pendingImages.push({ key: o.id, imgData });
    }

    const buyers: Buyer[] = [];
    for (const raw of legacyArray(data.buyers)) {
      buyers.push(normalizeBuyer(raw));
      added.buyers++;
    }

    const products: Product[] = [];
    for (const raw of legacyArray(data.products)) {
      const p = normalizeProduct(raw);
      const imgData = typeof raw.img === "string" ? raw.img : "";
      p.img = "";
      products.push(p);
      added.products++;
      if (imgData) pendingImages.push({ key: `prod-${p.id}`, imgData });
    }

    const invoices: InvoiceRef[] = [];
    for (const raw of legacyArray(data.invoices)) {
      invoices.push(normalizeInvoice(raw));
      added.invoices++;
    }

    // Folders come back with their original ids (replace only —
    // merge ignores them, see restoreMergeInner).
    const folders: InvoiceFolder[] = [];
    for (const raw of legacyArray(data.folders)) {
      const f = normalizeFolder(raw as Record<string, unknown>);
      if (!f.id || !f.name) continue;
      folders.push(f);
    }

    const trash: LegacyTrashEntry[] = [];
    for (const raw of legacyArray(data.trash)) {
      const entry = raw as unknown as LegacyTrashEntry;
      if (!entry || !entry.data || entry.data.id == null) continue;
      const copy: LegacyTrashEntry = { ...entry, data: { ...entry.data } };
      if (entry.kind === "order") {
        const d = copy.data as unknown as LegacyOrder;
        if (d.img) pendingImages.push({ key: Number(d.id), imgData: d.img as string });
        (d.payments ?? []).forEach((p) => {
          if (p.proofImg) {
            pendingProofs.push({
              orderId: Number(d.id),
              payId: Number(p.id),
              imgData: p.proofImg as string,
            });
            p.hasProof = true;
            delete p.proofImg;
          }
        });
        d.img = "";
      }
      if (entry.kind === "product") {
        const d = copy.data as unknown as LegacyProduct;
        if (d.img) pendingImages.push({ key: `prod-${d.id}`, imgData: d.img as string });
        d.img = "";
      }
      trash.push(copy);
      added.trash++;
    }

    // Counters: the backup's saved counters, or max id + 1 — never
    // below the imported ids, so a new record never reuses one.
    const backupMeta = (data.meta ?? {}) as Record<string, unknown>;
    const savedNext = (key: string): number => {
      const fromMeta = Number(backupMeta[key]);
      const fromTop = Number((data as Record<string, unknown>)[key]);
      return Number.isFinite(fromMeta) && fromMeta > 0
        ? fromMeta
        : Number.isFinite(fromTop) && fromTop > 0
          ? fromTop
          : 1;
    };
    const maxId = (rows: { id: number }[]): number =>
      rows.reduce((m, r) => Math.max(m, r.id || 0), 0);
    meta.nextOrderId = Math.max(savedNext("nextOrderId"), maxId(orders) + 1);
    meta.nextInvId = Math.max(savedNext("nextInvId"), maxId(invoices) + 1);
    meta.nextBuyerId = Math.max(savedNext("nextBuyerId"), maxId(buyers) + 1);
    meta.nextProductId = Math.max(savedNext("nextProductId"), maxId(products) + 1);
    meta.nextFolderId = Math.max(savedNext("nextFolderId"), maxId(folders) + 1);

    // Kurs freeze (v1.0.1): same rule as merge — an imported order
    // without a stored kurs takes the current Settings kurs at import
    // time (settings survive the wipe) and never follows a later change.
    const frozenReplace = freezeOrdersKurs(
      orders,
      meta.settings.kursJual || 130,
      meta.settings.kursBeli || 125,
    );
    await this.buyersRepo.putMany(buyers);
    await this.ordersRepo.putMany(frozenReplace.orders);
    await this.productsRepo.putMany(products);
    await this.invoicesRepo.putMany(invoices);
    for (const f of folders) await this.foldersRepo.put(f);
    for (const t of trash) await this.trashRepo.put(t);
    for (const img of pendingImages) await this.imagesRepo.put(img.key, img.imgData);
    for (const proof of pendingProofs) {
      await this.imagesRepo.put(proofKey(proof.orderId, proof.payId), proof.imgData);
    }
    await this.metaRepo.putMeta(meta);
    const addedTotal =
      added.orders + added.invoices + added.buyers + added.products + added.trash;
    finishProgress({
      step: "Restore selesai.",
      count: `${addedTotal} data dipulihkan`,
    });
    await this.logActivity("data", "Backup dipulihkan (diganti)");
    return {
      mode: "replace",
      added,
      skipped: { orders: 0, invoices: 0, buyers: 0, products: 0, trash: 0 },
    };
  }
}

// The old app's 250 MB storage limit (Storage.getStorageInfo).
export const STORAGE_LIMIT_MB = 250;
