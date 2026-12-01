/**
 * D.Mike — Survey builder: view part "table exports" (viewmodel/table-exports.js)
 *
 * One TableDescriptor per table of the recipients and results tabs, for the
 * core table export (`x-table-export`, js/core/table-export/). Raw values:
 * shares as fractions, means unrounded, dates as ISO strings, the five
 * counts of a rating distribution as five columns, `null` where a figure is
 * missing. The ranking exports all rows, not only the ten shown. Texts are
 * the module's own, as in the tables.
 */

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

  /** @returns {TableDescriptor|null} the imported responses: arrival and respondent */
  responsesTableExport() {
    const list = this.model.responses;
    if (!list.length) return null;
    return {
      title: this.t('responsesTitle'),
      columns: [text(this.t('colDate')), text(this.t('colRespondent'))],
      rows: list.map((r) => [r.submittedAt || null, this.respondent(r)]),
    };
  },

  /** @returns {TableDescriptor|null} the response rate per recipient group */
  rateGroupsTableExport() {
    const groups = this.results.responseRate.groups;
    if (!groups.length) return null;
    return {
      title: this.t('report.rateTitle'),
      columns: [text(this.t('report.colGroup')), numeric(this.t('report.colSent')), numeric(this.t('report.colAnswered')), numeric(this.t('report.colRate'))],
      rows: groups.map((g) => [g.group || this.t('report.groupNone'), num(g.sent), num(g.answered), num(g.rate)]),
    };
  },

  /** @returns {TableDescriptor|null} every ranked rating row, best first */
  rankingTableExport() {
    const all = this.results.ratingRanking;
    if (!all.length) return null;
    return {
      title: this.t('report.topTitle'),
      columns: [text(this.t('report.colItem')), numeric(this.t('report.colN')), numeric(this.t('report.colMean')), numeric(this.t('report.colTop'))],
      rows: all.map((r) => [r.text, num(r.n), num(r.mean), num(r.topShare)]),
    };
  },

  /** @returns {TableDescriptor|null} the Kano overview */
  kanoOverviewTableExport() {
    const all = this.results.kanoOverview;
    if (!all.length) return null;
    return {
      title: this.t('report.kanoTitle'),
      columns: [text(this.t('report.colItem')), text(this.t('report.colCategory')), numeric(this.t('report.colBetter')), numeric(this.t('report.colWorse'))],
      rows: all.map((k) => [k.text, this.kanoCategory(k.category), num(k.cs), num(k.ds)]),
    };
  },

  /**
   * One question of the group comparison: a row per option or item, a
   * column per group — shares of a choice, means of a rating, categories of
   * a Kano question.
   * @param {{ questionId: string, title: string }} part entry of `comparisonParts`
   * @returns {TableDescriptor|null}
   */
  comparisonTableExport(part) {
    const cmp = this.results.groupComparison;
    const raw = cmp?.questions.find((/** @type {any} */ q) => q.questionId === part?.questionId);
    if (!cmp || !raw) return null;
    const groups = cmp.groups.map((/** @type {any} */ g) => g.text);
    if (raw.type === 'rating') {
      return {
        title: part.title,
        columns: [text(this.t('report.colItem')), ...groups.map(numeric), numeric(this.t('report.colMean'))],
        rows: raw.rows.map((/** @type {any} */ row) => [row.text, ...row.cells.map((/** @type {any} */ c) => num(c.mean)), num(row.overall)]),
      };
    }
    if (raw.type === 'kano') {
      return {
        title: part.title,
        columns: [text(this.t('report.colItem')), ...groups.map(text)],
        rows: raw.rows.map((/** @type {any} */ row) => [row.text, ...row.categories.map((/** @type {string|null} */ c) => (c ? this.kanoCategory(c) : null))]),
      };
    }
    return {
      title: part.title,
      columns: [text(this.t('colOption')), ...groups.map(numeric)],
      rows: raw.options.map((/** @type {any} */ o) => [o.text, ...o.shares.map(num)]),
    };
  },

  /**
   * A single or multiple choice: count and share per option, „Sonstiges“ last.
   * @param {Block} b @returns {TableDescriptor|null}
   */
  choiceTableExport(b) {
    if (!b) return null;
    const s = b.stats;
    const rows = s.options.map((/** @type {any} */ o) => [o.text, num(o.count), num(o.share)]);
    if (this.hasOther(b)) rows.push([this.t('answerOther'), num(s.otherCount), s.n ? num(s.otherCount / s.n) : null]);
    return {
      title: b.title,
      columns: [text(this.t('colOption')), numeric(this.t('colCount')), numeric(this.t('colShare'))],
      rows,
    };
  },

  /**
   * A rating matrix: n, mean, median, the counts of the values 1 to 5 and
   * the „k. A.“ answers per item.
   * @param {Block} b @returns {TableDescriptor|null}
   */
  ratingTableExport(b) {
    if (!b) return null;
    const dist = [1, 2, 3, 4, 5].map((value) => numeric(this.t('colDistValue', { value })));
    return {
      title: b.title,
      columns: [
        text(this.t('report.colItem')), numeric(this.t('report.colN')), numeric(this.t('report.colMean')),
        numeric(this.t('report.colMedian')), ...dist, numeric(this.t('report.colNa')),
      ],
      rows: b.stats.rows.map((/** @type {any} */ r) => [r.text, num(r.n), num(r.mean), num(r.median), ...r.dist.map(num), num(r.na)]),
    };
  },

  /**
   * A Kano question: category, Better, Worse, n and — when asked — the mean
   * importance per item.
   * @param {Block} b @returns {TableDescriptor|null}
   */
  kanoTableExport(b) {
    if (!b) return null;
    const importance = this.hasImportance(b);
    return {
      title: b.title,
      columns: [
        text(this.t('report.colItem')), text(this.t('report.colCategory')), numeric(this.t('report.colBetter')),
        numeric(this.t('report.colWorse')), numeric(this.t('report.colN')),
        ...(importance ? [numeric(this.t('report.colImportance'))] : []),
      ],
      rows: b.stats.rows.map((/** @type {any} */ r) => [
        r.text, r.category ? this.kanoCategory(r.category) : null, num(r.cs), num(r.ds), num(r.n),
        ...(importance ? [num(r.importanceMean)] : []),
      ]),
    };
  },
});
