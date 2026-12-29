/**
 * D.Mike — C&E-Matrix Export: die Matrix als Zeilen (für `exports.table()`);
 * der Exporter macht daraus CSV und XLSX.
 */
import { scoreOf, rowSum, colSum, hasSteps } from '../domain/matrix.js';

/**
 * Gewichtszeile `[Wichtigkeit, …Gewichte, '']`, Kopf `['', …Ergebnisgrößen,
 * Σ Zeile]`, je Eingangsgröße `[Name, …Bewertungen, Zeilensumme]` und die
 * Fußzeile `[Σ Spalte, …Spaltensummen]` ohne Gesamtsumme — wie der Altexport.
 * Nennt eine Eingangsgröße ihren Prozessschritt, steht er als Spalte davor.
 * @param {import('../domain/matrix.js').MatrixLike} m
 * @param {(key: string) => string} t Übersetzer des Moduls
 * @returns {(string|number)[][]}
 */
export function toRows(m, t) {
  const rows = [
    [t('weight'), ...m.outputs.map((o) => o.weight), ''],
    ['', ...m.outputs.map((o) => o.name), t('rowSum')],
    ...m.inputs.map((i) => [i.name, ...m.outputs.map((o) => scoreOf(m, i.id, o.id)), rowSum(m, i.id)]),
    [t('colSum'), ...m.outputs.map((o) => colSum(m, o.id))],
  ];
  if (!hasSteps(m)) return rows;
  return rows.map((row, r) => [r === 1 ? t('step') : m.inputs[r - 2]?.step ?? '', ...row]);
}
