/**
 * D.Mike — DoE Planner: signatures (domain/signatures.js)
 *
 * Pure. Two identities of a planner:
 * - `configSignature`: everything the design matrix depends on. A change
 *   means the design must be generated again.
 * - `designSignature`: the generated design and its factors. A bound
 *   datasheet whose stored signature differs is stale. Responses do not
 *   count: renaming, adding or removing one is carried into the sheet.
 */
import { isOptimal } from './design.js';
import { canVary } from './blocks.js';

/**
 * A factor as both signatures name it. The flag counts only when set, so
 * signatures stored before it existed stay valid.
 * @param {{ name: string, unit: string, kind: string, levels: string[], hardToChange?: boolean }} f
 * @returns {any[]}
 */
const factorKey = (f) => [f.name, f.unit, f.kind, f.levels, ...(f.hardToChange === true ? ['hard'] : [])];

/**
 * The blocks as the signature names them; nothing without blocks. That the replicates differ counts only where they can.
 * @param {any} m planner model
 * @returns {string[]}
 */
function blockKey(m) {
  const o = m.options;
  if ((o.blocksPerReplicate ?? 1) > 1) return [`blocks:${o.blocksPerReplicate}`, ...(o.partialConfounding === true && canVary(m) ? ['partial'] : [])];
  return o.blockReplicates === true ? ['blocks'] : [];
}

/**
 * How often the hard factors of an optimal design are set, as the signature names it; nothing while the planner
 * chooses or the number is not used.
 * @param {any} m planner model
 * @returns {string[]}
 */
function settingsKey(m) {
  const used = isOptimal(m) && m.factors.some((/** @type {any} */ f) => f.hardToChange === true);
  return used && m.options.optimalWholePlots ? [`settings:${m.options.optimalWholePlots}`] : [];
}

/**
 * A freshly added factor that nobody has touched yet.
 * @param {{ name: string, unit: string, kind: string, levels: string[] }} f
 * @returns {boolean}
 */
function isBlankFactor(f) {
  return f.name.trim() === '' && f.unit === '' && f.kind === 'continuous'
    && f.levels.length === 2 && f.levels.every((l) => l === '');
}

/**
 * Identity of everything the design matrix depends on: factors, design
 * type, type parameters, options, seed and the source worksheet. A blank
 * new factor does not count. The response names count only for an optimal
 * design built on a source worksheet: its response seeds are matched to
 * the source columns by name. Blocks count only when they are on, so
 * signatures stored before the option existed stay valid.
 * @param {any} m planner model
 * @returns {string}
 */
export function configSignature(m) {
  const o = m.options;
  const withSource = isOptimal(m) && Boolean(m.sourceWorksheet);
  return JSON.stringify({
    factors: m.factors.filter((f) => !isBlankFactor(f)).map(factorKey),
    designType: m.designType,
    selectedRes: m.selectedRes ? [m.selectedRes.k, m.selectedRes.runs] : null,
    selectedPBIdx: m.selectedPBIdx,
    options: [o.randomize, o.centerPoints, o.replicates, o.alphaType, o.ccdCenterPoints, o.bbCenterPoints,
      o.taguchiArray, o.optimalRuns, o.optimalActiveTerms, o.forbiddenVertices, ...blockKey(m), ...settingsKey(m)],
    source: m.sourceWorksheet ? `${m.sourceWorksheet.instanceId}::${m.sourceWorksheet.sheetId}` : null,
    seed: m.seed ?? 0,
    responses: withSource ? m.responses.map((r) => r.name) : null,
  });
}

/**
 * Identity of the generated design and its factors (name, unit, kind,
 * levels — they make the factor columns of the sheet). The coded matrix is
 * reproducible for the same input, so it identifies the runs.
 * @param {any} m planner model
 * @returns {string|null} null without a design
 */
export function designSignature(m) {
  if (!m.design) return null;
  return JSON.stringify({
    designType: m.design.designType,
    factors: m.factors.filter((f) => !isBlankFactor(f)).map(factorKey),
    coded: m.design.codedMatrix,
    ...(m.design.wholePlotIds ? { wholePlots: m.design.wholePlotIds } : {}),
    ...(m.design.blockIds ? { blocks: m.design.blockIds } : {}),
  });
}
