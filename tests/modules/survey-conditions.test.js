/**
 * D.Mike — Survey conditions tests (survey-conditions.test.js)
 */
import { suite, test, assertEqual, assertDeepEqual } from '../test-utils.js';
import {
  isVisible, availableSources, answerHasOption, documentOrder, neverHolds,
} from '../../js/modules/survey-builder/domain/conditions.js';
import { CONDITION_CASES } from './fixtures/survey-condition-cases.js';

suite('survey-conditions — answerHasOption', () => {
  test('single answer string', () => assertEqual(answerHasOption('o1', ['o1']), true));
  test('single other answer never matches', () => assertEqual(answerHasOption({ other: 'x' }, ['o1']), false));
  test('multi answer ids', () => assertEqual(answerHasOption({ ids: ['o2', 'o3'], other: null }, ['o3']), true));
  test('missing answer', () => assertEqual(answerHasOption(undefined, ['o1']), false));
});

suite('survey-conditions — shared case table', () => {
  for (const c of CONDITION_CASES) {
    test(c.name, () => {
      const node = c.survey.sections.find((s) => s.id === c.nodeId)
        ?? documentOrder(c.survey).find((e) => e.question.id === c.nodeId).question;
      assertEqual(isVisible(node, c.answers, c.survey), c.expected);
    });
  }
});

suite('survey-conditions — availableSources', () => {
  const survey = CONDITION_CASES[0].survey;
  test('only earlier single/multi questions', () => {
    assertDeepEqual(availableSources(survey, 'q3').map((q) => q.id), ['q1', 'q2']);
  });
  test('a section sees questions of earlier sections only', () => {
    assertDeepEqual(availableSources(survey, 's2').map((q) => q.id), ['q1', 'q2']);
    assertDeepEqual(availableSources(survey, 's1').map((q) => q.id), []);
  });
  test('first question has no sources', () => {
    assertDeepEqual(availableSources(survey, 'q1'), []);
  });
});

suite('survey-conditions — neverHolds', () => {
  const survey = (other = false) => ({ sections: [{ id: 's1', when: null, questions: [
    { id: 'one', type: 'single', other, options: [{ id: 'a' }, { id: 'b' }] },
    { id: 'many', type: 'multi', other, options: [{ id: 'c' }, { id: 'd' }] },
  ] }] });
  const is = (...optionIds) => ({ questionId: 'one', optionIds });
  const has = (...optionIds) => ({ questionId: 'many', optionIds });
  const not = (c) => ({ ...c, not: true });
  for (const [name, when, whenMode, expected, other] of [
    ['no condition', null, undefined, false],
    ['two options of one single choice under all', [is('a'), is('b')], 'all', true],
    ['the same under any', [is('a'), is('b')], undefined, false],
    ['overlapping options of one single choice', [is('a', 'b'), is('b')], 'all', false],
    ['contains and does not contain the same option', [is('a'), not(is('a'))], 'all', true],
    ['two options of one multiple choice', [has('c'), has('d')], 'all', false],
    ['multiple choice: wanted and excluded', [has('c'), not(has('c', 'd'))], 'all', true],
    ['multiple choice: one of the wanted stays', [has('c', 'd'), not(has('c'))], 'all', false],
    ['every option excluded', [not(is('a', 'b'))], undefined, true],
    ['every option excluded, Other is offered', [not(is('a', 'b'))], undefined, false, true],
    ['conditions on different questions', [is('a'), not(has('c'))], 'all', false],
    ['any: one of them can hold', [not(is('a', 'b')), has('c')], 'any', false],
  ]) {
    test(name, () => assertEqual(neverHolds(survey(other), { id: 'x', when, whenMode }), expected));
  }

  test('agrees with isVisible over every answer', () => {
    const conditions = [is('a'), is('b'), not(is('a')), not(is('a', 'b')), has('c'), not(has('c')), not(has('c', 'd'))];
    const ones = [undefined, 'a', 'b', { other: 'x' }];
    const manies = [undefined, ...[['c'], ['d'], ['c', 'd'], []].flatMap((ids) => [{ ids, other: null }, { ids, other: 'x' }])];
    for (const other of [false, true]) {
      const sv = survey(other);
      const allowed = (a) => other || !a?.other;
      for (const p of conditions) for (const q of conditions) for (const whenMode of ['any', 'all']) {
        const node = { id: 'x', when: [p, q], whenMode, questions: [] };
        const shown = ones.filter(allowed).some((one) => manies.filter(allowed).some((many) => isVisible(node, { one, many }, sv)));
        assertEqual(neverHolds(sv, node), !shown, JSON.stringify({ other, p, q, whenMode }));
      }
    }
  });
});
