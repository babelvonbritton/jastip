import { sha256HexBytes } from "./crypto";
import type { Sql } from "./db/types";
import { s3Configured, type Env } from "./env";
import { isRasterImage } from "./raster";
import { presignS3, s3Request } from "./s3";

export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export const ORPHAN_GRACE_MS = 7 * 24 * 3600_000;
export const ORPHAN_GC_LIMIT = 500;
const PRESIGN_EXPIRES = 900;

export interface ImageDeps {
  env: Env;
  sql: Sql;
  fetchImpl: typeof fetch;
  now: Date;
}

interface ImageRow {
  hash: string;
  object_key: string;
  bytes: number | string | null;
  status: "pending" | "confirmed";
  claimed_at: string | null;
}

// Signals object storage is unusable; callers fail closed with a coded 503.
export class ImageStorageUnavailable extends Error {
  constructor() {
    super("image_storage_unavailable");
    this.name = "ImageStorageUnavailable";
  }
}

async function getImage(sql: Sql, hash: string): Promise<ImageRow | null> {
  const rows = await sql.query<ImageRow>(
    "SELECT hash, object_key, bytes, status, claimed_at FROM images WHERE hash = $1",
    [hash],
  );
  return rows[0] ?? null;
}

// Sends a signed storage request, mapping transport failure to unavailable.
async function storage(
  deps: ImageDeps,
  method: "HEAD" | "GET" | "DELETE",
  objectKey: string,
  range?: string,
): Promise<Response> {
  if (!s3Configured(deps.env)) throw new ImageStorageUnavailable();
  try {
    return await s3Request(deps.env, deps.fetchImpl, method, objectKey, deps.now, range);
  } catch {
    throw new ImageStorageUnavailable();
  }
}

// Deletes one object; an already-missing object counts as deleted.
async function deleteObject(deps: ImageDeps, objectKey: string): Promise<void> {
  const res = await storage(deps, "DELETE", objectKey);
  if (!res.ok && res.status !== 404) throw new ImageStorageUnavailable();
}

type VerifyOutcome = "confirmed" | "missing" | "mismatch" | "not_raster";

// Removes a rejected object and its pending claim so nothing is held.
async function discardPending(deps: ImageDeps, row: ImageRow): Promise<void> {
  await deleteObject(deps, row.object_key);
  await deps.sql.query(
    "DELETE FROM images WHERE hash = $1 AND status = 'pending'",
    [row.hash],
  );
}

// Sniffs the leading bytes, verifies the hash, then marks confirmed.
async function verifyAndConfirm(deps: ImageDeps, row: ImageRow): Promise<VerifyOutcome> {
  const head = await storage(deps, "GET", row.object_key, "bytes=0-15");
  if (head.status === 404) return "missing";
  if (head.status === 416) {
    await discardPending(deps, row);
    return "not_raster";
  }
  if (!head.ok) throw new ImageStorageUnavailable();
  if (!isRasterImage(new Uint8Array(await head.arrayBuffer()))) {
    await discardPending(deps, row);
    return "not_raster";
  }
  const res = await storage(deps, "GET", row.object_key);
  if (res.status === 404) return "missing";
  if (!res.ok) throw new ImageStorageUnavailable();
  const declared = Number(res.headers.get("content-length") ?? "0");
  if (declared > MAX_IMAGE_BYTES) {
    await deleteObject(deps, row.object_key);
    return "mismatch";
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength > MAX_IMAGE_BYTES || (await sha256HexBytes(bytes)) !== row.hash) {
    await deleteObject(deps, row.object_key);
    return "mismatch";
  }
  await deps.sql.query(
    `UPDATE images SET status = 'confirmed', bytes = $2,
            claimed_at = $3, confirmed_at = $3
      WHERE hash = $1`,
    [row.hash, bytes.byteLength, deps.now.toISOString()],
  );
  return "confirmed";
}

// Refreshes a pending claim and returns a fresh upload URL for it.
async function pendingUpload(
  deps: ImageDeps,
  hash: string,
  objectKey: string,
  bytes: number,
): Promise<{ exists: false; object_key: string; upload_url: string; expires_in: number }> {
  await deps.sql.query(
    `INSERT INTO images (hash, object_key, bytes, status, claimed_at)
     VALUES ($1,$2,$3,'pending',$4)
     ON CONFLICT (hash) DO UPDATE SET
       object_key = EXCLUDED.object_key, bytes = EXCLUDED.bytes,
       status = 'pending', claimed_at = EXCLUDED.claimed_at,
       confirmed_at = NULL`,
    [hash, objectKey, bytes, deps.now.toISOString()],
  );
  const uploadUrl = await presignS3(
    deps.env,
    "PUT",
    objectKey,
    PRESIGN_EXPIRES,
    deps.now,
    bytes,
    hash,
  );
  return {
    exists: false,
    object_key: objectKey,
    upload_url: uploadUrl,
    expires_in: PRESIGN_EXPIRES,
  };
}

// Claims an image hash for upload, or reports a verified existing object.
export async function claimImage(deps: ImageDeps, hash: string, bytes: number) {
  if (!s3Configured(deps.env)) throw new ImageStorageUnavailable();
  const objectKey = `images/${hash}`;
  const row = await getImage(deps.sql, hash);
  if (row?.status === "confirmed") {
    const head = await storage(deps, "HEAD", row.object_key);
    if (head.ok) {
      await deps.sql.query("UPDATE images SET claimed_at = $2 WHERE hash = $1", [
        hash,
        deps.now.toISOString(),
      ]);
      return { exists: true as const, object_key: row.object_key };
    }
    if (head.status !== 404) throw new ImageStorageUnavailable();
    return pendingUpload(deps, hash, objectKey, bytes);
  }
  if (row?.status === "pending") {
    const outcome = await verifyAndConfirm(deps, row);
    if (outcome === "confirmed") return { exists: true as const, object_key: row.object_key };
    return pendingUpload(deps, hash, objectKey, bytes);
  }
  return pendingUpload(deps, hash, objectKey, bytes);
}

// Confirms an uploaded object; missing or mismatched content stays pending.
export async function confirmImage(
  deps: ImageDeps,
  hash: string,
): Promise<"confirmed" | "not_found" | "missing" | "mismatch" | "not_raster"> {
  if (!s3Configured(deps.env)) throw new ImageStorageUnavailable();
  const row = await getImage(deps.sql, hash);
  if (!row) return "not_found";
  if (row.status === "confirmed") {
    const head = await storage(deps, "HEAD", row.object_key);
    if (head.ok) return "confirmed";
    if (head.status === 404) {
      await deps.sql.query(
        "UPDATE images SET status = 'pending', confirmed_at = NULL WHERE hash = $1",
        [hash],
      );
      return "missing";
    }
    throw new ImageStorageUnavailable();
  }
  return verifyAndConfirm(deps, row);
}

// Returns a download URL only for a confirmed object, confirming lazily.
export async function imageDownloadUrl(
  deps: ImageDeps,
  hash: string,
): Promise<{ download_url: string; expires_in: number } | "not_found" | "not_confirmed"> {
  if (!s3Configured(deps.env)) throw new ImageStorageUnavailable();
  const row = await getImage(deps.sql, hash);
  if (!row) return "not_found";
  if (row.status === "pending") {
    const outcome = await verifyAndConfirm(deps, row);
    if (outcome !== "confirmed") return "not_confirmed";
  }
  const downloadUrl = await presignS3(
    deps.env,
    "GET",
    row.object_key,
    PRESIGN_EXPIRES,
    deps.now,
  );
  return { download_url: downloadUrl, expires_in: PRESIGN_EXPIRES };
}

// Deletes unreferenced images past the grace period, capped per run.
// Any scan failure propagates so the caller deletes nothing further.
export async function collectOrphanImages(
  deps: ImageDeps,
  limit = ORPHAN_GC_LIMIT,
): Promise<{ deleted: number; incomplete: boolean }> {
  if (!s3Configured(deps.env)) return { deleted: 0, incomplete: true };
  const cutoff = new Date(deps.now.getTime() - ORPHAN_GRACE_MS).toISOString();
  const candidates = await deps.sql.query<ImageRow>(
    `WITH refs AS (
       SELECT DISTINCT value AS hash
         FROM records,
              jsonb_each_text(
                CASE WHEN jsonb_typeof(payload -> '_syncImages') = 'object'
                     THEN payload -> '_syncImages' ELSE '{}'::jsonb END)
        WHERE payload IS NOT NULL
       UNION
       SELECT payload ->> 'logoHash' FROM records WHERE payload IS NOT NULL
       UNION
       SELECT DISTINCT value
         FROM conflicts,
              jsonb_each_text(
                CASE WHEN jsonb_typeof(losing_payload -> '_syncImages') = 'object'
                     THEN losing_payload -> '_syncImages' ELSE '{}'::jsonb END)
        WHERE losing_payload IS NOT NULL
       UNION
       SELECT losing_payload ->> 'logoHash'
         FROM conflicts WHERE losing_payload IS NOT NULL
     )
     SELECT i.hash, i.object_key, i.bytes, i.status, i.claimed_at
       FROM images i
       LEFT JOIN refs r ON r.hash = i.hash
      WHERE r.hash IS NULL
        AND i.created_at < $1
        AND COALESCE(i.claimed_at, i.created_at) < $1
      ORDER BY COALESCE(i.claimed_at, i.created_at)
      LIMIT $2`,
    [cutoff, limit],
  );
  let deleted = 0;
  for (const candidate of candidates) {
    const current = await getImage(deps.sql, candidate.hash);
    if (
      !current ||
      (current.claimed_at !== null &&
        new Date(current.claimed_at).getTime() >= deps.now.getTime() - ORPHAN_GRACE_MS)
    ) {
      continue;
    }
    try {
      await deleteObject(deps, current.object_key);
    } catch {
      return { deleted, incomplete: true };
    }
    const removed = await deps.sql.query<{ hash: string }>(
      `DELETE FROM images
        WHERE hash = $1 AND claimed_at IS NOT DISTINCT FROM $2
        RETURNING hash`,
      [current.hash, current.claimed_at],
    );
    if (removed[0]) deleted += 1;
  }
  return { deleted, incomplete: false };
}
