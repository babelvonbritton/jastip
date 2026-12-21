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
        ...(state.stages ? { stageIndex: state.stages.length } : {}),
      };
    case "fail":
      if (!state) return null;
      return {
        ...state,
        step: event.message,
        percent: state.percent,
        phase: "error",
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
