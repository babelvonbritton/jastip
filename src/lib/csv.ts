// Escapes one CSV cell and neutralizes spreadsheet formula prefixes.
export function csvCell(value: string | number | null | undefined): string {
  if (typeof value === "number") return String(value);
  let s = value == null ? "" : String(value);
  if (/^[\s]*[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// Always-quoted variant for builders with quoted-cell output.
export function csvQuotedCell(value: string | number | null | undefined): string {
  const cell = csvCell(value);
  return cell.startsWith('"') ? cell : `"${cell.replace(/"/g, '""')}"`;
}

// Reverses the formula-neutralizing apostrophe on re-import.
export function unescapeCsvCell(s: string): string {
  return /^'[\s]*[=+\-@\t\r]/.test(s) ? s.slice(1) : s;
}
