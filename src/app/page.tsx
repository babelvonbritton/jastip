import BerandaShell from "@/features/orders/BerandaShell";

export default function HomePage() {
  return (
    <>
      <a
        href="#konten-utama"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[60] focus:rounded focus:bg-maroon focus:px-4 focus:py-2 focus:text-white"
      >
        Lewati ke konten utama
      </a>
      <main id="konten-utama" className="mx-auto max-w-3xl px-4 pb-28">
        <BerandaShell />
      </main>
      <footer className="border-t border-line bg-cream pb-24">
        <div className="mx-auto max-w-3xl px-4 py-5 text-sm">
          <p>© 2026 Alzam A · v0.4.2</p>
        </div>
      </footer>
    </>
  );
}
