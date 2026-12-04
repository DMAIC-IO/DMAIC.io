/**
 * D.Mike — design type "taguchi" (designs/taguchi.js)
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import taguchi from '../../../js/modules/doe-planner/domain/designs/taguchi.js';
import { stateWith, NO_SOURCE } from './state.js';

suite('doe-planner designs — taguchi', () => {
  test('flags: no center points, no dispersion', () => {
    assertEqual(taguchi.centerPoints, false);
    assertEqual(taguchi.dispersion, false);
  });

  test('needs an array that fits; without a choice the first one counts', () => {
    const noFit = { designType: 'taguchi', factors: [['A', ['1', '2', '3', '4']], ['B', ['1', '2']]] };
    assertDeepEqual(taguchi.check(stateWith(noFit), NO_SOURCE), { ok: false, reason: 'noTaguchiArray' });
    assertDeepEqual(taguchi.check(stateWith({ designType: 'taguchi' }), NO_SOURCE), { ok: true, reason: null });
    assertEqual(taguchi.isValid(stateWith({ designType: 'taguchi', options: { taguchiArray: 'L4' } }), NO_SOURCE), true);
  });

  test('runs and resolution from the array in use, ? and OA without', () => {
    const noFit = { factors: [['A', ['1', '2', '3', '4']], ['B', ['1', '2']]] };
    assertEqual(taguchi.runs(stateWith({ options: { taguchiArray: 'L8' } })), 8);
    assertEqual(taguchi.runs(stateWith()), 4);
    assertEqual(taguchi.runs(stateWith(noFit)), '?');
    assertEqual(taguchi.resolution(stateWith({ options: { taguchiArray: 'L8' } })), 'L8');
    assertEqual(taguchi.resolution(stateWith()), 'L4');
    assertEqual(taguchi.resolution(stateWith(noFit)), 'OA');
  });

  test('a chosen array that no longer fits gives way to the first that does', () => {
    const four = ['A', 'B', 'C', 'D'].map((n) => [n, ['1', '2']]);
    assertEqual(taguchi.selected(stateWith({ factors: four, options: { taguchiArray: 'L4' } })), 'L8');
  });

  test('candidates, selection and the level text key', () => {
    const s = stateWith();
    assertDeepEqual(taguchi.levelCounts(s), [2, 2]);
    const names = taguchi.candidates(s).map((c) => c.name);
    assertTrue(names.includes('L4'));
    assertEqual(taguchi.selected(s), names[0]);
    assertEqual(taguchi.selected(stateWith({ options: { taguchiArray: 'L8' } })), 'L8');
    assertEqual(taguchi.levelsKey(s), 'taguchiLevels2');
    assertEqual(taguchi.levelsKey(stateWith({ factors: [['A', ['1', '2', '3']], ['B', ['1', '2', '3']]] })), 'taguchiLevels3');
    assertEqual(taguchi.levelsKey(stateWith({ factors: [['A', ['1', '2', '3']], ['B', ['1', '2']]] })), 'taguchiLevelsMixed');
  });
});
