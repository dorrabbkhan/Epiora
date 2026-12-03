// Column-width calculation for the virtualised data grid (v1.1 Task
// 23). Widths are generous character-count estimates in px: the grid
// cannot measure text before the first render, and every header/body
// cell must share one deterministic width before rows can window.

export interface GridColumnWidthInput {
  name: string;
  type: string;
  missing: number;
}

export const GRID_COLUMN_MIN = 128;
export const GRID_COLUMN_MAX = 240;

const CELL_HORIZONTAL_CHROME = 28;
const HEADER_CHAR_WIDTH = 10;
const META_CHAR_WIDTH = 8;

export function columnMissingText(
  column: GridColumnWidthInput,
  missingSuffix: string,
): string {
  return `${column.type} · ${column.missing} ${missingSuffix}`;
}

function widthFor(column: GridColumnWidthInput, missingSuffix: string): number {
  const header = column.name.length * HEADER_CHAR_WIDTH + CELL_HORIZONTAL_CHROME;
  const meta = columnMissingText(column, missingSuffix).length * META_CHAR_WIDTH +
    CELL_HORIZONTAL_CHROME;
  return Math.max(GRID_COLUMN_MIN, Math.min(GRID_COLUMN_MAX, Math.max(header, meta)));
}

export function gridColumnLayout(
  columns: GridColumnWidthInput[],
  missingSuffix: string,
): { widths: number[]; contentWidth: number } {
  const widths = columns.map((column) => widthFor(column, missingSuffix));
  return {
    widths,
    contentWidth: widths.reduce((total, width) => total + width, 0),
  };
}

/** Reveals a mounted cell horizontally without touching the grid's
 *  vertical scroll position (vertical positioning is owned by the
 *  row-windowing code in DataGrid). */
export function horizontallyReveal(scroller: HTMLElement, cell: HTMLElement): void {
  const left = cell.offsetLeft;
  const right = left + cell.offsetWidth;
  if (left < scroller.scrollLeft) {
    scroller.scrollLeft = left;
  } else if (right > scroller.scrollLeft + scroller.clientWidth) {
    scroller.scrollLeft = right - scroller.clientWidth;
  }
}
