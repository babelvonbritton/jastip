// Types for the precache injector in precache.mjs (a plain JS
// script, so the test import needs this declaration to typecheck).
export function buildAssetList(outDir: string): string[];
export function injectBuildAssets(swSource: string, assets: string[]): string;
