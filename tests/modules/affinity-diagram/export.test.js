/** Affinity diagram: table and tree of the export. */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { State } from '../../../js/modules/affinity-diagram/domain/model.js';
import { toRows, toTree } from '../../../js/modules/affinity-diagram/io/export.js';
import { FULL } from './fixtures.js';

const t = (/** @type {string} */ key, /** @type {any} */ params) => (params ? `${key}:${params.n}` : key);
/** @param {object} json @returns {any} */
const load = (json) => State.fromJSON(structuredClone(json));

suite('Affinity diagram — export', () => {
  test('one row per written card, groups in order, ungrouped cards last, an empty group once', () => {
    const m = load(FULL);
    m.cards[5].text = ' ';
    assertDeepEqual(toRows(m, t), [
      ['group', 'card'],
      ['Food arrives hot', 'Pizza was cold'],
      ['Food arrives hot', 'Only lukewarm'],
      ['Delivery is on time', 'Waited an hour'],
      ['unnamedGroup:3', 'Driver was rude'],
      ['Fair price', ''],
      ['ungrouped', 'Box was crushed'],
    ]);
  });

  test('nothing to export without cards and groups', () => {
    assertEqual(toRows(load({ topic: 'x', cards: [], groups: [] }), t), null);
  });

  test('the tree holds content and summary, not the markers', () => {
    const tree = /** @type {any} */ (toTree(load(FULL)));
    assertDeepEqual(Object.keys(tree), ['topic', 'cards', 'groups', 'summary']);
    assertEqual(tree.summary.ready, 2);
  });
});
