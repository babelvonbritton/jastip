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
