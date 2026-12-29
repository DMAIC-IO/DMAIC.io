/**
 * Tests for modules/control-plan/domain/model.js — schema and defaults, the
 * JSON form, every command including the rejection of unknown row and step
 * ids (with the parameter named), the invariants (ids, specification order)
 * strict, on write and with repair, and `importRows` all or nothing.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { State, ROW_FIELDS, KINDS, SPECIAL_CHARS, STEP_KINDS } from '../../../js/modules/control-plan/domain/model.js';
import { setModelName, checkInvariantsAfter } from '../../../js/core/model.js';

setModelName(State, 'control-plan');

const SCHEMA = { _schema: { name: 'control-plan', version: '1.1' } };
const json = (v) => JSON.stringify(v);
const plain = (v) => JSON.parse(JSON.stringify(v));

/** @param {object} [p] a full row with defaults */
function fullRow(p = {}) {
  return {
    id: 'r1', characteristic: '', kind: '', specialChar: '', lsl: null, target: null, usl: null,
    method: '', sampleSize: '', frequency: '', measuredBy: '', chartedBy: '', decisionRule: '',
    steps: [], chartInstanceId: null, fmea: null, ...p,
  };
}

/** @param {string} id @param {object} [p] a full step with defaults @returns {any} */
const step = (id, p = {}) => ({ id, text: '', responsible: '', kind: 'action', noTo: null, ...p });

/** @param {...object} rows @returns {any} */
const withRows = (...rows) => State.fromJSON({ ...SCHEMA, rows: rows.map((r) => fullRow(r)) });

/** @param {() => any} fn @returns {any} */
function thrown(fn) {
  try { fn(); } catch (e) { return e; }
  return null;
}

suite('control-plan Model — schema and defaults', () => {
  test('fields, version, migrations', () => {
    assertDeepEqual(Object.keys(State.schema.fields), ['rows']);
    assertEqual(State.schema.version, '1.1');
    assertDeepEqual(Object.keys(State.schema.migrations ?? {}), ['1.0→1.1']);
    assertDeepEqual(Object.keys(State.schema.fields.rows.item.shape), [
      'id', 'characteristic', 'kind', 'specialChar', 'lsl', 'target', 'usl', 'method', 'sampleSize',
      'frequency', 'measuredBy', 'chartedBy', 'decisionRule', 'steps', 'chartInstanceId', 'fmea',
    ]);
    assertDeepEqual(Object.keys(State.schema.invariants), ['rowIds', 'stepIds', 'stepTargets', 'specOrder']);
  });

  test('ROW_FIELDS equals the field values of setRowField', () => {
    assertDeepEqual([...State.schema.commands.setRowField.params.field.values], [...ROW_FIELDS]);
  });

  test('KINDS and SPECIAL_CHARS equal the values of the schema, setRowField and importRows', () => {
    const row = State.schema.fields.rows.item.shape;
    assertDeepEqual([...row.kind.values], [...KINDS]);
    assertDeepEqual([...row.specialChar.values], [...SPECIAL_CHARS]);
    const imported = State.schema.commands.importRows.params.rows.item.shape;
    assertDeepEqual([...imported.kind.values], [...KINDS]);
    assertDeepEqual([...imported.specialChar.values], [...SPECIAL_CHARS]);
    assertDeepEqual([...row.steps.item.shape.kind.values], [...STEP_KINDS]);
    assertDeepEqual([...State.schema.commands.setStep.params.kind.values], [...STEP_KINDS]);
    assertDeepEqual([...imported.steps.item.shape.kind.values], [...STEP_KINDS]);
  });

  test('default: no rows, JSON form, no content', () => {
    const m = new State();
    assertEqual(json(m.toJSON()), json({ ...SCHEMA, rows: [] }));
    assertEqual(m.hasContent(), false);
  });

  test('a stored plan loads strictly and round-trips', () => {
    const data = {
      ...SCHEMA,
      rows: [fullRow({
        characteristic: 'Diameter', kind: 'kpov', specialChar: 'CC', lsl: 9.5, target: 10, usl: 10.5,
        method: 'Caliper', sampleSize: '5', frequency: 'hourly', measuredBy: 'Operator', chartedBy: 'QE',
        decisionRule: 'Nelson 1–8', steps: [step('s1', { text: 'Stop line', responsible: 'Shift lead' })],
        chartInstanceId: 'chart-1', fmea: { instanceId: 'fmea-1', riskId: 'f1' },
      })],
    };
    const m = State.fromJSON(plain(data));
    assertEqual(json(m.toJSON()), json(data));
    assertTrue(m.hasContent());
  });
});

suite('control-plan Model — rows', () => {
  test('addRow appends an empty row and returns its id', () => {
    const m = new State();
    const id = m.addRow();
    assertTrue(typeof id === 'string' && id !== '');
    assertEqual(json(m.rows), json([fullRow({ id })]));
    const id2 = m.addRow();
    assertTrue(id2 !== id);
    assertEqual(m.rows.length, 2);
  });

  test('removeRow removes the row; an unknown rowId names the param', () => {
    const m = withRows({ id: 'a' }, { id: 'b' });
    m.removeRow({ rowId: 'a' });
    assertDeepEqual(m.rows.map((r) => r.id), ['b']);
    const err = thrown(() => m.removeRow({ rowId: 'x' }));
    assertEqual(err?.param, 'rowId');
    assertTrue(/unknown rowId "x"/.test(err.message), err?.message);
  });

  test('setRowField writes text, enum and number fields', () => {
    const m = withRows({ id: 'a' });
    m.setRowField({ rowId: 'a', field: 'characteristic', value: 'Diameter' });
    m.setRowField({ rowId: 'a', field: 'kind', value: 'kpiv' });
    m.setRowField({ rowId: 'a', field: 'specialChar', value: 'SC' });
    m.setRowField({ rowId: 'a', field: 'lsl', value: 1.5 });
    m.setRowField({ rowId: 'a', field: 'usl', value: 3 });
    m.setRowField({ rowId: 'a', field: 'target', value: 2 });
    for (const f of ['method', 'sampleSize', 'frequency', 'measuredBy', 'chartedBy', 'decisionRule']) {
      m.setRowField({ rowId: 'a', field: f, value: `${f}!` });
    }
    const r = m.rows[0];
    assertEqual(r.characteristic, 'Diameter');
    assertEqual(r.kind, 'kpiv');
    assertEqual(r.specialChar, 'SC');
    assertDeepEqual([r.lsl, r.target, r.usl], [1.5, 2, 3]);
    assertEqual(r.decisionRule, 'decisionRule!');
    m.setRowField({ rowId: 'a', field: 'target', value: null });
    assertEqual(m.rows[0].target, null);
    m.setRowField({ rowId: 'a', field: 'lsl', value: '' });
    assertEqual(m.rows[0].lsl, null);
  });

  test('setRowField rejects unknown rowId, field and bad values', () => {
    const m = withRows({ id: 'a' });
    assertEqual(thrown(() => m.setRowField({ rowId: 'x', field: 'method', value: 'v' }))?.param, 'rowId');
    assertEqual(thrown(() => m.setRowField({ rowId: 'a', field: 'steps', value: 'v' }))?.param, 'field');
    assertEqual(thrown(() => m.setRowField({ rowId: 'a', field: 'kind', value: 'kpx' }))?.param, 'value');
    assertEqual(thrown(() => m.setRowField({ rowId: 'a', field: 'specialChar', value: 'XX' }))?.param, 'value');
    assertEqual(thrown(() => m.setRowField({ rowId: 'a', field: 'lsl', value: 'abc' }))?.param, 'value');
    assertEqual(thrown(() => m.setRowField({ rowId: 'a', field: 'usl', value: Infinity }))?.param, 'value');
    assertEqual(thrown(() => m.setRowField({ rowId: 'a', field: 'method', value: 3 }))?.param, 'value');
    assertEqual(json(m.rows), json([fullRow({ id: 'a' })]));
  });

  test('linkChart sets and clears the chart link', () => {
    const m = withRows({ id: 'a' });
    m.linkChart({ rowId: 'a', instanceId: 'chart-9' });
    assertEqual(m.rows[0].chartInstanceId, 'chart-9');
    m.linkChart({ rowId: 'a', instanceId: null });
    assertEqual(m.rows[0].chartInstanceId, null);
    assertEqual(thrown(() => m.linkChart({ rowId: 'x', instanceId: 'c' }))?.param, 'rowId');
    assertEqual(thrown(() => m.linkChart({ rowId: 'a', instanceId: '' }))?.param, 'instanceId');
  });

  test('linkRisk sets and clears the FMEA link; half a link is rejected', () => {
    const m = withRows({ id: 'a' });
    m.linkRisk({ rowId: 'a', instanceId: 'fmea-1', riskId: 'f3' });
    assertDeepEqual(m.rows[0].fmea, { instanceId: 'fmea-1', riskId: 'f3' });
    m.linkRisk({ rowId: 'a', instanceId: null, riskId: null });
    assertEqual(m.rows[0].fmea, null);
    assertEqual(thrown(() => m.linkRisk({ rowId: 'x', instanceId: 'f', riskId: 'r' }))?.param, 'rowId');
    assertEqual(thrown(() => m.linkRisk({ rowId: 'a', instanceId: 'fmea-1', riskId: null }))?.param, 'riskId');
    assertEqual(thrown(() => m.linkRisk({ rowId: 'a', instanceId: null, riskId: 'f3' }))?.param, 'instanceId');
    assertEqual(m.rows[0].fmea, null);
  });
});

suite('control-plan Model — reaction steps', () => {
  test('setStep with an explicit undefined is rejected at the parameter, the step keeps its values', () => {
    const m = withRows({ id: 'a', steps: [step('s1', { text: 'Stop', responsible: 'Operator' })] });
    assertEqual(thrown(() => m.setStep({ rowId: 'a', stepId: 's1', text: undefined, responsible: 'Lead' }))?.param, 'text');
    assertDeepEqual(plain(m.rows[0].steps), [step('s1', { text: 'Stop', responsible: 'Operator' })]);
  });

  test('addStep, setStep, removeStep', () => {
    const m = withRows({ id: 'a' });
    const s1 = m.addStep({ rowId: 'a' });
    const s2 = m.addStep({ rowId: 'a' });
    assertTrue(typeof s1 === 'string' && s1 !== '' && s1 !== s2);
    assertEqual(json(m.rows[0].steps), json([step(s1), step(s2)]));
    m.setStep({ rowId: 'a', stepId: s1, text: 'Stop the line' });
    m.setStep({ rowId: 'a', stepId: s1, responsible: 'Shift lead' });
    m.setStep({ rowId: 'a', stepId: s2, text: 'Inform QE', responsible: 'Operator' });
    assertEqual(json(m.rows[0].steps[0]), json(step(s1, { text: 'Stop the line', responsible: 'Shift lead' })));
    assertEqual(json(m.rows[0].steps[1]), json(step(s2, { text: 'Inform QE', responsible: 'Operator' })));
    m.removeStep({ rowId: 'a', stepId: s1 });
    assertDeepEqual(m.rows[0].steps.map((s) => s.id), [s2]);
  });

  test('unknown rowId and stepId name their param', () => {
    const m = withRows({ id: 'a', steps: [step('s1')] });
    assertEqual(thrown(() => m.addStep({ rowId: 'x' }))?.param, 'rowId');
    const err = thrown(() => m.setStep({ rowId: 'a', stepId: 'zz', text: 't' }));
    assertEqual(err?.param, 'stepId');
    assertTrue(/unknown stepId "zz"; available: s1/.test(err.message), err?.message);
    assertEqual(thrown(() => m.removeStep({ rowId: 'a', stepId: 'zz' }))?.param, 'stepId');
    assertEqual(thrown(() => m.moveStep({ rowId: 'a', stepId: 'zz', to: 0 }))?.param, 'stepId');
    assertEqual(thrown(() => m.setStep({ rowId: 'a', stepId: 's1', text: 5 }))?.param, 'text');
  });

  test('moveStep moves to the end index; out of range is rejected', () => {
    const steps = ['a', 'b', 'c'].map((id) => step(id, { text: id }));
    const m = withRows({ id: 'r', steps });
    m.moveStep({ rowId: 'r', stepId: 'a', to: 2 });
    assertDeepEqual(m.rows[0].steps.map((s) => s.id), ['b', 'c', 'a']);
    m.moveStep({ rowId: 'r', stepId: 'a', to: 0 });
    assertDeepEqual(m.rows[0].steps.map((s) => s.id), ['a', 'b', 'c']);
    m.moveStep({ rowId: 'r', stepId: 'b', to: 1 });
    assertDeepEqual(m.rows[0].steps.map((s) => s.id), ['a', 'b', 'c']);
    assertEqual(thrown(() => m.moveStep({ rowId: 'r', stepId: 'a', to: 3 }))?.param, 'to');
    assertEqual(thrown(() => m.moveStep({ rowId: 'r', stepId: 'a', to: -1 }))?.param, 'to');
  });
});

suite('control-plan Model — specification order', () => {
  test('lsl <= target <= usl where set, equal allowed', () => {
    const m = withRows({ id: 'a' });
    m.setRowField({ rowId: 'a', field: 'target', value: 5 });
    m.setRowField({ rowId: 'a', field: 'usl', value: 5 });
    m.setRowField({ rowId: 'a', field: 'lsl', value: 5 });
    assertDeepEqual([m.rows[0].lsl, m.rows[0].target, m.rows[0].usl], [5, 5, 5]);
  });

  test('a write that breaks the order is rejected and leaves the row', () => {
    const m = withRows({ id: 'a', lsl: 1, target: 2, usl: 3 });
    for (const [field, value] of [['lsl', 2.5], ['target', 0], ['target', 4], ['usl', 1.5]]) {
      const err = thrown(() => m.setRowField({ rowId: 'a', field, value }));
      assertEqual(err?.invariant, 'specOrder', `${field}=${value}`);
    }
    assertDeepEqual([m.rows[0].lsl, m.rows[0].target, m.rows[0].usl], [1, 2, 3]);
    // without target, lsl and usl alone are compared
    const n = withRows({ id: 'b', lsl: 4 });
    assertEqual(thrown(() => n.setRowField({ rowId: 'b', field: 'usl', value: 3 }))?.invariant, 'specOrder');
  });

  test('a field write (as x-field does it) is checked too', () => {
    const m = withRows({ id: 'a', lsl: 1, usl: 3 });
    const err = thrown(() => checkInvariantsAfter(m, 'rows', () => { m.rows[0].target = 9; }));
    assertEqual(err?.invariant, 'specOrder');
    assertEqual(m.rows[0].target, null);
  });

  test('stored data breaking the order is rejected strictly and repaired on load', () => {
    const bad = { ...SCHEMA, rows: [fullRow({ id: 'a', lsl: 5, target: 9, usl: 7 }), fullRow({ id: 'b', lsl: 8, usl: 2 })] };
    assertTrue(thrown(() => State.fromJSON(plain(bad))) !== null);
    const fields = [];
    const m = State.fromJSON(plain(bad), { repair: true, onRepair: (f) => fields.push(f) });
    assertTrue(fields.length > 0);
    assertDeepEqual([m.rows[0].lsl, m.rows[0].target, m.rows[0].usl], [5, null, 7]);
    assertDeepEqual([m.rows[1].lsl, m.rows[1].target, m.rows[1].usl], [8, null, null]);
  });
});

suite('control-plan Model — ids', () => {
  test('empty and duplicate row and step ids are rejected strictly and repaired', () => {
    const bad = {
      ...SCHEMA,
      rows: [
        fullRow({ id: 'a', steps: [step('s', { text: '1', responsible: '' }), step('s', { text: '2', responsible: '' })] }),
        fullRow({ id: 'a' }),
        fullRow({ id: '' }),
      ],
    };
    assertTrue(thrown(() => State.fromJSON(plain(bad))) !== null);
    const m = State.fromJSON(plain(bad), { repair: true });
    const rowIds = m.rows.map((r) => r.id);
    assertEqual(rowIds[0], 'a');
    assertEqual(new Set(rowIds).size, 3);
    assertTrue(rowIds.every((id) => id !== ''));
    const stepIds = m.rows[0].steps.map((s) => s.id);
    assertEqual(stepIds[0], 's');
    assertEqual(new Set(stepIds).size, 2);
    assertDeepEqual(m.rows[0].steps.map((s) => s.text), ['1', '2']);
  });
});

suite('control-plan Model — importRows', () => {
  test('appends rows with defaults for missing fields and returns the new ids', () => {
    const m = withRows({ id: 'a' });
    const ids = m.importRows({
      rows: [
        { characteristic: 'Torque', specialChar: 'CC', method: 'Torque wrench', fmea: { instanceId: 'fm', riskId: 'f1' } },
        { characteristic: 'Gap', lsl: 0.1, usl: 0.3, steps: [{ text: 'Re-adjust', responsible: 'Setter' }, { text: 'Inform' }] },
      ],
    });
    assertEqual(ids.length, 2);
    assertDeepEqual(m.rows.map((r) => r.id), ['a', ...ids]);
    assertEqual(json(m.rows[1]), json(fullRow({
      id: ids[0], characteristic: 'Torque', specialChar: 'CC', method: 'Torque wrench', fmea: { instanceId: 'fm', riskId: 'f1' },
    })));
    const gap = m.rows[2];
    assertDeepEqual([gap.lsl, gap.target, gap.usl], [0.1, null, 0.3]);
    assertDeepEqual(gap.steps.map((s) => [s.text, s.responsible]), [['Re-adjust', 'Setter'], ['Inform', '']]);
    assertTrue(gap.steps.every((s) => typeof s.id === 'string' && s.id !== ''));
    assertEqual(new Set(gap.steps.map((s) => s.id)).size, 2);
  });

  test('an explicit undefined is rejected at the parameter, nothing is added', () => {
    const m = withRows({ id: 'a' });
    const before = json(m.rows);
    for (const key of ['kind', 'lsl', 'method', 'chartInstanceId', 'fmea']) {
      assertEqual(thrown(() => m.importRows({ rows: [{ characteristic: 'Gap', [key]: undefined }] }))?.param, 'rows', key);
    }
    assertEqual(json(m.rows), before);
  });

  test('all or nothing: one bad row leaves the plan unchanged', () => {
    const m = withRows({ id: 'a' });
    const before = json(m.rows);
    const err = thrown(() => m.importRows({ rows: [{ characteristic: 'ok' }, { lsl: 3, usl: 1 }] }));
    assertEqual(err?.invariant, 'specOrder');
    assertEqual(json(m.rows), before);
    assertEqual(thrown(() => m.importRows({ rows: [{ kind: 'nope' }] }))?.param, 'rows');
    assertEqual(thrown(() => m.importRows({ rows: [{ id: 'x' }] }))?.param, 'rows');
    assertEqual(json(m.rows), before);
  });
});

suite('control-plan Model — checks and branches', () => {
  /** A row with an action, a check and an action. @returns {any} */
  const branched = () => withRows({ id: 'r', steps: [step('a'), step('b', { kind: 'check', noTo: 'a' }), step('c')] });

  test('setStep turns a step into a check and sets where "no" leads, null is the end', () => {
    const m = withRows({ id: 'r', steps: [step('a'), step('b')] });
    m.setStep({ rowId: 'r', stepId: 'a', kind: 'check' });
    m.setStep({ rowId: 'r', stepId: 'a', noTo: 'b' });
    assertDeepEqual(plain(m.rows[0].steps[0]), step('a', { kind: 'check', noTo: 'b' }));
    m.setStep({ rowId: 'r', stepId: 'a', noTo: null });
    assertEqual(m.rows[0].steps[0].noTo, null);
  });

  test('an unknown target, the step itself and an unknown kind are rejected, the step stays', () => {
    const m = branched();
    const before = json(m.rows);
    for (const noTo of ['zz', 'b', '']) {
      assertEqual(thrown(() => m.setStep({ rowId: 'r', stepId: 'b', noTo }))?.param, 'noTo', `noTo "${noTo}"`);
    }
    assertEqual(thrown(() => m.setStep({ rowId: 'r', stepId: 'b', kind: 'loop' }))?.param, 'kind');
    assertEqual(json(m.rows), before);
  });

  test('switching to an action and moving keep the target', () => {
    const m = branched();
    m.setStep({ rowId: 'r', stepId: 'b', kind: 'action' });
    m.moveStep({ rowId: 'r', stepId: 'b', to: 0 });
    assertDeepEqual(plain(m.rows[0].steps[0]), step('b', { noTo: 'a' }));
  });

  test('removing a step sends the checks that led to it to the end', () => {
    const m = branched();
    m.removeStep({ rowId: 'r', stepId: 'a' });
    assertDeepEqual(plain(m.rows[0].steps), [step('b', { kind: 'check' }), step('c')]);
  });

  test('stored targets that lead nowhere are rejected strictly and repaired on load', () => {
    const bad = { ...SCHEMA, rows: [fullRow({ steps: [step('a', { noTo: 'a' }), step('b', { noTo: 'zz' }), step('c', { noTo: 'a' })] })] };
    assertTrue(thrown(() => State.fromJSON(plain(bad))) !== null);
    const m = State.fromJSON(plain(bad), { repair: true });
    assertDeepEqual(m.rows[0].steps.map((s) => s.noTo), [null, null, 'a']);
  });

  test('importRows takes the target as position in the imported list', () => {
    const m = new State();
    m.importRows({ rows: [{ steps: [{ text: 'Worn?', kind: 'check', noToIndex: 2 }, { text: 'Change' }, { text: 'Inform', kind: 'check', noToIndex: null }] }] });
    const steps = m.rows[0].steps;
    assertDeepEqual(steps.map((s) => s.kind), ['check', 'action', 'check']);
    assertDeepEqual(steps.map((s) => s.noTo), [steps[2].id, null, null]);
  });

  test('importRows rejects a position outside the list, the step itself and a fraction', () => {
    const m = new State();
    for (const noToIndex of [0, 2, -1, 0.5]) {
      const steps = [{ text: 'Worn?', kind: 'check', noToIndex }, { text: 'Change' }];
      assertEqual(thrown(() => m.importRows({ rows: [{ steps }] }))?.param, 'rows', `noToIndex ${noToIndex}`);
    }
    assertEqual(m.rows.length, 0);
  });
});

suite('control-plan Model — migration 1.0 → 1.1', () => {
  test('every stored step becomes an action without a target, the rest stays word for word', () => {
    const old = { _schema: { name: 'control-plan', version: '1.0' }, rows: [fullRow({ characteristic: 'Gap', steps: [{ id: 's1', text: 'Stop', responsible: 'Operator' }] }), fullRow({ id: 'r2' })] };
    const m = State.fromJSON(plain(old));
    assertEqual(json(m.toJSON()), json({ ...SCHEMA, rows: [fullRow({ characteristic: 'Gap', steps: [step('s1', { text: 'Stop', responsible: 'Operator' })] }), fullRow({ id: 'r2' })] }));
  });
});

suite('control-plan Model — steps in the form of 2.12.0, as an agent writes them', () => {
  /** A step of 2.12.0: no kind, no target. */
  const old = (id) => ({ id, text: id, responsible: '' });

  test('rows are accepted without the new fields, kept as written and survive a reload', () => {
    const m = new State();
    m.rows = [fullRow({ steps: [old('a'), old('b')] })];
    const saved = plain(m.toJSON());
    assertDeepEqual(saved.rows, [fullRow({ steps: [old('a'), old('b')] })]);
    assertDeepEqual(plain(State.fromJSON(plain(saved)).toJSON()), saved);
  });

  test('the steps take the new fields afterwards, moving and removing work', () => {
    const m = withRows({ id: 'r', steps: [old('a'), old('b'), old('c')] });
    m.setStep({ rowId: 'r', stepId: 'c', kind: 'check', noTo: 'a' });
    m.moveStep({ rowId: 'r', stepId: 'b', to: 0 });
    assertDeepEqual(plain(m.rows[0].steps), [old('b'), old('a'), { ...old('c'), kind: 'check', noTo: 'a' }]);
    m.removeStep({ rowId: 'r', stepId: 'a' });
    assertDeepEqual(plain(m.rows[0].steps), [old('b'), { ...old('c'), kind: 'check', noTo: null }]);
  });

  test('a target that is given is still checked, the older fields stay required', () => {
    assertTrue(thrown(() => { new State().rows = [fullRow({ steps: [{ ...old('a'), noTo: 'zz' }] })]; }) !== null);
    assertTrue(thrown(() => { new State().rows = [fullRow({ steps: [{ id: 'a', text: '' }] })]; }) !== null);
  });
});
