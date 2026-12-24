/** Brainwriting: who writes on which sheet, and the numbers of the board. */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { boardOf, writerIndex } from '../../../js/modules/brainwriting/domain/rotation.js';
import { FULL, people } from './fixtures.js';

suite('Brainwriting — rotation', () => {
  test('in the first round everyone writes on the own sheet, then it goes to the next person', () => {
    assertDeepEqual([1, 2, 3].map((round) => [0, 1, 2].map((sheet) => writerIndex(sheet, round, 3))), [[0, 1, 2], [1, 2, 0], [2, 0, 1]]);
  });

  test('for 2 to 8 people every sheet is with every person exactly once and nobody has two sheets', () => {
    for (let n = 2; n <= 8; n++) {
      const { rounds } = boardOf(people(n), []);
      assertEqual(rounds.length, n);
      for (const r of rounds) assertEqual(new Set(r.sheets.map((s) => s.writerId)).size, n, `round ${r.round} of ${n}`);
      for (let s = 0; s < n; s++) assertEqual(new Set(rounds.map((r) => r.sheets[s].writerId)).size, n, `sheet ${s} of ${n}`);
    }
  });

  test('six people reach 108 ideas', () => {
    assertEqual(boardOf(people(6), []).capacity, 108);
  });

  test('an emptied idea is in no number, not even when selected', () => {
    const board = boardOf(FULL.participants, FULL.ideas);
    assertDeepEqual([board.ideas, board.selected, board.capacity], [3, 2, 27]);
    assertDeepEqual(board.rounds.map((r) => r.count), [2, 1, 0]);
    assertDeepEqual(board.rounds[1], {
      round: 2,
      count: 1,
      sheets: [{ sheetId: 'anna', writerId: 'ben', count: 1 }, { sheetId: 'ben', writerId: 'kim', count: 0 }, { sheetId: 'kim', writerId: 'anna', count: 0 }],
    });
  });
});
