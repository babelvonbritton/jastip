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
  amount: number;
  type: "DP" | "LUNAS" | "PELUNASAN" | "REFUND" | "REVERSAL";
  date: string;
  note: string;
  method?: string;
  actualDate?: string;
  status?: "COMPLETED" | "REVERSED";
  at?: string;
  hasProof?: boolean;
}

export interface StatusLogEntry {
  status: OrderStatus;
  at: string;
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
  shippingRatePerGram?: number;
  shippingRateCurrency?: "jpy" | "idr";
  status: OrderStatus;
  date: string;
  note: string;
  invNo: number | null;
  batch: string | null;
  payments: Payment[];
  statusLog: StatusLogEntry[];
  img: string;
  _archived?: boolean;
  archived?: boolean;
  archivedAt?: string;
  updatedAt?: string;
}

export interface BuyerChangeLogEntry {
  field: string;
  at: string;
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
  kursJual?: number;
}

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
  kursJual: number;
  ongkir: number;
  ongkir2: number;
  ongkir3: number;
  manualPrice: number | null;
  diskon: number;
  batch: string;
  month: string;
  date: string;
  note: string;
  orderIds: number[];
  ongkirPayments?: OngkirPayment[];
  folderId?: number | null;
  merged?: boolean;
  mergedInto?: number;
  mergedAt?: string;
  frozen?: boolean;
  frozenAt?: string;
  frozenItems?: { id: number; status: OrderStatus }[];
}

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
  lastBackup: string | null;
  darkMode: boolean;
  halamanAwal: "toko" | "beranda";
  tourBerandaSeen: boolean;
  orderSort: OrderSortMode;
  batchPrintMode: BatchPrintMode;
  invoiceNoteTemplate: string;
}

export type BatchPrintMode = "all" | "3col";

export type OrderSortMode =
  | "updated-desc"
  | "updated-asc"
  | "status"
  | "date-desc";

export interface MetaRecord {
  settings: AppSettings;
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
  invoiceNoteTemplate: "",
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
