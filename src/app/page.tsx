import BerandaShell from "@/features/orders/BerandaShell";
import ProgressOverlay from "@/components/ProgressOverlay";

export default function HomePage() {
  return (
    <>
      <a
        href="#konten-utama"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[60] focus:rounded focus:bg-maroon focus:px-4 focus:py-2 focus:text-white"
      >
        Lewati ke konten utama
      </a>
      {/* No footer anywhere in the app (mobile-first): the version
          string lives in Settings > Informasi aplikasi. The main's
          pb-28 is the floating-nav clearance; on desktop (≥1024px)
          the rail replaces the pill and the clearance shrinks
          (globals.css desktop block). */}
      <main id="konten-utama" className="mx-auto max-w-3xl px-4 pb-28">
        <BerandaShell />
      </main>
      <ProgressOverlay />
    </>
  );
}
