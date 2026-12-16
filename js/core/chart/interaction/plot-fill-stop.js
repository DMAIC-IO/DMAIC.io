/**
 * D.Mike — chart editor: move a stop marker of the plot area gradient along
 * its stop bar (move gesture of the interaction core, one dimension).
 *
 * Host (`this` of the callbacks), built by `editor-plot-fill.js`:
 *   fill            the stored gradient (`{ stops: [{ pos, color }] }`)
 *   barToPos(x)     client x on the bar → position (area 0…1 or axis value)
 *   step            keyboard step (1 % or a tenth of the axis tick step)
 *   range           [lo, hi] shown by the bar; a move stays inside it
 *   setPreview(pos) draw `{ index, pos }` without writing, `null` restores
 *   label(pos)      position as announced text
 * The drop is the command `plotFill.moveStop` `{ index, pos }`.
 */
import { defineGesture } from '../../interaction/define.js';

/** Keyboard sums like 0.1 + 0.01 · 3 without binary noise. */
const tidy = (v) => Number(v.toPrecision(12));

export const plotFillStop = defineGesture({
  kind: 'move',
  axis: 'x',
  handle: '.dmike-chart-ed-fill-stop',
  /** @param {HTMLElement} el */
  start(el) {
    const index = Number(el.dataset.index);
    return { index, pos: this.fill.stops[index].pos };
  },
  /** Pointer: the marker follows the pointer's offset from the press point. */
  locate(point, ctx, from) {
    return { index: from.index, pos: from.pos + this.barToPos(point.x) - this.barToPos(ctx.origin.x) };
  },
  step(pos, dir) {
    if (dir.x === 0) return null;
    return { ...pos, pos: tidy(pos.pos + dir.x * this.step) };
  },
  clamp(pos) {
    const [lo, hi] = this.range;
    return { ...pos, pos: Math.min(hi, Math.max(lo, pos.pos)) };
  },
  preview(pos) {
    this.setPreview(pos);
  },
  announce(pos) {
    return this.label(pos.pos);
  },
  toCommand(from, to) {
    return ['plotFill.moveStop', { index: from.index, pos: to.pos }];
  },
});
