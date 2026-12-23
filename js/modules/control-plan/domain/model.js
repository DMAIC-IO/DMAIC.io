/**
 * D.Mike — Control plan: Model.
 *
 * One row per controlled characteristic (AIAG control plan): type KPIV/KPOV,
 * special characteristic, specification (LSL, target, USL), measurement
 * method, sample size, frequency, who measures and who keeps the chart, the
 * decision rule and the reaction plan as ordered steps. A step is an action or
 * a check: an action leads to the next step, a check to the next step on "yes"
 * and to `noTo` on "no" (`null`: the end of the plan). A row may link a
 * chart instance (`control-chart`, `attribute-control-chart`) and an FMEA
 * risk; the links are kept when the target disappears (data at the owner).
 * No DOM, no i18n.
 *
 * Stored: `{ _schema, rows }`. Ids are non-empty and unique (rows; steps
 * within a row), `noTo` names another step of the row, and LSL <= target <= USL where set — all checked on write,
 * repaired on load. `moveStep.to` is the END index.
 */
import {
  defineModel, command, list, object, text, number, oneOf, idOf, unchecked,
} from '../../../core/model.js';
import {
  requireEnum, requireNumber, requireText, requireKnownId, requireIndex, requireForm,
} from '../../../core/validate.js';
import { uid } from '../../../core/uid.js';
import { from1 } from './migrations.js';

/** The row fields `setRowField` writes. */
export const ROW_FIELDS = Object.freeze(['characteristic', 'kind', 'specialChar', 'lsl', 'target', 'usl',
  'method', 'sampleSize', 'frequency', 'measuredBy', 'chartedBy', 'decisionRule']);
/** Values of the row type. */
export const KINDS = Object.freeze(['', 'kpiv', 'kpov']);
/** Values of the special characteristic. */
export const SPECIAL_CHARS = Object.freeze(['', 'CC', 'SC']);
/** Values of a reaction step: something to do, or a yes/no question. */
export const STEP_KINDS = Object.freeze(['action', 'check']);

const NUMBER_FIELDS = Object.freeze(['lsl', 'target', 'usl']);

/**
 * True when every id is non-empty and occurs once.
 * @param {ReadonlyArray<{ id: string }>} items @returns {boolean}
 */
function validIds(items) {
  const ids = items.map((x) => x.id);
  return ids.every((id) => id !== '') && new Set(ids).size === ids.length;
}

/**
 * Empty and duplicate ids get a new one; nothing is dropped.
 * @param {Array<{ id: string }>} items @returns {void}
 */
function repairIds(items) {
  const taken = new Set(items.map((x) => x.id));
  const seen = new Set();
  for (const x of items) {
    if (x.id === '' || seen.has(x.id)) {
      let id = uid();
      while (taken.has(id)) id = uid();
      taken.add(id);
      x.id = id;
    }
    seen.add(x.id);
  }
}

/**
 * True when "no" of the step leads to the end or to another step of the row.
 * @param {{ id: string, noTo?: string|null }} step
 * @param {ReadonlyArray<{ id: string }>} steps the steps of the row
 * @returns {boolean}
 */
function validTarget(step, steps) {
  const target = step.noTo ?? null;
  return target === null || (target !== step.id && steps.some((s) => s.id === target));
}

/**
 * LSL <= target <= USL for the values that are set.
 * @param {{ lsl: number|null, target: number|null, usl: number|null }} r @returns {boolean}
 */
function specInOrder(r) {
  const set = [r.lsl, r.target, r.usl].filter((v) => v !== null);
  return set.every((v, i) => i === 0 || set[i - 1] <= v);
}

/**
 * A new id not yet used by `items`.
 * @param {ReadonlyArray<{ id: string }>} items @returns {string}
 */
function freshId(items) {
  let id = uid();
  while (items.some((x) => x.id === id)) id = uid();
  return id;
}

/**
 * The row to `rowId` (already checked by `idOf`).
 * @param {any} m @param {string} rowId @returns {any}
 */
const rowOf = (m, rowId) => m.rows.find((/** @type {{ id: string }} */ r) => r.id === rowId);

/**
 * The step `stepId` of a row; an unknown id throws with param `stepId`.
 * @param {any} row @param {string} stepId @returns {any}
 */
function stepOf(row, stepId) {
  requireKnownId('stepId', stepId, row.steps.map((/** @type {{ id: string }} */ s) => s.id));
  return row.steps.find((/** @type {{ id: string }} */ s) => s.id === stepId);
}

/**
 * A full step with defaults.
 * @param {string} id @param {object} [values] @returns {any}
 */
function newStep(id, values = {}) {
  return { id, text: '', responsible: '', kind: 'action', noTo: null, ...values };
}

/**
 * The steps of an imported row: new ids, `noToIndex` resolved to them.
 * @param {ReadonlyArray<any>} given @returns {any[]}
 */
function importedSteps(given) {
  /** @type {any[]} */
  const steps = [];
  for (const { noToIndex: _noToIndex, ...values } of given) steps.push(newStep(freshId(steps), values));
  given.forEach(({ noToIndex = null }, i) => {
    if (noToIndex === null) return;
    requireForm('rows', noToIndex, noToIndex !== i && noToIndex >= 0 && noToIndex < steps.length,
      'as noToIndex the position of another step of the row, or null for the end');
    steps[i].noTo = steps[noToIndex].id;
  });
  return steps;
}

/**
 * A full row with defaults, `id` and `steps` given.
 * @param {string} id @param {object} [values] @returns {any}
 */
function newRow(id, values = {}) {
  return {
    id, characteristic: '', kind: '', specialChar: '', lsl: null, target: null, usl: null,
    method: '', sampleSize: '', frequency: '', measuredBy: '', chartedBy: '', decisionRule: '',
    steps: [], chartInstanceId: null, fmea: null, ...values,
  };
}

/**
 * The control plan's stored state and commands (rows, reaction steps, links).
 */
export class State extends defineModel({
  version: '1.1',
  migrations: { '1.0→1.1': from1 },
  fields: {
    /** the rows of the control plan in display order */
    rows: list(object({
      id: text(),
      characteristic: text(),
      kind: oneOf(['', 'kpiv', 'kpov']),
      specialChar: oneOf(['', 'CC', 'SC']),
      lsl: number({ nullable: true }),
      target: number({ nullable: true }),
      usl: number({ nullable: true }),
      method: text(),
      sampleSize: text(),
      frequency: text(),
      measuredBy: text(),
      chartedBy: text(),
      decisionRule: text(),
      steps: list(object({
        id: text(),
        text: text(),
        responsible: text(),
        // Optional: an agent may still set `rows` in the form of 1.0. Missing
        // means an action and the end; the commands and the migration write both.
        kind: oneOf(['action', 'check'], { optional: true }),
        noTo: text({ nullable: true, optional: true }),
      })),
      chartInstanceId: text({ nullable: true }),
      fmea: object({ instanceId: text(), riskId: text() }, { nullable: true }),
    }), { bulk: true }),
  },
  invariants: {
    rowIds: {
      fields: ['rows'],
      test(m) { return validIds(m.rows); },
      repair(m) { repairIds(m._v.rows); },
    },
    stepIds: {
      fields: ['rows'],
      test(m) { return m.rows.every((/** @type {any} */ r) => validIds(r.steps)); },
      repair(m) { for (const r of m._v.rows) repairIds(r.steps); },
    },
    stepTargets: {
      fields: ['rows'],
      test(m) {
        return m.rows.every((/** @type {any} */ r) => r.steps.every((/** @type {any} */ s) => validTarget(s, r.steps)));
      },
      repair(m) {
        for (const r of m._v.rows) for (const s of r.steps) if (!validTarget(s, r.steps)) s.noTo = null;
      },
    },
    specOrder: {
      fields: ['rows'],
      test(m) { return m.rows.every(specInOrder); },
      repair(m) {
        for (const r of m._v.rows) {
          if (r.lsl !== null && r.usl !== null && r.lsl > r.usl) r.usl = null;
          if (!specInOrder(r)) r.target = null;
        }
      },
    },
  },
  commands: {
    addRow: command({
      returns: text(),
      run() {
        const id = freshId(this.rows);
        this.rows.push(newRow(id));
        return id;
      },
    }),
    removeRow: command({
      params: { rowId: idOf('rows') },
      run({ rowId }) {
        this.rows = this.rows.filter((/** @type {{ id: string }} */ r) => r.id !== rowId);
      },
    }),
    setRowField: command({
      params: {
        rowId: idOf('rows'),
        field: oneOf(['characteristic', 'kind', 'specialChar', 'lsl', 'target', 'usl',
          'method', 'sampleSize', 'frequency', 'measuredBy', 'chartedBy', 'decisionRule']),
        value: unchecked({ type: 'string|number|null' }),
      },
      run({ rowId, field, value }) {
        let clean = value;
        if (field === 'kind') requireEnum('value', value, KINDS);
        else if (field === 'specialChar') requireEnum('value', value, SPECIAL_CHARS);
        else if (NUMBER_FIELDS.includes(field)) clean = value === '' || value === null ? null : requireNumber('value', value);
        else requireText('value', value);
        rowOf(this, rowId)[field] = clean;
      },
    }),
    addStep: command({
      params: { rowId: idOf('rows') },
      returns: text(),
      run({ rowId }) {
        const row = rowOf(this, rowId);
        const id = freshId(row.steps);
        row.steps.push(newStep(id));
        return id;
      },
    }),
    setStep: command({
      params: {
        rowId: idOf('rows'),
        stepId: text(),
        text: text({ optional: true }),
        responsible: text({ optional: true }),
        kind: oneOf(['action', 'check'], { optional: true }),
        noTo: text({ nullable: true, optional: true }),
      },
      run({ rowId, stepId, ...changes }) {
        const row = rowOf(this, rowId);
        const step = stepOf(row, stepId);
        if (typeof changes.noTo === 'string') {
          requireKnownId('noTo', changes.noTo, row.steps.map((/** @type {{ id: string }} */ s) => s.id)
            .filter((/** @type {string} */ id) => id !== stepId));
        }
        Object.assign(step, changes);
      },
    }),
    removeStep: command({
      params: { rowId: idOf('rows'), stepId: text() },
      run({ rowId, stepId }) {
        const row = rowOf(this, rowId);
        stepOf(row, stepId);
        row.steps = row.steps.filter((/** @type {{ id: string }} */ s) => s.id !== stepId)
          .map((/** @type {any} */ s) => (s.noTo === stepId ? { ...s, noTo: null } : s));
      },
    }),
    moveStep: command({
      params: { rowId: idOf('rows'), stepId: text(), to: number({ integer: true }) },
      run({ rowId, stepId, to }) {
        const row = rowOf(this, rowId);
        const step = stepOf(row, stepId);
        requireIndex('to', to, row.steps.length, { existing: true });
        const from = row.steps.indexOf(step);
        if (from === to) return;
        const steps = row.steps.slice();
        steps.splice(from, 1);
        steps.splice(to, 0, step);
        row.steps = steps;
      },
    }),
    linkChart: command({
      params: { rowId: idOf('rows'), instanceId: text({ nullable: true, nonEmpty: true }) },
      run({ rowId, instanceId }) { rowOf(this, rowId).chartInstanceId = instanceId; },
    }),
    linkRisk: command({
      params: {
        rowId: idOf('rows'),
        instanceId: text({ nullable: true, nonEmpty: true }),
        riskId: text({ nullable: true, nonEmpty: true }),
      },
      run({ rowId, instanceId, riskId }) {
        if (instanceId === null) requireForm('instanceId', instanceId, riskId === null, 'an FMEA instance id when riskId is set');
        else requireForm('riskId', riskId, riskId !== null, 'a risk id when instanceId is set');
        rowOf(this, rowId).fmea = instanceId === null ? null : { instanceId, riskId };
      },
    }),
    importRows: command({
      params: {
        rows: list(object({
          characteristic: text({ optional: true }),
          kind: oneOf(['', 'kpiv', 'kpov'], { optional: true }),
          specialChar: oneOf(['', 'CC', 'SC'], { optional: true }),
          lsl: number({ nullable: true, optional: true }),
          target: number({ nullable: true, optional: true }),
          usl: number({ nullable: true, optional: true }),
          method: text({ optional: true }),
          sampleSize: text({ optional: true }),
          frequency: text({ optional: true }),
          measuredBy: text({ optional: true }),
          chartedBy: text({ optional: true }),
          decisionRule: text({ optional: true }),
          steps: list(object({
            text: text({ optional: true }),
            responsible: text({ optional: true }),
            kind: oneOf(['action', 'check'], { optional: true }),
            noToIndex: number({ integer: true, nullable: true, optional: true }),
          }), { optional: true }),
          chartInstanceId: text({ nullable: true, nonEmpty: true, optional: true }),
          fmea: object({ instanceId: text({ nonEmpty: true }), riskId: text({ nonEmpty: true }) }, { nullable: true, optional: true }),
        })),
      },
      returns: list(text()),
      run({ rows }) {
        /** @type {string[]} */
        const ids = [];
        for (const { steps = [], ...values } of rows) {
          const id = freshId(this.rows);
          this.rows.push(newRow(id, { ...values, steps: importedSteps(steps) }));
          ids.push(id);
        }
        return ids;
      },
    }),
  },
}) {}
