/** Brainwriting: the model — defaults, commands, limits, the locked circle, invariants with repair, derived. */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { setFields } from '../../../js/core/model.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { IDEAS_PER_ROUND, MAX_PARTICIPANTS, MAX_GROUPS, MIN_PARTICIPANTS, State } from '../../../js/modules/brainwriting/domain/model.js';
import { writerIdOf } from '../../../js/modules/brainwriting/domain/rotation.js';
import { FULL, people } from './fixtures.js';

/** @param {() => any} fn @returns {any} the thrown error */
function errorOf(fn) {
  try { fn(); } catch (err) { return err; }
  throw new Error('Expected function to throw');
}
/** @param {object} data @returns {any} */
const load = (data) => State.fromJSON(structuredClone(data));
/** @param {any} data @returns {any} */
const repaired = (data) => State.fromJSON(structuredClone(data), { repair: true });
/** @param {any} m @returns {any} the stored content */
function stored(m) {
  const { question, participants, ideas } = structuredClone(m.toJSON());
  return { question, participants, ideas };
}

/** @param {any} m @returns {string[]} the writer of every idea */
const writers = (m) => m.ideas.map((/** @type {any} */ i) => writerIdOf(m.participants, i));

suite('Brainwriting model', () => {
  test('a fresh state has six unnamed people and no idea', () => {
    const m = new State();
    assertDeepEqual(stored(m), { question: '', participants: people(6), ideas: [] });
    assertEqual(m.hasContent(), false);
    assertDeepEqual([m.tab, m.activeRound], ['collect', 1]);
  });

  test('addIdea puts an unselected idea on a sheet and returns its id', () => {
    const m = load({ ...FULL, ideas: [] });
    const id = m.addIdea({ sheetId: 'ben', round: 2, text: 'Größerer Ofen' });
    assertDeepEqual(stored(m).ideas, [{ id, sheetId: 'ben', round: 2, text: 'Größerer Ofen', selected: false, writerId: 'kim' }]);
  });

  test('a round takes three ideas per sheet; empty ones are allowed and rounds may stay incomplete', () => {
    const m = load({ ...FULL, ideas: [] });
    for (let i = 0; i < IDEAS_PER_ROUND; i++) m.addIdea({ sheetId: 'anna', round: 3, text: '' });
    assertEqual(errorOf(() => m.addIdea({ sheetId: 'anna', round: 3, text: 'x' })).hintKey, 'maxIdeas');
    m.addIdea({ sheetId: 'ben', round: 3, text: 'x' });
    m.addIdea({ sheetId: 'anna', round: 1, text: 'x' });
    assertEqual(m.ideas.length, 5);
  });

  test('an unknown sheet and a round beyond the last are refused by name', () => {
    const m = load(FULL);
    assertEqual(errorOf(() => m.addIdea({ sheetId: 'nope', round: 1, text: 'x' })).param, 'sheetId');
    assertEqual(errorOf(() => m.addIdea({ sheetId: 'anna', round: 4, text: 'x' })).param, 'round');
    assertEqual(errorOf(() => m.addIdea({ sheetId: 'anna', round: 0, text: 'x' })).param, 'round');
    assertDeepEqual(stored(m), FULL);
  });

  test('removeIdea removes the idea, an unknown id is refused', () => {
    const m = load(FULL);
    m.removeIdea({ ideaId: 'i2' });
    assertDeepEqual(m.ideas.map((/** @type {any} */ i) => i.id), ['i1', 'i3', 'i4']);
    assertEqual(errorOf(() => m.removeIdea({ ideaId: 'nope' })).param, 'ideaId');
  });

  test('people come and go within 2 to 8', () => {
    const m = new State();
    const id = m.addParticipant({});
    assertEqual(m.participants.at(-1)?.id, id);
    while (m.participants.length < MAX_PARTICIPANTS) m.addParticipant({});
    assertEqual(errorOf(() => m.addParticipant({})).hintKey, 'maxParticipants');
    while (m.participants.length > MIN_PARTICIPANTS) m.removeParticipant({ participantId: m.participants[0].id });
    assertEqual(errorOf(() => m.removeParticipant({ participantId: m.participants[0].id })).hintKey, 'minParticipants');
    assertDeepEqual([MIN_PARTICIPANTS, MAX_PARTICIPANTS], [2, 8]);
  });

  test('the shown round goes back when its person leaves', () => {
    const m = load({ ...FULL, ideas: [] });
    m.activeRound = 3;
    m.removeParticipant({ participantId: 'kim' });
    assertEqual(m.activeRound, 2);
  });

  test('ideas lock the circle, names stay free; without ideas it is open again', () => {
    const m = load(FULL);
    assertEqual(errorOf(() => m.addParticipant({})).hintKey, 'circleLocked');
    assertEqual(errorOf(() => m.removeParticipant({ participantId: 'kim' })).hintKey, 'circleLocked');
    assertDeepEqual(stored(m), FULL);
    m.participants[2].name = 'Kim';
    for (const { id } of FULL.ideas) m.removeIdea({ ideaId: id });
    m.addParticipant({});
    assertEqual(m.participants.length, 4);
  });

  test('a write that leaves an idea without its sheet or round is refused', () => {
    const m = load(FULL);
    for (const participants of [FULL.participants.slice(1), people(3), people(1)]) errorOf(() => setFields(m, { participants }));
    const fourth = { ...FULL.ideas[0], id: 'x' };
    errorOf(() => setFields(m, { ideas: [...FULL.ideas, fourth, { ...fourth, id: 'y' }] }));
    errorOf(() => setFields(m, { ideas: [{ ...fourth, round: 4 }] }));
    assertDeepEqual(stored(m), FULL);
  });

  test('loading repairs double ids and drops ideas without a place', () => {
    const [a, b] = FULL.ideas;
    const m = repaired({
      ...FULL,
      ideas: [a, { ...b, id: 'i1' }, { ...a, id: '' }, { ...a, id: 'fourth' }, { ...a, id: 'lost', sheetId: 'nope' }, { ...a, id: 'late', round: 7 }],
    });
    assertDeepEqual(m.ideas.map((/** @type {any} */ i) => i.text), ['Second oven', 'Prepare dough at noon', 'Second oven']);
    assertEqual(new Set(m.ideas.map((/** @type {any} */ i) => i.id)).size, 3);
    const twins = repaired({ ...FULL, participants: [FULL.participants[0], { id: 'anna', name: 'Ben' }], ideas: [a] });
    assertTrue(twins.participants[0].id === 'anna' && twins.participants[1].id !== 'anna', 'the first keeps its sheet');
  });

  test('the state survives storing and loading', () => {
    assertDeepEqual(stored(load(load(FULL).toJSON())), FULL);
  });

  test('the board is derived', () => {
    assertEqual(evaluateDerived(load(FULL), {}).board.selected, 2);
  });

  test('loading an idea without a writer writes nothing', () => {
    assertDeepEqual(stored(load(FULL)), FULL);
  });

  test('a person who joins, leaves or moves through instance.set changes no writer', () => {
    const [anna, ben, kim] = FULL.participants;
    const before = ['anna', 'anna', 'ben', 'ben'];
    for (const participants of [[anna, ben, kim, { id: 'zoe', name: 'Zoe' }], [kim, ben, anna], [anna, ben]]) {
      const m = load(FULL);
      setFields(m, { participants });
      assertDeepEqual(writers(m), before);
      assertDeepEqual(m.ideas.map((/** @type {any} */ i) => i.writerId), before);
    }
  });

  test('a person who wrote on other sheets may be removed; the idea keeps the id', () => {
    const [anna, ben, kim] = FULL.participants;
    const m = load(FULL);
    setFields(m, { ideas: [FULL.ideas[3]] });
    setFields(m, { participants: [anna, kim] });
    assertDeepEqual(writers(m), ['ben']);
    setFields(m, { participants: [anna, ben, kim] });
    assertDeepEqual(writers(m), ['ben']);
  });

  test('people and ideas in one call: ideas without a writer follow the new circle', () => {
    const m = load(FULL);
    setFields(m, { participants: people(2), ideas: [{ ...FULL.ideas[0], sheetId: 'p1', round: 2 }] });
    assertDeepEqual(writers(m), ['p2']);
    assertEqual('writerId' in m.ideas[0], false);
  });

  test('a refused change of the people writes no writer down', () => {
    const m = load(FULL);
    const [anna, ben, kim] = FULL.participants;
    for (const participants of [[ben, kim], [anna, ben, { ...kim, id: 'anna' }], [anna]]) {
      errorOf(() => setFields(m, { participants }));
      errorOf(() => { m.participants = participants; });
    }
    assertDeepEqual(stored(m), FULL);
  });

  test('an idea added after the change comes from the person who wrote there', () => {
    const m = load(FULL);
    setFields(m, { participants: [FULL.participants[1], FULL.participants[0], FULL.participants[2]] });
    m.addIdea({ sheetId: 'anna', round: 2, text: 'x' });
    m.addIdea({ sheetId: 'anna', round: 3, text: 'y' });
    assertDeepEqual(writers(m).slice(-2), ['ben', 'ben']);
  });

  test('literals of the schema match the constants', () => {
    const { participants, ideas, groups } = /** @type {any} */ (State.schema.fields);
    assertEqual(groups.maxCount, MAX_GROUPS);
    assertDeepEqual([participants.minCount, participants.maxCount], [MIN_PARTICIPANTS, MAX_PARTICIPANTS]);
    assertEqual(ideas.maxCount, MAX_PARTICIPANTS * MAX_PARTICIPANTS * IDEAS_PER_ROUND);
  });
});
