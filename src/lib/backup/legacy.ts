import JSZip from "jszip";
import { decodeTextEntry, loadZipGuarded } from "../zip-guard";
import { isSafeRasterDataUrl } from "../orders/images";
import type {
  LegacyBackupData,
  LegacyOrder,
  LegacyProduct,
  LegacyTrashEntry,
} from "@/lib/db/types";

export const LEGACY_BACKUP_ENTRY = "backup.json";
export const LEGACY_BACKUP_PREFIX = "Jastip_Backup";

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function legacyBackupFilename(date = new Date(), noImages = false): string {
  const stamp =
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `_${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `${LEGACY_BACKUP_PREFIX}${noImages ? "_TanpaFoto" : ""}_${stamp}.zip`;
}

function stripOrderImages(order: LegacyOrder): LegacyOrder {
  return {
    ...order,
    img: "",
    payments: (order.payments ?? []).map((p) => ({ ...p, proofImg: "" })),
  };
}

function stripProductImages(product: LegacyProduct): LegacyProduct {
  return { ...product, img: "" };
}

function stripTrashImages(entry: LegacyTrashEntry): LegacyTrashEntry {
  if (entry.kind === "order") {
    const data = entry.data as unknown as LegacyOrder;
    return { ...entry, data: stripOrderImages(data) };
  }
  if (entry.kind === "product") {
    const data = entry.data as unknown as LegacyProduct;
    return { ...entry, data: stripProductImages(data) };
  }
  return entry;
}

// The "TanpaFoto" variant: same data, every inline image blanked.
export function stripBackupImages(data: LegacyBackupData): LegacyBackupData {
  return {
    ...data,
    orders: data.orders.map(stripOrderImages),
    products: data.products.map(stripProductImages),
    trash: data.trash.map(stripTrashImages),
  };
}

export async function buildLegacyBackup(
  data: LegacyBackupData,
  options: {
    noImages?: boolean;
    date?: Date;
    onCompressProgress?: (percent: number) => void;
  } = {},
): Promise<{ blob: Blob; filename: string }> {
  const payload = options.noImages ? stripBackupImages(data) : data;
  const json = JSON.stringify(payload);
  const zip = new JSZip();
  zip.file(LEGACY_BACKUP_ENTRY, json, {
    compression: "DEFLATE",
    compressionOptions: { level: 9 },
  });
  const blob = await zip.generateAsync(
    {
      type: "blob",
      mimeType: "application/zip",
      compression: "DEFLATE",
      compressionOptions: { level: 9 },
    },
    (metadata) => options.onCompressProgress?.(metadata.percent),
  );
  return { blob, filename: legacyBackupFilename(options.date, options.noImages) };
}

// Parses a legacy backup ZIP back into the db-shaped object.
export async function parseLegacyBackup(
  input: Blob | Uint8Array | ArrayBuffer,
): Promise<LegacyBackupData> {
  const zip = await loadZipGuarded(
    input,
    {
      maxCompressedBytes: 256 * 1024 * 1024,
      maxTotalUncompressedBytes: 512 * 1024 * 1024,
      maxEntryBytes: 512 * 1024 * 1024,
      maxEntries: 100,
    },
    (name, dir) => !dir && name === LEGACY_BACKUP_ENTRY,
  );
  const entry = zip.file(LEGACY_BACKUP_ENTRY);
  if (!entry) {
    throw new Error(
      `File backup tidak ditemukan di dalam ZIP (mencari ${LEGACY_BACKUP_ENTRY}).`,
    );
  }
  return parseLegacyBackupJson(
    decodeTextEntry(await entry.async("uint8array"), LEGACY_BACKUP_ENTRY),
  );
}

export function parseLegacyBackupJson(text: string): LegacyBackupData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Isi backup.json bukan JSON yang valid.");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Isi backup.json bukan objek data Jastip.");
  }
  const data = parsed as LegacyBackupData;
  if (!Array.isArray(data.orders)) {
    throw new Error("Backup tidak valid: orders bukan daftar.");
  }
  if (!Array.isArray(data.products)) {
    throw new Error("Backup tidak valid: products bukan daftar.");
  }
  if (data.trash !== undefined && !Array.isArray(data.trash)) {
    throw new Error("Backup tidak valid: trash bukan daftar.");
  }
  assertSafeInlineImages(data);
  return { ...data, trash: data.trash ?? [] };
}

// Refuses script-bearing or non-raster inline images anywhere in a backup.
function assertSafeInlineImages(data: LegacyBackupData): void {
  const bad = (where: string): never => {
    throw new Error(
      `Backup berisi gambar yang tidak aman di ${where}. Restore dibatalkan, data yang ada tidak berubah.`,
    );
  };
  const check = (value: unknown, where: string) => {
    if (value !== undefined && value !== null && !isSafeRasterDataUrl(value)) {
      bad(where);
    }
  };
  const checkOrder = (order: Record<string, unknown>, where: string) => {
    check(order.img, `${where}.img`);
    if (Array.isArray(order.payments)) {
      order.payments.forEach((payment, i) => {
        if (payment && typeof payment === "object") {
          check(
            (payment as Record<string, unknown>).proofImg,
            `${where}.payments[${i}].proofImg`,
          );
        }
      });
    }
  };
  data.orders.forEach((order, i) =>
    checkOrder(order as unknown as Record<string, unknown>, `orders[${i}]`),
  );
  data.products.forEach((product, i) =>
    check(product.img, `products[${i}].img`),
  );
  (data.trash ?? []).forEach((entry, i) => {
    const inner = entry.data as unknown as Record<string, unknown> | undefined;
    if (inner) checkOrder(inner, `trash[${i}].data`);
  });
  const meta = (data as unknown as Record<string, unknown>).meta;
  if (meta && typeof meta === "object") {
    check((meta as Record<string, unknown>).logoData, "meta.logoData");
  }
}
