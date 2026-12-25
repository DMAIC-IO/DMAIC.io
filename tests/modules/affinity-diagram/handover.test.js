/** Affinity diagram: groups to the VoC tree — what a repeated hand-over does, and the stack. */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { planNeeds, needStack, readyGroups } from '../../../js/modules/affinity-diagram/domain/handover.js';
import { FULL } from './fixtures.js';

const ME = 'aff';
/** @param {string} id @param {string} text */
const need = (id, text) => ({ id, text, drivers: [] });
/** @param {string} id @param {string} text @param {any[]} needs */
const voc = (id, text, needs) => ({ id, text, source: '', needs });
/** @param {string} groupId @param {string} needId @param {string} text @param {string} [vocId] */
const marker = (groupId, needId, text, vocId = 'v') => ({ groupId, instanceId: 'T', vocId, needId, text });
/** @param {any} [over] @returns {any} */
const plan = (over = {}) => planNeeds({ topic: FULL.topic, cards: FULL.cards, groups: FULL.groups, handovers: [], trees: [], ...over });
const tree = (/** @type {any[]} */ vocs) => [{ instanceId: 'T', vocs }];
const outcomes = (/** @type {any} */ p) => p.needs.map((/** @type {any} */ n) => [n.groupId, n.outcome, n.needId, n.mark]);
const WARM = { groups: [FULL.groups[0]], cards: [FULL.cards[0]] };

suite('Affinity diagram — plan of the hand-over', () => {
  test('only groups with a name and a written card are ready', () => {
    assertDeepEqual(readyGroups(FULL.groups, FULL.cards).map((g) => g.id), ['warm', 'time']);
    assertDeepEqual(readyGroups(FULL.groups, [{ id: 'x', text: ' ', groupId: 'warm' }]), []);
  });

  test('without a tree everything is new', () => {
    const p = plan();
    assertDeepEqual([p.instanceId, p.vocId], [null, null]);
    assertDeepEqual(outcomes(p), [['warm', 'added', null, true], ['time', 'added', null, true]]);
  });

  test('every state of need and group has its outcome', () => {
    const cases = [
      // needs in the tree, text at the hand-over, expected
      [[need('n', 'Food arrives hot')], 'Food arrives hot', ['unchanged', 'n', false]],
      [[need('n', 'edited there')], 'Food arrives hot', ['unchanged', 'n', false]],
      [[need('n', 'Old name')], 'Old name', ['updated', 'n', true]],
      [[need('n', 'edited there')], 'Old name', ['kept', 'n', false]],
      [[need('n', 'Food arrives hot')], 'Old name', ['unchanged', 'n', true]],
      [[], 'Food arrives hot', ['added', null, true]],
    ];
    for (const [needs, text, expected] of /** @type {any[]} */ (cases)) {
      const p = plan({ ...WARM, handovers: [marker('warm', 'n', text)], trees: tree([voc('v', 'reworded there', needs)]) });
      assertEqual(p.vocId, 'v');
      assertDeepEqual(outcomes(p)[0].slice(1), expected, JSON.stringify([needs, text]));
    }
  });

  test('without a marker the voice with the topic and the need with the name are taken', () => {
    const p = plan({ trees: tree([voc('other', 'x', [need('o', 'Food arrives hot')]), voc('v', ` ${FULL.topic} `, [need('n', 'Food arrives hot')])]) });
    assertEqual(p.vocId, 'v');
    assertDeepEqual(outcomes(p), [['warm', 'unchanged', 'n', true], ['time', 'added', null, true]]);
  });

  test('a deleted voice gives a new one in the same tree', () => {
    const p = plan({ ...WARM, handovers: [marker('warm', 'n', 'Food arrives hot', 'gone')], trees: tree([voc('v', 'x', [need('n', 'Food arrives hot')])]) });
    assertDeepEqual([p.instanceId, p.vocId], ['T', null]);
    assertDeepEqual(outcomes(p), [['warm', 'added', null, true]]);
  });

  test('a need belongs to one group: the same name twice gives two needs', () => {
    const groups = [{ id: 'a', name: 'Same' }, { id: 'b', name: 'Same' }];
    const cards = [{ id: '1', text: 'x', groupId: 'a' }, { id: '2', text: 'y', groupId: 'b' }];
    const trees = tree([voc('v', FULL.topic, [need('n', 'Same')])]);
    assertDeepEqual(outcomes(plan({ groups, cards, trees })), [['a', 'unchanged', 'n', true], ['b', 'added', null, true]]);
    assertDeepEqual(outcomes(plan({ groups, cards, trees, handovers: [marker('b', 'n', 'Same')] })), [['a', 'added', null, true], ['b', 'unchanged', 'n', false]]);
  });
});

suite('Affinity diagram — stack of the hand-over', () => {
  const opts = { topic: ` ${FULL.topic}`, source: 'Affinity diagram', selfId: ME };

  test('without a tree the stack adds tree, voice, need and marker', () => {
    const instance = { $from: 'tree', path: 'instanceId' };
    const vocId = { $from: 'voc', path: 'value' };
    const needId = { $from: 'need0', path: 'value' };
    assertDeepEqual(needStack({ ...opts, plan: plan(WARM) }), [
      { op: 'module.add', id: 'tree', module: 'voc-ctx-tree' },
      { op: 'instance.call', id: 'voc', module: 'voc-ctx-tree', instance, method: 'addVoc', args: [{ text: FULL.topic, source: 'Affinity diagram' }] },
      { op: 'instance.call', id: 'need0', module: 'voc-ctx-tree', instance, method: 'addNeed', args: [{ vocId, text: 'Food arrives hot' }] },
      { op: 'instance.call', module: 'affinity-diagram', instance: ME, method: 'recordHandover',
        args: [{ groupId: 'warm', instanceId: instance, vocId, needId, text: 'Food arrives hot' }] },
    ]);
  });

  test('a renamed group writes need and marker, a kept or unchanged one nothing', () => {
    const trees = tree([voc('v', 'x', [need('n', 'Old')])]);
    const updated = needStack({ ...opts, plan: plan({ ...WARM, handovers: [marker('warm', 'n', 'Old')], trees }) });
    assertDeepEqual(updated, [
      { op: 'instance.call', module: 'voc-ctx-tree', instance: 'T', method: 'updateNeed', args: [{ vocId: 'v', needId: 'n', text: 'Food arrives hot' }] },
      { op: 'instance.call', module: 'affinity-diagram', instance: ME, method: 'recordHandover',
        args: [{ groupId: 'warm', instanceId: 'T', vocId: 'v', needId: 'n', text: 'Food arrives hot' }] },
    ]);
    assertDeepEqual(needStack({ ...opts, plan: plan({ ...WARM, handovers: [marker('warm', 'n', 'Older')], trees }) }), []);
  });
});
