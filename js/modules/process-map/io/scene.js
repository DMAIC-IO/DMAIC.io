/**
 * D.Mike — Process Map Bildexport: Szene.
 *
 * `buildPmapScene` legt die Kette wie am Bildschirm an — je Schritt eine
 * Spalte, Zeilen für Inputs, Karten und Outputs, darunter je Loop ein Band.
 * Raster, Karte und SVG kommen aus `core/flowchart/`; hier steht nur, was
 * allein die Process Map kennt: Inputs, Outputs, Wertart und Loop-Bänder.
 * Rein: Farben und Textbreiten kommen herein (`core/flowchart/image-view.js`).
 */
import { loopRailCells, loopPassColumns, loopArrowColumns, loopLanes, stepNumber } from '../domain/loops.js';
import { gridScene, onBackground, COL_W, GAP, PAD } from '../../../core/flowchart/scene-grid.js';
import {
  CARD_VARS, cardColors, withFallback, cardBlock, connector, badgeItems, badgeWidth, textLines,
} from '../../../core/flowchart/scene-card.js';
import { wrapText } from '../../../core/flowchart/scene-text.js';

const ROW_GAP = 10;
const LABEL_H = 20;
const IO_GAP = 6;
const IO_PAD = 5.5;    // über und unter dem Text eines Eintrags
const RAIL_H = 20;
const BODY_GAP = 4;    // zwischen Schiene und Kasten
const BAND_END = 12;
const CHIP_MIN = 120;
const CHIP_GAP = 16;   // Platz für das « zwischen den Chips
const LINE_GAP = 8;
const DOT = 7;         // Durchmesser des Punkts vor Inputs und nach Outputs
const BODY = { size: 11, line: 15, weight: 400 };
const LOOP_TITLE = { size: 11, line: 22, weight: 600 };

/** Die eigenen CSS-Variablen der Process Map im Bild (Schlüssel → Variable). */
const PMAP_VARS = Object.freeze({
  inputColor: '--pmap-input',
  inputBg: '--pmap-input-bg',
  outputColor: '--pmap-output',
  outputBg: '--pmap-output-bg',
  va: '--pmap-va',
  vaBg: '--pmap-va-bg',
  bnva: '--pmap-bnva',
  bnvaBg: '--pmap-bnva-bg',
  nva: '--pmap-nva',
  nvaBg: '--pmap-nva-bg',
  param: '--pmap-param',
  paramBg: '--pmap-param-bg',
  noise: '--pmap-noise',
  noiseBg: '--pmap-noise-bg',
  material: '--pmap-material',
  materialBg: '--pmap-material-bg',
  sop: '--pmap-sop',
  sopBg: '--pmap-sop-bg',
  loop: '--pmap-loop',
  loopBg: '--pmap-loop-bg',
  loopBorder: '--pmap-loop-border',
});

/** Rückfallfarben (helles Schema der Altform), wenn eine Variable leer ist. */
const FALLBACK = Object.freeze({
  inputColor: '#34c759',
  inputBg: 'rgba(52,199,89,0.10)',
  outputColor: '#ff9500',
  outputBg: 'rgba(255,149,0,0.10)',
  va: '#34c759',
  vaBg: 'rgba(52,199,89,0.12)',
  bnva: '#ff9f0a',
  bnvaBg: 'rgba(255,159,10,0.12)',
  nva: '#ff3b30',
  nvaBg: 'rgba(255,59,48,0.12)',
  param: '#007aff',
  paramBg: 'rgba(0,122,255,0.12)',
  noise: '#af52de',
  noiseBg: 'rgba(175,82,222,0.12)',
  material: '#00897b',
  materialBg: 'rgba(0,137,123,0.12)',
  sop: '#c2185b',
  sopBg: 'rgba(194,24,91,0.12)',
  loop: '#e67e22',
  loopBg: 'rgba(230,126,34,0.08)',
  loopBorder: 'rgba(230,126,34,0.30)',
});

/** Alle CSS-Variablen, die der Bildexport liest. */
export const SCENE_VARS = Object.freeze({ ...CARD_VARS, ...PMAP_VARS });

/** Schlüssel des Kürzels je Input-Typ; die Farben heißen wie der Typ. */
const INPUT_LABEL = Object.freeze({
  param: 'inputTypeParam', noise: 'inputTypeNoise', material: 'inputTypeMaterial', sop: 'inputTypeSop',
});

/**
 * @typedef {import('../domain/model.types.js').StateFields['steps']} Steps
 * @typedef {import('../../../core/flowchart/scene.js').SceneItem} SceneItem
 * @typedef {import('../../../core/flowchart/scene.js').Scene} Scene
 * @typedef {import('../../../core/flowchart/scene-grid.js').Block} Block
 * @typedef {import('../../../core/flowchart/scene-text.js').Measure} Measure
 * @typedef {ReturnType<typeof sceneColors>} Colors
 * @typedef {{ t: (key: string) => string, c: Colors, measure: Measure }} Tools
 * @typedef {ReturnType<typeof loopLanes<Steps[number]>>[number]} Lane
 */

/** @param {Partial<Record<string, string>>} colors */
const sceneColors = (colors) => ({ ...cardColors(colors), ...withFallback(colors, FALLBACK) });

/** Punkt an Beschriftung und Eintrag. @param {number} x @param {number} cy @param {string} fill @param {string} [role] @returns {SceneItem} */
const dot = (x, cy, fill, role) => ({ kind: 'rect', x, y: cy - DOT / 2, w: DOT, h: DOT, r: DOT / 2, fill, role });

/** @param {number} n Zahl der Zeilen @returns {number} Höhe eines Eintrags bzw. Chips */
const entryH = (n) => Math.max(n, 1) * BODY.line + 2 * IO_PAD;

/**
 * Benannte Einträge untereinander unter ihrer Beschriftung.
 * @param {Array<{ h: number, draw: (x: number, y: number) => SceneItem[] }>} rows
 * @param {(x: number, cy: number) => SceneItem[]} head @returns {Block}
 */
function listBlock(rows, head) {
  return {
    w: COL_W,
    h: LABEL_H + rows.reduce((sum, r) => sum + r.h + IO_GAP, 0),
    draw: (x, y) => {
      const items = head(x, y + LABEL_H / 2);
      let top = y + LABEL_H;
      rows.forEach((row) => {
        items.push(...row.draw(x, top));
        top += row.h + IO_GAP;
      });
      return items;
    },
  };
}

/** @param {Steps[number]['inputs']} inputs @param {Tools} tools @returns {Block} */
function inputsBlock(inputs, { t, c, measure }) {
  const rows = inputs.filter((io) => io.name).map((io) => {
    const type = io.inputType;
    const badge = type ? t(INPUT_LABEL[type]) : '';
    const nameX = 20 + (type ? badgeWidth(badge, 10, measure) + 4 : 0);
    const lines = wrapText(io.name, COL_W - 6 - nameX, BODY.size, measure);
    const h = entryH(lines.length);
    return {
      h,
      draw: (/** @type {number} */ x, /** @type {number} */ y) => [
        { kind: 'rect', x, y, w: COL_W, h, r: 4, fill: c.inputBg },
        dot(x + 6, y + entryH(1) / 2, c.inputColor),
        ...(type ? badgeItems({ x: x + 20, y: y + 4, h: 18, text: badge, size: 10, color: c[type], bg: c[`${type}Bg`] }, measure) : []),
        ...textLines(lines, x + nameX, y + IO_PAD, BODY, c.textPrimary),
      ],
    };
  });
  return listBlock(rows, (x, cy) => [
    dot(x, cy, c.inputColor, 'dot'),
    { kind: 'text', x: x + DOT + 4, y: cy, text: `${t('inputs')} »`, size: 10, weight: 600, fill: c.inputColor },
  ]);
}

/** @param {Steps[number]['outputs']} outputs @param {Tools} tools @returns {Block} */
function outputsBlock(outputs, { t, c, measure }) {
  const label = `» ${t('outputs')}`;
  const rows = outputs.filter((io) => io.name).map((io) => {
    const lines = wrapText(io.name, COL_W - 28, BODY.size, measure);
    const h = entryH(lines.length);
    return {
      h,
      draw: (/** @type {number} */ x, /** @type {number} */ y) => [
        { kind: 'rect', x, y, w: COL_W, h, r: 4, fill: c.outputBg },
        dot(x + COL_W - 13, y + entryH(1) / 2, c.outputColor),
        ...textLines(lines, x + 8, y + IO_PAD, BODY, c.textPrimary),
      ],
    };
  });
  return listBlock(rows, (x, cy) => [
    { kind: 'text', x, y: cy, text: label, size: 10, weight: 600, fill: c.outputColor },
    dot(x + measure(label, 10, 600) + 4, cy, c.outputColor, 'dot'),
  ]);
}

/** @param {Steps[number]} step @param {number} i @param {Tools} tools @returns {Block} */
function stepBlock(step, i, { t, c, measure }) {
  const vt = step.valueType;
  return cardBlock(step, {
    number: stepNumber(i), colors: c, measure, substepsLabel: t('substepsLabel'),
    badge: vt ? { text: t(vt), color: c[vt], bg: c[`${vt}Bg`] } : undefined,
  });
}

/**
 * Kasten eines Loops: Titel, Bedingung, Ziel.
 * @param {Steps} steps @param {Lane} lane @param {Tools} tools
 * @returns {{ h: number, draw: (x: number, y: number) => SceneItem[] }}
 */
function controlsBox(steps, { step, sourceIdx, targetIdx }, { t, c, measure }) {
  const target = targetIdx >= 0 && targetIdx < sourceIdx ? steps[targetIdx] : null;
  const targetLabel = target ? `${stepNumber(targetIdx)}${target.title ? ` — ${target.title}` : ''}` : '—';
  const lines = (/** @type {string} */ s) => wrapText(s, COL_W - 24, BODY.size, measure);
  const condition = lines(`${t('loopCondition')}: ${step.loop?.condition || '—'}`);
  const goal = lines(`${t('loopTarget')}: ${targetLabel}`);
  const goalTop = 3 + LOOP_TITLE.line + 4 + condition.length * BODY.line + 7;
  const h = goalTop + goal.length * BODY.line + 10;
  return {
    h,
    draw: (x, y) => [
      { kind: 'rect', x, y, w: COL_W, h, r: 6, fill: c.loopBg, stroke: c.loopBorder },
      { kind: 'line', x1: x + COL_W - 1.5, y1: y + 3, x2: x + COL_W - 1.5, y2: y + h - 3, stroke: c.loop, width: 3 },
      ...textLines([t('loopLabel')], x + 10, y + 3, LOOP_TITLE, c.loop),
      ...textLines(condition, x + 10, y + 3 + LOOP_TITLE.line + 4, BODY, c.textPrimary),
      ...textLines(goal, x + 10, y + goalTop, BODY, c.textSecondary),
    ],
  };
}

/**
 * Rework-Chips von rechts nach links; die erste Zeile endet vor dem Kasten,
 * jede weitere beginnt am rechten Bandrand unter dem Kasten.
 * @param {NonNullable<Steps[number]['loop']>['steps']} loopSteps
 * @param {{ left: number, boxLeft: number, boxH: number }} area
 * @param {Tools} tools
 * @returns {{ h: number, draw: (y: number) => SceneItem[] }}
 */
function reworkChips(loopSteps, { left, boxLeft, boxH }, { t, c, measure }) {
  const right = boxLeft + COL_W;
  /** @type {Array<Array<{ x: number, w: number, h: number, lines: string[], empty: boolean }>>} */
  const rows = [[]];
  let cursor = boxLeft - CHIP_GAP;
  for (const { title } of loopSteps) {
    const text = title || t('loopStepPlaceholder');
    const w = Math.min(Math.max(measure(text, BODY.size) + 20, CHIP_MIN), right - left - CHIP_GAP);
    if (cursor - w < left) {
      rows.push([]);
      cursor = right;
    }
    const lines = wrapText(text, w - 19, BODY.size, measure);
    rows[rows.length - 1].push({ x: cursor - w, w, h: entryH(lines.length), lines, empty: !title });
    cursor -= w + CHIP_GAP;
  }
  let bottom = 0;
  const tops = rows.map((row, line) => {
    const top = bottom;
    bottom = Math.max(line === 0 ? boxH : 0, top + Math.max(0, ...row.map((chip) => chip.h))) + LINE_GAP;
    return top;
  });
  return {
    h: bottom - LINE_GAP,
    draw: (y) => rows.flatMap((row, line) => row.flatMap((chip, k) => {
      const top = y + tops[line];
      /** @type {SceneItem[]} */
      const items = [
        { kind: 'rect', role: 'chip', x: chip.x, y: top, w: chip.w, h: chip.h, r: 4, fill: c.bgSecondary, stroke: c.loopBorder },
        ...textLines(chip.lines, chip.x + 10, top + IO_PAD, BODY, chip.empty ? c.textTertiary : c.textPrimary),
      ];
      if (line === 0 || k > 0) {
        items.push({ kind: 'text', x: chip.x + chip.w + CHIP_GAP / 2, y: top + entryH(1) / 2, text: '«', size: 13, fill: c.loop, align: 'center' });
      }
      return items;
    })),
  };
}

/**
 * Loop-Bänder untereinander, nach den Schienenregeln der Ansicht.
 * @param {Steps} steps @param {number} top @param {(col: number) => number} colX @param {Tools} tools
 * @returns {{ items: SceneItem[], bottom: number }}
 */
function loopBands(steps, top, colX, tools) {
  const { c } = tools;
  const n = steps.length;
  const lanes = loopLanes(steps);
  const pass = loopPassColumns(n, lanes);
  const cx = (/** @type {number} */ col) => colX(col) + COL_W / 2;
  const rail = (/** @type {number} */ x1, /** @type {number} */ x2, /** @type {number} */ y1, /** @type {number} */ y2, dash = false) => (
    { kind: 'line', x1, y1, x2, y2, stroke: c.loop, width: 2, dash, role: 'rail' });
  /** @type {SceneItem[]} */
  const items = [];
  let y = top;
  lanes.forEach((lane, i) => {
    const { step, sourceIdx: src, targetIdx } = lane;
    const railY = y + RAIL_H / 2;
    const bodyTop = y + RAIL_H + BODY_GAP;
    const before = pass[i].filter((col) => col < src);
    const box = controlsBox(steps, lane, tools);
    const left = before.length ? colX(before[before.length - 1] + 1) : colX(0);
    const chips = reworkChips(step.loop?.steps ?? [], { left, boxLeft: colX(src), boxH: box.h }, tools);
    const bandH = RAIL_H + BODY_GAP + Math.max(box.h, chips.h) + BAND_END;

    pass[i].forEach((col) => items.push({ kind: 'line', x1: cx(col), y1: y, x2: cx(col), y2: y + bandH, stroke: c.loop, width: 2, role: 'pass' }));
    loopRailCells(n, src, targetIdx).forEach((cell, col) => {
      if (!cell) return;
      if (cell !== 'span') items.push(rail(cx(col), cx(col), y, railY));
      if (cell === 'target') items.push(rail(cx(col), colX(col) + COL_W, railY, railY));
      if (cell === 'span') items.push(rail(colX(col) - GAP, colX(col) + COL_W, railY, railY));
      if (cell === 'source') items.push(rail(colX(col) - GAP, cx(col), railY, railY));
      if (cell === 'source-open') items.push(rail(colX(col) + COL_W / 4, cx(col), railY, railY, true));
    });
    if (i === 0) {
      loopArrowColumns(n, lanes).forEach((col) => items.push({
        kind: 'polygon', points: [[cx(col) - 5, y + 8], [cx(col) + 5, y + 8], [cx(col), y - 2]], fill: c.loop, role: 'arrow',
      }));
    }
    items.push(...box.draw(colX(src), bodyTop), ...chips.draw(bodyTop));
    y += bandH;
  });
  return { items, bottom: y };
}

/**
 * Die Kette als Szene.
 * @param {Steps} steps die Schritte des Models
 * @param {import('../../../core/flowchart/scene-card.js').SceneOptions} opts
 * @returns {Scene}
 */
export function buildPmapScene(steps, { t, colors, measure }) {
  const c = sceneColors(colors);
  const tools = { t, c, measure };
  const grid = gridScene({
    columns: steps.length, rows: 3, rowGap: ROW_GAP, separator: c.border, measure,
    cells: steps.flatMap((step, col) => /** @type {import('../../../core/flowchart/scene-grid.js').Cell[]} */ ([
      { row: 0, col, block: inputsBlock(step.inputs, tools), align: 'bottom' },
      { row: 1, col, block: stepBlock(step, col, tools), align: 'stretch' },
      { row: 2, col, block: outputsBlock(step.outputs, tools) },
    ])),
  });
  const arrows = steps.slice(1).flatMap((_, i) => {
    const box = grid.cellBox(1, i + 1);
    return connector(box.x - GAP / 2, box.y + box.h / 2, c);
  });
  const bands = loopBands(steps, grid.height - PAD, (col) => grid.cellBox(0, col).x, tools);
  return onBackground({
    width: grid.width, height: bands.bottom + PAD, items: [...grid.items, ...arrows, ...bands.items],
  }, c.bgPrimary);
}
