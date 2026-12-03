"use client";

import { useId, useRef, useState } from "react";

// A custom time picker: hour and minute lists in a top-layer
// popover, with a hidden input carrying the value for the form.
// Minutes step by five; hours run 00-23. No native time input is
// used anywhere in the app.

const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, "0"));
const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));

function parseTime(value: string): { h: string; m: string } | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) return null;
  return { h: match[1], m: match[2] };
}

export default function TimePicker({
  name,
  defaultValue = "",
  id,
  ariaInvalid,
  describedBy,
}: {
  name: string;
  defaultValue?: string;
  id?: string;
  ariaInvalid?: boolean;
  describedBy?: string;
}) {
  const panelId = useId();
  const popoverRef = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState(defaultValue);
  // The default value can change after a save, when the page hands
  // back fresh values: follow it instead of keeping the first one.
  const [prevDefaultValue, setPrevDefaultValue] = useState(defaultValue);
  if (defaultValue !== prevDefaultValue) {
    setPrevDefaultValue(defaultValue);
    setValue(defaultValue);
  }
  const parsed = parseTime(value);
  const hour = parsed?.h ?? "08";
  const minute = parsed?.m ?? "00";

  function set(hourPart: string, minutePart: string) {
    setValue(`${hourPart}:${minutePart}`);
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
        <span>{value || "Pilih jam"}</span>
        <span aria-hidden="true" className="text-muted">
          ⌄
        </span>
      </button>
      <input type="hidden" name={name} value={value} />
      <div ref={popoverRef} id={panelId} popover="auto" className="picker-panel w-56">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <p className="px-2 py-1 text-xs font-medium text-muted">Jam</p>
            <div className="max-h-48 overflow-y-auto">
              {HOURS.map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => set(h, minute)}
                  aria-pressed={parsed?.h === h}
                  className="block min-h-10 w-full rounded-lg px-2 py-1.5 text-left text-sm hover:bg-paper aria-pressed:bg-maroon aria-pressed:font-semibold aria-pressed:text-white motion-safe:transition-colors"
                >
                  {h}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="px-2 py-1 text-xs font-medium text-muted">Menit</p>
            <div className="max-h-48 overflow-y-auto">
              {MINUTES.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => set(hour, m)}
                  aria-pressed={parsed?.m === m}
                  className="block min-h-10 w-full rounded-lg px-2 py-1.5 text-left text-sm hover:bg-paper aria-pressed:bg-maroon aria-pressed:font-semibold aria-pressed:text-white motion-safe:transition-colors"
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => popoverRef.current?.hidePopover?.()}
          className="mt-2 min-h-11 w-full rounded-full bg-maroon px-4 py-2 text-sm font-medium text-white hover:bg-maroon-dark motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-95"
        >
          Selesai
        </button>
      </div>
    </span>
  );
}
