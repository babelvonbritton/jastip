-- 0002_user_prefs: per-account profile preferences (theme, landing
-- tab, order sort, batch print mode) that travel with the user.
-- Applied by scripts/migrate.mjs; never edit after it has run anywhere.

CREATE TABLE IF NOT EXISTS user_prefs (
  email      text PRIMARY KEY REFERENCES accounts (email) ON DELETE CASCADE,
  payload    jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
