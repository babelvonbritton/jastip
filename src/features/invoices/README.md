# Invoice

Invoice per customer: rincian barang, Shipping JP-ID, total barang,
total shipping, dan pembayaran. Data tinggal di store `invoices`
(keyPath `id`); snapshot item beku tersimpan di invoice saat diarsipkan.

Jangkar lama: `goScreen('invoices')`, layar `screen-invoices`.

Status: selesai diport di v0.3.0 (2026-12-03); Batch, Gabung /
Pindah Batch, folder, menu ⋮, checkbox bulk select, dan tombol
split landed in v0.10.0 (2026-12-03).

## Port map (v18.16.9 → v0.3.0)

- Layar daftar (`screen-invoices` L1736): `InvoicesScreen.tsx` — header +
  `BackupBar` bersama, search, pay filter, kartu ringkasan "Total Sisa
  Tagihan" + Salin (hanya saat filter Belum Lunas dan total > 0),
  selesai-hiding dengan banner, PAGE_SIZE 20 + sentinel.
- Kartu (`renderInvoiceList` ~L8950): `InvoiceCard.tsx` — `#INVn`, nama
  buyer, `date · N item · batch`, "Item: Rp{paid}", status ongkir,
  "Sisa: Rp{due}", grand total, tombol Lihat / Edit / Hapus,
  "Ubah Status", "Bayar Ongkir" (hanya bila ada ongkir).
- Matematika: `src/lib/invoices/totals.ts` — rumus yang sama di semua
  tempat (`invoiceTotals`, `invoiceItemDue`, `isInvoiceSelesai`,
  `weightGroups`, `buildPaymentLedger`, `buildWaText`,
  `buildUnpaidText`); unit test di `tests/invoice-totals.test.ts`
  (angka jangkar seed #INV1: subSell 273.000, grand 273.000, paid
  400.000, due −127.000 → LUNAS).
- Preview (`viewInvoice` L9231 + `buildInvoicePreview` L9478):
  `InvoicePreview.tsx` — overlay konfirmasi dulu, lalu kertas
  `#invoice-paper` (tampilan layar, ringkas) + bar cetak (Cetak/PDF
  via `window.print`, PNG/JPG via `html2canvas` npm, Salin WA,
  Kembali). Cetak dan ekspor memakai kertas format lama
  `InvoicePrintPaper.tsx` (`#invoice-print-paper`, di luar layar,
  lebar 680px: header toko, strip info, tabel kuning, blok total,
  Riwayat Pembayaran, catatan, footer marun) — format yang sama
  dengan `buildInvoicePreview` (`.ip-*` L801–901) dan nama file
  `invoice-INV{n}-{nama}.png/jpg` seperti `doCapture` L12551.
  Kedua kertas memakai token hex tema saja agar html2canvas bisa
  merendernya. Aturan print di `globals.css`.
- Buat/edit (`modal-new-invoice` L2401, `createInvoice`/`updateInvoice`
  L8640): `InvoiceFormModal.tsx` — seksi collapsible Customer /
  Harga & Biaya / Info Invoice / Pesanan; `SearchableSelect` untuk
  customer; Harga Khusus saklar ¥/Rp + hint konversi; toggle Ongkir
  Domestik; `MonthPicker.tsx` kustom; catatan default "Transfer ke
  BCA 1811054815 (YAYU)"; checklist pesanan belum-terinvoice dengan
  search, pilih-semua, dan bar berat. Validasi "Pilih customer!" /
  "Pilih minimal 1 pesanan!". Setelah buat, overlay konfirmasi preview
  terbuka. Store: `createInvoice` / `updateInvoice` di
  `src/lib/orders/store.ts` (detach eksklusif, untag 🛒 saat dilepas);
  test di `tests/invoice-store.test.ts`.
- Ubah Status per invoice (`openInvStatus`/`applyInvStatus` ~L9100):
  `InvoiceStatusModal.tsx` — hanya order aktif, semua tercentang,
  picker status default kosong + peringatan "Pilih status baru dulu!",
  terapkan via `store.applyBulkStatus` (logika bersama dengan Beranda).
- Bayar Ongkir (`openOngkirPayment` L9060): `OngkirPaymentModal.tsx`
  — info box, riwayat dengan hapus dua-langkah, jumlah terisi otomatis
  sisa ongkir saja, modal tetap terbuka setelah simpan (dan menunjuk
  ke salinan invoice yang segar — lihat `BerandaShell.refresh`).
- Hapus (`deleteInvoice`): ke Sampah kind `invoice` dengan
  `unlinkedOrderIds` di meta, order dilepas (invNo null, batch 🛒).

## Kelengkapan menu invoice (v0.10.0)

- Tampilan Batch (`renderInvoiceBatchList` L9834):
  `InvoiceBatchView.tsx` — tab Daftar/Batch di atas search (search
  dipakai bersama oleh kedua tampilan); invoice dikelompokkan per
  batch (`batch || '#INV'+invNo`), kunci diurutkan bulan turun lalu
  nama turun; status filter Semua/Belum Tuntas/Batch Tuntas (tuntas =
  semua order di batch DELIVERED/CANCELED dan batch punya > 0 order);
  per kartu batch: nama, badge Tuntas/Belum Tuntas, "N invoice ·
  M item", sisa Rp + "sisa tagihan"; kartu tertutup semua secara
  default (v1.0.5, seperti aplikasi lama — `.bp-body` lama
  `display:none`), dibuka satu per satu lewat header (▾), dan
  pencarian tidak pernah membuka batch secara otomatis;
  pagination PAGE_SIZE batch + "Muat Lebih Banyak". Total per batch
  = Σ grand dan Σ (paid + ongkirPaid) memakai `invoiceTotals`
  yang sama dengan status Lunas per invoice.
- Gabung (`MergeManager` L10415): checkbox di kartu (posisi
  `invCbBox` lama, kiri konten, marun saat tercentang) + bar bulk
  select di bawah layar (pola bar bulk Beranda). "Gabung" aktif
  hanya saat tepat 2 terpilih; validasi: tepat 2, bukan merged,
  buyerId sama, tidak ada orderIds yang tumpang tindih (pesan
  `UserError`). Modal pemilih target → tampilan konfirmasi (jumlah
  item sebelum/sesudah, ongkir & diskon dijumlahkan, catatan
  digabung ' | ') → `store.mergeInvoices`: target menerima
  orderIds + frozenItems sumber, ongkirPayments sumber dinomori
  ulang, ongkir/ongkir2/ongkir3 + diskon dijumlahkan; sumber
  dikosongkan dan `merged: true, mergedInto: target.invNo`,
  pesanan sumber ditag ulang ke target; satu transaksi atomik
  (kegagalan → kode MERGE). Undo 12 detik dari aplikasi lama
  TIDAK diport (gap yang didokumentasikan).
- Pindah Batch (`openBatchMoveModal` L8346): bar bulk select →
  modal form (Batch tujuan + Bulan tujuan via `MonthPicker`) →
  konfirmasi → `store.moveInvoicesBatch`: hanya `batch`/`month`
  yang berubah (orderIds, ongkir, diskon, payment tidak tersentuh);
  field kosong = "jangan diubah" (tidak pernah menimpa dengan
  string kosong); invoice merged dilewati; kegagalan → kode
  BATCHMOVE ("Gagal memindahkan batch invoice.").
- Folder (`FolderManager` L8126-8294): `InvoiceFolder` (`id`,
  `name`, `createdAt`), store `folders` Dexie, field
  `invoice.folderId` (null = root). Di root tanpa search: grid
  folder A-Z (kartu per folder + kartu dashed "Buat Folder") dan
  hanya invoice tanpa folder yang ditampilkan; di root dengan
  search: tidak ada pembatasan folder; di dalam folder: breadcrumb
  (kembali "Daftar" + nama + ⋮) dan hanya invoice folder itu.
  Buat (prompt nama → masuk ke folder baru), Ganti Nama, Hapus
  Folder (invoice kembali ke root dulu, folder ke Sampah kind
  `folder` dengan `meta.memberInvoiceIds` agar restore bisa
  mengembalikan anggota yang masih di root), pindahkan invoice ke
  folder lewat ⋮ per kartu (old `openInvoiceFolderMenu`: "Keluarkan
  dari Folder" bila sudah di folder, "Pindahkan ke \"nama\"" per
  folder lain; tanpa folder → toast "Belum ada folder lain. Buat
  folder dulu di tab Daftar."). Folder murni pengelompokan visual —
  tidak pernah menyentuh matematika uang. Drag & drop lama (hanya
  progressive enhancement desktop) TIDAK diport; ⋮ adalah jalur
  yang andal.
- Menu ⋮ kartu (`openInvoiceFolderMenu`): tombol `moreVertical`
  di kartu, setelah Edit sebelum Hapus.
- Split (`saveAsSplitInvoice` L8629-8695): tombol "Simpan sebagai
  Invoice Baru" (teal, `id="ni-split-btn"`, di atas tombol simpan)
  hanya saat edit DAN batch asli default (🛒/kosong) DAN batch
  sekarang non-default, non-🛒, ≠ asli DAN ≥ 1 order asli tidak
  tercentang DAN ≥ 1 order masih tercentang
  (`updateSplitInvoiceButton` L8607-8620). Simpan: invoice baru
  dari nilai form (order = yang masih tercentang, batch = nilai
  form, invNo baru); order tercentang ditag ke invoice baru;
  invoice lama hanya menyimpan order yang tidak tercentang,
  ongkir/diskon/manualPrice dikembalikan ke nilai asli, batch
  TETAP 🛒; invoice lama yang kosong dihapus permanen (bukan ke
  Sampah). Toast `#INV{n} ({batch}) dibuat, N pesanan.` +
  "Invoice lama kosong & dihapus." / "Sisa M pesanan tetap di 🛒."

## Pengecualian emoji 🛒 (satu-satunya yang diizinkan)

Aturan no-emoji di UI tetap berlaku di mana-mana — KECUALI 🛒
sebagai **nilai default tersimpan** untuk Nama Batch pada invoice
baru, persis seperti aplikasi lama:

- Form buat invoice: input `#ni-batch` (placeholder "Batch 1 -
  April") terisi 🛒 saat dibuka, dan user bebas mengubahnya
  setelah itu (old L6409-6411: "Default icon 🛒 untuk Nama Batch
  pada invoice baru — dilewati jika user sudah mengisi manual").
- Pesanan tanpa invoice membawa batch 🛒 sebagai data tersimpan
  (old L6115); `createInvoiceInner` memakai `` `Batch ${invNo}` ``
  bila batch kosong saat menyimpan (old L8768).
- Deteksi perubahan batch dan split memperlakukan 🛒/kosong
  sebagai default (old L8607-8620, L8629-8695).

🛒 tidak pernah dipakai sebagai ikon/dekorasi UI di tempat lain.

## Belum diport (slice berikutnya, bukan pura-pura selesai)

- Undo merge (snapshot + snackbar 12 detik dari `MergeManager`),
  sidebar/action bar desktop.
