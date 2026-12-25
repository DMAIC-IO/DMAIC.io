/**
 * D.Mike — Project closure: numbers and state of the checklist. Pure.
 *
 * The closure is ready when at least one point exists, none is open, every
 * point that does not apply says why, and a process owner is named. What is
 * missing is derived every time, so an acceptance is outdated as soon as a
 * point is reopened.
 */

/**
 * @typedef {'open'|'done'|'notApplicable'} PointStatus
 * @typedef {{ id: string, key: string, text: string, status: PointStatus, note: string }} Point
 * @typedef {{ id: string, text: string, person: string, due: string }} Topic
 * @typedef {{ date: string, processOwner: string }} Acceptance
 * @typedef {{ points: ReadonlyArray<Point>, topics: ReadonlyArray<Topic>, processOwner: string, acceptance: Acceptance|null }} Closure
 * @typedef {{ key: 'acceptNeedsPoint'|'acceptOpen'|'acceptUnexplained'|'acceptNeedsOwner'|'acceptOtherOwner', n: number }} Obstacle
 *   `key` of the text that names it, `n` the number of points concerned
 */

/**
 * The numbers of the closure.
 * @typedef {object} Summary
 * @property {number} total  all points
 * @property {number} done  points that are done
 * @property {number} open  points that are open
 * @property {number} notApplicable  points that do not apply
 * @property {number} unexplained  points that do not apply and give no reason
 * @property {number} topics  open topics with a text
 * @property {'open'|'ready'|'accepted'|'outdated'} state  where the closure stands
 */

/** @param {{ text: string }} x @returns {boolean} */
export const isWritten = (x) => x.text.trim() !== '';

/** @param {ReadonlyArray<Point>} points @param {PointStatus} status @returns {number} */
const countOf = (points, status) => points.filter((p) => p.status === status).length;

/** @param {ReadonlyArray<Point>} points @returns {number} */
const unexplainedIn = (points) => points.filter((p) => p.status === 'notApplicable' && p.note.trim() === '').length;

/**
 * What keeps the process owner from accepting; for an existing acceptance,
 * what makes it outdated.
 * @param {Closure} c @returns {Obstacle|null} the first obstacle, null when ready
 */
export function obstacleOf({ points, processOwner, acceptance }) {
  if (points.length === 0) return { key: 'acceptNeedsPoint', n: 0 };
  const open = countOf(points, 'open');
  if (open > 0) return { key: 'acceptOpen', n: open };
  const unexplained = unexplainedIn(points);
  if (unexplained > 0) return { key: 'acceptUnexplained', n: unexplained };
  const owner = processOwner.trim();
  if (acceptance !== null && acceptance.processOwner !== owner) return { key: 'acceptOtherOwner', n: 0 };
  return owner === '' ? { key: 'acceptNeedsOwner', n: 0 } : null;
}

/** @param {Closure} c @returns {Summary} */
export function summarize(c) {
  const { points, topics, acceptance } = c;
  const ready = obstacleOf(c) === null;
  return {
    total: points.length,
    done: countOf(points, 'done'),
    open: countOf(points, 'open'),
    notApplicable: countOf(points, 'notApplicable'),
    unexplained: unexplainedIn(points),
    topics: topics.filter(isWritten).length,
    state: acceptance === null ? (ready ? 'ready' : 'open') : (ready ? 'accepted' : 'outdated'),
  };
}
