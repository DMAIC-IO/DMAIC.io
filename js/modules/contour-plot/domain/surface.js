/**
 * D.Mike — Konturdiagramm: Antwortfläche auswerten und abtasten. Rein.
 *
 * Das Raster und seine Kennzahlen, eine Quelle für das Zeichnen und die
 * Ableitung `surface` im Model. Ein Punkt ohne endlichen Wert ist eine Lücke
 * (`null`) und zählt in keiner Kennzahl.
 */
import { evalFormula } from './formula.js';
import { CONTOUR_DEFAULTS } from '../../../core/chart/contour-defaults.js';

/** @typedef {{ x: number, y: number, z: number }} Point */
/**
 * Die abgetastete Fläche; ohne gültigen Wert fehlen Grenzen und Optimum.
 * @typedef {{ grid: (number|null)[][], zMin: number, zMax: number, optimum: Point }
 *   | { grid: (number|null)[][], zMin: null, zMax: null, optimum: null }} SurfaceGrid
 */

/**
 * Die Koeffizienten, die eine Modellform nutzt, als Positionen in `b`.
 * @type {Readonly<Record<string, readonly number[]>>}
 */
const USED_COEFFICIENTS = Object.freeze({
  quadratic: Object.freeze([0, 1, 2, 3, 4, 5]),
  interaction: Object.freeze([0, 1, 2, 5]),
  custom: Object.freeze([]),
});

/**
 * Die Positionen in `b`, die bei einer Modellform gelten.
 * @param {string} modelType
 * @returns {readonly number[]}
 */
export function usedCoefficients(modelType) {
  return USED_COEFFICIENTS[modelType] ?? [];
}

/**
 * Die Modellfunktion an einem Punkt: `quadratic` rechnet
 * b0 + b1·x + b2·y + b3·x² + b4·y² + b5·x·y, `interaction` dasselbe ohne die
 * Quadrate, `custom` wertet die eigene Formel aus (ungültig → `null`).
 * @param {{ modelType: string, b: number[], customFormula: string }} model
 * @param {number} x
 * @param {number} y
 * @returns {number|null}
 */
export function evalModel(model, x, y) {
  if (model.modelType === 'custom') return evalFormula(model.customFormula, x, y);
  const b = model.b;
  const z = b[0] + b[1] * x + b[2] * y + b[5] * x * y;
  return model.modelType === 'interaction' ? z : z + b[3] * x * x + b[4] * y * y;
}

/**
 * Die Fläche auf einem res×res-Raster auswerten.
 * @param {(x: number, y: number) => number|null} evalAt die Modellfunktion
 * @param {{ xMin: number, xMax: number, yMin: number, yMax: number }} range
 * @param {number} res Rasterpunkte je Achse
 * @param {'max'|'min'} [goal] Zielrichtung des Optimums
 * @returns {SurfaceGrid}
 */
export function scanSurface(evalAt, range, res, goal = 'max') {
  const { xMin, xMax, yMin, yMax } = range;
  /** @type {(number|null)[][]} */
  const grid = [];
  /** @type {Point|null} */
  let lowest = null;
  /** @type {Point|null} */
  let highest = null;
  for (let j = 0; j < res; j++) {
    grid[j] = [];
    for (let i = 0; i < res; i++) {
      const x = xMin + (xMax - xMin) * i / (res - 1);
      const y = yMax - (yMax - yMin) * j / (res - 1);
      const z = evalAt(x, y);
      if (z === null || !Number.isFinite(z)) { grid[j][i] = null; continue; }
      grid[j][i] = z;
      if (lowest === null || z < lowest.z) lowest = { x, y, z };
      if (highest === null || z > highest.z) highest = { x, y, z };
    }
  }
  if (lowest === null || highest === null) return { grid, zMin: null, zMax: null, optimum: null };
  return { grid, zMin: lowest.z, zMax: highest.z, optimum: goal === 'min' ? lowest : highest };
}

/**
 * Die Fläche eines Models abtasten: über seinem Achsenbereich, in der
 * Rasterauflösung seiner Editor-Einstellungen. Bei einem Fehler der eigenen
 * Formel besteht sie nur aus Lücken.
 * @param {{ modelType: string, b: number[], customFormula: string, xMin: number, xMax: number,
 *   yMin: number, yMax: number, goal: 'max'|'min', chartEdits?: { gridRes?: number } }} model
 * @returns {SurfaceGrid}
 */
export function sampleSurface(model) {
  const res = model.chartEdits?.gridRes ?? CONTOUR_DEFAULTS.gridRes;
  const { xMin, xMax, yMin, yMax } = model;
  return scanSurface((x, y) => evalModel(model, x, y), { xMin, xMax, yMin, yMax }, res, model.goal);
}
