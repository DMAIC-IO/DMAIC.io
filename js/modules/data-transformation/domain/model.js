/**
 * D.Mike — Datentransformation: Model.
 *
 * Gespeichert sind die gewählte Transformation, die Quellspalte und die
 * Parameter je Transformation (leer heißt geschätzt). Inhalt sind auch die
 * Editor-Einstellungen der vier Diagramme. Ansicht: das Beispielblatt. Die
 * Rechnung selbst ist ein Lauf des Viewmodels; hier stehen die Ableitungen, die
 * der API-Client liest: wirksame Transformation (Rückfall Box-Cox →
 * Yeo-Johnson), wirkende Pfade und die Ziele für das Senden. Ohne DOM, ohne
 * i18n.
 */
import { defineModel, oneOf, columnRef, object, number, text } from '../../../core/model.js';
import { columnValues, numericValues, refToKey } from '../../../core/source-columns.js';
import { inputColumns } from '../../../core/datagrid/table/formulas.js';
import { targetList } from '../../../core/worksheet-targets.js';
import histogramChart from '../../../widgets/histogram-chart/schema.js';
import probabilityPlotChart from '../../../widgets/probability-plot-chart/schema.js';
import { from0, from1_0 } from './migrations.js';
import { PARAMS_SHAPE } from './transforms.js';
import { effectiveTransform } from './analyze.js';

/** Ziele zum Senden: jede Spalte, die nicht in die Quelle eingeht (`sourceKeys`), nimmt die Werte auf (sie werden überschrieben). */
export const TARGET_FILTER = Object.freeze({});

/**
 * Die Zahlen der Quellspalte; leer ohne Spalte oder wenn sie nicht lesbar ist.
 * @param {import('../../../core/source-reader.js').Source} src
 * @param {{ instanceId: string, sheetId?: string, columnId: string }|null} ref
 * @returns {number[]}
 */
export function sourceValues(src, ref) {
  const raw = ref ? columnValues(src, /** @type {any} */ (ref)) : null;
  return raw ? numericValues(raw) : [];
}

/**
 * The cells of the source column by row up to its last number; a cell without
 * a number is `null`. Empty without a readable column.
 * @param {import('../../../core/source-reader.js').Source} src
 * @param {{ instanceId: string, sheetId?: string, columnId: string }|null} ref
 * @returns {(number|null)[]}
 */
export function sourceCells(src, ref) {
  const raw = ref ? columnValues(src, /** @type {any} */ (ref)) : null;
  if (!raw) return [];
  const cells = raw.map((v) => numericValues([v])[0] ?? null);
  while (cells.length && cells[cells.length - 1] === null) cells.pop();
  return cells;
}

/**
 * The keys of the source column and of every column it is calculated from, in
 * the form of target keys. Writing to one of them changes the source.
 * @param {import('../../../core/source-reader.js').Source} src
 * @param {{ columnRef: { instanceId: string, sheetId?: string, columnId: string }|null }} m
 * @returns {Set<string>}
 */
export function sourceKeys(src, m) {
  const ref = /** @type {any} */ (m.columnRef);
  if (!ref) return new Set();
  let ids = new Set([ref.columnId]);
  try {
    const { columns, formulas } = /** @type {any} */ (src.read(ref.instanceId, { sheetId: ref.sheetId, fields: ['columns', 'formulas'] }));
    ids = inputColumns(ref.columnId, columns, formulas);
  } catch { /* unreadable source: nothing is calculated from it */ }
  return new Set([...ids].map((columnId) => refToKey({ ...ref, columnId })));
}

/**
 * The targets for sending the transformed values: every column except those of
 * `sourceKeys` (the module would transform its own output), and a new column
 * per sheet.
 * @param {import('../../../core/source-reader.js').Source} src
 * @param {Parameters<typeof sourceKeys>[1]} m
 * @returns {TargetColumn[]}
 */
export function sendTargets(src, m) {
  const source = sourceKeys(src, m);
  return targetList(src, TARGET_FILTER).filter((t) => !source.has(t.key));
}

/**
 * @typedef {object} TargetColumn
 * @property {string} key  Ziel `instanceId|sheetId|columnId`
 * @property {string} name  Spaltenname bzw. Blattname beim Eintrag „neue Spalte“
 */

export const State = defineModel({
  version: '1.1',
  migrations: { '0→1.0': from0, '1.0→1.1': from1_0 },
  fields: {
    /** die gewählte Transformation */
    currentTF: oneOf(['boxcox', 'yeojohnson', 'johnson_su', 'johnson_sb', 'log', 'log10', 'sqrt', 'inverse', 'square', 'shift'], { default: 'boxcox' }),
    /** die Quellspalte */
    columnRef: columnRef({ types: ['numeric'], minCount: 3 }),
    /** die Parameter je Transformation mit Parametern */
    params: object(PARAMS_SHAPE),
    /** rows of the shift, positive moves the values down; not in `params`, so that calls written before it existed stay valid */
    shiftRows: number({ integer: true, default: 1 }),
    /** Editor-Einstellungen des Histogramms vorher */
    histOrigEdits: histogramChart.edits({ label: 'histOriginal' }),
    /** Editor-Einstellungen des Histogramms nachher */
    histTransEdits: histogramChart.edits({ label: 'histTransformed' }),
    /** Editor-Einstellungen des Wahrscheinlichkeitsnetzes vorher */
    ppOrigEdits: probabilityPlotChart.edits({ label: 'ppOriginal' }),
    /** Editor-Einstellungen des Wahrscheinlichkeitsnetzes nachher */
    ppTransEdits: probabilityPlotChart.edits({ label: 'ppTransformed' }),
  },
  view: {
    /** Arbeitsblatt, das ein Beispiel angelegt hat */
    exampleWorksheetId: text({ nullable: true }),
  },
  derived: {
    /**
     * Die Transformation, mit der gerechnet wird: die gewählte, außer Box-Cox
     * auf einer Spalte mit einem Wert ≤ 0 — dann Yeo-Johnson.
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {string}
     */
    effectiveTF(src) {
      return effectiveTransform(this.currentTF, sourceValues(src, this.columnRef));
    },
    /**
     * Die Pfade, die im aktuellen Stand wirken: die Parameter der wirksamen
     * Transformation; geschrieben wird das ganze Feld `params`.
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {string[]}
     */
    activeParams(src) {
      const tf = effectiveTransform(this.currentTF, sourceValues(src, this.columnRef));
      if (tf === 'shift') return ['shiftRows'];
      const own = /** @type {Record<string, any>} */ (this.params)[tf];
      return own ? Object.keys(own).map((k) => `params.${tf}.${k}`) : [];
    },
    /**
     * Die Spaltenfelder, die im aktuellen Stand wirken.
     * @returns {string[]}
     */
    activeColumnSlots() { return ['columnRef']; },
    /**
     * Die Ziele, die der Lauf `toWorksheet` annimmt: je Blatt seine Spalten
     * außer der Quelle und denen, aus denen sie gerechnet ist, danach „neue Spalte“.
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {TargetColumn[]}
     */
    targetColumns(src) {
      return sendTargets(src, this);
    },
  },
});
