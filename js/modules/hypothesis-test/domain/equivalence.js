/**
 * D.Mike — Hypothesentest: Äquivalenztest (TOST) für Mittelwerte als Zahlen
 * (domain/equivalence.js). Eine Stichprobe, zwei oder gepaart; reine
 * Rechnung auf der Engine, keine Übersetzung, keine Formatierung.
 */
import { warning } from '../../../core/agent/agent-results.js';
import { pairDifferences, meanEquivalenceTest } from '../../../engines/hypothesis-test-engine.js';
import { shapiroWilk, andersonDarling } from '../../../engines/normality-test-engine.js';
import { isNormalByAD, isConstant, LARGE_SAMPLE_N } from './routing.js';
import { algoIdOf, insufficient, sampleStats } from './analyze.js';

/** @typedef {import('./analyze.js').SampleStats} SampleStats */
/** @typedef {import('./analyze.js').Warning} Warning */

/**
 * @typedef {object} EquivalenceAnalysis
 * @property {'ok'} status @property {'equivalence'} kind
 * @property {'interval'|'greater'|'less'} hypothesis
 * @property {{ lower: number|null, upper: number|null }} bounds
 * @property {number} alpha @property {number|null} target
 * @property {SampleStats[]} samples  paired: one entry, the differences
 * @property {boolean} allNormal
 * @property {{ name: string, algoId: string|null }} route
 * @property {'one'|'welch'|'pooled'|'paired'} method
 * @property {number} diff @property {number} se @property {number} df
 * @property {number|null} tLower @property {number|null} pLower
 * @property {number|null} tUpper @property {number|null} pUpper @property {number} p
 * @property {[number|null, number|null]} ci @property {number} ciLevel  1 − 2α (interval) or 1 − α (one-sided)
 * @property {[number|null, number|null]} ciMinitab
 * @property {'equivalent'|'notEquivalent'} decision
 * @property {('lower'|'upper')[]} crosses  bounds the CI reaches over; empty when equivalent
 * @property {Warning[]} notes  `equivApprox` when AD rejects and some n < LARGE_SAMPLE_N
 * @property {{ n: number, dropped: number }} [pairInfo]
 */

/**
 * Name of the difference series: `col1 − col2`, empty when a column has no name.
 * @param {{ name: string }[]} samples
 * @returns {string}
 */
function pairName(samples) {
  const [a, b] = [samples[0]?.name, samples[1]?.name];
  return a && b ? `${a} − ${b}` : '';
}

/**
 * The equivalence analysis (TOST) of means. Incomplete input yields
 * `{ status: 'insufficient', reason }` instead of throwing; reason order:
 * columns, min3/paired, target, bounds, alpha, noVariation, notComputable.
 *
 * @param {import('./analyze.js').AnalysisInput & { hypothesis: 'interval'|'greater'|'less',
 *   bounds: { lower: number|null, upper: number|null }|null }} input
 * @returns {EquivalenceAnalysis|import('./analyze.js').AnalysisInsufficient}
 */
export function analyzeEquivalence(input) {
  const { alpha, testType, hypothesis, bounds } = input;
  const kind = testType === 'k' ? 'two' : testType;
  /** @type {number[]} */ let d1;
  /** @type {number[]|null} */ let d2 = null;
  /** @type {{ n: number, dropped: number }|undefined} */ let pairInfo;
  /** @type {number[]|null} */ let diffs = null;
  /** @type {number[]|null} */ let x2 = null;

  if (kind === 'paired') {
    const s = input.samples;
    if (s[0]?.values == null || s[1]?.values == null) return insufficient('columns');
    const p = pairDifferences(s[0].values, s[1].values);
    if (p.d.length < 3) return insufficient('paired', { count: p.d.length });
    d1 = p.x1; x2 = p.x2; diffs = p.d;
    pairInfo = { n: p.d.length, dropped: p.dropped };
  } else {
    d1 = /** @type {number[]} */ (input.samples[0]?.values ?? []);
    if (d1.length < 3) return insufficient('min3');
    if (kind === 'two') {
      d2 = /** @type {number[]} */ (input.samples[1]?.values ?? []);
      if (d2.length < 3) return insufficient('min3');
    }
  }
  // one sample: μ₀; paired: μ_d₀ (empty text resolves to 0); two samples: none
  const target = kind === 'two' ? null : input.target;
  if (kind !== 'two' && target == null) return insufficient('target');
  if (!bounds) return insufficient('bounds');
  if (!(alpha < 0.5)) return insufficient('alpha');
  if (diffs && isConstant(diffs)) return insufficient('noVariation');

  const tested = diffs ? [diffs] : (d2 ? [d1, d2] : [d1]);
  const names = diffs ? [pairName(input.samples)] : input.samples.map(s => s?.name ?? '');
  /** @type {SampleStats[]} */ let samples;
  let r;
  try {
    samples = tested.map((data, i) => {
      const sw = shapiroWilk(data), ad = andersonDarling(data);
      return sampleStats(names[i], data, sw, ad, isNormalByAD(ad, alpha), alpha);
    });
    r = meanEquivalenceTest({
      kind, data1: d1, data2: kind === 'paired' ? x2 : (d2 ?? undefined),
      target: target ?? undefined, lower: bounds.lower, upper: bounds.upper,
      hypothesis, alpha, equalVariances: input.equalVariances === true,
    });
  } catch (err) {
    // The engines reject data with a plain Error (constant sample, SE = 0):
    // expected user input, no log. Anything else (TypeError, …) is a bug.
    if (!(err instanceof Error) || err.constructor !== Error) {
      console.error('[hypothesis-test] equivalence computation failed:', err);
    }
    return insufficient('notComputable');
  }

  const equivalent = Boolean(r.equivalent);
  /** @type {('lower'|'upper')[]} */ const crosses = [];
  if (!equivalent) {
    if (bounds.lower != null && r.ci[0] != null && r.ci[0] < bounds.lower) crosses.push('lower');
    if (bounds.upper != null && r.ci[1] != null && r.ci[1] > bounds.upper) crosses.push('upper');
  }
  const approx = samples.filter(s => !s.normal && s.n < LARGE_SAMPLE_N);
  const notes = approx.length
    ? [warning('equivApprox', { n: Math.min(...approx.map(s => s.n)) })] : [];

  return {
    status: /** @type {const} */ ('ok'),
    kind: /** @type {const} */ ('equivalence'),
    hypothesis,
    bounds,
    alpha,
    target: target ?? null,
    samples,
    allNormal: samples.every(s => s.normal),
    route: { name: r.testName, algoId: algoIdOf(r.testName) },
    method: r.method,
    diff: r.diff, se: r.se, df: r.df,
    tLower: r.tLower ?? null, pLower: r.pLower ?? null,
    tUpper: r.tUpper ?? null, pUpper: r.pUpper ?? null,
    p: r.pValue,
    ci: r.ci,
    ciLevel: hypothesis === 'interval' ? 1 - 2 * alpha : 1 - alpha,
    ciMinitab: r.ciMinitab,
    decision: equivalent ? 'equivalent' : 'notEquivalent',
    crosses,
    notes,
    ...(pairInfo ? { pairInfo } : {}),
  };
}
