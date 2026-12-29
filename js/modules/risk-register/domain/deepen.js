/**
 * D.Mike — Risk register: a closer look at one risk in another module.
 *
 * Pure. The entry of a risk is found by the marker the register keeps, else by
 * the same name; an existing one is never changed. Else the stack adds it, and
 * the module first if the project has none. Ratings are not taken over: the
 * scales differ, and a guess would look like a rating.
 */
import { claimedEntries, findEntry, markStep } from './handover.js';

/**
 * @typedef {import('./handover.js').Risk} Risk
 * @typedef {import('./handover.js').Handover} Handover
 * @typedef {import('./handover.js').Op} Op
 * @typedef {import('./handover.js').Ref} Ref
 * @typedef {'fmea'|'stakeholder-analysis'} Target
 */

/** The list of entries and the name of an entry per target. */
export const TARGETS = Object.freeze({
  fmea: Object.freeze({ field: 'risks', nameKey: 'failureMode' }),
  'stakeholder-analysis': Object.freeze({ field: 'stakeholders', nameKey: 'name' }),
});

/**
 * The entry of a risk in the target module and whether its marker is missing.
 * @param {{ riskId: string, target: Target, name: string, risks: ReadonlyArray<Risk>, handovers: ReadonlyArray<Handover>,
 *   lists: ReadonlyArray<{ instanceId: string, entries: ReadonlyArray<{ id: string }> }> }} opts `name`: name of the entry
 * @returns {{ instanceId: string, entryId: string, mark: boolean }|null}
 */
export function existingEntry({ riskId, target, name, risks, handovers, lists }) {
  const claimed = claimedEntries(handovers, risks, target);
  const found = findEntry({
    riskId, target, handovers, lists, claimed,
    matches: (entry) => String(/** @type {any} */ (entry)[TARGETS[target].nameKey] ?? '').trim() === name,
  });
  return found && { instanceId: found.instanceId, entryId: found.entry.id, mark: found.marker === null };
}

/**
 * The stack that adds the entry with its marker.
 * @param {{ risk: Risk, target: Target, name: string, instanceId: string|null, registerId: string }} opts
 *   `instanceId`: where to add it, null for a new instance
 * @returns {Op[]}
 */
export function deepenStack({ risk, target, name, instanceId, registerId }) {
  /** @type {Ref} */
  const instance = instanceId ?? { $from: 'module', path: 'instanceId' };
  /** @type {Ref} */
  const entryId = { $from: 'entry', path: 'value' };
  const measure = risk.measure.trim();
  /** @type {Op[]} */
  const stack = instanceId === null ? [{ op: 'module.add', id: 'module', module: target }] : [];
  /** @param {string} method @param {object} args @param {string} [id] */
  const call = (method, args, id) => stack.push({ op: 'instance.call', ...(id ? { id } : {}), module: target, instance, method, args: [args] });
  if (target === 'fmea') {
    call('addRisk', {}, 'entry');
    call('setRiskValue', { riskId: entryId, field: 'failureMode', value: name });
    if (measure !== '') {
      const actionId = { $from: 'action', path: 'value' };
      call('addRiskAction', { riskId: entryId }, 'action');
      call('setActionValue', { riskId: entryId, actionId, field: 'text', value: measure });
      if (risk.owner.trim() !== '') call('setActionValue', { riskId: entryId, actionId, field: 'resp', value: risk.owner.trim() });
    }
  } else {
    call('addStakeholder', { name, ...(measure !== '' ? { notes: measure } : {}) }, 'entry');
  }
  stack.push(markStep(registerId, { riskId: risk.id, target, instanceId: instance, entryId, text: name }));
  return stack;
}
