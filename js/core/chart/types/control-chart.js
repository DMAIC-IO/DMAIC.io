/**
 * control-chart.js — SPC control chart type for the D.Mike chart framework.
 * Renders a single subchart (I, MR, X̄, R, or S) with:
 * - Zone bands (A/B/C)
 * - Control lines (CL, UCL, LCL)
 * - Data line with points
 * - Violation markers (enlarged + ring)
 * - Optional phase divider (baseline | monitoring)
 */

import ChartBase from '../chart-base.js';
import { h } from '../../dom.js';
import { svgEl, resolveColor, formatNum, drawMarker, sampleLabels } from '../chart-core.js';
import { ellipsizeLabel } from './bar.js';

/** Font size and height (px) of the stage names above the plot. */
const STAGE_NAME_SIZE = 12;
const STAGE_NAME_ROOM = 14;

/** SPC control chart: one subchart (I, MR, X̄, R or S) with zone bands, control lines and the data line. */
export default class ControlChartType extends ChartBase {
  /** Chart-level settings the editor writes (persisted for module charts). */
  static editorKeys = [...ChartBase.editorKeys, 'pointColor', 'pointStroke', 'pointSize', 'pointStrokeWidth', 'pointSymbol'];

  /**
   * @param {HTMLElement} container
   * @param {Object} config
   * @param {Object} context
   */
  constructor(container, config, context) {
    const defaults = {
      /** @type {(number|null)[]} */
      values: [],
      /** Center line */
      cl: 0,
      /** Upper control limit */
      ucl: 0,
      /** Lower control limit */
      lcl: 0,
      /** Estimated sigma */
      sigma: 0,
      /** Label per point (e.g. a date), shown on the x axis instead of the
       *  sample number and in the tooltip; empty = sample numbers. */
      labels: [],
      /** Sample number before values[0]; a window over the last N points
       *  sets it so the x axis and tooltips keep the real sample numbers. */
      xOffset: 0,
      /** Set of indices that are violations */
      violationIndices: new Set(),
      /** Set of indices marked excluded by the user (Phase-I exclusion) */
      excludedIndices: new Set(),
      /** Color for excluded points */
      excludedColor: 'var(--color-text-tertiary)',
      /** Index marking end of baseline (null = no divider) */
      baselineEnd: null,
      /** Optional list of stage boundary indices for multi-stage charts */
      stageBoundaries: null,
      /** Name per stage (one more than the boundaries); empty = no names */
      stageNames: [],
      /** Show zone bands */
      showZones: true,
      /** Zone colors */
      zoneAColor: 'rgba(239,68,68,0.06)',
      zoneBColor: 'rgba(234,179,8,0.06)',
      zoneCColor: 'rgba(34,197,94,0.06)',
      /** Line/point colors */
      lineColor: 'var(--color-accent)',
      pointColor: 'var(--color-accent)',
      violationColor: 'var(--color-error)',
      clColor: 'var(--color-success)',
      uclColor: 'var(--color-error)',
      lclColor: 'var(--color-error)',
      phaseColor: 'var(--color-warning)',
      /** Upper / lower specification limits (null = not shown) */
      usl: null,
      lsl: null,
      uslColor: 'var(--color-warning)',
      lslColor: 'var(--color-warning)',
      /** Point radius */
      pointRadius: 3,
      violationRadius: 5,
      /** Point marker styling (applies to non-violation, in-spec points) */
      pointSymbol: 'circle',
      pointSize: 6,             // diameter (px); overrides pointRadius when set
      pointStroke: null,        // null = no border
      pointStrokeWidth: 0,
    };
    super(container, Object.assign(defaults, config), context);
  }

  /**
   * The stages with a name: first and last point (0-based, end exclusive).
   * @private
   * @returns {Array<{ name: string, start: number, end: number }>}
   */
  _namedStages() {
    const { stageNames, stageBoundaries, values } = this.config;
    if (!stageNames?.length) return [];
    const bounds = [0, ...(stageBoundaries || []), values.length];
    return stageNames
      .map((name, i) => ({ name, start: bounds[i], end: bounds[i + 1] }))
      .filter((s) => s.name && s.end > s.start);
  }

  /** @override Room for the stage names. */
  _getTopGutter() {
    return this._namedStages().length ? STAGE_NAME_ROOM : 0;
  }

  /** @override The labels of the samples, when there are any. */
  _axisTickLabels(axis, tick) {
    const { labels, xOffset } = this.config;
    return axis === 'x' && labels?.length ? sampleLabels(labels, tick.ticks, xOffset) : super._axisTickLabels(axis, tick);
  }

  /** @override Labels carry no exponent. */
  _axisExpMarker(axis) {
    return axis === 'x' && this.config.labels?.length ? null : super._axisExpMarker(axis);
  }

  /**
   * The stage names above the plot, each centred over the visible part of its
   * stage and shortened to it.
   * @private
   */
  _drawStageNames(svg, xScale, plotArea) {
    const stages = this._namedStages();
    if (!stages.length) return;
    const { xOffset } = this.config;
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = `600 ${STAGE_NAME_SIZE}px ${getComputedStyle(this.container).fontFamily}`;
    for (const { name, start, end } of stages) {
      const x1 = Math.max(xScale(xOffset + start + 0.5), plotArea.x);
      const x2 = Math.min(xScale(xOffset + end + 0.5), plotArea.x + plotArea.w);
      const room = x2 - x1 - 6;
      if (room < STAGE_NAME_SIZE) continue;
      svgEl('text', {
        x: (x1 + x2) / 2, y: plotArea.y - 5, 'text-anchor': 'middle',
        'font-size': `${STAGE_NAME_SIZE}px`, 'font-weight': 600,
        fill: resolveColor('var(--color-text-secondary)'), 'data-part': 'stage-name',
      }, svg).textContent = ellipsizeLabel(name, room, (s) => ctx.measureText(s).width);
    }
  }

  // ── Abstract Implementation ────────────────────────────────────────

  /** @override */
  _getDataExtent() {
    const { values, ucl, lcl, cl, sigma, usl, lsl, xOffset } = this.config;
    const valid = values.filter(v => v !== null && v !== undefined);
    if (!valid.length) return { xMin: 0, xMax: 1, yMin: 0, yMax: 1 };

    const yVals = [...valid];
    const flat = (v) => Array.isArray(v) ? v : [v];
    const clArr = flat(cl);
    const sigmaArr = flat(sigma);
    flat(ucl).forEach(v => yVals.push(v));
    flat(lcl).forEach(v => yVals.push(v));
    clArr.forEach(c => yVals.push(c));
    // Pad ±3.2σ around the matching center line (same length when both arrays)
    for (let i = 0; i < Math.max(clArr.length, sigmaArr.length); i++) {
      const c = clArr[i] ?? clArr[0];
      const s = sigmaArr[i] ?? sigmaArr[0];
      yVals.push(c + 3.2 * s, c - 3.2 * s);
    }
    if (usl != null) yVals.push(usl);
    if (lsl != null) yVals.push(lsl);
    const yMin = Math.min(...yVals);
    const yMax = Math.max(...yVals);
    const pad = (yMax - yMin) * 0.05 || 1;

    return {
      xMin: xOffset + 0.5,
      xMax: xOffset + values.length + 0.5,
      yMin: yMin - pad,
      yMax: yMax + pad,
    };
  }

  /**
   * @override Without a negative value, limit or reference the quantity
   * (proportion, count, range) starts at 0; the ±3σ zones below 0 are not shown.
   */
  _yAxisFloor() {
    const refs = [
      ...this._allRefLines().filter((l) => l.dir === 'h').map((l) => l.value),
      ...this._allRefAreas().filter((a) => a.dir === 'y').map((a) => a.min),
    ];
    return [...this._axisExtentValues('y'), ...refs].some((v) => v < 0) ? null : 0;
  }

  /** @override */
  _sampleRange() {
    const { values, xOffset } = this.config;
    return values.length ? [xOffset + 1, xOffset + values.length] : null;
  }

  /** @override The zone letters stand at the right edge; the ring of a violation must not touch them. */
  _sampleEndRoom() {
    const { showZones, sigma } = this.config;
    return showZones && sigma > 0 ? 24 : super._sampleEndRoom();
  }

  /** @override The value axis may switch to log10. */
  _logAxes() {
    return { x: false, y: true };
  }

  /** @override Data values only (hint and linear fallback). */
  _axisValues(axis) {
    return axis === 'y' ? [...(this.config.values || [])] : null;
  }

  /** @override Data values plus control and specification limits. */
  _axisExtentValues(axis) {
    if (axis !== 'y') return null;
    const { values, ucl, lcl, cl, usl, lsl } = this.config;
    const flat = (v) => (Array.isArray(v) ? v : [v]);
    return [...(values || []), ...flat(ucl), ...flat(lcl), ...flat(cl), usl, lsl]
      .filter((v) => v != null);
  }

  /**
   * @override
   * plotGroup already has clip-path from ChartBase — no need to clip children.
   */
  _renderData(svg, plotGroup, xScale, yScale, xTick, yTick, plotArea, _defs) {
    const { values, cl, ucl, lcl, sigma, violationIndices, baselineEnd, showZones, xOffset } = this.config;
    if (!values.length) return;

    const variableLimits = Array.isArray(ucl) || Array.isArray(lcl) || Array.isArray(sigma);
    const sigmaScalar = !Array.isArray(sigma) ? sigma : 0;

    // ── Zone bands (only meaningful for constant σ) ──
    if (showZones && !variableLimits && sigma > 0) {
      const zones = [
        { from: cl + 2 * sigma, to: cl + 3 * sigma, color: this.config.zoneAColor },
        { from: cl + sigma, to: cl + 2 * sigma, color: this.config.zoneBColor },
        { from: cl, to: cl + sigma, color: this.config.zoneCColor },
        { from: cl - sigma, to: cl, color: this.config.zoneCColor },
        { from: cl - 2 * sigma, to: cl - sigma, color: this.config.zoneBColor },
        { from: cl - 3 * sigma, to: cl - 2 * sigma, color: this.config.zoneAColor },
      ];

      // On a log axis a zone is clipped to its positive part (or skipped).
      const zy = (v) => (this._isDrawable(v, 'y') ? yScale(v) : plotArea.y + plotArea.h);
      for (const z of zones) {
        if (!this._isDrawable(z.to, 'y')) continue;
        const y1 = Math.max(yScale(z.to), plotArea.y);
        const y2 = Math.min(zy(z.from), plotArea.y + plotArea.h);
        if (y2 > y1) {
          plotGroup.appendChild(svgEl('rect', {
            x: plotArea.x, y: y1, width: plotArea.w, height: y2 - y1,
            fill: z.color,
          }));
        }
      }
    }

    // ── σ grid lines (only for constant σ) ──
    if (!variableLimits && sigmaScalar > 0) {
      for (let m = -3; m <= 3; m++) {
        if (m === 0) continue;
        const y = yScale(cl + m * sigmaScalar);
        if (y >= plotArea.y && y <= plotArea.y + plotArea.h) {
          plotGroup.appendChild(svgEl('line', {
            x1: plotArea.x, y1: y, x2: plotArea.x + plotArea.w, y2: y,
            stroke: resolveColor('var(--color-border-secondary)'), 'stroke-width': 0.5,
            'stroke-dasharray': '3,3',
          }));
        }
      }
    }

    // ── Control lines (UCL, CL, LCL) ──
    if (Array.isArray(ucl)) {
      this._drawSteppedLine(plotGroup, xScale, yScale, ucl, this.config.uclColor, 'UCL', true, 'UCL');
    } else {
      this._drawControlLine(plotGroup, plotArea, yScale, ucl, this.config.uclColor, 'UCL', true, 'UCL');
    }
    if (Array.isArray(cl)) {
      this._drawSteppedLine(plotGroup, xScale, yScale, cl, this.config.clColor, 'CL', false, 'CL');
    } else {
      this._drawControlLine(plotGroup, plotArea, yScale, cl, this.config.clColor, 'CL', false, 'CL');
    }
    if (Array.isArray(lcl)) {
      this._drawSteppedLine(plotGroup, xScale, yScale, lcl, this.config.lclColor, 'LCL', true, 'LCL');
    } else {
      this._drawControlLine(plotGroup, plotArea, yScale, lcl, this.config.lclColor, 'LCL', true, 'LCL');
    }

    // ── Specification limits (USL, LSL) ──
    if (this.config.usl != null) {
      this._drawControlLine(plotGroup, plotArea, yScale, this.config.usl, this.config.uslColor, 'USL', false, 'USL');
    }
    if (this.config.lsl != null) {
      this._drawControlLine(plotGroup, plotArea, yScale, this.config.lsl, this.config.lslColor, 'LSL', false, 'LSL');
    }

    // ── Stage dividers (multiple) ──
    const stageBoundaries = Array.isArray(this.config.stageBoundaries)
      ? this.config.stageBoundaries.filter(b => b > 0 && b < values.length)
      : [];
    for (const b of stageBoundaries) {
      const sx = xScale(xOffset + b + 0.5);
      plotGroup.appendChild(svgEl('line', {
        x1: sx, y1: plotArea.y, x2: sx, y2: plotArea.y + plotArea.h,
        stroke: resolveColor(this.config.phaseColor), 'stroke-width': 1.5,
        'stroke-dasharray': '6,4',
      }));
    }

    this._drawStageNames(svg, xScale, plotArea);

    // ── Phase divider (legacy single-baseline) ──
    if (baselineEnd !== null && baselineEnd < values.length) {
      const px = xScale(xOffset + baselineEnd + 0.5);
      plotGroup.appendChild(svgEl('line', {
        x1: px, y1: plotArea.y, x2: px, y2: plotArea.y + plotArea.h,
        stroke: resolveColor(this.config.phaseColor), 'stroke-width': 1.5,
        'stroke-dasharray': '6,4',
      }));
    }

    // ── Data line ──
    // A value <= 0 on a log axis breaks the line (new `M`); null does not.
    let pathD = '';
    let gap = false;
    for (let i = 0; i < values.length; i++) {
      if (values[i] === null) continue;
      if (!this._isDrawable(values[i], 'y')) { gap = true; continue; }
      const x = xScale(xOffset + i + 1);
      const y = yScale(values[i]);
      pathD += (pathD === '' || gap ? `${pathD === '' ? '' : ' '}M${x},${y}` : ` L${x},${y}`);
      gap = false;
    }
    if (pathD) {
      plotGroup.appendChild(svgEl('path', {
        d: pathD, fill: 'none',
        stroke: resolveColor(this.config.lineColor), 'stroke-width': 1.8,
      }));
    }

    // ── Data points ──
    const violSet = violationIndices instanceof Set ? violationIndices : new Set(violationIndices);
    const exclSet = this.config.excludedIndices instanceof Set
      ? this.config.excludedIndices
      : new Set(this.config.excludedIndices || []);
    const hasUSL = this.config.usl != null;
    const hasLSL = this.config.lsl != null;

    for (let i = 0; i < values.length; i++) {
      if (values[i] === null || !this._isDrawable(values[i], 'y')) continue;
      const x = xScale(xOffset + i + 1);
      const y = yScale(values[i]);
      const isExcluded = exclSet.has(i);
      const isViol = violSet.has(i);
      const isOutOfSpec = (hasUSL && values[i] > this.config.usl)
                       || (hasLSL && values[i] < this.config.lsl);

      // Excluded points: render as a gray ✕ and skip the regular marker logic.
      if (isExcluded) {
        const r = (this.config.pointSize ?? this.config.pointRadius * 2) / 2;
        const c = resolveColor(this.config.excludedColor);
        plotGroup.appendChild(svgEl('line', {
          x1: x - r, y1: y - r, x2: x + r, y2: y + r,
          stroke: c, 'stroke-width': 1.5, opacity: 0.7,
        }));
        plotGroup.appendChild(svgEl('line', {
          x1: x - r, y1: y + r, x2: x + r, y2: y - r,
          stroke: c, 'stroke-width': 1.5, opacity: 0.7,
        }));
        continue;
      }

      if (isViol) {
        plotGroup.appendChild(svgEl('circle', {
          cx: x, cy: y, r: this.config.violationRadius + 4,
          fill: 'none', stroke: resolveColor(this.config.violationColor),
          'stroke-width': 2, opacity: 0.4,
        }));
      } else if (isOutOfSpec) {
        plotGroup.appendChild(svgEl('circle', {
          cx: x, cy: y, r: this.config.violationRadius + 3,
          fill: 'none', stroke: resolveColor(this.config.uslColor),
          'stroke-width': 1.5, opacity: 0.5,
        }));
      }

      const pointColor = isViol
        ? this.config.violationColor
        : isOutOfSpec
          ? this.config.uslColor
          : this.config.pointColor;

      if (isViol || isOutOfSpec) {
        // Special marker: keep the original solid-circle highlight.
        plotGroup.appendChild(svgEl('circle', {
          cx: x, cy: y,
          r: this.config.violationRadius,
          fill: resolveColor(pointColor),
        }));
      } else {
        const sym = this.config.pointSymbol || 'circle';
        const sizePx = this.config.pointSize ?? (this.config.pointRadius * 2);
        const r = sizePx / 2;
        const stroke = this.config.pointStroke != null
          ? resolveColor(this.config.pointStroke)
          : 'none';
        const sw = this.config.pointStrokeWidth ?? 0;
        drawMarker(plotGroup, sym, x, y, r, resolveColor(pointColor), stroke, sw);
      }
    }

    // ── Zone labels (right edge) ──
    if (showZones && sigma > 0) {
      const zoneLabels = [
        { y: cl + 2.5 * sigma, label: 'A', color: 'var(--color-error)' },
        { y: cl + 1.5 * sigma, label: 'B', color: 'var(--color-warning)' },
        { y: cl + 0.5 * sigma, label: 'C', color: 'var(--color-success)' },
        { y: cl - 0.5 * sigma, label: 'C', color: 'var(--color-success)' },
        { y: cl - 1.5 * sigma, label: 'B', color: 'var(--color-warning)' },
        { y: cl - 2.5 * sigma, label: 'A', color: 'var(--color-error)' },
      ];
      for (const z of zoneLabels) {
        const yp = yScale(z.y);
        if (yp >= plotArea.y && yp <= plotArea.y + plotArea.h) {
          const txt = svgEl('text', {
            x: plotArea.x + plotArea.w - 6, y: yp + 4,
            fill: resolveColor(z.color), 'font-size': 9, 'font-weight': 500,
            'text-anchor': 'end', opacity: 0.6,
          });
          txt.textContent = z.label;
          plotGroup.appendChild(txt);
        }
      }
    }
  }

  /** @override */
  _getLegendItems() {
    return [];
  }

  /** @override */
  _findNearby(dataX, dataY, proximityPx) {
    const { values, violationIndices, xOffset, labels } = this.config;
    const stages = this._namedStages();
    const mx = this._xScale(dataX);
    const my = this._yScale(dataY);
    const results = [];
    const violSet = violationIndices instanceof Set ? violationIndices : new Set(violationIndices);

    for (let i = 0; i < values.length; i++) {
      if (values[i] === null || !this._isDrawable(values[i], 'y')) continue;
      const px = this._xScale(xOffset + i + 1);
      const py = this._yScale(values[i]);
      const dist = Math.hypot(px - mx, py - my);

      if (dist <= proximityPx * 2) {
        const isViol = violSet.has(i);
        const stage = stages.find((s) => i >= s.start && i < s.end);
        const node = h('div', null,
          h('strong', null, `#${xOffset + i + 1}${labels?.[i] ? ` · ${labels[i]}` : ''}`),
          h('br'),
          stage ? stage.name : null,
          stage ? h('br') : null,
          formatNum(values[i], null, this.locale),
          isViol ? h('br') : null,
          isViol ? h('span', { style: `color:${resolveColor('var(--color-error)')}` }, `⚑ ${this.context?.i18n?.t('chart.nelsonRule') ?? 'chart.nelsonRule'}`) : null,
        );
        results.push({
          node,
          px, py,
          color: resolveColor(isViol ? 'var(--color-error)' : 'var(--color-accent)'),
          dist,
        });
      }
    }

    results.sort((a, b) => a.dist - b.dist);
    return results.slice(0, 1);
  }

  // ── Series Descriptors (for base editor) ────────────────────────

  /** @override */
  _getSeriesDescriptors() {
    const cfg = this.config;
    return [{
      index: 0,
      getName: () => cfg.title || 'Data Points',
      setName: (v) => { cfg.title = v; },
      getColor: () => cfg.pointColor || 'var(--color-accent)',
      setColor: (c) => { cfg.pointColor = c; },
      isVisible: () => true,
      setVisible: () => {},
      getSymbol: () => cfg.pointSymbol || 'circle',
      setSymbol: (v) => { cfg.pointSymbol = v; },
      getSize: () => cfg.pointSize ?? (cfg.pointRadius * 2),
      setSize: (v) => { cfg.pointSize = v; },
      getStroke: () => cfg.pointStroke || 'rgba(0,0,0,0)',
      setStroke: (v) => { cfg.pointStroke = v; },
      getStrokeWidth: () => cfg.pointStrokeWidth ?? 0,
      setStrokeWidth: (v) => { cfg.pointStrokeWidth = v; },
    }];
  }

  // ── Private helpers ────────────────────────────────────────────────

  /**
   * Draw a horizontal control line with label.
   *
   * `ref` ist die Rolle der Linie ('CL', 'UCL', …) und kommt vom Aufrufer, der
   * sie ohnehin kennt — nicht aus dem angezeigten `label`, das übersetzt oder
   * umformatiert werden kann. Die Linie trägt damit dieselbe Konvention wie die
   * Referenzlinien in `chart-base.js` und ist flach adressierbar.
   * @private
   */
  _drawControlLine(plotGroup, plotArea, yScale, value, color, label, dashed, ref) {
    if (!this._isDrawable(value, 'y')) return;
    const y = yScale(value);
    if (y < plotArea.y - 10 || y > plotArea.y + plotArea.h + 10) return;

    plotGroup.appendChild(svgEl('line', {
      x1: plotArea.x, y1: y, x2: plotArea.x + plotArea.w, y2: y,
      stroke: resolveColor(color), 'stroke-width': 1.5,
      'stroke-dasharray': dashed ? '6,4' : 'none',
      ...(ref ? {
        'data-ref': 'line',
        'data-ref-label': ref,
        'data-ref-value': formatNum(value, null, this.locale),
      } : {}),
    }));

    const txt = svgEl('text', {
      x: plotArea.x - 4, y: y + 4,
      fill: resolveColor(color), 'font-size': 10, 'font-weight': 500,
      'text-anchor': 'end',
    });
    txt.textContent = `${label} ${formatNum(value, null, this.locale)}`;
    plotGroup.appendChild(txt);
  }

  /**
   * Draw a stepped (per-sample) control line — used for variable-n attribute
   * charts where UCL/LCL change with subgroup size.
   * The label shows the mean of the limit values (typical convention).
   * @private
   */
  _drawSteppedLine(plotGroup, xScale, yScale, valuesArr, color, label, dashed, ref) {
    if (!valuesArr || !valuesArr.length) return;
    const { xOffset } = this.config;
    let pathD = '';
    for (let i = 0; i < valuesArr.length; i++) {
      const v = valuesArr[i];
      if (!this._isDrawable(v, 'y')) continue;
      const x1 = xScale(xOffset + i + 0.5);
      const x2 = xScale(xOffset + i + 1.5);
      const y = yScale(v);
      pathD += (pathD === '' ? `M${x1},${y}` : ` L${x1},${y}`);
      pathD += ` L${x2},${y}`;
    }
    // Mittelwert der Grenzwerte vorab: er beschriftet die Linie und ist
    // zugleich der Wert, den der Referenz-Tooltip von `chart-base.js` zeigt.
    const finite = valuesArr.filter(v => v != null && Number.isFinite(v));
    const mean = finite.length
      ? finite.reduce((a, b) => a + b, 0) / finite.length
      : null;
    if (pathD) {
      plotGroup.appendChild(svgEl('path', {
        d: pathD, fill: 'none',
        stroke: resolveColor(color), 'stroke-width': 1.5,
        'stroke-dasharray': dashed ? '6,4' : 'none',
        ...(ref ? {
          'data-ref': 'line',
          'data-ref-label': ref,
          ...(mean != null ? { 'data-ref-value': formatNum(mean, null, this.locale) } : {}),
        } : {}),
      }));
    }
    // Label using the mean of the limit array (left edge)
    if (finite.length && this._isDrawable(mean, 'y')) {
      const yMean = yScale(mean);
      const txt = svgEl('text', {
        x: xScale(xOffset + 0.5) - 4, y: yMean + 4,
        fill: resolveColor(color), 'font-size': 10, 'font-weight': 500,
        'text-anchor': 'end',
      });
      txt.textContent = `${label}̄ ${formatNum(mean, null, this.locale)}`;
      plotGroup.appendChild(txt);
    }
  }
}
