/**
 * D.Mike — Flowchart scene: grid (scene-grid.js)
 *
 * Places blocks in rows and columns for the image export. All columns are
 * equally wide, a row is as tall as its tallest block. The grid does not know
 * what a block shows; what crosses cells (loop bands, re-entry marks) the
 * module draws itself from `cellBox`. Pure.
 */
import { wrapText } from './scene-text.js';

/** Width of a column. */
export const COL_W = 224;
/** Distance of two columns; the connector stands in it (`--fc-chain-gap`). */
export const GAP = 32;
/** Margin around the picture. */
export const PAD = 20;
/** Width of the label column including its distance to the first card. */
export const LABEL_W = 166;

const LABEL_TEXT_W = 150;
const LABEL_SIZE = 12;
const LABEL_LINE = 17;
const LABEL_INDENT = 8;

/**
 * @typedef {import('./scene.js').SceneItem} SceneItem
 * @typedef {import('./scene.js').Scene} Scene
 * @typedef {{ w: number, h: number, draw: (x: number, y: number, h: number) => SceneItem[] }} Block
 *   `h` is the natural height; `draw` gets the height to fill
 * @typedef {{ row: number, col: number, block: Block, align?: 'top'|'bottom'|'stretch' }} Cell
 * @typedef {{ text: string, color: string, indent?: number }} RowLabel
 * @typedef {{ x: number, y: number, w: number, h: number }} Box
 */

/**
 * A row label as wrapped lines with its indent.
 * @param {RowLabel} label @param {import('./scene-text.js').Measure} measure
 * @returns {{ lines: string[], indent: number, color: string, h: number }}
 */
function layoutLabel({ text, color, indent = 0 }, measure) {
  // Deep nesting must not eat the whole width.
  const left = Math.min(indent * LABEL_INDENT, LABEL_TEXT_W / 2);
  const lines = wrapText(text, LABEL_TEXT_W - left, LABEL_SIZE, measure, 600);
  return { lines, indent: left, color, h: lines.length * LABEL_LINE };
}

/** @param {Cell} cell @param {Box} box @returns {SceneItem[]} */
function drawCell({ block, align = 'top' }, box) {
  const h = align === 'stretch' ? box.h : block.h;
  return block.draw(box.x, align === 'bottom' ? box.y + box.h - h : box.y, h);
}

/**
 * Lays out blocks in rows and columns (both counted from 0).
 * @param {object} opts
 * @param {number} opts.columns @param {number} opts.rows
 * @param {ReadonlyArray<Cell>} opts.cells
 * @param {number} opts.rowGap distance of two rows
 * @param {number} [opts.minRowH] height of an empty row
 * @param {ReadonlyArray<RowLabel>} [opts.labels] one per row; adds the label column and row separators
 * @param {string} opts.separator colour of the row separators
 * @param {import('./scene-text.js').Measure} opts.measure
 * @returns {Scene & { cellBox: (row: number, col: number) => Box }}
 */
export function gridScene({ columns, rows, cells, rowGap, minRowH = 0, labels = [], separator, measure }) {
  const laid = labels.map((label) => layoutLabel(label, measure));
  const heights = Array.from({ length: rows }, (_, row) => Math.max(minRowH, laid[row]?.h ?? 0));
  for (const { row, block } of cells) heights[row] = Math.max(heights[row], block.h);

  let y = PAD;
  const tops = heights.map((h) => {
    const top = y;
    y += h + rowGap;
    return top;
  });
  const left = PAD + (laid.length ? LABEL_W : 0);
  const width = left + columns * COL_W + (columns - 1) * GAP + PAD;
  const height = y - rowGap + PAD;
  const cellBox = (/** @type {number} */ row, /** @type {number} */ col) => ({
    x: left + col * (COL_W + GAP), y: tops[row], w: COL_W, h: heights[row],
  });

  /** @type {SceneItem[]} */
  const items = laid.flatMap(({ lines, indent, color, h }, row) => {
    const top = tops[row] + (heights[row] - h) / 2;
    const texts = lines.map((text, i) => ({
      kind: 'text', role: 'label', x: PAD + indent, y: top + (i + 0.5) * LABEL_LINE, text, size: LABEL_SIZE, weight: 600, fill: color,
    }));
    const lineY = tops[row] - rowGap / 2;
    return row === 0 ? texts : [{ kind: 'line', x1: PAD, y1: lineY, x2: width - PAD, y2: lineY, stroke: separator, dash: true }, ...texts];
  });
  cells.forEach((cell) => items.push(...drawCell(cell, cellBox(cell.row, cell.col))));
  return { width, height, items, cellBox };
}

/**
 * A finished scene in front of its background.
 * @param {Scene} scene @param {string} fill @returns {Scene}
 */
export function onBackground({ width, height, items }, fill) {
  return { width, height, items: [{ kind: 'rect', x: 0, y: 0, w: width, h: height, fill }, ...items] };
}
