/**
 * D.Mike — Benefit tracking: numbers from the goal texts of a project charter.
 *
 * The charter keeps baseline, current value, interval and target as free text.
 * A text counts only when it holds exactly one number, or one interval; an
 * ambiguous text is not guessed at. Pure, no DOM, no i18n.
 */
import { parseNumber } from '../../../core/number-format.js';

const NUMBER = '[+\\-−]?\\d+(?:[.,]\\d+)*';
/** A unit after the number, without digits or signs that separate numbers. */
const UNIT = '[^\\d;±+\\-−–—…[\\]()<>≤≥]*?';
const VALUE = new RegExp(`^(${NUMBER})\\s*${UNIT}$`);
const COMPARISON = /^[<>≤≥]\s*=?\s*/;
/** A comma separates only with a space after it: `31,36` may be one number. */
const SEPARATOR = ';|±|\\+/-|bis|to|\\.{2,}|…|–|—|-|,(?=\\s)';
const INTERVAL = new RegExp(`^[[(]?\\s*(${NUMBER})\\s*${UNIT}\\s*(${SEPARATOR})\\s*(${NUMBER})\\s*${UNIT}\\s*[\\])]?$`, 'i');

/** @param {string} raw @returns {number|null} */
function finite(raw) {
  const n = parseNumber(raw.replace('−', '-'));
  return n !== null && Number.isFinite(n) ? n : null;
}

/**
 * The one number of a text, with an optional unit after it; null otherwise.
 * @param {string} text @param {{ comparison?: boolean }} [opts] `comparison`: allow `<`, `>`, `≤`, `≥` before it
 * @returns {number|null}
 */
export function parseValue(text, { comparison = false } = {}) {
  const trimmed = text.trim();
  const m = VALUE.exec(comparison ? trimmed.replace(COMPARISON, '') : trimmed);
  return m ? finite(m[1]) : null;
}

/**
 * The limits of an interval such as `[31; 36]`, `31–36`, `31 bis 36` or
 * `33 ± 2`, the lower one first; null when the text is no interval.
 * @param {string} text @returns {[number, number]|null}
 */
export function parseInterval(text) {
  const m = INTERVAL.exec(text.trim());
  if (!m) return null;
  const a = finite(m[1]);
  const b = finite(m[3]);
  if (a === null || b === null) return null;
  if (m[2] === '±' || m[2] === '+/-') return b < 0 ? null : [a - b, a + b];
  return a <= b ? [a, b] : [b, a];
}
