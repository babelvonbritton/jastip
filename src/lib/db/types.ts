// Legacy database shapes from the single-file app. Orders are schemaless there,
// so every record carries its own fields alongside the ones the backup code
// relies on (inline images and payment proofs as data URLs).

export interface LegacyPayment {
  id: string;
  hasProof?: boolean;
  proofImg?: string;
  [key: string]: unknown;
}

export interface LegacyOrder {
  id: string;
  img?: string;
  payments?: LegacyPayment[];
  [key: string]: unknown;
}

export interface LegacyProduct {
  id: string;
  img?: string;
  [key: string]: unknown;
}

export interface LegacyTrashEntry {
  id: string;
  kind: string;
  data: Record<string, unknown>;
  [key: string]: unknown;
}

export interface LegacyBackupData {
  orders: LegacyOrder[];
  products: LegacyProduct[];
  trash: LegacyTrashEntry[];
  [key: string]: unknown;
}
