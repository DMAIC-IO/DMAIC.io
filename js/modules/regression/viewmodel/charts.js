/**
 * D.Mike — Regression: Konfiguration der Diagramme.
 *
 * Reine Funktionen: aus dem vollen Ergebnis der Rechnung (`analyze.js`) je
 * Reiter die Konfiguration des Diagramm-Widgets, wie die Altform sie dem
 * chartManager gab. Kurven, Bänder und Effektlinien rechnet die Engine
 * (`regression-engine.js`); hier wird nur abgetastet und beschriftet. Farben
 * gehen als `var(--…)` ins Widget, der Typ löst sie beim Zeichnen auf.
 * Every computed series and line carries a role key (`fit`, `l:zero`, …);
 * a main-effects series is keyed by its factor's column id.
 */
import { standardizedResiduals } from '../domain/residuals.js';
import {
  regressionCurvePoints, confidenceBand, predictionBand, normalQuantile, normalOrderStatistics, predictMulti,
} from '../../../engines/regression-engine.js';
import { formatNumber } from '../../../core/number-format.js';
import { MIN_EFFECTS } from '../../../engines/lenth-engine.js';
import { anovaOf } from '../domain/analyze.js';
import { lastErrorName, upperErrors } from '../domain/tables.js';

/** @typedef {(key: string, params?: object) => string} T */

/** Stützstellen je Effektlinie (Altform). */
const STEPS = 50;
/** Farben der drei Stufen im Wechselwirkungsdiagramm (Altform). */
const LEVEL_COLORS = ['var(--color-chart-1)', 'var(--color-chart-3)', 'var(--color-error)'];
/** Schriftgrößen der Effektdiagramme (Altform). */
const CELL_SIZES = { titleSize: 13, labelSize: 11, tickSize: 10 };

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
 * Konfidenzniveau als ganze Prozentzahl für Reihennamen („CI 95%“).
 * @param {number} conf @param {string} lang @returns {string}
 */
const pct = (conf, lang) => formatNumber(conf * 100, lang, { decimals: 0 });

/**
 * Why the plot of a result has no confidence/prediction bands: the engine
 * computes them along the curve of a model in one numeric X (polynomial, or
 * a single exponential/logarithmic/power model, back-transformed).
 * With several X the interval width depends on the point's position in
 * X space (leverage), not on ŷ, so "actual vs. fitted" has no continuous band.
 * A band assumes a single error, a model with whole plots or blocks has several.
 * @param {any} r full result
 * @returns {'multiX'|'categorical'|'saturated'|'splitPlot'|null} `null` when bands can be drawn
 */
export function bandsUnavailable(r) {
  if (!r || !r.multiX) return null;
  if (r.saturated && r.xCount === 1) return 'saturated';
  if (r.xCount > 1) return 'multiX';
  if (typeof r.reg?.predict !== 'function') return 'categorical';
  if (r.splitPlot) return 'splitPlot';
  return null;
}

/**
 * Reiter „Regression“ bzw. „Ist vs. Soll“.
 * @param {any} r volles Ergebnis
 * @param {{ showCI: boolean, showPI: boolean, t: T, lang: string }} o
 * @returns {object}
 */
export function scatterConfig(r, { showCI, showPI, t, lang }) {
  if (r.multiX && r.xCount > 1) {
    const nameY = r._nameY || 'Y';
    const lo = Math.min(...r.yHat, ...r.ys);
    const hi = Math.max(...r.yHat, ...r.ys);
    return {
      title: t('tabActualVsPredicted'),
      xLabel: `${nameY} (${t('fittedValues')})`,
      yLabel: `${nameY} (${t('dataPoints')})`,
      showLegend: true,
      series: [
        { key: 'ref', name: '', color: 'transparent', markerSize: 0, x: [lo, hi], y: [lo, hi],
          connectLine: { show: true, dash: 'dash', width: 1.5, color: 'var(--color-chart-2)' } },
        { key: 'values', name: t('dataPoints'), color: 'var(--color-chart-1)', markerSize: 4, strokeWidth: 0.75,
          x: [...r.yHat], y: [...r.ys], symbol: 'circle' },
      ],
    };
  }
  const nameX = r._nameX || (r._xNames ? r._xNames[0] : 'X');
  const nameY = r._nameY || 'Y';
  const xs = r.multiX ? r.xMatrix[0] : r.xs;
  /** @type {object[]} */
  const series = [{
    key: 'values', name: t('dataPoints'), color: 'var(--color-chart-1)', markerSize: 4, strokeWidth: 0.75,
    x: [...xs], y: [...r.ys], symbol: 'circle',
  }];
  const curve = typeof r.reg?.predict === 'function' ? regressionCurvePoints(r) : [];
  if (curve.length > 0) {
    series.push(lineSeries('fit', t('regressionLine'), curve.map((p) => p.x), curve.map((p) => p.y),
      { dash: 'solid', width: 2, color: 'var(--color-error)', foreground: true }));
    /** @param {(r: any, x: number) => any} band @param {string} key @param {string} label @param {string} dash @param {string} color */
    const bands = (band, key, label, dash, color) => {
      const upper = [];
      const lower = [];
      for (const pt of curve) {
        const b = band(r, pt.x);
        if (b) { upper.push({ x: pt.x, y: b.upper }); lower.push({ x: pt.x, y: b.lower }); }
      }
      if (upper.length === 0) return;
      const line = { dash, width: 1.2, color };
      series.push(lineSeries(key, `${label} ${pct(r.confLevel, lang)}%`, upper.map((p) => p.x), upper.map((p) => p.y), line));
      series.push(lineSeries(`${key}#2`, '', lower.map((p) => p.x), lower.map((p) => p.y), line));
    };
    if (showCI && !r.saturated) bands(confidenceBand, 'ci', 'CI', 'dash', 'var(--color-chart-2)');
    if (showPI && !r.saturated) bands(predictionBand, 'pi', 'PI', 'dot', 'var(--color-chart-4)');
  }
  return { title: `${nameX} → ${nameY}`, xLabel: nameX, yLabel: nameY, showLegend: true, series };
}

/**
 * Axis label of a residual plot, naming the ln scale when y is transformed.
 * @param {any} r @param {T} t @param {string} key
 * @returns {string}
 */
const onScale = (r, t, key) => (r.yScale === 'ln' ? `${t(key)} (ln y)` : t(key));

/** @typedef {'plain'|'standardized'} ResidualType */

/**
 * The residuals a chart shows, with their row numbers and axis label. Rows
 * without a standardized residual are left out; where standardizing does not
 * apply, the plain residuals are shown.
 * @param {any} r @param {T} t @param {ResidualType} type
 * @returns {{ standardized: boolean, rows: number[], values: number[], label: string }}
 */
function shownResiduals(r, t, type) {
  const own = type === 'standardized' ? standardizedResiduals(r) : null;
  const values = own ?? r.residuals;
  const rows = values.map((/** @type {any} */ _, /** @type {number} */ i) => i).filter((/** @type {number} */ i) => values[i] !== null);
  return {
    standardized: own !== null, rows, values: rows.map((/** @type {number} */ i) => values[i]),
    label: own ? t('standardizedResiduals') : onScale(r, t, 'residuals'),
  };
}

/** Nulllinie der Residuendiagramme. */
const ZERO_LINE = Object.freeze([{ key: 'l:zero', dir: 'h', value: 0, dash: 'dash', width: 1, color: 'var(--color-error)', label: '0' }]);

/**
 * Reiter „Residuen“: Residuen gegen angepasste Werte.
 * @param {any} r @param {T} t @param {ResidualType} [type] @returns {object}
 */
export function residualsConfig(r, t, type = 'plain') {
  const shown = shownResiduals(r, t, type);
  return {
    title: t('residualsVsFitted'), xLabel: onScale(r, t, 'fittedValues'), yLabel: shown.label, showLegend: false,
    moduleRefLines: ZERO_LINE.map((l) => ({ ...l })),
    series: [{ key: 'residuals', name: t('residuals'), color: 'var(--color-chart-3)', markerSize: 4, strokeWidth: 0.75, x: shown.rows.map((i) => r.yHat[i]), y: shown.values, symbol: 'circle' }],
  };
}

/**
 * Reiter „Reihenfolge“: Residuen in Beobachtungsfolge.
 * @param {any} r @param {T} t @param {ResidualType} [type] @returns {object}
 */
export function orderConfig(r, t, type = 'plain') {
  const shown = shownResiduals(r, t, type);
  return {
    title: t('residualsVsOrder'), xLabel: t('observationNr'), yLabel: shown.label, showLegend: false,
    moduleRefLines: ZERO_LINE.map((l) => ({ ...l })),
    series: [{
      key: 'residuals', name: t('residuals'), color: 'var(--color-chart-4)', markerSize: 4, strokeWidth: 0.75,
      x: shown.rows.map((i) => i + 1), y: shown.values, symbol: 'circle',
      connectLine: { show: true, dash: 'solid', width: 1, color: 'var(--color-chart-4)' },
    }],
  };
}

/**
 * Reiter „Q-Q-Plot“: standardisierte Residuen gegen Normalquantile.
 * @param {any} r @param {T} t @param {ResidualType} [type] @returns {object}
 */
export function qqConfig(r, t, type = 'plain') {
  const shown = shownResiduals(r, t, type);
  const sorted = [...shown.values].sort((a, b) => a - b);
  const n = sorted.length;
  const mean = sorted.reduce((s, v) => s + v, 0) / n;
  const sd = Math.sqrt(sorted.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1));
  const theoretical = sorted.map((_, i) => normalQuantile((i + 0.5) / n));
  // Plain residuals are scaled by their own standard deviation only.
  const standardized = shown.standardized ? sorted : sorted.map((v) => (sd > 0 ? (v - mean) / sd : 0));
  const lo = Math.min(Math.min(...theoretical), Math.min(...standardized));
  const hi = Math.max(Math.max(...theoretical), Math.max(...standardized));
  return {
    title: t('qqTitle'), xLabel: t('theoreticalQuantiles'), yLabel: t('standardizedResiduals'), showLegend: false,
    series: [
      { key: 'ref', name: '', color: 'transparent', markerSize: 0, x: [lo, hi], y: [lo, hi],
        connectLine: { show: true, dash: 'dash', width: 1.5, color: 'var(--color-chart-2)' } },
      { key: 'residuals', name: t('residuals'), color: 'var(--color-chart-5)', markerSize: 4, strokeWidth: 0.75, x: theoretical, y: standardized, symbol: 'circle' },
    ],
  };
}

/**
 * Reiter „Histogramm“ der Residuen mit Normalkurve.
 * @param {any} r @param {T} t @param {ResidualType} [type] @returns {object}
 */
export function histogramConfig(r, t, type = 'plain') {
  const shown = shownResiduals(r, t, type);
  return {
    title: t('histTitle'), xLabel: shown.label, yLabel: t('frequency'), showLegend: false,
    showNormalCurve: true, data: shown.values,
  };
}

/** A significance level without rounding noise and trailing zeros. @param {number} alpha @param {string} lang @returns {string} */
export const alphaText = (alpha, lang) => {
  const rounded = Number(alpha.toPrecision(6));
  return formatNumber(rounded, lang, { decimals: String(rounded).split('.')[1]?.length ?? 0 });
};

/** Colours of effects above and below the limit. */
const EFFECT_COLORS = Object.freeze({ significant: 'var(--color-chart-1)', other: 'var(--color-text-tertiary)' });

/** @typedef {import('../domain/effects.js').EffectGroup} EffectGroup */

/**
 * Pareto of the effects of one error: their sizes in descending order and the
 * limit as a line. With `p` the scale is −log₁₀ of the p-value and the line is
 * labelled with α, because its height means nothing by itself.
 * @param {EffectGroup} g @param {any} r @param {T} t @param {string} lang
 * @returns {object|null} `null` without effects
 */
export function effectsParetoConfig(g, r, t, lang) {
  if (g.effects.length === 0) return null;
  const yLabel = g.method === 'p' ? t('effectsPLabel') : g.method === 't' ? '|t|' : t('effectsSizeLabel', { y: r._nameY || 'Y' });
  return {
    title: t(g.method === 'p' ? 'effectsParetoP' : 'effectsPareto'), yLabel, ...CELL_SIZES, showLegend: false, categoryGap: 0.35, numericCategories: false,
    categories: g.effects.map((e) => e.term),
    groups: [{
      name: yLabel, values: g.effects.map((e) => Math.abs(e.value)),
      colors: g.effects.map((e) => (e.significant ? EFFECT_COLORS.significant : EFFECT_COLORS.other)),
    }],
    moduleRefLines: g.limit === null ? [] : [{
      key: 'l:limit', dir: 'h', value: g.limit, dash: 'dash', width: 1.5, color: 'var(--color-error)',
      ...(g.method === 'p' ? { showLabel: true } : {}),
      label: g.method === 'p' ? `α = ${alphaText(10 ** -g.limit, lang)}` : formatNumber(g.limit, lang, { decimals: 2 }),
    }],
  };
}

/**
 * Normal plot of the effects of one error: noise lies on the line through 0,
 * real effects lie beside it.
 * @param {EffectGroup} g @param {any} r @param {T} t
 * @returns {object|null} `null` with fewer than three effects, and with `p`: p-values have no sign
 */
export function effectsNormalConfig(g, r, t) {
  if (g.method === 'p' || g.effects.length < MIN_EFFECTS) return null;
  const quantiles = normalOrderStatistics(g.effects.length);
  const points = [...g.effects].sort((a, b) => a.value - b.value).map((e, i) => ({ ...e, q: quantiles[i] }));
  /** @param {'significant'|'other'} key @param {string} symbol @param {typeof points} own @param {boolean} labelled */
  const part = (key, symbol, own, labelled) => (own.length === 0 ? [] : [{
    key, name: t(key === 'significant' ? 'effectsAbove' : 'effectsBelow'), color: EFFECT_COLORS[key], markerSize: 5, strokeWidth: 0.75, symbol,
    x: own.map((e) => e.value), y: own.map((e) => e.q), ...(labelled ? { labels: own.map((e) => e.term) } : {}),
  }]);
  /** @type {object[]} */
  const series = [];
  if (g.limit !== null) {
    // Over the range of the quantiles, so a large effect does not stretch the axis.
    const noise = g.pse ?? 1;
    const ends = [quantiles[0], quantiles[quantiles.length - 1]];
    series.push({ key: 'ref', name: '', color: 'transparent', markerSize: 0, x: ends.map((q) => q * noise), y: ends,
      connectLine: { show: true, dash: 'dash', width: 1.5, color: 'var(--color-chart-2)' } });
  }
  series.push(
    ...part('significant', 'square', points.filter((e) => e.significant), true),
    ...part('other', 'circle', points.filter((e) => !e.significant), g.limit === null),
  );
  return {
    title: t('effectsNormal'), xLabel: g.method === 't' ? 't' : t('effectsValueLabel', { y: r._nameY || 'Y' }), yLabel: t('theoreticalQuantiles'),
    ...CELL_SIZES, showLegend: g.limit !== null, series,
  };
}

/**
 * Entries with the chart colors in turn.
 * @param {Array<{ label: string, ss: number }>} items
 * @returns {Array<{ label: string, ss: number, color: string }>}
 */
const colored = (items) => items.map((it, i) => ({ ...it, color: `var(--color-chart-${(i % 10) + 1})` }));

/**
 * Die Einträge des SS-Kreises: je Term ohne Achsenabschnitt der Beitrag
 * t²·MSE, zuletzt die Residuen (Altform). A split-plot model shows the rows of
 * its ANOVA instead: the terms and all errors. A mixed model has none.
 * @param {any} r @param {T} t
 * @returns {Array<{ label: string, ss: number, color: string }>}
 */
export function ssItemsOf(r, t) {
  const items = [];
  if (r.splitPlot?.mixed) return [];
  if (r.splitPlot) {
    const a = /** @type {any} */ (anovaOf(r));
    const upper = upperErrors(a);
    const terms = upper.length > 0
      ? a.terms.map((/** @type {any} */ x) => ({ label: x.term, ss: x.ss }))
      : [{ label: t('sourceRegression'), ss: a.regression.ss }];
    return colored([
      ...terms,
      ...upper.map((e) => ({ label: t(e.name), ss: e.row.ss })),
      { label: t(lastErrorName(a)), ss: a.error.ss },
    ]);
  }
  if (r.saturated) {
    // Without an error there is no t to take the sum of squares from.
    for (const b of r.blocks) items.push({ label: b.id, ss: b.ss });
    return colored(items);
  }
  for (const c of r.coefDetails || []) {
    if (c.term === 'Intercept' || c.isIntercept) continue;
    items.push({ label: c.term, ss: c.t != null ? c.t ** 2 * r.MSE : 0 });
  }
  items.push({ label: t('sourceResiduals'), ss: r.SSE });
  return colored(items);
}

/**
 * Der SS-Kreis über die sichtbaren Einträge.
 * @param {Array<{ label: string, ss: number, color: string }>} items
 * @param {readonly number[]} hidden Indizes ausgeblendeter Einträge
 * @returns {object}
 */
export function pieConfig(items, hidden) {
  return {
    showLegend: false, showTitle: false,
    slices: items.filter((_, i) => !hidden.includes(i)).map((it) => ({ name: it.label, value: it.ss, color: it.color })),
  };
}

/**
 * Die Balken der sichtbaren Einträge, absteigend nach Beitrag, je Balken
 * die Farbe seines Kreisstücks.
 * @param {Array<{ label: string, ss: number, color: string }>} items
 * @param {readonly number[]} hidden @param {T} t
 * @returns {object}
 */
export function barConfig(items, hidden, t) {
  const visible = items.filter((_, i) => !hidden.includes(i)).sort((a, b) => b.ss - a.ss);
  return {
    categories: visible.map((v) => v.label),
    groups: [{ name: t('ssLabel'), values: visible.map((v) => v.ss), colors: visible.map((v) => v.color) }],
    yLabel: t('ssLabel'), showLegend: false, categoryGap: 0.35,
  };
}

/**
 * Mittelwerte der X-Spalten.
 * @param {any} r @returns {number[]}
 */
const xMeansOf = (r) => r.xMatrix.map((/** @type {number[]} */ col) => col.reduce((s, v) => s + v, 0) / col.length);

/**
 * Indizes der X mit mindestens einem eingeschlossenen Term (Altform).
 * @param {any} r @returns {number[]}
 */
function activePredictors(r) {
  const excluded = new Set(r.excludeTerms || []);
  const names = r._xNames || [];
  const terms = r.allTerms || [];
  return names.map((/** @type {string} */ name, /** @type {number} */ xi) => (terms.some((/** @type {string} */ term) => term !== 'Intercept' && term.includes(name) && !excluded.has(term)) ? xi : -1))
    .filter((/** @type {number} */ xi) => xi >= 0);
}

/**
 * Indizes der X, die in einer eingeschlossenen Wechselwirkung stehen (Altform).
 * @param {any} r @returns {Set<number>}
 */
function interactionPredictors(r) {
  const excluded = new Set(r.excludeTerms || []);
  const names = r._xNames || [];
  /** @type {Set<number>} */
  const out = new Set();
  for (const term of r.allTerms || []) {
    if (term === 'Intercept' || excluded.has(term) || !term.includes('·')) continue;
    names.forEach((/** @type {string} */ name, /** @type {number} */ xi) => { if (term.includes(name)) out.add(xi); });
  }
  return out;
}

/**
 * Die Linie der Vorhersage über X `xi` (übrige X auf festen Werten).
 * @param {any} r @param {number} xi @param {number[]} base
 * @returns {{ x: number[], y: number[] }|null} `null`, wenn eine Vorhersage nicht endlich ist
 */
function effectLine(r, xi, base) {
  const col = r.xMatrix[xi];
  const lo = Math.min(...col);
  const hi = Math.max(...col);
  const step = (hi - lo) / (STEPS - 1);
  const x = [];
  const y = [];
  // predictMulti has no error of the input: a value it cannot take is NaN or ±Infinity.
  for (let s = 0; s < STEPS; s++) {
    const v = lo + s * step;
    const vals = [...base];
    vals[xi] = v;
    x.push(v);
    y.push(predictMulti(r, vals).yHat);
  }
  return y.every((v) => Number.isFinite(v)) ? { x, y } : null;
}

/**
 * Schlüssel einer Diagrammzelle wie die Altform (`allocateKey`): der erste
 * ohne Zusatz, ab dem zweiten `#2`, `#3`, ….
 * @param {string} base @param {number} i @returns {string}
 */
export const legacyCellKey = (base, i) => (i === 0 ? base : `${base}#${i + 1}`);

/**
 * Eine Zelle der Effektdiagramme: Schlüssel im Model (Index als Text),
 * Altschlüssel der `chartEdits` und Konfiguration.
 * @typedef {{ key: string, legacyKey: string, config: object }} Cell
 */

/**
 * Reiter „Haupteffekte“: je X ohne Wechselwirkung eine Zelle.
 * @param {any} r @param {T} t @returns {Cell[]}
 */
export function mainEffectsCells(r, t) {
  if (!r.multiX || typeof r.reg?.predict !== 'function') return [];
  const means = xMeansOf(r);
  const yMean = r.ys.reduce((/** @type {number} */ s, /** @type {number} */ v) => s + v, 0) / r.ys.length;
  const names = r._xNames || [];
  const ids = r._xIds || [];
  const active = new Set(activePredictors(r));
  const inter = interactionPredictors(r);
  /** @type {Cell[]} */
  const cells = [];
  for (let xi = 0; xi < r.xCount; xi++) {
    if (!active.has(xi) || inter.has(xi)) continue;
    const line = effectLine(r, xi, means);
    if (!line) continue;
    const name = names[xi] || `X${xi + 1}`;
    const i = cells.length;
    cells.push({
      key: String(i),
      legacyKey: legacyCellKey('main-effects:scatter', i),
      config: {
        title: name, xLabel: name, yLabel: t('meanResponse'), ...CELL_SIZES, showLegend: false,
        moduleRefLines: [{ key: 'l:mean', dir: 'h', value: yMean, dash: 'dash', width: 1, color: 'var(--color-text-tertiary)', label: '' }],
        // The factor's column id; without one (an older result) the series stays keyed by its name.
        series: [{ ...(ids[xi] != null && { key: ids[xi] }), name, color: 'var(--color-chart-1)', markerSize: 0, x: line.x, y: line.y,
          connectLine: { show: true, dash: 'solid', width: 2.5, color: 'var(--color-chart-1)' } }],
      },
    });
  }
  return cells;
}

/**
 * Reiter „Wechselwirkungen“: je geordnetem Paar aktiver X eine Zelle mit
 * drei Linien (Stufe niedrig, Mitte, hoch des zweiten X).
 * @param {any} r @param {T} t @returns {Cell[]}
 */
export function interactionCells(r, t) {
  if (!r.multiX || r.xCount < 2 || typeof r.reg?.predict !== 'function') return [];
  const means = xMeansOf(r);
  const names = r._xNames || [];
  const active = new Set(activePredictors(r));
  /** @type {Cell[]} */
  const cells = [];
  for (let i = 0; i < r.xCount; i++) {
    if (!active.has(i)) continue;
    for (let j = 0; j < r.xCount; j++) {
      if (i === j || !active.has(j)) continue;
      const colJ = r.xMatrix[j];
      const levels = [
        { key: 'level-low', val: Math.min(...colJ), label: `${names[j]} ${t('levelLow')}` },
        { key: 'level-mid', val: means[j], label: `${names[j]} ${t('levelMid')}` },
        { key: 'level-high', val: Math.max(...colJ), label: `${names[j]} ${t('levelHigh')}` },
      ];
      const series = [];
      for (const [li, lev] of levels.entries()) {
        const base = [...means];
        base[j] = lev.val;
        const line = effectLine(r, i, base);
        if (!line) break;
        series.push({ key: lev.key, name: lev.label, color: LEVEL_COLORS[li], markerSize: 0, x: line.x, y: line.y,
          connectLine: { show: true, dash: 'solid', width: 2, color: LEVEL_COLORS[li] } });
      }
      if (series.length !== levels.length) continue;
      const k = cells.length;
      cells.push({
        key: String(k),
        legacyKey: legacyCellKey('interaction:scatter', k),
        config: { title: `${names[i]} × ${names[j]}`, xLabel: names[i], yLabel: t('meanResponse'), ...CELL_SIZES, showLegend: true, series },
      });
    }
  }
  return cells;
}
