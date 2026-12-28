export const ERROR_CODES = [
  "S01",
  "S02",
  "S03",
  "S04",
  "S05",
  "O01",
  "O02",
  "O03",
  "I01",
  "I02",
  "I03",
  "B01",
  "B02",
  "P01",
  "P02",
  "D01",
  "D02",
  "D03",
  "D05",
  "D06",
  "T01",
  "MERGE",
  "BATCHMOVE",
  "ARCHIVE",
  "CLEANUP",
  "SYNC_CONFIG",
  "SYNC_AUTH",
  "SYNC_PUSH",
  "SYNC_PULL",
  "SYNC_IMAGE",
  "SYNC_PREFS",
  "SYNC_ADMIN",
  "SYNC_CONFLICT",
  "SYNC_USAGE",
  "SYNC_ACTIVITY",
  "EXPORT_CUSTOMER",
  "EXPORT_PRODUK",
  "EXPORT_INVOICE",
  "IMPORT_CUSTOMER",
  "IMPORT_PRODUK",
  "IMPORT_INVOICE",
  "IMPORT_PESANAN",
  "EXPORT_AUDIT",
  "EXPORT_ERROR_LOG",
  "UNKNOWN",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export const ERROR_MESSAGES: Record<ErrorCode, string> = {
  S01: "Gagal menyimpan data ke IndexedDB.",
  S02: "Gagal membaca data dari IndexedDB.",
  S03: "Database tidak dapat dibuka.",
  S04: "File ini lebih lama dari datamu. Data kamu tidak hilang, file lama tidak bisa membuka database yang sudah diperbarui.",
  S05: "Database di alamat ini tidak bisa dibuka. Data kamu tersimpan di alamat biasa.",
  O01: "Gagal menyimpan pesanan.",
  O02: "Gagal menghapus pesanan.",
  O03: "Gagal memproses foto pesanan.",
  I01: "Gagal membuat invoice.",
  I02: "Gagal menghapus invoice.",
  I03: "Gagal memperbarui invoice.",
  B01: "Gagal menyimpan data pembeli.",
  B02: "Gagal menghapus pembeli.",
  P01: "Gagal mencatat pembayaran.",
  P02: "Gagal menghapus pembayaran.",
  D01: "Gagal export backup.",
  D02: "Gagal export CSV.",
  D03: "Gagal import backup. File mungkin rusak.",
  D05: "Gagal membaca file.",
  D06: "Gagal membuat backup ZIP.",
  T01: "Gagal menyimpan pengaturan.",
  MERGE: "Gagal menggabungkan invoice.",
  BATCHMOVE: "Gagal memindahkan batch invoice.",
  ARCHIVE: "Gagal mengarsipkan pesanan.",
  CLEANUP: "Gagal membersihkan foto lama.",
  SYNC_CONFIG: "Gagal memeriksa konfigurasi sinkronisasi cloud.",
  SYNC_AUTH: "Gagal masuk atau memeriksa sesi sinkronisasi cloud.",
  SYNC_PUSH: "Gagal mengirim perubahan ke sinkronisasi cloud.",
  SYNC_PULL: "Gagal mengambil perubahan dari sinkronisasi cloud.",
  SYNC_IMAGE: "Gagal menyinkronkan gambar.",
  SYNC_PREFS: "Gagal menyinkronkan preferensi profil.",
  SYNC_ADMIN: "Gagal mengelola akun sinkronisasi cloud.",
  SYNC_CONFLICT: "Gagal menyelesaikan konflik sinkronisasi.",
  SYNC_USAGE: "Gagal mengambil data pemakaian penyimpanan cloud.",
  SYNC_ACTIVITY: "Gagal mencatat aktivitas masuk.",
  EXPORT_CUSTOMER: "Gagal export data customer.",
  EXPORT_PRODUK: "Gagal export data produk.",
  EXPORT_INVOICE: "Gagal export invoice batch.",
  IMPORT_CUSTOMER: "Gagal import data customer.",
  IMPORT_PRODUK: "Gagal import data produk.",
  IMPORT_INVOICE: "Gagal import invoice batch.",
  IMPORT_PESANAN: "Gagal import pesanan.",
  EXPORT_AUDIT: "Gagal export catatan akses.",
  EXPORT_ERROR_LOG: "Gagal export log error.",
  UNKNOWN: "Terjadi kesalahan yang tidak diketahui.",
};

export function dbOpenCode(error: unknown): ErrorCode {
  const name = (error as { name?: string } | null)?.name ?? "";
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (name === "VersionError") return "S04";
  if (/backing store/i.test(message)) return "S05";
  return "S03";
}

export function loadErrorCode(error: unknown): ErrorCode {
  const name = (error as { name?: string } | null)?.name ?? "";
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (
    name === "VersionError" ||
    name === "OpenFailedError" ||
    name === "InvalidStateError" ||
    name === "SecurityError" ||
    /backing store/i.test(message)
  ) {
    return dbOpenCode(error);
  }
  return "S02";
}
