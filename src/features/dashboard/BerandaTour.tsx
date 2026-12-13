"use client";

import { useEffect, useState, type ReactNode } from "react";

// One-time tour introducing the Beranda dashboard (v1.3.0): dim
// overlay, amber ring on the section being explained, Lewati always
// visible. Targets are found by data-tour attribute; the gear step
// also raises its sticky header and the nav step raises the dock,
// so the highlighted part is never trapped under the dim.
interface TourStep {
  title: ReactNode;
  body: string;
  target: string | null;
}

export const TOUR_STEPS: TourStep[] = [
  {
    title: "Beranda baru, khusus buat kamu",
    body: "Sekarang ada halaman ringkasan toko. Sekali buka, langsung kelihatan mana yang perlu dibereskan hari ini.",
    target: null,
  },
  {
    title: "Yang perlu perhatian",
    body: "Batch yang belum tuntas, pesanan tanpa invoice, dan yang belum lunas kumpul di sini. Ketuk salah satu, langsung dibuka daftarnya.",
    target: "attention",
  },
  {
    title: "Perjalanan pesanan",
    body: "Di sini kelihatan pesananmu sudah sampai mana dan berapa banyak. Geser ke samping buat lihat tahap berikutnya, atau ketuk salah satu buat lihat daftar pesanannya.",
    target: "pipeline",
  },
  {
    title: "Aktivitas terakhir",
    body: "Semua perubahan di tokomu tercatat di sini, dari pesanan baru sampai info customer yang diubah. Ketuk Lihat semua buat lihat catatan seminggu terakhir.",
    target: "activity",
  },
  {
    title: "Pesanan pindah ke menu Toko",
    body: "Daftar pesanan, customer, dan produk sekarang ada di menu Toko. Isinya sama persis, cuma tempatnya yang pindah.",
    target: "nav",
  },
  {
    title: (
      <>
        Pengaturan ada di pojok atas <strong className="font-black">Beranda</strong> ini
      </>
    ),
    body: "Tombol roda gigi ini buat buka Pengaturan. Di sana juga bisa pilih halaman yang pertama dibuka: tetap Toko, atau langsung Beranda.",
    target: "gear",
  },
];

export default function BerandaTour({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0);
  const current = TOUR_STEPS[step];

  useEffect(() => {
    document
      .querySelectorAll(".tour-highlight, .tour-raise")
      .forEach((el) => el.classList.remove("tour-highlight", "tour-raise"));
    if (!current.target) {
      window.scrollTo(0, 0);
      return;
    }
    const el = document.querySelector<HTMLElement>(
      `[data-tour="${current.target}"]`,
    );
    if (!el) return;
    el.classList.add("tour-highlight");
    if (current.target === "gear") {
      el.closest("header")?.classList.add("tour-raise");
    }
    if (current.target === "nav") {
      // The target is the dock itself (the nav inside it is
      // clip-path shaped, which would clip the highlight shadow
      // that paints the dim). The FAB is fixed outside the dock,
      // so it needs its own raise or the dim shadow covers it.
      el.classList.add("tour-raise");
      document.querySelector(".fab")?.classList.add("tour-raise");
    }
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    return () => {
      el.classList.remove("tour-highlight");
      document
        .querySelectorAll(".tour-raise")
        .forEach((node) => node.classList.remove("tour-raise"));
    };
  }, [current]);

  const last = step === TOUR_STEPS.length - 1;
  return (
    <>
      <div className={`tour-dim${current.target ? "" : " tour-dim-solid"}`} aria-hidden="true" />
      <div className="tour-card" role="dialog" aria-label="Panduan Beranda baru">
        <h3 className="text-[17px] font-bold text-maroon">{current.title}</h3>
        <p className="mt-1.5 text-sm leading-relaxed text-ink2">{current.body}</p>
        <div className="mt-4 flex items-center gap-2.5">
          <div className="flex flex-1 gap-1.5" aria-hidden="true">
            {TOUR_STEPS.map((_, i) => (
              <span
                key={i}
                className={`h-[7px] rounded-full motion-safe:transition-all motion-safe:duration-200 ${
                  i === step ? "w-[18px] bg-maroon" : "w-[7px] bg-line"
                }`}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={onDone}
            className="px-2 py-2.5 text-sm text-muted motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-95"
          >
            Lewati
          </button>
          <button
            type="button"
            onClick={() => (last ? onDone() : setStep(step + 1))}
            className="rounded-xl bg-maroon px-5 py-3 text-sm font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            {last ? "Mulai pakai" : "Lanjut"}
          </button>
        </div>
      </div>
    </>
  );
}
