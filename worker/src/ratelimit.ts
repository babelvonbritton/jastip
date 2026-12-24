interface Bucket {
  tokens: number;
  updatedAt: number;
}

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 10_000;

// Token bucket per key; isolate-local, a first line behind edge rules.
export function rateLimit(
  key: string,
  limitPerMinute: number,
  nowMs: number,
): { allowed: boolean; retryAfterSeconds: number } {
  if (buckets.size > MAX_BUCKETS) buckets.clear();
  const refillPerMs = limitPerMinute / 60_000;
  const bucket = buckets.get(key) ?? { tokens: limitPerMinute, updatedAt: nowMs };
  bucket.tokens = Math.min(
    limitPerMinute,
    bucket.tokens + (nowMs - bucket.updatedAt) * refillPerMs,
  );
  bucket.updatedAt = nowMs;
  if (bucket.tokens < 1) {
    buckets.set(key, bucket);
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((1 - bucket.tokens) / refillPerMs / 1000)),
    };
  }
  bucket.tokens -= 1;
  buckets.set(key, bucket);
  return { allowed: true, retryAfterSeconds: 0 };
}

// Test hook: clears all buckets between cases.
export function resetRateLimits(): void {
  buckets.clear();
}
