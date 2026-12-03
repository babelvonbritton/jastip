// @vitest-environment jsdom
// Update helpers (v1.0.4): version compare, manifest parse, the
// open-modal guard. Pure — no React, no network.
import { describe, expect, it } from "vitest";
import {
  compareVersions,
  hasOpenModal,
  parseVersionManifest,
} from "@/lib/updates";

describe("compareVersions", () => {
  it("orders dotted versions numerically, not lexicographically", () => {
    expect(compareVersions("1.0.10", "1.0.9")).toBeGreaterThan(0);
    expect(compareVersions("1.0.9", "1.0.10")).toBeLessThan(0);
    expect(compareVersions("1.0.4", "1.0.4")).toBe(0);
    expect(compareVersions("1.1.0", "1.0.9")).toBeGreaterThan(0);
    expect(compareVersions("2.0.0", "1.9.9")).toBeGreaterThan(0);
  });

  it("treats a shorter version as equal when the tail is zero", () => {
    expect(compareVersions("1.0", "1.0.0")).toBe(0);
    expect(compareVersions("1.0.1", "1.0")).toBeGreaterThan(0);
  });

  it("tolerates a leading v and non-numeric segments", () => {
    expect(compareVersions("v1.0.4", "1.0.4")).toBe(0);
    expect(compareVersions("1.0.x", "1.0.0")).toBe(0);
  });
});

describe("parseVersionManifest", () => {
  it("accepts a full manifest", () => {
    expect(parseVersionManifest({ version: "1.0.5", notes: "Catatan." })).toEqual({
      version: "1.0.5",
      notes: "Catatan.",
    });
  });

  it("defaults a missing note to an empty string", () => {
    expect(parseVersionManifest({ version: "1.0.5" })).toEqual({
      version: "1.0.5",
      notes: "",
    });
  });

  it("rejects anything that is not a well-formed manifest", () => {
    expect(parseVersionManifest(null)).toBeNull();
    expect(parseVersionManifest("1.0.5")).toBeNull();
    expect(parseVersionManifest({})).toBeNull();
    expect(parseVersionManifest({ version: "latest" })).toBeNull();
    expect(parseVersionManifest({ version: 105 })).toBeNull();
    expect(parseVersionManifest({ version: "1.0.5", notes: 42 })).toEqual({
      version: "1.0.5",
      notes: "",
    });
  });
});

describe("hasOpenModal", () => {
  it("is true only while a <dialog open> exists in the document", () => {
    expect(hasOpenModal()).toBe(false);
    const dlg = document.createElement("dialog");
    document.body.appendChild(dlg);
    expect(hasOpenModal()).toBe(false);
    dlg.setAttribute("open", "");
    expect(hasOpenModal()).toBe(true);
    dlg.remove();
    expect(hasOpenModal()).toBe(false);
  });
});
