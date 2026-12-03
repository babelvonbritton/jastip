import { withBasePath } from "./basePath";

// User-controlled app updates (v1.0.4): the deployed version is
// discovered in the background and the user chooses when to apply
// it — the running page never changes under them by itself.
// Pure helpers live here so they are unit-testable without React;
// the React state machine is AppUpdateProvider.

// Re-check cadence while the app stays open: the worker already
// re-checks on every navigation, and a check is one tiny JSON fetch,
// so 45 minutes surfaces a deploy within the hour without waking
// the radio every few minutes. Launch + return-to-foreground check
// immediately (see the provider).
export const UPDATE_CHECK_INTERVAL_MS = 45 * 60 * 1000;

// Focus/visibility re-checks are debounced: switching apps twice
// in a row must not fire two fetches. Manual checks bypass this.
export const UPDATE_CHECK_DEBOUNCE_MS = 15 * 1000;

// How long apply waits for the waiting worker to take control
// before reloading anyway — a missed controllerchange must never
// leave the user stuck on the old version.
export const UPDATE_APPLY_TIMEOUT_MS = 3000;

export interface VersionManifest {
  version: string;
  notes: string;
}

// Numeric dotted compare ("1.0.10" > "1.0.9"); a leading "v" is
// tolerated, non-numeric segments count as 0.
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) =>
    v
      .replace(/^v/, "")
      .split(".")
      .map((p) => {
        const n = parseInt(p, 10);
        return Number.isNaN(n) ? 0 : n;
      });
  const pa = parts(a);
  const pb = parts(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da !== db) return da < db ? -1 : 1;
  }
  return 0;
}

// Strict parse of the build-time version.json: an unknown shape is
// "no update signal", never a crash. `notes` is optional text.
export function parseVersionManifest(value: unknown): VersionManifest | null {
  if (typeof value !== "object" || value === null) return null;
  const obj = value as Record<string, unknown>;
  if (typeof obj.version !== "string" || !/^\d+(\.\d+)*$/.test(obj.version)) {
    return null;
  }
  return {
    version: obj.version,
    notes: typeof obj.notes === "string" ? obj.notes : "",
  };
}

// The version signal is the build-time manifest, fetched with
// no-store: the live sw.js is served with Cache-Control
// max-age=14400 (4h, measured 2026-12-03), so a worker-driven
// check alone could lag a deploy by hours, while a no-store fetch
// bypasses the edge cache. Any failure (offline, 404) is null —
// the provider keeps its previous state instead of guessing.
export async function fetchVersionManifest(): Promise<VersionManifest | null> {
  try {
    const res = await fetch(withBasePath("/version.json"), { cache: "no-store" });
    if (!res.ok) return null;
    return parseVersionManifest(await res.json());
  } catch {
    return null;
  }
}

// The one navigation side effect, isolated so tests can observe
// it — jsdom cannot stub window.location.reload (own,
// non-configurable property on the Location instance).
export function reloadPage(): void {
  window.location.reload();
}

// Apply guard: any open <dialog> (order form, payment modal, invoice
// preview, lightbox, …) may hold unsaved input. Conservative by
// design — an open modal means "warn first", even a read-only one.
export function hasOpenModal(): boolean {
  if (typeof document === "undefined") return false;
  return document.querySelector("dialog[open]") !== null;
}
