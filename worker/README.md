# ByShu sync Worker (Tahap 0 prototype)

Cloudflare Worker API for ByShu per-record cloud sync: Google OAuth,
opaque session cookie, roles, push/pull delta sync against Neon
Postgres, image presigned URLs against Neon Object Storage, conflict
copies, account management, daily retention purge.

Design authority lives outside this folder:
`~/workspace/proactivity/jastip-cloud-sync/` (design + stage plan).
Deployed dormant by Rein 2026-12-21 (`SYNC_ENABLED=false` until he
flips it for real login tests). Deploy steps: `DEPLOY_CHECKLIST.md`.
Stage record: `STAGE_LOG.md`.

## Architecture

- `src/index.ts` — Worker entry; answers `/api/config` dormant without
  touching Neon when sync is disabled.
- `src/app.ts` — hand-rolled router + endpoint handlers; `createApp(deps)`
  is the test seam (PGlite + fake Google in tests, Neon in production).
- `src/auth/` — Google ID-token verification (JWKS, RS256), opaque
  sessions (30d sliding / 90d absolute, hashed at rest, instant revoke).
- `src/sync/` — push (atomic rev check, idempotent mutations, LWW by
  clamped `updatedAt`, loser stored as conflict copy), pull (one
  `server_seq` cursor across records + conflicts), ID block allocation.
- `src/s3.ts` — SigV4 presigned PUT/GET for Neon Object Storage.
- `src/purge.ts` — retention cron (trash payload 7d, tombstone stub
  90d, conflicts 30d, expired sessions, mutation dedupe 30d).
- `migrations/` — versioned SQL migrations (Ergane-style), applied by
  `npm run migrate` with `DATABASE_URL` (direct) in the shell env;
  applied names tracked in `schema_migrations`. Never edit a migration
  that has run anywhere; add the next numbered file.

Attribution in API responses is a short display name (`*_name`, Google
profile name with email local-part fallback) for UI name chips; emails
stay server-side (audit log keeps them for accountability).

## Endpoints

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/api/config` | public | `{enabled, version}` feature flag |
| GET | `/api/auth/login` | public | 302 to Google (state + PKCE) |
| GET | `/api/auth/callback` | public | code exchange, allowlist, session cookie |
| POST | `/api/auth/logout` | user | revoke session |
| GET | `/api/auth/me` | user | email, role, display name, avatar |
| GET | `/api/prefs` | user | own profile preferences |
| PUT | `/api/prefs` | user | save own profile preferences (read-only too) |
| POST | `/api/sync/push` | full | batch push, per-item results |
| GET | `/api/sync/pull?since=&limit=` | user | delta records + conflicts |
| POST | `/api/sync/epoch` | full | restore/wipe: new epoch, dataset cleared |
| POST | `/api/sync/id-blocks` | full | allocate numeric ID block per kind |
| POST | `/api/images/presign` | full | presigned PUT (or `exists:true`) |
| GET | `/api/images/:hash/url` | user | presigned GET |
| GET | `/api/conflicts?unresolved=1` | user | conflict copies with name chips |
| POST | `/api/conflicts/:id/resolve` | full | `apply` (resurrect loser) or `dismiss` |
| GET | `/api/admin/accounts` | super | list accounts |
| POST | `/api/admin/accounts` | super | add account (full_access / read_only) |
| PATCH | `/api/admin/accounts` | super | change role |
| DELETE | `/api/admin/accounts` | super | remove account, revoke sessions |
| GET | `/api/admin/audit` | super | audit trail with name chips |

Mutations require header `x-byshu-client: 1` (CSRF guard) plus the
session cookie. Read-only role: pull/view/download only; push,
presign-upload, resolve, and admin return 403.

Record kinds: `order`, `buyer`, `product`, `invoice`, `folder`,
`settings` (singleton id 1). ID-block kinds add `invoice_no`.
Trash is `deleted=true` on the record itself (tombstone), not a kind.

## Local verification

```bash
npm install
npm run typecheck
npm test
npx wrangler deploy --dry-run   # bundle check only, deploys nothing
```
