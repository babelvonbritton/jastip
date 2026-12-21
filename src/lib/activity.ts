import type { JastipDatabase } from "./db/index";

export type ActivityKind = "money" | "status" | "new" | "edit" | "delete" | "data";
export type ActivityRefType = "order" | "invoice" | "buyer" | "product" | "batch";

export interface ActivityEntry {
  id?: number;
  at: string;
  kind: ActivityKind;
  text: string;
  refType?: ActivityRefType;
  refId?: number | string;
}

export const ACTIVITY_RETENTION_DAYS = 7;
export const ACTIVITY_MAX_ENTRIES = 50;

export function shortName(name: string, max = 28): string {
  const clean = (name || "").trim();
  if (clean.length <= max) return clean;
  return clean.slice(0, max - 1).trimEnd() + "…";
}

export function pruneActivity(
  entries: ActivityEntry[],
  now = new Date(),
): ActivityEntry[] {
  const cutoff = now.getTime() - ACTIVITY_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  return [...entries]
    .filter((e) => new Date(e.at).getTime() >= cutoff)
    .sort((a, b) => b.at.localeCompare(a.at) || (b.id ?? 0) - (a.id ?? 0))
    .slice(0, ACTIVITY_MAX_ENTRIES);
}

export function relativeTimeId(at: string, now = new Date()): string {
  const then = new Date(at);
  const ms = now.getTime() - then.getTime();
  if (Number.isNaN(ms) || ms < 60_000) return "baru saja";
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `${minutes} menit lalu`;
  const hours = Math.floor(minutes / 60);
  const sameDay =
    then.getFullYear() === now.getFullYear() &&
    then.getMonth() === now.getMonth() &&
    then.getDate() === now.getDate();
  if (sameDay && hours < 24) return `${hours} jam lalu`;
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(then)) / 86_400_000);
  if (days <= 1) return "Kemarin";
  return `${days} hari lalu`;
}

// Full-list grouping: Hari ini / Kemarin / Indonesian date.
export function groupActivityByDay(
  entries: ActivityEntry[],
  now = new Date(),
): { label: string; entries: ActivityEntry[] }[] {
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const groups: { label: string; entries: ActivityEntry[] }[] = [];
  for (const entry of entries) {
    const then = new Date(entry.at);
    const days = Math.round((startOf(now) - startOf(then)) / 86_400_000);
    const label =
      days <= 0
        ? "Hari ini"
        : days === 1
          ? "Kemarin"
          : new Intl.DateTimeFormat("id-ID", {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
            }).format(then);
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.entries.push(entry);
    else groups.push({ label, entries: [entry] });
  }
  return groups;
}

export interface ActivityRepository {
  list(): Promise<ActivityEntry[]>;
  add(entry: Omit<ActivityEntry, "id">): Promise<void>;
  purge(): Promise<void>;
  clear(): Promise<void>;
}

export class DexieActivityRepository implements ActivityRepository {
  constructor(private readonly db: JastipDatabase) {}

  async list(): Promise<ActivityEntry[]> {
    const rows = (await this.db.activity
      .orderBy("at")
      .reverse()
      .toArray()) as ActivityEntry[];
    return pruneActivity(rows);
  }

  async add(entry: Omit<ActivityEntry, "id">): Promise<void> {
    await this.db.activity.add(entry as ActivityEntry);
    await this.purge();
  }

  async purge(): Promise<void> {
    const cutoff = new Date(
      Date.now() - ACTIVITY_RETENTION_DAYS * 24 * 60 * 60 * 1000,
    ).toISOString();
    await this.db.activity.where("at").below(cutoff).delete();
    const count = await this.db.activity.count();
    if (count > ACTIVITY_MAX_ENTRIES) {
      const oldest = await this.db.activity
        .orderBy("at")
        .limit(count - ACTIVITY_MAX_ENTRIES)
        .primaryKeys();
      await this.db.activity.bulkDelete(oldest);
    }
  }

  async clear(): Promise<void> {
    await this.db.activity.clear();
  }
}
