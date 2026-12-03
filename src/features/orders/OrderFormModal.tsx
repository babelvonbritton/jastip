"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import Modal from "@/components/Modal";
import SearchableSelect from "@/components/SearchableSelect";
import Select from "@/components/Select";
import DatePicker from "@/components/DatePicker";
import { toast } from "@/lib/toast";
import { compressImage, ORDER_PHOTO_MAX_BYTES } from "@/lib/orders/images";
import { itemModal, itemSell, rp, todayLocal } from "@/lib/orders/money";
import type { OrdersData, OrdersStore, SaveOrderInput } from "@/lib/orders/store";
import {
  STATUSES,
  STATUS_LABELS,
  type Order,
  type OrderStatus,
  type Product,
} from "@/lib/orders/types";
import { orderToSaveInput } from "./saveInput";

export type OrderFormState =
  | { mode: "add"; buyerId?: number }
  | { mode: "edit"; order: Order }
  | { mode: "reorder"; product: Product };

const inputCls =
  "min-h-11 w-full rounded-lg border border-line bg-cream px-3 py-2 text-sm text-ink outline-none motion-safe:transition-all motion-safe:duration-150 focus:border-maroon focus:shadow-[0_0_0_3px_rgba(124,45,18,0.15)]";
const labelCls = "mb-1 block text-xs font-semibold text-ink2";
const primaryBtn =
  "min-h-11 w-full rounded-full bg-maroon px-4 py-2.5 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] hover:bg-maroon-deep";

type SectionKey = "customer" | "harga" | "modal" | "bayar" | "lain";

const SECTIONS: { key: SectionKey; title: string; sub: string }[] = [
  { key: "customer", title: "Customer", sub: "Pilih customer & kota pengiriman" },
  { key: "harga", title: "Produk & Harga Jual", sub: "Kode produk, harga jual, qty, kurs jual" },
  { key: "modal", title: "Modal Beli", sub: "Kurs beli, harga beli, diskon modal" },
  { key: "bayar", title: "Pembayaran & Biaya", sub: "Dibayar & Shipping JP-ID" },
  { key: "lain", title: "Pengiriman & Lainnya", sub: "Berat, status, tanggal, invoice, catatan, reseller" },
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

function CurrencySwitch({
  value,
  onChange,
  labels,
}: {
  value: "jpy" | "idr";
  onChange: (cur: "jpy" | "idr") => void;
  labels: [string, string];
}) {
  return (
    <span className="inline-flex overflow-hidden rounded-lg border border-line" role="group">
      {(["jpy", "idr"] as const).map((cur, i) => (
        <button
          key={cur}
          type="button"
          aria-pressed={value === cur}
          onClick={() => onChange(cur)}
          className={`min-h-8 px-2.5 py-1 text-xs font-bold motion-safe:transition-colors motion-safe:duration-150 ${
            value === cur ? "bg-maroon text-white" : "bg-cream text-muted"
          }`}
        >
          {labels[i]}
        </button>
      ))}
    </span>
  );
}

export default function OrderFormModal({
  form,
  data,
  store,
  onClose,
  onSaved,
}: {
  form: OrderFormState | null;
  data: OrdersData;
  store: OrdersStore;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { buyers, products, meta } = data;
  const settings = meta.settings;
  const formRef = useRef<HTMLFormElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const [buyerPickerValue, setBuyerPickerValue] = useState("");
  const [buyerId, setBuyerId] = useState<number | null>(null);
  const [buyerName, setBuyerName] = useState("");
  const [buyerCity, setBuyerCity] = useState("");
  const [code, setCode] = useState("");
  const [priceCurrency, setPriceCurrencyState] = useState<"jpy" | "idr">("jpy");
  const [priceInput, setPriceInput] = useState("");
  const [qty, setQty] = useState("1");
  const [kursJualCustom, setKursJualCustom] = useState("");
  const [kursBeli, setKursBeli] = useState("");
  const [hargaBeliInput, setHargaBeliInput] = useState("");
  const [hargaBeliCurrency, setHargaBeliCurrency] = useState<"jpy" | "idr">("jpy");
  const [diskonModal, setDiskonModal] = useState("");
  const [dibayar, setDibayar] = useState("");
  const [prevPaid, setPrevPaid] = useState(0);
  const [extraFeeCurrency, setExtraFeeCurrency] = useState<"jpy" | "idr">("jpy");
  const [extraFeeInput, setExtraFeeInput] = useState("");
  const [weight, setWeight] = useState("");
  const [status, setStatus] = useState<OrderStatus>("ORDERED");
  const [date, setDate] = useState(todayLocal());
  const [invNo, setInvNo] = useState("");
  const [note, setNote] = useState("");
  const [reseller, setReseller] = useState("");
  const [showReseller, setShowReseller] = useState(false);
  const [productId, setProductId] = useState<number | null>(null);
  const [img, setImg] = useState("");
  const [photoPreview, setPhotoPreview] = useState("");
  const [photoDeleted, setPhotoDeleted] = useState(false);
  const [suggestions, setSuggestions] = useState<Product[]>([]);
  const suggestRef = useRef<HTMLDivElement>(null);

  // The suggestions panel is a top-layer popover anchored to the code
  // input (see .suggest-anchor/.suggest-panel): the old absolute panel
  // was clipped by the section's overflow-hidden collapse wrapper.
  // Shown programmatically while matches exist; auto light-dismiss
  // (Escape / outside click) closes it, typing again reopens it.
  useEffect(() => {
    const panel = suggestRef.current;
    if (!panel) return;
    const isOpen = panel.matches(":popover-open");
    if (suggestions.length > 0 && !isOpen) {
      try {
        panel.showPopover();
      } catch {
        // Already open.
      }
    } else if (suggestions.length === 0 && isOpen) {
      panel.hidePopover();
    }
  }, [suggestions]);
  const [sections, setSections] = useState<Record<SectionKey, boolean>>({
    customer: true,
    harga: true,
    modal: true,
    bayar: false,
    lain: false,
  });
  const [saving, setSaving] = useState(false);

  // (Re)initialize every field when a new form opens: add defaults,
  // a full edit prefill, or a reorder prefill from the product.
  useEffect(() => {
    if (!form) return;
    let cancelled = false;
    setSuggestions([]);
    setPhotoDeleted(false);
    // Clear the file input so picking the same file again (e.g. the
    // same product photo for another order) still fires onChange.
    if (fileRef.current) fileRef.current.value = "";
    setSections({ customer: true, harga: true, modal: true, bayar: false, lain: false });
    if (form.mode === "add") {
      // "+ Pesanan" from a buyer card prefills that buyer (old
      // quickAddOrder); a plain add starts with no buyer.
      const prefilled = form.buyerId != null ? buyers.find((b) => b.id === form.buyerId) : undefined;
      setBuyerPickerValue(prefilled ? String(prefilled.id) : "");
      setBuyerId(prefilled ? prefilled.id : null);
      setBuyerName(prefilled ? prefilled.name : "");
      setBuyerCity(prefilled ? prefilled.city || "" : "");
      setCode("");
      setPriceCurrencyState("jpy");
      setPriceInput("");
      setQty("1");
      setKursJualCustom("");
      setKursBeli(String(settings.kursBeli || 125));
      setHargaBeliInput("");
      setHargaBeliCurrency("jpy");
      setDiskonModal("");
      setDibayar("");
      setPrevPaid(0);
      setExtraFeeCurrency("jpy");
      setExtraFeeInput("");
      setWeight("");
      setStatus("ORDERED");
      setDate(todayLocal());
      setInvNo("");
      setNote("");
      setReseller("");
      setShowReseller(false);
      setProductId(null);
      setImg("");
      setPhotoPreview("");
    } else if (form.mode === "edit") {
      const o = form.order;
      const paid = (o.payments ?? []).reduce((a, p) => a + p.amount, 0);
      setBuyerPickerValue(o.buyerId != null ? String(o.buyerId) : "");
      setBuyerId(o.buyerId);
      setBuyerName(o.buyerName);
      setBuyerCity(o.buyerCity || "");
      setCode(o.code || "");
      setPriceCurrencyState(o.currency || "jpy");
      setPriceInput(String(o.currency === "idr" ? o.idr || 0 : o.jpy || 0));
      setQty(String(o.qty > 1 ? o.qty : 1));
      setKursJualCustom(o.kursJualCustom ? String(o.kursJualCustom) : "");
      setKursBeli(String(o.kursBeli || settings.kursBeli || 125));
      // Harga beli is stored in Rp, so the edit form shows it in Rp mode.
      setHargaBeliInput(o.hargaBeli ? String(o.hargaBeli) : "");
      setHargaBeliCurrency("idr");
      setDiskonModal(
        o.diskonModal && Number(o.diskonModal) > 0 ? String(o.diskonModal) : "",
      );
      setDibayar(paid > 0 ? String(paid) : "");
      setPrevPaid(paid);
      setExtraFeeCurrency(o.extraFeeCurrency || "jpy");
      setExtraFeeInput(
        String(o.extraFeeCurrency === "idr" ? o.extraFeeIdr || "" : o.extraFeeJpy || ""),
      );
      setWeight(o.weight ? String(o.weight) : "");
      setStatus(o.status || "ORDERED");
      setDate(o.date || todayLocal());
      setInvNo(o.invNo != null ? String(o.invNo) : "");
      setNote(o.note || "");
      setReseller(o.reseller || "");
      setShowReseller(Boolean(o.reseller));
      setProductId(o.productId);
      setImg("");
      setPhotoPreview("");
      void store.getOrderImage(o.id).then((b64) => {
        if (cancelled || !b64) return;
        setPhotoPreview(b64);
        setImg(b64);
      });
    } else {
      const p = form.product;
      setBuyerPickerValue("");
      setBuyerId(null);
      setBuyerName("");
      setBuyerCity("");
      setCode(p.code || "");
      setPriceCurrencyState(p.currency || "jpy");
      setPriceInput(String(p.currency === "idr" ? p.idr || 0 : p.jpy || 0));
      setQty("1");
      setKursJualCustom(p.kursJual ? String(p.kursJual) : "");
      setKursBeli(String(settings.kursBeli || 125));
      prefillPurchasePrice(p);
      setDiskonModal("");
      setDibayar("");
      setPrevPaid(0);
      setExtraFeeCurrency("jpy");
      setExtraFeeInput("");
      setWeight(p.weight ? String(p.weight) : "");
      setStatus("ORDERED");
      setDate(todayLocal());
      setInvNo("");
      setNote("");
      setReseller("");
      setShowReseller(false);
      setProductId(p.id);
      setImg("");
      setPhotoPreview("");
    }
    return () => {
      cancelled = true;
    };
    // Re-init only when a different form opens, not on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form]);

  // The old prefillProductPurchasePrice: the product's hargaBeli is in
  // Rp, so the buy-price input switches to Rp and takes that value.
  function prefillPurchasePrice(p: Product) {
    setHargaBeliCurrency("idr");
    setHargaBeliInput(p.hargaBeli > 0 ? String(p.hargaBeli) : "");
  }

  function onBuyerPick(value: string) {
    setBuyerPickerValue(value);
    if (!value) {
      setBuyerId(null);
      return;
    }
    const b = buyers.find((x) => String(x.id) === value);
    if (b) {
      setBuyerId(b.id);
      setBuyerName(b.name);
      setBuyerCity(b.city || "");
    }
  }

  function onCodeChange(value: string) {
    setCode(value);
    setProductId(null);
    const q = value.trim().toLowerCase();
    if (!q) {
      setSuggestions([]);
      return;
    }
    setSuggestions(
      products
        .filter(
          (p) =>
            (p.code || "").toLowerCase().includes(q) ||
            (p.name || "").toLowerCase().includes(q),
        )
        .slice(0, 10),
    );
  }

  // Picking a suggestion fills code, price, weight, kurs jual custom,
  // the Rp buy price, and the product photo into the preview.
  function pickProduct(p: Product) {
    setCode(p.code || "");
    setProductId(p.id);
    const cur = p.currency || "jpy";
    setPriceCurrencyState(cur);
    setPriceInput(String(cur === "idr" ? p.idr || 0 : p.jpy || 0));
    setWeight(p.weight ? String(p.weight) : "");
    setKursJualCustom(p.kursJual ? String(p.kursJual) : "");
    prefillPurchasePrice(p);
    setSuggestions([]);
    void store.getProductImage(p.id).then((b64) => {
      if (!b64) return;
      setPhotoPreview(b64);
      setImg(b64);
      setPhotoDeleted(false);
    });
  }

  // Toggling the sell-price currency resets the price input (old
  // setPriceCurrency); the buy-price and shipping switches convert the
  // existing value at the effective kurs instead.
  function changePriceCurrency(cur: "jpy" | "idr") {
    if (cur === priceCurrency) return;
    setPriceCurrencyState(cur);
    setPriceInput("");
  }

  function changeBeliCurrency(cur: "jpy" | "idr") {
    if (cur === hargaBeliCurrency) return;
    const raw = parseFloat(hargaBeliInput) || 0;
    const kb = parseFloat(kursBeli) || settings.kursBeli || 125;
    if (raw > 0) {
      setHargaBeliInput(String(cur === "jpy" ? Math.round(raw / kb) : Math.round(raw * kb)));
    }
    setHargaBeliCurrency(cur);
  }

  function changeExtraFeeCurrency(cur: "jpy" | "idr") {
    if (cur === extraFeeCurrency) return;
    const raw = parseFloat(extraFeeInput) || 0;
    const kjCustom = parseFloat(kursJualCustom) || 0;
    const kj = kjCustom > 0 ? kjCustom : settings.kursJual || 130;
    if (raw > 0) {
      setExtraFeeInput(String(cur === "jpy" ? Math.round(raw / kj) : Math.round(raw * kj)));
    }
    setExtraFeeCurrency(cur);
  }

  async function onPhotoFile(file: File | undefined) {
    if (!file) return;
    if (file.size > ORDER_PHOTO_MAX_BYTES) {
      toast("Ukuran foto maks 4MB!");
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    const b64 = await compressImage(file, 1200, 0.8);
    if (!b64) {
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    setPhotoPreview(b64);
    setImg(b64);
    setPhotoDeleted(false);
  }

  // Live calc preview, computed with the same money helpers as the
  // card: hidden until a price and a kurs beli are present.
  const calc = useMemo(() => {
    const priceNum = parseFloat(priceInput) || 0;
    const kbNum = parseFloat(kursBeli) || 0;
    if (!priceNum || !kbNum) return null;
    const qtyNum = Math.max(1, parseInt(qty, 10) || 1);
    const hbRaw = parseFloat(hargaBeliInput) || 0;
    const hbRp = hbRaw > 0 ? (hargaBeliCurrency === "jpy" ? Math.round(hbRaw * kbNum) : hbRaw) : 0;
    const disc = Math.min(100, Math.max(0, parseFloat(diskonModal) || 0));
    const extraNum = parseFloat(extraFeeInput) || 0;
    const draft: Order = {
      id: 0,
      code,
      name: "",
      buyerId,
      buyerName,
      buyerCity,
      reseller: reseller || "",
      productId,
      qty: qtyNum,
      jpy: priceCurrency === "jpy" ? priceNum : 0,
      idr: priceCurrency === "idr" ? priceNum : 0,
      currency: priceCurrency,
      kursJualCustom: parseFloat(kursJualCustom) || 0,
      kursBeli: kbNum,
      hargaBeli: hbRp,
      diskonModal: disc,
      extraFeeJpy: extraFeeCurrency === "jpy" ? extraNum : 0,
      extraFeeIdr: extraFeeCurrency === "idr" ? extraNum : 0,
      extraFeeCurrency,
      weight: parseFloat(weight) || 0,
      status,
      date,
      note: "",
      invNo: null,
      batch: null,
      payments: [],
      statusLog: [],
      img: "",
    };
    const sell = itemSell(draft, settings.kursJual || 130);
    const modal = itemModal(draft, kbNum);
    const baseModal = itemModal({ ...draft, diskonModal: 0 }, kbNum);
    return {
      sell: sell.sell,
      extra: sell.extra,
      modal,
      discAmount: baseModal - modal,
      disc,
      profit: sell.sell + sell.extra - modal,
      qty: qtyNum,
    };
  }, [
    priceInput,
    kursBeli,
    qty,
    hargaBeliInput,
    hargaBeliCurrency,
    diskonModal,
    extraFeeInput,
    extraFeeCurrency,
    code,
    buyerId,
    buyerName,
    buyerCity,
    reseller,
    productId,
    priceCurrency,
    kursJualCustom,
    weight,
    status,
    date,
    settings.kursJual,
  ]);

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const dateInput = formRef.current?.querySelector(
      'input[name="order-date"]',
    ) as HTMLInputElement | null;
    const dateValue = dateInput?.value || date || todayLocal();
    const input: SaveOrderInput = {
      editId: form?.mode === "edit" ? form.order.id : null,
      buyerId,
      buyerPickerValue,
      buyerName,
      buyerCity,
      code,
      priceCurrency,
      priceInput: parseFloat(priceInput) || 0,
      qty: Math.max(1, parseInt(qty, 10) || 1),
      kursJualCustom: parseFloat(kursJualCustom) || 0,
      kursBeli: parseFloat(kursBeli) || 0,
      hargaBeliInput: parseFloat(hargaBeliInput) || 0,
      hargaBeliCurrency,
      diskonModal: Math.min(100, Math.max(0, parseFloat(diskonModal) || 0)),
      extraFeeCurrency,
      extraFeeInput: parseFloat(extraFeeInput) || 0,
      weight: parseFloat(weight) || 0,
      reseller: showReseller ? reseller : "",
      status,
      date: dateValue,
      invNo: invNo.trim() ? parseInt(invNo, 10) : null,
      note,
      img,
      photoDeleted,
      dibayar: parseFloat(dibayar) || 0,
      prevPaid,
      productId,
    };
    setSaving(true);
    try {
      const { warnings } = await store.saveOrder(input);
      toast("Pesanan disimpan!");
      warnings.forEach((w) => toast(w));
      onClose();
      await onSaved();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Gagal menyimpan pesanan");
    } finally {
      setSaving(false);
    }
  }

  const title =
    form?.mode === "edit"
      ? "Edit Pesanan"
      : form?.mode === "reorder"
        ? `↻ Pesan Ulang: ${form.product.name || form.product.code || "Produk"}`
        : "Tambah Pesanan";
  const allOpen = Object.values(sections).every(Boolean);
  const sortedBuyers = [...buyers].sort((a, b) => (a.name || "").localeCompare(b.name || "", "id"));

  return (
    <Modal open={form !== null} onClose={onClose} title={title}>
      <form ref={formRef} onSubmit={(event) => void handleSave(event)} className="space-y-3">
        <button
          type="button"
          onClick={() =>
            setSections((current) => {
              const next = !Object.values(current).every(Boolean);
              return { customer: next, harga: next, modal: next, bayar: next, lain: next };
            })
          }
          className="text-xs font-bold text-maroon motion-safe:transition-colors motion-safe:duration-150 hover:text-maroon-deep"
        >
          {allOpen ? "Tutup semua" : "Buka semua"}
        </button>

        <Section
          title="Customer"
          sub="Pilih customer & kota pengiriman"
          open={sections.customer}
          onToggle={() => setSections((s) => ({ ...s, customer: !s.customer }))}
        >
          <div className="sm:col-span-2">
            <label className={labelCls} htmlFor="o-buyer">Pilih Customer</label>
            <SearchableSelect
              id="o-buyer"
              value={buyerPickerValue}
              onChange={onBuyerPick}
              placeholder="— Pilih atau isi manual —"
              searchPlaceholder="Ketik untuk cari customer..."
              options={[
                { value: "", label: "— Pilih atau isi manual —" },
                ...sortedBuyers.map((b) => ({
                  value: String(b.id),
                  label: `${b.name}${b.city ? ` (${b.city})` : ""}`,
                })),
              ]}
            />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls} htmlFor="o-buyer-manual">Nama Customer (manual)</label>
            <input
              id="o-buyer-manual"
              className={inputCls}
              value={buyerName}
              onChange={(e) => setBuyerName(e.target.value)}
              placeholder="Ketik nama jika tidak ada di list"
              autoComplete="off"
            />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls} htmlFor="o-city">Kota Customer</label>
            <input
              id="o-city"
              className={inputCls}
              value={buyerCity}
              onChange={(e) => setBuyerCity(e.target.value)}
              placeholder="Kota pengiriman"
              autoComplete="off"
            />
          </div>
        </Section>

        <Section
          title="Produk & Harga Jual"
          sub="Kode produk, harga jual, qty, kurs jual"
          open={sections.harga}
          onToggle={() => setSections((s) => ({ ...s, harga: !s.harga }))}
        >
          <div className="relative suggest-anchor">
            <label className={labelCls} htmlFor="o-code">Kode Produk</label>
            <input
              id="o-code"
              className={inputCls}
              value={code}
              onChange={(e) => onCodeChange(e.target.value)}
              placeholder="B-121"
              autoComplete="off"
            />
            <div
              ref={suggestRef}
              popover="auto"
              className="csel-popover suggest-panel divide-y divide-line"
            >
              {suggestions.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => pickProduct(p)}
                  className="block w-full px-3 py-2.5 text-left hover:bg-paper motion-safe:transition-colors"
                >
                  <span className="block text-sm font-bold text-maroon-deep">{p.code}</span>
                  <span className="block text-xs text-muted">{p.name}</span>
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className={labelCls} htmlFor="o-jpy">
              <span className="flex items-center justify-between gap-2">
                <span>Harga Jual ({priceCurrency === "idr" ? "Rp" : "¥"})</span>
                <CurrencySwitch value={priceCurrency} onChange={changePriceCurrency} labels={["¥", "Rp"]} />
              </span>
            </label>
            <input
              id="o-jpy"
              className={inputCls}
              value={priceInput}
              onChange={(e) => setPriceInput(e.target.value)}
              placeholder="0"
              inputMode="decimal"
              autoComplete="off"
            />
          </div>
          <div>
            <label className={labelCls} htmlFor="o-qty">Qty</label>
            <input
              id="o-qty"
              className={inputCls}
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              placeholder="1"
              inputMode="numeric"
            />
          </div>
          <div>
            <label className={labelCls} htmlFor="o-kurs-jual-custom">Kurs Jual Custom (Rp/¥)</label>
            <input
              id="o-kurs-jual-custom"
              className={inputCls}
              value={kursJualCustom}
              onChange={(e) => setKursJualCustom(e.target.value)}
              placeholder="kosong = pakai kurs otomatis"
              inputMode="decimal"
              autoComplete="off"
            />
          </div>
        </Section>

        <Section
          title="Modal Beli"
          sub="Kurs beli, harga beli, diskon modal"
          open={sections.modal}
          onToggle={() => setSections((s) => ({ ...s, modal: !s.modal }))}
        >
          <div>
            <label className={labelCls} htmlFor="o-kurs-beli">Kurs Beli Asli (Rp/¥)</label>
            <input
              id="o-kurs-beli"
              className={inputCls}
              value={kursBeli}
              onChange={(e) => setKursBeli(e.target.value)}
              placeholder="125"
              inputMode="decimal"
              autoComplete="off"
            />
          </div>
          <div>
            <label className={labelCls} htmlFor="o-harga-beli">
              <span className="flex items-center justify-between gap-2">
                <span>Harga Beli ({hargaBeliCurrency === "idr" ? "Rp" : "¥"})</span>
                <CurrencySwitch value={hargaBeliCurrency} onChange={changeBeliCurrency} labels={["¥", "Rp"]} />
              </span>
            </label>
            <input
              id="o-harga-beli"
              className={inputCls}
              value={hargaBeliInput}
              onChange={(e) => setHargaBeliInput(e.target.value)}
              placeholder="kosong = pakai kurs otomatis"
              inputMode="decimal"
              autoComplete="off"
            />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls} htmlFor="o-diskon-modal">Diskon Modal</label>
            <span className="flex items-center gap-2">
              <input
                id="o-diskon-modal"
                className={`${inputCls} flex-1`}
                value={diskonModal}
                onChange={(e) => setDiskonModal(e.target.value)}
                placeholder="0"
                inputMode="decimal"
              />
              <span className="font-bold text-ink2">%</span>
            </span>
          </div>
        </Section>

        <Section
          title="Pembayaran & Biaya"
          sub="Dibayar & Shipping JP-ID"
          open={sections.bayar}
          onToggle={() => setSections((s) => ({ ...s, bayar: !s.bayar }))}
        >
          <div>
            <label className={labelCls} htmlFor="o-dibayar">Dibayar (Rp)</label>
            <input
              id="o-dibayar"
              className={inputCls}
              value={dibayar}
              onChange={(e) => setDibayar(e.target.value)}
              placeholder={prevPaid > 0 ? `Sudah dibayar: ${rp(prevPaid)} — isi lebih untuk tambah bayar` : "0 = belum ada pembayaran"}
              inputMode="decimal"
              autoComplete="off"
            />
          </div>
          <div>
            <label className={labelCls} htmlFor="o-extrafee">
              <span className="flex items-center justify-between gap-2">
                <span>Shipping JP-ID ({extraFeeCurrency === "idr" ? "Rp" : "¥"})</span>
                <CurrencySwitch value={extraFeeCurrency} onChange={changeExtraFeeCurrency} labels={["¥", "Rp"]} />
              </span>
            </label>
            <input
              id="o-extrafee"
              className={inputCls}
              value={extraFeeInput}
              onChange={(e) => setExtraFeeInput(e.target.value)}
              placeholder="0 = tidak ada shipping"
              inputMode="decimal"
              autoComplete="off"
            />
          </div>
        </Section>

        <Section
          title="Pengiriman & Lainnya"
          sub="Berat, status, tanggal, invoice, catatan, reseller"
          open={sections.lain}
          onToggle={() => setSections((s) => ({ ...s, lain: !s.lain }))}
        >
          <div className="sm:col-span-2">
            <label className={labelCls} htmlFor="o-weight">Berat (gram)</label>
            <input
              id="o-weight"
              className={inputCls}
              value={weight}
              onChange={(e) => setWeight(e.target.value)}
              placeholder="0"
              inputMode="numeric"
              autoComplete="off"
            />
          </div>
          <div>
            <label className={labelCls} htmlFor="o-status">Status</label>
            <Select id="o-status" value={status} onChange={(e) => setStatus(e.target.value as OrderStatus)}>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className={labelCls} htmlFor="o-date">Tanggal Order</label>
            <DatePicker name="order-date" id="o-date" defaultValue={date} today={todayLocal()} />
          </div>
          <div>
            <label className={labelCls} htmlFor="o-inv-no">No. Invoice (opsional)</label>
            <input
              id="o-inv-no"
              className={inputCls}
              value={invNo}
              onChange={(e) => setInvNo(e.target.value)}
              placeholder=""
              inputMode="numeric"
              autoComplete="off"
            />
          </div>
          <div>
            <label className={labelCls} htmlFor="o-note">Catatan</label>
            <input
              id="o-note"
              className={inputCls}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder=""
              autoComplete="off"
            />
          </div>
          <div className="sm:col-span-2">
            {showReseller ? (
              <div>
                <label className={labelCls} htmlFor="o-reseller">Reseller</label>
                <input
                  id="o-reseller"
                  className={inputCls}
                  value={reseller}
                  onChange={(e) => setReseller(e.target.value)}
                  placeholder="Nama reseller"
                  autoComplete="off"
                />
                <button
                  type="button"
                  onClick={() => {
                    setShowReseller(false);
                    setReseller("");
                  }}
                  className="mt-1 text-xs font-bold text-muted motion-safe:transition-colors hover:text-maroon"
                >
                  Hapus Reseller
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowReseller(true)}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-dashed border-line bg-cream px-3 py-1.5 text-xs font-semibold text-muted motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] hover:text-maroon"
              >
                Tambah Reseller
              </button>
            )}
          </div>
        </Section>

        {calc ? (
          <div className="rounded-xl border border-line bg-paper px-3 py-2.5 text-sm">
            <div className="flex justify-between gap-2 py-0.5">
              <span className="text-muted">Harga ke Customer</span>
              <strong>
                {rp(calc.sell)}
                {calc.qty > 1 ? ` (Qty ${calc.qty})` : ""}
              </strong>
            </div>
            {calc.extra > 0 ? (
              <div className="flex justify-between gap-2 py-0.5">
                <span className="text-muted">Shipping JP-ID</span>
                <strong>+{rp(calc.extra)}</strong>
              </div>
            ) : null}
            <div className="flex justify-between gap-2 py-0.5">
              <span className="text-muted">Modal Beli</span>
              <strong>
                {rp(calc.modal)}
                {calc.qty > 1 ? ` (Qty ${calc.qty})` : ""}
              </strong>
            </div>
            {calc.disc > 0 ? (
              <div className="flex justify-between gap-2 py-0.5">
                <span className="text-muted">Diskon Modal</span>
                <strong>
                  −{rp(calc.discAmount)} ({calc.disc}%)
                </strong>
              </div>
            ) : null}
            <div className="flex justify-between gap-2 border-t border-line pt-1.5">
              <span className="text-muted">Profit Kurs Item Ini</span>
              <strong className={calc.profit >= 0 ? "text-teal-brand" : "text-red-600"}>
                {calc.profit >= 0 ? "+" : ""}
                {rp(calc.profit)}
              </strong>
            </div>
          </div>
        ) : null}

        <div>
          <span className={labelCls}>Foto Pesanan (opsional)</span>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => void onPhotoFile(e.target.files?.[0])}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex h-24 w-full items-center justify-center overflow-hidden rounded-xl border border-dashed border-line bg-paper text-sm text-muted motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.99] hover:border-maroon"
          >
            {photoPreview ? (
              <img src={photoPreview} alt="Foto pesanan" className="h-full w-full object-cover" />
            ) : (
              "Klik untuk upload foto pesanan"
            )}
          </button>
          {photoPreview ? (
            <button
              type="button"
              onClick={() => {
                setPhotoPreview("");
                setImg("");
                setPhotoDeleted(true);
                if (fileRef.current) fileRef.current.value = "";
              }}
              className="mt-2 min-h-9 rounded-lg bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-600 motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
            >
              Hapus Foto
            </button>
          ) : null}
        </div>

        <button type="submit" disabled={saving} className={primaryBtn}>
          {saving ? "Menyimpan..." : "Simpan Pesanan"}
        </button>
      </form>
    </Modal>
  );
}
