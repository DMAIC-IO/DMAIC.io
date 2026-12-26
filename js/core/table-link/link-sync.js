/**
 * D.Mike — Keep linked tables current (table-link/link-sync.js)
 *
 * Listens for changes, evaluates the tables that depend on them and writes the
 * differences into the linked worksheet columns. Links are found by their
 * column metadata, never stored elsewhere. Updates run one after another, as a
 * kernel service, and are no history steps: they restart the history of the
 * worksheet they write.
 *
 * Links made before total rows were marked do not name them. The evaluation at
 * the start tells which they are; that is kept in memory (`learnTotals`), also
 * in a completed project, where nothing is written.
 */
import { readWorksheet, worksheetReadable } from '../worksheet-columns.js';
import { evaluateTable } from './evaluate.js';
import { forgetTotals, learnTotals, readLink } from './link-meta.js';
import { planLinkUpdate } from './link-plan.js';

const SOURCE = 'table-link';
/** `reason` of `worksheet:dataChanged`: no cell changed, but the total rows of a link are known now. */
const TOTALS_REASON = 'link-totals';
const DEBOUNCE = 300;
/** How long after a write a change event of that worksheet still counts as its echo (ms). */
const ECHO = 500;
/**
 * Writes of this service that may follow from one user change, each caused by
 * the one before. A longer chain counts as circular.
 */
const MAX_DEPTH = 5;

/**
 * @typedef {{ instanceId: string, sheetId: string, ref: import('./link-meta.js').LinkRef, title: string,
 *   unmarked: boolean }} Link `unmarked`: a column does not name the total rows
 * @typedef {{ reads: Set<string>|null }} LinkMemory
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
      if (!link) continue;
      const key = `${sheetId}|${link.ref.id}`;
      const unmarked = !link.ref.totals || found.get(key)?.unmarked === true;
      found.set(key, { instanceId, sheetId, ref: link.ref, title: column.meta.managedBy ?? '', unmarked });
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
  /** @type {Map<string, number>} changed instance → own writes that led to the change, 0 for a user change */
  let changed = new Map();
  /** @type {Map<string, { until: number, depth: number }>} worksheet → until when its events are echoes, and of what depth */
  const echoes = new Map();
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

  function note(id, depth = 0) {
    changed.set(id, Math.min(changed.get(id) ?? Infinity, depth));
    schedule();
  }

  /** Another project, or other contents of the same one: compare every link once. */
  function reset() {
    epoch++;
    projectId = stateManager.getActiveProjectId();
    links.clear();
    memories.clear();
    echoes.clear();
    forgetTotals();
    changed = new Map();
    schedule();
  }

  /** @param {number} mine @returns {boolean} does work of this epoch still count? */
  const current = (mine) => mine === epoch && stateManager.getActiveProjectId() === projectId;

  /** @returns {Link[]} */
  function allLinks() {
    return instances.list({ modules: ['worksheet'] }).flatMap(({ instanceId }) => {
      // Its code is still loading; an event follows when it is there.
      if (!links.has(instanceId) && !worksheetReadable(stateManager, instanceId)) return [];
      if (!links.has(instanceId)) links.set(instanceId, linksIn(stateManager, instanceId));
      return links.get(instanceId);
    });
  }

  /** @param {Link} link */
  const keyOf = (link) => `${link.instanceId}|${link.sheetId}|${link.ref.id}`;

  /**
   * Forget removed links: one that undo restores is compared again.
   * @param {Link[]} all
   */
  function prune(all) {
    const keys = new Set(all.map(keyOf));
    for (const key of memories.keys()) {
      const id = key.slice(0, key.indexOf('|'));
      if (!keys.has(key) && (links.has(id) || !isWorksheet(id))) memories.delete(key);
    }
  }

  /** @param {Map<string, number>} batch @param {number} mine */
  async function run(batch, mine) {
    if (stateManager.getActiveProjectId() !== projectId) { reset(); return; }
    if (!current(mine)) return;
    const all = allLinks();
    prune(all);
    for (const link of all) {
      if (!current(mine)) return;
      if (stateManager.isCompleted() && !link.unmarked) continue;
      const key = keyOf(link);
      if (!memories.has(key)) memories.set(key, { reads: null });
      const memory = memories.get(key);
      const causes = [...batch].filter(([id]) => !memory.reads || memory.reads.has(id));
      if (memory.reads && causes.length === 0) continue;
      const depth = causes.length ? Math.min(...causes.map(([, d]) => d)) : 0;
      if (depth > MAX_DEPTH + 1) continue;
      await update(link, memory, depth, mine);
    }
  }

  /** @param {Link} link @param {LinkMemory} memory @param {number} depth @param {number} mine */
  async function update(link, memory, depth, mine) {
    const { instanceId, sheetId, ref } = link;
    /** @type {import('./link-meta.js').LinkState} */ let state = 'ok';
    let result = { descriptor: null, sourceTitle: link.title, yesNo: /** @type {[string, string]} */ (['', '']) };
    if (!instances.list().some((e) => e.instanceId === ref.source)) {
      state = 'missing';
      memory.reads = new Set([ref.source]);
    } else if (depth > MAX_DEPTH) {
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
    // Positions of today's table fit the cells only if these are current.
    const learn = () => {
      if (state !== 'ok' || !learnTotals(ref.id, result.descriptor?.totalRows ?? []) || !link.unmarked) return;
      eventBus.emit('worksheet:dataChanged', { instanceId, reason: TOTALS_REASON });
    };
    if (stack.length === 0 || stateManager.isCompleted()) {
      if (!stack.some((a) => a.method === 'writeColumns')) learn();
      return;
    }
    echoes.set(instanceId, { until: Infinity, depth: depth + 1 });
    const out = await workspace.interactAsKernel(stack, SOURCE);
    echoes.set(instanceId, { until: Date.now() + ECHO, depth: depth + 1 });
    if (out?.ok !== true) {
      console.warn('[table-link] writing the linked columns failed', out);
      memory.reads = null;
      return;
    }
    workspace.restartHistory(instanceId);
    learn();
  }

  const onSheet = ({ instanceId } = {}) => {
    if (!instanceId) return;
    links.delete(instanceId);
    const echo = echoes.get(instanceId);
    note(instanceId, echo && Date.now() <= echo.until ? echo.depth : 0);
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
    'project:status-changed': reset,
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
