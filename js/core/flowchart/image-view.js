/**
 * D.Mike — Flowchart image export: view part (image-view.js)
 *
 * Shared by the flowchart viewmodels: `exports.image()` calls
 * `flowchartImage` with the colours it needs and its scene builder. Without
 * steps there is no picture; the core stays silent for `null`, so the hint
 * comes from here.
 */
import { canvasMeasure } from './scene-text.js';
import { renderSceneToSVG } from './scene.js';

/**
 * View part with the member `flowchartImage(vars, build)`.
 * @param {{ notify: (message: string, type?: string) => void }} ctx
 * @returns {Record<string, any> & ThisType<any>}
 */
export const imageView = (ctx) => ({
  /**
   * The picture of the current steps.
   * @param {Record<string, string>} vars CSS variables of the scene (key → variable)
   * @param {(opts: import('./scene-card.js').SceneOptions) => import('./scene.js').Scene} build
   * @returns {string|null} SVG text; without steps `null` and a hint
   */
  flowchartImage(vars, build) {
    if (this.model.steps.length === 0) {
      ctx.notify(this.t('exportEmpty'), 'info');
      return null;
    }
    return renderSceneToSVG(build({ t: this.t, colors: this.cssVars(vars), measure: canvasMeasure() }));
  },
});
