/**
 * D.Mike — MSA type 5: the result tables (domain/tables.js)
 *
 * Table descriptors with raw values, for the table menu and for linked tables.
 * An update of a linked table matches columns by `key`: keys never change.
 */
import { finiteOrNull } from '../../../core/api/api-results.js';
import { kappaLevel, ratedShare } from '../../../engines/msa-typ5-engine.js';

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

/** @param {string} key @param {string} label @returns {{ key: string, label: string, type: 'text' }} */
const text = (key, label) => ({ key, label, type: 'text' });
/** @param {string} key @param {string} label @returns {{ key: string, label: string, type: 'numeric' }} */
const numeric = (key, label) => ({ key, label, type: 'numeric' });

/**
 * A level of the traffic light as text, empty without one.
 * @param {string} level
 * @param {T} t
 * @returns {string}
 */
export function verdictLabel(level, t) {
  return level ? t(`verdict${level.charAt(0).toUpperCase()}${level.slice(1)}`) : '';
}

/**
 * Name of a criterion; under Bosch with the origin of its κ.
 * @param {any} c
 * @param {T} t
 * @returns {string}
 */
export function criterionLabel(c, t) {
  const label = t(`criteria.${c.id}`);
  return c.source ? `${label} (${t(`criteria.source_${c.source}`)})` : label;
}

/** @param {any} r @returns {boolean} the rule set compares with the reference by Fleiss κ */
const usesFleiss = (r) => r?.verdict?.ruleSet === 'bosch';

/**
 * κ of an appraiser against the reference: under Bosch Fleiss κ with the
 * reference as a further appraiser, else Cohen κ.
 * @param {any} r result
 * @param {any} v values of the appraiser
 * @returns {any}
 */
export function kappaVsRef(r, v) {
  return usesFleiss(r) ? v.vsReference?.fleissKappa : v.vsReference?.kappa;
}

/**
 * One entry per appraiser and kind of confusion, and one for repeated ratings
 * that disagree with each other; appraisers without a finding are missing.
 * @param {any} r result
 * @param {T} t
 * @returns {{ key: string, appraiser: string, kind: string, count: number, parts: string, mixed: boolean }[]}
 */
export function disagreements(r, t) {
  const names = (/** @type {unknown[]|undefined} */ parts) => (parts || []).map(String).join(', ');
  return Object.entries(r?.disagreement || {}).flatMap(([appraiser, entry]) => [
    ...(entry.confusionPairs || []).map((/** @type {any} */ p) => ({
      key: `${appraiser}|${p.from}|${p.to}`, appraiser, kind: `${p.from} → ${p.to}`, count: p.count, parts: names(p.parts), mixed: false,
    })),
    ...(entry.mixed > 0 ? [{
      key: `${appraiser}|mixed`, appraiser, kind: t('table.mixedKind'), count: entry.mixed, parts: names(entry.mixedParts), mixed: true,
    }] : []),
  ]);
}

/**
 * The criteria of the verdict: κ and rates (0…1) raw, the direction of the
 * limits in a column of its own.
 * @param {any} r result, `null` without one
 * @param {T} t
 * @returns {TableDescriptor|null}
 */
export function criteriaTable(r, t) {
  const list = r?.verdict?.criteria || [];
  if (!list.length) return null;
  return {
    title: t('criteria.title'),
    columns: [
      text('criterion', t('criteria.criterion')), numeric('value', t('criteria.value')), text('appraiser', t('criteria.appraiser')),
      text('direction', t('criteria.direction')), numeric('limitGood', t('criteria.limitGood')),
      numeric('limitMarginal', t('criteria.limitMarginal')), text('status', t('criteria.status')),
    ],
    rows: list.map((/** @type {any} */ c) => [
      criterionLabel(c, t), finiteOrNull(c.value), c.appraiser ?? null, c.direction === 'max' ? '≤' : '≥',
      finiteOrNull(c.limits?.good), finiteOrNull(c.limits?.marginal), verdictLabel(c.level, t) || null,
    ]),
  };
}

/**
 * The figures per appraiser: rates as 0…1, κ and p raw.
 * @param {any} r result, `null` without one
 * @param {T} t
 * @returns {TableDescriptor|null}
 */
export function appraisersTable(r, t) {
  const entries = Object.entries(r?.perAppraiser || {});
  if (!entries.length) return null;
  return {
    title: t('table.appraiser'),
    columns: [
      text('appraiser', t('table.appraiser')),
      ...['repeatability', 'effectiveness', 'missRate', 'falseAlarmRate', 'biasRate', 'withinKappa', 'p'].map((k) => numeric(k, t(`table.${k}`))),
    ],
    rows: entries.map(([id, v]) => [id, ...[
      v.repeatability?.rate,
      v.vsReference?.effectiveness?.rate,
      ratedShare(v.vsReference?.missRate),
      ratedShare(v.vsReference?.falseAlarmRate),
      v.vsReference?.biasRate?.value,
      v.withinKappa?.kappa,
      v.withinKappa?.p,
    ].map(finiteOrNull)]),
  };
}

/**
 * Columns of a κ. Cohen and Fleiss κ have different keys: a linked column
 * keeps its name, so the other κ must not land in it.
 * @param {'cohenKappa'|'fleissKappa'} kind
 * @param {T} t
 */
const kappaColumns = (kind, t) => [
  numeric(kind, t(`table.${kind}`)), numeric('ciLower', t('table.ci95Lower')), numeric('ciUpper', t('table.ci95Upper')),
  numeric('z', t('table.z')), numeric('p', t('table.p')), text('verdict', t('table.verdict')),
];

/** @param {any} k @param {any} r result @param {T} t @returns {Array<number|string|null>} cells for `kappaColumns` */
const kappaCells = (k, r, t) => [
  ...[k.kappa, k.ci95?.[0], k.ci95?.[1], k.z, k.p].map(finiteOrNull),
  verdictLabel(kappaLevel(k.kappa, r.verdict?.ruleSet), t) || null,
];

/**
 * Cohen κ per pair of appraisers.
 * @param {any} r result, `null` without one
 * @param {T} t
 * @returns {TableDescriptor|null}
 */
export function pairsTable(r, t) {
  const entries = Object.entries(r?.betweenAppraisers?.pairwiseCohenKappa || {});
  if (!entries.length) return null;
  return {
    title: `${t('table.pair')} — ${t('table.cohenKappa')}`,
    columns: [text('pair', t('table.pair')), ...kappaColumns('cohenKappa', t)],
    rows: entries.map(([pair, k]) => [pair.replace('|', ' | '), ...kappaCells(k, r, t)]),
  };
}

/**
 * κ per appraiser against the reference.
 * @param {any} r result, `null` without one
 * @param {T} t
 * @returns {TableDescriptor|null} `null` without a reference
 */
export function vsReferenceTable(r, t) {
  const entries = Object.entries(r?.perAppraiser || {}).filter(([, v]) => kappaVsRef(r, v));
  if (!entries.length) return null;
  return {
    title: t('table.vsReference'),
    columns: [text('appraiser', t('table.appraiser')), ...kappaColumns(usesFleiss(r) ? 'fleissKappa' : 'cohenKappa', t)],
    rows: entries.map(([id, v]) => [id, ...kappaCells(kappaVsRef(r, v), r, t)]),
  };
}

/** @param {unknown} v @returns {number|string|null} a number stays a number, anything else is text */
const raw = (v) => (v == null || typeof v === 'number' ? finiteOrNull(v) : String(v));

/**
 * The ratings per part, one column per appraiser with "a, b".
 * @param {any} r result, `null` without one
 * @param {T} t
 * @param {boolean} onlyDisputed
 * @returns {TableDescriptor|null} `null` without a part
 */
export function partsTable(r, t, onlyDisputed) {
  const appraisers = Object.keys(r?.perAppraiser || {});
  const list = (r?.perPart || []).filter((/** @type {any} */ row) => !onlyDisputed || row.isDisputed);
  if (!list.length) return null;
  const rows = list.map((/** @type {any} */ row) => [
    raw(row.part), raw(row.reference),
    ...appraisers.map((a) => (row.byAppraiser[a] || []).join(', ') || null),
    finiteOrNull(row.vsRefErrors), finiteOrNull(row.mixedAppraisers),
  ]);
  const inferred = (/** @type {number} */ i, /** @type {string} */ key, /** @type {string} */ label) => (
    rows.some((/** @type {unknown[]} */ row) => typeof row[i] === 'string') ? text(key, label) : numeric(key, label));
  return {
    title: t('table.perPart'),
    rowId: ['part'],
    columns: [
      inferred(0, 'part', t('table.part')), inferred(1, 'reference', t('table.reference')),
      ...appraisers.map((a) => text(`appraiser:${a}`, a)),
      numeric('vsRefErrors', t('table.vsRefErrors')), numeric('mixedAppraisers', t('table.mixedAppraisers')),
    ],
    rows,
  };
}

/**
 * The kinds of confusion per appraiser with the parts they concern.
 * @param {any} r result, `null` without one
 * @param {T} t
 * @returns {TableDescriptor|null} `null` without a finding
 */
export function disagreementsTable(r, t) {
  const list = disagreements(r, t);
  if (!list.length) return null;
  return {
    title: t('table.disagreement'),
    columns: [
      text('appraiser', t('table.appraiser')), text('kind', t('table.kind')),
      numeric('count', t('table.count')), text('parts', t('table.parts')),
    ],
    rows: list.map((d) => [d.appraiser, d.kind, finiteOrNull(d.count), d.parts || null]),
  };
}

/** @param {TableContext} c @returns {any} */
const analysisOf = ({ d }) => resultOf(d('analysis'));

/** What the tables can be asked for. */
export const selections = {
  /** @param {import('../../../core/table-link/linkable.js').SelectionContext} c */
  parts: ({ t }) => [{ params: { onlyDisputed: false } }, { params: { onlyDisputed: true }, suffix: t('table.onlyDisputed') }],
};

/** The linkable tables. `parts` keeps the filter `onlyDisputed` in its `params`. */
export default {
  /** @param {TableContext} c */
  criteria: (c) => criteriaTable(analysisOf(c), c.t),
  /** @param {TableContext} c */
  appraisers: (c) => appraisersTable(analysisOf(c), c.t),
  /** @param {TableContext} c */
  pairs: (c) => pairsTable(analysisOf(c), c.t),
  /** @param {TableContext} c */
  vsReference: (c) => vsReferenceTable(analysisOf(c), c.t),
  /** @param {TableContext} c */
  parts: (c) => partsTable(analysisOf(c), c.t, /** @type {{ onlyDisputed?: boolean }} */ (c.params).onlyDisputed === true),
  /** @param {TableContext} c */
  disagreements: (c) => disagreementsTable(analysisOf(c), c.t),
};
