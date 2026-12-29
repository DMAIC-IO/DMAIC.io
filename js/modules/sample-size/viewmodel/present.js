/**
 * D.Mike — Stichprobenumfang: Darstellung des Ergebnisses.
 *
 * Satz, Kennzahlen und die Konfiguration der Power-Kurve aus der Rechnung
 * (`domain/calc.js`). Rein: Übersetzer und Sprache kommen herein.
 */
import { formatNumber } from '../../../core/number-format.js';

/** @typedef {import('../domain/calc.js').Analysis} Analysis */
/** @typedef {(key: string, params?: Record<string, unknown>) => string} T */

/**
 * Ziel-Power in ganzen Prozent.
 * @param {number} power @param {string} lang @returns {string}
 */
const powerPct = (power, lang) => formatNumber(power * 100, lang, { decimals: 0 });

/**
 * Was n zählt, in Klammern: „ (je Gruppe)“, „ (Paare)“, sonst leer.
 * @param {Analysis} a @param {T} t @returns {string}
 */
const unitSuffix = (a, t) => {
  if (a.unit === 'group') return ` (${t('perGroup')})`;
  return a.unit === 'pair' ? ` (${t('pairs')})` : '';
};

/**
 * Name des gesuchten Umfangs mit Einheit; bei faktoriellen Plänen die Wiederholungen.
 * @param {Analysis} a @param {T} t @returns {string}
 */
const requiredLabel = (a, t) => (a.unit === 'replicate' ? t('requiredReplicates') : `${t('requiredN')}${unitSuffix(a, t)}`);

/** Der Ergebnissatz je Einheit von n. */
const SUMMARY_KEYS = Object.freeze({
  sample: 'resultSummary', group: 'resultSummary', pair: 'resultSummaryPairs', replicate: 'resultSummaryReplicates',
});

/**
 * Das erforderliche n als Text; über dem Deckel z. B. „> 5.000“, ohne mögliches n ein Strich.
 * @param {Analysis} a @param {string} lang @returns {string}
 */
export function nText(a, lang) {
  if (a.nRequired === null) return '—';
  return a.capExceeded ? `> ${formatNumber(a.cap, lang)}` : formatNumber(a.nRequired, lang);
}

/**
 * Der Gesamtumfang als Text; über dem Deckel z. B. „> 10.000“.
 * @param {Analysis} a @param {string} lang @returns {string}
 */
export function totalText(a, lang) {
  if (a.totalN === null) return '—';
  return a.capExceeded ? `> ${formatNumber(a.perN * a.cap, lang)}` : formatNumber(a.totalN, lang);
}

/**
 * Kopfzeile des Satzes: „Erforderliches n (je Gruppe): 42“.
 * @param {Analysis} a @param {T} t @param {string} lang @returns {string}
 */
export function summaryStrong(a, t, lang) {
  return `${requiredLabel(a, t)}: ${nText(a, lang)}`;
}

/**
 * Der erklärende Satz; über dem Deckel der Hinweis.
 * @param {Analysis} a @param {T} t @param {string} lang @returns {string}
 */
export function summaryText(a, t, lang) {
  if (a.blocked === 'equal') return t('noDifference');
  if (a.blocked === 'design') return t('tooFewRuns');
  if (a.nRequired === null) return t('againstDirection');
  if (a.capExceeded) return t('nOverflow', { cap: formatNumber(a.cap, lang) });
  return t(SUMMARY_KEYS[a.unit], {
    n: formatNumber(a.nRequired, lang),
    total: totalText(a, lang),
    power: powerPct(a.power, lang),
    alpha: formatNumber(a.alpha, lang),
  });
}

/**
 * Die Effektgröße mit drei Nachkommastellen; eine kleine Differenz (unter 0,1)
 * mit drei geltenden Stellen, sonst stünde dort 0,000.
 * @param {Analysis} a @param {string} lang @returns {string}
 */
function effectText(a, lang) {
  const size = Math.abs(a.effectValue);
  if (a.effectKey !== 'difference' || size >= 0.1 || size === 0) return formatNumber(a.effectValue, lang, { decimals: 3 });
  return formatNumber(a.effectValue, lang, { decimals: Math.min(12, 2 - Math.floor(Math.log10(size))) });
}

/**
 * Die Werte und Beschriftungen der Kennzahlzellen.
 * @param {Analysis} a @param {T} t @param {string} lang
 * @returns {{ n: string, nLabel: string, power: string, alpha: string, effect: string, effectLabel: string, total: string, totalLabel: string, exact: string }}
 */
export function kpiOf(a, t, lang) {
  return {
    n: nText(a, lang),
    nLabel: requiredLabel(a, t),
    power: `${powerPct(a.power, lang)}%`,
    alpha: formatNumber(a.alpha, lang),
    effect: effectText(a, lang),
    effectLabel: t(a.effectKey),
    total: totalText(a, lang),
    totalLabel: t(a.unit === 'replicate' ? 'totalRuns' : 'totalN'),
    exact: a.exactPower === null ? '' : `${formatNumber(a.exactPower * 100, lang, { decimals: 1 })}%`,
  };
}

/**
 * Die Konfiguration der Power-Kurve für das Widget `scatter-chart`, wie die
 * Altform sie zeichnete. Role keys: series `power`, `n-required`, line
 * `l:target-power`.
 * @param {Analysis} a @param {T} t @param {string} lang
 * @returns {object}
 */
export function powerChartOf(a, t, lang) {
  const pct = powerPct(a.power, lang);
  const solution = a.nRequired !== null && !a.capExceeded;
  return {
    title: t('sectionCurve'),
    xLabel: a.unit === 'replicate' ? t('replicates') : `n${unitSuffix(a, t)}`,
    yLabel: `${t('power')} (%)`,
    showLegend: false,
    xMin: 0,
    yMin: 0,
    yMax: 100,
    yDec: 0,
    xDec: 0,
    moduleRefLines: [{
      key: 'l:target-power',
      dir: 'h',
      value: a.power * 100,
      label: `${t('targetPower')}: ${pct}%`,
      dash: 'dash',
      width: 1.5,
      color: 'var(--color-error)',
    }],
    series: [
      {
        key: 'power',
        name: t('power'),
        color: 'var(--color-chart-1)',
        markerSize: 3,
        strokeWidth: 0.5,
        x: a.curve.map((p) => p.n),
        y: a.curve.map((p) => p.power * 100),
        symbol: 'circle',
        connectLine: { show: true, dash: 'solid', width: 2, color: 'var(--color-chart-1)' },
      },
      ...(solution ? [{
        key: 'n-required',
        name: `n = ${a.nRequired}`,
        color: 'var(--color-accent)',
        markerSize: 8,
        strokeWidth: 2,
        x: [a.nRequired],
        y: [a.power * 100],
        symbol: 'diamond',
      }] : []),
    ],
  };
}
