import { hmacSha256, sha256Hex } from "./crypto";
import type { Env } from "./env";

function hex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

interface Signing {
  url: URL;
  amzDate: string;
  scope: string;
  accessKey: string;
  secret: string;
  region: string;
}

function signing(env: Env, objectKey: string, now: Date): Signing {
  const endpoint = (env.AWS_ENDPOINT_URL_S3 ?? "").replace(/\/$/, "");
  const region = env.AWS_REGION ?? "";
  const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  return {
    url: new URL(`${endpoint}/${env.S3_BUCKET ?? ""}/${objectKey}`),
    amzDate,
    scope: `${amzDate.slice(0, 8)}/${region}/s3/aws4_request`,
    accessKey: env.AWS_ACCESS_KEY_ID ?? "",
    secret: env.AWS_SECRET_ACCESS_KEY ?? "",
    region,
  };
}

// Computes the SigV4 signature for one canonical request.
async function signature(s: Signing, canonicalRequest: string): Promise<string> {
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    s.amzDate,
    s.scope,
    await sha256Hex(canonicalRequest),
  ].join("\n");
  const enc = new TextEncoder();
  let key = await hmacSha256(enc.encode(`AWS4${s.secret}`), s.amzDate.slice(0, 8));
  key = await hmacSha256(key, s.region);
  key = await hmacSha256(key, "s3");
  key = await hmacSha256(key, "aws4_request");
  return hex(await hmacSha256(key, stringToSign));
}

// Signs an S3 SigV4 presigned URL for direct browser upload/download.
// Uploads also bind the exact content length into the signature.
export async function presignS3(
  env: Env,
  method: "PUT" | "GET",
  objectKey: string,
  expiresSeconds: number,
  now: Date,
  contentLength?: number,
  sha256HexDigest?: string,
): Promise<string> {
  const s = signing(env, objectKey, now);
  const checksum = sha256HexDigest
    ? btoa(String.fromCharCode(...(sha256HexDigest.match(/../g) ?? []).map((h) => parseInt(h, 16))))
    : undefined;
  const signedHeaders =
    contentLength === undefined
      ? "host"
      : checksum
        ? "content-length;host;x-amz-checksum-sha256"
        : "content-length;host";
  s.url.searchParams.set("X-Amz-Algorithm", "AWS4-HMAC-SHA256");
  s.url.searchParams.set("X-Amz-Credential", `${s.accessKey}/${s.scope}`);
  s.url.searchParams.set("X-Amz-Date", s.amzDate);
  s.url.searchParams.set("X-Amz-Expires", String(expiresSeconds));
  s.url.searchParams.set("X-Amz-SignedHeaders", signedHeaders);
  const canonicalHeaders =
    contentLength === undefined
      ? `host:${s.url.host}`
      : checksum
        ? `content-length:${contentLength}\nhost:${s.url.host}\nx-amz-checksum-sha256:${checksum}`
        : `content-length:${contentLength}\nhost:${s.url.host}`;
  const canonicalRequest = [
    method,
    s.url.pathname,
    [...s.url.searchParams.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join("&"),
    canonicalHeaders,
    "",
    signedHeaders,
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  s.url.searchParams.set("X-Amz-Signature", await signature(s, canonicalRequest));
  return s.url.toString();
}

// Sends one header-signed S3 request from the worker (HEAD/GET/DELETE).
export async function s3Request(
  env: Env,
  fetchImpl: typeof fetch,
  method: "HEAD" | "GET" | "DELETE",
  objectKey: string,
  now: Date,
  range?: string,
): Promise<Response> {
  const s = signing(env, objectKey, now);
  const emptyHash = await sha256Hex("");
  const signedHeaders = range
    ? "host;range;x-amz-content-sha256;x-amz-date"
    : "host;x-amz-content-sha256;x-amz-date";
  const canonicalHeaders = range
    ? `host:${s.url.host}\nrange:${range}\nx-amz-content-sha256:${emptyHash}\nx-amz-date:${s.amzDate}`
    : `host:${s.url.host}\nx-amz-content-sha256:${emptyHash}\nx-amz-date:${s.amzDate}`;
  const canonicalRequest = [
    method,
    s.url.pathname,
    "",
    canonicalHeaders,
    "",
    signedHeaders,
    emptyHash,
  ].join("\n");
  const authorization =
    `AWS4-HMAC-SHA256 Credential=${s.accessKey}/${s.scope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${await signature(s, canonicalRequest)}`;
  return fetchImpl(s.url.toString(), {
    method,
    headers: {
      authorization,
      "x-amz-content-sha256": emptyHash,
      "x-amz-date": s.amzDate,
      ...(range ? { range } : {}),
    },
  });
}
