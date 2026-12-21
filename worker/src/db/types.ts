// Repository boundary: production runs on Neon, tests substitute
// PGlite (real Postgres SQL) through this same interface.
export interface Sql {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  transaction<T>(fn: (tx: Sql) => Promise<T>): Promise<T>;
}
