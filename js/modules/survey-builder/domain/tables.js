/**
 * D.Mike — Survey builder: the tables of the evaluation (domain/tables.js)
 *
 * One table descriptor per result table, for the table menu and for linked
 * tables. Raw values: shares as fractions, means unrounded, the five counts of
 * a rating distribution as five columns, `null` where a figure is missing. The
 * ranking holds all rows, not only the ten shown.
 *
 * `surveyTables` build from figures that are already filtered and grouped. The
 * default export is what links call: filter and grouping come from the fixed
 * `params`, never from the view. If what they refer to is gone, there is no
 * result rather than one over all responses.
 */
import { documentOrder, findQuestion } from './conditions.js';
import { catLabel, optionText, questionLabel } from './labels.js';
import { legacyResponses } from './answers.js';
import { activeFilter, activeGroupBy, resultsSnapshot } from './results.js';
import { worksheetColumns } from './stats.js';
import { worksheetStrings } from './handover/worksheet.js';

/**
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-export/descriptor.js').TableColumn} TableColumn
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {{ survey: any, results: import('./results.js').SurveyResults, t: (key: string, params?: object) => string }} Evaluation
 * @typedef {{ questionId: string, optionId: string }|null} Filter
 */

/** @param {unknown} v @returns {number|null} finite number or null */
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** @param {string} key @param {string} label @returns {TableColumn} */
const text = (key, label) => ({ key, label, type: 'text' });

/** @param {string} key @param {string} label @returns {TableColumn} */
const numeric = (key, label) => ({ key, label, type: 'numeric' });

/** @param {ReadonlyArray<number>|null|undefined} ci @returns {[number|null, number|null]} the two bounds */
const bounds = (ci) => [num(ci?.[0]), num(ci?.[1])];

/** @param {Evaluation} e @returns {TableColumn[]} the two bounds of a 95 % interval */
const boundColumns = ({ t }) => [numeric('ciLower', t('report.colCiLower')), numeric('ciUpper', t('report.colCiUpper'))];

/** @param {Evaluation} e @returns {TableColumn[]} p-value and tested n */
const testColumns = ({ t }) => [numeric('p', t('report.colP')), numeric('pN', t('report.colTestedN'))];

/** @param {any} test @returns {Array<number|null>} */
const testCells = (test) => [num(test?.pValue), test?.method ? num(test.n) : null];

/** @param {Evaluation} e @param {string|null} code @returns {string} */
const category = ({ t }, code) => catLabel(code, (key) => t(`kano.${key}`));

/**
 * A question and its figures, if it has one of the types.
 * @param {Evaluation} e @param {string} questionId @param {string[]} types
 * @returns {{ question: any, title: string, stats: any }|null}
 */
function block({ survey, results, t }, questionId, types) {
  const question = findQuestion(survey, questionId);
  const stats = results.questions.find((s) => s.questionId === questionId);
  return question && stats && types.includes(stats.type) ? { question, title: questionLabel(survey, question, t), stats } : null;
}

export const surveyTables = {
  /** The response rate per recipient group. @param {Evaluation} e @returns {TableDescriptor|null} */
  rateGroups({ results, t }) {
    const { groups } = results.responseRate;
    if (!groups.length) return null;
    return {
      title: t('report.rateTitle'),
      columns: [
        text('group', t('report.colGroup')), numeric('sent', t('report.colSent')),
        numeric('answered', t('report.colAnswered')), numeric('rate', t('report.colRate')),
      ],
      rows: groups.map((g) => [g.group || t('report.groupNone'), num(g.sent), num(g.answered), num(g.rate)]),
    };
  },

  /** Every ranked rating row, best first. @param {Evaluation} e @returns {TableDescriptor|null} */
  ranking({ results, t }) {
    const all = results.ratingRanking;
    if (!all.length) return null;
    return {
      title: t('report.topTitle'),
      columns: [
        text('item', t('report.colItem')), numeric('n', t('report.colN')),
        numeric('mean', t('report.colMean')), numeric('top', t('report.colTop')),
      ],
      rows: all.map((r) => [r.text, num(r.n), num(r.mean), num(r.topShare)]),
    };
  },

  /** The Kano overview. @param {Evaluation} e @returns {TableDescriptor|null} */
  kanoOverview(e) {
    const { results, t } = e;
    const all = results.kanoOverview;
    if (!all.length) return null;
    return {
      title: t('report.kanoTitle'),
      rowId: ['item'],
      columns: [
        text('item', t('report.colItem')), text('category', t('report.colCategory')),
        numeric('better', t('report.colBetter')), numeric('worse', t('report.colWorse')),
      ],
      rows: all.map((k) => [k.text, category(e, k.category), num(k.cs), num(k.ds)]),
    };
  },

  /**
   * Answer quality: a row per question.
   * @param {Evaluation} e @returns {TableDescriptor|null}
   */
  quality({ survey, results, t }) {
    const all = results.quality ?? [];
    if (!all.length) return null;
    return {
      title: t('report.qualityTitle'),
      columns: [
        text('question', t('report.colQuestion')), numeric('n', t('report.colSeen')), numeric('complete', t('report.colComplete')),
        numeric('partial', t('report.colPartial')), numeric('empty', t('report.colEmpty')), numeric('completeness', t('report.colCompleteness')),
        numeric('straight', t('report.colStraight')), numeric('checked', t('report.colChecked')),
      ],
      rows: all.map((q) => [
        questionLabel(survey, findQuestion(survey, q.questionId), t), num(q.n), num(q.complete), num(q.partial), num(q.empty),
        num(q.completeness), num(q.straight), num(q.checked),
      ]),
    };
  },

  /**
   * One question of the group comparison: a row per option or item, a column
   * per group — shares of a choice, means of a rating, categories of a Kano
   * question.
   * @param {Evaluation} e @param {string} questionId @returns {TableDescriptor|null}
   */
  comparison(e, questionId) {
    const { survey, results, t } = e;
    const cmp = results.groupComparison;
    const raw = /** @type {any} */ (cmp?.questions.find((/** @type {any} */ q) => q.questionId === questionId));
    if (!cmp || !raw) return null;
    const title = questionLabel(survey, findQuestion(survey, questionId), t);
    /** @param {(key: string, label: string) => TableColumn} column */
    const groups = (column) => cmp.groups.map((g) => column(`group:${g.id}`, g.text));
    if (raw.type === 'rating') {
      return {
        title,
        columns: [text('item', t('report.colItem')), ...groups(numeric), numeric('mean', t('report.colMean')), ...testColumns(e)],
        rows: raw.rows.map((/** @type {any} */ row) => [
          row.text, ...row.cells.map((/** @type {any} */ c) => num(c.mean)), num(row.overall), ...testCells(row.test),
        ]),
      };
    }
    if (raw.type === 'kano') {
      return {
        title,
        rowId: ['item'],
        columns: [text('item', t('report.colItem')), ...groups(text), ...testColumns(e)],
        rows: raw.rows.map((/** @type {any} */ row) => [
          row.text, ...row.categories.map((/** @type {string|null} */ c) => (c ? category(e, c) : null)),
          ...testCells(row.test),
        ]),
      };
    }
    return {
      title,
      // A single choice has one test for all options: the same figures in every row.
      columns: [text('item', t('colOption')), ...groups(numeric), ...testColumns(e)],
      rows: raw.options.map((/** @type {any} */ o) => [o.text, ...o.shares.map(num), ...testCells(o.test ?? raw.test)]),
    };
  },

  /**
   * A single or multiple choice: count and share per option, „Sonstiges“ last. The
   * share of a multiple choice names its base, as no line below goes along.
   * @param {Evaluation} e @param {string} questionId @returns {TableDescriptor|null}
   */
  choice(e, questionId) {
    const b = block(e, questionId, ['single', 'multi']);
    if (!b) return null;
    const { t } = e;
    const s = b.stats;
    const rows = s.options.map((/** @type {any} */ o) => [o.text, num(o.count), num(o.share), ...bounds(o.ci)]);
    if (b.question.other === true) rows.push([t('answerOther'), num(s.otherCount), s.answered ? num(s.otherCount / s.answered) : null, ...bounds(s.otherCi)]);
    return {
      title: b.title,
      columns: [text('option', t('colOption')), numeric('count', t('colCount')), numeric('share', t(s.type === 'multi' ? 'colShareMulti' : 'colShare')), ...boundColumns(e)],
      rows,
    };
  },

  /**
   * A rating matrix: n, mean, median, the counts of the values 1 to 5 and
   * the „k. A.“ answers per item.
   * @param {Evaluation} e @param {string} questionId @returns {TableDescriptor|null}
   */
  rating(e, questionId) {
    const b = block(e, questionId, ['rating']);
    if (!b) return null;
    const { t } = e;
    return {
      title: b.title,
      columns: [
        text('item', t('report.colItem')), numeric('n', t('report.colN')), numeric('mean', t('report.colMean')),
        numeric('median', t('report.colMedian')),
        ...[1, 2, 3, 4, 5].map((value) => numeric(`count${value}`, t('colDistValue', { value }))),
        numeric('na', t('report.colNa')), ...boundColumns(e),
      ],
      rows: b.stats.rows.map((/** @type {any} */ r) => [r.text, num(r.n), num(r.mean), num(r.median), ...r.dist.map(num), num(r.na), ...bounds(r.ci)]),
    };
  },

  /**
   * A Kano question: category, Better, Worse, n and — when asked — the mean
   * importance per item.
   * @param {Evaluation} e @param {string} questionId @returns {TableDescriptor|null}
   */
  kano(e, questionId) {
    const b = block(e, questionId, ['kano']);
    if (!b) return null;
    const { t } = e;
    const importance = Boolean(b.question.importance);
    return {
      title: b.title,
      rowId: ['item'],
      columns: [
        text('item', t('report.colItem')), text('category', t('report.colCategory')), numeric('better', t('report.colBetter')),
        numeric('worse', t('report.colWorse')), numeric('n', t('report.colN')),
        ...(importance ? [numeric('importance', t('report.colImportance'))] : []),
      ],
      rows: b.stats.rows.map((/** @type {any} */ r) => [
        r.text, r.category ? category(e, r.category) : null, num(r.cs), num(r.ds), num(r.n),
        ...(importance ? [num(r.importanceMean)] : []),
      ]),
    };
  },
};

/**
 * All answers, one row per response, never filtered.
 * @param {any} model @param {(key: string, params?: object) => string} t @returns {TableDescriptor|null}
 */
export function answersTable(model, t) {
  const responses = legacyResponses(model);
  if (!responses.length) return null;
  const columns = worksheetColumns(model.survey, responses, [...model.recipients], worksheetStrings(t));
  return {
    title: t('answersTable'),
    columns: columns.map(({ key, name, type, role }) => ({ key, label: name, type, role })),
    rows: responses.map((_, r) => columns.map((c) => c.values[r])),
  };
}

/**
 * The evaluation under a fixed filter and grouping, null if one of them no
 * longer exists.
 * @param {TableContext} c @returns {Evaluation|null}
 */
function evaluation({ model, t, params }) {
  const { filter = null, groupBy = null } = /** @type {{ filter?: Filter, groupBy?: string|null }} */ (params);
  if (filter && !activeFilter(model.survey, filter)) return null;
  if (groupBy && !activeGroupBy(model.survey, groupBy)) return null;
  return { survey: model.survey, results: resultsSnapshot(model, { filter, groupBy }), t };
}

/**
 * @param {(e: Evaluation, questionId: string) => TableDescriptor|null} build
 * @returns {(c: TableContext) => TableDescriptor|null}
 */
const fixed = (build) => (c) => {
  const e = evaluation(c);
  return e && build(e, /** @type {any} */ (c.params).questionId);
};

/** @typedef {import('../../../core/table-link/linkable.js').SelectionContext} SelectionContext */
/** @typedef {import('../../../core/table-link/linkable.js').TableSelection} TableSelection */

/** Types of question the group comparison covers. */
const COMPARABLE = ['single', 'multi', 'rating', 'kano'];

/** @param {SelectionContext} c @param {string[]} types @returns {any[]} the questions of these types */
const questionsOf = ({ model }, types) => documentOrder(model.survey).map((e) => e.question).filter((q) => types.includes(q.type));

/**
 * Every filter with each of the further parameters.
 * @param {(c: SelectionContext) => object[]} [rest] what the table depends on besides the filter
 * @returns {(c: SelectionContext) => TableSelection[]}
 */
const filtered = (rest = () => [{}]) => (c) => {
  /** @type {{ filter: Filter, suffix?: string }[]} */
  const filters = [{ filter: null }, ...questionsOf(c, ['single', 'multi']).flatMap((q) => q.options.map((/** @type {any} */ o) => (
    { filter: { questionId: q.id, optionId: o.id }, suffix: optionText(o, c.t) })))];
  const params = rest(c);
  return filters.flatMap(({ filter, suffix }) => params.map((p) => ({ params: { filter, ...p }, ...(suffix ? { suffix } : {}) })));
};

/** @param {string[]} types @returns {(c: SelectionContext) => object[]} */
const perQuestion = (types) => (c) => questionsOf(c, types).map((q) => ({ questionId: q.id }));

/** What the tables can be asked for. */
export const selections = {
  ranking: filtered(),
  kanoOverview: filtered(),
  quality: filtered(),
  choice: filtered(perQuestion(['single', 'multi'])),
  rating: filtered(perQuestion(['rating'])),
  kano: filtered(perQuestion(['kano'])),
  comparison: filtered((c) => questionsOf(c, ['single']).flatMap((group) => questionsOf(c, COMPARABLE)
    .filter((q) => q.id !== group.id).map((q) => ({ groupBy: group.id, questionId: q.id })))),
};

/** @type {Record<string, (c: TableContext) => TableDescriptor|null>} */
export default {
  ...Object.fromEntries(Object.entries(surveyTables).map(([name, build]) => [name, fixed(build)])),
  answers: ({ model, t }) => answersTable(model, t),
};
