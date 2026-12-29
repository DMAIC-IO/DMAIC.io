/**
 * Opportunity-Flowchart image export: chain in two rows (value-adding, rework).
 */
import { suite, test, assert, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { buildOpportunityScene, SCENE_VARS } from '../../../js/modules/opportunity-flowchart/io/scene.js';

const colors = Object.fromEntries(Object.keys(SCENE_VARS).map((k) => [k, `c-${k}`]));
const opts = { t: (/** @type {string} */ k) => k, colors, measure: (/** @type {string} */ s, /** @type {number} */ size) => s.length * size * 0.6 };
const step = (/** @type {string} */ id, /** @type {'va'|'nva'} */ side) => ({ id, title: id, description: '', side, substeps: [] });
const byRole = (/** @type {any} */ s, /** @type {string} */ role) => s.items.filter((/** @type {any} */ it) => it.role === role);

suite('Opportunity-Flowchart image export', () => {
  const scene = buildOpportunityScene([step('a', 'va'), step('b', 'nva'), step('c', 'va')], opts);
  const cards = byRole(scene, 'card');

  test('columns follow the chain, rows follow the side', () => {
    assertEqual(cards.length, 3);
    assert(cards[0].x < cards[1].x && cards[1].x < cards[2].x, 'left to right');
    assertEqual(cards[0].y, cards[2].y);
    assert(cards[1].y >= cards[0].y + cards[0].h, 'rework below');
  });

  test('labels and stripes carry the colour of the side', () => {
    assertDeepEqual(byRole(scene, 'stripe').map((/** @type {any} */ it) => it.stroke), ['c-va', 'c-nva', 'c-va']);
    const labels = byRole(scene, 'label');
    assertEqual(labels[0].fill, 'c-va');
    assertEqual(labels.at(-1).fill, 'c-nva');
    assertEqual(labels.map((/** @type {any} */ it) => it.text).join(''), 'headerVAheaderNVA');
  });

  test('one arrow between two steps, in the row of the later one', () => {
    const arrows = byRole(scene, 'connector');
    assertEqual(arrows.length, 2);
    assert(arrows[0].x < cards[1].x && arrows[0].x > cards[0].x + cards[0].w, 'in the gap');
    assert(arrows[0].y > cards[1].y && arrows[0].y < cards[1].y + cards[1].h, 'beside the card');
  });

  test('both rows appear when one is empty', () => {
    const s = buildOpportunityScene([step('a', 'va')], opts);
    const label = byRole(s, 'label').at(-1);
    assertEqual(label.fill, 'c-nva');
    assert(label.y > byRole(s, 'card')[0].y + byRole(s, 'card')[0].h && label.y < s.height, 'below the cards, inside the picture');
  });
});
