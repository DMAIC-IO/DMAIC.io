/**
 * Survey builder: moving sections, questions, options and rows. The commands
 * `placeSection`, `placeQuestion` and `placeItem` (domain/model.js) and the
 * gestures (interaction/reorder.js) in the mounted module with pointer and
 * keyboard events.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { mount, stored, settle, de } from './view-harness.js';
import { SurveyModel } from '../../../js/modules/survey-builder/domain/model.js';

const Q = (id, over = {}) => ({ id, type: 'text', text: id, hint: '', required: false, when: null, multiline: true, ...over });
const S = (id, questions, over = {}) => ({ id, title: id, hint: '', when: null, questions, ...over });
const choice = (id, ...options) => ({ id, type: 'single', text: id, hint: '', required: false, when: null, other: false,
  options: options.map((o) => ({ id: o, text: o })) });
/** s1: q1 (o1 o2 o3), q2 shown for o1, q3; s2: q4; s3 empty. */
const state = () => stored({ survey: { sections: [
  S('s1', [choice('q1', 'o1', 'o2', 'o3'), Q('q2', { when: [{ questionId: 'q1', optionIds: ['o1'] }] }), Q('q3')]),
  S('s2', [Q('q4')]),
  S('s3', []),
] } });
const load = () => SurveyModel.fromJSON(state());
const outline = (m) => m.survey.sections.map((s) => `${s.id}:${s.questions.map((q) => q.id).join(',')}`).join(' ');
const options = (m) => m.question('q1').options.map((o) => o.id).join(' ');
const thrown = (fn) => { try { fn(); } catch (e) { return e; } return null; };

suite('survey-builder place commands', () => {
  test('placeSection: in front of another one or at the end', () => {
    const m = load();
    assertDeepEqual(m.placeSection({ sectionId: 's3', beforeId: 's1' }), { removedConditions: 0 });
    assertEqual(outline(m), 's3: s1:q1,q2,q3 s2:q4');
    m.placeSection({ sectionId: 's3' });
    assertEqual(outline(m), 's1:q1,q2,q3 s2:q4 s3:');
    assertEqual(m.dirtyStructure, true);
  });

  test('placeQuestion: within the section, into another one, into an empty one', () => {
    const m = load();
    m.placeQuestion({ questionId: 'q3', sectionId: 's1', beforeId: 'q2' });
    assertEqual(outline(m), 's1:q1,q3,q2 s2:q4 s3:');
    m.placeQuestion({ questionId: 'q3', sectionId: 's2', beforeId: 'q4' });
    m.placeQuestion({ questionId: 'q4', sectionId: 's3' });
    assertEqual(outline(m), 's1:q1,q2 s2:q3 s3:q4');
    assertDeepEqual(m.question('q2').when.length, 1);
  });

  test('a condition whose source no longer comes first goes and is counted; passing by keeps it', () => {
    const m = load();
    assertDeepEqual(m.placeQuestion({ questionId: 'q1', sectionId: 's2' }), { removedConditions: 1 });
    assertEqual(m.question('q2').when, null);
    const n = load();
    n.placeQuestion({ questionId: 'q2', sectionId: 's3' });
    assertDeepEqual(n.placeSection({ sectionId: 's3', beforeId: 's2' }), { removedConditions: 0 });
    assertDeepEqual(n.placeSection({ sectionId: 's3', beforeId: 's1' }), { removedConditions: 1 });
  });

  test('placeItem: options and rows', () => {
    const m = load();
    m.placeItem({ questionId: 'q1', itemId: 'o3', beforeId: 'o1' });
    m.placeItem({ questionId: 'q1', itemId: 'o1' });
    assertEqual(options(m), 'o3 o2 o1');
    m.changeQuestionType({ questionId: 'q3', type: 'rating' });
    const [a, b] = [m.addItem({ questionId: 'q3' }), m.addItem({ questionId: 'q3' })];
    m.placeItem({ questionId: 'q3', itemId: b, beforeId: a });
    assertDeepEqual(m.question('q3').rows.map((r) => r.id), [b, a]);
  });

  test('a place an entry already has changes nothing, not even the version mark', () => {
    const m = load();
    const before = JSON.stringify(m.toJSON());
    m.placeSection({ sectionId: 's1', beforeId: 's2' });
    m.placeSection({ sectionId: 's3' });
    m.placeQuestion({ questionId: 'q2', sectionId: 's1', beforeId: 'q3' });
    m.placeQuestion({ questionId: 'q4', sectionId: 's2' });
    m.placeItem({ questionId: 'q1', itemId: 'o3' });
    assertEqual(JSON.stringify(m.toJSON()), before);
  });

  for (const [name, args, param] of [
    ['placeSection', { sectionId: 'zz' }, 'sectionId'],
    ['placeSection', { sectionId: 's1', beforeId: 's1' }, 'beforeId'],
    ['placeQuestion', { questionId: 'zz', sectionId: 's1' }, 'questionId'],
    ['placeQuestion', { questionId: 'q1', sectionId: 'zz' }, 'sectionId'],
    ['placeQuestion', { questionId: 'q1', sectionId: 's2', beforeId: 'q2' }, 'beforeId'],
    ['placeItem', { questionId: 'q1', itemId: 'zz' }, 'itemId'],
    ['placeItem', { questionId: 'q1', itemId: 'o1', beforeId: 'zz' }, 'beforeId'],
  ]) {
    test(`${name} ${JSON.stringify(args)} is rejected, naming ${param}`, () => {
      const m = load();
      const before = JSON.stringify(m.toJSON());
      assertEqual(thrown(() => m[name](args))?.param, param);
      assertEqual(JSON.stringify(m.toJSON()), before);
    });
  }
});

suite('survey-builder gestures', () => {
  const key = (el, k, init = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));
  const keys = (el, ...list) => { el.focus(); for (const k of list) key(el, k); };
  const pointer = (el, type, x, y) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true,
    pointerType: 'mouse', button: type === 'pointermove' ? -1 : 0, clientX: x, clientY: y }));
  const live = () => document.getElementById('dmike-live-region')?.textContent ?? '';
  const grip = (h, id) => h.$(`[data-id="${id}"] .dmike-table__grip`);
  const box = (h, id) => h.$(`[data-id="${id}"]`).getBoundingClientRect();
  /** Drag the grip of `id` to height `y` without letting go. */
  function drag(h, id, y) {
    const el = grip(h, id);
    const r = el.getBoundingClientRect();
    pointer(el, 'pointerdown', r.left + 5, r.top + 5);
    pointer(el, 'pointermove', r.left + 5, r.top + 12);
    pointer(el, 'pointermove', r.left + 5, y);
    return () => pointer(el, 'pointerup', r.left + 5, y);
  }

  test('pointer: a question to the top of another section, with the line at the target', async () => {
    const h = await mount(state());
    const drop = drag(h, 'q3', box(h, 'q4').top + 1);
    await settle();
    assertDeepEqual(JSON.parse(JSON.stringify(h.vm().state.drag)), { kind: 'question', group: 's2', index: 0, id: 'q3' });
    assertDeepEqual(h.$$('.survey-builder__drop-before').map((e) => e.dataset.id), ['q4']);
    drop();
    await settle();
    assertDeepEqual(h.calls('placeQuestion'), [{ questionId: 'q3', sectionId: 's2', beforeId: 'q4' }]);
    assertEqual(outline(h.vm().model), 's1:q1,q2 s2:q3,q4 s3:');
    assertEqual(h.vm().state.drag, null);
    assertEqual(h.$('.survey-builder__drop-before'), null);
  });

  test('pointer: an empty section takes a question anywhere in its box', async () => {
    const h = await mount(state());
    const drop = drag(h, 'q2', box(h, 's3').bottom - 3);
    await settle();
    assertTrue(Boolean(h.$('[data-id="s3"] .survey-builder__questions--drop')), 'target shown');
    drop();
    await settle();
    assertDeepEqual(h.calls('placeQuestion'), [{ questionId: 'q2', sectionId: 's3' }]);
  });

  test('pointer: a section to the end, its questions move along', async () => {
    const h = await mount(state());
    const drop = drag(h, 's1', box(h, 's3').bottom - 3);
    await settle();
    assertDeepEqual(h.$$('.survey-builder__drop-after').map((e) => e.dataset.id), ['s3']);
    drop();
    await settle();
    assertDeepEqual(h.calls('placeSection'), [{ sectionId: 's1' }]);
    assertEqual(outline(h.vm().model), 's2:q4 s3: s1:q1,q2,q3');
  });

  test('dropping at the old place or outside runs no command', async () => {
    const h = await mount(state());
    drag(h, 'q2', box(h, 'q2').top + 2)();
    drag(h, 'q2', box(h, 's3').bottom + 200)();
    await settle();
    assertEqual(h.calls('placeQuestion').length, 0);
    assertEqual(h.vm().model.dirtyStructure, false);
  });

  test('keyboard: down goes on into the next section, left and right change the section at once', async () => {
    const h = await mount(state());
    keys(grip(h, 'q3'), 'Enter', 'ArrowDown');
    assertTrue(live().includes('s2'), live());
    keys(grip(h, 'q3'), 'Enter');
    await settle();
    assertEqual(outline(h.vm().model), 's1:q1,q2 s2:q3,q4 s3:');
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    assertEqual(document.activeElement, grip(h, 'q3'), 'the grip keeps the focus');
    keys(grip(h, 'q3'), 'Enter', 'ArrowUp', ' ');
    await settle();
    assertEqual(outline(h.vm().model), 's1:q1,q2,q3 s2:q4 s3:');
    keys(grip(h, 'q2'), 'Enter', 'ArrowRight', 'ArrowRight', 'Enter');
    await settle();
    assertEqual(outline(h.vm().model), 's1:q1,q3 s2:q4 s3:q2');
    keys(grip(h, 'q2'), 'Enter', 'ArrowUp', 'Escape');
    await settle();
    assertEqual(h.calls('placeQuestion').length, 3);
  });

  test('keyboard: sections and options with Alt+arrow; at the edge nothing happens', async () => {
    const h = await mount(state());
    grip(h, 's2').focus();
    key(grip(h, 's2'), 'ArrowUp', { altKey: true });
    await settle();
    assertEqual(outline(h.vm().model), 's2:q4 s1:q1,q2,q3 s3:');
    key(grip(h, 's2'), 'ArrowUp', { altKey: true });
    key(grip(h, 's2'), 'ArrowRight', { altKey: true });
    await settle();
    assertEqual(h.calls('placeSection').length, 1);
    h.$('[data-question-id="q1"] [data-action="selectQuestion"]').click();
    await settle();
    grip(h, 'o1').focus();
    key(grip(h, 'o1'), 'ArrowDown', { altKey: true });
    await settle();
    assertDeepEqual(h.calls('placeItem'), [{ questionId: 'q1', itemId: 'o1', beforeId: 'o3' }]);
    assertEqual(options(h.vm().model), 'o2 o1 o3');
  });

  test('a removed condition is told once, and the condition editor follows', async () => {
    const h = await mount(state());
    h.$('[data-question-id="q2"] [data-action="selectQuestion"]').click();
    await settle();
    assertEqual(h.vm().state.conditionDraft.length, 1);
    keys(grip(h, 'q1'), 'Enter', 'ArrowDown', 'Enter');
    await settle();
    assertDeepEqual(h.notes, [[de('conditionsRemoved', { count: 1 }), 'info']]);
    assertDeepEqual(h.vm().state.conditionDraft, []);
  });
});
