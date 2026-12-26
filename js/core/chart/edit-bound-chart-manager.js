/**
 * D.Mike — Edit-bound chart manager.
 *
 * Wraps the shared ChartManager so chart-editor edits of a configured set of
 * config keys are stored through a binding and laid over the caller's config
 * whenever it creates or updates the chart, so they survive re-plots and
 * reloads. Dashboard tiles use it for labels, ticks and legend (see
 * ChartManager#forTile). Charts of module instances do not: their widget
 * stores the settings in the module's model (widgets/chart-mount.js).
 *
 * The editor reports these keys one at a time (`chart._onLabelEdit`).
 * Every other method and property is inherited from the shared manager.
 */

import { nonReactive } from '../non-reactive.js';

/** Title and axis title keys; their automatic value comes back when the field is cleared. */
export const LABEL_EDIT_KEYS = ['title', 'showTitle', 'xLabel', 'yLabel', 'showXLabel', 'showYLabel'];

/** Extra keys persisted for dashboard tile charts (see ChartManager.forTile). */
export const TILE_EDIT_KEYS = ['showXTicks', 'showYTicks', 'showLegend', 'axisRange', 'axisFormat', 'legendOrder', 'legendHidden'];

/** The entries of `obj` whose key is listed. */
function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj && k in obj) out[k] = obj[k];
  return out;
}

/** Deep copy of a JSON value; undefined stays undefined. */
function clone(v) {
  return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}

/** Is a node still in the document? Nodes without isConnected count as attached. */
function isAttached(node) {
  return !!node && (!('isConnected' in node) || node.isConnected);
}

/** A chart is live until destroyed or until its root left the document. */
function isLive(chart) {
  const root = chart._card || chart._wrap;
  return !!(chart._svg && root && root.parentNode && isAttached(root));
}

/**
 * Wrap the shared manager so chart-editor edits of the listed config keys are
 * stored through `write` and laid over the caller's config on create/update.
 * @param {import('./chart-manager.js').default} manager - shared manager
 * @param {{ read: (chartKey: string) => object|null,
 *           write: (chartKey: string, key: string, value: any) => void,
 *           keys: string[] }} binding `keys` lists the persisted config keys
 * @returns {import('./chart-manager.js').default} facade with the manager's API
 */
export function createEditBoundChartManager(manager, { read, write, keys }) {
  const allowed = new Set(keys);
  /** live chart -> its chart key @type {Map<object, string>} */
  const keyOf = new Map();
  /** creates still awaiting their chart: { key, container } */
  const reserved = new Set();
  const facade = Object.create(manager);

  /** Stored edits for a chart key, as clones. */
  function overlay(chartKey) {
    const stored = read(chartKey) || {};
    const out = {};
    for (const k of allowed) if (k in stored) out[k] = clone(stored[k]);
    return out;
  }

  function allocateKey(base, container) {
    for (const [chart] of keyOf) if (!isLive(chart)) keyOf.delete(chart);
    // A pending create is superseded by this one when it targets the same
    // container or one that has left the document (re-render before it
    // resolved), so its key is free to take.
    const pending = [...reserved]
      .filter(r => r.container !== container && isAttached(r.container))
      .map(r => r.key);
    const used = new Set([...keyOf.values(), ...pending]);
    let key = base;
    for (let n = 2; used.has(key); n++) key = `${base}#${n}`;
    return key;
  }

  /** Hook the edit callback of a freshly created chart. */
  function bind(chart, chartKey) {
    chart._onLabelEdit = (k, value) => {
      if (!allowed.has(k)) return;
      write(chartKey, k, value);
      if ((value === '' || value == null) && k in chart._autoLabels) {
        chart.config[k] = chart._autoLabels[k];
      }
    };
  }

  /**
   * Create a chart; stored edits win over the caller's config.
   * The chart key is `config.editKey || type`, suffixed `#2`, `#3`, ... while
   * another live chart of this owner holds it. The key is reserved before
   * anything is awaited, so parallel creates get distinct keys.
   * @param {HTMLElement} container
   * @param {string} type
   * @param {object} [config]
   * @returns {Promise<object|null>} the chart, or null when creation failed
   */
  facade.create = async function create(container, type, config = {}) {
    const key = allocateKey(config.editKey || type, container);
    const slot = { key, container };
    reserved.add(slot);
    try {
      // Marked non-reactive (the shared manager does so too), so the chart an
      // Alpine view model hands back to update() is this object, not a proxy.
      const chart = nonReactive(await manager.create(container, type, { ...config, ...overlay(key) }));
      if (!chart) return chart;
      keyOf.set(chart, key);
      chart._autoLabels = pick(config, LABEL_EDIT_KEYS);
      bind(chart, key);
      return chart;
    } finally {
      reserved.delete(slot);
    }
  };

  /**
   * Update a chart; stored edits stay on top of the patch.
   * @param {object|null} chart
   * @param {object} configPatch
   */
  facade.update = function update(chart, configPatch) {
    const key = chart ? keyOf.get(chart) : undefined;
    if (key === undefined) { manager.update(chart, configPatch); return; }
    Object.assign(chart._autoLabels, pick(configPatch, LABEL_EDIT_KEYS));
    manager.update(chart, { ...configPatch, ...overlay(key) });
  };

  return facade;
}
