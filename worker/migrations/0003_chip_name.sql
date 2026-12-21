-- 0003_chip_name: editable name-chip label per account (v1.5.1).
-- Attribution prefers chip_name, then Google profile name, then
-- the email local part. Null = no override.
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS chip_name text;
