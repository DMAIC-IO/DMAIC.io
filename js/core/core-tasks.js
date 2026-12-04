/**
 * D.Mike — Core tasks (core-tasks.js)
 *
 * Async tasks the core declares and starts itself, outside any module
 * (ADR architecture/core-tasks). They reuse `createAsyncTasks`, so lock,
 * abort, progress and status work exactly as for module tasks. Run
 * arguments are always a plain JSON copy, so `run` never sees live state.
 * Core tasks run independently of module tasks; only the same core task is
 * locked while it runs.
 */
import { defineAsyncTaskSlots, createAsyncTasks } from './async-task.js';

/**
 * @typedef {import('./async-task.js').AsyncTaskDef} AsyncTaskDef
 * @typedef {import('./async-task.js').TaskOutcome} TaskOutcome
 * @typedef {import('./async-task.js').TaskStatus} TaskStatus
 * @typedef {{ start: (name: string, args?: object) => Promise<TaskOutcome>, cancel: (name: string) => boolean,
 *   status: (name: string) => TaskStatus, blockedReason: (name: string) => string|null,
 *   release: () => void }} CoreTaskHost
 */

/** @param {any} v @returns {object} */
const plainArgs = (v) => JSON.parse(JSON.stringify(v ?? {}));

/**
 * Create the host for the core tasks.
 * @param {{ defs: Record<string, AsyncTaskDef>, names?: readonly string[],
 *   reactive: (o: object) => any,
 *   reactivity: { effect: (fn: () => void) => any, release: (handle: any) => void },
 *   errorText: (error: unknown) => string, notify?: (message: string) => void }} opts
 *   `names`, when given, must equal the keys of `defs` as a set.
 * @returns {CoreTaskHost}
 */
export function createCoreTasks({ defs, names, reactive, reactivity, errorText, notify = () => {} }) {
  const keys = Object.keys(defs);
  if (names) {
    const want = [...names].sort();
    const have = [...keys].sort();
    if (want.length !== have.length || want.some((n, i) => n !== have[i])) {
      throw new Error(`core task names mismatch: declared ${want.join(', ')}, defined ${have.join(', ')}`);
    }
  }
  const slots = {};
  defineAsyncTaskSlots(slots, keys);
  const vm = reactive(slots);
  const host = createAsyncTasks({ defs, vm, reactivity, checkArgs: (_n, _p, args) => plainArgs(args), errorText, notify });
  /** @param {string} name @returns {void} */
  const known = (name) => {
    if (!Object.hasOwn(defs, name)) throw new Error(`invalid core task ${name}; allowed: ${keys.join(', ')}`);
  };
  return {
    start(name, args) { known(name); return host.start(name, args); },
    cancel(name) { known(name); return host.cancel(name); },
    status(name) { known(name); return vm._asyncTasks[name]; },
    blockedReason(name) { known(name); return host.blockedReason(name); },
    release: () => host.release(),
  };
}
