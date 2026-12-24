import JSZip from "jszip";

export interface ZipLimits {
  maxCompressedBytes: number;
  maxTotalUncompressedBytes: number;
  maxEntryBytes: number;
  maxEntries: number;
}

export class ZipTooLargeError extends Error {
  readonly detail: string;
  constructor(detail: string) {
    super(detail);
    this.name = "ZipTooLargeError";
    this.detail = detail;
  }
}

// Whole archive refused: an entry is outside the expected format.
export class ZipEntryRejectedError extends Error {
  readonly detail: string;
  readonly offenders: string[];
  constructor(offenders: string[]) {
    const shown = offenders.slice(0, 5).map((name) => JSON.stringify(name));
    super(
      `File ZIP berisi berkas yang tidak seharusnya ada (${shown.join(", ")}${offenders.length > 5 ? ", …" : ""}). Import dibatalkan, tidak ada data yang berubah.`,
    );
    this.name = "ZipEntryRejectedError";
    this.offenders = offenders;
    this.detail = `zip: rejected entries ${offenders
      .slice(0, 10)
      .map((name) => JSON.stringify(name))
      .join(", ")}`;
  }
}

interface CentralEntry {
  name: string;
  dir: boolean;
  uncompressedSize: number;
}

const DANGEROUS_EXTS = new Set([
  "exe", "bin", "com", "scr", "msi", "dll", "so", "dylib", "apk", "jar",
  "war", "class", "wasm", "js", "mjs", "cjs", "ts", "html", "htm", "xhtml",
  "svg", "php", "asp", "aspx", "jsp", "sh", "bash", "zsh", "bat", "cmd",
  "ps1", "vbs", "wsf", "py", "rb", "pl", "zip", "rar", "7z", "tar", "gz",
  "tgz", "bz2", "xz", "iso", "dmg", "deb", "rpm", "reg", "lnk", "url",
  "hta", "swf", "action", "workflow",
]);

function unsafeName(name: string): boolean {
  if (!name || name.length > 512) return true;
  if (/[\u0000-\u001f\u007f]/.test(name)) return true;
  if (name.includes("\\")) return true;
  if (name.startsWith("/") || /^[a-zA-Z]:/.test(name)) return true;
  const segments = name.split("/");
  for (const [i, segment] of segments.entries()) {
    if (segment === "" && i !== segments.length - 1) return true;
    if (segment === "." || segment === "..") return true;
    if (segment.startsWith(".")) return true;
    if (segment === "__MACOSX") return true;
  }
  const base = segments[segments.length - 1] || segments[segments.length - 2] || "";
  const parts = base.split(".");
  if (parts.length > 2) {
    for (const inner of parts.slice(1, -1)) {
      if (DANGEROUS_EXTS.has(inner.toLowerCase())) return true;
    }
  }
  return false;
}

// Parses the raw central directory; JSZip alone would hide duplicates,
// symlinks, and traversal names behind its name-keyed map.
function parseCentralDirectory(bytes: Uint8Array): CentralEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fail = (why: string): never => {
    throw new ZipEntryRejectedError([`(${why})`]);
  };
  let eocd = -1;
  const scanFrom = Math.max(0, bytes.length - 22 - 0xffff);
  for (let i = bytes.length - 22; i >= scanFrom; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      const commentLen = view.getUint16(i + 20, true);
      if (i + 22 + commentLen === bytes.length) {
        eocd = i;
        break;
      }
    }
  }
  if (eocd < 0) fail("direktori ZIP tidak ditemukan");
  const disk = view.getUint16(eocd + 4, true);
  const cdDisk = view.getUint16(eocd + 6, true);
  const count = view.getUint16(eocd + 10, true);
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  if (disk !== 0 || cdDisk !== 0) fail("ZIP multi-disk tidak didukung");
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    fail("ZIP64 tidak didukung");
  }
  if (cdOffset + cdSize > eocd) fail("direktori ZIP rusak");
  const entries: CentralEntry[] = [];
  const offenders: string[] = [];
  const seen = new Set<string>();
  let at = cdOffset;
  for (let n = 0; n < count; n++) {
    if (at + 46 > cdOffset + cdSize || view.getUint32(at, true) !== 0x02014b50) {
      fail("direktori ZIP rusak");
    }
    const madeBy = view.getUint16(at + 4, true);
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const compressedSize = view.getUint32(at + 20, true);
    const uncompressedSize = view.getUint32(at + 24, true);
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    const extAttrs = view.getUint32(at + 38, true);
    const nameBytes = bytes.subarray(at + 46, at + 46 + nameLen);
    if (nameBytes.length !== nameLen) fail("direktori ZIP rusak");
    let name: string;
    try {
      name = new TextDecoder("utf-8", { fatal: true }).decode(nameBytes);
    } catch {
      name = [...nameBytes].map((b) => String.fromCharCode(b)).join("");
      offenders.push(name);
      at += 46 + nameLen + extraLen + commentLen;
      continue;
    }
    const dir = name.endsWith("/");
    const unixMode = madeBy >> 8 === 3 ? extAttrs >>> 16 : 0;
    const fileType = unixMode & 0o170000;
    const linkOrSpecial =
      fileType !== 0 && fileType !== 0o100000 && fileType !== 0o040000;
    if (
      unsafeName(name) ||
      linkOrSpecial ||
      (flags & 1) !== 0 ||
      (method !== 0 && method !== 8) ||
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      seen.has(name.toLowerCase())
    ) {
      offenders.push(name);
    }
    seen.add(name.toLowerCase());
    entries.push({ name, dir, uncompressedSize });
    at += 46 + nameLen + extraLen + commentLen;
  }
  if (offenders.length > 0) throw new ZipEntryRejectedError(offenders);
  return entries;
}

// Decodes a text entry, refusing binary content in a .json/.csv slot.
export function decodeTextEntry(bytes: Uint8Array, name: string): string {
  const binaryMagic =
    (bytes[0] === 0x4d && bytes[1] === 0x5a) ||
    (bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) ||
    (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) ||
    (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46);
  if (binaryMagic || bytes.includes(0)) {
    throw new ZipEntryRejectedError([name]);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new ZipEntryRejectedError([name]);
  }
}

// Loads a ZIP only after size caps and the entry allowlist pass on its
// central directory, before any entry content is decompressed.
export async function loadZipGuarded(
  input: Blob | Uint8Array | ArrayBuffer,
  limits: ZipLimits,
  allow?: (name: string, dir: boolean) => boolean,
): Promise<JSZip> {
  const bytes =
    input instanceof Blob
      ? new Uint8Array(await input.arrayBuffer())
      : input instanceof Uint8Array
        ? input
        : new Uint8Array(input);
  if (bytes.byteLength > limits.maxCompressedBytes) {
    throw new ZipTooLargeError(
      `zip compressed ${bytes.byteLength} bytes exceeds ${limits.maxCompressedBytes}`,
    );
  }
  const central = parseCentralDirectory(bytes);
  const entries = central.filter((e) => !e.dir);
  if (allow) {
    const offenders = central
      .filter((e) => !allow(e.name, e.dir))
      .map((e) => e.name);
    if (offenders.length > 0) throw new ZipEntryRejectedError(offenders);
  }
  if (entries.length > limits.maxEntries) {
    throw new ZipTooLargeError(
      `zip has ${entries.length} entries, exceeds ${limits.maxEntries}`,
    );
  }
  let total = 0;
  for (const entry of entries) {
    if (entry.uncompressedSize > limits.maxEntryBytes) {
      throw new ZipTooLargeError(
        `zip entry ${entry.name} is ${entry.uncompressedSize} bytes, exceeds ${limits.maxEntryBytes}`,
      );
    }
    total += entry.uncompressedSize;
    if (total > limits.maxTotalUncompressedBytes) {
      throw new ZipTooLargeError(
        `zip uncompressed total exceeds ${limits.maxTotalUncompressedBytes} bytes`,
      );
    }
  }
  return JSZip.loadAsync(bytes);
}
