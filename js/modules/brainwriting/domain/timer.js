/**
 * D.Mike — Brainwriting: the timer of a round.
 *
 * Runs against the wall clock, so a throttled background tab does not slow it
 * down. Not part of the model: nothing of it is stored. Pure; the current time
 * comes in as an argument.
 */

/** Time for one round: the 5 of 6-3-5, in milliseconds. */
export const ROUND_MS = 5 * 60 * 1000;

/**
 * @typedef {object} Timer
 * @property {number|null} endsAt  time at which it runs out; null while it stands
 * @property {number} left  time left while it stands, in milliseconds
 */

/** @returns {Timer} standing at the full time */
export const freshTimer = () => ({ endsAt: null, left: ROUND_MS });

/** @param {Timer} timer @param {number} now @returns {number} milliseconds left, never negative */
export const leftMs = (timer, now) => (timer.endsAt === null ? timer.left : Math.max(0, timer.endsAt - now));

/** Go on with the rest; after the end with the full time. @param {Timer} timer @param {number} now @returns {Timer} */
export function start(timer, now) {
  const left = leftMs(timer, now) || ROUND_MS;
  return { endsAt: now + left, left };
}

/** @param {Timer} timer @param {number} now @returns {Timer} standing at the rest */
export const pause = (timer, now) => ({ endsAt: null, left: leftMs(timer, now) });

/** Begun seconds count, so 0:00 means the end. @param {number} ms @returns {string} minutes and seconds */
export function clockText(ms) {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
