"use client";

// ¥/Rp segmented switch (old price-sw buttons in the order + product
// modals): the active currency is a solid maroon chip, the idle one
// muted on cream.
export default function CurrencySwitch({
  value,
  onChange,
  labels,
}: {
  value: "jpy" | "idr";
  onChange: (cur: "jpy" | "idr") => void;
  labels: [string, string];
}) {
  return (
    <span className="inline-flex overflow-hidden rounded-lg border border-line" role="group">
      {(["jpy", "idr"] as const).map((cur, i) => (
        <button
          key={cur}
          type="button"
          aria-pressed={value === cur}
          onClick={() => onChange(cur)}
          className={`min-h-8 px-2.5 py-1 text-xs font-bold motion-safe:transition-colors motion-safe:duration-150 ${
            value === cur ? "bg-maroon text-white" : "bg-cream text-muted"
          }`}
        >
          {labels[i]}
        </button>
      ))}
    </span>
  );
}
