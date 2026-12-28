export const ORDER_PHOTO_MAX_BYTES = 25 * 1024 * 1024;
export const PROOF_MAX_BYTES = 2 * 1024 * 1024;
export const PHOTO_TARGET_BYTES = 300 * 1024;

// Fits w×h inside maxDim on the longest side, preserving aspect.
export function fitWithin(w: number, h: number, maxDim: number) {
  const scale = Math.min(1, maxDim / Math.max(w, h));
  return {
    w: Math.max(1, Math.round(w * scale)),
    h: Math.max(1, Math.round(h * scale)),
  };
}

function dataUrlBytes(url: string) {
  return Math.round(((url.length - url.indexOf(",") - 1) * 3) / 4);
}

// Downscales and re-encodes a photo to JPEG so stored and synced copies
// stay small; quality then dimensions step down until the byte target.
export function compressImage(
  file: File,
  maxDim = 1200,
  quality = 0.8,
  targetBytes = PHOTO_TARGET_BYTES,
): Promise<string> {
  return new Promise((res) => {
    try {
      const reader = new FileReader();
      reader.onerror = () => res("");
      reader.onload = (e) => {
        const img = new Image();
        img.onerror = () => res("");
        img.onload = () => {
          try {
            let { w, h } = fitWithin(img.width, img.height, maxDim);
            let q = quality;
            for (;;) {
              const canvas = document.createElement("canvas");
              canvas.width = w;
              canvas.height = h;
              const ctx = canvas.getContext("2d");
              if (!ctx) return res("");
              ctx.fillStyle = "#ffffff";
              ctx.fillRect(0, 0, w, h);
              ctx.drawImage(img, 0, 0, w, h);
              const url = canvas.toDataURL("image/jpeg", q);
              if (dataUrlBytes(url) <= targetBytes) return res(url);
              if (q > 0.5) {
                q = Math.max(0.5, q - 0.1);
              } else if (Math.max(w, h) > 640) {
                ({ w, h } = fitWithin(w, h, Math.round(Math.max(w, h) * 0.85)));
              } else {
                return res(url);
              }
            }
          } catch {
            res("");
          }
        };
        img.src = String(e.target?.result ?? "");
      };
      reader.readAsDataURL(file);
    } catch {
      res("");
    }
  });
}

export type RasterImageKind = "jpeg" | "png" | "webp" | "gif";

// Identifies a raster image by magic bytes; SVG and other script-bearing
// formats intentionally return null.
export function sniffRasterImage(bytes: Uint8Array): RasterImageKind | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    return "png";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return "webp";
  }
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38
  ) {
    return "gif";
  }
  return null;
}

// True only for a base64 raster data URL whose bytes match its declared type.
export function isSafeRasterDataUrl(value: unknown): boolean {
  if (typeof value !== "string" || value === "") return value === "";
  const match = /^data:image\/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/.exec(value);
  if (!match) return false;
  try {
    const payload = match[2].replace(/\s/g, "");
    const head = atob(payload.slice(0, Math.min(64, payload.length - (payload.length % 4))));
    const bytes = Uint8Array.from(head, (c) => c.charCodeAt(0));
    return sniffRasterImage(bytes) === match[1];
  } catch {
    return false;
  }
}

// SHA-256 hex of image bytes; the dedupe key both directions.
export async function sha256Hex(bytes: Uint8Array | ArrayBuffer): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    bytes instanceof Uint8Array ? (bytes as BufferSource) : bytes,
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
