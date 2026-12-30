/**
 * D.Mike — Brainwriting: timer of a round (view part).
 *
 * The timers live here per instance and outlast the component, so another tab,
 * phase or project does not stop the clock; a reload does. Nothing reaches the model.
 */
import { clockText, freshTimer, leftMs, pause, start } from '../domain/timer.js';

/** Short enough that no second is skipped. */
const TICK_MS = 250;

/** @type {Map<string, import('../domain/timer.js').Timer>} */
const timers = new Map();

/** @type {import('../../../core/template-module.js').ViewFn<import('../domain/model.types.js').StateModel, { timerLeft: number, timerRunning: boolean }>} */
export const timerView = (ctx) => {
  /** @type {ReturnType<typeof setInterval>|null} */
  let handle = null;
  const stop = () => { if (handle !== null) clearInterval(handle); handle = null; };
  return {
    init() { this.tick(); },
    destroy() { stop(); },

    /** The clock ticks in this view: it stays in the DOM until the time is up. */
    keepMounted() { return this.state.timerRunning; },

    get timerText() { return clockText(this.state.timerLeft); },
    get isTimeUp() { return this.state.timerLeft === 0; },
    get timerAction() { return this.t(this.state.timerRunning ? 'timerPause' : 'timerStart'); },

    /** Bring the shown time up to date and tick while the timer runs. @returns {boolean} it has just run out */
    showTimer() {
      const now = Date.now();
      let timer = timers.get(ctx.instanceId) ?? freshTimer();
      const ranOut = timer.endsAt !== null && leftMs(timer, now) === 0;
      if (ranOut) timer = pause(timer, now);
      timers.set(ctx.instanceId, timer);
      this.state.timerLeft = leftMs(timer, now);
      this.state.timerRunning = timer.endsAt !== null;
      if (!this.state.timerRunning) stop();
      else handle ??= setInterval(() => { this.tick(); }, TICK_MS);
      return ranOut;
    },
    /** Show the time and announce the end, also one that passed while there was no view. */
    tick() { if (this.showTimer()) ctx.notify(this.t('timeUp'), 'info'); },
    /** Start the timer or hold it. */
    toggleTimer() {
      const timer = timers.get(ctx.instanceId) ?? freshTimer();
      timers.set(ctx.instanceId, (this.state.timerRunning ? pause : start)(timer, Date.now()));
      this.showTimer();
    },
    /** Back to the full time, standing. */
    resetTimer() {
      timers.set(ctx.instanceId, freshTimer());
      this.showTimer();
    },
  };
};
