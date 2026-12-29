/**
 * Spaltentyp-Erkennung als reine Funktion.
 *
 * Regel: Schwelle 70 %, Vorrang Währung > Prozent > Datum > Uhrzeit > Zahl,
 * Rückfall auf Zahl ab 70 % Zahlenwerten. Nicht passende Werte in
 * Zahlentypen werden `null`.
 *
 * What a text loses by that is reported: `lost` are texts whose cell becomes
 * empty, `changed` are texts that become a value they do not name (another
 * unit dropped, leading zeros gone, a text some date is read from).
 */
import {
  detectInputType, parseCellInput, parseNumeric, isNumericType,
} from '../datagrid/datagrid-utils.js';

const THRESHOLD = 0.7;

/** Different texts a report lists; the others are only counted. */
export const TEXTS_LISTED = 20;

/**
 * Texts that become empty.
 * @typedef {{ count: number, texts: Array<{ text: string, count: number }>, more: number }} LostTexts
 *   `count` cells, `texts` the different texts, the most frequent first, `more` different texts beyond the list
 */

/**
 * Texts that become a value they do not name; `value` is that value.
 * @typedef {{ count: number, texts: Array<{ text: string, value: string, count: number }>, more: number }} ChangedTexts
 */

/**
 * A column with its type. `lost` and `changed` only when there is something to report.
 * @typedef {{ type: string, values: any[], format: object, detected?: string, lost?: LostTexts, changed?: ChangedTexts }} TypedColumn
 *   `detected`: the type found, for a column that is taken as text; `lost` and `changed` then say what it would cost
 */

/** Collects texts with their number of cells. */
class TextCount {
  count = 0;

  /** @type {Map<string, { text: string, value?: string, count: number }>} */
  byText = new Map();

  /** @param {string} text @param {string} [value] what the text became */
  add(text, value) {
    this.count += 1;
    const seen = this.byText.get(text);
    if (seen) seen.count += 1;
    else this.byText.set(text, { text, ...(value === undefined ? {} : { value }), count: 1 });
  }

  /** @returns {any} the report */
  report() {
    const all = [...this.byText.values()].sort((a, b) => b.count - a.count);
    return { count: this.count, texts: all.slice(0, TEXTS_LISTED), more: Math.max(0, all.length - TEXTS_LISTED) };
  }
}

/** A date with slashes, year first: read as it is meant, though it is not recognized as a date. */
const YEAR_FIRST = /^\d{4}\/\d{1,2}\/\d{1,2}$/;

/**
 * Whether a cell became a value its text does not name.
 * @param {any} cell the cell, not empty
 * @param {{ type: string }|null} own type of the cell alone
 * @param {any} value what it became, not `null`
 * @param {string} type type of the column
 * @returns {boolean}
 */
function isChanged(cell, own, value, type) {
  const text = String(cell).trim();
  if (isNumericType(type)) {
    if (typeof cell === 'number') return false;
    if (own?.type === 'currency' || own?.type === 'percent') return own.type !== type;
    return /^\d+$/.test(text) && String(value) !== text;
  }
  return own?.type !== type && String(value).trim() !== text && !(type === 'date' && YEAR_FIRST.test(text));
}

/**
 * `detectInputType` of a cell; a number needs no parsing.
 * @param {any} v
 * @returns {{ type: string, value: any }|null}
 */
function detectCell(v) {
  // `+ 0` turns -0 into 0, as its text would.
  if (typeof v === 'number' && !Number.isNaN(v)) return { type: 'numeric', value: v + 0 };
  return detectInputType(String(v));
}

/**
 * Erkennt den Typ einer Spalte und wandelt die Werte entsprechend um.
 * Die Eingaben werden nicht verändert.
 *
 * @param {any[]} values Zellwerte (Text, Zahlen oder `null`)
 * @param {{ format?: object, asText?: boolean, computed?: (index: number) => boolean }} [opts] Ausgangsformat der Spalte;
 *   `asText` leaves every cell as text and still reports what the detected type would cost;
 *   `computed` names the cells a formula fills again, their texts are never reported
 * @returns {TypedColumn|null}
 *   `null`, wenn kein Wert ungleich `null` vorhanden ist.
 */
export function detectColumnType(values, { format = {}, asText = false, computed = undefined } = {}) {
  const vals = values.filter(v => v != null);
  if (vals.length === 0) return null;

  const counts = { numeric: 0, currency: 0, percent: 0, date: 0, time: 0, text: 0 };
  for (const v of vals) {
    const detected = detectCell(v);
    if (detected) counts[detected.type]++;
    else counts.text++;
  }

  const total = vals.length;
  let bestType = 'text';
  let bestRatio = 0;
  for (const [type, count] of Object.entries(counts)) {
    if (type === 'text') continue;
    const ratio = count / total;
    if (ratio > bestRatio && ratio >= THRESHOLD) {
      bestType = type;
      bestRatio = ratio;
    }
  }

  if (bestType === 'text') {
    const numericCount = vals.filter(v => typeof v === 'number' || parseNumeric(v) !== null).length;
    if (numericCount / total >= THRESHOLD) bestType = 'numeric';
  }

  const outFormat = { ...format };
  let outValues;

  if (isNumericType(bestType)) {
    outValues = values.map(v => {
      if (v == null) return null;
      const d = detectCell(v);
      if (d && typeof d.value === 'number') return d.value;
      const n = parseNumeric(v);
      return n !== null ? n : null;
    });
    if (bestType === 'currency' && !outFormat.decimals) outFormat.decimals = 2;
    if (bestType === 'percent' && !outFormat.decimals) outFormat.decimals = 1;
  } else if (bestType === 'date' || bestType === 'time') {
    outValues = values.map(v => (v == null ? null : parseCellInput({ type: bestType }, String(v))));
  } else {
    outValues = values.map(v => (v == null ? null : String(v)));
  }

  const report = bestType === 'text' ? {} : reportOf(values, outValues, bestType, computed);
  if (asText) {
    return { type: 'text', values: values.map(v => (v == null ? null : String(v))), format: { ...format }, detected: bestType, ...report };
  }
  return { type: bestType, values: outValues, format: outFormat, ...report };
}

/**
 * What the texts of a column lose by its type.
 * @param {any[]} cells @param {any[]} values the cells in the type @param {string} type
 * @param {((index: number) => boolean)|undefined} computed
 * @returns {{ lost?: LostTexts, changed?: ChangedTexts }}
 */
function reportOf(cells, values, type, computed) {
  const lost = new TextCount();
  const changed = new TextCount();
  cells.forEach((cell, i) => {
    // A number only changes in a date or time column.
    if (cell == null || (typeof cell === 'number' && isNumericType(type))) return;
    const text = String(cell).trim();
    if (text === '' || computed?.(i)) return;
    if (values[i] === null) lost.add(text);
    else if (isChanged(cell, detectCell(cell), values[i], type)) changed.add(text, String(values[i]));
  });
  return { ...(lost.count > 0 ? { lost: lost.report() } : {}), ...(changed.count > 0 ? { changed: changed.report() } : {}) };
}

/**
 * A column of a file the user wants as text. `name` guards the choice: with
 * another delimiter or header row the same position is another column.
 * @typedef {{ sheet: number, column: number, name: string }} TextColumn
 */

/**
 * The type of a column of a file, as the parsers put it into their result.
 * @param {any[]} values cells of the column
 * @param {{ sheet: number, column: number, name: string }} at position in the result and shown name
 * @param {{ detectTypes?: boolean, textColumns?: ReadonlyArray<TextColumn> }} opts options of the parser;
 *   `detectTypes: false` leaves every cell as it is
 * @returns {TypedColumn}
 */
export function typeFileColumn(values, at, { detectTypes = true, textColumns = [] }) {
  const asText = textColumns.some(c => c.sheet === at.sheet && c.column === at.column && c.name === at.name);
  return (detectTypes === false ? null : detectColumnType(values, { asText })) ?? { type: 'text', values, format: {} };
}
