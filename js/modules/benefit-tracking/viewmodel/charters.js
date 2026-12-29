/**
 * D.Mike — Benefit tracking: the estimate of the project charter (view part).
 *
 * The charter owns the texts about hard and soft savings. They are read through
 * `ctx.instances` on mount, when a charter is added or removed and when one
 * changes, and only shown. Nothing of them is stored here.
 */
import { charterText } from '../domain/charters.js';

const CHARTER = 'project-charter';

/** @type {import('./state.types.js').BenefitTrackingViewFn} */
export const chartersView = (ctx) => {
  /** Number of the latest reading: an older one never overwrites a newer. */
  let readSeq = 0;
  /** @type {((e: { moduleId?: string }) => void)|null} */
  let onModules = null;
  /** @type {((path: unknown) => void)|null} */
  let onData = null;
  return {
    init() {
      this.reloadCharters();
      onModules = (e) => { if (!e || e.moduleId === CHARTER) this.reloadCharters(); };
      onData = (path) => {
        const m = typeof path === 'string' ? /^module:([^:]+)$/.exec(path) : null;
        if (m && ctx.instances.list({ modules: [CHARTER] }).some((/** @type {any} */ i) => i.instanceId === m[1])) this.reloadCharters();
      };
      ctx.eventBus.on('module:added', onModules);
      ctx.eventBus.on('module:removed', onModules);
      ctx.eventBus.on('data:changed', onData);
    },
    destroy() {
      if (onModules) {
        ctx.eventBus.off('module:added', onModules);
        ctx.eventBus.off('module:removed', onModules);
      }
      if (onData) ctx.eventBus.off('data:changed', onData);
      onModules = null;
      onData = null;
      readSeq += 1;
    },

    /** Read the texts of all charters again; an unreadable charter is left out. @returns {Promise<void>} */
    async reloadCharters() {
      const seq = ++readSeq;
      const texts = await Promise.all(ctx.instances.list({ modules: [CHARTER] }).map(async (/** @type {any} */ info) => {
        try {
          return charterText(info.instanceId, info.title ?? '', await ctx.instances.read(info.instanceId, { fields: ['benefit'] }));
        } catch (err) {
          console.warn('[benefit-tracking] reading the charter failed', info.instanceId, err);
          return null;
        }
      }));
      if (seq === readSeq) this.state.charterTexts = texts.filter((c) => c !== null);
    },

    /** @returns {boolean} a charter says something about the benefit */
    get hasCharterTexts() { return this.state.charterTexts.length > 0; },
    /** The title tells several charters apart. @param {{ title: string }} c @returns {boolean} */
    showsCharterTitle(c) { return this.state.charterTexts.length > 1 && c.title !== ''; },
  };
};
