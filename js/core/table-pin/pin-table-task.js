/**
 * D.Mike — Core task "pin table" (table-pin/pin-table-task.js)
 *
 * Checks a table and the chosen value against the table evaluated just now,
 * the way the tile will evaluate it, and returns the pin. Writes nothing.
 */
import { asyncTask } from '../async-task.js';
import { userError } from '../user-error.js';
import { evaluateTable } from '../table-link/evaluate.js';
import { findSnapshot } from '../table-snapshot/snapshots.js';
import { createPin, findValue, translateValue } from './pins.js';

/**
 * @typedef {{ sourceInstanceId: string, link: import('../table-link/linkable.js').TableLink, lang: string,
 *   choice: import('./pins.js').ValueChoice|null, compare?: string }} PinTableArgs
 *   `compare`: id of the remembered state the tile compares with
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
    async run({ sourceInstanceId, link, lang, choice, compare }) {
      const evaluate = (/** @type {string} */ l) => evaluateTable(services, { id: '', source: sourceInstanceId, table: link.table, params: link.params ?? {}, lang: l });
      const { descriptor, sourceTitle } = await evaluate(lang);
      if (!descriptor) throw userError(i18n.t('common.tableExport.empty'));
      const pin = createPin({ source: sourceInstanceId, link, lang, title: sourceTitle, descriptor, choice });
      if (!pin) throw userError(i18n.t('common.tableExport.pin.gone'));
      if (!compare) return pin;

      // Row names can be translated texts: the pin takes the language of the state.
      const state = findSnapshot(services.stateManager, sourceInstanceId, link, compare);
      if (!state) throw userError(i18n.t('common.tableExport.snapshot.missing'));
      let { value } = pin;
      if (value && state.lang !== lang) {
        value = translateValue(value, descriptor, (await evaluate(state.lang)).descriptor);
        if (!value) throw userError(i18n.t('common.tableExport.pin.otherLanguage'));
      }
      if (value && 'problem' in findValue(state, value)) throw userError(i18n.t('common.tableExport.pin.notInState'));
      return { ...pin, lang: state.lang, value, compare: { id: state.id, date: state.date } };
    },
  });
}
