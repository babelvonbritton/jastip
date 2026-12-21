"use client";

import { useEffect, useRef, useState } from "react";
import {
  PROGRESS_EVENT,
  reduceProgress,
  hideProgress,
  type ProgressEvent,
  type ProgressState,
} from "@/lib/progress";
import { AppIcon } from "@/components/icons";

export default function ProgressOverlay() {
  const [state, setState] = useState<ProgressState | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    const onProgress = (event: Event) => {
      const detail = (event as CustomEvent<ProgressEvent>).detail;
      if (!detail) return;
      setState((current) => reduceProgress(current, detail));
    };
    window.addEventListener(PROGRESS_EVENT, onProgress);
    return () => window.removeEventListener(PROGRESS_EVENT, onProgress);
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (state && !dialog.open) dialog.showModal();
    else if (!state && dialog.open) dialog.close();
  }, [state]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const onCancel = (e: Event) => e.preventDefault();
    dialog.addEventListener("cancel", onCancel);
    return () => dialog.removeEventListener("cancel", onCancel);
  }, []);

  const done = state?.phase === "done";
  const failed = state?.phase === "error";

  return (
    <dialog
      ref={dialogRef}
      aria-label={state?.title ?? "Proses berjalan"}
      aria-live="polite"
      data-testid="progress-overlay"
      onClick={(e) => e.stopPropagation()}
      className="progress-dialog fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-[rgba(0,0,0,0.62)] p-4 backdrop-blur-[4px]"
    >
      {state ? (
        <div className="flex h-full w-full items-center justify-center">
          <div
            role="status"
            className="w-[min(88vw,340px)] rounded-[18px] bg-cream px-6 pb-6 pt-7 shadow-[0_24px_60px_rgba(0,0,0,0.35)] dark:bg-[#292524]"
          >
            <div className="flex items-center gap-2.5">
              {done ? (
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#059669] text-white">
                  <AppIcon name="check" size={15} />
                </span>
              ) : failed ? (
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#dc2626] text-white">
                  <AppIcon name="warn" size={15} />
                </span>
              ) : (
                <span
                  aria-hidden
                  className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-line border-t-maroon"
                />
              )}
              <h2 className="text-[15px] font-extrabold leading-snug text-ink">
                {state.title}
              </h2>
            </div>
            <p className="mt-3 text-[13px] font-bold leading-snug text-maroon">
              {state.step}
            </p>
            <div
              className="mt-3 h-2 overflow-hidden rounded-full bg-line"
              role="progressbar"
              aria-valuenow={state.percent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={state.title}
            >
              <div
                className="h-full rounded-full bg-maroon motion-safe:transition-[width] motion-safe:duration-200"
                style={{ width: `${state.percent}%` }}
              />
            </div>
            <p className="mt-2 text-xs font-bold text-muted">
              {state.percent}%
              {state.count ? ` · ${state.count}` : ""}
            </p>
            {state.stages?.length ? (
              <ul className="mt-3 space-y-1" data-testid="progress-stages">
                {state.stages.map((label, i) => {
                  const idx = state.stageIndex ?? 0;
                  const rowDone = i < idx;
                  const rowFailed = failed && i === idx;
                  const rowActive = !done && !failed && i === idx;
                  return (
                    <li
                      key={label}
                      className={`flex items-center gap-2 text-[12.5px] ${
                        rowActive
                          ? "font-extrabold text-maroon-deep dark:text-[#fdba74]"
                          : rowDone
                            ? "font-semibold text-ink2"
                            : "text-muted"
                      }`}
                    >
                      {rowDone ? (
                        <span className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-[#059669] text-white">
                          <AppIcon name="check" size={11} />
                        </span>
                      ) : rowFailed ? (
                        <span className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-[#dc2626] text-white">
                          <AppIcon name="close" size={11} />
                        </span>
                      ) : rowActive ? (
                        <span
                          aria-hidden
                          className="h-[18px] w-[18px] shrink-0 animate-spin rounded-full border-2 border-line border-t-maroon"
                        />
                      ) : (
                        <span
                          aria-hidden
                          className="h-[18px] w-[18px] shrink-0 rounded-full border-2 border-line"
                        />
                      )}
                      {label}
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {failed && state.errorDetail ? (
              <p
                data-testid="progress-error-detail"
                className="mt-3 break-words rounded-lg bg-[#fee2e2] px-3 py-2 text-xs font-semibold leading-relaxed text-[#991b1b] dark:bg-[#450a0a] dark:text-[#fca5a5]"
              >
                {state.errorDetail}
              </p>
            ) : null}
            {done || failed ? (
              <button
                type="button"
                onClick={() => hideProgress()}
                autoFocus
                className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-maroon px-4 py-2 text-sm font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
              >
                Tutup
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
