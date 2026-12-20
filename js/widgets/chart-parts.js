/**
 * D.Mike — Bausteine der Diagramm-Widgets (chart-parts.js)
 *
 * Ein Basisstück mit den Schlüsseln aller Diagrammtypen, dazu je Typ seine
 * Schlüssel und Reihen. `editable: true` markiert, was der Diagramm-Editor
 * ändern darf; daraus entsteht `edits()`, die Feldart der gespeicherten
 * Editor-Einstellungen (alles optional, Reihen mit Namen als Schlüssel und
 * `label` als im Editor geändertem Namen).
 * Rein: importiert nur core/model.js.
 */
import { defineWidget, text, number, boolean, oneOf, list, object, map, color } from '../core/model.js';

const opt = { optional: true };
const ed = { optional: true, editable: true };

/** Bezugslinie, wie der Diagramm-Editor sie schreibt. */
export const REF_LINE = object({
  dir: oneOf(['h', 'v']), value: number(),
  label: text(opt), showLabel: boolean(opt), hidden: boolean(opt), dash: oneOf(['solid', 'dash', 'dot', 'dashdot', 'longdash'], opt), width: number(opt), color: color(opt),
});
/** Bezugsbereich, wie der Diagramm-Editor ihn schreibt. */
export const REF_AREA = object({
  dir: oneOf(['x', 'y']), min: number(), max: number(),
  label: text(opt), color: color(opt), hidden: boolean(opt),
});
/**
 * A line or area the module computes: like the editor's, plus an optional
 * role key with its kind prefix (`l:ucl`, `a:ci`) that keeps its legend
 * place and eye while label and value change (ChartBase._legendEntries).
 */
const keyed = (/** @type {any} */ spec) => object({ key: text(opt), ...spec.shape });

/** Editor settings of series that come from the data, keyed by their name (core/chart/series-styles.js). */
export const SERIES_STYLES = list(object({
  name: text(), label: text(opt), color: color(opt), symbol: text(opt), visible: boolean(opt),
}), ed);

/**
 * Achsenbereich aus dem Diagramm-Editor: eine gesetzte Seite legt die Achse fest.
 * `xStep`/`yStep` (> 0) set the tick step of a linear axis; empty = automatic.
 */
export const AXIS_RANGE = object({
  xMin: number({ ...opt, nullable: true }), xMax: number({ ...opt, nullable: true }),
  yMin: number({ ...opt, nullable: true }), yMax: number({ ...opt, nullable: true }),
  xStep: number({ ...opt, nullable: true, exclusiveMin: 0 }), yStep: number({ ...opt, nullable: true, exclusiveMin: 0 }),
}, { ...ed, nullable: true });

/** Editor axis format: scale type, tick decimals, power-of-ten exponent per axis. */
export const AXIS_FORMAT = object({
  xScale: oneOf(['linear', 'log10'], { ...opt, nullable: true }),
  yScale: oneOf(['linear', 'log10'], { ...opt, nullable: true }),
  xDec: number({ ...opt, nullable: true, integer: true, min: 0, max: 10 }),
  yDec: number({ ...opt, nullable: true, integer: true, min: 0, max: 10 }),
  xExp: number({ ...opt, nullable: true, integer: true, min: -15, max: 15 }),
  yExp: number({ ...opt, nullable: true, integer: true, min: -15, max: 15 }),
}, { ...ed, nullable: true });

/**
 * Fill of the plot area (inside the axes): one solid colour or a gradient. Both parts are kept when
 * the mode switches. `pos` is a share of the area (0…1) with anchor 'area' (also when the anchor
 * is missing, as the renderer reads it) and an axis value with 'x'/'y'; the object rule checks it
 * for a gradient (a solid fill keeps its gradient part unused). Stop limits mirror
 * PLOT_FILL_MIN_STOPS/MAX_STOPS in core/chart/plot-fill.js (not imported: this file only imports
 * core/model.js).
 */
export const PLOT_FILL = object({
  mode: oneOf(['solid', 'gradient']), color: color(opt),
  anchor: oneOf(['area', 'x', 'y'], opt), angle: number({ ...opt, integer: true, min: 0, max: 359 }),
  stops: list(object({ pos: number(), color: color() }), { ...opt, minCount: 2, maxCount: 10 }),
}, {
  ...ed, nullable: true,
  check: {
    test: (v) => v.mode !== 'gradient' || (v.anchor ?? 'area') !== 'area' || (v.stops ?? []).every((st) => st.pos >= 0 && st.pos <= 1),
    allowed: "stop positions 0…1 for a gradient with anchor 'area' (axis values with anchor 'x' or 'y')",
  },
});

/** Schlüssel aller Typen (ChartBase). */
export const BASE = Object.freeze({
  title: text(ed), showTitle: boolean(ed), xLabel: text(ed), yLabel: text(ed),
  showXLabel: boolean(ed), showYLabel: boolean(ed), showLegend: boolean(ed),
  // Farben aus den Textstil-Quadraten (Titel, Achsenbeschriftung je Achse, Skala); ohne Wert gilt die Themefarbe,
  // ohne xLabelSize/yLabelSize gilt labelSize. Reihenfolge wie ChartBase.editorKeys.
  titleSize: number({ ...ed, min: 6, max: 48 }), titleColor: color(ed), labelSize: number({ ...ed, min: 6, max: 48 }),
  xLabelSize: number({ ...ed, min: 6, max: 48 }), yLabelSize: number({ ...ed, min: 6, max: 48 }),
  xLabelColor: color(ed), yLabelColor: color(ed),
  tickSize: number({ ...ed, min: 6, max: 48 }), tickColor: color(ed), legendSize: number({ ...ed, min: 6, max: 48 }),
  showXTicks: boolean(ed), showYTicks: boolean(ed), showXGrid: boolean(ed), showYGrid: boolean(ed), bgColor: color({ ...ed, nullable: true }), plotFill: PLOT_FILL,
  // Frame around the whole chart; without frameColor the theme colour applies.
  frameStyle: oneOf(['none', 'solid', 'dash', 'dot', 'longdash'], ed), frameColor: color(ed), frameWidth: number({ ...ed, min: 0.5, max: 10 }),
  refLines: list(REF_LINE, ed), refAreas: list(REF_AREA, ed),
  // Vom Modul berechnete Linien/Bereiche: gezeichnet vor denen des Editors,
  // nicht im Editor, nicht gespeichert (ChartBase._allRefLines).
  moduleRefLines: list(keyed(REF_LINE), opt), moduleRefAreas: list(keyed(REF_AREA), opt),
  axisRange: AXIS_RANGE, axisFormat: AXIS_FORMAT,
  chartWidth: number({ ...ed, nullable: true, min: 100, max: 4000 }), chartHeight: number({ ...ed, nullable: true, min: 100, max: 4000 }),
  sizeExportOnly: boolean(ed), legendOrder: list(text(), ed), legendHidden: list(text(), ed),
  xMin: number({ ...opt, nullable: true }), xMax: number({ ...opt, nullable: true }),
  yMin: number({ ...opt, nullable: true }), yMax: number({ ...opt, nullable: true }),
  fileName: text(opt),
});

/**
 * The settings field spec, with `helpLabel` when `opts.label` names a caption of the
 * module (key relative to `modules.<id>.`): describe puts it before the shared text.
 * Without options the one shared spec of the widget.
 * @param {Readonly<any>} edits @param {{ label?: string }} [opts] @returns {Readonly<any>}
 */
function withLabel(edits, opts) {
  if (opts === undefined) return edits;
  const keys = Object.keys(opts ?? {});
  if (keys.length !== 1 || keys[0] !== 'label' || typeof opts.label !== 'string' || opts.label === '') {
    throw new Error('edits(): invalid options; allowed: { label: <non-empty i18n key under modules.<id>.> }');
  }
  return Object.freeze({ ...edits, helpLabel: opts.label });
}

/** @param {Record<string, any>} shape @returns {string[]} */
const editableOf = (shape) => Object.keys(shape).filter((k) => shape[k].editable === true);
/** @param {Record<string, any>} shape @param {string[]} keys @returns {Record<string, any>} */
const pick = (shape, keys) => Object.fromEntries(keys.map((k) => [k, shape[k]]));

/**
 * Ein Diagramm-Widget für einen Typ des Chart-Frameworks.
 * Mit `editable` ist die Liste der bearbeitbaren Schlüssel fest vorgegeben (Reihenfolge
 * wie übergeben) statt aus den `editable`-Markierungen der Schlüssel abgeleitet.
 * Mit `roles` meldet das Widget Bedienung als Rolle; die Konfiguration ordnet jeder Rolle
 * ein Kommando des Moduls zu (`commands`), `commandArgs` fließt in jeden Aufruf.
 * `items` names the config list whose entries the editor styles (`series` by default,
 * `groups` for bar-like types). Their item shape is `series` when given, else the
 * object shape of that list in `keys`; its `editable` props are stored per item in
 * `edits.series`, matched by the item's `key`, else by its `name`. `name` itself is
 * never an editable item prop: it identifies the row, and a rename is stored as the
 * row's `label`.
 * @param {{ name: string, type: string, keys?: Record<string, any>, series?: Record<string, any>|null, editable?: string[], roles?: string[], items?: 'series'|'groups' }} def
 * @returns {Readonly<any>}
 */
export function chartWidget({ name, type, keys = {}, series = null, editable = undefined, roles = [], items = 'series' }) {
  const baseShape = { ...BASE, ...keys };
  const shape = {
    ...baseShape,
    ...(series ? { series: list(object({ key: text(opt), ...series }), opt) } : {}),
    ...(roles.length ? { commands: map(text(), text(), opt), commandArgs: map(text(), text(), opt) } : {}),
  };
  if (editable) {
    const unknown = editable.filter((k) => !(k in baseShape));
    if (unknown.length) throw new Error(`chartWidget ${name}: unknown editable key ${unknown.map((k) => `"${k}"`).join(', ')}`);
  }
  const baseKeys = editable ? [...editable] : editableOf(baseShape);
  const listed = baseShape[items];
  const itemShape = series ?? (listed?.kind === 'list' && listed.item?.kind === 'object' ? listed.item.shape : null);
  const seriesKeys = itemShape ? editableOf(itemShape) : [];
  const hasRows = series !== null || seriesKeys.length > 0;
  // Stored per item, so every prop is optional in a row even if the config requires it.
  const rowProps = Object.fromEntries(seriesKeys.map((k) => [k, Object.freeze({ ...itemShape[k], optional: true })]));
  const edits = object({
    ...pick(baseShape, baseKeys),
    ...(hasRows ? { series: list(object({ key: text(opt), name: text(), label: text(opt), ...rowProps }), opt) } : {}),
  }, { seriesEdits: true, repairKeys: true, chartSettings: true });
  return defineWidget({
    name,
    props: { config: object(shape, { nullable: true }), legacyEditKey: text(opt) },
    value: edits,
    api: { chartType: type, roles: Object.freeze([...roles]), edits: (opts) => withLabel(edits, opts), editable: Object.freeze({ base: Object.freeze(baseKeys), series: Object.freeze(seriesKeys), items }) },
  });
}
