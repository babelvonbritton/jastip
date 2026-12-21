// Merge planning for Customer/Produk import (v1.6.0): identity is the
// customer ID (falling back to the WhatsApp number) for customer and
// the code for produk. Planning is pure and changes nothing; the
// store applies the user's per-conflict choices afterwards.

import type { Buyer, Product } from "../orders/types";
import { rp, yen } from "../orders/money";
import {
  TransferError,
  type CustomerRecord,
  type ProductRecord,
  type TransferKind,
} from "./format";

export type ImportChoice = "mine" | "file" | "skip";

// One differing field between the local record and the file record,
// with both values preformatted for the conflict card.
export interface FieldDiff {
  field: string;
  label: string;
  mine: string;
  file: string;
}

export interface ImportConflict<TExisting, TIncoming> {
  key: string;
  title: string;
  existing: TExisting;
  incoming: TIncoming;
  diffs: FieldDiff[];
}

export interface ImportPlan<TExisting, TIncoming> {
  news: TIncoming[];
  conflicts: ImportConflict<TExisting, TIncoming>[];
  identical: number;
}

// WhatsApp identity fallback: digits only, Indonesian numbers folded
// to the 62 country form so 08xx and +62 8xx match.
export function normalizeWa(wa: string): string {
  const digits = wa.replace(/\D/g, "");
  if (digits.startsWith("0")) return `62${digits.slice(1)}`;
  return digits;
}

// Merge identity of a customer: custId first, WhatsApp second, none
// when both are empty (such a record can only ever be new).
export function customerKey(record: { custId: string; wa: string }): string | null {
  const custId = record.custId.trim().toLowerCase();
  if (custId) return `cust:${custId}`;
  const wa = normalizeWa(record.wa);
  return wa ? `wa:${wa}` : null;
}

// Merge identity of a produk: its code, case-insensitive.
export function productKey(record: { code: string }): string {
  return `code:${record.code.trim().toLowerCase()}`;
}

function show(value: string): string {
  return value.trim() ? value : "(kosong)";
}

function diff(
  diffs: FieldDiff[],
  field: string,
  label: string,
  mine: string,
  file: string,
  equal: boolean,
): void {
  if (!equal) diffs.push({ field, label, mine, file });
}

// Field-by-field differences between a local customer and the file's.
export function customerDiffs(mine: Buyer, file: CustomerRecord): FieldDiff[] {
  const diffs: FieldDiff[] = [];
  diff(diffs, "name", "Nama", show(mine.name), show(file.name), mine.name === file.name);
  diff(diffs, "city", "Kota", show(mine.city), show(file.city), mine.city === file.city);
  diff(diffs, "wa", "WhatsApp", show(mine.wa), show(file.wa), mine.wa === file.wa);
  diff(diffs, "note", "Catatan", show(mine.note), show(file.note), mine.note === file.note);
  diff(diffs, "custId", "ID Customer", show(mine.custId), show(file.custId), mine.custId === file.custId);
  diff(
    diffs,
    "createdDate",
    "Tanggal dibuat",
    show(mine.createdDate),
    show(file.createdDate),
    mine.createdDate === file.createdDate,
  );
  const mineLog = mine.changeLog ?? [];
  diff(
    diffs,
    "changeLog",
    "Riwayat perubahan",
    `${mineLog.length} catatan`,
    `${file.changeLog.length} catatan`,
    JSON.stringify(mineLog) === JSON.stringify(file.changeLog),
  );
  return diffs;
}

// Field-by-field differences between a local produk and the file's;
// photo comparison uses the resolved data URLs (null = the file
// format carries no photo information, CSV, so it never diffs).
export function productDiffs(
  mine: Product,
  file: ProductRecord,
  mineImage: string,
  fileImage: string | null,
): FieldDiff[] {
  const diffs: FieldDiff[] = [];
  const price = (currency: string, jpy: number, idr: number) =>
    currency === "idr" ? rp(idr) : yen(jpy);
  diff(diffs, "code", "Kode", show(mine.code), show(file.code), mine.code === file.code);
  diff(diffs, "name", "Nama", show(mine.name), show(file.name), mine.name === file.name);
  diff(
    diffs,
    "price",
    "Harga jual",
    price(mine.currency, mine.jpy, mine.idr),
    price(file.currency, file.jpy, file.idr),
    mine.currency === file.currency && mine.jpy === file.jpy && mine.idr === file.idr,
  );
  diff(diffs, "hargaBeli", "Harga beli", rp(mine.hargaBeli || 0), rp(file.hargaBeli), (mine.hargaBeli || 0) === file.hargaBeli);
  diff(diffs, "kursBeli", "Kurs beli", String(mine.kursBeli || 0), String(file.kursBeli), (mine.kursBeli || 0) === file.kursBeli);
  diff(
    diffs,
    "kursJual",
    "Kurs jual",
    mine.kursJual ? String(mine.kursJual) : "(kosong)",
    file.kursJual ? String(file.kursJual) : "(kosong)",
    (mine.kursJual ?? 0) === (file.kursJual ?? 0),
  );
  diff(diffs, "weight", "Berat", `${mine.weight || 0} g`, `${file.weight} g`, (mine.weight || 0) === file.weight);
  diff(diffs, "note", "Catatan", show(mine.note), show(file.note), mine.note === file.note);
  if (fileImage !== null) {
    diff(
      diffs,
      "image",
      "Foto",
      mineImage ? "Ada foto" : "Tidak ada foto",
      fileImage ? "Ada foto" : "Tidak ada foto",
      mineImage === fileImage,
    );
  }
  return diffs;
}

function plan<TExisting, TIncoming>(
  kind: TransferKind,
  existing: TExisting[],
  incoming: TIncoming[],
  keyOfExisting: (record: TExisting) => string | null,
  keyOfIncoming: (record: TIncoming) => string | null,
  diffsOf: (mine: TExisting, file: TIncoming) => FieldDiff[],
  titleOf: (mine: TExisting, file: TIncoming) => string,
): ImportPlan<TExisting, TIncoming> {
  const byKey = new Map<string, TExisting>();
  for (const record of existing) {
    const key = keyOfExisting(record);
    if (key && !byKey.has(key)) byKey.set(key, record);
  }
  const seenInFile = new Set<string>();
  const news: TIncoming[] = [];
  const conflicts: ImportConflict<TExisting, TIncoming>[] = [];
  let identical = 0;
  for (const record of incoming) {
    const key = keyOfIncoming(record);
    if (key) {
      if (seenInFile.has(key)) {
        throw new TransferError(
          `Di dalam file ada data ${kind} yang sama dua kali. Perbaiki file dulu. Tidak ada data yang berubah.`,
          `import: duplicate identity ${key} in file`,
        );
      }
      seenInFile.add(key);
    }
    const mine = key ? byKey.get(key) : undefined;
    if (!mine || !key) {
      news.push(record);
      continue;
    }
    const diffs = diffsOf(mine, record);
    if (diffs.length === 0) {
      identical++;
    } else {
      conflicts.push({ key, title: titleOf(mine, record), existing: mine, incoming: record, diffs });
    }
  }
  return { news, conflicts, identical };
}

// Plans a customer import against the local buyers.
export function planCustomerImport(
  existing: Buyer[],
  incoming: CustomerRecord[],
): ImportPlan<Buyer, CustomerRecord> {
  return plan(
    "customer",
    existing,
    incoming,
    customerKey,
    customerKey,
    customerDiffs,
    (mine, file) => `${file.custId || mine.custId || "Customer"} · ${file.name}`,
  );
}

// Plans a produk import; incoming photos arrive resolved to data
// URLs (or null for CSV) in a parallel map keyed by record index.
export function planProductImport(
  existing: Product[],
  existingImages: Map<number, string>,
  incoming: ProductRecord[],
  incomingImages: (string | null)[],
): ImportPlan<Product, ProductRecord> {
  const indexOf = new Map<ProductRecord, number>();
  incoming.forEach((record, i) => indexOf.set(record, i));
  return plan(
    "produk",
    existing,
    incoming,
    productKey,
    productKey,
    (mine, file) =>
      productDiffs(
        mine,
        file,
        existingImages.get(mine.id) ?? mine.img ?? "",
        incomingImages[indexOf.get(file) ?? -1] ?? null,
      ),
    (mine, file) => `${file.code} · ${file.name || mine.name || file.code}`,
  );
}
