/**
 * D.Mike — Shared condition cases (survey-condition-cases.js)
 * One case table for domain/conditions.js and the copy inside the exported
 * runner (io/runner.js), so the two implementations cannot drift.
 * Not a test file: run-node.mjs only collects *.test.js.
 */

const CASE_SURVEY = {
  id: 'sv', version: 1, lang: 'de', title: 'T', intro: '', contact: '', anonymous: false,
  sections: [
    { id: 's1', title: 'A', hint: '', when: null, questions: [
      { id: 'q1', type: 'single', text: 'Gruppe', hint: '', required: true, when: null, other: false,
        options: [{ id: 'g1', text: 'Kunde' }, { id: 'g2', text: 'Partner' }] },
      { id: 'q2', type: 'multi', text: 'Methoden', hint: '', required: false,
        when: [{ questionId: 'q1', optionIds: ['g1'] }], other: true,
        options: [{ id: 'm1', text: 'SPC' }, { id: 'm2', text: 'DoE' }] },
      { id: 'q3', type: 'text', text: 'Warum DoE?', hint: '', required: false, multiline: false,
        when: [{ questionId: 'q2', optionIds: ['m2'] }] },
    ] },
    { id: 's2', title: 'B', hint: '', when: [{ questionId: 'q1', optionIds: ['g2'] }, { questionId: 'q2', optionIds: ['m1'] }], questions: [
      { id: 'q4', type: 'text', text: 'Partnerfrage', hint: '', required: true, multiline: true, when: null },
    ] },
  ],
};

const EDGE_SURVEY = {
  id: 'sv-edge', version: 1, lang: 'de', title: 'E', intro: '', contact: '', anonymous: false,
  sections: [
    { id: 'se', title: 'E', hint: '', when: [], questions: [
      { id: 'e1', type: 'single', text: 'Quelle', hint: '', required: false, when: null, other: false,
        options: [{ id: 'x1', text: 'Ja' }] },
      { id: 'e2', type: 'text', text: 'Verwaist', hint: '', required: false, multiline: false,
        when: [{ questionId: 'gone', optionIds: ['x1'] }] },
      { id: 'e3', type: 'text', text: 'Ohne Optionen', hint: '', required: false, multiline: false,
        when: [{ questionId: 'e1' }] },
      { id: 'e4', type: 'text', text: 'Leere Liste', hint: '', required: false, multiline: false, when: [] },
    ] },
  ],
};

// Hand-made definitions the editor cannot produce: conditions that reference
// themselves or each other. Evaluation must terminate and treat the cycle as
// not holding.
const CYCLE_SURVEY = {
  id: 'sv-cycle', version: 1, lang: 'de', title: 'C', intro: '', contact: '', anonymous: false,
  sections: [
    { id: 'sc', title: 'C', hint: '', when: null, questions: [
      { id: 'c1', type: 'single', text: 'Selbst', hint: '', required: false, other: false,
        when: [{ questionId: 'c1', optionIds: ['y1'] }], options: [{ id: 'y1', text: 'Ja' }] },
      { id: 'c2', type: 'single', text: 'A', hint: '', required: false, other: false,
        when: [{ questionId: 'c3', optionIds: ['y3'] }], options: [{ id: 'y2', text: 'Ja' }] },
      { id: 'c3', type: 'single', text: 'B', hint: '', required: false, other: false,
        when: [{ questionId: 'c2', optionIds: ['y2'] }], options: [{ id: 'y3', text: 'Ja' }] },
    ] },
    { id: 'sd', title: 'D', hint: '', when: [{ questionId: 'd1', optionIds: ['y4'] }], questions: [
      { id: 'd1', type: 'single', text: 'In eigener Sektion', hint: '', required: false, other: false,
        when: null, options: [{ id: 'y4', text: 'Ja' }] },
    ] },
  ],
};

/** AND, NOT and both; `n1` is a single choice with "Other", `n2` a multiple choice shown for `a1`. */
const L = (id, when, whenMode) => ({ id, type: 'text', text: id, hint: '', required: false, multiline: false, when, ...(whenMode ? { whenMode } : {}) });
const N1_A1 = { questionId: 'n1', optionIds: ['a1'] };
const N2_B1 = { questionId: 'n2', optionIds: ['b1'] };
const LOGIC_SURVEY = {
  id: 'sv-logic', version: 1, lang: 'de', title: 'L', intro: '', contact: '', anonymous: false,
  sections: [
    { id: 'sl', title: 'L', hint: '', when: null, questions: [
      { id: 'n1', type: 'single', text: 'Gruppe', hint: '', required: false, when: null, other: true,
        options: [{ id: 'a1', text: 'Handel' }, { id: 'a2', text: 'Industrie' }] },
      { id: 'n2', type: 'multi', text: 'Kanal', hint: '', required: false, when: [N1_A1], other: true,
        options: [{ id: 'b1', text: 'Mail' }, { id: 'b2', text: 'Telefon' }] },
      L('and', [N1_A1, N2_B1], 'all'),
      L('any', [N1_A1, N2_B1], 'any'),
      L('not1', [{ ...N1_A1, not: true }]),
      L('not2', [{ ...N2_B1, not: true }]),
      L('mixed', [N1_A1, { ...N2_B1, not: true }], 'all'),
      L('notfalse', [{ ...N1_A1, not: false }]),
      L('noids', [{ questionId: 'n1', optionIds: [], not: true }]),
      L('gone', [{ questionId: 'zz', optionIds: ['a1'], not: true }]),
      { id: 'self', type: 'single', text: 'Selbst', hint: '', required: false, other: false,
        when: [{ questionId: 'self', optionIds: ['x1'], not: true }], options: [{ id: 'x1', text: 'Ja' }, { id: 'x2', text: 'Nein' }] },
    ] },
    { id: 'sm', title: 'M', hint: '', when: [N1_A1, { ...N2_B1, not: true }], whenMode: 'all', questions: [L('inner', null)] },
  ],
};
const MAIL = { ids: ['b1'], other: null };
const PHONE = { ids: ['b2'], other: null };

/**
 * Shared case table: run against domain/conditions.js and the runner copy.
 * @type {Array<{name: string, survey: object, nodeId: string, answers: object, expected: boolean}>}
 */
export const CONDITION_CASES = [
  { name: 'no condition is visible', survey: CASE_SURVEY, nodeId: 'q1', answers: {}, expected: true },
  { name: 'single condition met', survey: CASE_SURVEY, nodeId: 'q2', answers: { q1: 'g1' }, expected: true },
  { name: 'single condition not met', survey: CASE_SURVEY, nodeId: 'q2', answers: { q1: 'g2' }, expected: false },
  { name: 'unanswered source hides', survey: CASE_SURVEY, nodeId: 'q2', answers: {}, expected: false },
  { name: 'multi source contains option', survey: CASE_SURVEY, nodeId: 'q3', answers: { q1: 'g1', q2: { ids: ['m2'], other: null } }, expected: true },
  { name: 'hidden source never counts', survey: CASE_SURVEY, nodeId: 'q3', answers: { q1: 'g2', q2: { ids: ['m2'], other: null } }, expected: false },
  { name: 'section OR: first condition', survey: CASE_SURVEY, nodeId: 's2', answers: { q1: 'g2' }, expected: true },
  { name: 'section OR: second condition', survey: CASE_SURVEY, nodeId: 's2', answers: { q1: 'g1', q2: { ids: ['m1'], other: null } }, expected: true },
  { name: 'section OR: none', survey: CASE_SURVEY, nodeId: 's2', answers: { q1: 'g1', q2: { ids: ['m2'], other: null } }, expected: false },
  { name: 'question in hidden section is hidden', survey: CASE_SURVEY, nodeId: 'q4', answers: { q1: 'g1' }, expected: false },
  { name: 'question in visible section', survey: CASE_SURVEY, nodeId: 'q4', answers: { q1: 'g2' }, expected: true },
  { name: 'other text does not match an option', survey: CASE_SURVEY, nodeId: 'q2', answers: { q1: { other: 'g1' } }, expected: false },
  { name: 'missing answers object', survey: CASE_SURVEY, nodeId: 'q1', answers: null, expected: true },
  { name: 'missing answers hide a conditional question', survey: CASE_SURVEY, nodeId: 'q2', answers: null, expected: false },
  { name: 'unknown source question hides', survey: EDGE_SURVEY, nodeId: 'e2', answers: { gone: 'x1' }, expected: false },
  { name: 'condition without option ids hides', survey: EDGE_SURVEY, nodeId: 'e3', answers: { e1: 'x1' }, expected: false },
  { name: 'empty condition list is visible', survey: EDGE_SURVEY, nodeId: 'e4', answers: {}, expected: true },
  { name: 'condition-free question in visible section', survey: EDGE_SURVEY, nodeId: 'e1', answers: {}, expected: true },
  { name: 'self-referencing condition hides', survey: CYCLE_SURVEY, nodeId: 'c1', answers: { c1: 'y1' }, expected: false },
  { name: 'two questions conditioned on each other hide', survey: CYCLE_SURVEY, nodeId: 'c2', answers: { c2: 'y2', c3: 'y3' }, expected: false },
  { name: 'section conditioned on its own question hides', survey: CYCLE_SURVEY, nodeId: 'sd', answers: { d1: 'y4' }, expected: false },
  ...[
    ['AND: both hold', 'and', { n1: 'a1', n2: MAIL }, true],
    ['AND: only the first holds', 'and', { n1: 'a1', n2: PHONE }, false],
    ['AND: the second is unanswered', 'and', { n1: 'a1' }, false],
    ['explicit any: the first suffices', 'any', { n1: 'a1' }, true],
    ['NOT: another option', 'not1', { n1: 'a2' }, true],
    ['NOT: the option itself', 'not1', { n1: 'a1' }, false],
    ['NOT: unanswered hides', 'not1', {}, false],
    ['NOT: missing answers object hides', 'not1', null, false],
    ['NOT: a text under Other is an answer', 'not1', { n1: { other: 'Behörde' } }, true],
    ['NOT multi: the option is not among the ticked', 'not2', { n1: 'a1', n2: PHONE }, true],
    ['NOT multi: the option is among the ticked', 'not2', { n1: 'a1', n2: { ids: ['b1', 'b2'], other: null } }, false],
    ['NOT multi: only Other', 'not2', { n1: 'a1', n2: { ids: [], other: 'Fax' } }, true],
    ['NOT multi: nothing ticked counts as unanswered', 'not2', { n1: 'a1', n2: { ids: [], other: null } }, false],
    ['NOT: a hidden source hides, though it was answered', 'not2', { n1: 'a2', n2: PHONE }, false],
    ['AND with NOT: both hold', 'mixed', { n1: 'a1', n2: PHONE }, true],
    ['AND with NOT: the negated one fails', 'mixed', { n1: 'a1', n2: MAIL }, false],
    ['not: false is a plain condition', 'notfalse', { n1: 'a1' }, true],
    ['NOT without option ids hides', 'noids', { n1: 'a1' }, false],
    ['NOT on an unknown question hides', 'gone', { n1: 'a1' }, false],
    ['NOT on itself hides', 'self', { self: 'x2' }, false],
    ['section with AND and NOT: holds', 'sm', { n1: 'a1', n2: PHONE }, true],
    ['section with AND and NOT: fails', 'sm', { n1: 'a1', n2: MAIL }, false],
    ['question in a section with AND and NOT', 'inner', { n1: 'a1', n2: MAIL }, false],
  ].map(([name, nodeId, answers, expected]) => ({ name, survey: LOGIC_SURVEY, nodeId, answers, expected })),
  { name: 'question in a self-conditioned section hides', survey: CYCLE_SURVEY, nodeId: 'd1', answers: { d1: 'y4' }, expected: false },
];
