export interface Migration {
  name: string;
  sql: string;
}
export interface MigrationClient {
  query(
    text: string,
    params?: unknown[],
  ): Promise<{ rows: Record<string, unknown>[] }>;
  exec?(sql: string): Promise<unknown>;
}
export function applyMigrations(
  client: MigrationClient,
  migrations: Migration[],
): Promise<string[]>;
export function loadMigrations(dir: string): Migration[];
