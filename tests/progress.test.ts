// @vitest-environment jsdom
// Progress overlay bus + state machine (v0.12.0): the old app's
// import card — title + step + maroon bar + percent — driven by
// store operations through window events.
import { describe, expect, it, vi } from "vitest";
import {
  PROGRESS_EVENT,
  clampPercent,
  failProgress,
  finishProgress,
  hideProgress,
  reduceProgress,
  showProgress,
  updateProgress,
  type ProgressState,
} from "@/lib/progress";

describe("clampPercent", () => {
  it("clamps to 0..100 and rounds", () => {
    expect(clampPercent(-5)).toBe(0);
    expect(clampPercent(0)).toBe(0);
    expect(clampPercent(52.4)).toBe(52);
    expect(clampPercent(100)).toBe(100);
    expect(clampPercent(140)).toBe(100);
    expect(clampPercent(NaN)).toBe(0);
  });
});

describe("reduceProgress", () => {
  const shown: ProgressState = {
    title: "Mengimpor Data...",
    step: "Membaca file backup...",
    percent: 5,
    phase: "running",
  };

  it("show starts a run, update moves it, finish/hide end it", () => {
    let state = reduceProgress(null, {
      kind: "show",
      title: "Mengimpor Data...",
      step: "Membaca file backup...",
      percent: 5,
    });
    expect(state).toEqual(shown);
    state = reduceProgress(state, {
      kind: "update",
      step: "Menggabungkan pesanan...",
      percent: 40,
      count: "3 dari 9 pesanan",
    });
    expect(state).toEqual({
      ...shown,
      step: "Menggabungkan pesanan...",
      percent: 40,
      count: "3 dari 9 pesanan",
    });
    state = reduceProgress(state, {
      kind: "finish",
      step: "Restore selesai.",
      count: "9 ditambahkan · 0 dilewati",
    });
    expect(state?.phase).toBe("done");
    expect(state?.percent).toBe(100);
    expect(state?.count).toBe("9 ditambahkan · 0 dilewati");
    expect(reduceProgress(state, { kind: "hide" })).toBeNull();
  });

  it("fail keeps the state but marks it an error", () => {
    const state = reduceProgress(shown, {
      kind: "fail",
      message: "File backup tidak ditemukan di dalam ZIP.",
    });
    expect(state?.phase).toBe("error");
    expect(state?.step).toBe("File backup tidak ditemukan di dalam ZIP.");
    expect(state?.percent).toBe(5);
  });

  it("update/finish/fail on no state stay null (no stray overlay)", () => {
    expect(reduceProgress(null, { kind: "update", percent: 50 })).toBeNull();
    expect(reduceProgress(null, { kind: "finish", step: "Selesai." })).toBeNull();
    expect(reduceProgress(null, { kind: "fail", message: "x" })).toBeNull();
  });

  it("update without a percent keeps the previous one", () => {
    const state = reduceProgress(shown, { kind: "update", step: "Lanjut..." });
    expect(state?.percent).toBe(5);
    expect(state?.step).toBe("Lanjut...");
  });

  it("stage checklist: show seeds it, update advances, finish checks all", () => {
    const stages = ["Menyiapkan data batch", "Merender halaman", "Selesai"];
    let state = reduceProgress(null, {
      kind: "show",
      title: "Membuat PDF…",
      step: "Menyiapkan data batch…",
      percent: 15,
      stages,
    });
    expect(state?.stages).toEqual(stages);
    expect(state?.stageIndex).toBe(0);
    state = reduceProgress(state, {
      kind: "update",
      step: "Merender halaman 2 / 4…",
      percent: 58,
      count: "2 / 4 halaman",
      stageIndex: 1,
    });
    expect(state?.stageIndex).toBe(1);
    expect(state?.count).toBe("2 / 4 halaman");
    state = reduceProgress(state, { kind: "finish", step: "Selesai!" });
    expect(state?.phase).toBe("done");
    expect(state?.stageIndex).toBe(stages.length);
  });

  it("fail keeps the running stage and carries the error detail", () => {
    let state = reduceProgress(null, {
      kind: "show",
      title: "Membuat PDF…",
      step: "Merender halaman 1 / 4…",
      percent: 44,
      stages: ["Menyiapkan data batch", "Merender halaman", "Selesai"],
      stageIndex: 1,
    });
    state = reduceProgress(state, {
      kind: "fail",
      message: "Gagal — lihat detail di bawah.",
      detail: "canvas kosong",
    });
    expect(state?.phase).toBe("error");
    expect(state?.stageIndex).toBe(1);
    expect(state?.errorDetail).toBe("canvas kosong");
    expect(state?.percent).toBe(44);
  });

  it("callers without stages get no checklist keys (backup/restore unchanged)", () => {
    const state = reduceProgress(null, {
      kind: "show",
      title: "Mengimpor Data...",
      step: "Membaca file backup...",
      percent: 5,
    });
    expect(state?.stages).toBeUndefined();
    expect(state?.stageIndex).toBeUndefined();
    const done = reduceProgress(state, { kind: "finish", step: "Restore selesai." });
    expect(done?.stageIndex).toBeUndefined();
  });
});

describe("progress bus", () => {
  it("dispatches show/update/finish/hide events on window", () => {
    const seen: string[] = [];
    const onEvent = (e: Event) => {
      seen.push((e as CustomEvent).detail.kind);
    };
    window.addEventListener(PROGRESS_EVENT, onEvent);
    showProgress({ title: "T", step: "S", percent: 5 });
    updateProgress({ percent: 50 });
    finishProgress({ step: "Selesai." });
    hideProgress();
    window.removeEventListener(PROGRESS_EVENT, onEvent);
    expect(seen).toEqual(["show", "update", "finish", "hide"]);
  });

  it("failProgress dispatches a fail event", () => {
    const onEvent = vi.fn();
    window.addEventListener(PROGRESS_EVENT, onEvent);
    failProgress("Gagal.");
    window.removeEventListener(PROGRESS_EVENT, onEvent);
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect((onEvent.mock.calls[0][0] as CustomEvent).detail).toEqual({
      kind: "fail",
      message: "Gagal.",
    });
  });
});
