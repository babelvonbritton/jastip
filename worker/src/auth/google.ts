import { base64Url } from "../crypto";

export interface GoogleIdentity {
  email: string;
  name?: string;
  picture?: string;
}

const JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
let jwksCache: { keys: JsonWebKey[]; fetchedAt: number } | null = null;

function decodeSegment(segment: string): Record<string, unknown> {
  const padded = segment.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(segment.length / 4) * 4, "=");
  return JSON.parse(atob(padded)) as Record<string, unknown>;
}

async function fetchJwks(fetchImpl: typeof fetch, now: Date): Promise<JsonWebKey[]> {
  if (jwksCache && now.getTime() - jwksCache.fetchedAt < 3600_000) return jwksCache.keys;
  const res = await fetchImpl(JWKS_URL);
  if (!res.ok) throw new Error("jwks_fetch_failed");
  const body = (await res.json()) as { keys: JsonWebKey[] };
  jwksCache = { keys: body.keys, fetchedAt: now.getTime() };
  return body.keys;
}

// Verifies a Google ID token end to end: RS256 signature against
// Google's JWKS, issuer, audience, expiry, and verified email.
export async function verifyIdToken(
  idToken: string,
  clientId: string,
  fetchImpl: typeof fetch,
  now: Date,
): Promise<GoogleIdentity> {
  const parts = idToken.split(".");
  if (parts.length !== 3) throw new Error("bad_token");
  const header = decodeSegment(parts[0]);
  const claims = decodeSegment(parts[1]);
  if (header.alg !== "RS256") throw new Error("bad_alg");
  const keys = await fetchJwks(fetchImpl, now);
  const jwk = keys.find((k) => (k as { kid?: string }).kid === header.kid);
  if (!jwk) throw new Error("unknown_kid");
  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const signature = Uint8Array.from(
    atob(parts[2].replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(parts[2].length / 4) * 4, "=")),
    (c) => c.charCodeAt(0),
  );
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    signature as BufferSource,
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  );
  if (!valid) throw new Error("bad_signature");
  const iss = claims.iss;
  if (iss !== "https://accounts.google.com" && iss !== "accounts.google.com") throw new Error("bad_iss");
  if (claims.aud !== clientId) throw new Error("bad_aud");
  if (typeof claims.exp !== "number" || claims.exp * 1000 <= now.getTime()) throw new Error("expired");
  if (claims.email_verified !== true && claims.email_verified !== "true") throw new Error("email_unverified");
  const email = typeof claims.email === "string" ? claims.email.toLowerCase() : "";
  if (!email) throw new Error("no_email");
  return {
    email,
    name: typeof claims.name === "string" ? claims.name : undefined,
    picture: typeof claims.picture === "string" ? claims.picture : undefined,
  };
}

// Builds the Google authorization URL with state + PKCE (S256).
export async function googleAuthUrl(opts: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeVerifier: string;
}): Promise<string> {
  const challenge = base64Url(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(opts.codeVerifier))),
  );
  const params = new URLSearchParams({
    client_id: opts.clientId,
    redirect_uri: opts.redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state: opts.state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

// Exchanges an authorization code for tokens; only the ID token is
// used, Google tokens are never stored.
export async function exchangeCode(opts: {
  code: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  codeVerifier: string;
  fetchImpl: typeof fetch;
}): Promise<string> {
  const res = await opts.fetchImpl("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: opts.code,
      client_id: opts.clientId,
      client_secret: opts.clientSecret,
      redirect_uri: opts.redirectUri,
      grant_type: "authorization_code",
      code_verifier: opts.codeVerifier,
    }).toString(),
  });
  const body = (await res.json().catch(() => ({}))) as {
    id_token?: string;
    error?: string;
  };
  if (!res.ok) {
    const googleError =
      typeof body.error === "string" && /^[a-z_]+$/.test(body.error)
        ? body.error
        : "unknown";
    throw new Error(`token_exchange_failed:${googleError}`);
  }
  if (!body.id_token) throw new Error("no_id_token");
  return body.id_token;
}
