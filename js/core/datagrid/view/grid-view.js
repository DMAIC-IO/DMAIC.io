/**
 * D.Mike — GridView (datagrid/view/grid-view.js)
 *
 * Virtualisiertes Zeichnen einer `TableData`: Kopf, Zeilenkopf, Zeilenpool und
 * Abstandhalter. Feste Zeilenhöhe (`--datagrid-row-height`), 10 Zeilen Puffer,
 * Text wird nur bei Änderung gesetzt. Ab mehr als `ALL_COLS` Spalten haben die
 * Zeilen nur Zellen für den sichtbaren Ausschnitt; der Kopf ist immer vollständig.
 * Die Ansicht hält nur Ansichtszustand und verändert die Tabelle nie.
 *
 * Abstandhalter sind Tabellenzeilen im `tbody` (statt Pool per `transform`),
 * damit der klebende Kopf (`position: sticky`) über die volle Höhe haftet.
 */
import { h } from '../../dom.js';
import { icon } from '../../icon.js';
import { COLUMN_TYPES, isNumericType, formatCellValue, renderColTypeBadge } from '../datagrid-utils.js';
import { defaultRoleForType } from '../datagrid-roles.js';
import { evaluateFormula } from '../datagrid-formula.js';
import { formulaGrid } from '../table/formulas.js';
import { lockTitle } from './lock-text.js';

const BUFFER = 10;
const FALLBACK_ROW_H = 30;
const FALLBACK_VIEWPORT = 600;
const FALLBACK_COL_W = 130;
/** Up to this many columns every row has all its cells. */
const ALL_COLS = 30;
/** Cells drawn beyond each side, in px. */
const COL_BUFFER = 300;
/** The drawn columns start and end at multiples of this, so scrolling rarely changes them. */
const COL_STEP = 4;
const FALLBACK_WIDTH = 1200;
const EMPTY_FORMULAS = Object.freeze({});

/**
 * @typedef {{ id: string, name?: string, shortName?: string, type: string, unit?: string,
 *   format?: object, role?: string, roleManual?: boolean, lock?: string, reason?: string,
 *   managedBy?: string }} GridColumn
 */

/**
 * @param {HTMLElement} host Container
 * @param {{ t?: (key: string) => string, lang?: string }} [opts]
 * @returns {{ draw: Function, scrollToRow: (r: number) => void, cellAt: (c: number, r: number) => (HTMLElement|null),
 *   rowAtY: (y: number) => number, rowHeight: () => number, onUpdate: (fn: (() => void)|null) => void,
 *   el: HTMLElement, destroy: () => void }}
 */
export function createGridView(host, { t = (k) => k.split('.').pop(), lang = 'en' } = {}) {
  const scroll = h('div', { class: 'datagrid__scroll' });
  const table = h('table', { class: 'datagrid__table datagrid__table--virtual' });
  const thead = h('thead');
  const tbody = h('tbody');
  table.append(thead, tbody);
  scroll.append(table);
  host.append(scroll);

  const topSpacer = h('tr', { class: 'datagrid__spacer' }, h('td'));
  const topPad = h('tr', { hidden: true }); // hält die Streifenparität (nth-child) wie im Altgitter
  const bottomSpacer = h('tr', { class: 'datagrid__spacer' }, h('td'));
  tbody.append(topSpacer, topPad, bottomSpacer);

  /** @type {{tr: HTMLElement, cells: HTMLElement[], left: HTMLElement|null, right: HTMLElement|null, rowIdx: number}[]} `cells`: row header, then the drawn columns */
  let pool = [];
  let table_ = null;
  let cols = /** @type {GridColumn[]} */ ([]);
  let formulas = {};
  let viewState = {};
  let lastRev = -1;
  let lastTable = null;
  let lastFormulas = null;
  let lastSig = '';
  let lastLang = lang;
  let curLang = lang;
  let first = -1;
  let count = -1;
  let dirty = true;
  /** Drawn columns `colFrom` … `colTo - 1`. */
  let colFrom = 0;
  let colTo = 0;
  /** Header cells and `<col>` elements of the columns. @type {HTMLElement[]} */
  let heads = [];
  /** @type {HTMLElement[]} */
  let colEls = [];
  /**
   * Last width of columns that are not drawn: a column is as wide as its widest
   * drawn cell, so without its cells it would shrink. `set` is the width set for it then.
   * @type {Map<string, { set: number, width: number }>}
   */
  const kept = new Map();
  /** @type {null|(() => void)} */
  let onUpdateHook = null;

  const rowH = () => {
    // CSS-Länge in Pixeln (`30px`), kein Zahlformat der Oberfläche
    const v = Number(getComputedStyle(scroll).getPropertyValue('--datagrid-row-height').trim().replace(/px$/, ''));
    return v > 0 ? v : FALLBACK_ROW_H;
  };
  const defColW = () => {
    const v = parseInt(getComputedStyle(scroll).getPropertyValue('--datagrid-default-col-width'), 10);
    return v > 0 ? v : FALLBACK_COL_W;
  };

  const typeLabel = (type) => {
    const key = `type${type.charAt(0).toUpperCase()}${type.slice(1)}`;
    const s = t(`ui.datagrid.${key}`);
    return (s && s !== key && !s.endsWith(key)) ? s : (COLUMN_TYPES[type]?.label || type);
  };
  const roleLabel = (role) => {
    const key = `role${role.charAt(0).toUpperCase()}${role.slice(1)}`;
    const s = t(`ui.datagrid.${key}`);
    return (s && s !== key && !s.endsWith(key)) ? s : role;
  };
  const lockTooltip = (col) => {
    if (!col.lock) return '';
    const tt = (k) => t(`ui.datagrid.${k}`);
    const head = lockTitle(col, tt);
    const reason = col.reason ? tt(`lockReason.${col.reason}`) : null;
    const managed = col.managedBy ? `${tt('lockManagedBy')}: ${col.managedBy}` : null;
    return [head, reason, managed].filter(Boolean).join(' — ');
  };

  const headerSig = () => JSON.stringify([
    cols.map((c) => [c.id, c.name, c.shortName, c.type, c.unit, c.role, c.roleManual, c.lock, c.reason, c.managedBy, c.format]),
    viewState.colWidths || null, viewState.sortCol ?? null, viewState.sortDir ?? null, curLang,
    viewState.cornerExport === true, viewState.cornerOpenInWorksheet === true,
  ]);
  const colWidth = (col) => (viewState.colWidths && viewState.colWidths[col.id]) || defColW();

  /** @returns {number} px for the `<col>` of a column that is not drawn */
  const keptWidth = (col) => {
    const k = kept.get(col.id);
    return k && k.set === colWidth(col) ? k.width : colWidth(col);
  };

  function renderHeader() {
    const partly = cols.length > ALL_COLS;
    if (!partly) kept.clear();
    colEls = cols.map((col, c) => {
      const width = partly && (c < colFrom || c >= colTo) ? keptWidth(col) : colWidth(col);
      return h('col', { style: `width:${width}px` });
    });
    const colgroup = h('colgroup', null, h('col', { style: 'width:var(--datagrid-row-header-width)' }), ...colEls);
    table.querySelector('colgroup')?.remove();
    table.prepend(colgroup);
    // Ecke: Exportknopf und „In Datensammlung öffnen“ wie im Altraster
    // (`_renderHeader`), nur mit `cornerExport` bzw. `cornerOpenInWorksheet`.
    const corner = h('th', { class: 'datagrid__row-header datagrid__corner' });
    const cornerBtns = [];
    if (viewState.cornerExport === true) {
      cornerBtns.push(h('button', { class: 'datagrid__export-btn', type: 'button', title: t('app.export') }, icon('action.download')));
    }
    if (viewState.cornerOpenInWorksheet === true) {
      cornerBtns.push(h('button', { class: 'datagrid__open-in-ws-btn', type: 'button', title: t('ui.datagrid.openInWorksheet') }, icon('nav.external')));
    }
    if (cornerBtns.length) corner.append(h('div', { class: 'datagrid__corner-btns' }, ...cornerBtns));
    const tr = h('tr', { class: 'datagrid__column-header' }, corner);
    cols.forEach((col, i) => {
      const roleKey = col.role || defaultRoleForType(col.type);
      let badgeTitle = `${typeLabel(col.type)} · ${roleLabel(roleKey)}`;
      if (col.roleManual) {
        const suffix = t('ui.datagrid.roleManualSuffix');
        badgeTitle += ` ${(suffix && suffix !== 'roleManualSuffix') ? suffix : '(manual)'}`;
      }
      const typeTag = h('span', {
        class: `col-type-badge col-role-${roleKey}${col.roleManual ? ' col-type-badge--role-manual' : ''}`,
        'data-col-idx': i,
        title: badgeTitle,
      }, renderColTypeBadge(col.type));
      const sortClass = viewState.sortCol === i ? (viewState.sortDir === 'asc' ? ' sorted-asc' : ' sorted-desc') : '';
      const lockClass = col.lock ? ` col-locked col-locked--${col.lock}` : '';
      const th = h('th', { 'data-col-idx': i, class: `${sortClass}${lockClass}`.trim() || null });
      th.append(h('span', { class: 'col-id' }, col.shortName ?? ''), ' ', typeTag, ' ');
      if (col.lock) {
        th.append(h('span', { class: 'col-lock-icon', title: lockTooltip(col) },
          icon(col.lock === 'hard' ? 'action.lock' : 'action.unlock')));
      }
      if (col.name) {
        const nameSpan = h('span', { class: 'col-name' }, col.name);
        if (col.unit) nameSpan.append(' ', h('span', { class: 'col-unit' }, `[${col.unit}]`));
        th.append(nameSpan);
      }
      th.append(h('div', { class: 'col-resize-handle', 'data-col-idx': i }));
      tr.append(th);
    });
    thead.replaceChildren(tr);
    heads = /** @type {HTMLElement[]} */ ([...tr.children].slice(1));
  }

  /** @returns {number} the last column that starts at or left of `x` (px in the scroll content) */
  function columnAtX(x) {
    let lo = 0;
    let hi = heads.length - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (heads[mid].offsetLeft <= x) lo = mid; else hi = mid - 1;
    }
    return lo;
  }

  /** @returns {[number, number]} the columns to draw: the visible ones with a buffer */
  function colWindow() {
    const n = cols.length;
    if (n <= ALL_COLS) return [0, n];
    const a = columnAtX(scroll.scrollLeft - COL_BUFFER);
    const b = columnAtX(scroll.scrollLeft + (scroll.clientWidth || FALLBACK_WIDTH) + COL_BUFFER) + 1;
    return [a - (a % COL_STEP), Math.min(n, Math.ceil(b / COL_STEP) * COL_STEP)];
  }

  function buildPool(size) {
    for (const p of pool) p.tr.remove();
    pool = [];
    const partly = cols.length > ALL_COLS;
    for (let i = 0; i < size; i++) {
      const tr = h('tr', { 'data-pool': '' });
      const rh = h('td', { class: 'datagrid__row-header' });
      const left = partly ? h('td', { class: 'datagrid__col-spacer' }) : null;
      const right = partly ? h('td', { class: 'datagrid__col-spacer' }) : null;
      tr.append(rh, ...(left && right ? [left, right] : []));
      bottomSpacer.before(tr);
      pool.push({ tr, cells: [rh], left, right, rowIdx: -1 });
    }
  }

  /** @param {number[]} list drawn columns whose present width is to be kept */
  function keepWidths(list) {
    for (const c of list) kept.set(cols[c].id, { set: colWidth(cols[c]), width: heads[c].getBoundingClientRect().width });
  }

  /**
   * Forgets the drawn cells, for another sequence of columns: the cells belong
   * to columns by their index. Runs while the header still shows the old ones.
   */
  function dropCells() {
    keepWidths(Array.from({ length: colTo - colFrom }, (_, i) => colFrom + i));
    buildPool(0);
    colFrom = 0;
    colTo = 0;
  }

  /**
   * Draws the columns `from` … `to - 1`: rows lose the cells that left on one
   * side and get those that came in on the other; spacers stand for the rest.
   * @param {number} from
   * @param {number} to
   */
  function setColumns(from, to) {
    const apart = from >= colTo || to <= colFrom;
    if (cols.length > ALL_COLS) {
      const left = [];
      for (let c = colFrom; c < colTo; c++) if (c < from || c >= to) left.push(c);
      keepWidths(left);
      for (const c of left) colEls[c].style.width = `${keptWidth(cols[c])}px`;
      for (let c = from; c < to; c++) {
        if (c < colFrom || c >= colTo) colEls[c].style.width = `${colWidth(cols[c])}px`;
      }
    }
    for (const p of pool) {
      const row = p.cells;
      const cell = (/** @type {number} */ c) => {
        const td = h('td');
        td.dataset.colIdx = String(c);
        return td;
      };
      // A new row has no cells yet; without a common column all are replaced.
      const has = row.length > 1 && !apart;
      if (!has) for (const td of row.splice(1)) td.remove();
      let a = has ? colFrom : from;
      let b = has ? colTo : from;
      for (; a < from; a++) row.splice(1, 1)[0].remove();
      for (; b > to; b--) row.pop()?.remove();
      for (; a > from; a--) {
        const td = cell(a - 1);
        row[1].before(td);
        row.splice(1, 0, td);
      }
      for (; b < to; b++) {
        const td = cell(b);
        if (p.right) p.right.before(td); else p.tr.append(td);
        row.push(td);
      }
      for (const [td, span] of /** @type {[any, number][]} */ ([[p.left, from], [p.right, cols.length - to]])) {
        if (!td) continue;
        td.hidden = span === 0;
        if (span > 0) td.colSpan = span;
      }
    }
    colFrom = from;
    colTo = to;
  }

  function setText(td, s) {
    if (td._txt !== s) { td._txt = s; td.textContent = s; }
  }
  function setClass(td, s) {
    if (td._cls !== s) { td._cls = s; td.className = s; }
  }
  function setTitle(td, s) {
    if (td._ttl !== s) {
      td._ttl = s;
      if (s) td.title = s; else td.removeAttribute('title');
    }
  }

  const normCols = () => cols.map((c) => (c.format ? c : { ...c, format: {} }));
  let ncols = [];
  /** Rechengitter für Formelfehler, je Zeichnen höchstens einmal gebaut. */
  let fgrid = null;

  function fillRow(p, r) {
    const tr = p.tr;
    if (tr.hidden) tr.hidden = false;
    if (p.rowIdx !== r) {
      p.rowIdx = r;
      p.cells[0].dataset.rowIdx = String(r);
    }
    setText(p.cells[0], String(r + 1));
    for (let c = colFrom; c < colTo; c++) {
      const td = p.cells[c - colFrom + 1];
      const col = ncols[c];
      if (td.dataset.rowIdx !== String(r)) td.dataset.rowIdx = String(r);
      const val = table_.get(c, r);
      const formula = formulas[col.id]?.[r];
      let cls = 'datagrid__cell';
      if (isNumericType(col.type)) cls += ' cell-numeric';
      let title = '';
      if (col.lock) { cls += ` cell-locked cell-locked--${col.lock}`; title = lockTooltip(col); }
      let text = val == null ? '' : formatCellValue(col, val, curLang);
      if (formula) {
        // Ein Rechenfehler steht im Model als null: die Zelle zeigt den Fehlercode (wie das Altraster).
        const error = val == null ? evaluateFormula(formula, fgrid ??= formulaGrid(cols, table_)).error : null;
        if (error) { cls += ' cell-formula-error'; title = `${formula} \u2192 ${error}`; text = error; } else { cls += ' cell-formula'; title = formula; }
      }
      setClass(td, cls);
      setTitle(td, title);
      setText(td, text);
    }
  }

  function update() {
    if (!table_) return;
    if (cols.length <= ALL_COLS) { drawWindow(0, cols.length); return; }
    // Cells that come in can widen their columns and move the visible ones: keep
    // the first visible column in place, and look again if the room has changed.
    for (let i = 0; i < 4; i++) {
      const [from, to] = colWindow();
      const moved = from !== colFrom || to !== colTo;
      if (i > 0 && !moved) return;
      const anchor = heads[columnAtX(scroll.scrollLeft)];
      const before = anchor.offsetLeft;
      if (!drawWindow(from, to)) return;
      const shift = moved ? anchor.offsetLeft - before : 0;
      if (shift !== 0) scroll.scrollLeft += shift;
    }
  }

  /**
   * Draws the visible rows with the columns `from` … `to - 1`.
   * @param {number} from
   * @param {number} to
   * @returns {boolean} whether cells were filled
   */
  function drawWindow(from, to) {
    const rh = rowH();
    const n = table_.rowCount;
    const vh = scroll.clientHeight || FALLBACK_VIEWPORT;
    // +1: Reserve, weil der gerade Start das Fenster um eine Zeile nach oben schieben kann
    const size = Math.min(n, Math.ceil(vh / rh) + 2 * BUFFER + 1);
    if (pool.length !== size || (pool[0] && (pool[0].left !== null) !== (cols.length > ALL_COLS))) {
      buildPool(size);
      setColumns(from, to);
      dirty = true;
    } else if (from !== colFrom || to !== colTo) {
      setColumns(from, to);
      dirty = true;
    }
    let f = Math.max(0, Math.floor(scroll.scrollTop / rh) - BUFFER);
    f -= f % 2; // gerader Start hält die Streifen stabil
    // Obergrenze n-(size-1): nach dem Abrunden auf gerade gilt n-f <= size, das Ende wird bei jeder Parität erreicht
    f = Math.min(f, Math.max(0, n - (size - 1)));
    f -= f % 2;
    if (!dirty && f === first && size === count) return false;
    const rows = Math.min(size, n - f);
    fgrid = null;
    const prevFirst = first;
    first = f; count = size;
    if (prevFirst !== f) for (const p of pool) p.rowIdx = -1;
    for (let i = 0; i < pool.length; i++) {
      if (i < rows) fillRow(pool[i], f + i);
      else if (!pool[i].tr.hidden) pool[i].tr.hidden = true;
    }
    const span = cols.length + 1;
    topSpacer.firstChild.colSpan = span;
    bottomSpacer.firstChild.colSpan = span;
    const topH = f * rh;
    const bottomH = Math.max(0, n - f - rows) * rh;
    topSpacer.firstChild.style.height = `${topH}px`;
    bottomSpacer.firstChild.style.height = `${bottomH}px`;
    // Eine leere Zelle mit height:0 bliebe 1 px hoch und schöbe alle Zeilen
    // gegenüber dem Altraster nach unten. Verborgen zählt die Zeile für
    // nth-child (Streifen) weiter mit.
    topSpacer.hidden = topH === 0;
    bottomSpacer.hidden = bottomH === 0;
    dirty = false;
    onUpdateHook?.();
    return true;
  }

  const onScroll = () => update();
  scroll.addEventListener('scroll', onScroll, { passive: true });
  const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(onScroll) : null;
  resizeObserver?.observe(scroll);

  return {
    /** Scrollbereich; Bedienung (grid-input.js) hört hier und legt Rahmen und Editor hinein. */
    el: scroll,
    /** @returns {number} Zeilenhöhe in Pixeln (`--datagrid-row-height`) */
    rowHeight: rowH,
    /**
     * Rückruf nach jedem Zeichnen, das Zellen neu belegt hat (Scrollen, `draw`).
     * Die Bedienung markiert dort die Auswahl an den Poolzellen.
     * @param {(() => void)|null} fn
     */
    onUpdate(fn) { onUpdateHook = fn; },
    /**
     * Zeichnet Kopf und sichtbare Zeilen; unveränderte Eingaben (gleiche `rev`) setzen keinen Text neu.
     * @param {import('../../table-data.js').TableData} tbl
     * @param {GridColumn[]} columns Spaltenköpfe
     * @param {Record<string, Record<string, string>>} f Formeln je Spalten-Id und Zeile
     * @param {{ colWidths?: Record<string, number>, sortCol?: number, sortDir?: string, lang?: string,
     *   cornerExport?: boolean, cornerOpenInWorksheet?: boolean }} [view] `cornerExport`: Exportknopf in der Ecke,
     *   `cornerOpenInWorksheet`: Knopf „In Datensammlung öffnen“ daneben
     */
    draw(tbl, columns, f, view = {}) {
      const next = columns || [];
      if (Math.max(cols.length, next.length) > ALL_COLS
        && (cols.length !== next.length || cols.some((c, i) => c.id !== next[i].id))) dropCells();
      cols = next;
      viewState = view || {};
      if (viewState.lang) curLang = viewState.lang;
      formulas = f || EMPTY_FORMULAS;
      ncols = normCols();
      const sig = headerSig();
      if (sig !== lastSig) {
        lastSig = sig;
        renderHeader();
        dirty = true;
      }
      if (tbl !== lastTable || tbl.rev !== lastRev || formulas !== lastFormulas || curLang !== lastLang) dirty = true;
      lastTable = tbl; lastRev = tbl.rev; lastFormulas = formulas; lastLang = curLang;
      table_ = tbl;
      const digits = String(tbl.rowCount || 1).length;
      host.style.setProperty('--datagrid-row-header-width', `${Math.max(36, digits * 9 + 24)}px`);
      update();
    },
    /** @param {number} r Datenzeile, die in den Sichtbereich rückt */
    scrollToRow(r) {
      scroll.scrollTop = Math.max(0, r) * rowH();
      update();
    },
    /** @returns {HTMLElement|null} Zelle, falls Zeile und Spalte gerade gezeichnet sind */
    cellAt(c, r) {
      const p = pool.find((x) => x.rowIdx === r && !x.tr.hidden);
      return p && c >= colFrom && c < colTo ? p.cells[c - colFrom + 1] || null : null;
    },
    /** @param {number} y Pixel ab Oberkante der ersten Zeile (Scrollinhalt) @returns {number} Datenzeile */
    rowAtY(y) {
      const n = table_ ? table_.rowCount : 0;
      return Math.max(0, Math.min(n - 1, Math.floor(y / rowH())));
    },
    destroy() {
      onUpdateHook = null;
      scroll.removeEventListener('scroll', onScroll);
      resizeObserver?.disconnect();
      scroll.remove();
      pool = [];
    },
  };
}
