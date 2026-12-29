/**
 * D.Mike — Modulinstanzen ohne Mount lesen und schreiben (instances.js)
 *
 * Eine Instanz hat zu jedem Zeitpunkt genau einen Besitzer ihres Zustands:
 *
 * - gemountet (die Workspace hält ein lebendes Viewmodel, die Hülle hängt im
 *   Dokument): das lebende Model. Lesen und Schreiben gehen dorthin;
 *   der persist-`$watch` des Moduls speichert.
 * - im Mount: erst `whenInstanceReady`, dann wie gemountet.
 * - nicht gemountet (nie geöffnet oder in einer anderen Phase): der
 *   gespeicherte Zustand. Schreiben heißt laden →
 *   anwenden → `setModuleState`, ohne `await` dazwischen, damit kein Mount
 *   dazwischenkommt und den Wert mit seinem ersten Speichern überschreibt.
 *
 * Der Dienst sendet nie `state:remote-changed`: das bleibt der echten
 * Fernsynchronisation vorbehalten. Zuhörer bekommen `data:changed` mit
 * `module:<id>` (aus `setModuleState`) und bei Model-Kommandos
 * `command:executed`.
 *
 * Module bekommen `list`, `read` und `interact` (`ctx.instances`); `write`
 * bleibt dem Kern vorbehalten. `interact` schickt einen Stapel der
 * API an andere Instanzen; die Workspace bindet den Aufrufer.
 */
import { createInstanceModels, resetInstanceHistory } from './instance-models.js';
import { collectInverses, schemaOf, setHistoryMode } from './model.js';
import { sameState } from './plain-state.js';
import { committedInstanceValue } from './storage/storage-adapter.js';
import { stripPaths } from './view-fields.js';

/**
 * @typedef {{ model: any, viewKeys: string[], mode: 'snapshot'|'inverse'|null,
 *   read: (source: import('./source-reader.js').Source, options?: object, taskStatus?: object) => object }} RunModel
 * @typedef {{ instanceId: string, moduleId: string, phase: string, title: string }} InstanceInfo
 */
/**
 * @typedef {{
 *   ensureModel: (instanceId: string) => Promise<import('./instance-models.js').InstanceModel|null>,
 *   releaseModel: (projectId: string, instanceId: string) => void,
 *   publishCommitted: ReturnType<typeof createInstanceModels>['publishCommitted'],
 *   hasModel: (instanceId: string) => boolean,
 *   pruneModels: () => void,
 *   restartModelHistory: (instanceId: string) => void,
 *   applyHistoryStep: (instanceId: string, direction: 'undo'|'redo') => Promise<boolean>,
 *   list: (opts?: { modules?: string[] }) => InstanceInfo[],
 *   read: (instanceId: string, options?: object, assertScope?: () => void) => Promise<object>,
 *   readSync: (instanceId: string, options?: object) => object,
 *   load: (instanceId: string) => Promise<boolean>,
 *   write: (instanceId: string, fn: (model: any) => any, assertScope?: () => void) => Promise<{ mounted: boolean, result: any }>,
 *   loadRunModel: (instanceId: string, moduleId: string, value: object|null, eventBus: object,
 *     onInverses: (commands: object[], count: number) => void, assertScope: () => void) => Promise<RunModel>,
 *   loadRunModelSync: (instanceId: string, moduleId: string, value: object|null, eventBus: object,
 *     onInverses?: (commands: object[], count: number) => void) => RunModel,
 *   runPublished: (callback?: (bus: any) => void) => void,
 *   isRunModuleLoaded: (moduleId: string) => boolean,
 *   emitRunEvent: (name: string, payload: any) => void,
 *   getRunModelRecord: (id: string) => import('./instance-models.js').InstanceModel|null,
 *   hasRunModel: (instanceId: string, record: object) => boolean,
 *   withModel: (instanceId: string, fn: (model: any) => any) => Promise<any>,
 * }} InstancesService
 */
/**
 * Was Module davon bekommen: Lesen und Stapel an andere Instanzen.
 * @typedef {Pick<InstancesService, 'list' | 'read' | 'readSync'> & {
 *   interact: (stack: import('./api/api-types.generated.js').ModuleStack, opts?: { quiet?: boolean }) => Promise<object>,
 * }} ModuleInstances `quiet`: no toast for changed instances that are not displayed, and an added one does not take the view
 */
/** Alias der früheren, nur lesenden Form. @typedef {ModuleInstances} InstancesReader */

/**
 * Ein Fehler mit Code (`err.code`), den die API übersetzt.
 * @param {string} code
 * @returns {Error & { code: string }}
 */
function codeError(code) {
  return Object.assign(new Error(code), { code });
}

/**
 * Trägt der gespeicherte Stand die Version des Models? Dann ist er vom Model
 * geschrieben und kann ohne Laden gelesen werden (`readStored`).
 * @param {any} saved @param {any} Model
 * @returns {boolean}
 */
function isCurrentVersion(saved, Model) {
  return saved?._schema?.version === Model.schema.version;
}

/**
 * Die Ansichtsfelder eines Moduls.
 * @param {any} m geladenes Modulobjekt
 * @returns {string[]}
 */
function viewFieldsOf(m) {
  return Object.keys(m.Model.schema.view ?? {});
}

/**
 * Den Dienst einmal je App anlegen.
 * @param {{
 *   stateManager: any,
 *   moduleRegistry: { loadModule: (id: string) => Promise<any>, getLoaded: (id: string) => any },
 *   workspace: { getLiveViewmodel: (id: string) => any, isPending: (id: string) => boolean,
 *     whenInstanceReady: (id: string) => Promise<any> },
 *   eventBus: any,
 *   createSource: () => import('./source-reader.js').Source,
 *   i18n?: { tf: (prefix: string) => Function },
 * }} deps `i18n` (optional) liefert den Ableitungen ohne Mount ihr `t`; `createSource` liefert den Leser fremder Instanzen für `derived` (wie eingehängt)
 * @returns {InstancesService}
 */
export function createInstances({ stateManager, moduleRegistry, workspace, eventBus, createSource, i18n }) {
  /**
   * Instanzen in Projektreihenfolge: Phasen in der Reihenfolge des Projekts,
   * darin nach `order`.
   * @returns {Array<{ record: any, phase: string }>}
   */
  function allRecords() {
    const phases = stateManager.get('phases') || {};
    return Object.keys(phases).flatMap((phase) => {
      const items = Array.isArray(phases[phase]) ? phases[phase] : [];
      return items
        .map((record, i) => ({ record, phase, rank: Number.isFinite(record?.order) ? record.order : i }))
        .sort((a, b) => a.rank - b.rank)
        .map(({ record, phase: p }) => ({ record, phase: p }));
    });
  }

  /**
   * @param {string} instanceId
   * @returns {{ record: any, phase: string }}
   * @throws {Error} `unknown_instance`
   */
  function locate(instanceId) {
    const found = allRecords().find(({ record }) => record?.instanceId === instanceId);
    if (!found) throw codeError('unknown_instance');
    return found;
  }

  const models = createInstanceModels({
    stateManager, eventBus, i18n, loadModule: (id) => moduleRegistry.loadModule(id),
    findModule: (id) => {
      for (const items of Object.values(stateManager.get('phases') ?? {})) {
        const match = Array.isArray(items) && items.find(record => record?.instanceId === id);
        if (match) return match.moduleId;
      }
    },
    missing: () => codeError('unknown_instance'),
  });
  eventBus?.on?.('state:remote-changed', ({ instanceIds, metaChanged }) => {
    if (metaChanged) models.prune();
    for (const id of instanceIds) models.remoteChanged(id);
  });
  eventBus?.on?.('project:imported', models.prune);
  eventBus?.on?.('project:reopened', models.prune);
  eventBus?.on?.('project:deleted', ({ projectId }) => models.dropProject(projectId));
  eventBus?.on?.('state:instances-confirmed', revisions => {
    for (const [id, revision] of revisions) models.confirmDraftHistory(id, revision);
  });
  eventBus?.on?.('module:removed', () => queueMicrotask(models.prune));
  eventBus?.on?.('cycle:changed', models.refreshContext);
  eventBus?.on?.('settings:changed', ({ key }) => {
    if (key === 'confidenceLevel' || key === 'power') models.refreshContext();
  });

  /** @param {string} instanceId */
  async function ensureModel(instanceId) {
    const record = await models.ensure(instanceId);
    if (!record) return null;
    if (models.get(instanceId) !== record) throw codeError('unknown_instance');
    if (!workspace.getLiveViewmodel(instanceId)) models.remoteChanged(instanceId);
    if (stateManager.supportsRevisionedWrites && record.history) {
      record.stepHistory ??= async dir => models.get(instanceId) === record && applyHistoryStep(instanceId, dir);
    }
    return record;
  }

  const historyInFlight = new Set();

  /** @param {string} instanceId @param {'undo'|'redo'} direction */
  async function applyHistoryStep(instanceId, direction) {
    if (!stateManager.supportsRevisionedWrites || stateManager.isCompleted() || stateManager.hasProjectConflict?.()) return false;
    const record = models.get(instanceId) ?? await ensureModel(instanceId).catch(error => {
      if (error.code === 'unknown_instance') return null;
      throw error;
    });
    if (!record?.history || historyInFlight.has(record)) return false;
    const view = record.captureHistoryInput;
    const inScope = () => models.get(instanceId) === record && record.captureHistoryInput === view;
    const capture = () => {
      if (models.get(instanceId) === record && record.captureHistoryInput) stateManager.captureAgentDraft(record.captureHistoryInput);
    };
    historyInFlight.add(record);
    try {
      capture();
      const history = record.draftHistory ?? record.history;
      history.end();
      const move = history.previewStep(direction);
      if (!move || !inScope()) return false;
      const current = () => inScope() && (record.draftHistory ?? record.history) === history
        && history.isStepCurrent(move.token);
      const viewKeys = Object.keys(schemaOf(record.model)?.view ?? {});
      const visibleBefore = stateManager.getModuleState(instanceId);
      const offline = Boolean(record.draftHistory) || await stateManager.flushHistoryInputs();
      capture();
      if (!current() || stateManager.isCompleted() || stateManager.hasProjectConflict?.()) return false;
      const visible = stateManager.getModuleState(instanceId);
      if (!sameState(stripPaths(visibleBefore, viewKeys), stripPaths(visible, viewKeys))) return false;
      const draft = stateManager.getAgentDraft(instanceId);
      const base = draft?.base ?? stateManager.getConfirmedInstance(instanceId);
      if (!base) return false;

      const mod = moduleRegistry.getLoaded(record.moduleId);
      let afterPublication;
      const events = [];
      const stagedBus = {
        emit: (name, payload) => events.push({ name, payload }),
        defer: (_id, callback) => { afterPublication = callback; },
      };
      const working = mod.loadDetached(move.kind === 'snapshot' ? JSON.parse(move.json) : visible,
        { instanceId, stateManager, eventBus: stagedBus });
      let inverse;
      if (move.kind === 'inverse') {
        inverse = [];
        setHistoryMode(working, 'inverse');
        collectInverses(working, () => { for (const cmd of move.cmds) working.execute(cmd); }, inverse);
        inverse.reverse();
      }
      const after = working.toJSON();
      const { projectId, incarnation } = record;
      const intent = { projectId, incarnation, instanceId, base, local: after, kind: direction };
      let applied = false;
      const announce = () => {
        if (!record.refresh) afterPublication?.(eventBus);
        for (const { name, payload } of events) eventBus?.emit?.(name, payload);
        eventBus?.emit?.('data:changed', `module:${instanceId}`);
      };
      const expose = (storeDraft) => {
        if (!current()) return false;
        const provisional = history.fork();
        if (!provisional.finishStep(provisional.previewStep(direction).token, inverse) || storeDraft() === false) return false;
        models.publishLocalHistory(record, provisional, stateManager.getModuleState(instanceId));
        announce();
        applied = true;
        return true;
      };
      if (offline) {
        const shown = expose(() => stateManager.stageLocalHistory(intent));
        if (shown && draft?.contested && inScope()) await stateManager.resolveHistoryConflict(intent);
        return shown;
      }
      if (draft?.contested) {
        await stateManager.resolveHistoryConflict(intent);
        return false;
      }
      if (draft) return false; // another local generation was staged while saving
      await stateManager.stageHistoryStep(intent, {
        kind: direction, inScope, current, capture, unavailable: expose,
        confirm: (outcome, publish) => {
          capture();
          const revision = outcome.instanceRevisions.get(instanceId);
          const result = committedInstanceValue(after, viewKeys, outcome, instanceId);
          applied = models.publishHistoryStep(record, base.revision, revision, after, result,
            () => current() && history.finishStep(move.token, inverse), publish);
          if (applied) announce();
        },
      });
      return applied;
    } finally {
      historyInFlight.delete(record);
    }
  }

  /**
   * Läuft ein Mount, auf sein Ende warten. Danach kein `await` mehr, bevor der
   * Aufrufer den Besitzer bestimmt.
   * @param {string} instanceId
   * @returns {Promise<void>}
   * @throws {Error} `unknown_instance`, wenn das Einhängen die Frist reißt
   */
  async function settle(instanceId) {
    while (workspace.isPending(instanceId)) {
      const ready = await workspace.whenInstanceReady(instanceId);
      if (!ready && workspace.isPending(instanceId)) throw codeError('unknown_instance');
    }
  }

  /**
   * Instanzen in Projektreihenfolge, wahlweise nur bestimmter Module.
   * Liest die Projektstruktur, keine Modulzustände.
   * @param {{ modules?: string[] }} [opts]
   * @returns {InstanceInfo[]}
   */
  function list({ modules } = {}) {
    return allRecords()
      .filter(({ record }) => !Array.isArray(modules) || modules.includes(record.moduleId))
      .map(({ record, phase }) => ({
        instanceId: record.instanceId,
        moduleId: record.moduleId,
        phase,
        title: record.customName ?? '',
      }));
  }

  /**
   * Der Lesezustand einer Instanz in der Form ihres `read()`, ohne
   * Ansichtsfelder. Eine nicht gemountete Instanz, deren
   * normalisierte Form (Migration, Reparatur) vom gespeicherten Stand
   * abweicht, wird dabei zurückgeschrieben — sonst änderte erst das spätere
   * Einhängen die Revision. Das gilt auch ohne gespeicherten Stand: dann wird
   * die Vorgabe abgelegt, so wie das erste Verlassen einer geöffneten Instanz
   * sie ablegt. Im abgeschlossenen Projekt unterbleibt das.
   * @param {string} instanceId
   * @param {object} [options] `{ fields?, rows? }`
   * @param {() => void} [assertScope] cancels a scoped read after async preparation, before any project access
   * @returns {Promise<object>}
   * @throws {Error} `unknown_instance`
   */
  async function read(instanceId, options, assertScope) {
    const { record } = locate(instanceId);
    const moduleId = record.moduleId;
    const m = await moduleRegistry.loadModule(moduleId);
    assertScope?.();
    const redact = await moduleRegistry.loadRedactor?.(moduleId) ?? null;
    assertScope?.();
    await settle(instanceId);
    assertScope?.();
    const vm = workspace.getLiveViewmodel(instanceId);
    // Eingehängt: `vm.read` zuerst, API-Clients bekommen den Flush offener Eingaben.
    if (vm) {
      const value = await vm.read(options);
      assertScope?.();
      return redacted(redact, stripPaths(value, viewFieldsOf(m)));
    }
    return redacted(redact, readNow(record, m, options, { live: false }));
  }

  /**
   * Wie `read`, aber synchron und nur für ein bereits geladenes Modul. Wartet
   * nie auf einen Mount: im Einhängen liest es den gespeicherten Stand,
   * eingehängt `vm.read`. Schreibt nie zurück, außer bei der einmaligen
   * Migration (nicht im abgeschlossenen Projekt).
   * @param {string} instanceId
   * @param {object} [options]
   * @returns {object}
   * @throws {Error} `unknown_instance`, `not_loaded`, `async_read`
   */
  function readSync(instanceId, options) {
    const { record } = locate(instanceId);
    const m = moduleRegistry.getLoaded(record.moduleId);
    if (!m) throw codeError('not_loaded');
    const redact = moduleRegistry.redactorOf?.(record.moduleId) ?? null;
    return redacted(redact, readNow(record, m, options, { live: !workspace.isPending(instanceId), sync: true }));
  }

  /**
   * Die Lesefläche nach dem Haken `redact` des Moduls (core/redact.js): gilt
   * für jeden Leser über diesen Dienst — API-Client wie andere Module. Das eigene
   * Viewmodel liest sein Model direkt und sieht den Klartext.
   * @param {((state: any) => any)|null} redact
   * @param {object} out
   * @returns {object}
   */
  function redacted(redact, out) {
    return redact && out && typeof out === 'object' ? redact(out) : out;
  }

  /**
   * Der gemeinsame, synchrone Rumpf von `read` und `readSync`.
   * Reihenfolge:
   * 1. Lebendes Viewmodel (nur `live`): `vm.read`.
   * 2. Ohne Mount: mit `readStored` und einem Stand der aktuellen Version ohne
   *    Model (`readStored`); sonst `loadDetached`, die normalisierte Form
   *    einmal zurückschreiben, `readDetached`.
   * @param {{ instanceId: string, moduleId: string }} record
   * @param {any} m geladenes Modulobjekt
   * @param {object|undefined} options
   * @param {{ live: boolean, sync?: boolean }} mode
   * @returns {object}
   */
  function readNow(record, m, options, { live, sync = false }) {
    const { instanceId } = record;
    const viewFields = viewFieldsOf(m);
    // Eingehängt ist der gespeicherte Stand bis zur Entprellung alt (P5).
    const vm = live ? workspace.getLiveViewmodel(instanceId) : null;
    if (vm) {
      const out = vm.read(options);
      if (sync && typeof out?.then === 'function') throw codeError('async_read');
      return stripPaths(out, viewFields);
    }
    const saved = stateManager.getModuleState(instanceId);
    // Stand der aktuellen Version: ohne Model aus dem gespeicherten Stand.
    if (typeof m.readStored === 'function' && isCurrentVersion(saved, m.Model)) return stripPaths(m.readStored(saved, options), viewFields);
    // Sonst einmal migrieren (oder die Vorgabe anlegen) und zurückschreiben.
    const owned = models.get(instanceId);
    if (owned) models.remoteChanged(instanceId);
    const model = owned?.model ?? m.loadDetached(saved, { instanceId, eventBus, stateManager });
    const json = model.toJSON();
    if (!stateManager.isCompleted() && JSON.stringify(json) !== JSON.stringify(saved)) {
      stateManager.setModuleState(instanceId, json);
      if (owned) owned.saved = stateManager.getModuleState(instanceId);
    }
    return stripPaths(m.readDetached(model, createSource(), options, i18n), viewFields);
  }

  /**
   * Den Code des Moduls einer Instanz laden, ohne zu lesen oder einzuhängen;
   * danach wirft `readSync` kein `not_loaded` mehr.
   * @param {string} instanceId
   * @returns {Promise<boolean>} `true`, wenn das Modul erst jetzt geladen wurde
   * @throws {Error} `unknown_instance`
   */
  async function load(instanceId) {
    const { record } = locate(instanceId);
    if (moduleRegistry.getLoaded(record.moduleId)) return false;
    await moduleRegistry.loadModule(record.moduleId);
    return true;
  }

  /**
   * `fn(model)` nach der Besitzer-Regel anwenden. `fn` ist synchron und ruft
   * `setFields` oder ein Model-Kommando; wirft es, bleibt der gespeicherte
   * Stand unberührt. Gemountet speichert der persist-`$watch` des Moduls,
   * sonst der Dienst. Im abgeschlossenen Projekt wird nichts angewandt.
   * @param {string} instanceId
   * @param {(model: any, src: import('./source-reader.js').Source) => any} fn gets the model and the reader of
   *   foreign instances, which it hands to a model command declared `reads: true`
   * @param {() => void} [assertScope]
   * @returns {Promise<{ mounted: boolean, result: any }>}
   * @throws {Error} `project_completed`; `unknown_instance`
   */
  async function write(instanceId, fn, assertScope) {
    const assertWritable = () => {
      if (stateManager.isCompleted()) throw codeError('project_completed');
      if (stateManager.hasProjectConflict?.()) throw codeError('project_conflict');
    };
    assertWritable();
    const projectId = stateManager.getActiveProjectId?.();
    const epoch = stateManager.getProjectEpoch?.();
    const incarnation = stateManager.getProjectIncarnation?.();
    const { record } = locate(instanceId);
    const m = await moduleRegistry.loadModule(record.moduleId);
    assertScope?.();
    await settle(instanceId);
    assertScope?.();
    if (stateManager.getActiveProjectId?.() !== projectId || stateManager.getProjectEpoch?.() !== epoch
        || stateManager.getProjectIncarnation?.() !== incarnation || locate(instanceId).record.moduleId !== record.moduleId) {
      throw codeError('unknown_instance');
    }
    assertWritable();
    const vm = workspace.getLiveViewmodel(instanceId);
    // The reader of foreign instances, for model commands declared `reads: true`.
    const run = (model) => fn(model, createSource());
    if (vm) return { mounted: true, result: run(vm.model) };
    // Ab hier kein `await`: Laden, Anwenden und Speichern in einem Zug.
    const saved = stateManager.getModuleState(instanceId);
    /** @type {object[]} */
    const inverses = [];
    let covered = 0; // content writes the inverses take back
    const onInverses = (/** @type {object[]} */ list, /** @type {number} */ count) => {
      inverses.push(...list);
      if (list.length > 0) covered += count;
    };
    const model = m.loadDetached(saved, { instanceId, eventBus, stateManager, onInverses });
    const writes = model.$contentWrites;
    const result = run(model);
    assertScope?.();
    stateManager.setModuleState(instanceId, model.toJSON());
    // For the undo history of the instance, once it is opened.
    const traced = model.$contentWrites - writes === covered;
    models.detachedWrite(instanceId, saved, stateManager.getModuleState(instanceId), traced ? inverses : null);
    return { mounted: false, result };
  }

  /**
   * Read through the model itself: `fn(model)` runs synchronously on the live
   * model when mounted, else on a detached one. It must not change the model;
   * nothing is ever saved.
   * @param {string} instanceId
   * @param {(model: any) => any} fn
   * @returns {Promise<any>} what `fn` returns
   * @throws {Error} `unknown_instance`
   */
  async function withModel(instanceId, fn) {
    const { record } = locate(instanceId);
    const m = await moduleRegistry.loadModule(record.moduleId);
    await settle(instanceId);
    const vm = workspace.getLiveViewmodel(instanceId);
    if (vm) return fn(vm.model);
    const owned = models.get(instanceId);
    if (owned) models.remoteChanged(instanceId);
    return fn(owned?.model ?? m.loadDetached(stateManager.getModuleState(instanceId), { instanceId, eventBus, stateManager }));
  }

  function makeRunModel(instanceId, mod, value, redact, bus, onInverses) {
    if (typeof mod?.loadDetached !== 'function') return null;
    const model = mod.loadDetached(value, { instanceId, eventBus: bus, stateManager, i18n, onInverses });
    const viewKeys = viewFieldsOf(mod);
    return {
      model, viewKeys, mode: mod.historyOptions?.mode ?? null,
      read: (source, options, taskStatus) => redacted(redact, stripPaths(mod.readDetached(model, source, options, i18n, taskStatus), viewKeys)),
    };
  }

  async function loadRunModel(instanceId, moduleId, value, bus, onInverses, assertScope) {
    assertScope();
    const mod = await moduleRegistry.loadModule(moduleId);
    assertScope();
    const redact = await moduleRegistry.loadRedactor?.(moduleId) ?? null;
    assertScope();
    return makeRunModel(instanceId, mod, value, redact, bus, onInverses);
  }

  function loadRunModelSync(instanceId, moduleId, value, bus, onInverses) {
    const mod = moduleRegistry.getLoaded(moduleId);
    if (!mod) throw codeError('not_loaded');
    return makeRunModel(instanceId, mod, value, moduleRegistry.redactorOf?.(moduleId) ?? null, bus, onInverses);
  }

  return {
    list, read, readSync, load, write, withModel, loadRunModel, loadRunModelSync,
    runPublished: (callback) => callback?.(eventBus),
    isRunModuleLoaded: (id) => Boolean(moduleRegistry.getLoaded(id)),
    emitRunEvent: (name, payload) => eventBus?.emit?.(name, payload),
    getRunModelRecord: models.get,
    hasRunModel: (id, record) => models.get(id) === record,
    ensureModel, releaseModel: models.release, publishCommitted: models.publishCommitted, applyHistoryStep,
    hasModel: (id) => Boolean(models.get(id)), pruneModels: models.prune,
    restartModelHistory: (id) => {
      const record = models.get(id);
      if (record) resetInstanceHistory(record);
    },
  };
}
