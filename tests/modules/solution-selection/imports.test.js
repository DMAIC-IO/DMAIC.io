import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { State } from '../../../js/modules/morphological-box/domain/model.js';
import { listMorphologicalConcepts, conceptNote } from '../../../js/modules/solution-selection/domain/concepts.js';
import { suggestWeight, criteriaRows } from '../../../js/modules/solution-selection/domain/criteria-import.js';

/**
 * A box with three parameters (2 × 3 × 2 options) and fixed ids, so tests can
 * name options directly: p1 → a1 a2, p2 → b1 b2 b3, p3 → c1 c2.
 * @returns {State}
 */
function sampleBox() {
  return State.fromJSON({
    parameters: [
      { id: 'p1', name: 'Antrieb', options: [{ id: 'a1', label: 'Elektro' }, { id: 'a2', label: 'Benzin' }] },
      { id: 'p2', name: 'Fahrzeug', options: [{ id: 'b1', label: 'E-Bike' }, { id: 'b2', label: 'Roller' }, { id: 'b3', label: 'Auto' }] },
      { id: 'p3', name: 'Box', options: [{ id: 'c1', label: 'Thermo' }, { id: 'c2', label: 'Beheizt' }] },
    ],
  });
}

suite('Solution selection — concepts of the morphological box', () => {
  test('listMorphologicalConcepts reads every box through the instance service', async () => {
    const box = sampleBox();
    box.setConflict({ optionA: 'a2', optionB: 'b1', incompatible: true });
    const k = box.addConcept({});
    box.setConceptName({ conceptId: k, name: 'Schnell' });
    box.setConceptPick({ conceptId: k, parameterId: 'p1', optionId: 'a2' });
    box.setConceptPick({ conceptId: k, parameterId: 'p2', optionId: 'b1' });
    const boxes = { i1: new State(), i2: box };
    const instances = {
      list: ({ modules }) => {
        assertDeepEqual(modules, ['morphological-box']);
        return Object.keys(boxes).map((instanceId) => ({ instanceId, moduleId: 'morphological-box', phase: 'improve', title: '' }));
      },
      read: async (id) => ({ ...boxes[id].toJSON(), ...evaluateDerived(boxes[id], {}) }),
    };
    assertDeepEqual(await listMorphologicalConcepts(instances), [{
      instanceId: 'i2',
      conceptId: k,
      name: 'Schnell',
      picks: [
        { parameter: 'Antrieb', option: 'Benzin' },
        { parameter: 'Fahrzeug', option: 'E-Bike' },
      ],
      complete: false,
      conflictCount: 1,
    }]);
  });
});

suite('Solution selection — concept note', () => {
  test('joins the picks in box order', () => {
    assertEqual(conceptNote([{ parameter: 'Antrieb', option: 'Motor' }, { parameter: 'Material', option: 'Stahl' }]), 'Antrieb: Motor; Material: Stahl');
  });

  test('an unnamed parameter or option leaves no dangling colon', () => {
    assertEqual(conceptNote([{ parameter: '', option: 'Motor' }, { parameter: 'Material', option: '' }]), 'Motor');
    assertEqual(conceptNote([]), '');
  });
});

/** A read comparison with the given names and scores. @param {Array<[string, number, string?]>} xs */
const comparison = (xs) => ({
  criteria: xs.map(([text, , path = '']) => ({ text, nodeId: null, path })),
  result: { scores: xs.map(([, s]) => s), maxScore: Math.max(...xs.map(([, s]) => s)), ranking: [] },
});
/** @param {string} id @param {string} name @param {number} weight @param {string} [kind] */
const criterion = (id, name, weight, kind = 'weighted') => ({ id, name, weight, kind });

suite('Solution selection — criteria of the pairwise comparison', () => {
  test('suggestWeight maps 0 to 1 and the maximum to 10', () => {
    assertDeepEqual([[0, 4], [2, 4], [4, 4], [0, 0]].map(([s, m]) => suggestWeight(s, m)), [1, 6, 10, 1]);
  });

  test('a new name becomes a new row, a known one keeps its id', () => {
    assertDeepEqual(criteriaRows(comparison([[' kosten ', 4], ['Zeit', 0]]), [criterion('c1', 'Kosten', 5)]), [
      { name: 'kosten', path: '', weight: 10, criterionId: 'c1', oldWeight: 5, blocked: null },
      { name: 'Zeit', path: '', weight: 1, criterionId: null, oldWeight: null, blocked: null },
    ]);
  });

  test('a name twice in the source gives two new rows', () => {
    const rows = criteriaRows(comparison([['Kosten', 4, 'Kunde A'], ['kosten', 2, 'Kunde B']]), [criterion('c1', 'Kosten', 5)]);
    assertDeepEqual(rows.map((r) => [r.criterionId, r.path]), [[null, 'Kunde A'], [null, 'Kunde B']]);
  });

  test('a name twice among the criteria here gives a new row', () => {
    const rows = criteriaRows(comparison([['Kosten', 4]]), [criterion('c1', 'Kosten', 5), criterion('c2', 'KOSTEN', 3)]);
    assertEqual(rows[0].criterionId, null);
  });

  test('a match with a must criterion is blocked', () => {
    const [row] = criteriaRows(comparison([['Kosten', 4]]), [criterion('c1', 'Kosten', 5, 'must')]);
    assertDeepEqual([row.blocked, row.criterionId], ['must', null]);
  });

  test('an unfinished comparison has no rows', () => {
    assertDeepEqual(criteriaRows({ criteria: [{ text: 'Kosten', path: '' }], result: null }, []), []);
  });
});
