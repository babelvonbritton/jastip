-- 0001_init: ByShu cloud sync schema (Tahap 0).
-- Applied by scripts/migrate.mjs; never edit after it has run anywhere.

CREATE SEQUENCE IF NOT EXISTS server_seq_seq;

CREATE TABLE IF NOT EXISTS sync_state (
  id    integer PRIMARY KEY CHECK (id = 1),
  epoch bigint NOT NULL DEFAULT 1
);
INSERT INTO sync_state (id, epoch) VALUES (1, 1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS accounts (
  email         text PRIMARY KEY,
  role          text NOT NULL CHECK (role IN ('super_admin', 'full_access', 'read_only')),
  display_name  text,
  avatar_url    text,
  added_by      text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash          text PRIMARY KEY,
  email               text NOT NULL REFERENCES accounts (email) ON DELETE CASCADE,
  created_at          timestamptz NOT NULL DEFAULT now(),
  expires_at          timestamptz NOT NULL,
  absolute_expires_at timestamptz NOT NULL,
  last_seen_at        timestamptz NOT NULL DEFAULT now(),
  user_agent          text
);
CREATE INDEX IF NOT EXISTS sessions_email_idx ON sessions (email);

CREATE TABLE IF NOT EXISTS devices (
  device_id    text PRIMARY KEY,
  email        text,
  name         text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);

-- One row per synced record; payload is the local record shape verbatim
-- (backup ZIP stays compatible). deleted=true is the tombstone/trash state;
-- payload is nulled by purge after 7 days, the stub row after 90 days.
CREATE TABLE IF NOT EXISTS records (
  kind       text NOT NULL,
  id         bigint NOT NULL,
  rev        bigint NOT NULL,
  server_seq bigint NOT NULL,
  updated_at timestamptz NOT NULL,
  updated_by text,
  device_id  text,
  deleted    boolean NOT NULL DEFAULT false,
  deleted_at timestamptz,
  payload    jsonb,
  epoch      bigint NOT NULL,
  PRIMARY KEY (kind, id)
);
CREATE INDEX IF NOT EXISTS records_pull_idx ON records (server_seq);

CREATE TABLE IF NOT EXISTS conflicts (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind             text NOT NULL,
  record_id        bigint NOT NULL,
  losing_payload   jsonb,
  losing_deleted   boolean NOT NULL DEFAULT false,
  winning_rev      bigint NOT NULL,
  loser_email      text,
  loser_device     text,
  loser_updated_at timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  resolved_at      timestamptz,
  resolution       text CHECK (resolution IN ('applied', 'dismissed')),
  resolved_by      text,
  server_seq       bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS conflicts_pull_idx ON conflicts (server_seq);
CREATE INDEX IF NOT EXISTS conflicts_record_idx ON conflicts (kind, record_id);

CREATE TABLE IF NOT EXISTS mutations (
  client_mutation_id text PRIMARY KEY,
  email              text,
  result             jsonb NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS id_counters (
  kind    text PRIMARY KEY,
  next_id bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS id_blocks (
  kind        text NOT NULL,
  device_id   text NOT NULL,
  range_start bigint NOT NULL,
  range_end   bigint NOT NULL,
  allocated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, range_start)
);

CREATE TABLE IF NOT EXISTS images (
  hash       text PRIMARY KEY,
  object_key text NOT NULL,
  bytes      bigint,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_log (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at           timestamptz NOT NULL DEFAULT now(),
  actor_email  text,
  action       text NOT NULL,
  target_email text,
  detail       jsonb
);
