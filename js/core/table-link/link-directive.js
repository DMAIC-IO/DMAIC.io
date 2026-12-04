/**
 * D.Mike — `x-table-link` directive (table-link/link-directive.js)
 *
 * `<button x-table-link="answersTableExport">` links a table that is not
 * shown, so it has no table menu. The expression names a viewmodel method
 * returning a linkable descriptor.
 */
import { isReadOnly } from '../readonly-lock.js';
import { hasRows } from '../table-export/descriptor.js';
import { chooseWorksheetTarget } from '../table-export/target-dialog.js';
import { worksheetBlocked } from '../table-export/worksheet-flow.js';
import { linkTable, TABLE_TASKS } from './link-flow.js';

/** @type {WeakSet<object>} */
const registered = new WeakSet();

/**
 * Register the directive; effective once per Alpine instance.
 * @param {any} Alpine
 * @param {{ chooseWorksheetTarget: (opts: any) => Promise<object|null> }} [io]
 * @returns {void}
 */
export function registerTableLinkDirective(Alpine, io = { chooseWorksheetTarget }) {
  if (registered.has(Alpine)) return;
  registered.add(Alpine);
  Alpine.directive('table-link', (el, { expression }, { effect, cleanup }) => {
    const name = String(expression).trim();
    const data = Alpine.$data(el);
    if (typeof data?.[name] !== 'function') throw new Error(`x-table-link: ${name} is not a method`);
    const ui = data._ui;
    let gone = false;

    effect(() => {
      if (gone) return;
      const reason = hasRows(data[name]()) ? worksheetBlocked({ ui, readOnly: isReadOnly(el), tasks: TABLE_TASKS })
        : ui.i18n.t('common.tableExport.empty');
      el.disabled = reason !== null;
      if (reason) el.title = reason; else el.removeAttribute('title');
    });

    const onClick = () => {
      const d = data[name]();
      if (!d?.link) return;
      void linkTable({
        ui, title: d.title, link: d.link, choose: io.chooseWorksheetTarget, refocus: () => el.focus(), isGone: () => gone,
      });
    };
    el.addEventListener('click', onClick);
    cleanup(() => { gone = true; el.removeEventListener('click', onClick); });
  });
}
