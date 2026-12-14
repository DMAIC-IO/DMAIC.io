/**
 * D.Mike — Control plan: Viewmodel.
 *
 * Content, commands and invariants live in the model (domain/model.js); the
 * agent surface comes from its schema. The table binds text fields with
 * `x-model`, numbers and choices with `x-field`; adding, removing and moving
 * rows and reaction steps run through `x-command` in the template. The
 * example creates the linked chart (example.js).
 */
import { createModule } from '../../../core/template-module.js';
import descriptor from '../module.js';
import { State } from '../domain/model.js';
import { beforeLoadExample } from './example.js';

/** @typedef {import('../domain/model.types.js').StateModel} ControlPlanModel */
/** @typedef {import('../domain/model.types.js').StateFields['rows'][number]} Row */

export default createModule({
  descriptor,
  Model: State,
  history: true,
  beforeLoadExample,
  config: {
    actions: [
      { icon: 'action.add', title: 'addRow', variant: 'primary', command: 'addRow' },
    ],
  },
  /** @type {import('../../../core/template-module.js').ViewFn<ControlPlanModel, {}>} */
  view(ctx) {
    return {
      /** No rows yet. */
      get isEmpty() { return this.model.rows.length === 0; },
      /**
       * A DOM id unique per instance and row.
       * @param {Row} row @param {string} name @returns {string}
       */
      fieldId(row, name) { return `control-plan-${ctx.instanceId}-${row.id}-${name}`; },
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
       * @param {string} rowId @param {number} i @returns {boolean}
       */
      isLast(rowId, i) {
        const row = this.model.rows.find((r) => r.id === rowId);
        return !row || i >= row.steps.length - 1;
      },
      /** @param {Row} row @returns {boolean} the row has no reaction step yet */
      noSteps(row) { return row.steps.length === 0; },

      // ─── Table export (x-table-export) ───────────────────
      /**
       * The rows as in the table, limits as numbers (empty → null), the
       * type by its name and the reaction plan as one text with numbered
       * steps (`1. text (responsible)`). Without rows `null`.
       * @returns {import('../../../core/table-export/descriptor.js').TableDescriptor|null}
       */
      rowsTableExport() {
        const rows = this.model.rows;
        if (rows.length === 0) return null;
        const text = (/** @type {string} */ key) => ({ label: this.t(key), type: /** @type {'text'} */ ('text') });
        const num = (/** @type {string} */ key) => ({ label: this.t(key), type: /** @type {'numeric'} */ ('numeric') });
        const kindName = (/** @type {string} */ k) => (k === 'kpiv' ? this.t('kindKpiv') : k === 'kpov' ? this.t('kindKpov') : '');
        const plan = (/** @type {Row} */ r) => r.steps
          .map((s, i) => `${i + 1}. ${s.text}${s.responsible ? ` (${s.responsible})` : ''}`).join('\n');
        return {
          title: this.t('name'),
          columns: [
            text('colCharacteristic'), text('colKind'), text('colSpecialChar'),
            num('colLsl'), num('colTarget'), num('colUsl'),
            text('colMethod'), text('colSampleSize'), text('colFrequency'),
            text('colMeasuredBy'), text('colChartedBy'), text('colDecisionRule'), text('stepsTitle'),
          ],
          rows: rows.map((r) => [
            r.characteristic, kindName(r.kind), r.specialChar, r.lsl, r.target, r.usl,
            r.method, r.sampleSize, r.frequency, r.measuredBy, r.chartedBy, r.decisionRule, plan(r),
          ]),
        };
      },
    };
  },
});
