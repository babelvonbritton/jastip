# Jastip Invoice Pro

Aplikasi pencatatan pesanan dan invoice untuk jasa titip (jastip) dari Jepang.
Rebuild dari aplikasi single-file HTML menjadi Next.js, dengan data tersimpan
lokal di browser (IndexedDB). Lisensi MIT, © 2026 Alzam A.

## Menjalankan

```sh
npm install
npm run dev     # http://localhost:3000/jastip
npm run build   # static export ke out/
npm run typecheck
npm test        # unit test (vitest)
```

Node 20 atau lebih baru.

## Deploy

GitHub Actions (`.github/workflows/deploy.yml`) membangun dan deploy ke
GitHub Pages pada setiap push ke `main`. Alamat live:
`https://babelvonbritton.github.io/jastip/`. Tidak ada custom domain, tidak
ada server, tidak ada secret.

Untuk mengaktifkan Pages di repo: Settings → Pages → Build and deployment →
Source: GitHub Actions.

## Format backup (kontrak impor dari aplikasi lama)

Backup dari aplikasi single-file (v18.16.9) adalah file ZIP dengan satu
entri `backup.json`, dikompresi DEFLATE level 9, bernama
`Jastip_Backup[_TanpaFoto]_YYYYMMDD_HHMMSS.zip`. Isi `backup.json` adalah
objek database utuh: `orders` (gambar `img` dan `payments[].proofImg`
disisipkan sebagai data URL), `products`, `trash`, beserta `invoices`,
`buyers`, `folders`, dan `settings`.

Aplikasi ini harus bisa mengimpor backup tersebut (`src/lib/backup/legacy.ts`).
Jalur salin-tempel juga dipertahankan: ZIP yang sama sebagai teks base64,
dengan impor yang menerima teks base64 ZIP atau JSON mentah.

## Struktur modul

Tiap layar aplikasi lama punya modulnya sendiri di `src/features/`, dengan
peta port di `README.md` masing-masing: `orders`, `invoices`, `buyers`,
`products`, `omzet`, `settings`, `trash`, `archive`, `backup`,
`calculator`. Logika murni (rumus uang, format backup) tinggal di
`src/lib`, terpisah dari penulisan database dan UI. Akses data lewat
interface repository di `src/lib/db/repositories.ts` dengan client Dexie
yang disuntikkan, bukan lewat instance global.

Kontrol form: tidak ada `select`, `date`, atau `time` native di mana pun.
Dropdown lewat `src/components/Select.tsx`, tanggal lewat
`src/components/DatePicker.tsx`, jam lewat `src/components/TimePicker.tsx`.

## Status

v0.1.0 adalah scaffold: shell aplikasi, database IndexedDB, dan modul
backup/restore format lama. Pesanan, invoice, dan fitur lainnya menyusul
dan ditandai "Segera hadir" di halaman utama.
