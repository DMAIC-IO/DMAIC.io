/**
 * D.Mike — Link a table from the interface (table-link/link-flow.js)
 *
 * Shared by the table menu and the directive `x-table-link`. Links go to a new
 * worksheet or to one that already holds links, never next to the user's data:
 * an update restarts the undo history of its worksheet.
 */
import { tableToWorksheet } from '../table-export/worksheet-flow.js';
import { linksIn } from './link-sync.js';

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
