// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx)$/.test(entry)) out.push(path);
  }
  return out;
}

const SRC = join(process.cwd(), "src");

describe("no native select", () => {
  it("no file imports @/components/Select", () => {
    const offenders = walk(SRC).filter((f) =>
      readFileSync(f, "utf8").includes("@/components/Select"),
    );
    expect(offenders).toEqual([]);
  });

  it("no native <select> element in src", () => {
    const offenders = walk(SRC).filter((f) =>
      /<select[\s>]/.test(readFileSync(f, "utf8")),
    );
    expect(offenders).toEqual([]);
  });

  it("no native date/time inputs in src", () => {
    const offenders = walk(SRC).filter((f) =>
      /type="(date|time)"/.test(readFileSync(f, "utf8")),
    );
    expect(offenders).toEqual([]);
  });
});
