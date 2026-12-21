// Types for the PWA builders in pwa.mjs.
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
