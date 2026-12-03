// Archive cutoffs + selection, read from the old app (v18.16.9
// DataManager._archiveCutoff / _photoCleanupCutoff / archiveOldOrders
// / _scanOldPhotos). Pure functions — no DB or UI — so every rule is
// unit-testable on its own.
//
// The rebuild archives by FLAG, not by freeze-and-delete (see the
// Order.archived comment in types.ts): an archived order stays in the
// orders table, so invoice totals, profit and Mutasi keep it, and
// "Batalkan Arsip" can bring it back. The old app deleted archived
// records outright and its archive could not be undone.
import { recentCutoff } from "./orders/money";
import type { Order } from "./orders/types";

// Orders older than 1 year are archivable (old _archiveCutoff:
// today minus one full year).
export function archiveCutoff(d = new Date()): string {
  return recentCutoff(12, d);
}

// Photos on orders older than 6 months are cleanup targets (old
// _photoCleanupCutoff: today minus six months).
export function photoCleanupCutoff(d = new Date()): string {
  return recentCutoff(6, d);
}

// Orders dated before the cutoff. Undated orders never qualify —
// the old app's `o.date && o.date < cutoff` guard.
export function ordersBefore(orders: Order[], cutoff: string): Order[] {
  return orders.filter((o) => !!o.date && o.date < cutoff);
}

// Archivable = old and not already archived.
export function archivableOrders(orders: Order[], cutoff: string): Order[] {
  return ordersBefore(orders, cutoff).filter((o) => !o.archived);
}
