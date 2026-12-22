/**
 * D.Mike — chart editor row "plot area" (editor-plot-fill.js)
 *
 * Fills the plot area with nothing, one colour or a linear gradient
 * (`config.plotFill`, see plot-fill.js). For a gradient the row shows a stop
 * bar with one marker per stop, add/remove buttons, the anchor (area, X or Y
 * axis), the angle (area only), and position and colour of the selected stop.
 *
 * Moving a marker is the core move gesture `plotFillStop`: while moving the
 * chart only previews, the drop writes once (`onChange`, one undo step). Edits
 * that change the rows (mode, anchor, add, remove) call `onUpdate`, which
 * rebuilds the editor; the caller must call `detach()` before that rebuild so
 * a running move is aborted and writes nothing. A render that changes the
 * visible range without rebuilding the editor (zoom, pan, scale type) is
 * followed by `refresh()`: the bar takes over the new range in place.
 */
import {
  edSelectRow, edColorPair, appendCaption, numberInput, showNumber, readNumber, setInvalid, themeTextColor,
} from './chart-editor.js';
import { edCaption } from './editor-help.js';
import {
  PLOT_FILL_MIN_STOPS, PLOT_FILL_MAX_STOPS, defaultGradient, addStop, removeStop, moveStop, convertAnchor, stopStep,
  posToUnit, unitToPos,
} from './plot-fill.js';
import { plotFillStop } from './interaction/plot-fill-stop.js';
import { attachGesture } from '../interaction/attach.js';
import { formatNumber } from '../number-format.js';
import { icon } from '../icon.js';

/** Selected stop per config object; survives the rebuilds of the editor. */
const selection = new WeakMap();

/** Marker index to focus after the next rebuild of the editor, per config object. */
const refocus = new WeakMap();

/** Sums like 0.255 · 100 without binary noise. */
const tidy = (v) => Number(v.toPrecision(12));

/**
 * @typedef {object} PlotFillAxes
 * @property {{x: boolean, y: boolean}} numeric axes a gradient may be bound to
 * @property {{x: number[], y: number[]}} range visible range per axis
 * @property {{x: boolean, y: boolean}} [log] axes with a log10 scale: the bar shows that scale
 * @property {{x: number, y: number}} tickStep distance of two ticks per axis
 */

/**
 * Build the "plot area" row of the chart section.
 * @param {{ plotFill?: any, bgColor?: string|null }} cfg - mutated: `plotFill` is replaced, never changed in place
 * @param {{ t: function(string): string, pick: function, onChange: function(): void,
 *   onUpdate: function(): void, preview: function(): void, axes: PlotFillAxes, lang?: string,
 *   gestureT?: function(string, object=): string, notify?: function(string, string): void }} opts
 *   `pick` = openColorPicker; `onChange` re-renders and persists; `onUpdate` also rebuilds
 *   the editor; `preview` re-renders without persisting; `gestureT` translates the move
 *   announcements (`common.gesture.*`)
 * @returns {{ el: HTMLElement, detach: function(): void, refresh: function(): void }}
 */
export function edPlotFillRow(cfg, opts) {
  const { t, pick, onChange, onUpdate } = opts;
  const el = document.createElement('div');
  el.className = 'dmike-chart-ed-fill';
  el.dataset.edRow = 'plotFill';
  const fill = cfg.plotFill && typeof cfg.plotFill === 'object' ? cfg.plotFill : null;
  const mode = fill?.mode === 'solid' || fill?.mode === 'gradient' ? fill.mode : 'none';
  const baseColor = () => fill?.color || cfg.bgColor || themeTextColor('--color-bg-primary');

  const modeRow = edSelectRow(edCaption(t('plotFill'), '', 'plotFill'), [
    { value: 'none', label: t('plotFillNone') },
    { value: 'solid', label: t('plotFillSolid') },
    { value: 'gradient', label: t('plotFillGradient') },
  ], mode, (v) => {
    if (v === 'none') cfg.plotFill = null;
    else if (v === 'solid') cfg.plotFill = { ...(fill ?? {}), mode: 'solid', color: baseColor() };
    else cfg.plotFill = Array.isArray(fill?.stops) ? { ...fill, mode: 'gradient' } : defaultGradient(baseColor());
    onUpdate();
  });
  const modeSelect = modeRow.querySelector('select');
  modeSelect.dataset.key = 'plotFillMode';
  modeSelect.setAttribute('aria-label', t('plotFill'));
  el.appendChild(modeRow);

  if (mode === 'solid') {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.className = 'dmike-chart-ed-color-swatch';
    swatch.dataset.key = 'plotFill';
    swatch.title = t('plotFillColor');
    swatch.setAttribute('aria-label', t('plotFillColor'));
    swatch.style.background = fill.color || '';
    swatch.addEventListener('click', (e) => {
      pick(e, cfg.plotFill?.color || baseColor(), (c) => {
        cfg.plotFill = { ...cfg.plotFill, mode: 'solid', color: c };
        swatch.style.background = c;
        onChange();
      });
    });
    modeRow.appendChild(swatch);
  }
  if (mode !== 'gradient' || !Array.isArray(fill.stops) || fill.stops.length === 0) {
    return { el, detach() {}, refresh() {} };
  }
  const block = gradientBlock(cfg, fill, opts);
  el.appendChild(block.el);
  return { el, detach: block.detach, refresh: block.refresh };
}

/**
 * Range the stop bar shows: 0…1 for the area, else the visible axis range.
 * @param {string} anchor
 * @param {PlotFillAxes} axes
 * @returns {number[]} [lo, hi] with lo < hi
 */
function barRange(anchor, axes) {
  if (anchor !== 'x' && anchor !== 'y') return [0, 1];
  const r = axes.range?.[anchor] ?? [];
  if (!Number.isFinite(r[0]) || !Number.isFinite(r[1])) return [0, 1];
  const lo = Math.min(r[0], r[1]);
  const hi = Math.max(r[0], r[1]);
  if (hi > lo) return [lo, hi];
  const pad = Math.abs(lo) / 2 || 0.5;
  return [lo - pad, hi + pad];
}

/**
 * The gradient part: stop bar, add/remove, anchor, angle, position, colour.
 * @param {object} cfg
 * @param {object} fill - the stored gradient
 * @param {object} opts - see edPlotFillRow
 * @returns {{ el: HTMLElement, detach: function(): void, refresh: function(): void }}
 */
function gradientBlock(cfg, fill, opts) {
  const { t, pick, onChange, onUpdate, preview, axes, lang = 'en' } = opts;
  const anchor = fill.anchor === 'x' || fill.anchor === 'y' ? fill.anchor : 'area';
  const area = anchor === 'area';
  // Range and scale the bar shows; `refresh` follows the chart.
  const view = () => ({ range: barRange(anchor, axes), log: !area && axes.log?.[anchor] === true });
  let { range, log } = view();
  const frac = (pos) => posToUnit(pos, range, log);
  const shown = (pos) => (area ? tidy(pos * 100) : pos);
  const label = (pos) => {
    const n = formatNumber(shown(pos), lang, { profile: 'input' });
    return area ? `${n} %` : n;
  };
  const stopsNow = () => cfg.plotFill.stops;
  let sel = Math.max(0, Math.min(selection.get(cfg) ?? 0, fill.stops.length - 1));
  selection.set(cfg, sel);

  const el = document.createElement('div');
  el.className = 'dmike-chart-ed-fill__gradient';

  // 1. Stop bar with add/remove.
  const stopsRow = document.createElement('div');
  stopsRow.className = 'dmike-chart-ed-fill__stops';
  const stopsLbl = document.createElement('label');
  appendCaption(stopsLbl, edCaption(t('plotFillStops'), '', 'plotFillStops'));
  const bar = document.createElement('div');
  bar.className = 'dmike-chart-ed-fill__bar';
  const track = document.createElement('div');
  track.className = 'dmike-chart-ed-fill__track';
  track.setAttribute('aria-hidden', 'true');
  bar.appendChild(track);
  /** @type {HTMLButtonElement[]} markers[i] shows stops[i] */
  let markers = fill.stops.map(() => {
    const m = document.createElement('button');
    m.type = 'button';
    m.className = 'dmike-chart-ed-fill-stop';
    bar.appendChild(m);
    return m;
  });
  stopsLbl.addEventListener('click', () => markers[sel]?.focus());

  const button = (action, glyph, text, onClick) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'dmike-chart-ed-btn-icon';
    b.dataset.action = action;
    b.title = text;
    b.setAttribute('aria-label', text);
    b.appendChild(icon(glyph, { size: 'sm' }));
    b.addEventListener('click', onClick);
    return b;
  };
  const addBtn = button('addStop', 'action.add', t('plotFillAddStop'), () => {
    const before = stopsNow();
    const next = addStop(before, log);
    if (next === before) return;
    selection.set(cfg, next.findIndex((s) => !before.includes(s)));
    refocus.set(cfg, selection.get(cfg));
    cfg.plotFill = { ...cfg.plotFill, stops: next };
    onUpdate();
  });
  const remove = () => {
    const before = stopsNow();
    const next = removeStop(before, sel);
    if (next === before) return;
    selection.set(cfg, Math.min(sel, next.length - 1));
    refocus.set(cfg, selection.get(cfg));
    cfg.plotFill = { ...cfg.plotFill, stops: next };
    onUpdate();
  };
  const removeBtn = button('removeStop', 'action.delete', t('plotFillRemoveStop'), remove);
  addBtn.disabled = fill.stops.length >= PLOT_FILL_MAX_STOPS;
  removeBtn.disabled = fill.stops.length <= PLOT_FILL_MIN_STOPS;
  stopsRow.append(stopsLbl, bar, addBtn, removeBtn);
  el.appendChild(stopsRow);

  // 2. Anchor; the axes only while numeric (the stored one is always offered).
  const anchors = [{ value: 'area', label: t('plotFillAnchorArea') }];
  for (const ax of ['x', 'y']) {
    if (axes.numeric?.[ax] || anchor === ax) {
      anchors.push({ value: ax, label: t(ax === 'x' ? 'plotFillAnchorX' : 'plotFillAnchorY') });
    }
  }
  const anchorRow = edSelectRow(edCaption(t('plotFillAnchor'), '', 'plotFillAnchor'), anchors, anchor, (v) => {
    cfg.plotFill = convertAnchor(cfg.plotFill, v, axes.range, axes.log);
    onUpdate();
  });
  const anchorSelect = anchorRow.querySelector('select');
  anchorSelect.dataset.key = 'plotFillAnchor';
  anchorSelect.setAttribute('aria-label', t('plotFillAnchor'));
  el.appendChild(anchorRow);

  // Number row checked while typing, written on change.
  const numberRow = (key, value, integer, check, write, unit = '') => {
    const row = document.createElement('div');
    row.className = 'dmike-chart-ed-inline-row';
    const lbl = document.createElement('label');
    appendCaption(lbl, edCaption(t(key), '', key));
    const inp = numberInput(integer);
    inp.dataset.key = key;
    inp.setAttribute('aria-label', t(key));
    showNumber(inp, value, lang);
    const reason = () => check(readNumber(inp));
    inp.addEventListener('input', () => setInvalid(inp, reason()));
    inp.addEventListener('change', () => {
      const why = reason();
      setInvalid(inp, why);
      if (why === null) write(readNumber(inp), inp);
    });
    lbl.addEventListener('click', () => inp.focus());
    row.append(lbl, inp);
    if (unit) {
      const u = document.createElement('span');
      u.className = 'dmike-chart-ed-fill__unit';
      u.textContent = unit;
      row.appendChild(u);
    }
    return { row, inp };
  };

  // 3. Angle (area only).
  if (area) {
    const { row } = numberRow('plotFillAngle', Number.isFinite(fill.angle) ? fill.angle : 90, true,
      (n) => (n !== null && Number.isInteger(n) && n >= 0 && n <= 359 ? null : t('plotFillAngleInvalid')),
      (n) => {
        cfg.plotFill = { ...cfg.plotFill, angle: n };
        onChange();
      }, '°');
    el.appendChild(row);
  }

  // Write a new order of stops after a move; the markers follow their stop.
  const applyMove = (index, pos) => {
    const moved = moveStop(stopsNow(), index, pos);
    cfg.plotFill = { ...cfg.plotFill, stops: moved.stops };
    if (moved.index !== index) {
      const m = markers[index];
      const hadFocus = m.ownerDocument.activeElement === m;
      markers = markers.filter((x) => x !== m);
      markers.splice(moved.index, 0, m);
      bar.append(...markers);
      if (hadFocus) m.focus();
    }
    paint(moved.stops);
    select(moved.index);
    onChange();
  };

  // 4. Position of the selected stop.
  const position = numberRow('plotFillPosition', null, false,
    (n) => {
      if (n === null || Number.isNaN(n)) return t('numberInvalid');
      return area && (n < 0 || n > 100) ? t('plotFillPercentInvalid') : null;
    },
    (n) => applyMove(sel, area ? n / 100 : n), area ? '%' : '');
  el.appendChild(position.row);

  // 5. Colour of the selected stop.
  const colour = edColorPair(edCaption(t('plotFillColor'), '', 'plotFillColor'), '', (e) => {
    const at = sel;
    pick(e, stopsNow()[at].color, (c) => {
      cfg.plotFill = { ...cfg.plotFill, stops: stopsNow().map((s, i) => (i === at ? { ...s, color: c } : s)) };
      paint(stopsNow());
      onChange();
    });
  });
  colour.swatch.dataset.key = 'plotFillColor';
  colour.swatch.title = t('plotFillColor');
  el.appendChild(colour.el);

  /** Draw track and markers for `list` (markers[i] ↔ list[i]). */
  function paint(list) {
    // A stop ≤ 0 on a log axis has no place there; a gradient needs two stops.
    const sorted = [...list].sort((a, b) => a.pos - b.pos).filter((s) => Number.isFinite(frac(s.pos)));
    if (sorted.length === 1) sorted.push(sorted[0]);
    track.style.background = sorted.length ? `linear-gradient(to right, ${sorted
      .map((s) => `${s.color} ${tidy(frac(s.pos) * 100)}%`).join(', ')})` : '';
    list.forEach((s, i) => {
      const m = markers[i];
      const f = frac(s.pos);
      const outside = !(f >= 0 && f <= 1);
      m.dataset.index = String(i);
      m.style.left = `${tidy(Math.min(1, Math.max(0, Number.isFinite(f) ? f : 0)) * 100)}%`;
      m.style.setProperty('--stop-color', s.color);
      m.classList.toggle('dmike-chart-ed-fill-stop--outside', outside);
      m.classList.toggle('dmike-chart-ed-fill-stop--before', outside && f < 0);
      m.classList.toggle('dmike-chart-ed-fill-stop--after', outside && f > 1);
      const name = `${t('plotFillStop')} ${i + 1}: ${label(s.pos)}`;
      m.setAttribute('aria-label', name);
      m.title = name;
    });
  }

  /** Select stop `i`: marker state, position field, colour swatch. */
  function select(i) {
    sel = i;
    selection.set(cfg, i);
    markers.forEach((m, j) => {
      m.classList.toggle('dmike-chart-ed-fill-stop--selected', j === i);
      m.setAttribute('aria-pressed', j === i ? 'true' : 'false');
    });
    const s = stopsNow()[i];
    showNumber(position.inp, shown(s.pos), lang);
    setInvalid(position.inp, null);
    colour.swatch.style.background = s.color;
  }

  paint(fill.stops);
  select(sel);
  if (refocus.has(cfg)) {
    const at = refocus.get(cfg);
    refocus.delete(cfg);
    // The rebuilt row is not in the document yet: focus once it is.
    queueMicrotask(() => { if (bar.isConnected) markers[at]?.focus(); });
  }

  // Selection: click or focus; Delete removes the selected stop.
  let stored = null; // fill before a running move; set while previewing
  const indexOf = (target) => {
    const m = target.closest?.('.dmike-chart-ed-fill-stop');
    return m && bar.contains(m) ? Number(m.dataset.index) : null;
  };
  bar.addEventListener('click', (e) => {
    const i = indexOf(e.target);
    if (i !== null) select(i);
  });
  bar.addEventListener('focusin', (e) => {
    const i = indexOf(e.target);
    if (i !== null && stored === null && i !== sel) select(i);
  });
  bar.addEventListener('keydown', (e) => {
    if (e.key !== 'Delete' || stored !== null || bar.querySelector('[data-gesture-dragging]')) return;
    const i = indexOf(e.target);
    if (i === null) return;
    e.preventDefault();
    select(i);
    remove();
  });

  // Gesture: preview without writing, the drop is the one write.
  const host = {
    get fill() { return cfg.plotFill; },
    dragPos(pos, fromX, toX) {
      const by = (toX - fromX) / (bar.getBoundingClientRect().width || 1);
      return unitToPos(Math.max(frac(pos), log ? 0 : -Infinity) + by, range, log);
    },
    stepPos(pos, dir) {
      // On a log scale 1 % of the bar: a fixed distance would be a leap at
      // the low end and invisible at the high end.
      if (log) return tidy(unitToPos(Math.max(frac(pos), 0) + dir / 100, range, true));
      const s = stopStep({ anchor }, axes.tickStep ?? {});
      return tidy(pos + dir * (Number.isFinite(s) && s > 0 ? s : (range[1] - range[0]) / 100));
    },
    get range() { return range; },
    label,
    setPreview(pos) {
      if (!pos) {
        if (stored === null) return;
        cfg.plotFill = stored;
        stored = null;
        paint(stopsNow());
        preview();
        return;
      }
      if (stored === null) stored = cfg.plotFill;
      const list = stored.stops.map((s, i) => (i === pos.index ? { ...s, pos: pos.pos } : s));
      cfg.plotFill = { ...stored, stops: moveStop(stored.stops, pos.index, pos.pos).stops };
      paint(list);
      preview();
    },
  };
  const env = {
    execute(name, args) {
      if (name !== 'plotFill.moveStop') throw new Error(`unknown command ${name}`);
      if (!Number.isFinite(args.pos)) throw new Error(t('numberInvalid'));
      applyMove(args.index, args.pos);
    },
    t: opts.gestureT,
    notify: opts.notify,
    errorText: (err) => (err instanceof Error ? err.message : String(err)),
  };
  const detach = attachGesture(bar, plotFillStop, host, env);
  /** Take over the range and scale of the last render; not during a preview, whose drop renders again. */
  const refresh = () => {
    if (stored !== null) return;
    const next = view();
    if (next.log === log && next.range[0] === range[0] && next.range[1] === range[1]) return;
    ({ range, log } = next);
    paint(stopsNow());
  };
  return { el, detach, refresh };
}
