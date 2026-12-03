"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Modal from "@/components/Modal";
import ModalPicker from "@/components/ModalPicker";
import DatePicker from "@/components/DatePicker";
import { AppIcon } from "@/components/icons";
import { toast } from "@/lib/toast";
import { compressImage, PROOF_MAX_BYTES } from "@/lib/orders/images";
import { orderTotals, rp, todayLocal } from "@/lib/orders/money";
import type { OrdersStore } from "@/lib/orders/store";
import type { Order, Payment } from "@/lib/orders/types";

const inputCls =
  "min-h-11 w-full rounded-lg border border-line bg-cream px-3 py-2 text-sm text-ink outline-none motion-safe:transition-all motion-safe:duration-150 focus:border-maroon focus:shadow-[0_0_0_3px_rgba(124,45,18,0.15)]";
const labelCls = "mb-1 block text-xs font-semibold text-ink2";
const primaryBtn =
  "min-h-11 w-full rounded-full bg-maroon px-4 py-2.5 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] hover:bg-maroon-dark";

type PayType = "DP" | "LUNAS" | "PELUNASAN" | "REFUND";

const PAY_TYPE_BADGE: Record<string, string> = {
  LUNAS: "bg-[#d1fae5] text-[#065f46]",
  DP: "bg-[#fef3c7] text-[#92400e]",
  PELUNASAN: "bg-[#e0f2fe] text-[#0284c7]",
  REFUND: "bg-[#fee2e2] text-[#991b1b]",
  REVERSAL: "bg-[#f1f5f9] text-[#475569]",
};

// One history row: the proof thumbnail loads on demand from the
// images store (key 'pay-<orderId>-<paymentId>').
function PaymentRow({
  orderId,
  payment,
  store,
  onReverse,
}: {
  orderId: number;
  payment: Payment;
  store: OrdersStore;
  onReverse: (payment: Payment) => void;
}) {
  const [proofSrc, setProofSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!payment.hasProof) return;
    let cancelled = false;
    void store.getPaymentProof(orderId, payment.id).then((b64) => {
      if (!cancelled && b64) setProofSrc(b64);
    });
    return () => {
      cancelled = true;
    };
  }, [orderId, payment.hasProof, payment.id, store]);

  const isReversed = payment.status === "REVERSED";
  const isReversal = payment.type === "REVERSAL";
  return (
    <div
      className={`flex items-center justify-between gap-2 rounded-lg bg-paper px-2.5 py-2 text-xs ${
        isReversed ? "opacity-55 line-through" : ""
      }`}
    >
      <div className="min-w-0">
        <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${PAY_TYPE_BADGE[payment.type] ?? PAY_TYPE_BADGE.DP}`}>
          {payment.type}
        </span>
        <span className="ml-2 text-muted">
          {payment.actualDate || payment.date}
          {payment.note ? ` · ${payment.note}` : ""}
          {payment.method ? ` · ${payment.method}` : ""}
        </span>
        {proofSrc ? (
          <img src={proofSrc} alt="Bukti transaksi" className="mt-1.5 h-10 w-10 rounded object-cover" />
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <strong className={payment.amount < 0 ? "text-red-600" : ""}>
          {payment.amount < 0 ? "-" : ""}
          {rp(Math.abs(payment.amount))}
        </strong>
        {!isReversed && !isReversal ? (
          <button
            type="button"
            aria-label={`Batalkan pembayaran ${payment.type} ${rp(Math.abs(payment.amount))}`}
            onClick={() => onReverse(payment)}
            className="flex h-6 w-6 items-center justify-center rounded-full bg-red-50 text-xs text-red-600 motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-95"
          >
            ✕
          </button>
        ) : null}
      </div>
    </div>
  );
}

export default function PaymentModal({
  order,
  kursJual,
  kursBeli,
  invoiceLunas,
  store,
  onClose,
  onSaved,
}: {
  order: Order | null;
  kursJual: number;
  kursBeli: number;
  invoiceLunas: boolean;
  store: OrdersStore;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const proofRef = useRef<HTMLInputElement>(null);
  const [amount, setAmount] = useState("");
  const [payType, setPayType] = useState("");
  const [note, setNote] = useState("");
  const [method, setMethod] = useState("");
  const [proofB64, setProofB64] = useState("");
  const [due, setDue] = useState(0);
  const [paid, setPaid] = useState(0);
  const [total, setTotal] = useState(0);
  const [confirmReverse, setConfirmReverse] = useState<Payment | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Due/paid snapshot is taken when the modal opens (and refreshed
  // whenever the order updates after a payment lands). kbEff follows
  // the old card: order.kursBeli || settings.kursBeli || 125.
  useEffect(() => {
    if (!order) return;
    const totals = orderTotals(order, kursJual, order.kursBeli || kursBeli, invoiceLunas);
    setDue(totals.due);
    setPaid(totals.paid);
    setTotal(totals.totalOwed);
    setAmount("");
    setPayType("");
    setNote("");
    setMethod("");
    setProofB64("");
    if (proofRef.current) proofRef.current.value = "";
  }, [order, kursJual, kursBeli, invoiceLunas]);

  // Auto-fill the amount from the snapshot when the type changes:
  // DP 50% of due, LUNAS/PELUNASAN 100% of due, REFUND 100% of paid.
  function handleTypeChange(value: string) {
    setPayType(value);
    if (value === "DP" && due > 0) setAmount(String(Math.round(due * 0.5)));
    else if ((value === "LUNAS" || value === "PELUNASAN") && due > 0) setAmount(String(Math.round(due)));
    else if (value === "REFUND" && paid > 0) setAmount(String(Math.round(paid)));
    else setAmount("");
  }

  async function onProofFile(file: File | undefined) {
    if (!file) return;
    if (file.size > PROOF_MAX_BYTES) {
      toast("Foto terlalu besar (maks 2MB)!");
      if (proofRef.current) proofRef.current.value = "";
      return;
    }
    const b64 = await compressImage(file, 800, 0.55);
    if (b64) setProofB64(b64);
    else if (proofRef.current) proofRef.current.value = "";
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!order || submitting) return;
    const amountNum = parseFloat(amount) || 0;
    if (!amountNum || amountNum <= 0) {
      toast("Masukkan jumlah pembayaran!");
      return;
    }
    if (!payType) {
      toast("Pilih tipe pembayaran dulu!");
      return;
    }
    const dateInput = formRef.current?.querySelector(
      'input[name="pay-actual-date"]',
    ) as HTMLInputElement | null;
    const dateValue = dateInput?.value || todayLocal();
    setSubmitting(true);
    try {
      await store.addPayment(
        order.id,
        {
          amount: amountNum,
          type: payType as PayType,
          date: dateValue,
          note,
          method,
        },
        proofB64,
      );
      toast(`Pembayaran ${rp(amountNum)} ditambahkan!`);
      await onSaved();
    } catch {
      toast("Gagal mencatat pembayaran.");
    } finally {
      setSubmitting(false);
    }
  }

  async function confirmReversePayment() {
    if (!order || !confirmReverse) return;
    const target = confirmReverse;
    setConfirmReverse(null);
    try {
      await store.reversePayment(order.id, target.id);
      toast("Pembayaran dibatalkan.");
      await onSaved();
    } catch {
      toast("Gagal membatalkan pembayaran.");
    }
  }

  const payments = order?.payments ?? [];

  return (
    <>
      <Modal open={order !== null} onClose={onClose} title="Pembayaran Item">
        {order ? (
          <div className="space-y-4">
            <div>
              <p className="font-bold text-maroon-deep">
                {order.code || "—"}
                {order.qty > 1 ? <span className="ml-1 font-bold text-amber-brand">×{order.qty}</span> : null}
              </p>
              <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
                <span>
                  Total: <strong className="text-ink">{rp(total)}</strong>
                </span>
                <span>
                  Dibayar: <strong className="text-green-brand">{rp(paid)}</strong>
                </span>
                <span>
                  Sisa: <strong className="text-maroon">{rp(due)}</strong>
                </span>
              </p>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-muted">Riwayat</p>
              {payments.length ? (
                payments.map((p) => (
                  <PaymentRow
                    key={p.id}
                    orderId={order.id}
                    payment={p}
                    store={store}
                    onReverse={setConfirmReverse}
                  />
                ))
              ) : (
                <p className="py-1 text-xs text-muted">Belum ada pembayaran</p>
              )}
            </div>

            <form ref={formRef} onSubmit={(event) => void handleSubmit(event)} className="space-y-3 border-t border-line pt-3">
              <p className="text-[11px] font-bold uppercase tracking-wide text-muted">Tambah Pembayaran</p>
              <div>
                <label className={labelCls} htmlFor="pay-amount">Jumlah (Rp)</label>
                <input
                  id="pay-amount"
                  className={inputCls}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0"
                  inputMode="decimal"
                  autoComplete="off"
                />
              </div>
              <div>
                <label className={labelCls} htmlFor="pay-type">Tipe</label>
                <ModalPicker
                  id="pay-type"
                  label="Tipe"
                  value={payType}
                  onChange={handleTypeChange}
                  placeholder="— Pilih Tipe —"
                  options={[
                    { value: "", label: "— Pilih Tipe —" },
                    { value: "LUNAS", label: "Lunas (Penuh)" },
                    { value: "DP", label: "DP / Cicilan" },
                    { value: "PELUNASAN", label: "Pelunasan" },
                    { value: "REFUND", label: "Refund" },
                  ]}
                />
              </div>
              <div>
                <label className={labelCls} htmlFor="pay-note">Catatan</label>
                <input
                  id="pay-note"
                  className={inputCls}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Via BCA, GoPay..."
                  autoComplete="off"
                />
              </div>
              <div>
                <label className={labelCls} htmlFor="pay-method">Metode</label>
                <ModalPicker
                  id="pay-method"
                  label="Metode"
                  value={method}
                  onChange={setMethod}
                  placeholder="— Tidak diisi —"
                  options={[
                    { value: "", label: "— Tidak diisi —" },
                    { value: "Transfer Bank", label: "Transfer Bank" },
                    { value: "Cash/Tunai", label: "Cash / Tunai" },
                    { value: "E-Wallet", label: "E-Wallet" },
                    { value: "Lainnya", label: "Lainnya" },
                  ]}
                />
              </div>
              <div>
                <label className={labelCls} htmlFor="pay-actual-date">Waktu Pembayaran (otomatis, bisa diubah)</label>
                <DatePicker name="pay-actual-date" id="pay-actual-date" defaultValue={todayLocal()} today={todayLocal()} />
              </div>
              <div>
                <span className={labelCls}>Bukti Transaksi (opsional, maks 2MB)</span>
                <input
                  ref={proofRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => void onProofFile(e.target.files?.[0])}
                />
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    aria-label="Upload foto bukti"
                    onClick={() => proofRef.current?.click()}
                    className="flex h-[54px] w-[54px] shrink-0 items-center justify-center overflow-hidden rounded-[9px] border-2 border-dashed border-amber-brand bg-amber-pale text-amber-brand motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] hover:border-maroon"
                  >
                    {proofB64 ? (
                      <img src={proofB64} alt="Bukti transaksi" className="h-full w-full object-cover" />
                    ) : (
                      <AppIcon name="camera" size={18} />
                    )}
                  </button>
                  <div>
                    <p className="text-[11px] text-muted">Klik untuk upload foto bukti</p>
                    {proofB64 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setProofB64("");
                          if (proofRef.current) proofRef.current.value = "";
                        }}
                        className="mt-[5px] inline-flex items-center gap-1 rounded-md bg-red-50 px-2 py-[3px] text-[10px] font-semibold text-red-600 motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
                      >
                        <AppIcon name="trash" size={12} />
                        Hapus Foto
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
              <button type="submit" disabled={submitting} className={primaryBtn}>
                {submitting ? "Menyimpan..." : "Tambah Pembayaran"}
              </button>
            </form>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={confirmReverse !== null}
        onClose={() => setConfirmReverse(null)}
        title="Batalkan Pembayaran"
        autofocusClose={false}
      >
        <p className="text-sm leading-relaxed">
          Pembayaran ini akan dibatalkan (reversal). Riwayat tetap tersimpan.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => setConfirmReverse(null)}
            className="min-h-11 rounded-full bg-paper px-4 py-2 text-sm font-semibold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => void confirmReversePayment()}
            className="min-h-11 rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Batalkan
          </button>
        </div>
      </Modal>
    </>
  );
}
