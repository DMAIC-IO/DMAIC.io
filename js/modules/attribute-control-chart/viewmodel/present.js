/**
 * D.Mike — Attributive Regelkarte: Anzeige.
 *
 * Reine Funktionen von der Rechnung (domain/analyze.js) zu Texten, Klassen
 * und der Diagramm-Konfiguration. `t` übersetzt im Modul, `gt` global.
 */
import { uniqueViolations, signalIndices, baselineEndOf } from '../domain/analyze.js';
import { asList } from '../domain/limits.js';
import { formatNumber } from '../../../core/number-format.js';
import { dateLabel } from '../../../core/local-date.js';

/**
 * Mittel einer Grenze (Liste bei je Punkt wechselnden Grenzen), ein Einzelwert
 * bleibt unverändert. Nicht-endliche Werte werden nicht herausgefiltert: sie
 * machen das Mittel nicht-endlich, wie bisher (die Anzeige zeigt dann `NaN`).
 * @param {number|number[]} v
 * @returns {number}
 */
export function meanOf(v) {
  return Array.isArray(v) ? v.reduce((s, x) => s + x, 0) / Math.max(1, v.length) : v;
}

/** @typedef {NonNullable<ReturnType<typeof import('../../../core/point-labels.js').pointLabels>>} PointLabels */

/**
 * The stage names as shown: dates in the app language, `''` for a stage without a name.
 * @param {{ stageNames: string[] }} analysis @param {string} lang @returns {string[]}
 */
const stageNamesOf = (analysis, lang) => analysis.stageNames.map((name) => dateLabel(name, lang));

/**
 * The name of the last stage, which the figures describe; `''` without a name.
 * @param {{ stageNames: string[] }} analysis @param {string} lang @returns {string}
 */
export const lastStageName = (analysis, lang) => stageNamesOf(analysis, lang).at(-1) ?? '';

/**
 * Kennzahlenleiste (mit Stufen: der letzten Stufe): Mittellinie, gemittelte Grenzen, verletzende Punkte, verwertete Punkte.
 * @param {any} analysis Ergebnis von analyzeState, oder null
 * @param {string} lang Sprache der Zahlen
 * @returns {{ cl: string, uclMean: string, lclMean: string, limitsLabel: string, variableLimits: boolean,
 *   violationCount: number, valid: number, stage: number, stageName: string, fixed: boolean }|null} `stage`: Nummer der
 *   beschriebenen Stufe, 0 ohne Stufen; `stageName`: ihr Name aus der Stage-Spalte, sonst leer; `fixed`: Mittellinie aus dem historischen Wert
 */
export function kpisOf(analysis, lang) {
  if (!analysis?.result) return null;
  const r = analysis.last;
  return {
    cl: Number.isFinite(r.cl) ? formatNumber(r.cl, lang, { decimals: 4 }) : '–',
    uclMean: formatNumber(meanOf(r.ucl), lang, { decimals: 3 }),
    lclMean: formatNumber(meanOf(r.lcl), lang, { decimals: 3 }),
    limitsLabel: r.variableLimits ? 'UCL̄ / LCL̄' : 'UCL / LCL',
    variableLimits: Boolean(r.variableLimits),
    violationCount: signalIndices(analysis.violations).length,
    valid: analysis.valid,
    stage: analysis.stages.length ? analysis.stages.length + 1 : 0,
    stageName: lastStageName(analysis, lang),
    fixed: analysis.fixed,
  };
}

/**
 * Stabilitätsmarke; gezählt werden alle Regelverletzungen (nicht entdoppelt).
 * @param {any} analysis
 * @param {(key: string, params?: object) => string} t
 * @returns {{ stable: boolean, text: string, icon: string, cls: string }|null}
 */
export function badgeOf(analysis, t) {
  if (!analysis?.result) return null;
  const count = analysis.violations.length;
  const stable = count === 0;
  return {
    stable,
    text: stable ? t('stable') : t('unstable', { count }),
    icon: stable ? 'status.ok' : 'status.warning',
    cls: stable ? 'attr-cc__badge--stable' : 'attr-cc__badge--unstable',
  };
}

/**
 * Date (in the app locale) and user of an annotation, joined by " · "; empty parts are omitted.
 * @param {{ date?: string, user?: string }|undefined} ann
 * @param {string} lang
 * @returns {string}
 */
function annMetaOf(ann, lang) {
  return [dateLabel(ann?.date ?? '', lang), ann?.user ?? ''].filter(Boolean).join(' · ');
}

/**
 * Zeilen der Verletzungsliste, mit der Anmerkung des Punkts.
 * @param {any} analysis
 * @param {(key: string, params?: object) => string} gt globales i18n.t
 * @param {Record<string, { comment: string, date?: string, user?: string }>} [annotations] Anmerkungen je Punkt
 * @param {string} [lang] App-Sprache für das Datum der Anmerkung
 * @returns {{ key: string, index: number, idx: string, rule: string, desc: string, hasAnn: boolean, annText: string, annMeta: string }[]}
 */
export function violationRowsOf(analysis, gt, annotations = {}, lang = 'de') {
  return uniqueViolations(analysis?.violations ?? []).map((v) => {
    const ann = annotations[v.index];
    return {
      key: `${v.index}-${v.ruleId}`,
      index: v.index,
      idx: gt('common.pointLabel', { n: v.index + 1 }),
      rule: gt('common.ruleLabel', { n: v.ruleId }),
      desc: gt(`common.nelsonAttr.${v.ruleId}.short`),
      hasAnn: Boolean(ann),
      annText: ann?.comment ?? '',
      annMeta: annMetaOf(ann, lang),
    };
  });
}

/**
 * Konfiguration des Regelkarten-Widgets. Gespeicherte Bearbeitungen der
 * Instanz liegen im Modellzustand (`controlChartEdits`).
 * @param {any} analysis
 * @param {{ chartTypeId: string, baselineCount: number|null }} model
 * @param {(key: string, params?: object) => string} t
 * @param {string} [lang] app language, for dates as stage names
 * @param {PointLabels|null} [axis] labels of the points for the x axis; without them it counts the samples
 * @returns {object|null}
 */
export function controlChartOf(analysis, model, t, lang = 'de', axis = null) {
  if (!analysis?.result) return null;
  const r = analysis.result;
  const staged = analysis.stages.length > 0;
  return {
    title: '',
    xLabel: axis ? axis.name : t('xLabelSample'),
    yLabel: t(`yLabel_${model.chartTypeId}`),
    showLegend: false,
    showTitle: false,
    values: r.values, cl: asList(r.cl), ucl: asList(r.ucl), lcl: asList(r.lcl),
    ...(r.sigma == null ? {} : { sigma: asList(r.sigma) }),
    violationIndices: [...new Set(signalIndices(analysis.violations))],
    // The baseline counts neither with stages nor with a historical value.
    baselineEnd: staged || analysis.fixed ? null : baselineEndOf(model.baselineCount, r.values.length),
    // Always named, empty without stages or label column: `chart.update` merges, a
    // missing key would keep the lines and texts of a cleared input.
    stageBoundaries: [...analysis.stages],
    stageNames: stageNamesOf(analysis, lang),
    labels: axis ? [...axis.labels] : [],
    usl: null, lsl: null,
    showZones: !r.variableLimits,
  };
}
