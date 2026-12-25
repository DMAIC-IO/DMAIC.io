/**
 * Survey builder: rating rows become needs of the VoC tree — the comparison
 * of texts and markers (every row of the outcome table), the stack and the
 * marker command.
 */
import { suite, test, assertEqual, assertDeepEqual, assertThrows } from '../../test-utils.js';
import { planLinks } from '../../../js/modules/survey-builder/domain/handover/links.js';
import { planRatingNeeds, ratingNeedStack } from '../../../js/modules/survey-builder/domain/handover/needs.js';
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
