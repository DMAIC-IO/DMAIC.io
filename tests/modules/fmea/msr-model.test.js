/**
 * FMEA-MSR: the new fields in the model (schema 1.1), the step '1.0→1.1' and
 * the commands that write them.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { State } from '../../../js/modules/fmea/domain/model.js';
import { from1_0 } from '../../../js/modules/fmea/domain/migrations.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { LEGACY_STATE } from './legacy.js';

const plain = (v) => JSON.parse(JSON.stringify(v));
const RISK_NEW = { monitoring: '', systemResponse: '', freq: null, mon: null };
const ACTION_NEW = { deltaF: 0, deltaM: 0 };
const ACTION_1_0 = { id: 'a1', text: 'Audit', resp: 'QS', date: '2026-04-01', done: true, deltaS: 1, deltaO: 2, deltaD: 3 };
const RISK_1_0 = { id: 'r1', step: 'Step', failureMode: 'Mode', effect: 'Effect', cause: 'Cause', prevention: 'P',
  control: 'C', specialChar: 'CC', justification: 'J', sev: 9, occ: 4, det: 6, actions: [ACTION_1_0] };
const state1_0 = (over = {}) => ({ _schema: { name: 'fmea', version: '1.0' }, method: 'ap', fmeaType: 'design',
  risks: [plain(RISK_1_0)], scales: { sevNone: 'Own' }, collapsed: ['r1'], ...over });
/** @param {() => void} fn */
const throws = (fn) => { try { fn(); } catch { return true; } return false; };

suite('fmea msr: migration 1.0→1.1', () => {
  test('adds the new fields and changes nothing else', () => {
    const j = plain(State.fromJSON(state1_0()).toJSON());
    assertEqual(j._schema.version, '1.1');
    assertDeepEqual(j.risks, [{ ...RISK_1_0, ...RISK_NEW, actions: [{ ...ACTION_1_0, ...ACTION_NEW }] }]);
    assertDeepEqual([j.method, j.fmeaType, j.scales, j.collapsed], ['ap', 'design', { sevNone: 'Own' }, ['r1']]);
  });
  test('missing risks, missing actions and missing fields load', () => {
    const { risks: _risks, ...without } = state1_0();
    assertDeepEqual(plain(State.fromJSON(without).toJSON()).risks, []);
    const { actions: _actions, ...bare } = RISK_1_0;
    assertDeepEqual(plain(State.fromJSON(state1_0({ risks: [bare] })).toJSON()).risks[0], { ...RISK_1_0, ...RISK_NEW, actions: [] });
    const thin = plain(State.fromJSON(state1_0({ risks: [{ id: 'r9' }] })).toJSON()).risks[0];
    assertDeepEqual([thin.id, thin.sev, thin.freq, thin.mon, thin.monitoring], ['r9', null, null, null, '']);
  });
  test('is pure and tolerates foreign shapes', () => {
    const old = state1_0();
    const before = plain(old);
    from1_0(old);
    assertDeepEqual(plain(old), before);
    for (const v of [null, 7, [], { risks: 'x' }, { risks: [null, 3] }]) assertTrue(!throws(() => from1_0(v)), JSON.stringify(v));
  });
  test('a state without _schema runs through both steps', () => {
    const j = plain(State.fromJSON(plain(LEGACY_STATE)).toJSON());
    assertEqual(j._schema.version, '1.1');
    assertEqual(j.risks.length, 3);
    for (const r of j.risks) {
      assertDeepEqual([r.freq, r.mon, r.monitoring, r.systemResponse], [null, null, '', '']);
      for (const a of r.actions) assertDeepEqual([a.deltaF, a.deltaM], [0, 0]);
    }
  });
  test('a saved MSR state loads unchanged', () => {
    const m = new State();
    m.fmeaType = 'msr';
    const riskId = m.addRisk({});
    m.setRiskValue({ riskId, field: 'freq', value: 4 });
    const j = plain(m.toJSON());
    assertDeepEqual(plain(State.fromJSON(plain(j)).toJSON()), j);
  });
});

suite('fmea msr: commands', () => {
  test('setRiskValue writes F, M and the two texts, empty takes a rating back', () => {
    const m = new State();
    const riskId = m.addRisk({});
    m.setRiskValue({ riskId, field: 'freq', value: 4 });
    m.setRiskValue({ riskId, field: 'mon', value: '10' });
    m.setRiskValue({ riskId, field: 'monitoring', value: 'Plausibility check' });
    m.setRiskValue({ riskId, field: 'systemResponse', value: 'Limp mode' });
    const r = m.risks[0];
    assertDeepEqual([r.freq, r.mon, r.monitoring, r.systemResponse], [4, 10, 'Plausibility check', 'Limp mode']);
    m.setRiskValue({ riskId, field: 'freq', value: '' });
    assertEqual(m.risks[0].freq, null);
    for (const field of ['freq', 'mon']) {
      for (const value of [0, 11, 2.5, 'x']) assertTrue(throws(() => m.setRiskValue({ riskId, field, value })), `${field} ${value}`);
    }
  });
  test('setActionValue writes ΔF and ΔM from 0 to 9', () => {
    const m = new State();
    const riskId = m.addRisk({});
    const actionId = m.addRiskAction({ riskId });
    for (const field of ['deltaF', 'deltaM']) {
      m.setActionValue({ riskId, actionId, field, value: 9 });
      assertEqual(m.risks[0].actions[0][field], 9);
      for (const value of [-1, 10, 1.5]) assertTrue(throws(() => m.setActionValue({ riskId, actionId, field, value })), `${field} ${value}`);
    }
  });
});

const derived = (m) => plain(evaluateDerived(m, /** @type {any} */ (undefined)));

suite('fmea msr: a risk in the form of 2.12.0, as an agent writes it', () => {
  test('is accepted without the new fields and counts as unrated in MSR', () => {
    const m = new State();
    m.risks = [plain(RISK_1_0)];
    assertDeepEqual(plain(m.toJSON()).risks, [RISK_1_0]);
    m.method = 'ap';
    m.fmeaType = 'design';
    const design = derived(m).riskRatings[0].ap;
    assertTrue(design !== null, 'S/O/D rate as before');
    m.fmeaType = 'msr';
    assertEqual(derived(m).riskRatings[0].ap, null);
    assertEqual(derived(m).stats.rated, 0);
    m.sortByPriority({});
    assertEqual(m.risks.length, 1);
  });
  test('takes the new fields afterwards and survives a reload', () => {
    const m = new State();
    m.fmeaType = 'msr';
    m.risks = [plain(RISK_1_0)];
    m.setRiskValue({ riskId: 'r1', field: 'freq', value: 3 });
    m.setRiskValue({ riskId: 'r1', field: 'mon', value: 5 });
    m.setActionValue({ riskId: 'r1', actionId: 'a1', field: 'deltaM', value: 4 });
    assertDeepEqual([derived(m).riskRatings[0].ap, derived(m).riskRatings[0].projAp], ['H', 'L']);
    const j = plain(m.toJSON());
    assertDeepEqual(plain(State.fromJSON(plain(j)).toJSON()), j);
  });
  test('the older fields stay required', () => {
    const { control: _control, ...bare } = RISK_1_0;
    assertTrue(throws(() => { new State().risks = [bare]; }));
  });
});
