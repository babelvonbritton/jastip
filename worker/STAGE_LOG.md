# ByShu cloud sync — Worker API stage log (Tahap 0 prototype)

## Decisions recorded before scaffolding
- Stack: TypeScript on Cloudflare Workers (hand-rolled router, no framework),
  Neon Postgres via `@neondatabase/serverless` (Pool, WebSocket), Neon Object
  Storage (S3-compatible, presigned URLs signed in-Worker), Google OAuth
  authorization-code flow verified in-Worker. Tests: vitest + PGlite
  (real Postgres SQL in-process) behind the same repository interface.
- Deployment route: Cloudflare Worker on route `/api/*` of the ByShu custom
  domain (same-origin, first-party session cookie). The domain name is never
  written in this repo. Deployed dormant only after Rein sets secrets; committed to main
  2026-12-21 on Rein's word (push triggers an identical site redeploy).
- Credentials: Worker secrets set by Rein only (`wrangler secret put`), never
  in chat, never in this repo. `wrangler.toml` carries non-secret vars; S3 endpoint/region/bucket
  filled from Rein's Neon project 2026-12-21. Secret names: `DATABASE_URL`, `GOOGLE_CLIENT_SECRET`,
  `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`. Non-secret vars:
  `SYNC_ENABLED`, `SUPER_ADMIN_EMAILS`, `GOOGLE_CLIENT_ID`,
  `AWS_ENDPOINT_URL_S3`, `AWS_REGION`, `S3_BUCKET`, `ID_BLOCK_SIZE`.
- Services in scope: Neon Postgres (Shu's account, Singapore), Neon Object
  Storage, Google OAuth (openid/email/profile), Cloudflare Workers + Cron
  Triggers.
- Explicitly out of scope: Cloudflare R2 (payment method + auto-charge),
  Redis, Neon Realtime, Neon Auth / Data API, Neon Functions, Vercel.
- Design authority: `~/workspace/proactivity/jastip-cloud-sync/`
  (`rancangan-sync-neon.md` + addenda, `rencana-bangun-sync-neon.md`).
  Locked decisions: per-record sync, local-first client, opaque session
  cookie (30d sliding / 90d absolute), roles super_admin / full_access /
  read_only (view + export only), LWW by clamped `updatedAt` with 30-day
  conflict copies, dormant feature flag, app-level retention
  (trash payload 7d, tombstone stub 90d, conflicts 30d).

## Stages
| Stage | Status | Result |
|---|---|---|
| scaffold | done | `worker/` folder created inside the jastip repo; nothing outside `worker/` touched. |
| install | done | `npm install` exit 0, 147 packages (neon serverless, pglite, vitest, wrangler, workers-types, typescript). |
| schema | done | `migrations/0001_init.sql` (versioned, Ergane-style; runner `scripts/migrate.mjs`): records, conflicts, mutations, id_counters/id_blocks, images, accounts, sessions, devices, audit_log, sync_state(epoch); pull/conflict indexes; idempotent. |
| worker source | done | Small modules: app router, auth (Google JWKS verify, opaque sessions), sync push/pull/ids, S3 SigV4 presign, purge cron. Neon Pool adapter behind `Sql` interface; PGlite in tests. Non-secret config from Rein in wrangler.toml (super-admin emails: Shu + Rein; Google client ID). Attribution = display-name chips, emails server-side only. |
| typecheck | done | `tsc --noEmit` exit 0. |
| tests | done | vitest 28/28 pass (3 files), exit 0. Covers flag dormancy, OAuth allowlist, session revoke/sliding/absolute, read-only 403, push/pull, idempotent dedupe, epoch 409, LWW conflicts + apply-resurrect, clock clamp, ID blocks, presign dedupe, role change next-request, audit name chips, purge retention windows. One real bug caught: first ID block started at 0, fixed. |
| docs (README, deploy checklist) | done | README endpoints/architecture; DEPLOY_CHECKLIST ordered for Rein. `wrangler deploy --dry-run` exit 0 (bundle check only, nothing deployed). |
| deploy | NOT in Tahap 0 | Rein deploys via DEPLOY_CHECKLIST.md after review. |
| live smoke (presigned URL from browser, PWA session cookie) | unproven | Needs real Neon/Google/Cloudflare secrets; see DEPLOY_CHECKLIST.md. A passing local suite is not a working login. |
