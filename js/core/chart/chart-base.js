/**
 * chart-base.js — Abstract base class for all D.Mike chart types.
 * Handles: container setup, axes, grid, legend, title, zoom/pan,
 * tooltip, crosshair, modebar, PNG/SVG export, ResizeObserver, destroy.
 */

import { watchEditorPress } from './editor-press.js';
import {
  generateTicks, linearTicks, TICK_SPACING_PX, formatNum, makeScale, generateLogTicks, formatAxisTick, formatAxisTicks, exponentMarker,
  svgEl, svgText, resolveColor, createPattern, dashArray, drawMarker
} from './chart-core.js';

import { createModebar } from './modebar.js';
import {
  edSection, edRangeRow, edSelectRow, edCaption,
  edChartSection, edTitleSection, edAxisLabelSection,
  edAxisTickSection, edRefLinesSection, edRefAreasSection, edLegendSection,
  openColorPicker,
  edColorSwatch, edVisToggle, paintSeriesSwatch,
  markerSymbolOptions, normalizeChartSize,
} from './chart-editor.js';
import { writeCsv, writeWorkbook } from '../exporter.js';
import { icon } from '../icon.js';
import { h } from '../dom.js';
import { isReadOnly, setReadonlyLock } from '../readonly-lock.js';
import { debounce } from '../debounce.js';
import { rgbLuminance } from './color-schemes.js';
import { resolvePlotFill } from './plot-fill.js';
import { edPlotFillRow } from './editor-plot-fill.js';
import { attachLegendGesture } from './editor-legend.js';
import { kindOf, matchStoredKeys } from './legend-keys.js';

/** Font families embedded in SVG for export fidelity */
export const FONT_MAIN = "'Segoe UI', 'Helvetica Neue', Arial, sans-serif";
export const FONT_MONO = "'SF Mono', 'Cascadia Code', Consolas, 'Liberation Mono', monospace";

/** Default margins (every element drawn). */
export const DEFAULT_MARGIN = { top: 48, right: 24, bottom: 58, left: 72 };
/** Margins of a side whose title / ticks are not drawn (top still fits ref-line labels at pa.y - 4). */
export const COMPACT_MARGIN = { top: 16, bottom: 8, left: 8 };
/** Bottom margin for tick or category labels without an x axis title (labels sit at pa.y + pa.h + 14…18). */
export const X_TICKS_BOTTOM = 28;
/** Bottom margin for an x axis title without tick labels (the title moves up to pa.y + pa.h + 20). */
export const X_LABEL_ONLY_BOTTOM = 32;
/** Left gutter for the rotated y axis title (drawn centred at x = 18) without tick labels. */
export const Y_LABEL_GUTTER = 28;
const LEGEND_WIDTH = 90;
// Gutter between the widest y-axis label and the plot area. Covers the largest
// offset any chart type draws its left labels at (base ticks sit at `pa.x - 10`)
// plus a little breathing room.
const Y_LABEL_PAD = 14;
const PROXIMITY_PX = 12;
/** Pixels before the floor of an axis (`_yAxisFloor`, `_sampleRange`): a marker on it is drawn in full. */
const FLOOR_ROOM = 10;

/**
 * Indices of the x tick labels to draw so that neighbouring labels do not
 * overlap. Draws every k-th label from index 0 with the smallest sufficient k.
 * Width is estimated for the monospace tick font (0.6 em per character).
 * @param {string[]} labels
 * @param {number[]} positions  x pixel position per label
 * @param {{fontSize: number, minGap?: number}} opts
 * @returns {number[]}
 */
export function thinTickLabels(labels, positions, { fontSize, minGap = 4 }) {
  const n = labels.length;
  if (n === 0) return [];
  const width = (i) => String(labels[i]).length * fontSize * 0.6;
  for (let k = 1; k < n; k++) {
    let fits = true;
    for (let i = k; i < n; i += k) {
      const need = (width(i - k) + width(i)) / 2 + minGap;
      if (Math.abs(positions[i] - positions[i - k]) < need) { fits = false; break; }
    }
    if (fits) return Array.from({ length: Math.ceil(n / k) }, (_, j) => j * k);
  }
  return [0];
}

/**
 * Luminance of colours painted over each other in order, so a translucent
 * colour mixes with what is below it.
 * @param {...string} colors
 * @returns {number}
 */
function paintedLuminance(...colors) {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d', { willReadFrequently: true }));
  for (const c of colors) { ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); }
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return rgbLuminance([r, g, b]);
}

/** Abstract base class of all chart types: container, axes, grid, legend, title, zoom/pan, tooltip, crosshair, modebar, PNG/SVG export and cleanup. */
export default class ChartBase {
  /**
   * Config keys the chart editor may change and that are persisted per
   * module instance (see instance-chart-manager.js). Chart types with their
   * own editor settings extend this list:
   * `static editorKeys = [...ChartBase.editorKeys, 'cellGap']`.
   * @type {string[]}
   */
  static editorKeys = [
    'title', 'showTitle', 'xLabel', 'yLabel', 'showXLabel', 'showYLabel',
    'showLegend', 'titleSize', 'titleColor', 'labelSize', 'xLabelSize', 'yLabelSize', 'xLabelColor', 'yLabelColor', 'tickSize', 'tickColor', 'legendSize', 'showXTicks', 'showYTicks',
    'showXGrid', 'showYGrid', 'bgColor', 'plotFill', 'frameStyle', 'frameColor', 'frameWidth', 'refLines', 'refAreas', 'axisRange', 'axisFormat',
    'chartWidth', 'chartHeight', 'sizeExportOnly', 'legendOrder', 'legendHidden',
  ];

  /**
   * @param {HTMLElement} container - DOM element to render into
   * @param {Object} config - Chart configuration
   * @param {Object} context - { i18n, theme, language }
   */
  constructor(container, config, context) {
    /** @type {Object} */
    this.config = Object.assign({
      title: '', xLabel: '', yLabel: '',
      showTitle: true, showXLabel: true, showYLabel: true,
      showXTicks: true, showYTicks: true, showLegend: true,
      showCrosshair: false,
      xMin: null, xMax: null, yMin: null, yMax: null,
      // Editor-set axis range `{ xMin?, xMax?, yMin?, yMax? }` — a set side
      // pins the axis exactly, applied after the module values above.
      axisRange: null,
      // Editor-set axis format `{ xScale?, yScale?, xDec?, yDec?, xExp?, yExp? }`:
      // scale type ('linear' | 'log10'), tick decimals, power-of-ten exponent.
      axisFormat: null,
      // Editor-set fixed size in px (100–4000, null = auto per side);
      // `sizeExportOnly` limits it to the export.
      chartWidth: null, chartHeight: null, sizeExportOnly: false,
      xDec: null, yDec: null,
      // Decimals of `movePoint` results; null falls back to xDec / yDec.
      xDragDec: null, yDragDec: null,
      titleSize: 15, labelSize: 12, tickSize: 11, legendSize: 11,
      markerSize: 8,
      // Editor lines/areas (persisted per instance) — `moduleRefLines` /
      // `moduleRefAreas` are the module's computed ones: drawn first, never
      // shown in the editor, never persisted (see _allRefLines).
      refLines: [], refAreas: [],
      moduleRefLines: [], moduleRefAreas: [],
    }, config);

    /** @type {Object} */
    this.context = context || {};
    /** @type {string} */
    this.locale = (context && context.language) || 'de';

    /** @type {HTMLElement} */
    this.container = container;

    // A render that throws (unexpected data) must not break the module: every
    // render path — deferred first render, resize, update(), editor — goes
    // through this wrapper, which leaves a placeholder in the chart area until
    // a later render succeeds. Wrapping the instance also covers subclasses
    // that override render().
    /** @private */
    this._renderErrorEl = null;
    const renderImpl = this.render;
    this.render = (...args) => {
      try {
        this._updateGround();
        const result = renderImpl.apply(this, args);
        this._renderErrorEl?.remove();
        this._renderErrorEl = null;
        return result;
      } catch (err) {
        this._showRenderError(err);
        return undefined;
      }
    };

    // Zoom / pan state
    /** @private */
    this._viewState = null;
    /** @private */
    this._interactionMode = 'zoom'; // 'zoom' | 'pan'
    /** @private */
    this._isPanning = false;
    /** @private */
    this._panStart = null;

    // Current scales (stored after render for crosshair / tooltip)
    /** @private */
    this._xScale = null;
    /** @private */
    this._yScale = null;
    /** @private */
    this._xScaleInv = null;
    /** @private */
    this._yScaleInv = null;
    /** @private */
    this._xTick = null;
    this._xDomain = null;
    this._yDomain = null;
    this._scaleTypes = null;
    /** @private */
    this._yTick = null;
    /**
     * Per axis: why the user tick step was ignored in the last render
     * ('tooSmall' > 50 ticks, 'tooLarge' < 2 ticks), else false. @protected
     * @type {{ x: false|'tooSmall'|'tooLarge', y: false|'tooSmall'|'tooLarge' }}
     */
    this._stepIgnored = { x: false, y: false };
    /** @private */
    this._plotArea = null;
    /** @private */
    this._highlightGroup = null;

    // Build DOM
    this._buildDOM();
    this._setupInteractions();

    // ResizeObserver — debounced for regular resizes, but always fires when
    // size transitions from 0 to non-zero (handles display:none → visible).
    this._hasRendered = false;
    this._resizeObserver = new ResizeObserver(debounce(() => {
      const size = this._getSize();
      if (size.w > 0 && size.h > 0) this.render();
    }, 80));
    this._resizeObserver.observe(this._svgWrap);

    // Deferred initial render — gives the browser time to compute layout
    // for containers that were just made visible (display:none → visible).
    requestAnimationFrame(() => this.render());
  }

  // ── DOM Construction ─────────────────────────────────────────────

  /** @private */
  _buildDOM() {
    // Card — outer flex row (chart + editor side by side)
    this._card = document.createElement('div');
    this._card.className = 'dmike-chart-card';

    // Element whose scope the drawn colours are resolved in (see `_updateGround`).
    // Stays in the page while the popout window is open, so variables a module
    // sets on its container keep applying.
    /** @private */
    this._colorScope = document.createElement('div');
    this._colorScope.hidden = true;

    // Wrapper (chart area)
    this._wrap = document.createElement('div');
    this._wrap.className = 'dmike-chart-wrap';

    // SVG wrap
    this._svgWrap = document.createElement('div');
    this._svgWrap.className = 'dmike-chart-svg-wrap';

    // Modebar (shared utility)
    this._modebarInstance = createModebar({
      onZoom: () => {
        this._interactionMode = 'zoom';
        this._svgWrap.style.cursor = 'crosshair';
      },
      onPan: () => {
        this._interactionMode = 'pan';
        this._svgWrap.style.cursor = 'grab';
      },
      onReset: () => {
        this._viewState = null;
        this.render();
      },
      onExportPNG: () => this.exportPNG(),
      onExportSVG: () => this.exportSVG(),
      onExportCSV: () => this.exportCSV(),
      onExportXLSX: () => this.exportXLSX(),
      // The in-page card is too small for the editor: the pencil opens the
      // popout window with the editor already open, never the inline panel.
      onEditorToggle: () => {
        this._modebarInstance.setEditorOpen(false);
        this._openPopout({ withEditor: true });
      },
      onPopout: () => this._openPopout(),
    });

    // SVG
    this._svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this._svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    this._svgWrap.appendChild(this._svg);

    // Tooltip
    this._tooltip = document.createElement('div');
    this._tooltip.className = 'dmike-chart-tooltip';
    this._svgWrap.appendChild(this._tooltip);

    // Zoom selection rectangle
    this._zoomRect = document.createElement('div');
    this._zoomRect.className = 'dmike-chart-zoom-rect';
    this._svgWrap.appendChild(this._zoomRect);

    // Crosshair
    this._crosshair = document.createElement('div');
    this._crosshair.className = 'dmike-chart-crosshair';
    this._crosshair.style.display = 'none';
    this._crosshairH = document.createElement('div');
    this._crosshairH.className = 'dmike-chart-crosshair-h';
    this._crosshairV = document.createElement('div');
    this._crosshairV.className = 'dmike-chart-crosshair-v';
    this._crosshairLabel = document.createElement('div');
    this._crosshairLabel.className = 'dmike-chart-crosshair-label';
    this._crosshair.appendChild(this._crosshairH);
    this._crosshair.appendChild(this._crosshairV);
    this._crosshair.appendChild(this._crosshairLabel);
    this._svgWrap.appendChild(this._crosshair);

    // Editor panel (slide-out)
    this._editorPanel = document.createElement('div');
    this._editorPanel.className = 'dmike-chart-editor';
    this._editorInner = document.createElement('div');
    this._editorInner.className = 'dmike-chart-editor-inner';
    this._editorPanel.appendChild(this._editorInner);
    this._editorPress = watchEditorPress(this._editorPanel);
    this._refreshHeldEditor = () => this.refreshEditor();

    // Assemble: svgWrap first, then modebar LAST so it paints on top.
    // showModebar:false (offscreen exports, overlays) leaves out modebar and
    // editor panel; the modebar instance still exists so destroy() is uniform.
    const showModebar = this.config.showModebar !== false;
    this._wrap.appendChild(this._svgWrap);
    if (showModebar) this._wrap.appendChild(this._modebarInstance.el);
    this._card.appendChild(this._wrap);
    this._card.appendChild(this._colorScope);
    if (showModebar) this._card.appendChild(this._editorPanel);
    this.container.appendChild(this._card);
  }

  // _buildModebar removed — now using shared createModebar() from modebar.js

  // ── Interactions ─────────────────────────────────────────────────

  /** @private */
  _setupInteractions() {
    // Modebar events are handled by createModebar() callbacks in _buildDOM().
    this._editorOpen = false;

    // Tooltip + Crosshair
    this._mouseMoveHandler = (e) => this._onMouseMove(e);
    this._mouseLeaveHandler = () => this._onMouseLeave();
    this._svgWrap.addEventListener('mousemove', this._mouseMoveHandler);
    this._svgWrap.addEventListener('mouseleave', this._mouseLeaveHandler);

    // Zoom (mousewheel)
    this._wheelHandler = (e) => this._onWheel(e);
    this._svgWrap.addEventListener('wheel', this._wheelHandler, { passive: false });

    // Pan (drag)
    this._mouseDownHandler = (e) => this._onMouseDown(e);
    this._globalMoveHandler = (e) => this._onGlobalMouseMove(e);
    this._globalUpHandler = (e) => this._onGlobalMouseUp(e);
    this._svgWrap.addEventListener('mousedown', this._mouseDownHandler);
    window.addEventListener('mousemove', this._globalMoveHandler);
    window.addEventListener('mouseup', this._globalUpHandler);
  }

  /**
   * Build or rebuild the standard editor panel contents.
   *
   * After every edit the chart is re-rendered and `config.onEditorChange(chart)`
   * is called (if set). Chart types receive `onChange()` (re-render + notify,
   * editor DOM kept) as 4th argument of `_buildTypeEditor(inner, t, onUpdate, onChange)`;
   * `onUpdate()` additionally rebuilds the editor and notifies as well.
   * @private
   */
  _buildEditor() {
    // Abort a running move first: it must not write into the rebuilt editor.
    this._plotFillRow?.detach();
    this._plotFillRow = null;
    this._legendGesture?.();
    this._legendGesture = null;
    this._syncAxisRows = null;
    const inner = this._editorInner;
    inner.replaceChildren();
    this._closeSeriesPicker();

    const cfg = this.config;
    const t = (key) => {
      if (this.context && this.context.i18n) {
        const full = `chart.editor.${key}`;
        const val = this.context.i18n.t(full);
        if (val !== full) return val;
      }
      return key;
    };
    const notify = () => this._notifyEditorChange();
    // Re-render after an edit that keeps the editor's DOM as is.
    const onChange = () => {
      this._followLegendKeys();
      this.render();
      notify();
    };
    // Re-render and rebuild the editor (sections whose rows depend on the edit).
    const onUpdate = () => {
      this._followLegendKeys();
      this.render();
      this._rebuildEditor();
      notify();
    };
    const onEdit = (key, value) => this._onLabelEdit?.(key, value);
    const auto = this._autoLabels || {};
    const gestureT = (key, params) => (this.context?.i18n ? this.context.i18n.t(key, params) : key);
    const notifyUser = (message, type) => this.context?.notify?.(message, type);

    // Chart section: plot size (screen + export, or export only), background, frame
    const chartSection = edChartSection(cfg, onChange, (changes) => {
      Object.assign(cfg, changes);
      onChange();
    }, openColorPicker, t, this.locale);
    inner.appendChild(chartSection);
    // Plot area fill: only for types that drew axes (not pie, not node diagram).
    if (this._xTick && this._yTick && this._xDomain && this._yDomain) {
      this._plotFillRow = edPlotFillRow(cfg, {
        t, pick: openColorPicker, onChange, onUpdate,
        preview: () => this.render(),
        axes: this._plotFillAxes(),
        lang: this.locale,
        gestureT,
        notify: notifyUser,
      });
      chartSection.appendChild(this._plotFillRow.el);
    }

    // Title section
    inner.appendChild(edTitleSection(cfg, onChange, t, onEdit, auto, { fontSize: true }));

    // Legend: show toggle and entry order
    const onReorder = (keys) => {
      cfg.legendOrder = keys;
      onEdit('legendOrder', keys);
      onUpdate();
    };
    const legendSection = () => {
      const hasLegend = this._getLegendItems().length > 0 || this._allRefLines().length > 0 || this._allRefAreas().length > 0;
      if (!hasLegend) return document.createComment('legend');
      const show = cfg.showLegend !== false;
      return edLegendSection({
        show,
        entries: show ? this._legendEntries() : [],
        onToggle: (v) => {
          cfg.showLegend = v;
          onEdit('showLegend', v);
          onUpdate();
        },
        onReorder,
        // Hidden by the key each entry stands for (it may have been renamed outside the editor).
        hidden: show ? this._legendEntries().filter((e) => (cfg.legendHidden || []).includes(e.storedKey)).map((e) => e.key) : [],
        onToggleEntry: (key) => {
          const prev = Array.isArray(cfg.legendHidden) ? cfg.legendHidden : [];
          const stored = this._legendEntries().find((e) => e.key === key)?.storedKey ?? key;
          const next = prev.includes(stored) ? prev.filter(k => k !== stored) : [...prev, key];
          cfg.legendHidden = next;
          onEdit('legendHidden', next);
          onUpdate();
        },
        // Legend size changes the legend width and so the plot area:
        // onChange re-renders without rebuilding the editor (slider drag).
        size: cfg.legendSize,
        onSize: (v) => { cfg.legendSize = v; onChange(); },
      }, t);
    };
    let legend = legendSection();
    inner.appendChild(legend);
    this._legendGesture = attachLegendGesture(inner, { onReorder, t: gestureT, notify: notifyUser });
    // The order list shows names and drawn items: after an edit of those,
    // only this section is rebuilt (see `_refreshLegendSection`).
    this._refreshLegend = () => {
      this._legendGesture?.cancel();
      const next = legendSection();
      legend.replaceWith(next);
      legend = next;
    };
    // Re-render after an edit of a name or a value that keeps the editor's
    // rows: a rebuild would take away the field the Tab key moves to.
    const onLegendChange = () => {
      onChange();
      this._refreshLegendSection();
    };

    // Axis titles with their eyes and font size
    inner.appendChild(edAxisLabelSection(cfg, onChange, t, onEdit, auto, { fontSize: true }));

    // Axis scale per axis: ticks, grid, range (min/max) and format (scale,
    // decimals, exponent) — a range or format edit resets the zoom —, plus
    // the tick font size
    const logAxes = this._logAxes();
    inner.appendChild(edAxisTickSection(cfg, onChange, t, onEdit, {
      fontSize: true,
      lang: this.locale,
      range: {
        axes: this._axisRangeAxes(),
        stepAxes: () => this._axisStepAxes(),
        stepIgnored: () => this._stepIgnored,
        bindSync: (sync) => { this._syncAxisRows = sync; },
        onChange: () => {
          this._viewState = null;
          onEdit('axisRange', cfg.axisRange);
          onChange();
        },
      },
      format: {
        caps: {
          log: logAxes,
          format: this._formatAxes(),
          hint: {
            x: logAxes.x ? this._nonPositiveCount('x') : null,
            y: logAxes.y ? this._nonPositiveCount('y') : null,
          },
          tickFormat: {
            x: typeof cfg.xTickFormat === 'function',
            y: typeof cfg.yTickFormat === 'function',
          },
        },
        onChange: () => {
          this._viewState = null;
          onEdit('axisFormat', cfg.axisFormat);
          onChange();
        },
      },
    }));

    // Reference lines
    inner.appendChild(edRefLinesSection(cfg.refLines, {
      onUpdate,
      onChange: onLegendChange,
      onOpenColorPicker: (e, color, cb, opts) => openColorPicker(e, color, cb, opts),
    }, t, this.locale));

    // Reference areas
    inner.appendChild(edRefAreasSection(cfg.refAreas, {
      onUpdate,
      onChange: onLegendChange,
      onOpenColorPicker: (e, color, cb, opts) => openColorPicker(e, color, cb, opts),
    }, t, this.locale));

    // Series / groups section (built from chart-type descriptors)
    const descriptors = this._editorDescriptors();
    this._seriesItemEls = [];
    const tm = (key) => {
      if (this.context && this.context.i18n) {
        const full = `chart.editor.marker.${key}`;
        const val = this.context.i18n.t(full);
        if (val !== full) return val;
      }
      return key;
    };
    if (descriptors.length >= 1) {
      const sec = edSection(t('series'));
      for (let di = 0; di < descriptors.length; di++) {
        const d = descriptors[di];
        const item = document.createElement('div');
        item.className = `dmike-chart-ed-series-item${d.isVisible() ? '' : ' hidden'}`;

        const header = document.createElement('div');
        header.className = 'dmike-chart-ed-series-header';

        // The swatch opens a style picker: every style setting of the series in
        // sections and tabs, built fresh on each open so it shows the current values.
        const swatch = edColorSwatch(d.getColor(), (e) => {
          this._closeSeriesPicker();
          const setColor = (c) => {
            d.setColor(c);
            paintSeriesSwatch(swatch, d);
            onChange();
          };
          const tabs = this._seriesPickerTabs(d, setColor, t, tm, onUpdate, onChange, () => paintSeriesSwatch(swatch, d));
          const picker = openColorPicker(e, d.getColor(), setColor, {
            ...(tabs ? { tabs } : {}),
            onClose: () => { if (this._seriesPicker === picker) this._seriesPicker = null; },
          });
          this._seriesPicker = picker;
          this._seriesPickerIndex = di;
        });
        paintSeriesSwatch(swatch, d);

        const nameInp = document.createElement('input');
        nameInp.value = d.getName();
        // The legend order list shows the name: refresh it, keep the rows.
        nameInp.addEventListener('change', () => {
          d.setName(nameInp.value);
          onLegendChange();
        });

        const eyeBtn = edVisToggle(d.isVisible(), () => {
          d.setVisible(!d.isVisible());
          onUpdate();
        });

        header.appendChild(swatch);
        header.appendChild(nameInp);
        header.appendChild(eyeBtn);
        item.appendChild(header);

        // Chart-type rows that are not style (e.g. the normal curve switch)
        const rows = this._seriesDetailRows(d, t, onUpdate, onChange);
        if (rows.length) {
          const details = document.createElement('div');
          details.className = 'dmike-chart-ed-series-details';
          for (const el of rows) details.appendChild(el);
          item.appendChild(details);
        }
        sec.appendChild(item);
        this._seriesItemEls.push(item);
      }
      inner.appendChild(sec);
    }

    // Let chart types add their own editor sections
    if (typeof this._buildTypeEditor === 'function') {
      this._buildTypeEditor(inner, t, onUpdate, onChange);
    }
  }

  /**
   * Axes a plot area gradient may be bound to: not categorical and with a
   * settable value range (`_axisRangeAxes`) — a group axis (boxplot,
   * individual value plot) or a transformed axis (probability plot) is not.
   * A stored x/y anchor on another axis is drawn as the area fallback.
   * @private
   * @returns {{ x: boolean, y: boolean }}
   */
  _plotFillNumeric() {
    const ranged = this._axisRangeAxes();
    return {
      x: this.config.categoricalX !== true && ranged.x === true,
      y: this.config.categoricalY !== true && ranged.y === true,
    };
  }

  /**
   * Axes of the plot area fill row, read when used (always the last render):
   * which axes a gradient may follow, their visible range and scale and the
   * tick step (distance of the first two ticks, else a tenth of the range).
   * @private
   * @returns {{ numeric: {x: boolean, y: boolean}, log: {x: boolean, y: boolean}, range: {x: number[], y: number[]}, tickStep: {x: number, y: number} }}
   */
  _plotFillAxes() {
    const chart = this;
    const step = (tick, d) => {
      const ts = tick?.ticks;
      const s = ts && ts.length > 1 ? Math.abs(ts[1] - ts[0]) : NaN;
      return Number.isFinite(s) && s > 0 ? s : Math.abs(d.max - d.min) / 10;
    };
    return {
      get numeric() { return chart._plotFillNumeric(); },
      get log() { return { x: chart._axisScaleType('x') === 'log10', y: chart._axisScaleType('y') === 'log10' }; },
      get range() { return { x: [chart._xDomain.min, chart._xDomain.max], y: [chart._yDomain.min, chart._yDomain.max] }; },
      get tickStep() { return { x: step(chart._xTick, chart._xDomain), y: step(chart._yTick, chart._yDomain) }; },
    };
  }

  /**
   * Bring the open editor's rows that show the visible range or the scale in
   * line with the last render (zoom, pan, scale type), without a rebuild.
   * @private
   */
  _syncOpenEditor() {
    if (!this._editorOpen) return;
    this._plotFillRow?.refresh();
    this._syncAxisRows?.();
  }

  /**
   * Rebuild the editor after one of its own edits; during a press on an
   * editor element only once the click has reached it.
   * @protected
   */
  _rebuildEditor() {
    if (!this.holdDuringEditorPress(this._refreshHeldEditor)) this._buildEditor();
  }

  /**
   * Rebuild only the legend section of the open editor, in place. For edits
   * that keep the other rows but change a legend entry (a name, the value
   * of an unnamed reference line, whether a filled area is drawn).
   * @protected
   */
  _refreshLegendSection() {
    this._refreshLegend?.();
  }

  /**
   * Keep work that replaces editor elements until the current press on the
   * editor is over (see editor-press.js).
   * @param {() => void} fn
   * @returns {boolean} false when nothing is pressed: do the work now
   */
  holdDuringEditorPress(fn) {
    return this._editorPress.hold(fn);
  }

  /**
   * Language and error text of the editor's number fields (`edInlineNum`).
   * @protected
   * @param {boolean} [integer]
   * @returns {{ lang: string, hint: string, integer: boolean }}
   */
  _numberField(integer = false) {
    const key = 'chart.editor.numberInvalid';
    return { lang: this.locale, hint: this.context.i18n?.t(key) ?? key, integer };
  }

  /**
   * State of the open series style picker, to reopen it after a rebuild:
   * series index, tab, position and the focused control.
   * @private
   * @returns {?{ index: number, tab: ?string, left: string, top: string, focus: number, caret: ?number[] }}
   */
  _captureSeriesPicker() {
    const picker = this._seriesPicker;
    if (!picker?.popup) return null;
    const FOCUSABLE = 'input, select, textarea, button';
    const active = document.activeElement;
    const focus = active && picker.popup.contains(active) ? [...picker.popup.querySelectorAll(FOCUSABLE)].indexOf(active) : -1;
    const caret = focus >= 0 && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd] : null;
    return { index: this._seriesPickerIndex, tab: picker.activeTab(), left: picker.popup.style.left, top: picker.popup.style.top, focus, caret };
  }

  /**
   * Reopen the series style picker captured by `_captureSeriesPicker` on the
   * rebuilt editor: same series, tab, position and focus. The new
   * picker's rows close over the new series objects.
   * @private
   * @param {ReturnType<ChartBase['_captureSeriesPicker']>} state
   */
  _reopenSeriesPicker(state) {
    const swatch = this._seriesItemEls?.[state.index]?.querySelector('.dmike-chart-ed-series-header .dmike-chart-ed-color-swatch');
    if (!swatch) return;
    swatch.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const picker = this._seriesPicker;
    if (!picker?.popup) return;
    picker.selectTab(state.tab);
    picker.popup.style.left = state.left;
    picker.popup.style.top = state.top;
    const next = state.focus >= 0 ? picker.popup.querySelectorAll('input, select, textarea, button')[state.focus] : null;
    if (!next) return;
    next.focus({ preventScroll: true });
    if (state.caret && typeof next.setSelectionRange === 'function') { try { next.setSelectionRange(...state.caret); } catch { /* field type without selection */ } }
  }

  /** Close the open series style picker, if any (editor rebuilt, chart destroyed). */
  _closeSeriesPicker() {
    const picker = this._seriesPicker;
    this._seriesPicker = null;
    picker?.close();
  }

  /**
   * Tabs of one series' style picker. The main tab follows from the descriptor:
   * symbol and size, the fill colour, the border; chart types add tabs with
   * `_seriesStyleTabs` and border rows with `_seriesBorderRows`.
   * @param {object} d - series descriptor
   * @param {function(string): void} setColor - stores the fill colour
   * @param {function(string): string} t - chart.editor.<key> lookup
   * @param {function(string): string} tm - chart.editor.marker.<key> lookup
   * @param {function} onUpdate
   * @param {function} onChange
   * @param {function} repaint - repaints the series swatch (border changed)
   * @returns {import('../color-picker.js').PickerTab[]|null} null: only a colour, the plain picker does
   */
  _seriesPickerTabs(d, setColor, t, tm, onUpdate, onChange, repaint) {
    const general = [];
    if (typeof d.getSymbol === 'function') {
      general.push(edSelectRow(edCaption(tm('symbol'), 'seriesStyle', 'symbol'), markerSymbolOptions(tm), d.getSymbol() || 'circle', (v) => {
        d.setSymbol(v);
        onChange();
      }));
    }
    if (typeof d.getSize === 'function') {
      general.push(edRangeRow(edCaption(tm('size'), 'seriesStyle', 'size'), d.getSize() ?? 8, (v) => {
        d.setSize(v);
        onChange();
      }, 0, 24, 1));
    }
    const border = this._seriesBorderRows(d, t, onUpdate, onChange);
    if (typeof d.getStrokeWidth === 'function') {
      border.push(edRangeRow(edCaption(tm('width'), 'seriesStyle', 'strokeWidth'), d.getStrokeWidth() ?? 1, (v) => {
        d.setStrokeWidth(v);
        repaint();
        onChange();
      }, 0, 6, 0.5));
    }
    const strokeColor = typeof d.getStroke === 'function' ? {
      get: () => d.getStroke() || 'rgba(0,0,0,1)',
      set: (c) => { d.setStroke(c); repaint(); onChange(); },
    } : null;

    const sections = [
      ...(general.length ? [{ key: 'general', rows: general }] : []),
      { key: 'fill', title: tm('fill'), color: { get: () => d.getColor(), set: setColor } },
      ...(strokeColor || border.length ? [{ key: 'border', title: tm('border'), color: strokeColor, rows: border }] : []),
    ];
    const extra = this._seriesStyleTabs(d, t, onUpdate, onChange);
    if (sections.length === 1 && !extra.length) return null;
    return [{ key: 'main', label: tm(d.getSymbol ? 'symbol' : 'bars'), sections }, ...extra];
  }

  /**
   * Chart-type tabs of one series' style picker, after the main tab (e.g. the
   * connecting line). Override instead of reaching into the built editor DOM.
   * @param {object} _d - series descriptor from `_getSeriesDescriptors()`
   * @param {function(string): string} _t - chart.editor.<key> lookup
   * @param {function} _onUpdate - re-render and rebuild the editor
   * @param {function} _onChange - re-render, keep the editor DOM, notify
   * @returns {import('../color-picker.js').PickerTab[]}
   */
  _seriesStyleTabs(_d, _t, _onUpdate, _onChange) {
    return [];
  }

  /**
   * Chart-type rows in the border section of one series' style picker, above
   * the border width (e.g. the border style).
   * @param {object} _d - series descriptor from `_getSeriesDescriptors()`
   * @param {function(string): string} _t - chart.editor.<key> lookup
   * @param {function} _onUpdate - re-render and rebuild the editor
   * @param {function} _onChange - re-render, keep the editor DOM, notify
   * @returns {HTMLElement[]}
   */
  _seriesBorderRows(_d, _t, _onUpdate, _onChange) {
    return [];
  }

  /**
   * Chart-type editor rows for one series that are not style (e.g. a switch
   * for the normal curve), shown in a detail box below the series header.
   * Override instead of reaching into the built editor DOM.
   * @param {object} _d - series descriptor from `_getSeriesDescriptors()`
   * @param {function(string): string} _t - chart.editor.<key> lookup
   * @param {function} _onUpdate - re-render and rebuild the editor
   * @param {function} _onChange - re-render, keep the editor DOM, notify
   * @returns {HTMLElement[]}
   */
  _seriesDetailRows(_d, _t, _onUpdate, _onChange) {
    return [];
  }

  /**
   * Report an editor edit: to the edit binding of the instance chart manager
   * (`_onEditorChange`, persists the changed editor keys) and to the
   * consumer (`config.onEditorChange`). Call after the edit is applied.
   */
  _notifyEditorChange() {
    this._onEditorChange?.(this);
    if (typeof this.config.onEditorChange === 'function') this.config.onEditorChange(this);
  }

  /**
   * The series descriptors for the editor. On a light background of its own the
   * swatches and the colour picker show the colours as drawn, not those of the page.
   * @private
   * @returns {any[]}
   */
  _editorDescriptors() {
    const descriptors = this._getSeriesDescriptors();
    if (this._colorScope.dataset.chartGround !== 'light') return descriptors;
    const drawn = (/** @type {string} */ color) => (color ? this._color(color) : color);
    return descriptors.map((d) => ({
      ...d,
      getColor: () => drawn(d.getColor()),
      ...(typeof d.getStroke === 'function' && { getStroke: () => drawn(d.getStroke()) }),
    }));
  }

  /**
   * Return series/group descriptors for the generic editor section.
   * Chart types override this to describe their series/groups.
   * @returns {Array<{index, getName, setName, getColor, setColor, isVisible, setVisible}>}
   */
  _getSeriesDescriptors() {
    return [];
  }

  /** @private */
  _updateModebar() {
    this._modebarInstance.setMode(this._interactionMode);
  }

  /** @private */
  _onMouseMove(e) {
    const rect = this._svgWrap.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const pa = this._plotArea;

    // Crosshair
    if (this.config.showCrosshair && pa && this._xScaleInv && this._yScaleInv) {
      const inPlot = mx >= pa.x && mx <= pa.x + pa.w && my >= pa.y && my <= pa.y + pa.h;
      if (inPlot) {
        this._crosshair.style.display = '';
        this._crosshairH.style.top = `${my  }px`;
        this._crosshairH.style.left = `${pa.x  }px`;
        this._crosshairH.style.width = `${pa.w  }px`;
        this._crosshairV.style.left = `${mx  }px`;
        this._crosshairV.style.top = `${pa.y  }px`;
        this._crosshairV.style.height = `${pa.h  }px`;
        const dataX = this._xScaleInv(mx);
        const dataY = this._yScaleInv(my);
        const xDec = this.config.xDec !== null ? this.config.xDec : 2;
        const yDec = this.config.yDec !== null ? this.config.yDec : 2;
        const xStr = typeof this.config.xTickFormat === 'function'
          ? this.config.xTickFormat(dataX) : formatNum(dataX, xDec, this.locale);
        this._crosshairLabel.textContent = `${xStr  }  |  ${  formatNum(dataY, yDec, this.locale)}`;
        let lblLeft = mx + 8;
        let lblTop = my + 8;
        if (lblLeft + 120 > pa.x + pa.w) lblLeft = mx - 128;
        if (lblTop + 20 > pa.y + pa.h) lblTop = my - 22;
        this._crosshairLabel.style.left = `${lblLeft  }px`;
        this._crosshairLabel.style.top = `${lblTop  }px`;
      } else {
        this._crosshair.style.display = 'none';
      }
    } else {
      this._crosshair.style.display = 'none';
    }

    // Clear highlights
    if (this._highlightGroup) this._highlightGroup.replaceChildren();

    // Tooltip: ask subclass for nearby points
    if (this._xScale && this._yScale && pa) {
      const dataX = this._xScaleInv ? this._xScaleInv(mx) : 0;
      const dataY = this._yScaleInv ? this._yScaleInv(my) : 0;
      const nearby = this._findNearby(dataX, dataY, PROXIMITY_PX);

      if (nearby && nearby.length > 0) {
        this._tooltip.replaceChildren();
        nearby.forEach((p, i) => {
          if (i > 0) this._tooltip.append(h('div', { class: 'dmike-chart-tip-sep' }));
          this._tooltip.append(p.node);
        });
        this._tooltip.classList.add('visible');
        this._placeTooltip(mx, my);

        // Highlight rings
        if (this._highlightGroup) {
          nearby.forEach((pt) => {
            if (pt.px !== undefined && pt.py !== undefined) {
              svgEl('circle', {
                cx: pt.px, cy: pt.py, r: this.config.markerSize / 2 + 5,
                fill: 'none', stroke: this._color(pt.color || 'var(--color-accent)'), 'stroke-width': 2, opacity: 0.5,
                'pointer-events': 'none'
              }, this._highlightGroup);
            }
          });
        }
      } else {
        // Check ref lines/areas via data-ref attributes
        const target = e.target;
        if (target.hasAttribute && target.hasAttribute('data-ref')) {
          const refLabel = target.getAttribute('data-ref-label');
          const refValue = target.getAttribute('data-ref-value');
          this._tooltip.replaceChildren(
            h('b', null, refLabel || ''),
            h('br'),
            document.createTextNode(refValue || ''),
          );
          this._tooltip.classList.add('visible');
          this._placeTooltip(mx, my);
        } else {
          this._tooltip.classList.remove('visible');
        }
      }
    }
  }

  /**
   * Put the filled tooltip next to the pointer, inside the chart area (which
   * clips): left of the pointer where the right side has no room.
   * @protected
   * @param {number} mx pointer position in the svg wrap
   * @param {number} my
   */
  _placeTooltip(mx, my) {
    const tip = this._tooltip;
    const maxLeft = this._svgWrap.clientWidth - tip.offsetWidth;
    const maxTop = this._svgWrap.clientHeight - tip.offsetHeight;
    const left = mx + 12 <= maxLeft ? mx + 12 : mx - 12 - tip.offsetWidth;
    tip.style.left = `${Math.max(0, Math.min(left, maxLeft))}px`;
    tip.style.top = `${Math.max(0, Math.min(my - 10, maxTop))}px`;
  }

  /** @private */
  _onMouseLeave() {
    this._tooltip.classList.remove('visible');
    this._crosshair.style.display = 'none';
    if (this._highlightGroup) this._highlightGroup.replaceChildren();
  }

  /** @private */
  _onWheel(e) {
    const pa = this._plotArea;
    if (!pa) return;
    const rect = this._svgWrap.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    // Only zoom when the cursor is inside the plot area (coordinate system).
    // Outside (axis labels, title, margins) → let the page scroll normally.
    if (mx < pa.x || mx > pa.x + pa.w || my < pa.y || my > pa.y + pa.h) return;

    e.preventDefault();
    const bounds = this._drawnBounds();

    const fx = (mx - pa.x) / pa.w;
    const fy = (my - pa.y) / pa.h;

    const factor = e.deltaY > 0 ? 1.12 : 0.88;
    // In axis space (log10 on a log axis), so a log axis never zooms below 0.
    const tx = (v) => this._toAxisSpace('x', v); const fxs = (v) => this._fromAxisSpace('x', v);
    const ty = (v) => this._toAxisSpace('y', v); const fys = (v) => this._fromAxisSpace('y', v);
    const [x0, x1, y0, y1] = [tx(bounds.xMin), tx(bounds.xMax), ty(bounds.yMin), ty(bounds.yMax)];
    const xRange = x1 - x0;
    const yRange = y1 - y0;
    const newXRange = xRange * factor;
    const newYRange = yRange * factor;

    this._viewState = {
      xMin: fxs(x0 + (xRange - newXRange) * fx),
      xMax: fxs(x1 - (xRange - newXRange) * (1 - fx)),
      yMin: fys(y0 + (yRange - newYRange) * (1 - fy)),
      yMax: fys(y1 - (yRange - newYRange) * fy),
    };
    this.render();
  }

  /** @private */
  _onMouseDown(e) {
    if (e.button !== 0) return;
    const pa = this._plotArea;
    if (!pa) return;
    const rect = this._svgWrap.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    if (mx < pa.x || mx > pa.x + pa.w || my < pa.y || my > pa.y + pa.h) return;

    if (this._interactionMode === 'pan') {
      this._isPanning = true;
      this._panStart = { x: e.clientX, y: e.clientY, state: { ...this._drawnBounds() } };
      this._svgWrap.style.cursor = 'grabbing';
    } else if (this._interactionMode === 'zoom') {
      this._isZoomDragging = true;
      this._zoomStart = { x: mx, y: my, clientX: e.clientX, clientY: e.clientY };
      this._zoomRect.style.display = 'none';
      e.preventDefault();
    }
  }

  /** @private */
  _onGlobalMouseMove(e) {
    // Pan drag
    if (this._isPanning && this._panStart) {
      const pa = this._plotArea;
      if (!pa) return;
      const dx = e.clientX - this._panStart.x;
      const dy = e.clientY - this._panStart.y;
      const ps = this._panStart.state;
      // In axis space (log10 on a log axis).
      const tx = (v) => this._toAxisSpace('x', v); const fxs = (v) => this._fromAxisSpace('x', v);
      const ty = (v) => this._toAxisSpace('y', v); const fys = (v) => this._fromAxisSpace('y', v);
      const xRange = tx(ps.xMax) - tx(ps.xMin);
      const yRange = ty(ps.yMax) - ty(ps.yMin);
      this._viewState = {
        xMin: fxs(tx(ps.xMin) - dx / pa.w * xRange),
        xMax: fxs(tx(ps.xMax) - dx / pa.w * xRange),
        yMin: fys(ty(ps.yMin) + dy / pa.h * yRange),
        yMax: fys(ty(ps.yMax) + dy / pa.h * yRange),
      };
      this.render();
      return;
    }

    // Zoom rubber-band
    if (this._isZoomDragging && this._zoomStart) {
      const pa = this._plotArea;
      if (!pa) return;
      const rect = this._svgWrap.getBoundingClientRect();
      const mx = Math.max(pa.x, Math.min(pa.x + pa.w, e.clientX - rect.left));
      const my = Math.max(pa.y, Math.min(pa.y + pa.h, e.clientY - rect.top));
      const sx = this._zoomStart.x;
      const sy = this._zoomStart.y;

      const left = Math.min(sx, mx);
      const top = Math.min(sy, my);
      const w = Math.abs(mx - sx);
      const rh = Math.abs(my - sy);

      if (w > 4 || rh > 4) {
        const zr = this._zoomRect;
        zr.style.display = 'block';
        zr.style.left = `${left  }px`;
        zr.style.top = `${top  }px`;
        zr.style.width = `${w  }px`;
        zr.style.height = `${rh  }px`;
      }
    }
  }

  /** @private */
  _onGlobalMouseUp(e) {
    // Zoom rubber-band release
    if (this._isZoomDragging && this._zoomStart) {
      this._zoomRect.style.display = 'none';
      const pa = this._plotArea;
      if (pa && this._xScaleInv && this._yScaleInv) {
        const rect = this._svgWrap.getBoundingClientRect();
        const mx = Math.max(pa.x, Math.min(pa.x + pa.w, e.clientX - rect.left));
        const my = Math.max(pa.y, Math.min(pa.y + pa.h, e.clientY - rect.top));
        const sx = this._zoomStart.x;
        const w = Math.abs(mx - sx);
        const dh = Math.abs(my - this._zoomStart.y);
        const draggedRight = mx > sx;

        if (w > 8 || dh > 8) {
          if (draggedRight) {
            // Left → right: zoom into selected area
            const x0 = Math.min(sx, mx);
            const x1 = Math.max(sx, mx);
            const y0 = Math.min(this._zoomStart.y, my);
            const y1 = Math.max(this._zoomStart.y, my);
            this._viewState = {
              xMin: this._xScaleInv(x0),
              xMax: this._xScaleInv(x1),
              yMin: this._yScaleInv(y1),
              yMax: this._yScaleInv(y0),
            };
          } else {
            // Right → left: reset zoom
            this._viewState = null;
          }
          this.render();
        }
      }
      this._isZoomDragging = false;
      this._zoomStart = null;
      return;
    }

    // Pan release
    this._isPanning = false;
    this._panStart = null;
    if (this._interactionMode === 'pan') this._svgWrap.style.cursor = 'grab';
  }

  // ── Axis Bounds ──────────────────────────────────────────────────

  /**
   * Reference lines to draw: the module's computed ones, then the editor's,
   * without the ones hidden by their eye in the editor.
   * @protected
   * @returns {Array<Object>}
   */
  _allRefLines() {
    return [...(this.config.moduleRefLines || []), ...(this.config.refLines || [])].filter(l => !l.hidden);
  }

  /**
   * Reference areas to draw: the module's computed ones, then the editor's,
   * without the ones hidden by their eye in the editor.
   * @protected
   * @returns {Array<Object>}
   */
  _allRefAreas() {
    return [...(this.config.moduleRefAreas || []), ...(this.config.refAreas || [])].filter(a => !a.hidden);
  }

  /** @private */
  _getAxisBounds() {
    this._refreshScaleTypes();
    const ext = this._getDataExtent();
    let { xMin, xMax, yMin, yMax } = ext;
    const logX = this._axisScaleType('x') === 'log10';
    const logY = this._axisScaleType('y') === 'log10';
    // On a log axis only positive data, lines, areas and limits count.
    // A loop, not Math.min(...v): spreading >~120k values overflows the stack.
    const posExtent = (axis) => {
      let lo = Infinity;
      let hi = -Infinity;
      for (const n of this._axisExtentValues(axis) || []) {
        if (!Number.isFinite(n) || n <= 0) continue;
        if (n < lo) lo = n;
        if (n > hi) hi = n;
      }
      return [lo, hi];
    };
    if (logX) [xMin, xMax] = posExtent('x');
    if (logY) [yMin, yMax] = posExtent('y');
    const okX = (v) => !logX || v > 0;
    const okY = (v) => !logY || v > 0;

    // Include ref lines/areas
    this._allRefLines().forEach((l) => {
      if (l.dir === 'h') { if (okY(l.value)) { yMin = Math.min(yMin, l.value); yMax = Math.max(yMax, l.value); } }
      else if (okX(l.value)) { xMin = Math.min(xMin, l.value); xMax = Math.max(xMax, l.value); }
    });
    this._allRefAreas().forEach((a) => {
      if (a.dir === 'y') {
        if (okY(a.max)) { yMax = Math.max(yMax, a.max); if (okY(a.min)) yMin = Math.min(yMin, a.min); }
      } else if (okX(a.max)) { xMax = Math.max(xMax, a.max); if (okX(a.min)) xMin = Math.min(xMin, a.min); }
    });

    // Padding (6 %). A log axis gets none: its ticks snap to the enclosing
    // powers of ten, which already leave the margin — padding would add a
    // whole extra decade (1…10000 would become 0.1…100000).
    const pad = (lo, hi, log) => {
      if (log) return [lo, hi];
      const p = (hi - lo) * 0.06 || 1;
      return [lo - p, hi + p];
    };
    [xMin, xMax] = pad(xMin, xMax, logX);
    [yMin, yMax] = pad(yMin, yMax, logY);

    // User overrides
    if (this.config.xMin !== null && okX(this.config.xMin)) xMin = this.config.xMin;
    if (this.config.xMax !== null && okX(this.config.xMax)) xMax = this.config.xMax;
    if (this.config.yMin !== null && okY(this.config.yMin)) yMin = this.config.yMin;
    if (this.config.yMax !== null && okY(this.config.yMax)) yMax = this.config.yMax;

    // Editor axis range (wins over the module values; zoom still wins below)
    // A single side beyond the automatic other side would invert the axis →
    // that side is ignored (render() applies the same check when pinning).
    const user = this._userAxisRange();
    const ux = [user.xMin ?? xMin, user.xMax ?? xMax];
    const uy = [user.yMin ?? yMin, user.yMax ?? yMax];
    if (ux[1] > ux[0]) [xMin, xMax] = ux;
    if (uy[1] > uy[0]) [yMin, yMax] = uy;

    // Zoom state
    if (this._viewState) {
      return { ...this._viewState };
    }

    return { xMin, xMax, yMin, yMax };
  }

  /**
   * Bounds of the drawn scale domain — what the plot shows right now. Wheel
   * zoom and pan start from it, so the first step does not jump from the
   * pre-tick bounds to the drawn (nice-rounded, padded) range. While zoomed
   * the zoom state is the reference.
   * @private
   * @returns {{ xMin: number, xMax: number, yMin: number, yMax: number }}
   */
  _drawnBounds() {
    if (this._viewState || !this._xDomain || !this._yDomain) return this._getAxisBounds();
    return { xMin: this._xDomain.min, xMax: this._xDomain.max, yMin: this._yDomain.min, yMax: this._yDomain.max };
  }

  /**
   * Axes whose range the editor may set. Categorical axes have no numeric
   * range; chart types with a transformed or group axis override this.
   * @protected
   * @returns {{ x: boolean, y: boolean }}
   */
  _axisRangeAxes() {
    return { x: this.config.categoricalX !== true, y: this.config.categoricalY !== true };
  }

  /**
   * The valid sides of `config.axisRange` for the axes that allow it. An axis
   * whose resulting range is not increasing (against the automatic bounds
   * when only one side is set, see `_getAxisBounds`) contributes nothing.
   * @private
   * @returns {{ xMin?: number, xMax?: number, yMin?: number, yMax?: number }}
   */
  _userAxisRange() {
    const r = this.config.axisRange;
    if (!r || typeof r !== 'object') return {};
    const axes = this._axisRangeAxes();
    const out = {};
    for (const a of ['x', 'y']) {
      if (!axes[a]) continue;
      const log = this._axisScaleType(a) === 'log10';
      const ok = (v) => Number.isFinite(v) && (!log || v > 0);
      const lo = ok(r[`${a}Min`]) ? r[`${a}Min`] : undefined;
      const hi = ok(r[`${a}Max`]) ? r[`${a}Max`] : undefined;
      if (lo !== undefined && hi !== undefined && hi <= lo) continue;
      if (lo !== undefined) out[`${a}Min`] = lo;
      if (hi !== undefined) out[`${a}Max`] = hi;
    }
    return out;
  }

  /**
   * Axes that offer a tick step in the editor: numeric (`_axisRangeAxes`),
   * linear, and without module tick overrides (`config.xTicks` / `yTicks`).
   * @protected
   * @returns {{ x: boolean, y: boolean }}
   */
  _axisStepAxes() {
    const axes = this._axisRangeAxes();
    const ok = (a) => !!axes[a] && this._axisScaleType(a) === 'linear'
      && !(Array.isArray(this.config[`${a}Ticks`]) && this.config[`${a}Ticks`].length);
    return { x: ok('x'), y: ok('y') };
  }

  /**
   * The valid tick steps of `config.axisRange` (`xStep` / `yStep`, finite and
   * > 0) for the axes in `_axisStepAxes()`.
   * @protected
   * @returns {{ x?: number, y?: number }}
   */
  _userAxisStep() {
    const r = this.config.axisRange;
    if (!r || typeof r !== 'object') return {};
    const axes = this._axisStepAxes();
    const out = {};
    for (const a of ['x', 'y']) {
      const v = r[`${a}Step`];
      if (axes[a] && Number.isFinite(v) && v > 0) out[a] = v;
    }
    return out;
  }

  /**
   * Ticks of one axis for the given bounds. Log axes: decade ticks
   * (`generateLogTicks`). Linear axes: `linearTicks` with the axis length in
   * pixels; ends set by `xExact`/`yExact` or by the editor range (not while
   * zoomed) are pinned, the user step applies. The single source of linear
   * ticks for drawing and for measuring the margins.
   * @protected
   * @param {'x'|'y'} axis
   * @param {{ xMin: number, xMax: number, yMin: number, yMax: number }} bounds
   * @param {number} lengthPx - Plot width (x) or height (y)
   * @returns {{ ticks: number[], min: number, max: number, step?: number, stepIgnored?: boolean }}
   */
  _axisTicks(axis, bounds, lengthPx) {
    const lo = bounds[`${axis}Min`];
    const hi = bounds[`${axis}Max`];
    if (this._axisScaleType(axis) === 'log10') return generateLogTicks(lo, hi);
    let pinLo = false;
    let pinHi = false;
    if (this.config[`${axis}Exact`] && Number.isFinite(lo) && Number.isFinite(hi) && hi > lo) {
      pinLo = true;
      pinHi = true;
    }
    if (!this._viewState) {
      const user = this._userAxisRange();
      if (user[`${axis}Min`] !== undefined && user[`${axis}Min`] === lo) pinLo = true;
      if (user[`${axis}Max`] !== undefined && user[`${axis}Max`] === hi) pinHi = true;
    }
    // Without labels of its own the automatic step only sets the range: a
    // coarser one would squeeze the data and thin out nothing.
    const own = this.config[`${axis}Ticks`];
    const shown = axis === 'x' ? this.config.showXTicks : this.config.showYTicks;
    const capDensity = shown !== false && !(Array.isArray(own) && own.length);
    return linearTicks(lo, hi, {
      lengthPx, spacingPx: TICK_SPACING_PX[axis], pinLo, pinHi, step: this._userAxisStep()[axis] ?? null, capDensity,
    });
  }

  /**
   * Ticks and range of one axis as drawn: `_axisTicks` plus tick overrides,
   * log zoom, exact and user-set ends, and the floor of the y axis. Drawing
   * and measuring the left margin share it, so the gutter fits the labels
   * that are really there. (The half step around sample numbers on the x axis
   * needs the plot width and is applied in `render()`.)
   * @protected
   * @param {'x'|'y'} axis
   * @param {{ xMin: number, xMax: number, yMin: number, yMax: number }} bounds
   * @param {number} lengthPx - Plot width (x) or height (y)
   * @returns {{ ticks: number[], min: number, max: number, step?: number, stepIgnored?: false|string, overridden?: boolean }}
   */
  _drawnTicks(axis, bounds, lengthPx) {
    const type = this._axisScaleType(axis);
    const tick = this._axisTicks(axis, bounds, lengthPx);
    const lo = bounds[`${axis}Min`];
    const hi = bounds[`${axis}Max`];

    // Tick overrides — let callers pin specific positions (e.g. one tick per
    // categorical level). Scale & bounds stay untouched; only the visible
    // tick set changes. Linear axes only.
    const own = this.config[`${axis}Ticks`];
    if (type === 'linear' && Array.isArray(own) && own.length) {
      tick.ticks = own.slice();
      tick.overridden = true;
    }

    // Zoomed log axis: pin to the zoom window instead of the enclosing decades.
    if (this._viewState && type === 'log10' && lo > 0 && hi > lo) {
      tick.min = lo;
      tick.max = hi;
      const inside = (t) => t >= lo * (1 - 1e-12) && t <= hi * (1 + 1e-12);
      tick.ticks = tick.ticks.filter(inside);
      // Deep zoom inside one decade: too few log ticks left → linear ones.
      if (tick.ticks.length < 2) tick.ticks = generateTicks(lo, hi).ticks.filter(inside);
    }

    // Exact range — `xExact` / `yExact` pin the axis to the bounds
    // (configured xMin/xMax resp. yMin/yMax, else the data bounds) instead of
    // the nice-rounded tick range, e.g. for fixed population ranges in
    // teaching simulations. Ticks outside the range are dropped.
    // Non-finite or non-increasing bounds (empty series, xMin === xMax) keep
    // the normal nice-tick range.
    if (this.config[`${axis}Exact`] && Number.isFinite(lo) && Number.isFinite(hi) && hi > lo
      && (type !== 'log10' || lo > 0)) {
      tick.min = lo;
      tick.max = hi;
      tick.ticks = tick.ticks.filter((t) => t >= lo && t <= hi);
    }

    // Editor axis range — a set side is pinned exactly (not while zoomed).
    const user = this._viewState ? {} : this._userAxisRange();
    const userLo = user[`${axis}Min`];
    const userHi = user[`${axis}Max`];
    if (userLo !== undefined || userHi !== undefined) {
      if (userLo !== undefined && userLo < tick.max) tick.min = userLo;
      if (userHi !== undefined && userHi > tick.min) tick.max = userHi;
      tick.ticks = tick.ticks.filter((t) => t >= tick.min - 1e-12 && t <= tick.max + 1e-12);
    }

    // A value axis with a floor shows no ticks below it, only room for the
    // markers on the floor itself. An explicit lower end wins.
    const floor = axis === 'y' ? this._yAxisFloor() : null;
    if (floor !== null && type === 'linear' && tick.min < floor && !this._viewState && !this.config.yExact
      && this.config.yMin === null && userLo === undefined) {
      tick.ticks = tick.ticks.filter((t) => t >= floor);
      tick.min = floor - (tick.max - floor) * FLOOR_ROOM / Math.max(lengthPx - FLOOR_ROOM, FLOOR_ROOM);
    }
    return tick;
  }

  /**
   * Smallest value the y axis can show, e.g. 0 for a quantity that is never
   * negative; null = no floor.
   * @protected
   * @returns {number|null}
   */
  _yAxisFloor() {
    return null;
  }

  /**
   * Numbers of the first and the last sample when the x axis counts samples; null = another axis.
   * @protected
   * @returns {[number, number]|null}
   */
  _sampleRange() {
    return null;
  }

  /**
   * Pixels kept free right of the last sample.
   * @protected
   * @returns {number}
   */
  _sampleEndRoom() {
    return FLOOR_ROOM;
  }

  /**
   * Axes that may switch to a log10 scale. Opt-in per chart type: a type that
   * returns true for an axis must also implement `_axisValues(axis)`.
   * @protected
   * @returns {{ x: boolean, y: boolean }}
   */
  _logAxes() {
    return { x: false, y: false };
  }

  /**
   * Axes that offer decimals and exponent in the editor: the axes with a
   * numeric range (`_axisRangeAxes`), so a transformed or group axis offers
   * no dead fields.
   * @protected
   * @returns {{ x: boolean, y: boolean }}
   */
  _formatAxes() {
    return this._axisRangeAxes();
  }

  /**
   * Raw data values shown on an axis (for the positive-only log extent and
   * the non-positive count). Types opting into `_logAxes` implement this.
   * @protected
   * @param {'x'|'y'} axis
   * @returns {number[]|null}
   */
  _axisValues(axis) { // eslint-disable-line no-unused-vars
    return null;
  }

  /**
   * Values that span a log axis: the data points plus what the type draws
   * besides them (limits, a median line). Only the extent uses them — the
   * non-positive hint and the linear fallback count data points only
   * (`_axisValues`).
   * @protected
   * @param {'x'|'y'} axis
   * @returns {number[]|null}
   */
  _axisExtentValues(axis) {
    return this._axisValues(axis);
  }

  /**
   * Finite data values of an axis, split into skipped (<= 0) and positive.
   * @param {'x'|'y'} axis
   * @returns {{ skipped: number, positive: number }}
   */
  _nonPositiveCount(axis) {
    const vals = (this._axisValues(axis) || []).filter(Number.isFinite);
    const positive = vals.filter((v) => v > 0).length;
    return { skipped: vals.length - positive, positive };
  }

  /**
   * Effective scale type of an axis: log10 only when requested, allowed for
   * the type and at least one data value is positive; else linear.
   * @param {'x'|'y'} axis
   * @returns {'linear'|'log10'}
   */
  _axisScaleType(axis) {
    if (this._scaleTypes) return this._scaleTypes[axis];
    return this._computeScaleType(axis);
  }

  /**
   * Recompute the cached scale types. Runs at the start of `render()` and of
   * `_getAxisBounds()`; everything between two renders (per-point checks,
   * mouse handlers) reads the cache instead of rescanning the data.
   * @private
   */
  _refreshScaleTypes() {
    this._scaleTypes = null;
    this._scaleTypes = { x: this._computeScaleType('x'), y: this._computeScaleType('y') };
  }

  /** @private Uncached `_axisScaleType`. */
  _computeScaleType(axis) {
    const f = this.config.axisFormat;
    if (!f || f[`${axis}Scale`] !== 'log10' || !this._logAxes()[axis]) return 'linear';
    return this._nonPositiveCount(axis).positive > 0 ? 'log10' : 'linear';
  }

  /**
   * Whether a value can be drawn on an axis: finite, and > 0 on a log axis.
   * @param {number} v
   * @param {'x'|'y'} axis
   * @returns {boolean}
   */
  _isDrawable(v, axis) {
    if (!Number.isFinite(v)) return false;
    return v > 0 || this._axisScaleType(axis) !== 'log10';
  }

  /**
   * Lower edge of the drawn axis (scale domain), where values clamped on a
   * log axis end.
   * @param {'x'|'y'} axis
   * @param {{ min: number }} [tick] - fallback before the first render
   * @returns {number}
   */
  _axisEdgeMin(axis, tick) {
    const d = axis === 'y' ? this._yDomain : this._xDomain;
    return d ? d.min : (tick || (axis === 'y' ? this._yTick : this._xTick)).min;
  }

  /** @private Value → axis space (log10 on a log axis). */
  _toAxisSpace(axis, v) {
    return this._axisScaleType(axis) === 'log10' ? Math.log10(v) : v;
  }

  /** @private Axis space → value. */
  _fromAxisSpace(axis, v) {
    return this._axisScaleType(axis) === 'log10' ? 10 ** v : v;
  }

  // ── Plot Area ────────────────────────────────────────────────────

  /** @private */
  _getSize() {
    if (this._sizeOverride) return this._sizeOverride;
    if (!this._svgWrap) return { w: 0, h: 0 };
    const rect = this._svgWrap.getBoundingClientRect();
    const fixed = this._fixedSize();
    // Round to whole pixels so viewBox matches rendered size exactly —
    // fractional viewBox dimensions cause sub-pixel scaling artifacts
    return {
      w: fixed.w ?? Math.round(rect.width),
      h: fixed.h ?? Math.round(rect.height),
    };
  }

  /**
   * The fixed screen size from the chart editor, normalized. Both sides are
   * `null` when the size applies to the export only.
   * @protected
   * @returns {{ w: number|null, h: number|null }}
   */
  _fixedSize() {
    const cfg = this.config || {};
    if (cfg.sizeExportOnly) return { w: null, h: null };
    return { w: normalizeChartSize(cfg.chartWidth), h: normalizeChartSize(cfg.chartHeight) };
  }

  /**
   * Pin the svg wrap to the fixed screen size (or release it) and mark the
   * chart wrap scrollable. Skipped while an export override is active, so
   * an export-only render never touches the screen layout.
   * @protected
   */
  _applyFixedSize() {
    if (this._sizeOverride || !this._svgWrap) return;
    const { w, h } = this._fixedSize();
    this._svgWrap.style.width = w ? `${w}px` : '';
    this._svgWrap.style.height = h ? `${h}px` : '';
    this._svgWrap.parentElement?.classList.toggle('dmike-chart-wrap--fixed', !!(w || h));
  }

  /**
   * Effective tick format of an axis. Editor decimals (`axisFormat.xDec`)
   * win over the module's `xDec`; the exponent comes from the editor only.
   * Axes without format fields (`_formatAxes`) keep the module values.
   * @protected
   * @param {'x'|'y'} axis
   * @returns {{dec: number|null, exp: number|null}}
   */
  _effectiveAxisFormat(axis) {
    const moduleDec = this.config[`${axis}Dec`] ?? null;
    const f = this.config.axisFormat;
    if (!f || !this._formatAxes()[axis]) return { dec: moduleDec, exp: null };
    return { dec: f[`${axis}Dec`] ?? moduleDec, exp: f[`${axis}Exp`] || null };
  }

  /**
   * Tick label of an axis value: the module's `xTickFormat`/`yTickFormat`
   * if present, else decimals and exponent from `_effectiveAxisFormat`.
   * @protected
   * @param {number} v
   * @param {'x'|'y'} axis
   * @returns {string}
   */
  _axisTickLabel(v, axis) {
    const fn = this.config[`${axis}TickFormat`];
    if (typeof fn === 'function') return fn(v);
    return formatAxisTick(v, this._effectiveAxisFormat(axis), this.locale);
  }

  /**
   * Labels of all ticks of an axis: the module formatter per value if
   * present, else `formatAxisTicks` with the tick step, so auto rounding never
   * falsifies a label (1000.5 next to 1001). Module tick overrides
   * (`tick.overridden`) carry no step.
   * @protected
   * @param {'x'|'y'} axis
   * @param {{ ticks: number[], step?: number|null, overridden?: boolean }} tick
   * @returns {string[]}
   */
  _axisTickLabels(axis, tick) {
    const fn = this.config[`${axis}TickFormat`];
    if (typeof fn === 'function') return tick.ticks.map((v) => fn(v));
    const step = tick.overridden ? null : tick.step;
    return formatAxisTicks(tick.ticks, this._effectiveAxisFormat(axis), this.locale, step);
  }

  /**
   * Exponent marker text (`×10ⁿ`) of an axis, or null when no exponent is
   * set, the ticks are hidden or a module formatter labels the ticks.
   * @private
   * @param {'x'|'y'} axis
   * @returns {string|null}
   */
  _axisExpMarker(axis) {
    if (this.config[axis === 'x' ? 'showXTicks' : 'showYTicks'] === false) return null;
    if (typeof this.config[`${axis}TickFormat`] === 'function') return null;
    const { exp } = this._effectiveAxisFormat(axis);
    return exp ? exponentMarker(exp) : null;
  }

  /**
   * Right-margin pixels for the x exponent marker (0 = none).
   * @private
   * @returns {number}
   */
  _measureXExpReserve() {
    const text = this._axisExpMarker('x');
    if (!text) return 0;
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = `${this.config.tickSize || 11}px ${FONT_MONO}`;
    return Math.ceil(ctx.measureText(text).width) + 4;
  }

  /**
   * Labels drawn in the left gutter (the y axis). The default is the numeric
   * y tick labels; chart types whose y axis is categorical override this so
   * the left margin can grow to fit their category names.
   *
   * Return ALL labels, including those of hidden series — same rationale as
   * `_measureLegendWidth`: toggling visibility must not shift the plot area.
   *
   * @protected
   * @returns {{ labels: string[], mono: boolean }} `mono` selects the font the
   *   labels are drawn in, so the measurement matches the rendering.
   */
  _getYAxisLabels() {
    if (this.config.showYTicks === false) return { labels: [], mono: true };
    const bounds = this._getAxisBounds();
    const { top, bottom } = this._getMargins();
    const tick = this._drawnTicks('y', bounds, this._getSize().h - top - bottom);
    return { labels: this._axisTickLabels('y', tick), mono: true };
  }

  /**
   * Pixels reserved under the plot for tick or category labels; 0 = none.
   * Types that draw labels below the plot regardless of `showXTicks` override it.
   * @protected
   * @returns {number}
   */
  _getBottomTickGutter() {
    return this.config.showXTicks !== false ? X_TICKS_BOTTOM : 0;
  }

  /**
   * Whether labels are drawn left of the plot although `_getYAxisLabels()`
   * reports none (types that draw their own y ticks override it).
   * @protected
   * @returns {boolean}
   */
  _hasLeftTickLabels() {
    return this.config.showYTicks !== false;
  }

  /**
   * Extra pixels a type draws directly above the plot (e.g. a panel band);
   * only reserved when no title is drawn (the title margin already covers it).
   * @protected
   * @returns {number}
   */
  _getTopGutter() {
    return 0;
  }

  /**
   * Extra pixels a type needs below its tick gutter (e.g. category labels
   * wrapped onto several lines); the x title moves down by the same amount.
   * @protected
   * @returns {number}
   */
  _getBottomExtra() {
    return 0;
  }

  /**
   * Top and bottom margins from the drawn elements. With everything drawn
   * they equal DEFAULT_MARGIN.
   * @protected
   * @returns {{top: number, bottom: number}}
   */
  _getMargins() {
    const c = this.config;
    const hasTitle = c.showTitle !== false && !!c.title;
    const hasXLabel = c.showXLabel !== false && !!c.xLabel;
    const gutter = this._getBottomTickGutter();
    const top = hasTitle ? DEFAULT_MARGIN.top : COMPACT_MARGIN.top + this._getTopGutter();
    const bottom = hasXLabel
      ? (gutter > 0 ? Math.max(DEFAULT_MARGIN.bottom, gutter) : X_LABEL_ONLY_BOTTOM)
      : Math.max(gutter, COMPACT_MARGIN.bottom);
    return { top, bottom: bottom + this._getBottomExtra() };
  }

  /**
   * Measure the left margin needed for the y-axis labels, using an offscreen
   * Canvas (works before the SVG is laid out) — the mirror image of
   * `_measureLegendWidth` for the right side.
   *
   * Without this the margin is a constant while the labels are unbounded, so
   * anything wider than the constant is silently clipped by the
   * `overflow: hidden` on `.dmike-chart-svg-wrap`.
   *
   * @private
   * @returns {number} Required left margin in px (the default floor applies only while labels are drawn)
   */
  _measureLeftMargin() {
    this._yTickLabelW = 0;
    const { labels, mono } = this._getYAxisLabels();
    if (!labels || labels.length === 0) {
      if (this._hasLeftTickLabels()) return DEFAULT_MARGIN.left;
      const hasYLabel = this.config.showYLabel !== false && !!this.config.yLabel;
      return COMPACT_MARGIN.left + (hasYLabel ? Y_LABEL_GUTTER : 0);
    }

    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = `${this.config.tickSize || 11}px ${mono ? FONT_MONO : FONT_MAIN}`;

    let maxW = 0;
    for (const label of labels) {
      const w = ctx.measureText(String(label ?? '')).width;
      if (w > maxW) maxW = w;
    }

    this._yTickLabelW = maxW;
    const base = Math.max(DEFAULT_MARGIN.left, Math.ceil(maxW) + Y_LABEL_PAD);
    if (this.config.showYLabel === false || !this.config.yLabel) return base;
    // room for the y title left of the tick labels, at the x-axis distance
    const { ascent } = this._axisTitleMetrics();
    return Math.max(base, Math.ceil(this._yTitleOffset() + ascent) + 2);
  }

  /**
   * Font size of the chart title in px: the editor's `titleSize`, else the
   * default from the settings (`context.fontDefaults`), else 15 — the editor's
   * "Automatic" deletes `titleSize`.
   * @protected
   * @returns {number}
   */
  _titleSize() {
    return Number(this.config.titleSize) || Number(this.context?.fontDefaults?.titleSize) || 15;
  }

  /**
   * Resolve a colour for drawing, in the scope of the chart: variables of the
   * module's container apply, and on a light background of its own the values of
   * the light theme.
   * @protected
   * @param {string} value - CSS colour or custom property like `var(--color-accent)`
   * @returns {string}
   */
  _color(value) {
    return resolveColor(value, this._colorScope);
  }

  /**
   * Theme variables the chart is drawn with: those of the page, on a light
   * background of its own those of the light theme.
   * @protected
   * @returns {(prop: string) => string}
   */
  _themeVars() {
    const light = this._colorScope.dataset.chartGround === 'light';
    const styles = getComputedStyle(light ? this._colorScope : document.documentElement);
    return (prop) => styles.getPropertyValue(prop).trim();
  }

  /**
   * True when the chart has a background colour of its own (`config.bgColor`)
   * from which the inverse text colour of `get` stands out better than its text colour.
   * @private
   * @param {(prop: string) => string} get - theme variables
   * @returns {boolean}
   */
  _needsInverseText(get) {
    const inverse = get('--color-text-inverse');
    if (!this.config.bgColor || !inverse) return false;
    const page = getComputedStyle(document.documentElement).getPropertyValue('--color-bg-primary').trim() || '#ffffff';
    const bg = paintedLuminance(page, resolveColor(this.config.bgColor));
    const primary = paintedLuminance(get('--color-text-primary') || '#1a1a2e');
    return Math.abs(primary - bg) < Math.abs(paintedLuminance(inverse) - bg);
  }

  /**
   * Note whether the chart stands on a light background of its own while the
   * theme is dark. `[data-chart-ground="light"]` carries the light theme's
   * variables (css/variables.css); it sits on the scope of `_color` and on the SVG,
   * whose parts may be coloured by a stylesheet. Runs before every drawing.
   * @private
   */
  _updateGround() {
    if (!this._svg) return; // destroyed (late rAF from the constructor)
    const styles = getComputedStyle(document.documentElement);
    const get = (/** @type {string} */ prop) => styles.getPropertyValue(prop).trim();
    const light = this._needsInverseText(get)
      && paintedLuminance(get('--color-text-inverse')) < paintedLuminance(get('--color-text-primary'));
    for (const el of [this._colorScope, this._svg]) {
      if (light) el.dataset.chartGround = 'light'; else delete el.dataset.chartGround;
    }
  }

  /**
   * Theme text colours of the chart. On an own background colour
   * (`config.bgColor`) that the theme's text does not stand out from, both
   * are the inverse text colour.
   * @protected
   * @returns {{ primary: string, secondary: string }}
   */
  _textColors() {
    const get = this._themeVars();
    if (this._needsInverseText(get)) {
      const inverse = get('--color-text-inverse');
      return { primary: inverse, secondary: inverse };
    }
    return { primary: get('--color-text-primary') || '#1a1a2e', secondary: get('--color-text-secondary') || '#5a6270' };
  }

  /**
   * Colour of the tick and category labels: the editor's `tickColor`, else
   * the secondary theme text colour. Tick marks keep the axis colour.
   * @protected
   * @returns {string}
   */
  _tickTextColor() {
    return this.config.tickColor || this._textColors().secondary;
  }

  /**
   * Font size of an axis title in px: the axis' own size from the editor
   * (`xLabelSize` / `yLabelSize`), else the shared `labelSize`, else 12.
   * @protected
   * @param {'x'|'y'} axis
   * @returns {number}
   */
  _axisLabelSize(axis) {
    return Number(this.config[`${axis}LabelSize`]) || Number(this.config.labelSize) || 12;
  }

  /**
   * Font box of the y axis title (all callers place a y title) and the tick
   * labels (what the browser lays the text out in), measured on an offscreen canvas.
   * @protected
   * @returns {{ascent:number, descent:number, tickDescent:number}}
   */
  _axisTitleMetrics() {
    const ctx = document.createElement('canvas').getContext('2d');
    const ls = this._axisLabelSize('y');
    const ts = Number(this.config.tickSize) || 11;
    ctx.font = `600 ${ls}px ${FONT_MAIN}`;
    const m = ctx.measureText('Ag');
    ctx.font = `${ts}px ${FONT_MONO}`;
    const tm = ctx.measureText('0');
    return {
      ascent: m.fontBoundingBoxAscent ?? ls * 0.93,
      descent: m.fontBoundingBoxDescent ?? ls * 0.24,
      tickDescent: tm.fontBoundingBoxDescent ?? ts * 0.24,
    };
  }

  /**
   * Distance from the plot's left edge to the y title's baseline, chosen so
   * the gap between tick labels and title equals the one under the x axis
   * (tick baseline +18, title baseline +46 → 28 px baseline to baseline).
   * Types with a second, right-hand axis pass that axis' widest tick label.
   * @protected
   * @param {number} [tickW] widest tick label in px (default: the left axis)
   * @returns {number}
   */
  _yTitleOffset(tickW = this._yTickLabelW || 0) {
    const { ascent, descent, tickDescent } = this._axisTitleMetrics();
    const gap = 28 - tickDescent - ascent;
    return 10 + tickW + gap + descent;
  }

  /**
   * x of the (rotated) y title's baseline: next to the tick labels when the
   * left margin was measured from them, else the fixed gutter position.
   * @private
   * @param {{x:number}} pa plot area
   * @returns {number}
   */
  _yTitleX(pa) {
    if (!this._yTickLabelW) return 18;
    return Math.max(this._axisTitleMetrics().ascent, pa.x - this._yTitleOffset());
  }

  /** @private */
  _getHorizontalMargins() {
    const lw = this._legendWidth || LEGEND_WIDTH;
    return {
      left: this._leftMargin ?? DEFAULT_MARGIN.left,
      right: (this.config.showLegend ? lw + 16 : DEFAULT_MARGIN.right) + (this._xExpReserve || 0),
    };
  }

  /**
   * Plot width without the vertical margins — usable while the margins are
   * still being computed (e.g. to lay out labels below the plot).
   * @protected
   * @returns {number}
   */
  _getPlotWidth() {
    const { left, right } = this._getHorizontalMargins();
    return this._getSize().w - left - right;
  }

  /** @private */
  _getPlotArea() {
    const size = this._getSize();
    const { left: lMargin, right: rMargin } = this._getHorizontalMargins();
    const { top, bottom } = this._getMargins();
    return {
      x: lMargin,
      y: top,
      w: size.w - lMargin - rMargin,
      h: size.h - top - bottom,
      totalW: size.w,
      totalH: size.h,
      rMargin,
    };
  }

  // ── Render ───────────────────────────────────────────────────────

  /**
   * Frame around the whole chart (chart editor, section "Chart"): drawn behind
   * the content and completely inside the chart area, so no edge is cut off.
   * @protected
   * @param {SVGSVGElement} svg
   * @param {{ w: number, h: number }} size
   */
  _drawFrame(svg, size) {
    const { frameStyle, frameColor, frameWidth } = this.config;
    if (!frameStyle || frameStyle === 'none') return;
    const width = frameWidth || 1;
    const dash = dashArray(frameStyle, width);
    svgEl('rect', {
      x: width / 2, y: width / 2, width: Math.max(0, size.w - width), height: Math.max(0, size.h - width),
      fill: 'none', stroke: this._color(frameColor || 'var(--color-border-primary)'), 'stroke-width': width,
      ...(dash === 'none' ? {} : { 'stroke-dasharray': dash }),
      'pointer-events': 'none', 'data-part': 'chart-frame',
    }, svg);
  }

  /**
   * Full re-render. Called on config change, resize, zoom, pan, theme change.
   */
  render() {
    this._applyFixedSize();
    const size = this._getSize();
    if (size.w <= 0 || size.h <= 0) return;
    this._refreshScaleTypes();

    const svg = this._svg;
    svg.setAttribute('viewBox', `0 0 ${size.w} ${size.h}`);
    svg.setAttribute('width', size.w);
    svg.setAttribute('height', size.h);
    svg.replaceChildren();

    // Background color
    svg.style.background = this.config.bgColor || '';

    // Read theme colors at render time
    const get = this._themeVars();
    const gridColor = get('--color-border-secondary') || '#e8ebef';
    const axisColor = get('--color-border-primary') || '#c8cdd3';
    const { primary: textPrimary, secondary: textSecondary } = this._textColors();
    const tickColor = textSecondary;
    const tickTextColor = this.config.tickColor || textSecondary;

    // Embed style for font-family (survives export)
    const styleEl = svgEl('style', {}, svg);
    styleEl.textContent = `text { font-family: ${FONT_MAIN}; } .tick-label { font-family: ${FONT_MONO}; }`;
    this._drawFrame(svg, size);

    // Measure legend width dynamically (all series incl. hidden, so toggling
    // visibility doesn't change the plot width).
    if (this.config.showLegend) {
      this._legendWidth = this._measureLegendWidth();
    }

    // Same for the left gutter: the y-axis labels decide how much room they
    // need. Cached here because `_getPlotArea()` also runs from the mouse
    // handlers, where re-measuring on every mousemove would be wasteful.
    this._leftMargin = this._measureLeftMargin();
    this._xExpReserve = this._measureXExpReserve();

    const pa = this._getPlotArea();
    const bounds = this._getAxisBounds();

    const xType = this._axisScaleType('x');
    const yType = this._axisScaleType('y');
    const xTick = this._drawnTicks('x', bounds, pa.w);
    const yTick = this._drawnTicks('y', bounds, pa.h);
    this._stepIgnored = { x: xTick.stepIgnored || false, y: yTick.stepIgnored || false };

    // An axis of sample numbers reaches half a step beyond the first and the last
    // sample, unless a reference line or area, a zoom or an explicit end lies beyond.
    const samples = this._sampleRange();
    if (samples && !this._viewState && !this.config.xExact) {
      const [first, last] = samples;
      const user = this._userAxisRange();
      const refs = [
        ...this._allRefLines().filter((l) => l.dir === 'v').map((l) => l.value),
        ...this._allRefAreas().filter((a) => a.dir === 'x').flatMap((a) => [a.min, a.max]),
      ];
      const cutMin = xTick.min < first && this.config.xMin === null && user.xMin === undefined && !refs.some((v) => v < first);
      const cutMax = xTick.max > last && this.config.xMax === null && user.xMax === undefined && !refs.some((v) => v > last);
      const lo = cutMin ? first : xTick.min;
      const hi = cutMax ? last : xTick.max;
      const left = cutMin ? FLOOR_ROOM : 0;
      const right = cutMax ? this._sampleEndRoom() : 0;
      const perPx = (hi - lo) / Math.max(pa.w - left - right, FLOOR_ROOM);
      xTick.ticks = xTick.ticks.filter((t) => t >= lo && t <= hi);
      if (cutMin) xTick.min = first - Math.max(0.5, left * perPx);
      if (cutMax) xTick.max = last + Math.max(0.5, right * perPx);
    }

    // Scale domain. A log axis is padded by 3 % of its decade span in log
    // space, so a point on a power of ten is not half-clipped at the edge;
    // the ticks stay on the decades. Not while zoomed, not on a pinned side.
    const LOG_PAD = 0.03;
    const pinned = this._viewState ? null : this._userAxisRange();
    const domain = (tick, type, exact, lo, hi) => {
      if (type !== 'log10' || !pinned || exact) return { min: tick.min, max: tick.max };
      const p = 10 ** ((Math.log10(tick.max) - Math.log10(tick.min)) * LOG_PAD);
      return {
        min: pinned[lo] !== undefined ? tick.min : tick.min / p,
        max: pinned[hi] !== undefined ? tick.max : tick.max * p,
      };
    };
    const xD = domain(xTick, xType, this.config.xExact, 'xMin', 'xMax');
    const yD = domain(yTick, yType, this.config.yExact, 'yMin', 'yMax');
    this._xDomain = xD;
    this._yDomain = yD;
    const xS = makeScale(xType, xD.min, xD.max, pa.x, pa.x + pa.w);
    const yS = makeScale(yType, yD.min, yD.max, pa.y + pa.h, pa.y);
    const xScale = xS.map;
    const yScale = yS.map;

    // Store for interactions
    this._xScale = xScale;
    this._yScale = yScale;
    this._xScaleInv = xS.invert;
    this._yScaleInv = yS.invert;
    this._xTick = xTick;
    this._yTick = yTick;
    this._plotArea = pa;

    // Defs (clip path)
    const defs = svgEl('defs', {}, svg);
    const clipId = `plot-clip-${  this._uid}`;
    const clip = svgEl('clipPath', { id: clipId }, defs);
    svgEl('rect', { x: pa.x, y: pa.y, width: pa.w, height: pa.h }, clip);

    // Hatch patterns for ref areas
    this._allRefAreas().forEach((area, i) => {
      if (area.pattern && area.pattern !== '') {
        createPattern(defs, `area-pat-${this._uid}-${i}`, area);
      }
    });

    // Plot area fill under every other plot layer.
    this._drawPlotFill(svg, defs, clipId, pa, xScale, yScale, xD, yD);

    // Chart-type underlay (e.g. a raster image) below reference areas, grid
    // and reference lines. Dropped again when the type draws nothing.
    const underlayGroup = svgEl('g', { 'clip-path': `url(#${clipId})` }, svg);
    this._renderUnderlay(underlayGroup, xScale, yScale, pa, defs);
    if (!underlayGroup.hasChildNodes()) underlayGroup.remove();

    // Reference areas (behind grid)
    const areaGroup = svgEl('g', { 'clip-path': `url(#${clipId})` }, svg);
    this._allRefAreas().forEach((area, i) => {
      this._drawRefArea(areaGroup, area, i, xScale, yScale, pa);
    });

    // Grid lines — per-axis toggle. Two ways to suppress:
    //   1. `categoricalX/Y: true` (chart-type convenience default) — implies
    //      the axis labels are drawn by the chart type itself and a numeric
    //      grid behind them is misleading.
    //   2. `showXGrid/showYGrid: false` (explicit caller override, also
    //      surfaced as a checkbox in the standard editor).
    const gridGroup = svgEl('g', { 'clip-path': `url(#${clipId})` }, svg);
    const gridAttrs = this._gridLineAttrs(gridColor);
    if (this.config.categoricalX !== true && this.config.showXGrid !== false) {
      xTick.ticks.forEach((v) => {
        if (Number.isNaN(xScale(v))) return;
        const x = Math.round(xScale(v)) + 0.5;
        svgEl('line', { x1: x, y1: pa.y, x2: x, y2: pa.y + pa.h, ...gridAttrs }, gridGroup);
      });
    }
    if (this.config.categoricalY !== true && this.config.showYGrid !== false) {
      yTick.ticks.forEach((v) => {
        if (Number.isNaN(yScale(v))) return;
        const y = Math.round(yScale(v)) + 0.5;
        svgEl('line', { x1: pa.x, y1: y, x2: pa.x + pa.w, y2: y, ...gridAttrs }, gridGroup);
      });
    }

    // Reference lines
    const refLineGroup = svgEl('g', { 'clip-path': `url(#${clipId})` }, svg);
    this._allRefLines().forEach((line) => {
      this._drawRefLine(refLineGroup, line, xScale, yScale, pa);
    });

    // Chart-type-specific data rendering
    const plotGroup = svgEl('g', { 'clip-path': `url(#${clipId})` }, svg);
    this._renderData(svg, plotGroup, xScale, yScale, xTick, yTick, pa, defs);

    // Static reference line labels: unclipped, above the data, so a label is
    // never cut off by the plot clip path nor hidden behind markers.
    const refLabelGroup = svgEl('g', {}, svg);
    this._allRefLines().forEach((line) => {
      this._drawRefLineLabel(refLabelGroup, line, xScale, yScale, pa);
    });
    if (!refLabelGroup.hasChildNodes()) refLabelGroup.remove();

    // Highlight group (hover rings)
    this._highlightGroup = svgEl('g', { 'clip-path': `url(#${clipId})` }, svg);

    // Axes frame
    svgEl('rect', {
      x: pa.x, y: pa.y, width: pa.w, height: pa.h,
      fill: 'none', stroke: axisColor, 'stroke-width': 1
    }, svg);

    // X-Axis ticks & labels
    if (this.config.showXTicks !== false) {
      const labels = this._axisTickLabels('x', xTick);
      const keep = new Set(thinTickLabels(labels, xTick.ticks.map(v => xScale(v)), { fontSize: this.config.tickSize || 11 }));
      xTick.ticks.forEach((v, i) => {
        const x = xScale(v);
        svgEl('line', { x1: x, y1: pa.y + pa.h, x2: x, y2: pa.y + pa.h + 5, stroke: tickColor, 'stroke-width': 1 }, svg);
        if (!keep.has(i)) return;
        svgText(labels[i], {
          x, y: pa.y + pa.h + 18,
          'text-anchor': 'middle', 'font-size': `${this.config.tickSize  }px`, fill: tickTextColor,
          'font-family': FONT_MONO, class: 'tick-label'
        }, svg);
      });
    }

    // Y-Axis ticks & labels
    if (this.config.showYTicks !== false) {
      const yLabels = this._axisTickLabels('y', yTick);
      yTick.ticks.forEach((v, i) => {
        const y = yScale(v);
        svgEl('line', { x1: pa.x - 5, y1: y, x2: pa.x, y2: y, stroke: tickColor, 'stroke-width': 1 }, svg);
        svgText(yLabels[i], {
          x: pa.x - 10, y: y + 4,
          'text-anchor': 'end', 'font-size': `${this.config.tickSize  }px`, fill: tickTextColor,
          'font-family': FONT_MONO, class: 'tick-label'
        }, svg);
      });
    }

    // Exponent markers (×10ⁿ) — same colour and size as the tick labels.
    const xExp = this._axisExpMarker('x');
    if (xExp) {
      svgText(xExp, {
        x: pa.x + pa.w + 4, y: pa.y + pa.h + 18,
        'text-anchor': 'start', 'font-size': `${this.config.tickSize}px`, fill: tickTextColor,
        'font-family': FONT_MONO, class: 'dmike-chart-axis-exp', 'data-axis': 'x',
      }, svg);
    }
    const yExp = this._axisExpMarker('y');
    if (yExp) {
      svgText(yExp, {
        x: pa.x - 10, y: pa.y - 6,
        'text-anchor': 'end', 'font-size': `${this.config.tickSize}px`, fill: tickTextColor,
        'font-family': FONT_MONO, class: 'dmike-chart-axis-exp', 'data-axis': 'y',
      }, svg);
    }

    // Title
    if (this.config.showTitle !== false && this.config.title) {
      svgText(this.config.title, {
        x: this._titleX(pa, size), y: 26,
        'text-anchor': 'middle', 'font-size': `${this._titleSize()}px`, 'font-weight': '700',
        fill: this.config.titleColor || textPrimary,
        'font-family': FONT_MAIN
      }, svg);
    }

    // X Label
    if (this.config.showXLabel !== false && this.config.xLabel) {
      svgText(this.config.xLabel, {
        x: pa.x + pa.w / 2, y: pa.y + pa.h + (this._getBottomTickGutter() > 0 ? 46 : 20) + this._getBottomExtra(),
        'text-anchor': 'middle', 'font-size': `${this._axisLabelSize('x')}px`, 'font-weight': '600',
        fill: this.config.xLabelColor || textPrimary,
        'font-family': FONT_MAIN
      }, svg);
    }

    // Y Label
    if (this.config.showYLabel !== false && this.config.yLabel) {
      const yTitleX = this._yTitleX(pa);
      svgText(this.config.yLabel, {
        x: yTitleX, y: pa.y + pa.h / 2,
        'text-anchor': 'middle', 'font-size': `${this._axisLabelSize('y')}px`, 'font-weight': '600',
        fill: this.config.yLabelColor || textPrimary,
        'font-family': FONT_MAIN,
        transform: `rotate(-90, ${yTitleX}, ${pa.y + pa.h / 2})`
      }, svg);
    }

    // Legend
    this._legendKeys = this._legendEntries().map((e) => [e.source, e.storedKey]);
    if (this.config.showLegend) {
      this._drawLegend(svg, pa, size, textSecondary);
    }
    this._syncOpenEditor();
  }

  // ── Reference Lines ──────────────────────────────────────────────

  /** @private */
  _drawRefLine(parent, line, xScale, yScale, pa) {
    if (!this._isDrawable(line.value, line.dir === 'h' ? 'y' : 'x')) return;
    let attrs;
    if (line.dir === 'h') {
      const y = yScale(line.value);
      attrs = { x1: pa.x, y1: y, x2: pa.x + pa.w, y2: y };
    } else {
      const x = xScale(line.value);
      attrs = { x1: x, y1: pa.y, x2: x, y2: pa.y + pa.h };
    }
    // Invisible hit area
    svgEl('line', {
      ...attrs, stroke: 'transparent', 'stroke-width': Math.max(12, (line.width || 1.5) + 10),
      'data-ref': 'line',
      'data-ref-label': line.label || (`${line.dir === 'h' ? 'Y' : 'X'  } = ${  line.value}`),
      'data-ref-value': `${line.dir === 'h' ? 'Y' : 'X'  } = ${  line.value}`,
      style: 'cursor:pointer'
    }, parent);

    const lineAttrs = { ...attrs, stroke: this._color(line.color), 'stroke-width': line.width || 1.5, 'pointer-events': 'none' };
    const da = dashArray(line.dash, line.width);
    if (da !== 'none') lineAttrs['stroke-dasharray'] = da;
    svgEl('line', lineAttrs, parent);
  }

  /**
   * Static label of a reference line (showLabel: true), e.g. USL/LSL or x̄.
   * Drawn inside the plot area so the plot clip never hides it: a vertical
   * line gets its label at the top, beside the line (flipped to the left near
   * the right edge); a horizontal line gets it at the left edge, above the
   * line (below it near the top edge). A halo in the background colour keeps
   * the text readable over grid lines and tinted areas.
   * @private
   */
  _drawRefLineLabel(parent, line, xScale, yScale, pa) {
    if (!line.showLabel || !line.label) return;
    if (!this._isDrawable(line.value, line.dir === 'h' ? 'y' : 'x')) return;
    const fontSize = 12;
    const pad = 4;
    let x, y, anchor;
    if (line.dir === 'h') {
      const ly = yScale(line.value);
      x = pa.x + pad;
      anchor = 'start';
      y = ly - pad < pa.y + fontSize ? ly + fontSize + pad / 2 : ly - pad;
    } else {
      const lx = xScale(line.value);
      const nearRight = lx > pa.x + pa.w * 0.75;
      x = nearRight ? lx - pad : lx + pad;
      anchor = nearRight ? 'end' : 'start';
      y = pa.y + fontSize + pad / 2;
    }
    svgEl('text', {
      x, y, 'text-anchor': anchor, 'font-size': `${fontSize}px`, 'font-weight': '600',
      fill: this._color(line.color), stroke: this.config.bgColor ? resolveColor(this.config.bgColor) : (getComputedStyle(document.documentElement).getPropertyValue('--color-bg-primary').trim() || '#ffffff'), 'stroke-width': 3,
      'stroke-linejoin': 'round', 'paint-order': 'stroke', 'pointer-events': 'none',
      'data-ref-static-label': line.dir === 'h' ? 'h' : 'v',
    }, parent).textContent = line.label;
  }

  // ── Reference Areas ──────────────────────────────────────────────

  /**
   * Draw the plot area fill (`config.plotFill`): one rect over the plot area,
   * solid or with a linear gradient defined in `defs`. Nothing without a usable fill.
   * @param {SVGElement} svg
   * @param {SVGElement} defs
   * @param {string} clipId
   * @param {{x:number,y:number,w:number,h:number}} pa
   * @param {(v:number)=>number} xScale
   * @param {(v:number)=>number} yScale
   * @param {{min:number,max:number}} xD visible x domain
   * @param {{min:number,max:number}} yD visible y domain
   */
  _drawPlotFill(svg, defs, clipId, pa, xScale, yScale, xD, yD) {
    const fill = resolvePlotFill(this.config.plotFill, {
      rect: pa, xScale, yScale,
      numeric: this._plotFillNumeric(),
      range: { x: [xD.min, xD.max], y: [yD.min, yD.max] },
    });
    if (!fill) return;
    const group = svgEl('g', { 'clip-path': `url(#${clipId})` }, svg);
    let paint;
    if (fill.line) {
      const id = `plot-fill-${this._uid}`;
      const grad = svgEl('linearGradient', {
        id, gradientUnits: 'userSpaceOnUse', spreadMethod: 'pad',
        x1: fill.line.x1, y1: fill.line.y1, x2: fill.line.x2, y2: fill.line.y2,
      }, defs);
      fill.stops.forEach((st) => svgEl('stop', { offset: st.offset, 'stop-color': this._color(st.color) }, grad));
      paint = `url(#${id})`;
    } else {
      paint = this._color(fill.color);
    }
    svgEl('rect', {
      x: pa.x, y: pa.y, width: pa.w, height: pa.h, fill: paint,
      'data-part': 'plot-fill', 'pointer-events': 'none',
    }, group);
  }

  /** @private */
  _drawRefArea(parent, area, idx, xScale, yScale, pa) {
    let x, y, w, rh;
    // On a log axis an area is clipped to its positive part (or skipped).
    const axis = area.dir === 'y' ? 'y' : 'x';
    if (!this._isDrawable(area.max, axis)) return;
    const tick = axis === 'y' ? this._yTick : this._xTick;
    const lo = this._isDrawable(area.min, axis) ? area.min : this._axisEdgeMin(axis, tick);
    if (area.dir === 'y') {
      x = pa.x; w = pa.w;
      y = yScale(area.max);
      rh = yScale(lo) - y;
    } else {
      y = pa.y; rh = pa.h;
      x = xScale(lo);
      w = xScale(area.max) - x;
    }
    // Background fill
    svgEl('rect', { x, y, width: w, height: rh, fill: this._color(area.color) }, parent);
    // Pattern overlay
    if (area.pattern) {
      svgEl('rect', { x, y, width: w, height: rh, fill: `url(#area-pat-${this._uid}-${idx})` }, parent);
    }
    // Hit area
    svgEl('rect', {
      x, y, width: w, height: rh, fill: 'transparent',
      'data-ref': 'area',
      'data-ref-label': area.label || 'Bereich',
      'data-ref-value': `${area.dir === 'y' ? 'Y' : 'X'  }: ${  area.min  } – ${  area.max}`,
      style: 'cursor:pointer'
    }, parent);
  }

  // ── Legend ────────────────────────────────────────────────────────

  /**
   * Collect ALL legend labels — including hidden series — so that the
   * measured width stays stable when the user toggles visibility.
   * Subclasses can override for chart-type-specific logic.
   * @returns {string[]}
   */
  _getAllLegendLabels() {
    const labels = [];
    // series (scatter, xy-plot)
    // `name: ''` marks a helper line without a legend entry.
    (this.config.series || []).forEach(s => {
      if (s.name !== '') labels.push(s.name || 'Series');
    });
    // groups (boxplot, bar)
    (this.config.groups || []).forEach((g, i) => {
      labels.push(g.name || `Group ${i + 1}`);
    });
    // If no series/groups found, fall back to _getLegendItems() which is
    // chart-type-aware (histogram, probability-plot, pareto, etc.)
    if (labels.length === 0) {
      this._getLegendItems().forEach(item => {
        if (item.label) labels.push(item.label);
      });
    }
    // ref lines + ref areas
    this._allRefLines().forEach(l => {
      labels.push(l.label || (l.dir === 'h' ? 'Y=' : 'X=') + l.value);
    });
    this._allRefAreas().forEach(a => {
      labels.push(a.label || this._refAreaDefaultLabel());
    });
    return labels;
  }

  /**
   * Measure the pixel width needed for the legend using an offscreen
   * Canvas context (works even when the SVG is not yet laid out).
   * Uses ALL labels (incl. hidden series) for stable width.
   * @returns {number} Required legend width (icon + gap + text)
   */
  _measureLegendWidth() {
    const labels = this._getAllLegendLabels();
    if (labels.length === 0) return LEGEND_WIDTH;

    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = `${this._legendFontSize()}px ${FONT_MAIN}`;

    let maxW = 0;
    for (const label of labels) {
      const w = ctx.measureText(label).width;
      if (w > maxW) maxW = w;
    }

    // icon (14px) + gap (6px) + text + small padding
    return Math.max(LEGEND_WIDTH, Math.ceil(maxW) + 26);
  }

  /**
   * Horizontal centre of the title: over the plot area while the title fits
   * into the image there, else over the whole image (a long title next to a
   * wide left margin or legend would otherwise be cut off on one side).
   * @protected
   * @param {{x: number, w: number}} pa - plot area
   * @param {{w: number}} size - image size
   * @returns {number}
   */
  _titleX(pa, size) {
    const plotCentre = pa.x + pa.w / 2;
    const ctx = document.createElement('canvas').getContext('2d');
    const fs = this._titleSize();
    ctx.font = `700 ${fs}px ${FONT_MAIN}`;
    const half = ctx.measureText(String(this.config.title)).width / 2;
    const fits = plotCentre - half >= 0 && plotCentre + half <= size.w;
    return fits ? plotCentre : size.w / 2;
  }

  /**
   * Legend font size in px (`config.legendSize`, default 11).
   * @protected
   * @returns {number}
   */
  _legendFontSize() {
    const v = Number(this.config.legendSize);
    return Number.isFinite(v) && v > 0 ? v : 11;
  }

  /**
   * Default label of an unlabelled reference area, translated.
   * @protected
   * @returns {string}
   */
  _refAreaDefaultLabel() {
    const key = 'chart.editor.refAreaDefault';
    const val = this.context?.i18n?.t(key);
    return val && val !== key ? val : 'Bereich';
  }

  /**
   * All legend entries in display order: the chart type's items, then the
   * reference lines, then the reference areas, rearranged by
   * `config.legendOrder` (list of entry keys). Entries the order does not
   * name follow at the end in their default order.
   *
   * Keys: a module-given `key` on an item, line or area (a stable series key
   * with its kind prefix, e.g. `s:r1`, `l:ucl`, `a:zone`; such an entry is
   * marked `keyed`), else the label key: `s:<label>` for items (`<kind>:<label>`
   * for an item that states its `kind`, e.g. `f:` for fills), `l:<label>`
   * for reference lines (`l:Y=` / `l:X=` when unlabelled, so the key does not
   * depend on a recalculated value), `a:<label>` for reference areas (`a:`
   * alone when unlabelled, so the key does not depend on the UI language).
   * Repeated keys get a `#n` suffix. `legacyKeys` lists the other forms the
   * entry answers to: the keys a keyed item states itself in its own
   * `legacyKeys` (keys an older version gave it, e.g. `s:A` for `s:level:A`),
   * the label key (a keyed item uses its key's kind) and, for an unlabelled
   * line, the key older versions stored (`l:Y=<value>`).
   *
   * `storedKey` is the key the entry is looked up under in `legendOrder` and
   * `legendHidden`: its own, a legacy key, or the stored key it took over
   * after a change outside the editor (see legend-keys.js).
   * @protected
   * @returns {Array<Object>} legend items, each with a `key`, a `storedKey`
   *   and its `source` (its key when keyed, else the line or area, else
   *   position and number of the items)
   */
  _legendEntries() {
    /** Label keys (today's key without a module key) and value keys (older versions' key of an unlabelled line). */
    const labelKeys = [];
    const valueKeys = [];
    const entries = this._getLegendItems().map((it, i, all) => {
      const keyed = it.key != null;
      // Kind of the label key: a keyed item's own, else the item's `kind` (e.g. 'f' for fills), else 's'.
      const kind = keyed && it.key.includes(':') ? kindOf(it.key) : `${it.kind || 's'}:`;
      const labelKey = `${kind}${it.label}`;
      labelKeys.push(labelKey);
      valueKeys.push(labelKey);
      return { ...it, key: keyed ? it.key : labelKey, ...(keyed && { keyed: true }), source: `${i}/${all.length}` };
    });
    this._allRefLines().forEach((l) => {
      const label = l.label || (l.dir === 'h' ? 'Y=' : 'X=') + l.value;
      const labelKey = l.label ? `l:${label}` : `l:${l.dir === 'h' ? 'Y=' : 'X='}`;
      labelKeys.push(labelKey);
      valueKeys.push(`l:${label}`);
      entries.push({
        type: 'line', color: this._color(l.color), dash: l.dash, width: l.width,
        label, key: l.key ?? labelKey, ...(l.key != null && { keyed: true }), source: l,
      });
    });
    this._allRefAreas().forEach((a) => {
      const label = a.label || this._refAreaDefaultLabel();
      const labelKey = `a:${a.label || ''}`;
      labelKeys.push(labelKey);
      valueKeys.push(labelKey);
      entries.push({ type: 'rect', color: this._color(a.color), label, key: a.key ?? labelKey, ...(a.key != null && { keyed: true }), source: a });
    });
    const suffix = (keys) => {
      const seen = new Map();
      return keys.map((k) => {
        const n = seen.get(k) || 0;
        seen.set(k, n + 1);
        return n > 0 ? `${k}#${n + 1}` : k;
      });
    };
    const keys = suffix(entries.map((e) => e.key));
    const byLabel = suffix(labelKeys);
    const byValue = suffix(valueKeys);
    entries.forEach((e, i) => {
      e.key = keys[i];
      // A keyed entry is the same entry across renames and reorders: its key identifies it.
      if (e.keyed) e.source = e.key;
      // The item's own legacy keys (keys an older version gave it) first, then its label keys.
      const own = e.keyed && Array.isArray(e.legacyKeys) ? e.legacyKeys : [];
      delete e.legacyKeys;
      const legacy = [...new Set([...own, byLabel[i], byValue[i]])].filter((k) => k !== keys[i]);
      if (legacy.length) e.legacyKeys = legacy;
    });
    const order = Array.isArray(this.config.legendOrder) ? this.config.legendOrder : [];
    const hidden = Array.isArray(this.config.legendHidden) ? this.config.legendHidden : [];
    const stored = matchStoredKeys(entries, order, hidden);
    entries.forEach((e, i) => { e.storedKey = stored[i]; });
    if (!order.length) return entries;
    const rank = (e, i) => {
      const idx = order.indexOf(e.storedKey);
      return idx >= 0 ? idx : order.length + i;
    };
    return entries
      .map((e, i) => ({ e, r: rank(e, i) }))
      .sort((x, y) => x.r - y.r)
      .map(x => x.e);
  }

  /**
   * Keys without a module key come from the labels: after an edit that gives
   * an entry another key (renamed, other value, an equal label deleted),
   * `legendOrder` and `legendHidden` get the new one. A keyed entry still
   * stored under an old label key gets its module key. Compares with the
   * last render (entries by `source`, the key for keyed ones).
   * @private
   */
  _followLegendKeys() {
    const now = new Map(this._legendEntries().map((e) => [e.source, e.key]));
    // The last render's keys are the stored ones the entries stood for.
    const renamed = new Map();
    for (const [source, key] of this._legendKeys || []) {
      const next = now.get(source);
      if (next !== undefined && next !== key) renamed.set(key, next);
    }
    if (!renamed.size) return;
    const taken = new Set(renamed.values());
    for (const prop of ['legendOrder', 'legendHidden']) {
      const keys = this.config[prop];
      if (!Array.isArray(keys) || !keys.some((k) => renamed.has(k))) continue;
      this.config[prop] = keys.filter((k) => renamed.has(k) || !taken.has(k)).map((k) => renamed.get(k) ?? k);
      this._onLabelEdit?.(prop, this.config[prop]);
    }
  }

  /** @private */
  _drawLegend(svg, pa, size, textColor) {
    // Entries the editor's eye left out (config.legendHidden) are not drawn;
    // the legend width still counts them, like hidden series.
    const hidden = Array.isArray(this.config.legendHidden) ? this.config.legendHidden : [];
    const items = this._legendEntries().filter(e => !hidden.includes(e.storedKey));

    const lx = pa.x + pa.w + 12 + (this._xExpReserve || 0);
    const ly = pa.y + 4;
    const fs = this._legendFontSize();
    // Row height grows with the font; 22 px is the height at the default 11 px.
    const lineH = Math.max(22, Math.round(fs * 2));

    items.forEach((item, i) => {
      const y = ly + i * lineH;
      if (item.type === 'marker') {
        drawMarker(svg, item.symbol || 'circle', lx + 6, y + 7, 5,
          this._color(item.color), this._color(item.stroke || 'rgba(255,255,255,1)'),
          item.strokeWidth !== undefined ? item.strokeWidth : 1.5, {});
      } else if (item.type === 'line') {
        const lineAttrs = {
          x1: lx, y1: y + 7, x2: lx + 14, y2: y + 7,
          stroke: this._color(item.color), 'stroke-width': item.width || 1.5
        };
        const da = dashArray(item.dash, item.width);
        if (da !== 'none') lineAttrs['stroke-dasharray'] = da;
        svgEl('line', lineAttrs, svg);
      } else {
        svgEl('rect', { x: lx, y: y + 1, width: 14, height: 12, fill: this._color(item.color), rx: 2 }, svg);
        // Optional pattern overlay: id of a <pattern> already defined in this svg.
        if (item.patternId) {
          svgEl('rect', { x: lx, y: y + 1, width: 14, height: 12, fill: `url(#${item.patternId})`, rx: 2, 'data-legend-pattern': '' }, svg);
        }
      }
      svgText(item.label, {
        // Vertically centred on the icon (centre at y + 7).
        x: lx + 20, y: y + 7 + Math.round(fs * 0.36),
        'font-size': `${fs}px`, fill: textColor,
        'font-family': FONT_MAIN,
        'data-legend-item': ''
      }, svg);
    });
  }

  // ── Export ────────────────────────────────────────────────────────

  /**
   * Download name without extension: `config.fileName` if set, else the
   * sanitised title.
   * @protected
   * @returns {string}
   */
  _getFileName() {
    if (this.config.fileName) return this.config.fileName;
    return (this.config.title || 'chart').replace(/[^a-zA-Z0-9_\-äöüÄÖÜß]/g, '_');
  }

  /**
   * Export chart as PNG (2× resolution).
   */
  /**
   * The export size: the editor's fixed sides (also when they apply to the
   * export only), auto sides from the measured screen size.
   * @protected
   * @returns {{ w: number, h: number }}
   */
  _exportSize() {
    const cfg = this.config || {};
    const rect = this._svgWrap ? this._svgWrap.getBoundingClientRect() : { width: 0, height: 0 };
    return {
      w: normalizeChartSize(cfg.chartWidth) ?? Math.round(rect.width),
      h: normalizeChartSize(cfg.chartHeight) ?? Math.round(rect.height),
    };
  }

  /**
   * Run `fn` (size read + serialization) at the export size. With an
   * export-only size the chart renders at that size for the duration of `fn`
   * and back at its screen size afterwards; the screen layout stays as is.
   * @protected
   * @template T
   * @param {function(): T} fn - must be synchronous
   * @returns {T}
   */
  _withExportSize(fn) {
    const cfg = this.config || {};
    const hasSide = normalizeChartSize(cfg.chartWidth) !== null || normalizeChartSize(cfg.chartHeight) !== null;
    if (!cfg.sizeExportOnly || !hasSide) return fn();
    this._sizeOverride = this._exportSize();
    try {
      this.render();
      return fn();
    } finally {
      this._sizeOverride = null;
      this.render();
    }
  }

  async exportPNG() {
    const { size, svgData } = this._withExportSize(() => ({
      size: this._getSize(),
      svgData: new XMLSerializer().serializeToString(this._svg),
    }));
    const canvas = document.createElement('canvas');
    const scale = 2;
    canvas.width = size.w * scale;
    canvas.height = size.h * scale;
    const ctx = canvas.getContext('2d');

    // Background
    const bgColor = this.config.bgColor
      ? resolveColor(this.config.bgColor)
      : getComputedStyle(document.documentElement).getPropertyValue('--color-bg-primary').trim() || '#ffffff';
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const img = new Image();
    return new Promise((resolve) => {
      img.onload = () => {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const a = document.createElement('a');
        a.download = `${this._getFileName()  }.png`;
        a.href = canvas.toDataURL('image/png');
        a.click();
        resolve();
      };
      img.src = `data:image/svg+xml;base64,${  btoa(unescape(encodeURIComponent(svgData)))}`;
    });
  }

  /**
   * Export chart as SVG file.
   */
  async exportSVG() {
    const svgData = this.toSVGString();
    const blob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
    const a = document.createElement('a');
    a.download = `${this._getFileName()  }.svg`;
    a.href = URL.createObjectURL(blob);
    a.click();
    URL.revokeObjectURL(a.href);
  }

  /**
   * The chart as SVG text: background rect in front, hit areas removed.
   * @returns {string}
   */
  toSVGString() {
    const clone = this._withExportSize(() => this._svg.cloneNode(true));
    // Add background rect
    const bgColor = this.config.bgColor
      ? resolveColor(this.config.bgColor)
      : getComputedStyle(document.documentElement).getPropertyValue('--color-bg-primary').trim() || '#ffffff';
    const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bg.setAttribute('width', '100%');
    bg.setAttribute('height', '100%');
    bg.setAttribute('fill', bgColor);
    clone.insertBefore(bg, clone.firstChild);
    // Remove hit-area elements
    clone.querySelectorAll('[data-ref]').forEach((el) => {
      if (el.getAttribute('stroke') === 'transparent' || el.getAttribute('fill') === 'transparent') {
        el.remove();
      }
    });
    return new XMLSerializer().serializeToString(clone);
  }

  // ── Data Export (CSV / XLSX) ──────────────────────────────────────

  /**
   * Extract chart data as { headers: string[], rows: any[][] }.
   * Handles scatter (series with x/y), histogram (raw data), and pareto (items).
   * Subclasses may override for custom data layouts.
   * @returns {{ headers: string[], rows: any[][] }}
   */
  _getExportData() {
    const cfg = this.config;

    // ── Scatter / multi-series (x, y arrays) ──
    if (Array.isArray(cfg.series) && cfg.series.length > 0) {
      const series = cfg.series.filter(s => s.visible !== false);
      // Build interleaved columns: Series1 X, Series1 Y, Series2 X, …
      const headers = [];
      series.forEach(s => {
        const name = s.name || 'Series';
        headers.push(`${name  } X`, `${name  } Y`);
      });
      const maxLen = Math.max(0, ...series.map(s => Math.max(s.x?.length || 0, s.y?.length || 0)));
      const rows = [];
      for (let i = 0; i < maxLen; i++) {
        const row = [];
        series.forEach(s => {
          row.push(s.x?.[i] ?? null, s.y?.[i] ?? null);
        });
        rows.push(row);
      }
      return { headers, rows };
    }

    // ── Histogram (flat data array) ──
    if (Array.isArray(cfg.data) && cfg.data.length > 0) {
      const label = cfg.xLabel || cfg.title || 'Value';
      return {
        headers: [label],
        rows: cfg.data.map(v => [v]),
      };
    }

    // ── Pareto (items with name/value) ──
    if (Array.isArray(cfg.items) && cfg.items.length > 0) {
      return {
        headers: ['Category', 'Value'],
        rows: cfg.items.map(item => [item.name, item.value]),
      };
    }

    return { headers: [], rows: [] };
  }

  /**
   * Export chart data as CSV file download — same text as every other CSV
   * export (`writeCsv` in core/exporter.js: `sep=;`, quoted texts, numbers
   * in the chart's language, BOM).
   * @param {object} [io] download functions (tests)
   */
  exportCSV(io) {
    const { headers, rows } = this._getExportData();
    if (headers.length === 0) return;
    writeCsv([headers, ...rows], `${this._getFileName()}.csv`, this.locale, io);
  }

  /**
   * Export chart data as XLSX file download, one sheet "Data" (`writeWorkbook`
   * in core/exporter.js). SheetJS loads only when there is data.
   * @param {object} [io] download functions (tests)
   * @returns {Promise<void>}
   */
  async exportXLSX(io) {
    const { headers, rows } = this._getExportData();
    if (headers.length === 0) return;
    await writeWorkbook({ Data: [headers, ...rows] }, `${this._getFileName()}.xlsx`, io);
  }

  // ── Popout ──────────────────────────────────────────────────────

  /**
   * Open or close the editor panel (only ever shown inside the popout).
   * @private
   * @param {boolean} open
   */
  _setEditorOpen(open) {
    this._editorOpen = open;
    this._editorPanel.classList.toggle('dmike-chart-editor--open', open);
    if (open) this._buildEditor();
    // Re-render after CSS transition (320ms)
    setTimeout(() => this.render(), 340);
    if (typeof this.config.onEditorToggle === 'function') {
      this.config.onEditorToggle(open, this._editorInner);
    }
  }

  /**
   * Open the chart in the maximized popout window.
   * @private
   * @param {Object} [options]
   * @param {boolean} [options.withEditor=false] - Open the editor panel right away
   */
  _openPopout({ withEditor = false } = {}) {
    if (!this._svg) return;
    if (this._popoutOpen) return;
    this._popoutOpen = true;

    // ── Save originals ──
    const origSvg = this._svg;
    const origWrap = this._svgWrap;
    const origUid = this.__uid;

    // ── Overlay ──
    const overlay = document.createElement('div');
    overlay.className = 'dmike-chart-popout-overlay';

    const win = document.createElement('div');
    // The maximized window sizes itself (viewport-relative) and carries the
    // resize handle; the chart below just fills it. See the
    // `--maximized` rule in chart.css — no inline sizing here, or the
    // render box and the shell fight each other and the chart gets clipped.
    win.className = 'dmike-chart-popout dmike-chart-popout--maximized';

    // ── Title bar ──
    const titleBar = document.createElement('div');
    titleBar.className = 'dmike-chart-popout-titlebar';
    const titleText = document.createElement('span');
    titleText.textContent = this.config.title || 'Chart';
    const closeBtn = document.createElement('button');
    closeBtn.className = 'dmike-chart-popout-close';
    closeBtn.replaceChildren(icon('action.close'));
    titleBar.appendChild(titleText);
    titleBar.appendChild(closeBtn);
    win.appendChild(titleBar);

    // ── Body — mirrors chart-card structure ──
    const body = document.createElement('div');
    body.className = 'dmike-chart-popout-body';

    const card = document.createElement('div');
    card.className = 'dmike-chart-card';
    // No inline sizing: the card fills the window's body (base .dmike-chart-card
    // is width/height 100%), so the ResizeObserver below re-renders the chart
    // whenever the user drags the window's resize corner.

    const wrap = document.createElement('div');
    wrap.className = 'dmike-chart-wrap';

    const svgWrap = document.createElement('div');
    svgWrap.className = 'dmike-chart-svg-wrap';

    const popSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    popSvg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    svgWrap.appendChild(popSvg);

    // Move tooltip, zoom-rect + crosshair into popout
    svgWrap.appendChild(this._tooltip);
    svgWrap.appendChild(this._zoomRect);
    svgWrap.appendChild(this._crosshair);

    wrap.appendChild(svgWrap);

    // Modebar inside popout (no nested popout button)
    const popModebar = createModebar({
      onZoom: () => { this._interactionMode = 'zoom'; svgWrap.style.cursor = 'crosshair'; },
      onPan: () => { this._interactionMode = 'pan'; svgWrap.style.cursor = 'grab'; },
      onReset: () => { this._viewState = null; this.render(); },
      onExportPNG: () => this.exportPNG(),
      onExportSVG: () => this.exportSVG(),
      onExportCSV: () => this.exportCSV(),
      onExportXLSX: () => this.exportXLSX(),
      onEditorToggle: (open) => this._setEditorOpen(open),
    });
    popModebar.setMode(this._interactionMode);
    wrap.appendChild(popModebar.el);

    // Move editor panel into popout
    card.appendChild(wrap);
    card.appendChild(this._editorPanel);
    body.appendChild(card);
    win.appendChild(body);
    overlay.appendChild(win);
    document.body.appendChild(overlay);

    // ── Remove mouse handlers from original svgWrap ──
    origWrap.removeEventListener('mousemove', this._mouseMoveHandler);
    origWrap.removeEventListener('mouseleave', this._mouseLeaveHandler);
    origWrap.removeEventListener('wheel', this._wheelHandler);
    origWrap.removeEventListener('mousedown', this._mouseDownHandler);

    // ── Swap rendering target ──
    this.__uid = `${origUid  }-pop`;
    this._svg = popSvg;
    this._svgWrap = svgWrap;

    // Add mouse handlers to popout svgWrap
    svgWrap.addEventListener('mousemove', this._mouseMoveHandler);
    svgWrap.addEventListener('mouseleave', this._mouseLeaveHandler);
    svgWrap.addEventListener('wheel', this._wheelHandler, { passive: false });
    svgWrap.addEventListener('mousedown', this._mouseDownHandler);

    // ── ResizeObserver ──
    const ro = new ResizeObserver(debounce(() => this.render(), 80));
    ro.observe(svgWrap);

    this._viewState = null;
    if (withEditor) {
      popModebar.setEditorOpen(true);
      this._setEditorOpen(true);
    }
    // The popout hangs on <body>, outside the locked module area of a completed
    // project; the panel locks itself for as long as it is out here.
    const readOnly = isReadOnly(overlay);
    if (readOnly) setReadonlyLock(this._editorPanel, true);
    requestAnimationFrame(() => this.render());

    // ── Drag title bar ──
    let dragX = 0, dragY = 0, isDragging = false;
    const onDragStart = (e) => {
      if (closeBtn.contains(e.target)) return;
      isDragging = true;
      dragX = e.clientX - win.offsetLeft;
      dragY = e.clientY - win.offsetTop;
      win.style.transition = 'none';
    };
    const onDragMove = (e) => {
      if (!isDragging) return;
      win.style.left = `${e.clientX - dragX  }px`;
      win.style.top = `${e.clientY - dragY  }px`;
    };
    const onDragEnd = () => { isDragging = false; win.style.transition = ''; };
    titleBar.addEventListener('mousedown', onDragStart);
    window.addEventListener('mousemove', onDragMove);
    window.addEventListener('mouseup', onDragEnd);

    // ── Close ──
    const onKeyDown = (e) => { if (e.key === 'Escape') close(); };
    const close = () => {
      // Remove handlers from popout
      svgWrap.removeEventListener('mousemove', this._mouseMoveHandler);
      svgWrap.removeEventListener('mouseleave', this._mouseLeaveHandler);
      svgWrap.removeEventListener('wheel', this._wheelHandler);
      svgWrap.removeEventListener('mousedown', this._mouseDownHandler);

      // Restore originals
      this.__uid = origUid;
      this._svg = origSvg;
      this._svgWrap = origWrap;

      // Move tooltip, zoom-rect + crosshair back
      origWrap.appendChild(this._tooltip);
      origWrap.appendChild(this._zoomRect);
      origWrap.appendChild(this._crosshair);

      // Move editor panel back (the module area locks it there) and close it
      if (readOnly) setReadonlyLock(this._editorPanel, false);
      this._card.appendChild(this._editorPanel);
      if (this._editorOpen) {
        this._editorOpen = false;
        this._editorPanel.classList.remove('dmike-chart-editor--open');
        this._modebarInstance.setEditorOpen(false);
      }

      // Re-add handlers to original
      origWrap.addEventListener('mousemove', this._mouseMoveHandler);
      origWrap.addEventListener('mouseleave', this._mouseLeaveHandler);
      origWrap.addEventListener('wheel', this._wheelHandler, { passive: false });
      origWrap.addEventListener('mousedown', this._mouseDownHandler);

      // Cleanup
      ro.disconnect();
      popModebar.destroy();
      window.removeEventListener('mousemove', onDragMove);
      window.removeEventListener('mouseup', onDragEnd);
      window.removeEventListener('keydown', onKeyDown);
      overlay.remove();

      this._popoutOpen = false;
      this._viewState = null;
      this.render();
    };

    closeBtn.addEventListener('click', close);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    window.addEventListener('keydown', onKeyDown);
  }

  // ── Update / Destroy ─────────────────────────────────────────────

  /**
   * Replace the half-drawn SVG with the i18n'd render-error placeholder.
   * @private
   * @param {Error} err
   */
  _showRenderError(err) {
    console.error(`${this.constructor.name}.render() failed`, err);
    this._svg?.replaceChildren();
    if (!this._renderErrorEl) {
      this._renderErrorEl = document.createElement('p');
      this._renderErrorEl.className = 'chart-render-error';
      this._renderErrorEl.textContent = this.context.i18n?.t('chart.renderError') ?? 'chart.renderError';
    }
    this._svgWrap?.append(this._renderErrorEl);
  }

  /**
   * Rebuild the editor panel from the current config, only while it is open.
   * Call after `update()` replaced config objects the editor rows close over
   * (series, reference lines), so later edits reach the new objects. An open
   * series style picker is reopened on the same series, tab and focus.
   */
  refreshEditor() {
    if (!this._editorOpen) return;
    // Der Neuaufbau ersetzt die Bedienelemente; der Fokus (samt Cursor) wandert auf das entsprechende neue.
    const FOCUSABLE = 'input, select, textarea, button';
    const inner = this._editorInner;
    const active = document.activeElement;
    const index = active && inner.contains(active) ? [...inner.querySelectorAll(FOCUSABLE)].indexOf(active) : -1;
    const label = (el) => (el.closest('label') ?? el.parentElement)?.textContent?.trim() ?? '';
    const was = index >= 0 ? { tag: active.tagName, type: active.type, label: label(active) } : null;
    const caret = index >= 0 && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd] : null;
    // An open series style picker survives the rebuild (a module replot must not close it under the user).
    const picker = this._captureSeriesPicker();
    this._buildEditor();
    if (picker) this._reopenSeriesPicker(picker);
    const next = index >= 0 ? inner.querySelectorAll(FOCUSABLE)[index] : null;
    // Erscheint vor dem Feld eine Zeile, trifft der Index ein anderes Feld: dann lieber keinen Fokus setzen.
    if (!next || next.tagName !== was.tag || next.type !== was.type || label(next) !== was.label) return;
    next.focus({ preventScroll: true });
    if (caret && typeof next.setSelectionRange === 'function') { try { next.setSelectionRange(...caret); } catch { /* Feldart ohne Auswahl */ } }
  }

  /**
   * Merge new config values and re-render. Tooltip and crosshair show the old
   * values, so they disappear until the pointer moves again.
   * @param {Object} configPatch
   */
  update(configPatch) {
    this._tooltip.classList.remove('visible');
    this._crosshair.style.display = 'none';
    Object.assign(this.config, configPatch);
    this.render();
  }

  /**
   * Clean up: disconnect ResizeObserver, remove DOM, release references.
   */
  destroy() {
    this._plotFillRow?.detach();
    this._plotFillRow = null;
    this._legendGesture?.();
    this._legendGesture = null;
    this._closeSeriesPicker();
    this._editorPress.destroy();
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    if (this._modebarInstance) {
      this._modebarInstance.destroy();
      this._modebarInstance = null;
    }
    this._svgWrap.removeEventListener('mousemove', this._mouseMoveHandler);
    this._svgWrap.removeEventListener('mouseleave', this._mouseLeaveHandler);
    this._svgWrap.removeEventListener('wheel', this._wheelHandler);
    this._svgWrap.removeEventListener('mousedown', this._mouseDownHandler);
    window.removeEventListener('mousemove', this._globalMoveHandler);
    window.removeEventListener('mouseup', this._globalUpHandler);

    const root = this._card || this._wrap;
    if (root && root.parentNode) {
      root.parentNode.removeChild(root);
    }
    this._svg = null;
    this._wrap = null;
    this._svgWrap = null;
  }

  // ── Abstract Methods ─────────────────────────────────────────────
  // Subclasses MUST implement these.

  /**
   * Return the data extent for auto-scaling.
   * @abstract
   * @returns {{ xMin: number, xMax: number, yMin: number, yMax: number }}
   */
  _getDataExtent() {
    return { xMin: 0, xMax: 1, yMin: 0, yMax: 1 };
  }

  /**
   * Render chart-type-specific content.
   * @abstract
   */
  _renderData(svg, plotGroup, xScale, yScale, xTick, yTick, plotArea, defs) {} // eslint-disable-line no-unused-vars

  /**
   * Draw chart-type content below reference areas, grid lines and reference
   * lines (clipped to the plot area). Default: nothing.
   * @param {SVGGElement} group - clipped group to draw into
   * @param {function(number): number} xScale
   * @param {function(number): number} yScale
   * @param {{x: number, y: number, w: number, h: number}} plotArea
   * @param {SVGDefsElement} defs
   */
  _renderUnderlay(group, xScale, yScale, plotArea, defs) {} // eslint-disable-line no-unused-vars

  /**
   * Attributes of a grid line. Chart types that draw a filled surface below
   * the grid override this to keep the grid subtle.
   * @param {string} gridColor  resolved grid colour of the theme
   * @returns {Object<string, string|number>}
   * @protected
   */
  _gridLineAttrs(gridColor) {
    return { stroke: gridColor, 'stroke-width': 1 };
  }

  /**
   * Return legend items.
   * @abstract
   * @returns {Array}
   */
  _getLegendItems() {
    return [];
  }

  /**
   * Find data points near the mouse for tooltips.
   * @abstract
   * @returns {Array<{ html: string, px: number, py: number, color: string }>}
   */
  _findNearby(dataX, dataY, proximityPx) { // eslint-disable-line no-unused-vars
    return [];
  }
}

// Unique ID counter for clip paths
let _uidCounter = 0;
Object.defineProperty(ChartBase.prototype, '_uid', {
  get() {
    if (!this.__uid) this.__uid = ++_uidCounter;
    return this.__uid;
  }
});
