/**
 * D.Mike — DoE Planner: split-plot designs (domain/split-plot.js)
 *
 * Pure. A factor marked `hardToChange` makes the plan a split-plot design:
 * its runs are grouped into whole plots in which the hard factors stay set.
 * Here are the rules for such a plan and what it says about its whole plots;
 * the run order comes from the engine.
 */
import { fractionalFactorial, SPLIT_PLOT_TYPES } from '../../../engines/doe-planner-engine.js';
import { wholePlotErrorDf, MIN_PLOT_SIZE } from '../../../engines/split-plot-engine.js';
import { termValue } from '../../../engines/doe-terms.js';
import { OK, fail } from './designs/check.js';
import { isOptimal, modelTerms } from './design.js';

/**
 * Positions of the hard-to-change factors.
 * @param {{ factors: Array<{ hardToChange?: boolean }> }} m planner model
 * @returns {number[]} [] for a completely randomized plan
 */
export function hardFactors(m) {
  return m.factors.flatMap((f, i) => (f.hardToChange === true ? [i] : []));
}

/**
 * Runs per whole plot of the chosen fraction.
 * @param {any} m planner model of type frac with a resolution
 * @param {number[]} hard
 * @returns {number}
 */
function fractionPlotSize(m, hard) {
  if (m.selectedRes.res === 'Full') return 2 ** (m.factors.length - hard.length);
  const coded = fractionalFactorial(m.selectedRes.k, m.selectedRes.p);
  return coded.length / new Set(coded.map((row) => hard.map((f) => row[f]).join())).size;
}

/**
 * Whether the plan can be a split-plot design; without a hard factor it
 * passes. Expects a plan its design type accepts.
 * @param {any} m planner model
 * @returns {{ ok: boolean, reason: string|null }}
 */
export function splitPlotCheck(m) {
  const hard = hardFactors(m);
  if (hard.length === 0) return OK;
  if (hard.length === m.factors.length) return fail('allFactorsHard');
  if (!SPLIT_PLOT_TYPES.includes(m.designType)) return fail('splitPlotDesignType');
  if (m.designType === 'frac' && m.selectedRes.k === m.factors.length && fractionPlotSize(m, hard) < MIN_PLOT_SIZE) {
    return fail('splitPlotSmallPlots');
  }
  return OK;
}

/**
 * Whether the replicates can be blocks; without the option it passes. An
 * optimal design can grow by runs that belong to no block, and the effects over
 * the phases of a project have no block term.
 * @param {any} m planner model
 * @returns {{ ok: boolean, reason: string|null }}
 */
export function blockCheck(m) {
  if (m.options.blockReplicates !== true) return OK;
  if (m.projectMode) return fail('blocksProject');
  if (isOptimal(m)) return fail('blocksDesignType');
  return m.options.replicates < 2 ? fail('blocksNeedReplicates') : OK;
}

/**
 * The whole plots of the current design.
 * @param {any} m planner model
 * @param {boolean} pending the design does not belong to the configuration
 * @returns {{ wholePlots: number, runsPerPlot: number, minRuns: number, maxRuns: number, errorDf: number }|null}
 *   null without a current split-plot design
 */
export function splitPlotOf(m, pending) {
  const ids = m.design?.wholePlotIds;
  if (pending || !ids) return null;
  const terms = modelTerms(m, m.design);
  // Differences between blocks are no whole plot error.
  const blocks = [...new Set(/** @type {number[]} */ (m.design.blockIds ?? []))];
  const X = m.design.codedMatrix.map((/** @type {number[]} */ row, /** @type {number} */ i) => [
    1, ...terms.map((id) => termValue(id, row)), ...blocks.map((b) => (m.design.blockIds[i] === b ? 1 : 0)),
  ]);
  /** @type {Map<number, number>} */
  const sizes = new Map();
  for (const id of ids) sizes.set(id, (sizes.get(id) ?? 0) + 1);
  const wholePlots = sizes.size;
  const minRuns = Math.min(...sizes.values());
  const maxRuns = Math.max(...sizes.values());
  return { wholePlots, runsPerPlot: ids.length / wholePlots, minRuns, maxRuns, errorDf: wholePlotErrorDf(X, ids) };
}
