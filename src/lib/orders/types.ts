// Order-domain types for the Beranda slice. IDs are numeric, as in the
// old single-file app (v18.16.9); the legacy backup interchange types in
// src/lib/db/types.ts stay `string | number` so old fixtures still fit.

export type OrderStatus =
  | "UNPURCHASED"
  | "ORDERED"
  | "WAITING SELLER"
  | "OTW JP WH"
  | "ARRIVED JP WH"
  | "OTW ID"
  | "WR ID"
  | "OTW CS"
  | "OTW HC"
  | "ARRIVED HC"
  | "DELIVERED"
  | "CANCELED";

export const STATUSES: OrderStatus[] = [
  "UNPURCHASED",
  "ORDERED",
  "WAITING SELLER",
  "OTW JP WH",
  "ARRIVED JP WH",
  "OTW ID",
  "WR ID",
  "OTW CS",
  "OTW HC",
  "ARRIVED HC",
  "DELIVERED",
  "CANCELED",
];

export const STATUS_LABELS: Record<OrderStatus, string> = {
  UNPURCHASED: "Unpurchased",
  ORDERED: "Ordered",
  "WAITING SELLER": "Waiting Seller",
  "OTW JP WH": "OTW JP WH",
  "ARRIVED JP WH": "Arrived JP WH",
  "OTW ID": "OTW ID",
  "WR ID": "Arrived Warehouse ID",
  "OTW CS": "Process Delivery",
  "OTW HC": "OTW HC",
  "ARRIVED HC": "Arrived HC",
  DELIVERED: "Delivered",
  CANCELED: "Canceled",
};

// Subtab filter values on the orders screen: "all" plus "noinv"
// (orders without an invoice) plus one per status.
export type StatusFilter = "all" | "noinv" | OrderStatus;

export const SUBTABS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "Semua" },
  { value: "noinv", label: "Tanpa Invoice" },
  { value: "ORDERED", label: "Ordered" },
  { value: "WAITING SELLER", label: "Waiting" },
  { value: "OTW JP WH", label: "OTW JP" },
  { value: "ARRIVED JP WH", label: "WR JP" },
  { value: "OTW ID", label: "OTW ID" },
  { value: "WR ID", label: "WR ID" },
  { value: "OTW CS", label: "OTW CS" },
  { value: "OTW HC", label: "OTW HC" },
  { value: "ARRIVED HC", label: "Arrived HC" },
  { value: "DELIVERED", label: "Delivered" },
  { value: "CANCELED", label: "Canceled" },
];

export type PayFilter = "all" | "paid" | "unpaid";

export interface Payment {
  id: number;
  // REFUND is stored as a negative amount so paid = sum(amount) stays
  // correct without a per-type branch (old app).
  amount: number;
  type: "DP" | "LUNAS" | "PELUNASAN" | "REFUND" | "REVERSAL";
  date: string; // YYYY-MM-DD
  note: string;
  method?: string;
  actualDate?: string;
  status?: "COMPLETED" | "REVERSED";
  at?: string; // ISO timestamp
  hasProof?: boolean;
  // Proof photo bytes live in the images store (key 'pay-<orderId>-<payId>');
  // the record only flags that one exists.
}

export interface StatusLogEntry {
  status: OrderStatus;
  at: string; // ISO timestamp
  note: string;
}

export interface Order {
  id: number;
  code: string;
  name?: string;
  buyerId: number | null;
  buyerName: string;
  buyerCity: string;
  reseller?: string;
  productId: number | null;
  qty: number;
  jpy: number;
  idr: number;
  currency: "jpy" | "idr";
  kursJualCustom: number;
  kursBeli: number;
  hargaBeli: number;
  diskonModal: number | string;
  extraFeeJpy: number;
  extraFeeIdr: number;
  extraFeeCurrency: "jpy" | "idr";
  weight: number;
  status: OrderStatus;
  date: string; // YYYY-MM-DD
  note: string;
  invNo: number | null;
  batch: string | null;
  payments: Payment[];
  statusLog: StatusLogEntry[];
  img: string; // data URL in memory; the IDB record stores '' (see repositories)
  _archived?: boolean;
  // Rebuild archive (v0.11.0): the order is hidden from the active
  // list but still exists — invoice totals, profit and Mutasi keep it,
  // and "Batalkan Arsip" brings it back. Unlike the legacy _archived
  // flag (a frozen-invoice snapshot row, never a live record), this
  // marks a live order. The old app deleted archived records
  // outright; the rebuild keeps them so archiving is reversible.
  // Deliberately NOT a Dexie index: IndexedDB keys cannot be
  // booleans (where("archived").equals(true) throws DataError —
  // verified 2026-12-03 against fake-indexeddb), so the Arsip list
  // filters the full table in memory like the other list screens.
  archived?: boolean;
  archivedAt?: string; // YYYY-MM-DD
  // Last mutation stamp (v1.3.2), set by the store on every order
  // change so the list can sort latest-updated first. Optional:
  // records from before v1.3.2 (and old backups) lack it and fall
  // back to statusLog/payment timestamps when sorting.
  updatedAt?: string; // ISO timestamp
}

// One recorded profile change (old BuyerManager.saveBuyer):
// the changed field's label (Nama / Kota / WhatsApp / Catatan)
// with an ISO timestamp. Shown newest-first on the buyer card.
export interface BuyerChangeLogEntry {
  field: string;
  at: string; // ISO timestamp
}

export interface Buyer {
  id: number;
  name: string;
  city: string;
  wa: string;
  note: string;
  custId: string;
  createdDate: string;
  changeLog: BuyerChangeLogEntry[];
}

export interface Product {
  id: number;
  code: string;
  name: string;
  currency: "jpy" | "idr";
  jpy: number;
  idr: number;
  hargaBeli: number;
  kursBeli: number;
  weight: number;
  note: string;
  img: string;
  // Custom kurs jual stored on the product (set when a product is
  // auto-created from an order); prefilled into the order form's
  // Kurs Jual Custom field when the product is picked. Products
  // created directly do not carry it.
  kursJual?: number;
}

// One ongkir payment on an invoice (old inv.ongkirPayments entries).
// method/actualDate exist on legacy records (the Mutasi ledger shows
// them); the rebuild's own Bayar Ongkir form does not collect them.
export interface OngkirPayment {
  id: number;
  amount: number;
  date: string;
  note: string;
  status: string;
  at: string;
  method?: string;
  actualDate?: string;
}

export interface InvoiceRef {
  id: number;
  invNo: number;
  buyerId: number;
  buyerName: string;
  buyerCity: string;
  // Creation-time snapshot of the general kurs, NOT authoritative:
  // invoice money follows the per-order custom kurs or the CURRENT
  // general kurs (the old app deletes this field on invoice edit).
  // Only the trash peek keeps it as a legacy fallback.
  kursJual: number;
  ongkir: number;
  ongkir2: number;
  ongkir3: number;
  // Harga Khusus: when set it replaces ongkir+ongkir2+ongkir3-discon
  // in the totals (old manualPrice, always stored as IDR).
  manualPrice: number | null;
  diskon: number;
  batch: string;
  month: string;
  date: string;
  note: string;
  orderIds: number[];
  ongkirPayments?: OngkirPayment[];
  // Folder assignment (old FolderManager): null = di root/tanpa
  // folder. An invoice lives in at most one folder at a time.
  folderId?: number | null;
  // Merge marker (old MergeManager): a merged source stays stored
  // for audit but is hidden from the list; mergedInto is the target
  // invoice number.
  merged?: boolean;
  mergedInto?: number;
  mergedAt?: string;
  frozen?: boolean;
  frozenAt?: string;
  // Snapshot of orders at archive time (array in the old app); the
  // status of each frozen item is synced when a live order changes status.
  frozenItems?: { id: number; status: OrderStatus }[];
}

// An invoice folder (old FolderManager): name + creation time only;
// membership lives on the invoice's folderId.
export interface InvoiceFolder {
  id: number;
  name: string;
  createdAt: string;
}

export interface AppSettings {
  name: string;
  wa: string;
  city: string;
  tag: string;
  kursJual: number;
  kursBeli: number;
  lastBackup: string | null; // ISO timestamp
  darkMode: boolean;
  // Landing tab on fresh load (v1.3.0): the order list stays the
  // default so an update never changes the first screen unasked.
  halamanAwal: "toko" | "beranda";
  // One-time Beranda tour (v1.3.0): shown once, replayable from
  // Pengaturan, never auto-shows twice.
  tourBerandaSeen: boolean;
  // Order list sort (v1.3.2): latest updated first by default.
  orderSort: OrderSortMode;
  // Batch print columns (v1.4.0): "all" is the full 5-column table
  // (the pre-1.4.0 JPG, so an update changes nothing unasked);
  // "3col" is Gambar | Nama Produk | Harga Beli (¥). The last choice
  // is remembered across sessions and shared by every batch card.
  batchPrintMode: BatchPrintMode;
}

export type BatchPrintMode = "all" | "3col";

export type OrderSortMode =
  | "updated-desc"
  | "updated-asc"
  | "status"
  | "date-desc";

export interface MetaRecord {
  settings: AppSettings;
  // Real last-edit time of the shop settings (profile/kurs/ops/logo),
  // stamped on save; sync uses it for last-write-wins so a factory
  // default profile can never overwrite a real one. Absent on
  // legacy devices that customized settings before v1.5.1.
  settingsUpdatedAt?: string;
  logoData: string;
  nextOrderId: number;
  nextInvId: number;
  nextBuyerId: number;
  nextProductId: number;
  nextFolderId: number;
  _schemaVersion: number;
  ops: Record<string, unknown>;
  opsBatch: Record<string, unknown>;
  _opsMode: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  name: "",
  wa: "",
  city: "",
  tag: "",
  kursJual: 130,
  kursBeli: 125,
  lastBackup: null,
  darkMode: false,
  halamanAwal: "toko",
  tourBerandaSeen: false,
  orderSort: "updated-desc",
  batchPrintMode: "all",
};

export const DEFAULT_META: MetaRecord = {
  settings: DEFAULT_SETTINGS,
  logoData: "",
  nextOrderId: 1,
  nextInvId: 1,
  nextBuyerId: 1,
  nextProductId: 1,
  nextFolderId: 1,
  _schemaVersion: 4,
  ops: {},
  opsBatch: {},
  _opsMode: "folder",
};
