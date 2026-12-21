// Durable error log (v0.9.0, Olaseena's pattern): every failure the
// app reports lands in IndexedDB with a code, the operation that
// failed, and the error's name only — never item or note text. 7-day
// retention, 500-entry cap, auto-purge on write. Newest first.
"use client";

import { useEffect, useState } from "react";
import Modal from "@/components/Modal";
import { AppIcon } from "@/components/icons";
import { toast } from "@/lib/toast";
import { ERROR_MESSAGES } from "@/lib/errors/codes";
import { formatDisplayTime } from "@/lib/errors/diagnostics";
import { copyText, entryDiagnostic } from "@/lib/errors/diagnostics";
import type { ErrorLogEntry } from "@/lib/errors/log";
import type { OrdersStore } from "@/lib/orders/store";

// The list shows the newest entries; the log itself caps at 500.
const SHOWN_ENTRIES = 50;

function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

export default function ErrorLogSection({
  store,
  refreshKey = 0,
}: {
  store: OrdersStore;
  /** Bumps whenever an action on this screen may have logged (e.g. a
      restore attempt): the list reloads so a fresh failure shows up
      without leaving Settings. */
  refreshKey?: number;
}) {
  const [entries, setEntries] = useState<ErrorLogEntry[] | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);

  async function load() {
    setEntries(await store.listErrorLog());
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  async function clear() {
    if (clearing) return;
    setClearing(true);
    try {
      await store.clearErrorLog();
      setEntries([]);
      setExpandedId(null);
      setConfirmClear(false);
      toast("Log error dibersihkan.");
    } finally {
      setClearing(false);
    }
  }

  const shown = entries?.slice(0, SHOWN_ENTRIES) ?? [];

  return (
    <div>
      {entries === null ? (
        <p className="text-sm text-muted">Memuat...</p>
      ) : entries.length === 0 ? (
        <p className="text-sm text-muted">Belum ada error tercatat.</p>
      ) : (
        <>
          <p className="mb-2 text-sm text-ink2">
            {entries.length} catatan{entries.length > SHOWN_ENTRIES ? `, menampilkan ${SHOWN_ENTRIES} terbaru` : ""}.
          </p>
          <ul className="divide-y divide-line">
            {shown.map((e) => (
              <li key={e.id}>
                <button
                  type="button"
                  aria-expanded={expandedId === e.id}
                  onClick={() => setExpandedId(expandedId === e.id ? null : (e.id ?? null))}
                  className="flex w-full items-center justify-between gap-2 py-2 text-left"
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-maroon-deep">
                      {e.code} <span className="font-semibold text-ink2">· {e.operation}</span>
                    </span>
                    <span className="block text-xs text-muted">{formatTime(e.at)}</span>
                  </span>
                  <AppIcon
                    name="chevron-right"
                    size={14}
                    className={`shrink-0 text-muted motion-safe:transition-transform motion-safe:duration-150 ${expandedId === e.id ? "rotate-90" : ""}`}
                  />
                </button>
                {expandedId === e.id ? (
                  <div className="pb-2 pl-0 text-xs leading-5 text-ink2">
                    <p>{ERROR_MESSAGES[e.code] ?? ERROR_MESSAGES.UNKNOWN}</p>
                    <p className="mt-1 text-muted">
                      {e.errorName} · {formatDisplayTime(e.at)}
                    </p>
                    {e.detail ? (
                      <p className="mt-1 break-words text-muted">{e.detail}</p>
                    ) : null}
                    <button
                      type="button"
                      className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-2 text-xs font-semibold text-maroon motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
                      onClick={() =>
                        void copyText(entryDiagnostic(e)).then((ok) =>
                          toast(
                            ok
                              ? "Detail error disalin"
                              : "Gagal menyalin detail error",
                          ),
                        )
                      }
                    >
                      <AppIcon name="clipboard" size={14} />
                      Salin detail
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-cream px-4 py-2 text-sm font-semibold text-ink motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            <AppIcon name="trash" size={16} />
            Bersihkan Log
          </button>
        </>
      )}

      <Modal open={confirmClear} onClose={() => setConfirmClear(false)} title="Bersihkan Log Error?">
        <p className="text-sm leading-relaxed text-ink2">
          Semua catatan error akan dihapus. Catatan yang sudah lebih dari 7 hari juga
          terhapus otomatis.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setConfirmClear(false)}
            className="inline-flex min-h-11 items-center rounded-lg border border-line bg-cream px-4 py-2 text-sm font-semibold text-ink motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => void clear()}
            disabled={clearing}
            className="inline-flex min-h-11 items-center rounded-lg bg-[#dc2626] px-4 py-2 text-sm font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-60"
          >
            {clearing ? "Menghapus..." : "Ya, Bersihkan"}
          </button>
        </div>
      </Modal>
    </div>
  );
}
