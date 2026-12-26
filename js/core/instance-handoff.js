/**
 * D.Mike — Übergabe an eine Instanz eines anderen Moduls (instance-handoff.js)
 *
 * A tool fills an instance of another module, or adds one in its own phase
 * (`fillInstance`), through the stack every module writes with.
 *
 * Rein: kein DOM, kein `window`.
 */
import { userError } from './user-error.js';

/**
 * Die Phase, in der eine Instanz registriert ist.
 * @param {object} stateManager der StateManager aus `module._context`
 * @param {string} instanceId die eigene Instanz-id
 * @returns {string} die Phasen-id, `'data'`, wenn die Instanz nirgends steht
 */
export function findOwnPhase(stateManager, instanceId) {
  for (const p of Object.keys(stateManager.get('phases') || {})) {
    const items = stateManager.get(`phases.${p}`) ?? [];
    if (items.some(i => i.instanceId === instanceId)) return p;
  }
  return 'data';
}

/**
 * The first instance of a module in the phase of the caller.
 * @param {{ stateManager: object, instances: import('./instances.js').ModuleInstances, instanceId: string }} services
 *   context (`this._ui.services`) of the calling instance
 * @param {string} moduleId the module looked for
 * @returns {string|null} its instance id, or null without one there
 */
export function findInOwnPhase(services, moduleId) {
  const phase = findOwnPhase(services.stateManager, services.instanceId);
  return services.instances.list({ modules: [moduleId] }).find((i) => i.phase === phase)?.instanceId ?? null;
}

/**
 * Fill an instance of another module: `instanceId`, or without one a new
 * instance in the phase of the caller. One quiet stack, so either all of it is
 * written or nothing, and the view stays: showing the target is up to the
 * caller, once this has succeeded.
 * @param {{ stateManager: object, instances: import('./instances.js').ModuleInstances, instanceId: string }} services
 *   context (`this._ui.services`) of the calling instance
 * @param {{ moduleId: string, instanceId?: string|null, values: Record<string, any> }} target
 *   the module, its instance and the values as `instance.set` takes them
 * @param {{ failed: string, notSaved: string }} texts translated messages:
 *   nothing was changed, or written but the project could not be saved
 * @returns {Promise<{ instanceId: string, moduleId: string }>} the filled instance
 * @throws {Error} a `userError` with one of the texts
 */
export async function fillInstance(services, { moduleId, instanceId = null, values }, texts) {
  const stack = instanceId === null ? [
    { op: 'module.add', id: 'target', module: moduleId, phase: findOwnPhase(services.stateManager, services.instanceId) },
    { op: 'instance.set', module: moduleId, instance: { $from: 'target', path: 'instanceId' }, values },
  ] : [{ op: 'instance.set', module: moduleId, instance: instanceId, values }];
  let res;
  let cause;
  try {
    res = /** @type {any} */ (await services.instances.interact(/** @type {any} */ (stack), { quiet: true }));
  } catch (err) {
    cause = err;
  }
  const filled = instanceId ?? res?.results?.[0]?.result?.instanceId;
  if (res?.ok === true && filled) return { instanceId: filled, moduleId };
  console.warn(`[instance-handoff] filling ${moduleId} failed`, cause ?? res);
  // With `flush_failed` the stack ran, only saving the project failed: nothing is taken back.
  throw userError(res?.error === 'flush_failed' ? texts.notSaved : texts.failed, { cause: cause ?? res });
}
