/**
 * Survey builder: rating rows as needs, in the results tab with the real
 * module and template. `instances` is a stand-in that lists the given trees,
 * answers their read stack and records the write stack.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { mount, settle, until, de, INSTANCE } from './view-harness.js';
import { MIXED, copy, load } from './cases.js';

/** @param {(state: any) => void} [change] @returns {any} MIXED on the results tab */
function mixed(change = () => {}) {
  const json = copy(MIXED);
  json.ui = { ...json.ui, tab: 'results', filter: null, groupBy: null };
  const state = load(json).toJSON();
  change(state);
  return state;
}

/** @param {{ trees?: Record<string, any>, answer?: any }} [opts] `answer` of the write stack in place of success */
function fakeInstances({ trees = {}, answer = null } = {}) {
  /** @type {any[][]} */
  const writes = [];
  return {
    writes,
    list: ({ modules = [] } = {}) => (modules.includes('voc-ctx-tree') ? Object.keys(trees).map((instanceId) => ({ instanceId, moduleId: 'voc-ctx-tree', title: '', phase: 'define' })) : []),
    read: async () => ({}),
    interact: async (stack) => {
      if (stack.every((a) => a.method === 'read')) return { ok: true, results: stack.map((a) => ({ ok: true, id: null, result: { value: { vocs: copy(trees[a.instance]) } } })) };
      writes.push(copy(stack));
      return answer ?? { ok: true, results: stack.map((a, i) => ({ ok: true, id: a.id ?? null, result: a.op === 'module.add' ? { instanceId: 'tree-new' } : { value: `v${i}` } })) };
    },
  };
}

const start = (h, args) => h.vm()._asyncTaskHost.start('ratingToNeeds', args);
const row = (h, id) => h.$(`[data-question-id="q3"] tr[data-row-id="${id}"]`);
const button = (h) => h.$('[data-question-id="q3"] [data-action="ratingToNeeds"]');

suite('survey-builder: rating rows as needs, in the view', () => {
  test('ticking a row unlocks the button; the click hands it over and unticks it', async () => {
    const fake = fakeInstances();
    const h = await mount(mixed(), { instances: fake });
    assertTrue(button(h).disabled, 'nothing ticked');
    const box = row(h, 'r2').querySelector('[data-ref="needCheck"]');
    assertEqual(box.getAttribute('aria-label'), de('needPick', { text: 'Qualität' }));
    box.click();
    await settle();
    assertTrue(!button(h).disabled);
    button(h).click();
    await until(() => h.notes.length > 0);
    await settle();
    assertEqual(fake.writes.length, 1);
    assertDeepEqual(fake.writes[0].filter((a) => a.method === 'addNeed').map((a) => a.args[0].text), ['Qualität']);
    assertEqual(fake.writes[0].find((a) => a.method === 'addVoc').args[0].source, de('vocSource', { title: 'Befragung' }));
    assertDeepEqual(h.notes, [[de('needsDone', { voice: 'Zufrieden', added: 1, updated: 0, unchanged: 0 }), 'success']]);
    assertTrue(!row(h, 'r2').querySelector('[data-ref="needCheck"]').checked, 'unticked');
  });

  test('a marked row shows its mark, the other does not', async () => {
    const h = await mount(mixed((s) => {
      s.transfers.vocTree.needs = [{ questionId: 'q3', rowId: 'r1', instanceId: 'T', vocId: 'v', needId: 'n', text: 'Tempo' }];
    }), { instances: fakeInstances() });
    assertTrue(row(h, 'r1').querySelector('[data-ref="needTaken"]').style.display !== 'none');
    assertEqual(row(h, 'r2').querySelector('[data-ref="needTaken"]').style.display, 'none');
  });

  test('a need edited in the tree stays: nothing is written, the notice says so', async () => {
    const state = mixed((s) => {
      s.transfers.vocTree.needs = [{ questionId: 'q3', rowId: 'r1', instanceId: 'T', vocId: 'v', needId: 'n', text: 'Alt' }];
    });
    const fake = fakeInstances({ trees: { T: [{ id: 'v', text: 'Stimme', source: '', needs: [{ id: 'n', text: 'Von Hand', drivers: [] }] }] } });
    const h = await mount(state, { instances: fake });
    const out = await start(h, { questionId: 'q3', rowIds: ['r1'] });
    assertDeepEqual(out, { status: 'done', value: { instanceId: 'T', voice: 'Stimme', added: 0, updated: 0, unchanged: 0, kept: 1 } });
    assertEqual(fake.writes.length, 0);
    assertDeepEqual(h.notes, [[`${de('needsDone', { voice: 'Stimme', added: 0, updated: 0, unchanged: 0 })} ${de('needsKept', { n: 1 })}`, 'warning']]);
  });

  test('without a tree the new instance is returned; the own model is written by the stack only', async () => {
    const fake = fakeInstances();
    const h = await mount(mixed(), { instances: fake });
    const before = JSON.stringify(h.vm().model.toJSON());
    const out = await start(h, { questionId: 'q3', rowIds: ['r1'] });
    assertEqual(out.value.instanceId, 'tree-new');
    assertEqual(fake.writes[0].at(-1).instance, INSTANCE);
    assertEqual(JSON.stringify(h.vm().model.toJSON()), before);
  });

  test('a refused stack and a failed save are told apart', async () => {
    for (const [answer, key] of [[{ ok: false, results: [] }, 'handoverFailed'], [{ ok: false, error: 'flush_failed', results: [] }, 'handoverNotSaved']]) {
      const h = await mount(mixed(), { instances: fakeInstances({ answer }) });
      const warn = console.warn;
      console.warn = () => {};
      try { assertEqual((await start(h, { questionId: 'q3', rowIds: ['r1'] })).status, 'failed'); } finally { console.warn = warn; }
      await settle();
      assertDeepEqual(h.notes, [[de(key), 'error']]);
    }
  });

  test('a question without a text locks the button and names the reason', async () => {
    const h = await mount(mixed((s) => { s.survey.sections[1].questions[0].text = ' '; }), { instances: fakeInstances() });
    row(h, 'r1').querySelector('[data-ref="needCheck"]').click();
    await settle();
    assertTrue(button(h).disabled);
    assertEqual(button(h).title, de('needsNoQuestionText'));
  });

  test('unknown, empty and missing rows are rejected before anything is read', async () => {
    const fake = fakeInstances({ trees: { T: [] } });
    const h = await mount(mixed((s) => { s.survey.sections[1].questions[0].rows[1].text = ''; }), { instances: fake });
    for (const args of [{ questionId: 'q3', rowIds: [] }, { questionId: 'q3', rowIds: ['x'] }, { questionId: 'q3', rowIds: ['r2'] }, { questionId: 'q4', rowIds: ['k1'] }]) {
      assertEqual((await start(h, args)).status, 'failed', JSON.stringify(args));
    }
    assertEqual(fake.writes.length, 0);
    assertTrue(row(h, 'r2').querySelector('[data-ref="needCheck"]').disabled, 'a row without a text cannot be ticked');
  });
});
