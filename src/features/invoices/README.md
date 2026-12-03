# Invoice

Invoice per customer: rincian barang, Shipping JP-ID, total barang,
total shipping, dan pembayaran. Data tinggal di store `invoices`
(keyPath `id`); snapshot item beku tersimpan di invoice saat diarsipkan.

Jangkar lama: `goScreen('invoices')`, layar `screen-invoices`.

Status: selesai diport di v0.3.0 (2026-12-03).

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

## Belum diport (slice berikutnya, bukan pura-pura selesai)

- Tampilan Batch (Daftar/Batch), Gabung (merge, tepat 2 invoice buyer
  sama) / Pindah Batch, folder invoice, menu ⋮ kartu, checkbox bulk
  select, tombol split "Simpan sebagai Invoice Baru" di mode edit,
  sidebar/action bar desktop.
