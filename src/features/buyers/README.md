# Pembeli

Data pembeli (nama, kota, kontak) tinggal di store `buyers` (keyPath
`id`). Di aplikasi lama, pembeli tercatat dari pesanan dan dipakai untuk
mengelompokkan invoice.

Jangkar lama: store `buyers`, `#customers-main-view` (L1634),
`BuyerManager.renderCustomersTab` (L10184), `saveBuyer` (L9983),
`deleteBuyer` (L10115), `openCustomerProfile` (L10291) di v18.16.9.

Status: diport di v0.6.0.

- `CustomersView.tsx` — daftar: search (nama / CUST-...), bar A-Z
  (`#` = semua), sort A-Z `localeCompare('id')`, PAGE_SIZE 20 + sentinel,
  kartu dengan badge "N Pesanan" / "N Invoice" (dihitung dari data Dexie
  penuh, bukan daftar 6 bulan), blok Riwayat Perubahan (3 terbaru),
  aksi + Pesanan / Edit Profil / Hapus. Klik kartu → profil.
- `BuyerModal.tsx` — tambah/edit: Nama (wajib, cek duplikat live),
  Kota, WhatsApp, Catatan. Simpan lewat `store.saveBuyer` (custId
  `CUST-YYYYMMDD-NNN`, changeLog per field yang berubah, perubahan nama
  dipropagasi ke pesanan & invoice).
- `CustomerProfile.tsx` — profil read-only: chip Total Belanja /
  Sudah Dibayar / Sisa Tagihan (komponen `Chip` yang sama dengan Omzet),
  tab Pesanan / Invoice / Pembayaran, tombol Chat WA (`wa.me`).
- `buyers.ts` — helper murni: filter A-Z, hitung badge, total profil,
  format tanggal changeLog (`dd Mon yy HH.mm`, pemisah titik seperti
  aplikasi lama), tautan WA.
- Hapus = pindah ke Sampah (kind `buyer`, 7 hari); pesanan tidak ikut
  terhapus. Peringatan pesanan aktif bila ada pesanan belum DELIVERED.
