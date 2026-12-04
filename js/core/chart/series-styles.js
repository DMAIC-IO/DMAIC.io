/**
 * series-styles.js — Editor settings of series that come from the data.
 *
 * Gage run chart and multi-vari have no `config.series`; their series are the
 * levels of a column. What the editor changes is kept in `config.seriesStyles`,
 * one entry per series, keyed by the name from the data.
 *
 * @module series-styles
 */

/**
 * @typedef {{ name: string, label?: string, color?: string, symbol?: string, visible?: boolean }} SeriesStyle
 */

/**
 * The stored style of a series; without one only its name.
 * @param {{ seriesStyles?: SeriesStyle[] }} config
 * @param {string} name - name from the data
 * @returns {SeriesStyle}
 */
export function seriesStyle(config, name) {
  return (config.seriesStyles || []).find((s) => s.name === name) ?? { name };
}

/**
 * Store a change. `undefined` drops a setting, an entry without settings goes.
 * @param {{ seriesStyles?: SeriesStyle[] }} config - mutated
 * @param {string} name
 * @param {Partial<SeriesStyle>} patch
 */
function writeStyle(config, name, patch) {
  const merged = Object.entries({ ...seriesStyle(config, name), ...patch }).filter(([, v]) => v !== undefined);
  const others = (config.seriesStyles || []).filter((s) => s.name !== name);
  const next = merged.length > 1 ? [...others, /** @type {SeriesStyle} */ (Object.fromEntries(merged))] : others;
  config.seriesStyles = next.length ? next : undefined;
}

/**
 * Series descriptors for the chart editor; point size and border width apply
 * to the whole chart.
 * @param {Record<string, any>} config - chart configuration, mutated by the setters
 * @param {string[]} names - series names from the data
 * @param {(i: number) => string} colorOf - drawn colour of series i
 * @param {(i: number) => string} symbolOf - drawn symbol of series i
 * @returns {object[]}
 */
export function styledSeriesDescriptors(config, names, colorOf, symbolOf) {
  return names.map((name, index) => ({
    index,
    getName: () => seriesStyle(config, name).label ?? name,
    setName: (v) => writeStyle(config, name, { label: v && v !== name ? v : undefined }),
    getColor: () => colorOf(index),
    setColor: (color) => writeStyle(config, name, { color }),
    isVisible: () => seriesStyle(config, name).visible !== false,
    setVisible: (v) => writeStyle(config, name, { visible: v ? undefined : false }),
    getSymbol: () => symbolOf(index),
    setSymbol: (symbol) => writeStyle(config, name, { symbol }),
    getSize: () => config.pointSize,
    setSize: (v) => { config.pointSize = v; },
    getStrokeWidth: () => config.pointStrokeWidth,
    setStrokeWidth: (v) => { config.pointStrokeWidth = v; },
  }));
}
