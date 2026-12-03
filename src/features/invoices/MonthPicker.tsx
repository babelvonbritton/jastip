"use client";

import { useEffect, useRef, useState } from "react";

// Custom month picker (old cmp): a trigger showing "Bulan Tahun" and
// a popover with year navigation and 12 month buttons. Value is a
// "YYYY-MM" string, like the old hidden month input.
const MONTHS = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

export default function MonthPicker({
  id,
  value,
  onChange,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(() => {
    const y = parseInt((value || "").split("-")[0] ?? "", 10);
    return Number.isNaN(y) ? new Date().getFullYear() : y;
  });
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open ]);

  const [y, m] = (value || "").split("-");
  const monthIndex = parseInt(m ?? "", 10) - 1;
  const label =
    y && monthIndex >= 0 && monthIndex < 12 ? `${MONTHS[monthIndex]} ${y}` : "Pilih bulan";

  function pick(month: number) {
    onChange(`${year}-${String(month + 1).padStart(2, "0")}`);
    setOpen(false);
  }

  return (
    <div className="relative">
      <input type="hidden" id={id} value={value} readOnly />
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-line bg-cream px-3 py-2.5 text-left text-sm text-ink motion-safe:transition-colors hover:border-maroon"
      >
        <span className={value ? "" : "text-muted"}>{label}</span>
        <span aria-hidden="true" className="shrink-0 text-muted">
          ▾
        </span>
      </button>
      {open && (
        <>
          <button
            type="button"
            aria-label="Tutup pilihan bulan"
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-10 cursor-default"
          />
          <div
            ref={panelRef}
            role="dialog"
            aria-label="Pilih bulan"
            className="absolute inset-x-0 top-full z-20 mt-1 rounded-[10px] border-[1.5px] border-maroon bg-cream p-3 shadow-lg motion-safe:animate-csel-in"
          >
            <div className="mb-2 flex items-center justify-between">
              <button
                type="button"
                aria-label="Tahun sebelumnya"
                onClick={() => setYear((v) => v - 1)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-paper font-bold text-maroon-deep motion-safe:transition-colors hover:bg-amber-pale"
              >
                ‹
              </button>
              <span className="text-sm font-bold text-maroon-deep">{year}</span>
              <button
                type="button"
                aria-label="Tahun berikutnya"
                onClick={() => setYear((v) => v + 1)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-paper font-bold text-maroon-deep motion-safe:transition-colors hover:bg-amber-pale"
              >
                ›
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {MONTHS.map((name, i) => {
                const selected = value === `${year}-${String(i + 1).padStart(2, "0")}`;
                return (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => pick(i)}
                    className={`min-h-9 rounded-lg px-1 py-1.5 text-xs font-semibold motion-safe:transition-colors ${
                      selected ? "bg-maroon text-white" : "bg-paper text-ink2 hover:bg-amber-pale"
                    }`}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
