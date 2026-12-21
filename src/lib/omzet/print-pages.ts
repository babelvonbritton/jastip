export const PRINT_PAPER_WIDTH = 712;
export const PRINT_PAD_TOP = 30;
export const PRINT_PAD_SIDE = 32;
export const PRINT_PAD_BOTTOM = 34;
export const PRINT_SECTION_GAP = 12;

export const A4_WIDTH_PT = 595.28;
export const A4_HEIGHT_PT = 841.89;
export const PDF_MARGIN_PT = 32;
export const PDF_CONTENT_WIDTH_PT = A4_WIDTH_PT - PDF_MARGIN_PT * 2;
export const PDF_CONTENT_HEIGHT_PT = A4_HEIGHT_PT - PDF_MARGIN_PT * 2;
export const PT_PER_PX = PDF_CONTENT_WIDTH_PT / PRINT_PAPER_WIDTH;
export const PAGE_HEIGHT_PX = PDF_CONTENT_HEIGHT_PT / PT_PER_PX;
export const ROW_BUDGET_PX = PAGE_HEIGHT_PX - PRINT_PAD_TOP - PRINT_PAD_BOTTOM - 4;

export interface PrintSectionHeights {
  invHead: number;
  thead: number;
  rows: number[];
}

export interface PrintSegment {
  sectionIndex: number;
  rowStart: number;
  rowEnd: number;
}

export interface PrintPagePlan {
  includeTitle: boolean;
  includeChips: boolean;
  segments: PrintSegment[];
  includeTotal: boolean;
}

export interface PaginateInput {
  titleHeight: number;
  chipsHeight: number;
  sections: PrintSectionHeights[];
  totalHeight: number;
  sectionGap: number;
  budget: number;
}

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
