/**
 * What names a row in every linkable table (core/table-pin/pins.js `rowKeys`).
 * A single value on the dashboard is found again by it, so these columns must
 * not hold results themselves: no rank, rating or estimate. Where the default
 * would pick one, the table declares `rowId`.
 *
 * tests/core/table-row-names.test.js keeps the list complete; the table tests
 * of the modules check it against real tables with `checkLinkable`.
 */
import { assertTrue } from '../test-utils.js';
import { checkTableDescriptor } from '../../js/core/table-export/descriptor.js';
import { rowKeys } from '../../js/core/table-pin/pins.js';

const SERIES = { stats: ['series'] };

/**
 * Module → table → keys of the naming columns, comma-separated; `''`: always
 * one row. Several entries: the table has several forms.
 * @type {Record<string, Record<string, string[]>>}
 */
export const ROW_NAMES = {
  'attribute-capability': { figures: ['figure'], bayes: ['prior'] },
  'attribute-test': { bayes: ['prior'] },
  bar: { stats: ['category', 'category,group'] },
  'benefit-tracking': { benefits: ['benefit'], bookings: ['month'], cautious: ['benefit'], costs: ['cost'] },
  boxplot: SERIES,
  'data-collection-plan': { checksheet: ['category'] },
  'data-transformation': { stats: ['series'], shifted: ['row'] },
  'distribution-fit': { ranking: ['distribution,test'] },
  'dot-plot': SERIES,
  fmea: { risks: ['step,failureMode,effect,cause'] },
  'glm-regression': { coefficients: ['term'], vif: ['term'] },
  heatmap: { stats: ['level'] },
  histogram: SERIES,
  'hypothesis-test': {
    normality: ['sample,test'], anova: ['source'], groups: ['group'], pairwise: ['sample'], equivalence: [''], bayes: ['prior'],
  },
  'individual-value-plot': SERIES,
  kano: { result: ['item'] },
  mosaic: { stats: ['category'] },
  'msa-typ1': { stats: [''] },
  'msa-typ2': { anova: ['source'], varComp: ['source'] },
  'msa-typ4': { results: ['reference'] },
  'msa-typ5': {
    criteria: ['criterion'], appraisers: ['appraiser'], pairs: ['pair'], vsReference: ['appraiser'],
    parts: ['part'], disagreements: ['appraiser,kind'],
  },
  'msa-typ6': { violations: ['time'] },
  'multi-vari': { varianceComponents: ['term'] },
  'outlier-test': { flagged: ['point'], esdSteps: ['step'] },
  pareto: { stats: ['category'] },
  'pie-chart': { stats: ['name'] },
  'probability-plot': SERIES,
  'process-capability': { indices: ['index'], stats: [''], ppm: ['kind'] },
  regression: { anova: ['source'], coefficients: ['term'] },
  resampling: { result: [''] },
  'response-optimization': { optimum: ['factor'], predictions: ['model'] },
  'risk-register': { risks: ['risk'] },
  'short-run-chart': { groups: ['group'] },
  'solution-selection': { sensitivity: ['criterion'] },
  'survey-builder': {
    rateGroups: ['group'], ranking: ['item'], kanoOverview: ['item'], quality: ['question'], comparison: ['item'],
    choice: ['option'], rating: ['item'], kano: ['item'],
  },
  'transformed-imr-chart': { limits: ['limit'] },
  'xy-plot': { fit: ['series'], areas: ['name'], stats: ['series'] },
};

/** Linkable tables without a table menu, so nothing of them can be pinned. */
export const NOT_IN_A_MENU = ['survey-builder.answers'];

/**
 * Check a linkable table like the core does, and that its rows are named as listed.
 * @param {string} moduleId @param {string} table @param {any} descriptor
 * @returns {import('../../js/core/table-export/descriptor.js').TableDescriptor}
 */
export function checkLinkable(moduleId, table, descriptor) {
  const d = checkTableDescriptor(descriptor);
  if (NOT_IN_A_MENU.includes(`${moduleId}.${table}`)) return d;
  const keys = rowKeys(d).join(',');
  const listed = ROW_NAMES[moduleId]?.[table];
  assertTrue(!!listed?.includes(keys), `${moduleId}.${table}: rows are named by "${keys}", listed: ${JSON.stringify(listed)}`);
  return d;
}
