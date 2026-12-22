/**
 * Point annotations for control charts: one entry per point with a comment, an
 * exclusion flag, a date and a user name. Pure helpers shared by the
 * control-chart modules and the control plan.
 *
 * An entry is stored under a key: a key of digits is a position (the point
 * index, how older versions stored every entry, which keeps working as
 * before); any other key is the id of a worksheet row (`rowIds`), so the entry
 * follows that row. `rows` below are the row ids behind the plotted values,
 * `null` when the sheet has no row ids; `n` is the number of values per point.
 */
import { object, text, boolean, cloneJSON } from './model.js';
import { requireForm } from './validate.js';

/** @typedef {{ comment: string, excluded: boolean, date: string, user: string }} Annotation */

/**
 * Schema of one annotation entry.
 * @returns {object} model schema spec for `{ comment, excluded, date, user }`
 */
export function annotationEntry() {
  return object({ comment: text(), excluded: boolean(), date: text(), user: text() });
}

/**
 * Merge a patch into an annotation entry. An entry without any content
 * (no comment, not excluded, no date, no user) is removed.
 * @param {{comment:string,excluded:boolean,date:string,user:string}|undefined} prev
 * @param {Partial<{comment:string,excluded:boolean,date:string,user:string}>} patch
 * @returns {{comment:string,excluded:boolean,date:string,user:string}|null} merged entry, null = remove
 */
export function mergeAnnotation(prev, patch) {
  const next = { comment: '', excluded: false, date: '', user: '', ...(prev || {}) };
  // An explicit undefined (optional command param) must not overwrite a stored value.
  for (const [k, v] of Object.entries(patch || {})) {
    if (v !== undefined) next[k] = v;
  }
  const empty = !next.comment && !next.excluded && !next.date && !next.user;
  return empty ? null : next;
}

/**
 * An entry counts as acknowledged when it carries a non-blank comment.
 * @param {{comment?:string}|undefined} entry
 * @returns {boolean}
 */
export function isAcknowledged(entry) {
  return !!(entry && typeof entry.comment === 'string' && entry.comment.trim() !== '');
}

/**
 * Build the signal log: one entry per signalling point.
 * @param {{index:number, ruleId:number}[]} violations
 * @param {Record<string, {comment:string,excluded:boolean,date:string,user:string}>} annotations
 * @param {number} pointCount points with `index >= pointCount` are dropped
 * @returns {{index:number, rules:number[], comment:string, date:string, user:string, excluded:boolean, acknowledged:boolean}[]}
 */
export function signalLogOf(violations, annotations, pointCount) {
  const byIndex = new Map();
  for (const { index, ruleId } of violations || []) {
    if (index >= pointCount) continue;
    if (!byIndex.has(index)) byIndex.set(index, new Set());
    byIndex.get(index).add(ruleId);
  }
  return [...byIndex.keys()].sort((a, b) => a - b).map((index) => {
    const a = (annotations || {})[index];
    return {
      index,
      rules: [...byIndex.get(index)].sort((x, y) => x - y),
      comment: a?.comment || '',
      date: a?.date || '',
      user: a?.user || '',
      excluded: !!a?.excluded,
      acknowledged: isAcknowledged(a),
    };
  });
}

/**
 * The user name from the settings.
 * @param {{get:(path:string)=>*}|null|undefined} stateManager
 * @returns {string} trimmed name, '' when unset
 */
export function userNameOf(stateManager) {
  const v = stateManager?.get?.('settings.userName');
  return typeof v === 'string' ? v.trim() : '';
}

/**
 * Is this annotation key a position (digits only)? Every other key is a row id.
 * @param {string} key @returns {boolean}
 */
export function isPositionKey(key) {
  return /^\d+$/.test(key);
}

/**
 * Where the stored annotations apply. Row keys first, in the order of their
 * rows (so in a subgroup the earliest row wins); a row that is gone or holds
 * no number shows nothing. Position keys fill the points no row key took.
 * @param {Record<string, Annotation>} stored
 * @param {Array<string|null>|null} rows row id per plotted value, `null` without row ids
 * @param {number} [n] values per point (subgroup size)
 * @returns {{ byPoint: Record<string, Annotation>, keyAt: Record<string, string> }}
 *   point index → annotation, point index → its stored key
 */
export function resolveAnnotations(stored, rows, n = 1) {
  const size = n > 1 ? n : 1;
  /** @type {Record<string, Annotation>} */ const byPoint = {};
  /** @type {Record<string, string>} */ const keyAt = {};
  const keys = Object.keys(stored ?? {});
  if (rows) {
    /** @type {Map<string, number>} */ const at = new Map();
    rows.forEach((id, i) => { if (id) at.set(id, i); });
    const anchored = keys.filter((k) => !isPositionKey(k) && at.has(k))
      .sort((a, b) => /** @type {number} */ (at.get(a)) - /** @type {number} */ (at.get(b)));
    for (const k of anchored) {
      const p = Math.floor(/** @type {number} */ (at.get(k)) / size);
      if (!Object.hasOwn(byPoint, p)) { byPoint[p] = stored[k]; keyAt[p] = k; }
    }
  }
  for (const k of keys) {
    if (!isPositionKey(k)) continue;
    const p = Number(k);
    if (!Object.hasOwn(byPoint, p)) { byPoint[p] = stored[k]; keyAt[p] = k; }
  }
  return { byPoint, keyAt };
}

/**
 * The row key a write to a point uses: the key of the row-anchored annotation
 * shown there, else the id of the point's first row; `null` without row ids.
 * @param {Record<string, Annotation>} stored
 * @param {Array<string|null>|null} rows row id per plotted value
 * @param {number} index point, from 0
 * @param {number} [n] values per point (subgroup size)
 * @returns {string|null}
 */
export function rowOfPointIn(stored, rows, index, n = 1) {
  if (!rows) return null;
  const key = resolveAnnotations(stored, rows, n).keyAt[index];
  if (key !== undefined && !isPositionKey(key)) return key;
  return rows[index * (n > 1 ? n : 1)] ?? null;
}

/**
 * The stored key of the annotation shown at a point, as a writer sees it: the
 * row key when stored, else the position key when stored, else `null`.
 * @param {Record<string, Annotation>} stored
 * @param {number} index point, from 0
 * @param {string|null} row row key of the point (`rowOfPointIn`)
 * @returns {string|null}
 */
export function storedKeyAt(stored, index, row) {
  if (row !== null && Object.hasOwn(stored, row)) return row;
  return Object.hasOwn(stored, String(index)) ? String(index) : null;
}

/**
 * The stored entries after setting or removing one, as a copy. With `row` the
 * entry is stored under the row id and replaces the position entry it shows,
 * so an old entry follows its row from its next write on.
 * @param {Record<string, Annotation>} stored
 * @param {number} index point, from 0
 * @param {Annotation|null} annotation `null` removes it
 * @param {string|null} row row key of the point (`rowOfPointIn`), `null` without row ids
 * @returns {Record<string, Annotation>}
 */
export function replaceAnnotation(stored, index, annotation, row) {
  const own = cloneJSON(stored);
  const prev = storedKeyAt(own, index, row);
  if (prev !== null) delete own[prev];
  if (annotation) own[row ?? String(index)] = annotation;
  return own;
}

/**
 * The key a command writes under. A row of digits would read as a position and
 * is rejected. With row ids a named row must be the row `points[index].row`
 * reports (another row of the same subgroup would be stored but stay hidden);
 * without a named row the point's row is used. Without row ids the write is
 * positional, which is rejected once the set holds row entries (a position
 * entry could hide behind them).
 * @param {Record<string, Annotation>} stored
 * @param {Array<string|null>|null} rows row id per plotted value
 * @param {number} index point, from 0
 * @param {string|undefined} row the row the caller named
 * @param {number} [n] values per point (subgroup size)
 * @returns {string|null}
 * @throws {Error} with `param: 'row'` when the row does not fit the point
 */
export function requireRowKey(stored, rows, index, row, n = 1) {
  const expected = rowOfPointIn(stored, rows, index, n);
  if (row !== undefined) {
    requireForm('row', row, row !== '' && !isPositionKey(row), 'a worksheet row id as read() reports it in points[index].row');
    if (rows) requireForm('row', row, row === expected, `the row of point ${index} as read() reports it in points[index].row: ${expected}`);
    return row;
  }
  if (expected !== null) return expected;
  requireForm('row', row, Object.keys(stored).every(isPositionKey),
    "the row of the point as read() reports it in points[index].row or signalLog[].row (this chart's annotations follow worksheet rows)");
  return null;
}
