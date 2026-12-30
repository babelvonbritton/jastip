export const SYNC_KINDS = [
  "order",
  "buyer",
  "product",
  "invoice",
  "folder",
  "settings",
] as const;
export type SyncKind = (typeof SYNC_KINDS)[number];

export const ID_KINDS = [
  "order",
  "buyer",
  "product",
  "invoice",
  "folder",
  "invoice_no",
] as const;
export type IdKind = (typeof ID_KINDS)[number];

export type SyncRole = "super_admin" | "full_access" | "read_only";

export interface SyncAccount {
  email: string;
  role: SyncRole;
  displayName: string | null;
  chipName: string | null;
  avatarUrl: string | null;
}

export interface SyncOutboxEntry {
  key: string;
  kind: SyncKind;
  id: number;
  deleted: boolean;
  payload?: Record<string, unknown> | null;
  updatedAt: string;
  queuedAt: string;
  mutationId: string;
}

export interface SyncConflictEntry {
  id: number;
  kind: SyncKind;
  recordId: number;
  losingPayload: Record<string, unknown> | null;
  losingDeleted: boolean;
  winningRev: number;
  loserName: string | null;
  loserDevice: string | null;
  loserUpdatedAt: string;
  createdAt: string;
  resolvedAt: string | null;
  resolution: string | null;
  resolvedByName: string | null;
}

export interface SyncMetaEntry {
  key: string;
  value: unknown;
}

export interface SyncRevEntry {
  key: string;
  kind: SyncKind;
  id: number;
  rev: number;
  updatedAt: string;
  deleted: boolean;
}

export function recordKey(kind: string, id: number): string {
  return `${kind}:${id}`;
}

export const PREF_KEYS = [
  "darkMode",
  "halamanAwal",
  "tourBerandaSeen",
  "orderSort",
  "batchPrintMode",
] as const;
export type PrefKey = (typeof PREF_KEYS)[number];

export const SHOP_SETTING_KEYS = ["name", "wa", "city", "tag", "kursJual", "kursBeli", "invoiceNoteTemplate"] as const;

export type SyncPhase =
  | "off"
  | "checking"
  | "needs-login"
  | "syncing"
  | "on"
  | "error";

export interface SyncLastError {
  at: string;
  code: string;
  operation: string;
  errorName: string;
  detail: string;
}

export interface SyncState {
  phase: SyncPhase;
  account: SyncAccount | null;
  lastSyncAt: string | null;
  queueCount: number;
  conflictCount: number;
  message: string | null;
  progress: { label: string; done: number; total: number } | null;
  lastError: SyncLastError | null;
  pendingEpochBump: boolean;
  lastActivityPingAt: number;
  everSynced: boolean;
  lastKnownRole: SyncRole | null;
  sessionAbsoluteExpiresAt: string | null;
}

// Role that governs this device; a device that has synced keeps its role.
export function effectiveRole(state: SyncState): SyncRole | null {
  return state.account?.role ?? (state.everSynced ? state.lastKnownRole : null);
}

// Whether this device is governed by a read-only role.
export function isEffectivelyReadOnly(state: SyncState): boolean {
  return effectiveRole(state) === "read_only";
}

export const INITIAL_SYNC_STATE: SyncState = {
  phase: "off",
  account: null,
  lastSyncAt: null,
  queueCount: 0,
  conflictCount: 0,
  message: null,
  progress: null,
  lastError: null,
  pendingEpochBump: false,
  lastActivityPingAt: 0,
  everSynced: false,
  lastKnownRole: null,
  sessionAbsoluteExpiresAt: null,
};
