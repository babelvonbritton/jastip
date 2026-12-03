// Base path the app is served from, inlined at build time from
// JASTIP_BASE_PATH (see next.config.mjs `env`): "/jastip" on GitHub
// Pages, "" at a domain root. Asset URLs go through withBasePath so
// the same build works at either base.
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export function withBasePath(path: string): string {
  return `${BASE_PATH}${path}`;
}
