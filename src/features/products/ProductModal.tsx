"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Modal from "@/components/Modal";
import CurrencySwitch from "@/components/CurrencySwitch";
import { AppIcon } from "@/components/icons";
import { toast } from "@/lib/toast";
import { compressImage, ORDER_PHOTO_MAX_BYTES } from "@/lib/orders/images";
import type { OrdersStore, SaveProductInput } from "@/lib/orders/store";
import type { Product } from "@/lib/orders/types";
import { splitProductPrice } from "./products";
import { useReadOnly } from "@/lib/sync/useReadOnly";

export type ProductFormState = { mode: "add" } | { mode: "edit"; product: Product };

const inputCls =
  "min-h-11 w-full rounded-lg border border-line bg-cream px-3 py-2 text-sm text-ink outline-none motion-safe:transition-all motion-safe:duration-150 focus:border-maroon focus:shadow-[0_0_0_3px_rgba(124,45,18,0.15)]";
const labelCls = "mb-1 block text-xs font-semibold text-ink2";
const primaryBtn =
  "min-h-11 w-full rounded-full bg-maroon px-4 py-2.5 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] hover:bg-maroon-dark";

// Add/edit product modal (old product modal, L2540): Kode Produk
// (required), Harga Jual with a ¥/Rp switch, Harga Beli, Berat,
// Kurs Jual, Catatan, Foto Produk. There is no name field — the old
// saveProduct sets name = code, so the form has none either.
export default function ProductModal({
  form,
  store,
  kursJual,
  onClose,
  onSaved,
}: {
  form: ProductFormState | null;
  store: OrdersStore;
  kursJual: number;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const readOnly = useReadOnly();
  const codeRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");
  const [currency, setCurrency] = useState<"jpy" | "idr">("jpy");
  const [priceInput, setPriceInput] = useState("");
  const [hargaBeli, setHargaBeli] = useState("");
  const [weight, setWeight] = useState("");
  const [kursJualInput, setKursJualInput] = useState("");
  const [note, setNote] = useState("");
  const [photoPreview, setPhotoPreview] = useState("");
  const [photoDeleted, setPhotoDeleted] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!form) return;
    let cancelled = false;
    // Clear the file input so picking the same file again still
    // fires onChange (v0.4.4 lesson from the order form).
    if (fileRef.current) fileRef.current.value = "";
    setPhotoDeleted(false);
    if (form.mode === "edit") {
      const p = form.product;
      setCode(p.code || "");
      const cur = p.currency || "jpy";
      setCurrency(cur);
      setPriceInput(String(cur === "idr" ? p.idr || 0 : p.jpy || 0));
      setHargaBeli(p.hargaBeli ? String(p.hargaBeli) : "");
      setWeight(p.weight ? String(p.weight) : "");
      setKursJualInput(p.kursJual ? String(p.kursJual) : "");
      setNote(p.note || "");
      setPhotoPreview("");
      void store.getProductImage(p.id).then((b64) => {
        if (cancelled || !b64) return;
        setPhotoPreview(b64);
      });
    } else {
      setCode("");
      setCurrency("jpy");
      setPriceInput("");
      setHargaBeli("");
      setWeight("");
      setKursJualInput("");
      setNote("");
      setPhotoPreview("");
    }
    return () => {
      cancelled = true;
    };
  }, [form, store]);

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
    setPhotoDeleted(false);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = code.trim();
    if (!trimmed) {
      toast("Isi kode produk!");
      codeRef.current?.focus();
      return;
    }
    setSaving(true);
    const { jpy, idr } = splitProductPrice(currency, parseFloat(priceInput) || 0, kursJual);
    const input: SaveProductInput = {
      editId: form?.mode === "edit" ? form.product.id : null,
      code: trimmed,
      currency,
      jpy,
      idr,
      hargaBeli: parseFloat(hargaBeli) || 0,
      weight: parseFloat(weight) || 0,
      kursJual: parseFloat(kursJualInput) || 0,
      note: note.trim(),
      imgB64: photoPreview || undefined,
      imgDeleted: photoDeleted,
    };
    try {
      const res = await store.saveProduct(input);
      if (!res.ok) {
        toast("Isi kode produk!");
        codeRef.current?.focus();
        return;
      }
      toast("Produk disimpan!");
      await onSaved();
      onClose();
    } catch {
      toast("Gagal menyimpan produk");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={form != null} onClose={onClose} title={form?.mode === "edit" ? (readOnly ? "Detail Produk" : "Edit Produk") : "Produk Baru"}>
      <form onSubmit={(e) => void handleSubmit(e)} className="mutation-form space-y-3">
        <div>
          <label className={labelCls} htmlFor="p-code">
            Kode Produk
          </label>
          <input
            id="p-code"
            ref={codeRef}
            type="text"
            className={inputCls}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Kode produk"
            autoComplete="off"
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="p-jpy">
            <span className="flex items-center justify-between gap-2">
              <span id="p-price-label">Harga Jual ({currency === "idr" ? "Rp" : "¥"})</span>
              <CurrencySwitch value={currency} onChange={setCurrency} labels={["¥", "Rp"]} />
            </span>
          </label>
          <input
            id="p-jpy"
            type="number"
            className={inputCls}
            value={priceInput}
            onChange={(e) => setPriceInput(e.target.value)}
            placeholder={currency === "jpy" ? "0 (Yen)" : "0 (Rupiah)"}
            inputMode="decimal"
            autoComplete="off"
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="p-harga-beli">
            Harga Beli (Rp/unit)
          </label>
          <input
            id="p-harga-beli"
            type="number"
            min="0"
            step="1"
            className={inputCls}
            value={hargaBeli}
            onChange={(e) => setHargaBeli(e.target.value)}
            placeholder="kosong = ikut kurs beli pesanan"
            inputMode="decimal"
            autoComplete="off"
          />
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Opsional. Modal beli per unit. Otomatis diisikan saat produk ini dipilih untuk pesanan baru.
          </p>
        </div>
        <div>
          <label className={labelCls} htmlFor="p-weight">
            Berat (gram)
          </label>
          <input
            id="p-weight"
            type="number"
            className={inputCls}
            value={weight}
            onChange={(e) => setWeight(e.target.value)}
            placeholder="0"
            inputMode="decimal"
            autoComplete="off"
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="p-kurs-jual">
            Kurs Jual (Rp/¥)
          </label>
          <input
            id="p-kurs-jual"
            type="number"
            className={inputCls}
            value={kursJualInput}
            onChange={(e) => setKursJualInput(e.target.value)}
            placeholder="130"
            inputMode="decimal"
            autoComplete="off"
          />
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Opsional. Kurs jual acuan produk ini. Kosongkan untuk selalu ikut kurs jual umum/terbaru di form pesanan.
          </p>
        </div>
        <div>
          <label className={labelCls} htmlFor="p-note">
            Catatan Produk
          </label>
          <input
            id="p-note"
            type="text"
            className={inputCls}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Catatan..."
            autoComplete="off"
          />
        </div>
        <div>
          <span className={labelCls}>Foto Produk (opsional)</span>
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
              onClick={() => fileRef.current?.click()}
              className="flex h-[54px] w-[54px] shrink-0 items-center justify-center overflow-hidden rounded-[9px] border-2 border-dashed border-amber-brand bg-amber-pale text-amber-brand motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] hover:border-maroon"
              aria-label="Upload foto produk"
            >
              {photoPreview ? (
                <img src={photoPreview} alt="Foto produk" className="h-full w-full object-cover" />
              ) : (
                <AppIcon name="camera" size={18} />
              )}
            </button>
            <div>
              <p data-mutation className="text-[11px] text-muted">Klik untuk upload foto produk</p>
              {photoPreview ? (
                <button data-mutation
                  type="button"
                  onClick={() => {
                    setPhotoPreview("");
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
        <button data-mutation type="submit" disabled={saving} className={primaryBtn}>
          Simpan Produk
        </button>
      </form>
    </Modal>
  );
}
