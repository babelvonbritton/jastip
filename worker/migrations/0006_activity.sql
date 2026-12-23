-- 0006_activity: coarse device label for last-active display.
ALTER TABLE devices ADD COLUMN IF NOT EXISTS label text;
CREATE INDEX IF NOT EXISTS devices_email_seen_idx ON devices (email, last_seen_at DESC);
