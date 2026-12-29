/**
 * D.Mike — Link a table from the interface (table-link/link-flow.js)
 *
 * Shared by the table menu and the directive `x-table-link`. Links go to a new
 * worksheet or to one that already holds links, never next to the user's data:
 * an update restarts the undo history of its worksheet.
 */
import { tableToWorksheet } from '../table-export/worksheet-flow.js';
import { linksIn } from './link-sync.js';
import { chartFields } from './chart-fields.js';

/** The core tasks that write tables; only one runs at a time. */
export const TABLE_TASKS = ['tableToWorksheet', 'linkTable'];

/**
 * @param {{ ui: any, title: string, link: import('./linkable.js').TableLink,
 *   choose: (opts: object) => Promise<object|null>, refocus: () => void, isGone: () => boolean }} opts
 * @returns {Promise<void>}
 */
export function linkTable({ ui, title, link, choose, refocus, isGone }) {
  return tableToWorksheet({
    ui, title, choose, refocus, isGone,
    task: 'linkTable',
    args: { link, lang: ui.i18n.getLanguage() },
    accepts: (id) => linksIn(ui.services.stateManager, id).length > 0,
  });
}

/**
 * Link a table and add a chart on it: the same dialog with the fields of the
 * chart, one core task, one stack.
 * @param {{ ui: any, descriptor: import('../table-export/descriptor.js').TableDescriptor, link: import('./linkable.js').TableLink,
 *   choose: (opts: object) => Promise<object|null>, refocus: () => void, isGone: () => boolean }} opts
 *   `descriptor`: a table that offers a chart (`chartChoices`)
 * @returns {Promise<void>}
 */
export function chartFromTable({ ui, descriptor, link, choose, refocus, isGone }) {
  const t = (key, params) => ui.i18n.t(key, params);
  const fields = chartFields(descriptor, ui.i18n);
  return tableToWorksheet({
    ui, title: descriptor.title, refocus, isGone,
    choose: (opts) => choose({
      ...opts, fields: fields.node, title: t('common.tableExport.chart.title'), confirmLabel: t('common.tableExport.chart.confirm'),
    }),
    task: 'linkTable',
    args: () => ({ link, lang: ui.i18n.getLanguage(), chart: fields.value() }),
    accepts: (id) => linksIn(ui.services.stateManager, id).length > 0,
    // The new chart is in front since it was added; the worksheet stays behind it.
    reveal: false,
    doneText: (names) => t('common.tableExport.chart.done', { ...names, chart: t(`modules.${fields.value().module}.name`) }),
  });
}
