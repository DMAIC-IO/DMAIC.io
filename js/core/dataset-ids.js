/**
 * D.Mike — Ids for datasets rows (core/dataset-ids.js)
 *
 * A `datasets` row carries an optional `id` that keys its series. Old projects
 * have rows without one; nothing is invented on read. The model assigns the
 * missing ids on the user's first write to the datasets field or to the chart
 * edits (a field spec with `seriesEdits: true`), in the same write — so one
 * undo takes edit and ids back together. See `core/model.js` (property setter).
 * Tables (`table()`, worksheet rows) carry row ids in `rowIds`; examples get them here.
 */
import { uid } from './uid.js';

/** @param {any} row @returns {boolean} does the row carry a usable id? */
const hasId = (row) => typeof row?.id === 'string' && row.id !== '';

/**
 * The rows with an id on every row.
 * @param {object[]} rows datasets rows
 * @param {() => string} [makeId] id source for a row without id (default `uid`)
 * @returns {object[]} `rows` itself when every row has an id, else a copy in
 *   which only the id-less rows are replaced by copies with `id: makeId()`
 */
export function withRowIds(rows, makeId = uid) {
  if (!Array.isArray(rows) || rows.every(hasId)) return rows;
  return rows.map((row) => (hasId(row) ? row : { ...row, id: makeId() }));
}

/**
 * Gives every table (`table()` field, also nested in lists, objects and maps)
 * without row ids one id per row. Changes `value` in place.
 * @param {any} spec field spec @param {any} value its plain JSON value
 * @returns {boolean} whether a table got ids
 */
function tablesWithRowIds(spec, value) {
  if (!spec || value === null || typeof value !== 'object') return false;
  switch (spec.kind) {
    case 'table': {
      if (Array.isArray(value.rowIds) || !Number.isInteger(value.rowCount)) return false;
      value.rowIds = Array.from({ length: value.rowCount }, () => uid());
      return true;
    }
    case 'list': return Array.isArray(value) && value.map((v) => tablesWithRowIds(spec.item, v)).some(Boolean);
    case 'record': case 'map': return Object.values(value).map((v) => tablesWithRowIds(spec.value, v)).some(Boolean);
    case 'object': return Object.entries(spec.shape ?? {}).map(([k, s]) => tablesWithRowIds(s, value[k])).some(Boolean);
    default: return false;
  }
}

/** @param {any} spec @returns {boolean} does the spec hold a `table()` somewhere? */
function holdsTable(spec) {
  switch (spec?.kind) {
    case 'table': return true;
    case 'list': return holdsTable(spec.item);
    case 'record': case 'map': return holdsTable(spec.value);
    case 'object': return Object.values(spec.shape ?? {}).some(holdsTable);
    default: return false;
  }
}

/**
 * A module state with ids on its `datasets` rows and on the rows of its tables
 * (`table()`, worksheet sheets), for content the user creates
 * in one action (loading an example, a chart-suggestion prefill). The state is
 * loaded through `Model` first, so rows an old form builds in a migration get
 * their ids too. A datasets field still at its default stays id-less (no content). Opening
 * or importing a stored project never calls this (heal-on-read).
 * @param {{ fromJSON(json: object, opts?: object): any, schema?: { fields?: Record<string, any> }, new(): any }} Model
 *   module model class (core/model.js `defineModel`)
 * @param {object} state the state as the action would store it (any version)
 * @param {object} [context] model context (core/model.js `activeContext`)
 * @returns {object} the current-version state with row ids, or `state` itself when the
 *   model has no `datasets` or table field, nothing needs an id, or the state does not load
 */
export function stateWithRowIds(Model, state, context) {
  const fields = Model?.schema?.fields ?? {};
  const names = Object.keys(fields).filter((k) => fields[k]?.kind === 'datasets');
  const tables = Object.keys(fields).filter((k) => holdsTable(fields[k]));
  if ((names.length === 0 && tables.length === 0) || !state || typeof state !== 'object') return state;
  let json;
  try {
    json = Model.fromJSON(state, context ? { context } : undefined).toJSON();
  } catch {
    return state;
  }
  const fresh = new Model().toJSON();
  let changed = false;
  for (const k of names) {
    if (JSON.stringify(json[k]) === JSON.stringify(fresh[k])) continue;
    const rows = withRowIds(json[k]);
    if (rows !== json[k]) { json[k] = rows; changed = true; }
  }
  for (const k of tables) if (tablesWithRowIds(fields[k], json[k])) changed = true;
  return changed ? json : state;
}
