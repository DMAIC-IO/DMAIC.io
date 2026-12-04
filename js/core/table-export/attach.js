/**
 * D.Mike — Export button of a result table (core/table-export/attach.js)
 *
 * One button in a narrow last header cell of the table opens a menu: to a worksheet (core task
 * `tableToWorksheet`), or as an xlsx, csv or json file (runExport). The table
 * itself is read from `read()` at click time, never cached.
 *
 * The menu is a manual popover: hosts are often horizontally scrolling panels,
 * and `overflow-x: auto` clips vertically too, so an absolutely positioned
 * menu was cut off below short tables. In the top layer it is placed with
 * fixed coordinates next to the button and closes on any scroll or resize.
 */
import { rejectedText } from '../async-task.js';
import { cloneTemplate } from '../dom.js';
import { icon } from '../icon.js';
import { isReadOnly } from '../readonly-lock.js';
import { runExport } from '../exporter.js';
import { checkTableDescriptor, hasRows, descriptorExports, exportFileName } from './descriptor.js';
import { chooseWorksheetTarget } from './target-dialog.js';

/** Inlined template key of the menu. */
export const MENU_TEMPLATE = 'js/core/table-export/menu.html';

const TASK = 'tableToWorksheet';
const FILE_FORMATS = new Set(['xlsx', 'csv', 'json']);

/**
 * Attach the export button and its menu to `host` (the table's container).
 *
 * @param {HTMLElement} host
 * @param {{ read: () => any, ui: any, effect: (fn: () => void) => any,
 *   io?: { runExport: Function, chooseWorksheetTarget: Function } }} opts
 * @returns {{ destroy(): void }}
 */
export function attachTableExport(host, { read, ui, effect, io = { runExport, chooseWorksheetTarget } }) {
  const t = (key, params) => ui.i18n.t(key, params);
  const coreTasks = ui.services?.coreTasks;
  const status = () => coreTasks?.status(TASK) ?? { running: false };
  let destroyed = false;

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'dmike-table-export__button';
  button.setAttribute('data-export', '');
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-label', t('common.tableExport.button'));
  button.setAttribute('data-help-key', 'common.tableExport.help');
  button.append(icon('action.download', { size: 'sm' }));

  const menu = /** @type {HTMLUListElement} */ (cloneTemplate(MENU_TEMPLATE).find((n) => n.nodeType === 1));
  /** @type {HTMLButtonElement[]} */
  const items = [...menu.querySelectorAll('[role="menuitem"]')];
  const item = (fmt) => items.find((b) => b.getAttribute('data-export') === fmt);
  for (const b of items) b.textContent = t(b.getAttribute('data-table-export-label'));

  // The button lives in a narrow last header cell of the host's table, so it
  // never covers a column heading. Tables render late (x-if, x-for, widgets
  // that replace their table), so an observer moves it into the current
  // header row; without one it falls back to the host's top-right corner.
  const cell = document.createElement('th');
  cell.className = 'dmike-table-export__cell';
  host.classList.add('dmike-table-export');
  host.prepend(menu);

  /** @returns {HTMLTableRowElement|null} first header row of the host's first result table */
  const headerRow = () => {
    const table = /** @type {HTMLTableElement|null} */ (host.querySelector('table.dmike-table'));
    if (!table) return null;
    const head = table.tHead?.rows[0];
    if (head) return head;
    const first = table.rows[0];
    return first && first.querySelector(':scope > th') ? first : null;
  };
  const placeButton = () => {
    const row = headerRow();
    if (row) {
      cell.rowSpan = row.parentElement?.tagName === 'THEAD' ? Math.max(1, /** @type {HTMLTableSectionElement} */ (row.parentElement).rows.length) : 1;
      if (button.parentNode !== cell) cell.append(button);
      if (cell.parentNode !== row || row.lastElementChild !== cell) row.append(cell);
      host.classList.remove('dmike-table-export--corner');
    } else {
      if (cell.isConnected) cell.remove();
      if (button.parentNode !== host) menu.after(button);
      host.classList.add('dmike-table-export--corner');
    }
  };
  placeButton();
  const observer = new MutationObserver(placeButton);
  observer.observe(host, { childList: true, subtree: true });

  /** @param {HTMLElement} el @param {string|null} title */
  const setTitle = (el, title) => { if (title) el.title = title; else el.removeAttribute('title'); };

  const refreshButton = () => {
    let empty;
    try { empty = !hasRows(read()); } catch { empty = true; }
    button.disabled = empty;
    setTitle(button, empty ? t('common.tableExport.empty') : null);
  };
  const refreshWorksheet = () => {
    const ws = item('worksheet');
    const reason = isReadOnly(host) ? t('common.tableExport.readOnly')
      : status().running ? t('common.tableExport.running') : null;
    ws.disabled = reason !== null;
    setTitle(ws, reason);
  };

  effect(() => {
    if (destroyed) return;
    refreshButton();
    refreshWorksheet();
  });

  const isOpen = () => !menu.hidden;
  const canPopover = typeof menu.showPopover === 'function';
  /** Below the button and right-aligned to it; above it when there is no room below. */
  const place = () => {
    const b = button.getBoundingClientRect();
    const m = menu.getBoundingClientRect();
    const gap = 2;
    let top = b.bottom + gap;
    if (top + m.height > window.innerHeight && b.top - gap - m.height >= 0) top = b.top - gap - m.height;
    const left = Math.max(0, Math.min(b.right - m.width, window.innerWidth - m.width));
    menu.style.top = `${top}px`;
    menu.style.left = `${left}px`;
  };
  const onViewportChange = () => close();
  const open = () => {
    refreshWorksheet();
    menu.hidden = false;
    if (canPopover) menu.showPopover();
    place();
    window.addEventListener('scroll', onViewportChange, true);
    window.addEventListener('resize', onViewportChange);
    button.setAttribute('aria-expanded', 'true');
    items.find((b) => !b.disabled)?.focus();
  };
  function close(refocus = false) {
    if (!isOpen()) return;
    window.removeEventListener('scroll', onViewportChange, true);
    window.removeEventListener('resize', onViewportChange);
    if (canPopover && menu.matches(':popover-open')) menu.hidePopover();
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if (refocus) button.focus();
  }

  /** Title of the source instance, falling back to the module name. */
  const moduleTitle = () => {
    const own = ui.services?.instances?.list?.().find((e) => e.instanceId === ui.instanceId);
    return own?.title || t(`modules.${ui.moduleId}.name`);
  };
  const yesNo = () => /** @type {[string, string]} */ ([t('common.tableExport.yes'), t('common.tableExport.no')]);
  const emptyLabel = (n) => t('common.tableExport.emptyLabel', { n });

  /** The descriptor at this moment, or null after notifying an invalid one. */
  const current = () => {
    try {
      return checkTableDescriptor(read());
    } catch (err) {
      console.error('table export: invalid table descriptor', err);
      ui.notify(t('common.tableExport.invalid'), 'error');
      return null;
    }
  };

  const exportFile = async (fmt, d) => {
    const exports = descriptorExports(d, { fileName: exportFileName(moduleTitle(), d.title), yesNo: yesNo(), emptyLabel });
    await io.runExport({ ...ui, exports, component: null }, fmt);
  };

  const toWorksheet = async (d) => {
    const instances = ui.services?.instances;
    let target;
    try {
      target = await io.chooseWorksheetTarget({ dialog: ui.dialog, instances, i18n: ui.i18n, tableTitle: d.title });
    } finally {
      if (!destroyed) button.focus();
    }
    if (!target || destroyed) return;
    const out = await coreTasks.start(TASK, { sourceInstanceId: ui.instanceId, descriptor: d, yesNo: yesNo(), target });
    if (out.status === 'done') {
      const id = out.value.instanceId;
      ui.services?.eventBus?.emit('module:activated', { instanceId: id });
      const entry = instances?.list?.().find((e) => e.instanceId === id);
      const worksheet = entry?.title || t('modules.worksheet.name');
      const sheet = out.value.sheetName ?? d.title;
      ui.notify(t('common.tableExport.toWorksheetDone', { table: d.title, worksheet, sheet }), 'success');
    } else if (out.status === 'rejected') {
      ui.notify(rejectedText(ui.i18n, out), 'error');
    }
  };

  const onButtonClick = () => { if (isOpen()) close(); else open(); };
  /** @param {MouseEvent} e */
  const onMenuClick = (e) => {
    const target = /** @type {HTMLElement} */ (e.target);
    const choice = /** @type {HTMLButtonElement|null} */ (target.closest?.('[role="menuitem"]'));
    if (!choice || choice.disabled) return;
    const fmt = choice.getAttribute('data-export');
    if (fmt === 'worksheet') refreshWorksheet();
    if (choice.disabled) return;
    close();
    const d = current();
    if (!d) { button.focus(); return; }
    if (fmt === 'worksheet') void toWorksheet(d);
    else if (FILE_FORMATS.has(fmt)) void exportFile(fmt, d).finally(() => { if (!destroyed) button.focus(); });
  };
  /** @param {KeyboardEvent} e */
  const onMenuKey = (e) => {
    const enabled = items.filter((b) => !b.disabled);
    const i = enabled.indexOf(/** @type {HTMLButtonElement} */ (document.activeElement));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!enabled.length) return;
      const step = e.key === 'ArrowDown' ? 1 : -1;
      enabled[(i + step + enabled.length) % enabled.length].focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close(true);
    }
  };
  /** @param {MouseEvent} e */
  const onDocClick = (e) => {
    const target = /** @type {Node} */ (e.target);
    if (isOpen() && !button.contains(target) && !menu.contains(target)) close();
  };

  button.addEventListener('click', onButtonClick);
  menu.addEventListener('click', onMenuClick);
  menu.addEventListener('keydown', onMenuKey);
  document.addEventListener('click', onDocClick);

  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      observer.disconnect();
      close();
      button.removeEventListener('click', onButtonClick);
      menu.removeEventListener('click', onMenuClick);
      menu.removeEventListener('keydown', onMenuKey);
      document.removeEventListener('click', onDocClick);
      button.remove();
      cell.remove();
      menu.remove();
      host.classList.remove('dmike-table-export', 'dmike-table-export--corner');
    },
  };
}
