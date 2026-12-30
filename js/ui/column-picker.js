/**
 * D.Mike — Column Picker Component (column-picker.js)
 *
 * Shared UI widget for selecting worksheet columns.
 * Modes:
 *   - 'single' — <select> dropdown (default option-label format)
 *   - 'select' — <select> dropdown, identical to 'single' but accepts an
 *                optional `optionFormat` callback so callers can customise the
 *                visible option text (e.g. a dashed "C1 – Name (n=30)" label).
 *                Strictly additive: when `optionFormat` is omitted it renders
 *                exactly like 'single'.
 *   - 'multi'  — checkbox list
 * Filters by column type and minimum non-null value count.
 *
 * Usage:
 *   import { ColumnPicker, discoverColumns, getColumnValues, refToKey, keyToRef } from '../../ui/column-picker.js';
 *
 *   // Single-select
 *   const picker = new ColumnPicker(wrapEl, context, {
 *     mode: 'single',
 *     types: ['numeric'],
 *     minCount: 2,
 *     onChange: (ref) => { ... },
 *   });
 *
 *   // Select-mode with a custom option label (e.g. "C1 – Name (n=30)")
 *   const picker = new ColumnPicker(wrapEl, context, {
 *     mode: 'select',
 *     types: ['numeric'],
 *     optionFormat: (c) => c.columnName
 *       ? `${c.shortName} – ${c.columnName} (n=${c.valueCount})`
 *       : `${c.shortName} (n=${c.valueCount})`,
 *     onChange: (ref) => { ... },
 *   });
 *
 *   // Multi-select
 *   const picker = new ColumnPicker(wrapEl, context, {
 *     mode: 'multi',
 *     types: ['numeric', 'currency', 'percent'],
 *     minCount: 5,
 *     onChange: (refs) => { ... },
 *   });
 *
 *   // Limit to one sheet: filter: (c) => c.sheetId === ref.sheetId
 */

import { createSource, worksheetsReadable } from '../core/source-reader.js';
import { listColumns, readColumn, refToKey } from '../core/source-columns.js';

export { refToKey };

// ── Pure utility functions (exported for use without widget) ──────────

/**
 * Deserialize a pipe-delimited key to a column reference.
 * @param {string} key
 * @returns {{ instanceId: string, sheetId: string, columnId: string }|null}
 */
export function keyToRef(key) {
  if (!key) return null;
  const [instanceId, sheetId, columnId] = key.split('|');
  return { instanceId, sheetId, columnId };
}

/**
 * @typedef {Object} ColumnInfo
 * @property {string} instanceId
 * @property {string} sheetId
 * @property {string} sheetName
 * @property {string} columnId
 * @property {string} columnName
 * @property {string} shortName
 * @property {string} type
 * @property {number} valueCount
 */

/** Column ID of a "new column in an existing sheet" target (`inst|sheet|__new__`). */
export const NEW_COLUMN_ID = '__new__';

/**
 * Group discovered columns by sheet (instanceId|sheetId), in discovery order.
 * Same-named sheets of different worksheets stay separate. A target picker
 * with `allowCreateWorksheet` offers one "new column" entry per group.
 * @param {ColumnInfo[]} cols
 * @returns {Array<{ items: ColumnInfo[], newColumnKey: string }>} per sheet its
 *   columns and the key of its "new column" entry
 */
export function groupColumnsBySheet(cols) {
  const groups = new Map();
  for (const c of cols) {
    const gk = `${c.instanceId}|${c.sheetId}`;
    if (!groups.has(gk)) groups.set(gk, { items: [], newColumnKey: `${gk}|${NEW_COLUMN_ID}` });
    groups.get(gk).items.push(c);
  }
  return [...groups.values()];
}

// Re-exported for existing callers; the DOM-free home is core/worksheet-sheets.js.
export { uniqueSheetName, buildInitialWorksheetState } from '../core/worksheet-sheets.js';

/**
 * The column a reference points to; `null` without a reference or when the
 * worksheet, sheet or column cannot be read.
 * @param {Object|null} stateManager
 * @param {{ instanceId: string, sheetId: string, columnId: string }|null} ref
 */
function columnOf(stateManager, ref) {
  return ref && stateManager ? readColumn(createSource(stateManager), ref) : null;
}

/**
 * Alle Arbeitsblattspalten des Projekts, die zum Filter passen.
 * Liest über den registrierten Leser, nur Köpfe (`valueCount`), keine Werte.
 * @param {{ get: (path: string) => any }} stateManager
 * @param {{ types?: string[]|Set<string>, minCount?: number, maxCount?: number }} [filter]
 * @returns {{ instanceId: string, sheetId: string, sheetName: string, columnId: string,
 *   columnName: string, shortName: string, type: string, valueCount: number }[]}
 */
export function discoverColumns(stateManager, filter) {
  return listColumns(createSource(stateManager), filter);
}

/**
 * Read raw values from a column reference (`rowCount` entries, missing cells
 * `null`); empty only if the reference is unresolved.
 * @param {Object} stateManager
 * @param {{ instanceId: string, sheetId: string, columnId: string }} ref
 * @returns {any[]}
 */
export function getColumnValues(stateManager, ref) {
  return columnOf(stateManager, ref)?.values ?? [];
}

/**
 * Get the display name of a column.
 * @param {Object} stateManager
 * @param {{ instanceId: string, sheetId: string, columnId: string }} ref
 * @returns {string}
 */
export function getColumnName(stateManager, ref) {
  const col = columnOf(stateManager, ref);
  return col ? (col.name || col.shortName || '?') : '?';
}

// ── Focus guard ─────────────────────────────────────────────────────

/**
 * Returns true if a SELECT or INPUT inside `container` is focused.
 * Use this to skip DOM rebuilds that would destroy an open dropdown.
 * @param {HTMLElement} container
 * @returns {boolean}
 */
export function isPickerFocused(container) {
  const active = document.activeElement;
  return Boolean(active && container?.contains(active) &&
    (active.tagName === 'SELECT' || active.tagName === 'INPUT'));
}

import { h } from '../core/dom.js';
import { nonReactive } from '../core/non-reactive.js';

// ── ColumnPicker class ───────────────────────────────────────────────

/** Shared widget for selecting worksheet columns, as a select dropdown or a checkbox list, filtered by column type and value count. */
export class ColumnPicker {
  /**
   * @param {HTMLElement} container — DOM element to render into
   * @param {Object} context — { eventBus, stateManager, i18n }
   * @param {Object} options
   * @param {'single'|'select'|'multi'} options.mode
   * @param {string[]|Set<string>} [options.types] — Allowed column types
   * @param {number} [options.minCount=0] — Minimum non-null values
   * @param {number} [options.maxCount=Infinity] — Maximum non-null values (0 = empty columns only)
   * @param {function} [options.onChange] — Callback: single/select → (ref|null), multi → (refs[])
   * @param {boolean} [options.allowCreateWorksheet=false] — Show "New worksheet…" option in single mode
   * @param {function} [options.optionFormat] — ('select' mode only) Custom option-label
   *        builder: (ColumnInfo) => string. Omit for the default format.
   * @param {function} [options.filter] — Extra predicate (ColumnInfo) => boolean,
   *        evaluated on every discovery (so it may read live state). Omit for all.
   */
  constructor(container, context, options) {
    // Runtime handle: kept raw in Alpine view-model data (see non-reactive.js).
    nonReactive(this);
    this._container = container;
    this._ctx = context;
    this._mode = options.mode || 'single';
    this._optionFormat = typeof options.optionFormat === 'function' ? options.optionFormat : null;
    this._filter = typeof options.filter === 'function' ? options.filter : null;
    this._types = options.types
      ? (options.types instanceof Set ? options.types : new Set(options.types))
      : null;
    this._minCount = options.minCount || 0;
    this._maxCount = options.maxCount ?? Infinity;
    this._onChange = options.onChange || null;
    this._allowCreateWorksheet = Boolean(options.allowCreateWorksheet);

    // Selection state
    this._selectedKey = null;            // single mode
    this._selectedKeys = new Set();      // multi mode

    // EventBus subscriptions
    this._unsubs = [];
    const refresh = () => this.refresh();
    const refreshWorksheets = () => this.refresh({ keepCheckboxFocus: true });
    const eb = context.eventBus;
    eb.on('state:saved', refresh);
    this._unsubs.push(() => eb.off('state:saved', refresh));
    const onMod = ({ moduleId }) => { if (moduleId === 'worksheet') refreshWorksheets(); };
    eb.on('module:added', onMod);
    this._unsubs.push(() => eb.off('module:added', onMod));
    eb.on('module:removed', onMod);
    this._unsubs.push(() => eb.off('module:removed', onMod));
    eb.on('worksheet:dataChanged', refreshWorksheets);
    this._unsubs.push(() => eb.off('worksheet:dataChanged', refreshWorksheets));
    const onRemote = ({ instanceIds }) => {
      if (!instanceIds.length) return;
      // Sync can replace a stored worksheet even when it has no live model.
      const worksheets = createSource(context.stateManager).list({ modules: ['worksheet'] });
      if (worksheets.some(({ instanceId }) => instanceIds.includes(instanceId))) refreshWorksheets();
    };
    eb.on('state:remote-changed', onRemote);
    this._unsubs.push(() => eb.off('state:remote-changed', onRemote));

    this._render();
  }

  /** Sentinel value returned when "new worksheet" is selected. */
  static NEW_WORKSHEET = '__create_worksheet__';

  /** Column ID used for "new column in existing sheet" entries. */
  static NEW_COLUMN = NEW_COLUMN_ID;

  /**
   * Whether this picker uses single-selection semantics (one <select>).
   * Both 'single' and the additive 'select' mode are single-selection; only
   * 'multi' uses the checkbox-set path. Keeps existing modes byte-unchanged.
   * @returns {boolean}
   */
  _isSingle() {
    return this._mode === 'single' || this._mode === 'select';
  }

  /** Current selection — returns a ref, NEW_WORKSHEET sentinel, or null. */
  get value() {
    if (this._isSingle()) {
      if (this._selectedKey === ColumnPicker.NEW_WORKSHEET) return ColumnPicker.NEW_WORKSHEET;
      return this._selectedKey ? keyToRef(this._selectedKey) : null;
    }
    return [...this._selectedKeys].map(k => keyToRef(k));
  }

  /** Programmatically set selection. */
  set value(refs) {
    this._applySelection(refs);
    this._render();
  }

  /**
   * Die Auswahl nachziehen, OHNE neu zu zeichnen, wenn sich nichts ändert.
   *
   * Der `value`-Setter endet in `_render()`, und `_render()` ersetzt den
   * Inhalt des Containers (`replaceChildren`) — also auch das `<select>`
   * beziehungsweise das Kästchen, dessen `change`-Behandlung gerade auf dem
   * Stapel liegt. Wer aus dem eigenen `onChange` heraus zurückschreibt
   * („eine Senke, zwei Aufrufer"), reißt sich damit den Fokus weg: nach der
   * Auswahl steht der Fokus auf `<body>`, und in der Mehrfachauswahl kann
   * per Tastatur genau ein Kästchen gesetzt werden.
   *
   * Darum: identische Auswahl → gar nichts tun; fremde Auswahl bei
   * fokussiertem Picker → Zustand übernehmen, aber nicht neu zeichnen
   * (dieselbe Zurückhaltung wie `refresh()`, `:308`).
   *
   * @param {object|object[]|null} refs  Spaltenbezug, Liste davon, oder null
   * @returns {boolean} ob neu gezeichnet wurde
   */
  syncValue(refs) {
    const before = this._selectionKey();
    this._applySelection(refs);
    if (this._selectionKey() === before) return false;
    if (isPickerFocused(this._container)) return false;
    this._render();
    return true;
  }

  /** Die Auswahl übernehmen, ohne zu zeichnen. */
  _applySelection(refs) {
    if (this._isSingle()) {
      const ref = (refs && !refs.instanceId && Array.isArray(refs)) ? (refs[0] || null) : refs;
      this._selectedKey = ref ? refToKey(ref) : null;
    } else {
      this._selectedKeys = new Set(
        (Array.isArray(refs) ? refs : (refs ? [refs] : [])).map(r => refToKey(r))
      );
    }
  }

  /**
   * Die aktuelle Auswahl als vergleichbare Zeichenkette. Sortiert, damit die
   * Reihenfolge der Mehrfachauswahl keinen Unterschied vortäuscht.
   * @returns {string}
   */
  _selectionKey() {
    return this._isSingle()
      ? (this._selectedKey ?? '')
      : [...this._selectedKeys].sort().join('|');
  }

  /**
   * Re-scan columns and re-render. A selected column that is gone, or whose data
   * no longer fits (`types`, `minCount`), stays selected and is shown as such:
   * only the user changes a stored reference. Discarded, with `onChange`, is a
   * column the `filter` rules out (e.g. Y picked as X) and the "new column" of a
   * sheet that is gone.
   * Solange ein Arbeitsblatt nicht lesbar ist (`not_loaded`, siehe
   * `worksheetsReadable`), nur zeichnen.
   * @param {{ keepCheckboxFocus?: boolean }} [options] redraw a focused checkbox list after a worksheet change
   */
  refresh({ keepCheckboxFocus = false } = {}) {
    const active = isPickerFocused(this._container) ? document.activeElement : null;
    const focusKey = keepCheckboxFocus && !this._isSingle() ? active?.getAttribute('data-col-key') : null;
    if (active && !focusKey) return;

    const ruledOut = worksheetsReadable(this._ctx.stateManager)
      ? this._unofferedKeys(this._discover()).filter((k) => this._isRuledOut(k))
      : [];
    if (this._isSingle()) {
      if (ruledOut.length > 0) this._selectedKey = null;
    } else {
      for (const k of ruledOut) this._selectedKeys.delete(k);
    }

    this._render();
    if (focusKey) {
      const checkbox = /** @type {HTMLInputElement|null} */ (
        this._container.querySelector(`input[data-col-key="${CSS.escape(focusKey)}"]`)
      );
      checkbox?.focus({ preventScroll: true });
    }
    if (ruledOut.length > 0 && this._onChange) this._onChange(this.value);
  }

  /**
   * Filter austauschen und neu zeichnen. Schreibt nichts zurück: eine Auswahl,
   * die der neue Filter nicht mehr anbietet, bleibt im Wert, `onChange` bleibt aus.
   * @param {((col: ColumnInfo) => boolean)|null} fn
   * @returns {void}
   */
  setFilter(fn) {
    this._filter = typeof fn === 'function' ? fn : null;
    this._render();
  }

  /** Clean up. */
  destroy() {
    for (const fn of this._unsubs) fn();
    this._unsubs = [];
    this._container.replaceChildren();
  }

  // ── Private ────────────────────────────────────────────────────

  _discover() {
    const cols = discoverColumns(this._ctx.stateManager, {
      types: this._types,
      minCount: this._minCount,
      maxCount: this._maxCount,
    });
    return this._filter ? cols.filter(this._filter) : cols;
  }

  /**
   * The selected keys without an entry in the list.
   * @param {ColumnInfo[]} cols the offered columns
   * @returns {string[]}
   */
  _unofferedKeys(cols) {
    const offered = new Set(cols.map((c) => refToKey(c)));
    if (this._allowCreateWorksheet) {
      offered.add(ColumnPicker.NEW_WORKSHEET);
      for (const g of groupColumnsBySheet(cols)) offered.add(g.newColumnKey);
    }
    const selected = this._isSingle() ? [this._selectedKey] : [...this._selectedKeys];
    return selected.filter((k) => k && !offered.has(k));
  }

  /**
   * Whether an unoffered key is to be discarded: a "new column" without its
   * sheet, or an existing column the `filter` rejects.
   * @param {string} key
   * @returns {boolean}
   */
  _isRuledOut(key) {
    if (key.endsWith(`|${ColumnPicker.NEW_COLUMN}`)) return true;
    if (!this._filter) return false;
    const col = discoverColumns(this._ctx.stateManager).find((c) => refToKey(c) === key);
    return col !== undefined && !this._filter(col);
  }

  /**
   * The selected columns that are gone or no longer fit, as entries of the list.
   * None while a worksheet is not readable: missing then means "not loaded yet".
   * @param {ColumnInfo[]} cols the offered columns
   * @returns {Array<{ key: string, label: string }>}
   */
  _unavailable(cols) {
    const keys = this._unofferedKeys(cols);
    if (keys.length === 0 || !worksheetsReadable(this._ctx.stateManager)) return [];
    return keys.filter((k) => !this._isRuledOut(k)).map((key) => {
      const col = columnOf(this._ctx.stateManager, keyToRef(key));
      return { key, label: col ? this._t('unsuitable', { name: col.name || col.shortName || '?' }) : this._t('missing') };
    });
  }

  _t(key, vars) {
    return this._ctx.i18n.t(`ui.columnPicker.${key}`, vars);
  }

  _render() {
    const cols = this._discover();
    if (this._mode === 'single' || this._mode === 'select') {
      this._renderSingle(cols);
    } else {
      this._renderMulti(cols);
    }
  }

  // ── Single-select (dropdown) ───────────────────────────────────

  _renderSingle(cols) {
    const unavailable = this._unavailable(cols);
    if (cols.length === 0 && unavailable.length === 0 && !this._allowCreateWorksheet) {
      this._container.replaceChildren(
        h('div', { class: 'col-picker col-picker--single' },
          h('select', { class: 'field col-picker__select', disabled: true },
            h('option', null, this._t('noColumns')),
          ),
        ),
      );
      return;
    }

    const opts = [
      h('option', { value: '' }, this._t('placeholder')),
      ...unavailable.map(({ key, label }) => h('option', { value: key, selected: true }, label)),
    ];

    // "New worksheet…" option
    if (this._allowCreateWorksheet) {
      opts.push(h('option', {
        value: '__create_worksheet__',
        selected: this._selectedKey === ColumnPicker.NEW_WORKSHEET,
      }, `+ ${this._t('newWorksheet')}`));
    }

    // Grouped by unique sheet key (instanceId|sheetId) to keep same-named sheets separate
    for (const { items, newColumnKey } of groupColumnsBySheet(cols)) {
      const group = items[0].sheetName;
      const optgroup = h('optgroup', { label: group });
      for (const c of items) {
        const key = refToKey(c);
        // 'select' mode may supply a custom label builder; the default
        // (and all of 'single' mode) is byte-unchanged.
        const label = this._optionFormat
          ? this._optionFormat(c)
          : `${c.shortName} ${c.columnName} (n=${c.valueCount})`;
        optgroup.append(h('option', {
          value: key,
          selected: key === this._selectedKey,
        }, label));
      }
      // "+ new column" at end of each sheet group
      if (this._allowCreateWorksheet) {
        optgroup.append(h('option', {
          value: newColumnKey,
          selected: newColumnKey === this._selectedKey,
        }, `+ ${this._t('newColumn')}`));
      }
      opts.push(optgroup);
    }

    const sel = h('select', { class: 'field col-picker__select' }, opts);
    this._container.replaceChildren(
      h('div', { class: 'col-picker col-picker--single' }, sel),
    );

    sel.addEventListener('change', () => {
      this._selectedKey = sel.value || null;
      if (this._onChange) this._onChange(this.value);
    });
  }

  // ── Multi-select (checkbox list) ───────────────────────────────

  _renderMulti(cols) {
    const unavailable = this._unavailable(cols);
    if (cols.length === 0 && unavailable.length === 0) {
      this._container.replaceChildren(
        h('div', { class: 'col-picker col-picker--multi' },
          h('div', { class: 'col-picker__hint' }, this._t('noColumns')),
        ),
      );
      return;
    }

    // Group by unique sheet key (instanceId|sheetId) to keep same-named sheets separate
    const groupOrder = [];
    const grouped = {};
    for (const c of cols) {
      const gk = `${c.instanceId}|${c.sheetId}`;
      if (!grouped[gk]) {
        grouped[gk] = [];
        groupOrder.push(gk);
      }
      grouped[gk].push(c);
    }

    const root = h('div', { class: 'col-picker col-picker--multi' });
    if (unavailable.length > 0) {
      root.append(h('div', { class: 'col-picker__group' }, unavailable.map(({ key, label }) => h('label', { class: 'col-picker__item' },
        h('input', { type: 'checkbox', 'data-col-key': key, checked: true }),
        h('span', { class: 'col-picker__name' }, label)))));
    }
    for (const gk of groupOrder) {
      const items = grouped[gk];
      const group = items[0].sheetName;
      const groupEl = h('div', { class: 'col-picker__group' },
        h('div', { class: 'col-picker__group-label' }, group),
      );
      for (const c of items) {
        const key = refToKey(c);
        groupEl.append(
          h('label', { class: 'col-picker__item' },
            h('input', {
              type: 'checkbox',
              'data-col-key': key,
              checked: this._selectedKeys.has(key),
            }),
            h('span', { class: 'col-picker__name' }, `${c.shortName} – ${c.columnName}`),
            h('span', { class: 'col-picker__count' }, `n=${c.valueCount}`),
          ),
        );
      }
      root.append(groupEl);
    }

    this._container.replaceChildren(root);

    this._container.querySelectorAll('input[type="checkbox"]').forEach(cb => {
      cb.addEventListener('change', () => {
        const key = cb.dataset.colKey;
        if (cb.checked) this._selectedKeys.add(key);
        else this._selectedKeys.delete(key);
        if (this._onChange) this._onChange(this.value);
      });
    });
  }
}
