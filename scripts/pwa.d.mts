// Types for the PWA builders in pwa.mjs (a plain JS script, so the
// test import needs this declaration to typecheck).
export interface ManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose?: string;
}

export interface WebManifest {
  name: string;
  short_name: string;
  description: string;
  lang: string;
  id: string;
  start_url: string;
  scope: string;
  display: string;
  orientation: string;
  background_color: string;
  theme_color: string;
  icons: ManifestIcon[];
}

export interface VersionManifest {
  version: string;
  notes: string;
}

export function buildManifest(basePath: string): WebManifest;
export function buildServiceWorker(version: string): string;
export function buildVersionManifest(version: string): VersionManifest;
