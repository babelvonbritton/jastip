import { hmacSha256, sha256Hex } from "./crypto";
import type { Env } from "./env";

function hex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Signs an S3 SigV4 presigned URL (query-string auth) so the browser
// uploads/downloads image bytes directly against Neon Object Storage.
export async function presignS3(
  env: Env,
  method: "PUT" | "GET",
  objectKey: string,
  expiresSeconds: number,
  now: Date,
): Promise<string> {
  const endpoint = (env.AWS_ENDPOINT_URL_S3 ?? "").replace(/\/$/, "");
  const region = env.AWS_REGION ?? "aws-ap-southeast-1";
  const bucket = env.S3_BUCKET ?? "";
  const accessKey = env.AWS_ACCESS_KEY_ID ?? "";
  const secret = env.AWS_SECRET_ACCESS_KEY ?? "";
  const url = new URL(`${endpoint}/${bucket}/${objectKey}`);
  const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const dateStamp = amzDate.slice(0, 8);
  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  url.searchParams.set("X-Amz-Algorithm", "AWS4-HMAC-SHA256");
  url.searchParams.set("X-Amz-Credential", `${accessKey}/${scope}`);
  url.searchParams.set("X-Amz-Date", amzDate);
  url.searchParams.set("X-Amz-Expires", String(expiresSeconds));
  url.searchParams.set("X-Amz-SignedHeaders", "host");
  const canonicalRequest = [
    method,
    url.pathname,
    [...url.searchParams.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join("&"),
    `host:${url.host}`,
    "",
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, await sha256Hex(canonicalRequest)].join("\n");
  const enc = new TextEncoder();
  let key = await hmacSha256(enc.encode(`AWS4${secret}`), dateStamp);
  key = await hmacSha256(key, region);
  key = await hmacSha256(key, "s3");
  key = await hmacSha256(key, "aws4_request");
  const signature = hex(await hmacSha256(key, stringToSign));
  url.searchParams.set("X-Amz-Signature", signature);
  return url.toString();
}
