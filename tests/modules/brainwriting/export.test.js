/** Brainwriting: the ideas as a table, the content as a tree. */
import { suite, test, assertDeepEqual, assertEqual } from '../../test-utils.js';
import { checkTableDescriptor } from '../../../js/core/table-export/descriptor.js';
import { State } from '../../../js/modules/brainwriting/domain/model.js';
import { ideaTable, toRows, toTree } from '../../../js/modules/brainwriting/io/export.js';
import { FULL } from './fixtures.js';

const t = (/** @type {string} */ key, /** @type {any} */ p) => (p?.n ? `${key} ${p.n}` : key);
/** @param {any} m @returns {any} */
const model = (m) => State.fromJSON(structuredClone(m));

suite('Brainwriting — exports', () => {
  test('a row per idea with a text: selection, sheet, round and writer', () => {
    assertDeepEqual(toRows(model(FULL), t), [
      ['selected', 'idea', 'sheet', 'round', 'writer'],
      ['yes', 'Second oven', 'Anna', 1, 'Anna'],
      ['', 'Prepare dough at noon', 'Anna', 1, 'Anna'],
      ['yes', 'Oven with two belts', 'Anna', 2, 'Ben'],
    ]);
  });

  test('the descriptor is valid; an unnamed person gets the placeholder', () => {
    const table = ideaTable(model({ ...FULL, ideas: [{ ...FULL.ideas[0], sheetId: 'kim' }] }), t);
    checkTableDescriptor(table);
    assertEqual(table?.rows[0][2], 'unnamedParticipant 3');
  });

  test('the stored writer counts; one who left is named as such', () => {
    const rows = (/** @type {string} */ writerId) => ideaTable(model({ ...FULL, ideas: [{ ...FULL.ideas[0], writerId }] }), t)?.rows[0][4];
    assertEqual(rows('ben'), 'Ben');
    assertEqual(rows('gone'), 'formerParticipant');
  });

  test('without a written idea there is no table', () => {
    const m = model({ ...FULL, ideas: [FULL.ideas[2]] });
    assertEqual(ideaTable(m, t), null);
    assertEqual(toRows(m, t), null);
  });

  test('the tree holds content and board', () => {
    const { board, votes, pointsPerPerson, groups, ...content } = /** @type {any} */ (toTree(model(FULL)));
    assertDeepEqual(content, FULL);
    assertDeepEqual([board.ideas, votes.ideas.length, pointsPerPerson, groups], [3, 3, 5, []]);
  });
});
