"use client";

import { useState } from "react";
import { syncEngine } from "@/lib/sync/engine";
import type { SyncState } from "@/lib/sync/types";
import { useSyncState } from "@/lib/sync/useSyncState";
import { AppIcon } from "./icons";

const WARN_WITHIN_MS = 7 * 24 * 3600_000;
const DISMISS_KEY = "session-banner-dismissed";

// Which re-login banner applies, if any.
export function sessionBannerKind(
  state: SyncState,
  now: number = Date.now(),
): "expired" | "warning" | null {
  if (!state.everSynced) return null;
  if (state.phase === "needs-login") return "expired";
  if (!state.account || !state.sessionAbsoluteExpiresAt) return null;
  const expiry = Date.parse(state.sessionAbsoluteExpiresAt);
  if (Number.isNaN(expiry)) return null;
  return expiry > now && expiry - now <= WARN_WITHIN_MS ? "warning" : null;
}

export default function SessionBanner() {
  const state = useSyncState();
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const kind = sessionBannerKind(state);
  if (!kind) return null;
  const today = new Date().toISOString().slice(0, 10);
  const dismissStamp = `${today}:${state.sessionAbsoluteExpiresAt ?? ""}`;
  if (kind === "warning" && dismissed === dismissStamp) return null;

  const daysLeft = state.sessionAbsoluteExpiresAt
    ? Math.max(
        1,
        Math.ceil(
          (Date.parse(state.sessionAbsoluteExpiresAt) - Date.now()) /
            (24 * 3600_000),
        ),
      )
    : 0;

  return (
    <div
      role="status"
      data-testid="session-banner"
      className="mx-4 mt-2 rounded-xl border border-amber-brand bg-amber-pale p-3"
    >
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-maroon text-white">
          <AppIcon name="cloud" size={15} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold leading-5 text-maroon-deep">
            {kind === "expired"
              ? "Sesi berakhir, perlu login ulang"
              : "Sesi segera berakhir"}
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-ink2">
            {kind === "expired"
              ? `Login berakhir otomatis setelah 90 hari. Data tetap aman di perangkat ini${state.queueCount > 0 ? `, ${state.queueCount} perubahan tertahan akan terkirim setelah login` : ""}.`
              : `Login berakhir otomatis dalam ${daysLeft} hari (batas 90 hari). Login ulang untuk memperpanjang.`}
          </p>
        </div>
      </div>
      <div className="mt-2.5 flex gap-2">
        <button
          type="button"
          onClick={() => syncEngine.login()}
          className="inline-flex min-h-10 flex-1 items-center justify-center rounded-lg bg-maroon px-4 py-2 text-sm font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
        >
          Login ulang
        </button>
        {kind === "warning" ? (
          <button
            type="button"
            onClick={() => {
              setDismissed(dismissStamp);
              try {
                localStorage.setItem(DISMISS_KEY, dismissStamp);
              } catch {
                // Dismissal simply will not persist.
              }
            }}
            className="inline-flex min-h-10 flex-1 items-center justify-center rounded-lg bg-cream px-4 py-2 text-sm font-bold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Nanti
          </button>
        ) : null}
      </div>
    </div>
  );
}
