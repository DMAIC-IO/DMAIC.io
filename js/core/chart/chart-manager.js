/**
 * chart-manager.js — Public API for the D.Mike chart framework.
 * Modules interact exclusively with this class via context.chartManager.
 * Lazy-loads chart type modules on first use.
 */

import { notify } from '../notify.js';
import { nonReactive } from '../non-reactive.js';
import { createInstanceChartManager, createEditBoundChartManager, LABEL_EDIT_KEYS, TILE_EDIT_KEYS } from './instance-chart-manager.js';

/** @type {Object<string, function(): Promise>} */
const TYPE_MAP = {
  scatter:            () => import('./types/scatter.js'),
  histogram:          () => import('./types/histogram.js'),
  bar:                () => import('./types/bar.js'),
  boxplot:            () => import('./types/boxplot.js'),
  'individual-value-plot': () => import('./types/individual-value-plot.js'),
  'dot-plot':         () => import('./types/dot-plot.js'),
  'control-chart':    () => import('./types/control-chart.js'),
  'run-chart':        () => import('./types/run-chart.js'),
  'gage-run-chart':   () => import('./types/gage-run-chart.js'),
  'multi-vari':       () => import('./types/multi-vari.js'),
  'probability-plot': () => import('./types/probability-plot.js'),
  pareto:             () => import('./types/pareto.js'),
  gantt:              () => import('./types/gantt.js'),
  'cumulative-cost':  () => import('./types/cumulative-cost.js'),
  trend:              () => import('./types/trend.js'),
  'interval-stack':   () => import('./types/interval-stack.js'),
  pie:                () => import('./types/pie.js'),
  mosaic:             () => import('./types/mosaic.js'),
  heatmap:            () => import('./types/heatmap.js'),
  contour:            () => import('./types/contour.js'),
  'node-diagram':     () => import('./types/node-diagram.js'),
};

/** Public API of the chart framework; modules create, update and destroy charts only through this class (`ctx.chartManager`), chart types are loaded on first use. */
export default class ChartManager {
  /**
   * @param {import('../event-bus.js').default} eventBus
   * @param {import('../i18n.js').default} i18n
   * @param {import('../state-manager.js').StateManager} [stateManager]
   */
  constructor(eventBus, i18n, stateManager) {
    /** @private */
    this._eventBus = eventBus;
    /** @private */
    this._i18n = i18n;
    /** @private */
    this._stateManager = stateManager || null;
    /** @private @type {Map<string, Function>} Cached constructors */
    this._ctorCache = new Map();
    /** @private @type {Set<import('./chart-base.js').default>} All live chart instances */
    this._charts = new Set();
    /** @private Toast function; replaceable in tests. */
    this._notify = notify;

    // React to theme changes — re-render all charts (colors re-resolved from CSS)
    this._eventBus.on('theme:changed', () => {
      this._charts.forEach((chart) => chart.render());
    });

    // React to language changes — update locale and re-render
    this._eventBus.on('language:changed', ({ lang }) => {
      this._charts.forEach((chart) => {
        chart.locale = lang;
        chart.render();
      });
    });
  }

  /**
   * Create a new chart inside a container element.
   * The chart type module is lazy-loaded on first use.
   * @param {HTMLElement} container - DOM element to render into
   * @param {string} type - Chart type: 'scatter' | 'histogram' | 'boxplot' | ...
   * @param {Object} config - Chart configuration (shared + type-specific)
   * A type that fails to load or to construct does not throw: the error is
   * logged, the container shows an i18n'd placeholder (`.chart-render-error`)
   * and the promise resolves with null.
   * @returns {Promise<import('./chart-base.js').default|null>} The chart instance, or null on failure
   */
  async create(container, type, config) {
    try {
      const Ctor = await this._loadType(type);
      const context = {
        i18n: this._i18n,
        language: this._i18n.getLanguage?.() || 'de',
        theme: document.documentElement.getAttribute('data-theme') || 'light',
      };
      // Apply global font-size defaults from settings (user config overrides);
      // the chart keeps them to fall back on when the editor drops a size.
      context.fontDefaults = this.settingsDefaults();
      const merged = Object.assign({}, context.fontDefaults, config);
      container.querySelector(':scope > .chart-render-error')?.remove();
      // Not reactive: modules keep charts in Alpine view-model data and pass
      // them back to destroy()/update(); a proxy would miss _charts (Bug 14).
      const chart = nonReactive(new Ctor(container, merged, context));
      this._charts.add(chart);
      return chart;
    } catch (err) {
      console.error(`chartManager.create(${type}) failed`, err);
      container.replaceChildren();
      const msg = document.createElement('p');
      msg.className = 'chart-render-error';
      msg.textContent = this._i18n.t('chart.renderError');
      container.append(msg);
      return null;
    }
  }

  /**
   * Chart manager bound to one module instance: persists title/axis-title
   * edits per chart (see instance-chart-manager.js). Without a stateManager
   * the shared manager itself is returned.
   * @param {string} instanceId
   * @param {Node} [moduleRoot] - the instance's container (see createInstanceChartManager)
   * @returns {ChartManager}
   */
  forInstance(instanceId, moduleRoot) {
    if (!this._stateManager || !instanceId) return this;
    return createInstanceChartManager(this, this._stateManager, instanceId, moduleRoot);
  }

  /**
   * Chart manager bound to one dashboard tile: label, tick and legend edits
   * are stored per tile (stateManager dashboard.chartEdits[tileId][chartKey]).
   * Without a stateManager the shared manager itself is returned.
   * @param {string} tileId
   * @returns {ChartManager}
   */
  forTile(tileId) {
    const sm = this._stateManager;
    if (!sm || !tileId) return this;
    return createEditBoundChartManager(this, {
      read: (chartKey) => sm.getTileChartEdits(tileId, chartKey),
      write: (chartKey, key, value) => sm.setTileChartEdit(tileId, chartKey, key, value),
      keys: [...LABEL_EDIT_KEYS, ...TILE_EDIT_KEYS],
    });
  }

  /**
   * Update an existing chart with new/changed config values.
   * @param {import('./chart-base.js').default|null} chart - null (failed create) is ignored
   * @param {Object} configPatch - Partial config to merge
   */
  update(chart, configPatch) {
    if (!chart) return;
    chart.update(configPatch);
  }

  /**
   * Destroy a chart and free all resources.
   * @param {import('./chart-base.js').default|null} chart - null (failed create) is ignored
   */
  destroy(chart) {
    if (!chart) return;
    chart.destroy();
    this._charts.delete(chart);
  }

  /**
   * Destroy all tracked charts (called on project reset / full import).
   */
  destroyAll() {
    this._charts.forEach((chart) => chart.destroy());
    this._charts.clear();
  }

  /**
   * Export a chart as PNG or SVG.
   * @param {import('./chart-base.js').default} chart
   * @param {'png'|'svg'} format
   * @returns {Promise<void>}
   */
  async exportImage(chart, format) {
    if (format === 'svg') {
      await chart.exportSVG();
    } else {
      await chart.exportPNG();
    }
  }

  /**
   * Render a chart into a hidden host only for an image export, then remove it.
   * The host is sized from the type's static contentSize(config) when present.
   * A type that fails to load shows a `chart.exportError` toast and resolves.
   * @param {string} type - Chart type key, e.g. 'node-diagram'
   * @param {Object} config - Chart configuration
   * @param {'png'|'svg'} format
   * @param {string} filename - Download name without extension
   * @returns {Promise<void>}
   */
  async exportOffscreen(type, config, format, filename) {
    await this._withOffscreen(type, { ...config, fileName: filename }, async (chart) => {
      if (!chart) {
        this._notify(this._i18n.t('chart.exportError'), 'error');
        return;
      }
      await this.exportImage(chart, format);
    });
  }

  /**
   * A chart as SVG text, rendered into a hidden host that is removed again.
   * Rejects when the type fails to load or to construct.
   * @param {string} type - Chart type key, e.g. 'node-diagram'
   * @param {Object} config - Chart configuration
   * @returns {Promise<string>}
   */
  async renderSVG(type, config) {
    let svg = '';
    await this._withOffscreen(type, config, (chart) => {
      if (!chart) throw new Error(`[ChartManager] renderSVG(${type}) failed`);
      svg = chart.toSVGString();
    });
    return svg;
  }

  /**
   * Run `fn` with a chart rendered into a hidden host; chart and host are
   * removed afterwards. `fn` gets null when the type failed to load or construct.
   * @private
   * @param {string} type @param {Object} config
   * @param {(chart: import('./chart-base.js').default|null) => any} fn
   * @returns {Promise<void>}
   */
  async _withOffscreen(type, config, fn) {
    const host = document.createElement('div');
    Object.assign(host.style, { position: 'fixed', left: '-100000px', top: '0', visibility: 'hidden' });
    document.body.appendChild(host);
    let chart = null;
    try {
      const Ctor = await this._loadType(type).catch(() => null);
      const size = Ctor?.contentSize?.(config);
      if (size) {
        host.style.width = `${size.w}px`;
        host.style.height = `${size.h}px`;
      }
      chart = await this.create(host, type, { ...config, showModebar: false });
      chart?.render();
      await fn(chart);
    } finally {
      this.destroy(chart);
      host.remove();
    }
  }

  /**
   * Export chart data as CSV or XLSX.
   * @param {import('./chart-base.js').default} chart
   * @param {'csv'|'xlsx'} format
   */
  exportData(chart, format) {
    if (format === 'xlsx') {
      chart.exportXLSX();
    } else {
      chart.exportCSV();
    }
  }

  /**
   * Chart defaults from the Settings (font sizes, background colour, legend)
   * that `create` lays under every config: the caller's config wins, the
   * chart type's own defaults lie beneath. Read fresh on every call.
   * @returns {Object} Partial config merged before user config
   */
  settingsDefaults() {
    if (!this._stateManager) return {};
    const defaults = {};
    const title = this._stateManager.get('settings.chartTitleSize');
    const label = this._stateManager.get('settings.chartLabelSize');
    const tick  = this._stateManager.get('settings.chartTickSize');
    const bg    = this._stateManager.get('settings.chartBgColor');
    if (title != null) defaults.titleSize = title;
    if (label != null) defaults.labelSize = label;
    if (tick  != null) defaults.tickSize  = tick;
    if (bg)            defaults.bgColor   = bg;
    const legend = this._stateManager.get('settings.chartShowLegend');
    if (legend != null) defaults.showLegend = legend;
    return defaults;
  }

  /**
   * Config keys the chart editor of `type` may change and that are persisted
   * per module instance: the chart class's `static editorKeys`. Falls back to
   * the label keys when the type is unknown, fails to load or has no list.
   * @param {string} type
   * @returns {Promise<string[]>}
   */
  async editorKeys(type) {
    try {
      const Ctor = await this._loadType(type);
      if (Array.isArray(Ctor?.editorKeys)) return Ctor.editorKeys;
    } catch {
      // unknown or unloadable type — fall through to the label keys
    }
    return LABEL_EDIT_KEYS;
  }

  /**
   * Lazy-load a chart type constructor. Caches after first load.
   * @private
   * @param {string} type
   * @returns {Promise<Function>}
   */
  async _loadType(type) {
    if (this._ctorCache.has(type)) {
      return this._ctorCache.get(type);
    }
    const loader = TYPE_MAP[type];
    if (!loader) {
      throw new Error(`[ChartManager] Unknown chart type: "${type}". Available: ${Object.keys(TYPE_MAP).join(', ')}`);
    }
    const mod = await loader();
    const Ctor = mod.default;
    this._ctorCache.set(type, Ctor);
    return Ctor;
  }
}
