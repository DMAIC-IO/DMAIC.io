/**
 * D.Mike — Regression: Anzeige.
 *
 * Reine Funktionen für Kennzahlen, ANOVA- und Koeffiziententabelle, den
 * Hinweis der Versuchsvorgabe und die Prognose in der App-Sprache. Die
 * Zahlen kommen aus dem vollen Ergebnis der Rechnung (`analyze.js`); hier
 * wird nur formatiert, sortiert und mit Klassen versehen. Kein DOM.
 */
import { alphaText } from './charts.js';
import { formatNumber, formatPercent, roundTo, decimalSeparator } from '../../../core/number-format.js';
import { anovaOf } from '../domain/analyze.js';
import { dependsOnCenter } from '../domain/centering.js';
import { coefficientRows, ERROR_NAMES, lastErrorName, upperErrors } from '../domain/tables.js';

/** @typedef {(key: string, params?: object) => string} T */

/**
 * i18n key of the note that the statistics are on the ln scale;
 * `null` when neither x nor y is transformed (polynomial, or no result).
 * @param {any} r full result
 * @returns {'scaleNoteY'|'scaleNoteX'|'scaleNoteXY'|null}
 */
export function scaleNoteKey(r) {
  const y = r?.yScale === 'ln';
  const x = r?.xScale === 'ln';
  if (y && x) return 'scaleNoteXY';
  if (y) return 'scaleNoteY';
  return x ? 'scaleNoteX' : null;
}

/** Strich für fehlende Werte (Altform). */
export const EN_DASH = '–';
/** Das Zeichen der Vorhersage. */
export const Y_HAT = 'Ŷ';

/**
 * Eine Zahl mit `d` Nachkommastellen; Beträge ab 10⁶ oder unter 10⁻⁴ (außer 0)
 * in Exponentialschreibweise (Altform `fmt`); Dezimalzeichen der Sprache.
 * @param {number|null|undefined} v @param {string} lang @param {number} [d]
 * @returns {string}
 */
export function fmt(v, lang, d = 4) {
  if (v == null || !Number.isFinite(v)) return EN_DASH;
  const abs = Math.abs(v);
  if (abs !== 0 && (abs >= 1e6 || abs < 1e-4)) return v.toExponential(d).replace('.', decimalSeparator(lang));
  return formatNumber(v, lang, { decimals: d });
}

/**
 * Ein p-Wert mit vier Stellen, unter 0,0001 als „< 0,0001“.
 * @param {number|null|undefined} p ohne Wert ein Strich @param {string} lang @returns {string}
 */
export function fmtP(p, lang) {
  if (p == null) return EN_DASH;
  return p < 0.0001 ? `< ${formatNumber(0.0001, lang, { decimals: 4 })}` : formatNumber(p, lang, { decimals: 4 });
}

/**
 * Klasse einer R²-Kennzahl.
 * @param {number} v @returns {string}
 */
const r2Class = (v) => (v >= 0.8 ? 'dmike-kpi--good' : v >= 0.5 ? 'dmike-kpi--warn' : 'dmike-kpi--bad');

/**
 * Die Kennzahlen des gezeigten Modells, je Schlüssel Wert, Klasse und
 * Tooltip; `r2pred` ist `null` ohne vorhergesagtes R².
 * @param {any} r @param {number} alpha @param {T} t @param {string} lang
 * @returns {Record<string, { value: string, mod: string, tip: string }|null>}
 */
export function kpisOf(r, alpha, t, lang) {
  // R² is 1 in every saturated model and says nothing about its quality.
  const r2 = r.saturated ? '' : r2Class(r.R2);
  const pClass = r.fPVal == null ? '' : r.fPVal < alpha ? 'dmike-kpi--good' : r.fPVal < alpha * 2 ? 'dmike-kpi--warn' : 'dmike-kpi--bad';
  const r2p = r.R2pred ?? null;
  return {
    r2: { value: fmt(r.R2, lang), mod: r2, tip: t('tipR2') },
    adjR2: { value: fmt(r.adjR2, lang), mod: r2, tip: t('tipAdjR2') },
    r2pred: r2p != null ? { value: fmt(r2p, lang), mod: r2Class(r2p), tip: t('tipPredR2') } : null,
    se: { value: fmt(r.Se, lang), mod: '', tip: t('tipStdError') },
    f: { value: fmt(r.Fstat, lang, 2), mod: '', tip: t('tipFStat') },
    p: { value: fmtP(r.fPVal, lang), mod: pClass, tip: t('tipPValueF') },
    dw: { value: fmt(r.dw, lang, 3), mod: '', tip: t('tipDurbinWatson') },
  };
}

/**
 * Die Reiter zum Ergebnis; Effekte, Haupteffekte und Wechselwirkungen nur
 * bei mehreren X.
 * @param {any} r @param {T} t @returns {Array<{ id: string, label: string }>}
 */
export function tabsOf(r, t) {
  const multi = Boolean(r.multiX && r.xCount > 1);
  const tabs = [
    { id: 'scatter', label: multi ? t('tabActualVsPredicted') : t('tabRegression') },
    ...(multi && r.spec?.terms.length > 0 ? [{ id: 'effects', label: t('tabEffects') }] : []),
    // All residuals of a saturated model are 0.
    ...(r.saturated ? [] : [
      { id: 'residuals', label: t('tabResiduals') },
      { id: 'order', label: t('tabOrder') },
      { id: 'qq', label: t('tabQQ') },
      { id: 'histogram', label: t('tabHistogram') },
    ]),
    // A mixed model has no sums of squares per term.
    ...(r.splitPlot?.mixed ? [] : [{ id: 'ss-pie', label: t('tabSSPie') }]),
  ];
  if (multi) tabs.push({ id: 'main-effects', label: t('tabMainEffects') }, { id: 'interaction', label: t('tabInteraction') });
  return tabs;
}

/**
 * Klassen einer Zeile mit p-Wert.
 * @param {number|null|undefined} p @param {number} alpha
 * @returns {{ pSig: string, trClass: string }}
 */
function sigClasses(p, alpha) {
  if (p == null || !Number.isFinite(p)) return { pSig: '', trClass: '' };
  return p < alpha ? { pSig: 'reg__td--sig', trClass: 'reg__tr--sig' } : { pSig: 'reg__td--not-sig', trClass: 'reg__tr--not-sig' };
}

/**
 * Die ANOVA-Tabelle als Texte.
 * @param {any} r @param {number} alpha @param {string} lang @param {T} t
 */
export function anovaView(r, alpha, lang, t) {
  const a = anovaOf(r);
  if (!a) return null;
  const reg = sigClasses(a.regression.p, alpha);
  const int = (/** @type {number|null|undefined} */ v) => (v == null ? '' : formatNumber(v, lang));
  const upper = upperErrors(a);
  return {
    splitPlot: upper.length > 0, mixed: Boolean(r.splitPlot?.mixed),
    varSp: fmt(a.error.variance, lang), errorLabel: t(lastErrorName(a)),
    upperErrors: upper.map(({ key, name, row }) => ({
      key, ref: key === 'blockError' ? 'block-error' : 'whole-plot-error', label: t(name),
      ss: fmt(row.ss, lang), df: int(row.df), ms: fmt(row.ms, lang), variance: fmt(row.variance, lang),
    })),
    regRowClass: reg.trClass, pSig: reg.pSig,
    ssr: fmt(a.regression.ss, lang), dfReg: int(a.regression.df), msr: fmt(a.regression.ms, lang),
    fstat: fmt(a.regression.f, lang), fp: fmtP(a.regression.p, lang),
    sse: fmt(a.error.ss, lang), dfRes: int(a.error.df), mse: fmt(a.error.ms, lang),
    sst: fmt(a.total.ss, lang), dfTot: int(a.total.df),
    termRows: a.terms.map((row) => {
      const c = sigClasses(row.p, alpha);
      return {
        id: row.term, label: row.term,
        ss: fmt(row.ss, lang), df: int(row.df), ms: fmt(row.ms, lang), f: fmt(row.f, lang),
        p: Number.isFinite(row.p) ? fmtP(row.p, lang) : EN_DASH,
        pSig: c.pSig, trClass: `${c.trClass} reg__tr--term`.trim(),
        dfError: fmt(row.dfError, lang, 2),
        testedAgainst: row.testedAgainst ? t(ERROR_NAMES[row.testedAgainst]) : '',
      };
    }),
  };
}

/**
 * Eine Zeile der Koeffiziententabelle.
 * @typedef {object} CoefRow
 * @property {string} key
 * @property {string} label
 * @property {string} dataTerm  Term für `setTerm`
 * @property {boolean} checked
 * @property {boolean} cbDisabled
 * @property {string} trClass
 * @property {string} termClass
 * @property {boolean} blockHeader
 * @property {string} [blockDf]
 * @property {string} coef
 * @property {string} ci
 * @property {string} se
 * @property {string} t
 * @property {string} p
 * @property {string} pSig
 * @property {string} vif
 * @property {string} vifFull
 * @property {string} vifClass
 */

/**
 * Die Koeffiziententabelle wie die Altform (`coefView`): Blöcke bei
 * kategorialen Prädiktoren, ausgeschlossene Terme am Ende, wahlweise nach
 * p-Wert absteigend.
 * @param {any} r @param {number} alpha @param {boolean} sortByP @param {string} lang
 * @returns {{ rows: CoefRow[], canExclude: boolean, hasDetails: boolean, hasVIF: boolean }}
 */
export function coefView(r, alpha, sortByP, lang) {
  if (!r) return { rows: [], canExclude: false, hasDetails: false, hasVIF: false };
  const { rows, hasDetails, hasVIF } = coefficientRows(r, sortByP);

  /** @param {import('../domain/tables.js').CoefEntry} e @returns {CoefRow} */
  const view = (e) => {
    const base = {
      key: e.key, label: e.label, dataTerm: e.termId, checked: true, cbDisabled: false, trClass: '', termClass: '', blockHeader: false,
      coef: '', ci: '', se: '', t: '', p: '', pSig: '', vif: '', vifFull: '', vifClass: '',
    };
    if (e.kind === 'excluded') return { ...base, checked: false, trClass: 'reg__tr--excluded' };
    if (e.kind === 'block') {
      const s = e.summary;
      const c = sigClasses(s?.pValue, alpha);
      return {
        ...base, trClass: `reg__tr--block ${c.trClass}`.trim(), termClass: 'reg__td--block-header', blockHeader: true,
        blockDf: `df=${formatNumber(/** @type {number} */ (e.df), lang)}`,
        coef: EN_DASH, t: s ? fmt(s.fStat, lang) : '', p: s && Number.isFinite(s.pValue) ? fmtP(s.pValue, lang) : EN_DASH, pSig: c.pSig,
      };
    }
    const c = e.coef;
    const isPart = e.kind === 'part';
    const sig = hasDetails ? sigClasses(c?.pval, alpha) : { pSig: '', trClass: '' };
    const v = e.vif ?? null;
    const vf = e.vifFull ?? null;
    return {
      ...base, cbDisabled: Boolean(e.isIntercept || isPart), trClass: sig.trClass, termClass: isPart ? 'reg__td--term-indent' : '',
      coef: fmt(c?.coeff, lang),
      ci: hasDetails && c?.ciLow != null && c?.ciHigh != null ? `[${fmt(c.ciLow, lang)}; ${fmt(c.ciHigh, lang)}]` : '',
      se: hasDetails ? fmt(c?.se, lang) : '', t: hasDetails ? fmt(c?.t, lang) : '',
      p: hasDetails ? (c?.pval != null ? fmtP(c.pval, lang) : EN_DASH) : '', pSig: sig.pSig,
      vif: hasVIF ? (v != null ? fmt(v, lang, 2) : EN_DASH) : '',
      vifFull: vf != null && v != null && Math.abs(vf - v) > 0.005 ? `(${fmt(vf, lang, 2)})` : '',
      vifClass: v != null && v > 10 ? 'reg__td--not-sig' : (v != null && v > 5 ? 'reg__td--vif-warn' : ''),
    };
  };
  return { rows: rows.map(view), canExclude: Boolean(r.allTerms), hasDetails, hasVIF };
}

/** @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor */

/**
 * Die Zeilen des Hinweises einer Versuchsvorgabe.
 * @param {{ aliased: Array<{ term: string, with: string[] }>, saturated: string[] }|null} n @param {T} t
 * @returns {string[]}
 */
export function designNoticeLines(n, t) {
  if (!n) return [];
  const lines = n.aliased.map((a) => t('designNoticeAliased', { term: a.term, with: a.with.join(', ') }));
  if (n.saturated.length > 0) lines.push(t('designNoticeSaturated', { terms: n.saturated.join(', ') }));
  return lines;
}

/**
 * What to know about the tests of a split-plot model: the reason without
 * them, otherwise what is different from an ordinary ANOVA.
 * @param {any} r full result @param {T} t
 * @returns {string[]} empty without a whole plot column
 */
export function splitPlotLines(r, t) {
  const sp = r?.splitPlot;
  if (!sp) return [];
  if (sp.reason) return [t(`${sp.blocks ? 'blockReason' : 'splitPlotReason'}_${sp.reason}`, { terms: sp.missing.join(', ') })];
  if (sp.blocks) return blockLines(sp, t);
  const lines = [t(sp.mixed ? 'splitPlotInfoReml' : 'splitPlotInfo')];
  if ((sp.mixed ? sp.mixed.wholePlotErrorDf : sp.anova.wholePlotError.df) < 1) lines.push(t('splitPlotNoWholePlotError'));
  if (sp.mixed?.variances.wholePlot < 0) lines.push(t('splitPlotNegativeVariance'));
  return lines;
}

/**
 * What to know about the tests of a model with random blocks.
 * @param {any} sp its split-plot analysis @param {T} t
 * @returns {string[]}
 */
function blockLines(sp, t) {
  if (sp.blocks === 'nested') {
    const { block, wholePlot } = sp.mixed.variances;
    return [t('blocksInfoWholePlots'), ...(block < 0 ? [t('blocksNegativeVariance')] : []), ...(wholePlot < 0 ? [t('splitPlotNegativeVariance')] : [])];
  }
  const lines = [t(sp.mixed ? 'blocksInfoReml' : 'blocksInfo')];
  if ((sp.mixed ? sp.mixed.wholePlotErrorDf : sp.anova.wholePlotError.df) < 1) lines.push(t('blocksNoBlockError'));
  if (sp.mixed?.variances.wholePlot < 0) lines.push(t('blocksNegativeVariance'));
  return lines;
}

/**
 * What centered tests hold for, or why they are not centered.
 * Without tests only the coefficients are meant. A split-plot model names
 * missing terms among its own notices.
 * @param {any} r full result @param {T} t
 * @returns {string[]} empty when there is nothing to center
 */
export function centeringLines(r, t) {
  const c = r?.centering;
  if (!c) return [];
  const mean = c.reference === 'mean';
  if (c.points.length === 0) {
    return r.splitPlot ? [] : [t(mean ? 'centeredHierarchyMean' : 'centeredHierarchy', { terms: c.missing.join(', ') })];
  }
  if (!dependsOnCenter(r.spec)) return [t('centeredInterceptOnly')];
  if (r.saturated || r.splitPlot?.reason) return [t(mean ? 'centeredInfoCoefficientsMean' : 'centeredInfoCoefficients')];
  return [t(mean ? 'centeredInfoMean' : 'centeredInfo')];
}

/**
 * Lower-order terms a model lacks. Centered and split-plot models name them
 * in their own notices.
 * @param {any} r full result @param {T} t
 * @returns {string[]}
 */
export function hierarchyLines(r, t) {
  const missing = r?.missingLowerTerms ?? [];
  if (missing.length === 0 || r.centering || r.splitPlot) return [];
  return [t('hierarchyMissing', { terms: missing.join(', ') })];
}

/** Reasons of the effects with a text of their own; the others are those of the split-plot analysis. */
const EFFECTS_REASONS = ['hierarchy', 'unbalanced'];
/** Error degrees of freedom up to which the t limit is too high to be of much use. */
const FEW_DF = 2;

/**
 * What to know about the effects of the whole model: the reason without them,
 * otherwise the terms left out and what the values hold for.
 * @param {import('../domain/effects.js').Effects|null} e @param {T} t
 * @param {any} [r] full result; the tables agree if it is centered or centering changes nothing
 * @returns {string[]} empty without effects
 */
export function effectsLines(e, t, r) {
  if (!e) return [];
  const other = r?.splitPlot?.blocks ? 'blockReason' : 'splitPlotReason';
  if (e.reason) return [t(`${EFFECTS_REASONS.includes(e.reason) ? 'effectsReason' : other}_${e.reason}`, { terms: e.missing.join(', ') })];
  const same = Boolean(r && (r.centering?.points.length > 0 || !dependsOnCenter(r.spec)));
  // Terms of several columns are shown there, and no term is left out for mixing errors.
  const omitted = e.groups[0]?.method === 'p' ? 'effectsOmittedP' : 'effectsOmitted';
  const centered = r?.centering?.reference === 'mean' ? 'effectsCenteredMean' : 'effectsCentered';
  return [...(e.omitted.length > 0 ? [t(omitted, { terms: e.omitted.join(', ') })] : []), t(same ? centered : 'effectsCenteredOnly')];
}

/**
 * The limit of a group in words, or why there is none.
 * @param {import('../domain/effects.js').EffectGroup} g @param {number} alpha @param {T} t @param {string} lang
 * @returns {string[]}
 */
export function effectGroupLines(g, alpha, t, lang) {
  if (g.reason) return [t(`effectsReason_${g.reason}`)];
  if (g.method === 'p') return [t('effectsLimitP', { alpha: alphaText(alpha, lang) }), t('effectsScaleP')];
  const limit = fmt(g.limit, lang);
  const decimals = String(roundTo(alpha * 100, 2)).split('.')[1]?.length ?? 0;
  const level = formatPercent(alpha, lang, decimals);
  if (g.method === 'lenth') return [t('effectsLimitLenth', { limit, pse: fmt(g.pse, lang), alpha: level })];
  const lines = [t('effectsLimitT', { limit, df: formatNumber(/** @type {number} */ (g.df), lang), alpha: level })];
  if (/** @type {number} */ (g.df) <= FEW_DF) lines.push(t('effectsFewDf'));
  return lines;
}

/**
 * Die Zeile „Ŷ(…) = …“ einer Vorhersage.
 * @param {Array<{ id: string, label: string, kind: string }>} predictors
 * @param {Record<string, number|string>} values die gelesenen Werte je id
 * @param {number} yHat @param {string} lang @returns {string}
 */
export function predictLine(predictors, values, yHat, lang) {
  const parts = predictors.map((p) => {
    if (p.kind === 'categorical') return `${p.label}=${values[p.id]}`;
    const v = fmt(/** @type {number} */ (values[p.id]), lang, 3);
    return p.kind === 'single' ? v : `${p.label}=${v}`;
  });
  return `${Y_HAT}(${parts.join(', ')}) = ${fmt(yHat, lang)}`;
}
