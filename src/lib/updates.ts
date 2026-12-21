import { withBasePath } from "./basePath";

export const UPDATE_CHECK_INTERVAL_MS = 45 * 60 * 1000;

export const UPDATE_CHECK_DEBOUNCE_MS = 15 * 1000;

export const UPDATE_APPLY_TIMEOUT_MS = 3000;

export interface VersionManifest {
  version: string;
  notes: string;
}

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

export async function fetchVersionManifest(): Promise<VersionManifest | null> {
  try {
    const res = await fetch(withBasePath("/version.json"), { cache: "no-store" });
    if (!res.ok) return null;
    return parseVersionManifest(await res.json());
  } catch {
    return null;
  }
}

export function reloadPage(): void {
  window.location.reload();
}

export function hasOpenModal(): boolean {
  if (typeof document === "undefined") return false;
  return document.querySelector("dialog[open]") !== null;
}
