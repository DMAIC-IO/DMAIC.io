/**
 * Point annotations for control charts: one entry per data point index with a
 * comment, an exclusion flag, a date and a user name. Pure helpers shared by
 * the control-chart modules and the control plan.
 */
import { object, text, boolean } from './model.js';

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
 * Local calendar date as ISO string.
 * @param {Date} [now]
 * @returns {string} 'YYYY-MM-DD'
 */
export function todayIso(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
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
