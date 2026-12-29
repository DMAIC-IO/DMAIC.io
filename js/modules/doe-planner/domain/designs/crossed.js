/**
 * D.Mike — DoE Planner: categorical factors in response surface designs (designs/crossed.js)
 *
 * The engine makes a central composite or Box-Behnken design over the
 * continuous factors only and repeats it for every combination of the
 * categorical levels.
 */

/**
 * @param {Array<{ kind?: string, levels: string[] }>} factors
 * @returns {{ continuous: number, copies: number }} number of continuous factors, and how often their design is
 *   made: the product of the level counts of the categorical factors, 1 without one
 */
export function splitByKind(factors) {
  const categorical = factors.filter((f) => f.kind === 'categorical');
  return {
    continuous: factors.length - categorical.length,
    copies: categorical.reduce((n, f) => n * f.levels.length, 1),
  };
}
