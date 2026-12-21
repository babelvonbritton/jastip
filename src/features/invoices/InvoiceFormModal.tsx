"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Modal from "@/components/Modal";
import SearchableSelect from "@/components/SearchableSelect";
import { toast } from "@/lib/toast";
import { itemSell, rp } from "@/lib/orders/money";
import type { InvoiceRef, Order } from "@/lib/orders/types";
import type { OrdersData, OrdersStore } from "@/lib/orders/store";
import { STATUS_BADGE } from "@/features/orders/OrderCard";
import MonthPicker from "./MonthPicker";

// Create / edit invoice (old modal-new-invoice): collapsible sections
// Customer, Harga & Biaya, Info Invoice, Pesanan. The buyer picker is
// the searchable csel; picking a buyer lists that buyer's uninvoiced
// orders (plus this invoice's own orders when editing), oldest first,
// with search, select-all and a running weight total.
export type InvoiceFormState =
  | { mode: "create"; preCheckedIds?: number[] }
  | { mode: "edit"; invoice: InvoiceRef };

const inputCls =
  "min-h-11 w-full rounded-lg border border-line bg-cream px-3 py-2 text-sm text-ink outline-none motion-safe:transition-all motion-safe:duration-150 focus:border-maroon focus:shadow-[0_0_0_3px_rgba(124,45,18,0.15)]";
const labelCls = "mb-1 block text-xs font-semibold text-ink2";
const primaryBtn =
  "min-h-11 w-full rounded-full bg-maroon px-4 py-2.5 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] hover:bg-maroon-dark";

// The old modal's default note text for a new invoice.
const DEFAULT_NOTE = "Transfer ke BCA 1811054815 (YAYU)";

type SectionKey = "customer" | "biaya" | "info" | "pesanan";

const SECTIONS: { key: SectionKey; title: string; sub: string }[] = [
  { key: "customer", title: "Customer", sub: "Pembeli invoice ini" },
  { key: "biaya", title: "Harga & Biaya", sub: "Harga khusus, ongkir, dan diskon" },
  { key: "info", title: "Info Invoice", sub: "Batch, bulan, dan catatan" },
  { key: "pesanan", title: "Pesanan", sub: "Pilih pesanan yang dimasukkan" },
];

// One collapsible form section: grid-rows animation (height .35s)
// with a chevron that rotates .3s, per the old .o-sec-body rules.
function Section({
  title,
  sub,
  open,
  onToggle,
  children,
}: {
  title: string;
  sub: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-line bg-paper">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left"
      >
        <span>
          <span className="block text-sm font-bold text-maroon-deep">{title}</span>
          <span className="block text-xs text-muted">{sub}</span>
        </span>
        <span
          aria-hidden="true"
          className={`shrink-0 text-muted motion-safe:transition-transform motion-safe:duration-300 ${open ? "rotate-180" : ""}`}
        >
          ▾
        </span>
      </button>
      <div
        className="grid motion-safe:transition-all motion-safe:duration-300"
        style={{ gridTemplateRows: open ? "1fr" : "0fr" }}
      >
        <div className="overflow-hidden">
          <div className="grid grid-cols-1 gap-3 px-3 pb-3 sm:grid-cols-2">{children}</div>
        </div>
      </div>
    </div>
  );
}

export default function InvoiceFormModal({
  form,
  data,
  store,
  onClose,
  onSaved,
}: {
  form: InvoiceFormState | null;
  data: OrdersData;
  store: OrdersStore;
  onClose: () => void;
  onSaved: (invoiceId: number, isNew: boolean) => Promise<void>;
}) {
  const { buyers, orders, meta } = data;
  const settings = meta.settings;
  const kursJual = settings.kursJual || 130;

  const [buyerPickerValue, setBuyerPickerValue] = useState("");
  const [buyerId, setBuyerId] = useState<number | null>(null);
  const [manualPriceInput, setManualPriceInput] = useState("");
  const [manualCurrency, setManualCurrency] = useState<"jpy" | "idr">("jpy");
  const [ongkir, setOngkir] = useState("");
  const [ongkir2, setOngkir2] = useState("");
  const [ongkir3, setOngkir3] = useState("");
  const [diskon, setDiskon] = useState("");
  const [showOngkir2, setShowOngkir2] = useState(false);
  const [batch, setBatch] = useState("");
  const [month, setMonth] = useState("");
  const [note, setNote] = useState("");
  const [orderSearch, setOrderSearch] = useState("");
  const [checkedIds, setCheckedIds] = useState<Set<number>>(new Set());
  const [sections, setSections] = useState<Record<SectionKey, boolean>>({
    customer: true,
    biaya: true,
    info: false,
    pesanan: true,
  });
  const [saving, setSaving] = useState(false);

  // The edit originals, captured when the form opens (old
  // updateSplitInvoiceButton): the split button only shows when the
  // original batch was the 🛒 default and the user moved it to a new
  // batch while unchecking at least one original order.
  const [original, setOriginal] = useState<{
    orderIds: number[];
    batch: string;
    ongkir: number;
    ongkir2: number;
    ongkir3: number;
    diskon: number;
    manualPrice: number | null;
  } | null>(null);

  const sortedBuyers = useMemo(
    () => [...buyers].sort((a, b) => (a.name || "").localeCompare(b.name || "", "id")),
    [buyers],
  );

  // (Re)initialize every field when a new form opens.
  useEffect(() => {
    if (!form) return;
    setOrderSearch("");
    setSections({ customer: true, biaya: true, info: false, pesanan: true });
    setManualCurrency("jpy");
    if (form.mode === "create") {
      const pre = form.preCheckedIds ?? [];
      const first = pre.length ? orders.find((o) => o.id === pre[0]) : undefined;
      const buyer = first?.buyerId != null ? buyers.find((b) => b.id === first.buyerId) : undefined;
      setBuyerPickerValue(buyer ? String(buyer.id) : "");
      setBuyerId(buyer ? buyer.id : null);
      setManualPriceInput("");
      setOngkir("");
      setOngkir2("");
      setOngkir3("");
      setDiskon("");
      setShowOngkir2(false);
      // The old app defaults a new invoice's batch to 🛒 (old
      // L6409-6411); the user may edit it freely afterwards.
      setBatch("🛒");
      setOriginal(null);
      const now = new Date();
      setMonth(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`);
      setNote(DEFAULT_NOTE);
      setCheckedIds(new Set(pre));
    } else {
      const inv = form.invoice;
      const buyer = inv.buyerId
        ? buyers.find((b) => b.id === inv.buyerId)
        : buyers.find((b) => b.name === inv.buyerName);
      setBuyerPickerValue(buyer ? String(buyer.id) : "");
      setBuyerId(buyer ? buyer.id : null);
      // manualPrice is stored in IDR, so the edit form shows it in Rp.
      setManualPriceInput(inv.manualPrice != null ? String(inv.manualPrice) : "");
      if (inv.manualPrice != null) setManualCurrency("idr");
      setOngkir(inv.ongkir ? String(inv.ongkir) : "");
      setOngkir2(inv.ongkir2 ? String(inv.ongkir2) : "");
      setOngkir3(inv.ongkir3 ? String(inv.ongkir3) : "");
      setDiskon(inv.diskon ? String(inv.diskon) : "");
      setShowOngkir2(Boolean(inv.ongkir2));
      setBatch(inv.batch || "");
      setOriginal({
        orderIds: [...inv.orderIds],
        batch: inv.batch || "",
        ongkir: inv.ongkir || 0,
        ongkir2: inv.ongkir2 || 0,
        ongkir3: inv.ongkir3 || 0,
        diskon: inv.diskon || 0,
        manualPrice: inv.manualPrice ?? null,
      });
      setMonth(inv.month || "");
      setNote(inv.note || "");
      setCheckedIds(new Set(inv.orderIds));
    }
    // Re-init only when a different form opens, not on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form]);

  // Orders offered in the Pesanan section: uninvoiced orders of the
  // chosen buyer, plus this invoice's own orders when editing.
  // Oldest first, like the old renderNIOrders.
  const available = useMemo(() => {
    if (buyerId == null) return [];
    const buyer = buyers.find((b) => b.id === buyerId);
    const editIds = form?.mode === "edit" ? form.invoice.orderIds : [];
    const list = orders.filter((o) => {
      if (o.archived) return false;
      const mine = o.buyerId === buyerId || (o.buyerId == null && buyer && o.buyerName === buyer.name);
      if (!mine) return false;
      if (!o.invNo) return true;
      return editIds.includes(o.id);
    });
    list.sort((a, b) => (a.date || "").localeCompare(b.date || "") || a.id - b.id);
    return list;
  }, [buyerId, buyers, orders, form]);

  const visible = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    if (!q) return available;
    return available.filter((o) =>
      [o.code, o.name, o.buyerName].join(" ").toLowerCase().includes(q),
    );
  }, [available, orderSearch]);

  const checkedWeight = useMemo(
    () =>
      available
        .filter((o) => checkedIds.has(o.id))
        .reduce((s, o) => s + (o.weight || 0), 0),
    [available, checkedIds],
  );

  const allVisibleChecked = visible.length > 0 && visible.every((o) => checkedIds.has(o.id));

  function onBuyerPick(value: string) {
    setBuyerPickerValue(value);
    if (!value) {
      setBuyerId(null);
      setCheckedIds(new Set());
      return;
    }
    const b = buyers.find((x) => String(x.id) === value);
    setBuyerId(b ? b.id : null);
    // The picked buyer's list replaces the old one; keep only checks
    // that still belong to this buyer.
    setCheckedIds((current) => {
      const next = new Set<number>();
      for (const id of current) {
        const o = orders.find((x) => x.id === id);
        if (o && (o.buyerId === b?.id || (o.buyerId == null && o.buyerName === b?.name))) next.add(id);
      }
      return next;
    });
  }

  function toggleOrder(id: number) {
    setCheckedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    setCheckedIds((current) => {
      const next = new Set(current);
      if (allVisibleChecked) {
        for (const o of visible) next.delete(o.id);
      } else {
        for (const o of visible) next.add(o.id);
      }
      return next;
    });
  }

  // Harga Khusus conversion hint (old niConvertManual): ¥ x kursJual.
  const manualHint =
    manualCurrency === "jpy" && manualPriceInput.trim() !== "" && !Number.isNaN(parseFloat(manualPriceInput))
      ? `≈ ${rp(Math.round(parseFloat(manualPriceInput) * kursJual))}`
      : "";

  // The form's values as a store input, or null (with a toast) when
  // the buyer or the order selection is invalid.
  function buildInput() {
    if (buyerId == null) {
      toast("Pilih customer!");
      return null;
    }
    const selected = available.filter((o) => checkedIds.has(o.id)).map((o) => o.id);
    if (selected.length === 0) {
      toast("Pilih minimal 1 pesanan!");
      return null;
    }
    const mpVal = parseFloat(manualPriceInput);
    const manualPrice =
      manualPriceInput.trim() === "" || Number.isNaN(mpVal) || mpVal <= 0
        ? null
        : manualCurrency === "jpy"
          ? Math.round(mpVal * kursJual)
          : mpVal;
    return {
      buyerId,
      orderIds: selected,
      manualPrice,
      ongkir: parseFloat(ongkir) || 0,
      ongkir2: showOngkir2 ? parseFloat(ongkir2) || 0 : 0,
      ongkir3: parseFloat(ongkir3) || 0,
      diskon: parseFloat(diskon) || 0,
      batch: batch.trim(),
      month,
      note,
    };
  }

  async function handleSave() {
    const input = buildInput();
    if (!input) return;
    setSaving(true);
    try {
      if (form?.mode === "edit") {
        const inv = await store.updateInvoice(form.invoice.id, input);
        toast(`Invoice #${inv.invNo} diperbarui!`);
        await onSaved(inv.id, false);
      } else {
        const inv = await store.createInvoice(input);
        const buyer = buyers.find((b) => b.id === buyerId);
        toast(`Invoice #${inv.invNo} untuk ${buyer?.name ?? ""} dibuat!`);
        await onSaved(inv.id, true);
      }
      onClose();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Gagal menyimpan invoice");
    } finally {
      setSaving(false);
    }
  }

  // "Simpan sebagai Invoice Baru" (old saveAsSplitInvoice): a new
  // invoice from the current form with only the still-checked orders;
  // the old invoice keeps the unchecked orders at the 🛒 batch.
  async function handleSplit() {
    const input = buildInput();
    if (!input || !original || form?.mode !== "edit") return;
    setSaving(true);
    try {
      const uncheckedCount = original.orderIds.filter(
        (id) => !input.orderIds.includes(id),
      ).length;
      const newInv = await store.splitInvoice({
        invoiceId: form.invoice.id,
        buyerId: input.buyerId,
        selectedOrderIds: input.orderIds,
        batch: input.batch,
        month: input.month,
        note: input.note,
        ongkir: input.ongkir,
        ongkir2: input.ongkir2,
        ongkir3: input.ongkir3,
        diskon: input.diskon,
        manualPrice: input.manualPrice,
        originalOrderIds: original.orderIds,
        originalOngkir: original.ongkir,
        originalOngkir2: original.ongkir2,
        originalOngkir3: original.ongkir3,
        originalDiskon: original.diskon,
        originalManualPrice: original.manualPrice,
      });
      toast(
        `#INV${newInv.invNo} (${newInv.batch}) dibuat, ${newInv.orderIds.length} pesanan.` +
          (uncheckedCount === 0
            ? " Invoice lama kosong & dihapus."
            : ` Sisa ${uncheckedCount} pesanan tetap di 🛒.`),
      );
      await onSaved(newInv.id, true);
      onClose();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Gagal menyimpan invoice baru");
    } finally {
      setSaving(false);
    }
  }

  const title =
    form?.mode === "edit" ? `Edit Invoice #${form.invoice.invNo}` : "Buat Invoice Baru";
  const allOpen = Object.values(sections).every(Boolean);

  // Split shows only when editing AND the original batch was the
  // 🛒 default AND the current batch is a new non-default batch AND
  // at least one original order is unchecked AND at least one order
  // is still checked (old updateSplitInvoiceButton).
  const showSplit =
    form?.mode === "edit" &&
    original != null &&
    (original.batch === "" || original.batch === "🛒") &&
    batch.trim() !== "" &&
    batch.trim() !== "🛒" &&
    batch.trim() !== original.batch &&
    original.orderIds.some((id) => !checkedIds.has(id)) &&
    checkedIds.size > 0;

  return (
    <Modal open={form !== null} onClose={onClose} title={title}>
      <div className="mutation-form space-y-3">
        <button
          type="button"
          aria-expanded={allOpen}
          onClick={() =>
            setSections((current) => {
              const next = !Object.values(current).every(Boolean);
              return { customer: next, biaya: next, info: next, pesanan: next };
            })
          }
          className="text-xs font-bold text-maroon motion-safe:transition-colors motion-safe:duration-150 hover:text-maroon-deep"
        >
          {allOpen ? "Tutup semua" : "Buka semua"}
        </button>

        <Section
          title="Customer"
          sub="Pembeli invoice ini"
          open={sections.customer}
          onToggle={() => setSections((s) => ({ ...s, customer: !s.customer }))}
        >
          <div className="sm:col-span-2">
            <label className={labelCls} htmlFor="ni-buyer">
              Customer
            </label>
            <SearchableSelect
              id="ni-buyer"
              value={buyerPickerValue}
              onChange={onBuyerPick}
              placeholder="— Pilih Customer —"
              searchPlaceholder="Ketik untuk cari customer..."
              options={sortedBuyers.map((b) => ({
                value: String(b.id),
                label: `${b.name}${b.city ? ` (${b.city})` : ""}`,
              }))}
            />
          </div>
        </Section>

        <Section
          title="Harga & Biaya"
          sub="Harga khusus, ongkir, dan diskon"
          open={sections.biaya}
          onToggle={() => setSections((s) => ({ ...s, biaya: !s.biaya }))}
        >
          <div className="sm:col-span-2">
            <label className={labelCls} htmlFor="ni-manual-price">
              <span className="flex items-center justify-between gap-2">
                <span>Harga Khusus</span>
                <span className="inline-flex overflow-hidden rounded-lg border border-line" role="group">
                  {(["jpy", "idr"] as const).map((cur) => (
                    <button
                      key={cur}
                      type="button"
                      aria-pressed={manualCurrency === cur}
                      onClick={() => setManualCurrency(cur)}
                      className={`min-h-8 px-2.5 py-1 text-xs font-bold motion-safe:transition-colors motion-safe:duration-150 ${
                        manualCurrency === cur ? "bg-maroon text-white" : "bg-cream text-muted"
                      }`}
                    >
                      {cur === "jpy" ? "¥" : "Rp"}
                    </button>
                  ))}
                </span>
              </span>
            </label>
            <input
              id="ni-manual-price"
              className={inputCls}
              value={manualPriceInput}
              onChange={(e) => setManualPriceInput(e.target.value)}
              placeholder="Isi jika ada biaya/diskon khusus..."
              inputMode="decimal"
              autoComplete="off"
            />
            {manualHint ? <p className="mt-1 text-xs text-muted">{manualHint}</p> : null}
          </div>
          <div>
            <label className={labelCls} htmlFor="ni-ongkir">
              <span className="flex items-center justify-between gap-2">
                <span>{showOngkir2 ? "Ongkir JP-ID (Rp)" : "Ongkir (Rp)"}</span>
                <button
                  type="button"
                  id="btn-add-ongkir2"
                  onClick={() => setShowOngkir2((v) => !v)}
                  className="shrink-0 rounded-md border border-maroon/40 bg-amber-pale px-2 py-0.5 text-[11px] font-extrabold text-maroon-deep motion-safe:transition-colors hover:bg-amber-pale"
                >
                  {showOngkir2 ? "✕ Hapus Ongkir Domestik" : "+ Ongkir Domestik"}
                </button>
              </span>
            </label>
            <input
              id="ni-ongkir"
              className={inputCls}
              value={ongkir}
              onChange={(e) => setOngkir(e.target.value)}
              placeholder="Ongkos kirim..."
              inputMode="decimal"
              autoComplete="off"
            />
          </div>
          {showOngkir2 ? (
            <div>
              <label className={labelCls} htmlFor="ni-ongkir2">
                Ongkir Domestik (Rp)
              </label>
              <input
                id="ni-ongkir2"
                className={inputCls}
                value={ongkir2}
                onChange={(e) => setOngkir2(e.target.value)}
                placeholder="Ongkos kirim 2..."
                inputMode="decimal"
                autoComplete="off"
              />
            </div>
          ) : null}
          <div>
            <label className={labelCls} htmlFor="ni-ongkir3">
              Ongkir Domestik JP (Rp)
            </label>
            <input
              id="ni-ongkir3"
              className={inputCls}
              value={ongkir3}
              onChange={(e) => setOngkir3(e.target.value)}
              placeholder="Ongkos kirim domestik Jepang..."
              inputMode="decimal"
              autoComplete="off"
            />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls} htmlFor="ni-diskon">
              Diskon (Rp)
            </label>
            <input
              id="ni-diskon"
              className={inputCls}
              value={diskon}
              onChange={(e) => setDiskon(e.target.value)}
              placeholder="Potongan harga..."
              inputMode="decimal"
              autoComplete="off"
            />
          </div>
        </Section>

        <Section
          title="Info Invoice"
          sub="Batch, bulan, dan catatan"
          open={sections.info}
          onToggle={() => setSections((s) => ({ ...s, info: !s.info }))}
        >
          <div>
            <label className={labelCls} htmlFor="ni-batch">
              Nama Batch
            </label>
            <input
              id="ni-batch"
              className={inputCls}
              value={batch}
              onChange={(e) => setBatch(e.target.value)}
              placeholder="Batch 1 - April"
              autoComplete="off"
            />
          </div>
          <div>
            <label className={labelCls} htmlFor="ni-month">
              Bulan
            </label>
            <MonthPicker id="ni-month" value={month} onChange={setMonth} />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls} htmlFor="ni-note">
              Catatan / Rekening
            </label>
            <textarea
              id="ni-note"
              className={`${inputCls} min-h-20 resize-y`}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Transfer ke BCA 123456789 a/n Toko..."
            />
          </div>
        </Section>

        {available.length > 0 ? (
          <Section
            title="Pesanan"
            sub="Pilih pesanan yang dimasukkan"
            open={sections.pesanan}
            onToggle={() => setSections((s) => ({ ...s, pesanan: !s.pesanan }))}
          >
            <div className="sm:col-span-2">
              <div className="relative mb-2">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="16" height="16" aria-hidden="true">
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </svg>
                </span>
                <input
                  id="ni-order-search"
                  className={`${inputCls} pl-9`}
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder="Cari produk, kode, customer..."
                  autoComplete="off"
                />
              </div>
              <button
                type="button"
                onClick={toggleSelectAll}
                className="mb-2 flex min-h-9 w-full items-center gap-2.5 rounded-lg px-1 text-left text-sm font-bold text-ink"
              >
                <span
                  aria-hidden="true"
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-[11px] font-bold ${
                    allVisibleChecked ? "border-maroon bg-maroon text-white" : "border-line bg-paper text-transparent"
                  }`}
                >
                  ✓
                </span>
                Pilih Semua{" "}
                <span className="font-normal text-muted">
                  ({checkedIds.size} dari {available.length} dipilih)
                </span>
              </button>
              {checkedWeight > 0 ? (
                <p className="mb-2 flex items-center gap-1.5 rounded-lg bg-paper px-3 py-2 text-xs font-semibold text-ink2">
                  Total berat terpilih: {checkedWeight.toLocaleString("id-ID")} g
                </p>
              ) : null}
              <ul className="space-y-2">
                {visible.map((o) => {
                  const { sell, extra } = itemSell(o, kursJual);
                  const isChecked = checkedIds.has(o.id);
                  return (
                    <li key={o.id}>
                      <button
                        type="button"
                        aria-pressed={isChecked}
                        onClick={() => toggleOrder(o.id)}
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
                            {extra > 0 ? ` (termasuk Shipping JP-ID ${rp(extra)})` : ""} · {o.buyerName}
                            {o.weight ? ` · ${o.weight}g` : ""} ·{" "}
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
              {visible.length === 0 ? (
                <p className="py-3 text-center text-sm italic text-muted">Tidak ada pesanan yang cocok.</p>
              ) : null}
            </div>
          </Section>
        ) : null}

        {showSplit ? (
          <button data-mutation
            type="button"
            id="ni-split-btn"
            onClick={() => void handleSplit()}
            disabled={saving}
            className="mb-2 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-teal-brand px-4 py-2.5 text-sm font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.99] disabled:opacity-60"
          >
            Simpan sebagai Invoice Baru
          </button>
        ) : null}

        <button data-mutation
          type="button"
          id="inv-save-btn"
          onClick={() => void handleSave()}
          disabled={saving}
          className={primaryBtn}
        >
          {saving ? "Menyimpan…" : form?.mode === "edit" ? "Simpan Perubahan" : "Buat Invoice"}
        </button>
      </div>
    </Modal>
  );
}
