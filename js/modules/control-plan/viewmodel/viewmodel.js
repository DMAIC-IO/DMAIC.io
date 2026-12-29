/**
 * D.Mike — Control plan: Viewmodel.
 *
 * Content, commands and invariants live in the model (domain/model.js); the
 * api surface comes from its schema. The table binds text fields with
 * `x-model`, numbers and choices with `x-field`; adding, removing and moving
 * rows and reaction steps run through `x-command` in the template. The
 * example creates the linked chart (example.js).
 */
import { createModule } from '../../../core/template-module.js';
import { command, idOf, number, text, date } from '../../../core/model.js';
import { asyncTask } from '../../../core/async-task.js';
import { userNameOf } from '../../../core/point-annotations.js';
import { todayISO } from '../../../core/local-date.js';
import descriptor from '../module.js';
import { State } from '../domain/model.js';
import { beforeLoadExample } from './example.js';
import { UiState } from './state.js';
import { chartsView } from './charts.js';
import { fmeaView } from './fmea.js';
import { brokenRules } from '../domain/rows.js';
import { ocapDiagram } from '../domain/diagram.js';
import { stepsText, targetOptions } from '../domain/steps.js';
import { rowsFromRisks } from '../domain/fmea-import.js';

/** @typedef {import('../domain/model.types.js').StateModel} ControlPlanModel */
/** @typedef {import('../domain/model.types.js').StateFields['rows'][number]} Row */
/** @typedef {Row['steps'][number]} Step */

/** @type {import('./state.types.js').ControlPlanViewFn} */
function planView() {
  return {
    /** No rows yet. */
    get isEmpty() { return this.model.rows.length === 0; },
    /** @param {number} i @returns {string} the 1-based row number */
    rowNum(i) { return String(i + 1); },
    /** @param {number} i @returns {number} the end index one step up */
    upIndex(i) { return i - 1; },
    /** @param {number} i @returns {number} the end index one step down */
    downIndex(i) { return i + 1; },
    /** @param {number} i @returns {boolean} the first step cannot move up */
    isFirst(i) { return i === 0; },
    /**
     * The last step of the row cannot move down.
     * @param {Row} row @param {number} i @returns {boolean}
     */
    isLast(row, i) { return i >= row.steps.length - 1; },
    /** @param {Row} row @returns {boolean} the row has no reaction step yet */
    noSteps(row) { return row.steps.length === 0; },
    /** @param {number} i @returns {string} the number of the step as the list shows it */
    stepNum(i) { return `${i + 1}.`; },
    /** @param {Step} step @returns {boolean} the step is a yes/no question */
    isCheck(step) { return step.kind === 'check'; },
    /** @param {Step} step @returns {boolean} "no" leads to the end */
    leadsToEnd(step) { return (step.noTo ?? null) === null; },
    /**
     * The steps "no" of a check can lead to.
     * @param {Row} row @param {Step} step
     * @returns {Array<{ id: string, label: string, selected: boolean }>}
     */
    noTargets(row, step) { return targetOptions(row.steps, step); },
    /**
     * Another target for "no" was chosen; the empty choice is the end.
     * @param {Event} event @param {Row} row @param {Step} step
     */
    noTargetChanged(event, row, step) {
      const { value } = /** @type {HTMLSelectElement} */ (event.target);
      this.model.setStep({ rowId: row.id, stepId: step.id, noTo: value === '' ? null : value });
    },
    /**
     * The reaction plan as a flowchart, configuration of `node-diagram`: one
     * entry, or none without a step. A list, because `x-widget-config` takes a
     * path and the loop gives it one.
     * @param {Row} row
     * @returns {Array<{ key: string, config: NonNullable<ReturnType<typeof ocapDiagram>> }>}
     */
    flowcharts(row) {
      const config = ocapDiagram(row.steps, { start: this.t('flowStart'), end: this.t('flowEnd'), yes: this.t('flowYes'), no: this.t('flowNo') });
      return config === null ? [] : [{ key: row.id, config }];
    },

    // ─── Table export (x-table-export) ───────────────────
    /**
     * The rows as in the table, limits as numbers (empty → null), the
     * type by its name, the reaction plan as one text with numbered
     * steps (see domain/steps.js), the linked FMEA risk and the number
     * of open signals (null without a readable chart). Without rows `null`.
     * @returns {import('../../../core/table-export/descriptor.js').TableDescriptor|null}
     */
    rowsTableExport() {
      const rows = this.model.rows;
      if (rows.length === 0) return null;
      const text = (/** @type {string} */ key) => ({ label: this.t(key), type: /** @type {'text'} */ ('text') });
      const num = (/** @type {string} */ key) => ({ label: this.t(key), type: /** @type {'numeric'} */ ('numeric') });
      const kindName = (/** @type {string} */ k) => (k === 'kpiv' ? this.t('kindKpiv') : k === 'kpov' ? this.t('kindKpov') : '');
      const plan = (/** @type {Row} */ r) => stepsText(r.steps, {
        check: this.t('kindCheck'), no: this.t('flowNo'), end: this.t('flowEnd'), step: (n) => this.t('stepRef', { number: n }),
      });
      return {
        title: this.t('name'),
        columns: [
          text('colCharacteristic'), text('colKind'), text('colSpecialChar'),
          num('colLsl'), num('colTarget'), num('colUsl'),
          text('colMethod'), text('colSampleSize'), text('colFrequency'),
          text('colMeasuredBy'), text('colChartedBy'), text('colDecisionRule'), text('stepsTitle'),
          text('colRisk'), num('colOpenSignals'),
        ],
        rows: rows.map((r) => {
          const view = this.rowView(r);
          const risk = this.riskView(r);
          return [
            r.characteristic, kindName(r.kind), r.specialChar, r.lsl, r.target, r.usl,
            r.method, r.sampleSize, r.frequency, r.measuredBy, r.chartedBy, r.decisionRule, plan(r),
            risk.state === 'missing' ? this.t('riskMissing') : risk.text,
            view.status.state === 'ok' ? view.openCount : null,
          ];
        }),
      };
    },
    /**
     * The acknowledgement log of all rows, one line per signal (open and
     * acknowledged), as the rows show it. Without a signal `null`.
     * @returns {import('../../../core/table-export/descriptor.js').TableDescriptor|null}
     */
    logTableExport() {
      const lines = this.model.rows.flatMap((/** @type {Row} */ r) => this.rowView(r).log.map((e) => [
        r.characteristic, e.index + 1, this.lineState(!e.acknowledged), brokenRules(e), e.date, e.user, e.comment,
      ]));
      if (lines.length === 0) return null;
      const col = (/** @type {string} */ key, /** @type {'text'|'numeric'} */ type = 'text') => ({ label: this.t(key), type });
      return {
        title: this.t('signalLog'),
        columns: [col('colCharacteristic'), col('logPoint', 'numeric'), col('logState'), col('logRules'), col('logDate'), col('logUser'), col('logComment')],
        rows: lines,
      };
    },
    /**
     * The log lines of all rows, each with the characteristic of its row.
     * @returns {Array<{ key: string, characteristic: string, point: string, rules: string, date: string, user: string, comment: string, open: boolean }>}
     */
    get allLogLines() {
      return this.model.rows.flatMap((/** @type {Row} */ r) => this.logLines(r)
        .map((l) => ({ ...l, key: `${r.id}:${l.key}`, characteristic: r.characteristic })));
    },
    /** @returns {boolean} at least one row has a signal to log */
    get hasAnyLog() { return this.model.rows.some((/** @type {Row} */ r) => this.rowView(r).log.length > 0); },
  };
}

export default createModule({
  descriptor,
  Model: State,
  State: UiState,
  history: true,
  beforeLoadExample,
  commands: {
    // A viewmodel command: it needs the live read of the chart, which a model
    // command does not see. It writes nothing into the plan.
    acknowledge: command({
      params: {
        rowId: idOf('rows'),
        index: number({ integer: true, min: 0 }),
        comment: text(),
        date: date({ empty: true, optional: true }),
        user: text({ optional: true }),
      },
      current() {
        return { comment: '', date: todayISO(), user: userNameOf(this._ui?.services?.stateManager) };
      },
      run({ rowId, index, comment, date: day, user }) {
        const row = this.model.rows.find((/** @type {Row} */ r) => r.id === rowId);
        if (comment.trim() === '') throw Object.assign(new Error(this.t('commentRequired')), { param: 'comment' });
        const open = this.rowView(row).status.open;
        if (!open.some((/** @type {{ index: number }} */ e) => e.index === index)) {
          throw Object.assign(new Error(this.t('notOpenSignal', { point: index + 1 })), { param: 'index' });
        }
        this.sendAnnotate(row.chartInstanceId, this.chartModuleOf(row), { index, comment: comment.trim(), date: day ?? '', user: user ?? '' });
      },
    }),
  },
  asyncTasks: {
    importFromFmea: asyncTask({
      params: { instanceId: text({ nonEmpty: true }) },
      /**
       * Takes the risks with a special characteristic (CC/SC) of one FMEA that no
       * row links yet as rows, all or nothing. Everything is read before the
       * first await; one `importRows` call writes it.
       * @param {{ instanceId: string }} args
       * @returns {Promise<number>} the number of rows added
       */
      async run({ instanceId }) {
        const existing = this.model.rows.map((/** @type {Row} */ r) => ({ fmea: r.fmea ? { instanceId: r.fmea.instanceId, riskId: r.fmea.riskId } : null }));
        const model = this.model;
        const instances = this._ui.services.instances;
        const read = await instances.read(instanceId, { fields: ['risks'] });
        const rows = rowsFromRisks(Array.isArray(read?.risks) ? read.risks : [], existing, instanceId);
        if (rows.length > 0) model.importRows({ rows });
        this.notifyImported(rows.length);
        return rows.length;
      },
    }),
  },
  config: {
    actions: [
      { icon: 'action.add', title: 'addRow', variant: 'primary', command: 'addRow' },
    ],
  },
  view: [planView, chartsView, fmeaView],
});
