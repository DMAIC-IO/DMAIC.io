/**
 * Resampling: das Viewmodel im Browser (viewmodel/viewmodel.js) mit dem
 * echten Modul, einem Fake-stateManager mit Arbeitsblatt und einem
 * steuerbaren Runner (`mod.runnerFactory`). Prüft Sperre, Fortschritt über
 * zwei Teil-Läufe, Veraltet-Anzeige, Abbruch, Fehlertext und die Lesefläche.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual, fakeChartManager } from '../test-utils.js';
import Alpine from '../../vendor/alpinejs/csp.js';
import mod from '../../js/modules/resampling/viewmodel/viewmodel.js';
import { installWorksheetRevisions } from '../../js/core/worksheet-data.js';
import { registerAsyncTaskDirectives } from '../../js/core/async-task-directives.js';
import { registerFieldDirective } from '../../js/core/field-directive.js';
import { withStoredWorksheetReader } from '../helpers/worksheet-reader.js';
import { createApiRuntime } from '../../js/core/api/api-runtime.js';
import { API_REGISTRY } from '../../js/core/api/api-registry.generated.js';
import { createInlineRunner } from '../../js/engines/resampling-runner.js';
import descriptor from '../../js/modules/resampling/module.js';
import { liveInstances } from '../helpers/live-instances.js';

const ID = 'resampling';
const TPL_KEY = `js/modules/${ID}/resources/view.html`;
const I18N = { t: (k) => k, tf: () => (k) => k, getLanguage: () => 'de' };

const A = [10.1, 10.4, 9.8, 10.2, 10.0, 10.3];
const B = [12.9, 13.2, 12.7, 13.0, 12.8, 13.4];

const sheetWith = (...cols) => ({
  sheets: [{
    id: 's1',
    state: { rowCount: Math.max(0, ...cols.map((v) => v.length)), columns: cols.map((values, i) => ({ id: `c${i}`, name: `Spalte ${i}`, shortName: `S${i}`, values })) },
  }],
});
const ref = (i) => ({ instanceId: 'ws1', sheetId: 's1', columnId: `c${i}` });

const flush = () => new Promise((r) => setTimeout(r, 0));
const mounted = [];

/** Offene Teil-Läufe des Fake-Runners: Job, Fortschritt, Auflösen, Abweisen. */
const calls = [];

/** Ergebnis der Engine je Job-Art, so knapp wie `summarize` es braucht. */
function engineResult(kind) {
  if (kind.startsWith('bootstrap')) {
    return {
      estimate: 1.5, se: 0.2, bias: 0.01,
      ci: { percentile: [1.1, 1.9], bca: [1.1, 1.9], bcaFallback: false },
      replicates: [1.2, 1.4, 1.5, 1.6, 1.8],
    };
  }
  return { test: { observed: 2.8, pValue: 0.002, exact: false, permutations: 10000, distribution: [-1, -0.5, 0, 0.5, 1] } };
}

mod.runnerFactory = () => ({
  run: (job, { signal, onProgress }) => new Promise((resolve, reject) => {
    const call = { job, onProgress, resolve: () => resolve(engineResult(job.kind)), reject };
    calls.push(call);
    signal.addEventListener('abort', () => reject(new DOMException('Resampling aborted', 'AbortError')));
  }),
});

function ensureTemplate() {
  registerFieldDirective(Alpine, { i18n: I18N });
  if (!Alpine.version) { registerAsyncTaskDirectives(Alpine, { i18n: I18N }); Alpine.start(); }
  else registerAsyncTaskDirectives(Alpine, { i18n: I18N });
  if (document.querySelector(`template[data-tpl="${TPL_KEY}"]`)) return;
  // Schlankes Gerüst mit dem Namen und den Task-Bindungen der echten Vorlage
  const tpl = document.createElement('template');
  tpl.setAttribute('data-tpl', TPL_KEY);
  tpl.innerHTML = '<div x-data="resampling">'
    + '<div x-async-task="compute">'
    + '<button type="button" class="rs-start" x-async-task-start></button>'
    + '<progress class="rs-progress" x-async-task-progress></progress>'
    + '<p class="rs-error" x-async-task-error></p>'
    + '</div><input class="field" data-ref="confidence" x-field="model.confidence"></div>';
  document.body.append(tpl);
}

/**
 * Modul mit Fake-Diensten einhängen.
 * @param {object|null} model gespeicherter Zustand der Instanz
 * @param {Record<string, any>} [sheets] Modulzustände weiterer Instanzen
 */
async function mount(model, sheets = {}) {
  ensureTemplate();
  while (mounted.length) mounted.pop().remove();
  calls.length = 0;
  const states = { 'rs-1': model, ...sheets };
  const saved = [];
  const phases = {
    data: Object.keys(sheets).map((instanceId) => ({ instanceId, moduleId: 'worksheet' })),
    analyze: [{ instanceId: 'rs-1', moduleId: ID }],
  };
  const handlers = [];
  const bus = {
    on: (name, fn) => handlers.push([name, fn]),
    off: (name, fn) => { const i = handlers.findIndex(([n, f]) => n === name && f === fn); if (i >= 0) handlers.splice(i, 1); },
    emit: (name, payload) => { for (const [n, f] of [...handlers]) if (n === name) f(payload); },
  };
  installWorksheetRevisions(bus);
  const context = {
    instanceId: 'rs-1',
    stateManager: withStoredWorksheetReader({
      getModuleState: (id) => states[id] ?? null,
      setModuleState(id, state) { states[id] = structuredClone(state); saved.push(states[id]); },
      getActiveProjectId: () => 'p-1',
      getProjectEpoch: () => 1,
      getModuleRevision: (id) => JSON.stringify(states[id]),
      saveNow: () => {},
      flushNow: async () => {},
      getProjectCycle: () => 'dmaic',
      get: (path) => path === 'phases' ? phases : phases[path.slice(7)],
    }),
    i18n: I18N,
    eventBus: bus,
    chartManager: fakeChartManager(),
    notify: () => {},
    dialog: { confirm: async () => true },
    theme: 'light',
    language: 'de',
  };
  const container = document.createElement('div');
  document.body.append(container);
  mounted.push(container);
  await mod.init(container, context);
  await flush();
  return { container, vm: () => Alpine.$data(container.querySelector('[x-data]')), stateManager: context.stateManager, saved };
}

const twoSamples = () => ({ mode: 'two', statisticId: 'mean', colRef1: ref(0), colRef2: ref(1) });

/** Lauf starten und beide Teil-Läufe zu Ende bringen. */
async function runToEnd(vm) {
  const done = vm()._asyncTaskHost.start('compute');
  await flush();
  calls.shift().resolve(); await flush();
  calls.shift().resolve(); await flush();
  return done;
}

function scopedResamplingClient({ stateManager, vm }, scope) {
  const runtime = createApiRuntime({
    stateManager,
    registry: API_REGISTRY,
    moduleRegistry: { get: () => descriptor, getAll: () => [descriptor], getActiveCycle: () => 'dmaic', loadModule: async () => mod },
    i18n: { ...I18N, exists: () => false, t: (key, values) => values ? `${key}: ${JSON.stringify(values)}` : key },
    instances: liveInstances(() => vm()),
    host: {
      isCompleted: () => false,
      isMounted: () => true,
      getViewmodel: async () => vm(),
      async settle() { stateManager.setModuleState('rs-1', mod.getState()); },
      applyLiveState: (_id, state) => mod.applyRemoteState(state),
      historyBegin: () => mod.historyBegin(),
      historyEnd: () => mod.historyEnd(),
    },
  });
  return runtime.createLocalApiClient({ projectId: 'p-1', ...scope });
}

suite('resampling: Viewmodel im Browser', () => {
  for (const boundary of ['Stop', 'consent revocation']) {
    test(`scoped ${boundary} cancels running Resampling without overwriting user input or clearing Undo`, async () => {
      const fixture = await mount({ ...twoSamples(), B: 1000 }, { ws1: sheetWith(A, B) });
      const { stateManager, vm, saved } = fixture;
      const controller = new AbortController();
      let authorized = true;
      const client = scopedResamplingClient(fixture, { signal: controller.signal, authorized: () => authorized });
      const read = { op: 'instance.call', instance: 'rs-1', method: 'read' };
      const compute = { ...read, method: 'compute', args: [{}] };
      let out = await client.interact(read);
      assertEqual(out.ok, true, JSON.stringify(out));
      out = await client.interact({ op: 'instance.set', instance: 'rs-1', values: { B: 2000 } });
      assertEqual(out.ok, true, JSON.stringify(out));
      await flush();
      assertEqual(vm().model.B, 2000);
      assertEqual(mod.historyCan('undo'), true);

      const entered = Promise.withResolvers();
      const release = Promise.withResolvers();
      const originalRunner = mod.runnerFactory;
      // Real Resampling engine and registered task, held at its normal yield
      // boundary until after the user edits and the scope aborts.
      mod.runnerFactory = () => createInlineRunner({ chunkSize: 1, yieldToEventLoop() {
        entered.resolve();
        return release.promise;
      } });
      try {
        const pending = client.interact(compute);
        await Promise.race([entered.promise, pending.then(result => {
          throw new Error(`Compute finished before entering the engine: ${JSON.stringify(result)}`);
        })]);
        assertEqual(vm().asyncTasks.compute.running, true);
        if (boundary === 'Stop') vm().model.seed = 73; // While the worker is in flight.
        else authorized = false;
        // The private runner signals on both Stop and failed authorization.
        controller.abort();
        if (boundary === 'consent revocation') vm().model.seed = 73;
        const runningAfterAbort = vm().asyncTasks.compute.running;
        await flush();
        release.resolve();
        assertEqual((await pending).error, 'consent_denied');
        await flush();
        assertEqual(vm().model.seed, 73, 'the journal must not restore the older Seed');
        assertEqual(stateManager.getModuleState('rs-1').seed, 73, 'the edited Seed stays saved');
        assertEqual(runningAfterAbort, false, 'the scoped task stops before the engine gate is released');
        assertEqual(vm().model.result, null);
        assertEqual(saved.some(state => state?.result != null), false, 'the late result never persists');
        assertEqual(mod.historyStep('undo'), true);
        assertEqual(vm().model.seed, 42);
        assertEqual(vm().model.B, 2000, 'the preceding AI edit is a separate Undo step');
        assertEqual(mod.historyStep('undo'), true);
        assertEqual(vm().model.B, 1000);
      } finally {
        release.resolve();
        mod.runnerFactory = originalRunner;
      }
    });
  }

  test('ohne Spalten: Start gesperrt, Grund im Titel, kein Hinweis', async () => {
    const { container, vm } = await mount(null);
    const start = /** @type {HTMLButtonElement} */ (container.querySelector('.rs-start'));
    assertTrue(start.disabled, 'Start gesperrt');
    assertEqual(start.title, 'errMinValues');
    assertEqual(vm().validationText, 'errMinValues');
    assertEqual(vm().showValidation, false);
    assertEqual(vm().hasResult, false);
    assertEqual(vm().resultView, null);
  });

  test('Lauf über zwei Teil-Läufe: Fortschritt, Ergebnis im Model, nicht veraltet', async () => {
    const { container, vm } = await mount(twoSamples(), { ws1: sheetWith(A, B) });
    assertEqual(vm().validation, null);
    assertEqual(/** @type {HTMLButtonElement} */ (container.querySelector('.rs-start')).disabled, false);
    const done = vm()._asyncTaskHost.start('compute');
    await flush();
    assertEqual(calls.length, 1);
    assertEqual(calls[0].job.kind, 'bootstrapTwo');
    calls[0].onProgress(5, 10);
    assertEqual(vm()._asyncTasks.compute.progress, 0.25);
    calls.shift().resolve(); await flush();
    assertEqual(calls[0].job.kind, 'permutationTwo');
    calls.shift().resolve(); await flush();
    assertEqual((await done).status, 'done');
    assertTrue(vm().model.result !== null, 'Ergebnis gespeichert');
    assertEqual(vm().model.result.labels.join(','), 'Spalte 0,Spalte 1');
    assertEqual(vm().model.result.inputsHash, vm().inputsHash);
    assertEqual(vm().stale, false);
    assertEqual(vm().hasResult, true);
    assertTrue(vm().resultView !== null, 'Ergebnisansicht');
    assertTrue(vm().bootChart !== null && vm().permChart !== null, 'beide Diagramme');
  });

  test('de: Feld liest Komma und zeigt Ergebnis mit Dezimalkomma, kein Zahlenspinner', async () => {
    const { container, vm } = await mount(twoSamples(), { ws1: sheetWith(A, B) });
    const conf = /** @type {HTMLInputElement} */ (container.querySelector('input[data-ref="confidence"]'));
    assertEqual(conf.type, 'text');
    assertEqual(conf.value, '0,95');
    conf.value = '0,9';
    conf.dispatchEvent(new Event('change', { bubbles: true }));
    await flush();
    assertEqual(vm().model.confidence, 0.9);
    assertEqual(conf.value, '0,9');
    await runToEnd(vm);
    assertTrue(/^-?\d+,\d{4}$/.test(vm().resultView.estimate), `Schätzwert mit Komma: ${vm().resultView.estimate}`);
    assertTrue(vm().resultView.interval.startsWith('[') && vm().resultView.interval.includes(','), 'Intervall mit Komma');
  });

  test('Tabellenexport: Ergebniszeile mit Rohwerten, Intervall in zwei Spalten, ohne Ergebnis null', async () => {
    const { vm } = await mount(twoSamples(), { ws1: sheetWith(A, B) });
    assertEqual(vm().resultTableExport(), null);
    await runToEnd(vm);
    const t = vm().t;
    const lo = `${t('common.tableExport.ciLow')} (${t('ciBca')})`;
    const hi = `${t('common.tableExport.ciHigh')} (${t('ciBca')})`;
    const two = JSON.parse(JSON.stringify(vm().resultTableExport()));
    assertEqual(two.title, t('sectionResult'));
    assertDeepEqual(two.columns, [
      { key: 'estimate', label: t('estimate'), type: 'numeric' }, { key: 'se', label: t('se'), type: 'numeric' }, { key: 'bias', label: t('bias'), type: 'numeric' },
      { key: 'bcaCiLow', label: lo, type: 'numeric' }, { key: 'bcaCiHigh', label: hi, type: 'numeric' },
      { key: 'observed', label: t('observedT'), type: 'numeric' }, { key: 'p', label: t('pValue'), type: 'numeric' },
      { key: 'method', label: t('pMethod'), type: 'text' }, { key: 'permutations', label: t('permutations'), type: 'numeric' },
      { key: 'note', label: t('common.tableExport.note'), type: 'text' },
    ]);
    const boot = vm().model.result.boot;
    assertDeepEqual(two.rows, [[boot.estimate, boot.se, boot.bias, boot.ci.bca[0], boot.ci.bca[1], 2.8, 0.002, t('monteCarlo'), 10000, null]]);

    const one = await mount({ mode: 'one', statisticId: 'mean', colRef1: ref(0), target: '1' }, { ws1: sheetWith(A) });
    const done = one.vm()._asyncTaskHost.start('compute');
    await flush();
    calls.shift().resolve(); await flush();
    await done;
    const single = JSON.parse(JSON.stringify(one.vm().resultTableExport()));
    assertDeepEqual(single.columns.map((c) => c.label), [t('estimate'), t('se'), t('bias'), lo, hi, t('decision'), t('common.tableExport.note')]);
    assertEqual(single.rows[0][5], t('decisionReject'));
    assertEqual(typeof single.rows[0][0], 'number');

    const html = await (await fetch(new URL('../../js/modules/resampling/resources/view.html', import.meta.url))).text();
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    // Die Tabelle liegt in einem x-if-Template: verschachtelte Templates mit durchsuchen.
    const find = (root, sel) => root.querySelector(sel) ?? [...root.querySelectorAll('template')].map((x) => find(x.content, sel)).find(Boolean) ?? null;
    const host = find(tpl.content, '[x-table-export="resultTableExport"]');
    assertTrue(host !== null && host.querySelector('table[data-ref="result-table"]') !== null, 'Ergebnistabelle ohne x-table-export');
  });

  test('Eingabe ändern: veraltet, Ergebnis bleibt', async () => {
    const { vm } = await mount(twoSamples(), { ws1: sheetWith(A, B) });
    await runToEnd(vm);
    const before = vm().model.result;
    vm().model.B = 2000;
    await flush();
    assertEqual(vm().stale, true);
    assertEqual(vm().showStale, true);
    assertEqual(vm().model.result.inputsHash, before.inputsHash);
  });

  test('Abbruch mitten im Lauf: altes Ergebnis bleibt, keine Fehleranzeige', async () => {
    const { container, vm } = await mount(twoSamples(), { ws1: sheetWith(A, B) });
    await runToEnd(vm);
    const hash = vm().model.result.inputsHash;
    vm().model.seed = 7;
    await flush();
    const done = vm()._asyncTaskHost.start('compute');
    await flush();
    calls.shift().resolve(); await flush();
    assertEqual(calls[0].job.kind, 'permutationTwo', 'der zweite Teil-Lauf läuft');
    vm()._asyncTaskHost.cancel('compute');
    assertEqual((await done).status, 'cancelled');
    await flush();
    assertEqual(vm().model.result.inputsHash, hash);
    assertEqual(vm()._asyncTasks.compute.error, null);
    assertTrue(/** @type {HTMLElement} */ (container.querySelector('.rs-error')).hidden, 'Fehlerzeile verborgen');
  });

  test('Abbruch nach dem letzten Teil-Lauf: Ergebnis bleibt unverändert, Status cancelled', async () => {
    const { vm } = await mount(twoSamples(), { ws1: sheetWith(A, B) });
    await runToEnd(vm);
    const before = vm().model.result;
    vm().model.seed = 9;
    await flush();
    const done = vm()._asyncTaskHost.start('compute');
    await flush();
    calls.shift().resolve(); await flush();
    // Letzter Teil-Lauf löst auf und der Abbruch kommt vor der Fortsetzung von run.
    calls.shift().resolve();
    vm()._asyncTaskHost.cancel('compute');
    assertEqual((await done).status, 'cancelled');
    await flush();
    assertEqual(vm().model.result, before);
  });

  test('Fehlercode der Engine: Fehlerzeile nennt den Text', async () => {
    const { container, vm } = await mount(twoSamples(), { ws1: sheetWith(A, B) });
    const done = vm()._asyncTaskHost.start('compute');
    await flush();
    calls.shift().reject(Object.assign(new Error('zu wenig'), { code: 'insufficient-data' }));
    assertEqual((await done).status, 'failed');
    await flush();
    assertEqual(container.querySelector('.rs-error').textContent, 'errMinValues');
    assertEqual(vm().model.result, null);
  });

  test('read() enthält decision und asyncTasks.compute', async () => {
    const { vm } = await mount({ mode: 'one', statisticId: 'mean', colRef1: ref(0), target: '1' }, { ws1: sheetWith(A) });
    const done = vm()._asyncTaskHost.start('compute');
    await flush();
    calls.shift().resolve(); await flush();
    await done;
    const r = vm().read();
    assertEqual(r.decision, 'reject');
    assertEqual(vm().decisionText, 'decisionReject');
    assertEqual(vm().showDecision, true);
    assertTrue(r.result !== null, 'result in read()');
    assertEqual(r.asyncTasks.compute.running, false);
    assertEqual(r.asyncTasks.compute.error, null);
  });
  test('view: nie null, trägt jeden Schlüssel, den die Vorlage liest', async () => {
    const { vm } = await mount(null);
    assertEqual(vm().resultView, null);
    const html = await (await fetch(new URL('../../js/modules/resampling/resources/view.html', import.meta.url))).text();
    const keys = [...new Set([...html.matchAll(/\bview\.(\w+)/g)].map((m) => m[1]))];
    assertTrue(keys.length >= 8, 'Vorlage liest Schlüssel von view');
    assertTrue(vm().view !== null && vm().view !== undefined, 'view vorhanden');
    for (const k of keys) assertTrue(k in vm().view, `view.${k} vorhanden`);
    assertEqual(vm().view.hasBoot, false);
    assertEqual(vm().view.groups.length, 0);
  });

  test('view: nach geleertem Ergebnis bleibt die Ansicht lesbar, Ergebnisblock weg', async () => {
    const { vm } = await mount(twoSamples(), { ws1: sheetWith(A, B) });
    await runToEnd(vm);
    assertEqual(vm().hasResult, true);
    assertEqual(vm().view.hasBoot, true);
    vm().model.result = null;
    await flush();
    assertEqual(vm().hasResult, false);
    assertEqual(vm().view.hasBoot, false);
    assertEqual(vm().view.test, null);
  });
});
