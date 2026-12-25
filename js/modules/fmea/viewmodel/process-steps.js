/**
 * D.Mike — FMEA: taking over process steps (part of the view block).
 *
 * The SIPOC and process map instances of the project as a pick list, read
 * again when a module is added or removed and when the list is opened. The
 * task `importProcessSteps` (viewmodel.js) does the takeover.
 */
import { STEP_SOURCES } from '../domain/process-steps.js';

/** The text key of the name of each source module. */
const SOURCE_NAME = /** @type {Record<string, string>} */ ({ sipoc: 'sourceSipoc', 'process-map': 'sourceProcessMap' });

/** @type {import('./state.types.js').FmeaViewFn} */
export function processStepsView(ctx) {
  /** @type {((e: { moduleId?: string }) => void)|null} */
  let onModules = null;
  return {
    init() {
      this.reloadStepSources();
      onModules = (e) => { if (!e?.moduleId || STEP_SOURCES.includes(e.moduleId)) this.reloadStepSources(); };
      ctx.eventBus?.on?.('module:added', onModules);
      ctx.eventBus?.on?.('module:removed', onModules);
    },
    destroy() {
      if (onModules) {
        ctx.eventBus?.off?.('module:added', onModules);
        ctx.eventBus?.off?.('module:removed', onModules);
      }
      onModules = null;
    },
    /** Read the list of SIPOCs and process maps again. */
    reloadStepSources() {
      this.state.stepSources = ctx.instances.list({ modules: [...STEP_SOURCES] })
        .map(({ instanceId, moduleId, title }) => ({ instanceId, moduleId, title: title ?? '' }));
    },
    /** @returns {boolean} there is something to take steps from */
    get hasStepSources() { return this.state.stepSources.length > 0; },
    /**
     * The pick list: "SIPOC", with its own title "SIPOC: Delivery"; equal labels are numbered.
     * @returns {Array<{ instanceId: string, label: string }>}
     */
    get stepSourceOptions() {
      const names = this.state.stepSources.map((s) => [this.t(SOURCE_NAME[s.moduleId]), s.title].filter(Boolean).join(': '));
      return this.state.stepSources.map(({ instanceId }, i) => {
        const same = names.filter((n) => n === names[i]).length > 1;
        return { instanceId, label: same ? `${names[i]} #${names.slice(0, i + 1).filter((n) => n === names[i]).length}` : names[i] };
      });
    },
    /** Tell the user how many elements came in. @param {number} count @returns {void} */
    notifySteps(count) {
      ctx.notify(this.t(count === 0 ? 'importStepsNone' : 'importStepsDone', { count }), count === 0 ? 'info' : 'success');
    },
  };
}
