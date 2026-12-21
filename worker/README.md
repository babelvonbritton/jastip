# Sync Worker

Cloudflare Worker API untuk sinkronisasi cloud opsional: login Google
OAuth, sesi cookie, role (super admin / full access / read-only),
push/pull delta sync ke Neon Postgres, presigned URL gambar ke Neon
Object Storage, conflict copies, dan purge retensi harian (cron).

Sync nonaktif secara default: Worker hanya aktif bila
`SYNC_ENABLED=true` dan semua secret/var wajib terisi; selain itu
`/api/config` menjawab nonaktif tanpa menyentuh database. Route
`/api/*` pada domain situs dipasang saat deploy; nama domain tidak
disimpan di repo.

## Commands

```bash
npm install
npm run typecheck
npm test
npm run dev        # wrangler dev
npm run migrate    # terapkan migrations/*.sql yang belum jalan
npm run deploy     # wrangler deploy
```

`npm run migrate` membaca `DATABASE_URL` (connection string direct,
bukan pooled) dari environment shell dan mencatat migrasi yang sudah
diterapkan di tabel `schema_migrations`. Aman dijalankan ulang.
Migrasi yang sudah pernah diterapkan tidak boleh diubah; perubahan
skema berikutnya memakai file bernomor selanjutnya.

## Environment

Vars di `wrangler.toml`: `SYNC_ENABLED`, `SUPER_ADMIN_EMAILS`,
`GOOGLE_CLIENT_ID`, `AWS_ENDPOINT_URL_S3`, `AWS_REGION`, `S3_BUCKET`,
`ID_BLOCK_SIZE`.

Secrets (via `wrangler secret put`, tidak pernah masuk repo):
`DATABASE_URL` (connection string pooled), `GOOGLE_CLIENT_SECRET`,
`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`.
