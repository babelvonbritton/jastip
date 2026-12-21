"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Modal from "@/components/Modal";
import { toast } from "@/lib/toast";
import type { OrdersStore, SaveBuyerInput } from "@/lib/orders/store";
import type { Buyer } from "@/lib/orders/types";

export type BuyerFormState = { mode: "add" } | { mode: "edit"; buyer: Buyer };

const inputCls =
  "min-h-11 w-full rounded-lg border border-line bg-cream px-3 py-2 text-sm text-ink outline-none motion-safe:transition-all motion-safe:duration-150 focus:border-maroon focus:shadow-[0_0_0_3px_rgba(124,45,18,0.15)]";
const labelCls = "mb-1 block text-xs font-semibold text-ink2";
const primaryBtn =
  "min-h-11 w-full rounded-full bg-maroon px-4 py-2.5 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] hover:bg-maroon-dark";

// Add/edit buyer modal (old buyer modal, L2584): Nama Lengkap
// (required, live duplicate check), Kota, WhatsApp, Catatan.
export default function BuyerModal({
  form,
  buyers,
  store,
  onClose,
  onSaved,
}: {
  form: BuyerFormState | null;
  buyers: Buyer[];
  store: OrdersStore;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [wa, setWa] = useState("");
  const [note, setNote] = useState("");
  const [dupError, setDupError] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!form) return;
    if (form.mode === "edit") {
      setName(form.buyer.name);
      setCity(form.buyer.city || "");
      setWa(form.buyer.wa || "");
      setNote(form.buyer.note || "");
    } else {
      setName("");
      setCity("");
      setWa("");
      setNote("");
    }
    setDupError(false);
  }, [form]);

  // Live duplicate check (old checkDuplicateBuyer): case-insensitive
  // name match, excluding the edited buyer.
  function isDuplicate(value: string): boolean {
    const q = value.trim().toLowerCase();
    if (!q) return false;
    const editId = form?.mode === "edit" ? form.buyer.id : null;
    return buyers.some((b) => b.name && b.name.toLowerCase() === q && b.id !== editId);
  }

  function handleNameChange(value: string) {
    setName(value);
    setDupError(isDuplicate(value));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      toast("Nama wajib diisi!");
      nameRef.current?.focus();
      return;
    }
    if (isDuplicate(trimmed)) {
      setDupError(true);
      toast("Nama customer sudah ada!");
      nameRef.current?.focus();
      return;
    }
    setSaving(true);
    const input: SaveBuyerInput = {
      editId: form?.mode === "edit" ? form.buyer.id : null,
      name: trimmed,
      city: city.trim(),
      wa: wa.trim(),
      note: note.trim(),
    };
    try {
      const res = await store.saveBuyer(input);
      if (!res.ok) {
        if (res.reason === "duplicate") {
          setDupError(true);
          toast("Nama customer sudah ada!");
          nameRef.current?.focus();
        } else {
          toast("Nama wajib diisi!");
          nameRef.current?.focus();
        }
        return;
      }
      toast(`${res.buyer.name} disimpan!`);
      await onSaved();
      onClose();
    } catch {
      toast("Gagal menyimpan pembeli");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={form != null} onClose={onClose} title={form?.mode === "edit" ? "Edit Pembeli" : "Tambah Pembeli"}>
      <form onSubmit={(e) => void handleSubmit(e)} className="mutation-form space-y-3">
        <div>
          <label className={labelCls} htmlFor="b-name">
            Nama Lengkap
          </label>
          <input
            id="b-name"
            ref={nameRef}
            type="text"
            className={inputCls}
            value={name}
            onChange={(e) => handleNameChange(e.target.value)}
            placeholder="Nama customer"
            autoComplete="off"
            style={dupError ? { borderColor: "#7c2d12" } : undefined}
          />
          {dupError ? (
            <p id="b-name-err" className="mt-1 text-xs font-semibold text-maroon">
              Nama customer ini sudah ada!
            </p>
          ) : null}
        </div>
        <div>
          <label className={labelCls} htmlFor="b-city">
            Kota
          </label>
          <input
            id="b-city"
            type="text"
            className={inputCls}
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="Kota pembeli"
            autoComplete="off"
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="b-wa">
            WhatsApp
          </label>
          <input
            id="b-wa"
            type="tel"
            className={inputCls}
            value={wa}
            onChange={(e) => setWa(e.target.value)}
            placeholder="+62..."
            autoComplete="off"
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="b-note">
            Catatan
          </label>
          <input
            id="b-note"
            type="text"
            className={inputCls}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Catatan tentang customer"
            autoComplete="off"
          />
        </div>
        <button data-mutation type="submit" disabled={saving} className={primaryBtn}>
          Simpan Pembeli
        </button>
      </form>
    </Modal>
  );
}
