import JSZip from "jszip";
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

// Matches the old app's filename: Jastip_Backup[_TanpaFoto]_YYYYMMDD_HHMMSS.zip,
// using local time.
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

// Builds a legacy-format backup ZIP: one backup.json entry, DEFLATE level 9.
// onCompressProgress reports JSZip's generateAsync metadata percent
// (0..100) so the blocking progress overlay can track the compress
// phase — the old app's export stages jump 52 → 65 → 92 here.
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
  const zip = await JSZip.loadAsync(input);
  const entry = zip.file(LEGACY_BACKUP_ENTRY);
  if (!entry) {
    throw new Error(
      `File backup tidak ditemukan di dalam ZIP (mencari ${LEGACY_BACKUP_ENTRY}).`,
    );
  }
  return parseLegacyBackupJson(await entry.async("string"));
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
  return { ...data, trash: data.trash ?? [] };
}
