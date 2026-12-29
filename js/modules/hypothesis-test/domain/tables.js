/**
 * D.Mike — Hypothesis test: the result tables (domain/tables.js)
 *
 * Table descriptors with raw values, for the table menu and for linked tables.
 */
import { finiteOrNull } from '../../../core/api/api-results.js';
import { withTotals } from '../../../core/table-export/descriptor.js';

/**
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-export/descriptor.js').TableColumn} TableColumn
 * @typedef {import('../../../core/table-export/descriptor.js').TableCell} TableCell
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {import('./analyze.js').Analysis} Analysis
 * @typedef {{ a: any, model: any, t: (key: string, params?: object) => string }} Shown
 */

/** @param {string} key @param {string} label @returns {TableColumn} */
const numCol = (key, label) => ({ key, label, type: 'numeric' });

/** @param {string} key @param {string} label @returns {TableColumn} */
const textCol = (key, label) => ({ key, label, type: 'text' });

/**
 * A key per sample that stays when other samples come and go. The same column
 * chosen again gets a number.
 * @param {{ instanceId: string, sheetId?: string|null, columnId: string }[]} refs
 * @returns {string[]}
 */
function sampleKeys(refs) {
  /** @type {Map<string, number>} */
  const seen = new Map();
  return refs.map((r) => {
    const key = `${r.instanceId}|${r.sheetId ?? ''}|${r.columnId}`;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return n === 1 ? key : `${key}#${n}`;
  });
}

/** The tables of a finished analysis; null where the view shows none. */
const shownTables = {
  /**
   * All samples in one table, two normality tests each.
   * @param {Shown} s @returns {TableDescriptor}
   */
  normality({ a, model, t }) {
    const isPaired = model.testType === 'paired';
    const label = (/** @type {any} */ s, /** @type {number} */ i) => String(a.isK ? s.name : isPaired ? t('differences') : `S${i + 1}`);
    const decision = (/** @type {number} */ p) => (p < a.alpha ? t('reject') : t('notReject'));
    return {
      title: t('sectionNormality'),
      columns: [
        textCol('sample', t('sample')), textCol('test', t('colTest')), numCol('statistic', t('statistic')),
        numCol('p', t('common.sym.p')), textCol('decision', t('decision')),
      ],
      rows: a.samples.flatMap((/** @type {any} */ s, /** @type {number} */ i) => [
        [label(s, i), 'Shapiro-Wilk', finiteOrNull(s.sw.w), finiteOrNull(s.sw.p), decision(s.sw.p)],
        [label(s, i), 'Anderson-Darling', finiteOrNull(s.ad.a2), finiteOrNull(s.ad.p), decision(s.ad.p)],
      ]),
    };
  },

  /**
   * The one-way ANOVA table (k samples, ANOVA route).
   * @param {Shown} s @returns {TableDescriptor|null}
   */
  anova({ a, t }) {
    const rows = a.anova?.rows;
    if (!a.isK || !rows || rows.length === 0) return null;
    /** @type {Record<string, string>} */
    const SRC = { factor: 'between', error: 'within', total: 'total' };
    const cells = (/** @type {any} */ row) => [
      t(SRC[row.source]), finiteOrNull(row.ss), finiteOrNull(row.df), finiteOrNull(row.ms), finiteOrNull(row.f), finiteOrNull(row.p),
    ];
    const isTotal = (/** @type {any} */ row) => row.source === 'total';
    return {
      title: t('sectionResult'),
      columns: [
        textCol('source', t('source')), numCol('ss', t('common.sym.ss')), numCol('df', t('common.sym.df')),
        numCol('ms', t('common.sym.ms')), numCol('f', t('common.sym.f')), numCol('p', t('common.sym.p')),
      ],
      ...withTotals(rows.filter((/** @type {any} */ row) => !isTotal(row)).map(cells), rows.filter(isTotal).map(cells)),
    };
  },

  /**
   * The groups (k samples), the interval as two columns; intervals and
   * grouping letters only when the analysis has them.
   * @param {Shown} s @returns {TableDescriptor|null}
   */
  groups({ a, t }) {
    const groups = a.anova?.groups;
    if (!a.isK || !groups || groups.length === 0) return null;
    const showCi = groups.some((/** @type {any} */ g) => g.ci);
    const showCld = a.pairwise != null && a.pairwise.letters.length > 0;
    const showSd = groups.some((/** @type {any} */ g) => g.sdInterval !== undefined);
    const ciHeader = t('groupCi', { level: Math.round((1 - a.alpha) * 100) });
    const columns = [
      textCol('group', t('group')), numCol('n', t('common.sym.n')), numCol('mean', t('common.sym.xbar')), numCol('variance', t('common.sym.s2')),
    ];
    if (showCi) columns.push(numCol('ciLow', `${ciHeader} ${t('ciLower')}`), numCol('ciHigh', `${ciHeader} ${t('ciUpper')}`));
    if (showSd) columns.push(numCol('sdLow', `${t('sdIntervalHeader')} ${t('ciLower')}`), numCol('sdHigh', `${t('sdIntervalHeader')} ${t('ciUpper')}`));
    if (showCld) columns.push(textCol('letters', t('groupingLabel')));
    return {
      title: t('sectionResult'),
      columns,
      rows: groups.map((/** @type {any} */ g) => {
        /** @type {TableCell[]} */
        const row = [String(g.name), finiteOrNull(g.n), finiteOrNull(g.mean), finiteOrNull(g.variance)];
        if (showCi) row.push(finiteOrNull(g.ci?.[0]), finiteOrNull(g.ci?.[1]));
        if (showSd) row.push(finiteOrNull(g.sdInterval?.[0]), finiteOrNull(g.sdInterval?.[1]));
        if (showCld) row.push(g.letters);
        return row;
      }),
    };
  },

  /**
   * The pairwise matrix: one row per sample, adjusted p per column above the
   * diagonal (null on and below it); with intervals, each column adds its
   * lower and upper limit.
   * @param {Shown} s @returns {TableDescriptor|null}
   */
  pairwise({ a, model, t }) {
    if (!a.pairwise) return null;
    const { comparisons } = a.pairwise;
    const names = a.samples.map((/** @type {any} */ s) => String(s.name));
    const keys = sampleKeys(model.colRefsK);
    const anyCi = comparisons.some((/** @type {any} */ c) => c.ci);
    const find = (/** @type {number} */ i, /** @type {number} */ j) => comparisons.find(
      (/** @type {any} */ c) => (c.i === i && c.j === j) || (c.i === j && c.j === i));
    const columns = [textCol('sample', '')];
    names.forEach((/** @type {string} */ n, /** @type {number} */ i) => {
      columns.push(numCol(keys[i], n));
      if (anyCi) columns.push(numCol(`${keys[i]}:ciLow`, `${n} ${t('ciLower')}`), numCol(`${keys[i]}:ciHigh`, `${n} ${t('ciUpper')}`));
    });
    return {
      title: t('sectionPairwise'),
      columns,
      rows: names.map((/** @type {string} */ head, /** @type {number} */ i) => {
        /** @type {TableCell[]} */
        const row = [head];
        names.forEach((/** @type {string} */ _, /** @type {number} */ j) => {
          const c = j > i ? find(i, j) : null;
          row.push(finiteOrNull(c?.pAdj));
          if (anyCi) row.push(finiteOrNull(c?.ci?.[0]), finiteOrNull(c?.ci?.[1]));
        });
        return row;
      }),
    };
  },

  /**
   * The equivalence test (TOST): one row with D, SE, df, the interval, both
   * one-sided tests, p, the bounds, α, the method and the decision.
   * @param {Shown} s @returns {TableDescriptor|null}
   */
  equivalence({ a, t }) {
    if (a.kind !== 'equivalence') return null;
    const level = Math.round(a.ciLevel * 1000) / 10;
    const ci = t('equivCiLabel', { level });
    return {
      title: t('sectionEquivalence'),
      rowId: [],
      columns: [
        numCol('diff', 'D'), numCol('se', 'SE'), numCol('df', t('common.sym.df')),
        numCol('ciLow', `${ci} ${t('ciLower')}`), numCol('ciHigh', `${ci} ${t('ciUpper')}`),
        numCol('tLower', 't_L'), numCol('pLower', 'p_L'), numCol('tUpper', 't_U'), numCol('pUpper', 'p_U'),
        numCol('p', t('common.sym.p')), numCol('lower', t('equivLowerLabel')), numCol('upper', t('equivUpperLabel')),
        numCol('alpha', t('symAlpha')), textCol('method', t('testMethod')), textCol('decision', t('decision')),
      ],
      rows: [[
        finiteOrNull(a.diff), finiteOrNull(a.se), finiteOrNull(a.df),
        finiteOrNull(a.ci[0]), finiteOrNull(a.ci[1]),
        finiteOrNull(a.tLower), finiteOrNull(a.pLower), finiteOrNull(a.tUpper), finiteOrNull(a.pUpper),
        finiteOrNull(a.p), finiteOrNull(a.bounds.lower), finiteOrNull(a.bounds.upper),
        finiteOrNull(a.alpha), t(EQUIV_METHOD_KEYS[a.method]),
        t(equivDecisionKey(a)),
      ]],
    };
  },
};

/** Translation key of the method column per equivalence method. */
const EQUIV_METHOD_KEYS = { one: 'equivMethodOne', welch: 'equivMethodWelch', pooled: 'equivMethodPooled', paired: 'equivMethodPaired' };

/**
 * The decision text key: a one-sided hypothesis never claims equivalence.
 * @param {{ decision: string, hypothesis: string }} a
 * @returns {string}
 */
function equivDecisionKey(a) {
  const shown = a.decision === 'equivalent';
  if (a.hypothesis === 'greater') return shown ? 'equivDecisionGreater' : 'equivDecisionGreaterNotShown';
  if (a.hypothesis === 'less') return shown ? 'equivDecisionLess' : 'equivDecisionLessNotShown';
  return shown ? 'equivDecisionShown' : 'equivDecisionNotShown';
}

/**
 * One result table; null without a finished analysis.
 * @param {keyof typeof shownTables} name
 * @param {Analysis|null} a @param {any} model @param {Shown['t']} t
 * @returns {TableDescriptor|null}
 */
export function resultTable(name, a, model, t) {
  return a?.status === 'ok' ? shownTables[name]({ a, model, t }) : null;
}

/** Text key per prior of the Bayes view. */
const PRIOR_KEYS = { sceptical: 'bayesPriorSceptical', weak: 'bayesPriorWeak', wide: 'bayesPriorWide' };

/**
 * The Bayes view under every prior, one row each; null unless shown.
 * @param {import('./bayes.js').BayesResult|undefined} b @param {Shown['t']} t
 * @returns {TableDescriptor|null}
 */
export function bayesTable(b, t) {
  if (b?.status !== 'ok') return null;
  return {
    title: t('sectionBayes'),
    rowId: ['prior'],
    columns: [
      textCol('prior', t('bayesPrior')), numCol('priorSd', t('bayesPriorSd')), numCol('mean', t('bayesMeanShort')),
      numCol('lower', t('ciLower')), numCol('upper', t('ciUpper')), numCol('pGreater', t('bayesPGreater')),
    ],
    rows: b.sensitivity.map((r) => [t(PRIOR_KEYS[r.prior]), r.priorSd, r.mean, r.lower, r.upper, r.pGreater]),
  };
}

/** @param {keyof typeof shownTables} name */
const linked = (name) => (/** @type {TableContext} */ { d, model, t }) => resultTable(name, d('result'), model, t);

/** The linkable tables. */
export default {
  normality: linked('normality'), anova: linked('anova'), groups: linked('groups'), pairwise: linked('pairwise'),
  equivalence: linked('equivalence'),
  bayes: (/** @type {TableContext} */ { d, t }) => bayesTable(d('bayes'), t),
};
