/**
 * D.Mike — Multi-Vari: Lauf und Anzeige (rein, ohne DOM).
 *
 * `analysisRun` ist der Lauf des auto-Tasks `analysis`: Stand lesen,
 * abbrechbar warten, rechnen. `buildStrips` macht aus dem Ergebnis und den
 * Anzeigeschaltern die Konfiguration je Diagrammstreifen; die übrigen
 * Funktionen liefern Texte und Kennzahlen der Ansicht.
 */
import {
  analyze, vcTermRows, pickLargestTerm, interpretationKey, intOrDash as dashInt,
  totalSdValue, totalPercentValue, isUnbalanced, hasClampedTerm,
} from '../domain/analysis.js';
import { formatNumber } from '../../../core/number-format.js';
import { logStripRange } from '../../../core/chart/strip-range.js';
import { readInputs } from '../domain/inputs.js';
import { termLabel } from '../domain/tables.js';

/** Wartezeit vor dem Rechnen: eine schnelle Folge von Änderungen rechnet einmal. */
export const RERUN_DELAY = 120;

/** Alter `chartEdits`-Schlüssel des ersten Streifens. */
const LEGACY_EDIT_KEY = 'multi-vari';

/** @typedef {(key: string, params?: object) => string} Translate */

/**
 * Das gerechnete Ergebnis.
 * @typedef {object} Result
 * @property {Strip[]} strips  Diagrammzeilen
 * @property {string[]} seriesLevels  Stufen des Serienfaktors
 * @property {string[]} factorNames  Faktoren in Rollenreihenfolge
 * @property {number|null} grandMean  Gesamtmittelwert
 * @property {number} n  verwertete Messwerte
 * @property {number} droppedRows  verworfene Zeilen
 * @property {string[]} warnings  Warnkennungen
 * @property {number} yMin  kleinster Wert
 * @property {number} yMax  größter Wert
 * @property {boolean} balanced  ausgewogener Plan
 * @property {number} panelCount  Panels
 * @property {Limit[]} limits  überschrittene Darstellungsgrenzen
 * @property {boolean} renderable  darstellbar
 * @property {Vc|null} vc  Varianzkomponenten
 */

/**
 * @typedef {object} Strip
 * @property {number} idx  Zeilennummer
 * @property {string} rowLevel  Stufe des Panelzeilenfaktors
 * @property {Panel[]} panels  Panels
 */

/**
 * @typedef {object} Panel
 * @property {string} panelLevel  Stufe des Panelspaltenfaktors
 * @property {Group[]} groups  Gruppen auf der X-Achse
 */

/**
 * @typedef {object} Group
 * @property {string} level  Stufe des X-Faktors
 * @property {number|null} mean  Gruppenmittel
 * @property {Series[]} series  besetzte Serien
 */

/**
 * @typedef {object} Series
 * @property {string} level  Stufe des Serienfaktors
 * @property {number[]} values  Einzelmessungen
 * @property {number} mean  Mittel der Zelle
 */

/**
 * @typedef {object} Limit
 * @property {string} code  überschrittene Grenze
 * @property {string} column  verantwortliche Spalte
 * @property {number} count  tatsächliche Zahl
 * @property {number} max  erlaubte Zahl
 */

/**
 * @typedef {object} Vc
 * @property {'nested'|'crossed'} modelForm  Modellform
 * @property {'anova'|'reml'} estimator  Schätzer, der gerechnet hat
 * @property {boolean} balanced  ausgewogener Plan
 * @property {number} n  Messwerte
 * @property {VcTerm[]} terms  Terme, zuletzt der Rest
 * @property {number} totalVariance  Gesamtvarianz
 * @property {boolean|null} converged  nur bei REML
 * @property {number|null} iterations  nur bei REML
 * @property {string[]} warnings  Warnkennungen
 */

/**
 * @typedef {object} VcTerm
 * @property {string} id  Kennung
 * @property {string} label  Name
 * @property {number|null} df  Freiheitsgrade
 * @property {number|null} ss  Quadratsumme
 * @property {number|null} ms  mittlere Quadratsumme
 * @property {number} variance  Varianzkomponente
 * @property {number} sd  Standardabweichung
 * @property {number} percent  Anteil an der Gesamtvarianz
 * @property {boolean} clamped  auf 0 gesetzt
 */

/**
 * Der Wert des Laufs `analysis`.
 * @typedef {object} Analysis
 * @property {Result|null} result  Ergebnis, oder null ohne Messwertspalte bzw. bei einem Fehler vor der Zerlegung
 * @property {'errNeedFactors'|'errNoData'|'errCompute'|null} error  Fehlerschlüssel
 * @property {string|null} message  Text der Engine bei errCompute
 */

/**
 * Abbrechbare Pause.
 * @param {number} ms @param {AbortSignal} signal @returns {Promise<void>}
 */
export function pause(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const timer = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve(); }, ms);
    function onAbort() { clearTimeout(timer); reject(signal.reason); }
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Der Lauf des auto-Tasks `analysis`. `this` ist das Viewmodel; es liest
 * Spalten über `this.column(ref)` (dahinter `ctx.source`). Alles, was vor dem
 * ersten `await` gelesen wird, startet den Lauf bei einer Änderung neu.
 * @param {typeof analyze} [compute] die Rechnung
 * @returns {(this: any, args: object, ctl: { signal: AbortSignal }) => Promise<Analysis>}
 */
export function analysisRun(compute = analyze) {
  return async function run(_args, { signal }) {
    const input = readInputs(this.model, (ref) => this.column(ref));
    await pause(RERUN_DELAY, signal);
    signal.throwIfAborted();
    const { result, error, message } = compute(input);
    return { result, error, message: message ?? null };
  };
}

/** @param {number} i Streifenindex @returns {string} alter `chartEdits`-Schlüssel */
const legacyEditKey = (i) => (i === 0 ? LEGACY_EDIT_KEY : `${LEGACY_EDIT_KEY}#${i + 1}`);

/**
 * The positive range over all strips for the log axis.
 * @param {Result} result
 * @returns {ReturnType<typeof logStripRange>}
 */
const logRangeOf = (result) => logStripRange(result.strips
  .flatMap((s) => s.panels.flatMap((p) => p.groups.flatMap((g) => g.series.map((x) => x.values)))));

/**
 * Konfiguration je Diagrammstreifen. Alle Streifen teilen y-Domäne und
 * Referenzlinie; nur der letzte trägt die X-Beschriftung. Über einer
 * Größengrenze (`renderable === false`) gibt es keine Streifen.
 * @param {Result|null} result
 * @param {{ showPoints: boolean, connectMeans: boolean, showGroupMean: boolean, showRefLine: boolean, logY: boolean, yLabel: string, refLabel: string }} opts
 * @returns {Array<{ key: string, legacyEditKey: string, config: object }>}
 */
export function buildStrips(result, opts) {
  if (!result || result.renderable === false) return [];
  const axisName = result.factorNames[0] || '';
  const last = result.strips.length - 1;
  const range = opts.logY ? logRangeOf(result) : null;
  const logY = range?.usable === true;
  return result.strips.map((strip, i) => ({
    key: String(strip.idx),
    legacyEditKey: legacyEditKey(i),
    config: {
      title: '',
      showTitle: false,
      xLabel: i === last ? axisName : '',
      showXLabel: i === last,
      yLabel: opts.yLabel,
      showLegend: true,
      panels: strip.panels,
      seriesLevels: result.seriesLevels,
      rowLabel: strip.rowLevel,
      refValue: opts.showRefLine ? result.grandMean : null,
      refLabel: opts.refLabel,
      sharedYMin: logY ? range.min : result.yMin,
      sharedYMax: logY ? range.max : result.yMax,
      logY,
      showPoints: opts.showPoints,
      connectMeans: opts.connectMeans,
      showGroupMean: opts.showGroupMean,
    },
  }));
}

/**
 * Fehlertext unter den Eingaben. Der Text der Engine steht nur in der Konsole
 * und in `message` (für API-Clients).
 * @param {Analysis|null} value Wert des Laufs
 * @param {string|null} runError Fehler des Laufs
 * @param {Translate} t
 * @returns {string}
 */
export function errorTextOf(value, runError, t) {
  if (runError) return t('errCompute');
  return value?.error ? t(value.error) : '';
}

/** @param {number} v @param {string} lang @returns {string} vier Nachkommastellen oder Gedankenstrich */
export const fmt = (v, lang) => (Number.isFinite(v) ? formatNumber(v, lang, { decimals: 4 }) : '–');

/** @param {number} v @param {string} lang @returns {string} eine Nachkommastelle oder Gedankenstrich */
export const pct = (v, lang) => (Number.isFinite(v) ? formatNumber(v, lang, { decimals: 1 }) : '–');

/** @param {number} v @returns {string} Ganzzahl oder Gedankenstrich */
export const intOrDash = (v) => dashInt(v);

/**
 * Warnkennungen der Engines plus `droppedRows`, wenn Zeilen verworfen wurden,
 * plus what a log axis leaves out (`logSkipped`, `logNoPositive`).
 * @param {Result|null} result @param {boolean} [logY] @returns {string[]}
 */
export function warningCodes(result, logY = false) {
  if (!result) return [];
  const codes = result.droppedRows > 0 ? [...result.warnings, 'droppedRows'] : result.warnings;
  if (!logY || result.renderable === false) return codes;
  const { usable, skipped } = logRangeOf(result);
  if (!usable) return [...codes, 'logNoPositive'];
  return skipped > 0 ? [...codes, 'logSkipped'] : codes;
}

/**
 * Text einer Warnung; Größengrenzen nennen die Spalte, die sie sprengt.
 * @param {Result|null} result @param {string} code @param {Translate} t @returns {string}
 */
export function warningText(result, code, t) {
  if (code === 'droppedRows') return t('warnDroppedRows', { count: result?.droppedRows ?? 0 });
  if (code === 'logSkipped') return t('warn_logSkipped', { count: result ? logRangeOf(result).skipped : 0 });
  const limit = (result?.limits || []).find((l) => l.code === code);
  if (limit) return t(`warn_${code}`, { col: limit.column, count: limit.count, max: limit.max });
  return t(`warn_${code}`);
}

/**
 * Kennzahlen und Tabelle der Varianzkomponenten für die Ansicht.
 * @param {Result|null} result @param {Translate} t @param {string} lang Sprache der Zahlen
 * @returns {{ terms: object[], largest: object|null, largestPercent: string, largestLabel: string,
 *   interpretation: string, totalVariance: string, totalSd: string, totalPercent: string,
 *   unbalanced: boolean, clamped: boolean }}
 */
export function vcView(result, t, lang) {
  const terms = vcTermRows(result);
  const vc = result?.vc;
  const top = pickLargestTerm(vc?.terms);
  // Without any variation every share is 0: no term is the largest.
  const largest = top && top.percent > 0 ? top : null;
  const noShare = top ? t('interpretationNone') : '';
  const largestLabel = largest ? termLabel(largest, t) : '';
  return {
    terms,
    largest,
    largestPercent: largest ? `${pct(largest.percent, lang)} %` : '–',
    largestLabel,
    interpretation: largest ? t(interpretationKey(largest), { term: largestLabel, percent: pct(largest.percent, lang) }) : noShare,
    totalVariance: fmt(vc?.totalVariance, lang),
    totalSd: fmt(totalSdValue(vc), lang),
    totalPercent: pct(totalPercentValue(vc), lang),
    unbalanced: isUnbalanced(result),
    clamped: hasClampedTerm(terms),
  };
}

/** @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor */
/**
 * Export descriptor of the factor table: role and chosen column per row;
 * null without factor rows.
 * @param {{ ref: object|null }[]} factors  factor rows of the model
 * @param {(ref: object|null) => string|null} nameOf  display name of a column reference
 * @param {Translate} t
 * @returns {TableDescriptor|null}
 */
export function factorTableDescriptor(factors, nameOf, t) {
  if (!factors?.length) return null;
  return {
    title: t('factors'),
    columns: [{ label: t('factorTableRole'), type: 'text' }, { label: t('factorTableColumn'), type: 'text' }],
    rows: factors.map((f, idx) => [t(`factorRole_${idx}`), nameOf(f.ref) ?? null]),
  };
}
