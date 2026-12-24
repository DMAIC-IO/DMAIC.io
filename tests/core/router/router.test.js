// app/dev/tests/core/router/router.test.js
import { suite, test, assertEqual, assertTrue } from '../../test-utils.js';
import { Router } from '../../../js/core/router/router.js';
import { getPhaseIds } from '../../../js/core/cycles/cycles.js';

function harness(initialHash = '') {
  const emitted = [];
  const listeners = {};
  const fakeWin = {
    location: { hash: initialHash },
    history: {
      pushState(s, t, url) { fakeWin.location.hash = url.replace(/^[^#]*/, ''); fakeWin._last = 'push'; },
      replaceState(s, t, url) { fakeWin.location.hash = url.replace(/^[^#]*/, ''); fakeWin._last = 'replace'; },
    },
    _listeners: {},
    addEventListener(evt, fn) { fakeWin._listeners[evt] = fn; },
    _last: null,
  };

  let activePhase = null;
  let activeModule = null;
  const deps = {
    stateManager: {
      _phases: { define: [{ instanceId: 'i1', moduleId: 'sipoc' }], measure: [] },
      get(key) {
        if (key === 'phases') return Object.fromEntries(Object.keys(this._phases).map(k => [k, this._phases[k]]));
        const m = key.match(/^phases\.(.+)$/);
        if (m) return this._phases[m[1]] ?? null;
        return null;
      },
      set(key, val) {
        const m = key.match(/^phases\.(.+)$/);
        if (m) this._phases[m[1]] = val;
      },
      switchProject() {},
      getProjectCycle() { return 'dmaic'; },
    },
    moduleRegistry: {
      setActiveCycle() {},
      getActiveCycle() { return 'dmaic'; },
    },
    eventBus: {
      emit(name, payload) { emitted.push({ n: name, p: payload }); },
      on(name, fn) { (listeners[name] ??= []).push(fn); },
      off() {},
    },
    dmaicTiles: {
      selectPhase(p) { activePhase = p; },
      getActivePhase() { return activePhase; },
    },
    workspace: {
      getActiveModuleInfo: () => activeModule,
    },
    pages: new Map([['settings', { shown: false, async show() { this.shown = true; }, hide() { this.shown = false; } }]]),
    Alpine: { store: () => ({}) },
    win: fakeWin,
  };
  return {
    deps, emitted, fakeWin,
    request: (instanceId, by) => listeners['module:activated']?.forEach(fn => fn({ instanceId, by })),
    getActivePhase: () => activePhase,
    setActiveModule: (m) => { activeModule = m; },
  };
}

suite('router/Router', () => {
  test('a page closes to the phase when the module behind it was deleted', async () => {
    const h = harness();
    h.deps.stateManager.getActiveProjectId = () => 'ab12';
    const r = new Router(h.deps);
    const settings = h.deps.pages.get('settings');
    const openPage = () => r.navigate({ kind: 'page', projectId: 'ab12', pageId: 'settings', sub: [] });
    await r.navigate({ kind: 'module', projectId: 'ab12', instanceId: 'i1', sub: [] });
    await openPage();
    await r.navigateBackFromPage('settings');
    assertEqual(h.fakeWin.location.hash, '#/project/ab12/module/i1');
    await openPage();
    h.deps.stateManager._phases.define = [];
    await r.navigateBackFromPage('settings');
    assertEqual(settings.shown, false);
    assertEqual(h.fakeWin.location.hash, '#/project/ab12/phase/define');
  });

  test('navigate(module): selects derived phase emits module:activated', async () => {
    const h = harness();
    const r = new Router(h.deps);
    await r.navigate({ kind: 'module', projectId: 'ab12', instanceId: 'i1', sub: ['scatter'] });
    assertEqual(h.getActivePhase(), 'define'); // derived from i1's phase
    assertTrue(h.emitted.some(e => e.n === 'module:activated' && e.p.instanceId === 'i1'));
    assertEqual(h.fakeWin.location.hash, '#/project/ab12/module/i1/scatter');
  });

  test('navigate(module): already-active module → sub change only, no re-activation', async () => {
    const h = harness();
    h.setActiveModule({ instanceId: 'i1', moduleId: 'sipoc', instance: {} });
    const r = new Router(h.deps);
    await r.navigate({ kind: 'module', projectId: 'ab12', instanceId: 'i1', sub: ['residuals'] });
    // Hash (sub) still updates, but no module:activated re-emit (no re-render).
    assertEqual(h.fakeWin.location.hash, '#/project/ab12/module/i1/residuals');
    assertEqual(h.emitted.some(e => e.n === 'module:activated'), false);
  });

  test('navigate(phase): selects phase, no module event', async () => {
    const h = harness();
    const r = new Router(h.deps);
    await r.navigate({ kind: 'phase', projectId: 'ab12', phaseId: 'measure' });
    assertEqual(h.getActivePhase(), 'measure');
    assertEqual(h.fakeWin.location.hash, '#/project/ab12/phase/measure');
  });

  test('a route into another project rebuilds the UI once, then selects the phase', async () => {
    const h = harness();
    const log = [];
    let active = 'ab12';
    h.deps.stateManager.getActiveProjectId = () => active;
    h.deps.stateManager.switchProject = async (id) => { active = id; log.push(`switch ${id}`); };
    h.deps.dmaicTiles.selectPhase = (p) => log.push(`select ${p}`);
    h.deps.dmaicTiles.getActivePhase = () => 'measure';
    h.deps.rehydrateProject = async (opts) => { log.push(`rebuild ${JSON.stringify(opts)}`); };
    const r = new Router(h.deps);
    await r.navigate({ kind: 'phase', projectId: 'ab12', phaseId: 'measure' });
    assertEqual(log.length, 0, 'same project, same phase');
    await r.navigate({ kind: 'phase', projectId: 'cd34', phaseId: 'measure' });
    assertEqual(log.join(', '), 'switch cd34, rebuild {"navigate":false}, select measure');
  });

  for (const route of [{ kind: 'project' }, { kind: 'module', instanceId: 'unknown', sub: [] }]) test(`a ${route.kind} route into another project without a phase leads to its first phase, rebuilt once`, async () => {
    const h = harness();
    let active = 'ab12';
    let rebuilt = 0;
    h.deps.stateManager.getActiveProjectId = () => active;
    h.deps.stateManager.switchProject = async (id) => { active = id; };
    h.deps.stateManager.getProjectCycle = () => 'eightd';
    h.deps.rehydrateProject = async () => { rebuilt++; };
    const r = new Router(h.deps);
    await r.navigate({ ...route, projectId: 'cd34' });
    assertEqual(rebuilt, 1);
    assertEqual(h.fakeWin.location.hash, `#/project/cd34/phase/${getPhaseIds('eightd')[0]}`);
    assertEqual(h.getActivePhase(), getPhaseIds('eightd')[0]);
  });

  test('the address of a deleted project keeps the open project and its view', async () => {
    const h = harness('#/project/gone/phase/control');
    let rebuilt = 0;
    h.deps.stateManager.getActiveProjectId = () => 'ab12';
    h.deps.rehydrateProject = async () => { rebuilt++; };
    const r = new Router(h.deps);
    await r.navigate({ kind: 'phase', projectId: 'ab12', phaseId: 'measure' });
    h.fakeWin.location.hash = '#/project/gone/phase/control'; // "Back"
    await r.applyHash();
    assertEqual(h.getActivePhase(), 'measure');
    assertEqual(h.fakeWin.location.hash, '#/project/ab12/phase/measure');
    assertEqual(h.fakeWin._last, 'replace');
    assertEqual(rebuilt, 0);
  });

  test('navigate(page): shows page overlay', async () => {
    const h = harness();
    const r = new Router(h.deps);
    await r.navigate({ kind: 'page', projectId: 'ab12', pageId: 'settings', sub: [] });
    assertTrue(h.deps.pages.get('settings').shown);
    assertEqual(h.fakeWin.location.hash, '#/project/ab12/page/settings');
  });

  test('navigate(page): a navigation while the page still loads is applied, the late page hidden', async () => {
    const h = harness();
    let release;
    const lab = {
      open: false,
      show() { return new Promise((r) => { release = () => { this.open = true; r(); }; }); },
      hide() { this.open = false; },
      isOpen() { return this.open; },
    };
    h.deps.pages.set('algorithm-lab', lab);
    h.deps.stateManager.getActiveProjectId = () => 'ab12'; // same project: no switch before the page
    const r = new Router(h.deps);
    const pending = r.navigate({ kind: 'page', projectId: 'ab12', pageId: 'algorithm-lab' });
    await r.navigate({ kind: 'phase', projectId: 'ab12', phaseId: 'measure' });
    assertEqual(h.getActivePhase(), 'measure', 'phase applied during the load');
    assertEqual(h.fakeWin.location.hash, '#/project/ab12/phase/measure');
    release();
    await pending;
    assertEqual(lab.open, false, 'page that finished loading after the user left is hidden');
  });

  test('navigate(page): a page that stays closed after show() reverts to the last route', async () => {
    const h = harness();
    h.deps.pages.set('algorithm-lab', { async show() {}, hide() {}, isOpen: () => false });
    h.deps.stateManager.getActiveProjectId = () => 'ab12';
    const r = new Router(h.deps);
    await r.navigate({ kind: 'phase', projectId: 'ab12', phaseId: 'measure' });
    await r.navigate({ kind: 'page', projectId: 'ab12', pageId: 'algorithm-lab' });
    assertEqual(h.fakeWin.location.hash, '#/project/ab12/phase/measure');
    assertEqual(h.fakeWin._last, 'replace');
  });

  test('navigate replace=true uses replaceState', async () => {
    const h = harness();
    const r = new Router(h.deps);
    await r.navigate({ kind: 'phase', projectId: 'ab12', phaseId: 'measure' }, { replace: true });
    assertEqual(h.fakeWin._last, 'replace');
  });

  test('navigate replace=false (default) uses pushState', async () => {
    const h = harness();
    const r = new Router(h.deps);
    await r.navigate({ kind: 'phase', projectId: 'ab12', phaseId: 'measure' });
    assertEqual(h.fakeWin._last, 'push');
  });

  test('applyHash: parses hash and applies route without writing', async () => {
    const h = harness('#/project/ab12/phase/measure');
    const r = new Router(h.deps);
    await r.applyHash();
    assertEqual(h.getActivePhase(), 'measure');
    // hash must not be changed
    assertEqual(h.fakeWin.location.hash, '#/project/ab12/phase/measure');
    assertEqual(h.fakeWin._last, null);
  });

  test('start: registers hashchange listener and applies initial hash', async () => {
    const h = harness('#/project/ab12/phase/define');
    const r = new Router(h.deps);
    await r.start();
    assertEqual(h.getActivePhase(), 'define');
    assertTrue(typeof h.fakeWin._listeners['hashchange'] === 'function');
  });

  test('re-entrancy guard: nested navigate is ignored', async () => {
    const h = harness();
    // Intercept selectPhase to trigger a nested navigate
    let nested = false;
    const origSelect = h.deps.dmaicTiles.selectPhase.bind(h.deps.dmaicTiles);
    const r = new Router(h.deps);
    h.deps.dmaicTiles.selectPhase = async (p) => {
      origSelect(p);
      if (!nested) {
        nested = true;
        // This inner navigate should be silently dropped
        await r.navigate({ kind: 'phase', projectId: 'ab12', phaseId: 'control' });
      }
    };
    await r.navigate({ kind: 'phase', projectId: 'ab12', phaseId: 'measure' });
    // Phase must be 'measure' — 'control' was dropped by guard
    assertEqual(h.getActivePhase(), 'measure');
  });

  test('navigate(module-new): creates instance and replaceState-redirects to module/<id>', async () => {
    const h = harness();
    // make registry return a real def for 'ce-matrix' and an empty 'extras' bucket
    h.deps.moduleRegistry.get = (id) => (id === 'ce-matrix' ? { phase: 'analyze', cycles: { dmaic: { phase: 'analyze' } } } : undefined);
    h.deps.stateManager._phases.analyze = [];
    const r = new Router(h.deps);
    await r.navigate({ kind: 'module-new', projectId: 'ab12', moduleType: 'ce-matrix' });
    assertEqual(h.deps.stateManager._phases.analyze.length, 1);
    const newId = h.deps.stateManager._phases.analyze[0].instanceId;
    assertEqual(h.fakeWin.location.hash, `#/project/ab12/module/${newId}`);
    assertEqual(h.fakeWin._last, 'replace');           // redirect must not push history
  });

  test('navigate(module-new): a target phase creates the instance there', async () => {
    const h = harness();
    h.deps.moduleRegistry.get = (id) => (id === 'todo'
      ? { id: 'todo', phase: 'define', cycles: { dmaic: { phase: 'define', allowedPhases: ['define', 'analyze'] } } } : undefined);
    h.deps.stateManager._phases.define = [];
    h.deps.stateManager._phases.analyze = [];
    const r = new Router(h.deps);
    await r.navigate({ kind: 'module-new', projectId: 'ab12', moduleType: 'todo', phaseId: 'analyze' });
    assertEqual(h.deps.stateManager._phases.define.length, 0);
    assertEqual(h.deps.stateManager._phases.analyze.length, 1);
  });

  test('navigate(module-new): a phase the module is not allowed in → notice, nothing created', async () => {
    const h = harness();
    h.deps.moduleRegistry.get = (id) => (id === 'sipoc'
      ? { id: 'sipoc', phase: 'define', cycles: { dmaic: { phase: 'define' } } } : undefined);
    h.deps.stateManager._phases.analyze = [];
    const { r, notices } = routerWithNotices(h);
    await r.navigate({ kind: 'module-new', projectId: 'ab12', moduleType: 'sipoc', phaseId: 'analyze' });
    assertEqual(h.deps.stateManager._phases.analyze.length, 0);
    assertEqual(notices.length, 1);
    assertTrue(notices[0].msg.startsWith('phases.wrongPhase'), notices[0].msg);
    assertEqual(h.fakeWin.location.hash, '#/project/ab12');
  });

  test('navigate(module-new): unknown type → project landing (replace)', async () => {
    const h = harness();
    h.deps.moduleRegistry.get = () => undefined;
    const r = new Router(h.deps);
    await r.navigate({ kind: 'module-new', projectId: 'ab12', moduleType: 'bogus' });
    assertEqual(h.fakeWin.location.hash, '#/project/ab12');
    assertEqual(h.fakeWin._last, 'replace');
  });

  test('navigate(module-new): vorhandenes Singleton → project landing, keine zweite Instanz', async () => {
    const h = harness();
    h.deps.moduleRegistry.get = (id) => (id === 'sipoc'
      ? { id: 'sipoc', singleton: true, phase: 'define', cycles: { dmaic: { phase: 'define' } } } : undefined);
    const r = new Router(h.deps);
    await r.navigate({ kind: 'module-new', projectId: 'ab12', moduleType: 'sipoc' });
    assertEqual(h.deps.stateManager._phases.define.length, 1);
    assertEqual(h.fakeWin.location.hash, '#/project/ab12');
    assertEqual(h.fakeWin._last, 'replace');
  });

  test('navigate(module-new): abgeschlossenes Projekt → project landing, nichts angelegt', async () => {
    const h = harness();
    h.deps.stateManager.isCompleted = () => true;
    h.deps.moduleRegistry.get = (id) => (id === 'ce-matrix'
      ? { id: 'ce-matrix', phase: 'analyze', cycles: { dmaic: { phase: 'analyze' } } } : undefined);
    h.deps.stateManager._phases.analyze = [];
    const r = new Router(h.deps);
    await r.navigate({ kind: 'module-new', projectId: 'ab12', moduleType: 'ce-matrix' });
    assertEqual(h.deps.stateManager._phases.analyze.length, 0);
    assertEqual(h.fakeWin.location.hash, '#/project/ab12');
    assertEqual(h.fakeWin._last, 'replace');
  });

  /** Router with a recording notify and a key-echo i18n. */
  function routerWithNotices(h) {
    const notices = [];
    const r = new Router(h.deps);
    r.setActionVerbs(new Map(), { open() {}, close() {} },
      (msg, level) => notices.push({ msg, level }),
      { t: (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key) });
    return { r, notices };
  }

  test('navigate(module-new): completed project → read-only notice', async () => {
    const h = harness();
    h.deps.stateManager.isCompleted = () => true;
    h.deps.moduleRegistry.get = (id) => (id === 'ce-matrix'
      ? { id: 'ce-matrix', phase: 'analyze', cycles: { dmaic: { phase: 'analyze' } } } : undefined);
    h.deps.stateManager._phases.analyze = [];
    const { r, notices } = routerWithNotices(h);
    await r.navigate({ kind: 'module-new', projectId: 'ab12', moduleType: 'ce-matrix' });
    assertEqual(notices.length, 1);
    assertEqual(notices[0].msg, 'app.projectReadOnly');
    assertEqual(notices[0].level, 'info');
  });

  test('navigate(module-new): existing singleton → singleton notice, not silence', async () => {
    const h = harness();
    h.deps.moduleRegistry.get = (id) => (id === 'sipoc'
      ? { id: 'sipoc', singleton: true, phase: 'define', cycles: { dmaic: { phase: 'define' } } } : undefined);
    const { r, notices } = routerWithNotices(h);
    await r.navigate({ kind: 'module-new', projectId: 'ab12', moduleType: 'sipoc' });
    assertEqual(h.deps.stateManager._phases.define.length, 1);
    assertEqual(notices.length, 1);
    assertEqual(notices[0].msg, 'phases.singletonExists {"name":"modules.sipoc.name"}');
    assertEqual(notices[0].level, 'info');
    assertEqual(h.fakeWin.location.hash, '#/project/ab12');
  });

  test('navigate(module-new): an unexpected error is no refusal — no notice, lands on the project, rethrows', async () => {
    const h = harness();
    h.deps.moduleRegistry.get = (id) => (id === 'ce-matrix'
      ? { id: 'ce-matrix', phase: 'analyze', cycles: { dmaic: { phase: 'analyze' } } } : undefined);
    h.deps.stateManager._phases.analyze = [];
    h.deps.stateManager.set = () => { throw new Error('storage broke'); };
    const { r, notices } = routerWithNotices(h);
    const origError = console.error;
    const logged = [];
    console.error = (...args) => logged.push(args);
    let thrown = null;
    try {
      await r.navigate({ kind: 'module-new', projectId: 'ab12', moduleType: 'ce-matrix' });
    } catch (err) {
      thrown = err;
    } finally {
      console.error = origError;
    }
    assertEqual(thrown?.message, 'storage broke');
    assertEqual(notices.length, 0);
    assertEqual(logged.length, 1);
    assertEqual(h.fakeWin.location.hash, '#/project/ab12');
    assertEqual(h.fakeWin._last, 'replace');
  });

  test('_hideAllPages: navigate(phase) hides open page overlays', async () => {
    const h = harness();
    // Open the settings page first
    h.deps.pages.get('settings').shown = true;
    const r = new Router(h.deps);
    await r.navigate({ kind: 'phase', projectId: 'ab12', phaseId: 'define' });
    // The settings page must have been hidden
    assertEqual(h.deps.pages.get('settings').shown, false);
  });

  test('navigate(phase): forwards (replace) to the first module when the phase has one', async () => {
    const h = harness();
    h.deps.stateManager._phases.measure = [{ instanceId: 'm1', moduleId: 'process-capability' }];
    const r = new Router(h.deps);
    await r.navigate({ kind: 'phase', projectId: 'ab12', phaseId: 'measure' });
    assertEqual(h.getActivePhase(), 'measure');                 // phase still selected
    assertEqual(h.fakeWin.location.hash, '#/project/ab12/module/m1');
    assertEqual(h.fakeWin._last, 'replace');
  });

  test('navigate(phase): forwards to the module the workspace selected, even while it still mounts', async () => {
    const h = harness();
    h.deps.stateManager._phases.measure = [
      { instanceId: 'm1', moduleId: 'sipoc' }, { instanceId: 'm2', moduleId: 'sipoc' },
    ];
    // selectPhase makes the workspace reopen m2 (remembered); its instance is
    // not mounted yet, so getActiveModuleInfo() still answers null.
    let selected = null;
    h.deps.dmaicTiles.selectPhase = (p) => { if (p === 'measure') selected = 'm2'; };
    h.deps.workspace.getActiveInstanceId = () => selected;
    const r = new Router(h.deps);
    await r.navigate({ kind: 'phase', projectId: 'ab12', phaseId: 'measure' });
    assertEqual(h.fakeWin.location.hash, '#/project/ab12/module/m2');
  });

  test('navigate(phase): empty phase stays on the phase URL (no forward)', async () => {
    const h = harness();
    h.deps.stateManager._phases.measure = [];
    const r = new Router(h.deps);
    await r.navigate({ kind: 'phase', projectId: 'ab12', phaseId: 'measure' });
    assertEqual(h.fakeWin.location.hash, '#/project/ab12/phase/measure');
  });

  test('navigate(module-new): always creates a NEW instance even when one of the type exists', async () => {
    const h = harness();
    h.deps.moduleRegistry.get = (id) => (id === 'sipoc' ? { phase: 'define', cycles: { dmaic: { phase: 'define' } } } : undefined);
    // seed an existing sipoc instance
    h.deps.stateManager._phases.define = [{ instanceId: 'old', moduleId: 'sipoc' }];
    const r = new Router(h.deps);
    await r.navigate({ kind: 'module-new', projectId: 'ab12', moduleType: 'sipoc' });
    // a second sipoc instance must now exist (2 total), and the hash points at the NEW one
    assertEqual(h.deps.stateManager._phases.define.length, 2);
    const ids = h.deps.stateManager._phases.define.map(i => i.instanceId);
    const newId = ids.find(id => id !== 'old');
    assertEqual(h.fakeWin.location.hash, `#/project/ab12/module/${newId}`);
    assertEqual(h.fakeWin._last, 'replace');
  });
});

suite('Router: a module brings another instance to the front', () => {
  async function started() {
    const h = harness('#/project/p1/module/i1');
    h.deps.stateManager._phases.measure = [{ instanceId: 'ws', moduleId: 'worksheet' }];
    h.deps.stateManager.getActiveProjectId = () => 'p1';
    await new Router(h.deps).start();
    return h;
  }

  test('the hash follows, as a new history entry', async () => {
    const h = await started();
    h.request('ws');
    assertEqual(h.fakeWin.location.hash, '#/project/p1/module/ws');
    assertEqual(h.fakeWin._last, 'push');
  });

  test('reports of the workspace, the shown module and unknown instances leave it alone', async () => {
    const h = await started();
    h.request('ws', 'workspace');
    h.request('i1');
    h.request('gone');
    assertEqual(h.fakeWin.location.hash, '#/project/p1/module/i1');
    assertEqual(h.fakeWin._last, null);
  });
});
