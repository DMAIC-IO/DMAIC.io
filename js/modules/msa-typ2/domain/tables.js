/**
 * D.Mike — MSA type 2: the result tables (domain/tables.js)
 *
 * Table descriptors with raw values, for the table menu and for linked tables.
 * An update of a linked table matches columns by `key`: keys never change.
 */
import { finiteOrNull } from '../../../core/api/api-results.js';
import { withTotals } from '../../../core/table-export/descriptor.js';

/**
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {(key: string, params?: object) => string} T
 */

/**
 * The result of an analysis, `null` for missing or refused inputs.
 * @param {any} a value of the derived analysis
 * @returns {any}
 */
export const resultOf = (a) => (a && !a.invalid && a.error == null ? a : null);

/** @param {string} key @param {string} label @returns {{ key: string, label: string, type: 'numeric' }} */
const numeric = (key, label) => ({ key, label, type: 'numeric' });

/**
 * The ANOVA; an operator and an interaction only where the study has them.
 * @param {any} r result, `null` without one
 * @param {T} t
 * @returns {TableDescriptor|null}
 */
export function anovaTable(r, t) {
  if (!r) return null;
  const a = r.anova;
  const row = (/** @type {string} */ label, /** @type {any} */ s, test = true) => [
    label, ...[s.ss, s.df, s.ms, test ? s.f : null, test ? s.pValue : null].map(finiteOrNull),
  ];
  return {
    title: t('anovaTitle'),
    columns: [
      { key: 'source', label: t('anovaSource'), type: 'text' },
      numeric('ss', 'SS'), numeric('df', 'df'), numeric('ms', 'MS'), numeric('f', 'F'), numeric('p', 'p'),
    ],
    ...withTotals([
      row(t('sourcePart'), a.part),
      ...(a.operator ? [row(t('sourceOperator'), a.operator)] : []),
      ...(a.interact ? [row(t('sourceInteract'), a.interact)] : []),
      row(t(r.interactionPooled ? 'sourceEquipPooled' : 'sourceEquip'), a.equip, false),
    ], [row(t('sourceTotal'), { ss: a.total.ss, df: a.total.df }, false)]),
  };
}

/**
 * The variance components in the order of the table: key, name and level of
 * indentation. Type 3 knows no reproducibility.
 * @param {any} r result
 * @param {T} t
 * @returns {[string, string, number][]}
 */
export function varCompSources(r, t) {
  return [
    ['grr', t('gageRR'), 0],
    ['repeatability', t('repeatability'), 1],
    ...(r.mode === 'typ3' ? [] : /** @type {[string, string, number][]} */ ([
      ['reproducibility', t('reproducibility'), 1],
      ['operator', t('sourceOperator'), 2],
      ['interact', t('sourceInteract'), 2],
    ])),
    ['part', t('partToPartVar'), 0],
    ['total', t('sourceTotal'), 0],
  ];
}

/**
 * The variance components; shares in percent, those of tolerance and process
 * only where they exist.
 * @param {any} r result, `null` without one
 * @param {T} t
 * @returns {TableDescriptor|null}
 */
export function varCompTable(r, t) {
  if (!r) return null;
  const { grr } = r.varComp;
  const cols = /** @type {[string, string][]} */ ([
    ['variance', 'σ²'],
    ['sigma', 'σ'],
    ['studyVar', t('studyVarK')],
    ['pctContribution', `%${t('contribution')}`],
    ['pctStudyVar', `%${t('studyVar')}`],
    grr.pctTolerance != null ? ['pctTolerance', `%${t('tolerance')}`] : null,
    grr.pctProcess != null ? ['pctProcess', `%${t('process')}`] : null,
  ].filter(Boolean));
  const rowOf = (/** @type {[string, string, number]} */ [source, name]) => [name, ...cols.map(([key]) => finiteOrNull(r.varComp[source][key]))];
  const sources = varCompSources(r, t);
  return {
    title: t('varCompTitle'),
    columns: [{ key: 'source', label: t('anovaSource'), type: 'text' }, ...cols.map(([key, label]) => numeric(key, label))],
    ...withTotals(
      sources.filter(([source]) => source !== 'total').map(rowOf),
      sources.filter(([source]) => source === 'total').map(rowOf),
    ),
  };
}

/** The linkable tables. */
export default {
  /** @param {TableContext} c */
  anova: ({ d, t }) => anovaTable(resultOf(d('analysis')), t),
  /** @param {TableContext} c */
  varComp: ({ d, t }) => varCompTable(resultOf(d('analysis')), t),
};
