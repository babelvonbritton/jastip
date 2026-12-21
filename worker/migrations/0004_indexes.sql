-- 0004_indexes: indexes for the daily purge and conflict list.
-- Applied by scripts/migrate.mjs; never edit after it has run anywhere.

-- Daily purge scans tombstones by deleted_at; partial keeps it tiny.
CREATE INDEX IF NOT EXISTS records_deleted_idx
  ON records (deleted_at) WHERE deleted;

-- Conflict list orders newest-first; purge deletes by the same column.
CREATE INDEX IF NOT EXISTS conflicts_created_idx
  ON conflicts (created_at DESC);
