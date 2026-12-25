/**
 * D.Mike — Editor section "filled areas" of the scatter chart (fill-editor.js)
 *
 * Writes `config.fills` in place, like the sections of reference lines and
 * areas; the chart stores the change through its editor callbacks.
 */
import { parseHex, parseRGBA, rgbaStr } from '../color-picker.js';
import { resolveColor } from './chart-core.js';
import { findSeries } from './fill-geometry.js';
import { edBtnAdd, edInlineNum, edPairRow, edPatternOptions, edRefItemHeader, edSection, edSelectRow, edCaption } from './chart-editor.js';

const COLOR_BELOW = 'rgba(192,57,43,0.25)';

/** @param {any} s @returns {string} */
const keyOf = (s) => s.key ?? s.name;

/** Colour of a series as drawn, semi-transparent. @param {any} s @param {(value: string) => string} colorOf @returns {string} */
function softColor(s, colorOf) {
  const color = colorOf(s.color);
  return rgbaStr({ ...(parseHex(color) ?? parseRGBA(color)), a: 0.25 });
}

/** Mark the control of an editor row. @param {HTMLElement} row @param {string} key @returns {HTMLElement} */
function keyed(row, key) {
  /** @type {HTMLElement} */ (row.querySelector('select, input')).dataset.key = key;
  return row;
}

/**
 * The option value a stored reference stands for: the key of the series it
 * resolves to (a name reference from before keys included), else the
 * reference itself. Read only, the fill keeps what is stored until changed.
 * @param {any[]} series @param {string|undefined} ref
 * @returns {string|undefined}
 */
function resolvedRef(series, ref) {
  const found = ref === undefined ? undefined : findSeries(series, ref);
  return found ? keyOf(found) : ref;
}

/**
 * Series as select options; a series that no longer exists stays selectable
 * under its reference while an area refers to it.
 * @param {any[]} series @param {string|undefined} current resolved reference
 * @returns {{ value: string, label: string }[]}
 */
function seriesOptions(series, current) {
  const list = series.map((s) => ({ value: keyOf(s), label: s.name }));
  if (current !== undefined && !list.some((o) => o.value === current)) list.push({ value: current, label: current });
  return list;
}

/**
 * Build the section with add, edit and delete.
 * @param {any[]} fills - mutated in place
 * @param {any[]} series
 * @param {{ problemOf: (fill: any) => string|null, onUpdate: () => void, onChange: () => void, onOpenColorPicker: Function, colorOf?: (value: string) => string }} callbacks
 *   `onUpdate` rebuilds the editor, `onChange` keeps its elements
 * @param {(key: string) => string} t - chart.editor.<key>
 * @param {(key: string) => string} tf - chart.editor.scatter.fill.<key>
 * @param {{ lang: string, hint: string }} field - options of the number fields
 * @returns {HTMLElement}
 */
export function edFillsSection(fills, series, callbacks, t, tf, field) {
  const sec = edSection(tf('title'));
  sec.dataset.edSection = 'fills';
  const optional = { ...field, optional: true };

  fills.forEach((fill, idx) => {
    const set = (/** @type {Record<string, any>} */ patch) => { Object.assign(fill, patch); callbacks.onUpdate(); };
    const first = resolvedRef(series, fill.series);
    const second = fill.to === 'series' ? resolvedRef(series, fill.toSeries) : undefined;
    const hint = document.createElement('div');
    hint.className = 'dmike-chart-ed-hint';
    const showProblem = () => {
      const problem = callbacks.problemOf(fill);
      hint.hidden = !problem;
      if (problem) hint.dataset.fillProblem = problem; else delete hint.dataset.fillProblem;
      hint.textContent = problem ? tf(`problems.${problem}`) : '';
    };
    // A number field reports on leaving it: a rebuild would take away the field the focus moves to.
    const setNumber = (/** @type {Record<string, any>} */ patch) => {
      Object.assign(fill, patch);
      callbacks.onChange();
      showProblem();
    };
    const item = document.createElement('div');
    item.className = 'dmike-chart-ed-ref-item';
    item.dataset.fillRow = String(idx);

    item.appendChild(edRefItemHeader(fill, () => {
      fills.splice(idx, 1);
      callbacks.onUpdate();
    }, callbacks, t, () => (fill.zone !== 'split' ? {} : {
      mainLabel: tf('colorAbove'),
      targets: [{
        key: 'below', label: tf('colorBelow'),
        get: () => fill.colorBelow ?? COLOR_BELOW,
        set: (/** @type {string} */ c) => set({ colorBelow: c }),
      }],
    })));

    const editor = document.createElement('div');
    editor.className = 'dmike-chart-ed-inline-editor open';
    editor.appendChild(keyed(edSelectRow(edCaption(tf('between'), 'scatter.fill', 'between'), seriesOptions(series, first), first, (v) => {
      set(second === v ? { series: v, toSeries: first } : { series: v });
    }), 'fillSeries'));

    const others = seriesOptions(series, second)
      .filter((o) => o.value !== first)
      .map((o) => ({ value: `series:${o.value}`, label: o.label }));
    editor.appendChild(keyed(edSelectRow(edCaption(tf('and'), 'scatter.fill', 'and'), [
      { value: 'value', label: t('value') },
      { value: 'top', label: tf('top') },
      { value: 'bottom', label: tf('bottom') },
      ...others,
    ], fill.to === 'series' ? `series:${second}` : fill.to, (v) => {
      set(v.startsWith('series:') ? { to: 'series', toSeries: v.slice('series:'.length) } : { to: v });
    }), 'fillTo'));
    if (fill.to === 'value') {
      editor.appendChild(keyed(edInlineNum(edCaption(t('value'), 'scatter.fill', 'value'), fill.value, (v) => setNumber({ value: v }), field), 'fillValue'));
    }

    editor.appendChild(edPairRow(
      keyed(edInlineNum(edCaption(tf('xMin'), 'scatter.fill', 'xMin'), fill.xMin, (v) => setNumber({ xMin: v }), optional), 'fillXMin'),
      keyed(edInlineNum(edCaption(tf('xMax'), 'scatter.fill', 'xMax'), fill.xMax, (v) => setNumber({ xMax: v }), optional), 'fillXMax'),
    ));
    editor.appendChild(keyed(edSelectRow(edCaption(tf('zone'), 'scatter.fill', 'zone'), ['all', 'above', 'below', 'split']
      .map((value) => ({ value, label: tf(`zones.${value}`) })), fill.zone, (v) => {
      set(v === 'split' && !fill.colorBelow ? { zone: v, colorBelow: COLOR_BELOW } : { zone: v });
    }), 'fillZone'));

    const patternSelect = (/** @type {'pattern'|'patternBelow'} */ key, /** @type {string} */ caption) => keyed(
      edSelectRow(edCaption(caption, 'scatter.fill', key), edPatternOptions(), fill[key] ?? '', (v) => {
        if (v) set({ [key]: v });
        else { delete fill[key]; callbacks.onUpdate(); }
      }), key === 'pattern' ? 'fillPattern' : 'fillPatternBelow');
    editor.appendChild(fill.zone === 'split'
      ? edPairRow(patternSelect('pattern', tf('patternAbove')), patternSelect('patternBelow', tf('patternBelow')))
      : patternSelect('pattern', tf('pattern')));

    showProblem();
    editor.appendChild(hint);
    item.appendChild(editor);
    sec.appendChild(item);
  });

  if (series.length) {
    const add = edBtnAdd(`+ ${tf('add')}`, () => {
      fills.push({ series: keyOf(series[0]), to: 'value', value: 0, zone: 'all', color: softColor(series[0], callbacks.colorOf ?? resolveColor) });
      callbacks.onUpdate();
    });
    add.dataset.key = 'addFill';
    sec.appendChild(add);
  }
  return sec;
}
