/**
 * Solution selection: the model — defaults, commands with their clean-up,
 * ratings bound to the reference, limits, invariants and their repair, derived.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { setFields } from '../../../js/core/model.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { State } from '../../../js/modules/solution-selection/domain/model.js';
import { W, P } from './fixtures.js';

/** @param {() => any} fn @returns {any} the thrown error */
function errorOf(fn) {
  try { fn(); } catch (err) { return err; }
  throw new Error('Expected function to throw');
}
/** @param {object} data @returns {any} */
const load = (data) => State.fromJSON(structuredClone(data));
/** @param {any} m @returns {any} the stored state without `_schema` */
function stored(m) {
  const { _schema, ...rest } = structuredClone(m.toJSON());
  return rest;
}
/** @param {any} m @param {string} id @returns {any} */
const entry = (m, id) => evaluateDerived(m, {}).result.entries.find((/** @type {any} */ e) => e.id === id);

suite('Solution selection model — criteria and solutions', () => {
  test('a fresh state is empty and starts with the Pugh matrix', () => {
    const m = new State();
    assertDeepEqual(stored(m), {
      method: 'pugh', criteria: [], alternatives: [], datumId: null, mustChecks: {}, pughRatings: {}, scores: {},
      decision: { alternativeId: null, reason: '' },
    });
    assertEqual(m.hasContent(), false);
  });

  test('addCriterion appends a weighted criterion with weight 5', () => {
    const m = new State();
    const id = m.addCriterion({});
    assertDeepEqual(stored(m).criteria, [{ id, name: '', kind: 'weighted', weight: 5 }]);
  });

  test('the first solution becomes the reference, the second does not', () => {
    const m = new State();
    const a = m.addAlternative({});
    m.addAlternative({});
    assertEqual(m.datumId, a);
    assertDeepEqual(stored(m).alternatives[0], { id: a, name: '', note: '', origin: null });
  });

  test('removing the reference promotes the first remaining solution, the last one leaves none', () => {
    const m = load(P);
    m.removeAlternative({ alternativeId: 'A' });
    assertEqual(m.datumId, 'B');
    m.removeAlternative({ alternativeId: 'C' });
    assertEqual(m.datumId, 'B');
    m.removeAlternative({ alternativeId: 'B' });
    assertEqual(m.datumId, null);
  });

  test('removing a solution removes its ratings, also those against it', () => {
    const m = load({ ...P, scores: W.scores, criteria: [...P.criteria, W.criteria[2]], pughRatings: { ...P.pughRatings, 'B:A:cost': -1, 'B:C:cost': 0 } });
    m.removeAlternative({ alternativeId: 'B' });
    assertDeepEqual(Object.keys(m.mustChecks), ['A:safety', 'C:safety']);
    assertDeepEqual(Object.keys(m.pughRatings), ['A:C:cost', 'A:C:time']);
    assertTrue(Object.keys(m.scores).every((k) => !k.startsWith('B:')), 'scores of B');
  });

  test('removing a criterion removes its entries in all three maps', () => {
    const m = load({ ...P, scores: { 'A:cost': 3, 'A:time': 4 } });
    m.removeCriterion({ criterionId: 'cost' });
    assertDeepEqual(Object.keys(m.pughRatings), ['A:B:time', 'A:C:time']);
    assertDeepEqual(Object.keys(m.scores), ['A:time']);
    m.removeCriterion({ criterionId: 'safety' });
    assertDeepEqual(stored(m).mustChecks, {});
  });

  test('moving takes the end index and keeps the ratings', () => {
    const m = load(W);
    m.moveCriterion({ criterionId: 'cost', to: 2 });
    m.moveAlternative({ alternativeId: 'C', to: 0 });
    assertDeepEqual(m.criteria.map((/** @type {any} */ c) => c.id), ['time', 'effort', 'cost']);
    assertDeepEqual(m.alternatives.map((/** @type {any} */ a) => a.id), ['C', 'A', 'B']);
    assertEqual(entry(m, 'B').weighted.sum, 156);
    assertEqual(m.datumId, 'A');
  });

  test('the 13th solution and the 31st criterion are rejected', () => {
    const m = new State();
    for (let i = 0; i < 12; i++) m.addAlternative({});
    for (let i = 0; i < 30; i++) m.addCriterion({});
    assertEqual(errorOf(() => m.addAlternative({})).hintKey, 'maxAlternatives');
    assertEqual(errorOf(() => m.addCriterion({})).hintKey, 'maxCriteria');
    assertDeepEqual([m.alternatives.length, m.criteria.length], [12, 30]);
  });
});

suite('Solution selection model — ratings', () => {
  test('changing the reference hides its ratings and restores them', () => {
    const m = load(P);
    m.setDatum({ alternativeId: 'B' });
    assertEqual(entry(m, 'A').state, 'incomplete');
    m.setPughRating({ alternativeId: 'A', criterionId: 'cost', value: -1 });
    m.setDatum({ alternativeId: 'A' });
    assertEqual(entry(m, 'B').pugh.net, 2);
    assertEqual(m.pughRatings['B:A:cost'], -1);
  });

  test('the reference cannot be rated against itself', () => {
    const err = errorOf(() => load(P).setPughRating({ alternativeId: 'A', criterionId: 'cost', value: 1 }));
    assertEqual(err.param, 'alternativeId');
  });

  test('a rating must fit the kind of its criterion', () => {
    const m = load(P);
    assertEqual(errorOf(() => m.setPughRating({ alternativeId: 'B', criterionId: 'safety', value: 1 })).param, 'criterionId');
    assertEqual(errorOf(() => m.setScore({ alternativeId: 'B', criterionId: 'safety', value: 1 })).param, 'criterionId');
    assertEqual(errorOf(() => m.setMustCheck({ alternativeId: 'B', criterionId: 'cost', value: 'met' })).param, 'criterionId');
  });

  test('null clears a rating', () => {
    const m = load({ ...P, scores: { 'B:cost': 4 } });
    m.setPughRating({ alternativeId: 'B', criterionId: 'cost', value: null });
    m.setScore({ alternativeId: 'B', criterionId: 'cost', value: null });
    m.setMustCheck({ alternativeId: 'B', criterionId: 'safety', value: null });
    assertTrue(!('A:B:cost' in m.pughRatings) && !('B:cost' in m.scores) && !('B:safety' in m.mustChecks), 'entries gone');
    assertEqual(entry(m, 'B').missing, 2);
  });

  test('scores and ratings outside their range are rejected', () => {
    const m = load(W);
    for (const value of [0, 11, 7.5]) {
      assertEqual(errorOf(() => m.setScore({ alternativeId: 'A', criterionId: 'cost', value })).param, 'value');
    }
    assertEqual(m.scores['A:cost'], 5);
    assertEqual(errorOf(() => m.setPughRating({ alternativeId: 'B', criterionId: 'cost', value: 2 })).param, 'value');
  });

  test('switching the kind keeps weight and ratings', () => {
    const m = load(W);
    m.criteria[0].kind = 'must';
    assertEqual(entry(m, 'A').state, 'incomplete');
    m.criteria[0].kind = 'weighted';
    assertDeepEqual([m.criteria[0].weight, m.scores['A:cost'], entry(m, 'A').weighted.sum], [8, 5, 140]);
  });

  test('switching the method keeps the ratings of both', () => {
    const m = load({ ...P, scores: { 'A:cost': 5 } });
    m.method = 'weighted';
    m.method = 'pugh';
    assertDeepEqual([stored(m).pughRatings, stored(m).scores], [P.pughRatings, { 'A:cost': 5 }]);
  });
});

suite('Solution selection model — imports', () => {
  const concept = (/** @type {string} */ conceptId, name = conceptId) => ({ name, note: `note ${conceptId}`, origin: { instanceId: 'box', conceptId } });

  test('importConcepts appends solutions with note and origin, the first becomes the reference', () => {
    const m = new State();
    assertEqual(m.importConcepts({ concepts: [concept('k1'), concept('k2')] }), 2);
    const { alternatives, datumId } = stored(m);
    assertDeepEqual(alternatives.map((/** @type {any} */ { id: _id, ...a }) => a), [concept('k1'), concept('k2')]);
    assertEqual(datumId, alternatives[0].id);
    assertTrue(alternatives[0].id !== alternatives[1].id, 'own ids');
  });

  test('importConcepts keeps the existing reference', () => {
    const m = load(P);
    m.importConcepts({ concepts: [concept('k1')] });
    assertEqual(m.datumId, 'A');
  });

  test('importConcepts rejects a known or repeated origin and changes nothing', () => {
    const m = load(W);
    m.importConcepts({ concepts: [concept('k1')] });
    const before = stored(m);
    for (const concepts of [[concept('k2'), concept('k1')], [concept('k3'), concept('k3')]]) {
      const err = errorOf(() => m.importConcepts({ concepts }));
      assertDeepEqual([err.param, err.hintKey], ['concepts', 'conceptKnown']);
    }
    assertDeepEqual(stored(m), before);
  });

  test('importConcepts beyond 12 solutions is rejected as a whole', () => {
    const m = load(W);
    const err = errorOf(() => m.importConcepts({ concepts: Array.from({ length: 10 }, (_, i) => concept(`k${i}`)) }));
    assertDeepEqual([err.param, err.hintKey], ['concepts', 'maxAlternatives']);
    assertDeepEqual(stored(m).alternatives, W.alternatives);
  });

  test('importCriteria changes only the weight of a known criterion and appends the others', () => {
    const m = load(W);
    assertEqual(m.importCriteria({ criteria: [
      { criterionId: 'cost', name: 'other name', weight: 3 }, { criterionId: null, name: 'Quality', weight: 9 },
    ] }), 2);
    const { criteria, scores } = stored(m);
    assertDeepEqual(criteria[0], { id: 'cost', name: 'Cost', kind: 'weighted', weight: 3 });
    assertDeepEqual({ ...criteria[3], id: '' }, { id: '', name: 'Quality', kind: 'weighted', weight: 9 });
    assertDeepEqual(scores, W.scores);
  });

  test('importCriteria rejects a must criterion, an unknown and a repeated id, and changes nothing', () => {
    const m = load(P);
    const row = (/** @type {string|null} */ criterionId) => ({ criterionId, name: 'x', weight: 2 });
    for (const criteria of [[row('cost'), row('safety')], [row('cost'), row('nope')], [row('cost'), row('cost')]]) {
      assertEqual(errorOf(() => m.importCriteria({ criteria })).param, 'criteria');
    }
    assertDeepEqual(stored(m).criteria, P.criteria);
  });

  test('importCriteria beyond 30 criteria is rejected as a whole', () => {
    const m = load(W);
    const criteria = [{ criterionId: 'cost', name: '', weight: 1 }, ...Array.from({ length: 28 }, (_, i) => ({ criterionId: null, name: `c${i}`, weight: 5 }))];
    assertDeepEqual([errorOf(() => m.importCriteria({ criteria })).hintKey, stored(m).criteria], ['maxCriteria', W.criteria]);
    assertEqual(m.importCriteria({ criteria: criteria.slice(0, 28) }), 28);
  });
});

suite('Solution selection model — decision', () => {
  test('decide sets the solution, clearDecision keeps the reason', () => {
    const m = load(W);
    m.decision.reason = 'cheapest to roll out';
    m.decide({ alternativeId: 'C' });
    assertDeepEqual(stored(m).decision, { alternativeId: 'C', reason: 'cheapest to roll out' });
    m.clearDecision({});
    assertDeepEqual(stored(m).decision, { alternativeId: null, reason: 'cheapest to roll out' });
  });

  test('removing the decided solution keeps the reason', () => {
    const m = load({ ...W, decision: { alternativeId: 'B', reason: 'fast' } });
    m.removeAlternative({ alternativeId: 'B' });
    assertDeepEqual(stored(m).decision, { alternativeId: null, reason: 'fast' });
  });
});

suite('Solution selection model — invariants', () => {
  /** A damaged stored state is refused, but loads repaired. */
  const repaired = (/** @type {object} */ data) => {
    let failed = false;
    try { load(data); } catch { failed = true; }
    assertTrue(failed, 'the damaged state is refused without repair');
    return stored(State.fromJSON(structuredClone(data), { repair: true }));
  };

  test('uniqueIds: duplicates go, ids with a colon are renewed', () => {
    const s = repaired({ ...W, scores: {}, criteria: [...W.criteria, { ...W.criteria[0], name: 'Again' }, { id: 'x:y', name: 'Colon', kind: 'weighted', weight: 5 }] });
    assertDeepEqual(s.criteria.map((/** @type {any} */ c) => c.name), ['Cost', 'Time', 'Effort', 'Colon']);
    assertTrue(!s.criteria[3].id.includes(':') && s.criteria[3].id !== '', 'new id');
  });

  test('validDatum: an unknown reference falls back to the first solution', () => {
    assertEqual(repaired({ ...W, datumId: 'nope' }).datumId, 'A');
    assertEqual(errorOf(() => setFields(load(W), { datumId: null })).invariant, 'validDatum');
  });

  test('knownRatings: entries without solution or criterion are dropped', () => {
    const s = repaired({ ...P, scores: { 'A:cost': 5, 'Z:cost': 5 }, pughRatings: { ...P.pughRatings, 'A:A:cost': 1, 'A:B:nope': 1 } });
    assertDeepEqual([s.scores, s.pughRatings], [{ 'A:cost': 5 }, P.pughRatings]);
    assertEqual(errorOf(() => setFields(load(P), { scores: { 'Z:cost': 5 } })).invariant, 'knownRatings');
  });

  test('validDecision: an unknown decided solution is dropped, the reason stays', () => {
    assertDeepEqual(repaired({ ...W, decision: { alternativeId: 'Z', reason: 'why' } }).decision, { alternativeId: null, reason: 'why' });
    assertEqual(errorOf(() => setFields(load(W), { decision: { alternativeId: 'Z', reason: '' } })).invariant, 'validDecision');
  });
});

suite('Solution selection model — derived', () => {
  test('result and sensitivity come from the calculation', () => {
    const d = evaluateDerived(load(W), {});
    assertDeepEqual(d.result.leaderIds, ['B']);
    assertEqual(d.sensitivity.length, 3);
    assertEqual(evaluateDerived(load(P), {}).sensitivity, null);
  });
});
