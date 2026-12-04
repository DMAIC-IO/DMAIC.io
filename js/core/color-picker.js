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

/**
 * The optional extra slider of the colour picker (`opts.slider`), set off from
 * the colour channels by a rule: its label on a line of its own, below it the
 * slider and its value over the full width; marked `data-cp-slider`.
 * @param {{ label: string, value: number, min: number, max: number, step?: number, onInput: (v: number) => void }} cfg
 * @returns {HTMLElement}
 */
function extraSliderRow({ label, value, min, max, step = 1, onInput }) {
  const wrap = document.createElement('div');
  wrap.className = 'dmike-chart-ed-cp-extra';
  wrap.dataset.cpSlider = '';
  const span = document.createElement('span');
  span.className = 'dmike-chart-ed-cp-extra-label';
  span.textContent = label;
  const row = document.createElement('div');
  row.className = 'dmike-chart-ed-cp-slider-row';
  const slider = createSliderInput({ value, min, max, step });
  slider.setAttribute('aria-label', label);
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
 * @param {{ label: string, options: { value: string, label: string }[], value: string, onChange: (v: string) => void }} cfg
 * @returns {HTMLElement}
 */
function extraSelectRow({ label, options, value, onChange }) {
  const wrap = document.createElement('div');
  wrap.className = 'dmike-chart-ed-cp-extra';
  wrap.dataset.cpSelect = '';
  const span = document.createElement('span');
  span.className = 'dmike-chart-ed-cp-extra-label';
  span.textContent = label;
  const sel = document.createElement('select');
  sel.className = 'dmike-chart-ed-cp-select';
  sel.setAttribute('aria-label', label);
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
 *   slider?: { label: string, value: number, min: number, max: number, step?: number, onInput: (v: number) => void },
 *   auto?: { label: string, onClick: () => void },
 *   select?: { label: string, options: { value: string, label: string }[], value: string, onChange: (v: string) => void },
 *   content?: HTMLElement[],
 *   mainLabel?: string,
 *   targets?: { key: string, label: string, get: () => string, set: (c: string) => void }[]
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
 *   a picker. After closing, the picker writes nothing.
 * @returns {{ close: function, popup: HTMLElement, activeTarget: function(): string, selectTarget: function(string): void }}
 *   close() removes the popup; activeTarget() is the key of the colour target the
 *   channels edit (`main` = own colour), selectTarget(key) switches to it
 */
export function openColorPicker(e, currentColor, onChange, opts = {}) {
  const c = parseRGBA(currentColor);
  const overlay = document.createElement('div');
  overlay.className = 'dmike-chart-ed-cp-overlay';
  const popup = document.createElement('div');
  popup.className = 'dmike-chart-ed-cp-popup';

  const rect = e.target.getBoundingClientRect();
  popup.style.left = `${Math.min(rect.left, window.innerWidth - 260)}px`;
  popup.style.top = `${rect.bottom + 6}px`;

  let closed = false;
  let chosen = false;
  // Colour targets: the own colour first, then opts.targets.
  let mainColor = currentColor;
  const targets = [
    { key: 'main', label: opts.mainLabel || '', get: () => mainColor, set: (str) => { mainColor = str; chosen = true; onChange(str); } },
    ...(opts.targets || []),
  ];
  let active = targets[0];
  /** @type {Map<string, { btn: HTMLButtonElement, dot: HTMLSpanElement }>} */
  const targetRefs = new Map();
  if (targets.length > 1) {
    const bar = document.createElement('div');
    bar.className = 'dmike-chart-ed-cp-targets';
    bar.setAttribute('role', 'group');
    for (const tg of targets) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dmike-chart-ed-cp-target';
      btn.dataset.cpTarget = tg.key;
      const dot = document.createElement('span');
      dot.className = 'dmike-chart-ed-cp-target-dot';
      dot.style.background = tg.get();
      const lbl = document.createElement('span');
      lbl.textContent = tg.label;
      btn.append(dot, lbl);
      btn.setAttribute('aria-pressed', String(tg === active));
      btn.addEventListener('click', () => selectTarget(tg));
      targetRefs.set(tg.key, { btn, dot });
      bar.appendChild(btn);
    }
    popup.appendChild(bar);
  }

  const preview = document.createElement('div');
  preview.className = 'dmike-chart-ed-cp-preview';
  const previewColor = document.createElement('div');
  previewColor.className = 'dmike-chart-ed-cp-preview-color';
  previewColor.style.background = currentColor;
  preview.appendChild(previewColor);
  popup.appendChild(preview);

  // Hex input row
  const hexRow = document.createElement('div');
  hexRow.className = 'dmike-chart-ed-cp-hex-row';
  const hexLabel = document.createElement('span');
  hexLabel.textContent = '#';
  const hexInput = document.createElement('input');
  hexInput.type = 'text';
  hexInput.className = 'dmike-chart-ed-cp-hex-input';
  hexInput.value = rgbaToHex(c).slice(1);
  hexInput.spellcheck = false;
  hexInput.maxLength = 8;
  hexRow.appendChild(hexLabel);
  hexRow.appendChild(hexInput);
  popup.appendChild(hexRow);

  /** @type {Map<string, { slider: HTMLInputElement, val: HTMLSpanElement }>} */
  const sliderRefs = new Map();

  const syncHexFromSliders = () => {
    hexInput.value = rgbaToHex(c).slice(1);
  };

  const update = () => {
    if (closed) return;
    const str = rgbaStr(c);
    previewColor.style.background = str;
    syncHexFromSliders();
    active.set(str);
    syncDots();
  };

  /**
   * Repaint every target dot from its getter: a target without a colour of
   * its own (connecting line) follows the colour just written.
   */
  function syncDots() {
    for (const tg of targets) {
      const ref = targetRefs.get(tg.key);
      if (ref) ref.dot.style.background = tg.get();
    }
  }

  /** Show the current colour `c` in the sliders, the hex field and the preview. */
  const syncFromColor = () => {
    for (const [key, { slider, val }] of sliderRefs) {
      const v = key === 'a' ? Math.round(c.a * 100) : c[key];
      slider.value = v;
      val.textContent = v;
    }
    syncHexFromSliders();
    previewColor.style.background = rgbaStr(c);
  };

  /** Switch the colour the channels edit. */
  function selectTarget(tg) {
    active = tg;
    Object.assign(c, parseRGBA(tg.get()));
    syncFromColor();
    for (const [key, { btn }] of targetRefs) btn.setAttribute('aria-pressed', String(key === tg.key));
  }

  [
    { key: 'r', label: 'R', max: 255, cls: 'dmike-chart-ed-cp-r' },
    { key: 'g', label: 'G', max: 255, cls: 'dmike-chart-ed-cp-g' },
    { key: 'b', label: 'B', max: 255, cls: 'dmike-chart-ed-cp-b' },
    { key: 'a', label: 'A', max: 100, cls: 'dmike-chart-ed-cp-a' },
  ].forEach(ch => {
    const row = document.createElement('div');
    row.className = 'dmike-chart-ed-cp-slider-row';
    const span = document.createElement('span');
    span.textContent = ch.label;
    const initVal = ch.key === 'a' ? Math.round(c.a * 100) : c[ch.key];
    const slider = createSliderInput({
      value: initVal, min: 0, max: ch.max, step: 1,
      className: ch.cls,
    });
    const val = document.createElement('span');
    val.className = 'dmike-chart-ed-cp-val';
    val.textContent = initVal;
    sliderRefs.set(ch.key, { slider, val });
    slider.addEventListener('input', () => {
      val.textContent = slider.value;
      if (ch.key === 'a') c.a = Number(slider.value) / 100;
      else c[ch.key] = Number(slider.value);
      update();
    });
    row.appendChild(span);
    row.appendChild(slider);
    row.appendChild(val);
    popup.appendChild(row);
  });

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

  // Hex input → update sliders + color
  hexInput.addEventListener('input', () => {
    const parsed = parseHex(hexInput.value);
    if (!parsed) return;
    c.r = parsed.r;
    c.g = parsed.g;
    c.b = parsed.b;
    c.a = parsed.a;
    for (const [key, { slider, val }] of sliderRefs) {
      const v = key === 'a' ? Math.round(c.a * 100) : c[key];
      slider.value = v;
      val.textContent = v;
    }
    if (closed) return;
    previewColor.style.background = rgbaStr(c);
    active.set(rgbaStr(c));
    syncDots();
  });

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
  // A tall style picker would run off the bottom: move it up into view.
  const height = popup.offsetHeight;
  if (rect.bottom + 6 + height > window.innerHeight) {
    popup.style.top = `${Math.max(8, window.innerHeight - height - 8)}px`;
  }

  self.close = () => close();
  self.popup = popup;
  self.activeTarget = () => active.key;
  self.selectTarget = (key) => {
    const tg = targets.find((x) => x.key === key);
    if (tg && !closed) selectTarget(tg);
  };
  return self;
}
