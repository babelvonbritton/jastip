// Legacy database shapes from the single-file app. Orders are schemaless there,
// so every record carries its own fields alongside the ones the backup code
// relies on (inline images and payment proofs as data URLs).
//
// IDs are `string | number`: the app's own records use numeric ids (as in
// v18.16.9), while backup fixtures and legacy interchange data may carry
// string ids. The key type of each Dexie table matches.

export interface LegacyPayment {
  id: string | number;
  hasProof?: boolean;
  proofImg?: string;
  [key: string]: unknown;
}

export interface LegacyOrder {
  id: string | number;
  img?: string;
  payments?: LegacyPayment[];
  [key: string]: unknown;
}

export interface LegacyProduct {
  id: string | number;
  img?: string;
  [key: string]: unknown;
}

export interface LegacyBuyer {
  id: string | number;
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
