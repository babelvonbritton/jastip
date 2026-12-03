"use client";

import { useId, useMemo, useRef, useState } from "react";

// A custom date picker: a button that opens a calendar in a
// top-layer popover, with a hidden input carrying the value for the
// form. No native date input is used anywhere in the app.

function parseDate(value: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

function toValue(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export default function DatePicker({
  name,
  defaultValue = "",
  today,
  id,
  ariaInvalid,
  describedBy,
}: {
  name: string;
  defaultValue?: string;
  // Today's date as YYYY-MM-DD, in the shop timezone when the page
  // knows it; the UTC date when absent. It sets the initial view and
  // marks the today cell.
  today?: string;
  id?: string;
  ariaInvalid?: boolean;
  describedBy?: string;
}) {
  const panelId = useId();
  const popoverRef = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState(defaultValue);
  const parsed = parseDate(value);
  const now = new Date();
  const todayParts = parseDate(today ?? "") ?? {
    y: now.getUTCFullYear(),
    m: now.getUTCMonth() + 1,
    d: now.getUTCDate(),
  };
  const [viewYear, setViewYear] = useState(parsed?.y ?? todayParts.y);
  const [viewMonth, setViewMonth] = useState((parsed?.m ?? todayParts.m) - 1);
  // The default value can change after a save, when the page hands
  // back fresh values: follow it instead of keeping the first one.
  const [prevDefaultValue, setPrevDefaultValue] = useState(defaultValue);
  if (defaultValue !== prevDefaultValue) {
    setPrevDefaultValue(defaultValue);
    setValue(defaultValue);
    const next = parseDate(defaultValue);
    if (next) {
      setViewYear(next.y);
      setViewMonth(next.m - 1);
    }
  }

  // Intl formatters are built once per month view, not on every
  // render: the parent form re-renders on each keystroke, and
  // constructing DateTimeFormat objects is the most expensive part
  // of this component's render.
  const weekdayNames = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) =>
        new Intl.DateTimeFormat("id-ID", { weekday: "short" }).format(
          new Date(Date.UTC(2026, 0, 5 + i)),
        ),
      ),
    [],
  );
  const monthName = useMemo(
    () =>
      new Intl.DateTimeFormat("id-ID", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(Date.UTC(viewYear, viewMonth, 1))),
    [viewYear, viewMonth],
  );
  const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
  const firstWeekday = (new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay() + 6) % 7;
  const cells: (number | null)[] = [
    ...Array<null>(firstWeekday).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  const display = parsed
    ? new Intl.DateTimeFormat("id-ID", {
        dateStyle: "medium",
        timeZone: "UTC",
      }).format(new Date(Date.UTC(parsed.y, parsed.m - 1, parsed.d)))
    : "Pilih tanggal";

  function shiftMonth(delta: number) {
    const next = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(next.getUTCFullYear());
    setViewMonth(next.getUTCMonth());
  }

  function pick(day: number) {
    setValue(toValue(viewYear, viewMonth + 1, day));
    popoverRef.current?.hidePopover?.();
  }

  return (
    <span className="relative inline-block w-full">
      <button
        type="button"
        id={id}
        aria-describedby={describedBy}
        popoverTarget={panelId}
        className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border bg-cream px-3 py-2 text-left motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] ${ariaInvalid ? "border-maroon" : "border-line"}`}
      >
        <span>{display}</span>
        <span aria-hidden="true" className="text-muted">
          ⌄
        </span>
      </button>
      <input type="hidden" name={name} value={value} />
      <div ref={popoverRef} id={panelId} popover="auto" className="picker-panel w-72">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            aria-label="Bulan sebelumnya"
            className="min-h-11 min-w-11 rounded-full px-3 py-1 hover:bg-paper motion-safe:transition-colors motion-safe:active:scale-95"
          >
            ‹
          </button>
          <span className="font-medium">{monthName}</span>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            aria-label="Bulan berikutnya"
            className="min-h-11 min-w-11 rounded-full px-3 py-1 hover:bg-paper motion-safe:transition-colors motion-safe:active:scale-95"
          >
            ›
          </button>
        </div>
        <div className="mt-2 grid grid-cols-7 gap-1 text-center text-xs text-muted" aria-hidden="true">
          {weekdayNames.map((name) => (
            <span key={name}>{name}</span>
          ))}
        </div>
        <div className="mt-1 grid grid-cols-7 gap-1">
          {cells.map((day, i) =>
            day === null ? (
              <span key={`blank-${i}`} />
            ) : (
              <button
                key={day}
                type="button"
                onClick={() => pick(day)}
                aria-label={toValue(viewYear, viewMonth + 1, day)}
                aria-pressed={parsed?.y === viewYear && parsed?.m === viewMonth + 1 && parsed?.d === day}
                aria-current={
                  todayParts.y === viewYear && todayParts.m === viewMonth + 1 && todayParts.d === day
                    ? "date"
                    : undefined
                }
                className={`min-h-10 rounded-full py-1.5 text-sm hover:bg-paper aria-pressed:bg-maroon aria-pressed:font-semibold aria-pressed:text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-95 ${
                  todayParts.y === viewYear && todayParts.m === viewMonth + 1 && todayParts.d === day
                    ? "ring-2 ring-inset ring-amber-brand"
                    : ""
                }`}
              >
                {day}
              </button>
            ),
          )}
        </div>
      </div>
    </span>
  );
}
