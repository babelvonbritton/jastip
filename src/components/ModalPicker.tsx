"use client";

import { useEffect, useRef, useState } from "react";
import Modal from "./Modal";

// Floating-modal picker mirroring the old app's csel (v18.8.0+): the
// trigger shows the current value; tapping it opens a CENTERED
// floating modal "like the date picker" — compact rows, selected row
// highlighted + ✓, list capped at 55vh — never the native select,
// whose Android popup renders giant rows. The modal is a top-layer
// <dialog> (via Modal), so no section card can clip it; backdrop
// click + Escape close it. Search appears ONLY where the old app has
// it (the buyer picker) — these pickers pass searchable=false.
// A hidden input carries the value for form integration, like the
// other pickers.
export interface ModalPickerOption {
  value: string;
  label: string;
}

export default function ModalPicker({
  id,
  label,
  value,
  onChange,
  options,
  placeholder = "— Pilih —",
  searchable = false,
  searchPlaceholder = "Ketik untuk cari...",
  className,
  disabled = false,
}: {
  id?: string;
  // Modal title = the field's label (old cselToggle), e.g. "Status".
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: ModalPickerOption[];
  placeholder?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  className?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.value === value);
  const filtered = searchable
    ? options.filter((o) => o.label.toLowerCase().includes(query.trim().toLowerCase()))
    : options;

  // Auto-focus the search input when the modal opens (old cselToggle
  // waits 60ms before focusing, same as here).
  useEffect(() => {
    if (!open || !searchable) return;
    const timer = window.setTimeout(() => searchRef.current?.focus(), 60);
    return () => window.clearTimeout(timer);
  }, [open, searchable]);

  // The option list always opens at the top (v1.4.2), never at the
  // scroll position the previous open left behind.
  useEffect(() => {
    if (open && listRef.current) listRef.current.scrollTop = 0;
  }, [open]);

  function pick(next: string) {
    onChange(next);
    setOpen(false);
    setQuery("");
  }

  function close() {
    setOpen(false);
    setQuery("");
  }

  return (
    <div className={className ?? ""}>
      <input type="hidden" name={id} value={value} readOnly />
      <button
        type="button"
        id={id}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(true)}
        className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-line bg-cream px-3 py-2.5 text-left text-base text-ink motion-safe:transition-colors hover:border-maroon disabled:opacity-60"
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
      <Modal
        open={open}
        onClose={close}
        title={label}
        variant="centered"
        autofocusClose={!searchable}
        bodyClassName="px-3 py-3"
      >
        {searchable ? (
          <div className="border-b border-line pb-2">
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
        ) : null}
        {filtered.length === 0 ? (
          <p className="px-3 py-2.5 text-center text-sm italic text-muted">Tidak ada hasil</p>
        ) : (
          <div ref={listRef} role="listbox" aria-label={label} className="max-h-[55vh] overflow-y-auto">
            {filtered.map((option) => {
              const isSelected = option.value === value;
              const isPlaceholder = option.value === "";
              return (
                <button
                  key={option.value || "placeholder"}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => pick(option.value)}
                  className={`flex min-h-11 w-full items-center gap-2 border-b border-line px-3 py-2 text-left text-[13px] font-medium last:border-b-0 motion-safe:transition-colors hover:bg-paper ${
                    isSelected ? "bg-paper font-bold text-maroon-deep" : ""
                  } ${isPlaceholder ? "opacity-70" : ""}`}
                >
                  <span className="min-w-0 flex-1">{option.label}</span>
                  {isSelected ? (
                    <span aria-hidden="true" className="font-bold text-maroon">
                      ✓
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        )}
      </Modal>
    </div>
  );
}
