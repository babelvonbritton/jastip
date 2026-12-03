"use client";

import { useEffect, useState } from "react";
import Modal from "@/components/Modal";
import ModalPicker from "@/components/ModalPicker";
import { toast } from "@/lib/toast";
import { itemSell, rp } from "@/lib/orders/money";
import { STATUSES, type InvoiceRef, type Order, type OrderStatus } from "@/lib/orders/types";
import type { OrdersStore } from "@/lib/orders/store";
import { STATUS_BADGE } from "@/features/orders/OrderCard";

// Per-invoice bulk status (old openInvStatus / applyInvStatus): only
// the invoice's ACTIVE orders (frozen snapshots are archives — their
// status is never touched here), all checked by default, an
// empty-default status picker, and the shared store.applyBulkStatus
// (the old _applyStatus) so statusLog + frozen snapshots stay in sync.
export default function InvoiceStatusModal({
  inv,
  orders,
  kursJual,
  store,
  open,
  onClose,
  onApplied,
}: {
  inv: InvoiceRef;
  orders: Order[];
  kursJual: number;
  store: OrdersStore;
  open: boolean;
  onClose: () => void;
  onApplied: () => void;
}) {
  const active = orders.filter((o) => !o._archived && !o.archived);
  const [checked, setChecked] = useState<Set<number>>(new Set(active.map((o) => o.id)));
  const [status, setStatus] = useState("");

  useEffect(() => {
    if (open) {
      setChecked(new Set(active.map((o) => o.id)));
      setStatus("");
    }
    // Reset only when the modal opens for (possibly) another invoice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, inv.id]);

  const allChecked = active.length > 0 && checked.size === active.length;

  function toggle(id: number) {
    setChecked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setChecked(allChecked ? new Set() : new Set(active.map((o) => o.id)));
  }

  async function apply() {
    if (!status) {
      toast("Pilih status baru dulu!");
      return;
    }
    const ids = active.filter((o) => checked.has(o.id)).map((o) => o.id);
    if (ids.length === 0) {
      toast("Pilih minimal 1 pesanan!");
      return;
    }
    try {
      const { changed } = await store.applyBulkStatus(ids, status as OrderStatus);
      if (changed === 0) {
        toast(`Semua pesanan yang dipilih sudah berstatus ${status}.`);
      } else {
        toast(`${changed} pesanan di #INV${inv.invNo} diperbarui ke ${status}!`);
      }
      onApplied();
      onClose();
    } catch {
      toast("Gagal mengubah status");
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={`Ubah Status #INV${inv.invNo}`}>
      <p className="text-sm leading-relaxed text-ink2">
        Customer <b className="text-ink">{inv.buyerName || "—"}</b> · {active.length} pesanan
      </p>
      {active.length === 0 ? (
        <p className="mt-3 rounded-lg bg-paper px-3 py-4 text-center text-sm text-muted">
          Invoice ini belum punya pesanan aktif.
        </p>
      ) : (
        <>
          <div className="mt-3 flex items-center justify-between">
            <span className="text-xs font-semibold text-muted">
              {checked.size} dari {active.length} dipilih
            </span>
            <button
              type="button"
              onClick={toggleAll}
              className="min-h-8 rounded-full bg-paper px-3 text-xs font-bold text-maroon ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.97]"
            >
              {allChecked ? "Batalkan Semua" : "Pilih Semua"}
            </button>
          </div>
          <ul className="mt-2 space-y-2">
            {active.map((o) => {
              const { sell, extra } = itemSell(o, kursJual);
              const isChecked = checked.has(o.id);
              return (
                <li key={o.id}>
                  <button
                    type="button"
                    aria-pressed={isChecked}
                    onClick={() => toggle(o.id)}
                    className={`flex w-full items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left motion-safe:transition-colors ${
                      isChecked ? "border-maroon/40 bg-cream" : "border-line bg-cream"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-[11px] font-bold ${
                        isChecked ? "border-maroon bg-maroon text-white" : "border-line bg-paper text-transparent"
                      }`}
                    >
                      ✓
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-bold text-maroon-deep">
                        {o.code || "—"}
                        {o.qty > 1 ? <span className="text-xs text-maroon"> ×{o.qty}</span> : null}
                      </span>
                      <span className="block text-xs leading-5 text-muted">
                        ¥{(o.jpy || 0).toLocaleString("id-ID")} · {rp(sell + extra)}
                        {extra > 0 ? ` (termasuk Shipping JP-ID ${rp(extra)})` : ""} ·{" "}
                        <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${STATUS_BADGE[o.status]}`}>
                          {o.status}
                        </span>
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-3">
            <label className="mb-1 block text-xs font-semibold text-ink2" htmlFor="inv-status-sel">
              Status Baru
            </label>
            <ModalPicker
              id="inv-status-sel"
              label="Status Baru"
              value={status}
              onChange={setStatus}
              placeholder="— Pilih Status —"
              options={[
                { value: "", label: "— Pilih Status —" },
                ...STATUSES.map((s) => ({ value: s, label: s })),
              ]}
            />
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 rounded-full bg-paper px-4 py-2 text-sm font-semibold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => void apply()}
              disabled={checked.size === 0}
              className="min-h-11 rounded-full bg-maroon px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] hover:bg-maroon-dark disabled:opacity-60"
            >
              Terapkan ke {checked.size} Pesanan
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
