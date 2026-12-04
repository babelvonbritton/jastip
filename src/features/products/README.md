# Produk

Katalog produk titipan (kode, harga jual, harga beli, berat, kurs
jual, catatan, foto) tinggal di store `products` (keyPath `id`). Di
aplikasi lama, produk tercatat dari pesanan dan dipakai untuk
mengisi form pesanan (Pesan Ulang) serta autocomplete kode.

Jangkar lama: store `products`, `#products-main-view` (L1628),
`ProductManager.renderProductsView` (L5153), `saveProduct` (L5290),
`deleteProduct` (L5339), `reorderProduct` (L5362),
`setProdCurrency` (L5135), `prefillProductPurchasePrice` (L14806)
di v18.16.9.

Status: diport di v0.7.0.

- `ProductsView.tsx` — daftar: search (kode / nama, 180ms debounce),
  sort by code `localeCompare`, PAGE_SIZE 20 + sentinel, kartu dengan
  thumb foto lazy (key `prod-<id>`, lightbox saat diketuk), meta
  `Rp{price} · Modal {Rp cost / —} · {weight}g · {n} pesanan`
  (badge dihitung dari data Dexie penuh, bukan daftar 6 bulan), aksi
  Pesan Ulang / Hapus. Klik kartu → edit.
- `ProductModal.tsx` — tambah/edit: Kode Produk (wajib, toast "Isi
  kode produk!"), Harga Jual dengan switch ¥/Rp (label + placeholder
  ikut mata uang), Harga Beli Rp/unit, Berat gram, Kurs Jual Rp/¥,
  Catatan, Foto Produk opsional (preview + Hapus Foto). Simpan lewat
  `store.saveProduct`.
- `products.ts` — helper murni: filter kode/nama + sort, harga jual
  Rp per mata uang, split harga saat simpan (IDR → JPY di kurs jual),
  prefill harga beli untuk Pesan Ulang.
- Modal produk TIDAK punya field nama — aplikasi lama menyetel
  `name = code` di setiap save, jadi mengedit produk seed (namanya
  beda dari kode, mis. "Lip Tint Peripera") menimpa namanya dengan kode.
  Diport apa adanya; dicatat di STAGE_LOG.
- Hapus = pindah ke Sampah (kind `product`, 7 hari, foto tetap di
  images store); pesanan tidak ikut terhapus. Peringatan bila produk
  dipakai di pesanan.
- Pesan Ulang memakai `OrderFormModal` mode "reorder" yang sudah ada:
  kode + berat + harga beli (Rp) + Kurs Jual Custom dari produk,
  mata uang + harga jual dari produk; pembeli dikosongkan, tanggal =
  hari ini (default modal, seperti aplikasi lama L6398), Kurs Beli
  TIDAK di-prefill dari produk (selalu ikut default global).
