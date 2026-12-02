import BackupStatus from "@/components/BackupStatus";
import BottomNav from "@/components/BottomNav";
import DbStatus from "@/components/DbStatus";

const upcoming = [
  { id: "modul-pesanan", title: "Pesanan", text: "Catat pesanan titipan beserta harga beli, harga jual, dan statusnya." },
  { id: "modul-invoice", title: "Invoice", text: "Susun invoice per customer dengan rincian barang dan shipping JP-ID." },
  { id: "modul-kalkulator", title: "Kalkulator", text: "Hitung harga jual dari harga beli yen dan kurs yang berlaku." },
  { id: "modul-omzet", title: "Omzet", text: "Ringkasan pemasukan dan keuntungan dari pesanan yang sudah selesai." },
  { id: "modul-pembeli", title: "Pembeli", text: "Daftar pembeli beserta kota dan riwayat pesanannya." },
  { id: "modul-produk", title: "Produk", text: "Katalog produk titipan beserta fotonya." },
  { id: "modul-pengaturan", title: "Pengaturan", text: "Pengaturan toko, kurs, impor CSV, dan manajemen data." },
  { id: "modul-sampah", title: "Sampah", text: "Pulihkan atau hapus permanen pesanan dan produk yang terhapus." },
  { id: "modul-arsip", title: "Arsip", text: "Arsipkan pesanan lama dan bersihkan foto lama secara berkala." },
  { id: "modul-backup", title: "Backup dan Restore", text: "Ekspor dan impor seluruh data sebagai file ZIP, atau sebagai teks untuk disalin." },
];

export default function HomePage() {
  return (
    <>
      <a
        href="#konten-utama"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[60] focus:rounded focus:bg-maroon focus:px-4 focus:py-2 focus:text-white"
      >
        Lewati ke konten utama
      </a>
      <header className="sticky top-0 z-40 border-b border-line bg-paper/95 backdrop-blur-sm">
        <div className="mx-auto max-w-3xl px-4 pb-3 pt-4">
          <p className="text-lg font-bold tracking-tight text-maroon">Jastip Invoice Pro</p>
          <p className="mt-2 flex min-h-8 items-center justify-between gap-2 rounded-full border border-line bg-cream px-3 py-1 text-xs text-muted shadow-sm">
            <span className="min-w-0 truncate">
              <BackupStatus />
            </span>
            <span className="shrink-0 font-medium text-maroon">v0.1.1</span>
          </p>
        </div>
      </header>
      <main id="konten-utama" className="mx-auto max-w-3xl px-4 pb-28">
        <section id="beranda" aria-labelledby="judul-beranda" className="py-8 sm:py-10">
          <h1 id="judul-beranda" className="text-3xl font-bold tracking-tight text-maroon">
            Jastip Invoice Pro
          </h1>
          <div className="mt-5 rounded-xl border border-line bg-cream px-4 py-3 text-sm shadow-sm">
            <DbStatus />
          </div>
        </section>
        <section aria-labelledby="judul-segera" className="border-t border-line py-8">
          <h2 id="judul-segera" className="text-xl font-bold">
            Yang sedang dibangun
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Versi ini masih scaffold. Modul di bawah ini menyusul pada versi berikutnya,
            dengan tampilan dan fitur yang sama seperti aplikasi lama.
          </p>
          <ul className="mt-6 space-y-5">
            {upcoming.map((item) => (
              <li key={item.id} id={item.id} className="scroll-mt-28 border-l-2 border-maroon pl-4">
                <p className="font-semibold">
                  {item.title}{" "}
                  <span className="ml-1 rounded bg-paper px-2 py-0.5 text-xs font-medium text-muted ring-1 ring-line">
                    Segera hadir
                  </span>
                </p>
                <p className="mt-1 text-sm leading-relaxed text-muted">{item.text}</p>
              </li>
            ))}
          </ul>
        </section>
      </main>
      <footer className="border-t border-line bg-cream pb-24">
        <div className="mx-auto max-w-3xl px-4 py-5 text-sm">
          <p>© 2026 Alzam A</p>
        </div>
      </footer>
      <BottomNav />
    </>
  );
}
