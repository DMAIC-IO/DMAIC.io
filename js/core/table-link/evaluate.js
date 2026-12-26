/**
 * D.Mike — Evaluate a linkable table without a view (table-link/evaluate.js)
 *
 * Runs a module's table function on the live model if the instance is mounted,
 * else on a detached one, in the language of the link.
 */
import { derivedReader } from '../derived.js';
import { createSource, setTouchHook } from '../source-reader.js';
import { checkTableDescriptor } from '../table-export/descriptor.js';

/**
 * @typedef {{ stateManager: any, moduleRegistry: any, moduleResources: any, instances: any, i18n: any }} TableServices
 * @typedef {{ descriptor: import('../table-export/descriptor.js').TableDescriptor|null, reads: Set<string>,
 *   sourceTitle: string, yesNo: [string, string] }} TableResult
 *   `reads`: the instances the table depends on, its source included
 */

/**
 * Run a function of a module's `domain/tables.js` on the model of an instance.
 * @param {TableServices} services
 * @param {{ source: string, lang: string }} ref
 * @param {string} name for the message in the console
 * @param {(moduleId: string) => Promise<(c: any) => any>} load the function to run
 * @returns {Promise<{ value: any, reads: Set<string>, sourceTitle: string, t: import('./linkable.js').TableContext['t'] }>}
 *   `value` is null when the function fails
 * @throws {Error} when it cannot run now (code not loaded, unknown instance)
 */
async function runOnModel({ stateManager, moduleResources, instances, i18n }, ref, name, load) {
  const source = instances.list().find((e) => e.instanceId === ref.source);
  if (!source) throw new Error(`unknown_instance: ${ref.source}`);
  const run = await load(source.moduleId);
  await Promise.all([i18n.loadLanguage(ref.lang), moduleResources.loadTexts(source.moduleId, ref.lang)]);
  const t = i18n.tf(`modules.${source.moduleId}`, ref.lang);
  const src = createSource(stateManager);

  for (;;) {
    const reads = new Set([ref.source]);
    let failure = null;
    const value = await instances.withModel(ref.source, (model) => {
      // The hook also sees what the instances read in turn.
      const previous = setTouchHook((key) => { reads.add(key); previous?.(key); });
      try {
        return run({ model, d: derivedReader(model, src, t), src, t });
      } catch (err) {
        failure = err;
        return null;
      } finally {
        setTouchHook(previous);
      }
    });
    // A module that was not loaded yet looked like missing data: load it and evaluate again.
    const present = new Set(instances.list().map((e) => e.instanceId));
    let loaded = false;
    for (const id of reads) if (present.has(id) && await src.ensureLoaded(id)) loaded = true;
    if (loaded) continue;
    if (failure) console.warn(`[table-link] ${source.moduleId}.${name} failed`, failure);
    return { value, reads, t, sourceTitle: source.title || t('name') };
  }
}

/**
 * @param {TableServices} services
 * @param {import('./link-meta.js').LinkRef} ref
 * @returns {Promise<TableResult>} `descriptor` is null when the table has no result or fails
 * @throws {Error} when the table cannot be evaluated now (code not loaded, unknown table); the result is then unknown
 */
export async function evaluateTable(services, ref) {
  const { value, reads, sourceTitle, t } = await runOnModel(services, ref, ref.table, async (moduleId) => {
    const build = (await services.moduleRegistry.loadTables(moduleId))?.[ref.table];
    if (typeof build !== 'function') throw new Error(`unknown_table: ${moduleId}.${ref.table}`);
    return (c) => {
      const out = build({ ...c, params: ref.params });
      return out ? checkTableDescriptor(out) : null;
    };
  });
  return { descriptor: value, reads, sourceTitle, yesNo: [t('common.tableExport.yes'), t('common.tableExport.no')] };
}

/**
 * What a table can be asked for now.
 * @param {TableServices} services
 * @param {{ source: string, table: string, lang: string }} ref
 * @returns {Promise<import('./linkable.js').TableSelection[]>} one without `params` for a table that depends on
 *   nothing the view shows; empty when there is nothing to choose yet
 * @throws {Error} when the module cannot be asked now
 */
export async function offeredSelections(services, ref) {
  const { value } = await runOnModel(services, ref, `selections.${ref.table}`, async (moduleId) => (
    (await services.moduleRegistry.loadTableSelections(moduleId))[ref.table] ?? (() => [{ params: {} }])));
  return value ?? [];
}
