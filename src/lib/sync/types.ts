// Shared shapes for cloud sync: record kinds, the local sync tables
// (Dexie v14), the account/role model, and the split between shop
// settings (shared record) and per-user preferences (own account).

export const SYNC_KINDS = [
  "order",
  "buyer",
  "product",
  "invoice",
  "folder",
  "settings",
] as const;
export type SyncKind = (typeof SYNC_KINDS)[number];

// ID-block kinds: every record kind plus the invoice number, which
// is allocated separately from the invoice record id.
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

// One queued local change. The payload is read fresh from its table
// at push time (coalescing edits naturally); a tombstone keeps its
// snapshot here because the live row is already gone.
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

// A conflict copy pulled from the server, kept locally so it can be
// reviewed offline. resolvedAt null = not yet reviewed.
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

// Key-value sync state: switch, device id, epoch, pull cursor,
// account, last sync, ID blocks, image hash cache.
export interface SyncMetaEntry {
  key: string;
  value: unknown;
}

// The last server revision this device knows per record; base_rev
// for the next push and the dirty check for pull.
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

// Per-user preferences travel with the account (Rein, 2026-12-21):
// pulled on login, pushed on change, editable by read-only too.
export const PREF_KEYS = [
  "darkMode",
  "halamanAwal",
  "tourBerandaSeen",
  "orderSort",
  "batchPrintMode",
] as const;
export type PrefKey = (typeof PREF_KEYS)[number];

// Shop settings are shared data: they sync as the settings record
// and read-only may not change them.
export const SHOP_SETTING_KEYS = ["name", "wa", "city", "tag", "kursJual", "kursBeli"] as const;

export type SyncPhase =
  | "off"
  | "checking"
  | "needs-login"
  | "syncing"
  | "on"
  | "error";

// The last sync failure, kept in state so the settings section can
// offer the same copyable diagnostic block as the error log.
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
};
