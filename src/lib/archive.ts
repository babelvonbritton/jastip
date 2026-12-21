import { recentCutoff } from "./orders/money";
import type { Order } from "./orders/types";

export function archiveCutoff(d = new Date()): string {
  return recentCutoff(12, d);
}

export function photoCleanupCutoff(d = new Date()): string {
  return recentCutoff(6, d);
}

export function ordersBefore(orders: Order[], cutoff: string): Order[] {
  return orders.filter((o) => !!o.date && o.date < cutoff);
}

export function archivableOrders(orders: Order[], cutoff: string): Order[] {
  return ordersBefore(orders, cutoff).filter((o) => !o.archived);
}
