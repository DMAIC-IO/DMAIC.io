/**
 * FMEA-MSR: rating by S/F/M (domain/rating.js), the model derivations and the
 * dashboard tile; process, design and RPN keep using S/O/D.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { rating, apRating, msrRating, rpnRating, isMsr, projF, projM } from '../../../js/modules/fmea/domain/rating.js';
import { State } from '../../../js/modules/fmea/domain/model.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import tile from '../../../js/modules/fmea/tile/tile.js';
import { validateSchema, resolveSettings } from '../../../js/pages/dashboard/tile-settings.js';

const plain = (v) => JSON.parse(JSON.stringify(v));
/** Action with reductions; a text only where the test needs one. */
const act = (over = {}) => ({ id: 'a1', text: '', resp: '', date: '', done: false, deltaS: 0, deltaO: 0, deltaD: 0, deltaF: 0, deltaM: 0, ...over });
/** Risk rated S/F/M; O and D hold values that would rate differently. */
const risk = (sev, freq, mon, over = {}) => ({ id: `r${sev}-${freq}-${mon}`, step: '', failureMode: '', effect: '', cause: '',
  prevention: '', control: '', monitoring: '', systemResponse: '', specialChar: '', justification: '',
  sev, occ: 1, det: 1, freq, mon, actions: [], ...over });

/** Model of the given method and type with these risks. */
const model = (risks, method = 'ap', fmeaType = 'msr') => State.fromJSON({ _schema: { name: 'fmea', version: '1.1' }, method, fmeaType, risks });
const derived = (m) => plain(evaluateDerived(m, /** @type {any} */ (undefined)));

suite('fmea msr rating: choice of the table', () => {
  test('MSR only with method ap and type msr', () => {
    assertEqual(isMsr({ method: 'ap', fmeaType: 'msr' }), true);
    assertEqual(isMsr({ method: 'rpn', fmeaType: 'msr' }), false);
    assertEqual(isMsr({ method: 'ap', fmeaType: 'design' }), false);
    assertEqual(rating('ap', 'msr') === msrRating, true);
    assertEqual(rating('rpn', 'msr') === rpnRating, true);
    assertEqual(rating('ap', 'process') === apRating, true);
  });
});

suite('fmea msr rating: levels and targets', () => {
  test('S, F and M decide, O and D do not', () => {
    assertEqual(msrRating.ap(risk(10, 4, 1)), 'M');
    assertEqual(msrRating.ap(risk(10, 4, 2)), 'H');
    assertEqual(apRating.ap(risk(10, 4, 2)), 'L');
  });
  test('a risk with S/O/D but without F or M is not rated', () => {
    for (const r of [risk(10, null, 2, { occ: 9, det: 9 }), risk(10, 4, null, { occ: 9, det: 9 })]) {
      assertEqual(msrRating.ap(r), null);
      assertEqual(msrRating.projAp(r), null);
      assertEqual(msrRating.category(r), 'none');
      assertEqual(msrRating.needsJustification(r), false);
    }
  });
  test('ΔF and ΔM lower the target, at least to 1', () => {
    const r = risk(10, 4, 2, { actions: [act({ deltaF: 1 }), act({ id: 'a2', deltaF: 1, deltaM: 9 })] });
    assertDeepEqual([projF(r), projM(r), msrRating.projAp(r)], [2, 1, 'L']);
  });
  test('a stored ΔS, ΔO or ΔD does not change the MSR target', () => {
    const r = risk(10, 4, 2, { actions: [act({ deltaS: 9, deltaO: 9, deltaD: 9 })] });
    assertEqual(msrRating.projAp(r), 'H');
    assertEqual(msrRating.projCategory(r), 'high');
  });
  test('H without action and justification asks for one', () => {
    assertEqual(msrRating.needsJustification(risk(10, 4, 2)), true);
    assertEqual(msrRating.needsJustification(risk(10, 4, 2, { justification: 'Reason' })), false);
    assertEqual(msrRating.needsJustification(risk(10, 4, 2, { actions: [act({ text: 'Add sensor' })] })), false);
  });
  test('order: AP, then S, F, M descending, unrated last', () => {
    const list = [risk(7, 2, 1), risk(null, 5, 5), risk(7, 6, 1), risk(10, 4, 2), risk(7, 6, 3), risk(7, 8, 1)];
    assertDeepEqual([...list].sort(msrRating.compare).map((r) => r.id), ['r10-4-2', 'r7-8-1', 'r7-6-3', 'r7-6-1', 'r7-2-1', 'rnull-5-5']);
  });
});

suite('fmea msr rating: model and tile', () => {
  const RISKS = [
    risk(10, 4, 2, { actions: [act({ date: '2026-03-02', done: true, deltaF: 1 }), act({ id: 'a2', date: '2026-04-02', deltaM: 1 })] }),
    risk(7, 2, 1),
  ];
  test('stats, riskRatings and burndown follow S/F/M', () => {
    const d = derived(model(RISKS));
    assertDeepEqual(d.stats, { kind: 'ap', total: 2, rated: 2, high: 1, medium: 0, low: 1, unjustified: 1 });
    assertDeepEqual(d.riskRatings.map((r) => [r.ap, r.projAp, r.needsJustification]), [['H', 'L', true], ['L', 'L', false]]);
    const t1 = Date.parse('2026-03-02'), t2 = Date.parse('2026-04-02');
    assertDeepEqual(d.burndown, { kind: 'ap', planX: [t1 - 86400000, t1, t2], planH: [1, 0, 0], planHM: [1, 1, 0],
      actX: [t1 - 86400000, t1], actH: [1, 0], actHM: [1, 1] });
  });
  test('switching the type rates the same risks by the other values and loses none', () => {
    const m = model(RISKS);
    m.fmeaType = 'process';
    assertDeepEqual(derived(m).riskRatings.map((r) => r.ap), ['L', 'L']);
    m.fmeaType = 'msr';
    assertDeepEqual(derived(m).riskRatings.map((r) => r.ap), ['H', 'L']);
    assertDeepEqual([m.risks[0].occ, m.risks[0].det, m.risks[0].freq, m.risks[0].mon], [1, 1, 4, 2]);
  });
  test('method rpn with type msr rates S × O × D', () => {
    const d = derived(model(RISKS, 'rpn'));
    assertEqual(d.stats.kind, 'rpn');
    assertDeepEqual(d.riskRatings.map((r) => [r.rpn, r.ap]), [[10, 'L'], [7, 'L']]);
  });
  test('sortByPriority uses the MSR order', () => {
    const m = model([RISKS[1], RISKS[0]]);
    m.sortByPriority({});
    assertDeepEqual(m.risks.map((r) => r.id), ['r10-4-2', 'r7-2-1']);
  });
  test('the tile shows the MSR priority', () => {
    const settings = resolveSettings(validateSchema(tile.settings), {});
    const vm = tile.viewModel({ tileId: 't', instanceId: 'i', state: plain(model(RISKS).toJSON()), settings,
      i18n: { t: (k) => k, getLanguage: () => 'de' }, theme: 'light', chartManager: null, stateManager: null });
    assertDeepEqual(vm.top.map((x) => x.badge), ['AP H', 'AP L']);
  });
});
