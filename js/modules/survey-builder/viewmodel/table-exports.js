/**
 * D.Mike — Survey builder: view part "table exports" (viewmodel/table-exports.js)
 *
 * One TableDescriptor per table of the recipients and results tabs, for the
 * core table menu (`x-table-export`, js/core/table-export/). The tables of the
 * evaluation come from domain/tables.js and can be linked; a link keeps the
 * filter and the grouping the view has when it is created.
 */
import { linkable } from '../../../core/table-link/linkable.js';
import { findQuestion } from '../domain/conditions.js';
import { optionText } from '../domain/labels.js';
import { answersTable, surveyTables } from '../domain/tables.js';

/**
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('./results.js').Block} Block
 */

/** @param {unknown} v @returns {number|null} finite number or null */
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** @param {string} label @returns {{ label: string, type: 'text' }} */
const text = (label) => ({ label, type: 'text' });

/** @param {string} label @returns {{ label: string, type: 'numeric' }} */
const numeric = (label) => ({ label, type: 'numeric' });

/** @type {import('./state.types.js').SurveyBuilderViewFn} */
export const tableExportsView = () => ({
  /** @returns {TableDescriptor|null} the recipients with status and last dispatch */
  recipientsTableExport() {
    const list = this.model.recipients;
    if (!list.length) return null;
    return {
      title: this.t('recipientsTitle'),
      columns: [
        text(this.t('colName')), text(this.t('colOrganisation')), text(this.t('colGroup')), text(this.t('colEmail')),
        text(this.t('colNote')), text(this.t('colStatus')), text(this.t('colSent')), numeric(this.t('colVersion')),
      ],
      rows: list.map((r) => [
        r.name, r.organisation, r.group, r.email, r.note, this.recipientStatusLabel(r.id), r.sentAt || null, num(r.sentVersion),
      ]),
    };
  },

  /** @returns {TableDescriptor|null} the imported responses: arrival, respondent and the mark of uniform ratings */
  responsesTableExport() {
    const list = this.model.responses;
    if (!list.length) return null;
    return {
      title: this.t('responsesTitle'),
      columns: [text(this.t('colDate')), text(this.t('colRespondent')), text(this.t('report.colStraight'))],
      rows: list.map((r) => [r.submittedAt || null, this.respondent(r), this.straightNote(r.id) || null]),
    };
  },

  /**
   * A table of the evaluation as the view shows it, with its link.
   * @param {keyof typeof surveyTables} table
   * @param {{ questionId?: string, groupBy?: string|null }} [params] what the table depends on besides the filter
   * @returns {TableDescriptor|null}
   */
  evaluationTable(table, params = {}) {
    const { survey } = this.model;
    const { results } = this;
    const { filter } = results;
    const option = filter && findQuestion(survey, filter.questionId).options.find((/** @type {any} */ o) => o.id === filter.optionId);
    return linkable(surveyTables[table]({ survey, results, t: this.t }, /** @type {string} */ (params.questionId)), {
      table,
      params: { filter: filter ? { ...filter } : null, ...params },
      ...(option ? { suffix: optionText(option, this.t) } : {}),
    });
  },

  /** @returns {TableDescriptor|null} the response rate per recipient group, over all responses */
  rateGroupsTableExport() {
    const { survey } = this.model;
    return linkable(surveyTables.rateGroups({ survey, results: this.results, t: this.t }), { table: 'rateGroups', params: {} });
  },

  /** @returns {TableDescriptor|null} every ranked rating row, best first */
  rankingTableExport() { return this.evaluationTable('ranking'); },

  /** @returns {TableDescriptor|null} the Kano overview */
  kanoOverviewTableExport() { return this.evaluationTable('kanoOverview'); },

  /** @returns {TableDescriptor|null} the answer quality per question */
  qualityTableExport() { return this.evaluationTable('quality'); },

  /**
   * @param {{ questionId: string }} part entry of `comparisonParts`
   * @returns {TableDescriptor|null} one question of the group comparison
   */
  comparisonTableExport(part) {
    return part ? this.evaluationTable('comparison', { groupBy: this.results.groupBy, questionId: part.questionId }) : null;
  },

  /** @param {Block} b @returns {TableDescriptor|null} a single or multiple choice */
  choiceTableExport(b) { return b ? this.evaluationTable('choice', { questionId: b.key }) : null; },

  /** @param {Block} b @returns {TableDescriptor|null} a rating matrix */
  ratingTableExport(b) { return b ? this.evaluationTable('rating', { questionId: b.key }) : null; },

  /** @param {Block} b @returns {TableDescriptor|null} a Kano question */
  kanoTableExport(b) { return b ? this.evaluationTable('kano', { questionId: b.key }) : null; },

  /** @returns {TableDescriptor|null} all answers, one row per response */
  answersTableExport() { return linkable(answersTable(this.model, this.t), { table: 'answers', params: {} }); },
});
