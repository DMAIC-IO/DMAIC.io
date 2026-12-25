/**
 * D.Mike — Risk register: stacks to other modules, shared by the hand-overs.
 */
import { userError } from '../../../core/user-error.js';

/** @param {any} v @returns {any} a plain deep copy */
export const plain = (v) => JSON.parse(JSON.stringify(v));

/**
 * Messages of a hand-over: `failed` when nothing was changed, `notSaved` when
 * the stack ran and only saving the project failed.
 * @typedef {{ failed: string, notSaved?: string }} SendTexts
 */

/**
 * Send a stack; one that is not carried out or not saved ends the run with its message.
 * @param {any} instances @param {any[]} stack @param {string} where @param {SendTexts} texts
 * @returns {Promise<any[]>} the results of the steps
 */
export async function send(instances, stack, where, texts) {
  let res;
  let cause;
  try {
    res = await instances.interact(stack);
  } catch (err) {
    cause = err;
  }
  // The stack ran, only saving the project failed: nothing is taken back.
  if (res?.error === 'flush_failed' && texts.notSaved) {
    console.warn(`[risk-register] ${where}: not saved`, res);
    throw userError(texts.notSaved, { cause: res });
  }
  if (res?.ok !== true) {
    console.warn(`[risk-register] ${where} failed`, cause ?? res);
    throw userError(texts.failed, { cause: cause ?? res });
  }
  return res.results;
}

/**
 * The entries of every instance of a module, read in one stack.
 * @param {any} instances @param {string} module @param {string} field the list of entries
 * @param {string} where @param {SendTexts} texts
 * @returns {Promise<Array<{ instanceId: string, entries: any[] }>>} in project order
 */
export async function readEntries(instances, module, field, where, texts) {
  /** @type {string[]} */
  const ids = instances.list({ modules: [module] }).map((/** @type {any} */ i) => i.instanceId);
  if (ids.length === 0) return [];
  const results = await send(instances, ids.map((instance) => (
    { op: 'instance.call', module, instance, method: 'read', args: [{ fields: [field] }] })), where, { failed: texts.failed });
  return ids.map((instanceId, i) => {
    const entries = results[i]?.result?.value?.[field];
    if (!Array.isArray(entries)) {
      console.warn(`[risk-register] ${where}: no ${field} read`, instanceId, results[i]);
      throw userError(texts.failed);
    }
    return { instanceId, entries };
  });
}
