/**
 * D.Mike — Deployment-Flowchart image export: the chain in one row per lane,
 * empty lanes included. Pure; layout and SVG come from `core/flowchart/`.
 */
import { CARD_VARS, cardColors } from '../../../core/flowchart/scene-card.js';
import { buildLaneScene } from '../../../core/flowchart/scene-lanes.js';

/** CSS variables of the picture (key → variable). */
export const SCENE_VARS = CARD_VARS;

/**
 * @typedef {import('../domain/model.types.js').StateFields} StateFields
 * @typedef {import('../../../core/flowchart/scene-card.js').SceneOptions
 *   & { laneLabel: (lane: StateFields['lanes'][number]) => string }} DeploymentSceneOptions
 */

/**
 * The chain as a scene.
 * @param {Pick<StateFields, 'steps'|'lanes'>} chart
 * @param {DeploymentSceneOptions} opts `laneLabel` names a lane as on screen
 * @returns {import('../../../core/flowchart/scene.js').Scene}
 */
export function buildDeploymentScene({ steps, lanes }, { t, colors, measure, laneLabel }) {
  const c = cardColors(colors);
  const row = new Map(lanes.map((lane, i) => [lane.id, i]));
  return buildLaneScene({
    steps,
    lanes: lanes.map((lane) => ({ text: laneLabel(lane), color: c.textSecondary })),
    laneOf: (step) => row.get(step.laneId) ?? 0,
  }, { colors: c, measure, substepsLabel: t('substepsLabel') });
}
