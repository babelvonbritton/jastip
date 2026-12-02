# Arsip dan Bersihkan Foto

Arsipkan Pesanan Lama: pesanan lebih dari 1 tahun dibekukan ke invoice
(`frozenItems`) lalu catatan pesanannya dihapus. Bersihkan Foto Lama:
foto pesanan lebih dari 6 bulan dihapus. Keduanya berjalan dengan
overlay progres dan status yang menetap.

Jangkar lama: `DataManager.archiveOldOrders`,
`DataManager.cleanupOldPhotos`.

Status: belum diport. Slice ini dikerjakan setelah v0.1.0.
