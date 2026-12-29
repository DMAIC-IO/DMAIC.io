/**
 * D.Mike — GLM-Regression: Konfiguration der Diagramme.
 *
 * Reine Funktionen: aus dem vollen Ergebnis der Rechnung (`analyze.js`) die
 * Konfiguration des `scatter-chart`-Widgets, wie die Altform sie dem
 * chartManager gab (Residuen, Normal-Q-Q, Cook-Distanzen, ROC). Farben gehen
 * als `var(--…)` ins Widget, der Typ löst sie beim Zeichnen auf.
 * Every computed series and line carries a role key (`residuals`, `l:cooks`, …),
 * so its legend place and eye survive a recalculated value or label.
 */
import { normalOrderStats } from '../../../engines/glm-engine.js';
import { fmt } from './present.js';
import { probabilityOf } from '../domain/probability.js';
import { formatNumber } from '../../../core/number-format.js';

/** @typedef {(key: string, params?: object) => string} T */

/**
 * Eine unsichtbare Linienreihe (nur die Verbindungslinie wird gezeichnet).
 * @param {string} key role key of the series @param {string} name @param {number[]} x @param {number[]} y
 * @param {{ dash: string, width: number, color: string, foreground?: boolean }} line
 */
const lineSeries = (key, name, x, y, line) => ({
  key, name, color: 'transparent', stroke: 'transparent', markerSize: 0, x, y,
  connectLine: { show: true, ...line },
});

/**
 * Diagnostik: Devianz-Residuen gegen angepasste Werte, Nulllinie.
 * @param {any} r @param {T} t @returns {object}
 */
export function residualsConfig(r, t) {
  return {
    title: t('residualsVsFitted'),
    xLabel: t('fittedValues'),
    yLabel: t('devianceResiduals'),
    series: [{
      key: 'residuals', x: [...r.fittedValues], y: [...r.devianceResiduals], name: t('devianceResiduals'),
      color: 'var(--color-chart-1)', markerSize: 5, strokeWidth: 0.75, symbol: 'circle',
    }],
    moduleRefLines: [{ key: 'l:zero', dir: 'h', value: 0, dash: 'dash', color: 'var(--color-text-secondary)', width: 1 }],
  };
}

/**
 * Diagnostik: Normal-Q-Q-Plot der Devianz-Residuen mit Winkelhalbierender.
 * @param {any} r @param {T} t @returns {object}
 */
export function qqConfig(r, t) {
  const sorted = [...r.devianceResiduals].sort((a, b) => a - b);
  const theoretical = normalOrderStats(sorted.length);
  const lo = Math.min(theoretical[0], sorted[0]);
  const hi = Math.max(theoretical[theoretical.length - 1], sorted[sorted.length - 1]);
  return {
    title: t('qqTitle'),
    xLabel: t('theoreticalQuantiles'),
    yLabel: t('devianceResiduals'),
    series: [
      { key: 'residuals', x: theoretical, y: sorted, name: t('devianceResiduals'), color: 'var(--color-chart-1)', markerSize: 5, strokeWidth: 0.75, symbol: 'circle' },
      lineSeries('ref', t('referenceLine'), [lo, hi], [lo, hi], { dash: 'dash', width: 1.5, color: 'var(--color-error)', foreground: true }),
    ],
  };
}

/**
 * Diagnostik: Cook-Distanzen je Beobachtung mit der Schwelle 4/n.
 * @param {any} r @param {T} t @param {string} lang @returns {object}
 */
export function cooksConfig(r, t, lang) {
  const cooks = r._cooks ?? [];
  const threshold = 4 / r.n;
  return {
    title: t('cooksTitle'),
    xLabel: t('observationNr'),
    yLabel: t('cooksDistance'),
    yMin: 0,
    series: [{
      key: 'cooks', x: cooks.map((/** @type {number} */ _, /** @type {number} */ i) => i + 1), y: [...cooks], name: t('cooksDistance'),
      color: 'var(--color-chart-2)', markerSize: 4, strokeWidth: 0.75, symbol: 'circle',
    }],
    moduleRefLines: [{ key: 'l:cooks', dir: 'h', value: threshold, dash: 'dash', color: 'var(--color-warning)', width: 1.5, label: `4/n = ${fmt(threshold, lang)}` }],
  };
}

/**
 * ROC-Kurve mit Zufallsklassifikator; Titel mit AUC.
 * @param {any} r @param {T} t @param {string} lang @returns {object}
 */
export function rocConfig(r, t, lang) {
  const roc = r._roc;
  if (!roc) return { series: [] };
  return {
    title: `${t('rocCurve')} (${t('common.sym.auc')} = ${fmt(roc.auc, lang)})`,
    xLabel: t('falsePositiveRate'),
    yLabel: t('truePositiveRate'),
    xMin: 0, xMax: 1, yMin: 0, yMax: 1,
    series: [
      lineSeries('roc', 'ROC', [...roc.fpr], [...roc.tpr], { dash: 'solid', width: 2, color: 'var(--color-chart-1)', foreground: true }),
      lineSeries('ref', t('randomClassifier'), [0, 1], [0, 1], { dash: 'dash', width: 1.5, color: 'var(--color-text-secondary)' }),
    ],
  };
}

/** Share of the span left free above and below the shared probability axis. */
const AXIS_PAD = 0.05;

/**
 * One probability axis for all charts, so their effects can be compared.
 * @param {import('../domain/probability.js').ProbabilityPanel[]} panels
 * @returns {{ yMin: number, yMax: number }}
 */
function sharedAxis(panels) {
  const values = panels.flatMap((p) => [...p.p, ...(p.lower ?? []), ...(p.upper ?? [])]);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = (hi - lo) * AXIS_PAD || AXIS_PAD;
  return { yMin: Math.max(0, lo - pad), yMax: Math.min(1, hi + pad) };
}

/**
 * Event probability: one chart per X. A continuous X is a curve with its
 * limits and, as the only X, the observed proportions; a categorical X a point
 * per level with limits and the overall event rate.
 * @param {import('../domain/analyze.js').Analysis} a @param {string[]} keys  key per X column
 * @param {T} t @param {string} lang
 * @returns {Array<{ key: string, config: object }>} empty without a binomial fit
 */
export function probabilityCells(a, keys, t, lang) {
  const result = probabilityOf(a);
  if (!result) return [];
  const { panels, eventRate } = result;
  const yName = a.data?.yName ?? 'Y';
  const event = a.successInfo ? `${yName} = ${formatNumber(a.successInfo.success, lang)}` : yName;
  const level = formatNumber(a.fit.confLevel * 100, lang);
  // With observed proportions the axis fits the points too, chosen by the chart.
  const axis = panels.some((p) => p.observed) ? {} : sharedAxis(panels);
  return panels.map((p, i) => {
    const base = { title: p.name, xLabel: p.name, yLabel: `${t('probability')} (${event})`, ...axis };
    if (p.levels) {
      const x = p.levels.map((_, k) => k);
      return {
        key: keys[i],
        config: {
          ...base, showLegend: false, xMin: -0.5, xMax: x.length - 0.5, xTicks: x, xTickLabels: p.levels,
          moduleRefLines: [{ key: 'l:rate', dir: 'h', value: eventRate, dash: 'dash', color: 'var(--color-text-tertiary)', width: 1, showLabel: true, label: `${t('eventRate')} ${formatNumber(eventRate, lang, { decimals: 3 })}` }],
          series: [{
            key: 'levels', name: t('fittedProbability'), x, y: p.p, color: 'var(--color-chart-1)', markerSize: 6, strokeWidth: 0.75, symbol: 'circle',
            connectLine: { show: true, dash: 'solid', width: 2, color: 'var(--color-chart-1)' },
            ...(p.lower && p.upper ? { errorBars: { show: true, yMode: 'absolute', yPlus: p.upper, yMinus: p.lower } } : {}),
          }],
        },
      };
    }
    const x = /** @type {number[]} */ (p.x);
    const limit = { dash: 'dash', width: 1.2, color: 'var(--color-chart-2)' };
    return {
      key: keys[i],
      config: {
        ...base, showLegend: true,
        series: [
          ...(p.observed ? [{ key: 'observed', name: t('observedProportion'), x: p.observed.x, y: p.observed.p, color: 'var(--color-chart-1)', markerSize: 5, strokeWidth: 0.75, symbol: 'circle' }] : []),
          lineSeries('fit', t('fittedProbability'), x, p.p, { dash: 'solid', width: 2, color: 'var(--color-error)', foreground: true }),
          ...(p.lower && p.upper ? [
            lineSeries('ci', t('probabilityCi', { level }), x, p.upper, limit),
            lineSeries('ci#2', '', x, p.lower, limit),
          ] : []),
        ],
      },
    };
  });
}
