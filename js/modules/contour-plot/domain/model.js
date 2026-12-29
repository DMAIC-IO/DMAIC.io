/**
 * D.Mike — Konturdiagramm: Model.
 *
 * Gespeichert werden das Regressionsmodell (Form, Koeffizienten oder eigene
 * Formel), Achsenbereiche und Beschriftungen und die drei Spalten der
 * Messpunkte. Fläche, Formelfehler und Messpunkte sind Ableitungen aus Model und
 * Arbeitsblatt. Inhalt sind auch die Editor-Einstellungen des Diagramms.
 */
import { defineModel, list, number, text, oneOf, boolean, columnRef, datasets } from '../../../core/model.js';
import contourChart from '../../../widgets/contour-chart/schema.js';
import { validateFormula } from './formula.js';
import { readColumn } from '../../../core/source-columns.js';
import { rowsReader, totalRowCount } from '../../../core/include-totals.js';
import { sampleSurface } from './surface.js';
import { from0, from1_0, rowIdsOptional, from1_2 } from './migrations.js';

/** @type {readonly ('quadratic'|'interaction'|'custom')[]} */
export const MODEL_TYPES = Object.freeze(['quadratic', 'interaction', 'custom']);

/** @type {readonly ('max'|'min')[]} */
export const GOALS = Object.freeze(['max', 'min']);

/**
 * @typedef {object} SurfacePoint
 * @property {number} x  Lage in x
 * @property {number} y  Lage in y
 * @property {number} z  Wert der Fläche
 */

/**
 * @typedef {object} Surface
 * @property {number} zMin  kleinster Wert
 * @property {number} zMax  größter Wert
 * @property {number} range  Spannweite zMax − zMin
 * @property {SurfacePoint} optimum  Lage des größten oder kleinsten Werts, je nach Zielrichtung
 */

/**
 * @typedef {object} FormulaError
 * @property {string} code  Fehlerart der Formel (z. B. UNKNOWN_FUNCTION, SYNTAX)
 * @property {string} [token]  das beanstandete Wort
 */

/**
 * @typedef {object} DataPoint
 * @property {number} x  Wert der x-Spalte
 * @property {number} y  Wert der y-Spalte
 * @property {number} z  Wert der z-Spalte
 */

/**
 * The columns of the measured points. Their rows belong together.
 * @param {any} m state of the model
 * @returns {any[]} column references, `null` for an open choice
 */
const columnsOf = (m) => m.datasets.slice(0, 1).flatMap((/** @type {any} */ d) => [d.x, d.y, d.z]);

/** Persisted state of the contour plot: regression model or own formula, axis ranges and labels, and the columns of the measured points. */
export class State extends defineModel({
  version: '1.3',
  migrations: { '0→1.0': from0, '1.0→1.1': from1_0, '1.1→1.2': rowIdsOptional, '1.2→1.3': from1_2 },
  fields: {
    modelType: oneOf(['quadratic', 'interaction', 'custom'], { default: 'quadratic' }),
    b: list(number(), { default: [50, 8, 5, -3, -2, 1.5] }),
    customFormula: text({ default: '50 + 8*x + 5*y - 3*x*x - 2*y*y + 1.5*x*y' }),
    xLabel: text(),
    yLabel: text(),
    zLabel: text(),
    xMin: number({ default: -3 }),
    xMax: number({ default: 3 }),
    yMin: number({ default: -3 }),
    yMax: number({ default: 3 }),
    goal: oneOf(['max', 'min'], { default: 'max' }),
    datasets: datasets({
      x: columnRef({ types: ['numeric'] }),
      y: columnRef({ types: ['numeric'] }),
      z: columnRef({ types: ['numeric'] }),
    }, { multi: false }),
    /** Total rows of a linked table count as well; off for a new analysis, on for one stored before the field existed. */
    includeTotals: boolean({ default: false }),
    chartEdits: contourChart.edits(),
  },
  view: {
    exampleWorksheetId: text({ nullable: true }),
  },
  derived: {
    /**
     * How many total rows of linked tables the chosen columns hold; the
     * analysis leaves them out unless `includeTotals` is set.
     *
     * @param {import('../../../core/source-reader.js').Source} src
     * @this {import('./model.types.js').StateModel}
     * @returns {number}
     */
    totalRows(src) { return totalRowCount(src, columnsOf(this)); },
    /**
     * Fehler der eigenen Formel; null, wenn sie gilt oder das Modell keine
     * eigene Formel nutzt.
     *
     * @this {import('./model.types.js').StateModel}
     * @returns {FormulaError|null}
     */
    formulaError() {
      if (this.modelType !== 'custom') return null;
      const r = validateFormula(this.customFormula);
      if (r.ok) return null;
      const { code, token } = /** @type {{ code: string, token?: string }} */ (r);
      return token === undefined ? { code } : { code, token };
    },
    /**
     * Die Felder, die für die gewählte Modellform gelten.
     *
     * @this {import('./model.types.js').StateModel}
     * @returns {string[]}
     */
    activeParams() {
      return ['modelType', this.modelType === 'custom' ? 'customFormula' : 'b',
        'xLabel', 'yLabel', 'zLabel', 'xMin', 'xMax', 'yMin', 'yMax', 'goal', 'datasets'];
    },
    /**
     * Kennzahlen der abgetasteten Fläche (Rasterauflösung der
     * Editor-Einstellungen); null bei einem Fehler der eigenen Formel oder
     * wenn die Fläche keinen gültigen Wert hat.
     *
     * @param {import('../../../core/source-reader.js').Source} _src Leser des Arbeitsblatts
     * @param {{ formulaError: FormulaError|null }} d
     * @this {import('./model.types.js').StateModel}
     * @returns {Surface|null}
     */
    surface(_src, d) {
      if (d.formulaError) return null;
      const s = sampleSurface(this);
      if (s.optimum === null) return null;
      return { zMin: s.zMin, zMax: s.zMax, range: s.zMax - s.zMin, optimum: s.optimum };
    },
    /**
     * Die Messpunkte aus den drei Spalten: nur Zeilen mit drei endlichen
     * Zahlen. Leer, solange eine Spalte fehlt.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {DataPoint[]}
     */
    dataPoints(src) {
      const row = this.datasets[0];
      if (!row?.x || !row?.y || !row?.z) return [];
      const rows = rowsReader(src, columnsOf(this), this.includeTotals);
      const xs = readColumn(rows, row.x)?.values ?? [];
      const ys = readColumn(rows, row.y)?.values ?? [];
      const zs = readColumn(rows, row.z)?.values ?? [];
      const n = Math.min(xs.length, ys.length, zs.length);
      const out = [];
      for (let i = 0; i < n; i++) {
        const x = xs[i], y = ys[i], z = zs[i];
        if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) out.push({ x, y, z });
      }
      return out;
    },
  },
  derivedBulk: ['dataPoints'],
  invariants: {
    coefficientCount: {
      fields: ['b'],
      test(m) { return m.b.length === 6; },
      repair(m) {
        const b = m._v.b;
        m._v.b = [0, 1, 2, 3, 4, 5].map((i) => (Number.isFinite(b[i]) ? b[i] : 0));
      },
    },
    axisOrder: {
      fields: ['xMin', 'xMax', 'yMin', 'yMax'],
      test(m) { return m.xMin < m.xMax && m.yMin < m.yMax; },
    },
  },
}) {
  /**
   * Das Konturdiagramm hat immer ein zeichenbares Modell (die Vorgaben).
   * @returns {boolean} immer wahr
   */
  hasContent() {
    return true;
  }
}
