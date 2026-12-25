/**
 * chart-editor.js — Shared chart editor panel building blocks.
 * Provides reusable DOM builder functions for chart editor panels.
 * Used by all chart modules (histogram, xy-plot, etc.) to ensure
 * consistent editor UI across the application.
 *
 * @module chart-editor
 */

// Import shared components (used locally) and re-export for consumers
import { parseRGBA, rgbaStr, rgbaToHex, parseHex, openColorPicker } from '../color-picker.js';
import { createSliderInput, createSliderRow } from '../slider.js';
export { parseRGBA, rgbaStr, rgbaToHex, parseHex, openColorPicker };
export { createSliderInput, createSliderRow };

import { esc } from '../html-utils.js';
export { esc };

import { h } from '../dom.js';
import { icon } from '../icon.js';
import { parseNumber, formatNumber } from '../number-format.js';
import { edCaption } from './editor-help.js';
import { HATCH_PATTERNS } from './hatch-patterns.js';
export { edCaption };

// ── Captions ─────────────────────────────────────────────────

/**
 * Caption of an editor row: a plain text, or an `edCaption` (text plus help
 * key, see editor-help.js).
 * @typedef {string|{ text: string, help: string }} EdCaption
 */

/**
 * Shown text of a caption.
 * @param {EdCaption} label
 * @returns {string}
 */
function captionText(label) {
  return label && typeof label === 'object' ? label.text : String(label ?? '');
}

/**
 * Append a caption to `lbl`. With a help key the text sits in a span that
 * anchors its context help; the question mark lies on the end of the text
 * (`context-help-anchor--overlay`), so it never covers the control beside it.
 * @param {HTMLElement} lbl
 * @param {EdCaption} label
 */
export function appendCaption(lbl, label) {
  if (!label || typeof label !== 'object' || !label.help) {
    lbl.append(captionText(label));
    return;
  }
  const span = document.createElement('span');
  span.className = 'context-help-anchor--overlay';
  span.dataset.helpKey = label.help;
  span.textContent = label.text;
  lbl.append(span);
}

// ── Chart Size ───────────────────────────────────────────────

/** Bounds of a fixed chart side in px (chart editor "Größe"). */
export const CHART_SIZE_MIN = 100;
export const CHART_SIZE_MAX = 4000;

/**
 * Normalize a fixed chart side: empty / non-numeric → `null` (auto),
 * otherwise rounded and clamped to 100–4000 px.
 * @param {*} v - raw value (number or input string)
 * @returns {number|null}
 */
export function normalizeChartSize(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.min(CHART_SIZE_MAX, Math.max(CHART_SIZE_MIN, Math.round(n)));
}

// ── Low-Level Element Builders ───────────────────────────────

/**
 * Titles of the collapsible sections the user opened. Module-level, so the
 * state survives an editor rebuild and lasts until the page reloads.
 * @type {Set<string>}
 */
const _openSections = new Set();

/**
 * Create an editor section with title. By default the section is
 * collapsible: it starts closed (unless opened before under the same title)
 * and a click on the title toggles it.
 * @param {string} title
 * @param {{ collapsible?: boolean }} [opts] - `collapsible: false` keeps a static, always visible section
 * @returns {HTMLElement}
 */
export function edSection(title, opts = {}) {
  const div = document.createElement('div');
  div.className = 'dmike-chart-ed-section';
  if (opts.collapsible === false) {
    const titleEl = document.createElement('div');
    titleEl.className = 'dmike-chart-ed-section-title';
    titleEl.textContent = title;
    div.appendChild(titleEl);
    return div;
  }
  div.classList.add('dmike-chart-ed-section--collapsible');
  const titleEl = document.createElement('button');
  titleEl.type = 'button';
  titleEl.className = 'dmike-chart-ed-section-title';
  const text = document.createElement('span');
  text.textContent = title;
  const chevron = icon('nav.expand-down', { size: 'sm', cls: 'dmike-chart-ed-section-chevron' });
  titleEl.append(text, chevron);
  const setOpen = (open) => {
    div.classList.toggle('open', open);
    titleEl.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) _openSections.add(title); else _openSections.delete(title);
  };
  setOpen(_openSections.has(title));
  titleEl.addEventListener('click', () => setOpen(!div.classList.contains('open')));
  div.appendChild(titleEl);
  return div;
}

/**
 * Legend section: the show-legend checkbox, the legend font size and —
 * while the legend is shown — the entry order, reorderable by drag & drop
 * and by up/down buttons, with an eye per entry to drop it from the legend.
 * @param {{ show: boolean, entries: Array<{key: string, label: string, color?: string}>,
 *   hidden?: string[], size?: number,
 *   onToggle: function(boolean): void, onReorder: function(string[]): void,
 *   onToggleEntry?: function(string): void, onSize?: function(number): void }} opts
 *   entries in current order; hidden lists the keys left out of the legend;
 *   onReorder is called with the new key list, onToggleEntry with the key
 *   whose eye was clicked; onSize after each slider move (no editor rebuild)
 * @param {function(string): string} t - editor translation function
 * @returns {HTMLElement}
 */
export function edLegendSection({ show, entries, hidden = [], size, onToggle, onReorder, onToggleEntry, onSize }, t) {
  const sec = edSection(t('legend'));
  sec.dataset.edSection = 'legend';
  sec.appendChild(edCheckboxRow(edCaption(t('showLegend'), '', 'showLegend'), show, onToggle, 'showLegend'));
  if (onSize) {
    sec.appendChild(edRangeRow(edCaption(t('legendFontSize'), '', 'legendFontSize'), size ?? 11, onSize, FONT_SIZE_MIN, FONT_SIZE_MAX, 1));
  }
  if (show && entries.length >= 1) sec.appendChild(edLegendOrderList(entries, hidden, onReorder, onToggleEntry, t));
  return sec;
}

/**
 * Legend order block: one row per legend entry (no caption), each ending
 * with an eye that shows or hides the entry in the legend.
 * @param {Array<{key: string, label: string, color?: string}>} entries - in current order
 * @param {string[]} hidden - keys of the entries left out of the legend
 * @param {function(string[]): void} onReorder - called with the new key list
 * @param {function(string): void} [onToggleEntry] - called with the entry key
 * @param {function(string): string} t - editor translation function
 * @returns {HTMLElement}
 */
function edLegendOrderList(entries, hidden, onReorder, onToggleEntry, t) {
  const sec = document.createElement('div');
  sec.dataset.edSection = 'legendOrder';
  const keys = entries.map(e => e.key);
  const move = (from, to) => {
    if (from === to || from < 0 || to < 0 || from >= keys.length || to >= keys.length) return;
    const next = keys.slice();
    const [k] = next.splice(from, 1);
    next.splice(to, 0, k);
    onReorder(next);
  };
  const list = document.createElement('div');
  list.className = 'dmike-chart-ed-legend-list';
  let dragFrom = -1;
  const rows = [];
  entries.forEach((entry, i) => {
    const row = document.createElement('div');
    row.className = 'dmike-chart-ed-legend-row';
    row.draggable = true;
    row.dataset.legendKey = entry.key;
    const handle = icon('action.drag-handle', { size: 'sm', cls: 'dmike-chart-ed-legend-handle' });
    const swatch = document.createElement('span');
    swatch.className = 'dmike-chart-ed-legend-swatch';
    if (entry.color) swatch.style.background = entry.color;
    const label = document.createElement('span');
    label.className = 'dmike-chart-ed-legend-label';
    label.textContent = entry.label;
    const btn = (dir, iconName, aria, disabled, to) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dmike-chart-ed-btn-icon dmike-chart-ed-legend-move';
      b.dataset.move = dir;
      b.setAttribute('aria-label', aria);
      b.title = aria;
      b.disabled = disabled;
      b.appendChild(icon(iconName, { size: 'sm' }));
      b.addEventListener('click', () => move(i, to));
      return b;
    };
    const visible = !hidden.includes(entry.key);
    row.classList.toggle('is-hidden', !visible);
    const eye = edVisToggle(visible, () => onToggleEntry?.(entry.key));
    eye.type = 'button';
    eye.dataset.key = 'legendVisible';
    eye.title = t('legendEntryVisible');
    eye.setAttribute('aria-label', t('legendEntryVisible'));
    setVisToggle(eye, visible);
    row.append(handle, swatch, label,
      btn('up', 'nav.arrow-up', t('moveUp'), i === 0, i - 1),
      btn('down', 'nav.arrow-down', t('moveDown'), i === entries.length - 1, i + 1),
      eye);
    row.addEventListener('dragstart', (e) => {
      dragFrom = i;
      row.classList.add('is-dragging');
      try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', entry.key); } catch { /* ignore */ }
    });
    row.addEventListener('dragover', (e) => {
      if (dragFrom < 0) return;
      e.preventDefault();
      rows.forEach(r => r.classList.toggle('is-drop-target', r === row));
    });
    row.addEventListener('dragleave', () => row.classList.remove('is-drop-target'));
    row.addEventListener('drop', (e) => {
      e.preventDefault();
      const from = dragFrom;
      dragFrom = -1;
      rows.forEach(r => r.classList.remove('is-drop-target', 'is-dragging'));
      move(from, i);
    });
    row.addEventListener('dragend', () => {
      dragFrom = -1;
      rows.forEach(r => r.classList.remove('is-drop-target', 'is-dragging'));
    });
    rows.push(row);
    list.appendChild(row);
  });
  sec.appendChild(list);
  return sec;
}

/**
 * Create a checkbox row.
 * @param {EdCaption} label
 * @param {boolean} checked
 * @param {function} onChange - Called with (boolean)
 * @param {string} [key] - config key, set as data-key on the input
 * @returns {HTMLElement}
 */
export function edCheckboxRow(label, checked, onChange, key) {
  const lbl = document.createElement('label');
  lbl.className = 'dmike-chart-ed-check';
  const inp = document.createElement('input');
  inp.type = 'checkbox';
  inp.checked = checked;
  if (key) inp.dataset.key = key;
  inp.addEventListener('change', () => onChange(inp.checked));
  lbl.appendChild(inp);
  appendCaption(lbl, label);
  return lbl;
}

/**
 * Put two controls (checkbox rows or label + input rows) side by side in one
 * row, each taking half the width.
 * @param {HTMLElement} left
 * @param {HTMLElement} right
 * @returns {HTMLElement}
 */
export function edPairRow(left, right) {
  const r = document.createElement('div');
  r.className = 'dmike-chart-ed-pair-row';
  r.append(left, right);
  return r;
}

/**
 * Create a label + select row.
 * @param {EdCaption} label
 * @param {{ value: string, label: string }[]} options
 * @param {string} value - Current value
 * @param {function} onChange - Called with (string)
 * @returns {HTMLElement}
 */
export function edSelectRow(label, options, value, onChange) {
  const row = document.createElement('div');
  row.className = 'dmike-chart-ed-inline-row';
  const lbl = document.createElement('label');
  appendCaption(lbl, label);
  const sel = document.createElement('select');
  options.forEach(o => {
    const opt = document.createElement('option');
    opt.value = o.value;
    opt.textContent = o.label;
    if (String(o.value) === String(value)) opt.selected = true;
    sel.appendChild(opt);
  });
  sel.addEventListener('change', () => onChange(sel.value));
  row.appendChild(lbl);
  row.appendChild(sel);
  return row;
}

/**
 * Create a label + input row (fires on 'change').
 * @param {EdCaption} label
 * @param {string} type
 * @param {string|number} value
 * @param {function} onChange
 * @returns {HTMLElement}
 */
export function edInlineInput(label, type, value, onChange) {
  const row = document.createElement('div');
  row.className = 'dmike-chart-ed-inline-row';
  const lbl = document.createElement('label');
  appendCaption(lbl, label);
  const inp = document.createElement('input');
  inp.type = type;
  inp.value = value;
  inp.addEventListener('change', () => onChange(inp.value));
  row.appendChild(lbl);
  row.appendChild(inp);
  return row;
}

/**
 * Mark an editor input as invalid (class, `aria-invalid`, reason as title) or
 * clear the mark.
 * @param {HTMLInputElement} inp
 * @param {string|null} reason - null clears the mark
 * @param {string} [title] - title of the unmarked input
 */
export function setInvalid(inp, reason, title = '') {
  inp.classList.toggle('dmike-chart-ed-input--invalid', reason !== null);
  if (reason !== null) inp.setAttribute('aria-invalid', 'true');
  else inp.removeAttribute('aria-invalid');
  inp.title = reason ?? title;
}

/**
 * Read an editor number field: `null` when empty, `NaN` when it holds no
 * finite number.
 * @param {HTMLInputElement} inp
 * @returns {number|null}
 */
export function readNumber(inp) {
  const n = parseNumber(inp.value);
  return n === null || Number.isFinite(n) ? n : NaN;
}

/**
 * Show a number in an editor number field (app language, no grouping).
 * @param {HTMLInputElement} inp
 * @param {number|null|undefined} value - anything but a finite number empties the field
 * @param {string} lang
 */
export function showNumber(inp, value, lang) {
  inp.value = Number.isFinite(value) ? formatNumber(value, lang, { profile: 'input' }) : '';
}

/**
 * Create the text input of a number field. Never `type="number"`: it follows
 * the browser language and silently empties a decimal comma.
 * @param {boolean} [integer]
 * @returns {HTMLInputElement}
 */
export function numberInput(integer = false) {
  const inp = document.createElement('input');
  inp.type = 'text';
  inp.inputMode = integer ? 'numeric' : 'decimal';
  inp.className = 'dmike-chart-ed-num';
  return inp;
}

/**
 * Create a label + number field row (fires on 'change'). The field reads a
 * decimal comma or point and shows the number in the app language. Invalid
 * input is marked and not reported, and so is an empty field unless `optional`.
 * @param {EdCaption} label
 * @param {number} value
 * @param {function(number|null): void} onChange - `null` only from an `optional` field
 * @param {{ lang?: string, hint?: string, integer?: boolean, optional?: boolean }} [field] - app
 *   language, reason shown on invalid input, whole numbers (keyboard only), empty field
 *   allowed; chart types pass `this._numberField()`
 * @returns {HTMLElement}
 */
export function edInlineNum(label, value, onChange, { lang = 'en', hint = '', integer = false, optional = false } = {}) {
  const row = document.createElement('div');
  row.className = 'dmike-chart-ed-inline-row';
  const lbl = document.createElement('label');
  appendCaption(lbl, label);
  const inp = numberInput(integer);
  showNumber(inp, value, lang);
  inp.addEventListener('change', () => {
    const n = readNumber(inp);
    const ok = n === null ? optional : !Number.isNaN(n);
    setInvalid(inp, ok ? null : hint);
    if (!ok) return;
    showNumber(inp, n, lang);
    onChange(n);
  });
  row.appendChild(lbl);
  row.appendChild(inp);
  return row;
}

/** Options of a select for a hatching; the empty value stands for none. @returns {{ value: string, label: string }[]} */
export function edPatternOptions() {
  const signs = { x: '×', '.': '·' };
  return [{ value: '', label: '—' }, ...HATCH_PATTERNS.map((value) => ({ value, label: signs[value] ?? value }))];
}

/**
 * Create a label + range slider + numeric display row.
 * Delegates to the global createSliderRow component.
 * @param {EdCaption} label
 * @param {number} value - Current value
 * @param {function} onChange - Called with (number)
 * @param {number} [min=1]
 * @param {number} [max=40]
 * @param {number} [step=1]
 * @returns {HTMLElement}
 */
export function edRangeRow(label, value, onChange, min = 1, max = 40, step = 1) {
  const { el } = createSliderRow({ label: captionText(label), value, min, max, step, onChange });
  const lbl = el.querySelector('label');
  lbl.replaceChildren();
  appendCaption(lbl, label);
  return el;
}

/**
 * Create a label + color swatch pair.
 * @param {EdCaption} label
 * @param {string} color - rgba() string
 * @param {function} onClick - Called with (MouseEvent)
 * @returns {{ el: HTMLElement, swatch: HTMLElement }}
 */
export function edColorPair(label, color, onClick) {
  const row = document.createElement('div');
  row.className = 'dmike-chart-ed-color-pair';
  const lbl = document.createElement('label');
  appendCaption(lbl, label);
  const swatch = document.createElement('div');
  swatch.className = 'dmike-chart-ed-color-swatch';
  swatch.style.background = color;
  swatch.addEventListener('click', onClick);
  row.appendChild(lbl);
  row.appendChild(swatch);
  return { el: row, swatch };
}

/**
 * Create a standalone color swatch.
 * @param {string} color
 * @param {function} onClick
 * @returns {HTMLElement}
 */
export function edColorSwatch(color, onClick) {
  const swatch = document.createElement('div');
  swatch.className = 'dmike-chart-ed-color-swatch';
  swatch.style.background = color;
  swatch.addEventListener('click', onClick);
  return swatch;
}

/**
 * Paint a series swatch: fill colour as background, and — when the series has
 * a border (`getStroke`) — its border colour and width as the frame (at most
 * 3 px; no border shows a dashed neutral frame).
 * @param {HTMLElement} swatch
 * @param {{ getColor: function, getStroke?: function, getStrokeWidth?: function }} d - series descriptor
 */
export function paintSeriesSwatch(swatch, d) {
  swatch.style.background = d.getColor();
  if (typeof d.getStroke !== 'function') return;
  swatch.classList.add('dmike-chart-ed-color-swatch--framed');
  const w = typeof d.getStrokeWidth === 'function' ? Number(d.getStrokeWidth() ?? 1) : 1;
  const stroke = d.getStroke();
  if (w > 0 && stroke) {
    swatch.style.borderWidth = `${Math.min(3, Math.max(1, Math.round(w)))}px`;
    swatch.style.borderStyle = 'solid';
    swatch.style.borderColor = stroke;
  } else {
    swatch.style.borderWidth = '1px';
    swatch.style.borderStyle = 'dashed';
    swatch.style.borderColor = 'var(--color-border-secondary)';
  }
}

/**
 * A colour of the current theme as an rgb() string (start colour of a text
 * style picker, of the plot area fill).
 * @param {string} [themeVar] - custom property, default `--color-text-primary`
 * @returns {string}
 */
export function themeTextColor(themeVar = '--color-text-primary') {
  const probe = document.createElement('div');
  probe.style.color = `var(${themeVar})`;
  probe.style.display = 'none';
  document.body.appendChild(probe);
  const c = getComputedStyle(probe).color;
  probe.remove();
  return c || 'rgba(0,0,0,1)';
}

/**
 * Paint a text style swatch: the letter in the text colour (theme text colour
 * when unset) on the neutral editor background. Sets `--text-swatch-color`.
 * @param {HTMLElement} swatch
 * @param {string} [color] - rgba() string, unset = theme
 * @param {string} [themeVar] - custom property of the theme colour (default `--color-text-primary`)
 */
function paintTextStyleSwatch(swatch, color, themeVar = '--color-text-primary') {
  swatch.style.setProperty('--text-swatch-color', color || `var(${themeVar})`);
}

/**
 * Create a text style swatch: an "A" in the text colour.
 * A click opens what `onClick` decides — usually the colour picker with a
 * font size slider.
 * @param {string} [color] - rgba() string, unset = theme text colour
 * @param {function} onClick
 * @param {string} [themeVar] - custom property of the theme colour (default `--color-text-primary`)
 * @returns {HTMLButtonElement}
 */
export function edTextStyleSwatch(color, onClick, themeVar) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'dmike-chart-ed-text-swatch';
  btn.textContent = 'A';
  paintTextStyleSwatch(btn, color, themeVar);
  btn.addEventListener('click', onClick);
  return btn;
}

/**
 * Create a visibility toggle button (eye icon).
 * @param {boolean} visible
 * @param {function} onClick
 * @returns {HTMLElement}
 */
export function edVisToggle(visible, onClick) {
  const btn = document.createElement('button');
  btn.className = 'dmike-chart-ed-vis-toggle';
  btn.replaceChildren(icon(visible ? 'action.show' : 'action.hide'));
  btn.addEventListener('click', onClick);
  return btn;
}

/**
 * Create an expand/collapse button.
 * @param {string} label
 * @param {HTMLElement} target - Element to toggle .open on
 * @returns {HTMLElement}
 */
export function edExpandBtn(label, target) {
  const btn = document.createElement('button');
  btn.className = 'dmike-chart-ed-expand-btn';
  const chevron = icon('nav.expand-down');
  btn.replaceChildren(h('span', null, label), document.createTextNode(' '), chevron);
  btn.addEventListener('click', () => {
    const isOpen = target.classList.toggle('open');
    btn.classList.toggle('open', isOpen);
    chevron.dataset.icon = isOpen ? 'nav.collapse-up' : 'nav.expand-down';
  });
  return btn;
}

/**
 * Create an icon button (e.g. delete).
 * @param {string} glyph - Text glyph (e.g. '×')
 * @param {string} [extraClass] - e.g. 'danger'
 * @param {function} onClick
 * @returns {HTMLElement}
 */
export function edBtnIcon(glyph, extraClass, onClick) {
  const btn = document.createElement('button');
  btn.className = `dmike-chart-ed-btn-icon${  extraClass ? ` ${  extraClass}` : ''}`;
  btn.textContent = glyph;
  btn.addEventListener('click', onClick);
  return btn;
}

/**
 * Create a dashed "add" button.
 * @param {string} label
 * @param {function} onClick
 * @returns {HTMLElement}
 */
export function edBtnAdd(label, onClick) {
  const btn = document.createElement('button');
  btn.className = 'dmike-chart-ed-btn-add';
  btn.textContent = label;
  btn.addEventListener('click', onClick);
  return btn;
}

// ── Composite Section Builders ───────────────────────────────

/**
 * Text style swatch bound to config keys: the swatch shows `config[colorKey]`
 * and opens the colour picker, which writes that colour and — with a
 * `sizeKey` — holds a font size slider for `config[sizeKey]` (start value
 * `sizeFallback` while unset). The picker's "Automatic" button deletes both
 * keys, so the theme colour and the default size apply again.
 * @param {Object} config - Mutated in-place
 * @param {{ colorKey: string, sizeKey?: string|null, sizeFallback?: number, sizeLabel?: EdCaption, styleKey: string }} keys
 *   `styleKey` names the swatch (`data-key`, i18n key of its label)
 * @param {function} onUpdate - Called after config is mutated
 * @param {function} t
 * @param {function} [pick] - replaces openColorPicker (tests)
 * @returns {HTMLButtonElement}
 */
function edTextStyleControl(config, { colorKey, sizeKey, sizeFallback = 12, sizeLabel, styleKey, themeVar }, onUpdate, t, pick = openColorPicker) {
  const swatch = edTextStyleSwatch(config[colorKey], (e) => {
    const slider = sizeKey ? {
      label: sizeLabel,
      value: config[sizeKey] ?? sizeFallback,
      min: FONT_SIZE_MIN, max: FONT_SIZE_MAX,
      onInput: (v) => { config[sizeKey] = v; onUpdate(); },
    } : undefined;
    const auto = {
      label: t('autoColor'),
      onClick: () => {
        delete config[colorKey];
        if (sizeKey) delete config[sizeKey];
        paintTextStyleSwatch(swatch, undefined, themeVar);
        onUpdate();
      },
    };
    pick(e, config[colorKey] || themeTextColor(themeVar), (c) => {
      config[colorKey] = c;
      paintTextStyleSwatch(swatch, c);
      onUpdate();
    }, { slider, auto });
  }, themeVar);
  swatch.dataset.key = styleKey;
  swatch.title = t(styleKey);
  swatch.setAttribute('aria-label', t(styleKey));
  return swatch;
}

/**
 * Build the title section: a text style swatch (colour `titleColor` and,
 * with `opts.fontSize`, the font size `titleSize` in its colour picker), the
 * title text and an eye toggle for show/hide on its right (like the series rows).
 * Mutates config in-place, calls onUpdate() after each change.
 * @param {{ showTitle: boolean, title: string, titleSize?: number, titleColor?: string }} config - Mutated in-place
 * @param {function} onUpdate - Called after config is mutated
 * @param {function} t - Translation function (key → string)
 * @param {function} [onEdit] - (key, value) after a user edit, before onUpdate
 * @param {Object} [auto] - automatic values; `auto.title` becomes the placeholder
 * @param {{ fontSize?: boolean, openColorPicker?: function }} [opts] - fontSize: also offer
 *   the title font size (in the swatch's picker); openColorPicker replaces the picker (tests)
 * @returns {HTMLElement}
 */
export function edTitleSection(config, onUpdate, t, onEdit, auto = {}, opts = {}) {
  const sec = edSection(t('title'));
  const row = document.createElement('div');
  row.className = 'dmike-chart-ed-inline-row';
  const swatch = edTextStyleControl(config, {
    colorKey: 'titleColor', sizeKey: opts.fontSize ? 'titleSize' : null,
    sizeFallback: 15, sizeLabel: edCaption(t('titleFontSize'), '', 'titleFontSize'), styleKey: 'titleStyle',
  }, onUpdate, t, opts.openColorPicker);
  const inp = document.createElement('input');
  inp.type = 'text';
  inp.value = config.title || '';
  inp.dataset.key = 'title';
  inp.setAttribute('aria-label', t('title'));
  inp.placeholder = auto.title || t('titlePlaceholder');
  inp.addEventListener('change', () => { config.title = inp.value; onEdit?.('title', inp.value); onUpdate(); });
  const eye = edVisToggle(config.showTitle !== false, () => {
    const v = config.showTitle === false;
    config.showTitle = v;
    setVisToggle(eye, v);
    onEdit?.('showTitle', v); onUpdate();
  });
  eye.type = 'button';
  eye.dataset.key = 'showTitle';
  eye.title = t('showTitle');
  eye.setAttribute('aria-label', t('showTitle'));
  setVisToggle(eye, config.showTitle !== false);
  row.append(swatch, inp, eye);
  sec.appendChild(row);
  return sec;
}

/**
 * Show the state of an eye toggle: icon and `aria-pressed`.
 * @param {HTMLElement} btn - from edVisToggle
 * @param {boolean} visible
 */
function setVisToggle(btn, visible) {
  btn.replaceChildren(icon(visible ? 'action.show' : 'action.hide'));
  btn.setAttribute('aria-pressed', String(visible));
}

/** Bounds of every font size slider (px). */
const FONT_SIZE_MIN = 6;
const FONT_SIZE_MAX = 30;

/**
 * Build one axis title row: label, text input and an eye at its end that
 * shows or hides the axis title.
 * @param {'x'|'y'} axis
 * @param {object} config - Mutated in-place (`xLabel`/`yLabel`, `showXLabel`/`showYLabel`)
 * @param {function} onUpdate
 * @param {function} t
 * @param {function} [onEdit] - (key, value) after a user edit, before onUpdate
 * @param {string} [placeholder] - automatic label shown while the field is empty
 * @returns {HTMLElement}
 */
function edAxisLabelRow(axis, config, onUpdate, t, onEdit, placeholder, opts = {}) {
  const key = `${axis}Label`;
  const showKey = `show${axis.toUpperCase()}Label`;
  const colorKey = `${axis}LabelColor`;
  const sizeKey = `${axis}LabelSize`;
  const row = document.createElement('div');
  row.className = 'dmike-chart-ed-inline-row';
  const swatch = edTextStyleControl(config, {
    colorKey, sizeKey: opts.fontSize ? sizeKey : null,
    sizeFallback: config.labelSize ?? 12, sizeLabel: edCaption(t('labelFontSize'), '', 'axisTitleFontSize'), styleKey: `${axis}LabelStyle`,
  }, onUpdate, t, opts.openColorPicker);
  const lbl = document.createElement('label');
  appendCaption(lbl, edCaption(t(`${axis}LabelText`), '', `${axis}AxisTitle`));
  const inp = document.createElement('input');
  inp.type = 'text';
  inp.value = config[key] || '';
  inp.dataset.key = key;
  inp.placeholder = placeholder || '';
  inp.addEventListener('change', () => { config[key] = inp.value; onEdit?.(key, inp.value); onUpdate(); });
  lbl.addEventListener('click', () => inp.focus());
  const eye = edVisToggle(config[showKey] !== false, () => {
    const v = config[showKey] === false;
    config[showKey] = v;
    setVisToggle(eye, v);
    onEdit?.(showKey, v); onUpdate();
  });
  eye.type = 'button';
  eye.dataset.key = showKey;
  eye.title = t(showKey);
  eye.setAttribute('aria-label', t(showKey));
  setVisToggle(eye, config[showKey] !== false);
  row.append(swatch, lbl, inp, eye);
  return row;
}

/**
 * Build the axis label section: per axis one row with a text style swatch,
 * the title input and an eye that shows or hides it. The swatch opens the
 * colour picker for the title colour (`xLabelColor` / `yLabelColor`; unset
 * follows the theme) and, with `opts.fontSize`, the title font size
 * (`xLabelSize` / `yLabelSize`, falling back to the shared `labelSize`).
 * The picker's "Automatic" button unsets both, colour and size.
 * Mutates config in-place, calls onUpdate() after each change.
 * @param {{
 *   showXLabel: boolean, showYLabel: boolean, xLabel: string, yLabel: string, labelSize?: number,
 *   xLabelColor?: string, yLabelColor?: string, xLabelSize?: number, yLabelSize?: number
 * }} config - Mutated in-place
 * @param {function} onUpdate - Called after config is mutated
 * @param {function} t
 * @param {function} [onEdit] - (key, value) after a user edit, before onUpdate
 * @param {Object} [auto] - automatic values; `auto.xLabel` / `auto.yLabel` become placeholders
 * @param {{ fontSize?: boolean, openColorPicker?: function }} [opts] - `fontSize` puts the
 *   font size slider into the swatch's colour picker; `openColorPicker` replaces
 *   the picker (tests)
 * @returns {HTMLElement}
 */
export function edAxisLabelSection(config, onUpdate, t, onEdit, auto = {}, opts = {}) {
  const sec = edSection(t('axisLabels'));
  sec.dataset.edSection = 'axisLabels';
  sec.appendChild(edAxisLabelRow('x', config, onUpdate, t, onEdit, auto?.xLabel, opts));
  sec.appendChild(edAxisLabelRow('y', config, onUpdate, t, onEdit, auto?.yLabel, opts));
  return sec;
}

/**
 * Build axis tick + grid visibility toggles.
 * Mutates config in-place, calls onUpdate() after each change.
 *
 * Per axis a subsection ("X axis" / "Y axis", `data-axis`) shows:
 *   - Tick toggle (`showXTicks` / `showYTicks`) — skipped when the axis is
 *     declared `categoricalX` / `categoricalY`, because the labels are
 *     drawn by the chart type itself.
 *   - Grid toggle (`showXGrid` / `showYGrid`) — skipped for the same reason
 *     (the grid wouldn't render anyway since chart-base short-circuits on
 *     the categorical flag).
 *
 *   - Axis range (with `opts.range`, see `axisRangeRows`): min and max side
 *     by side, below them the tick step on linear axes.
 *   - Axis format rows (with `opts.format`, see `axisFormatRows`): scale
 *     select, decimals and exponent, and the log hint — the axis is named by
 *     the subsection title, so the labels carry no axis prefix.
 *
 * With `opts.fontSize` the section ends with the tick label style row
 * (`edTickStyleRow`: swatch for `tickColor` and `tickSize`, both also used by
 * category labels). If both axes are fully categorical and offer no range or
 * format rows, the section holds only that row, or is suppressed (returns
 * `null`) without `opts.fontSize`.
 *
 * @param {{
 *   showXTicks: boolean, showYTicks: boolean,
 *   showXGrid?: boolean, showYGrid?: boolean,
 *   categoricalX?: boolean, categoricalY?: boolean, tickSize?: number, tickColor?: string,
 *   axisRange?: Object|null, axisFormat?: Object|null
 * }} config - Mutated in-place
 * @param {function} onUpdate - Called after config is mutated
 * @param {function} t
 * @param {function} [onEdit] - (key, value) after a switch changed
 * @param {{
 *   fontSize?: boolean, openColorPicker?: function, lang?: string,
 *   range?: { axes: { x: boolean, y: boolean }, onChange: function,
 *     stepAxes?: function(): { x: boolean, y: boolean }, stepIgnored?: function(): { x: false|string, y: false|string },
 *     bindSync?: function(function(): void): void },
 *   format?: { caps: Object, onChange: function }
 * }} [opts] `lang` is the app language of the number fields; `range.axes` are the axes with a numeric range, `range.onChange`
 *   runs after `config.axisRange` changed; `format.caps` as described at
 *   `axisFormatRows`, `format.onChange` runs after `config.axisFormat` changed
 * @returns {HTMLElement|null}
 */
export function edAxisTickSection(config, onUpdate, t, onEdit, opts = {}) {
  const formatRows = opts.format
    ? axisFormatRows(config, opts.format.onChange, t, opts.format.caps)
    : () => [];
  const rangeRows = opts.range
    ? axisRangeRows(config, opts.range.onChange, t, opts.range.axes, opts.lang ?? 'en', opts.range)
    : () => [];
  const rowsByAxis = { x: [...rangeRows('x'), ...formatRows('x')], y: [...rangeRows('y'), ...formatRows('y')] };
  const showAxis = (ax) => config[`categorical${ax.toUpperCase()}`] !== true || rowsByAxis[ax].length > 0;
  if (!showAxis('x') && !showAxis('y') && !opts.fontSize) return null;
  const sec = edSection(t('axisTicks'));
  sec.dataset.edSection = 'axisTicks';
  // Short visible label ("ticks"), full name (`showXTicks`) for screen readers.
  const row = (label, key) => {
    const el = edCheckboxRow(edCaption(t(label), '', label), config[key] !== false, (v) => {
      config[key] = v;
      onEdit?.(key, v);
      onUpdate();
    }, key);
    el.querySelector('input').setAttribute('aria-label', t(key));
    return el;
  };
  for (const ax of ['x', 'y']) {
    const AX = ax.toUpperCase();
    if (!showAxis(ax)) continue;
    const sub = document.createElement('div');
    sub.className = 'dmike-chart-ed-subsection';
    sub.dataset.axis = ax;
    const title = document.createElement('div');
    title.className = 'dmike-chart-ed-subsection-title';
    title.textContent = t(`${ax}Axis`);
    sub.appendChild(title);
    if (config[`categorical${AX}`] !== true) {
      sub.appendChild(edPairRow(row('ticks', `show${AX}Ticks`), row('gridLines', `show${AX}Grid`)));
    }
    sub.append(...rowsByAxis[ax]);
    sec.appendChild(sub);
  }
  if (opts.fontSize) {
    if (sec.querySelector('.dmike-chart-ed-subsection')) {
      const divider = document.createElement('hr');
      divider.className = 'dmike-chart-ed-divider';
      sec.appendChild(divider);
    }
    sec.appendChild(edTickStyleRow(config, onUpdate, t, opts.openColorPicker));
  }
  return sec;
}

/**
 * Build the tick label style row: a text style swatch whose colour picker
 * holds the tick label colour (`tickColor`, unset = secondary theme text
 * colour) and the tick font size (`tickSize`, default 11), plus its label.
 * Both axes share the style; tick marks keep the axis colour.
 * @param {object} config - Mutated in-place
 * @param {function} onUpdate
 * @param {function} t
 * @param {function} [pick] - replaces the colour picker (tests)
 * @returns {HTMLElement}
 */
function edTickStyleRow(config, onUpdate, t, pick) {
  const row = document.createElement('div');
  row.className = 'dmike-chart-ed-inline-row';
  row.dataset.edTickStyle = '';
  const swatch = edTextStyleControl(config, {
    colorKey: 'tickColor', sizeKey: 'tickSize', sizeFallback: 11,
    sizeLabel: edCaption(t('tickFontSize'), '', 'tickFontSize'), styleKey: 'tickStyle', themeVar: '--color-text-secondary',
  }, onUpdate, t, pick);
  const lbl = document.createElement('label');
  appendCaption(lbl, edCaption(t('tickLabels'), '', 'tickLabels'));
  lbl.addEventListener('click', () => swatch.click());
  row.append(swatch, lbl);
  return row;
}

/**
 * Build the chart section (first in the editor): the plot size — width and
 * height in px side by side in one row (100–4000, empty = auto) — the
 * "export only" checkbox, the background colour and the frame around the
 * whole chart (`edFrameRow`). A typed size is rounded and clamped, and the input shows the stored value afterwards; invalid text
 * is marked and changes nothing.
 *
 * @param {{ chartWidth?: number|null, chartHeight?: number|null, sizeExportOnly?: boolean, bgColor?: string|null, frameStyle?: string, frameColor?: string, frameWidth?: number }} config - Mutated in-place
 * @param {function} onChange - Called after a size or frame edit
 * @param {function(Object): void} onBgChange - Called with `{ bgColor }` after a colour pick
 * @param {function} onOpenColorPicker - (event, currentColor, callback, opts), see openColorPicker
 * @param {function} t - Translator for `chart.editor.*` keys
 * @param {string} [lang] - app language of the number fields
 * @returns {HTMLElement}
 */
export function edChartSection(config, onChange, onBgChange, onOpenColorPicker, t, lang = 'en') {
  const sec = edSection(t('chartSection'));
  sec.dataset.edSection = 'chart';
  const sizeRow = document.createElement('div');
  sizeRow.className = 'dmike-chart-ed-inline-row dmike-chart-ed-size-row';
  const sizeLbl = document.createElement('label');
  appendCaption(sizeLbl, edCaption(t('plotSize'), '', 'plotSize'));
  const input = (key) => {
    const inp = numberInput(true);
    inp.placeholder = t('auto');
    inp.dataset.chartSize = key;
    inp.setAttribute('aria-label', t(key));
    inp.title = t(key);
    showNumber(inp, normalizeChartSize(config[key]), lang);
    inp.addEventListener('change', () => {
      const n = readNumber(inp);
      setInvalid(inp, Number.isNaN(n) ? t('numberInvalid') : null, t(key));
      if (Number.isNaN(n)) return;
      config[key] = normalizeChartSize(n);
      showNumber(inp, config[key], lang);
      onChange();
    });
    return inp;
  };
  const w = input('chartWidth');
  const times = document.createElement('span');
  times.className = 'dmike-chart-ed-size-times';
  times.textContent = '×';
  times.setAttribute('aria-hidden', 'true');
  sizeLbl.addEventListener('click', () => w.focus());
  sizeRow.append(sizeLbl, w, times, input('chartHeight'));
  sec.appendChild(sizeRow);
  sec.appendChild(edCheckboxRow(edCaption(t('sizeExportOnly'), '', 'sizeExportOnly'), !!config.sizeExportOnly, (v) => {
    config.sizeExportOnly = v;
    onChange();
  }, 'sizeExportOnly'));
  const divider = document.createElement('hr');
  divider.className = 'dmike-chart-ed-divider';
  sec.appendChild(divider);
  const { el, swatch } = edColorPair(edCaption(t('bgColorLabel'), '', 'background'), config.bgColor || 'rgba(255,255,255,1)', (e) => {
    onOpenColorPicker(e, config.bgColor || 'rgba(255,255,255,1)', (c) => {
      config.bgColor = c;
      swatch.style.background = c;
      onBgChange({ bgColor: c });
    });
  });
  sec.append(el, edFrameRow(config, onChange, onOpenColorPicker, t));
  return sec;
}

/**
 * Build the frame row of the chart section: a swatch whose colour picker holds
 * the frame's colour, line style and width. Choosing a colour or width while
 * there is no frame turns on a solid one; "Automatic" drops both again.
 * @param {{ frameStyle?: string, frameColor?: string, frameWidth?: number }} config - Mutated in-place
 * @param {function} onChange
 * @param {function} pick - see openColorPicker
 * @param {function} t
 * @returns {HTMLElement}
 */
function edFrameRow(config, onChange, pick, t) {
  const row = document.createElement('div');
  row.className = 'dmike-chart-ed-color-pair';
  const lbl = document.createElement('label');
  appendCaption(lbl, edCaption(t('chartFrame'), '', 'frame'));
  const swatch = document.createElement('button');
  swatch.type = 'button';
  swatch.className = 'dmike-chart-ed-color-swatch';
  swatch.dataset.key = 'chartFrame';
  swatch.title = t('chartFrame');
  swatch.setAttribute('aria-label', t('chartFrame'));
  const paint = () => { swatch.style.background = config.frameColor || 'var(--color-border-primary)'; };
  paint();

  swatch.addEventListener('click', (e) => {
    const styleRow = edSelectRow(edCaption(t('lineStyle'), '', 'frameStyle'), [
      { value: 'none', label: t('frameNone') },
      { value: 'solid', label: t('dashSolid') }, { value: 'dash', label: t('dashDash') },
      { value: 'dot', label: t('dashDot') }, { value: 'longdash', label: t('dashLongdash') },
    ], config.frameStyle || 'none', (v) => { config.frameStyle = v; onChange(); });
    const select = styleRow.querySelector('select');
    select.setAttribute('aria-label', t('lineStyle'));
    const set = (key, value) => {
      config[key] = value;
      if (!config.frameStyle || config.frameStyle === 'none') {
        config.frameStyle = 'solid';
        select.value = 'solid';
      }
      paint();
      onChange();
    };
    pick(e, config.frameColor || themeTextColor('--color-border-primary'), (c) => set('frameColor', c), {
      content: [styleRow],
      slider: { label: edCaption(t('frameWidth'), '', 'frameWidth'), value: config.frameWidth ?? 1, min: 0.5, max: 10, step: 0.5, onInput: (v) => set('frameWidth', v) },
      auto: {
        label: t('autoColor'),
        onClick: () => {
          delete config.frameColor;
          delete config.frameWidth;
          paint();
          onChange();
        },
      },
    });
  });
  lbl.addEventListener('click', () => swatch.click());
  row.append(lbl, swatch);
  return row;
}

/**
 * Build the axis range row of one axis (placed in its subsection by
 * `edAxisTickSection`): min and max number inputs side by side, labelled
 * "Min"/"Max" (full name `xMin` … as aria-label), on axes that allow a range
 * (`axes`). An empty field means automatic. Every edit replaces
 * `config.axisRange` with a new object (`null` once all fields are empty).
 * Invalid text is marked and keeps the stored limit. An axis with min >= max marks both its inputs invalid; ChartBase ignores
 * that axis until it is fixed.
 * Axes in `stepOpts.stepAxes()` get a "step" row below (`xStep`/`yStep`, > 0,
 * empty = automatic). `stepOpts.bindSync` receives a function to call after
 * each render: it adds or removes that row when the axis changed its scale and
 * updates the hint. A value ≤ 0 is marked and not stored, a step the chart
 * ignored in its last render (`stepOpts.stepIgnored()`: 'tooSmall' or
 * 'tooLarge') shows the matching hint.
 *
 * @param {{ axisRange?: Object|null }} config - Mutated in-place
 * @param {function} onChange - Called after `config.axisRange` changed
 * @param {function} t
 * @param {{ x: boolean, y: boolean }} axes - Axes that get inputs
 * @param {string} lang - app language
 * @param {{ stepAxes?: function(): { x: boolean, y: boolean }, stepIgnored?: function(): { x: false|string, y: false|string },
 *   bindSync?: function(function(): void): void }} [stepOpts]
 * @returns {function('x'|'y'): HTMLElement[]} the rows of an axis, empty when it allows no range
 */
function axisRangeRows(config, onChange, t, axes, lang, stepOpts = {}) {
  const inputs = {};

  const markInvalid = () => {
    const r = config.axisRange || {};
    for (const a of ['x', 'y']) {
      const lo = r[`${a}Min`], hi = r[`${a}Max`];
      const bad = Number.isFinite(lo) && Number.isFinite(hi) && hi <= lo;
      for (const k of [`${a}Min`, `${a}Max`]) {
        if (!inputs[k]) continue;
        const unreadable = Number.isNaN(readNumber(inputs[k]));
        setInvalid(inputs[k], unreadable ? t('numberInvalid') : bad ? t('axisRangeInvalid') : null);
      }
    }
  };

  const row = (key) => {
    const r = document.createElement('div');
    r.className = 'dmike-chart-ed-inline-row';
    const lbl = document.createElement('label');
    const min = key.endsWith('Min');
    appendCaption(lbl, edCaption(t(min ? 'rangeMin' : 'rangeMax'), '', min ? 'axisMin' : 'axisMax'));
    const inp = numberInput();
    inp.setAttribute('aria-label', t(key));
    inp.placeholder = t('auto');
    inp.dataset.axisRange = key;
    showNumber(inp, config.axisRange?.[key], lang);
    inp.addEventListener('change', () => {
      const n = readNumber(inp);
      if (Number.isNaN(n)) { markInvalid(); return; }
      const next = { ...(config.axisRange || {}) };
      if (n === null) delete next[key];
      else next[key] = n;
      showNumber(inp, n, lang);
      config.axisRange = Object.keys(next).length ? next : null;
      markInvalid();
      onChange();
      markStep();
    });
    lbl.addEventListener('click', () => inp.focus());
    inputs[key] = inp;
    r.append(lbl, inp);
    return r;
  };

  // Tick step: > 0 or empty. After a render that ignored the step (too many
  // ticks) the field carries the hint until the step fits again.
  const markStep = () => {
    const ignored = stepOpts.stepIgnored?.() || {};
    for (const a of ['x', 'y']) {
      const inp = inputs[`${a}Step`];
      if (!inp) continue;
      if (inp.dataset.rejected) setInvalid(inp, t('stepInvalid'));
      else setInvalid(inp, ignored[a] === 'tooLarge' ? t('stepTooLarge') : ignored[a] ? t('stepTooSmall') : null);
    }
  };

  const stepRow = (a) => {
    const key = `${a}Step`;
    const r = document.createElement('div');
    r.className = 'dmike-chart-ed-inline-row';
    const lbl = document.createElement('label');
    appendCaption(lbl, edCaption(t('rangeStep'), '', 'axisStep'));
    const inp = numberInput();
    inp.setAttribute('aria-label', t(key));
    inp.placeholder = t('auto');
    inp.dataset.axisRange = key;
    showNumber(inp, config.axisRange?.[key], lang);
    inp.addEventListener('change', () => {
      const n = readNumber(inp);
      if (Number.isNaN(n) || (n !== null && n <= 0)) {
        inp.dataset.rejected = '1';
        markStep();
        return;
      }
      delete inp.dataset.rejected;
      const next = { ...(config.axisRange || {}) };
      if (n === null) delete next[key];
      else next[key] = n;
      showNumber(inp, n, lang);
      config.axisRange = Object.keys(next).length ? next : null;
      onChange();
      markStep();
    });
    lbl.addEventListener('click', () => inp.focus());
    inputs[key] = inp;
    r.append(lbl, inp);
    return r;
  };

  /** Per axis the min/max row and, once offered, the step row below it. */
  const built = {};
  stepOpts.bindSync?.(() => {
    const offered = stepOpts.stepAxes?.() || {};
    for (const a of ['x', 'y']) {
      const rows = built[a];
      if (!rows) continue;
      if (!offered[a]) rows.step?.remove();
      else if (!rows.step?.isConnected) rows.pair.after(rows.step ??= stepRow(a));
    }
    markStep();
  });

  return (a) => {
    if (!axes?.[a]) return [];
    const pair = edPairRow(row(`${a}Min`), row(`${a}Max`));
    markInvalid();
    built[a] = { pair, step: null };
    if (!stepOpts.stepAxes?.()[a]) return [pair];
    built[a].step = stepRow(a);
    markStep();
    return [pair, built[a].step];
  };
}

/** Allowed integer range of the axis format number fields. */
const AXIS_FORMAT_LIMITS = { Dec: [0, 10], Exp: [-15, 15] };

/**
 * Parse an axis format number field: '' clears it, a whole number within
 * the limits is taken, anything else (`1,5`, `11`) is invalid.
 * @param {string} raw
 * @param {[number, number]} limits
 * @returns {{ valid: boolean, value: number|null }}
 */
function parseAxisFormatInt(raw, [min, max]) {
  const s = raw.trim();
  if (s === '') return { valid: true, value: null };
  if (!/^-?\d+$/.test(s)) return { valid: false, value: null };
  const n = Number(s);
  return n >= min && n <= max ? { valid: true, value: n } : { valid: false, value: null };
}

/**
 * Build the axis format rows of one axis (placed in its subsection by
 * `edAxisTickSection`): a scale select (linear/log10, on axes in `caps.log`),
 * decimals (0–10) and exponent 10ⁿ (−15–15) fields (on axes in
 * `caps.format` without a module tick formatter). Every valid edit replaces
 * `config.axisFormat` with a new object holding only the set fields (`null`
 * once all are empty). An invalid entry marks the input and changes nothing.
 * Under a log axis a hint tells how many values ≤ 0 are not drawn, or that
 * the axis stays linear because no value is positive.
 *
 * @param {{ axisFormat?: Object|null }} config - Mutated in-place
 * @param {function} onChange - Called after `config.axisFormat` changed
 * @param {function} t
 * @param {{
 *   log: { x: boolean, y: boolean },
 *   format: { x: boolean, y: boolean },
 *   hint: { x: {skipped: number, positive: number}|null, y: {skipped: number, positive: number}|null },
 *   tickFormat: { x: boolean, y: boolean }
 * }} caps
 * @returns {function('x'|'y'): HTMLElement[]} rows of an axis, empty when it has no field
 */
function axisFormatRows(config, onChange, t, caps) {
  const fields = (a) => !!caps.format?.[a] && !caps.tickFormat?.[a];
  const hints = {};

  const write = (key, value) => {
    const next = { ...(config.axisFormat || {}) };
    if (value === null) delete next[key];
    else next[key] = value;
    config.axisFormat = Object.keys(next).length ? next : null;
  };

  const updateHint = (a) => {
    const el = hints[a];
    if (!el) return;
    const info = caps.hint?.[a];
    const log = config.axisFormat?.[`${a}Scale`] === 'log10';
    let text = '';
    if (log && info && info.positive === 0) text = t('logNoPositive');
    else if (log && info && info.skipped > 0) text = t('logNonPositiveHint').replace('{n}', String(info.skipped));
    el.textContent = text;
    el.hidden = text === '';
  };

  const labelRow = (caption, control) => {
    const r = document.createElement('div');
    r.className = 'dmike-chart-ed-inline-row';
    const lbl = document.createElement('label');
    appendCaption(lbl, caption);
    lbl.addEventListener('click', () => control.focus());
    r.append(lbl, control);
    return r;
  };

  const scaleRow = (a) => {
    const key = `${a}Scale`;
    const sel = document.createElement('select');
    sel.dataset.axisFormat = key;
    for (const [value, label] of [['linear', t('scaleLinear')], ['log10', t('scaleLog')]]) {
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = label;
      sel.appendChild(opt);
    }
    sel.value = config.axisFormat?.[key] === 'log10' ? 'log10' : 'linear';
    sel.addEventListener('change', () => {
      write(key, sel.value === 'log10' ? 'log10' : null);
      updateHint(a);
      onChange();
    });
    return labelRow(edCaption(t('scaleType'), '', 'scaleType'), sel);
  };

  const numRow = (a, kind) => {
    const key = `${a}${kind}`;
    const limits = AXIS_FORMAT_LIMITS[kind];
    const inp = document.createElement('input');
    // Text, not number: a number input silently empties "1,5", which would
    // read as clearing the field instead of an invalid entry.
    inp.type = 'text';
    inp.inputMode = 'numeric';
    inp.placeholder = kind === 'Dec' ? t('auto') : '–';
    inp.dataset.axisFormat = key;
    const cur = config.axisFormat?.[key];
    inp.value = Number.isFinite(cur) ? String(cur) : '';
    inp.addEventListener('change', () => {
      const { valid, value } = parseAxisFormatInt(inp.value, limits);
      inp.classList.toggle('dmike-chart-ed-input--invalid', !valid);
      inp.title = valid ? '' : `${t('axisFormatInvalid')} (${limits[0]}–${limits[1]})`;
      if (!valid) return;
      write(key, value);
      onChange();
    });
    const name = kind === 'Dec' ? 'decimals' : 'exponent';
    return labelRow(edCaption(t(name), '', name), inp);
  };

  return (a) => {
    const rows = [];
    if (caps.log?.[a]) rows.push(scaleRow(a));
    if (fields(a)) rows.push(edPairRow(numRow(a, 'Dec'), numRow(a, 'Exp')));
    if (caps.log?.[a]) {
      const hint = document.createElement('div');
      hint.className = 'dmike-chart-ed-hint';
      hint.dataset.axisFormatHint = a;
      hints[a] = hint;
      rows.push(hint);
      updateHint(a);
    }
    return rows;
  };
}

/**
 * Header of a reference line or area row, laid out like a series row: the
 * colour swatch (opens the colour picker, writes `item.color`), right
 * behind it the name input (`item.label`), an eye that shows or hides the
 * item in the chart (`item.hidden`) and the delete button. `pickerOpts`
 * builds extra picker options on each open (e.g. the line style select),
 * which makes the colour picker a style picker.
 * The name reports through `callbacks.onChange` when given: it changes no
 * editor row, and a rebuild would take away the control the Tab key moves to.
 * @param {{ color: string, label?: string, hidden?: boolean }} item - Mutated in-place
 * @param {function} onDelete
 * @param {{ onUpdate: function, onChange?: function, onOpenColorPicker: function }} callbacks
 *   `onUpdate` rebuilds the editor, `onChange` keeps its elements
 * @param {function} t
 * @param {() => Object} [pickerOpts]
 * @returns {HTMLElement}
 */
export function edRefItemHeader(item, onDelete, callbacks, t, pickerOpts) {
  const header = document.createElement('div');
  header.className = 'dmike-chart-ed-ref-header';
  const swatch = edColorSwatch(item.color, (e) => {
    callbacks.onOpenColorPicker(e, item.color, (c) => {
      item.color = c;
      swatch.style.background = c;
      callbacks.onUpdate();
    }, pickerOpts ? pickerOpts() : undefined);
  });
  const nameInp = document.createElement('input');
  nameInp.type = 'text';
  nameInp.value = item.label || '';
  nameInp.placeholder = t('label');
  nameInp.setAttribute('aria-label', t('label'));
  nameInp.addEventListener('change', () => { item.label = nameInp.value; (callbacks.onChange ?? callbacks.onUpdate)(); });
  const eye = edVisToggle(!item.hidden, () => {
    if (item.hidden) delete item.hidden; else item.hidden = true;
    setVisToggle(eye, !item.hidden);
    callbacks.onUpdate();
  });
  eye.type = 'button';
  eye.dataset.key = 'refVisible';
  eye.title = t('refVisible');
  eye.setAttribute('aria-label', t('refVisible'));
  setVisToggle(eye, !item.hidden);
  header.append(swatch, nameInp, eye, edBtnIcon('×', 'danger', onDelete));
  return header;
}

/**
 * Build reference lines section with add/remove/edit.
 * @param {Array} refLines
 * @param {Object} callbacks - { onUpdate, onChange?, onOpenColorPicker }; name and
 *   value report through `onChange` when given (see edRefItemHeader)
 * @param {function} t
 * @param {string} [lang] - app language of the number fields
 * @returns {HTMLElement}
 */
export function edRefLinesSection(refLines, callbacks, t, lang = 'en') {
  // Name and number fields keep the editor's elements (see edRefItemHeader).
  const keep = () => (callbacks.onChange ?? callbacks.onUpdate)();
  const field = { lang, hint: t('numberInvalid') };
  const sec = edSection(t('refLines'));
  sec.dataset.edSection = 'refLines';

  (refLines || []).forEach((line, idx) => {
    const item = document.createElement('div');
    item.className = 'dmike-chart-ed-ref-item';

    // The swatch opens a style picker: colour plus line style.
    item.appendChild(edRefItemHeader(line, () => {
      refLines.splice(idx, 1);
      callbacks.onUpdate();
    }, callbacks, t, () => ({
      select: {
        label: edCaption(t('lineStyle'), '', 'refLineStyle'),
        options: [
          { value: 'solid', label: t('dashSolid') }, { value: 'dash', label: t('dashDash') },
          { value: 'dot', label: t('dashDot') }, { value: 'longdash', label: t('dashLongdash') },
        ],
        value: line.dash || 'solid',
        onChange: (v) => { line.dash = v; callbacks.onUpdate(); },
      },
    })));

    const editor = document.createElement('div');
    editor.className = 'dmike-chart-ed-inline-editor open';
    editor.appendChild(edPairRow(
      edSelectRow(edCaption(t('direction'), '', 'refLineDirection'), [
        { value: 'v', label: `X (${t('vertical')})` },
        { value: 'h', label: `Y (${t('horizontal')})` },
      ], line.dir, (v) => { line.dir = v; callbacks.onUpdate(); }),
      edInlineNum(edCaption(t('value'), '', 'refLineValue'), line.value, (v) => { line.value = v; keep(); }, field),
    ));

    item.appendChild(editor);
    sec.appendChild(item);
  });

  sec.appendChild(edBtnAdd(`+ ${t('addRefLine')}`, () => {
    refLines.push({ dir: 'v', value: 0, label: '', dash: 'dash', width: 1.5, color: 'rgba(192,57,43,1)' });
    callbacks.onUpdate();
  }));

  return sec;
}

/**
 * Symbol options for marker editors. Mirrors `drawMarker` in chart-core.js.
 * `label` is the English fallback; the shown text comes from
 * `markerSymbolOptions(t)` via `chart.editor.marker.symbols.<value>`.
 */
export const MARKER_SYMBOLS = [
  { value: 'circle',        glyph: '●', label: 'Circle' },
  { value: 'square',        glyph: '■', label: 'Square' },
  { value: 'diamond',       glyph: '◆', label: 'Diamond' },
  { value: 'triangle',      glyph: '▲', label: 'Triangle' },
  { value: 'triangle-down', glyph: '▼', label: 'Triangle down' },
  { value: 'cross',         glyph: '✚', label: 'Cross' },
  { value: 'star',          glyph: '★', label: 'Star' },
];

/**
 * Translated select options for the marker symbol dropdown.
 *
 * @param {function(string): string} t - Lookup under `chart.editor.marker.*`;
 *   returns the key itself when no translation exists.
 * @returns {{ value: string, label: string }[]}
 */
export function markerSymbolOptions(t) {
  return MARKER_SYMBOLS.map(({ value, glyph, label }) => {
    const key = `symbols.${value}`;
    const text = typeof t === 'function' ? t(key) : key;
    return { value, label: `${glyph} ${text && text !== key ? text : label}` };
  });
}

/**
 * Build a generic marker styling section: symbol, size, fill, border color, border width.
 * Storage layout is opaque to this helper — callers pass getter/setter accessors.
 *
 * @param {string} title - Section title
 * @param {{
 *   getSymbol:      () => string,
 *   setSymbol:      (v: string) => void,
 *   getSize:        () => number,
 *   setSize:        (v: number) => void,
 *   getColor:       () => string,
 *   setColor:       (v: string) => void,
 *   getStroke:      () => string,
 *   setStroke:      (v: string) => void,
 *   getStrokeWidth: () => number,
 *   setStrokeWidth: (v: number) => void,
 *   onChange:       () => void,
 * }} a - Accessors
 * @param {function} t - Translation lookup; resolves keys under `chart.editor.marker.*`
 * @param {{ sizeMin?:number, sizeMax?:number, sizeStep?:number,
 *           strokeMin?:number, strokeMax?:number, strokeStep?:number }} [opts]
 * @returns {HTMLElement}
 */
export function edMarkerSection(title, a, t, opts = {}) {
  const sizeMin   = opts.sizeMin   ?? 2;
  const sizeMax   = opts.sizeMax   ?? 24;
  const sizeStep  = opts.sizeStep  ?? 1;
  const swMin     = opts.strokeMin ?? 0;
  const swMax     = opts.strokeMax ?? 6;
  const swStep    = opts.strokeStep ?? 0.5;

  const sec = edSection(title);

  sec.appendChild(edSelectRow(edCaption(t('symbol'), 'marker', 'symbol'), markerSymbolOptions(t), a.getSymbol() || 'circle', (v) => {
    a.setSymbol(v);
    a.onChange();
  }));

  sec.appendChild(edRangeRow(edCaption(t('size'), 'marker', 'size'), a.getSize() ?? 8, (v) => {
    a.setSize(v);
    a.onChange();
  }, sizeMin, sizeMax, sizeStep));

  const fillCol = a.getColor();
  const { el: fillRow, swatch: fillSw } = edColorPair(edCaption(t('color'), 'marker', 'color'), fillCol, (e) => {
    openColorPicker(e, a.getColor(), (c) => {
      a.setColor(c);
      fillSw.style.background = c;
      a.onChange();
    });
  });
  sec.appendChild(fillRow);

  const strokeCol = a.getStroke();
  const { el: strokeRow, swatch: strokeSw } = edColorPair(edCaption(t('stroke'), 'marker', 'stroke'), strokeCol, (e) => {
    openColorPicker(e, a.getStroke(), (c) => {
      a.setStroke(c);
      strokeSw.style.background = c;
      a.onChange();
    });
  });
  sec.appendChild(strokeRow);

  sec.appendChild(edRangeRow(edCaption(t('strokeWidth'), 'marker', 'strokeWidth'), a.getStrokeWidth() ?? 1, (v) => {
    a.setStrokeWidth(v);
    a.onChange();
  }, swMin, swMax, swStep));

  return sec;
}

/**
 * Build reference areas section with add/remove/edit.
 * @param {Array} refAreas
 * @param {Object} callbacks - { onUpdate, onChange?, onOpenColorPicker }; name and
 *   limits report through `onChange` when given (see edRefItemHeader)
 * @param {function} t
 * @param {string} [lang] - app language of the number fields
 * @returns {HTMLElement}
 */
export function edRefAreasSection(refAreas, callbacks, t, lang = 'en') {
  // Name and number fields keep the editor's elements (see edRefItemHeader).
  const keep = () => (callbacks.onChange ?? callbacks.onUpdate)();
  const field = { lang, hint: t('numberInvalid') };
  const sec = edSection(t('refAreas'));
  sec.dataset.edSection = 'refAreas';

  (refAreas || []).forEach((area, idx) => {
    const item = document.createElement('div');
    item.className = 'dmike-chart-ed-ref-item';

    item.appendChild(edRefItemHeader(area, () => {
      refAreas.splice(idx, 1);
      callbacks.onUpdate();
    }, callbacks, t));

    const editor = document.createElement('div');
    editor.className = 'dmike-chart-ed-inline-editor open';
    editor.appendChild(edSelectRow(edCaption(t('direction'), '', 'refAreaDirection'), [
      { value: 'x', label: `X (${t('vertical')})` },
      { value: 'y', label: `Y (${t('horizontal')})` },
    ], area.dir, (v) => { area.dir = v; callbacks.onUpdate(); }));
    editor.appendChild(edPairRow(
      edInlineNum(edCaption(t('rangeMin'), '', 'refAreaMin'), area.min, (v) => { area.min = v; keep(); }, field),
      edInlineNum(edCaption(t('rangeMax'), '', 'refAreaMax'), area.max, (v) => { area.max = v; keep(); }, field),
    ));

    item.appendChild(editor);
    sec.appendChild(item);
  });

  sec.appendChild(edBtnAdd(`+ ${t('addRefArea')}`, () => {
    refAreas.push({ dir: 'x', min: 0, max: 1, label: '', color: 'rgba(44,95,138,0.12)' });
    callbacks.onUpdate();
  }));

  return sec;
}

