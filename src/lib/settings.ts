export function formatKursDiff(kursJual: number, kursBeli: number): string {
  const diff = kursJual - kursBeli;
  return diff >= 0 ? `+Rp${diff} / ¥` : `−Rp${-diff} / ¥`;
}

export const DARK_MODE_MIRROR_KEY = "jastip_dark";

export function applyDarkMode(on: boolean): void {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("dark", on);
  try {
    window.localStorage.setItem(DARK_MODE_MIRROR_KEY, on ? "1" : "0");
  } catch {
  }
}
