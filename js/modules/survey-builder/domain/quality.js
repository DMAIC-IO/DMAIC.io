/**
 * D.Mike — Survey answer quality (domain/quality.js)
 *
 * How far the answers can be trusted: how completely each question was
 * answered by those who saw it, and who gave every row of a rating matrix the
 * same value (straight-lining). Pure functions over the answers in the
 * earlier form (`legacyResponses`). Nothing is excluded here: identical
 * values can be meant.
 */
import { documentOrder, isVisible } from './conditions.js';

/** @typedef {import('./results.js').QuestionQuality} QuestionQuality */

/** A matrix is checked for straight-lining from this many rated rows on. */
export const STRAIGHT_MIN_ROWS = 3;

/** @param {unknown} v @returns {boolean} a rating of 1 to 5 */
const isRating = (v) => Number.isInteger(v) && /** @type {number} */ (v) >= 1 && /** @type {number} */ (v) <= 5;

/** @param {unknown} v @returns {boolean} a text that is not blank */
const isText = (v) => typeof v === 'string' && v.trim() !== '';

/**
 * How many parts of an answer are given, of how many.
 * @param {any} q question @param {any} a its answer
 * @returns {[number, number]}
 */
function given(q, a) {
  /** @param {(v: any) => boolean} has @returns {[number, number]} */
  const rows = (has) => [q.rows.filter((/** @type {any} */ r) => has(a?.[r.id])).length, q.rows.length];
  switch (q.type) {
    case 'rating': return rows((v) => v === 'na' || isRating(v));
    case 'kano': return rows((v) => Number.isInteger(v?.f) && Number.isInteger(v?.d));
    case 'text': return [isText(a) ? 1 : 0, 1];
    default: return [isText(a) || a?.ids?.length > 0 || isText(a?.other) ? 1 : 0, 1];
  }
}

/**
 * Did the respondent answer at least a part of the question?
 * @param {any} q question @param {any} a its answer
 * @returns {boolean} false for an emptied multiple choice or a blank text
 */
export function isAnswered(q, a) {
  return given(q, a)[0] > 0;
}

/** @param {any} q @param {any} a @returns {boolean} a Kano answer with only one of its two parts somewhere */
function startedKano(q, a) {
  return q.type === 'kano' && q.rows.some((/** @type {any} */ r) => Number.isInteger(a?.[r.id]?.f) || Number.isInteger(a?.[r.id]?.d));
}

/** @param {any} q @returns {boolean} a rating matrix long enough to check */
const isCheckable = (q) => q.type === 'rating' && q.rows.length >= STRAIGHT_MIN_ROWS;

/**
 * @param {any} q rating question @param {any} a its answer
 * @returns {boolean|null} the same value in every rated row; null with too few rated rows
 */
function isStraight(q, a) {
  const values = q.rows.map((/** @type {any} */ r) => a?.[r.id]).filter(isRating);
  return values.length < STRAIGHT_MIN_ROWS ? null : values.every((/** @type {number} */ v) => v === values[0]);
}

/**
 * @param {any} survey @param {ReadonlyArray<any>} responses already filtered
 * @returns {QuestionQuality[]} one per question in document order, without info texts
 */
export function questionQuality(survey, responses) {
  const out = [];
  for (const { question: q } of documentOrder(survey)) {
    if (q.type === 'info') continue;
    const answers = responses.filter((r) => isVisible(q, r.answers, survey)).map((r) => r.answers?.[q.id]);
    const n = answers.length;
    let complete = 0;
    let partial = 0;
    for (const a of answers) {
      const [have, of] = given(q, a);
      if (of > 0 && have === of) complete += 1;
      else if (have > 0 || startedKano(q, a)) partial += 1;
    }
    const verdicts = isCheckable(q) ? answers.map((a) => isStraight(q, a)).filter((v) => v !== null) : null;
    const answerable = !Array.isArray(q.rows) || q.rows.length > 0;
    out.push({
      questionId: q.id, n, complete, partial, empty: n - complete - partial,
      completeness: n > 0 && answerable ? complete / n : null,
      straight: verdicts && verdicts.filter(Boolean).length,
      checked: verdicts && verdicts.length,
    });
  }
  return out;
}

/**
 * Per response, in how many of the matrices that could be checked every
 * rated row has the same value.
 * @param {any} survey @param {ReadonlyArray<any>} responses
 * @returns {Map<string, { straight: number, checked: number }>} by response id
 */
export function straightLining(survey, responses) {
  const matrices = documentOrder(survey).map((e) => e.question).filter(isCheckable);
  return new Map(responses.map((r) => {
    const verdicts = matrices.filter((q) => isVisible(q, r.answers, survey)).map((q) => isStraight(q, r.answers?.[q.id])).filter((v) => v !== null);
    return [r.id, { straight: verdicts.filter(Boolean).length, checked: verdicts.length }];
  }));
}
