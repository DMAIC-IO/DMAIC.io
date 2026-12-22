/**
 * D.Mike — Paarweiser Vergleich, Export: die Matrix als Zeilen (für
 * `exports.table()`, CSV und XLSX) und die Auswertung als JSON-Wert (für
 * `exports.tree()`). Vor dem Ergebnis gibt es nichts zu exportieren.
 */
import { scores, ranked, resultsReachable } from '../domain/run.js';

/** @typedef {{ criteria: ReadonlyArray<import('../domain/run.js').Criterion>, matrix: ReadonlyArray<ReadonlyArray<number>>, pairs: ReadonlyArray<unknown>, currentPair: number }} RunState */

/**
 * Kopf `['', …Kriterien, Summe]`, je Kriterium `[Name, …Zellen, Punkte]`;
 * die Diagonale ist `'-'`, Zellen und Punkte sind Zahlen. Ohne
 * abgeschlossenen Vergleich `null`.
 * @param {RunState} m @param {(key: string) => string} t Übersetzer des Moduls
 * @returns {(string|number)[][]|null}
 */
export function toRows(m, t) {
  if (!resultsReachable(m)) return null;
  const sc = scores(m.matrix);
  return [
    ['', ...m.criteria.map((c) => c.text), t('sum')],
    ...m.criteria.map((c, i) => [
      c.text,
      ...m.criteria.map((_, j) => (i === j ? '-' : m.matrix[i][j])),
      sc[i],
    ]),
  ];
}

/**
 * Die Auswertung wie die Altdatei: Werkzeug, Zeitstempel, Kriterien, Matrix,
 * Punkte und Rangfolge mit Platz (gleiche Punkte teilen sich ihn). Ohne
 * abgeschlossenen Vergleich `null`.
 * @param {RunState} m @param {string} nowIso Zeitstempel (ISO 8601)
 * @returns {object|null}
 */
export function toTree(m, nowIso) {
  if (!resultsReachable(m)) return null;
  const sc = scores(m.matrix);
  const ranking = ranked(m.criteria, sc).map(({ name, score, rank }) => ({ name, score, rank }));
  return {
    tool: 'pairwise-comparison',
    timestamp: nowIso,
    criteria: m.criteria.map((c) => c.text),
    matrix: m.matrix.map((row) => [...row]),
    scores: sc,
    ranking,
  };
}
