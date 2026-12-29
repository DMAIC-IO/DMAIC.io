/**
 * Survey builder: a questionnaire of release 2.14.0 keeps working.
 *
 * tests/fixtures/survey/v2.14.0.json was written by the code of tag v2.14.0:
 * a project state with conditions on questions and a section, one imported
 * response, the exported questionnaire file and an answer file of it.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { SurveyModel } from '../../../js/modules/survey-builder/domain/model.js';
import { documentOrder, isVisible } from '../../../js/modules/survey-builder/domain/conditions.js';
import { runSurvey } from '../../../js/modules/survey-builder/io/runner.js';

const RELEASE = await (await fetch(new URL('../../fixtures/survey/v2.14.0.json', import.meta.url), { cache: 'no-cache' })).json();
const copy = (v) => JSON.parse(JSON.stringify(v));

const definition = JSON.parse(RELEASE.html.match(/id="survey-def">([\s\S]*?)<\/script>/)[1]);
const source = RELEASE.html.match(/\((function runSurvey[\s\S]*\})\)\(read\('survey-def'\)/)[1];

/** Every way to answer a choice question, unanswered included. */
function answersOf(q) {
  const ids = q.options.map((o) => o.id);
  if (q.type === 'single') return [undefined, ...ids, { other: 'x' }];
  const subsets = ids.reduce((all, id) => [...all, ...all.map((s) => [...s, id])], [[]]);
  return [undefined, ...subsets.flatMap((s) => [{ ids: s, other: null }, { ids: s, other: 'x' }])];
}

suite('survey-builder: questionnaire of release 2.14.0', () => {
  test('the project loads strictly and saves unchanged', () => {
    // `_schema.name` is there once the module is registered (browser), not in a bare model (node).
    const { _schema: before, ...state } = RELEASE.state;
    const { _schema: after, ...saved } = copy(SurveyModel.fromJSON(copy(RELEASE.state)).toJSON());
    assertEqual(after.version, before.version);
    assertEqual(JSON.stringify(saved), JSON.stringify(state));
  });

  test('an answer file of the old questionnaire is read in', () => {
    const m = SurveyModel.fromJSON(copy(RELEASE.state));
    assertDeepEqual(m.importResponse({ json: RELEASE.answerFile, fileName: 'a.json' }), { status: 'ok', orphanIds: [], unknownRecipient: false });
    assertEqual(m.responses.length, 2);
  });

  test('rating rows handed over as needs change neither the questionnaire nor reading in its answers', () => {
    const m = SurveyModel.fromJSON(copy(RELEASE.state));
    assertEqual('needs' in m.toJSON().transfers.vocTree, false);
    const questionId = m.addQuestion({ sectionId: m.survey.sections[0].id, type: 'rating' });
    const rowId = m.addItem({ questionId });
    const before = copy(m.toJSON());
    m.recordNeeds({ questionId, needs: [{ rowId, instanceId: 'tree', vocId: 'v1', needId: 'n1', text: 'Lieferzeit' }] });
    const after = copy(m.toJSON());
    assertDeepEqual(after.survey, before.survey);
    assertEqual(after.dirtyStructure, before.dirtyStructure);
    assertEqual(SurveyModel.fromJSON(after).toJSON().transfers.vocTree.needs.length, 1);
    assertEqual(m.importResponse({ json: RELEASE.answerFile, fileName: 'a.json' }).status, 'ok');
  });

  test('tree nodes as Kano rows change no row, answer or wording of the old questionnaire', () => {
    const m = SurveyModel.fromJSON(copy(RELEASE.state));
    const old = copy(m.toJSON());
    const questionId = m.addQuestion({ sectionId: m.survey.sections[0].id, type: 'kano' });
    m.takeTreeNodes({ questionId, nodes: [{ instanceId: 'T', nodeId: 'n1', text: 'Lieferzeit' }] });
    const now = copy(m.toJSON());
    now.survey.sections[0].questions = now.survey.sections[0].questions.filter((q) => q.id !== questionId);
    assertDeepEqual(now.survey, old.survey);
    assertDeepEqual(now.responses, old.responses);
    assertEqual(m.nextExportVersion, old.survey.version + 1);
    assertEqual(m.importResponse({ json: RELEASE.answerFile, fileName: 'a.json' }).status, 'ok');
  });

  test('the runner in the old file, the current one and the evaluation decide alike for every answer', () => {
    const old = new Function(`return (${source});`)()(definition, {}, { logicOnly: true });
    const now = runSurvey(definition, {}, { logicOnly: true });
    const [group, channel] = documentOrder(definition).map((e) => e.question);
    const nodes = [...definition.sections, ...documentOrder(definition).map((e) => e.question)];
    const seen = new Set();
    for (const a of answersOf(group)) for (const b of answersOf(channel)) {
      const answers = { [group.id]: a, [channel.id]: b };
      const want = nodes.map((n) => old.isVisible(n, answers));
      assertDeepEqual(nodes.map((n) => now.isVisible(n, answers)), want);
      assertDeepEqual(nodes.map((n) => isVisible(n, answers, definition)), want);
      assertDeepEqual(now.visibleAnswers(answers), old.visibleAnswers(answers));
      assertDeepEqual(now.missing(answers), old.missing(answers));
      seen.add(JSON.stringify(want));
    }
    assertTrue(seen.size >= 3, `different outcomes: ${seen.size}`);
  });
});
