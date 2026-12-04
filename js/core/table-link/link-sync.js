/**
 * D.Mike — Keep linked tables current (table-link/link-sync.js)
 *
 * Listens for changes, evaluates the tables that depend on them and writes the
 * differences into the linked worksheet columns. Links are found by their
 * column metadata, never stored elsewhere. Updates run one after another, as a
 * kernel service, and are no history steps: they restart the history of the
 * worksheet they write.
 */
import { readWorksheet, worksheetReadable } from '../worksheet-columns.js';
import { evaluateTable } from './evaluate.js';
import { readLink } from './link-meta.js';
import { planLinkUpdate } from './link-plan.js';

const SOURCE = 'table-link';
const DEBOUNCE = 300;
/** How long after a write a change event of that worksheet still counts as its echo (ms). */
const ECHO = 500;
/** Updates in a row that only a write of this service caused, before a link counts as circular. */
const MAX_ECHOES = 5;

/**
 * @typedef {{ instanceId: string, sheetId: string, ref: import('./link-meta.js').LinkRef, title: string }} Link
 * @typedef {{ reads: Set<string>|null, echoes: number }} LinkMemory
 *   `reads`: what the last evaluation depended on; null: compare with the next change
 */

/**
 * The links in one worksheet, one entry per link and sheet.
 * @param {any} stateManager @param {string} instanceId
 * @returns {Link[]}
 */
export function linksIn(stateManager, instanceId) {
  const book = readWorksheet(stateManager, instanceId);
  const found = new Map();
  for (const { id: sheetId } of book?.sheets ?? []) {
    const sheet = sheetId === book.sheetId ? book : readWorksheet(stateManager, instanceId, { sheetId });
    for (const column of sheet?.columns ?? []) {
      const link = readLink(column);
      if (link) found.set(`${sheetId}|${link.ref.id}`, { instanceId, sheetId, ref: link.ref, title: column.meta.managedBy ?? '' });
    }
  }
  return [...found.values()];
}

/**
 * Install the updates for the lifetime of the app.
 * @param {import('./evaluate.js').TableServices & { eventBus: any,
 *   workspace: { interactAsKernel: (stack: object[], source: string) => Promise<any>, restartHistory: (id: string) => void } }} services
 * @param {{ debounce?: number }} [options]
 * @returns {{ idle: () => Promise<void>, settled: () => Promise<void>, uninstall: () => void }}
 *   `idle` waits until nothing is pending, `settled` for the updates started so far
 */
export function installTableLinks(services, { debounce = DEBOUNCE } = {}) {
  const { eventBus, stateManager, instances, workspace } = services;
  /** @type {Map<string, Link[]>} links per worksheet, until it changes */
  const links = new Map();
  /** @type {Map<string, LinkMemory>} */
  const memories = new Map();
  /** @type {Map<string, boolean>} changed instance → was it only the echo of an own write? */
  let changed = new Map();
  /** @type {Map<string, number>} worksheet → until when its events are echoes */
  const echoUntil = new Map();
  let projectId = stateManager.getActiveProjectId();
  let epoch = 0;
  /** @type {any} */ let timer = null;
  let queue = Promise.resolve();

  const isWorksheet = (id) => instances.list({ modules: ['worksheet'] }).some((e) => e.instanceId === id);

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(flush, debounce);
  }

  function flush() {
    clearTimeout(timer);
    timer = null;
    const batch = changed;
    changed = new Map();
    const mine = epoch;
    queue = queue.then(() => run(batch, mine)).catch((err) => console.warn('[table-link] update failed', err));
  }

  function note(id, echo = false) {
    changed.set(id, (changed.get(id) ?? true) && echo);
    schedule();
  }

  /** Another project, or other contents of the same one: compare every link once. */
  function reset() {
    epoch++;
    projectId = stateManager.getActiveProjectId();
    links.clear();
    memories.clear();
    echoUntil.clear();
    changed = new Map();
    schedule();
  }

  /** @param {number} mine @returns {boolean} may work of this epoch still write? */
  const current = (mine) => mine === epoch && stateManager.getActiveProjectId() === projectId && !stateManager.isCompleted();

  /** @returns {Link[]} */
  function allLinks() {
    return instances.list({ modules: ['worksheet'] }).flatMap(({ instanceId }) => {
      // Its code is still loading; an event follows when it is there.
      if (!links.has(instanceId) && !worksheetReadable(stateManager, instanceId)) return [];
      if (!links.has(instanceId)) links.set(instanceId, linksIn(stateManager, instanceId));
      return links.get(instanceId);
    });
  }

  /** @param {Map<string, boolean>} batch @param {number} mine */
  async function run(batch, mine) {
    if (stateManager.getActiveProjectId() !== projectId) { reset(); return; }
    if (!current(mine)) return;
    for (const link of allLinks()) {
      if (!current(mine)) return;
      const key = `${link.instanceId}|${link.sheetId}|${link.ref.id}`;
      if (!memories.has(key)) memories.set(key, { reads: null, echoes: 0 });
      const memory = memories.get(key);
      const causes = [...batch].filter(([id]) => memory.reads?.has(id));
      if (memory.reads && causes.length === 0) continue;
      const echo = causes.length > 0 && causes.every(([, e]) => e);
      if (!echo) memory.echoes = 0;
      if (memory.echoes > MAX_ECHOES) continue;
      await update(link, memory, echo, mine);
    }
  }

  /** @param {Link} link @param {LinkMemory} memory @param {boolean} echo @param {number} mine */
  async function update(link, memory, echo, mine) {
    const { instanceId, sheetId, ref } = link;
    /** @type {import('./link-meta.js').LinkState} */ let state = 'ok';
    let result = { descriptor: null, sourceTitle: link.title, yesNo: /** @type {[string, string]} */ (['', '']) };
    if (!instances.list().some((e) => e.instanceId === ref.source)) {
      state = 'missing';
      memory.reads = new Set([ref.source]);
    } else if (echo && memory.echoes === MAX_ECHOES) {
      state = 'loop';
    } else {
      try {
        const out = await evaluateTable(services, ref);
        memory.reads = out.reads;
        result = out;
      } catch (err) {
        console.warn('[table-link] table not available, trying again with the next change', err);
        memory.reads = null;
        return;
      }
    }
    if (!current(mine)) return;
    const head = readWorksheet(stateManager, instanceId, { sheetId });
    const sheet = head && readWorksheet(stateManager, instanceId, { sheetId, columns: head.columns.map((c) => c.id) });
    if (!sheet) return;
    const stack = planLinkUpdate({ instanceId, sheetId, columns: sheet.columns, ref, state, ...result });
    if (stack.length === 0) return;
    if (echo) memory.echoes++;
    echoUntil.set(instanceId, Infinity);
    const out = await workspace.interactAsKernel(stack, SOURCE);
    echoUntil.set(instanceId, Date.now() + ECHO);
    if (out?.ok !== true) {
      console.warn('[table-link] writing the linked columns failed', out);
      memory.reads = null;
      return;
    }
    workspace.restartHistory(instanceId);
  }

  const onSheet = ({ instanceId } = {}) => {
    if (!instanceId) return;
    links.delete(instanceId);
    note(instanceId, Date.now() <= (echoUntil.get(instanceId) ?? 0));
  };
  const onInstance = ({ instanceId } = {}) => { if (instanceId) { links.delete(instanceId); note(instanceId); } };
  /** @type {Record<string, (payload?: any) => void>} */
  const handlers = {
    'worksheet:dataChanged': onSheet,
    'data:changed': (path) => {
      const id = typeof path === 'string' && /^module:[^:]+$/.test(path) ? path.slice(7) : null;
      // A worksheet also saves view changes; its own event tells about data.
      if (id && !isWorksheet(id)) note(id);
    },
    'module:added': onInstance,
    'module:removed': onInstance,
    'state:remote-changed': (p) => { for (const instanceId of p?.instanceIds ?? []) onInstance({ instanceId }); },
    'project:status-changed': schedule,
    'project:switched': reset,
    'project:imported': reset,
    'project:rehydrated': reset,
  };
  for (const [name, fn] of Object.entries(handlers)) eventBus.on(name, fn);
  schedule();

  return {
    async idle() {
      while (timer !== null) { flush(); await queue; }
      await queue;
    },
    async settled() {
      flush();
      await queue;
    },
    uninstall() {
      clearTimeout(timer);
      timer = null;
      epoch++;
      for (const [name, fn] of Object.entries(handlers)) eventBus.off(name, fn);
    },
  };
}
