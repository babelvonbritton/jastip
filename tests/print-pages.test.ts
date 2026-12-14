// Row-aware batch print pagination (v1.4.0): whole rows packed into
// A4 pages from measured heights — a row never splits, invoice and
// column heads repeat on continuation pages, the total footer rides
// the last page or gets its own.
import { describe, expect, it } from "vitest";
import {
  PAGE_HEIGHT_PX,
  PDF_CONTENT_HEIGHT_PT,
  PDF_CONTENT_WIDTH_PT,
  PRINT_PAD_BOTTOM,
  PRINT_PAD_TOP,
  ROW_BUDGET_PX,
  paginateBatchPrint,
  pdfImagePlacement,
  type PrintSectionHeights,
} from "@/lib/omzet/print-pages";

const section = (rows: number[], invHead = 20, thead = 24): PrintSectionHeights => ({
  invHead,
  thead,
  rows,
});

describe("print geometry", () => {
  it("derives the row budget from A4 + paper padding", () => {
    expect(PDF_CONTENT_WIDTH_PT).toBeCloseTo(531.28);
    expect(PDF_CONTENT_HEIGHT_PT).toBeCloseTo(777.89);
    expect(PAGE_HEIGHT_PX).toBeGreaterThan(1040);
    expect(PAGE_HEIGHT_PX).toBeLessThan(1045);
    expect(ROW_BUDGET_PX).toBeCloseTo(
      PAGE_HEIGHT_PX - PRINT_PAD_TOP - PRINT_PAD_BOTTOM - 4,
    );
  });

  it("places a normal page image at the margin, full content width", () => {
    // Canvas is the 712px paper at scale 2, ~900px tall of content.
    const p = pdfImagePlacement(1424, 1800);
    expect(p.x).toBeCloseTo(32);
    expect(p.y).toBe(32);
    expect(p.width).toBeCloseTo(PDF_CONTENT_WIDTH_PT);
    expect(p.height).toBeCloseTo((PDF_CONTENT_WIDTH_PT * 1800) / 1424);
    expect(p.height).toBeLessThan(PDF_CONTENT_HEIGHT_PT);
  });

  it("scales an over-tall page image down and centres it", () => {
    const p = pdfImagePlacement(1424, 4000);
    expect(p.height).toBeCloseTo(PDF_CONTENT_HEIGHT_PT);
    expect(p.width).toBeLessThan(PDF_CONTENT_WIDTH_PT);
    expect(p.x).toBeGreaterThan(32);
    // Aspect ratio preserved.
    expect(p.width / p.height).toBeCloseTo(1424 / 4000);
  });
});

describe("paginateBatchPrint", () => {
  it("keeps a small batch on one page with title, chips and total", () => {
    const pages = paginateBatchPrint({
      titleHeight: 50,
      chipsHeight: 120,
      sections: [section([30, 30]), section([30])],
      totalHeight: 40,
      sectionGap: 12,
      budget: 974,
    });
    expect(pages).toEqual([
      {
        includeTitle: true,
        includeChips: true,
        segments: [
          { sectionIndex: 0, rowStart: 0, rowEnd: 2 },
          { sectionIndex: 1, rowStart: 0, rowEnd: 1 },
        ],
        includeTotal: true,
      },
    ]);
  });

  it("breaks between rows and repeats the section on the next page", () => {
    // Budget fits title + head + 2 rows, then rows continue.
    const pages = paginateBatchPrint({
      titleHeight: 50,
      chipsHeight: 0,
      sections: [section([40, 40, 40, 40, 40])],
      totalHeight: 0,
      sectionGap: 12,
      budget: 50 + 44 + 80,
    });
    expect(pages.length).toBe(2);
    expect(pages[0].segments).toEqual([{ sectionIndex: 0, rowStart: 0, rowEnd: 2 }]);
    // Continuation pages carry no title/chips (so they hold more
    // rows); the segment repeats the section so its invoice +
    // column heads render again.
    expect(pages[1].includeTitle).toBe(false);
    expect(pages[1].includeChips).toBe(false);
    expect(pages[1].segments).toEqual([{ sectionIndex: 0, rowStart: 2, rowEnd: 5 }]);
  });

  it("charges the section gap only between sections sharing a page", () => {
    const base = {
      titleHeight: 0,
      chipsHeight: 0,
      totalHeight: 0,
      sectionGap: 12,
    };
    // Two sections: 44+30 then gap 12 + 44+30 = 160 exactly.
    const fits = paginateBatchPrint({
      ...base,
      sections: [section([30]), section([30])],
      budget: 160,
    });
    expect(fits.length).toBe(1);
    const breaks = paginateBatchPrint({
      ...base,
      sections: [section([30]), section([30])],
      budget: 159,
    });
    expect(breaks.length).toBe(2);
    expect(breaks[1].segments).toEqual([{ sectionIndex: 1, rowStart: 0, rowEnd: 1 }]);
  });

  it("moves the first section to page 2 when title + chips crowd it out", () => {
    const pages = paginateBatchPrint({
      titleHeight: 50,
      chipsHeight: 120,
      sections: [section([40])],
      totalHeight: 0,
      sectionGap: 12,
      budget: 200, // 170 title+chips, head+row needs 84
    });
    expect(pages.length).toBe(2);
    expect(pages[0].segments).toEqual([]);
    expect(pages[0].includeChips).toBe(true);
    expect(pages[1].segments).toEqual([{ sectionIndex: 0, rowStart: 0, rowEnd: 1 }]);
  });

  it("puts the total footer on its own page when it does not fit", () => {
    const pages = paginateBatchPrint({
      titleHeight: 50,
      chipsHeight: 0,
      sections: [section([40])],
      totalHeight: 40,
      sectionGap: 12,
      budget: 50 + 44 + 40, // rows fit exactly, total does not
    });
    expect(pages.length).toBe(2);
    expect(pages[0].includeTotal).toBe(false);
    expect(pages[1]).toEqual({
      includeTitle: false,
      includeChips: false,
      segments: [],
      includeTotal: true,
    });
  });

  it("places a row taller than a whole page instead of looping", () => {
    const pages = paginateBatchPrint({
      titleHeight: 50,
      chipsHeight: 0,
      sections: [section([2000, 30])],
      totalHeight: 0,
      sectionGap: 12,
      budget: 974,
    });
    expect(pages[0].segments).toEqual([{ sectionIndex: 0, rowStart: 0, rowEnd: 1 }]);
    expect(pages[1].segments).toEqual([{ sectionIndex: 0, rowStart: 1, rowEnd: 2 }]);
  });

  it("handles an empty batch as a single title page", () => {
    const pages = paginateBatchPrint({
      titleHeight: 50,
      chipsHeight: 120,
      sections: [],
      totalHeight: 40,
      sectionGap: 12,
      budget: 974,
    });
    expect(pages).toEqual([
      { includeTitle: true, includeChips: true, segments: [], includeTotal: true },
    ]);
  });

  it("packs a 45-row batch into multiple pages, every row exactly once", () => {
    const rows = Array.from({ length: 45 }, () => 70);
    const pages = paginateBatchPrint({
      titleHeight: 50,
      chipsHeight: 0,
      sections: [section(rows)],
      totalHeight: 40,
      sectionGap: 12,
      budget: ROW_BUDGET_PX,
    });
    expect(pages.length).toBeGreaterThan(1);
    const placed = pages.flatMap((p) => p.segments);
    const totalRows = placed.reduce((a, s) => a + (s.rowEnd - s.rowStart), 0);
    expect(totalRows).toBe(45);
    // Segments are contiguous and in order.
    let next = 0;
    for (const s of placed) {
      expect(s.rowStart).toBe(next);
      next = s.rowEnd;
    }
    expect(pages[pages.length - 1].includeTotal).toBe(true);
  });
});
