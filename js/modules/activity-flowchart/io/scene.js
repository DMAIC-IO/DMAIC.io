/**
 * D.Mike — Activity-Flowchart image export: bands as rows, columns from the
 * packed layout of the view. Grid, card and SVG come from `core/flowchart/`;
 * decisions, flow arrows and re-entries are drawn here. Pure.
 *
 * The arrows follow the flow: from each step to the next one of its band,
 * turned around in a detour that runs back. A detour starts at the "no" of the
 * diamond above it and ends in an arrow up to its re-entry or in a dot. Where
 * the card of another detour stands in between, the "no" is led past it.
 */
import { MAIN_BRANCH } from '../domain/branches.js';
import { bandFlow, layoutOf } from '../domain/layout.js';
import { gridScene, onBackground, COL_W, GAP } from '../../../core/flowchart/scene-grid.js';
import {
  CARD_VARS, HEADER_MID, badgeItems, cardBlock, cardColors, connector, stepNumber, textLines, withFallback,
} from '../../../core/flowchart/scene-card.js';
import { LANE_GAP, LANE_MIN_H } from '../../../core/flowchart/scene-lanes.js';
import { wrapText } from '../../../core/flowchart/scene-text.js';

/** CSS variables of the picture (key → variable). */
export const SCENE_VARS = Object.freeze({ ...CARD_VARS, ring: '--color-accent', diamond: '--color-bg-elevated' });

/** Light theme for the colours of the diamond. */
const FALLBACK = Object.freeze({ ring: '#0066cc', diamond: '#ffffff' });

/** Size of the diamond and width of its question, as in style.css. */
const DIAMOND_W = 200;
const DIAMOND_MIN_H = 120;
const QUESTION_W = 116;
const QUESTION = { size: 12, line: 17, weight: 400 };
const WORD = { size: 11, line: 14, weight: 600 };
/** Distance of a "no" line from the card that it passes, and of two such lines. */
const PASS = 5;
const PASS_STEP = 4;
/** Length of the "no" arrow below the diamond. */
const NO_H = 24;
/** Space of the arrow beside the name of an unreachable target. */
const NAME_ARROW = 18;
/** Where a re-entry's name starts below the top of its row. */
const TARGET_TOP = HEADER_MID + 8;
const MID = COL_W / 2;

/**
 * @typedef {import('../domain/model.types.js').StateFields['steps']} Steps
 * @typedef {Steps[number]} Step
 * @typedef {import('../domain/layout.js').BandRow} BandRow
 * @typedef {import('../../../core/flowchart/scene.js').SceneItem} SceneItem
 * @typedef {import('../../../core/flowchart/scene-grid.js').Block} Block
 * @typedef {import('../../../core/flowchart/scene-grid.js').Cell} Cell
 * @typedef {import('../../../core/flowchart/scene-text.js').Measure} Measure
 * @typedef {ReturnType<typeof sceneColors>} Colors
 * @typedef {{ t: (key: string) => string, colors: Colors, measure: Measure }} Tools
 * @typedef {ReturnType<typeof gridScene>['cellBox']} CellBox
 * @typedef {{ row: number, members: number[], owner: number, target: number, back: boolean, named: boolean }} Band
 *   indexes into the steps; `owner` and `target` are -1 where there is none;
 *   `named`: no line can lead to the target, only its name is shown
 */

/** @param {Partial<Record<string, string>>} colors */
const sceneColors = (colors) => ({ ...cardColors(colors), ...withFallback(colors, FALLBACK) });

/** @param {number} x @param {number} y tip @param {1|-1} dir 1 = down @param {string} fill @param {string} [role] @returns {SceneItem} */
const arrowHead = (x, y, dir, fill, role) => (
  { kind: 'polygon', points: [[x - 5, y - 8 * dir], [x + 5, y - 8 * dir], [x, y]], fill, role });

/**
 * A decision: diamond with its question, number at the top left, "yes" at the
 * corner the flow leaves by and "no" below; `noItems` draws the arrow. The diamond grows with the question
 * so that the corners of the text block stay inside.
 * @param {Step} step
 * @param {Tools & { number: string, back?: boolean }} opts `back`: the band runs to the left
 * @returns {Block}
 */
export function diamondBlock(step, { number, back = false, t, colors: c, measure }) {
  const lines = wrapText(step.decision?.label, QUESTION_W, QUESTION.size, measure);
  const textH = lines.length * QUESTION.line;
  const height = Math.max(DIAMOND_MIN_H, Math.ceil(textH / (1 - QUESTION_W / DIAMOND_W)));
  return {
    w: COL_W,
    h: height + NO_H,
    draw: (x, y) => {
      const cx = x + MID;
      const cy = y + height / 2;
      const bottom = y + height;
      const half = DIAMOND_W / 2;
      return [
        { kind: 'polygon', role: 'diamond', points: [[cx, y], [cx + half, cy], [cx, bottom], [cx - half, cy]], fill: c.diamond, stroke: c.ring, width: 2 },
        ...textLines(lines, cx, cy - textH / 2, QUESTION, c.textPrimary, 'center').map((it) => ({ ...it, role: 'question' })),
        ...badgeItems({ x: cx - half, y, h: 20, text: number, size: 11, color: c.accent, bg: c.accentBg }, measure),
        ...textLines([t('yes')], back ? cx - half - 4 : cx + half + 4, cy - WORD.line / 2, WORD, c.textSecondary, back ? 'right' : 'left'),
        ...textLines([t('no')], cx + 8, bottom + 4, WORD, c.textSecondary),
      ];
    },
  };
}

/**
 * Number and name of a re-entry's target, below the arrow of `rejoinItems`.
 * @param {string} name @param {Tools} tools @returns {Block}
 */
function targetBlock(name, { colors: c, measure }) {
  const lines = wrapText(name, COL_W, WORD.size, measure, WORD.weight);
  return {
    w: COL_W,
    h: TARGET_TOP + lines.length * WORD.line,
    draw: (x, y) => textLines(lines, x + MID, y + TARGET_TOP, WORD, c.accent, 'center').map((it) => ({ ...it, role: 'target' })),
  };
}

/**
 * A target that no line can reach, named beside the last card of the detour or,
 * in an empty one, under its diamond.
 * @param {string} name @param {'left'|'right'|'center'} align @param {Tools} tools @returns {Block}
 */
function nameBlock(name, align, { colors: c, measure }) {
  const lines = wrapText(name, COL_W - 2 * NAME_ARROW, WORD.size, measure, WORD.weight);
  const top = HEADER_MID - WORD.line / 2;
  const back = align === 'right';
  const dx = { left: NAME_ARROW, center: MID, right: COL_W - NAME_ARROW }[align];
  const textW = Math.max(0, ...lines.map((line) => measure(line, WORD.size, WORD.weight)));
  // Tail of the arrow, relative to the block: before the name, behind it when the band runs back.
  const tail = { left: 0, center: MID - textW / 2 - NAME_ARROW, right: COL_W }[align];
  const dir = back ? -1 : 1;
  return {
    w: COL_W,
    h: top + lines.length * WORD.line,
    draw: (x, y) => {
      const tip = x + tail + dir * (NAME_ARROW - 4);
      const cy = y + HEADER_MID;
      return [
        { kind: 'line', x1: x + tail, y1: cy, x2: tip - dir * 6, y2: cy, stroke: c.accent, width: 1.5 },
        { kind: 'polygon', role: 'name-arrow', points: [[tip - dir * 6, cy - 4], [tip - dir * 6, cy + 4], [tip, cy]], fill: c.accent },
        ...textLines(lines, x + dx, y + top, WORD, c.accent, align).map((it) => ({ ...it, role: 'target' })),
      ];
    },
  };
}

/** Name of a step as on screen. @param {Step} step @param {Tools['t']} t @returns {string} */
function stepName(step, t) {
  if (step.kind === 'decision') return step.decision?.label || t('unnamedDecision');
  return step.title || t('unnamedStep');
}

/**
 * The bands with their steps, owner and re-entry.
 * @param {Steps} steps @param {ReadonlyArray<BandRow>} rows @param {Set<string>} unreachable @returns {Band[]}
 */
function bandsOf(steps, rows, unreachable) {
  return rows.map(({ id, ownerId }, row) => {
    const owner = steps.findIndex((s) => s.id === ownerId);
    const flow = owner < 0 ? null : bandFlow(steps, steps[owner]);
    return {
      row, owner,
      members: steps.flatMap((s, i) => (s.branchId === id ? [i] : [])),
      target: flow ? steps.indexOf(/** @type {Step} */ (flow.target)) : -1,
      back: flow?.backward ?? false,
      named: owner >= 0 && unreachable.has(steps[owner].id),
    };
  });
}

/**
 * Arrows between the steps of a band; across free columns a line leads up to them.
 * @param {Band} band @param {number[]} cols column per step @param {CellBox} cellBox @param {Colors} c
 * @returns {SceneItem[]}
 */
function flowItems({ row, members, back }, cols, cellBox, c) {
  return members.slice(1).flatMap((step, k) => {
    const from = cellBox(row, cols[members[k]]);
    const to = cellBox(row, cols[step]);
    const y = to.y + HEADER_MID;
    const x = back ? to.x + COL_W + GAP / 2 : to.x - GAP / 2;
    const items = connector(x, y, c, back);
    if (Math.abs(cols[step] - cols[members[k]]) > 1) {
      const [x1, x2] = back ? [x + 10, from.x - 6] : [from.x + COL_W + 6, x - 10];
      items.push({ kind: 'line', role: 'span', x1, y1: y, x2, y2: y, stroke: c.connector });
    }
    return items;
  });
}

/**
 * The "no" arrow from a diamond to its detour: straight down when nothing
 * stands in between, else through the gap on the left past the other cards.
 * @param {number} row row of the detour @param {Cell} at the diamond
 * @param {number} pass which line past this column it is, from 0; -1 for straight down
 * @param {CellBox} cellBox @param {Colors} c
 * @returns {SceneItem[]}
 */
function noItems(row, at, pass, cellBox, c) {
  const from = cellBox(at.row, at.col);
  const cx = from.x + MID;
  const end = from.y + at.block.h;
  const line = (/** @type {number} */ x1, /** @type {number} */ y1, /** @type {number} */ x2, /** @type {number} */ y2) => (
    { kind: 'line', role: 'no', x1, y1, x2, y2, stroke: c.connector });
  if (pass < 0) return [line(cx, end - NO_H, cx, end - 8), arrowHead(cx, end, 1, c.connector, 'no-head')];
  const side = from.x - PASS - pass * PASS_STEP;
  const tip = cellBox(row, at.col).y;
  return [
    line(cx, end - NO_H, cx, end - 4), line(cx, end - 4, side, end - 4), line(side, end - 4, side, tip - 12),
    line(side, tip - 12, cx, tip - 12), line(cx, tip - 12, cx, tip - 8), arrowHead(cx, tip, 1, c.connector, 'no-head'),
  ];
}

/**
 * For each band the place of its "no" line in the gap beside the diamond's
 * column, -1 when nothing stands between diamond and detour.
 * @param {Band[]} bands @param {Cell[]} cells the steps first, in their order
 * @returns {number[]}
 */
function passesOf(bands, cells) {
  /** @type {Array<{ col: number, from: number, to: number, pass: number }>} */
  const taken = [];
  return bands.map(({ row, owner }) => {
    if (owner < 0) return -1;
    const { col, row: from } = cells[owner];
    if (!cells.some((cell) => cell.col === col && cell.row > from && cell.row < row)) return -1;
    const beside = taken.filter((p) => p.col === col && p.from < row && p.to > from).map((p) => p.pass);
    let pass = 0;
    while (beside.includes(pass)) pass++;
    taken.push({ col, from, to: row, pass });
    return pass;
  });
}

/**
 * The end of a detour: an arrow up to its re-entry or a dot.
 * @param {Band} band @param {number[]} cols @param {CellBox} cellBox @param {Colors} c
 * @returns {SceneItem[]}
 */
function exitItems({ row, members, owner, target, back, named }, cols, cellBox, c) {
  if (named) return [];
  const last = members.at(-1);
  const box = cellBox(row, cols[last ?? owner]);
  const y = box.y + HEADER_MID;
  const line = (/** @type {number} */ x1, /** @type {number} */ y1, /** @type {number} */ x2, /** @type {number} */ y2, color = c.accent) => (
    { kind: 'line', role: 'exit', x1, y1, x2, y2, stroke: color, width: 1.5 });
  if (target < 0) {
    if (last === undefined) return [{ kind: 'circle', role: 'end', cx: box.x + MID, cy: box.y + 6, r: 4, fill: c.connector }];
    const edge = box.x + COL_W;
    return [line(edge, y, edge + 10, y, c.connector), { kind: 'circle', role: 'end', cx: edge + 12, cy: y, r: 4, fill: c.connector }];
  }
  const tipX = cellBox(row, cols[target]).x + MID;
  const startX = last === undefined ? box.x + MID : box.x + (back ? 0 : COL_W);
  return [
    ...(last === undefined ? [line(startX, box.y, startX, y)] : []),
    line(startX, y, tipX, y),
    line(tipX, y, tipX, box.y + 8),
    arrowHead(tipX, box.y, -1, c.accent, 'rejoin'),
  ];
}

/**
 * The chart as a scene.
 * @param {{ steps: Steps, bands: ReadonlyArray<BandRow> }} chart bands from top to bottom with translated labels
 * @param {import('../../../core/flowchart/scene-card.js').SceneOptions} opts
 * @returns {import('../../../core/flowchart/scene.js').Scene}
 */
export function buildActivityScene({ steps, bands: rows }, { t, colors, measure }) {
  const c = sceneColors(colors);
  const tools = { t, colors: c, measure };
  const { colOf, count, unreachable } = layoutOf(steps);
  const cols = steps.map((s) => Number(colOf.get(s.id)) - 1);
  const bands = bandsOf(steps, rows, unreachable);
  const rowOf = new Map(rows.map((band, row) => [band.id, row]));

  /** @type {Cell[]} */
  const cells = steps.map((step, i) => {
    const number = stepNumber(i);
    const row = rowOf.get(step.branchId) ?? 0;
    return {
      row, col: cols[i],
      block: step.kind === 'decision'
        ? diamondBlock(step, { ...tools, number, back: bands[row].back })
        : cardBlock(step, { number, colors: c, measure, substepsLabel: t('substepsLabel') }),
    };
  });
  for (const { row, members, owner, target, back, named } of bands) {
    if (target < 0) continue;
    const name = `${stepNumber(target)} ${stepName(steps[target], t)}`;
    const last = members.at(-1);
    if (!named) cells.push({ row, col: cols[target], block: targetBlock(name, tools) });
    else if (last === undefined) cells.push({ row, col: cols[owner], block: nameBlock(name, 'center', tools) });
    else cells.push({ row, col: cols[last] + (back ? -1 : 1), block: nameBlock(name, back ? 'right' : 'left', tools) });
  }

  const grid = gridScene({
    columns: Math.max(count, ...cells.map(({ col }) => col + 1)), rows: rows.length, cells, rowGap: LANE_GAP, minRowH: LANE_MIN_H, separator: c.border, measure,
    labels: rows.length > 1 ? rows.map(({ label, depth }) => ({ text: label, indent: depth, color: c.textSecondary })) : [],
  });
  const passes = passesOf(bands, cells);
  const flow = bands.flatMap((band, i) => [
    ...flowItems(band, cols, grid.cellBox, c),
    ...(rows[i].id === MAIN_BRANCH ? [] : [
      ...noItems(band.row, cells[band.owner], passes[i], grid.cellBox, c),
      ...exitItems(band, cols, grid.cellBox, c),
    ]),
  ]);
  return onBackground({ width: grid.width, height: grid.height, items: [...grid.items, ...flow] }, c.bgPrimary);
}
