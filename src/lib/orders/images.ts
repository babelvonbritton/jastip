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
