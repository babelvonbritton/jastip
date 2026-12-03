// Business logic for the Beranda slice: loading (with the old app's
// seed + trim-to-recent rules), saveOrder, payments, delete-to-trash,
// bulk status, and legacy ZIP export. Pure orchestration over the
// repositories — no DOM, no React — so it is unit-testable with
// fake-indexeddb.

import type { JastipDatabase } from "../db/index";
import {
  DexieBuyerRepository,
  DexieImageRepository,
  DexieInvoiceRepository,
  DexieMetaRepository,
  DexieOrderRepository,
  DexieProductRepository,
  DexieTrashRepository,
  proofKey,
  type BuyerRepository,
  type ImageRepository,
  type InvoiceRepository,
  type MetaRepository,
  type OrderRepository,
  type ProductRepository,
  type TrashRepository,
} from "../db/repositories";
import type { LegacyBackupData, LegacyTrashEntry } from "../db/types";
import { buildLegacyBackup, zipToBase64 } from "../backup/legacy";
import type { OpsEntry } from "../omzet/profit";
import type {
  AppSettings,
  Buyer,
  InvoiceRef,
  MetaRecord,
  Order,
  OrderStatus,
  Payment,
  Product,
} from "./types";
import { DEFAULT_META } from "./types";
import { buildFullCsv } from "./csv";
import { SEED } from "./seed";
import { recentCutoff, todayLocal } from "./money";
import { trimToRecent } from "./filters";

export interface OrdersData {
  orders: Order[];
  buyers: Buyer[];
  products: Product[];
  invoices: InvoiceRef[];
  meta: MetaRecord;
  trashCount: number;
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

export class OrdersStore {
  constructor(
    private readonly ordersRepo: OrderRepository,
    private readonly buyersRepo: BuyerRepository,
    private readonly productsRepo: ProductRepository,
    private readonly invoicesRepo: InvoiceRepository,
    private readonly metaRepo: MetaRepository,
    private readonly trashRepo: TrashRepository,
    private readonly imagesRepo: ImageRepository,
  ) {}

  static create(db: JastipDatabase): OrdersStore {
    return new OrdersStore(
      new DexieOrderRepository(db),
      new DexieBuyerRepository(db),
      new DexieProductRepository(db),
      new DexieInvoiceRepository(db),
      new DexieMetaRepository(db),
      new DexieTrashRepository(db),
      new DexieImageRepository(db),
    );
  }

  // Load with the old app's rules: seed when truly empty, then trim the
  // in-memory orders to the recent window (invoices are never trimmed).
  async load(): Promise<OrdersData> {
    const count = await this.ordersRepo.count();
    // Seed only on a true first run: after a danger-zone wipe the meta
    // row survives (settings are kept), so an empty orders table must
    // NOT re-seed the demo data back — and neither must deleting every
    // order one by one.
    const metaExists = await this.metaRepo.exists();
    if (count === 0 && !metaExists) {
      await this.buyersRepo.putMany(SEED.buyers);
      await this.productsRepo.putMany(SEED.products);
      await this.ordersRepo.putMany(SEED.orders);
      await this.invoicesRepo.put(SEED.invoice);
      await this.metaRepo.putMeta(DEFAULT_META);
    }
    const [orders, buyers, products, invoices, meta, trashCount] = await Promise.all([
      this.ordersRepo.listAll(),
      this.buyersRepo.listAll(),
      this.productsRepo.listAll(),
      this.invoicesRepo.listAll(),
      this.metaRepo.getMeta(),
      this.trashRepo.count(),
    ]);
    return {
      orders: trimToRecent(orders, invoices, recentCutoff(6)),
      buyers,
      products,
      invoices,
      meta,
      trashCount,
    };
  }

  // Full, untrimmed data for backup export (the old loadAllOrders()).
  async loadFull(): Promise<OrdersData> {
    const [orders, buyers, products, invoices, meta, trashCount] = await Promise.all([
      this.ordersRepo.listAll(),
      this.buyersRepo.listAll(),
      this.productsRepo.listAll(),
      this.invoicesRepo.listAll(),
      this.metaRepo.getMeta(),
      this.trashRepo.count(),
    ]);
    return { orders, buyers, products, invoices, meta, trashCount };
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

  // The old OrderManager.saveOrder(), ported verbatim in behavior:
  // buyer-name validation, price/extra-fee currency conversion, hargaBeli
  // resolution, invNo reconciliation, product/buyer auto-create, Dibayar
  // handling, photo deletion. Returns warnings (e.g. invoice not found)
  // for the UI to toast.
  async saveOrder(input: SaveOrderInput): Promise<{ order: Order; warnings: string[] }> {
    const warnings: string[] = [];
    const buyerName = input.buyerName.trim();
    if (!buyerName) throw new Error("Nama customer wajib diisi!");
    const [orders, buyers, products, invoices, meta] = await Promise.all([
      this.ordersRepo.listAll(),
      this.buyersRepo.listAll(),
      this.productsRepo.listAll(),
      this.invoicesRepo.listAll(),
      this.metaRepo.getMeta(),
    ]);
    const kj = meta.settings.kursJual || 130;
    const kb = input.kursBeli || meta.settings.kursBeli || 125;
    const kjEff = input.kursJualCustom > 0 ? input.kursJualCustom : kj;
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
      kursJualCustom: input.kursJualCustom,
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
      const prev = orders.find((x) => x.id === input.editId);
      if (!prev) throw new Error("Pesanan tidak ditemukan.");
      order.id = input.editId;
      order.payments = prev.payments || [];
      order.batch = prev.batch ?? null;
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

    await this.ordersRepo.put(order);
    for (const iv of invSyncTargets) await this.invoicesRepo.put(iv);
    await this.metaRepo.putMeta(meta);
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
    await this.ordersRepo.put(order);
    if (proofB64) await this.imagesRepo.put(proofKey(orderId, newId), proofB64);
    return order;
  }

  // Immutable ledger reversal (old deletePayment): the original entry
  // is marked REVERSED and a REVERSAL entry with the flipped amount is
  // appended, so paid = sum(amount) stays correct.
  async reversePayment(orderId: number, payId: number): Promise<Order> {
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
    await this.ordersRepo.put(order);
    return order;
  }

  // Delete to trash (old deleteOrder): the order record moves to the
  // trash store with a 7-day expiry; its photo and payment proofs stay
  // in the images store until permanent purge.
  async deleteToTrash(ids: number[]): Promise<void> {
    const now = new Date();
    const expires = new Date(now.getTime() + TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    for (const id of ids) {
      const order = await this.ordersRepo.get(id);
      if (!order) continue;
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
          await this.ordersRepo.put(o);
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
      return mine && o.status !== "DELIVERED" && o.status !== "CANCELED";
    }).length;
  }

  // Delete a buyer to trash (old deleteBuyer + TrashManager.trash):
  // the buyer record moves to the trash store with a 7-day expiry;
  // its orders are NOT deleted. No fly-to-trash animation in the
  // rebuild (toast only, like the order delete flow).
  async deleteBuyerToTrash(id: number): Promise<void> {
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
  }

  // Save a product (old ProductManager.saveProduct): code required.
  // There is NO name field in the old modal — name is set to the code
  // on every save, so editing a seed product (whose name differs from
  // its code, e.g. "Lip Tint Etude") overwrites its name with the
  // code. Ported as-is. A new product gets id = nextProductId++; an
  // edit keeps id and kursBeli (the order-derived buy rate, not a
  // modal field) and the lean record (img stays ''). The photo lives
  // in the images store under 'prod-<id>'.
  async saveProduct(input: SaveProductInput): Promise<SaveProductResult> {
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
    if (input.editId == null) {
      id = meta.nextProductId++;
      base.id = id;
      await this.productsRepo.put(base);
      await this.metaRepo.putMeta(meta);
    } else {
      const old = products.find((p) => p.id === input.editId);
      if (!old) return { ok: false, reason: "not-found" };
      id = old.id;
      base.id = id;
      base.kursBeli = old.kursBeli || 0;
      await this.productsRepo.put(base);
    }
    if (input.imgDeleted) await this.imagesRepo.delete(`prod-${id}`);
    else if (input.imgB64) await this.imagesRepo.put(`prod-${id}`, input.imgB64);
    return { ok: true, product: base };
  }

  // Orders using a product (old deleteProduct warning count).
  // Counted from the full Dexie data, not the trimmed list, so the
  // delete warning never misses an old order.
  async countOrdersForProduct(productId: number): Promise<number> {
    const orders = await this.ordersRepo.listAll();
    return orders.filter((o) => o.productId === productId).length;
  }

  // Delete a product to trash (old deleteProduct + TrashManager.trash):
  // the product record moves to the trash store with a 7-day expiry,
  // img stripped from the trashed copy; its photo stays in the images
  // store until permanent purge. Its orders are NOT deleted.
  async deleteProductToTrash(id: number): Promise<void> {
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
  }

  // Bulk status (old _applyStatus): only orders whose status actually
  // changes get a statusLog entry ('Bulk update') and a write; frozen
  // invoice snapshots follow the new status.
  async applyBulkStatus(ids: number[], newStatus: OrderStatus): Promise<{ changed: number }> {
    const [orders, invoices] = await Promise.all([
      this.ordersRepo.listAll(),
      this.invoicesRepo.listAll(),
    ]);
    let changed = 0;
    const modifiedInvoices = new Map<number, InvoiceRef>();
    for (const id of ids) {
      const order = orders.find((o) => o.id === id);
      if (!order || order.status === newStatus || order._archived) continue;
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
      await this.ordersRepo.put(order);
      changed++;
    }
    for (const inv of modifiedInvoices.values()) await this.invoicesRepo.put(inv);
    return { changed };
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
    const [orders, invoices, buyers, meta] = await Promise.all([
      this.ordersRepo.listAll(),
      this.invoicesRepo.listAll(),
      this.buyersRepo.listAll(),
      this.metaRepo.getMeta(),
    ]);
    const buyer = buyers.find((b) => b.id === input.buyerId);
    if (!buyer) throw new Error("Pilih customer!");
    if (input.orderIds.length === 0) throw new Error("Pilih minimal 1 pesanan!");
    const invNo = this.nextInvNo(invoices);
    meta.nextInvId = invNo + 1;
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const inv: InvoiceRef = {
      id: invoices.length ? Math.max(...invoices.map((x) => x.id)) + 1 : 1,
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
    for (const o of updatedOrders) await this.ordersRepo.put(o);
    for (const iv of touchedInvoices.values()) await this.invoicesRepo.put(iv);
    await this.metaRepo.putMeta(meta);
    return inv;
  }

  // Update an invoice (old updateInvoice): orders unchecked from the
  // invoice go back to "tanpa invoice" with the default 🛒 batch
  // marker; newly checked ones are tagged and detached elsewhere.
  // The old kursJual is dropped — an invoice always follows the
  // per-order custom kurs or the general setting.
  async updateInvoice(id: number, input: SaveInvoiceInput): Promise<InvoiceRef> {
    const [orders, invoices, buyers] = await Promise.all([
      this.ordersRepo.listAll(),
      this.invoicesRepo.listAll(),
      this.buyersRepo.listAll(),
    ]);
    const inv = invoices.find((x) => x.id === id);
    if (!inv) throw new Error("Invoice tidak ditemukan.");
    const buyer = buyers.find((b) => b.id === input.buyerId);
    if (!buyer) throw new Error("Pilih customer!");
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
    for (const o of [...retagged, ...untagged]) await this.ordersRepo.put(o);
    for (const iv of touchedInvoices.values()) await this.invoicesRepo.put(iv);
    return inv;
  }

  // Delete an invoice to trash (old deleteInvoice): its orders are
  // unlinked (invNo cleared, 🛒 batch marker) and remembered in the
  // trash entry so a restore can re-link the ones still un-invoiced.
  async deleteInvoiceToTrash(id: number): Promise<void> {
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
    for (const o of unlinked) await this.ordersRepo.put(o);
  }

  // Bayar Ongkir (old addOngkirPayment): appends a COMPLETED ongkir
  // payment, dated today. Returns the updated invoice.
  async addOngkirPayment(invId: number, amount: number, note: string): Promise<InvoiceRef> {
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
    return inv;
  }

  // Remove one ongkir payment (old deleteOngkirPayment).
  async deleteOngkirPayment(invId: number, payId: number): Promise<InvoiceRef> {
    const inv = (await this.invoicesRepo.listAll()).find((x) => x.id === invId);
    if (!inv) throw new Error("Invoice tidak ditemukan.");
    inv.ongkirPayments = (inv.ongkirPayments ?? []).filter((p) => p.id !== payId);
    await this.invoicesRepo.put(inv);
    return inv;
  }

  // Legacy ZIP export over the FULL data (untrimmed), with images
  // inlined from the images store — the same payload the old exportZIP
  // builds. noImages produces the _TanpaFoto variant.
  async exportZip(noImages = false): Promise<{ blob: Blob; filename: string }> {
    const data = await this.loadFull();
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
    const payload: LegacyBackupData = {
      orders: orders as unknown as LegacyBackupData["orders"],
      products: products as unknown as LegacyBackupData["products"],
      trash,
      buyers: data.buyers,
      invoices: data.invoices,
      folders: [],
      meta: data.meta,
      settings: data.meta.settings,
    };
    return buildLegacyBackup(payload, { noImages });
  }

  async markBackedUp(): Promise<string> {
    const meta = await this.metaRepo.getMeta();
    const now = new Date().toISOString();
    meta.settings.lastBackup = now;
    await this.metaRepo.putMeta(meta);
    return now;
  }

  // OpsManager.saveOpsEntry: one ops record (per month or per batch)
  // is written into meta on every change, like the old app's
  // Storage.saveMeta() after each keystroke. The screen keeps its own
  // local copy for display, so no refresh is needed after a save.
  async saveOps(mode: "month" | "batch", key: string, ops: OpsEntry): Promise<void> {
    const meta = await this.metaRepo.getMeta();
    if (mode === "batch") meta.opsBatch[key] = ops;
    else meta.ops[key] = ops;
    await this.metaRepo.putMeta(meta);
  }

  // OpsManager.setOpsMode: the Per Bulan / Per Batch toggle survives
  // a reload because it is stored in meta, like the old _opsMode.
  async saveOpsMode(mode: string): Promise<void> {
    const meta = await this.metaRepo.getMeta();
    meta._opsMode = mode;
    await this.metaRepo.putMeta(meta);
  }

  // ── Setting slice ──────────────────────────────────────────────
  // The old Storage.saveMeta() after each settings change, split into
  // one merge per concern so a caller never overwrites the rest.

  // Merge a settings patch into meta.settings (profile, kurs, dark
  // mode) and return the saved settings.
  async saveSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    const meta = await this.metaRepo.getMeta();
    meta.settings = { ...meta.settings, ...patch };
    await this.metaRepo.putMeta(meta);
    return meta.settings;
  }

  // Store the shop logo (already compressed by the caller, 400px /
  // 0.9 like the old app); the invoice paper reads meta.logoData.
  async saveLogo(dataUrl: string): Promise<void> {
    const meta = await this.metaRepo.getMeta();
    meta.logoData = dataUrl;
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

  // The old "Salin Backup (Teks)": the whole ZIP as base64 text. The
  // old 5 MB cap applies to the text; over it the photos are dropped
  // and the caller is told (toast "tanpa foto").
  async buildBackupText(): Promise<{ text: string; noImages: boolean }> {
    const { blob } = await this.exportZip(false);
    let text = await zipToBase64(blob);
    if (text.length > BACKUP_TEXT_MAX_CHARS) {
      const { blob: slim } = await this.exportZip(true);
      text = await zipToBase64(slim);
      return { text, noImages: true };
    }
    return { text, noImages: false };
  }

  // The old DataManager.exportCSV: the 20-column full export (see
  // buildFullCsv), downloaded with a BOM like the old Blob.
  async exportCsv(): Promise<{ blob: Blob; filename: string }> {
    const data = await this.loadFull();
    const { csv, filename } = buildFullCsv(
      data.orders,
      data.invoices,
      data.buyers,
      data.meta.settings.kursJual,
      data.meta.settings.kursBeli,
    );
    return {
      blob: new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }),
      filename,
    };
  }

  // The old DataManager._doDeleteAll, after the double confirmation:
  // PERMANENT (not to trash) — every order, invoice, buyer, product,
  // photo and trash entry is cleared and the four id counters reset to
  // 1. Settings, kurs, logo and ops survive in meta, so the next load
  // does not re-seed (see the load() guard). The folders table has no
  // repository — nothing in the rebuild ever writes to it — so it is
  // left alone.
  async clearAllData(): Promise<void> {
    await Promise.all([
      this.ordersRepo.clear(),
      this.invoicesRepo.clear(),
      this.buyersRepo.clear(),
      this.productsRepo.clear(),
      this.imagesRepo.clear(),
      this.trashRepo.clear(),
    ]);
    const meta = await this.metaRepo.getMeta();
    meta.nextOrderId = 1;
    meta.nextInvId = 1;
    meta.nextBuyerId = 1;
    meta.nextProductId = 1;
    await this.metaRepo.putMeta(meta);
  }
}

// The old app's 250 MB storage limit (Storage.getStorageInfo).
export const STORAGE_LIMIT_MB = 250;

// The old copy-paste backup cap: base64 text longer than this falls
// back to the no-photos ZIP.
export const BACKUP_TEXT_MAX_CHARS = 5_000_000;
