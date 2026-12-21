# Pengaturan

Pengaturan toko (nama, kurs, logo), mode gelap, kapasitas penyimpanan,
export data, dan zona bahaya — plus Kebijakan Privasi + Syarat &
Ketentuan (halaman baru, tidak ada di aplikasi lama).

Pengaturan tersimpan di store `meta` lewat `OrdersStore.saveSettings` /
`saveLogo` (`meta.settings` + `meta.logoData`).

Jangkar lama: `goScreen('settings')`, layar `screen-settings`,
`Storage.saveMeta()`, `Storage.getStorageInfo()`,
`DataManager.exportCSV`, `DataManager.clearAllData` /
`_doDeleteAll`, `saveProfileSettings`.

Status: diport di v0.8.0.

## Yang diport (v0.8.0)

- Stat cepat (Pesanan / Invoice / Pelanggan / Produk) dari hitungan
  Dexie penuh (`store.counts()` — bukan daftar Beranda yang
  dipangkas 6 bulan).
- Mode Gelap — DIBANGUN ULANG, bukan porting palet gelap lama.
  Palet gelap lama (`[data-theme="dark"]`: maroon → oranye terang
  #f97316, chip dibalik, background navy dingin #111827) dinilai
  Rein "sangat absurd dan tidak enak secara UI/UX". Tema gelap
  rebuild: permukaan stone hangat (#1c1917 / #292524), maroon tetap
  maroon (#9a3412 untuk permukaan, #fdba74 hanya untuk teks aksen),
  chip pucat menjadi shade 900/950 dengan teks terang (tidak
  dibalik). Nilai lengkap + alasan ada di `html.dark` di
  `src/app/globals.css` dan di STAGE_LOG v0.8.0. Toggle tersimpan di
  `meta.settings.darkMode`, diterapkan saat load (efek di
  BerandaShell) + cermin localStorage `jastip_dark` untuk first
  paint (script inline di `layout.tsx`).
- Info Toko: logo (kompres 400px / 0.9, cap 4MB — `compressImage`),
  Nama Toko, WhatsApp, Kota, Tagline; pola lama: dirty-dot + tombol
  Simpan (disabled sampai ada perubahan) + flash "Tersimpan" (2 dtk).
  Profil dipakai kertas invoice (`InvoicePreview` membaca
  `meta.settings` + `meta.logoData`).
- Kapasitas Cloud (v1.6.1): hanya tampil saat sinkronisasi cloud
  tersambung; angka asli dari `GET /api/usage` (database Neon vs
  1 GB, foto vs 5 GB paket Neon Free). Mati/logout = kartu tidak ada,
  nol panggilan /api.
- Kurs Default: Kurs Jual + Kurs Beli Default, auto-save (debounce
  300ms — aplikasi lama menyimpan tiap keystroke; debounce supaya
  nilai setengah ketik tidak sempat jadi default baru), Selisih Kurs
  (jual − beli, mis. "+Rp5 / ¥").
- Backup & Restore (v0.9.0, Export ZIP ditambah v0.10.0): Export ZIP
  (tombol di atas Export CSV; ekspor ZIP legacy yang sama seperti
  bilah backup Beranda — `store.exportZip()` + `markBackedUp()`),
  Export CSV (format 20 kolom lama, `buildFullCsv` di
  `src/lib/orders/csv.ts`). Pulihkan dari ZIP: pilih file .zip → tabel
  perbandingan (isi backup vs data sekarang vs yang akan ditambah
  saat Gabung) → Gabungkan Data (semantik aplikasi lama: id yang
  sudah ada dilewati, yang baru dapat id segar + referensi di-remap)
  atau Ganti Semua Data (konfirmasi kedua; pengaturan + kurs +
  logo dipertahankan; tidak ada data demo yang dikembalikan). Salin Backup (Teks)
  DIHAPUS di v0.9.0 (Rein) — tidak ada lagi jalur impor teks.
  Logika di `src/lib/backup/restore.ts`, UI `RestoreSection.tsx`.
- Zona bahaya: konfirmasi ganda (lama: `clearAllData`); hapus
  PERMANEN (bukan ke Sampah) — pesanan/invoice/pembeli/produk/foto/
  sampah, id direset ke 1; pengaturan toko + kurs + logo + ops
  TIDAK ikut terhapus. "Backup & Lanjut Hapus" mengekspor ZIP dulu.
  Setelah wipe, `load()` tidak mengembalikan apa pun — tidak ada data
  demo yang di-seed; database kosong sampai pengguna menambah data baru.
- Informasi Aplikasi: Versi (dari `package.json`), IDB Schema
  (ditampilkan sebagai versi schema Dexie, v12 — bukan versi IDB
  mentah 120; Dexie mengalikan versi yang dideklarasikan ×10 saat
  membuka IndexedDB), Data di Memori (hitungan penuh),
  "© {tahun} Alzam A. Hak cipta dilindungi." Baris "Dibuat oleh
  Rein Arzenia" DIHAPUS di v0.9.0 (Rein).
- Log Error (v0.9.0): log error tahan lama di IndexedDB (retensi
  7 hari, maks 250, auto-purge tiap tulis) — kode + operasi + nama
  error saja, tanpa teks personal. `src/lib/errors/` +
  `ErrorLogSection.tsx`.

## Yang TIDAK diport di slice ini (nanti)

- Kartu Arsip ("Pesanan berusia lebih dari 1 tahun...") dan kartu
  bersih-bersih foto ("Foto... lebih dari 6 bulan...") → slice Arsip.
- Kartu cek integritas ("Cek Integritas Data") → belum dijadwalkan.
- Tabel `folders` tidak ikut dihapus saat wipe: tidak ada repository
  untuknya dan tidak ada yang pernah menulis ke tabel itu di rebuild
  (export selalu menulis `folders: []`).
