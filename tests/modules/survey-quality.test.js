/**
 * Survey builder: answer quality (domain/quality.js) — completeness per
 * question and straight-lining in rating matrices, against counted values.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../test-utils.js';
import { questionQuality, straightLining, STRAIGHT_MIN_ROWS } from '../../js/modules/survey-builder/domain/quality.js';
import { SURVEY, RESPONSES, q, resp } from './fixtures/survey-fixture.js';

const quality = (survey, responses) => Object.fromEntries(questionQuality(survey, responses).map((r) => [r.questionId, r]));
const pick = ({ n, complete, partial, empty, completeness }) => [n, complete, partial, empty, completeness];

const ROWS = ['a', 'b', 'c', 'd'].map((id) => ({ id, text: id }));
const MATRIX = {
  ...SURVEY,
  sections: [{ id: 's', title: '', hint: '', when: null, questions: [q('r', 'rating', { rows: ROWS, noAnswer: true })] }],
};
const rated = (id, r) => resp(id, r === undefined ? {} : { r });

suite('survey-quality — completeness', () => {
  test('choice: answered or not; an option or a „Sonstiges“ text counts', () => {
    const by = quality(SURVEY, RESPONSES);
    assertDeepEqual(pick(by.g), [5, 5, 0, 0, 1]);
    assertDeepEqual(pick(by.m), [5, 3, 0, 2, 0.6]);
  });

  test('an emptied multiple choice is not answered', () => {
    const by = quality(SURVEY, [resp('x1', { m: { ids: [], other: null } }), resp('x2', { m: { ids: [], other: ' ' } })]);
    assertDeepEqual(pick(by.m), [2, 0, 0, 2, 0]);
  });

  test('conditional question: only those who saw it', () => {
    assertDeepEqual(pick(quality(SURVEY, RESPONSES).c), [3, 1, 0, 2, 1 / 3]);
  });

  test('rating: „k. A.“ is an answer, a missing row makes it partial', () => {
    assertDeepEqual(pick(quality(SURVEY, RESPONSES).r), [5, 3, 2, 0, 0.6]);
  });

  test('kano: both parts count, the importance does not', () => {
    const cells = [{ f: 1, d: 5, w: null }, { f: 1, d: null, w: 9 }, undefined];
    const by = quality(SURVEY, cells.map((k1, i) => resp(`x${i + 1}`, k1 ? { k: { k1 } } : {})));
    assertDeepEqual(pick(by.k), [3, 1, 1, 1, 1 / 3]);
  });

  test('free text: blanks are no answer; info texts have no row', () => {
    const by = quality(SURVEY, RESPONSES);
    assertDeepEqual(pick(by.t), [5, 1, 0, 4, 0.2]);
    assertEqual(by.i, undefined);
  });

  test('nobody saw it, or it has no rows: no completeness', () => {
    assertDeepEqual(pick(quality(SURVEY, []).g), [0, 0, 0, 0, null]);
    const bare = { ...SURVEY, sections: [{ ...MATRIX.sections[0], questions: [q('r', 'rating', { rows: [], noAnswer: true })] }] };
    assertDeepEqual(pick(quality(bare, [rated('x1')]).r), [1, 0, 0, 1, null]);
  });
});

suite('survey-quality — straight-lining', () => {
  const RATED = [
    rated('x1', { a: 3, b: 3, c: 3, d: 3 }), // straight
    rated('x2', { a: 3, b: 3, c: 3, d: 4 }), // not
    rated('x3', { a: 5, b: 'na', c: 5, d: 5 }), // straight, „k. A.“ skipped
    rated('x4', { a: 2, b: 2 }), // two rows are too few to tell
    rated('x5', { a: 'na', b: 'na', c: 'na', d: 'na' }), // nothing rated
    rated('x6'),
  ];

  test('the threshold is three rated rows', () => assertEqual(STRAIGHT_MIN_ROWS, 3));

  test('per question: how many of those that can be checked', () => {
    const { straight, checked } = quality(MATRIX, RATED).r;
    assertDeepEqual([straight, checked], [2, 3]);
  });

  test('per response: how many of its matrices', () => {
    assertDeepEqual([...straightLining(MATRIX, RATED)], [
      ['x1', { straight: 1, checked: 1 }], ['x2', { straight: 0, checked: 1 }], ['x3', { straight: 1, checked: 1 }],
      ['x4', { straight: 0, checked: 0 }], ['x5', { straight: 0, checked: 0 }], ['x6', { straight: 0, checked: 0 }],
    ]);
  });

  test('other question types and matrices of two rows cannot be checked', () => {
    const by = quality(SURVEY, RESPONSES);
    assertDeepEqual([by.g.straight, by.g.checked, by.k.straight], [null, null, null]);
    assertDeepEqual([by.r.straight, by.r.checked], [null, null]);
  });

  test('a hidden matrix is not checked', () => {
    const hidden = { ...MATRIX, sections: [{ ...MATRIX.sections[0], when: [{ questionId: 'gone', optionIds: ['x'] }] }] };
    assertDeepEqual(straightLining(hidden, RATED).get('x1'), { straight: 0, checked: 0 });
  });
});
