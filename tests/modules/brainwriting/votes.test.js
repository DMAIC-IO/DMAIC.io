/** Brainwriting: points per person and groups — commands, budget, repair, sums, export. */
import { suite, test, assertDeepEqual, assertEqual } from '../../test-utils.js';
import { setFields } from '../../../js/core/model.js';
import { State } from '../../../js/modules/brainwriting/domain/model.js';
import { sortedIdeas, votesOf } from '../../../js/modules/brainwriting/domain/votes.js';
import { ideaTable, toTree } from '../../../js/modules/brainwriting/io/export.js';
import { FULL } from './fixtures.js';

const t = (/** @type {string} */ key, /** @type {any} */ p) => (p?.n ? `${key} ${p.n}` : key);
/** @param {() => any} fn @returns {any} the thrown error */
function errorOf(fn) {
  try { fn(); } catch (err) { return err; }
  throw new Error('Expected function to throw');
}
/** @param {object} [extra] @param {object} [opts] @returns {any} */
const load = (extra = {}, opts = undefined) => State.fromJSON(structuredClone({ ...FULL, ...extra }), opts);
/** @param {Record<string, Record<string, number>>} points per idea @returns {any[]} */
const withPoints = (points) => FULL.ideas.map((i) => (points[i.id] ? { ...i, points: points[i.id] } : i));
/** @param {any} m @returns {any} */
const plain = (m) => structuredClone(m.toJSON());
/** @param {any} m */
const votes = (m) => votesOf(m);

suite('Brainwriting — points and groups', () => {
  test('a fresh state gives five points per person and has no group', () => {
    const m = /** @type {any} */ (new State());
    assertDeepEqual([m.pointsPerPerson, plain(m).groups, m.voterId, m.sort], [5, [], '', 'entry']);
  });

  test('a person may put several points on one idea; 0 takes them back', () => {
    const m = load();
    m.setPoints({ ideaId: 'i1', participantId: 'ben', points: 3 });
    m.setPoints({ ideaId: 'i4', participantId: 'ben', points: 2 });
    m.setPoints({ ideaId: 'i1', participantId: 'anna', points: 1 });
    assertDeepEqual(votes(m).voters, [
      { participantId: 'anna', given: 1, left: 4 },
      { participantId: 'ben', given: 5, left: 0 },
      { participantId: 'kim', given: 0, left: 5 },
    ]);
    m.setPoints({ ideaId: 'i4', participantId: 'ben', points: 0 });
    assertEqual('points' in plain(m).ideas[3], false);
    assertEqual(votes(m).voters[1].left, 2);
  });

  test('more points than the budget are refused with a hint', () => {
    const m = load({ ideas: withPoints({ i1: { ben: 4 } }) });
    assertEqual(errorOf(() => m.setPoints({ ideaId: 'i2', participantId: 'ben', points: 2 })).hintKey, 'noPointsLeft');
    assertEqual(errorOf(() => m.setPoints({ ideaId: 'nope', participantId: 'ben', points: 1 })).param, 'ideaId');
    assertEqual(errorOf(() => m.setPoints({ ideaId: 'i1', participantId: 'nope', points: 1 })).param, 'participantId');
    m.setPoints({ ideaId: 'i1', participantId: 'ben', points: 5 });
    assertDeepEqual(plain(m).ideas[0].points, { ben: 5 });
  });

  test('a budget below the points given is refused; loading with repair cuts the points beyond it', () => {
    const ideas = withPoints({ i1: { ben: 3, anna: 1 }, i2: { ben: 2 }, i4: { ben: 1 } });
    const m = load({ ideas, pointsPerPerson: 6 });
    errorOf(() => setFields(m, { pointsPerPerson: 5 }));
    assertEqual(m.pointsPerPerson, 6);
    const cut = load({ ideas, pointsPerPerson: 4 }, { repair: true });
    assertDeepEqual(plain(cut).ideas.map((/** @type {any} */ i) => i.points), [{ ben: 3, anna: 1 }, { ben: 1 }, undefined, undefined]);
  });

  test('points of a person who has left count, an emptied idea is in no total', () => {
    const m = load({ ideas: withPoints({ i1: { gone: 2, ben: 1 }, i3: { ben: 2 } }) });
    assertDeepEqual(votes(m).ideas, [{ ideaId: 'i1', points: 3 }, { ideaId: 'i2', points: 0 }, { ideaId: 'i4', points: 0 }]);
    assertEqual(votes(m).voters[1].given, 3);
  });

  test('nobody who has left stays chosen to give points; a refused change keeps the choice', () => {
    const m = load({ voterId: 'kim' });
    errorOf(() => setFields(m, { participants: FULL.participants.slice(1) }));
    assertEqual(m.voterId, 'kim');
    setFields(m, { participants: FULL.participants.slice(0, 2) });
    assertEqual(m.voterId, '');
  });

  test('groups come, take ideas and go; the ideas stay', () => {
    const m = load({ ideas: withPoints({ i1: { ben: 2 }, i4: { anna: 1 } }) });
    const groupId = m.addGroup({});
    m.groups[0].name = 'Oven';
    for (const ideaId of ['i1', 'i3', 'i4']) m.setGroup({ ideaId, groupId });
    assertDeepEqual(votes(m).groups, [{ groupId, ideas: 2, points: 3 }]);
    m.setGroup({ ideaId: 'i4', groupId: null });
    assertEqual('groupId' in plain(m).ideas[3], false);
    assertEqual(errorOf(() => m.setGroup({ ideaId: 'i1', groupId: 'nope' })).param, 'groupId');
    m.removeGroup({ groupId });
    assertDeepEqual([plain(m).groups, plain(m).ideas.length, plain(m).ideas.some((/** @type {any} */ i) => 'groupId' in i)], [[], 4, false]);
  });

  test('at most 30 groups', () => {
    const m = load({ groups: Array.from({ length: 30 }, (_, i) => ({ id: `g${i}`, name: '' })) });
    assertEqual(errorOf(() => m.addGroup({})).hintKey, 'maxGroups');
  });

  test('an unknown group is refused; loading with repair takes it off and renews double ids', () => {
    const lost = { ...FULL.ideas[0], groupId: 'nope' };
    const m = load();
    errorOf(() => setFields(m, { ideas: [lost] }));
    assertDeepEqual(plain(m).ideas, FULL.ideas);
    const fixed = load({ ideas: [lost], groups: [{ id: 'g', name: 'a' }, { id: 'g', name: 'b' }] }, { repair: true });
    assertEqual('groupId' in plain(fixed).ideas[0], false);
    assertEqual(new Set(fixed.groups.map((/** @type {any} */ g) => g.id)).size, 2);
  });

  test('sorting by points keeps the order of entry in a tie and changes nothing stored', () => {
    const m = load({ ideas: withPoints({ i2: { ben: 1 }, i4: { ben: 2 } }) });
    const ids = (/** @type {any} */ sort) => sortedIdeas(m.ideas, sort).map((i) => i.id);
    assertDeepEqual(ids('entry'), ['i1', 'i2', 'i3', 'i4']);
    assertDeepEqual(ids('points'), ['i4', 'i2', 'i1', 'i3']);
    assertDeepEqual(m.ideas.map((/** @type {any} */ i) => i.id), ['i1', 'i2', 'i3', 'i4']);
  });

  test('the table gets points and group only once they are used', () => {
    const labels = (/** @type {any} */ m) => ideaTable(m, t)?.columns.map((c) => c.label).slice(5);
    assertDeepEqual(labels(load()), []);
    const m = load({ ideas: withPoints({ i1: { ben: 2 } }) });
    assertDeepEqual(labels(m), ['points']);
    const groupId = m.addGroup({});
    assertDeepEqual(labels(m), ['points']);
    m.setGroup({ ideaId: 'i2', groupId });
    assertDeepEqual(labels(m), ['points', 'group']);
    assertDeepEqual(ideaTable(m, t)?.rows.map((r) => r.slice(5)), [[2, ''], [0, 'unnamedGroup 1'], [0, '']]);
  });

  test('the tree holds points, groups and sums', () => {
    const tree = /** @type {any} */ (toTree(load({ ideas: withPoints({ i1: { ben: 2 } }) })));
    assertDeepEqual([tree.pointsPerPerson, tree.groups, tree.votes.ideas[0]], [5, [], { ideaId: 'i1', points: 2 }]);
  });
});
