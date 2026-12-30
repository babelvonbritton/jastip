"use client";

import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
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

// One running-text line; static unless it overflows or alwaysRun is set.
function MarqueeLine({
  text,
  className,
  alwaysRun = false,
}: {
  text: string;
  className: string;
  alwaysRun?: boolean;
}) {
  const outerRef = useRef<HTMLDivElement | null>(null);
  const [overflow, setOverflow] = useState(false);
  const [paused, setPaused] = useState(false);

  const measure = useCallback(() => {
    const outer = outerRef.current;
    if (!outer) return;
    const probe = outer.querySelector<HTMLElement>("[data-sb-probe]");
    if (!probe) return;
    const range = document.createRange();
    range.selectNodeContents(probe);
    const width =
      typeof range.getBoundingClientRect === "function"
        ? range.getBoundingClientRect().width
        : probe.scrollWidth;
    setOverflow(width > outer.clientWidth + 1);
  }, []);

  useLayoutEffect(() => {
    measure();
    const outer = outerRef.current;
    if (!outer || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(outer);
    return () => ro.disconnect();
  }, [measure, text]);

  const running = alwaysRun || overflow;
  return (
    <div
      ref={outerRef}
      title={running ? "Ketuk untuk jeda" : undefined}
      onClick={running ? () => setPaused((p) => !p) : undefined}
      className={`sb-marquee ${className}${running ? " sb-running" : ""}${
        paused ? " sb-paused" : ""
      }`}
    >
      {running ? (
        <span
          className="sb-track"
          style={{
            animationDuration: `${Math.max(9, text.length * 0.3).toFixed(1)}s`,
          }}
        >
          <span data-sb-probe>{text}</span>
          <span aria-hidden="true">{text}</span>
        </span>
      ) : (
        <span data-sb-probe className="sb-static">
          {text}
        </span>
      )}
    </div>
  );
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

  const title =
    kind === "expired"
      ? "Sesi berakhir, perlu login ulang"
      : "Sesi segera berakhir";
  const caption =
    kind === "expired"
      ? `Login berakhir otomatis setelah 90 hari. Data tetap aman di perangkat ini${state.queueCount > 0 ? `, ${state.queueCount} perubahan tertahan akan terkirim setelah login` : ""}.`
      : `Login berakhir otomatis dalam ${daysLeft} hari (batas 90 hari). Login ulang untuk memperpanjang.`;

  return (
    <div
      role="status"
      data-testid="session-banner"
      className="mx-4 mt-2 flex min-h-[54px] items-center gap-[9px] rounded-xl border border-amber-brand bg-amber-pale px-2.5 py-2"
    >
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-maroon text-white">
        <AppIcon name="cloud" size={15} />
      </span>
      <div className="min-w-0 flex-1">
        <MarqueeLine
          text={title}
          className="text-[13px] font-extrabold leading-[1.25] text-maroon-deep"
        />
        <MarqueeLine
          text={caption}
          alwaysRun
          className="text-[11.5px] leading-[1.35] text-ink2"
        />
      </div>
      <button
        type="button"
        onClick={() => syncEngine.login()}
        className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-[10px] bg-maroon px-3 py-1.5 text-xs font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
      >
        Login ulang
      </button>
      {kind === "warning" ? (
        <button
          type="button"
          aria-label="Nanti"
          onClick={() => {
            setDismissed(dismissStamp);
            try {
              localStorage.setItem(DISMISS_KEY, dismissStamp);
            } catch {
              // Dismissal simply will not persist.
            }
          }}
          className="shrink-0 p-1 leading-none text-amber-brand"
        >
          <AppIcon name="close" size={15} />
        </button>
      ) : null}
    </div>
  );
}
