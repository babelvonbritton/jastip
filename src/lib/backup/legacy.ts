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
export async function buildLegacyBackup(
  data: LegacyBackupData,
  options: { noImages?: boolean; date?: Date } = {},
): Promise<{ blob: Blob; filename: string }> {
  const payload = options.noImages ? stripBackupImages(data) : data;
  const json = JSON.stringify(payload);
  const zip = new JSZip();
  zip.file(LEGACY_BACKUP_ENTRY, json, {
    compression: "DEFLATE",
    compressionOptions: { level: 9 },
  });
  const blob = await zip.generateAsync({
    type: "blob",
    mimeType: "application/zip",
    compression: "DEFLATE",
    compressionOptions: { level: 9 },
  });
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

// Accepts pasted backup text: a base64 ZIP, or raw JSON.
export async function parseLegacyBackupText(text: string): Promise<LegacyBackupData> {
  const trimmed = text.trim();
  if (trimmed.startsWith("{")) {
    return parseLegacyBackupJson(trimmed);
  }
  return parseLegacyBackup(base64ToUint8Array(trimmed));
}

// Encodes a ZIP blob as base64 text for the copy-paste backup path.
export async function zipToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const cleaned = base64.replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/=]*$/.test(cleaned) || cleaned.length % 4 !== 0) {
    throw new Error("Teks backup bukan base64 yang valid.");
  }
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
