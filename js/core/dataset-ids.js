/**
 * D.Mike — Ids for datasets rows (core/dataset-ids.js)
 *
 * A `datasets` row carries an optional `id` that keys its series. Old projects
 * have rows without one; nothing is invented on read. The model assigns the
 * missing ids on the user's first write to the datasets field or to the chart
 * edits (a field spec with `seriesEdits: true`), in the same write — so one
 * undo takes edit and ids back together. See `core/model.js` (property setter).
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
 * A module state with ids on its `datasets` rows, for content the user creates
 * in one action (loading an example, a chart-suggestion prefill). The state is
 * loaded through `Model` first, so rows an old form builds in a migration get
 * their ids too. A field still at its default stays id-less (no content). Opening
 * or importing a stored project never calls this (heal-on-read).
 * @param {{ fromJSON(json: object, opts?: object): any, schema?: { fields?: Record<string, any> }, new(): any }} Model
 *   module model class (core/model.js `defineModel`)
 * @param {object} state the state as the action would store it (any version)
 * @param {object} [context] model context (core/model.js `activeContext`)
 * @returns {object} the current-version state with row ids, or `state` itself when the
 *   model has no `datasets` field, nothing needs an id, or the state does not load
 */
export function stateWithRowIds(Model, state, context) {
  const fields = Model?.schema?.fields ?? {};
  const names = Object.keys(fields).filter((k) => fields[k]?.kind === 'datasets');
  if (names.length === 0 || !state || typeof state !== 'object') return state;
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
  return changed ? json : state;
}
