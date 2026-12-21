# ByShu - JP

Aplikasi pencatatan pesanan dan invoice untuk jasa titip (jastip) dari
Jepang. Data tersimpan lokal di browser (IndexedDB); sinkronisasi cloud
opsional tersedia lewat Worker di `worker/`.

![Beranda — daftar pesanan](docs/screenshots/beranda.png)

![Invoice — daftar invoice](docs/screenshots/invoice.png)

![Omzet — profit dan operasional](docs/screenshots/omzet.png)

![Kalkulator — hitung gabungan tagihan](docs/screenshots/kalkulator.png)

## Stack

Next.js 16 (static export) + React 19 + TypeScript + Tailwind CSS 4,
Dexie/IndexedDB, PWA. Cloud sync: Cloudflare Worker + Neon Postgres
(lihat `worker/README.md`).

## Development

```bash
npm install
npm run dev        # http://localhost:3000
npm test
npm run typecheck
npm run build      # static export ke out/
```

## Deploy

Push ke `main` menjalankan workflow GitHub Actions yang membangun dan
mendeploy situs ke GitHub Pages. Worker dideploy terpisah:

```bash
cd worker
npm run migrate    # DATABASE_URL (direct) di environment shell
npm run deploy
```

Lisensi proprietary, © 2026 Alzam A. Lihat `LICENSE`.
