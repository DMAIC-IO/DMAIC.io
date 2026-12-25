/**
 * D.Mike — Hypothesis test: the permutation check (domain/permutation.js)
 *
 * A second p-value for the mean tests that needs no normal distribution: the
 * engine job from the settings, the fingerprint of its inputs, the stored
 * summary and the reading against the main test. Pure, no i18n.
 */
import { smallestP } from '../../../engines/resampling-engine.js';
import { pairDifferences } from '../../../engines/hypothesis-test-engine.js';

/**
 * Settings and samples a run needs.
 * @typedef {object} PermutationInput
 * @property {'one'|'two'|'paired'|'k'} testType
 * @property {'two-sided'|'greater'|'less'} direction
 * @property {boolean} equalVariances
 * @property {number|null} target  resolved target value (one sample, paired)
 * @property {{ name: string, values: Array<number|null>|null }[]} samples  as for the analysis
 * @property {number} B
 * @property {number} seed
 */

/**
 * The stored summary of a run.
 * @typedef {object} PermutationSummary
 * @property {string} inputsHash
 * @property {number} pValue
 * @property {boolean} exact
 * @property {number} permutations
 * @property {number|null} smallestP
 * @property {boolean} studentized
 */

/**
 * The permutation check as numbers, next to the main test.
 * @typedef {object} PermutationCheck
 * @property {'off'|'none'|'stale'|'ok'} status
 * @property {number|null} pValue
 * @property {boolean|null} exact
 * @property {number|null} permutations
 * @property {number|null} smallestP
 * @property {boolean|null} studentized
 * @property {'reject'|'keep'|null} decision
 * @property {boolean|null} agrees
 */

/** FNV-1a (32 bit) of a string as 8 hex characters. @param {string} str */
function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * The engine job for the settings. One sample and pairs flip the signs of the
 * differences from the target; groups exchange labels, with Welch's statistic
 * unless equal variances are assumed. Two groups in the k layout run as two
 * samples: F is t² there.
 * @param {PermutationInput} input
 * @returns {object} ResamplingJob
 */
export function permutationJob(input) {
  const { testType, direction, samples, target, B, seed } = input;
  const values = samples.map((s) => /** @type {number[]} */ (s.values ?? []));
  const job = (/** @type {string} */ kind, /** @type {object} */ data, /** @type {object} */ options) => ({
    kind, data, statistic: { id: 'mean' }, options: { B, seed, confidence: 0.95, ...options },
  });
  if (testType === 'one' || testType === 'paired') {
    const x = testType === 'one' ? values[0] : pairDifferences(values[0], values[1]).d;
    return job('permutationPaired', { x, y: x.map(() => target ?? 0) }, { direction });
  }
  const studentized = !input.equalVariances;
  if (testType === 'two') return job('permutationTwo', { x: values[0], y: values[1] }, { direction, studentized });
  if (values.length === 2) return job('permutationTwo', { x: values[0], y: values[1] }, { direction: 'two-sided', studentized });
  return job('permutationK', { groups: values }, { studentized, omnibusOnly: true });
}

/**
 * Fingerprint of everything the p-value depends on; α is not part of it.
 * @param {PermutationInput} input
 * @returns {string}
 */
export function permutationHash(input) {
  return fnv1a(JSON.stringify(permutationJob(input)));
}

/**
 * The stored summary of a finished run.
 * @param {any} job the job that ran @param {any} result ResamplingResult @param {string} inputsHash
 * @returns {PermutationSummary}
 */
export function summarizePermutation(job, result, inputsHash) {
  const { pValue, exact, permutations } = result.test;
  const direction = job.kind === 'permutationK' ? 'greater' : job.options.direction;
  return {
    inputsHash, pValue, exact, permutations,
    smallestP: smallestP(result.test, direction),
    studentized: job.options.studentized === true,
  };
}

/** @type {Readonly<Omit<PermutationCheck, 'status'>>} */
const EMPTY = Object.freeze({
  pValue: null, exact: null, permutations: null, smallestP: null, studentized: null, decision: null, agrees: null,
});

/**
 * The stored summary read against the current inputs and the main test.
 * @param {PermutationSummary|null} summary
 * @param {{ on: boolean, hash: string|null, alpha: number, mainDecision: 'reject'|'keep'|null }} now
 *   `hash` is null while the inputs give no main test
 * @returns {PermutationCheck}
 */
export function readPermutation(summary, { on, hash, alpha, mainDecision }) {
  if (!on) return { status: 'off', ...EMPTY };
  if (!summary) return { status: 'none', ...EMPTY };
  const { pValue, exact, permutations, smallestP: floor, studentized } = summary;
  const values = { pValue, exact, permutations, smallestP: floor, studentized };
  if (summary.inputsHash !== hash) return { status: 'stale', ...values, decision: null, agrees: null };
  const decision = pValue < alpha ? 'reject' : 'keep';
  return { status: 'ok', ...values, decision, agrees: decision === mainDecision };
}
