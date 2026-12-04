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
 * @param {TableServices} services
 * @param {import('./link-meta.js').LinkRef} ref
 * @returns {Promise<TableResult>} `descriptor` is null when the table has no result or fails
 * @throws {Error} when the table cannot be evaluated now (code not loaded, unknown table); the result is then unknown
 */
export async function evaluateTable({ stateManager, moduleRegistry, moduleResources, instances, i18n }, ref) {
  const source = instances.list().find((e) => e.instanceId === ref.source);
  if (!source) throw new Error(`unknown_instance: ${ref.source}`);
  const build = (await moduleRegistry.loadTables(source.moduleId))?.[ref.table];
  if (typeof build !== 'function') throw new Error(`unknown_table: ${source.moduleId}.${ref.table}`);
  await Promise.all([i18n.loadLanguage(ref.lang), moduleResources.loadTexts(source.moduleId, ref.lang)]);
  const t = i18n.tf(`modules.${source.moduleId}`, ref.lang);
  const src = createSource(stateManager);

  for (;;) {
    const reads = new Set([ref.source]);
    let failure = null;
    const descriptor = await instances.withModel(ref.source, (model) => {
      // The hook also sees what the instances read in turn.
      const previous = setTouchHook((key) => { reads.add(key); previous?.(key); });
      try {
        const out = build({ model, d: derivedReader(model, src, t), src, t, params: ref.params });
        return out ? checkTableDescriptor(out) : null;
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
    if (failure) console.warn(`[table-link] ${source.moduleId}.${ref.table} failed`, failure);
    return {
      descriptor, reads,
      sourceTitle: source.title || t('name'),
      yesNo: [t('common.tableExport.yes'), t('common.tableExport.no')],
    };
  }
}
