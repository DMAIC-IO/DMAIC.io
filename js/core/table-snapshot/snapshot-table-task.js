/**
 * D.Mike — Core task "snapshot table" (table-snapshot/snapshot-table-task.js)
 *
 * Evaluates a table as it is now in the language asked for, for remembering
 * it as well as for comparing it with a remembered state. Writes nothing.
 */
import { asyncTask } from '../async-task.js';
import { userError } from '../user-error.js';
import { evaluateTable } from '../table-link/evaluate.js';

/**
 * @param {import('../table-link/evaluate.js').TableServices} services
 * @returns {import('../async-task.js').AsyncTaskDef}
 */
export function createSnapshotTableTask(services) {
  return asyncTask({
    /**
     * @param {{ sourceInstanceId: string, link: import('../table-link/linkable.js').TableLink, lang: string }} args
     * @returns {Promise<import('../table-export/descriptor.js').TableDescriptor>}
     */
    async run({ sourceInstanceId, link, lang }) {
      const { descriptor } = await evaluateTable(services, {
        id: '', source: sourceInstanceId, table: link.table, params: link.params ?? {}, lang,
      });
      if (!descriptor?.rows.length) throw userError(services.i18n.t('common.tableExport.snapshot.noResult'));
      return descriptor;
    },
  });
}
