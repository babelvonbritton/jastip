# Deploy checklist — ByShu sync Worker (Rein runs this)

Nothing here is automated and nothing deploys until Rein walks this
list. The live website is untouched by every step until the route is
attached, and even then `SYNC_ENABLED=false` keeps sync dormant.

## Running this on Windows / VS Code

Yes — every command below runs in the VS Code integrated terminal on
Windows. Requirements: Node.js **22 or later** (check `node -v`; the
migration runner's Neon `Pool` needs Node 22's built-in WebSocket)
and Git installed. First `git pull`
so `worker/` exists locally, then `cd worker` and `npm install` once.
Commands are identical except environment variables: the bash form
`DATABASE_URL='...' npm run migrate` does not work in PowerShell;
use `$env:DATABASE_URL='...'; npm run migrate` there (or Git Bash,
where the bash form works as written). `npx wrangler ...` is the same
everywhere; `wrangler login` opens the browser for Cloudflare sign-in.

## 0. Prerequisites already prepared by Rein

- Neon account (Shu's), project in Singapore, Object Storage enabled.
  Env values held by Rein: `DATABASE_URL`, `DATABASE_URL_POOLED`,
  `AWS_ENDPOINT_URL_S3`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`,
  `AWS_REGION`, `S3_BUCKET` (Realtime vars unused by design).
- Google OAuth client (Web application), consent screen External +
  published, scopes openid/email/profile, JS origin + redirect URI
  (`/api/auth/callback`) set. Client ID already in `wrangler.toml`;
  client secret held by Rein.
- Super admins seeded in `wrangler.toml`: Shu's and Rein's Gmail
  addresses (cannot be demoted/removed via API).

## 1. Database migrations

Versioned migrations, Ergane-style. From your own shell, with the
**direct** connection string (not pooled) in your environment only:

```bash
cd worker
DATABASE_URL='<direct connection string>' npm run migrate
```

PowerShell: `$env:DATABASE_URL='<direct connection string>'; npm run migrate`
Afterwards clear it from the shell: `$env:DATABASE_URL=$null`
(Git Bash: `unset DATABASE_URL`).

Applies pending `migrations/*.sql` in order (0001 schema, 0002
per-account preferences), each in a transaction,
and records them in `schema_migrations`. Safe to re-run; already
applied migrations are skipped. Future schema changes add the next
numbered file, never edit an applied one.

## 2. Worker secrets (values never enter git or chat)

```bash
cd worker
npx wrangler login
npx wrangler secret put DATABASE_URL          # value = DATABASE_URL_POOLED
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put AWS_ACCESS_KEY_ID
npx wrangler secret put AWS_SECRET_ACCESS_KEY
```

Exactly these four secrets — there is no `DATABASE_URL_POOLED` secret;
the pooled string is stored under the name `DATABASE_URL`, and the
direct string is used only for the migration step above. On the very
first `secret put`, Wrangler will say the Worker does not exist yet
and offer to create it to hold the secret — answer yes; the real
deploy in step 4 replaces that placeholder.

## 3. Non-secret vars in wrangler.toml

Already filled by Rein 2026-12-21: `AWS_ENDPOINT_URL_S3`,
`AWS_REGION` (ap-southeast-1, Singapore), `S3_BUCKET` (uploads).
Keep `SYNC_ENABLED = "false"` for the first deploy.

## 4. First deploy, dormant

```bash
npx wrangler deploy
```

Attach the route in the Cloudflare dashboard (or uncomment `routes`
in wrangler.toml): the ByShu custom domain, path `/api/*`.
Smoke checks with the flag still off:

- `GET /api/config` → `{"enabled":false,"version":1}`
- `POST /api/sync/push` → 503 `sync_disabled`
- Website itself behaves exactly as before (no login wall, no new UI).

## 5. Enable and smoke-test with real services

Set `SYNC_ENABLED = "true"`, deploy again, then verify the two
Stage-0 unknowns that local tests cannot prove:

1. **Neon Object Storage presigned URL from a browser**: log in,
   request `POST /api/images/presign`, PUT a small file to the
   returned URL from the browser origin, then GET it back via
   `/api/images/:hash/url`. Watch for CORS or endpoint-format
   surprises (path-style `{endpoint}/{bucket}/{key}` is assumed).
2. **Session cookie in the installed PWA**: open `/api/auth/login`
   from the installed app on Shu's phone (and Rein's), complete
   Google sign-in, confirm `/api/auth/me` stays 200 across app
   restarts and the cookie survives.

Also confirm: non-allowlisted Google account gets 403; read-only
account can pull but push returns 403; cron trigger appears in the
dashboard (daily purge).

Note (Rein, 2026-12-21): `SYNC_ENABLED=true` only arms the server.
Each device has its own "Sinkronisasi cloud" switch in Pengaturan,
**off by default**; the database stays empty (apart from account
access seed rows) until the user turns the switch on themselves,
which triggers Google login and the initial push of local data.

## 6. Rollback

Set `SYNC_ENABLED = "false"` and deploy, or detach the `/api/*`
route. The website returns to pure local-first; local data never
depended on the server. Deleting the Worker + Neon project removes
the prototype entirely.
