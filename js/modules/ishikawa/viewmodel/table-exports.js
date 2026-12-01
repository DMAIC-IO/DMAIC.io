/**
 * D.Mike — Ishikawa: view part "table exports" (viewmodel/table-exports.js)
 *
 * One TableDescriptor per table of the facts, hypotheses and experiments
 * tabs, for the core table export (`x-table-export`).
 * One row per entry with the raw field values: dates as stored (ISO
 * strings), ratings, mean score and costs as numbers, `null` where a value
 * is missing; category and status as their translated names. The cause tree
 * exports every row in tree order, regardless of collapsed branches and the
 * category filter. Grip, number (except the tree number) and action columns
 * are left out.
 */
import { ordered, effCat, numbering } from '../domain/tree.js';
import { scoreOf } from '../domain/scores.js';

/** @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor */

/** @param {unknown} v @returns {number|null} finite number or null */
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** @param {string} label @returns {{ label: string, type: 'text' }} */
const text = (label) => ({ label, type: 'text' });

/** @param {string} label @returns {{ label: string, type: 'numeric' }} */
const numeric = (label) => ({ label, type: 'numeric' });

/** @type {import('./state.types.js').IshikawaViewFn} */
export const tableExportsView = () => ({
  /** @returns {TableDescriptor|null} the facts in list order; `null` without facts */
  factsTableExport() {
    const list = this.model.facts;
    if (!list.length) return null;
    return {
      title: this.t('tabFacts'),
      columns: [text(this.t('factName')), text(this.t('factDescription')), text(this.t('factDate')), text(this.t('factOwner'))],
      rows: list.map((f) => [f.name, f.description, f.date || null, f.owner]),
    };
  },

  /**
   * @returns {TableDescriptor|null} every cause in tree order: number, effective
   * category, name, description, one rating column per expert, mean score,
   * status; `null` without causes
   */
  causesTableExport() {
    const rows = this.model.rows;
    if (!rows.length) return null;
    const experts = this.model.experts;
    const ord = ordered(rows);
    const nums = numbering(ord);
    return {
      title: this.t('hypotheses'),
      columns: [
        text('#'), text(this.t('category')), text(this.t('colName')), text(this.t('colDescription')),
        ...experts.map((e) => numeric(e.name)),
        numeric(this.t('avgScore')), text(this.t('statusHeader')),
      ],
      rows: ord.map((row) => {
        const cat = effCat(rows, row);
        return [
          nums.get(row.id) ?? null, cat ? this.catLabel(cat) : null, row.name, row.description,
          ...experts.map((e) => num(row.ratings[e.id])),
          num(scoreOf(row)), this.t(`status.${row.status}`),
        ];
      }),
    };
  },

  /** @returns {TableDescriptor|null} the experiments in list order; `null` without experiments */
  experimentsTableExport() {
    const list = this.model.experiments;
    if (!list.length) return null;
    return {
      title: this.t('tabExperiments'),
      columns: [
        text(this.t('experimentTitle')), text(this.t('experimentDescription')), text(this.t('responsible')),
        text(this.t('statusHeader')), text(this.t('startDate')), text(this.t('endDate')),
        numeric(this.t('costMoney')), numeric(this.t('costHours')), text(this.t('linkedHypotheses')),
      ],
      rows: list.map((x) => [
        x.title, x.description, x.responsible, this.t(`expStatus.${x.status}`),
        x.startDate || null, x.endDate || null, num(x.costMoney), num(x.costHours),
        x.hypothesisIds.join(', '),
      ]),
    };
  },
});
