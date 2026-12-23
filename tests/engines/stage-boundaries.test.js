/**
 * Stages of a control chart, read from the cells of a column
 * (engines/stage-boundaries.js).
 */
import { suite, test, assertDeepEqual } from '../test-utils.js';
import { stagesOfCells } from '../../js/engines/stage-boundaries.js';

suite('stage boundaries: from the cells of a column', () => {
  const cases = [
    ['a new stage at every change, a returning name is a new stage', ['A', 'A', 'B', 'B', 'A'], 5, [2, 4], ['A', 'B', 'A']],
    ['empty cells continue the stage above', ['A', null, ' ', 'B', undefined, ''], 6, [3], ['A', 'B']],
    ['empty cells before the first name are a stage without a name', [null, 'A', 'A'], 3, [1], ['', 'A']],
    ['a column shorter than the data continues its last stage', ['A', 'B'], 5, [1], ['A', 'B']],
    ['a column longer than the data is cut', ['A', 'A', 'B'], 2, [], ['A']],
    ['numbers are names too', [1, 1, 2], 3, [2], ['1', '2']],
    ['surrounding blanks do not make a new stage', ['A', ' A '], 2, [], ['A']],
    ['one value: no division', ['A', 'A'], 2, [], ['A']],
    ['nothing in it: no division, no name', [], 3, [], ['']],
  ];
  for (const [name, cells, length, boundaries, names] of cases) {
    test(name, () => assertDeepEqual(stagesOfCells(cells, length), { boundaries, names }));
  }
});
