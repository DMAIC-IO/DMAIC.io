/**
 * D.Mike — Regression: the result tables (domain/tables.js)
 *
 * Table descriptors with raw values, for the table menu and for linked tables,
 * and the rows of the coefficient table that the view formats.
 */
import { finiteOrNull } from '../../../core/api/api-results.js';
import { formatNumber } from '../../../core/number-format.js';
import { withTotals } from '../../../core/table-export/descriptor.js';
import { analyze, anovaOf } from './analyze.js';

/**
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-export/descriptor.js').TableColumn} TableColumn
 * @typedef {import('../../../core/table-export/descriptor.js').TableCell} TableCell
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {(key: string, params?: object) => string} T
 */

/**
 * A row of the coefficient table.
 * `term`: one coefficient; `part`: a coefficient of a categorical term;
 * `block`: the heading of those, with the test of the whole term (`summary`);
 * `excluded`: a term left out of the model.
 * @typedef {object} CoefEntry
 * @property {'term'|'part'|'block'|'excluded'} kind
 * @property {string} key
 * @property {string} label
 * @property {string} termId
 * @property {boolean} [isIntercept]
 * @property {any} [coef]
 * @property {any} [summary]
 * @property {number} [df]
 * @property {number|null} [vif]
 * @property {number|null} [vifFull]
 */

/**
 * The rows of the coefficient table: in model order or by descending p value.
 * @param {any} r result of the fit
 * @param {boolean} [sortByP]
 * @returns {{ rows: CoefEntry[], hasDetails: boolean, hasVIF: boolean }}
 */
export function coefficientRows(r, sortByP = false) {
  const hasDetails = r.coefDetails.some((/** @type {any} */ c) => c.se != null);
  const hasVIF = Boolean(r.vif && r.vif.length > 0);
  const excluded = new Set(r.excludeTerms || []);
  const vifs = new Map((hasVIF && r.xNames ? r.xNames : []).map((/** @type {string} */ n, /** @type {number} */ i) => [n, r.vif[i]]));
  const fullVifs = new Map((hasVIF && r.vifFull && r.xNames ? r.xNames : []).map((/** @type {string} */ n, /** @type {number} */ i) => [n, r.vifFull[i]]));

  /** @param {CoefEntry} row @returns {CoefEntry} */
  const withVif = (row) => ({ ...row, vif: vifs.get(row.label) ?? null, vifFull: fullVifs.get(row.label) ?? null });
  /** @param {string} termId @returns {CoefEntry} */
  const left = (termId) => ({ kind: 'excluded', key: `ex-${termId}`, label: termId, termId });

  /** @type {CoefEntry[]} */
  const rows = [];
  if (Array.isArray(r.blockMap) && r.blockMap.length > 0) {
    /** @type {Map<string, any[]>} */
    const byBlock = new Map([['Intercept', [r.coefDetails[0]]]]);
    for (const cd of r.coefDetails.slice(1)) {
      if (!byBlock.has(cd.blockId)) byBlock.set(cd.blockId, []);
      /** @type {any[]} */ (byBlock.get(cd.blockId)).push(cd);
    }
    const blockById = new Map(r.blockMap.map((/** @type {any} */ b) => [b.id, b]));
    const summaryById = new Map((r.blocks || []).map((/** @type {any} */ b) => [b.id, b]));
    const terms = (r.allTerms || []).filter((/** @type {string} */ id) => id === 'Intercept' || !excluded.has(id));
    const groups = terms
      .map((/** @type {string} */ termId) => ({ termId, coefs: byBlock.get(termId) || [], summary: summaryById.get(termId) }))
      .filter((/** @type {any} */ g) => g.coefs.length > 0);
    if (sortByP && hasDetails) {
      const p = (/** @type {any} */ g) => (g.coefs.length > 1 ? g.summary?.pValue : g.coefs[0]?.pval) ?? -1;
      groups.sort((/** @type {any} */ a, /** @type {any} */ b) => {
        if (a.termId === 'Intercept') return -1;
        if (b.termId === 'Intercept') return 1;
        return p(b) - p(a);
      });
    }
    for (const { termId, coefs, summary } of groups) {
      if (coefs.length === 1) {
        rows.push(withVif({ kind: 'term', key: `s-${termId}`, label: termId, termId, isIntercept: termId === 'Intercept', coef: coefs[0] }));
        continue;
      }
      rows.push({ kind: 'block', key: `bh-${termId}`, label: termId, termId, summary, df: blockById.get(termId)?.df ?? coefs.length });
      for (const coef of coefs) {
        const label = coef.columnName ?? coef.term;
        rows.push(withVif({ kind: 'part', key: `sub-${termId}-${label}`, label, termId, coef }));
      }
    }
    for (const id of r.allTerms || []) if (id !== 'Intercept' && excluded.has(id)) rows.push(left(id));
  } else {
    const coefs = new Map(r.coefDetails.map((/** @type {any} */ c) => [c.term, c]));
    const list = (r.allTerms || [...coefs.keys()]).map((/** @type {string} */ term) => ({
      term, isExcluded: excluded.has(term), isIntercept: term === 'Intercept' || Boolean(coefs.get(term)?.isIntercept), coef: coefs.get(term) || null,
    }));
    if (sortByP && hasDetails) {
      list.sort((/** @type {any} */ a, /** @type {any} */ b) => {
        if (a.isIntercept) return -1;
        if (b.isIntercept) return 1;
        if (a.isExcluded !== b.isExcluded) return a.isExcluded ? 1 : -1;
        return (b.coef?.pval ?? -1) - (a.coef?.pval ?? -1);
      });
    }
    for (const { term, isExcluded, isIntercept, coef } of list) {
      rows.push(isExcluded ? left(term) : withVif({ kind: 'term', key: `l-${term}`, label: term, termId: term, isIntercept, coef }));
    }
  }
  return { rows, hasDetails, hasVIF };
}

/**
 * The reference points of a centered model, like `Temp = 160; Time = 40`, in
 * the number format of the text language (a linked table has its own), without
 * grouping like the equation next to it.
 * @param {any} r result of the fit @param {T} t
 * @returns {string} empty for a model in original units
 */
export function centeringPoints(r, t) {
  return (r?.centering?.points ?? [])
    // Ten digits: the middle of a range is not exact in binary.
    .map((/** @type {{ predictor: string, at: number }} */ p) => `${p.predictor} = ${formatNumber(Number(p.at.toPrecision(10)), t('numberLang'), { profile: 'input' })}`)
    .join('; ');
}

/**
 * Title of a table, naming the ln scale of an exponential, logarithmic or
 * power fit so an exported or linked copy still says what its numbers mean.
 * @param {any} r result of the fit @param {string} title
 * @returns {string}
 */
function scaledTitle(r, title) {
  const parts = [r.yScale === 'ln' && 'ln y', r.xScale === 'ln' && 'ln x'].filter(Boolean);
  return parts.length > 0 ? `${title} (${parts.join(', ')})` : title;
}

/**
 * The column with the reference points, only in centered units. It is data, not
 * part of the title: an update of a linked table adds or empties it, while its
 * sheet keeps the name from its creation.
 * @param {T} t @returns {TableColumn}
 */
const centeredColumn = (t) => ({ key: 'centeredAt', label: t('centeredColumn'), type: 'text' });

/** @param {string} key @param {string} label @returns {TableColumn} */
const numeric = (key, label) => ({ key, label, type: 'numeric' });

/**
 * i18n key of the error a term of a model with several errors is tested against.
 * @type {Readonly<Record<string, string>>}
 */
export const ERROR_NAMES = Object.freeze({
  wholePlot: 'sourceWholePlotError', subplot: 'sourceSubplotError', both: 'testedAgainstBoth', block: 'sourceBlocks', residual: 'sourceResiduals',
});

/**
 * The errors above the last one: differences between blocks and between whole plots.
 * @param {any} a an `anovaOf`
 * @returns {Array<{ key: 'blockError'|'wholePlotError', name: string, row: any }>} empty with a single error
 */
export const upperErrors = (a) => [
  ...(a.blockError ? [{ key: /** @type {const} */ ('blockError'), name: ERROR_NAMES.block, row: a.blockError }] : []),
  ...(a.wholePlotError ? [{ key: /** @type {const} */ ('wholePlotError'), name: ERROR_NAMES.wholePlot, row: a.wholePlotError }] : []),
];

/** i18n key of the last error. @param {any} a an `anovaOf` @returns {string} */
export const lastErrorName = (a) => (a.wholePlotError ? ERROR_NAMES.subplot : ERROR_NAMES.residual);

/**
 * The ANOVA table: regression, its terms, residuals and total. A split-plot
 * model has two error rows and a column with the error of each term; a mixed
 * model has its own table.
 * @param {any} r result of the fit, `null` without one
 * @param {T} t
 * @returns {TableDescriptor|null}
 */
export function anovaTable(r, t) {
  const a = anovaOf(r);
  if (!a) return null;
  const upper = upperErrors(a);
  const points = a.terms.length > 0 ? centeringPoints(r, t) : '';
  if (r.splitPlot?.mixed) return mixedTable(r, a, points, t);
  const row = (/** @type {string} */ label, /** @type {any} */ x) => [
    label, ...[x.ss, x.df, x.ms].map(finiteOrNull),
    ...(upper.length > 0 ? [x.testedAgainst ? t(ERROR_NAMES[x.testedAgainst]) : null] : []),
    ...[x.f, x.p].map(finiteOrNull),
    ...(points ? [x.term ? points : null] : []),
  ];
  return {
    title: scaledTitle(r, t('anovaTable')),
    columns: [
      { key: 'source', label: t('source'), type: 'text' },
      numeric('ss', 'SS'), numeric('df', 'DF'), numeric('ms', 'MS'),
      ...(upper.length > 0 ? [/** @type {TableColumn} */ ({ key: 'testedAgainst', label: t('testedAgainst'), type: 'text' })] : []),
      numeric('f', 'F'), numeric('p', t('pValue')),
      ...(points ? [centeredColumn(t)] : []),
    ],
    ...withTotals([
      row(t('sourceRegression'), a.regression),
      ...a.terms.map((x) => row(x.term, x)),
      ...upper.map((e) => row(t(e.name), e.row)),
      row(t(lastErrorName(a)), { ss: a.error.ss, df: a.error.df, ms: a.error.ms }),
    ], [row(t('sourceTotal'), { ss: a.total.ss, df: a.total.df })]),
  };
}

/**
 * The table of a mixed model: the tests of the terms, then the variances.
 * @param {any} r @param {any} a its `anovaOf` @param {string} points @param {T} t
 * @returns {TableDescriptor}
 */
function mixedTable(r, a, points, t) {
  const row = (/** @type {string} */ label, /** @type {any} */ x) => [
    label, ...[x.variance, x.df, x.dfError, x.f, x.p].map(finiteOrNull), ...(points ? [x.term ? points : null] : []),
  ];
  return {
    title: scaledTitle(r, t('anovaTable')),
    columns: [
      { key: 'source', label: t('source'), type: 'text' },
      numeric('variance', t('varianceColumn')), numeric('df', 'DF'), numeric('dfError', t('dfErrorColumn')),
      numeric('f', 'F'), numeric('p', t('pValue')),
      ...(points ? [centeredColumn(t)] : []),
    ],
    rows: [
      ...a.terms.map((/** @type {any} */ x) => row(x.term, x)),
      ...upperErrors(a).map((e) => row(t(e.name), e.row)),
      row(t(lastErrorName(a)), a.error),
    ],
  };
}

/**
 * The coefficient table; the interval as two columns, an excluded term without
 * numbers. A categorical term shows F and p of the whole term.
 * @param {any} r result of the fit, `null` without one
 * @param {T} t
 * @param {boolean} [sortByP]
 * @returns {TableDescriptor|null}
 */
export function coefficientTable(r, t, sortByP = false) {
  if (!r) return null;
  const { rows, hasDetails, hasVIF } = coefficientRows(r, sortByP);
  if (rows.length === 0) return null;
  /** @type {TableColumn[]} */
  const columns = [{ key: 'term', label: t('term'), type: 'text' }, numeric('coefficient', t('coefficient'))];
  if (hasDetails) {
    columns.push(
      numeric('ciLow', t('common.tableExport.ciLow')), numeric('ciHigh', t('common.tableExport.ciHigh')),
      numeric('se', t('stdErrorCoef')), numeric('t', t('tValue')), numeric('p', t('pValue')),
    );
  }
  if (hasVIF) columns.push(numeric('vif', 'VIF'));
  const points = centeringPoints(r, t);
  if (points) columns.push(centeredColumn(t));
  return {
    title: scaledTitle(r, t('coefTable')),
    columns,
    rows: rows.map(({ kind, label, coef: c, summary: s, vif }) => {
      /** @type {TableCell[]} */
      const cells = [label, finiteOrNull(c?.coeff)];
      if (hasDetails) {
        const ci = c?.ciLow != null && c?.ciHigh != null ? [c.ciLow, c.ciHigh] : [null, null];
        cells.push(...[...ci, c?.se, c?.t ?? s?.fStat, c?.pval ?? s?.pValue].map(finiteOrNull));
      }
      if (hasVIF) cells.push(finiteOrNull(vif));
      if (points) cells.push(kind === 'excluded' ? null : points);
      return cells;
    }),
  };
}

/**
 * The model a link refers to: the one of the X in `params.xKey`, without it the
 * polynomial; never the one the view happens to show.
 * @param {TableContext} c @returns {any}
 */
function linkedFit({ model, src, params }) {
  const { xKey } = /** @type {{ xKey: string|null }} */ (params);
  const a = analyze(model, src);
  return (xKey ? a.perX?.[xKey] : a.poly) ?? null;
}

/**
 * The models a link can refer to, named like in the view.
 * @param {import('../../../core/table-link/linkable.js').SelectionContext} c
 * @returns {import('../../../core/table-link/linkable.js').TableSelection[]}
 */
function fits({ model, src }) {
  const a = analyze(model, src);
  return a.kind === 'single'
    ? Object.entries(a.perX ?? {}).map(([xKey, fit]) => ({ params: { xKey }, suffix: fit._nameX }))
    : [{ params: { xKey: null } }];
}

/** What the tables can be asked for. */
export const selections = { anova: fits, coefficients: fits };

/** The linkable tables. */
export default {
  /** @param {TableContext} c */
  anova: (c) => anovaTable(linkedFit(c), c.t),
  /** @param {TableContext} c */
  coefficients: (c) => coefficientTable(linkedFit(c), c.t),
};
