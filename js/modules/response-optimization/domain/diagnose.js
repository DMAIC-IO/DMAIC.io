/**
 * D.Mike — Zielgrößenoptimierung: Gründe, die das Optimieren sperren. Rein.
 *
 * Wie die Altform (`State.diagnose`): R²adj unter 0,5 oder keines (gesättigtes Modell), signifikanter
 * Anpassungsmangel (p unter 0,05), und bei mehreren gewählten Modellen eine
 * andere Faktorstruktur als die des ersten. Dazu Vorgaben, mit denen die
 * Wunschfunktion nicht rechnen kann: Untergrenze nicht unter der Obergrenze,
 * Zielwert nicht dazwischen. Geprüft werden die wirksamen Vorgaben; eine
 * Invariante sähe nur die gespeicherten.
 */
import { formatNumber } from '../../../core/number-format.js';

/** Unter diesem R²adj wird nicht optimiert. */
export const MIN_R2_ADJ = 0.5;

/** Signifikanzniveau des Anpassungsmangels. */
export const LOF_ALPHA = 0.05;

/**
 * @typedef {{ type: 'lowR2'|'noR2'|'lackOfFit'|'factorMismatch'|'boundsOrder'|'targetOutside', name: string, value?: number,
 *   lower?: number, upper?: number, target?: number }} Reason
 * @typedef {{ id: string, name: string, rSqAdj: number|null, lofPValue: number|null, factorNames: string[] }} DiagnoseModel
 */

/**
 * Die sperrenden Gründe für die gewählten Modelle; leer ohne Wahl.
 * @param {string[]} selectedIds in Optimierungsreihenfolge
 * @param {DiagnoseModel[]} models
 * @param {Record<string, import('./models.js').SpecEntry>} specs wirksame Vorgaben je Modell-id
 * @returns {Reason[]}
 */
export function diagnose(selectedIds, models, specs) {
  /** @type {Reason[]} */
  const reasons = [];
  if (selectedIds.length === 0) return reasons;
  const byId = new Map(models.map((m) => [m.id, m]));
  const chosen = selectedIds.map((id) => byId.get(id)).filter((m) => m !== undefined);
  for (const m of chosen) {
    if (m.rSqAdj == null) reasons.push({ type: 'noR2', name: m.name });
    else if (m.rSqAdj < MIN_R2_ADJ) reasons.push({ type: 'lowR2', name: m.name, value: m.rSqAdj });
    if (typeof m.lofPValue === 'number' && Number.isFinite(m.lofPValue) && m.lofPValue < LOF_ALPHA) {
      reasons.push({ type: 'lackOfFit', name: m.name, value: m.lofPValue });
    }
    const { kind, lower, upper, target } = specs[m.id];
    if (lower >= upper) reasons.push({ type: 'boundsOrder', name: m.name, lower, upper });
    else if (kind === 'target' && !(lower < target && target < upper)) reasons.push({ type: 'targetOutside', name: m.name, target, lower, upper });
  }
  if (chosen.length > 1) {
    const ref = chosen[0].factorNames.join('|');
    const other = chosen.slice(1).find((m) => m.factorNames.join('|') !== ref);
    if (other) reasons.push({ type: 'factorMismatch', name: other.name });
  }
  return reasons;
}

/**
 * Ein Grund als Text; R² und p mit drei Nachkommastellen, Vorgaben wie im
 * Eingabefeld, alles ohne Gruppierung.
 * @param {Reason} r
 * @param {(key: string, params?: object) => string} t Übersetzer des Moduls
 * @param {string} lang Sprache der Zahlen
 * @returns {string}
 */
export function reasonText(r, t, lang) {
  if (r.type === 'factorMismatch' || r.type === 'noR2') return t(r.type, { name: r.name });
  const input = (/** @type {number|undefined} */ v) => formatNumber(v ?? 0, lang, { profile: 'input' });
  if (r.type === 'boundsOrder') return t('boundsOrder', { name: r.name, lower: input(r.lower), upper: input(r.upper) });
  if (r.type === 'targetOutside') return t('targetOutside', { name: r.name, target: input(r.target), lower: input(r.lower), upper: input(r.upper) });
  return t(r.type, { name: r.name, value: formatNumber(r.value ?? 0, lang, { profile: 'input', decimals: 3 }) });
}
