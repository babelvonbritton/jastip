// Blocking progress overlay bus (v0.12.0): long store operations —
// ZIP export/restore, CSV export, archive-old, photo cleanup, bulk
// archive — report their phases through this event bus, and the
// ProgressOverlay host (mounted once in page.tsx) renders them as
// the old app's import card: a centered white card over a dimmed,
// blurred backdrop that blocks all interaction, with title + step
// text + a maroon progress bar + percent (old ImportManager overlay,
// v18.16.9 #import-overlay / .imp-card; reference screenshot
// IMG-20261202-WA0038.jpg). The store drives the bus so every
// caller gets the overlay for free; a failure leaves the overlay on
// the error state (with Tutup) instead of stuck running.
//
// v1.4.0: a caller may also pass a stage checklist (batch print,
// from the old app's 18.21 overlay) — stages + stageIndex render as
// done/active/pending rows under the bar, and a failure may carry
// an errorDetail shown in the overlay. Callers that pass neither
// behave exactly as before.

export type ProgressPhase = "running" | "done" | "error";

export type ProgressState = {
  title: string;
  step: string;
  percent: number;
  count?: string;
  phase: ProgressPhase;
  stages?: string[];
  stageIndex?: number;
  errorDetail?: string;
};

export type ProgressEvent =
  | {
      kind: "show";
      title: string;
      step: string;
      percent: number;
      count?: string;
      stages?: string[];
      stageIndex?: number;
    }
  | { kind: "update"; step?: string; percent?: number; count?: string; stageIndex?: number }
  | { kind: "finish"; step: string; count?: string }
  | { kind: "fail"; message: string; detail?: string }
  | { kind: "hide" };

export const PROGRESS_EVENT = "jastip:progress";

// Percent is always clamped to 0..100 so a misbehaving phase can
// never draw the bar past its track.
export function clampPercent(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(100, Math.max(0, Math.round(n)));
}

// Pure state machine, unit-tested without a DOM.
export function reduceProgress(
  state: ProgressState | null,
  event: ProgressEvent,
): ProgressState | null {
  switch (event.kind) {
    case "show":
      return {
        title: event.title,
        step: event.step,
        percent: clampPercent(event.percent),
        count: event.count,
        phase: "running",
        ...(event.stages ? { stages: event.stages, stageIndex: event.stageIndex ?? 0 } : {}),
      };
    case "update":
      if (!state) return null;
      return {
        ...state,
        step: event.step ?? state.step,
        percent:
          event.percent === undefined
            ? state.percent
            : clampPercent(event.percent),
        count: event.count ?? state.count,
        ...(event.stageIndex === undefined ? {} : { stageIndex: event.stageIndex }),
      };
    case "finish":
      if (!state) return null;
      return {
        ...state,
        step: event.step,
        count: event.count,
        percent: 100,
        phase: "done",
        // Every checklist row checks off on success.
        ...(state.stages ? { stageIndex: state.stages.length } : {}),
      };
    case "fail":
      if (!state) return null;
      return {
        ...state,
        step: event.message,
        percent: state.percent,
        phase: "error",
        // stageIndex stays on the running stage so the checklist
        // marks exactly that row as failed.
        ...(event.detail ? { errorDetail: event.detail } : {}),
      };
    case "hide":
      return null;
  }
}

function dispatch(event: ProgressEvent): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<ProgressEvent>(PROGRESS_EVENT, { detail: event }));
}

export function showProgress(input: {
  title: string;
  step: string;
  percent: number;
  count?: string;
  stages?: string[];
  stageIndex?: number;
}): void {
  dispatch({ kind: "show", ...input });
}

export function updateProgress(input: {
  step?: string;
  percent?: number;
  count?: string;
  stageIndex?: number;
}): void {
  dispatch({ kind: "update", ...input });
}

export function finishProgress(input: { step: string; count?: string }): void {
  dispatch({ kind: "finish", ...input });
}

export function failProgress(message: string, detail?: string): void {
  dispatch({ kind: "fail", message, detail });
}

export function hideProgress(): void {
  dispatch({ kind: "hide" });
}
