"use client";

import { groupActivityByDay, relativeTimeId, type ActivityEntry } from "@/lib/activity";
import { AppIcon } from "@/components/icons";

// Full activity list (Lihat semua): up to 50 entries from the last
// 7 days, grouped by day, full untrimmed text. Overlay screen like
// Sampah/Arsip, opened from the dashboard.
export function activityDotClass(kind: ActivityEntry["kind"]): string {
  switch (kind) {
    case "money":
      return "bg-teal-brand";
    case "new":
    case "delete":
      return "bg-maroon";
    default:
      return "bg-amber-brand";
  }
}

export default function ActivityListView({
  activity,
  onBack,
  onOpenEntry,
}: {
  activity: ActivityEntry[];
  onBack: () => void;
  onOpenEntry: (entry: ActivityEntry) => void;
}) {
  const groups = groupActivityByDay(activity);
  return (
    <section aria-labelledby="judul-aktivitas">
      <header className="sticky top-0 z-40 -mx-4 border-b border-line bg-paper/95 px-4 py-2 backdrop-blur-sm">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            aria-label="Kembali ke Beranda"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line bg-cream text-maroon motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-95"
          >
            <AppIcon name="back" size={18} />
          </button>
          <div>
            <h1
              id="judul-aktivitas"
              className="font-serif text-lg font-bold leading-6 text-maroon-deep"
            >
              Aktivitas Terakhir
            </h1>
            <p className="text-xs leading-4 text-muted">Catatan perubahan 7 hari terakhir</p>
          </div>
        </div>
      </header>
      <div className="pt-4">
        {activity.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted">
            Belum ada aktivitas minggu ini.
          </p>
        ) : (
          groups.map((group) => (
            <div key={group.label} className="mb-5">
              <h2 className="mb-2 text-xs font-extrabold uppercase tracking-wide text-muted">
                {group.label}
              </h2>
              <div className="rounded-2xl border border-line bg-cream px-4 py-1 shadow-sm">
                {group.entries.map((entry, i) => (
                  <button
                    key={entry.id ?? i}
                    type="button"
                    onClick={() => onOpenEntry(entry)}
                    className="flex w-full items-start gap-2.5 border-b border-line py-2.5 text-left last:border-b-0 motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.99]"
                  >
                    <span
                      aria-hidden="true"
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${activityDotClass(entry.kind)}`}
                    />
                    <span className="min-w-0 flex-1 text-sm leading-relaxed text-ink">
                      {entry.text}
                    </span>
                    <span className="shrink-0 pt-0.5 text-xs text-muted">
                      {relativeTimeId(entry.at)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
