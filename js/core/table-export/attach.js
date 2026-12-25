/**
 * D.Mike — Menu of a result table (core/table-export/attach.js)
 *
 * One button in a narrow last header cell of the table opens a menu: copy, to
 * a worksheet as a snapshot or linked, also with a chart (core tasks), to the
 * dashboard, remember its state and compare with earlier ones, or as an xlsx, csv
 * or json file (runExport). The table itself is read from `read()` at click time,
 * never cached.
 *
 * The menu is a manual popover: hosts are often horizontally scrolling panels,
 * and `overflow-x: auto` clips vertically too, so an absolutely positioned
 * menu was cut off below short tables. In the top layer it is placed with
 * fixed coordinates next to the button and closes on any scroll or resize.
 */
import { cloneTemplate } from '../dom.js';
import { icon } from '../icon.js';
import { isReadOnly } from '../readonly-lock.js';
import { runExport } from '../exporter.js';
import { checkTableDescriptor, hasRows, descriptorExports, exportFileName } from './descriptor.js';
import { chooseWorksheetTarget } from './target-dialog.js';
import { copyTable } from './clipboard.js';
import { tableToWorksheet, worksheetBlocked } from './worksheet-flow.js';
import { chartFromTable, linkTable, TABLE_TASKS } from '../table-link/link-flow.js';
import { chartChoices } from '../table-link/chart-stack.js';
import { pinTable } from '../table-pin/pin-flow.js';
import { compareItem, compareTable, rememberTable } from '../table-snapshot/snapshot-flow.js';

/** Inlined template key of the menu. */
export const MENU_TEMPLATE = 'js/core/table-export/menu.html';

const FILE_FORMATS = new Set(['xlsx', 'csv', 'json']);

/**
 * Attach the export button and its menu to `host` (the table's container).
 *
 * @param {HTMLElement} host
 * @param {{ read: () => any, ui: any, effect: (fn: () => void) => any, onWorksheet?: () => void,
 *   io?: { runExport: Function, chooseWorksheetTarget: (opts: any) => Promise<object|null>, copyTable: Function } }} opts
 *   `onWorksheet` runs once "To worksheet …" has written the table
 * @returns {{ destroy(): void }}
 */
export function attachTableExport(host, { read, ui, effect, onWorksheet, io = { runExport, chooseWorksheetTarget, copyTable } }) {
  const t = (key, params) => ui.i18n.t(key, params);
  let destroyed = false;

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'dmike-table-export__button';
  button.setAttribute('data-export', '');
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-label', t('common.tableExport.button'));
  button.setAttribute('data-help-key', 'common.tableExport.help');
  button.append(icon('action.more', { size: 'sm' }));

  const menu = /** @type {HTMLUListElement} */ (cloneTemplate(MENU_TEMPLATE).find((n) => n.nodeType === 1));
  /** @type {HTMLButtonElement[]} */
  const items = [...menu.querySelectorAll('[role="menuitem"]')];
  const item = (fmt) => items.find((b) => b.getAttribute('data-export') === fmt);
  /** Rows that not every table has. */
  const rowOf = (fmt) => /** @type {HTMLElement} */ (item(fmt).parentElement);
  const linkRow = rowOf('link');
  const chartRow = rowOf('chart');
  const pinRow = rowOf('pin');
  const snapshotRow = rowOf('snapshot');
  const compareRow = rowOf('compare');
  // Beside the text: a help mark may be added to the item.
  const compareText = /** @type {HTMLElement} */ (compareRow.querySelector('[data-ref="compare-text"]'));
  for (const el of menu.querySelectorAll('[data-table-export-label]')) el.textContent = t(el.getAttribute('data-table-export-label'));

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
    let d = null;
    try { d = read(); } catch { /* shown as empty */ }
    const empty = !hasRows(d);
    button.disabled = empty;
    setTitle(button, empty ? t('common.tableExport.empty') : null);
    // Only in the document while the table can be linked, charted or pinned: their help
    // marks would otherwise show up at every result table.
    if (!d?.link) linkRow.remove();
    else if (!menu.contains(linkRow)) rowOf('worksheet').after(linkRow);
    if (!d?.link || chartChoices(d.linked ?? d).length === 0) chartRow.remove();
    else if (!menu.contains(chartRow)) linkRow.after(chartRow);
    if (!d?.link) pinRow.remove();
    else if (!menu.contains(pinRow)) rowOf('xlsx').before(pinRow);
    if (!d?.link) snapshotRow.remove();
    else if (!menu.contains(snapshotRow)) pinRow.after(snapshotRow);
    const compare = d?.link ? compareItem(ui, d.link) : null;
    if (compare === null) compareRow.remove();
    else {
      compareText.textContent = compare;
      if (!menu.contains(compareRow)) snapshotRow.after(compareRow);
    }
  };
  const refreshWrites = () => {
    const reason = worksheetBlocked({ ui, readOnly: isReadOnly(host), tasks: TABLE_TASKS });
    for (const b of [item('worksheet'), item('link'), item('chart')]) {
      b.disabled = reason !== null;
      setTitle(b, reason);
    }
    // These write no worksheet, so only a completed project blocks them.
    const locked = isReadOnly(host);
    for (const b of [item('pin'), item('snapshot')]) {
      b.disabled = locked;
      setTitle(b, locked ? t('common.tableExport.readOnly') : null);
    }
  };
  /** Items the keyboard can reach. */
  const usable = () => items.filter((b) => !b.disabled && menu.contains(b));

  effect(() => {
    if (destroyed) return;
    refreshButton();
    refreshWrites();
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
    refreshButton();
    refreshWrites();
    menu.hidden = false;
    // Inside a dialog Escape closes the menu first (ui/dialog/dialog.js).
    menu.setAttribute('data-dialog-owns-escape', '');
    if (canPopover) menu.showPopover();
    place();
    window.addEventListener('scroll', onViewportChange, true);
    window.addEventListener('resize', onViewportChange);
    button.setAttribute('aria-expanded', 'true');
    usable()[0]?.focus();
  };
  function close(refocus = false) {
    if (!isOpen()) return;
    window.removeEventListener('scroll', onViewportChange, true);
    window.removeEventListener('resize', onViewportChange);
    if (canPopover && menu.matches(':popover-open')) menu.hidePopover();
    menu.hidden = true;
    menu.removeAttribute('data-dialog-owns-escape');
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

  /** The descriptor at this moment with its link and the form the link writes, or null after notifying an invalid one. */
  const current = () => {
    try {
      const d = read();
      const descriptor = checkTableDescriptor(d);
      return { descriptor, link: d.link, linked: d.linked ? checkTableDescriptor(d.linked) : descriptor };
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

  const copy = async (d) => {
    try {
      await io.copyTable(d, { lang: ui.i18n.getLanguage(), yesNo: yesNo() });
      ui.notify(t('common.tableExport.copied'), 'success');
    } catch (err) {
      console.warn('table export: clipboard refused', err);
      ui.notify(t('common.tableExport.copyFailed'), 'error');
    }
  };

  const refocus = () => { if (!destroyed) button.focus(); };
  const flow = { ui, choose: io.chooseWorksheetTarget, refocus, isGone: () => destroyed };

  const onButtonClick = () => { if (isOpen()) close(); else open(); };
  /** @param {MouseEvent} e */
  const onMenuClick = (e) => {
    const target = /** @type {HTMLElement} */ (e.target);
    const choice = /** @type {HTMLButtonElement|null} */ (target.closest?.('[role="menuitem"]'));
    if (!choice || choice.disabled) return;
    const fmt = choice.getAttribute('data-export');
    if (['worksheet', 'link', 'chart', 'pin', 'snapshot'].includes(String(fmt))) refreshWrites();
    if (choice.disabled) return;
    close();
    const now = current();
    if (!now) { button.focus(); return; }
    const { descriptor, link, linked } = now;
    if (fmt === 'worksheet') {
      void tableToWorksheet({ ...flow, task: 'tableToWorksheet', title: descriptor.title, args: { descriptor, yesNo: yesNo() }, onDone: onWorksheet });
    } else if (fmt === 'link') void linkTable({ ...flow, title: descriptor.title, link });
    else if (fmt === 'chart') void chartFromTable({ ...flow, descriptor: linked, link });
    else if (fmt === 'pin') void pinTable({ ui, descriptor: linked, link, refocus, isGone: () => destroyed });
    else if (fmt === 'snapshot' || fmt === 'compare') {
      const args = {
        ui, title: linked.title, link, readOnly: () => isReadOnly(host), refocus, isGone: () => destroyed,
        // The comparison is a table too and gets this menu, without the items for linkable tables.
        attachMenu: (/** @type {HTMLElement} */ el, /** @type {() => any} */ readTable, /** @type {() => void} */ onDone) => (
          attachTableExport(el, { read: readTable, ui, effect: (fn) => fn(), onWorksheet: onDone, io })),
      };
      void (fmt === 'snapshot' ? rememberTable(args) : compareTable(args));
    } else if (fmt === 'copy') void copy(descriptor).finally(refocus);
    else if (FILE_FORMATS.has(fmt)) void exportFile(fmt, descriptor).finally(refocus);
  };
  /** @param {KeyboardEvent} e */
  const onMenuKey = (e) => {
    const enabled = usable();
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
  /** Tab leaves the menu: it closes, else Escape would have no effect. @param {FocusEvent} e */
  const onFocusOut = (e) => {
    const to = /** @type {Node|null} */ (e.relatedTarget);
    if (to && !menu.contains(to) && !button.contains(to)) close();
  };
  /** @param {MouseEvent} e */
  const onDocClick = (e) => {
    const target = /** @type {Node} */ (e.target);
    if (isOpen() && !button.contains(target) && !menu.contains(target)) close();
  };

  button.addEventListener('click', onButtonClick);
  menu.addEventListener('click', onMenuClick);
  menu.addEventListener('keydown', onMenuKey);
  menu.addEventListener('focusout', onFocusOut);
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
      menu.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('click', onDocClick);
      button.remove();
      cell.remove();
      menu.remove();
      host.classList.remove('dmike-table-export', 'dmike-table-export--corner');
    },
  };
}
