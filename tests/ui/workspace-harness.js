/**
 * A real workspace in the document with modules from `createModule`, over a
 * state manager in memory. For tests of the life cycle of module views.
 */
import Alpine from '../../vendor/alpinejs/csp.js';
import { createModule } from '../../js/core/template-module.js';
import { EventBus } from '../../js/core/event-bus.js';
import { Workspace } from '../../js/ui/workspace.js';

let seq = 0;

/**
 * What Alpine does once started (`onMutate`), for the module containers only:
 * the test page does not start it, other suites build their trees by hand.
 * A node taken out and put back within one task stays alive.
 * @param {HTMLElement} area @returns {MutationObserver}
 */
function observeContainers(area) {
  const observer = new MutationObserver((records) => {
    const removed = new Set();
    const added = [];
    for (const record of records) {
      record.removedNodes.forEach((node) => { if (node._x_marker) removed.add(node); });
      record.addedNodes.forEach((node) => { if (!removed.delete(node) && !node._x_marker) added.push(node); });
    }
    removed.forEach((node) => Alpine.destroyTree(node));
    added.filter((node) => node.isConnected && node.nodeType === 1).forEach((node) => Alpine.initTree(node));
  });
  observer.observe(area, { childList: true });
  return observer;
}

/** Let Alpine's observer, its queue and the promises of a mount run. */
export const flush = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0)); };

/**
 * @param {object} o
 * @param {Record<string, object>} o.modules module id → `createModule` config without descriptor, plus `html`
 * @param {Record<string, string[]>} o.phases phase → `<module id>:<instance id>`
 * @param {Record<string, object>} [o.states] instance id → saved state
 */
export async function mountWorkspace({ modules, phases, states = {} }) {
  const templates = [];
  const registry = new Map();
  /** Set to hold back the load of a module: id → promise. */
  const gates = new Map();
  for (const [name, { html = '<i></i>', ...config }] of Object.entries(modules)) {
    const id = `ws-${name}-${++seq}`;
    const component = id.replace(/-(.)/g, (_, c) => c.toUpperCase());
    const tpl = document.createElement('template');
    tpl.setAttribute('data-tpl', `js/modules/${id}/resources/view.html`);
    tpl.innerHTML = `<div x-data="${component}">${html}</div>`;
    document.body.append(tpl);
    templates.push(tpl);
    registry.set(name, createModule({ descriptor: { id, phase: 'define' }, ...config }));
  }
  const records = (ids) => ids.map((entry, order) => {
    const [moduleId, instanceId] = entry.split(':');
    return { moduleId, instanceId, order };
  });
  const project = () => ({ phases: Object.fromEntries(Object.entries(phases).map(([k, v]) => [k, records(v)])), states: new Map(Object.entries(structuredClone(states))) });
  const projects = { p1: project(), p2: project() };
  const bus = new EventBus();
  const writes = [];
  const sm = {
    active: 'p1',
    epoch: 0,
    completed: false,
    getActiveProjectId: () => sm.active,
    getProjectEpoch: () => sm.epoch,
    getProjectCycle: () => 'dmaic',
    isCompleted: () => sm.completed,
    get(path) {
      const own = projects[sm.active].phases;
      if (path === 'phases') return own;
      return path.startsWith('phases.') ? own[path.slice(7)] : undefined;
    },
    set(path, value) { projects[sm.active].phases[path.slice(7)] = value; },
    getModuleState: (id) => projects[sm.active].states.get(id) ?? null,
    setModuleState(id, state) {
      if (sm.completed) return;
      const json = JSON.stringify(state);
      const own = projects[sm.active].states;
      if (JSON.stringify(own.get(id)) !== json) writes.push([id, json]);
      own.set(id, JSON.parse(json));
    },
    removeModuleState(id) { projects[sm.active].states.delete(id); },
  };
  const notes = [];
  const host = document.createElement('div');
  host.style.cssText = 'width:800px;height:400px';
  document.body.append(host);
  const ws = new Workspace(host, {
    moduleRegistry: {
      get: (id) => registry.get(id),
      async instantiate(id, container, context, isCurrent) {
        await gates.get(id);
        if (isCurrent?.() === false) return null;
        const instance = { ...registry.get(id) };
        await instance.init(container, context);
        return instance;
      },
    },
    eventBus: bus,
    stateManager: sm,
    i18n: { t: (k) => k, tf: () => (k) => k, getLanguage: () => 'de' },
    dialog: { confirm: async () => true },
    notify: (...args) => notes.push(args),
  });
  ws.render();
  const area = host.querySelector('.workspace__module-area');
  const observer = observeContainers(area);
  await flush();
  return {
    ws, bus, sm, writes, notes, gates, area, projects,
    vm: (id) => ws.getInstance(id).getActionData(),
    /** Instance ids of the module views in the DOM. */
    attached: () => [...area.querySelectorAll(':scope > [data-instance-id]')].map((el) => el.dataset.instanceId),
    /** Those of them that are visible. */
    shown: () => [...area.querySelectorAll(':scope > [data-instance-id]')].filter((el) => el.style.display !== 'none').map((el) => el.dataset.instanceId),
    async tab(id) { host.querySelector(`.workspace__tab[data-instance-id="${id}"]`).click(); await flush(); },
    async phase(phase) { bus.emit('phase:selected', { phase }); await flush(); },
    async project(id) { sm.active = id; await ws.reset(); bus.emit('phase:selected', { phase: Object.keys(phases)[0] }); await flush(); },
    async remove() {
      document.removeEventListener('keydown', ws._boundHistoryKey);
      await ws.reset();
      observer.disconnect();
      host.remove();
      templates.forEach((tpl) => tpl.remove());
    },
  };
}
