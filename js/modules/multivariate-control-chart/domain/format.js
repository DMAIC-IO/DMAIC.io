/**
 * D.Mike — Multivariate Regelkarte: der Text zum Fehlergrund (rein, ohne DOM).
 *
 * Eine Quelle für den Fehlerkasten der Ansicht und die Ableitung `message`:
 * die Altform lieferte den übersetzten Text in `read()` (`errorMsg`).
 */
import { errorOf, minRowsOf } from './analyze.js';

/**
 * Der übersetzte Text zum Grund; `errTooFewRows` und `err_baselineTooSmall`
 * setzen vorhandene Zeilen, Variablen und nötige Zeilen ein.
 * @param {import('./analyze.js').Analysis|{ error: unknown }|null} analysis
 * @param {(key: string, params?: object) => string} t Übersetzer des Moduls
 * @returns {string|null} null ohne Grund (nie `''`)
 */
export function messageOf(analysis, t) {
  const reason = errorOf(analysis);
  if (!reason) return null;
  if (reason === 'errTooFewRows' || reason === 'err_baselineTooSmall') {
    const { n, p } = /** @type {{ n: number, p: number }} */ (analysis);
    return t(reason, { n, p, need: minRowsOf(p) });
  }
  return t(reason);
}
