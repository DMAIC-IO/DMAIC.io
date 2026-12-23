/**
 * D.Mike — Flowchart scene: chain in lanes (scene-lanes.js)
 *
 * One column per step from left to right, one labelled row per lane; the lane
 * of a step decides its row. Used by the opportunity and the deployment
 * flowchart. Pure.
 */
import { gridScene, onBackground, GAP } from './scene-grid.js';
import { cardBlock, connector, stepNumber, HEADER_MID } from './scene-card.js';

/** Distance of two lanes and height of an empty one (`.fc-swimlane-slot`). */
export const LANE_GAP = 16;
export const LANE_MIN_H = 68;

/**
 * @template {import('./scene-card.js').CardStep} S
 * @param {object} chain
 * @param {ReadonlyArray<S>} chain.steps
 * @param {ReadonlyArray<import('./scene-grid.js').RowLabel>} chain.lanes label per lane, top to bottom
 * @param {(step: S) => number} chain.laneOf index of the step's lane
 * @param {(step: S) => string} [chain.stripeOf] colour of the card's stripe
 * @param {{ colors: import('./scene-card.js').CardColors, measure: import('./scene-text.js').Measure, substepsLabel: string }} opts
 * @returns {import('./scene.js').Scene}
 */
export function buildLaneScene({ steps, lanes, laneOf, stripeOf }, { colors, measure, substepsLabel }) {
  const grid = gridScene({
    columns: steps.length, rows: lanes.length, labels: lanes, rowGap: LANE_GAP, minRowH: LANE_MIN_H, separator: colors.border, measure,
    cells: steps.map((step, col) => ({
      row: laneOf(step), col,
      block: cardBlock(step, { number: stepNumber(col), colors, measure, substepsLabel, stripe: stripeOf?.(step) }),
    })),
  });
  const arrows = steps.slice(1).flatMap((step, i) => {
    const box = grid.cellBox(laneOf(step), i + 1);
    return connector(box.x - GAP / 2, box.y + HEADER_MID, colors);
  });
  return onBackground({ width: grid.width, height: grid.height, items: [...grid.items, ...arrows] }, colors.bgPrimary);
}
