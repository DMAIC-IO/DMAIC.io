/**
 * Tests for core/api/api-runtime.js — the consent gate, the batch
 * semantics (abort on first runtime error, return partials) and the seven
 * ops.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../../test-utils.js';
import { createApiRuntime } from '../../../js/core/api/api-runtime.js';
import { CONTRACT_VERSION, ERRORS, OPS } from '../../../js/core/api/api-contract.js';
import { createRevisionTracker } from '../../../js/core/api/api-revisions.js';
import { buildInstanceList } from '../../../js/core/api/api-catalog.js';
import { schemaApiEntry } from '../../../js/core/api/api-schema.js';
import { createInstances } from '../../../js/core/instances.js';
import { createProjectMerge } from '../../../js/core/project-merge/coordinator.js';
import { uid } from '../../../js/core/uid.js';
import { liveInstances } from '../../helpers/live-instances.js';
import { command, defineModel, text, number } from '../../../js/core/model.js';
import { initialModel } from '../../../js/core/initial-model.js';
import { StateManager } from '../../../js/core/state-manager.js';
import { Doc, makeRevisionedInstances, targetModule } from '../../helpers/instances-setup.js';
import { createApiHost } from '../../../js/ui/api-host.js';
import { NO_SOURCE } from '../../../js/core/source-reader.js';

const DEFS = [
  { id: 'worksheet', phase: 'data' },
  { id: 'five-why', phase: 'define', cycles: { dmaic: { phase: 'define' } } },
  { id: 'sipoc', phase: 'define', cycles: { dmaic: { phase: 'define' } } },
];

const REGISTRY = {
  worksheet: { available: true, 
               actions: { read: { params: [], returns: 'object', help: 'liest' },
                          importCsv: { params: [{ name: 'csv', type: 'string', optional: false, help: '' }],
                                       returns: 'boolean', help: '' } },
               fields: {} },
  'five-why': { available: false, actions: {}, fields: {} },
  sipoc:      { available: false, actions: {}, fields: {} },
};

/** five-why als freigegebenes Modul mit Ansichtsfeldern. */
const releasedFiveWhy = (viewFields) => ({
  available: true, 
  actions: { read: { params: [], returns: 'object', help: 'liest' } },
  fields: {}, viewFields,
});

const I18N = {
  getLanguage: () => 'de',
  exists: () => false,
  t: (key, params) => (params ? `${key}|${Object.values(params).join(',')}` : key),
};

/**
 * Ein Merker, für den der API-Client schon alles gelesen hat — für Runtimes mit
 * eigenem Fake-`stateManager` ohne Revisionen, die anderes prüfen als Lesen
 * vor Schreiben.
 */
function alreadyReadEverything() {
  return {
    markInstance() {}, markStructure() {}, forgetInstance() {},
    isInstanceCurrent: () => true, isStructureCurrent: () => true,
  };
}

/** Yield the event loop a few times — enough for an unserialized interleave. */
async function tick(times = 3) {
  for (let i = 0; i < times; i++) await Promise.resolve();
}

/** A runtime with every port faked; `log` records the side effects in order. */
function makeRuntime({ denied = false, viewmodel = null, completed = false, slowAdd = false,
                      getHelp = async () => null, stateManager: stateManagerOverrides,
                      registry: registryOverrides, primed = true, instances = [], defaultRevisions = false,
                      onSettle = () => {}, instancesService, isMounted = () => true,
                      displayed = () => false, notifyThrows = false, historyThrows = false, loadModule } = {}) {
  const notified = [];
  const log = [];
  const settles = [];
  const phases = { data: [...instances], define: [{ instanceId: 'fw-1', moduleId: 'five-why', order: 0 }], extras: [] };
  // Revisionen wie im echten stateManager, nur von Hand gedreht: ein Test
  // simuliert eine fremde Änderung mit `revs.set(id, …)`; eigene Schreib-
  // zugriffe drehen die Revision in der Viewmodel-Methode selbst.
  const revs = new Map();
  let structureRev = 1;
  // Modulzustände wie im Cache des echten stateManager — das Journal hält
  // sie vor dem ersten Schreiben fest und spielt sie bei der Rücknahme zurück.
  const moduleStates = new Map();
  const live = [];
  // Verlaufsgruppen am Host, mit der Rücknahme in derselben Reihenfolge.
  const history = [];
  const stateManager = {
    getActiveProjectId: () => 'p-1',
    getProjectCycle: () => 'dmaic',
    get: (path) => (path === 'phases' ? phases : path.startsWith('phases.') ? phases[path.slice(7)] : undefined),
    set: (path, value) => {
      if (path === 'phases') {
        for (const key of Object.keys(phases)) delete phases[key];
        Object.assign(phases, value);
      } else {
        phases[path.slice(7)] = value;
      }
    },
    getModuleState: (id) => moduleStates.get(id) ?? null,
    setModuleState: (id, value) => { moduleStates.set(id, structuredClone(value)); },
    removeModuleState: (id) => { moduleStates.delete(id); },
    getModuleRevision: (id) => revs.get(id),
    getStructureRevision: () => structureRev,
    saveNow: () => {},
    flushNow: async () => {},
    // Tests that need to observe the flush (`ok: true` heißt
    // „angewandt und gespeichert") override just `flushNow` here instead of
    // rebuilding the whole fake host/registry wiring.
    ...stateManagerOverrides,
  };
  const revisions = createRevisionTracker(stateManager);
  if (primed) {
    // Die Bestandsfälle prüfen anderes als Lesen vor Schreiben: sie starten
    // mit einem API-Client, der Struktur und jede Instanz schon gelesen hat.
    revisions.markStructure();
    for (const { id } of buildInstanceList({ stateManager, i18n: I18N })) revisions.markInstance(id);
  }
  const runtime = createApiRuntime({
    stateManager,
    moduleRegistry: { getAll: () => DEFS, get: (id) => DEFS.find(d => d.id === id), getActiveCycle: () => 'dmaic', loadModule },
    i18n: I18N,
    registry: { ...REGISTRY, ...registryOverrides },
    revisions: defaultRevisions ? undefined : revisions,
    getHelp,
    appVersion: '1.2.3',
    // Reads and model writes reach the fake viewmodel through the service, as in the app.
    instances: instancesService ?? liveInstances((id) => { log.push(`vm:${id}`); return typeof viewmodel === 'function' ? viewmodel(id) : viewmodel; }),
    consent: {
      ensure: async () => {
        log.push('consent');
        return (typeof denied === 'function' ? denied() : denied) ? { ok: false, error: 'consent_denied', message: 'denied' } : { ok: true };
      },
    },
    host: {
      isCompleted: () => completed,
      getCurrentView: () => ({ instanceId: 'fw-1', module: 'five-why', phase: 'define' }),
      openInstance: async (id) => { log.push(`open:${id}`); return { instanceId: id, module: 'five-why', phase: 'define' }; },
      getViewmodel: async (id) => {
        log.push(`vm:${id}`);
        return typeof viewmodel === 'function' ? viewmodel(id) : viewmodel;
      },
      addInstance: async (moduleId, phase, { silent = false } = {}) => {
        log.push(`add-start:${moduleId}:${phase ?? '-'}`);
        if (silent) log.push(`add-silent:${moduleId}`);
        // Ein echter Host ist nicht atomar (router.navigate, IndexedDB).
        // Der künstliche Aufschub macht ein Verschränken zweier Stapel
        // sichtbar — siehe die Serialisierungs-Suite.
        if (slowAdd) await tick();
        const target = phase ?? (moduleId === 'worksheet' ? 'data' : 'define');
        const instanceId = `${moduleId}-new`;
        phases[target] = [...(phases[target] ?? []), { instanceId, moduleId, order: 0 }];
        log.push(`add-end:${moduleId}`);
        structureRev += 1;
        return { instanceId, module: moduleId, phase: target };
      },
      duplicateInstance: async (id) => {
        log.push(`duplicate:${id}`);
        const phase = Object.keys(phases).find((p) => phases[p].some((r) => r.instanceId === id));
        const source = phases[phase].find((r) => r.instanceId === id);
        const instanceId = `${id}-copy`;
        phases[phase] = [...phases[phase], { instanceId, moduleId: source.moduleId, order: 0 }];
        structureRev += 1;
        return { instanceId, module: source.moduleId, phase, source: id };
      },
      // Entfernt nicht aus `phases` (siehe „nach module.remove ist die Instanz vergessen").
      removeInstance: async (id) => { log.push(`remove:${id}`); structureRev += 1; return true; },
      restoreInstance: async (entry) => {
        log.push(`restore:${entry.instanceId}`);
        phases[entry.phase] = [...(phases[entry.phase] ?? []),
          entry.record ?? { instanceId: entry.instanceId, moduleId: entry.module, order: 0 }];
        if (entry.state != null) moduleStates.set(entry.instanceId, structuredClone(entry.state));
      },
      applyLiveState: (id, value) => { live.push([id, value]); history.push(`live:${id}`); },
      historyBegin: (id) => { if (historyThrows) throw new Error('begin'); history.push(`begin:${id}`); },
      historyEnd: (id) => { if (historyThrows) throw new Error('end'); history.push(`end:${id}`); },
      // Eigenes Protokoll: `log` bleibt das der Seiteneffekte.
      settle: async (id) => { settles.push(id ?? null); onSettle(id); },
      isMounted: (id) => isMounted(id),
      isDisplayed: (id) => displayed(id),
      notifyBackgroundChange: (ids) => { if (notifyThrows) throw new Error('toast'); notified.push(ids); },
    },
  });
  return { runtime, log, settles, notified, phases, revs, moduleStates, live, history, bumpStructure: () => { structureRev += 1; } };
}

suite('api runtime — consent gate', () => {
  test('the parameterless call also passes the gate', async () => {
    const { runtime, log } = makeRuntime();
    const out = await runtime.interact();
    assertEqual(out.ok, true);
    assertDeepEqual(log, ['consent']);
  });

  test('a denied gate yields consent_denied and NO information', async () => {
    const { runtime } = makeRuntime({ denied: true });
    const out = await runtime.interact();
    assertEqual(out.ok, false);
    assertEqual(out.error, 'consent_denied');
    assertEqual(out.catalog, undefined);
    assertEqual(out.usage, undefined);
    assertEqual(out.instances, undefined);
  });

  test('a denied gate also blocks an action batch without side effects', async () => {
    const { runtime, log } = makeRuntime({ denied: true });
    const out = await runtime.interact([{ op: 'module.add', module: 'worksheet' }]);
    assertEqual(out.error, 'consent_denied');
    assertDeepEqual(log, ['consent']);
  });
});

suite('api runtime — scoped local clients', () => {
  const instance = 'ws-1';
  const read = [{ op: 'instance.call', instance, method: 'read' }];
  const set = [{ op: 'instance.set', instance, values: { name: 'neu' } }];
  const entry = { ...REGISTRY.worksheet, fields: { name: { type: 'string' } }, settable: ['name'] };

  function setup(options = {}) {
    const writes = [];
    const { runtime, log } = makeRuntime({
      denied: true,
      instances: [{ instanceId: instance, moduleId: 'worksheet', order: 0 }],
      registry: { worksheet: entry },
      instancesService: {
        read: async () => ({ name: 'alt' }),
        write: async (id) => {
          writes.push(id);
          return { mounted: false, result: { name: 'neu' } };
        },
      },
      isMounted: () => false,
      ...options,
    });
    const client = (scope = {}) => runtime.createLocalApiClient({
      projectId: 'p-1', authorized: () => true, ...scope,
    });
    return { client, writes, runtime, log };
  }

  test('a read grants a revision only to its own client, without opening external consent', async () => {
    const { client, writes, runtime, log } = setup();
    const a = client();
    const b = client();
    assertEqual((await a.interact(read)).ok, true);
    assertEqual((await b.interact(set)).results?.[0]?.error, 'stale_revision');
    assertDeepEqual(writes, []);
    assertEqual((await a.interact(set)).ok, true);
    assertDeepEqual(writes, [instance]);
    assertDeepEqual(log, []);
    assertEqual((await runtime.interact()).error, 'consent_denied');
    assertDeepEqual(log, ['consent']);
  });

  test('a project switch during entry loading prevents dispatch to the write port', async () => {
    let active = 'p-1';
    const { promise: enteredLoad, resolve: enterLoad } = Promise.withResolvers();
    const { promise: loading, resolve: releaseLoad } = Promise.withResolvers();
    const { client, writes } = setup({
      stateManager: { getActiveProjectId: () => active },
      registry: { worksheet: { schema: true, available: true } },
      loadModule: async () => {
        enterLoad();
        await loading;
        return { apiEntry: entry };
      },
    });
    const pending = client().interact(set);
    await Promise.race([enteredLoad, pending.then((out) => {
      throw new Error(`The write stopped before entry loading: ${JSON.stringify(out)}`);
    })]);
    active = 'p-2';
    releaseLoad();
    assertEqual((await pending).error, 'consent_denied');
    assertDeepEqual(writes, []);
  });

  test('an aborted or unauthorized client cannot read project data', async () => {
    const { client } = setup();
    const controller = new AbortController();
    const aborted = client({ signal: controller.signal });
    controller.abort();
    for (const blocked of [aborted, client({ authorized: () => false }), client({ projectId: 'p-2' })]) {
      const out = await blocked.interact();
      assertEqual(out.error, 'consent_denied');
      assertEqual(out.instances, undefined);
    }
  });

  test('an old client cannot return to a newly opened copy of the same project', async () => {
    let active = 'p-1';
    let epoch = 0;
    const { client, writes } = setup({
      stateManager: { getActiveProjectId: () => active, getProjectEpoch: () => epoch },
    });
    const old = client();
    assertEqual((await old.interact(read)).ok, true);
    active = 'p-2';
    epoch++;
    active = 'p-1';
    epoch++;
    assertEqual((await old.interact(set)).error, 'consent_denied');
    assertDeepEqual(writes, []);
    assertEqual((await client().interact(read)).ok, true);
  });

  test('a read suspended in the real instances service cannot normalize data into a different project', async () => {
    const { promise: entered, resolve: enterRead } = Promise.withResolvers();
    const { promise: redactor, resolve: releaseRead } = Promise.withResolvers();
    let active = 'p-1';
    const phaseRows = { data: [{ instanceId: instance, moduleId: 'worksheet' }] };
    const writes = [];
    const sm = {
      getActiveProjectId: () => active,
      get: (path) => path === 'phases' ? phaseRows : phaseRows[path.slice(7)],
      isCompleted: () => false,
      getModuleState: () => null,
      setModuleState: (...args) => { writes.push([active, ...args]); },
    };
    const Model = defineModel({ fields: { name: text({ default: 'alt' }) } });
    const instancesService = createInstances({
      stateManager: sm,
      moduleRegistry: {
        loadModule: async () => ({ Model, loadDetached: () => new Model(), readDetached: (m) => m.toJSON() }),
        loadRedactor: () => { enterRead(); return redactor; },
      },
      workspace: { isPending: () => false, getLiveViewmodel: () => null },
      createSource: () => ({}),
    });
    const { client } = setup({ stateManager: sm, instancesService });
    const pending = client().interact(read);
    await Promise.race([entered, pending.then((out) => {
      throw new Error(`The read stopped before reaching the redactor: ${JSON.stringify(out)}`);
    })]);
    active = 'p-2';
    releaseRead(null);
    assertEqual((await pending).error, 'consent_denied');
    assertDeepEqual(writes, []);
  });

  test('revocation during write preparation prevents the model mutation', async () => {
    let authorized = true;
    const { promise: enteredWrite, resolve: enterWrite } = Promise.withResolvers();
    const { promise: writing, resolve: releaseWrite } = Promise.withResolvers();
    const Model = defineModel({ fields: { name: text({ default: 'alt' }) } });
    const writes = [];
    const { client } = setup({
      instancesService: {
        read: async () => ({ name: 'alt' }),
        write: async (id, apply) => {
          enterWrite();
          await writing;
          const value = apply(new Model());
          writes.push(id);
          return { mounted: false, result: value };
        },
      },
    });
    const run = client({ authorized: () => authorized });
    assertEqual((await run.interact(read)).ok, true);
    const pending = run.interact(set);
    await Promise.race([enteredWrite, pending.then((out) => {
      throw new Error(`The write stopped before preparing the model: ${JSON.stringify(out)}`);
    })]);
    authorized = false;
    releaseWrite();
    assertEqual((await pending).error, 'consent_denied');
    assertDeepEqual(writes, []);
  });
});

suite('api runtime — the surface description', () => {
  test('carries ops, errors, full catalog, instances and the current view — no usage', async () => {
    const out = await makeRuntime().runtime.interact();
    assertEqual(out.contract, CONTRACT_VERSION);
    assertEqual(CONTRACT_VERSION, 5);
    assertDeepEqual(Object.keys(out).sort(), [
      'appVersion', 'briefing', 'catalog', 'contract', 'cycle', 'errors', 'instances',
      'language', 'ok', 'ops', 'view',
    ]);
    assertEqual(out.appVersion, '1.2.3');
    assertEqual(out.language, 'de');
    assertEqual(out.cycle, 'dmaic');
    assertDeepEqual(out.catalog.map(m => m.id), ['worksheet', 'five-why', 'sipoc']);
    assertDeepEqual(out.instances.map(i => i.id), ['fw-1']);
    assertDeepEqual(out.view, { instanceId: 'fw-1', module: 'five-why', phase: 'define' });
  });

  test('ops kommt aus OPS, nicht nebenher aufgeschrieben', async () => {
    const out = await makeRuntime().runtime.interact();
    assertDeepEqual(Object.keys(out.ops).sort(), Object.keys(OPS).sort());
    assertDeepEqual(out.ops['module.add'].params.module, { type: 'string', required: true });
    // Die Nullable-Hülle geht wörtlich hinaus — erklärt wird sie im Briefing.
    assertTrue(Object.hasOwn(out.ops['project.read'].result.view, '$nullable'));
  });

  test('errors nennt jeden Fehlercode, auch stale_revision', async () => {
    const out = await makeRuntime().runtime.interact();
    assertDeepEqual(out.errors, Object.values(ERRORS));
    assertTrue(out.errors.includes('stale_revision'));
  });

  test('the catalog lists unreleased modules too', async () => {
    const out = await makeRuntime().runtime.interact();
    assertEqual(out.catalog.find(m => m.id === 'five-why').available, false);
    assertEqual(out.catalog.find(m => m.id === 'worksheet').available, true);
  });
});

suite('api runtime — validation happens before any side effect', () => {
  test('an unknown op in the LAST entry prevents the first from running', async () => {
    const { runtime, log } = makeRuntime();
    const out = await runtime.interact([
      { id: 'a1', op: 'module.add', module: 'worksheet' },
      { id: 'a2', op: 'nope' },
    ]);
    assertEqual(out.ok, false);
    assertEqual(out.error, 'validation_failed');
    assertEqual(out.index, 1);
    assertEqual(out.cause.error, 'unknown_op');
    assertDeepEqual(log, ['consent'], 'no action ran');
    assertEqual(out.results, undefined, 'a validation error carries no partial results');
  });
});

suite('api runtime — batch semantics', () => {
  test('a single action object returns the same envelope as a batch', async () => {
    const out = await makeRuntime().runtime.interact({ op: 'project.read' });
    assertEqual(out.ok, true);
    assertEqual(out.results.length, 1);
    assertEqual(out.results[0].ok, true);
  });

  test('results carry the api-assigned id', async () => {
    const out = await makeRuntime().runtime.interact([{ id: 'r1', op: 'catalog.read' }]);
    assertEqual(out.results[0].id, 'r1');
  });

  test('a reference resolves against a previous result', async () => {
    const { runtime, log } = makeRuntime();
    const out = await runtime.interact([
      { id: 'a1', op: 'module.add', module: 'worksheet', phase: 'data' },
      { id: 'a2', op: 'instance.open', instance: { $from: 'a1', path: 'instanceId' } },
    ]);
    assertEqual(out.ok, true);
    assertEqual(out.results[1].result.instanceId, 'worksheet-new');
    assertDeepEqual(log, ['consent', 'add-start:worksheet:data', 'add-end:worksheet', 'open:worksheet-new']);
  });

  test('execution aborts at the first runtime error and returns the partials', async () => {
    const { runtime } = makeRuntime();
    const out = await runtime.interact([
      { id: 'a1', op: 'catalog.read' },
      { id: 'a2', op: 'module.describe', module: 'five-why', sections: ['nope'] },
      { id: 'a3', op: 'project.read' },
    ]);
    assertEqual(out.ok, false);
    assertEqual(out.results.length, 2, 'the third action never ran');
    assertEqual(out.results[0].ok, true);
    assertEqual(out.results[1].ok, false);
    assertEqual(out.results[1].error, 'unknown_section');
  });

  test('an unresolvable reference at runtime reports unresolved_ref', async () => {
    const { runtime } = makeRuntime();
    // project.read declares `instances` in its shape, so this passes
    // validation (the shape check only looks at the FIRST array slot); at
    // runtime the read fails because index 9 does not exist in the actual
    // one-element instance list.
    const out = await runtime.interact([
      { id: 'r1', op: 'project.read' },
      { id: 'r2', op: 'instance.open', instance: { $from: 'r1', path: 'instances.9.id' } },
    ]);
    assertEqual(out.ok, false);
    assertEqual(out.results[1].error, 'unresolved_ref');
  });
});

suite('api runtime — the seven ops', () => {
  test('project.read returns the cycle, the view and a flat instance list, nothing more', async () => {
    const out = await makeRuntime().runtime.interact({ op: 'project.read' });
    assertDeepEqual(Object.keys(out.results[0].result).sort(),
      ['appVersion', 'contract', 'cycle', 'instances', 'language', 'view']);
  });

  test('project.read and the description report the cycle of the open project', async () => {
    let cycle = 'dmadv';
    const { runtime } = makeRuntime({ stateManager: { getProjectCycle: () => cycle } });
    assertEqual((await runtime.interact({ op: 'project.read' })).results[0].result.cycle, 'dmadv');
    assertEqual((await runtime.interact()).cycle, 'dmadv');
    cycle = 'eightd';
    assertEqual((await runtime.interact({ op: 'project.read' })).results[0].result.cycle, 'eightd');
    assertEqual((await runtime.interact()).cycle, 'eightd');
  });

  test('catalog.read returns every module', async () => {
    const out = await makeRuntime().runtime.interact({ op: 'catalog.read' });
    assertEqual(out.results[0].result.modules.length, 3);
  });

  test('module.describe without sections carries no prose', async () => {
    const out = await makeRuntime().runtime.interact({ op: 'module.describe', module: 'worksheet' });
    assertEqual(out.results[0].result.prose, null);
    assertDeepEqual(out.results[0].result.actions.map(a => a.name).sort(), ['importCsv', 'read']);
  });

  test('module.add returns a lean result: id, module, phase', async () => {
    const out = await makeRuntime().runtime.interact({ op: 'module.add', module: 'five-why' });
    assertDeepEqual(out.results[0].result, { instanceId: 'five-why-new', module: 'five-why', phase: 'define' });
  });

  test('module.remove delegates to the host', async () => {
    const { runtime, log } = makeRuntime();
    const out = await runtime.interact({ op: 'module.remove', instance: 'fw-1' });
    assertDeepEqual(out.results[0].result, { instanceId: 'fw-1', removed: true });
    assertTrue(log.includes('remove:fw-1'));
  });

  test('instance.open returns id, module and phase', async () => {
    const out = await makeRuntime().runtime.interact({ op: 'instance.open', instance: 'fw-1' });
    assertDeepEqual(out.results[0].result, { instanceId: 'fw-1', module: 'five-why', phase: 'define' });
  });

  // Review-Befund (Important): nur `instance.call` hatte einen eigenen
  // `try/catch` um den Host-Aufruf. Ein Wurf aus `host.openInstance` (z. B.
  // eine `router.navigate`-Rejection) darf trotzdem nicht unbehandelt aus
  // `interact()` fallen — die Laufzeit muss ihn in einen AXI-Fehler
  // übersetzen, egal welche Op betroffen ist.
  test('a throwing host method becomes op_failed, not an unhandled rejection', async () => {
    // `fw-1` must be a KNOWN instance so the validator (stage 5) lets the
    // action through — the throw has to happen inside the op, at runtime,
    // not be pre-empted by validation.
    const phases = { data: [], define: [{ instanceId: 'fw-1', moduleId: 'five-why', order: 0 }], extras: [] };
    const stateManager = {
      getActiveProjectId: () => 'p-1',
      get: (path) => (path === 'phases' ? phases : path.startsWith('phases.') ? phases[path.slice(7)] : undefined),
      set: () => {},
      saveNow: () => {},
      flushNow: async () => {},
    };
    const runtime = createApiRuntime({
      stateManager,
      moduleRegistry: { getAll: () => DEFS, get: (id) => DEFS.find(d => d.id === id), getActiveCycle: () => 'dmaic' },
      i18n: I18N,
      registry: REGISTRY,
      getHelp: async () => null,
      appVersion: '1.2.3',
      consent: { ensure: async () => ({ ok: true }) },
      host: {
        isCompleted: () => false,
        getCurrentView: () => null,
        openInstance: async () => { throw new Error('router rejected'); },
        getViewmodel: async () => null,
        addInstance: async () => ({ instanceId: 'x', module: 'x', phase: 'define' }),
        removeInstance: async () => true,
      },
    });
    const out = await runtime.interact({ op: 'instance.open', instance: 'fw-1' });
    assertEqual(out.ok, false);
    assertEqual(out.results.length, 1);
    assertEqual(out.results[0].ok, false);
    assertEqual(out.results[0].error, 'op_failed');
  });

  // With a LITERAL `instance`, the target module is statically
  // known, so stage 5 of the validator rejects the whole batch before any
  // op runs. The return shape is the validator's, not the ops' — there is
  // no `results` array to index into.
  test('instance.call on an unreleased module reports module_not_api_ready (validator path)', async () => {
    const out = await makeRuntime().runtime.interact({ op: 'instance.call', instance: 'fw-1', method: 'read' });
    assertEqual(out.ok, false);
    assertEqual(out.error, 'validation_failed');
    assertEqual(out.cause.error, 'module_not_api_ready');
    assertEqual(out.results, undefined, 'a validation error carries no partial results');
  });

  // Same failure, but reached through the RUNTIME branch in api-ops.js:
  // the target instance arrives as a reference into a `project.read` result
  // (not a `module.add`), so `staticTargetModule` in the validator returns
  // null and stage 5 cannot decide it in advance.
  test('instance.call whose target module is NOT statically known fails at runtime instead', async () => {
    const { runtime } = makeRuntime();
    const out = await runtime.interact([
      { id: 'r1', op: 'project.read' },
      { id: 'r2', op: 'instance.call', instance: { $from: 'r1', path: 'instances.0.id' }, method: 'read' },
    ]);
    assertEqual(out.ok, false);
    assertEqual(out.results.length, 2);
    assertEqual(out.results[0].ok, true);
    assertEqual(out.results[1].ok, false);
    assertEqual(out.results[1].error, 'module_not_api_ready');
  });

  test('instance.call on a released module invokes the live viewmodel method', async () => {
    const calls = [];
    const { runtime } = makeRuntime({ viewmodel: { importCsv: (csv) => { calls.push(csv); return true; } } });
    const out = await runtime.interact([
      { id: 'a1', op: 'module.add', module: 'worksheet', phase: 'data' },
      { id: 'a2', op: 'instance.call', instance: { $from: 'a1', path: 'instanceId' },
                  method: 'importCsv', args: ['a,b\n1,2'] },
    ]);
    assertEqual(out.ok, true, JSON.stringify(out));
    assertDeepEqual(calls, ['a,b\n1,2']);
    assertEqual(out.results[1].result.value, true);
  });

  test('a throwing viewmodel method becomes call_failed, not an unhandled rejection', async () => {
    const { runtime } = makeRuntime({ viewmodel: { importCsv: () => { throw new Error('bad csv'); } } });
    const out = await runtime.interact([
      { id: 'a1', op: 'module.add', module: 'worksheet', phase: 'data' },
      { id: 'a2', op: 'instance.call', instance: { $from: 'a1', path: 'instanceId' },
                  method: 'importCsv', args: ['x'] },
    ]);
    assertEqual(out.results[1].ok, false);
    assertEqual(out.results[1].error, 'call_failed');
  });

  test('eine werfende Modulmethode wird zu einem benannten Fehler, nicht zu ok: true', async () => {
    // Welcher Code greift — `op_failed` aus `runInteract` oder `call_failed`
    // aus `api-ops.js` — hängt davon ab, wo gefangen wird. Dieser Fall
    // prüft BEIDE und die Meldung, nicht nur den Code.
    const { runtime } = makeRuntime({
      viewmodel: { importCsv: () => { throw new Error('flowchart model has no method "addSubstep"'); } },
    });
    const out = await runtime.interact([
      { id: 'a1', op: 'module.add', module: 'worksheet', phase: 'data' },
      { id: 'a2', op: 'instance.call', instance: { $from: 'a1', path: 'instanceId' },
                  // Ein Argument MUSS übergeben werden: `csv` ist in der
                  // Registry pflichtig, und die Fläche weist einen Aufruf mit
                  // zu wenigen Argumenten ab, bevor die Senke läuft (siehe
                  // den Fall unten). Hier geht es um den Wurf DER SENKE.
                  method: 'importCsv', args: ['x'] },
    ]);
    assertEqual(out.ok, false);
    const entry = out.results[out.results.length - 1];
    assertEqual(['op_failed', 'call_failed'].includes(entry.error), true, `unerwarteter Code: ${entry.error}`);
    assertEqual(/addSubstep/.test(entry.message), true, `die Meldung nennt die Methode nicht: ${entry.message}`);
  });

  test('ein weggelassenes OPTIONALES Argument bleibt gültig', async () => {
    // Die Gegenprobe zur Arity-Prüfung: wäre sie auf `params.length`
    // gebaut statt auf die Pflichtparameter, bräche sie jede Aktion mit
    // optionalem Parameter — `read(options)` und `addRows(count)` ruft die
    // Oberfläche selbst ohne Argument.
    const calls = [];
    const { runtime } = makeRuntime({
      viewmodel: { addRows: (count) => { calls.push(count); return true; } },
      registry: {
        worksheet: {
          available: true, fields: {},
          actions: {
            read: { params: [], returns: 'object', help: 'liest' },
            addRows: { params: [{ name: 'count', type: 'number', optional: true, help: '' }],
                       returns: 'boolean', help: '' },
          },
        },
      },
    });
    const out = await runtime.interact([
      { id: 'a1', op: 'module.add', module: 'worksheet', phase: 'data' },
      { id: 'a2', op: 'instance.call', instance: { $from: 'a1', path: 'instanceId' },
                  method: 'addRows' },
    ]);
    assertEqual(out.ok, true, JSON.stringify(out));
    // Die Senke LIEF, und zwar ohne Argument — genau wie am Leistenknopf.
    assertDeepEqual(calls, [undefined]);
  });

  // ── Welcher Satz kommt beim API-Client an? (N1) ───────────────────────
  // Beide Zweige melden `unknown_method` mit derselben `available`-Gestalt —
  // sie sagen aber Verschiedenes: der Katalogwächter weist ein Mitglied ab,
  // das es GIBT und das nur nicht freigegeben ist, der Zweig darunter eine
  // Aktion, die die Registry führt und die lebende Komponente nicht hat.
  // Zugesichert wird darum der i18n-SCHLÜSSEL, nicht die Prosa: das gefakte
  // `I18N.t` gibt `key|params` zurück, also steht der Schlüssel wörtlich am
  // Anfang der Meldung. Ein Vertauschen der beiden Schlüssel zwischen den
  // Zweigen bliebe ohne diese zwei Fälle unbemerkt.

  test('ein vorhandenes, aber nicht freigegebenes Mitglied bekommt den Katalogsatz', async () => {
    // `applyFormula` IST am Viewmodel — der Aufruf scheitert also nicht daran,
    // dass es die Methode nicht gibt, sondern daran, dass sie nicht zur Fläche
    // gehört. Der Weg über ein Leseergebnis ist nötig, damit Prüfstufe 5 das
    // Zielmodul nicht statisch kennt und der Wächter in der Op greift.
    const { runtime } = makeRuntime({
      viewmodel: { read: () => ({}), applyFormula: () => 'geschrieben' },
    });
    await runtime.interact([{ id: 'a1', op: 'module.add', module: 'worksheet', phase: 'data' }]);

    const out = await runtime.interact([
      { id: 'b1', op: 'project.read' },
      { id: 'b2', op: 'instance.call', instance: { $from: 'b1', path: 'instances.0.id' },
                  method: 'applyFormula' },
    ]);
    const last = out.results.at(-1);
    assertEqual(last.error, 'unknown_method');
    assertTrue(last.message.startsWith('api.errors.methodNotApiAction|'),
      `der Katalogwächter muss methodNotApiAction melden, nicht: ${last.message}`);
    assertDeepEqual(last.available, ['importCsv', 'read']);
  });

  test('eine Katalogaktion, die der lebenden Komponente fehlt, behält den alten Satz', async () => {
    const { runtime } = makeRuntime({ viewmodel: { somethingElse: () => 1 } });
    const out = await runtime.interact([
      { id: 'a1', op: 'module.add', module: 'worksheet', phase: 'data' },
      { id: 'a2', op: 'instance.call', instance: { $from: 'a1', path: 'instanceId' }, method: 'importCsv', args: ['x'] },
    ]);
    const last = out.results.at(-1);
    assertEqual(last.error, 'unknown_method');
    assertTrue(last.message.startsWith('api.errors.unknownMethod|'),
      `der Stale-Detektor muss unknownMethod melden, nicht: ${last.message}`);
    assertDeepEqual(last.available, ['somethingElse']);
  });
});

suite('api runtime — Ansichtsfelder', () => {
  test('der Merker bekommt die viewFields des Moduls der Instanz', async () => {
    const asked = [];
    const { runtime } = makeRuntime({
      defaultRevisions: true,
      registry: { 'five-why': releasedFiveWhy(['activeTab']) },
      stateManager: { getModuleRevision: (id, paths) => { asked.push([id, paths]); return 1; } },
      viewmodel: { read: () => ({}) },
    });
    await runtime.interact({ op: 'instance.call', instance: 'fw-1', method: 'read' });
    assertDeepEqual(asked.at(-1), ['fw-1', ['activeTab']]);
  });
});

suite('api runtime — Lesen vor Schreiben (stale_revision)', () => {
  const WS1 = { instanceId: 'ws-1', moduleId: 'worksheet', order: 0 };
  const WS2 = { instanceId: 'ws-2', moduleId: 'worksheet', order: 1 };
  const write = (instance) => ({ op: 'instance.call', instance, method: 'importCsv', args: ['a;b'] });
  const read = (instance) => ({ op: 'instance.call', instance, method: 'read' });

  /**
   * Ein API-Client, der noch nichts gelesen hat, und zwei Datensammlungen. Die
   * Schreibmethode dreht die Revision ihrer Instanz — wie der persist-$watch;
   * `sideEffectOn` dreht zusätzlich die einer anderen.
   */
  function setup({ sideEffectOn = null } = {}) {
    let made;
    const viewmodelFor = (id) => ({
      read: () => ({}),
      importCsv: () => {
        made.log.push(`importCsv:${id}`);
        made.revs.set(id, (made.revs.get(id) ?? 0) + 1);
        if (sideEffectOn) made.revs.set(sideEffectOn, (made.revs.get(sideEffectOn) ?? 0) + 1);
        return true;
      },
    });
    made = makeRuntime({ primed: false, viewmodel: viewmodelFor, instances: [WS1, WS2] });
    return made;
  }

  test('schreiben ohne vorheriges Lesen scheitert — ohne Token, ohne available, ohne Seiteneffekt', async () => {
    const { runtime, log } = setup();
    const out = await runtime.interact([write('ws-1')]);
    assertEqual(out.ok, false);
    const r = out.results[0];
    assertEqual(r.error, 'stale_revision');
    assertEqual(r.message, 'api.errors.staleRevision|ws-1');
    assertDeepEqual(Object.keys(r).sort(), ['error', 'id', 'message', 'ok']);
    assertEqual(log.some(e => e.startsWith('vm:')), false, 'die Op lief nicht');
  });

  async function revisionedRuntime({ module = targetModule(), vmCommands = {}, extraHost = {} } = {}) {
    const made = await makeRevisionedInstances({ module: { ...module, apiEntry: schemaApiEntry(Doc, vmCommands) } });
    const runtime = createApiRuntime({
      ...made, i18n: I18N, getHelp: async () => null, appVersion: '1.2.3',
      registry: { sipoc: { available: true, schema: true, actions: {}, fields: {} } },
      consent: { ensure: async () => ({ ok: true }) },
      host: { isCompleted: () => false, getCurrentView: () => null, isMounted: () => false, ...extraHost },
    });
    return { ...made, runtime };
  }
  const setDoc = (instance, n) => [{ op: 'instance.set', instance, values: { n } }];

  test('a public Store conflict rejects the prepared write without opening Merge', async () => {
    const { stateManager, commitInOtherTab, runtime } = await revisionedRuntime();
    let mergeCalls = 0;
    stateManager.setProjectMerge({
      onStoreChange: async () => { mergeCalls++; },
      resolveInteractive: async () => { mergeCalls++; },
    });
    assertEqual((await runtime.interact([read('d1')])).ok, true);
    assertEqual((await runtime.interact(setDoc('d1', 3))).ok, true);
    assertEqual((await runtime.interact(setDoc('d1', 4))).ok, true, 'the confirmed write advances the API reading base');
    const commit = stateManager.commitProject.bind(stateManager);
    stateManager.commitProject = async (request) => {
      assertEqual((await commitInOtherTab('d1', 5)).status, 'committed');
      return commit(request);
    };
    const out = await runtime.interact(setDoc('d1', 9));
    assertEqual(out.ok, false);
    assertEqual(out.error, 'stale_revision');
    assertEqual(mergeCalls, 0);
    assertEqual(stateManager.getModuleState('d1').n, 5);
  });

  test('a Store move after Read makes the write stale before its command executes', async () => {
    const { runtime, bus, commitInOtherTab } = await revisionedRuntime();
    await runtime.interact([read('d1')]);
    await commitInOtherTab('d1', 5);
    const out = await runtime.interact([{ op: 'instance.call', instance: 'd1', method: 'setN', args: [{ n: 9 }] }]);
    assertEqual(out.results[0].error, 'stale_revision');
    assertEqual(bus.emitted.filter(([name]) => name === 'command:executed').length, 0);
  });

  test('project merge blocks current writes but preserves stale_revision and other projects', async () => {
    const { stateManager, commitInOtherTab, runtime, instances, moduleRegistry, adapter, makeValue, projectId, bus } =
      await revisionedRuntime();
    const merge = createProjectMerge({ stateManager, instances, moduleRegistry, eventBus: bus });
    stateManager.setProjectMerge(merge);
    assertEqual((await runtime.interact([read('d1'), read('d2')])).ok, true);
    stateManager.captureAgentDraft(() => stateManager.setModuleState('d1', makeValue(9)));
    assertEqual((await commitInOtherTab('d1', 4)).status, 'committed');
    await merge.onStoreChange({ projectId, instanceIds: ['d1'], structureChanged: false });
    assertEqual(merge.hasConflict(projectId), true);
    assertEqual((await runtime.interact(setDoc('d1', 10))).results[0].error, 'stale_revision');
    assertEqual((await runtime.interact(setDoc('d2', 10))).results[0].error, 'op_failed');
    assertEqual((await runtime.interact([read('d2')])).ok, true);

    const other = uid();
    await adapter.replaceProjects([{ id: other, entry: { id: other, name: 'Other project', status: 'active' },
      doc: { phases: { define: [{ instanceId: 'other-doc', moduleId: 'sipoc' }] },
        moduleStates: { 'other-doc': makeValue(2) } } }]);
    await stateManager.switchProject(other);
    assertEqual(stateManager.getActiveProjectId(), other);
    assertEqual(merge.getConflict(other), null);
    assertEqual((await runtime.interact([read('other-doc')])).ok, true);
    assertEqual((await runtime.interact(setDoc('other-doc', 10))).ok, true);
    assertEqual(merge.hasConflict(projectId), true);
  });

  test('an unchanged public phase list remains current after table snapshot metadata saves', async () => {
    const { runtime, stateManager } = await revisionedRuntime();
    assertEqual((await runtime.interact([{ op: 'project.read' }])).ok, true);
    const phases = stateManager.get('phases.define');
    stateManager.set('phases.define', phases.map(item => item.instanceId === 'd1'
      ? { ...item, tableSnapshots: { fixture: [] } } : item));
    await stateManager.flushNow();
    const out = await runtime.interact([{ op: 'module.duplicate', instance: 'd1' }]);
    assertEqual(out.ok, true, JSON.stringify(out));
  });

  test('a provisional add supplies a later target and is visible in project.read inside the batch', async () => {
    const { runtime, stateManager, projectId, bus } = await revisionedRuntime();
    let firstPublishedValue;
    bus.on('state:remote-changed', ({ metaChanged }) => {
      if (!metaChanged) return;
      const added = stateManager.get('phases.define').find(item => !['d1', 'd2'].includes(item.instanceId));
      if (added && firstPublishedValue === undefined) firstPublishedValue = stateManager.getModuleState(added.instanceId);
    });
    const out = await runtime.interact([
      { op: 'project.read' },
      { id: 'added', op: 'module.add', module: 'sipoc', phase: 'define' },
      { op: 'instance.set', instance: { $from: 'added', path: 'instanceId' }, values: { n: 15 } },
      { op: 'project.read' },
    ]);
    assertEqual(out.ok, true, JSON.stringify(out));
    const { instanceId } = out.results[1].result;
    assertEqual(firstPublishedValue?.n, 15, 'a structural notification already exposes the confirmed instance contents');
    assertTrue(out.results[3].result.instances.some(item => item.id === instanceId));
    assertEqual((await stateManager.readRevisionedProject(projectId)).instances.get(instanceId).value.n, 15);
    assertEqual((await runtime.interact(setDoc(instanceId, 20))).ok, true);
  });

  for (const op of ['module.duplicate', 'module.remove']) {
    test(`${op} protects the consumed instance revision from concurrent edits`, async () => {
      const { runtime, stateManager, projectId, commitInOtherTab } = await revisionedRuntime();
      const commit = stateManager.commitProject.bind(stateManager);
      stateManager.commitProject = async request => {
        assertEqual((await commitInOtherTab('d1', 5)).status, 'committed');
        return commit(request);
      };
      const out = await runtime.interact([{ op: 'project.read' }, { op, instance: 'd1' }]);
      assertEqual(out.error, 'stale_revision', JSON.stringify(out));
      const stored = await stateManager.readRevisionedProject(projectId);
      assertEqual(stored.instances.get('d1').value.n, 5);
      assertEqual(stored.instances.size, 2);
    });
  }

  test('parameterless discovery reads the structure that authorizes later actions', async () => {
    const { runtime, stateManager, projectId, incarnation } = await revisionedRuntime();
    const before = await stateManager.readRevisionedProject(projectId);
    const value = structuredClone(before.structure.value);
    value.phases.define = value.phases.define.filter(item => item.instanceId !== 'd2');
    assertEqual((await stateManager.commitProject({ projectId, incarnation, operationId: 'discovery',
      structure: { expectedRevision: before.structure.revision, value }, instances: [] })).status, 'committed');
    const out = await runtime.interact();
    assertEqual(out.instances.some(item => item.id === 'd2'), false);
  });

  test('opening a target removed earlier in the batch fails without navigating to it', async () => {
    let opened = false;
    const { runtime, stateManager, projectId } = await revisionedRuntime({ extraHost: {
      openInstance: async (id) => { opened = true; return { instanceId: id }; },
    } });
    const out = await runtime.interact([
      { op: 'project.read' }, { op: 'module.remove', instance: 'd1' }, { op: 'instance.open', instance: 'd1' },
    ]);
    assertEqual(out.results[2].error, 'unknown_instance');
    assertEqual(out.rolledBack, true);
    assertEqual(opened, false);
    assertEqual((await stateManager.readRevisionedProject(projectId)).instances.has('d1'), true);
  });

  test('a cancelled task with an unapplied tail does not make the batch successful', async () => {
    const module = targetModule();
    module.apiEntry = schemaApiEntry(Doc, {}, { asyncTasks: { stop: { params: {} } } });
    const made = await makeRevisionedInstances({ module });
    const vm = { _asyncTaskHost: { start: async () => ({ status: 'cancelled' }) } };
    const runtime = createApiRuntime({
      ...made, i18n: I18N, getHelp: async () => null, appVersion: '1.2.3',
      registry: { sipoc: { available: true, schema: true, actions: {}, fields: {} } },
      consent: { ensure: async () => ({ ok: true }) },
      host: { isCompleted: () => false, isMounted: () => false, getViewmodel: async () => vm,
        withAgentViewmodel: async (_vm, _scope, invoke) => invoke(vm) },
    });
    const out = await runtime.interact([
      read('d1'), { op: 'instance.call', instance: 'd1', method: 'stop', args: [{}] }, read('d2'),
    ]);
    assertEqual(out.ok, false, JSON.stringify(out));
    assertEqual(out.results.length, 2);
    assertDeepEqual(out.results[1].result.value, { cancelled: true });
  });

  test('an unresolved receipt retains results and publishes once when storage confirms the same operation', async () => {
    const { runtime, instances, stateManager } = await revisionedRuntime();
    await runtime.interact([read('d1')]);
    const record = await instances.ensureModel('d1');
    const readReceipt = stateManager.readCommitOutcome.bind(stateManager);
    const commit = stateManager.commitProject.bind(stateManager);
    let operationId;
    stateManager.commitProject = async (request) => {
      operationId = request.operationId;
      assertEqual((await commit(request)).status, 'committed');
      return { status: 'unconfirmed' };
    };
    stateManager.readCommitOutcome = async () => null;
    const out = await runtime.interact(setDoc('d1', 9));
    assertEqual(out.error, 'flush_failed', JSON.stringify(out));
    assertEqual(out.rolledBack, undefined);
    assertEqual(out.results[0].ok, true);
    assertEqual(record.model.n, 1);
    assertEqual(record.history.canUndo, false);
    assertEqual(stateManager.getStorageStatus().unsaved, true);
    stateManager.readCommitOutcome = (projectId, incarnation, id) => {
      assertEqual(id, operationId);
      return readReceipt(projectId, incarnation, id);
    };
    await stateManager.retrySaving();
    await stateManager.retrySaving();
    assertEqual(record.model.n, 9);
    assertEqual(record.history.canUndo, true);
    assertEqual(stateManager.getStorageStatus().unsaved, false);
  });

  test('late revocation does not claim rollback when the submitted outcome is ambiguous', async () => {
    const { runtime, stateManager, projectId } = await revisionedRuntime();
    let authorized = true;
    const client = runtime.createLocalApiClient({ projectId, authorized: () => authorized });
    await client.interact([read('d1')]);
    const commit = stateManager.commitProject.bind(stateManager);
    stateManager.commitProject = async (...args) => {
      assertEqual((await commit(...args)).status, 'committed');
      authorized = false;
      return { status: 'unconfirmed' };
    };
    const receipt = stateManager.readCommitOutcome.bind(stateManager);
    stateManager.readCommitOutcome = async () => undefined;
    const out = await client.interact(setDoc('d1', 9));
    assertEqual(out.error, 'flush_failed', JSON.stringify(out));
    assertEqual(out.results[0].ok, true);
    assertEqual(out.rolledBack, undefined);
    stateManager.readCommitOutcome = receipt;
    await stateManager.retrySaving();
    assertEqual(stateManager.getModuleState('d1').n, 9);
    assertEqual(stateManager.getStorageStatus().unsaved, false);
  });

  for (const delayed of [false, true]) {
    test(`an ${delayed ? 'eventually' : 'immediately'} known agent receipt survives a failed refresh`, async () => {
      const { runtime, instances, stateManager } = await revisionedRuntime();
      await runtime.interact([read('d1')]);
      const record = await instances.ensureModel('d1');
      const commit = stateManager.commitProject.bind(stateManager);
      const lookup = stateManager.readCommitOutcome.bind(stateManager);
      const readProject = stateManager.readRevisionedProject.bind(stateManager);
      let submissions = 0;
      let receiptAvailable = !delayed;
      stateManager.commitProject = async (...args) => {
        submissions++;
        assertEqual((await commit(...args)).status, 'committed');
        return { status: 'unconfirmed' };
      };
      stateManager.readCommitOutcome = async (...args) => {
        if (!receiptAvailable) return undefined;
        const receipt = await lookup(...args);
        stateManager.readRevisionedProject = async () => { throw new Error('Refresh unavailable'); };
        return receipt;
      };
      const out = await runtime.interact(setDoc('d1', 9));
      assertEqual(out.ok, !delayed);
      assertEqual(out.rolledBack, undefined);
      if (delayed) {
        receiptAvailable = true;
        await stateManager.retrySaving();
      }
      assertEqual(stateManager.getStorageStatus().unsaved, true);
      assertEqual(record.history.canUndo, false);

      stateManager.readRevisionedProject = readProject;
      stateManager.readCommitOutcome = async () => { throw new Error('Receipt lookup unavailable'); };
      await stateManager.retrySaving();
      await stateManager.retrySaving();
      assertEqual(submissions, 1);
      assertEqual(record.model.n, 9);
      assertEqual(stateManager.getStorageStatus().unsaved, false);
      stateManager.commitProject = commit;
      stateManager.readCommitOutcome = lookup;
      assertEqual(await instances.applyHistoryStep('d1', 'undo'), true);
      assertEqual(record.model.n, 1);
      assertEqual(record.history.canUndo, false);
    });
  }

  test('retrying a confirmed publication after failed synchronization keeps a newer Store revision', async () => {
    const { runtime, instances, stateManager, commitInOtherTab } = await revisionedRuntime();
    await runtime.interact([read('d1')]);
    const record = await instances.ensureModel('d1');
    const commit = stateManager.commitProject.bind(stateManager);
    const synchronize = stateManager.synchronizeAgentProject.bind(stateManager);
    let submissions = 0;
    stateManager.commitProject = async (...args) => {
      submissions++;
      assertEqual((await commit(...args)).status, 'committed');
      assertEqual((await commitInOtherTab('d1', 17)).status, 'committed');
      stateManager.synchronizeAgentProject = async () => { throw new Error('Synchronization unavailable'); };
      return { status: 'unconfirmed' };
    };

    const out = await runtime.interact(setDoc('d1', 9));
    assertEqual(out.ok, true);
    assertEqual(stateManager.getStorageStatus().unsaved, true);
    stateManager.synchronizeAgentProject = synchronize;
    stateManager.readCommitOutcome = async () => { throw new Error('Receipt lookup unavailable'); };
    await stateManager.retrySaving();

    assertEqual(submissions, 1);
    assertEqual(stateManager.getStorageStatus().unsaved, false);
    assertEqual(record.model.n, 17);
    assertEqual(record.history.canUndo, false);
  });

  test('an asynchronous Viewmodel call reenters the same run and keeps the live receiver separate', async () => {
    let entered;
    let resume;
    const stage = new Promise(resolve => { entered = resolve; });
    const pause = new Promise(resolve => { resume = resolve; });
    let runtime;
    let first;
    let second;
    const vm = {
      get model() { return first.model; },
      _ui: { services: {} },
      async transfer({ n }) {
        this.model.setN({ n });
        entered();
        await pause;
        const out = await this._ui.services.instances.interact([
          { op: 'instance.set', module: 'sipoc', instance: 'd2', values: { n: this.model.n + 1 } },
        ]);
        assertEqual(out.ok, true, JSON.stringify(out));
        return this.model.n;
      },
    };
    const host = createApiHost({});
    const made = await revisionedRuntime({
      vmCommands: { transfer: command({ params: { n: number() }, run() {} }) },
      extraHost: { getViewmodel: async () => vm, withAgentViewmodel: host.withAgentViewmodel },
    });
    ({ runtime } = made);
    first = await made.instances.ensureModel('d1');
    second = await made.instances.ensureModel('d2');
    await runtime.interact([read('d1')]);
    const pending = runtime.interact([{ op: 'instance.call', instance: 'd1', method: 'transfer', args: [{ n: 11 }] }]);
    await stage;
    assertDeepEqual([vm.model.n, second.model.n], [1, 2]);
    resume();
    const out = await pending;
    assertEqual(out.ok, true, JSON.stringify(out));
    assertDeepEqual([vm.model.n, second.model.n], [11, 12]);
  });

  test('module.duplicate without a prior project.read fails with stale_revision', async () => {
    const { runtime, log } = setup();
    const out = await runtime.interact([{ op: 'module.duplicate', instance: 'ws-1' }]);
    assertEqual(out.ok, false);
    assertEqual(out.results[0].error, 'stale_revision');
    assertEqual(log.some(e => e.startsWith('duplicate:')), false, 'nothing duplicated');
  });

  test('instance.set verlangt wie instance.call eine gelesene Revision', async () => {
    const { runtime, log } = setup();
    const out = await runtime.interact([{ op: 'instance.set', instance: 'ws-1', values: { x: 1 } }]);
    assertEqual(out.ok, false);
    assertEqual(out.results[0].error, 'stale_revision');
    // `log` kennt hier nur Seiteneffekte der Methoden (importCsv:…); nichts davon lief.
    assertDeepEqual(log, ['consent']);
  });

  test('instance.set nach dem Lesen: kein stale_revision mehr (das Doppel hat kein Model → call_failed)', async () => {
    const { runtime } = setup();
    await runtime.interact([read('ws-1')]);
    const out = await runtime.interact([{ op: 'instance.set', instance: 'ws-1', values: { x: 1 } }]);
    assertEqual(out.results[0].error, 'call_failed');
  });

  test('lesen, dann zwei Schreibzugriffe in getrennten Stapeln: eigene Änderungen sind keine fremden', async () => {
    const { runtime } = setup();
    await runtime.interact([read('ws-1')]);
    assertEqual((await runtime.interact([write('ws-1')])).ok, true);
    assertEqual((await runtime.interact([write('ws-1')])).ok, true);
  });

  test('lesen und schreiben im selben Stapel, mehrere Schreibzugriffe hintereinander', async () => {
    const { runtime } = setup();
    const out = await runtime.interact([read('ws-1'), write('ws-1'), write('ws-1'), write('ws-1')]);
    assertEqual(out.ok, true, JSON.stringify(out));
    assertEqual(out.results.length, 4);
  });

  test('eine fremde Änderung dazwischen macht veraltet; nach erneutem read gelingt es', async () => {
    const { runtime, revs } = setup();
    await runtime.interact([read('ws-1')]);
    revs.set('ws-1', 42);                                    // der Nutzer tippt
    assertEqual((await runtime.interact([write('ws-1')])).results[0].error, 'stale_revision');
    await runtime.interact([read('ws-1')]);
    assertEqual((await runtime.interact([write('ws-1')])).ok, true);
  });

  test('eine Änderung, die erst im Settle landet (persist-$watch), zählt als eigene', async () => {
    let made;
    let deferred = null;
    const viewmodel = (id) => ({
      read: () => ({}),
      importCsv: () => { deferred = () => made.revs.set(id, 7); return true; },
    });
    made = makeRuntime({
      primed: false, viewmodel, instances: [WS1],
      onSettle: () => { deferred?.(); deferred = null; },
    });
    await made.runtime.interact([read('ws-1')]);
    assertEqual((await made.runtime.interact([write('ws-1')])).ok, true);
    assertEqual((await made.runtime.interact([write('ws-1')])).ok, true);
  });

  test('eine Nebenwirkung auf eine andere Instanz macht diese veraltet', async () => {
    const { runtime } = setup({ sideEffectOn: 'ws-2' });
    await runtime.interact([read('ws-1'), read('ws-2')]);
    assertEqual((await runtime.interact([write('ws-1')])).ok, true);
    assertEqual((await runtime.interact([write('ws-2')])).results[0].error, 'stale_revision');
  });

  test('module.add ohne vorheriges Lesen der Struktur scheitert ohne Seiteneffekt', async () => {
    const { runtime, log } = setup();
    const out = await runtime.interact([{ op: 'module.add', module: 'worksheet' }]);
    assertEqual(out.results[0].error, 'stale_revision');
    assertEqual(out.results[0].message, 'api.errors.staleStructure');
    assertEqual(log.some(e => e.startsWith('add-start')), false);
  });

  test('project.read zählt als Lesen der Struktur; die neue Instanz ist sofort beschreibbar', async () => {
    const { runtime } = setup();
    await runtime.interact([{ op: 'project.read' }]);
    const out = await runtime.interact([
      { id: 'a', op: 'module.add', module: 'worksheet' },
      { op: 'instance.call', instance: { $from: 'a', path: 'instanceId' }, method: 'importCsv', args: ['x'] },
      { op: 'module.remove', instance: 'ws-2' },
    ]);
    assertEqual(out.ok, true, JSON.stringify(out));
  });

  test('interact() ohne Parameter zählt als Lesen der Struktur', async () => {
    const { runtime } = setup();
    await runtime.interact();
    assertEqual((await runtime.interact([{ op: 'module.remove', instance: 'ws-2' }])).ok, true);
  });

  test('eine fremde Strukturänderung macht module.remove veraltet', async () => {
    const { runtime, bumpStructure } = setup();
    await runtime.interact([{ op: 'project.read' }]);
    bumpStructure();                              // der Nutzer legt ein Modul an
    assertEqual((await runtime.interact([{ op: 'module.remove', instance: 'ws-2' }])).results[0].error,
      'stale_revision');
  });

  test('vor jedem Vermerk einer Instanz wartet die Laufzeit settle(id) ab — auch nach read und module.add', async () => {
    const { runtime, settles } = setup();
    await runtime.interact([{ op: 'project.read' }]);
    await runtime.interact([
      read('ws-1'),
      { id: 'a', op: 'module.add', module: 'worksheet' },
      { op: 'module.remove', instance: 'ws-2' },
    ]);
    // `ws-2` vor dem Entfernen: der Stand für die Rücknahme.
    assertDeepEqual(settles, ['ws-1', 'worksheet-new', 'ws-2', null]);
  });

  test('ein werfendes settle behält die Ergebnisse, speichert trotzdem und lässt die Instanz unvermerkt', async () => {
    const calls = [];
    let made;
    let throwOnSettle = false;
    const viewmodel = (id) => ({
      read: () => ({}),
      importCsv: () => { made.revs.set(id, (made.revs.get(id) ?? 0) + 1); return true; },
    });
    made = makeRuntime({
      primed: false, viewmodel, instances: [WS1],
      stateManager: {
        saveNow: () => calls.push('saveNow'),
        flushNow: async () => { calls.push('flushNow'); },
      },
      onSettle: () => { if (throwOnSettle) throw new Error('getState kaputt'); },
    });
    await made.runtime.interact([read('ws-1')]);
    throwOnSettle = true;
    const out = await made.runtime.interact([write('ws-1')]);
    assertEqual(out.ok, true, JSON.stringify(out));
    assertEqual(out.results.length, 1);
    assertEqual(out.results[0].ok, true);
    assertDeepEqual(calls, ['saveNow', 'flushNow']);
    // Unvermerkt ist sicher: der nächste Schreibzugriff verlangt ein neues Lesen.
    throwOnSettle = false;
    assertEqual((await made.runtime.interact([write('ws-1')])).results[0].error, 'stale_revision');
  });

  test('eine werfende Revisionsprüfung wird op_failed dieser Aktion, kein surface_failed', async () => {
    let broken = false;
    const { runtime } = makeRuntime({
      instances: [WS1],
      stateManager: { getModuleRevision: () => { if (broken) throw new Error('zirkulär'); return 1; } },
    });
    broken = true;
    const out = await runtime.interact([{ id: 'w', ...write('ws-1') }]);
    assertEqual(out.ok, false, JSON.stringify(out));
    assertEqual(out.results.length, 1);
    assertEqual(out.results[0].id, 'w');
    assertEqual(out.results[0].error, 'op_failed');
  });

  test('nach module.remove ist die Instanz vergessen', async () => {
    const { runtime } = setup();
    await runtime.interact([{ op: 'project.read' }, read('ws-2')]);
    await runtime.interact([{ op: 'module.remove', instance: 'ws-2' }]);
    // Der Fake-Host entfernt die Instanz nicht aus `phases`; sie existiert
    // also weiter, ist für den API-Client aber nicht mehr gelesen.
    assertEqual((await runtime.interact([write('ws-2')])).results[0].error, 'stale_revision');
  });
});

suite('api runtime — result shapes match the contract', () => {
  test('every op\'s actual result carries exactly the keys OPS declares', async () => {
    const { runtime } = makeRuntime({ viewmodel: { read: () => 'ok' } });
    const out = await runtime.interact([
      { id: 'pr', op: 'project.read' },
      { id: 'cr', op: 'catalog.read' },
      { id: 'md', op: 'module.describe', module: 'worksheet' },
      { id: 'ma', op: 'module.add', module: 'worksheet', phase: 'data' },
      { id: 'io', op: 'instance.open', instance: 'fw-1' },
      { id: 'ic', op: 'instance.call', instance: { $from: 'ma', path: 'instanceId' }, method: 'read' },
      { id: 'mr', op: 'module.remove', instance: 'fw-1' },
    ]);
    assertEqual(out.ok, true, JSON.stringify(out));
    const resultById = Object.fromEntries(out.results.map(r => [r.id, r.result]));
    const opOfId = {
      pr: 'project.read', cr: 'catalog.read', md: 'module.describe',
      ma: 'module.add', io: 'instance.open', ic: 'instance.call', mr: 'module.remove',
    };
    for (const [id, op] of Object.entries(opOfId)) {
      assertDeepEqual(
        Object.keys(resultById[id]).sort(),
        Object.keys(OPS[op].result).sort(),
        `${op}: actual result keys must match OPS['${op}'].result`,
      );
    }
  });
});

// ── Review-Befund C1 ───────────────────────────────────────────────
// Stufe 3 überspringt den Typ-Check für Referenzen („wird zur Laufzeit
// geprüft") — die Laufzeitprüfung existierte nicht. Ein `module.describe`-
// Anzeigename als `phase` kam ungeprüft bis in `createInstance` und legte
// einen persistierten Phasen-Eimer an, den kein Zyklus kennt. Still, mit
// `ok: true`.
suite('api runtime — a resolved reference is type-checked (C1)', () => {
  test('a reference that resolves to a NON-phase string is rejected, not persisted', async () => {
    const { runtime, log, phases } = makeRuntime();
    const out = await runtime.interact([
      { id: 'd1', op: 'module.describe', module: 'five-why' },
      { id: 'a1', op: 'module.add', module: 'five-why', phase: { $from: 'd1', path: 'name' } },
    ]);
    assertEqual(out.ok, false);
    assertEqual(out.results.length, 2);
    assertEqual(out.results[1].ok, false);
    assertEqual(out.results[1].error, 'unknown_phase');
    assertTrue(!log.some(e => e.startsWith('add-start:')), 'no instance was created');
    assertDeepEqual(Object.keys(phases).sort(), ['data', 'define', 'extras'],
      'no phantom phase bucket was persisted');
  });

  test('a reference that resolves to a WRONG TYPE is rejected by the re-run of stage 3', async () => {
    const { runtime, log } = makeRuntime();
    const out = await runtime.interact([
      { id: 'r1', op: 'project.read' },
      // `contract` is a number; `module.add`'s `module` must be a string.
      { id: 'a1', op: 'module.add', module: { $from: 'r1', path: 'contract' } },
    ]);
    assertEqual(out.ok, false);
    assertEqual(out.results[1].error, 'wrong_type');
    assertTrue(!log.some(e => e.startsWith('add-start:')), 'no instance was created');
  });

  test('module on a $from instance is checked after resolve', async () => {
    const { runtime, log } = makeRuntime({ viewmodel: { read: () => 'ok' } });
    const out = await runtime.interact([
      { id: 'r1', op: 'project.read' },
      { id: 'c1', op: 'instance.call', module: 'worksheet', instance: { $from: 'r1', path: 'instances.0.id' }, method: 'read' },
    ]);
    assertEqual(out.ok, false, JSON.stringify(out));
    assertEqual(out.results[1].ok, false);
    assertEqual(out.results[1].error, 'instance_module_mismatch');
    assertTrue(!log.some(e => e.startsWith('call:')), 'nothing was called: ' + JSON.stringify(log));
  });

  test('ein Abstieg nach view.phase wird jetzt STATISCH abgelehnt, nicht erst zur Laufzeit', async () => {
    // Dieser Fall ging früher durch, weil `view` als sicheres Objekt
    // deklariert war. `view` ist zur Laufzeit aber null, wenn kein Modul offen
    // ist — und dann scheiterte derselbe Stapel als `unresolved_ref`. Stufe 4
    // lehnt den Abstieg jetzt ab (Nullable-Form), bevor etwas läuft.
    const { runtime, log } = makeRuntime();
    const out = await runtime.interact([
      { id: 'r1', op: 'project.read' },
      { id: 'a1', op: 'module.add', module: 'five-why', phase: { $from: 'r1', path: 'view.phase' } },
    ]);
    assertEqual(out.ok, false);
    assertEqual(out.cause.error, 'bad_shape');
    assertDeepEqual(out.cause.available, ['instanceId', 'module', 'phase']);
    assertTrue(!log.some(e => e.startsWith('add-start:')), 'no instance was created');
  });

  test('der gültige Weg: view lesen, selbst verzweigen, zweiter Stapel', async () => {
    const { runtime } = makeRuntime();
    const read = await runtime.interact([{ id: 'r1', op: 'project.read' }]);
    assertEqual(read.ok, true, JSON.stringify(read));
    const { view } = read.results[0].result;
    assertDeepEqual(view, { instanceId: 'fw-1', module: 'five-why', phase: 'define' });

    // Der zweite Stapel geht über eine REFERENZ, nicht über ein Literal:
    // sonst hätte diese Suite nur noch negative Referenzfälle und die
    // positive Seite ihrer eigenen Behauptung — ein aufgelöster
    // Referenzwert übersteht den Wiederholungslauf von Stufe 3 — wäre für
    // `phase` nicht mehr gedeckt. `instances.0.phase` ist der nicht-nullbare
    // Zwilling derselben Auskunft: `INSTANCE_ENTRY` führt `phase`, und die
    // Liste ist nie eine Nullable-Hülle. Die Referenz muss im ZWEITEN Stapel
    // ihr eigenes `project.read` haben — `$from` löst nur innerhalb eines
    // Stapels auf, `r1` oben ist hier nicht erreichbar.
    const out = await runtime.interact([
      { id: 'r2', op: 'project.read' },
      { id: 'a1', op: 'module.add', module: 'five-why',
        phase: { $from: 'r2', path: 'instances.0.phase' } },
    ]);
    assertEqual(out.ok, true, JSON.stringify(out));
    assertEqual(out.results[1].result.phase, 'define');
  });
});

// ── Review-Befund I1 ───────────────────────────────────────────────
// Die Singleton-Regel stand ausschließlich in `ui/dmaic-tiles.js:_canAdd`;
// der API-Aufrufpfad ging über `createInstance` daran vorbei und konnte eine
// zweite Instanz anlegen — etwas, was die UI verbietet.
suite('api runtime — the singleton rule applies to the api path (I1)', () => {
  const SINGLETON_DEFS = [
    ...DEFS,
    { id: 'project-charter', phase: 'define', singleton: true, cycles: { dmaic: { phase: 'define' } } },
  ];

  /** A runtime whose project already holds one instance of a singleton module. */
  function makeSingletonRuntime({ withExisting = true } = {}) {
    const log = [];
    const phases = {
      data: [],
      define: withExisting ? [{ instanceId: 'pc-1', moduleId: 'project-charter', order: 0 }] : [],
      extras: [],
    };
    const stateManager = {
      getActiveProjectId: () => 'p-1',
      get: (path) => (path === 'phases' ? phases : path.startsWith('phases.') ? phases[path.slice(7)] : undefined),
      set: (path, value) => { phases[path.slice(7)] = value; },
      saveNow: () => {},
      flushNow: async () => {},
    };
    const runtime = createApiRuntime({
      stateManager,
      moduleRegistry: {
        getAll: () => SINGLETON_DEFS,
        get: (id) => SINGLETON_DEFS.find(d => d.id === id),
        getActiveCycle: () => 'dmaic',
      },
      i18n: I18N,
      registry: { ...REGISTRY, 'project-charter': { available: false, actions: {}, fields: {} } },
      revisions: alreadyReadEverything(),
      getHelp: async () => null,
      appVersion: '1.2.3',
      consent: { ensure: async () => ({ ok: true }) },
      host: {
        isCompleted: () => false,
        getCurrentView: () => null,
        openInstance: async () => null,
        getViewmodel: async () => null,
        addInstance: async (moduleId, phase) => {
          log.push(`add:${moduleId}`);
          const target = phase ?? 'define';
          const instanceId = `${moduleId}-new`;
          phases[target] = [...(phases[target] ?? []), { instanceId, moduleId, order: 0 }];
          return { instanceId, module: moduleId, phase: target };
        },
        removeInstance: async () => true,
        settle: async () => {},
        isMounted: () => true,
      },
    });
    return { runtime, log };
  }

  test('a second instance of a singleton module is refused by the validator', async () => {
    const { runtime, log } = makeSingletonRuntime();
    const out = await runtime.interact({ op: 'module.add', module: 'project-charter' });
    assertEqual(out.ok, false);
    assertEqual(out.error, 'validation_failed');
    assertEqual(out.cause.error, 'module_singleton');
    assertDeepEqual(log, [], 'no side effect happened');
  });

  test('the FIRST instance of a singleton module is allowed', async () => {
    const { runtime } = makeSingletonRuntime({ withExisting: false });
    const out = await runtime.interact({ op: 'module.add', module: 'project-charter' });
    assertEqual(out.ok, true, JSON.stringify(out));
  });

  test('two module.add of the same singleton in ONE batch: the second fails at runtime', async () => {
    // The validator checks against a snapshot taken BEFORE execution, which
    // cannot know about the instance the first action is about to create —
    // only the defence in api-ops.js sees it.
    const { runtime, log } = makeSingletonRuntime({ withExisting: false });
    const out = await runtime.interact([
      { id: 'a1', op: 'module.add', module: 'project-charter' },
      { id: 'a2', op: 'module.add', module: 'project-charter' },
    ]);
    assertEqual(out.ok, false);
    assertEqual(out.results.length, 2);
    assertEqual(out.results[0].ok, true);
    assertEqual(out.results[1].error, 'module_singleton');
    assertDeepEqual(log, ['add:project-charter'], 'only one instance was created');
  });

  test('a NON-singleton module may be added twice', async () => {
    const { runtime } = makeSingletonRuntime({ withExisting: false });
    const out = await runtime.interact([
      { id: 'a1', op: 'module.add', module: 'sipoc', phase: 'define' },
      { id: 'a2', op: 'module.add', module: 'sipoc', phase: 'define' },
    ]);
    assertEqual(out.ok, true, JSON.stringify(out));
  });
});

// ── Review-Befunde I2 / I3c ────────────────────────────────────────
// Im abgeschlossenen Projekt verwirft `stateManager.set` jeden
// Nicht-`settings.`-Schreibzugriff still. `module.add` meldete daraufhin
// `ok: true` mit einer Phantom-Id, und `module.remove` antwortete mit
// `unknown_instance` MIT dieser Instanz-Id in `available`.
suite('api runtime — the completed project is an honest error (I2 / I3c)', () => {
  // Stufe 6 des Prüfers (api-validate.js) fängt das abgeschlossene Projekt
  // jetzt VOR jedem Seiteneffekt ab — die Antwort ist deshalb die
  // Stapel-Validierungsform (`cause.error`), nicht mehr ein Pro-Aktion-Fehler
  // in `results[0]`. Die Laufzeitprüfungen in api-ops.js bleiben als
  // Verteidigung, laufen aber über den normalen `interact()`-Pfad nie mehr an,
  // weil die Prüfung immer zuerst läuft.
  test('module.add reports project_completed instead of a phantom instance', async () => {
    const { runtime, log } = makeRuntime({ completed: true });
    const out = await runtime.interact({ op: 'module.add', module: 'worksheet', phase: 'data' });
    assertEqual(out.ok, false);
    assertEqual(out.cause.error, 'project_completed');
    assertEqual(out.results, undefined, 'no invented instanceId — nothing ran at all');
    assertDeepEqual(log, ['consent'], 'the host was never asked to write');
  });

  test('module.remove reports project_completed, not a self-contradicting unknown_instance', async () => {
    const { runtime } = makeRuntime({ completed: true });
    const out = await runtime.interact({ op: 'module.remove', instance: 'fw-1' });
    assertEqual(out.ok, false);
    assertEqual(out.cause.error, 'project_completed');
    assertEqual(out.cause.available, undefined,
      'the old answer listed the very instance it called unknown');
  });

  test('every completed-project error still carries the contract version', async () => {
    const { runtime } = makeRuntime({ completed: true });
    const out = await runtime.interact({ op: 'module.add', module: 'worksheet', phase: 'data' });
    assertEqual(out.contract, CONTRACT_VERSION);
  });

  test('a host that cannot find the new instance reports op_failed, not an invented id', async () => {
    const { runtime } = makeRuntime();
    const out = await runtime.interact({ op: 'module.add', module: 'worksheet', phase: 'data' });
    assertEqual(out.ok, true, 'control: the normal path still works');
    // Now the same action against a host whose write silently vanished.
    const broken = createApiRuntime({
      stateManager: { getActiveProjectId: () => 'p-1', get: () => ({}), set: () => {}, saveNow: () => {}, flushNow: async () => {} },
      revisions: alreadyReadEverything(),
      moduleRegistry: { getAll: () => DEFS, get: (id) => DEFS.find(d => d.id === id), getActiveCycle: () => 'dmaic' },
      i18n: I18N,
      registry: REGISTRY,
      getHelp: async () => null,
      appVersion: '1.2.3',
      consent: { ensure: async () => ({ ok: true }) },
      host: {
        isCompleted: () => false,
        getCurrentView: () => null,
        openInstance: async () => null,
        getViewmodel: async () => null,
        addInstance: async () => null,          // locate() found nothing
        removeInstance: async () => true,
        settle: async () => {},
        isMounted: () => true,
      },
    });
    const out2 = await broken.interact({ op: 'module.add', module: 'worksheet', phase: 'data' });
    assertEqual(out2.ok, false);
    assertEqual(out2.results[0].error, 'op_failed');
    assertEqual(out2.results[0].result, undefined);
  });
});

// ── Review-Befund I7 ───────────────────────────────────────────────
// Das Tor dedupliziert den Dialog, die Laufzeit nichts: Stapel B prüfte gegen
// eine `world`-Momentaufnahme ohne die laufenden Effekte von Stapel A — ein
// TOCTOU zwischen Prüfung und Ausführung.
suite('api runtime — concurrent calls are serialized (I7)', () => {
  test('two overlapping batches do not interleave their side effects', async () => {
    const { runtime, log } = makeRuntime({ slowAdd: true });
    const first = runtime.interact({ op: 'module.add', module: 'worksheet', phase: 'data' });
    const second = runtime.interact({ op: 'module.add', module: 'sipoc', phase: 'define' });
    const [a, b] = await Promise.all([first, second]);
    assertEqual(a.ok, true, JSON.stringify(a));
    assertEqual(b.ok, true, JSON.stringify(b));
    assertDeepEqual(log, [
      'consent', 'add-start:worksheet:data', 'add-end:worksheet',
      'consent', 'add-start:sipoc:define', 'add-end:sipoc',
    ], 'the second batch starts only after the first has finished');
  });

  test('a failing batch does not poison the queue for the next caller', async () => {
    const { runtime } = makeRuntime({ slowAdd: true });
    const bad = runtime.interact({ op: 'nope' });
    const good = runtime.interact({ op: 'catalog.read' });
    const [a, b] = await Promise.all([bad, good]);
    assertEqual(a.ok, false);
    assertEqual(b.ok, true, JSON.stringify(b));
  });
});

// Abbruch an der Warteschlange vorbei: ein Lauf, der bis zum Abbruch hängt,
// hielte sonst die Kette an und seinen eigenen Abbruch hinter sich.
suite('api runtime — Abbruch-Stapel umgehen die Kette', () => {
  const taskActions = {
    read: { params: [], returns: 'object', help: '' },
    compute: { target: 'asyncTask', task: 'compute', op: 'start', params: [{ name: 'command', type: 'object', optional: false, help: '' }], returns: 'any', help: '' },
    'compute.cancel': { target: 'asyncTask', task: 'compute', op: 'cancel', params: [], returns: '{ cancelled: boolean }', help: '' },
    'sub.cancel': { params: [], returns: 'void', help: '' },
  };
  const registry = { 'five-why': { available: true, actions: taskActions, fields: {} } };
  const settleWithin = (p, ms = 300) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('hängt in der Kette')), ms))]);

  /** Ein Viewmodel, dessen Task `hang` bis zum Abbruch hängt, sonst nach ein paar Ticks endet. */
  function makeVm(log, { hang }) {
    let release = null;
    return {
      _asyncTaskHost: {
        start: async () => {
          log.push('start-begin');
          if (hang) await new Promise((r) => { release = r; });
          else await tick(10);
          log.push('start-end');
          return hang ? { status: 'cancelled' } : { status: 'done', value: 7 };
        },
        cancel: () => { log.push('cancel'); const had = release !== null; if (release) release(); release = null; return had; },
      },
      'sub.cancel': () => { log.push('sub-cancel'); return null; },
      read: () => { log.push('read'); return {}; },
    };
  }
  const start = { op: 'instance.call', instance: 'fw-1', method: 'compute', args: [{}] };
  const cancel = { op: 'instance.call', instance: 'fw-1', method: 'compute.cancel', args: [] };

  test('ein reiner Abbruch-Stapel läuft an einem hängenden Lauf vorbei', async () => {
    const log = [];
    const { runtime } = makeRuntime({ registry, viewmodel: makeVm(log, { hang: true }) });
    const started = runtime.interact(start);
    await tick(20);
    const cancelled = await settleWithin(runtime.interact(cancel));
    assertEqual(cancelled.ok, true, JSON.stringify(cancelled));
    assertDeepEqual(cancelled.results[0].result.value, { cancelled: true });
    const r = await settleWithin(started);
    assertDeepEqual(r.results[0].result.value, { cancelled: true });
  });

  test('ein Abbruch-Stapel lässt die Verlaufsgruppe des laufenden Stapels offen', async () => {
    const log = [];
    const vm = makeVm(log, { hang: true });
    // Der Abbruch meldet nur; der hängende Lauf endet erst, wenn der Test ihn freigibt.
    let release = null;
    vm._asyncTaskHost.start = async () => {
      await new Promise((r) => { release = r; });
      return { status: 'cancelled' };
    };
    vm._asyncTaskHost.cancel = () => true;
    const { runtime, history } = makeRuntime({ registry, viewmodel: vm });
    const started = runtime.interact(start);
    await tick(20);
    assertDeepEqual(history, ['begin:fw-1'], 'der laufende Stapel hat seine Gruppe geöffnet');
    const cancelled = await settleWithin(runtime.interact(cancel));
    assertEqual(cancelled.ok, true, JSON.stringify(cancelled));
    assertDeepEqual(history, ['begin:fw-1'], 'der Abbruch öffnet und schließt keine Gruppe');
    release();
    await settleWithin(started);
    assertDeepEqual(history, ['begin:fw-1', 'end:fw-1'], 'geschlossen genau einmal, am Ende des äußeren Stapels');
  });

  test('ein Stapel mit Abbruch und anderer Aktion bleibt in der Kette', async () => {
    const log = [];
    const { runtime } = makeRuntime({ registry, viewmodel: makeVm(log, { hang: false }) });
    const first = runtime.interact(start);
    await tick(2);
    const mixed = runtime.interact([cancel, { op: 'instance.call', instance: 'fw-1', method: 'read', args: [] }]);
    await Promise.all([first, mixed]);
    assertDeepEqual(log, ['start-begin', 'start-end', 'cancel', 'read'], 'der gemischte Stapel wartet auf den laufenden');
  });

  test('ein späterer Aufruf überholt ein .cancel der Kette nicht', async () => {
    const log = [];
    const { runtime } = makeRuntime({ registry, viewmodel: makeVm(log, { hang: false }) });
    const sub = runtime.interact({ op: 'instance.call', instance: 'fw-1', method: 'sub.cancel', args: [] });
    const next = runtime.interact({ op: 'instance.call', instance: 'fw-1', method: 'read', args: [] });
    await Promise.all([sub, next]);
    assertDeepEqual(log, ['sub-cancel', 'read'], 'die Reihenfolge der Aufrufe bleibt');
  });

  test('verweigerte Einwilligung bei einem cancel-förmigen Nicht-Task-Stapel fragt genau einmal', async () => {
    const log = [];
    const { runtime, log: calls } = makeRuntime({ registry, denied: true, viewmodel: makeVm(log, { hang: false }) });
    const out = await runtime.interact({ op: 'instance.call', instance: 'fw-1', method: 'sub.cancel', args: [] });
    assertEqual(out.ok, false);
    assertEqual(out.error, 'consent_denied');
    assertEqual(calls.filter((e) => e === 'consent').length, 1, 'ensure genau einmal');
    assertDeepEqual(log, []);
  });

  test('Widerruf während des Wartens: ein cancel-förmiger Nicht-Task-Stapel läuft nicht und fragt erneut', async () => {
    const log = [];
    let revoked = false;
    const { runtime, log: calls } = makeRuntime({ registry, denied: () => revoked, viewmodel: makeVm(log, { hang: false }) });
    const first = runtime.interact(start);
    await tick(2);
    const sub = runtime.interact({ op: 'instance.call', instance: 'fw-1', method: 'sub.cancel', args: [] });
    await tick(1);
    revoked = true;
    const out = await sub;
    await first;
    assertEqual(out.ok, false);
    assertEqual(out.error, 'consent_denied');
    assertTrue(!log.includes('sub-cancel'), 'sub.cancel lief trotz Widerruf');
    assertEqual(calls.filter((e) => e === 'consent').length, 3, 'start, Entscheidung, erneute Prüfung im Platz');
  });

  test('ein echter Abbruch fragt die Einwilligung genau einmal', async () => {
    const log = [];
    const { runtime, log: calls } = makeRuntime({ registry, viewmodel: makeVm(log, { hang: false }) });
    const out = await runtime.interact(cancel);
    assertEqual(out.ok, true, JSON.stringify(out));
    assertEqual(calls.filter((e) => e === 'consent').length, 1, 'ensure genau einmal');
  });

  test('.cancel einer Nicht-Task-Methode bleibt in der Kette', async () => {
    const log = [];
    const { runtime } = makeRuntime({ registry, viewmodel: makeVm(log, { hang: false }) });
    const first = runtime.interact(start);
    await tick(2);
    const sub = runtime.interact({ op: 'instance.call', instance: 'fw-1', method: 'sub.cancel', args: [] });
    await Promise.all([first, sub]);
    assertDeepEqual(log, ['start-begin', 'start-end', 'sub-cancel'], 'sub.cancel ist kein Task-Abbruch');
  });
});

// ── Review-Befund I8 ───────────────────────────────────────────────
// Die Doku sagt, `interact()` gebe „nie eine unbehandelte Ausnahme nach
// außen" — der `try/catch` lag aber nur um den Op-Aufruf. Außerhalb lagen
// `consent.ensure()`, `buildWorld`, `validateBatch`, `resolveRefs` und
// `describeSurface()`.
suite('api runtime — no raw exception ever leaves interact() (I8)', () => {
  /** A runtime whose consent gate throws (a blocked `stateManager.set`). */
  function makeThrowing(where) {
    const throwing = () => { throw new Error(`boom in ${where}`); };
    return createApiRuntime({
      stateManager: { getActiveProjectId: () => 'p-1', get: () => (where === 'world' ? throwing() : ({})), set: () => {}, saveNow: () => {}, flushNow: async () => {} },
      moduleRegistry: {
        getAll: () => (where === 'world' ? throwing() : DEFS),
        get: (id) => DEFS.find(d => d.id === id),
        getActiveCycle: () => 'dmaic',
      },
      i18n: I18N,
      registry: REGISTRY,
      getHelp: async () => null,
      appVersion: '1.2.3',
      consent: { ensure: async () => (where === 'consent' ? throwing() : { ok: true }) },
      host: {
        isCompleted: () => false,
        getCurrentView: () => (where === 'view' ? throwing() : null),
        openInstance: async () => null,
        getViewmodel: async () => null,
        addInstance: async () => null,
        removeInstance: async () => true,
      },
    });
  }

  test('a throwing consent gate becomes surface_failed with the contract version', async () => {
    const out = await makeThrowing('consent').interact();
    assertEqual(out.ok, false);
    assertEqual(out.error, 'surface_failed');
    assertEqual(out.contract, CONTRACT_VERSION);
    assertTrue(out.message.includes('boom in consent'), out.message);
  });

  test('a throwing host.getCurrentView in the surface description becomes surface_failed', async () => {
    const out = await makeThrowing('view').interact();
    assertEqual(out.ok, false);
    assertEqual(out.error, 'surface_failed');
    assertEqual(out.contract, CONTRACT_VERSION);
  });

  test('a throwing buildWorld becomes surface_failed', async () => {
    const out = await makeThrowing('world').interact({ op: 'catalog.read' });
    assertEqual(out.ok, false);
    assertEqual(out.error, 'surface_failed');
    assertEqual(out.contract, CONTRACT_VERSION);
  });
});

// ── Review-Befund M2 ──────────────────────────────────────────────
// Die Laufzeit nannte bei einem Referenzfehler nur `{ id }` und verwarf
// `segment`/`path`, obwohl `resolveRefs` sie liefert — und `available`
// bedeutete in den zwei Fällen etwas Verschiedenes, ohne das zu sagen.
suite('api runtime — reference diagnostics name path and segment (M2)', () => {
  test('a path error names path AND the guilty segment, not just the id', async () => {
    const { runtime } = makeRuntime();
    // `instances` exists in the declared shape, so stage 4 lets this pass
    // (the shape check only looks at the FIRST array slot); index 9 does not
    // exist in the actual one-element list, so it fails at runtime.
    const out = await runtime.interact([
      { id: 'r1', op: 'project.read' },
      { id: 'r2', op: 'instance.open', instance: { $from: 'r1', path: 'instances.9.id' } },
    ]);
    assertEqual(out.results[1].error, 'unresolved_ref');
    // I18N here renders `key|<values joined>`: id, path, segment.
    assertEqual(out.results[1].message, 'api.errors.unresolvedRefPath|r1,instances.9.id,9');
  });

  test('the two meanings of available are separated by the message key', async () => {
    const { runtime } = makeRuntime();
    // A path error on an OBJECT level: `available` are the keys of that
    // level, and the message says so — unlike the id case, where the same
    // field holds the action ids.
    const out = await runtime.interact([
      { id: 'r1', op: 'module.describe', module: 'worksheet' },
      { id: 'r2', op: 'instance.open', instance: { $from: 'r1', path: 'prose.nope' } },
    ]);
    assertEqual(out.results[1].error, 'unresolved_ref');
    assertTrue(out.results[1].message.startsWith('api.errors.unresolvedRefPath|'), out.results[1].message);
  });
});

suite('api runtime — interact() liefert das API-Briefing', () => {
  test('das Briefing kommt aus api-briefing-text.js, in der aktiven Sprache und ohne Renderer-Markup', async () => {
    const asked = [];
    const { runtime } = makeRuntime({ getHelp: async (id) => { asked.push(id); return null; } });
    const out = await runtime.interact();
    assertTrue(out.briefing.includes('Externe API-Clients'), out.briefing.slice(0, 200));
    assertEqual(out.briefing.includes('{{term:'), false);
    assertDeepEqual(asked, [], 'das Hilfesystem ist nicht mehr die Quelle');
  });
});

// ── ok heißt „angewandt und gespeichert" ────────────────────────────
// `ok: true` heißt „angewandt und gespeichert": ein Stapel, der geschrieben hat, muss
// `stateManager.flushNow()` EINMAL rufen, bevor die Antwort rausgeht — ein
// nur lesender Stapel zahlt den Preis nicht — sonst kostete jedes read()
// einen Schreibzugriff auf IndexedDB.
suite('api runtime — ok heißt „angewandt und gespeichert"', () => {
  // `five-why` muss hier api-reif sein (anders als in der geteilten
  // REGISTRY oben), damit `instance.call` gegen `fw-1` die Validierung
  // passiert und der Unterschied lesend/schreibend überhaupt sichtbar wird.
  const FLUSH_REGISTRY = {
    'five-why': { available: true, 
                  actions: { read: { params: [], returns: 'object', help: 'liest' },
                             setProblem: { params: [{ name: 'text', type: 'string', optional: false, help: '' }],
                                           returns: 'boolean', help: '' } },
                  fields: {} },
  };

  /** Wie `makeRuntime`, aber mit einem zählenden `flushNow`. */
  function makeFlushRuntime(overrides = {}) {
    let flushes = 0;
    const { runtime } = makeRuntime({
      ...overrides,
      registry: { ...FLUSH_REGISTRY, ...overrides.registry },
      stateManager: { flushNow: async () => { flushes += 1; }, ...overrides.stateManager },
    });
    return { runtime, flushesRef: () => flushes };
  }

  test('ein schreibender Stapel speichert beide Hälften: erst saveNow, dann flushNow', async () => {
    const calls = [];
    const { runtime } = makeRuntime({ stateManager: {
      saveNow: () => calls.push('saveNow'),
      flushNow: async () => { calls.push('flushNow'); },
    } });
    const out = await runtime.interact([{ op: 'module.add', module: 'worksheet' }]);
    assertEqual(out.ok, true, JSON.stringify(out));
    assertDeepEqual(calls, ['saveNow', 'flushNow']);
  });

  test('ein nur lesender Stapel speichert nichts', async () => {
    const calls = [];
    const { runtime } = makeRuntime({ stateManager: {
      saveNow: () => calls.push('saveNow'),
      flushNow: async () => { calls.push('flushNow'); },
    } });
    await runtime.interact([{ op: 'project.read' }]);
    assertDeepEqual(calls, []);
  });

  test('ein schreibender Stapel flusht den Zustand, bevor er antwortet', async () => {
    const { runtime, flushesRef } = makeFlushRuntime();
    const res = await runtime.interact([{ op: 'module.add', module: 'five-why' }]);
    assertEqual(res.ok, true, JSON.stringify(res));
    assertEqual(flushesRef(), 1, 'genau ein Flush je Stapel, nicht je Aktion');
  });

  test('zwei Schreibaktionen in einem Stapel flushen EINMAL', async () => {
    const { runtime, flushesRef } = makeFlushRuntime();
    await runtime.interact([
      { op: 'module.add', module: 'worksheet' },
      { op: 'module.remove', instance: 'fw-1' },
    ]);
    assertEqual(flushesRef(), 1);
  });

  test('ein nur lesender Stapel flusht nicht', async () => {
    const { runtime, flushesRef } = makeFlushRuntime();
    await runtime.interact([{ op: 'project.read' }, { op: 'catalog.read' }]);
    assertEqual(flushesRef(), 0, 'ein Lesestapel zahlt den Preis nicht');
  });

  test('instance.call mit method "read" gilt als lesend, jede andere Methode als schreibend', async () => {
    const { runtime, flushesRef } = makeFlushRuntime({ viewmodel: { read: () => 'ok', setProblem: () => true } });

    await runtime.interact([{ op: 'instance.call', instance: 'fw-1', method: 'read', args: [] }]);
    assertEqual(flushesRef(), 0);

    await runtime.interact([{ op: 'instance.call', instance: 'fw-1', method: 'setProblem', args: ['x'] }]);
    assertEqual(flushesRef(), 1);
  });

  test('ein Stapel, der mitten drin scheitert, flusht trotzdem', async () => {
    // Der Stapel gibt Teilergebnisse zurück. Was passiert IST, muss auch auf
    // Platte sein; sonst verliert der API-Client genau die Hälfte, die ihm die
    // Antwort als erfolgreich meldet.
    //
    // `nicht-existent` als literaler Bezeichner würde Stufe 5 der Validierung
    // VOR jedem Seiteneffekt abweisen — der ganze Stapel liefe nie
    // an, und der Fall testete nichts über das Flushen. Deshalb hier ein
    // Scheitern, das erst im Vollzug passiert: `setProblem` ist der
    // Registry nach eine gültige Methode, die Viewmodel-Implementierung
    // wirft aber zur Laufzeit (`op_failed`).
    const { runtime, flushesRef } = makeFlushRuntime({
      viewmodel: { setProblem: () => { throw new Error('boom'); } },
    });

    const res = await runtime.interact([
      { op: 'module.add', module: 'worksheet' },
      { op: 'instance.call', instance: 'fw-1', method: 'setProblem', args: ['x'] },
    ]);

    assertEqual(res.ok, false, JSON.stringify(res));
    assertEqual(flushesRef(), 1);
  });

  // ── Fixrunde 1, Important-Befund ────────────────────────────────────
  // `await stateManager.flushNow()` lag ungeschützt in `runInteract`, das
  // unter `.catch(surfaceFailure)` hängt (Serialisierungskette). Lehnte
  // `flushNow()` ab, gingen die bereits gebauten `results` eines
  // erfolgreichen Schreibvorgangs verloren, und der API-Client sah nur einen
  // generischen `surface_failed` — und konnte einen bereits gelandeten
  // Schreibvorgang für nicht passiert halten und wiederholen.
  test('ein ablehnendes flushNow meldet flush_failed MIT den bereits gebauten results', async () => {
    const { runtime } = makeFlushRuntime({
      stateManager: { flushNow: async () => { throw new Error('IndexedDB-Quota überschritten'); } },
    });

    const res = await runtime.interact([{ op: 'module.add', module: 'worksheet' }]);

    assertEqual(res.ok, false, JSON.stringify(res));
    assertEqual(res.error, 'flush_failed');
    assertEqual(res.contract, CONTRACT_VERSION);
    assertTrue(res.message.includes('IndexedDB-Quota überschritten'), res.message);
    // Der Schreibvorgang IST gelandet (sonst gäbe es gar kein flushNow) —
    // die results dürfen nicht verloren gehen, sonst hält der API-Client ihn für
    // nicht passiert und wiederholt ihn.
    assertEqual(res.results?.length, 1);
    assertEqual(res.results[0].ok, true);
    assertEqual(res.results[0].result.module, 'worksheet');
  });

  test('ein werfendes saveNow meldet flush_failed MIT den bereits gebauten results', async () => {
    const { runtime } = makeFlushRuntime({
      stateManager: { saveNow: () => { throw new Error('Speichern fehlgeschlagen'); } },
    });

    const res = await runtime.interact([{ op: 'module.add', module: 'worksheet' }]);

    assertEqual(res.ok, false, JSON.stringify(res));
    assertEqual(res.error, 'flush_failed');
    assertTrue(res.message.includes('Speichern fehlgeschlagen'), res.message);
    assertEqual(res.results?.length, 1);
    assertEqual(res.results[0].ok, true);
  });
});

suite('api runtime — Vermerk ohne Mount', () => {
  const WS = { instanceId: 'ws-1', moduleId: 'worksheet', order: 0 };
  const settable = { worksheet: { ...REGISTRY.worksheet, settable: ['x'] } };

  /**
   * Ein Dienst, der ohne Mount schreibt: `setModuleState` dreht die Revision
   * sofort, ein `settle` hätte nichts mehr zu tun.
   */
  function setup({ mounted }) {
    let made;
    const service = {
      read: async () => ({ x: 0 }),
      write: async (id) => {
        made.revs.set(id, (made.revs.get(id) ?? 0) + 1);
        return { mounted, result: { x: 1 } };
      },
    };
    made = makeRuntime({ primed: false, instances: [WS], registry: settable,
      instancesService: service, isMounted: () => mounted });
    return made;
  }

  test('nicht gemountet: kein settle, der Merker steht direkt; das nächste instance.set ist nicht veraltet', async () => {
    const { runtime, settles } = setup({ mounted: false });
    assertEqual((await runtime.interact([{ op: 'instance.call', instance: 'ws-1', method: 'read' }])).ok, true);
    const first = await runtime.interact([{ op: 'instance.set', instance: 'ws-1', values: { x: 1 } }]);
    assertEqual(first.ok, true, JSON.stringify(first));
    const second = await runtime.interact([{ op: 'instance.set', instance: 'ws-1', values: { x: 2 } }]);
    assertEqual(second.ok, true, JSON.stringify(second));
    assertDeepEqual(settles, []);
  });

  test('gemountet: settle(id) vor jedem Vermerk wie bisher', async () => {
    const { runtime, settles } = setup({ mounted: true });
    await runtime.interact([{ op: 'instance.call', instance: 'ws-1', method: 'read' }]);
    const out = await runtime.interact([{ op: 'instance.set', instance: 'ws-1', values: { x: 1 } }]);
    assertEqual(out.ok, true, JSON.stringify(out));
    // read; vor dem ersten Schreiben (Journal); nach dem Schreiben (Vermerk).
    assertDeepEqual(settles, ['ws-1', 'ws-1', 'ws-1']);
  });
});

suite('api runtime — Lesen ohne gespeicherten Zustand', () => {
  test('read ohne Stand → Öffnen und Verlassen legen die Vorgabe ab → instance.set ohne neues read ist nicht veraltet', async () => {
    const Doc = defineModel({ fields: { title: text() }, view: { zoom: number({ default: 1 }) } });
    const entry = schemaApiEntry(Doc, {});
    const mod = {
      Model: Doc,
      apiEntry: entry,
      loadDetached: (json, ctx) => initialModel(Doc, json, undefined, ctx),
      readDetached: (model) => model.toJSON(),
    };
    const defs = [{ id: 'doc', phase: 'define', cycles: { dmaic: { phase: 'define' } } }];
    const phases = { define: [{ instanceId: 'd-1', moduleId: 'doc', order: 0 }] };
    const sm = {
      _moduleCache: new Map(),
      _state: { phases },
      get: (p) => (p === 'phases' ? phases : p.startsWith('phases.') ? phases[p.slice(7)] : undefined),
      getModuleState(id) { return this._moduleCache.get(id) ?? null; },
      setModuleState(id, s) { this._moduleCache.set(id, structuredClone(s)); },
      isCompleted: () => false,
      getProjectCycle: () => 'dmaic',
      getModuleRevision: StateManager.prototype.getModuleRevision,
      getStructureRevision: StateManager.prototype.getStructureRevision,
      saveNow: () => {},
      flushNow: async () => {},
    };
    const moduleRegistry = {
      getAll: () => defs, get: (id) => defs.find((d) => d.id === id), getActiveCycle: () => 'dmaic',
      loadModule: async () => mod,
    };
    const instances = createInstances({
      stateManager: sm, moduleRegistry, eventBus: { emit() {} }, createSource: () => NO_SOURCE,
      workspace: { getLiveViewmodel: () => null, isPending: () => false, whenInstanceReady: async () => null },
    });
    const runtime = createApiRuntime({
      stateManager: sm, moduleRegistry, i18n: I18N, getHelp: async () => null, appVersion: '1.2.3',
      registry: { doc: { available: true, schema: true, actions: {}, fields: {} } },
      instances,
      consent: { ensure: async () => ({ ok: true }) },
      host: {
        isCompleted: () => false, getCurrentView: () => null,
        getViewmodel: async () => { throw new Error('kein Ansichtswechsel erwartet'); },
        isMounted: () => false, settle: async () => { throw new Error('kein settle erwartet'); },
      },
    });
    const read = await runtime.interact([{ op: 'instance.call', instance: 'd-1', method: 'read' }]);
    assertEqual(read.ok, true, JSON.stringify(read));
    // Der Nutzer öffnet die Instanz und verlässt sie: der Mount lädt die Vorgabe, das Verlassen speichert sie.
    sm.setModuleState('d-1', initialModel(Doc, null, undefined, { stateManager: sm }).toJSON());
    const set = await runtime.interact([{ op: 'instance.set', instance: 'd-1', values: { title: 'Neu' } }]);
    assertEqual(set.ok, true, JSON.stringify(set));
    assertEqual(sm.getModuleState('d-1').title, 'Neu');
  });
});

suite('api runtime — Toast für Änderungen im Hintergrund', () => {
  const ws = (n) => ({ instanceId: `ws-${n}`, moduleId: 'worksheet', order: n });
  const write = (instance) => ({ op: 'instance.call', instance, method: 'importCsv', args: ['a;b'] });
  const read = (instance) => ({ op: 'instance.call', instance, method: 'read' });
  const make = (opts = {}) => makeRuntime({
    instances: [ws(1), ws(2), ws(3)],
    viewmodel: { read: () => ({}), importCsv: () => true },
    ...opts,
  });

  test('ein Stapel auf eine nicht angezeigte Instanz meldet genau einmal', async () => {
    const { runtime, notified } = make();
    await runtime.interact([write('ws-1')]);
    assertDeepEqual(notified, [['ws-1']]);
  });

  test('drei Instanzen: ein Aufruf mit drei ids in der Reihenfolge der ersten Änderung', async () => {
    const { runtime, notified } = make();
    await runtime.interact([write('ws-2'), write('ws-1'), write('ws-3')]);
    assertDeepEqual(notified, [['ws-2', 'ws-1', 'ws-3']]);
  });

  test('a module stack reports the change; with quiet it does not', async () => {
    const { runtime, notified } = make();
    const stack = [{ ...write('ws-1'), module: 'worksheet' }];
    const caller = { instanceId: 'cal', moduleId: 'dmaic-calendar' };
    assertEqual((await runtime.interactAsModule(stack, { ...caller, quiet: true })).ok, true);
    assertDeepEqual(notified, []);
    await runtime.interactAsModule(stack, caller);
    assertDeepEqual(notified, [['ws-1']]);
  });

  test('onBackgroundChange reports hidden changes even when a stack opens modules quietly', async () => {
    const { runtime, notified } = make({ displayed: (id) => id === 'ws-2' });
    const stack = [{ ...write('ws-1'), module: 'worksheet' }, { ...write('ws-2'), module: 'worksheet' }];
    const reported = [];
    const caller = { instanceId: 'kano-1', moduleId: 'kano', quiet: true, onBackgroundChange: (ids) => reported.push(ids) };
    const out = await runtime.interactAsModule(stack, caller);
    assertEqual(out.ok, true);
    assertDeepEqual(reported, [['ws-1']]);
    assertDeepEqual(notified, []);
  });

  test('onBackgroundChange is not called after a rollback', async () => {
    const { runtime, notified } = make({
      viewmodel: (id) => ({ read: () => ({}), importCsv: () => { if (id === 'ws-2') throw new Error('kaputt'); return true; } }),
    });
    const stack = [{ ...write('ws-1'), module: 'worksheet' }, { ...write('ws-2'), module: 'worksheet' }];
    const reported = [];
    const out = await runtime.interactAsModule(stack,
      { instanceId: 'kano-1', moduleId: 'kano', onBackgroundChange: (ids) => reported.push(ids) });
    assertEqual(out.ok, false);
    assertDeepEqual(reported, []);
    assertDeepEqual(notified, []);
  });

  test('die angezeigte Instanz meldet nichts, entschieden am Ende des Aufrufs', async () => {
    const { runtime, notified } = make({ displayed: (id) => id === 'ws-1' });
    await runtime.interact([write('ws-1')]);
    assertDeepEqual(notified, []);
  });

  test('angezeigte und andere gemischt: nur die anderen', async () => {
    const { runtime, notified } = make({ displayed: (id) => id === 'ws-1' });
    await runtime.interact([write('ws-1'), write('ws-2')]);
    assertDeepEqual(notified, [['ws-2']]);
  });

  test('nur lesen meldet nichts', async () => {
    const { runtime, notified } = make();
    await runtime.interact([read('ws-1')]);
    assertDeepEqual(notified, []);
  });

  test('no toast after rollback', async () => {
    // Scheitert die zweite Aktion, ist die wirksame erste zurückgenommen:
    // es gibt keine Änderung, die zu melden wäre.
    const { runtime, notified } = make({
      viewmodel: (id) => ({ read: () => ({}), importCsv: () => { if (id === 'ws-2') throw new Error('kaputt'); return true; } }),
    });
    const out = await runtime.interact([write('ws-1'), write('ws-2')]);
    assertEqual(out.ok, false);
    assertEqual(out.rolledBack, true);
    assertDeepEqual(notified, []);
  });

  test('eine Instanz zweimal geändert steht einmal in der Liste', async () => {
    const { runtime, notified } = make();
    await runtime.interact([write('ws-1'), write('ws-1')]);
    assertDeepEqual(notified, [['ws-1']]);
  });

  test('abgeschlossenes Projekt: keine Änderung, kein Toast', async () => {
    const { runtime, notified } = make({ completed: true });
    await runtime.interact([write('ws-1')]);
    assertDeepEqual(notified, []);
  });

  test('ein werfender Toast lässt das Ergebnis des Stapels unberührt', async () => {
    const { runtime } = makeRuntime({
      instances: [ws(1)], viewmodel: { read: () => ({}), importCsv: () => true },
      notifyThrows: true,
    });
    const origWarn = console.warn;
    console.warn = () => {};
    let out;
    try { out = await runtime.interact([write('ws-1')]); } finally { console.warn = origWarn; }
    assertEqual(out.ok, true);
    assertEqual(out.results.length, 1);
  });

  test('flush_failed meldet die schon geänderten Instanzen trotzdem', async () => {
    const { runtime, notified } = make({ stateManager: { flushNow: async () => { throw new Error('quota'); } } });
    const out = await runtime.interact([write('ws-1')]);
    assertEqual(out.error, 'flush_failed');
    assertDeepEqual(notified, [['ws-1']]);
  });
});

suite('api runtime — interactAsModule (Modulweg)', () => {
  const WS1 = { instanceId: 'ws1', moduleId: 'worksheet', order: 0 };
  const RG1 = { instanceId: 'rg1', moduleId: 'worksheet', order: 1 };
  const CALLER = { instanceId: 'rg1', moduleId: 'random-generator' };
  const write = (instance) => ({ op: 'instance.call', module: 'worksheet', instance, method: 'importCsv', args: ['a;b'] });
  const read = (instance) => ({ op: 'instance.call', instance, method: 'read' });

  /** Ein Arbeitsblatt-Viewmodel, dessen Schreiben die Revision dreht. */
  function setup(opts = {}) {
    let made;
    const viewmodel = (id) => ({
      read: () => ({}),
      importCsv: () => {
        made.log.push(`importCsv:${id}`);
        made.revs.set(id, (made.revs.get(id) ?? 0) + 1);
        return true;
      },
      ...(opts.extra?.(id, () => made) ?? {}),
    });
    made = makeRuntime({ primed: false, viewmodel, instances: [WS1, RG1], ...opts.runtime });
    return made;
  }

  test('interactAsModule skips consent', async () => {
    const { runtime, log } = setup();
    const out = await runtime.interactAsModule([write('ws1')], CALLER);
    assertEqual(out.ok, true, JSON.stringify(out));
    assertEqual(out.contract, CONTRACT_VERSION);
    assertEqual(log.includes('consent'), false, 'das Einwilligungstor wurde nicht gefragt');
  });

  test('interactAsModule skips revision check', async () => {
    const { runtime } = setup();
    const out = await runtime.interactAsModule([write('ws1')], CALLER);
    assertEqual(out.ok, true, JSON.stringify(out));
    // Derselbe Aufbau auf dem API-Aufrufpfad: Lesen vor Schreiben gilt.
    const api = await setup().runtime.interact([write('ws1')]);
    assertEqual(api.results[0].error, 'stale_revision');
  });

  test('module write marks instance stale for api', async () => {
    const { runtime, settles } = setup();
    assertEqual((await runtime.interact([read('ws1')])).ok, true);
    assertEqual((await runtime.interactAsModule([write('ws1')], CALLER)).ok, true);
    assertTrue(settles.includes('ws1'), 'settle läuft auch auf dem Modulweg');
    const out = await runtime.interact([write('ws1')]);
    assertEqual(out.results[0].error, 'stale_revision');
  });

  test('module call without module field fails', async () => {
    const { runtime, log } = setup();
    const out = await runtime.interactAsModule(
      [{ op: 'instance.call', instance: 'ws1', method: 'importCsv', args: ['a;b'] }], CALLER);
    assertEqual(out.ok, false);
    assertEqual(out.error, 'validation_failed');
    assertEqual(out.index, 0);
    assertEqual(out.cause.error, ERRORS.MISSING_PARAM);
    assertEqual(log.some(e => e.startsWith('vm:')), false, 'nichts lief');
    const set = await runtime.interactAsModule([{ op: 'instance.set', instance: 'ws1', values: {} }], CALLER);
    assertEqual(set.cause.error, ERRORS.MISSING_PARAM);
    // API-Aufrufpfad: das Feld bleibt optional.
    await runtime.interact([read('ws1')]);
    const api = await runtime.interact([{ op: 'instance.call', instance: 'ws1', method: 'importCsv', args: ['a;b'] }]);
    assertEqual(api.ok, true, JSON.stringify(api));
  });

  test('nested call from running op runs inline', async () => {
    let inner = null;
    const registry = {
      worksheet: { ...REGISTRY.worksheet,
        actions: { ...REGISTRY.worksheet.actions,
          toWorksheet: { params: [], returns: 'boolean', help: '' } } },
    };
    const nested = setup({
      runtime: { primed: true, registry },
      extra: (id, get) => ({
        toWorksheet: async () => {
          inner = await get().runtime.interactAsModule([write('ws1')], CALLER);
          return inner.ok;
        },
      }),
    });
    const outer = nested.runtime.interact([{ op: 'instance.call', instance: 'rg1', method: 'toWorksheet' }]);
    const timeout = new Promise((resolve) => setTimeout(() => resolve('timeout'), 1000));
    const out = await Promise.race([outer, timeout]);
    assertTrue(out !== 'timeout', 'der äußere Lauf wartet nicht auf sich selbst');
    assertEqual(out.ok, true, JSON.stringify(out));
    assertEqual(out.results[0].result.value, true);
    assertEqual(inner?.ok, true, JSON.stringify(inner));
    assertTrue(nested.log.includes('importCsv:ws1'), 'das innere Schreiben lief');
  });

  test('a worksheet added by a run an api client started does not take the view', async () => {
    const add = [{ op: 'module.add', id: 'ws', module: 'worksheet' }];
    const registry = {
      worksheet: { ...REGISTRY.worksheet,
        actions: { ...REGISTRY.worksheet.actions,
          toWorksheet: { params: [], returns: 'boolean', help: '' } } },
    };
    const nested = setup({
      runtime: { primed: true, registry },
      extra: (id, get) => ({
        toWorksheet: async () => (await get().runtime.interactAsModule(add, CALLER)).ok,
      }),
    });
    const out = await nested.runtime.interact([{ op: 'instance.call', instance: 'rg1', method: 'toWorksheet' }]);
    assertEqual(out.ok, true, JSON.stringify(out));
    assertTrue(nested.log.includes('add-silent:worksheet'), nested.log.join(','));
  });

  test('a worksheet added by a button or directly by an api client is shown', async () => {
    const add = [{ op: 'module.add', id: 'ws', module: 'worksheet' }];
    const button = setup();
    assertEqual((await button.runtime.interactAsModule(add, CALLER)).ok, true);
    assertTrue(button.log.includes('add-end:worksheet'));
    assertEqual(button.log.includes('add-silent:worksheet'), false);
    const quiet = setup();
    assertEqual((await quiet.runtime.interactAsModule(add, { ...CALLER, quiet: true })).ok, true);
    assertTrue(quiet.log.includes('add-silent:worksheet'), 'a quiet stack leaves showing it to its caller');
    const client = makeRuntime();
    assertEqual((await client.runtime.interact(add)).ok, true);
    assertTrue(client.log.includes('add-end:worksheet'));
    assertEqual(client.log.includes('add-silent:worksheet'), false);
  });

  test('an inline call the op does not await finishes before the outer run flushes', async () => {
    const protocol = [];
    let pending = null;
    const registry = {
      worksheet: { ...REGISTRY.worksheet,
        actions: { ...REGISTRY.worksheet.actions,
          toWorksheet: { params: [], returns: 'boolean', help: '' } } },
    };
    let made;
    const viewmodel = (id) => ({
      read: () => ({}),
      importCsv: async () => {
        await tick(10);
        protocol.push(`importCsv:${id}`);
        return true;
      },
      toWorksheet: () => {
        // Fire and forget: die Op kehrt zurück, bevor der innere Stapel schreibt.
        pending = made.runtime.interactAsModule([write('ws1')], CALLER);
        protocol.push('outer-op-end');
        return true;
      },
    });
    made = makeRuntime({
      primed: true, registry, viewmodel, instances: [WS1, RG1],
      stateManager: { flushNow: async () => { protocol.push('flush'); } },
    });
    const out = await made.runtime.interact([{ op: 'instance.call', instance: 'rg1', method: 'toWorksheet' }]);
    assertEqual(out.ok, true, JSON.stringify(out));
    assertEqual((await pending).ok, true);
    assertDeepEqual(protocol, ['outer-op-end', 'importCsv:ws1', 'flush']);
    assertDeepEqual(made.notified, [['ws1', 'rg1']]);
  });

  test('unrelated module call during api op is queued', async () => {
    const protocol = [];
    let pending = null;
    const registry = {
      worksheet: { ...REGISTRY.worksheet,
        actions: { ...REGISTRY.worksheet.actions,
          toWorksheet: { params: [], returns: 'boolean', help: '' } } },
    };
    const made = setup({
      runtime: {
        primed: true, registry,
        stateManager: { flushNow: async () => { protocol.push('flush'); } },
      },
      extra: (id, get) => ({
        toWorksheet: async () => {
          protocol.push('outer-op-start');
          // Ein Nutzerklick in einer anderen Instanz, während die Op läuft.
          pending = get().runtime.interactAsModule([
            { op: 'instance.call', module: 'worksheet', instance: 'ws1', method: 'read' },
          ], { instanceId: 'other', moduleId: 'random-generator' }).then((r) => { protocol.push('inner-done'); return r; });
          await tick(10);
          protocol.push('outer-op-end');
          return true;
        },
      }),
    });
    const out = await made.runtime.interact([{ op: 'instance.call', instance: 'rg1', method: 'toWorksheet' }]);
    assertEqual(out.ok, true, JSON.stringify(out));
    const inner = await pending;
    assertEqual(inner.ok, true, JSON.stringify(inner));
    assertDeepEqual(protocol, ['outer-op-start', 'outer-op-end', 'flush', 'inner-done']);
  });

  test('a kernel call (no caller instance) during an op without target instance is queued', async () => {
    const protocol = [];
    let pending = null;
    let made;
    made = makeRuntime({
      primed: true, instances: [WS1],
      stateManager: { flushNow: async () => { protocol.push('flush'); } },
      getHelp: async () => {
        protocol.push('outer-op-start');
        // `module.describe` hat kein Ziel: die laufende Op trägt instanceId null.
        pending = made.runtime.interactAsModule([
          { op: 'instance.call', module: 'worksheet', instance: 'ws1', method: 'read' },
        ], { instanceId: null, moduleId: 'zeg-sheet' }).then((r) => { protocol.push('inner-done'); return r; });
        await tick(10);
        protocol.push('outer-op-end');
        return null;
      },
      viewmodel: () => ({ read: () => ({}) }),
    });
    const out = await made.runtime.interact([{ op: 'module.describe', module: 'worksheet' }])
      .then((r) => { protocol.push('outer-done'); return r; });
    assertEqual(out.ok, true, JSON.stringify(out));
    const inner = await pending;
    assertEqual(inner.ok, true, JSON.stringify(inner));
    // Eingereiht: der Kernstapel läuft erst nach dem äußeren Lauf, nicht in ihm.
    assertDeepEqual(protocol, ['outer-op-start', 'outer-op-end', 'outer-done', 'inner-done']);
  });

  test('module may not call viewmodel command of converted target', async () => {
    const registry = {
      worksheet: { ...REGISTRY.worksheet,
        actions: { ...REGISTRY.worksheet.actions,
          sortRows: { params: [], returns: 'boolean', help: '', target: 'viewmodel' },
          run: { params: [], returns: 'object', help: '', target: 'asyncTask', op: 'start' } } },
    };
    const make = () => setup({
      runtime: { primed: true, registry },
      extra: () => ({ sortRows: () => true }),
    });
    for (const method of ['sortRows', 'run']) {
      const { runtime, log } = make();
      const out = await runtime.interactAsModule(
        [{ op: 'instance.call', module: 'worksheet', instance: 'ws1', method }], CALLER);
      assertEqual(out.ok, false, method);
      assertEqual(out.cause?.error, ERRORS.NOT_MODULE_SURFACE, `${method}: ${JSON.stringify(out)}`);
      assertEqual(log.some(e => e.startsWith('vm:')), false, `${method}: nichts lief`);
    }
    // `module` als Referenz: das Zielmodul ist erst zur Laufzeit bekannt,
    // dieselbe Ablehnung kommt dann aus der Ausführung.
    const { runtime } = make();
    const viaRef = await runtime.interactAsModule([
      { op: 'module.add', id: 'w', module: 'worksheet' },
      { op: 'instance.call', module: { $from: 'w', path: 'module' },
        instance: { $from: 'w', path: 'instanceId' }, method: 'sortRows' },
    ], CALLER);
    assertEqual(viaRef.ok, false, JSON.stringify(viaRef));
    assertEqual(viaRef.results?.[1]?.error, ERRORS.NOT_MODULE_SURFACE, JSON.stringify(viaRef));
    // Der API-Aufrufpfad lässt beides zu.
    const api = make();
    const vm = await api.runtime.interact([{ op: 'instance.call', instance: 'ws1', method: 'sortRows' }]);
    assertEqual(vm.ok, true, JSON.stringify(vm));
    const task = await api.runtime.interact([{ op: 'instance.call', instance: 'ws1', method: 'run' }]);
    assertTrue(task.cause?.error !== ERRORS.NOT_MODULE_SURFACE
      && task.results?.[0]?.error !== ERRORS.NOT_MODULE_SURFACE, JSON.stringify(task));
  });

  test('completed project', async () => {
    const { runtime, log, history } = setup({ runtime: { completed: true } });
    const out = await runtime.interactAsModule([write('ws1')], CALLER);
    assertEqual(out.ok, false);
    assertEqual(out.cause.error, 'project_completed');
    assertEqual(out.results, undefined);
    assertDeepEqual(log, [], 'kein Schreibaufruf am Host, keine Einwilligung');
    assertDeepEqual(history, [], 'keine Verlaufsgruppe');
  });

  test('der Toast für nicht angezeigte Instanzen gilt auch für Modulaufrufe', async () => {
    const { runtime, notified } = setup();
    await runtime.interactAsModule([write('ws1')], CALLER);
    assertDeepEqual(notified, [['ws1']]);
  });

  test('ein Kerndienst (instanceId null, interactAsKernel) bekommt keinen Toast: kein API-Client hat geschrieben', async () => {
    const { runtime, notified } = setup();
    const out = await runtime.interactAsModule([write('ws1')], { instanceId: null, moduleId: 'zeg-sheet' });
    assertEqual(out.ok, true, JSON.stringify(out));
    assertDeepEqual(notified, []);
  });
});

suite('api runtime — Arbeitsblatt in der Phase des aufrufenden Moduls', () => {
  const FW = { instanceId: 'fw-1', moduleId: 'five-why' };
  const RG = { instanceId: 'rg1', moduleId: 'worksheet', order: 0 };

  test('ein Modul-Stapel legt ein Arbeitsblatt in der eigenen Phase an', async () => {
    const { runtime, log, phases } = makeRuntime({ primed: false });
    const out = await runtime.interactAsModule([{ op: 'module.add', id: 'ws', module: 'worksheet', phase: 'define' }], FW);
    assertEqual(out.ok, true, JSON.stringify(out));
    assertTrue(log.includes('add-start:worksheet:define'), log.join(','));
    assertTrue(phases.define.some((i) => i.moduleId === 'worksheet'), 'das Arbeitsblatt liegt in define');
  });

  test('derselbe Stapel eines API-Clients von außen bleibt bei unknown_phase', async () => {
    const { runtime, log } = makeRuntime();
    const out = await runtime.interact([{ op: 'module.add', id: 'ws', module: 'worksheet', phase: 'define' }]);
    assertEqual(out.ok, false);
    assertEqual(out.error, 'validation_failed');
    assertEqual(out.cause.error, ERRORS.UNKNOWN_PHASE);
    assertEqual(log.some((e) => e.startsWith('add-start')), false, 'nichts angelegt');
  });

  test('nur in die Phase des Aufrufers und nur für Arbeitsblätter', async () => {
    const { runtime, log } = makeRuntime({ primed: false, instances: [RG] });
    const other = await runtime.interactAsModule([{ op: 'module.add', module: 'worksheet', phase: 'measure' }], FW);
    assertEqual(other.cause?.error, ERRORS.UNKNOWN_PHASE, JSON.stringify(other));
    const sipoc = await runtime.interactAsModule([{ op: 'module.add', module: 'sipoc', phase: 'data' }],
      { instanceId: 'rg1', moduleId: 'worksheet' });
    assertEqual(sipoc.cause?.error, ERRORS.UNKNOWN_PHASE, JSON.stringify(sipoc));
    assertEqual(log.some((e) => e.startsWith('add-start')), false, 'nichts angelegt');
  });
});

suite('api runtime — ganz oder gar nicht', () => {
  const WS1 = { instanceId: 'ws1', moduleId: 'worksheet', order: 0 };
  const WS2 = { instanceId: 'ws2', moduleId: 'worksheet', order: 1 };
  const RG1 = { instanceId: 'rg1', moduleId: 'worksheet', order: 2 };
  const CALLER = { instanceId: 'rg1', moduleId: 'random-generator' };
  const write = (instance, extra = {}) => ({ op: 'instance.call', instance, method: 'importCsv', args: ['a;b'], ...extra });
  const registry = {
    worksheet: { ...REGISTRY.worksheet,
      actions: { ...REGISTRY.worksheet.actions,
        toWorksheet: { params: [], returns: 'boolean', help: '' },
        compute: { target: 'asyncTask', task: 'compute', op: 'start',
                   params: [{ name: 'command', type: 'object', optional: false, help: '' }], returns: 'any', help: '' } } },
  };

  /**
   * Arbeitsblätter, deren `importCsv` den gespeicherten Zustand schreibt;
   * an `ws2` wirft es. `extra(id, get)` ergänzt das Viewmodel.
   */
  function setup({ extra = () => ({}), runtime: opts = {} } = {}) {
    let made;
    const viewmodel = (id) => ({
      read: () => ({}),
      importCsv: () => {
        if (id === 'ws2') throw new Error('kaputt');
        made.moduleStates.set(id, { rows: (made.moduleStates.get(id)?.rows ?? 0) + 1 });
        return true;
      },
      ...extra(id, () => made),
    });
    made = makeRuntime({ viewmodel, registry, instances: [WS1, WS2, RG1], ...opts });
    made.moduleStates.set('ws1', { rows: 1 });
    return made;
  }

  test('runtime failure rolls back earlier writes', async () => {
    const { runtime, moduleStates, live } = setup();
    const out = await runtime.interact([write('ws1'), write('ws2')]);
    assertEqual(out.ok, false, JSON.stringify(out));
    assertEqual(out.rolledBack, true);
    assertEqual(out.contract, CONTRACT_VERSION);
    assertEqual(out.results.length, 2);
    assertEqual(out.results[1].error, ERRORS.CALL_FAILED);
    assertDeepEqual(moduleStates.get('ws1'), { rows: 1 });
    // Eine eingehängte Instanz bekommt den alten Stand auch ins lebende Model.
    assertDeepEqual(live, [['ws1', { rows: 1 }]]);
  });

  test('a module stack is rolled back the same way', async () => {
    const { runtime, moduleStates } = setup();
    const out = await runtime.interactAsModule([
      write('ws1', { module: 'worksheet' }), write('ws2', { module: 'worksheet' }),
    ], CALLER);
    assertEqual(out.ok, false, JSON.stringify(out));
    assertEqual(out.rolledBack, true);
    assertDeepEqual(moduleStates.get('ws1'), { rows: 1 });
  });

  test('an authorized scoped stack rolls back on ordinary runtime failure', async () => {
    const { runtime, moduleStates } = setup();
    const client = runtime.createLocalApiClient({ projectId: 'p-1', authorized: () => true });
    const read = (instance) => ({ op: 'instance.call', instance, method: 'read' });
    assertEqual((await client.interact([read('ws1'), read('ws2')])).ok, true);
    const out = await client.interact([write('ws1'), write('ws2')]);
    assertEqual(out.results?.[1]?.error, ERRORS.CALL_FAILED, JSON.stringify(out));
    assertEqual(out.rolledBack, true);
    assertDeepEqual(moduleStates.get('ws1'), { rows: 1 });
  });

  test('a successful stack keeps its writes and has no rolledBack', async () => {
    const { runtime, moduleStates, live } = setup();
    const out = await runtime.interact([write('ws1')]);
    assertEqual(out.ok, true, JSON.stringify(out));
    assertEqual(out.rolledBack, undefined);
    assertDeepEqual(moduleStates.get('ws1'), { rows: 2 });
    assertDeepEqual(live, []);
  });

  test('rollback removes the instance added by module.add', async () => {
    const { runtime, log, phases } = setup();
    const before = structuredClone(phases);
    const out = await runtime.interact([{ op: 'module.add', module: 'worksheet' }, write('ws2')]);
    assertEqual(out.rolledBack, true, JSON.stringify(out));
    assertTrue(log.includes('remove:worksheet-new'), JSON.stringify(log));
    assertDeepEqual(phases, before);
  });

  test('rollback removes the instance added by module.duplicate', async () => {
    const { runtime, log, phases } = setup();
    const before = structuredClone(phases);
    const out = await runtime.interact([{ op: 'module.duplicate', instance: 'ws1' }, write('ws2')]);
    assertEqual(out.rolledBack, true, JSON.stringify(out));
    assertTrue(log.includes('remove:ws1-copy'), JSON.stringify(log));
    assertDeepEqual(phases, before);
  });

  test('module.duplicate counts as read: a write to the copy needs no read first', async () => {
    const { runtime, moduleStates } = setup();
    const out = await runtime.interact([
      { op: 'module.duplicate', id: 'copy', instance: 'ws1' },
      write({ $from: 'copy', path: 'instanceId' }),
    ]);
    assertEqual(out.ok, true, JSON.stringify(out));
    assertDeepEqual(moduleStates.get('ws1-copy'), { rows: 1 });
  });

  test('rollback brings back the instance removed by module.remove', async () => {
    const { runtime, log, phases } = setup();
    const before = structuredClone(phases);
    const out = await runtime.interact([{ op: 'module.remove', instance: 'ws1' }, write('ws2')]);
    assertEqual(out.rolledBack, true, JSON.stringify(out));
    assertTrue(log.indexOf('restore:ws1') > log.indexOf('remove:ws1'), JSON.stringify(log));
    assertDeepEqual(phases, before);
  });

  test('a rolled-back stack is still flushed', async () => {
    let flushes = 0;
    const { runtime } = setup({ runtime: { stateManager: { flushNow: async () => { flushes += 1; } } } });
    await runtime.interact([write('ws1'), write('ws2')]);
    assertEqual(flushes, 1);
  });

  test('nested stack is rolled back with outer', async () => {
    const { runtime, moduleStates } = setup({
      extra: (id, get) => ({
        toWorksheet: async () => (await get().runtime.interactAsModule(
          [write('ws1', { module: 'worksheet' })], CALLER)).ok,
      }),
    });
    const out = await runtime.interact([
      { op: 'instance.call', instance: 'rg1', method: 'toWorksheet' },
      write('ws2'),
    ]);
    assertEqual(out.ok, false, JSON.stringify(out));
    assertEqual(out.results[0].ok, true, 'die äußere Aktion mit innerem Stapel gelang');
    assertEqual(out.rolledBack, true);
    assertDeepEqual(moduleStates.get('ws1'), { rows: 1 });
  });

  test('a failing nested stack fails the outer action', async () => {
    let inner = null;
    const { runtime, moduleStates } = setup({
      extra: (id, get) => ({
        // Der Aufrufer übergeht das Scheitern: die äußere Aktion scheitert trotzdem.
        toWorksheet: async () => {
          inner = await get().runtime.interactAsModule(
            [write('ws1', { module: 'worksheet' }), write('ws2', { module: 'worksheet' })], CALLER);
          return true;
        },
      }),
    });
    const out = await runtime.interact([{ op: 'instance.call', instance: 'rg1', method: 'toWorksheet' }]);
    assertEqual(inner?.ok, false, JSON.stringify(inner));
    assertEqual(out.ok, false, JSON.stringify(out));
    assertEqual(out.results[0].error, ERRORS.OP_FAILED);
    assertEqual(out.results[0].cause?.error, ERRORS.CALL_FAILED, JSON.stringify(out.results[0]));
    assertEqual(out.rolledBack, true);
    assertDeepEqual(moduleStates.get('ws1'), { rows: 1 });
  });

  test('stack writes produce one history group per instance', async () => {
    const { runtime, history, log } = setup({ extra: (id, get) => ({
      importCsv: () => { get().history.push(`write:${id}`); return true; },
    }) });
    const out = await runtime.interact([write('ws1'), write('rg1'), write('ws1')]);
    assertEqual(out.ok, true, JSON.stringify(out));
    assertDeepEqual(history,
      ['begin:ws1', 'write:ws1', 'begin:rg1', 'write:rg1', 'write:ws1', 'end:ws1', 'end:rg1'], JSON.stringify(log));
  });

  test('a stack that only reads opens no history group', async () => {
    const { runtime, history } = setup();
    const out = await runtime.interact([{ op: 'instance.call', instance: 'ws1', method: 'read' }]);
    assertEqual(out.ok, true, JSON.stringify(out));
    assertDeepEqual(history, []);
  });

  test('history groups close after the rollback', async () => {
    const { runtime, history } = setup();
    const out = await runtime.interact([write('ws1'), write('ws2')]);
    assertEqual(out.rolledBack, true, JSON.stringify(out));
    assertDeepEqual(history, ['begin:ws1', 'begin:ws2', 'live:ws1', 'end:ws1', 'end:ws2']);
  });

  test('a module stack inside an api op uses the outer history groups', async () => {
    const { runtime, history } = setup({
      extra: (id, get) => ({
        toWorksheet: async () => {
          const inner = await get().runtime.interactAsModule([write('ws1', { module: 'worksheet' })], CALLER);
          get().history.push(`inner-done:${inner.ok}`);
          return inner.ok;
        },
      }),
    });
    const out = await runtime.interact([
      { op: 'instance.call', instance: 'rg1', method: 'toWorksheet' },
      write('ws1'),
    ]);
    assertEqual(out.ok, true, JSON.stringify(out));
    assertDeepEqual(history, ['begin:rg1', 'begin:ws1', 'inner-done:true', 'end:rg1', 'end:ws1']);
  });

  test('a module stack of its own opens and closes its own groups', async () => {
    const { runtime, history } = setup();
    const out = await runtime.interactAsModule([write('ws1', { module: 'worksheet' })], CALLER);
    assertEqual(out.ok, true, JSON.stringify(out));
    assertDeepEqual(history, ['begin:ws1', 'end:ws1']);
  });

  test('a throwing history hook does not change the answer', async () => {
    const made = setup({ runtime: { historyThrows: true } });
    const warn = console.warn;
    console.warn = () => {};
    let out;
    try {
      out = await made.runtime.interact([write('ws1')]);
    } finally { console.warn = warn; }
    assertEqual(out.ok, true, JSON.stringify(out));
  });

  test('a mounted instance settles before its state is journaled', async () => {
    // Das lebende Model ist dem gespeicherten Stand voraus (eine Eingabe im
    // Entpreller): sie gehört zum Stand von vor dem Stapel und übersteht die
    // Rücknahme.
    const pendingLive = { ws1: { rows: 7 } };
    let made;
    made = setup({
      runtime: {
        onSettle: (id) => {
          if (id && Object.hasOwn(pendingLive, id)) {
            made.moduleStates.set(id, pendingLive[id]);
            delete pendingLive[id];
          }
        },
      },
    });
    const out = await made.runtime.interact([write('ws1'), write('ws2')]);
    assertEqual(out.rolledBack, true, JSON.stringify(out));
    assertDeepEqual(made.moduleStates.get('ws1'), { rows: 7 });
  });

  test('a mounted instance without stored state gets one before the snapshot', async () => {
    // Ohne Ablage vor dem Festhalten wäre der Schnappschuss null, die
    // Rücknahme entfernte nur den gespeicherten Stand, und das lebende
    // Model schriebe den verworfenen zurück.
    let made;
    made = setup({
      runtime: {
        onSettle: (id) => {
          if (id === 'rg1' && !made.moduleStates.has('rg1')) made.moduleStates.set('rg1', { rows: 0 });
        },
      },
    });
    const out = await made.runtime.interact([write('rg1'), write('ws2')]);
    assertEqual(out.rolledBack, true, JSON.stringify(out));
    assertDeepEqual(made.moduleStates.get('rg1'), { rows: 0 });
    assertDeepEqual(made.live.find(([id]) => id === 'rg1'), ['rg1', { rows: 0 }]);
  });

  test('a removed mounted instance comes back with its live state', async () => {
    const pendingLive = { ws1: { rows: 4 } };
    let made;
    made = setup({
      runtime: {
        onSettle: (id) => {
          if (id && Object.hasOwn(pendingLive, id)) {
            made.moduleStates.set(id, pendingLive[id]);
            delete pendingLive[id];
          }
        },
      },
    });
    const out = await made.runtime.interact([{ op: 'module.remove', instance: 'ws1' }, write('ws2')]);
    assertEqual(out.rolledBack, true, JSON.stringify(out));
    // Der Eintrag kommt mit dem abgelegten lebenden Stand zurück.
    assertDeepEqual(made.moduleStates.get('ws1'), { rows: 4 });
    assertTrue(made.log.includes('restore:ws1'), JSON.stringify(made.log));
  });

  test('asyncTask action is rolled back like any write', async () => {
    const { runtime, moduleStates } = setup({
      extra: (id, get) => ({
        _asyncTaskHost: {
          start: async () => {
            await tick();
            get().moduleStates.set(id, { rows: 99 });
            return { status: 'done', value: 1 };
          },
          cancel: () => false,
        },
      }),
    });
    const out = await runtime.interact([
      { op: 'instance.call', instance: 'ws1', method: 'compute', args: [{}] },
      write('ws2'),
    ]);
    assertEqual(out.results[0].ok, true, JSON.stringify(out));
    assertEqual(out.rolledBack, true);
    assertDeepEqual(moduleStates.get('ws1'), { rows: 1 });
  });
});
