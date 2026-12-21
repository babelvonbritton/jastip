// Copyable plain-text diagnostic block for one logged failure, so
// the user can paste it to whoever is troubleshooting. Contains
// only the safe fields the log stores, plus app version and the
// browser user agent.
import { version as APP_VERSION } from "../../../package.json";
import type { ErrorLogEntry } from "./log";

export interface DiagnosticFields {
  at: string;
  code: string;
  operation: string;
  errorName: string;
  detail?: string;
}

// Display time in the device timezone; stored timestamps stay UTC
// ISO in the database, only the presentation is localized.
export function formatDisplayTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "short",
  }).format(date);
}

// Formats the diagnostic block exactly as it is copied.
export function formatDiagnostic(entry: DiagnosticFields): string {
  const lines = [
    `ByShu v${APP_VERSION} — laporan error`,
    `Waktu: ${formatDisplayTime(entry.at)} (${entry.at})`,
    `Kode: ${entry.code}`,
    `Operasi: ${entry.operation}`,
    `Error: ${entry.errorName}`,
  ];
  if (entry.detail) lines.push(`Detail: ${entry.detail}`);
  if (typeof navigator !== "undefined") {
    lines.push(`Perangkat: ${navigator.userAgent}`);
  }
  return lines.join("\n");
}

export function entryDiagnostic(entry: ErrorLogEntry): string {
  return formatDiagnostic(entry);
}

// Copies text via the clipboard API, falling back to a temporary
// textarea for browsers/webviews without clipboard permission.
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}
