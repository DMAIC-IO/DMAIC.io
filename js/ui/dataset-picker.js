/**
 * D.Mike — DatasetPicker Component (dataset-picker.js)
 *
 * Generic, reusable column-selection widget for analysis modules.
 * Supports configurable "slots" (e.g. X, Y, Value, Group) and
 * optional multi-dataset mode (add / remove dataset rows).
 *
 * Usage:
 *
 *   // Single dataset — Probability Plot (one numeric column)
 *   const picker = new DatasetPicker(el, context, {
 *     slots: [
 *       { key: 'value', label: 'Wertespalte', types: ['numeric'], minCount: 2, required: true },
 *     ],
 *     onChange: (datasets) => { ... },
 *   });
 *
 *   // Single dataset — Boxplot grouped (value + group)
 *   const picker = new DatasetPicker(el, context, {
 *     slots: [
 *       { key: 'value', label: 'Wertespalte', types: ['numeric'], required: true },
 *       { key: 'group', label: 'Gruppierung', group: true },
 *     ],
 *     onChange: (datasets) => { ... },
 *   });
 *
 *   // Multi-dataset — XY-Plot (X + Y + optional Group per dataset)
 *   const picker = new DatasetPicker(el, context, {
 *     multi: true,
 *     slots: [
 *       { key: 'x', label: 'X', types: ['numeric'], minCount: 2, required: true },
 *       { key: 'y', label: 'Y', types: ['numeric'], minCount: 2, required: true },
 *       { key: 'group', label: 'G', group: true },
 *     ],
 *     onChange: (datasets) => { ... },
 *   });
 *
 * Slot options:
 *   key       — Unique identifier (used in returned dataset objects)
 *   label     — Short label shown in the UI (e.g. "X", "V", "G")
 *   types     — Column type filter (default: all types)
 *   minCount  — Minimum non-null values (default: 0)
 *   maxCount  — Maximum non-null values (default: Infinity)
 *   required  — If true, dataset is incomplete without this column
 *   group     — If true, shows "no grouping" placeholder; accepts any type
 *   helpKey   — Kontexthilfe-Schlüssel der Beschriftung (Alt-Taste), z. B. `modules.<id>.actions.setColumn.help`; ohne ihn kein Fragezeichen
 *
 * Row extension (optional, `options.rowExtension`):
 *   keys   — Row properties the extension owns (kept on every row)
 *   empty  — () => `{ <key>: value }` for a new row
 *   render — (container, value, update, rowIdx) => void; called once per row
 *            into a `div.ds-picker__extension` after the slots. `value` holds
 *            the extension keys of the row; `update(next)` merges them in,
 *            fires onChange and re-renders; `update(next, { render: false })`
 *            skips the re-render, so a value edit keeps focus and the click
 *            that ended it. Das Widget `dataset-picker` baut sie aus
 *            `datasets(…, { extension })` (`widgets/dataset-picker/extension.js`).
 *
 * Collapsing (multi mode, two or more rows): a toggle at the far left of each
 * header hides the row's slots and extension and shows the chosen columns
 * instead. View state only — it follows its row, is never part of `value` and
 * is not persisted.
 *
 * Returned datasets:  [{ x: ref|null, y: ref|null, group: ref|null }, ...]
 * plus every `rowExtension.keys` entry per row when a row extension is set.
 * In single mode the array always has length 1.
 */

import { discoverColumns, refToKey, keyToRef, isPickerFocused } from './column-picker.js';
import { h } from '../core/dom.js';
import { nonReactive } from '../core/non-reactive.js';
import { icon } from '../core/icon.js';

/**
 * Der Spaltenfilter EINES Slots: `types`, `minCount`, `maxCount`. `group` und
 * `required` filtern nicht.
 *
 * @param {{ types?: string[], minCount?: number, maxCount?: number }} slot
 * @returns {{ types?: string[], minCount?: number, maxCount?: number }}
 */
export function slotFilter(slot) {
  const filter = {};
  if (slot.types) filter.types = slot.types;
  if (slot.minCount != null) filter.minCount = slot.minCount;
  if (slot.maxCount != null) filter.maxCount = slot.maxCount;
  return filter;
}

// ── DatasetPicker ──────────────────────────────────────────────────

/** Column selection widget for analysis modules with configurable slots and optional several data sets. */
export class DatasetPicker {
  /**
   * @param {HTMLElement} container
   * @param {Object} context — { eventBus, stateManager, i18n }
   * @param {Object} options
   * @param {Array<Object>} options.slots — Slot definitions
   * @param {boolean} [options.multi=false] — Allow multiple datasets
   * @param {function} [options.onChange] — Called with datasets array
   * @param {string[]} [options.colors] — Optional per-dataset color indicators
   * @param {string} [options.addHelpKey] — Kontexthilfe-Schlüssel für den Knopf „Datensatz hinzufügen“ (z. B. `modules.<id>.fields.datasets.help`, wie es das Widget `dataset-picker` übergibt)
   * @param {{ keys: string[], empty: function(): Object, render: function(HTMLElement, Object, function(Object, {render?: boolean}=): void, number): void }} [options.rowExtension]
   *   — An extra per-row value with its own controls (see file header)
   */
  constructor(container, context, options) {
    // Runtime handle: kept raw in Alpine view-model data (see non-reactive.js).
    nonReactive(this);
    this._container = container;
    this._ctx = context;
    this._slots = options.slots || [];
    this._multi = Boolean(options.multi);
    this._onChange = options.onChange || null;
    this._colors = options.colors || null;
    this._addHelpKey = options.addHelpKey || null;
    this._ext = options.rowExtension || null;

    // Datasets: array of objects mapping slotKey → ref|null
    this._datasets = [this._emptyDataset()];
    // Collapsed flag per row, aligned with _datasets (view state, not in `value`).
    this._collapsed = [false];

    // EventBus subscriptions
    this._unsubs = [];
    const eb = context.eventBus;
    const refresh = () => this._refresh();
    eb.on('state:saved', refresh);
    this._unsubs.push(() => eb.off('state:saved', refresh));
    const onMod = ({ moduleId }) => { if (moduleId === 'worksheet') refresh(); };
    eb.on('module:added', onMod);
    this._unsubs.push(() => eb.off('module:added', onMod));
    eb.on('module:removed', onMod);
    this._unsubs.push(() => eb.off('module:removed', onMod));
    eb.on('worksheet:dataChanged', refresh);
    this._unsubs.push(() => eb.off('worksheet:dataChanged', refresh));

    this._render();
  }

  // ── Public API ──────────────────────────────────────────────────

  /** Current datasets. */
  get value() {
    return this._datasets.map(ds => ({ ...ds }));
  }

  /** Programmatically set datasets. */
  set value(datasets) {
    const list = Array.isArray(datasets) ? datasets : (datasets ? [datasets] : []);
    const prev = this._datasets;
    const prevCollapsed = this._collapsed;
    this._datasets = list.map(ds => {
      const obj = this._emptyDataset();
      for (const slot of this._slots) {
        obj[slot.key] = ds[slot.key] || null;
      }
      if (this._ext) for (const k of this._ext.keys) if (ds[k] !== undefined && ds[k] !== null) obj[k] = ds[k];
      if (typeof ds.id === 'string' && ds.id !== '') obj.id = ds.id;
      return obj;
    });
    if (this._datasets.length === 0) this._datasets.push(this._emptyDataset());
    this._collapsed = this._carryCollapsed(prev, prevCollapsed);
    this._render();
  }

  /**
   * Take over a value without re-rendering when it is equal or the picker has
   * focus (a re-render would drop the running choice). With focus the picker
   * keeps its own rows and takes over only the row ids the model assigned, and
   * those only if the row count and every slot of every row match (all or
   * nothing): after a row was removed, inserted or moved elsewhere (agent,
   * undo), a position names a different row, which would get a foreign id.
   * @param {Array<Object>} rows
   */
  syncValue(rows) {
    const list = Array.isArray(rows) ? rows : (rows ? [rows] : []);
    const extKeys = this._ext ? this._ext.keys : [];
    const slotsOf = (ds) => this._slots.map((s) => ds?.[s.key] || null);
    const key = (arr) => JSON.stringify(arr.map((ds) => [
      ...slotsOf(ds),
      ...extKeys.map((k) => ds?.[k] ?? null),
      ds?.id ?? null,
    ]));
    if (key(list) === key(this._datasets)) return;
    if (isPickerFocused(this._container)) {
      // Ids are not shown, and a row sent back without its id would get a new one.
      const slotKey = (arr) => JSON.stringify(arr.map(slotsOf));
      if (slotKey(list) !== slotKey(this._datasets)) return;
      list.forEach((ds, i) => {
        if (typeof ds?.id === 'string' && ds.id !== '') this._datasets[i].id = ds.id;
      });
      return;
    }
    this.value = rows;
  }

  /** Refresh column lists (called automatically on worksheet changes). */
  refresh() {
    this._refresh();
  }

  /** Clean up event listeners. */
  destroy() {
    for (const fn of this._unsubs) fn();
    this._unsubs = [];
    this._container.replaceChildren();
  }

  // ── Private ─────────────────────────────────────────────────────

  _t(key, vars) {
    return this._ctx.i18n.t(`ui.datasetPicker.${key}`, vars);
  }

  _emptyDataset() {
    const ds = {};
    for (const slot of this._slots) ds[slot.key] = null;
    if (this._ext) Object.assign(ds, this._ext.empty());
    return ds;
  }

  /**
   * Collapsed flags for the new rows: by row id when the new row has one,
   * else by position when the row count is unchanged.
   */
  _carryCollapsed(prev, prevCollapsed) {
    const byId = new Map();
    prev.forEach((ds, i) => { if (ds.id) byId.set(ds.id, Boolean(prevCollapsed[i])); });
    const samePositions = prev.length === this._datasets.length;
    return this._datasets.map((ds, i) => {
      if (ds.id && byId.has(ds.id)) return byId.get(ds.id);
      if (!ds.id && samePositions) return Boolean(prevCollapsed[i]);
      return false;
    });
  }

  /** Only rows that can be collapsed count as collapsed (multi mode, two or more rows). */
  _isCollapsed(idx) {
    return this._multi && this._datasets.length > 1 && Boolean(this._collapsed[idx]);
  }

  /** Chosen columns of a row as "C1 Name · C2 Name"; empty when none is chosen. */
  _summary(idx) {
    const ds = this._datasets[idx];
    const parts = [];
    for (const slot of this._slots) {
      const ref = ds[slot.key];
      if (!ref) continue;
      const key = refToKey(ref);
      const col = this._discoverForSlot(slot).find((c) => refToKey(c) === key);
      if (col) parts.push(`${col.shortName} ${col.columnName}`.trim());
    }
    return parts.join(' · ');
  }

  /** Discover columns for a given slot config. */
  _discoverForSlot(slot) {
    return discoverColumns(this._ctx.stateManager, slotFilter(slot));
  }

  /** Refresh without thrashing open dropdowns. */
  _refresh() {
    if (isPickerFocused(this._container)) return;
    this._render();
  }

  // ── Rendering ───────────────────────────────────────────────────

  _render() {
    this._container.replaceChildren(this._buildEl());
    this._bindEvents();
  }

  _buildEl() {
    const root = h('div', { class: 'ds-picker' });

    for (let i = 0; i < this._datasets.length; i++) {
      root.append(this._buildDatasetEl(i));
    }

    if (this._multi) {
      root.append(
        h('button', { class: 'ds-picker__add-btn', 'data-action': 'add-dataset', 'data-help-key': this._addHelpKey || false },
          `+ ${this._t('addDataset')}`),
      );
    }

    return root;
  }

  _buildDatasetEl(idx) {
    const ds = this._datasets[idx];
    const showHeader = this._multi;
    const color = this._colors
      ? this._colors[idx % this._colors.length]
      : null;

    const collapsible = showHeader && this._datasets.length > 1;
    const collapsed = this._isCollapsed(idx);
    const item = h('div', {
      class: collapsed ? 'ds-picker__item ds-picker__item--collapsed' : 'ds-picker__item',
      'data-ds-idx': idx,
    });

    if (showHeader) {
      const header = h('div', { class: 'ds-picker__header' });
      if (collapsible) {
        // Far left on purpose: the remove button (×) stays alone at the right edge.
        const label = this._t(collapsed ? 'expand' : 'collapse');
        header.append(
          h('button', {
            type: 'button',
            class: 'ds-picker__toggle-btn',
            'data-action': 'toggle-dataset',
            'data-ds-idx': idx,
            'aria-expanded': collapsed ? 'false' : 'true',
            'aria-label': label,
            title: label,
          }, icon(collapsed ? 'nav.expand-right' : 'nav.expand-down', { size: 'sm' })),
        );
      }
      if (color) {
        header.append(h('span', { class: 'ds-picker__color', style: `background:${color}` }));
      }
      header.append(h('span', {
        class: collapsible ? 'ds-picker__title ds-picker__title--toggle' : 'ds-picker__title',
        'data-ds-idx': idx,
      }, this._t('datasetLabel', { n: idx + 1 })));
      if (collapsed) {
        const summary = this._summary(idx);
        header.append(h('span', { class: 'ds-picker__summary', title: summary || false }, summary));
      }
      if (this._datasets.length > 1) {
        header.append(
          h('button', {
            class: 'ds-picker__remove-btn',
            'data-action': 'remove-dataset',
            'data-ds-idx': idx,
          }, '×'),
        );
      }
      item.append(header);
    }

    const slots = h('div', { class: 'ds-picker__slots' });
    for (const slot of this._slots) {
      slots.append(this._buildSlotEl(slot, ds[slot.key], idx));
    }
    item.append(slots);

    if (this._ext) {
      const extEl = h('div', { class: 'ds-picker__extension', 'data-ds': idx });
      const update = (next, opts) => {
        Object.assign(this._datasets[idx], next);
        this._fireChange();
        if (opts?.render !== false) this._render();
      };
      this._ext.render(extEl, Object.fromEntries(this._ext.keys.map((k) => [k, ds[k]])), update, idx);
      item.append(extEl);
    }

    return item;
  }

  _buildSlotEl(slot, currentRef, dsIdx) {
    const columns = this._discoverForSlot(slot);
    const currentKey = currentRef ? refToKey(currentRef) : '';

    let select;
    if (columns.length === 0) {
      select = h('select', {
        class: 'ds-picker__select', 'data-ds': dsIdx, 'data-slot': slot.key, disabled: true,
      }, h('option', null, this._t('noColumns')));
    } else {
      const placeholder = slot.group
        ? this._t('groupNone')
        : this._t('selectColumn');
      select = h('select', { class: 'ds-picker__select', 'data-ds': dsIdx, 'data-slot': slot.key });
      select.append(h('option', { value: '' }, placeholder));

      const grouped = {};
      for (const c of columns) (grouped[c.sheetName] ||= []).push(c);
      for (const [group, cols] of Object.entries(grouped)) {
        const optgroup = h('optgroup', { label: group });
        for (const c of cols) {
          const key = refToKey(c);
          optgroup.append(
            h('option', { value: key, selected: key === currentKey },
              `${c.shortName} ${c.columnName} (n=${c.valueCount})`),
          );
        }
        select.append(optgroup);
      }
    }

    return h('div', { class: 'ds-picker__slot' },
      h('span', { class: 'ds-picker__slot-label', title: slot.title || false, 'data-help-key': slot.helpKey || false }, slot.label),
      select,
    );
  }

  // ── Events ──────────────────────────────────────────────────────

  _bindEvents() {
    // Select changes
    this._container.querySelectorAll('.ds-picker__select').forEach(sel => {
      sel.addEventListener('change', () => {
        const dsIdx = parseInt(sel.dataset.ds, 10);
        const slotKey = sel.dataset.slot;
        this._datasets[dsIdx][slotKey] = sel.value ? keyToRef(sel.value) : null;
        this._fireChange();
      });
    });

    // Add dataset
    const addBtn = this._container.querySelector('[data-action="add-dataset"]');
    if (addBtn) {
      addBtn.addEventListener('click', () => {
        this._datasets.push(this._emptyDataset());
        this._collapsed.push(false);
        this._render();
        this._fireChange();
      });
    }

    this._bindToggle();

    // Remove dataset
    this._container.querySelectorAll('[data-action="remove-dataset"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.dsIdx, 10);
        if (this._datasets.length > 1) {
          this._datasets.splice(idx, 1);
          this._collapsed.splice(idx, 1);
          if (this._datasets.length === 1) this._collapsed = [false];
          this._render();
          this._fireChange();
        }
      });
    });
  }

  _bindToggle() {
    const toggle = (idx) => {
      this._collapsed[idx] = !this._collapsed[idx];
      this._render();
      this._container.querySelector(`[data-action="toggle-dataset"][data-ds-idx="${idx}"]`)?.focus();
    };
    this._container.querySelectorAll('[data-action="toggle-dataset"]').forEach((btn) => {
      btn.addEventListener('click', () => toggle(parseInt(btn.dataset.dsIdx, 10)));
    });
    this._container.querySelectorAll('.ds-picker__title--toggle').forEach((title) => {
      title.addEventListener('click', () => toggle(parseInt(title.dataset.dsIdx, 10)));
    });
  }

  _fireChange() {
    if (this._onChange) this._onChange(this.value);
  }
}
