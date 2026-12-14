/**
 * color-picker.js — Shared RGBA color picker popup.
 * Global utility used by chart editors and the settings panel.
 *
 * @module color-picker
 */

// ── Helpers ──────────────────────────────────────────────────

/** Parse rgba()/rgb() string → { r, g, b, a } */
export function parseRGBA(str) {
  const m = str.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?\s*\)/);
  if (!m) return { r: 100, g: 100, b: 100, a: 1 };
  return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] !== undefined ? Number(m[4]) : 1 };
}

/**
 * Read any CSS colour — rgb(), hex, name, `var(--…)`, `oklch()` — as RGBA.
 * An unreadable value gives the same grey as `parseRGBA`.
 * @param {string} str
 * @returns {{ r: number, g: number, b: number, a: number }}
 */
export function toRGBA(str) {
  const plain = /^\s*rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*(,|\))/;
  if (plain.test(str)) return parseRGBA(str);
  const probe = document.createElement('div');
  probe.style.color = str;
  if (!probe.style.color) return parseRGBA('');
  probe.style.display = 'none';
  document.body.appendChild(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();
  if (plain.test(computed)) return parseRGBA(computed);
  // Colour spaces the browser keeps as they are: read the painted pixel.
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.fillStyle = computed;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  return { r, g, b, a: a / 255 };
}

/** { r, g, b, a } → rgba() string */
export function rgbaStr(c) {
  return `rgba(${c.r},${c.g},${c.b},${c.a.toFixed(2)})`;
}

/**
 * Convert RGBA components to #RRGGBBAA hex string.
 * @param {{ r: number, g: number, b: number, a: number }} c
 * @returns {string}
 */
export function rgbaToHex(c) {
  const hex = (v) => Math.round(v).toString(16).padStart(2, '0');
  return `#${  hex(c.r)  }${hex(c.g)  }${hex(c.b)  }${hex(c.a * 255)}`;
}

/**
 * Parse a #RRGGBB or #RRGGBBAA hex string into RGBA components.
 * Returns null if the string is not a valid hex color.
 * @param {string} str
 * @returns {{ r: number, g: number, b: number, a: number }|null}
 */
export function parseHex(str) {
  const s = str.replace(/^#/, '');
  if (s.length !== 6 && s.length !== 8) return null;
  const r = parseInt(s.slice(0, 2), 16);
  const g = parseInt(s.slice(2, 4), 16);
  const b = parseInt(s.slice(4, 6), 16);
  const a = s.length === 8 ? parseInt(s.slice(6, 8), 16) / 255 : 1;
  if ([r, g, b, a].some(v => isNaN(v))) return null;
  return { r, g, b, a };
}

/**
 * Convert a hex color (#RRGGBB) to rgba() string.
 * @param {string} hex
 * @returns {string}
 */
export function hexToRGBA(hex) {
  const c = parseHex(hex);
  return c ? rgbaStr(c) : 'rgba(100,100,100,1)';
}

/**
 * Convert an rgba() string to #RRGGBB hex (ignoring alpha).
 * @param {string} rgba
 * @returns {string}
 */
export function rgbaToHex6(rgba) {
  const c = parseRGBA(rgba);
  const hex = (v) => Math.round(v).toString(16).padStart(2, '0');
  return `#${  hex(c.r)  }${hex(c.g)  }${hex(c.b)}`;
}

// ── Color Picker ─────────────────────────────────────────────

import { createSliderInput } from './slider.js';
import { moveTabFocus } from './tablist.js';

/**
 * Label of an extra row: a plain text, or a caption with a context-help key
 * (`{ text, help }`, e.g. from the chart editor's `edCaption`).
 * @typedef {string|{ text: string, help: string }} CpCaption
 */

/** @param {CpCaption} label @returns {string} shown text */
function captionText(label) {
  return label && typeof label === 'object' ? label.text : String(label ?? '');
}

/**
 * The label line of an extra row. With a help key the text sits in a span
 * that anchors its context help; the question mark lies on the text end
 * (`context-help-anchor--overlay`), so the row keeps its layout.
 * @param {CpCaption} label
 * @returns {HTMLSpanElement}
 */
function extraLabel(label) {
  const span = document.createElement('span');
  span.className = 'dmike-chart-ed-cp-extra-label';
  if (label && typeof label === 'object' && label.help) {
    const text = document.createElement('span');
    text.className = 'context-help-anchor--overlay';
    text.dataset.helpKey = label.help;
    text.textContent = label.text;
    span.appendChild(text);
  } else {
    span.textContent = captionText(label);
  }
  return span;
}

/**
 * The optional extra slider of the colour picker (`opts.slider`), set off from
 * the colour channels by a rule: its label on a line of its own, below it the
 * slider and its value over the full width; marked `data-cp-slider`.
 * @param {{ label: CpCaption, value: number, min: number, max: number, step?: number, onInput: (v: number) => void }} cfg
 * @returns {HTMLElement}
 */
function extraSliderRow({ label, value, min, max, step = 1, onInput }) {
  const wrap = document.createElement('div');
  wrap.className = 'dmike-chart-ed-cp-extra';
  wrap.dataset.cpSlider = '';
  const span = extraLabel(label);
  const row = document.createElement('div');
  row.className = 'dmike-chart-ed-cp-slider-row';
  const slider = createSliderInput({ value, min, max, step });
  slider.setAttribute('aria-label', captionText(label));
  const val = document.createElement('span');
  val.className = 'dmike-chart-ed-cp-val';
  val.textContent = value;
  slider.addEventListener('input', () => {
    val.textContent = slider.value;
    onInput(Number(slider.value));
  });
  row.append(slider, val);
  wrap.append(span, row);
  return wrap;
}

/**
 * The optional select of the colour picker (`opts.select`), e.g. a line
 * style: like the extra slider set off by a rule, its label on a line of its
 * own, the select below it; marked `data-cp-select`.
 * @param {{ label: CpCaption, options: { value: string, label: string }[], value: string, onChange: (v: string) => void }} cfg
 * @returns {HTMLElement}
 */
function extraSelectRow({ label, options, value, onChange }) {
  const wrap = document.createElement('div');
  wrap.className = 'dmike-chart-ed-cp-extra';
  wrap.dataset.cpSelect = '';
  const span = extraLabel(label);
  const sel = document.createElement('select');
  sel.className = 'dmike-chart-ed-cp-select';
  sel.setAttribute('aria-label', captionText(label));
  options.forEach((o) => {
    const opt = document.createElement('option');
    opt.value = o.value;
    opt.textContent = o.label;
    if (String(o.value) === String(value)) opt.selected = true;
    sel.appendChild(opt);
  });
  sel.addEventListener('change', () => onChange(sel.value));
  wrap.append(span, sel);
  return wrap;
}

/**
 * @typedef {object} PickerSection
 * @property {string} key
 * @property {string} [title]
 * @property {{ get: () => string, set: (c: string) => void }} [color]
 * @property {HTMLElement[]} [rows] - editor rows below the colour
 *
 * @typedef {{ key: string, label: string, sections: PickerSection[] }} PickerTab
 */

const CHANNELS = [
  { key: 'r', label: 'R', max: 255 },
  { key: 'g', label: 'G', max: 255 },
  { key: 'b', label: 'B', max: 255 },
  { key: 'a', label: 'A', max: 100 },
];

/**
 * The controls of one colour: colour field, hex field and the four channels.
 * @param {string} color - any CSS colour
 * @param {(c: string) => void} onInput - gets the new rgba() string
 * @param {string} [name] - what the colour belongs to, for the accessible names
 * @returns {{ field: HTMLElement, hexRow: HTMLElement, rows: HTMLElement[], show: (color: string) => void }}
 *   `show` displays another colour without reporting it
 */
function colorChannels(color, onInput, name = '') {
  const c = toRGBA(color);
  const field = document.createElement('div');
  field.className = 'dmike-chart-ed-cp-preview-color';

  const hexRow = document.createElement('div');
  hexRow.className = 'dmike-chart-ed-cp-hex-row';
  const hexLabel = document.createElement('span');
  hexLabel.textContent = '#';
  const hexInput = document.createElement('input');
  hexInput.type = 'text';
  hexInput.className = 'dmike-chart-ed-cp-hex-input';
  hexInput.spellcheck = false;
  hexInput.maxLength = 8;
  if (name) hexInput.setAttribute('aria-label', `${name} #`);
  hexRow.append(hexLabel, hexInput);

  /** @type {Map<string, { slider: HTMLInputElement, val: HTMLSpanElement }>} */
  const sliders = new Map();
  const paint = () => { field.style.background = rgbaStr(c); };
  const syncHex = () => { hexInput.value = rgbaToHex(c).slice(1); };
  const syncSliders = () => {
    for (const [key, { slider, val }] of sliders) {
      const v = key === 'a' ? Math.round(c.a * 100) : c[key];
      slider.value = v;
      val.textContent = v;
    }
  };

  const rows = CHANNELS.map((ch) => {
    const row = document.createElement('div');
    row.className = 'dmike-chart-ed-cp-slider-row';
    const span = document.createElement('span');
    span.textContent = ch.label;
    const slider = createSliderInput({ value: 0, min: 0, max: ch.max, step: 1, className: `dmike-chart-ed-cp-${ch.key}` });
    slider.setAttribute('aria-label', name ? `${name} ${ch.label}` : ch.label);
    const val = document.createElement('span');
    val.className = 'dmike-chart-ed-cp-val';
    sliders.set(ch.key, { slider, val });
    slider.addEventListener('input', () => {
      val.textContent = slider.value;
      c[ch.key] = ch.key === 'a' ? Number(slider.value) / 100 : Number(slider.value);
      paint();
      syncHex();
      onInput(rgbaStr(c));
    });
    row.append(span, slider, val);
    return row;
  });

  hexInput.addEventListener('input', () => {
    const parsed = parseHex(hexInput.value);
    if (!parsed) return;
    Object.assign(c, parsed);
    syncSliders();
    paint();
    onInput(rgbaStr(c));
  });

  const show = (next) => {
    Object.assign(c, toRGBA(next));
    syncSliders();
    syncHex();
    paint();
  };
  show(color);
  return { field, hexRow, rows, show };
}

/**
 * One section of a tab: title, colour, editor rows.
 * @param {PickerSection} section
 * @param {(run: () => void, own: object) => void} onWrite - runs the write of a colour, then refreshes the other colours
 * @returns {{ el: HTMLElement, block: ReturnType<typeof colorChannels>|null }}
 */
function pickerSection({ key, title, color, rows = [] }, onWrite) {
  const el = document.createElement('div');
  el.className = 'dmike-chart-ed-cp-section';
  el.dataset.cpSection = key;
  if (title) {
    const head = document.createElement('div');
    head.className = 'dmike-chart-ed-subsection-title';
    head.textContent = title;
    el.appendChild(head);
  }
  let block = null;
  if (color) {
    block = colorChannels(color.get(), (str) => onWrite(() => color.set(str), block), title);
    const swatch = document.createElement('div');
    swatch.className = 'dmike-chart-ed-cp-preview dmike-chart-ed-cp-preview--inline';
    swatch.appendChild(block.field);
    block.hexRow.prepend(swatch);
    el.append(block.hexRow, ...block.rows);
  }
  el.append(...rows);
  return { el, block };
}

/**
 * The tabs of a style picker (`opts.tabs`); a single tab has no tab bar.
 * @param {PickerTab[]} tabs
 * @param {(run: () => void) => boolean} write - runs a write unless the picker is closed
 * @param {() => void} onSwitch - after another tab became visible
 * @returns {{ els: HTMLElement[], active: () => string, select: (key: string) => void }}
 */
function pickerTabs(tabs, write, onSwitch) {
  const colors = [];
  let active = tabs[0].key;
  const bar = document.createElement('div');
  bar.className = 'dmike-tabs dmike-chart-ed-cp-tabs';
  bar.setAttribute('role', 'tablist');
  bar.addEventListener('keydown', (ev) => moveTabFocus(bar, ev));

  // A colour may follow another one (connecting line without its own colour).
  const onWrite = (run, own) => {
    if (!write(run)) return;
    for (const { block, get } of colors) if (block !== own) block.show(get());
  };

  const panels = tabs.map((tb) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dmike-tab';
    btn.setAttribute('role', 'tab');
    btn.dataset.cpTab = tb.key;
    btn.textContent = tb.label;
    btn.addEventListener('click', () => select(tb.key));
    bar.appendChild(btn);

    const panel = document.createElement('div');
    panel.dataset.cpPanel = tb.key;
    if (tabs.length > 1) {
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-label', tb.label);
    }
    for (const section of tb.sections) {
      const { el, block } = pickerSection(section, onWrite);
      if (block) colors.push({ block, get: section.color.get });
      panel.appendChild(el);
    }
    return panel;
  });

  function show() {
    for (const btn of bar.children) {
      const on = btn.dataset.cpTab === active;
      btn.classList.toggle('dmike-tab--active', on);
      btn.setAttribute('aria-selected', String(on));
      btn.tabIndex = on ? 0 : -1;
    }
    for (const panel of panels) panel.hidden = panel.dataset.cpPanel !== active;
  }
  function select(key) {
    if (!tabs.some((tb) => tb.key === key)) return;
    active = key;
    show();
    onSwitch();
  }
  show();
  return { els: tabs.length > 1 ? [bar, ...panels] : panels, active: () => active, select };
}

/** Open pickers: where each was opened, and how to close it without taking over its choice. */
const openPickers = new Set();

/**
 * Close the colour pickers opened inside a view that goes away (phase change,
 * project switch). Their choice can no longer reach the stored data, so
 * `onCommit` does not run.
 * @param {Element} root
 * @returns {boolean} whether a choice was dropped
 */
export function closeColorPickersIn(root) {
  let dropped = false;
  for (const picker of [...openPickers]) {
    if (!picker.origin.some((el) => root.contains(el))) continue;
    if (picker.abandon()) dropped = true;
  }
  return dropped;
}

/**
 * Open an RGBA color picker popup.
 * @param {MouseEvent} e
 * @param {string} currentColor - rgba() string
 * @param {function} onChange - Called with new rgba() string on each slider change
 * @param {{
 *   onClose?: () => void,
 *   onCommit?: () => void,
 *   slider?: { label: CpCaption, value: number, min: number, max: number, step?: number, onInput: (v: number) => void },
 *   auto?: { label: string, onClick: () => void },
 *   select?: { label: CpCaption, options: { value: string, label: string }[], value: string, onChange: (v: string) => void },
 *   content?: HTMLElement[],
 *   mainLabel?: string,
 *   targets?: { key: string, label: string, get: () => string, set: (c: string) => void }[],
 *   tabs?: PickerTab[]
 * }} [opts] - `onClose` runs once when the picker closes (overlay click,
 *   Escape or `close()`); `onCommit` runs before it, to store the chosen
 *   colour — but not when the view went away (`closeColorPickersIn`); `slider` adds
 *   one more slider below the colour channels (e.g. a font size), whose
 *   `onInput` gets the number on every move; `auto` adds a button
 *   (`data-cp-auto`) that drops the own colour — `onClick` runs, then the
 *   picker closes; `select` adds a select below the colour channels (e.g. a
 *   line style), whose `onChange` gets the chosen value — together with
 *   `slider` this turns the colour picker into a style picker; `content`
 *   appends ready-built editor rows (`data-cp-content`), e.g. symbol, size
 *   and pattern of a series; `targets` adds more colours the same channels
 *   edit (border, pattern, …): a bar of target buttons (`data-cp-target`,
 *   the own colour is `main`, labelled `mainLabel`) switches which colour the
 *   sliders and the hex field show and write — one picker, no picker inside
 *   a picker; `tabs` replaces the own colour by tabs with sections, each with
 *   its own channels (`currentColor` and `onChange` are unused then). After
 *   closing, the picker writes nothing.
 * @returns {{ close: function, popup: HTMLElement, activeTab: function(): (string|null), selectTab: function(string): void }}
 *   close() removes the popup; activeTab() is the key of the visible tab (null
 *   without `tabs`), selectTab(key) shows another one
 */
export function openColorPicker(e, currentColor, onChange, opts = {}) {
  const overlay = document.createElement('div');
  overlay.className = 'dmike-chart-ed-cp-overlay';
  const popup = document.createElement('div');
  popup.className = 'dmike-chart-ed-cp-popup';

  const rect = e.target.getBoundingClientRect();
  popup.style.left = `${Math.min(rect.left, window.innerWidth - 260)}px`;
  popup.style.top = `${rect.bottom + 6}px`;

  let closed = false;
  let chosen = false;
  const tabs = opts.tabs?.length ? pickerTabs(opts.tabs, (run) => {
    if (closed) return false;
    chosen = true;
    run();
    return true;
  }, fit) : null;
  popup.append(...(tabs ? tabs.els : plainPicker()));

  /** The own colour with its channels, and the bar of further colour targets. */
  function plainPicker() {
    let mainColor = currentColor;
    const targets = [
      { key: 'main', label: opts.mainLabel || '', get: () => mainColor, set: (str) => { mainColor = str; chosen = true; onChange(str); } },
      ...(opts.targets || []),
    ];
    let active = targets[0];
    const bar = document.createElement('div');
    bar.className = 'dmike-chart-ed-cp-targets';
    bar.setAttribute('role', 'group');
    const refs = targets.map((tg) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dmike-chart-ed-cp-target';
      btn.dataset.cpTarget = tg.key;
      const dot = document.createElement('span');
      dot.className = 'dmike-chart-ed-cp-target-dot';
      const lbl = document.createElement('span');
      lbl.textContent = tg.label;
      btn.append(dot, lbl);
      btn.addEventListener('click', () => {
        active = tg;
        channels.show(tg.get());
        syncTargets();
      });
      bar.appendChild(btn);
      return { tg, btn, dot };
    });
    const syncTargets = () => {
      for (const { tg, btn, dot } of refs) {
        dot.style.background = tg.get();
        btn.setAttribute('aria-pressed', String(tg === active));
      }
    };
    const channels = colorChannels(currentColor, (str) => {
      if (closed) return;
      active.set(str);
      syncTargets();
    });
    syncTargets();
    const preview = document.createElement('div');
    preview.className = 'dmike-chart-ed-cp-preview';
    preview.appendChild(channels.field);
    return [...(targets.length > 1 ? [bar] : []), preview, channels.hexRow, ...channels.rows];
  }

  if (opts.select) popup.appendChild(extraSelectRow(opts.select));
  if (opts.content && opts.content.length) {
    const wrap = document.createElement('div');
    wrap.className = 'dmike-chart-ed-cp-extra dmike-chart-ed-cp-content';
    wrap.dataset.cpContent = '';
    wrap.append(...opts.content);
    popup.appendChild(wrap);
  }
  if (opts.slider) popup.appendChild(extraSliderRow(opts.slider));
  if (opts.auto) {
    const autoBtn = document.createElement('button');
    autoBtn.type = 'button';
    autoBtn.className = 'btn btn--secondary btn--sm dmike-chart-ed-cp-auto';
    autoBtn.dataset.cpAuto = '';
    autoBtn.textContent = opts.auto.label;
    autoBtn.addEventListener('click', () => { opts.auto.onClick(); close(); });
    popup.appendChild(autoBtn);
  }

  /**
   * Escape closes the picker, and only the picker. The overlay carries
   * `data-dialog-owns-escape`, so a dialog underneath (form dialog with a
   * colour swatch) leaves this Escape alone; stopImmediatePropagation keeps
   * any later window listener from acting on it too.
   * @param {KeyboardEvent} ev
   */
  const onKeydown = (ev) => {
    if (ev.key !== 'Escape' || ev.isComposing) return;
    ev.stopImmediatePropagation();
    ev.preventDefault();
    close();
  };

  const self = {};
  const close = (commit = true) => {
    if (closed) return;
    closed = true;
    openPickers.delete(entry);
    window.removeEventListener('keydown', onKeydown, true);
    overlay.remove();
    popup.remove();
    // Editor rows have their own handlers: late input must not reach them.
    for (const type of ['input', 'change']) popup.addEventListener(type, (ev) => ev.stopImmediatePropagation(), true);
    if (commit) opts.onCommit?.();
    opts.onClose?.();
  };
  // The swatch may be drawn anew while the picker is open; its component stays.
  const entry = {
    origin: [e.target, e.target.closest('[x-data]')].filter(Boolean),
    abandon() {
      close(false);
      return Boolean(opts.onCommit) && chosen;
    },
  };
  openPickers.add(entry);

  overlay.setAttribute('data-dialog-owns-escape', '');
  overlay.addEventListener('click', () => close());
  window.addEventListener('keydown', onKeydown, true);
  document.body.appendChild(overlay);
  document.body.appendChild(popup);
  fit();

  /** A tall style picker would run off the bottom: move it up into view. */
  function fit() {
    const height = popup.offsetHeight;
    if (popup.getBoundingClientRect().top + height > window.innerHeight) {
      popup.style.top = `${Math.max(8, window.innerHeight - height - 8)}px`;
    }
  }

  self.close = () => close();
  self.popup = popup;
  self.activeTab = () => tabs?.active() ?? null;
  self.selectTab = (key) => { if (!closed) tabs?.select(key); };
  return self;
}
