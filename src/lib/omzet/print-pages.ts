// Batch print geometry + row-aware A4 pagination (v1.4.0, from the
// old app's 18.20 _buildBatchExportPages). The print paper is a
// fixed 712px wide; a PDF page places it inside 32pt margins, so
// one paper pixel is 531.28/712 pt and a page holds
// 777.89/ptPerPx paper pixels of content. Pagination packs WHOLE
// table rows into pages from measured block heights — a row is
// never split across pages (the 18.19 image-slicing cut rows in
// half). Pure math only: the caller measures the DOM, this module
// decides the page breaks, so every break is unit-testable.

export const PRINT_PAPER_WIDTH = 712;
export const PRINT_PAD_TOP = 30;
export const PRINT_PAD_SIDE = 32;
export const PRINT_PAD_BOTTOM = 34;
// Gap charged between two invoice sections sharing a page (the
// first section on a page needs none — the page padding is there).
export const PRINT_SECTION_GAP = 12;

export const A4_WIDTH_PT = 595.28;
export const A4_HEIGHT_PT = 841.89;
export const PDF_MARGIN_PT = 32;
export const PDF_CONTENT_WIDTH_PT = A4_WIDTH_PT - PDF_MARGIN_PT * 2;
export const PDF_CONTENT_HEIGHT_PT = A4_HEIGHT_PT - PDF_MARGIN_PT * 2;
export const PT_PER_PX = PDF_CONTENT_WIDTH_PT / PRINT_PAPER_WIDTH;
export const PAGE_HEIGHT_PX = PDF_CONTENT_HEIGHT_PT / PT_PER_PX;
// Content budget per page in paper pixels: the page height minus
// the paper's own top/bottom padding and a small slack so rounding
// in measured heights never pushes a page past the margin.
export const ROW_BUDGET_PX = PAGE_HEIGHT_PX - PRINT_PAD_TOP - PRINT_PAD_BOTTOM - 4;

export interface PrintSectionHeights {
  invHead: number;
  thead: number;
  rows: number[];
}

export interface PrintSegment {
  sectionIndex: number;
  rowStart: number;
  rowEnd: number; // exclusive
}

export interface PrintPagePlan {
  includeTitle: boolean;
  includeChips: boolean;
  segments: PrintSegment[];
  includeTotal: boolean;
}

export interface PaginateInput {
  titleHeight: number;
  chipsHeight: number; // 0 when the print mode has no chips block
  sections: PrintSectionHeights[];
  totalHeight: number; // 0 when the print mode has no total footer
  sectionGap: number;
  budget: number;
}

// Pack measured blocks into A4 pages. Page 1 starts with the title
// (and chips when present); every invoice section segment on a page
// — first appearance or continuation — is charged its invoice head
// + table head, which the page rendering repeats. The total footer
// rides the last page, or gets its own page when it does not fit.
// A single row taller than a whole page is placed anyway (the PDF
// renderer's scale-down guard shrinks that page) so packing always
// terminates.
export function paginateBatchPrint(input: PaginateInput): PrintPagePlan[] {
  const { titleHeight, chipsHeight, sections, totalHeight, sectionGap, budget } =
    input;
  const pages: PrintPagePlan[] = [];
  let page: PrintPagePlan = {
    includeTitle: true,
    includeChips: chipsHeight > 0,
    segments: [],
    includeTotal: false,
  };
  let used = titleHeight + chipsHeight;

  const newPage = () => {
    pages.push(page);
    page = {
      includeTitle: false,
      includeChips: false,
      segments: [],
      includeTotal: false,
    };
    used = 0;
  };

  sections.forEach((section, sectionIndex) => {
    let rowStart = 0;
    while (rowStart < section.rows.length) {
      const fixed =
        (page.segments.length > 0 ? sectionGap : 0) +
        section.invHead +
        section.thead;
      let rowEnd = rowStart;
      let rowsHeight = 0;
      while (
        rowEnd < section.rows.length &&
        used + fixed + rowsHeight + section.rows[rowEnd] <= budget
      ) {
        rowsHeight += section.rows[rowEnd];
        rowEnd++;
      }
      if (rowEnd === rowStart) {
        // Not even one row fits here. Break to a fresh page when
        // this page already carries sections, or when page 1's
        // title/chips are what crowds the row out; otherwise the
        // row is taller than a page and is placed regardless.
        const crowdedByTitle =
          page.segments.length === 0 &&
          page.includeTitle &&
          section.invHead + section.thead + section.rows[rowStart] <= budget;
        if (page.segments.length > 0 || crowdedByTitle) {
          newPage();
          continue;
        }
        rowEnd = rowStart + 1;
        rowsHeight = section.rows[rowStart];
      }
      page.segments.push({ sectionIndex, rowStart, rowEnd });
      used += fixed + rowsHeight;
      rowStart = rowEnd;
    }
  });

  if (totalHeight > 0) {
    if (used + totalHeight <= budget) {
      page.includeTotal = true;
    } else {
      newPage();
      page.includeTotal = true;
    }
  }
  pages.push(page);
  return pages;
}

// Where a captured page image lands on the A4 page: full content
// width at the left margin, unless the image is taller than the
// content height (a forced oversize row), in which case it scales
// down proportionally and centres horizontally instead of
// overflowing the bottom margin.
export function pdfImagePlacement(
  canvasWidth: number,
  canvasHeight: number,
): { x: number; y: number; width: number; height: number } {
  let width = PDF_CONTENT_WIDTH_PT;
  let height = (width * canvasHeight) / canvasWidth;
  if (height > PDF_CONTENT_HEIGHT_PT) {
    const scale = PDF_CONTENT_HEIGHT_PT / height;
    width *= scale;
    height = PDF_CONTENT_HEIGHT_PT;
  }
  return {
    x: (A4_WIDTH_PT - width) / 2,
    y: PDF_MARGIN_PT,
    width,
    height,
  };
}
