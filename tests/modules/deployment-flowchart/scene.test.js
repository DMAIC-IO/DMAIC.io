/**
 * Deployment-Flowchart image export: chain in one row per lane.
 */
import { suite, test, assert, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { buildDeploymentScene, SCENE_VARS } from '../../../js/modules/deployment-flowchart/io/scene.js';

const colors = Object.fromEntries(Object.keys(SCENE_VARS).map((k) => [k, `c-${k}`]));
const laneLabel = (/** @type {{ id: string, name: string }} */ lane) => lane.name || `<${lane.id}>`;
const opts = { t: (/** @type {string} */ k) => k, colors, laneLabel, measure: (/** @type {string} */ s, /** @type {number} */ size) => s.length * size * 0.6 };
const step = (/** @type {string} */ id, /** @type {string} */ laneId) => ({ id, title: id, description: '', laneId, substeps: [] });
const byRole = (/** @type {any} */ s, /** @type {string} */ role) => s.items.filter((/** @type {any} */ it) => it.role === role);
const lanes = [{ id: 'l1', name: 'Sales' }, { id: 'l2', name: 'Empty' }, { id: 'l3', name: 'Shop' }, { id: 'l4', name: '' }];

suite('Deployment-Flowchart image export', () => {
  const scene = buildDeploymentScene({ steps: [step('a', 'l1'), step('b', 'l3'), step('c', 'l1')], lanes }, opts);

  test('every lane has a row in model order, also without steps', () => {
    const labels = byRole(scene, 'label');
    assertDeepEqual(labels.map((/** @type {any} */ it) => it.text), ['Sales', 'Empty', 'Shop', '<l4>']);
    labels.slice(1).forEach((/** @type {any} */ it, /** @type {number} */ i) => assert(it.y > labels[i].y + 60, 'rows keep their height'));
  });

  test('a card stands in the column of its position and beside the label of its lane', () => {
    const cards = byRole(scene, 'card');
    const labels = byRole(scene, 'label');
    assert(cards[0].x < cards[1].x && cards[1].x < cards[2].x, 'left to right');
    assertEqual(cards[0].y, cards[2].y);
    const separators = scene.items.filter((/** @type {any} */ it) => it.kind === 'line' && it.dash).map((/** @type {any} */ it) => it.y1);
    assertEqual(separators.length, 3);
    assert(cards[1].y > separators[1] && cards[1].y + cards[1].h < separators[2], 'in the third row');
    assert(labels[2].y > separators[1] && labels[2].y < separators[2], 'beside its label');
  });

  test('one arrow less than steps, no stripes', () => {
    assertEqual(byRole(scene, 'connector').length, 2);
    assertEqual(byRole(scene, 'stripe').length, 0);
  });
});
