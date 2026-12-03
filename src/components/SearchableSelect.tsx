"use client";

import { useEffect, useRef, useState } from "react";

// Searchable dropdown mirroring the old app's csel: a trigger button, a
// panel with a sticky search input on top, and roomy options separated
// by dividers. Used where the list is long enough to search (customer
// picker). Short lists keep the base-select Select. A hidden input
// carries the value for form integration, like the pickers do.
export interface SearchableOption {
  value: string;
  label: string;
}

export default function SearchableSelect({
  id,
  value,
  onChange,
  options,
  placeholder = "— Pilih —",
  searchPlaceholder = "Ketik untuk cari...",
  className,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: SearchableOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  const selected = options.find((o) => o.value === value);
  const filtered = options.filter((o) =>
    o.label.toLowerCase().includes(query.trim().toLowerCase()),
  );

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        // Keep the Escape here: preventDefault stops the enclosing
        // <dialog>'s cancel handler from closing the whole modal.
        // The panel closes instead; a second Escape (panel shut)
        // closes the modal as usual.
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        setQuery("");
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open ]);

  function close() {
    setOpen(false);
    setQuery("");
  }

  function pick(next: string) {
    onChange(next);
    close();
  }

  return (
    <div className={`relative ${className ?? ""}`}>
      <input type="hidden" name={id} value={value} readOnly />
      <button
        type="button"
        id={id}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-line bg-cream px-3 py-2.5 text-left text-base text-ink motion-safe:transition-colors hover:border-maroon"
      >
        <span className={`min-w-0 truncate ${selected ? "" : "text-muted"}`}>
          {selected ? selected.label : placeholder}
        </span>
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
      {open && (
        <>
          <button
            type="button"
            aria-label="Tutup pilihan"
            onClick={close}
            className="fixed inset-0 z-10 cursor-default"
          />
          <div
            role="listbox"
            aria-label={placeholder}
            className="absolute inset-x-0 top-full z-20 mt-1 max-h-[210px] overflow-y-auto rounded-[10px] border-[1.5px] border-maroon bg-cream shadow-lg motion-safe:animate-csel-in"
          >
            <div className="sticky top-0 z-10 border-b border-line bg-cream p-2">
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                autoComplete="off"
                className="w-full rounded-[7px] border-[1.5px] border-line bg-paper px-2.5 py-1.5 text-sm text-ink outline-none focus:border-maroon"
              />
            </div>
            {filtered.length === 0 ? (
              <p className="px-3 py-2.5 text-center text-sm italic text-muted">
                Tidak ada hasil
              </p>
            ) : (
              filtered.map((option) => {
                const isSelected = option.value === value;
                return (
                  <button
                    key={option.value || "placeholder"}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => pick(option.value)}
                    className={`flex min-h-11 w-full items-center gap-2 border-b border-line px-3 py-2.5 text-left text-sm font-medium last:border-b-0 motion-safe:transition-colors hover:bg-paper ${
                      isSelected ? "bg-paper font-bold text-maroon-deep" : ""
                    }`}
                  >
                    <span className="min-w-0 flex-1 truncate">{option.label}</span>
                    {isSelected ? (
                      <span aria-hidden="true" className="font-bold text-maroon">
                        ✓
                      </span>
                    ) : null}
                  </button>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );
}
