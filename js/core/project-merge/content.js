import { isPositionKey } from '../point-annotations.js';
import { highestAllocatedSheet } from '../worksheet-sheets.js';
import { sameContentValue, validateCandidate } from './validate.js';

const ABSENT = Symbol('absent');
const POSITIONAL_MAPS = new Map([
  ['model-data-generator', new Set([JSON.stringify(['betas'])])],
]);
const MIXED_ANNOTATION_MODULES = new Set(['control-chart', 'attribute-control-chart']);

/** @typedef {'local'|'remote'} Choice */
/** @typedef {{base:any, local:any, remote:any}} Sides */
/** @typedef {Sides & {id:string, paths:string[][], invariant?:string, error?:Error, choice?:Choice}} Conflict */
/** @typedef {Sides & {path:string[], value:any}} Change */
/** @typedef {{moduleId:string, Model:any, base:Record<string, any>, local:Record<string, any>, remote:Record<string, any>,
 *            context?:any, choices?:Map<string, Choice>, reviewPaths?:string[][]}} MergeInput */

const get = (record, key) => Object.hasOwn(record, key) ? record[key] : ABSENT;
const exposed = value => value === ABSENT ? undefined : value;
const sidesAt = ({ base, local, remote }, key) => ({ base: get(base, key), local: get(local, key), remote: get(remote, key) });
const same = (a, b) => a === ABSENT || b === ABSENT ? a === b : sameContentValue(a, b);
const recordValue = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const ownEntries = value => new Map(Object.entries(value));

function put(entries, key, value) {
  if (value === ABSENT) entries.delete(key);
  else entries.set(key, value);
}

function conflictId(paths, invariant) {
  return JSON.stringify(invariant === undefined ? paths : [paths, invariant]);
}

/** @returns {Choice|undefined} */
function chosen(choices, id) {
  const choice = choices.get(id);
  return choice === 'local' || choice === 'remote' ? choice : undefined;
}

function mergeUnit({ base, local, remote }, path, state) {
  const localChanged = !same(local, base);
  const remoteChanged = !same(remote, base);
  if (!localChanged && !remoteChanged) return remote;

  const values = { base: exposed(base), local: exposed(local), remote: exposed(remote) };
  const needsReview = localChanged && state.reviewPaths.some(unit =>
    path.every((segment, i) => i >= unit.length || segment === unit[i]));
  let value = remote;
  if (!remoteChanged && !needsReview) value = local;
  else if (localChanged && !same(local, remote)) {
    const paths = [path];
    const id = conflictId(paths);
    const choice = state.preferred ?? chosen(state.choices, id);
    state.conflicts.push({ id, paths, ...values, ...(choice && { choice }) });
    if (choice === undefined) return remote;
    if (choice === 'local') value = local;
  }
  state.changes.push({ path, ...values, value: exposed(value) });
  return value;
}

function sheetIds(sheets) {
  if (!Array.isArray(sheets)) return null;
  const ids = Array.from(sheets, sheet => sheet && Object.hasOwn(sheet, 'id') ? sheet.id : undefined);
  if (ids.length !== new Set(ids).size || !ids.every(id => typeof id === 'string' && id.trim() !== '')) {
    return null;
  }
  return ids;
}

function mergeSheets(sides, path, state) {
  const ids = sheetIds(sides.base);
  if (ids === null || !same(ids, sheetIds(sides.local)) || !same(ids, sheetIds(sides.remote))) {
    return mergeUnit(sides, path, state);
  }
  return ids.map((id, index) => mergeUnit(sidesAt(sides, index), [...path, id], state));
}

function childSpecs(spec, { base, local, remote }, path, moduleId) {
  if (![base, local, remote].every(recordValue)) return null;
  switch (spec.kind) {
    case 'object': {
      const key = spec.variantKey;
      if (key !== undefined && (!same(get(base, key), get(local, key)) || !same(get(base, key), get(remote, key)))) {
        return null;
      }
      return Object.entries(spec.shape);
    }
    case 'record':
      return spec.keys.map(key => [key, spec.value]);
    case 'map': {
      if (spec.key.kind === 'number' || POSITIONAL_MAPS.get(moduleId)?.has(JSON.stringify(path))) return null;
      const keys = new Set([...Object.keys(remote), ...Object.keys(local), ...Object.keys(base)]);
      // A point can be stored under either its position or its worksheet row ID.
      if (path.length === 1 && path[0] === 'annotations' && MIXED_ANNOTATION_MODULES.has(moduleId)
        && Array.from(keys).some(isPositionKey)) return null;
      return Array.from(keys).sort().map(key => [key, spec.value]);
    }
    default:
      return null;
  }
}

function mergeField(spec, sides, path, state) {
  if (state.moduleId === 'worksheet' && path.length === 1) {
    if (path[0] === 'sheets') return mergeSheets(sides, path, state);
    if (path[0] === 'sheetCounter') {
      const { base, local, remote } = sides;
      const counters = [base, local, remote];
      // The allocator must remember IDs from both versions of the collection.
      if (counters.every(counter => Number.isSafeInteger(counter) && counter >= 0)) {
        const value = Math.max(...counters, state.allocatedSheetId);
        if (local !== base || value !== remote) state.changes.push({ path, base, local, remote, value });
        return value;
      }
    }
  }
  const children = childSpecs(spec, sides, path, state.moduleId);
  if (children === null) return mergeUnit(sides, path, state);
  const entries = ownEntries(sides.remote);
  for (const [key, childSpec] of children) {
    put(entries, key, mergeField(childSpec, sidesAt(sides, key), [...path, key], state));
  }
  return Object.fromEntries(entries);
}

function rootValues(input, roots) {
  return Object.fromEntries(roots.filter(key => Object.hasOwn(input, key)).map(key => [key, input[key]]));
}

function validationGroup(input, failure, groups) {
  const roots = new Set(failure.paths.map(path => path[0]));
  const overlapping = groups.filter(group => group.paths.some(([key]) => roots.has(key)));
  for (const group of overlapping) for (const [key] of group.paths) roots.add(key);

  const keys = Array.from(roots).sort();
  const paths = keys.map(key => [key]);
  const source = overlapping.find(group => group.invariant !== undefined) ?? failure;
  const invariant = source.invariant;
  const id = conflictId(paths, invariant);
  const choice = chosen(input.choices, id);
  const group = {
    id, paths, base: rootValues(input.base, keys), local: rootValues(input.local, keys),
    remote: rootValues(input.remote, keys), ...(invariant !== undefined && { invariant }),
    ...(choice && { choice }), error: source.error,
  };
  return { group, overlapping };
}

function resolveValidation(input, candidate, state) {
  const groups = [];
  const covered = new Set();
  let validation = validateCandidate(input.Model, Object.fromEntries(candidate), input.context);
  while (validation.ok === false && validation.paths.length > 0) {
    const { group, overlapping } = validationGroup(input, validation, groups);
    // A selected side may itself be invalid, or the loader may reject state
    // outside the content fields. Keep the error instead of retrying the pick.
    const repeated = overlapping.find(previous => previous.id === group.id);
    if (repeated) {
      if (repeated.invariant === validation.invariant) repeated.error = validation.error;
      break;
    }
    for (const previous of overlapping) groups.splice(groups.indexOf(previous), 1);
    groups.push(group);
    const picked = group[group.choice ?? 'remote'];
    for (const [key] of group.paths) {
      covered.add(key);
      put(candidate, key, get(picked, key));
    }
    validation = validateCandidate(input.Model, Object.fromEntries(candidate), input.context);
  }
  const conflicts = state.conflicts.filter(conflict => !covered.has(conflict.paths[0][0])).concat(groups);
  const changes = state.changes.filter(change => !covered.has(change.path[0]));
  for (const group of groups) {
    if (group.choice === undefined) continue;
    for (const path of group.paths) {
      const sides = sidesAt(group, path[0]);
      if (same(sides.local, sides.base) && same(sides.remote, sides.base)) continue;
      changes.push({
        path, base: exposed(sides.base), local: exposed(sides.local), remote: exposed(sides.remote),
        value: exposed(sides[group.choice]),
      });
    }
  }
  return {
    value: Object.fromEntries(candidate), changes, conflicts,
    valid: validation.ok && conflicts.every(conflict => conflict.choice !== undefined),
  };
}

/**
 * @param {MergeInput} input
 * @param {Choice} [preferred]
 */
function compareFields({ moduleId, Model, base, local, remote, choices, reviewPaths = [] }, preferred) {
  const sides = { base, local, remote };
  const candidate = ownEntries(remote);
  const allocatedSheetId = moduleId === 'worksheet'
    ? [base, local, remote].reduce((counter, stand) => highestAllocatedSheet(stand.sheets, counter), 0) : 0;
  /** @type {Conflict[]} */
  const conflicts = [];
  const state = { moduleId, choices, preferred, reviewPaths, allocatedSheetId, conflicts, changes: [] };
  for (const [key, spec] of Object.entries(Model.schema.fields)) {
    put(candidate, key, mergeField(spec, sidesAt(sides, key), [key], state));
  }
  return { candidate, state };
}

/**
 * Apply the later local content delta and identify composite units whose
 * local copy may still include edits that the previous resolution rejected.
 * The next comparison treats these units as choices and validates the draft.
 * @param {Omit<MergeInput, 'choices'|'context'|'reviewPaths'>} delta
 * @returns {{value: Record<string, any>, overlaps: string[][]}}
 */
export function applyContentDelta(delta) {
  const { candidate, state } = compareFields(delta, 'local');
  const overlaps = state.conflicts
    .filter(unit => [unit.base, unit.local, unit.remote].some(value => value !== null && typeof value === 'object'))
    .map(unit => unit.paths[0]);
  return { value: Object.fromEntries(candidate), overlaps };
}

/**
 * Compare canonical content by declared Model schema. Unresolved units use
 * their remote value for preview. Only valid, fully chosen results may commit.
 * Ordinary conflicts and changes carry actual unit values, using undefined
 * for absence. A validation group carries records of the affected root fields
 * and the Model error. Its side records omit absent fields.
 * @param {MergeInput} options
 * @returns {{value:Record<string, any>, conflicts:Conflict[], changes:Change[], valid:boolean}}
 */
export function mergeContent({ moduleId, Model, base, local, remote, context, choices = new Map(), reviewPaths }) {
  const { candidate, state } = compareFields({ moduleId, Model, base, local, remote, choices, reviewPaths });
  return resolveValidation({ base, local, remote, Model, context, choices }, candidate, state);
}
