// Types for the precache injector in precache.mjs.
export function buildAssetList(outDir: string): string[];
export function injectBuildAssets(swSource: string, assets: string[]): string;
