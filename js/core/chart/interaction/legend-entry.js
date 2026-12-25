/**
 * D.Mike — chart editor: sort the legend entries (reorder gesture of the
 * interaction core, one closed list).
 *
 * Host (`this` of the callbacks), built by `editor-legend.js`:
 *   setPreview(pos) mark the target row `{ group, index }`, `null` removes the mark
 * The drop is the command `legend.moveEntry` `{ from, to }`, both list indexes,
 * `to` being the index after the move.
 */
import { defineGesture } from '../../interaction/define.js';

export const legendEntry = defineGesture({
  kind: 'reorder',
  handle: '.dmike-chart-ed-legend-handle',
  preview(pos) {
    this.setPreview(pos);
  },
  toCommand(from, to) {
    return ['legend.moveEntry', { from: from.index, to: to.index }];
  },
});
