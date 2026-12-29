/**
 * D.Mike — design type "pb" (designs/pb.js)
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import pb from '../../../js/modules/doe-planner/domain/designs/pb.js';
import { correlatedPB } from '../../../js/modules/doe-planner/domain/design.js';
import { faultyPB } from './faulty-pb.js';
import { PB_DESIGNS } from '../../../js/modules/doe-planner/domain/tables.js';
import { plackettBurman } from '../../../js/engines/doe-planner-engine.js';
import { stateWith, NO_SOURCE } from './state.js';

suite('doe-planner designs — pb', () => {
  test('flags', () => {
    assertEqual(pb.centerPoints, true);
    assertEqual(pb.twoLevelOnly, true);
  });

  test('needs a selected PB row and two-level factors', () => {
    assertDeepEqual(pb.check(stateWith({ designType: 'pb' }), NO_SOURCE), { ok: false, reason: 'noPBDesign' });
    assertEqual(pb.isValid(stateWith({ designType: 'pb', selectedPBIdx: 0 }), NO_SOURCE), true);
    const multi = stateWith({ designType: 'pb', selectedPBIdx: 0, factors: [['A', ['1', '2', '3']], ['B', ['1', '2']]] });
    assertDeepEqual(pb.check(multi, NO_SOURCE), { ok: false, reason: 'twoLevelOnly' });
  });

  test('runs: next multiple of 4 above k, +3 with center points', () => {
    assertEqual(pb.runs(stateWith()), 4);
    const seven = stateWith({ factors: Array.from({ length: 7 }, (_, i) => [`F${i}`, ['-1', '1']]) });
    assertEqual(pb.runs(seven), 8);
    assertEqual(pb.runs(stateWith({ options: { centerPoints: true } })), 7);
  });

  test('designs exist up to 47 factors', () => {
    const withFactors = (/** @type {number} */ k) => stateWith({
      designType: 'pb', selectedPBIdx: 10, factors: Array.from({ length: k }, (_, i) => [`F${i}`, ['-1', '1']]),
    });
    assertEqual(pb.check(withFactors(47), NO_SOURCE).ok, true);
    assertDeepEqual(pb.check(withFactors(48), NO_SOURCE), { ok: false, reason: 'pbUnavailable' });
  });

  test('the table names the run counts the designs have', () => {
    for (const d of PB_DESIGNS) {
      const runs = new Set();
      for (let k = d.fMin; k <= d.fMax; k++) runs.add(plackettBurman(k).length);
      assertEqual(d.runs, [...runs].join(', '), d.label);
    }
  });

  test('a stored design with correlated factors is recognized, a correct one is not', () => {
    const of = (/** @type {number[][]} */ codedMatrix, designType = 'pb') => ({ designType, codedMatrix });
    for (const k of [4, 5, 6, 7]) {
      assertEqual(correlatedPB(of(faultyPB(k))), true, `faulty k=${k}`);
      assertEqual(correlatedPB(of([...faultyPB(k), ...faultyPB(k), Array(k).fill(0)])), true, `replicates, center k=${k}`);
    }
    for (const k of [2, 7, 11, 27, 47]) {
      const runs = plackettBurman(k);
      assertEqual(correlatedPB(of(runs)), false, `k=${k}`);
      assertEqual(correlatedPB(of([...runs, ...runs, Array(k).fill(0)].reverse())), false, `replicates, center, order k=${k}`);
    }
    assertEqual(correlatedPB(of(faultyPB(5), 'dopt')), false, 'other types are not meant to be orthogonal');
    assertEqual(correlatedPB(null), false);
  });

  test('resolution III', () => {
    assertEqual(pb.resolution(stateWith()), 'III');
  });
});
