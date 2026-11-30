/**
 * D.Mike — `x-table-export` directive (core/table-export/directive.js)
 *
 * `<div x-table-export="statsTableExport"><table class="dmike-table">…`:
 * the expression names a viewmodel method returning a TableDescriptor; the
 * directive attaches the export button to the element.
 */
import { attachTableExport } from './attach.js';

/** @type {WeakSet<object>} */
const registered = new WeakSet();

/**
 * Register the directive; effective once per Alpine instance.
 * @param {any} Alpine @returns {void}
 */
export function registerTableExportDirective(Alpine) {
  if (registered.has(Alpine)) return;
  registered.add(Alpine);
  Alpine.directive('table-export', (el, { expression }, { effect, cleanup }) => {
    const name = String(expression).trim();
    const data = Alpine.$data(el);
    if (typeof data?.[name] !== 'function') throw new Error(`x-table-export: ${name} is not a method`);
    const handle = attachTableExport(el, { read: () => data[name](), ui: data._ui, effect });
    cleanup(() => handle.destroy());
  });
}
