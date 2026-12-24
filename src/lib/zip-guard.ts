import JSZip from "jszip";

export interface ZipLimits {
  maxCompressedBytes: number;
  maxTotalUncompressedBytes: number;
  maxEntryBytes: number;
  maxEntries: number;
}

export class ZipTooLargeError extends Error {
  constructor(detail: string) {
    super(detail);
    this.name = "ZipTooLargeError";
  }
}

interface EntryMeta {
  _data?: { uncompressedSize?: number; compressedSize?: number };
}

// Loads a ZIP only after size caps pass on its central directory,
// so a zip bomb is rejected before any entry is decompressed.
export async function loadZipGuarded(
  input: Blob | Uint8Array | ArrayBuffer,
  limits: ZipLimits,
): Promise<JSZip> {
  const compressed =
    input instanceof Blob ? input.size : input.byteLength;
  if (compressed > limits.maxCompressedBytes) {
    throw new ZipTooLargeError(
      `zip compressed ${compressed} bytes exceeds ${limits.maxCompressedBytes}`,
    );
  }
  const zip = await JSZip.loadAsync(input);
  const entries = Object.values(zip.files).filter((e) => !e.dir);
  if (entries.length > limits.maxEntries) {
    throw new ZipTooLargeError(
      `zip has ${entries.length} entries, exceeds ${limits.maxEntries}`,
    );
  }
  let total = 0;
  for (const entry of entries) {
    const size = (entry as unknown as EntryMeta)._data?.uncompressedSize;
    if (typeof size !== "number" || !Number.isFinite(size) || size < 0) {
      throw new ZipTooLargeError(`zip entry ${entry.name} has unknown size`);
    }
    if (size > limits.maxEntryBytes) {
      throw new ZipTooLargeError(
        `zip entry ${entry.name} is ${size} bytes, exceeds ${limits.maxEntryBytes}`,
      );
    }
    total += size;
    if (total > limits.maxTotalUncompressedBytes) {
      throw new ZipTooLargeError(
        `zip uncompressed total exceeds ${limits.maxTotalUncompressedBytes} bytes`,
      );
    }
  }
  return zip;
}
