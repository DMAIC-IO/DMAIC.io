/**
 * Survey builder and Kano: a project of release 2.15.0 keeps working.
 *
 * tests/fixtures/survey/v2.15.0.json was written by the code of tag v2.15.0:
 * a questionnaire whose Kano rows came from the VoC tree (the last one typed
 * by hand), one response, the tree, the Kano analysis the hand-over of 2.15.0
 * made of it (features without a node), the exported questionnaire file and
 * an answer file of it.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { SurveyModel } from '../../../js/modules/survey-builder/domain/model.js';
import { legacyResponses } from '../../../js/modules/survey-builder/domain/answers.js';
import { kanoOwnEntries, kanoStack } from '../../../js/modules/survey-builder/domain/handover/kano.js';
import { planKanoNodes } from '../../../js/modules/survey-builder/domain/handover/kano-nodes.js';
import { State as KanoState } from '../../../js/modules/kano/domain/model.js';
import { evaluation } from '../../../js/modules/kano/domain/evaluate.js';
import { State as TreeState } from '../../../js/modules/voc-ctx-tree/domain/model.js';

const RELEASE = await (await fetch(new URL('../../fixtures/survey/v2.15.0.json', import.meta.url), { cache: 'no-cache' })).json();
const copy = (v) => JSON.parse(JSON.stringify(v));

suite('survey-builder and kano: project of release 2.15.0', () => {
  test('questionnaire, Kano analysis and tree load and save unchanged', () => {
    for (const [key, Model] of [['survey', SurveyModel], ['kano', KanoState], ['tree', TreeState]]) {
      const { _schema: before, ...state } = RELEASE[key];
      const { _schema: after, ...saved } = copy(Model.fromJSON(copy(RELEASE[key])).toJSON());
      assertEqual(after.version, before.version, key);
      assertEqual(JSON.stringify(saved), JSON.stringify(state), key);
    }
  });

  test('the category of every feature is the one of the questionnaire', () => {
    const rows = evaluation(KanoState.fromJSON(copy(RELEASE.kano))).rows;
    assertDeepEqual(rows.map((r) => [r.label, r.category]), [['Dichte Verpackung', 'M'], ['Schnelle Lieferung', 'O'], ['Telefonische Auskunft', 'I']]);
  });

  test('an answer file of the questionnaire is read in; the file knows nothing of the tree', () => {
    const m = SurveyModel.fromJSON(copy(RELEASE.survey));
    assertDeepEqual(m.importResponse({ json: RELEASE.answerFile, fileName: 'a.json' }), { status: 'ok', orphanIds: [], unknownRecipient: false });
    assertEqual(m.responses.length, 2);
    for (const { nodeId } of RELEASE.survey.transfers.vocTree.nodes) assertEqual(RELEASE.html.includes(nodeId), false);
  });

  test('handed over again, the features of 2.15.0 are replaced by linked ones, none doubled', () => {
    const survey = SurveyModel.fromJSON(copy(RELEASE.survey));
    survey.importResponse({ json: RELEASE.answerFile, fileName: 'a.json' });
    const data = copy(survey.toJSON());
    const [question] = data.survey.sections.flatMap((s) => s.questions);
    const own = kanoOwnEntries(RELEASE.kano, data.transfers.kano[question.id].byInstance['kano-1']);
    assertEqual(own.itemIds.length, 3);
    const nodes = planKanoNodes({
      question, markers: data.transfers.vocTree.nodes, trees: [{ instanceId: 'tree-1', vocs: RELEASE.tree.vocs }], kanoRead: RELEASE.kano, ownItemIds: own.itemIds,
    });
    const stack = kanoStack({
      kanoId: 'kano-1', phase: 'define', kanoRead: RELEASE.kano, question, responses: legacyResponses(data), recipients: [], anonymous: false,
      respondentLabel: (n) => `Antwort ${n}`, surveyInstanceId: 'survey-1', own, nodes,
    });
    const kano = KanoState.fromJSON(copy(RELEASE.kano));
    const values = {};
    for (const op of stack.filter((o) => o.module === 'kano')) {
      if (op.op === 'instance.set') { kano.options = { ...op.values.options }; continue; }
      const [args] = op.args;
      const respondentId = args.respondentId?.$from ? values[args.respondentId.$from] : undefined;
      values[op.id] = kano[op.method](respondentId ? { ...args, respondentId } : args);
    }
    const [need1, need2] = RELEASE.tree.vocs[0].needs;
    assertDeepEqual(kano.items.map((i) => [i.label, i.nodeId]), [[need1.text, need1.id], [need2.text, need2.id], ['Telefonische Auskunft', null]]);
    assertDeepEqual(copy(kano.source), { instanceId: 'tree-1', level: 'need' });
    assertDeepEqual(kano.respondents.map((r) => r.name), ['Antwort 1', 'Antwort 2']);
  });
});
