/**
 * Survey builder: nodes of the VoC tree as rows of a Kano question, in the
 * draft with the real module and template. `instances` is a stand-in that
 * lists the given trees and gives their voices to read.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { mount, settle, until, de } from './view-harness.js';
import { MIXED, copy, load } from './cases.js';

/** @param {string} [selected] @param {(state: any) => void} [change] @returns {any} MIXED in the draft, never sent */
function draft(selected = 'q4', change = () => {}) {
  const json = { ...copy(MIXED), responses: [], recipients: [], exportedOnce: false };
  json.ui = { ...json.ui, tab: 'draft', selectedQuestionId: selected, filter: null, groupBy: null };
  const state = load(json).toJSON();
  change(state);
  return state;
}

const need = (id, text, drivers = []) => ({ id, text, drivers });
const voc = (id, text, needs) => ({ id, text, source: '', needs });
const VOCS = [
  voc('v1', 'Zu langsam', [need('n1', 'Tempo', [{ id: 'd1', text: 'Versand', type: 'ctq', requirements: [] }]), need('n2', 'Auskunft')]),
  voc('v2', 'Kaputt', [need('n3', 'Verpackung')]),
];

/** Trees by instance id; the object may change later. @param {Record<string, any>} found */
const trees = (found) => ({
  list: ({ modules = [] } = {}) => (modules.includes('voc-ctx-tree') ? Object.keys(found).map((instanceId) => ({ instanceId, title: '' })) : []),
  // As in the app, the voices come only when asked for by name.
  read: async (id, { fields = [] } = {}) => ({ vocs: fields.includes('vocs') ? copy(found[id]) : { $bulk: true, kind: 'tree' } }),
  interact: async () => ({ ok: false, results: [] }),
});

const button = (h) => h.$('[data-ref="treeNodes"]');
const box = (h, id) => h.$(`[data-tree-node="${id}"] input`);
const offered = (h) => h.$$('[data-tree-node]').map((el) => el.dataset.treeNode);
const ticked = (h) => h.$$('[data-tree-node]').filter((el) => el.querySelector('input').checked).map((el) => el.dataset.treeNode);
const rows = (h) => h.vm().model.question('q4').rows.map((r) => r.text);
const open = async (h) => {
  button(h).click();
  await until(() => h.forms.length === 1);
  await settle();
  assertEqual(h.forms.length, 1, 'dialog');
};
const confirm = async (h) => { h.forms[0].confirm(); await settle(); };
const taken = (nodeId, rowId, text) => (s) => { s.transfers.vocTree.nodes = [{ questionId: 'q4', rowId, instanceId: 'T', nodeId, text }]; };

suite('survey-builder: tree nodes as Kano rows, in the view', () => {
  test('only a Kano question has the button; without a tree it names the reason and follows the project', async () => {
    assertEqual(button(await mount(draft('q3'), { instances: trees({ T: VOCS }) })), null);
    const found = {};
    const h = await mount(draft(), { instances: trees(found) });
    assertTrue(button(h).disabled);
    assertEqual(button(h).title, de('nodesNoTree'));
    found.T = VOCS;
    h.bus.emit('module:added', {});
    await settle();
    assertTrue(!button(h).disabled);
    h.destroy();
    assertEqual(h.listeners('module:added'), 0);
  });

  test('all needs are ticked at first, under their voice; the ticked ones become rows in one step', async () => {
    const h = await mount(draft(), { instances: trees({ T: VOCS }) });
    const before = rows(h);
    await open(h);
    assertDeepEqual(h.$$('[data-ref="nodePath"]').map((el) => el.textContent), ['Zu langsam', 'Kaputt']);
    assertDeepEqual(ticked(h), ['n1', 'n2', 'n3']);
    box(h, 'n2').click();
    await settle();
    await confirm(h);
    assertEqual(h.forms.length, 0);
    assertEqual(h.calls('takeTreeNodes').length, 1);
    assertDeepEqual(rows(h), [...before, 'Tempo', 'Verpackung']);
    assertDeepEqual(h.notes, [[de('nodesDone', { added: 2, updated: 0, unchanged: 0 }), 'success']]);
  });

  test('another level offers its nodes; an empty one says so', async () => {
    const h = await mount(draft(), { instances: trees({ T: VOCS }) });
    await open(h);
    h.$('input[type="radio"][value="driver"]').click();
    await settle();
    assertDeepEqual([offered(h), ticked(h)], [['d1'], ['d1']]);
    h.$('input[type="radio"][value="req"]').click();
    await settle();
    assertDeepEqual(offered(h), []);
    assertTrue(h.$('[data-ref="nodesEmpty"]').style.display !== 'none');
    await confirm(h);
    assertEqual(h.calls('takeTreeNodes').length, 0, 'nothing ticked, nothing done');
  });

  test('a node taken over before is ticked and locked, the others are not ticked; confirming renames its row', async () => {
    const h = await mount(draft('q4', taken('n1', 'k1', 'Chat')), { instances: trees({ T: VOCS }) });
    await open(h);
    assertDeepEqual(ticked(h), ['n1']);
    assertTrue(box(h, 'n1').disabled);
    assertTrue(h.$('[data-tree-node="n1"]').textContent.includes(de('nodeKnown')));
    await confirm(h);
    assertDeepEqual(rows(h), ['Tempo', 'Status']);
    assertDeepEqual(h.notes, [[de('nodesDone', { added: 0, updated: 1, unchanged: 0 }), 'success']]);
  });

  test('the dialog opens on the level that was taken over', async () => {
    const h = await mount(draft('q4', taken('d1', 'k1', 'Versand')), { instances: trees({ T: VOCS }) });
    await open(h);
    assertTrue(h.$('input[type="radio"][value="driver"]').checked);
    h.forms[0].cancel();
  });

  test('a questionnaire that is out keeps the wording, and the notice says so', async () => {
    const h = await mount(draft('q4', (s) => { taken('n1', 'k1', 'Chat')(s); s.exportedOnce = true; }), { instances: trees({ T: VOCS }) });
    await open(h);
    await confirm(h);
    assertDeepEqual(rows(h), ['Chat', 'Status']);
    assertDeepEqual(h.notes, [[`${de('nodesDone', { added: 0, updated: 0, unchanged: 0 })} ${de('nodesKept', { n: 1 })}`, 'warning']]);
  });

  test('cancelled, nothing changes', async () => {
    const h = await mount(draft(), { instances: trees({ T: VOCS }) });
    await open(h);
    h.forms[0].cancel();
    await settle();
    assertEqual(h.calls('takeTreeNodes').length, 0);
    assertDeepEqual(rows(h), ['Chat', 'Status']);
  });

  test('an empty tree gives an info toast, an unreadable one an error; the next click works again', async () => {
    const found = { T: [] };
    const instances = trees(found);
    const { read } = instances;
    const h = await mount(draft(), { instances });
    button(h).click();
    await until(() => h.notes.length === 1);
    instances.read = async () => { throw new Error('gone'); };
    const warn = console.warn;
    console.warn = () => {};
    try {
      await settle();
      button(h).click();
      await until(() => h.notes.length === 2);
    } finally {
      console.warn = warn;
    }
    assertDeepEqual(h.notes, [[de('nodesNone'), 'info'], [de('nodesFailed'), 'error']]);
    instances.read = read;
    found.T = VOCS;
    await settle();
    await open(h);
    h.forms[0].cancel();
  });
});
