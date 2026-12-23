export interface Env {
  SYNC_ENABLED?: string;
  SUPER_ADMIN_EMAILS?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  DATABASE_URL?: string;
  AWS_ENDPOINT_URL_S3?: string;
  AWS_ACCESS_KEY_ID?: string;
  AWS_SECRET_ACCESS_KEY?: string;
  AWS_REGION?: string;
  S3_BUCKET?: string;
  ID_BLOCK_SIZE?: string;
}

// True only when sync is enabled and every required secret/var is present.
export function syncEnabled(env: Env): boolean {
  return (
    env.SYNC_ENABLED === "true" &&
    !!env.DATABASE_URL &&
    !!env.GOOGLE_CLIENT_ID &&
    !!env.GOOGLE_CLIENT_SECRET &&
    superAdminEmails(env).length > 0
  );
}

// True only when every object-storage setting is present and usable.
export function s3Configured(env: Env): boolean {
  if (
    !env.AWS_ENDPOINT_URL_S3 ||
    !env.AWS_ACCESS_KEY_ID ||
    !env.AWS_SECRET_ACCESS_KEY ||
    !env.AWS_REGION ||
    !env.S3_BUCKET
  ) {
    return false;
  }
  try {
    return new URL(env.AWS_ENDPOINT_URL_S3).protocol === "https:";
  } catch {
    return false;
  }
}

export function superAdminEmails(env: Env): string[] {
  return (env.SUPER_ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function idBlockSize(env: Env): number {
  const n = Number(env.ID_BLOCK_SIZE ?? "1000");
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 1000;
}
