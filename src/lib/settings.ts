// Pure helpers for the Setting slice: the kurs-diff label and the
// dark-mode switch. No DOM reads beyond what applyDarkMode itself
// does, so the formatting is unit-testable in jsdom.

// "Selisih Kurs" (old updateKursDiff): Kurs Jual minus Kurs Beli,
// e.g. "+Rp5 / ¥". Positive (or zero) renders teal, negative red —
// the caller picks the colour from the sign.
export function formatKursDiff(kursJual: number, kursBeli: number): string {
  const diff = kursJual - kursBeli;
  return diff >= 0 ? `+Rp${diff} / ¥` : `−Rp${-diff} / ¥`;
}

// The localStorage mirror of the dark-mode toggle. meta.settings is
// the source of truth; the mirror exists only so the first paint can
// apply the theme before Dexie loads (see the inline script in
// layout.tsx). Same key the old app used (jastip_dark).
export const DARK_MODE_MIRROR_KEY = "jastip_dark";

// Apply the theme to <html> and keep the mirror in sync. Called when
// the settings load and whenever the toggle flips.
export function applyDarkMode(on: boolean): void {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("dark", on);
  try {
    window.localStorage.setItem(DARK_MODE_MIRROR_KEY, on ? "1" : "0");
  } catch {
    // Private mode / storage blocked: the theme still applies for
    // this session; meta.settings stays the source of truth.
  }
}
