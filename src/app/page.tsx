import BackupStatus from "@/components/BackupStatus";
import DbStatus from "@/components/DbStatus";

const navItems = [
  {
    label: "Beranda",
    href: "#beranda",
    active: true,
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="20" height="20" aria-hidden="true">
        <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        <polyline points="9 22 9 12 15 12 15 22" />
      </svg>
    ),
  },
  {
    label: "Invoice",
    href: "#modul-invoice",
    active: false,
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="20" height="20" aria-hidden="true">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <line x1="16" y1="13" x2="8" y2="13" />
        <line x1="16" y1="17" x2="8" y2="17" />
      </svg>
    ),
  },
  {
    label: "Kalkulator",
    href: "#modul-kalkulator",
    active: false,
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="20" height="20" aria-hidden="true">
        <rect x="4" y="2" width="16" height="20" rx="2" />
        <line x1="8" y1="6" x2="16" y2="6" />
        <line x1="8" y1="12" x2="8" y2="12.01" />
        <line x1="12" y1="12" x2="12" y2="12.01" />
        <line x1="16" y1="12" x2="16" y2="12.01" />
        <line x1="8" y1="16" x2="8" y2="16.01" />
        <line x1="12" y1="16" x2="12" y2="16.01" />
        <line x1="16" y1="16" x2="16" y2="16.01" />
      </svg>
    ),
  },
  {
    label: "Omzet",
    href: "#modul-omzet",
    active: false,
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="20" height="20" aria-hidden="true">
        <line x1="12" y1="20" x2="12" y2="10" />
        <line x1="18" y1="20" x2="18" y2="4" />
        <line x1="6" y1="20" x2="6" y2="16" />
      </svg>
    ),
  },
  {
    label: "Pengaturan",
    href: "#modul-pengaturan",
    active: false,
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="20" height="20" aria-hidden="true">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
      </svg>
    ),
  },
];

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
            <span className="shrink-0 font-medium text-maroon">v0.1.0</span>
          </p>
        </div>
      </header>
      <main id="konten-utama" className="mx-auto max-w-3xl px-4 pb-28">
        <section id="beranda" aria-labelledby="judul-beranda" className="py-8 sm:py-10">
          <h1 id="judul-beranda" className="text-3xl font-bold tracking-tight text-maroon">
            Jastip Invoice Pro
          </h1>
          <p className="mt-3 max-w-xl text-base leading-relaxed text-ink2">
            Aplikasi pencatatan pesanan dan invoice untuk jasa titip dari Jepang. Data
            tersimpan lokal di browser ini, bukan di server, jadi tetap bisa dipakai
            tanpa koneksi.
          </p>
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
        <section id="tentang" aria-labelledby="judul-tentang" className="scroll-mt-28 border-t border-line py-8">
          <h2 id="judul-tentang" className="text-xl font-bold">
            Tentang
          </h2>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted">
            Jastip Invoice Pro dibangun ulang dari aplikasi file tunggal menjadi
            aplikasi web yang dipublikasikan, supaya alamatnya stabil dan datanya
            tidak lagi bergantung pada cara file dibuka. Sistem backup dan restore
            dipertahankan: seluruh data bisa diekspor sebagai file ZIP dan diimpor
            kembali, termasuk backup dari aplikasi lama.
          </p>
          <p className="mt-4 text-sm">© 2026 Alzam A. Hak cipta dilindungi undang-undang.</p>
          <p className="mt-1 text-sm text-muted">Dirilis dengan lisensi MIT.</p>
        </section>
      </main>
      <footer className="border-t border-line bg-cream pb-24">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-5 text-sm">
          <p>© 2026 Alzam A</p>
          <a
            href="https://github.com/babelvonbritton/jastip"
            className="font-medium text-maroon underline underline-offset-4"
          >
            Kode sumber di GitHub
          </a>
        </div>
      </footer>
      <nav
        aria-label="Navigasi utama"
        className="fixed inset-x-0 bottom-0 z-50 pb-[env(safe-area-inset-bottom,0px)]"
      >
        <ul className="mx-auto flex h-[60px] max-w-md items-stretch justify-between rounded-t-3xl border border-line bg-cream px-2 shadow-lg">
          {navItems.map((item) => (
            <li key={item.label} className="flex flex-1 items-stretch justify-center">
              <a
                href={item.href}
                aria-current={item.active ? "page" : undefined}
                className={`flex min-h-11 min-w-11 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-bold transition-transform ${
                  item.active ? "-translate-y-3 text-maroon" : "text-muted hover:text-ink"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`flex h-[30px] w-[30px] items-center justify-center rounded-[11px] transition-colors ${
                    item.active ? "h-[38px] w-[38px] rounded-[14px] bg-maroon text-white shadow-md" : ""
                  }`}
                >
                  {item.icon}
                </span>
                {item.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
