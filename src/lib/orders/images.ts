// Image handling, mirroring the old Storage.compressImg (v18.16.9):
// FileReader -> Image -> canvas downscale (max width, JPEG quality) ->
// data URL. Order photos: 1200px / 0.8 / max 4MB. Payment proofs:
// 800px / 0.55 / max 2MB.

export const ORDER_PHOTO_MAX_BYTES = 4 * 1024 * 1024;
export const PROOF_MAX_BYTES = 2 * 1024 * 1024;

export function compressImage(
  file: File,
  maxW = 1200,
  quality = 0.8,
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
            const canvas = document.createElement("canvas");
            let w = img.width;
            let h = img.height;
            if (w > maxW) {
              h = h * (maxW / w);
              w = maxW;
            }
            canvas.width = w;
            canvas.height = h;
            canvas.getContext("2d")?.drawImage(img, 0, 0, w, h);
            res(canvas.toDataURL("image/jpeg", quality));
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
