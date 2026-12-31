"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import Modal from "@/components/Modal";
import CurrencySwitch from "@/components/CurrencySwitch";
import SearchableSelect from "@/components/SearchableSelect";
import ModalPicker from "@/components/ModalPicker";
import DatePicker from "@/components/DatePicker";
import { AppIcon } from "@/components/icons";
import { toast } from "@/lib/toast";
import { compressImage, ORDER_PHOTO_MAX_BYTES } from "@/lib/orders/images";
import { itemModal, itemSell, rp, todayLocal } from "@/lib/orders/money";
import type { OrdersData, OrdersStore, SaveOrderInput } from "@/lib/orders/store";
import {
  STATUSES,
  type Buyer,
  type Order,
  type OrderStatus,
  type Product,
} from "@/lib/orders/types";
import { orderToSaveInput } from "./saveInput";
import {
  DEFAULT_SHIPPING_RATE_PER_GRAM,
  formatRate,
  rateFromShipping,
  shippingFromRate,
} from "@/lib/orders/shipping";
import { useReadOnly } from "@/lib/sync/useReadOnly";

export type OrderFormState =
  | { mode: "add"; buyerId?: number }
  | { mode: "edit"; order: Order }
  | { mode: "reorder"; product: Product };

const inputCls =
  "min-h-11 w-full rounded-lg border border-line bg-cream px-3 py-2 text-sm text-ink outline-none motion-safe:transition-all motion-safe:duration-150 focus:border-maroon focus:shadow-[0_0_0_3px_rgba(124,45,18,0.15)]";
const labelCls = "mb-1 block text-xs font-semibold text-ink2";

type SectionKey = "customer" | "harga" | "modal" | "bayar" | "lain";

const SECTIONS: { key: SectionKey; title: string; sub: string }[] = [
  { key: "customer", title: "Customer", sub: "Pilih customer & kota pengiriman" },
  { key: "harga", title: "Produk & Harga Jual", sub: "Kode produk, harga jual, qty, kurs jual" },
  { key: "modal", title: "Modal Beli", sub: "Kurs beli, harga beli, diskon modal" },
  { key: "bayar", title: "Pembayaran & Biaya", sub: "Dibayar, berat & Shipping JP-ID" },
  { key: "lain", title: "Pengiriman & Lainnya", sub: "Status, tanggal, invoice, catatan, reseller" },
];

function Section({
  id,
  title,
  sub,
  open,
  onToggle,
  children,
}: {
  id?: string;
  title: string;
  sub: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div id={id} data-order-section={id} className="scroll-mt-24 rounded-xl border border-line bg-paper">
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
          {open ? (
            <div className="grid grid-cols-1 gap-3 px-3 pb-3 sm:grid-cols-2">{children}</div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

type FormInit = {
  buyerPickerValue: string;
  buyerId: number | null;
  buyerName: string;
  buyerCity: string;
  code: string;
  priceCurrency: "jpy" | "idr";
  priceInput: string;
  qty: string;
  kursJualCustom: string;
  kursBeli: string;
  hargaBeliInput: string;
  hargaBeliCurrency: "jpy" | "idr";
  diskonModal: string;
  dibayar: string;
  prevPaid: number;
  extraFeeCurrency: "jpy" | "idr";
  extraFeeInput: string;
  weight: string;
  shippingRateInput: string;
  shippingRateCurrency: "jpy" | "idr";
  status: OrderStatus;
  date: string;
  invNo: string;
  note: string;
  reseller: string;
  showReseller: boolean;
  productId: number | null;
};

export function initFormState(
  form: OrderFormState,
  buyers: Buyer[],
  settings: { kursBeli?: number },
): FormInit {
  const empty: FormInit = {
    buyerPickerValue: "",
    buyerId: null,
    buyerName: "",
    buyerCity: "",
    code: "",
    priceCurrency: "jpy",
    priceInput: "",
    qty: "1",
    kursJualCustom: "",
    kursBeli: String(settings.kursBeli || 125),
    hargaBeliInput: "",
    hargaBeliCurrency: "jpy",
    diskonModal: "",
    dibayar: "",
    prevPaid: 0,
    extraFeeCurrency: "idr",
    extraFeeInput: "",
    weight: "",
    shippingRateInput: String(DEFAULT_SHIPPING_RATE_PER_GRAM),
    shippingRateCurrency: "idr",
    status: "ORDERED",
    date: todayLocal(),
    invNo: "",
    note: "",
    reseller: "",
    showReseller: false,
    productId: null,
  };
  if (form.mode === "edit") {
    const o = form.order;
    const paid = (o.payments ?? []).reduce((a, p) => a + p.amount, 0);
    return {
      ...empty,
      buyerPickerValue: o.buyerId != null ? String(o.buyerId) : "",
      buyerId: o.buyerId,
      buyerName: o.buyerName,
      buyerCity: o.buyerCity || "",
      code: o.code || "",
      priceCurrency: o.currency || "jpy",
      priceInput: String(o.currency === "idr" ? o.idr || 0 : o.jpy || 0),
      qty: String(o.qty > 1 ? o.qty : 1),
      kursJualCustom: o.kursJualCustom ? String(o.kursJualCustom) : "",
      kursBeli: String(o.kursBeli || settings.kursBeli || 125),
      // Harga beli is stored in Rp, so the edit form shows it in Rp mode.
      hargaBeliInput: o.hargaBeli ? String(o.hargaBeli) : "",
      hargaBeliCurrency: "idr",
      diskonModal: o.diskonModal && Number(o.diskonModal) > 0 ? String(o.diskonModal) : "",
      dibayar: paid > 0 ? String(paid) : "",
      prevPaid: paid,
      extraFeeCurrency: o.extraFeeCurrency || "jpy",
      extraFeeInput: String(
        o.extraFeeCurrency === "idr" ? o.extraFeeIdr || "" : o.extraFeeJpy || "",
      ),
      weight: o.weight ? String(o.weight) : "",
      shippingRateInput: formatRate(
        o.shippingRatePerGram && o.shippingRatePerGram > 0
          ? o.shippingRatePerGram
          : rateFromShipping(
              o.extraFeeCurrency === "idr" ? o.extraFeeIdr || 0 : o.extraFeeJpy || 0,
              o.weight || 0,
            ),
      ),
      shippingRateCurrency: o.shippingRateCurrency || o.extraFeeCurrency || "jpy",
      status: o.status || "ORDERED",
      date: o.date || todayLocal(),
      invNo: o.invNo != null ? String(o.invNo) : "",
      note: o.note || "",
      reseller: o.reseller || "",
      showReseller: Boolean(o.reseller),
      productId: o.productId,
    };
  }
  if (form.mode === "reorder") {
    const p = form.product;
    return {
      ...empty,
      code: p.code || "",
      priceCurrency: p.currency || "jpy",
      priceInput: String(p.currency === "idr" ? p.idr || 0 : p.jpy || 0),
      kursJualCustom: p.kursJual ? String(p.kursJual) : "",
      hargaBeliInput: p.hargaBeli > 0 ? String(p.hargaBeli) : "",
      hargaBeliCurrency: "idr",
      weight: p.weight ? String(p.weight) : "",
      extraFeeInput: p.weight
        ? String(shippingFromRate(p.weight, DEFAULT_SHIPPING_RATE_PER_GRAM))
        : "",
      productId: p.id,
    };
  }
  const prefilled =
    form.buyerId != null ? buyers.find((b) => b.id === form.buyerId) : undefined;
  return {
    ...empty,
    buyerPickerValue: prefilled ? String(prefilled.id) : "",
    buyerId: prefilled ? prefilled.id : null,
    buyerName: prefilled ? prefilled.name : "",
    buyerCity: prefilled ? prefilled.city || "" : "",
  };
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
  const [session, setSession] = useState<{ form: OrderFormState; nonce: number } | null>(null);
  if (form && (session === null || session.form !== form)) {
    setSession({ form, nonce: (session?.nonce ?? 0) + 1 });
  }
  const shownForm = form ?? session?.form ?? null;
  const readOnly = useReadOnly();
  const title =
    shownForm?.mode === "edit"
      ? readOnly
        ? "Detail Pesanan"
        : "Edit Pesanan"
      : shownForm?.mode === "reorder"
        ? `↻ Pesan Ulang: ${shownForm.product.name || shownForm.product.code || "Produk"}`
        : "Tambah Pesanan";
  return (
    <Modal open={form !== null} onClose={onClose} title={title} exitMs={140} bodyClassName="px-4">
      {session ? (
        <OrderFormInner
          key={session.nonce}
          form={session.form}
          data={data}
          store={store}
          onClose={onClose}
          onSaved={onSaved}
        />
      ) : null}
    </Modal>
  );
}

function OrderFormInner({
  form,
  data,
  store,
  onClose,
  onSaved,
}: {
  form: OrderFormState;
  data: OrdersData;
  store: OrdersStore;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { buyers, products, meta } = data;
  const settings = meta.settings;
  const formRef = useRef<HTMLFormElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const init = initFormState(form, buyers, settings);
  const [buyerPickerValue, setBuyerPickerValue] = useState(init.buyerPickerValue);
  const [buyerId, setBuyerId] = useState<number | null>(init.buyerId);
  const [buyerName, setBuyerName] = useState(init.buyerName);
  const [buyerCity, setBuyerCity] = useState(init.buyerCity);
  const [code, setCode] = useState(init.code);
  const [priceCurrency, setPriceCurrencyState] = useState<"jpy" | "idr">(init.priceCurrency);
  const [priceInput, setPriceInput] = useState(init.priceInput);
  const [qty, setQty] = useState(init.qty);
  const [kursJualCustom, setKursJualCustom] = useState(init.kursJualCustom);
  const [kursBeli, setKursBeli] = useState(init.kursBeli);
  const [hargaBeliInput, setHargaBeliInput] = useState(init.hargaBeliInput);
  const [hargaBeliCurrency, setHargaBeliCurrency] = useState<"jpy" | "idr">(init.hargaBeliCurrency);
  const [diskonModal, setDiskonModal] = useState(init.diskonModal);
  const [dibayar, setDibayar] = useState(init.dibayar);
  const [prevPaid, setPrevPaid] = useState(init.prevPaid);
  const [extraFeeCurrency, setExtraFeeCurrency] = useState<"jpy" | "idr">(init.extraFeeCurrency);
  const [extraFeeInput, setExtraFeeInput] = useState(init.extraFeeInput);
  const [weight, setWeight] = useState(init.weight);
  const [shippingRateInput, setShippingRateInput] = useState(init.shippingRateInput);
  const [shippingRateCurrency, setShippingRateCurrency] = useState<"jpy" | "idr">(init.shippingRateCurrency);
  const [status, setStatus] = useState<OrderStatus>(init.status);
  const [date, setDate] = useState(init.date);
  const [invNo, setInvNo] = useState(init.invNo);
  const [note, setNote] = useState(init.note);
  const [reseller, setReseller] = useState(init.reseller);
  const [showReseller, setShowReseller] = useState(init.showReseller);
  const [productId, setProductId] = useState<number | null>(init.productId);
  const [img, setImg] = useState("");
  const [photoPreview, setPhotoPreview] = useState("");
  const [photoDeleted, setPhotoDeleted] = useState(false);
  const [suggestions, setSuggestions] = useState<Product[]>([]);
  const suggestRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const panel = suggestRef.current;
    if (!panel) return;
    const isOpen = panel.matches(":popover-open");
    if (suggestions.length > 0 && !isOpen) {
      try {
        panel.showPopover();
      } catch {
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
  const [nameError, setNameError] = useState(false);
  const [activeSection, setActiveSection] = useState<string>("customer");

  useEffect(() => {
    if (form.mode !== "edit") return;
    let cancelled = false;
    void store.getOrderImage(form.order.id).then((b64) => {
      if (cancelled || !b64) return;
      setPhotoPreview(b64);
      setImg(b64);
    });
    return () => {
      cancelled = true;
    };
  }, [form, store]);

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

  function pickProduct(p: Product) {
    setCode(p.code || "");
    setProductId(p.id);
    const cur = p.currency || "jpy";
    setPriceCurrencyState(cur);
    setPriceInput(String(cur === "idr" ? p.idr || 0 : p.jpy || 0));
    setWeight(p.weight ? String(p.weight) : "");
    const pickedRate = parseFloat(shippingRateInput) || 0;
    if (pickedRate > 0 && p.weight) {
      setExtraFeeInput(String(shippingFromRate(p.weight, pickedRate)));
    }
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
    const rate = parseFloat(shippingRateInput) || 0;
    const kjCustom = parseFloat(kursJualCustom) || 0;
    const kj = kjCustom > 0 ? kjCustom : settings.kursJual || 130;
    if (raw > 0) {
      setExtraFeeInput(String(cur === "jpy" ? Math.round(raw / kj) : Math.round(raw * kj)));
    }
    if (rate > 0) {
      setShippingRateInput(formatRate(cur === "jpy" ? rate / kj : rate * kj));
    }
    setExtraFeeCurrency(cur);
    setShippingRateCurrency(cur);
  }

  function onWeightChange(value: string) {
    setWeight(value);
    const rate = parseFloat(shippingRateInput) || 0;
    const w = parseFloat(value) || 0;
    if (rate > 0) setExtraFeeInput(w > 0 ? String(shippingFromRate(w, rate)) : "");
  }

  function onShippingRateChange(value: string) {
    setShippingRateInput(value);
    const rate = parseFloat(value) || 0;
    const w = parseFloat(weight) || 0;
    if (w > 0) setExtraFeeInput(rate > 0 ? String(shippingFromRate(w, rate)) : "");
  }

  function onExtraFeeChange(value: string) {
    setExtraFeeInput(value);
    const w = parseFloat(weight) || 0;
    if (w > 0) {
      setShippingRateInput(formatRate(rateFromShipping(parseFloat(value) || 0, w)));
    }
  }

  async function onPhotoFile(file: File | undefined) {
    if (!file) return;
    if (file.size > ORDER_PHOTO_MAX_BYTES) {
      toast("Ukuran foto maks 25MB!");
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
    if (!buyerName.trim()) {
      setNameError(true);
      setSections((s) => ({ ...s, customer: true }));
      window.setTimeout(() => {
        const input = document.getElementById("o-buyer-manual");
        input?.scrollIntoView?.({ behavior: "smooth", block: "center" });
        input?.focus({ preventScroll: true });
      }, 60);
      return;
    }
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
      shippingRatePerGram: parseFloat(shippingRateInput) || 0,
      shippingRateCurrency,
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

  const filled: Record<string, boolean> = {
    customer: buyerName.trim().length > 0,
    harga: code.trim().length > 0 || (parseFloat(priceInput) || 0) > 0,
    modal: (parseFloat(hargaBeliInput) || 0) > 0 || (parseFloat(diskonModal) || 0) > 0,
    bayar:
      (parseFloat(dibayar) || 0) > 0 ||
      (parseFloat(weight) || 0) > 0 ||
      (parseFloat(extraFeeInput) || 0) > 0,
    lain:
      invNo.trim().length > 0 ||
      note.trim().length > 0 ||
      reseller.trim().length > 0 ||
      status !== "ORDERED" ||
      date !== todayLocal(),
    foto: photoPreview.length > 0,
  };
  const completeness = ["customer", "harga", "modal", "bayar", "lain"].filter(
    (k) => filled[k],
  ).length;
  const totalTagihan = calc ? calc.sell + calc.extra : 0;
  const sisaTagihan = totalTagihan - (parseFloat(dibayar) || 0);
  const chips: { key: string; label: string }[] = [
    { key: "customer", label: "Customer" },
    { key: "harga", label: "Produk" },
    { key: "modal", label: "Modal" },
    { key: "bayar", label: "Bayar" },
    { key: "lain", label: "Lainnya" },
    { key: "foto", label: "Foto" },
  ];
  function jumpTo(key: string) {
    if (key !== "foto") {
      setSections((s) => ({ ...s, [key]: true }));
    }
    setActiveSection(key);
    window.setTimeout(() => {
      document
        .getElementById(`order-section-${key}`)
        ?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    }, 60);
  }
  const sortedBuyers = [...buyers].sort((a, b) => (a.name || "").localeCompare(b.name || "", "id"));

  return (
  <form ref={formRef} onSubmit={(event) => void handleSave(event)} className="mutation-form space-y-3">
      <div className="sticky top-0 z-20 -mx-4 border-b border-line bg-cream px-4 pb-2 pt-3">
          <div className="flex gap-1.5 overflow-x-auto pb-1" role="navigation" aria-label="Bagian form pesanan">
            {chips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={() => jumpTo(chip.key)}
                aria-current={activeSection === chip.key ? "true" : undefined}
                className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.97] ${
                  activeSection === chip.key
                    ? "bg-maroon text-white"
                    : "bg-paper text-ink2 ring-1 ring-line"
                }`}
              >
                {filled[chip.key] ? (
                  <span aria-hidden="true" className="h-2 w-2 rounded-full bg-green-500" />
                ) : null}
                {chip.label}
                {filled[chip.key] ? <span className="sr-only">(terisi)</span> : null}
              </button>
            ))}
          </div>
          <div
            className="mt-1 h-1 overflow-hidden rounded-full bg-line"
            role="progressbar"
            aria-label="Kelengkapan isian form"
            aria-valuemin={0}
            aria-valuemax={5}
            aria-valuenow={completeness}
          >
            <div
              className="h-full rounded-full bg-teal-brand motion-safe:transition-all motion-safe:duration-300"
              style={{ width: `${(completeness / 5) * 100}%` }}
            />
          </div>
          <p className="mt-1 text-[11px] text-muted">
            Kelengkapan isian {completeness}/5 · hanya nama customer yang wajib
          </p>
        </div>
      <Section
        id="order-section-customer"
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
            onChange={(e) => {
              setBuyerName(e.target.value);
              if (e.target.value.trim()) setNameError(false);
            }}
            aria-invalid={nameError || undefined}
            aria-describedby={nameError ? "o-buyer-error" : undefined}
            placeholder="Ketik nama jika tidak ada di list"
            autoComplete="off"
          />
          {nameError ? (
            <p id="o-buyer-error" role="alert" className="mt-1 text-xs font-semibold text-red-600">
              Nama customer wajib diisi
            </p>
          ) : null}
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
        id="order-section-harga"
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
            placeholder="Kode produk"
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
        id="order-section-modal"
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
        id="order-section-bayar"
        title="Pembayaran & Biaya"
        sub="Dibayar, berat & Shipping JP-ID"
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
            placeholder={prevPaid > 0 ? `Sudah dibayar: ${rp(prevPaid)}. Isi lebih untuk tambah bayar` : "0 = belum ada pembayaran"}
            inputMode="decimal"
            autoComplete="off"
          />
        </div>
        <div className="sm:col-span-2">
          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className={`${labelCls} flex h-8 items-center`} htmlFor="o-weight">Berat (gram)</label>
              <input
                id="o-weight"
                className={inputCls}
                value={weight}
                onChange={(e) => onWeightChange(e.target.value)}
                placeholder="0"
                inputMode="numeric"
                autoComplete="off"
              />
            </div>
            <div className="min-w-0">
              <label className={`${labelCls} flex h-8 items-center justify-between gap-2`} htmlFor="o-shipping-rate">
                <span className="whitespace-nowrap">Harga per Gram</span>
                <CurrencySwitch value={shippingRateCurrency} onChange={changeExtraFeeCurrency} labels={["¥", "Rp"]} />
              </label>
              <input
                id="o-shipping-rate"
                className={inputCls}
                value={shippingRateInput}
                onChange={(e) => onShippingRateChange(e.target.value)}
                placeholder="0"
                inputMode="decimal"
                autoComplete="off"
              />
            </div>
          </div>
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
            onChange={(e) => onExtraFeeChange(e.target.value)}
            placeholder="0 = tidak ada shipping"
            inputMode="decimal"
            autoComplete="off"
          />
        </div>
      </Section>

      <Section
        id="order-section-lain"
        title="Pengiriman & Lainnya"
        sub="Status, tanggal, invoice, catatan, reseller"
        open={sections.lain}
        onToggle={() => setSections((s) => ({ ...s, lain: !s.lain }))}
      >
        <div>
          <label className={labelCls} htmlFor="o-status">Status</label>
          <ModalPicker
            id="o-status"
            label="Status"
            value={status}
            onChange={(v) => setStatus(v as OrderStatus)}
            options={STATUSES.map((s) => ({ value: s, label: s }))}
          />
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

      <div id="order-section-foto" data-order-section="order-section-foto" className="scroll-mt-24">
        <span className={labelCls}>
          Foto <span className="font-normal text-muted">· Opsional</span>
        </span>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => void onPhotoFile(e.target.files?.[0])}
        />
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            aria-label="Upload foto pesanan"
            onClick={() => fileRef.current?.click()}
            className="flex h-[54px] w-[54px] shrink-0 items-center justify-center overflow-hidden rounded-[9px] border-2 border-dashed border-amber-brand bg-amber-pale text-amber-brand motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] hover:border-maroon"
          >
            {photoPreview ? (
              <img src={photoPreview} alt="Foto pesanan" className="h-full w-full object-cover" />
            ) : (
              <AppIcon name="camera" size={18} />
            )}
          </button>
          <div>
            {photoPreview ? null : (
              <p data-mutation className="text-[11px] text-muted">
                Ketuk untuk menambahkan foto
              </p>
            )}
            {photoPreview ? (
              <button data-mutation
                type="button"
                onClick={() => fileRef.current?.click()}
                className="mr-1.5 inline-flex min-h-9 items-center gap-1 rounded-md bg-paper px-2.5 py-1 text-[11px] font-semibold text-maroon ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
              >
                Ganti Foto
              </button>
            ) : null}
            {photoPreview ? (
              <button data-mutation
                type="button"
                onClick={() => {
                  setPhotoPreview("");
                  setImg("");
                  setPhotoDeleted(true);
                  if (fileRef.current) fileRef.current.value = "";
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

      <div className="sticky bottom-0 z-20 -mx-4 flex items-center gap-3 border-t border-line bg-cream px-4 pb-[calc(env(safe-area-inset-bottom,0px)+10px)] pt-2.5">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Total Tagihan</p>
            <p className="truncate text-base font-bold leading-5 text-maroon-deep">{rp(totalTagihan)}</p>
            <p className={`text-xs font-semibold ${totalTagihan > 0 && sisaTagihan <= 0 ? "text-green-600" : "text-amber-brand"}`}>
              {totalTagihan > 0 && sisaTagihan <= 0 ? "Lunas" : `Sisa ${rp(Math.max(0, sisaTagihan))}`}
            </p>
          </div>
          <button
            data-mutation
            type="submit"
            disabled={saving}
            className="min-h-[52px] shrink-0 rounded-full bg-maroon px-6 py-3 text-sm font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] hover:bg-maroon-dark disabled:opacity-60"
          >
            {saving ? "Menyimpan..." : "Simpan"}
          </button>
      </div>
  </form>
  );
}
