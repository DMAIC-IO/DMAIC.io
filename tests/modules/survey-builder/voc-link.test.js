/**
 * Survey builder: the link to the VoC tree in both directions — the comparison
 * of texts and markers (every row of the outcome table), rating rows as needs
 * (stack, marker command) and tree nodes as rows of a Kano question.
 */
import { suite, test, assertEqual, assertDeepEqual, assertThrows } from '../../test-utils.js';
import { planLinks } from '../../../js/modules/survey-builder/domain/handover/links.js';
import { planRatingNeeds, ratingNeedStack } from '../../../js/modules/survey-builder/domain/handover/needs.js';
import { LEVELS, treeNodes, preselectedNodes } from '../../../js/modules/survey-builder/domain/handover/nodes.js';
import { SurveyModel } from '../../../js/modules/survey-builder/domain/model.js';
import { MIXED, copy, load } from './cases.js';

const one = (over) => planLinks({ sources: [{ key: 'r1', text: 'Fast' }], targets: [], markers: [], ...over })[0];
const mark = (key, id, text) => ({ key, id, text });

suite('survey-builder: comparison of a repeated hand-over', () => {
  test('added without a target, also when it was deleted there', () => {
    assertDeepEqual(one({}), { key: 'r1', text: 'Fast', outcome: 'added', id: null, mark: true });
    assertDeepEqual(one({ markers: [mark('r1', 'gone', 'Fast')] }), { key: 'r1', text: 'Fast', outcome: 'added', id: null, mark: true });
  });

  test('unchanged with the same text, also when the target was edited there', () => {
    for (const text of ['Fast', 'Edited there']) {
      assertDeepEqual(one({ targets: [{ id: 'n', text }], markers: [mark('r1', 'n', 'Fast')] }),
        { key: 'r1', text: 'Fast', outcome: 'unchanged', id: 'n', mark: false });
    }
  });

  test('updated while the target has the text handed over, kept once it was edited', () => {
    const markers = [mark('r1', 'n', 'Slow')];
    assertDeepEqual(one({ targets: [{ id: 'n', text: 'Slow' }], markers }), { key: 'r1', text: 'Fast', outcome: 'updated', id: 'n', mark: true });
    assertDeepEqual(one({ targets: [{ id: 'n', text: 'Other' }], markers }), { key: 'r1', text: 'Fast', outcome: 'kept', id: 'n', mark: false });
  });

  test('frozen targets keep their text', () => {
    assertDeepEqual(one({ targets: [{ id: 'n', text: 'Slow' }], markers: [mark('r1', 'n', 'Slow')], frozen: true }),
      { key: 'r1', text: 'Fast', outcome: 'kept', id: 'n', mark: false });
  });

  test('without a marker the same text is taken, unless another source claims it', () => {
    const targets = [{ id: 'n', text: ' Fast ' }];
    assertDeepEqual(one({ targets }), { key: 'r1', text: 'Fast', outcome: 'unchanged', id: 'n', mark: true });
    assertEqual(one({ targets, markers: [mark('r2', 'n', 'Fast')] }).outcome, 'added');
    const twice = planLinks({ sources: [{ key: 'a', text: 'Fast' }, { key: 'b', text: 'Fast' }], targets, markers: [] });
    assertDeepEqual(twice.map((x) => [x.outcome, x.id]), [['unchanged', 'n'], ['added', null]]);
  });
});

const QUESTION = { id: 'q', text: ' How satisfied? ', rows: [{ id: 'r1', text: 'Fast' }, { id: 'r2', text: 'Tidy' }] };
const need = (id, text) => ({ id, text, drivers: [] });
const tree = (instanceId, vocs) => ({ instanceId, vocs });
const voc = (id, text, needs = []) => ({ id, text, source: '', needs });
const marker = (rowId, needId, text, over = {}) => ({ questionId: 'q', rowId, instanceId: 'T', vocId: 'v', needId, text, ...over });
const plan = (over = {}) => planRatingNeeds({ question: QUESTION, rowIds: ['r1', 'r2'], markers: [], trees: [], ...over });
const stackOf = (p) => ratingNeedStack({ plan: p, source: 'Survey', surveyInstanceId: 'S' });

suite('survey-builder: rating rows to needs', () => {
  test('without a tree the stack adds tree, voice, needs and the markers, in this order', () => {
    const instance = { $from: 'tree', path: 'instanceId' };
    const vocId = { $from: 'voc', path: 'value' };
    const call = (method, args, id) => ({ op: 'instance.call', ...(id ? { id } : {}), module: 'voc-ctx-tree', instance, method, args: [args] });
    assertDeepEqual(stackOf(plan()), [
      { op: 'module.add', id: 'tree', module: 'voc-ctx-tree' },
      call('addVoc', { text: 'How satisfied?', source: 'Survey' }, 'voc'),
      call('addNeed', { vocId, text: 'Fast' }, 'need0'),
      call('addNeed', { vocId, text: 'Tidy' }, 'need1'),
      { op: 'instance.call', module: 'survey-builder', instance: 'S', method: 'recordNeeds', args: [{ questionId: 'q', needs: [
        { rowId: 'r1', instanceId: instance, vocId, needId: { $from: 'need0', path: 'value' }, text: 'Fast' },
        { rowId: 'r2', instanceId: instance, vocId, needId: { $from: 'need1', path: 'value' }, text: 'Tidy' },
      ] }] },
    ]);
  });

  test('the voice is the marked one, else the one with the question as text, else new in the first tree', () => {
    const trees = [tree('T0', [voc('x', 'Else')]), tree('T', [voc('v', 'Renamed voice', [need('n', 'Fast')]), voc('w', 'How satisfied?')])];
    const marked = plan({ trees, markers: [marker('r1', 'n', 'Fast')] });
    assertDeepEqual([marked.instanceId, marked.vocId], ['T', 'v']);
    const byText = plan({ trees });
    assertDeepEqual([byText.instanceId, byText.vocId], ['T', 'w']);
    const fresh = plan({ trees: trees.slice(0, 1) });
    assertDeepEqual([fresh.instanceId, fresh.vocId], ['T0', null]);
  });

  test('a marker of another question neither finds the voice nor claims', () => {
    const trees = [tree('T', [voc('v', 'Else', [need('n', 'Fast')])])];
    assertEqual(plan({ trees, markers: [marker('r1', 'n', 'Fast', { questionId: 'other' })] }).vocId, null);
  });

  test('repeating writes nothing; a renamed row updates its need; an edited need stays', () => {
    const markers = [marker('r1', 'a', 'Fast'), marker('r2', 'b', 'Old')];
    const same = plan({ rowIds: ['r1'], markers, trees: [tree('T', [voc('v', 'x', [need('a', 'Fast')])])] });
    assertDeepEqual(stackOf(same), []);
    const renamed = plan({ markers, trees: [tree('T', [voc('v', 'x', [need('a', 'Fast'), need('b', 'Old')])])] });
    assertDeepEqual(stackOf(renamed), [
      { op: 'instance.call', module: 'voc-ctx-tree', instance: 'T', method: 'updateNeed', args: [{ vocId: 'v', needId: 'b', text: 'Tidy' }] },
      { op: 'instance.call', module: 'survey-builder', instance: 'S', method: 'recordNeeds',
        args: [{ questionId: 'q', needs: [{ rowId: 'r2', instanceId: 'T', vocId: 'v', needId: 'b', text: 'Tidy' }] }] },
    ]);
    const edited = plan({ markers, trees: [tree('T', [voc('v', 'x', [need('a', 'Fast'), need('b', 'Mine')])])] });
    assertDeepEqual(edited.links.map((l) => l.outcome), ['unchanged', 'kept']);
    assertDeepEqual(stackOf(edited), []);
  });

  test('a row that is not chosen still claims its need', () => {
    const trees = [tree('T', [voc('v', 'x', [need('b', 'Fast')])])];
    const p = plan({ rowIds: ['r1'], markers: [marker('r2', 'b', 'Fast')], trees });
    assertDeepEqual(p.links.map((l) => [l.key, l.outcome]), [['r1', 'added']]);
  });
});

/** MIXED: q3 is the rating question with the rows r1 and r2. @returns {any} */
const mixed = () => load(copy(MIXED));
const rowsOf = (m) => m.question('q3').rows.map((r) => r.id);

suite('survey-builder: recordNeeds', () => {
  const rec = (rowId, needId, text = 'x') => ({ rowId, instanceId: 'T', vocId: 'v', needId, text });

  test('the list is absent until first used', () => {
    assertDeepEqual(Object.keys(new SurveyModel().toJSON().transfers.vocTree), ['responseKeys']);
    assertDeepEqual(Object.keys(mixed().toJSON().transfers.vocTree), ['responseKeys']);
  });

  test('replaces the marker of a row, keeps the others and the taken answers', () => {
    const m = mixed();
    const [a, b] = rowsOf(m);
    const keys = [...m.transfers.vocTree.responseKeys];
    m.recordNeeds({ questionId: 'q3', needs: [rec(a, 'n1'), rec(b, 'n2')] });
    m.recordNeeds({ questionId: 'q3', needs: [rec(a, 'n3', 'y')] });
    const json = m.toJSON().transfers.vocTree;
    assertDeepEqual(json.needs, [{ questionId: 'q3', ...rec(b, 'n2') }, { questionId: 'q3', ...rec(a, 'n3', 'y') }]);
    assertDeepEqual(json.responseKeys, keys);
    m.markVocTaken({ keys: ['resp-1:q5'] });
    assertEqual(m.transfers.vocTree.needs.length, 2, 'markVocTaken keeps the markers');
    assertDeepEqual(SurveyModel.fromJSON(copy(m.toJSON())).toJSON(), m.toJSON());
  });

  test('writing drops markers whose row is gone', () => {
    const m = mixed();
    const [a, b] = rowsOf(m);
    m.recordNeeds({ questionId: 'q3', needs: [rec(a, 'n1')] });
    m.removeItem({ questionId: 'q3', itemId: a });
    m.recordNeeds({ questionId: 'q3', needs: [rec(b, 'n2')] });
    assertDeepEqual(m.toJSON().transfers.vocTree.needs.map((n) => n.rowId), [b]);
  });

  test('rejects a question that is no rating and an unknown row', () => {
    const m = mixed();
    assertThrows(() => m.recordNeeds({ questionId: 'q4', needs: [] }), /questionId/);
    assertThrows(() => m.recordNeeds({ questionId: 'q3', needs: [rec('nope', 'n')] }), /needs\[0\]\.rowId/);
  });

  test('neither structure nor version of the questionnaire changes', () => {
    const m = mixed();
    const before = JSON.stringify([m.survey, m.dirtyStructure]);
    m.recordNeeds({ questionId: 'q3', needs: [rec(rowsOf(m)[0], 'n1')] });
    assertEqual(JSON.stringify([m.survey, m.dirtyStructure]), before);
  });
});

const REQ = { id: 'q1', text: ' 24 h ', target: '', measure: '' };
const FULL = [
  { id: 'v1', text: 'Too slow', source: '', needs: [
    { id: 'n1', text: ' Speed ', drivers: [{ id: 'd1', text: 'Shipping', type: 'ctq', requirements: [REQ] }] },
    { id: 'n2', text: '  ', drivers: [{ id: 'd2', text: 'Tracking', type: 'ctd', requirements: [] }] },
  ] },
];

suite('survey-builder: nodes of the VoC tree on offer', () => {
  const at = (level, trees = [{ instanceId: 'T', label: 'Tree 1', vocs: FULL }]) => treeNodes(trees, level).map((n) => [n.nodeId, n.text, n.path]);

  test('every level with its path; nodes without a text are left out', () => {
    assertDeepEqual([...LEVELS], ['need', 'driver', 'req']);
    assertDeepEqual(at('need'), [['n1', 'Speed', 'Too slow']]);
    assertDeepEqual(at('driver'), [['d1', 'Shipping', 'Too slow › Speed'], ['d2', 'Tracking', 'Too slow']]);
    assertDeepEqual(at('req'), [['q1', '24 h', 'Too slow › Speed › Shipping']]);
  });

  test('with several trees the path starts with the tree, and equal ids stay apart', () => {
    const nodes = treeNodes([{ instanceId: 'A', label: 'Tree 1', vocs: FULL }, { instanceId: 'B', label: 'Tree 2', vocs: FULL }], 'need');
    assertDeepEqual(nodes.map((n) => n.path), ['Tree 1 › Too slow', 'Tree 2 › Too slow']);
    assertEqual(new Set(nodes.map((n) => n.key)).size, 2);
  });

  test('preselected: all up to 20 at first, none above, none once something was taken over', () => {
    const nodes = (n) => Array.from({ length: n }, (_, i) => ({ key: `k${i}` }));
    assertEqual(preselectedNodes(nodes(20), []).length, 20);
    assertEqual(preselectedNodes(nodes(21), []).length, 0);
    assertDeepEqual(preselectedNodes(nodes(3), ['k1']), []);
  });
});

suite('survey-builder: takeTreeNodes', () => {
  const node = (nodeId, text, instanceId = 'T') => ({ instanceId, nodeId, text });
  const counts = (added, updated, unchanged, kept) => ({ added, updated, unchanged, kept });
  /** MIXED without responses and never exported: still in the house. */
  const inHouse = () => load({ ...copy(MIXED), responses: [], recipients: [], exportedOnce: false, dirtyStructure: false });
  const texts = (m) => m.question('q4').rows.map((r) => r.text);
  const take = (m, ...nodes) => m.takeTreeNodes({ questionId: 'q4', nodes });

  test('nodes become rows at the end, with a marker; repeating adds nothing', () => {
    const m = inHouse();
    const before = texts(m);
    assertDeepEqual(take(m, node('n1', ' Speed '), node('n2', 'Tidy')), counts(2, 0, 0, 0));
    assertDeepEqual(texts(m), [...before, 'Speed', 'Tidy']);
    assertEqual(m.dirtyStructure, true);
    const rows = m.question('q4').rows.slice(-2);
    assertDeepEqual(m.toJSON().transfers.vocTree.nodes, [
      { questionId: 'q4', rowId: rows[0].id, instanceId: 'T', nodeId: 'n1', text: 'Speed' },
      { questionId: 'q4', rowId: rows[1].id, instanceId: 'T', nodeId: 'n2', text: 'Tidy' },
    ]);
    assertDeepEqual(take(m, node('n1', 'Speed'), node('n2', 'Tidy')), counts(0, 0, 2, 0));
    assertEqual(texts(m).length, before.length + 2);
    assertDeepEqual(SurveyModel.fromJSON(copy(m.toJSON())).toJSON(), m.toJSON());
  });

  test('a typed row with the same text is taken as the row of the node', () => {
    const m = inHouse();
    const [first] = texts(m);
    m.dirtyStructure = false;
    assertDeepEqual(take(m, node('n1', first)), counts(0, 0, 1, 0));
    assertEqual(m.toJSON().transfers.vocTree.nodes.length, 1);
    assertEqual(m.dirtyStructure, false, 'no new row, no new version');
  });

  test('a renamed node renames its row, unless the row was edited here', () => {
    const m = inHouse();
    take(m, node('n1', 'Speed'), node('n2', 'Tidy'));
    const [, tidy] = m.question('q4').rows.slice(-2);
    m.setItemField({ questionId: 'q4', itemId: tidy.id, field: 'text', value: 'By hand' });
    assertDeepEqual(take(m, node('n1', 'Fast'), node('n2', 'Neat')), counts(0, 1, 0, 1));
    assertDeepEqual(texts(m).slice(-2), ['Fast', 'By hand']);
  });

  test('a questionnaire that is out keeps its wording and its version; a new row raises it', () => {
    const outs = [
      (m) => { m.exportedOnce = true; },
      (m) => { m.recipients.push({ id: 'p', name: 'A', organisation: '', group: '', email: '', note: '', sentAt: '2026-01-01', sentVersion: 1 }); },
      (m) => { m.responses.push(copy(MIXED.responses[0])); },
    ];
    for (const leave of outs) {
      const m = inHouse();
      take(m, node('n1', 'Speed'));
      m.dirtyStructure = false;
      leave(m);
      const { version } = m.survey;
      assertDeepEqual(take(m, node('n1', 'Fast')), counts(0, 0, 0, 1));
      assertEqual(texts(m).at(-1), 'Speed');
      assertEqual(m.nextExportVersion, version);
      take(m, node('n3', 'New'));
      assertEqual(m.nextExportVersion, version + 1);
    }
  });

  test('a deleted row comes back when its node is taken again', () => {
    const m = inHouse();
    take(m, node('n1', 'Speed'));
    m.removeItem({ questionId: 'q4', itemId: m.question('q4').rows.at(-1).id });
    assertDeepEqual(take(m, node('n1', 'Speed')), counts(1, 0, 0, 0));
    assertEqual(m.toJSON().transfers.vocTree.nodes.length, 1, 'the stale marker is gone');
  });

  test('equal node ids of two trees and equal texts give a row each', () => {
    const m = inHouse();
    assertDeepEqual(take(m, node('n1', 'Speed', 'A'), node('n1', 'Speed', 'B')), counts(2, 0, 0, 0));
  });

  test('rejects another question type, a node listed twice, empty text and ids', () => {
    const m = inHouse();
    const before = JSON.stringify(m.toJSON());
    assertThrows(() => m.takeTreeNodes({ questionId: 'q3', nodes: [node('n', 'x')] }), /questionId/);
    assertThrows(() => take(m, node('n', 'x'), node('n', 'y')), /nodes\[1\]/);
    for (const bad of [node('n', ' '), node('', 'x'), node('n', 'x', '')]) assertThrows(() => take(m, bad), /nodes/);
    assertEqual(JSON.stringify(m.toJSON()), before);
  });

  test('markers of both directions keep each other', () => {
    const m = inHouse();
    m.recordNeeds({ questionId: 'q3', needs: [{ rowId: 'r1', instanceId: 'T', vocId: 'v', needId: 'n', text: 'x' }] });
    take(m, node('n1', 'Speed'));
    m.recordNeeds({ questionId: 'q3', needs: [] });
    const { needs, nodes } = m.toJSON().transfers.vocTree;
    assertDeepEqual([needs.length, nodes.length], [1, 1]);
  });
});
