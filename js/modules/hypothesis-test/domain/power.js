/**
 * D.Mike — Hypothesentest: Teststärke, Effektstärke und nötiger Umfang
 * (domain/power.js). Reine Rechnung, keine Oberfläche, keine Übersetzung.
 */
import {
  powerChiSquare, powerFTest, powerOneSampleT, powerTwoSampleT, findRequiredN, isAgainstDirection,
  powerBonett, bonettPooledKurtosis,
} from '../../../engines/hypothesis-test-engine.js';
import { descriptiveStats } from '../../../engines/normality-test-engine.js';

/**
 * Teststärke, Effektstärke und nötiger Umfang als Zahlen. Power and required n
 * follow the sign of the effect in the data; `effect` is its size.
 * @param {object} p
 * @param {'mean'|'variance'} p.category Fragestellung
 * @param {'one'|'two'|'paired'} p.testType Stichprobenart
 * @param {string} p.direction 'two-sided' | 'less' | 'greater'
 * @param {number} p.powerGoal gewünschte Teststärke
 * @param {number} p.alpha Signifikanzniveau
 * @param {number[]} p.d1 erste Stichprobe
 * @param {number[]|null} p.d2 zweite Stichprobe (nur Zwei-Stichproben)
 * @param {number|null} p.target Sollwert bzw. Sollvarianz
 * @param {boolean} [p.bonett] variances: power of Bonett's test instead of χ² / F
 * @returns {{ power: number, effect: number, effectKind: 'varianceRatio'|'cohenD'|'cohenDz', requiredN: number|null, capExceeded: boolean }}
 *   `capExceeded`: goal not reached even at the largest n searched, `requiredN` is that n;
 *   `requiredN` is null if the data contradict the direction, so that no n reaches the goal
 */
export function computePower({ category, testType, direction, powerGoal, alpha, d1, d2, target, bonett = false }) {
  const dir = direction;
  const n1 = d1.length;
  const goal = powerGoal;
  const ds = (a) => descriptiveStats(a);
  let power, effect;
  /** Signed effect, 0 for none. @type {number} */
  let signed;
  /** Power at n (per group), set per test. @type {(n: number) => number} */
  let powerAt;
  /** @type {'varianceRatio'|'cohenD'|'cohenDz'} */
  let effectKind;

  if (category === 'variance') {
    if (testType === 'one') {
      const s2 = ds(d1).variance;
      effect = s2 / target;
      power = powerChiSquare(n1, target, s2, alpha, dir);
      effectKind = 'varianceRatio';
      powerAt = n => powerChiSquare(n, target, s2, alpha, dir);
    } else {
      const s1 = ds(d1).variance, s2 = ds(d2).variance;
      effect = s1 / s2;
      power = powerFTest(n1, d2.length, effect, alpha, dir);
      effectKind = 'varianceRatio';
      powerAt = n => powerFTest(n, n, effect, alpha, dir);
    }
    if (bonett) {
      const kurtosis = bonettPooledKurtosis(testType === 'one' ? [d1] : [d1, d2]);
      const at = sizes => powerBonett(sizes, effect, kurtosis, alpha, dir);
      power = at(testType === 'one' ? [n1] : [n1, d2.length]);
      powerAt = n => at(testType === 'one' ? [n] : [n, n]);
    }
    signed = effect - 1;
  } else {
    const sigma = ds(d1).stdDev;
    if (testType === 'one' || testType === 'paired') {
      const delta = ds(d1).mean - target;
      effect = sigma > 0 ? Math.abs(delta) / sigma : 0;
      signed = delta;
      power = powerOneSampleT(n1, delta, sigma, alpha, dir);
      effectKind = testType === 'paired' ? 'cohenDz' : 'cohenD';
      powerAt = n => powerOneSampleT(n, delta, sigma, alpha, dir);
    } else {
      const delta = ds(d1).mean - ds(d2).mean;
      const sp = Math.sqrt(((d1.length - 1) * ds(d1).variance + (d2.length - 1) * ds(d2).variance) / (d1.length + d2.length - 2));
      effect = sp > 0 ? Math.abs(delta) / sp : 0;
      signed = delta;
      power = powerTwoSampleT(n1, d2.length, delta, sp, alpha, dir);
      effectKind = 'cohenD';
      powerAt = n => powerTwoSampleT(n, n, delta, sp, alpha, dir);
    }
  }

  if (isAgainstDirection(signed, dir, alpha, goal)) return { power, effect, effectKind, requiredN: null, capExceeded: true };
  const requiredN = findRequiredN(goal, powerAt);
  return { power, effect, effectKind, requiredN, capExceeded: !(powerAt(requiredN) >= goal) };
}
