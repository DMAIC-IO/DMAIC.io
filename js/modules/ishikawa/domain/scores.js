/**
 * D.Mike — Ishikawa: Bewertung der Ursachen.
 *
 * Score einer Zeile = Mittel der abgegebenen Bewertungen (0–9) ihrer
 * Experten. Reine Funktionen, kein DOM, kein i18n.
 */
import { effCat } from './tree.js';

/**
 * @typedef {object} ScoredRow
 * @property {number} id
 * @property {string} stableId
 * @property {number|null} parentId
 * @property {string} category
 * @property {string} name
 * @property {Record<string, number>} ratings
 */

/** @typedef {import('./model.js').ParetoItem} ParetoItem */

/**
 * Eine Zeile im Vergleich mit einem Snapshot.
 *
 * @typedef {object} RowDiff
 * @property {string} stableId
 * @property {string} name
 * @property {number|null} before  score in the snapshot, null if nobody had rated
 * @property {number|null} after  score now, null if nobody has rated
 * @property {number|null} delta  after − before, null if one of them is null
 */

/**
 * Mittel der abgegebenen Bewertungen; ohne Bewertung `null`.
 * @param {{ ratings: Record<string, number> }} row @returns {number|null}
 */
export function scoreOf(row) {
  const v = Object.values(row.ratings ?? {}).filter((x) => typeof x === 'number');
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

/**
 * Anzeigename: der getrimmte Name, sonst die stableId.
 * @param {{ name: string, stableId: string }} row @returns {string}
 */
function displayName(row) {
  const n = (row.name ?? '').trim();
  return n || row.stableId;
}

/**
 * Die bewerteten Zeilen absteigend nach Score (gleiche Scores in
 * Listenreihenfolge); Zeilen ohne Bewertung entfallen.
 * @param {ReadonlyArray<ScoredRow>} rows @returns {ParetoItem[]}
 */
export function paretoItems(rows) {
  const out = [];
  for (const r of rows) {
    const score = scoreOf(r);
    if (score === null) continue;
    out.push({ stableId: r.stableId, name: displayName(r), category: effCat(/** @type {any} */ (rows), r), score });
  }
  return out.sort((a, b) => b.score - a.score);
}

/**
 * Zeilen, deren Score sich gegenüber den Snapshot-Zeilen geändert hat (über
 * die stableId gepaart), in Listenreihenfolge der aktuellen Zeilen. „Nicht
 * bewertet“ (`null`) ist ein anderer Stand als der Score 0.
 * @param {ReadonlyArray<ScoredRow>} rows aktuelle Zeilen
 * @param {ReadonlyArray<ScoredRow>} snapRows Zeilen des Snapshots
 * @returns {RowDiff[]}
 */
export function diffRows(rows, snapRows) {
  const before = new Map(snapRows.filter((r) => r.stableId).map((r) => [r.stableId, r]));
  const out = [];
  for (const r of rows) {
    const old = r.stableId ? before.get(r.stableId) : undefined;
    if (!old) continue;
    const b = scoreOf(old);
    const a = scoreOf(r);
    if (a === b) continue;
    out.push({ stableId: r.stableId, name: displayName(r), before: b, after: a, delta: a === null || b === null ? null : a - b });
  }
  return out;
}

/**
 * Vergleich der aktuellen Zeilen mit den Zeilen eines Snapshots.
 * @typedef {object} SnapshotDiff
 * @property {string[]} added stableIds, die im Snapshot fehlen
 * @property {string[]} removed stableIds, die es nicht mehr gibt
 * @property {RowDiff[]} changed Zeilen mit geändertem Score (`diffRows`)
 */

/**
 * Neue, entfernte und im Score geänderte Zeilen gegenüber einem Snapshot.
 * @param {ReadonlyArray<ScoredRow>} rows aktuelle Zeilen
 * @param {ReadonlyArray<ScoredRow>} snapRows Zeilen des Snapshots
 * @returns {SnapshotDiff}
 */
export function compareRows(rows, snapRows) {
  const now = new Set(rows.map((r) => r.stableId));
  const then = new Set(snapRows.map((r) => r.stableId));
  return {
    added: rows.filter((r) => !then.has(r.stableId)).map((r) => r.stableId),
    removed: snapRows.filter((r) => !now.has(r.stableId)).map((r) => r.stableId),
    changed: diffRows(rows, snapRows),
  };
}
