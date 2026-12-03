# Sampah

Tempat sampah untuk item yang dihapus: pulihkan atau hapus permanen.
Data tinggal di store Dexie `trash` (keyPath `id`) dengan
`kind: "order" | "buyer" | "product" | "invoice" | "folder"`,
`deletedAt`, `expiresAt`, dan `meta` (untuk tautan ulang saat
dipulihkan: `unlinkedOrderIds` pada invoice, `memberInvoiceIds`
pada folder).

Jangkar lama: `TrashManager` (v18.16.9 L5814+), `goScreen('trash')`,
layar `screen-trash`, `TRASH_DAYS = 7`.

## Perilaku (v0.10.0)

- Retensi 7 hari; item yang kedaluwarsa di-purge saat layar Sampah
  dibuka (`purgeExpiredTrash`), dan jumlah yang ter-purge di-toast.
- Daftar dikelompokkan per jenis (Pesanan, Invoice, Produk, Pembeli,
  Folder), diurutkan dari yang terbaru dihapus; setiap baris
  menunjukkan nama/kode asli, "Dihapus dd/MM/yyyy HH:mm · Sisa N
  hari" ("Kedaluwarsa hari ini" bila ≤ 0, merah tebal bila ≤ 1 hari).
- Per item: Pulihkan + Hapus Permanen (konfirmasi dulu). "Pulihkan
  Semua" dan "Kosongkan Sampah" (konfirmasi dulu) ada di bilah aksi.
- Pulihkan menolak bila item yang sama sudah ada (tidak
  dipulihkan, pesan "Item sudah ada — tidak dipulihkan."). Pesanan
  yang invoicenya sudah tidak ada kembali tanpa invoice
  (`invNo: null`, batch 🛒); invoice yang dipulihkan menautkan
  kembali pesanan-pesanan yang masih tanpa invoice
  (`meta.unlinkedOrderIds`); folder yang dipulihkan memasukkan
  kembali invoice yang masih di root (`meta.memberInvoiceIds`).
- Hapus Permanen membersihkan foto terkait (foto pesanan + bukti
  pembayaran, foto produk `prod-{id}`).

Entry: ikon tempat sampah di BackupBar, dan entri "Sampah" di
roadmap Beranda.

## Yang belum diport

- Modal detail per item (old `TrashManager.showDetail`): daftar
  Sampah hanya menampilkan baris + aksi, tanpa peek detail.
