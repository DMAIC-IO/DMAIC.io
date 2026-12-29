/**
 * D.Mike — Survey conditions (domain/conditions.js)
 *
 * Visibility rules shared by the model and the stats. The exported runner
 * (io/runner.js) carries its own copy because it cannot import; the
 * shared case table in tests/modules/fixtures/survey-condition-cases.js is
 * run against both so they cannot drift.
 *
 * The conditions of a node combine as OR, with `whenMode: 'all'` as AND. A
 * condition holds when its source question is visible and its answer contains
 * one of the option ids; with `not: true` when the question is visible and
 * answered and the answer contains none of them. An unanswered question
 * fulfils neither. A question inside a hidden section is hidden.
 */

/** All question types a survey may contain. @type {string[]} */
export const QUESTION_TYPES = ['single', 'multi', 'rating', 'kano', 'text', 'info'];
/** Question types that may serve as a condition source. @type {string[]} */
export const SOURCE_TYPES = ['single', 'multi'];

/**
 * @param {*} answer stored answer of a single/multi question
 * @param {string[]} optionIds
 * @returns {boolean}
 */
export function answerHasOption(answer, optionIds) {
  if (answer == null) return false;
  if (typeof answer === 'string') return optionIds.includes(answer);
  if (Array.isArray(answer.ids)) return answer.ids.some((id) => optionIds.includes(id));
  return false;
}

/**
 * @param {*} answer stored answer of a single/multi question
 * @returns {boolean} an option or a text under "Other" is given
 */
function isGiven(answer) {
  if (answer == null) return false;
  if (typeof answer === 'string') return answer !== '';
  return (Array.isArray(answer.ids) && answer.ids.length > 0) || Boolean(answer.other);
}

/**
 * All questions in document order with their section.
 * @param {object} survey
 * @returns {Array<{section: object, question: object}>}
 */
export function documentOrder(survey) {
  const out = [];
  for (const section of survey?.sections || []) {
    for (const question of section.questions || []) out.push({ section, question });
  }
  return out;
}

/**
 * @param {object} survey
 * @param {string} questionId
 * @returns {object|null} the question, or null if unknown
 */
export function findQuestion(survey, questionId) {
  return documentOrder(survey).find((e) => e.question.id === questionId)?.question || null;
}

/**
 * @param {object} survey
 * @param {string} questionId
 * @returns {object|null} the section holding the question, or null if unknown
 */
export function sectionOfQuestion(survey, questionId) {
  return documentOrder(survey).find((e) => e.question.id === questionId)?.section || null;
}

function conditionsHold(node, answers, survey, path) {
  const { when } = node;
  if (!Array.isArray(when) || when.length === 0) return true;
  const holds = (c) => {
    const source = findQuestion(survey, c.questionId);
    const optionIds = c.optionIds || [];
    if (!source || optionIds.length === 0 || !visibleOnPath(source, answers, survey, path)) return false;
    const answer = answers?.[c.questionId];
    return c.not === true ? isGiven(answer) && !answerHasOption(answer, optionIds) : answerHasOption(answer, optionIds);
  };
  return node.whenMode === 'all' ? when.every(holds) : when.some(holds);
}

// `path` holds the ids already under evaluation. The editor rules out cycles,
// but a hand-edited definition may contain one; a node met again on its own
// path counts as hidden instead of recursing forever.
function visibleOnPath(node, answers, survey, path) {
  if (!node || path.includes(node.id)) return false;
  const next = [...path, node.id];
  if (!Array.isArray(node.questions)) {
    const section = sectionOfQuestion(survey, node.id);
    if (section && !conditionsHold(section, answers, survey, next)) return false;
  }
  return conditionsHold(node, answers, survey, next);
}

/**
 * @param {object} node section (has `questions`) or question
 * @param {object} answers { [questionId]: answer }
 * @param {object} survey
 * @returns {boolean}
 */
export function isVisible(node, answers, survey) {
  return visibleOnPath(node, answers, survey, []);
}

/**
 * Questions a node may reference in a condition: single/multi questions
 * that come earlier in document order. For a section, "earlier" means in an
 * earlier section.
 * @param {object} survey
 * @param {string} nodeId section or question id
 * @returns {object[]} questions
 */
export function availableSources(survey, nodeId) {
  const order = documentOrder(survey);
  const sectionIndex = (survey?.sections || []).findIndex((s) => s.id === nodeId);
  let earlier;
  if (sectionIndex >= 0) {
    const ids = new Set(survey.sections.slice(0, sectionIndex).flatMap((s) => s.questions.map((q) => q.id)));
    earlier = order.filter((e) => ids.has(e.question.id));
  } else {
    const i = order.findIndex((e) => e.question.id === nodeId);
    earlier = i < 0 ? [] : order.slice(0, i);
  }
  return earlier.map((e) => e.question).filter((q) => SOURCE_TYPES.includes(q.type));
}

/**
 * Can no answer to one source question fulfil all these conditions on it?
 * @param {any} source single/multi question
 * @param {Array<{ optionIds: string[], not?: boolean }>} conditions all on `source`
 * @returns {boolean}
 */
function excludeEachOther(source, conditions) {
  const wanted = conditions.filter((c) => c.not !== true);
  const banned = new Set(conditions.filter((c) => c.not === true).flatMap((c) => c.optionIds));
  const allowed = source.options.map((o) => o.id).filter((id) => !banned.has(id));
  if (wanted.length === 0) return allowed.length === 0 && !source.other;
  if (source.type === 'single') return !allowed.some((id) => wanted.every((c) => c.optionIds.includes(id)));
  return wanted.some((c) => !c.optionIds.some((id) => allowed.includes(id)));
}

/**
 * Do the conditions of a node rule each other out, whatever is answered? Each
 * source question is looked at on its own; whether the source itself can
 * appear is not followed.
 * @param {object} survey
 * @param {object} node section or question
 * @returns {boolean}
 */
export function neverHolds(survey, node) {
  if (!Array.isArray(node.when) || node.when.length === 0) return false;
  const never = (conditions) => {
    const source = findQuestion(survey, conditions[0].questionId);
    return !source || excludeEachOther(source, conditions);
  };
  if (node.whenMode !== 'all') return node.when.every((c) => never([c]));
  return [...new Set(node.when.map((c) => c.questionId))]
    .some((id) => never(node.when.filter((c) => c.questionId === id)));
}
