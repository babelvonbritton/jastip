import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { createApp } from "../src/app";
import { resetRateLimits } from "../src/ratelimit";
import type { Sql } from "../src/db/types";
import type { Env } from "../src/env";
import { base64Url, sha256Hex } from "../src/crypto";

export const ORIGIN = "https://byshu.example";

export function testEnv(overrides: Partial<Env> = {}): Env {
  return {
    SYNC_ENABLED: "true",
    SUPER_ADMIN_EMAILS: "support@example.com,owner@example.com",
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-client-secret",
    DATABASE_URL: "postgres://fake",
    AWS_ENDPOINT_URL_S3: "https://s3.example.com",
    AWS_ACCESS_KEY_ID: "test-access-key",
    AWS_SECRET_ACCESS_KEY: "test-secret-key",
    AWS_REGION: "aws-ap-southeast-1",
    S3_BUCKET: "byshu-images",
    ID_BLOCK_SIZE: "1000",
    ...overrides,
  };
}

function pgliteSql(db: PGlite): Sql {
  const wrap = (q: { query: (t: string, p?: unknown[]) => Promise<{ rows: unknown[] }> }): Sql => ({
    async query<T>(text: string, params: unknown[] = []): Promise<T[]> {
      const res = await q.query(text, params as never[]);
      return res.rows as T[];
    },
    transaction: (fn) => db.transaction(async (tx) => fn(wrap(tx))),
  });
  return wrap(db);
}

let keyPair: CryptoKeyPair | null = null;
let publicJwk: (JsonWebKey & { kid: string }) | null = null;

async function googleKeys(): Promise<{ pair: CryptoKeyPair; jwk: JsonWebKey }> {
  if (!keyPair || !publicJwk) {
    keyPair = (await crypto.subtle.generateKey(
      { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
      true,
      ["sign", "verify"],
    )) as CryptoKeyPair;
    publicJwk = { ...((await crypto.subtle.exportKey("jwk", keyPair.publicKey)) as JsonWebKey), kid: "test-key" };
  }
  return { pair: keyPair, jwk: publicJwk };
}

async function signIdToken(email: string, now: Date, extra: Record<string, unknown> = {}): Promise<string> {
  const { pair } = await googleKeys();
  const enc = new TextEncoder();
  const header = base64Url(enc.encode(JSON.stringify({ alg: "RS256", kid: "test-key", typ: "JWT" })));
  const claims = base64Url(
    enc.encode(
      JSON.stringify({
        iss: "https://accounts.google.com",
        aud: "test-client-id",
        exp: Math.floor(now.getTime() / 1000) + 3600,
        email,
        email_verified: true,
        name: email.split("@")[0],
        ...extra,
      }),
    ),
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    pair.privateKey,
    enc.encode(`${header}.${claims}`),
  );
  return `${header}.${claims}.${base64Url(new Uint8Array(signature))}`;
}

export interface Harness {
  app: ReturnType<typeof createApp>;
  sql: Sql;
  env: Env;
  objects: Map<string, Uint8Array>;
  objectStore: { failDeletes: boolean; failGets: boolean; ranges: string[] };
  setNow(d: Date): void;
  login(email: string): Promise<string>;
  seedSession(email: string, role: string): Promise<string>;
  call(method: string, path: string, opts?: { cookie?: string; body?: unknown; csrf?: boolean; userAgent?: string }): Promise<Response>;
  push(cookie: string, deviceId: string, epoch: number, items: unknown[]): Promise<Response>;
  pull(cookie: string, since?: number): Promise<Record<string, unknown>>;
}

let sharedDb: PGlite | null = null;

export async function makeHarness(envOverrides: Partial<Env> = {}): Promise<Harness> {
  resetRateLimits();
  if (!sharedDb) {
    sharedDb = new PGlite();
    const { applyMigrations, loadMigrations } = await import(
      "../scripts/migrate.mjs"
    );
    const dir = new URL("../migrations/", import.meta.url).pathname;
    await applyMigrations(
      { query: (text: string, params?: unknown[]) => sharedDb!.query(text, params),
      exec: (sql: string) => sharedDb!.exec(sql) },
      loadMigrations(dir),
    );
  }
  const db = sharedDb;
  await db.exec(
    `TRUNCATE records, conflicts, mutations, id_counters, id_blocks, images,
              sessions, user_prefs, accounts, devices, audit_log RESTART IDENTITY;
     UPDATE sync_state SET epoch = 1;
     ALTER SEQUENCE server_seq_seq RESTART WITH 1;`,
  );
  const sql = pgliteSql(db);
  const env = testEnv(envOverrides);
  let currentNow = new Date("2026-12-21T00:00:00.000Z");

  const objects = new Map<string, Uint8Array>();
  const objectStore = { failDeletes: false, failGets: false, ranges: [] as string[] };
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("https://s3.example.com/")) {
      const key = new URL(url).pathname.replace(/^\/byshu-images\//, "");
      const method = init?.method ?? "GET";
      if (method === "DELETE") {
        if (objectStore.failDeletes) return new Response(null, { status: 500 });
        objects.delete(key);
        return new Response(null, { status: 204 });
      }
      if (method === "GET" && objectStore.failGets) {
        return new Response(null, { status: 500 });
      }
      const stored = objects.get(key);
      if (!stored) return new Response(null, { status: 404 });
      const range = new Headers(init?.headers).get("range");
      if (method === "GET" && range) {
        objectStore.ranges.push(range);
        const match = /^bytes=(\d+)-(\d+)$/.exec(range);
        if (!match || Number(match[1]) >= stored.byteLength) {
          return new Response(null, { status: 416 });
        }
        const slice = stored.slice(Number(match[1]), Number(match[2]) + 1);
        return new Response(slice, {
          status: 206,
          headers: { "content-length": String(slice.byteLength) },
        });
      }
      return new Response(method === "HEAD" ? null : stored.slice(), {
        status: 200,
        headers: { "content-length": String(stored.byteLength) },
      });
    }
    if (url.includes("oauth2/v3/certs")) {
      const { jwk } = await googleKeys();
      return Response.json({ keys: [jwk] });
    }
    if (url.includes("oauth2.googleapis.com/token")) {
      const params = new URLSearchParams(String(init?.body ?? ""));
      const email = params.get("code") ?? "";
      if (email.startsWith("fail:")) {
        return Response.json(
          { error: email.slice(5) },
          { status: 400 },
        );
      }
      return Response.json({ id_token: await signIdToken(email, currentNow) });
    }
    throw new Error(`unexpected fetch ${url}`);
  }) as typeof fetch;

  const app = createApp({ env, sql, fetchImpl, now: () => currentNow });

  const call: Harness["call"] = (method, path, opts = {}) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          ...(opts.cookie ? { cookie: opts.cookie } : {}),
          ...(opts.csrf === false ? {} : { "x-byshu-client": "1" }),
          ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
          ...(opts.userAgent ? { "user-agent": opts.userAgent } : {}),
        },
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      }),
    );

  return {
    app,
    sql,
    env,
    objects,
    objectStore,
    setNow(d) {
      currentNow = d;
    },
    async login(email) {
      const start = await call("GET", "/api/auth/login");
      const oauthCookie = (start.headers.get("set-cookie") ?? "").split(";")[0];
      const location = new URL(start.headers.get("location") ?? "");
      const state = location.searchParams.get("state");
      const cb = await call("GET", `/api/auth/callback?code=${encodeURIComponent(email)}&state=${state}`, {
        cookie: oauthCookie,
      });
      if (cb.status !== 302) throw new Error(`login failed ${cb.status} ${await cb.text()}`);
      return (cb.headers.get("set-cookie") ?? "").split(";")[0];
    },
    async seedSession(email, role) {
      await sql.query(
        `INSERT INTO accounts (email, role) VALUES ($1,$2)
         ON CONFLICT (email) DO UPDATE SET role = EXCLUDED.role`,
        [email, role],
      );
      const token = `seed-${email}-${Math.random()}`;
      await sql.query(
        `INSERT INTO sessions (token_hash, email, expires_at, absolute_expires_at)
         VALUES ($1,$2,$3,$4)`,
        [
          await sha256Hex(token),
          email,
          new Date(currentNow.getTime() + 30 * 24 * 3600_000).toISOString(),
          new Date(currentNow.getTime() + 90 * 24 * 3600_000).toISOString(),
        ],
      );
      return `byshu_session=${token}`;
    },
    call,
    push(cookie, deviceId, epoch, items) {
      return call("POST", "/api/sync/push", { cookie, body: { device_id: deviceId, epoch, items } });
    },
    async pull(cookie, since = 0) {
      const res = await call("GET", `/api/sync/pull?since=${since}`, { cookie });
      if (res.status !== 200) throw new Error(`pull failed ${res.status} ${await res.text()}`);
      return (await res.json()) as Record<string, unknown>;
    },
  };
}

let mutationCounter = 0;
export function item(partial: Record<string, unknown> = {}): Record<string, unknown> {
  mutationCounter += 1;
  return {
    client_mutation_id: `mut-${mutationCounter}`,
    kind: "order",
    id: 1,
    base_rev: 0,
    updated_at: "2026-12-21T00:00:00.000Z",
    deleted: false,
    payload: { id: 1, code: "AAA" },
    ...partial,
  };
}

// Parses a response JSON body for assertions.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function jsonOf(res: Response): Promise<any> {
  return res.json();
}
