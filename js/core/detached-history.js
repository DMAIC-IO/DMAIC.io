/**
 * D.Mike — undo steps of writes into an instance that is not open (detached-history.js)
 *
 * Another module or an API client may change an instance without mounting it:
 * its saved state is loaded, changed and saved (`core/instances.js`). The
 * commands of a model with inverse history report how to take them back; these
 * lists are kept here, tied to the saved state they lead back from. When the
 * instance is mounted from exactly that state, its history takes them over.
 * For a model with snapshot history the saved states between the writes are
 * kept instead (`rememberDetachedState`).
 *
 * A state saved by anybody else (a remote change, a rollback, a reload) is
 * another object, has no steps, and so never gets ones that do not fit it.
 * Nothing is persisted; the steps go with the state object.
 *
 * Pure: no DOM, no storage.
 */

/** Steps kept per state; `ModuleHistory` keeps as many. */
const MAX_STEPS = 50;

/**
 * @typedef {{ base: object, undo: object[][] }} Chain `undo`: per step the
 *   commands that take it back, oldest step first; `base` marks the state the
 *   first step started from
 * @typedef {{ base: object, states: object[] }} StateChain `states`: the saved
 *   state each step started from, oldest first
 */

/** @type {WeakMap<object, Chain>} saved state → steps leading back from it */
const chains = new WeakMap();
/** @type {WeakMap<object, StateChain>} saved state → the states before it */
const stateChains = new WeakMap();
/** @type {WeakMap<object, object>} saved state → its mark; keeps no state alive */
const marks = new WeakMap();
/** @type {Map<string, boolean>} instances with an open group → does it have a step already? */
const groups = new Map();

/** @param {object|null} state @returns {object} */
function markOf(state) {
  if (state === null) return {};
  let mark = marks.get(state);
  if (!mark) marks.set(state, mark = {});
  return mark;
}

/**
 * A write into an instance that is not mounted has been saved.
 * @param {string} instanceId
 * @param {object|null} before the saved state it started from
 * @param {object|null} after the state saved now
 * @param {object[]|null} inverses the inverse commands in the order they were
 *   recorded; empty when no content changed, `null` when content changed
 *   without them: then nothing leads back from the new state
 * @returns {void}
 */
export function rememberDetachedWrite(instanceId, before, after, inverses) {
  if (after === null || inverses === null) return;
  const known = before === null ? undefined : chains.get(before);
  const steps = known?.undo ?? [];
  const base = known?.base ?? markOf(before);
  if (inverses.length === 0) {
    chains.set(after, { base, undo: steps });
    return;
  }
  const undo = [...inverses].reverse();
  const joins = groups.get(instanceId) === true && steps.length > 0;
  if (groups.has(instanceId)) groups.set(instanceId, true);
  const next = joins ? [...steps.slice(0, -1), [...undo, ...steps[steps.length - 1]]] : [...steps, undo];
  chains.set(after, { base, undo: next.slice(-MAX_STEPS) });
}

/**
 * The steps leading back from a saved state; they are handed out once.
 * @param {object|null} state
 * @returns {Chain|null}
 */
export function takeDetachedSteps(state) {
  const chain = state === null ? undefined : chains.get(state);
  if (!chain) return null;
  chains.delete(/** @type {object} */ (state));
  return chain;
}

/**
 * A write into an instance with snapshot history that is not mounted has been
 * saved. Whether it changed anything is for the history to see.
 * @param {string} instanceId
 * @param {object|null} before the saved state it started from
 * @param {object|null} after the state saved now
 * @returns {void}
 */
export function rememberDetachedState(instanceId, before, after) {
  if (before === null || after === null) return;
  const known = stateChains.get(before);
  const states = known?.states ?? [];
  const joins = groups.get(instanceId) === true && states.length > 0;
  if (groups.has(instanceId)) groups.set(instanceId, true);
  stateChains.set(after, { base: known?.base ?? markOf(before), states: joins ? states : [...states, before].slice(-MAX_STEPS) });
}

/**
 * The saved states the steps up to this one started from; they are handed out once.
 * @param {object|null} state
 * @returns {StateChain|null}
 */
export function takeDetachedStates(state) {
  const chain = state === null ? undefined : stateChains.get(state);
  if (!chain) return null;
  stateChains.delete(/** @type {object} */ (state));
  return chain;
}

/** Do the steps start from this state? @param {Chain|StateChain|null} chain @param {object|null} state @returns {boolean} */
export const startsFrom = (chain, state) => chain !== null && state !== null && marks.get(state) === chain.base;

/** Writes into the instance are one step until `endDetachedGroup`. @param {string} instanceId @returns {void} */
export function beginDetachedGroup(instanceId) { if (!groups.has(instanceId)) groups.set(instanceId, false); }

/** @param {string} instanceId @returns {void} */
export function endDetachedGroup(instanceId) { groups.delete(instanceId); }

/** Has the open group of the instance a step already? @param {string} instanceId @returns {boolean} */
export const detachedGroupStarted = (instanceId) => groups.get(instanceId) === true;
