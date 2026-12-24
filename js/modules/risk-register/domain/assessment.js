/**
 * D.Mike — Risk register: levels and the matrix.
 *
 * Probability and impact on the success of the project give one of four
 * levels. Numbers and matrix count open risks only. A risk without both
 * ratings has no level: it is counted as unrated, never as low. The residual
 * level after the measure uses the same nine cells and enters no number.
 * Pure, no DOM, no i18n.
 */

/** @typedef {import('./model.types.js').StateFields['risks'][number]} Risk */
/** @typedef {'low'|'medium'|'high'} Rating */
/** @typedef {'low'|'medium'|'high'|'showStopper'} Level */

/**
 * The level of one risk.
 *
 * @typedef {object} RiskResult
 * @property {string} id  id of the risk
 * @property {Level|null} level  null while a rating is missing
 * @property {Level|null} residual  level after the measure; null while one of its ratings is missing
 * @property {'fmea'|'stakeholder-analysis'|null} deepen  the module for a closer look
 */

/**
 * One cell of the matrix.
 *
 * @typedef {object} Cell
 * @property {Rating} probability  row of the matrix
 * @property {Rating} impact  column of the matrix
 * @property {Level} level  level of every risk in this cell
 * @property {number} count  number of open risks
 */

/**
 * Levels, matrix and numbers of the open risks.
 *
 * @typedef {object} Assessment
 * @property {RiskResult[]} lines  one entry per risk, in display order
 * @property {Cell[]} cells  the nine cells, probability from high to low, impact from low to high
 * @property {number} open  open risks
 * @property {number} high  open risks of level high
 * @property {number} showStopper  open show-stoppers
 * @property {number} unrated  open risks missing a rating
 */

/** @type {readonly Rating[]} */
const RATINGS = ['low', 'medium', 'high'];

/** Rows of the matrix from top to bottom. @type {readonly Rating[]} */
const ROWS = ['high', 'medium', 'low'];

/** Level by the sum of both ranks (0 to 2 each). @type {readonly Level[]} */
const LEVEL_BY_SUM = ['low', 'low', 'medium', 'high', 'showStopper'];

/** @param {Rating} probability @param {Rating} impact @returns {Level} */
const levelOf = (probability, impact) => LEVEL_BY_SUM[RATINGS.indexOf(probability) + RATINGS.indexOf(impact)];

/**
 * The level, or null while a rating is empty or missing.
 * @param {''|Rating} [probability] @param {''|Rating} [impact] @returns {Level|null}
 */
const ratedLevel = (probability, impact) => (probability && impact ? levelOf(probability, impact) : null);

/** @param {Risk} r @returns {RiskResult} */
function resultOf(r) {
  const level = ratedLevel(r.probability, r.impact);
  const serious = r.status === 'open' && (level === 'high' || level === 'showStopper');
  const target = r.category === 'acceptance' ? 'stakeholder-analysis' : 'fmea';
  return { id: r.id, level, residual: ratedLevel(r.residualProbability, r.residualImpact), deepen: serious ? target : null };
}

/**
 * Levels of all risks, the matrix and the numbers of the open ones.
 * @param {ReadonlyArray<Risk>} risks @returns {Assessment}
 */
export function assess(risks) {
  const open = risks.filter((r) => r.status === 'open');
  const levels = open.map((r) => resultOf(r).level);
  /** @param {Level|null} level @returns {number} */
  const count = (level) => levels.filter((l) => l === level).length;
  return {
    lines: risks.map(resultOf),
    cells: ROWS.flatMap((probability) => RATINGS.map((impact) => ({
      probability,
      impact,
      level: levelOf(probability, impact),
      count: open.filter((r) => r.probability === probability && r.impact === impact).length,
    }))),
    open: open.length,
    high: count('high'),
    showStopper: count('showStopper'),
    unrated: count(null),
  };
}

/**
 * The open risks from level high on, show-stoppers first, else in table order.
 * @param {ReadonlyArray<Risk>} risks @param {number} max @returns {Array<{ id: string, index: number, level: Level }>}
 *   `index`: position in the table
 */
export function urgentRisks(risks, max) {
  const lines = risks.map((r, index) => ({ id: r.id, index, level: r.status === 'open' ? resultOf(r).level : null }));
  /** @param {Level} level */
  const of = (level) => lines.flatMap((l) => (l.level === level ? [{ ...l, level }] : []));
  return [...of('showStopper'), ...of('high')].slice(0, max);
}
