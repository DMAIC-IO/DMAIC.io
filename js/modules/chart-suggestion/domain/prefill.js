/**
 * D.Mike — Chart suggestion: prefills. Pure.
 *
 * Maps a chart type to the module that draws it and the values its new instance
 * gets, as `instance.set` takes them. Fields not named here keep the defaults
 * of the target module, so a prefill never has to follow its schema version.
 */

import { withRowIds } from '../../../core/dataset-ids.js';

/** @typedef {{ id: string, role: string }} Column */
/** @typedef {{ target: string, values: Record<string, any> }} Prefill */

/** @param {Column[]} cols @returns {Column[]} */
const continuous = (cols) => cols.filter((c) => c.role === 'continuous');
/** @param {Column[]} cols @returns {Column[]} */
const categorical = (cols) => cols.filter((c) => c.role === 'categorical' || c.role === 'ordinal');

/**
 * One row per continuous column, all with the first categorical column as group.
 * @param {string} target @param {Column[]} cols @param {(c: Column|undefined) => object|null} ref
 * @param {(value: object|null, group: object|null) => object} row
 * @returns {Prefill|null}
 */
function perColumn(target, cols, ref, row) {
  const values = continuous(cols);
  if (values.length === 0) return null;
  const group = ref(categorical(cols)[0]);
  return { target, values: { datasets: withRowIds(values.map((c) => row(ref(c), group))) } };
}

/**
 * The first continuous column in `columnRef`.
 * @param {string} target @param {Column[]} cols @param {(c: Column|undefined) => object|null} ref
 * @param {object} [more] further values
 * @returns {Prefill|null}
 */
function firstColumn(target, cols, ref, more = {}) {
  const [first] = continuous(cols);
  return first ? { target, values: { columnRef: ref(first), ...more } } : null;
}

/** @param {string} target @param {object} row @param {object} [more] further values @returns {Prefill} */
const oneRow = (target, row, more = {}) => ({ target, values: { datasets: withRowIds([row]), ...more } });

/**
 * Prefill adapters: the selected columns → target module and values. `ref`
 * turns a column into its reference (`null` without one). Returns null when the
 * columns do not satisfy the minimum of that module.
 * @type {Record<string, (cols: Column[], ref: (c: Column|undefined) => object|null) => Prefill|null>}
 */
export const MODULE_PREFILL = {
  histogram: (cols, ref) => perColumn('histogram', cols, ref, (valueRef) => ({ valueRef, groupRef: null })),
  xy(cols, ref) {
    const [x, y] = continuous(cols);
    if (!y) return null;
    return oneRow('xy-plot', { x: ref(x), y: ref(y), group: null, size: null, errorBars: { mode: 'none' } });
  },
  run: (cols, ref) => firstColumn('run-chart', cols, ref),
  imr(cols, ref) {
    // The control-chart module plots in row order; with a date column the
    // preview sorts by date, so opening it would show a different chart.
    if (cols.some((c) => c.role === 'date')) return null;
    return firstColumn('control-chart', cols, ref, { chartTypeId: 'i-mr' });
  },
  transformedImr: (cols, ref) => firstColumn('transformed-imr-chart', cols, ref, { lambdaMode: 'auto' }),
  boxplot: (cols, ref) => perColumn('boxplot', cols, ref, (value, group) => ({ value, group })),
  ivp: (cols, ref) => perColumn('individual-value-plot', cols, ref, (value, group) => ({ value, group, group2: null, group3: null })),
  dotPlot: (cols, ref) => perColumn('dot-plot', cols, ref, (value, group) => ({ value, group, group2: null, group3: null })),
  probability(cols, ref) {
    const [first] = continuous(cols);
    return first ? oneRow('probability-plot', { valueRef: ref(first), groupRef: null }) : null;
  },
  bar(cols, ref) {
    const [value] = continuous(cols);
    const [x, group] = categorical(cols);
    if (group) return oneRow('bar', { x: ref(x), y: null, g: ref(group) }, { stacked: true });
    if (x) return oneRow('bar', { x: ref(x), y: ref(value), g: null });
    return value ? oneRow('bar', { x: ref(value), y: null, g: null }) : null;
  },
  pareto(cols, ref) {
    const [x, group] = categorical(cols);
    const category = x ?? continuous(cols)[0];
    return category ? oneRow('pareto', { x: ref(category), y: null, g: ref(group) }) : null;
  },
  mosaic(cols, ref) {
    const [x, group] = categorical(cols);
    return group ? oneRow('mosaic', { x: ref(x), g: ref(group) }) : null;
  },
  heatmap(cols, ref) {
    const [group, x] = categorical(cols);
    if (!x) return null;
    const [value] = continuous(cols);
    return oneRow('heatmap', { x: ref(x), g: ref(group), v: ref(value) }, value ? { chart: { valueDecimals: 2 } } : {});
  },
};

/**
 * Suggestion chart-type → prefill adapter. Types not in this table have no
 * open-in-module button (pie, ewma, scatter-matrix, and preview-only
 * composites like main-effects / interaction-plot / scatter-marginal / cusum).
 */
export const CHART_TYPE_TO_PREFILL = {
  'histogram':             MODULE_PREFILL.histogram,
  'scatter':               MODULE_PREFILL.xy,
  'run-chart':             MODULE_PREFILL.run,
  'control-chart':         MODULE_PREFILL.imr,
  'transformed-imr-chart': MODULE_PREFILL.transformedImr,
  'boxplot':               MODULE_PREFILL.boxplot,
  'individual-value-plot': MODULE_PREFILL.ivp,
  'dot-plot':              MODULE_PREFILL.dotPlot,
  'probability-plot':      MODULE_PREFILL.probability,
  'bar':                   MODULE_PREFILL.bar,
  'pareto':                MODULE_PREFILL.pareto,
  'mosaic':                MODULE_PREFILL.mosaic,
  'heatmap':               MODULE_PREFILL.heatmap,
};

/**
 * Vorbelegung des Zielmoduls für einen Diagrammtyp, oder null, wenn der Typ
 * kein Zielmodul hat, die Quelle fehlt oder die Spalten dessen Minimum nicht erfüllen.
 * @param {string|null} type
 * @param {Array<{ id: string, role: string }>} cols
 * @param {string} sourceInstanceId
 * @param {string} sourceSheetId
 * @returns {Prefill|null}
 */
export function buildPrefill(type, cols, sourceInstanceId, sourceSheetId) {
  const fn = CHART_TYPE_TO_PREFILL[type];
  if (!fn || !sourceInstanceId || !sourceSheetId) return null;
  return fn(cols || [], (c) => (c ? { instanceId: sourceInstanceId, sheetId: sourceSheetId, columnId: c.id } : null));
}

/**
 * Vorbelegung des Zielmoduls für einen Typ und die gewählten Bezüge, oder null ohne Bezug.
 * @param {Array<{ instanceId: string, sheetId?: string, columnId: string }>} refs die gewählten Spaltenbezüge (der erste gibt die Quelle)
 * @param {string|null} type
 * @param {Array<{ id: string, role: string }>} cols
 * @returns {Prefill|null}
 */
export function prefillFor(refs, type, cols) {
  const first = refs[0];
  if (!first) return null;
  return buildPrefill(type, cols, first.instanceId, first.sheetId ?? '');
}
