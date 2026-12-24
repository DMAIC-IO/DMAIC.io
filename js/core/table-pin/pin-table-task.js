/**
 * D.Mike — Core task "pin table" (table-pin/pin-table-task.js)
 *
 * Checks a table and the chosen value against the table evaluated just now,
 * the way the tile will evaluate it, and returns the pin. Writes nothing.
 */
import { asyncTask } from '../async-task.js';
import { userError } from '../user-error.js';
import { evaluateTable } from '../table-link/evaluate.js';
import { createPin } from './pins.js';

/**
 * @typedef {{ sourceInstanceId: string, link: import('../table-link/linkable.js').TableLink, lang: string,
 *   choice: import('./pins.js').ValueChoice|null }} PinTableArgs
 */

/**
 * @param {import('../table-link/evaluate.js').TableServices} services
 * @returns {import('../async-task.js').AsyncTaskDef}
 */
export function createPinTableTask(services) {
  const { i18n } = services;
  return asyncTask({
    /**
     * @param {PinTableArgs} args
     * @returns {Promise<import('./pins.js').Pin>}
     */
    async run({ sourceInstanceId, link, lang, choice }) {
      const ref = { id: '', source: sourceInstanceId, table: link.table, params: link.params ?? {}, lang };
      const { descriptor, sourceTitle } = await evaluateTable(services, ref);
      if (!descriptor) throw userError(i18n.t('common.tableExport.empty'));
      const pin = createPin({ source: sourceInstanceId, link, lang, title: sourceTitle, descriptor, choice });
      if (!pin) throw userError(i18n.t('common.tableExport.pin.gone'));
      return pin;
    },
  });
}
