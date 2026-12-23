/**
 * D.Mike — Opportunity-Flowchart image export: the chain in two rows,
 * value-adding on top, rework below. Pure; layout and SVG come from
 * `core/flowchart/`.
 */
import { CARD_VARS, cardColors, withFallback } from '../../../core/flowchart/scene-card.js';
import { buildLaneScene } from '../../../core/flowchart/scene-lanes.js';

/** CSS variables of the picture (key → variable). */
export const SCENE_VARS = Object.freeze({ ...CARD_VARS, va: '--color-success', nva: '--color-error' });

/** Light theme for the colours of the two rows. */
const FALLBACK = Object.freeze({ va: '#34c759', nva: '#ff3b30' });

/**
 * The chain as a scene.
 * @param {import('../domain/model.types.js').StateFields['steps']} steps
 * @param {import('../../../core/flowchart/scene-card.js').SceneOptions} opts
 * @returns {import('../../../core/flowchart/scene.js').Scene}
 */
export function buildOpportunityScene(steps, { t, colors, measure }) {
  const side = withFallback(colors, FALLBACK);
  return buildLaneScene({
    steps,
    lanes: [{ text: t('headerVA'), color: side.va }, { text: t('headerNVA'), color: side.nva }],
    laneOf: (step) => (step.side === 'va' ? 0 : 1),
    stripeOf: (step) => side[step.side],
  }, { colors: cardColors(colors), measure, substepsLabel: t('substepsLabel') });
}
