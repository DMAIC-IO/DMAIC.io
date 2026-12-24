/**
 * D.Mike — Brainwriting tile
 *
 * How many ideas there are, how many are selected, and the best ones by points;
 * without points the selected ones. One tile per instance. Form: createTile
 * (core/template-tile.js); settings in settings.js, markup in
 * resources/tile.html.
 */
import { createTile } from '../../../core/template-tile.js';
import descriptor from '../module.js';
import { selectedIdeas } from '../domain/handover.js';
import { State } from '../domain/model.js';
import { pointsOf, sortedIdeas } from '../domain/votes.js';
import { isWritten } from '../domain/rotation.js';
import { Settings } from './settings.js';

/** @typedef {import('../domain/rotation.js').Idea} Idea */

export default createTile({
  descriptor,
  Model: State,
  Settings,
  size: { defaultW: 3, defaultH: 8, minW: 2, minH: 4 },

  /** @type {import('./settings.types.js').BrainwritingTileViewFn} */
  view() {
    return {
      /** No idea yet. */
      get empty() { return this.board.ideas === 0; },
      get ideasText() { return this.t('ofCapacity', { n: this.board.ideas, max: this.board.capacity }); },
      /** Somebody has given points to an idea with a text. */
      get hasPoints() { return this.model.ideas.some((/** @type {Idea} */ i) => isWritten(i) && pointsOf(i) > 0); },
      /** What the list shows. */
      get topTitle() { return this.t(this.hasPoints ? 'tileTop' : 'tileSelected'); },
      /** The best ideas by points; without points the selected ones. @returns {{ id: string, text: string, points: string }[]} */
      get top() {
        const ideas = this.hasPoints
          ? sortedIdeas(this.model.ideas, 'points').filter((/** @type {Idea} */ i) => isWritten(i) && pointsOf(i) > 0)
          : selectedIdeas(this.model.ideas);
        return ideas.slice(0, this.settings.topN)
          .map((/** @type {Idea} */ i) => ({ id: i.id, text: i.text, points: this.hasPoints ? String(pointsOf(i)) : '' }));
      },
      get hasTop() { return this.top.length > 0; },
    };
  },
});
