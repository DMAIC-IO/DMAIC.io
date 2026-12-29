/** Project closure: commands, limits, invariants, and what an acceptance needs. */
import { suite, test, assertEqual, assertDeepEqual, assertThrows, assertTrue } from '../../test-utils.js';
import { obstacleOf, summarize } from '../../../js/modules/project-closure/domain/checklist.js';
import { MAX_ROWS, POINT_KEYS, State } from '../../../js/modules/project-closure/domain/model.js';
import { READY } from './fixtures.js';

/** @param {object} [over] @returns {any} */
const load = (over = {}) => State.fromJSON(structuredClone({ ...READY, ...over }));
const point = (/** @type {string} */ id, /** @type {string} */ status, note = '') => ({ id, key: '', text: id, status, note });
/** The hint of the error `fn` throws. @param {() => void} fn */
const hintOf = (fn) => { try { fn(); } catch (err) { return /** @type {any} */ (err).hintKey; } return 'no error'; };

suite('Project closure — checklist and topics', () => {
  test('a new closure has every provided point once, all open', () => {
    const m = /** @type {any} */ (new State());
    assertDeepEqual(m.points.map((/** @type {any} */ p) => p.key), [...POINT_KEYS]);
    assertTrue(m.points.every((/** @type {any} */ p) => p.status === 'open' && p.id === p.key), 'open, fixed ids');
    assertEqual(m.hasContent(), false);
  });

  test('own points and topics are appended, trimmed, and removed again', () => {
    const m = load();
    const p = m.addPoint({ text: ' Labels printed ' });
    assertDeepEqual(m.points.at(-1), { id: p, key: '', text: 'Labels printed', status: 'open', note: '' });
    m.removePoint({ pointId: 'goal' });
    assertDeepEqual(m.points.map((/** @type {any} */ x) => x.id), ['access', 'own', p]);
    const x = m.addTopic({ text: 'Later' });
    assertDeepEqual(m.topics.at(-1), { id: x, text: 'Later', person: '', due: '' });
    m.removeTopic({ topicId: x });
    assertEqual(m.topics.length, 3);
    assertThrows(() => m.addPoint({ text: ' ' }));
    assertThrows(() => m.removePoint({ pointId: 'nope' }));
  });

  test('at the limit nothing is added and the hint says why', () => {
    const m = load({
      points: Array.from({ length: MAX_ROWS }, (_, i) => point(`p${i}`, 'open')),
      topics: Array.from({ length: MAX_ROWS }, (_, i) => ({ id: `t${i}`, text: 'x', person: '', due: '' })),
    });
    assertEqual(hintOf(() => m.addPoint({ text: 'x' })), 'maxPoints');
    assertEqual(hintOf(() => m.addTopic({ text: 'x' })), 'maxTopics');
    assertDeepEqual([m.points.length, m.topics.length], [MAX_ROWS, MAX_ROWS]);
  });

  test('a removed topic takes its marker along', () => {
    const m = load();
    const marker = { instanceId: 'T', itemId: 'i', text: 'x', person: '', due: '' };
    m.recordHandover({ topicId: 'route', ...marker });
    m.recordHandover({ topicId: 'route', ...marker, text: 'y' });
    m.recordHandover({ topicId: 'card', ...marker });
    assertDeepEqual(m.handovers.map((/** @type {any} */ h) => [h.topicId, h.text]), [['route', 'y'], ['card', 'x']]);
    m.removeTopic({ topicId: 'route' });
    assertDeepEqual(m.handovers.map((/** @type {any} */ h) => h.topicId), ['card']);
  });
});

suite('Project closure — acceptance', () => {
  test('every obstacle has its name, in this order', () => {
    const cases = [
      [{ points: [] }, 'acceptNeedsPoint', 0],
      [{ points: [point('a', 'open'), point('b', 'open'), point('c', 'notApplicable')], processOwner: '' }, 'acceptOpen', 2],
      [{ points: [point('a', 'done'), point('c', 'notApplicable', ' ')], processOwner: '' }, 'acceptUnexplained', 1],
      [{ processOwner: ' ' }, 'acceptNeedsOwner', 0],
      [{ acceptance: { date: '2026-12-01', processOwner: 'Somebody else' } }, 'acceptOtherOwner', 0],
    ];
    for (const [over, key, n] of /** @type {any[]} */ (cases)) assertDeepEqual(obstacleOf(load(over)), { key, n });
    assertEqual(obstacleOf(load()), null);
  });

  test('accept keeps date and owner, and refuses while something is missing', () => {
    const m = load({ processOwner: ' Branch manager ' });
    m.accept({ date: '2026-12-25' });
    assertDeepEqual(m.acceptance, { date: '2026-12-25', processOwner: 'Branch manager' });
    assertEqual(hintOf(() => m.accept({ date: '2026-12-26' })), 'alreadyAccepted');
    assertEqual(m.acceptance.date, '2026-12-25');
    m.revokeAcceptance({});
    assertEqual(m.acceptance, null);
    m.points[0].status = 'open';
    assertEqual(hintOf(() => m.accept({ date: '2026-12-26' })), 'notReady');
    assertThrows(() => load().accept({ date: '' }));
    assertEqual(m.acceptance, null);
  });

  test('the state follows checklist, owner and acceptance', () => {
    const m = load();
    const state = () => summarize(m).state;
    assertEqual(state(), 'ready');
    m.points[0].status = 'open';
    assertEqual(state(), 'open');
    m.points[0].status = 'done';
    m.accept({ date: '2026-12-25' });
    assertEqual(state(), 'accepted');
    m.points[0].status = 'open';
    assertEqual(state(), 'outdated');
    m.points[0].status = 'done';
    assertEqual(state(), 'accepted');
    m.processOwner = 'Somebody else';
    assertEqual(state(), 'outdated');
  });

  test('the numbers count points per status and topics with a text', () => {
    assertDeepEqual(summarize(load()), { total: 3, done: 2, open: 0, notApplicable: 1, unexplained: 0, topics: 2, state: 'ready' });
  });
});

suite('Project closure — invariants', () => {
  test('repeated ids are renewed and a repeated provided point is dropped on load', () => {
    /** @type {string[]} */
    const repairs = [];
    const json = structuredClone(READY);
    json.points.push({ ...json.points[2] }, { ...json.points[0], id: 'goal2' });
    json.topics[1].id = 'route';
    const m = /** @type {any} */ (State.fromJSON(json, { repair: true, onRepair: (/** @type {string} */ f) => repairs.push(f) }));
    assertTrue(repairs.length > 0, 'reported');
    assertDeepEqual(m.points.map((/** @type {any} */ p) => p.key), ['goal', 'access', '', '']);
    assertEqual(new Set(m.points.map((/** @type {any} */ p) => p.id)).size, 4);
    assertEqual(new Set(m.topics.map((/** @type {any} */ x) => x.id)).size, 3);
  });

  test('writing refuses a provided point twice', () => {
    const m = load();
    assertThrows(() => { m.points = [READY.points[0], { ...READY.points[0], id: 'again' }]; });
  });
});
