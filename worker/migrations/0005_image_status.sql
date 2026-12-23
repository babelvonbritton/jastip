-- 0005_image_status: pending/confirmed lifecycle for image claims.
-- Applied by scripts/migrate.mjs; never edit after it has run anywhere.

ALTER TABLE images ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'confirmed';
ALTER TABLE images ADD COLUMN IF NOT EXISTS claimed_at timestamptz;
ALTER TABLE images ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;

UPDATE images
   SET claimed_at = COALESCE(claimed_at, created_at),
       confirmed_at = COALESCE(confirmed_at, created_at)
 WHERE claimed_at IS NULL OR confirmed_at IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'images_status_check'
  ) THEN
    ALTER TABLE images ADD CONSTRAINT images_status_check
      CHECK (status IN ('pending', 'confirmed'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS images_gc_idx ON images (claimed_at);
