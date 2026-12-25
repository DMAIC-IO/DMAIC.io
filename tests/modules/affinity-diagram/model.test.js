/** Affinity diagram: commands, limits, invariants and the summary. */
import { suite, test, assertEqual, assertDeepEqual, assertThrows, assertTrue } from '../../test-utils.js';
import { MAX_CARDS, MAX_GROUPS, State } from '../../../js/modules/affinity-diagram/domain/model.js';
import { summarize } from '../../../js/modules/affinity-diagram/domain/board.js';
import { FULL } from './fixtures.js';

/** @param {object} [json] @returns {any} */
const load = (json = FULL) => State.fromJSON(structuredClone(json));
/** Card ids per place, in order. @param {any} m */
const board = (m) => Object.fromEntries([undefined, ...m.groups.map((/** @type {any} */ g) => g.id)]
  .map((id) => [id ?? '-', m.cards.filter((/** @type {any} */ c) => c.groupId === id).map((/** @type {any} */ c) => c.id)]));
const plain = (/** @type {any} */ v) => JSON.parse(JSON.stringify(v));

suite('Affinity diagram — cards', () => {
  test('every line with content becomes a card; the ids come back in order', () => {
    const m = load({ topic: '', cards: [], groups: [] });
    const ids = m.addCards({ text: ' one \r\n\n  \ntwo' });
    assertDeepEqual(plain(m.cards), [{ id: ids[0], text: 'one' }, { id: ids[1], text: 'two' }]);
  });

  test('cards can go straight into a group; an unknown group is refused', () => {
    const m = load();
    const [id] = m.addCards({ text: 'Cheese stuck', groupId: 'empty' });
    assertDeepEqual(board(m).empty, [id]);
    assertThrows(() => m.addCards({ text: 'x', groupId: 'nope' }));
  });

  test('without content and beyond the limit nothing is added', () => {
    const m = load();
    assertThrows(() => m.addCards({ text: ' \n ' }));
    let caught;
    try { m.addCards({ text: Array(MAX_CARDS - 5).fill('x').join('\n') }); } catch (e) { caught = /** @type {any} */ (e); }
    assertEqual(caught?.hintKey, 'maxCards');
    assertEqual(m.cards.length, 6);
    m.addCards({ text: Array(MAX_CARDS - 6).fill('x').join('\n') });
    assertEqual(m.cards.length, MAX_CARDS);
  });

  test('moving takes the end index in the target, inside a group and between groups', () => {
    const m = load();
    m.moveCard({ cardId: 'cold', groupId: 'warm', to: 1 });
    assertDeepEqual(board(m).warm, ['lukewarm', 'cold']);
    m.moveCard({ cardId: 'app', groupId: 'warm', to: 1 });
    assertDeepEqual(board(m).warm, ['lukewarm', 'app', 'cold']);
    m.moveCard({ cardId: 'lukewarm', groupId: null, to: 0 });
    assertDeepEqual(board(m), { '-': ['lukewarm', 'box'], warm: ['app', 'cold'], time: ['late'], noname: ['rude'], empty: [] });
    m.moveCard({ cardId: 'box', groupId: 'empty', to: 0 });
    assertDeepEqual(board(m).empty, ['box']);
    assertTrue(!('groupId' in m.cards.find((/** @type {any} */ c) => c.id === 'lukewarm')), 'ungrouped has no key');
  });

  test('a position beyond the target is refused', () => {
    const m = load();
    assertThrows(() => m.moveCard({ cardId: 'cold', groupId: 'warm', to: 2 }));
    assertThrows(() => m.moveCard({ cardId: 'cold', groupId: 'time', to: 2 }));
    m.moveCard({ cardId: 'cold', groupId: 'time', to: 1 });
    assertDeepEqual(board(m).time, ['late', 'cold']);
  });

  test('removing a card removes only that card', () => {
    const m = load();
    m.removeCard({ cardId: 'box' });
    assertDeepEqual(board(m)['-'], ['app']);
  });
});

suite('Affinity diagram — groups', () => {
  test('a removed group leaves its cards ungrouped and takes its marker along', () => {
    const m = load();
    m.recordHandover({ groupId: 'warm', instanceId: 'T', vocId: 'v', needId: 'n', text: 'x' });
    m.recordHandover({ groupId: 'time', instanceId: 'T', vocId: 'v', needId: 'n2', text: 'y' });
    m.removeGroup({ groupId: 'warm' });
    assertDeepEqual(board(m)['-'], ['cold', 'lukewarm', 'box', 'app']);
    assertDeepEqual(m.handovers.map((/** @type {any} */ h) => h.groupId), ['time']);
  });

  test('at the limit no group is added', () => {
    const m = load({ topic: '', cards: [], groups: [] });
    for (let i = 0; i < MAX_GROUPS; i++) m.addGroup({});
    let caught;
    try { m.addGroup({}); } catch (e) { caught = /** @type {any} */ (e); }
    assertEqual(caught?.hintKey, 'maxGroups');
  });

  test('one marker per group: a new one replaces the old', () => {
    const m = load();
    m.recordHandover({ groupId: 'warm', instanceId: 'T', vocId: 'v', needId: 'n', text: 'x' });
    m.recordHandover({ groupId: 'warm', instanceId: 'T', vocId: 'v', needId: 'n', text: 'y' });
    assertDeepEqual(plain(m.handovers), [{ groupId: 'warm', instanceId: 'T', vocId: 'v', needId: 'n', text: 'y' }]);
  });
});

suite('Affinity diagram — invariants', () => {
  test('repeated ids and unknown groups are repaired on load and refused on write', () => {
    const broken = {
      topic: '', groups: [{ id: 'g', name: 'a' }, { id: 'g', name: 'b' }],
      cards: [{ id: 'c', text: '1', groupId: 'g' }, { id: 'c', text: '2' }, { id: 'd', text: '3', groupId: 'gone' }],
    };
    /** @type {string[]} */
    const repairs = [];
    const m = /** @type {any} */ (State.fromJSON(broken, { repair: true, onRepair: (/** @type {string} */ f) => repairs.push(f) }));
    assertTrue(repairs.length > 0, 'reported');
    assertEqual(new Set(m.cards.map((/** @type {any} */ c) => c.id)).size, 3);
    assertEqual(new Set(m.groups.map((/** @type {any} */ g) => g.id)).size, 2);
    assertEqual(m.cards[2].groupId, undefined);
    assertEqual(m.cards[0].groupId, 'g');
    assertThrows(() => { load().cards = [{ id: 'a', text: '', groupId: 'gone' }]; });
  });
});

suite('Affinity diagram — summary', () => {
  test('counts written cards per place and the groups that can be handed over', () => {
    const m = load();
    assertDeepEqual(summarize(m.cards, m.groups), {
      cards: 6, grouped: 4, ungrouped: 2, groups: 4, ready: 2,
      perGroup: [{ groupId: 'warm', cards: 2 }, { groupId: 'time', cards: 1 }, { groupId: 'noname', cards: 1 }, { groupId: 'empty', cards: 0 }],
    });
  });

  test('an emptied card counts nowhere', () => {
    const m = load();
    m.cards.find((/** @type {any} */ c) => c.id === 'late').text = '  ';
    const { cards, grouped, ready } = summarize(m.cards, m.groups);
    assertDeepEqual([cards, grouped, ready], [5, 3, 1]);
  });
});
