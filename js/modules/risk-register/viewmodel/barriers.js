/**
 * D.Mike — Risk register: the barriers of the project charter (view part).
 *
 * The charter owns the text. It is read through `ctx.instances` on mount, when
 * a charter is added or removed and when one changes, and only shown. Nothing
 * of it is stored here.
 */
import { barrierText } from '../domain/barriers.js';

const CHARTER = 'project-charter';

/** @type {import('./state.types.js').RiskRegisterViewFn} */
export const barriersView = (ctx) => {
  /** Number of the latest reading: an older one never overwrites a newer. */
  let readSeq = 0;
  /** @type {Array<[string, (payload: any) => void]>} */
  let listeners = [];
  const charters = () => ctx.instances.list({ modules: [CHARTER] });
  return {
    init() {
      const onModules = (/** @type {{ moduleId?: string }} */ e) => { if (!e || e.moduleId === CHARTER) this.reloadBarriers(); };
      const onData = (/** @type {unknown} */ path) => {
        if (charters().some((/** @type {any} */ c) => path === `module:${c.instanceId}`)) this.reloadBarriers();
      };
      listeners = [['module:added', onModules], ['module:removed', onModules], ['data:changed', onData]];
      for (const [name, fn] of listeners) ctx.eventBus.on(name, fn);
      this.reloadBarriers();
    },
    destroy() {
      for (const [name, fn] of listeners) ctx.eventBus.off(name, fn);
      listeners = [];
      readSeq += 1;
    },

    /** Read the barriers of all charters again; an unreadable charter is left out. @returns {Promise<void>} */
    async reloadBarriers() {
      const seq = ++readSeq;
      const texts = await Promise.all(charters().map(async (/** @type {any} */ info) => {
        try {
          return barrierText(info.instanceId, info.title ?? '', await ctx.instances.read(info.instanceId, { fields: ['barriers'] }));
        } catch (err) {
          console.warn('[risk-register] reading the charter failed', info.instanceId, err);
          return null;
        }
      }));
      if (seq === readSeq) this.state.charterBarriers = texts.filter((c) => c !== null);
    },

    /** @returns {boolean} a charter names barriers */
    get hasBarriers() { return this.state.charterBarriers.length > 0; },
    /** The title tells several charters apart. @param {{ title: string }} c @returns {boolean} */
    showsCharterTitle(c) { return this.state.charterBarriers.length > 1 && c.title !== ''; },
  };
};
