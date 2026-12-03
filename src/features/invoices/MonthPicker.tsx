"use client";

import { useEffect, useId, useRef, useState } from "react";

// Custom month picker (old cmp): a trigger showing "Bulan Tahun" and
// a popover with year navigation and 12 month buttons. Value is a
// "YYYY-MM" string, like the old hidden month input.
//
// The panel is a popover="auto" top-layer panel (same pattern as the
// date/time pickers), NOT an absolutely positioned div: the old
// absolute panel was clipped by the form section's overflow-hidden
// collapse wrapper, cut off at the section edge.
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
  const panelId = useId();
  const popoverRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(() => {
    const y = parseInt((value || "").split("-")[0] ?? "", 10);
    return Number.isNaN(y) ? new Date().getFullYear() : y;
  });

  // The browser owns open/close (popoverTarget toggle, light dismiss,
  // Escape); this only syncs React state for the chevron.
  useEffect(() => {
    const panel = popoverRef.current;
    if (!panel) return;
    const onToggle = (event: ToggleEvent) => setOpen(event.newState === "open");
    panel.addEventListener("toggle", onToggle);
    return () => panel.removeEventListener("toggle", onToggle);
  }, []);

  const [y, m] = (value || "").split("-");
  const monthIndex = parseInt(m ?? "", 10) - 1;
  const label =
    y && monthIndex >= 0 && monthIndex < 12 ? `${MONTHS[monthIndex]} ${y}` : "Pilih bulan";

  function pick(month: number) {
    onChange(`${year}-${String(month + 1).padStart(2, "0")}`);
    popoverRef.current?.hidePopover?.();
  }

  return (
    <div className="relative">
      <input type="hidden" id={id} value={value} readOnly />
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        popoverTarget={panelId}
        className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-line bg-cream px-3 py-2.5 text-left text-sm text-ink motion-safe:transition-colors hover:border-maroon"
      >
        <span className={value ? "" : "text-muted"}>{label}</span>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          width="18"
          height="18"
          aria-hidden="true"
          className={`shrink-0 text-muted motion-safe:transition-transform motion-safe:duration-200 ${open ? "rotate-180" : ""}`}
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>
      <div ref={popoverRef} id={panelId} popover="auto" role="dialog" aria-label="Pilih bulan" className="csel-popover">
        <div className="p-3">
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
      </div>
    </div>
  );
}
