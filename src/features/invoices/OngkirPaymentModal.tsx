"use client";

import { useEffect, useState } from "react";
import Modal from "@/components/Modal";
import { toast } from "@/lib/toast";
import { rp } from "@/lib/orders/money";
import type { InvoiceRef, Order } from "@/lib/orders/types";
import type { OrdersStore } from "@/lib/orders/store";
import { invoiceTotals } from "@/lib/invoices/totals";

// Bayar Ongkir (old openOngkirPayment / addOngkirPayment /
// deleteOngkirPayment): info box with the ongkir breakdown, history
// with per-entry delete, and the amount auto-filled with the SISA
// ONGKIR only (ongkir total minus ongkir paid) — never the whole
// invoice sisa. The modal stays open after a save, like the old one.
const inputCls =
  "min-h-11 w-full rounded-lg border border-line bg-cream px-3 py-2 text-sm text-ink outline-none motion-safe:transition-all motion-safe:duration-150 focus:border-maroon focus:shadow-[0_0_0_3px_rgba(124,45,18,0.15)]";
const labelCls = "mb-1 block text-xs font-semibold text-ink2";

export default function OngkirPaymentModal({
  inv,
  orders,
  kursJual,
  store,
  open,
  onClose,
  onChanged,
}: {
  inv: InvoiceRef;
  orders: Order[];
  kursJual: number;
  store: OrdersStore;
  open: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const t = invoiceTotals(inv, orders, kursJual);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  // Auto-fill the amount with the remaining ongkir whenever the modal
  // opens or the invoice changes (e.g. after a save).
  useEffect(() => {
    if (!open) return;
    setAmount(t.ongkirSisa > 0 ? String(t.ongkirSisa) : "");
    setNote("");
    setConfirmDeleteId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, inv.id, t.ongkirSisa]);

  async function save() {
    const value = parseFloat(amount) || 0;
    if (!value) {
      toast("Masukkan jumlah pembayaran.");
      return;
    }
    setSaving(true);
    try {
      await store.addOngkirPayment(inv.id, value, note);
      toast(`Pembayaran ongkir ${rp(value)} ditambahkan.`);
      onChanged();
    } catch {
      toast("Gagal menyimpan pembayaran ongkir");
    } finally {
      setSaving(false);
    }
  }

  async function removePayment(payId: number) {
    try {
      await store.deleteOngkirPayment(inv.id, payId);
      setConfirmDeleteId(null);
      toast("Pembayaran dihapus.");
      onChanged();
    } catch {
      toast("Gagal menghapus pembayaran");
    }
  }

  const history = (inv.ongkirPayments ?? []).slice().reverse();

  return (
    <Modal open={open} onClose={onClose} title="Bayar Ongkir / Biaya Invoice">
      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-xl bg-paper px-3 py-2.5 text-sm">
        <span className="text-muted">Invoice</span>
        <span className="text-right font-bold text-ink">#INV{inv.invNo}</span>
        {inv.ongkir2 || inv.ongkir3 ? (
          <>
            <span className="text-muted">Ongkir JP-ID</span>
            <span className="text-right font-bold text-ink">{rp(inv.ongkir || 0)}</span>
            {inv.ongkir3 ? (
              <>
                <span className="text-muted">Ongkir Domestik JP</span>
                <span className="text-right font-bold text-ink">{rp(inv.ongkir3)}</span>
              </>
            ) : null}
            {inv.ongkir2 ? (
              <>
                <span className="text-muted">Ongkir Domestik</span>
                <span className="text-right font-bold text-ink">{rp(inv.ongkir2)}</span>
              </>
            ) : null}
            <span className="text-muted">Total Ongkir</span>
            <span className="text-right font-bold text-maroon">{rp(t.ongkirTotal)}</span>
          </>
        ) : (
          <>
            <span className="text-muted">Ongkir / Biaya</span>
            <span className="text-right font-bold text-maroon">{rp(t.ongkirTotal)}</span>
          </>
        )}
        <span className="text-muted">Sudah dibayar</span>
        <span className="text-right font-bold text-green-brand">{rp(t.ongkirPaid)}</span>
        <span className="text-muted">Sisa total inv.</span>
        <span className={`text-right font-bold ${t.due > 0 ? "text-maroon" : "text-green-brand"}`}>
          {rp(t.due)}
        </span>
      </div>

      <div className="mt-4">
        <p className="mb-1 text-xs font-semibold text-ink2">Riwayat Pembayaran Ongkir</p>
        {history.length === 0 ? (
          <p className="py-2 text-sm text-muted">Belum ada pembayaran ongkir.</p>
        ) : (
          <ul className="divide-y divide-line">
            {history.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-ink">{rp(p.amount)}</p>
                  <p className="text-xs text-muted">
                    {p.date}
                    {p.note ? ` · ${p.note}` : ""}
                  </p>
                </div>
                {confirmDeleteId === p.id ? (
                  <span className="flex shrink-0 gap-1.5">
                    <button
                      type="button"
                      onClick={() => void removePayment(p.id)}
                      className="min-h-8 rounded-full bg-red-600 px-3 text-xs font-bold text-white motion-safe:active:scale-95"
                    >
                      Hapus?
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="min-h-8 rounded-full bg-paper px-3 text-xs font-bold text-ink2 ring-1 ring-line motion-safe:active:scale-95"
                    >
                      Batal
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    aria-label={`Hapus pembayaran ${rp(p.amount)}`}
                    onClick={() => setConfirmDeleteId(p.id)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600 motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-95"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="14" height="14" aria-hidden="true">
                      <polyline points="3 6 5 6 21 6" />
                      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                    </svg>
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-4 space-y-3">
        <div>
          <label className={labelCls} htmlFor="ongkir-pay-amount">
            Jumlah Pembayaran (Rp)
          </label>
          <input
            id="ongkir-pay-amount"
            className={inputCls}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0"
            inputMode="decimal"
            autoComplete="off"
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="ongkir-pay-note">
            Catatan
          </label>
          <input
            id="ongkir-pay-note"
            className={inputCls}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Contoh: Transfer BCA"
            autoComplete="off"
          />
        </div>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-full bg-paper px-4 py-2 text-sm font-semibold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Tutup
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            className="min-h-11 rounded-full bg-maroon px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] hover:bg-maroon-dark disabled:opacity-60"
          >
            {saving ? "Menyimpan…" : "Simpan Pembayaran"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
