"use client";

// Sinkronisasi cloud section (v1.5.0), per the approved mockup:
// opt-in switch off by default, login state, active state with
// queue/conflict badge, account management + audit for super
// admins, conflict review with per-field diff.

import { useCallback, useEffect, useState } from "react";
import Modal from "@/components/Modal";
import { AppIcon } from "@/components/icons";
import { toast } from "@/lib/toast";
import { syncEngine, kindLabel } from "@/lib/sync/engine";
import { useSyncState } from "@/lib/sync/useSyncState";
import {
  syncErrorMessage,
  type AccountWire,
  type AuditWire,
  type UsageWire,
} from "@/lib/sync/api";
import {
  copyText,
  formatDiagnostic,
  formatDisplayTime,
} from "@/lib/errors/diagnostics";
import type { SyncConflictEntry, SyncRole } from "@/lib/sync/types";
import { downloadBlob } from "@/components/BackupBar";
import { auditExportRecord, buildLogZip } from "@/lib/logs/export";

const btn =
  "inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-maroon motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-60";
const btnPrimary =
  "inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-maroon px-4 py-2 text-sm font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-60";
const btnDanger =
  "inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#fecaca] bg-[#fef2f2] px-4 py-2 text-sm font-semibold text-[#b91c1c] motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-60";
const note =
  "mt-3 rounded-[10px] border border-dashed border-line bg-paper px-3 py-2.5 text-xs leading-relaxed text-muted";

export function roleLabel(role: SyncRole | string): string {
  if (role === "super_admin") return "Super admin";
  if (role === "full_access") return "Akses penuh";
  return "Hanya lihat";
}

// Short name for chips: the editable chip name first, then the
// Google profile name, else the email local part.
export function chipName(
  name: string | null,
  email?: string,
  chip?: string | null,
): string {
  if (chip) return chip;
  if (name) return name;
  if (email) return email.split("@")[0];
  return "Pengguna";
}

function formatWhen(iso: string | null): string {
  if (!iso) return "belum pernah";
  const date = new Date(iso);
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  const time = date.toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return sameDay
    ? `hari ini ${time}`
    : `${date.toLocaleDateString("id-ID", { day: "numeric", month: "short" })} ${time}`;
}

function NameChip({ name, role }: { name: string; role?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-green-pale py-1 pl-1 pr-2.5 text-xs font-semibold text-[#065f46]">
      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-teal-brand text-[11px] font-bold text-white">
        {name.slice(0, 1).toUpperCase()}
      </span>
      {name}
      {role ? ` · ${roleLabel(role)}` : ""}
    </span>
  );
}

// Copies the plain-text diagnostic block for the last failure.
export function CopyDiagnosticButton({
  diagnostic,
}: {
  diagnostic: string;
}) {
  return (
    <button
      type="button"
      className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-2 text-xs font-semibold text-maroon motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
      onClick={() =>
        void copyText(diagnostic).then((ok) =>
          toast(ok ? "Detail error disalin" : "Gagal menyalin detail error"),
        )
      }
    >
      <AppIcon name="clipboard" size={14} />
      Salin detail
    </button>
  );
}

export default function SyncSection({
  onRefresh,
}: {
  onRefresh: () => Promise<unknown>;
}) {
  const state = useSyncState();
  const [conflictsOpen, setConflictsOpen] = useState(false);
  const on = state.phase !== "off";
  const busy = state.phase === "checking" || state.phase === "syncing";

  async function toggle() {
    if (on) await syncEngine.disable();
    else await syncEngine.enable();
  }

  return (
    <>
      <section className="mb-4 rounded-xl border border-line bg-cream p-4 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[11px] bg-amber-pale text-amber-brand">
            <AppIcon name="cloud" size={20} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-bold text-maroon-deep">
              Sinkronisasi cloud
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">
              {state.phase === "needs-login"
                ? "Masuk dengan akun Google yang terdaftar untuk mulai menyinkronkan."
                : on
                  ? "Data tersinkron otomatis antar perangkat."
                  : "Cadangkan dan samakan data antar perangkat lewat akun Google."}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-label="Sinkronisasi cloud"
            disabled={busy}
            onClick={() => void toggle()}
            className={`relative h-8 w-14 shrink-0 rounded-full motion-safe:transition-colors motion-safe:duration-200 disabled:opacity-60 ${
              on ? "bg-teal-brand" : "bg-line"
            }`}
          >
            <span
              className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow motion-safe:transition-all motion-safe:duration-200 ${
                on ? "left-7" : "left-1"
              }`}
            />
          </button>
        </div>

        {state.message ? (
          <div role="status" className={note}>
            <p>{state.message}</p>
            {state.lastError ? (
              <CopyDiagnosticButton
                diagnostic={formatDiagnostic(state.lastError)}
              />
            ) : null}
          </div>
        ) : null}

        {state.phase === "off" && !state.message ? (
          <p className={note}>
            Selama mati, aplikasi tidak menghubungi server sama sekali dan
            data hanya tersimpan di perangkat ini, persis seperti sekarang.
          </p>
        ) : null}

        {state.phase === "needs-login" ? (
          <>
            <button
              type="button"
              className={`${btnPrimary} mt-3`}
              onClick={() => syncEngine.login()}
            >
              Masuk dengan Google
            </button>
            <p className={note}>
              Sesudah masuk, data di perangkat ini diunggah sebagai salinan
              awal. Akun yang tidak terdaftar akan ditolak.
            </p>
          </>
        ) : null}

        {state.account && state.phase !== "needs-login" ? (
          <>
            <div className="my-3.5 h-px bg-line" />
            <NameChip
              name={chipName(state.account.displayName, state.account.email, state.account.chipName)}
              role={state.account.role}
            />
            {state.account.role === "read_only" ? (
              <span className="ml-2 inline-flex items-center rounded-full bg-[#e0f2fe] px-2.5 py-1 text-xs font-semibold text-[#075985]">
                Mode hanya lihat
              </span>
            ) : null}
            <p className="mt-2.5 text-xs leading-relaxed text-ink2">
              Terakhir tersinkron <b>{formatWhen(state.lastSyncAt)}</b>
              <br />
              Antrean perubahan <b>{state.queueCount}</b>
              {state.conflictCount > 0 ? (
                <>
                  {" · "}Konflik belum ditinjau
                  <span className="ml-1.5 inline-block min-w-[18px] rounded-full bg-amber px-1.5 py-px text-center text-[11px] font-bold text-white">
                    {state.conflictCount}
                  </span>
                </>
              ) : (
                <> · Konflik belum ditinjau <b>0</b></>
              )}
            </p>
            {state.progress ? (
              <div className="mt-3">
                <p className="text-xs text-muted">
                  {state.progress.label} · {state.progress.done}/
                  {state.progress.total}
                </p>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-line">
                  <div
                    className="h-full rounded-full bg-teal-brand motion-safe:transition-all motion-safe:duration-300"
                    style={{
                      width: `${state.progress.total ? Math.round((state.progress.done / state.progress.total) * 100) : 0}%`,
                    }}
                  />
                </div>
              </div>
            ) : null}
            {state.queueCount > 0 && state.account.role === "read_only" ? (
              <button
                type="button"
                className={`${btn} mt-3 w-full`}
                onClick={() => void syncEngine.discardOutbox()}
              >
                Buang perubahan tertahan
              </button>
            ) : null}
            <div className="mt-3.5 flex gap-2.5">
              <button
                type="button"
                className={`${btn} flex-[1.5] whitespace-nowrap px-2`}
                disabled={busy}
                onClick={() => void syncEngine.syncNow(true)}
              >
                <AppIcon
                  name="refresh"
                  size={15}
                  className={state.phase === "syncing" ? "animate-spin" : ""}
                />
                Sinkronkan sekarang
              </button>
              <button
                type="button"
                className={btnDanger}
                onClick={() => void syncEngine.logout()}
              >
                Keluar
              </button>
            </div>
            {state.conflictCount > 0 ? (
              <button
                type="button"
                className={`${btn} mt-2.5 w-full`}
                onClick={() => setConflictsOpen(true)}
              >
                Tinjau konflik sinkronisasi
              </button>
            ) : null}
          </>
        ) : null}
      </section>

      {state.account && state.phase !== "off" && state.phase !== "needs-login" ? (
        <CloudUsageCard refreshKey={state.lastSyncAt} />
      ) : null}

      {state.account?.role === "super_admin" && state.phase !== "off" ? (
        <AccountManagement />
      ) : null}

      <ConflictsModal
        open={conflictsOpen}
        onClose={() => setConflictsOpen(false)}
        readOnly={state.account?.role === "read_only"}
        onRefresh={onRefresh}
      />
    </>
  );
}


// Neon Free plan limits, labeled as such in the card; the used
// figures always come measured from GET /api/usage.
const DB_LIMIT_BYTES = 1024 * 1024 * 1024;
const IMAGE_LIMIT_BYTES = 5 * 1024 * 1024 * 1024;


// Human byte size for measured figures (binary units, id-ID digits).
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = units[0];
  for (const next of units.slice(1)) {
    if (value < 1024) break;
    value /= 1024;
    unit = next;
  }
  return `${value.toLocaleString("id-ID", { maximumFractionDigits: 2 })} ${unit}`;
}

function UsageBar({
  label,
  usedBytes,
  limitBytes,
  limitLabel,
}: {
  label: string;
  usedBytes: number;
  limitBytes: number;
  limitLabel: string;
}) {
  const percent = Math.min(100, (usedBytes / limitBytes) * 100);
  return (
    <div className="mt-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-semibold text-ink2">{label}</span>
        <span className="text-xs text-muted">
          {formatBytes(usedBytes)} dari {limitLabel} ·{" "}
          {percent.toLocaleString("id-ID", { maximumFractionDigits: 1 })}%
        </span>
      </div>
      <div
        className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-line"
        role="progressbar"
        aria-valuenow={Math.round(percent)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
      >
        <div
          className="h-full rounded-full bg-maroon motion-safe:transition-all motion-safe:duration-300"
          style={{
            width: `${percent}%`,
            backgroundColor: percent > 80 ? "#ef4444" : undefined,
          }}
        />
      </div>
    </div>
  );
}

// Real Neon usage card, rendered only while connected (switch on
// and logged in). Figures are fetched fresh on mount and after each
// sync; a failed fetch shows the error with a copyable diagnostic
// and marks any older figures with their fetch time, never passing
// them off as current.
export function CloudUsageCard({
  refreshKey,
}: {
  refreshKey: string | null;
}) {
  const [usage, setUsage] = useState<UsageWire | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorDiagnostic, setErrorDiagnostic] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const fresh = await syncEngine.fetchUsage();
      setUsage(fresh);
      setError(null);
      setErrorDiagnostic(null);
    } catch (err) {
      syncEngine.reportFailure("SYNC_USAGE", "sync.usage", err);
      setError(syncErrorMessage(err, "SYNC_USAGE"));
      setErrorDiagnostic(
        formatDiagnostic({
          at: new Date().toISOString(),
          code: "SYNC_USAGE",
          operation: "sync.usage",
          errorName: err instanceof Error ? err.name : "Error",
          detail: syncEngine.getState().lastError?.detail,
        }),
      );
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  return (
    <section className="mb-4 rounded-xl border border-line bg-cream p-4 shadow-sm">
      <h2 className="flex items-center gap-2 text-sm font-bold text-maroon-deep">
        <AppIcon name="package" size={16} />
        Kapasitas Cloud
      </h2>
      {error ? (
        <div className={note}>
          <p>{error}</p>
          {errorDiagnostic ? (
            <CopyDiagnosticButton diagnostic={errorDiagnostic} />
          ) : null}
          <button
            type="button"
            className="ml-2 mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-2 text-xs font-semibold text-maroon motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
            onClick={() => void load()}
          >
            <AppIcon name="refresh" size={14} />
            Coba lagi
          </button>
        </div>
      ) : null}
      {usage ? (
        <>
          {error ? (
            <p className="mt-2 text-xs text-muted">
              Angka di bawah dari pengambilan terakhir,{" "}
              {formatDisplayTime(usage.fetched_at)}.
            </p>
          ) : null}
          {usage.db_bytes !== null ? (
            <UsageBar
              label="Database"
              usedBytes={usage.db_bytes}
              limitBytes={DB_LIMIT_BYTES}
              limitLabel="1 GB"
            />
          ) : null}
          {usage.image_bytes !== null ? (
            <UsageBar
              label={`Foto (${usage.image_count.toLocaleString("id-ID")} berkas)`}
              usedBytes={usage.image_bytes}
              limitBytes={IMAGE_LIMIT_BYTES}
              limitLabel="5 GB"
            />
          ) : (
            <p className="mt-3 text-xs leading-relaxed text-muted">
              Foto: {usage.image_count.toLocaleString("id-ID")} berkas;
              ukuran sebagian foto belum tercatat di server, jadi totalnya
              tidak ditampilkan.
            </p>
          )}
          <p className="mt-2 text-xs leading-relaxed text-muted">
            Diambil {formatDisplayTime(usage.fetched_at)}.
          </p>
        </>
      ) : !error ? (
        <p className="mt-2 text-sm text-muted">Mengambil data pemakaian…</p>
      ) : null}
    </section>
  );
}

// Account list, add-by-email, role change, revoke (confirmation),
// and the audit trail. Super admins only; seeded super admins are
// locked in the list.
function AccountManagement() {
  const [accounts, setAccounts] = useState<AccountWire[] | null>(null);
  const [audit, setAudit] = useState<AuditWire[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [errorDiagnostic, setErrorDiagnostic] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [auditAllOpen, setAuditAllOpen] = useState(false);
  const [auditQuery, setAuditQuery] = useState("");
  const [auditExporting, setAuditExporting] = useState(false);
  const [selected, setSelected] = useState<AccountWire | null>(null);

  const load = useCallback(async () => {
    try {
      const api = syncEngine.adminApi();
      const [list, trail] = await Promise.all([api.listAccounts(), api.audit()]);
      setAccounts(list.accounts);
      setAudit(trail.audit);
      setError(null);
      setErrorDiagnostic(null);
    } catch (err) {
      syncEngine.reportFailure("SYNC_ADMIN", "sync.admin.load", err);
      setError(syncErrorMessage(err, "SYNC_ADMIN"));
      setErrorDiagnostic(
        formatDiagnostic({
          at: new Date().toISOString(),
          code: "SYNC_ADMIN",
          operation: "sync.admin.load",
          errorName: err instanceof Error ? err.name : "Error",
          detail: syncEngine.getState().lastError?.detail,
        }),
      );
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredAudit = audit.filter((entry) => {
    const q = auditQuery.trim().toLowerCase();
    if (!q) return true;
    return `${chipName(entry.actor_name)} ${entry.actor_email ?? ""} ${entry.target_email ?? ""} ${auditText(entry)}`
      .toLowerCase()
      .includes(q);
  });

  // One audit row: inline stays chip-name only; Lihat semua adds
  // the actor (and target) email as a muted secondary line.
  function auditRow(entry: AuditWire, showEmail = false) {
    const emails = showEmail
      ? [entry.actor_email, entry.target_email].filter(
          (email, i, all): email is string =>
            Boolean(email) && all.indexOf(email) === i,
        )
      : [];
    return (
      <div
        key={entry.id}
        className="flex items-start gap-2.5 border-t border-line py-2 text-xs leading-relaxed text-ink2 first:border-t-0"
      >
        <NameChip name={chipName(entry.actor_name)} />
        <span className="min-w-0 flex-1">
          {auditText(entry)}
          {emails.map((email, i) => (
            <span key={email} className="block break-all text-[11px] leading-snug text-muted">
              {i > 0 ? "\u2192 " : ""}
              {email}
            </span>
          ))}
        </span>
        <span className="shrink-0 text-muted">{formatWhen(entry.at)}</span>
      </div>
    );
  }

  // Exports the audit trail as ZIP (JSON + CSV), chip name + email.
  async function exportAudit() {
    if (auditExporting) return;
    setAuditExporting(true);
    try {
      const { blob, filename, count } = await buildLogZip(
        "catatan-akses",
        audit.map((entry) =>
          auditExportRecord(
            entry,
            chipName(entry.actor_name),
            entry.target_name ? chipName(entry.target_name) : "",
            auditText(entry),
          ),
        ),
      );
      downloadBlob(blob, filename);
      toast(`Catatan akses diekspor: ${count} catatan (${filename}).`);
    } catch (err) {
      syncEngine.reportFailure("EXPORT_AUDIT", "audit.export", err);
      toast("Gagal export catatan akses. Detail tercatat di Log Error.");
    } finally {
      setAuditExporting(false);
    }
  }

  return (
    <>
      <section className="mb-4 rounded-xl border border-line bg-cream p-4 shadow-sm">
        <h2 className="text-sm font-bold text-maroon-deep">Akun dengan akses</h2>
        <p className="mt-0.5 text-xs leading-relaxed text-muted">
          Siapa saja yang boleh masuk dan menyinkronkan data toko ini.
        </p>
        {error ? (
          <div className={note}>
            <p>{error}</p>
            {errorDiagnostic ? (
              <CopyDiagnosticButton diagnostic={errorDiagnostic} />
            ) : null}
          </div>
        ) : null}
        {accounts === null && !error ? (
          <p className="mt-3 text-sm text-muted">Memuat...</p>
        ) : null}
        <div className="mt-1">
          {(accounts ?? []).map((account) => {
            const name = chipName(account.display_name, account.email, account.chip_name);
            return (
              <button
                key={account.email}
                type="button"
                onClick={() => setSelected(account)}
                className="flex w-full items-center gap-2.5 border-t border-line py-2.5 text-left first:border-t-0"
              >
                <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full bg-teal-brand text-sm font-bold text-white">
                  {name.slice(0, 1).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-ink">
                    {account.display_name ?? account.email}
                  </span>
                  <span className="block truncate text-xs text-muted">
                    {account.display_name ? `${account.email} · ` : ""}
                    {account.last_login_at
                      ? `Terakhir masuk ${formatWhen(account.last_login_at)}`
                      : "Belum pernah masuk"}
                  </span>
                </span>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                    account.role === "super_admin"
                      ? "bg-amber-pale text-amber-brand"
                      : account.role === "full_access"
                        ? "bg-green-pale text-[#065f46]"
                        : "bg-[#e0f2fe] text-[#075985]"
                  }`}
                >
                  {roleLabel(account.role)}
                </span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className={`${btnPrimary} mt-2`}
          onClick={() => setAddOpen(true)}
        >
          Tambah akun
        </button>
        <p className={note}>
          Super admin tidak bisa diturunkan atau dicabut dari sini, supaya
          tidak ada yang terkunci keluar. Mengetuk akun membuka nama chip
          yang bisa diubah, pilihan role, dan cabut akses.
        </p>
      </section>

      <section className="mb-4 rounded-xl border border-line bg-cream p-4 shadow-sm">
        <h2 className="text-sm font-bold text-maroon-deep">Catatan akses</h2>
        {audit.length === 0 ? (
          <p className="mt-2 text-sm text-muted">Belum ada catatan.</p>
        ) : (
          <>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              {audit.length} catatan (maksimal 500 catatan atau 7 hari terakhir)
              {audit.length > 5 ? ", menampilkan 5 terbaru" : ""}.
            </p>
            {audit.slice(0, 5).map((entry) => auditRow(entry))}
            <div className="mt-3 flex flex-wrap gap-2">
              {audit.length > 5 ? (
                <button
                  type="button"
                  onClick={() => setAuditAllOpen(true)}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-white px-4 py-2 text-sm font-semibold text-maroon motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
                >
                  Lihat semua
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => void exportAudit()}
                disabled={auditExporting}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-white px-4 py-2 text-sm font-semibold text-maroon motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-60"
              >
                <AppIcon name="download" size={16} />
                {auditExporting ? "Mengekspor..." : "Export"}
              </button>
            </div>
          </>
        )}
      </section>

      <Modal
        open={auditAllOpen}
        onClose={() => setAuditAllOpen(false)}
        title="Catatan akses"
      >
        <p className="text-xs leading-relaxed text-muted">
          Maksimal 500 catatan atau 7 hari terakhir, mana yang tercapai lebih dulu. Yang terlama terhapus otomatis.
        </p>
        <input
          type="search"
          value={auditQuery}
          onChange={(e) => setAuditQuery(e.target.value)}
          placeholder="Cari nama atau aktivitas..."
          aria-label="Cari catatan akses"
          className="mt-3 min-h-11 w-full rounded-xl border border-line bg-white px-3.5 text-sm text-ink outline-none focus:border-maroon"
        />
        {filteredAudit.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">
            Tidak ada catatan yang cocok.
          </p>
        ) : (
          <div className="mt-1">{filteredAudit.map((entry) => auditRow(entry, true))}</div>
        )}
      </Modal>

      <AddAccountModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onDone={() => void load()}
      />
      <AccountDetailModal
        account={selected}
        onClose={() => setSelected(null)}
        onDone={() => void load()}
      />
    </>
  );
}

// One audit line in plain Indonesian, name chips only.
function auditText(entry: AuditWire): string {
  const target = entry.target_name ? chipName(entry.target_name) : "";
  const role = typeof entry.detail?.role === "string" ? roleLabel(entry.detail.role) : "";
  switch (entry.action) {
    case "account_add":
      return `menambah ${target} sebagai ${role}`;
    case "account_role":
      return `mengubah role ${target} menjadi ${role}`;
    case "account_remove":
      return `mencabut akses ${target}`;
    case "account_chip":
      return typeof entry.detail?.chip_name === "string" && entry.detail.chip_name
        ? `mengubah nama chip ${target} menjadi ${entry.detail.chip_name}`
        : `mengosongkan nama chip ${target}`;
    case "conflict_apply":
      return "menerapkan versi konflik";
    case "conflict_dismiss":
      return "mengabaikan konflik";
    case "epoch_bump":
      return "mengganti dataset (restore/hapus data)";
    default:
      return entry.action;
  }
}

function RolePicker({
  value,
  onChange,
}: {
  value: "full_access" | "read_only";
  onChange: (role: "full_access" | "read_only") => void;
}) {
  const options = [
    { value: "full_access" as const, label: "Akses penuh", hint: "lihat, ubah, sinkron" },
    { value: "read_only" as const, label: "Hanya lihat", hint: "lihat, cetak, ekspor" },
  ];
  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-line bg-white">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={`flex w-full items-center justify-between px-3.5 py-3 text-left text-sm first:border-t-0 ${
            value === option.value ? "font-semibold text-maroon" : "text-ink"
          } border-t border-line`}
        >
          <span>{option.label}</span>
          {value === option.value ? (
            <AppIcon name="check" size={16} />
          ) : (
            <span className="text-xs text-muted">{option.hint}</span>
          )}
        </button>
      ))}
    </div>
  );
}

function AddAccountModal({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"full_access" | "read_only">("read_only");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    try {
      await syncEngine.adminApi().addAccount(email.trim(), role);
      toast("Akun ditambahkan");
      setEmail("");
      onClose();
      onDone();
    } catch (err) {
      syncEngine.reportFailure("SYNC_ADMIN", "sync.admin.add", err);
      toast(syncErrorMessage(err, "SYNC_ADMIN"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Tambah akun">
      <p className="text-sm leading-relaxed text-ink2">
        Masukkan email Google orangnya. Ia bisa langsung masuk sesudah ini,
        tanpa undangan terpisah.
      </p>
      <input
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="nama@gmail.com"
        aria-label="Email Google"
        className="mt-3 min-h-11 w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-maroon"
      />
      <RolePicker value={role} onChange={setRole} />
      <p className={note}>
        Hanya lihat tetap boleh mencetak dan mengekspor, tapi tidak bisa
        mengubah apa pun.
      </p>
      <button
        type="button"
        className={`${btnPrimary} mt-3`}
        disabled={busy || !email.includes("@")}
        onClick={() => void submit()}
      >
        Tambah
      </button>
    </Modal>
  );
}

function AccountDetailModal({
  account,
  onClose,
  onDone,
}: {
  account: AccountWire | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [role, setRole] = useState<"full_access" | "read_only">("read_only");
  const [chip, setChip] = useState("");
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (account) {
      setRole(account.role === "full_access" ? "full_access" : "read_only");
      setChip(account.chip_name ?? "");
      setConfirmRevoke(false);
    }
  }, [account]);

  if (!account) return null;
  const name = chipName(account.display_name, account.email, account.chip_name);
  const locked = account.role === "super_admin";

  async function saveChip() {
    setBusy(true);
    try {
      await syncEngine.adminApi().setChipName(account!.email, chip.trim());
      toast(
        chip.trim()
          ? `Nama chip menjadi ${chip.trim()}`
          : "Nama chip dikosongkan, kembali ke nama Google",
      );
      onDone();
    } catch (err) {
      syncEngine.reportFailure("SYNC_ADMIN", "sync.admin.chip", err);
      toast(syncErrorMessage(err, "SYNC_ADMIN"));
    } finally {
      setBusy(false);
    }
  }

  async function changeRole(next: "full_access" | "read_only") {
    setRole(next);
    setBusy(true);
    try {
      await syncEngine.adminApi().setAccountRole(account!.email, next);
      toast(`Role ${name} menjadi ${roleLabel(next)}`);
      onDone();
    } catch (err) {
      syncEngine.reportFailure("SYNC_ADMIN", "sync.admin.role", err);
      toast(syncErrorMessage(err, "SYNC_ADMIN"));
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    setBusy(true);
    try {
      await syncEngine.adminApi().removeAccount(account!.email);
      toast(`Akses ${name} dicabut`);
      onClose();
      onDone();
    } catch (err) {
      syncEngine.reportFailure("SYNC_ADMIN", "sync.admin.revoke", err);
      toast(syncErrorMessage(err, "SYNC_ADMIN"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={name}>
      <p className="text-sm text-muted">
        {account.email} ·{" "}
        {account.last_login_at
          ? `Terakhir masuk ${formatWhen(account.last_login_at)}`
          : "Belum pernah masuk"}
      </p>
      <label
        htmlFor="chip-name"
        className="mt-4 block text-xs font-bold uppercase tracking-wide text-muted"
      >
        Nama chip
      </label>
      <div className="mt-1.5 flex gap-2.5">
        <input
          id="chip-name"
          type="text"
          value={chip}
          maxLength={24}
          onChange={(e) => setChip(e.target.value)}
          placeholder={chipName(account.display_name, account.email)}
          aria-label="Nama chip"
          className="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-maroon"
        />
        <button
          type="button"
          className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl bg-maroon px-4 py-2 text-sm font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-60"
          disabled={busy || chip.trim() === (account.chip_name ?? "")}
          onClick={() => void saveChip()}
        >
          Simpan
        </button>
      </div>
      <p className="mt-1.5 text-xs leading-relaxed text-muted">
        Nama pendek yang tampil di chip, catatan akses, dan konflik.
        Kosongkan untuk kembali ke nama Google.
      </p>
      {locked ? (
        <p className={note}>
          Super admin: role terkunci dan akses tidak bisa dicabut dari
          sini, hanya nama chip yang bisa diubah.
        </p>
      ) : (
        <RolePicker value={role} onChange={(next) => void changeRole(next)} />
      )}
      {locked ? null : confirmRevoke ? (
        <>
          <p className={note}>
            Cabut akses {name}? Sesi login-nya langsung mati di semua
            perangkat.
          </p>
          <div className="mt-3 flex gap-2.5">
            <button
              type="button"
              className={btn}
              disabled={busy}
              onClick={() => setConfirmRevoke(false)}
            >
              Batal
            </button>
            <button
              type="button"
              className={btnDanger}
              disabled={busy}
              onClick={() => void revoke()}
            >
              Ya, cabut akses
            </button>
          </div>
        </>
      ) : (
        <button
          type="button"
          className={`${btnDanger} mt-3 w-full`}
          disabled={busy}
          onClick={() => setConfirmRevoke(true)}
        >
          Cabut akses {name}
        </button>
      )}
    </Modal>
  );
}

const FIELD_LABELS: Record<string, string> = {
  status: "Status",
  name: "Nama",
  code: "Kode",
  qty: "Qty",
  jpy: "Harga ¥",
  idr: "Harga Rp",
  hargaBeli: "Harga beli",
  kursBeli: "Kurs beli",
  kursJualCustom: "Kurs jual khusus",
  weight: "Berat",
  note: "Catatan",
  batch: "Batch",
  invNo: "Nomor invoice",
  buyerName: "Customer",
  buyerCity: "Kota customer",
  date: "Tanggal",
  city: "Kota",
  wa: "WhatsApp",
  ongkir: "Ongkir",
  diskon: "Diskon",
  month: "Bulan",
  payments: "Pembayaran",
  orderIds: "Pesanan di invoice",
  folderId: "Folder",
  archived: "Diarsipkan",
  _archived: "Diarsipkan",
};

function fieldValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Ya" : "Tidak";
  if (Array.isArray(value)) return `${value.length} item`;
  if (typeof value === "object") return "…";
  return String(value);
}

// Changed fields between the live record and the losing copy.
export function conflictDiff(
  current: Record<string, unknown> | null,
  losing: Record<string, unknown> | null,
): { label: string; current: string; losing: string }[] {
  if (!losing) return [];
  const keys = new Set([
    ...Object.keys(current ?? {}),
    ...Object.keys(losing),
  ]);
  const rows: { label: string; current: string; losing: string }[] = [];
  for (const key of keys) {
    if (key === "_syncImages" || key === "img" || key === "updatedAt") continue;
    const a = JSON.stringify(current?.[key] ?? null);
    const b = JSON.stringify(losing[key] ?? null);
    if (a !== b) {
      rows.push({
        label: FIELD_LABELS[key] ?? key,
        current: fieldValue(current?.[key]),
        losing: fieldValue(losing[key]),
      });
    }
  }
  return rows;
}

function ConflictsModal({
  open,
  onClose,
  readOnly,
  onRefresh,
}: {
  open: boolean;
  onClose: () => void;
  readOnly: boolean;
  onRefresh: () => Promise<unknown>;
}) {
  const [conflicts, setConflicts] = useState<SyncConflictEntry[]>([]);
  const [currents, setCurrents] = useState<
    Record<number, Record<string, unknown> | null>
  >({});
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    const list = await syncEngine.listConflicts();
    setConflicts(list);
    const map: Record<number, Record<string, unknown> | null> = {};
    for (const conflict of list) {
      map[conflict.id] = await syncEngine.currentPayload(
        conflict.kind,
        conflict.recordId,
      );
    }
    setCurrents(map);
  }, []);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  async function resolve(id: number, action: "apply" | "dismiss") {
    setBusyId(id);
    try {
      await syncEngine.resolveConflict(id, action);
      toast(action === "apply" ? "Versi konflik diterapkan" : "Konflik diabaikan");
      await load();
      await onRefresh();
      if (conflicts.length <= 1) onClose();
    } catch (err) {
      toast(syncErrorMessage(err, "SYNC_CONFLICT"));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Konflik sinkronisasi">
      {conflicts.length === 0 ? (
        <p className="text-sm text-muted">Tidak ada konflik yang belum ditinjau.</p>
      ) : (
        conflicts.map((conflict) => {
          const diff = conflictDiff(currents[conflict.id] ?? null, conflict.losingPayload);
          return (
            <div
              key={conflict.id}
              className="mb-3 rounded-xl border border-line bg-cream p-3.5 last:mb-0"
            >
              <p className="text-sm font-semibold text-ink">
                {kindLabel(conflict.kind)} #{conflict.recordId}
                {conflict.losingDeleted ? " · versi terhapus" : ""}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                Versi tersimpan dari{" "}
                <NameChip name={chipName(conflict.loserName)} /> ·{" "}
                {formatWhen(conflict.loserUpdatedAt)}
              </p>
              {diff.length > 0 ? (
                <div className="mt-2.5 overflow-hidden rounded-lg border border-line">
                  <div className="grid grid-cols-[1fr_1fr_1fr] gap-2 bg-paper px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-wide text-muted">
                    <span>Field</span>
                    <span>Sekarang</span>
                    <span>Versi tersimpan</span>
                  </div>
                  {diff.map((row) => (
                    <div
                      key={row.label}
                      className="grid grid-cols-[1fr_1fr_1fr] gap-2 border-t border-line px-2.5 py-1.5 text-xs text-ink2"
                    >
                      <span className="font-semibold">{row.label}</span>
                      <span className="break-words">{row.current}</span>
                      <span className="break-words">{row.losing}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-2 text-xs text-muted">
                  Isi kedua versi sama di field yang terlihat.
                </p>
              )}
              {readOnly ? (
                <p className={note}>
                  Mode hanya lihat: konflik bisa dilihat, tidak bisa
                  diterapkan atau diabaikan.
                </p>
              ) : (
                <div className="mt-3 flex gap-2.5">
                  <button
                    type="button"
                    className={btn}
                    disabled={busyId === conflict.id}
                    onClick={() => void resolve(conflict.id, "apply")}
                  >
                    Terapkan versi ini
                  </button>
                  <button
                    type="button"
                    className={btn}
                    disabled={busyId === conflict.id}
                    onClick={() => void resolve(conflict.id, "dismiss")}
                  >
                    Abaikan
                  </button>
                </div>
              )}
            </div>
          );
        })
      )}
    </Modal>
  );
}
