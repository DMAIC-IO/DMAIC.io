/**
 * D.Mike — Die Kernaktionen (api-ops.js)
 *
 * Alles Fachliche ist eine Modulaktion; die Kernschicht kennt nur
 * Projekt, Katalog und Instanzen, dazu die gemerkten Tabellenstände, die am
 * Datensatz der Instanz liegen (`tableState.*`, api-table-states.js) — kein
 * `help.read`, kein `instance.read`, kein `worksheet.import`, kein `connect`.
 * Die Begründung steht in der Spec, die Konsequenz hier: diese Datei wächst
 * nicht, wenn Module dazukommen. `instance.set` setzt Felder eines
 * Schema-Moduls.
 *
 * Jede Funktion WIRFT NICHT. Sie liefert entweder ihr Ergebnis oder ein
 * AXI-Fehlerobjekt (`{ ok: false, error, message, available? }`); die
 * Laufzeit erkennt den Fehlschlag am `ok === false` und bricht den Stapel ab.
 *
 * Ergebnisse bleiben schlank: keine mitgelieferte
 * Entdeckungsinformation. Ein API-Client, der ein Modul anlegt, hat dessen
 * Beschreibung vorher gelesen.
 */
import { CONTRACT_VERSION, ERRORS } from './api-contract.js';
import { axiError } from './api-errors.js';
import { buildCatalog, buildInstanceList, describeModule, invariantText } from './api-catalog.js';
import { canAddInstance, createInstance, defaultPhaseFor, duplicateInstance, findInstancePhase, instanceWorld } from '../router/instance-ops.js';
import { getAllPhaseIds } from '../cycles/cycles.js';
import { requireArity, requireForm } from './api-argcheck.js';
import { createEntryResolver } from './api-entries.js';
import { setFields } from '../model.js';
import { createTableStateOps } from './api-table-states.js';

/**
 * @param {object} deps  { stateManager, moduleRegistry, i18n, registry, getHelp, host, appVersion,
 *   instances } — `instances` (core/instances.js) reads and writes without mounting;
 *   plus optional `entries` (Auflöser, api-entries.js), `loadModule` (for the default resolver); `tableState.*` also needs
 *   `moduleResources` and `host.confirmDelete`
 * @returns {Record<string, (action: object, options?: { callerPhase?: string|null,
 *   assertDispatch?: () => void, canDispatch?: () => boolean, isCurrentProject?: () => boolean,
 *   taskSignal?: AbortSignal, onTaskCancelled?: () => void, silent?: boolean, reenter?: (stack: object[], caller: object) => Promise<object>,
 *   onRemoveCommit?: () => void, mountOptions?: { activateFallback?: boolean } }) => Promise<any>>}
 */
export function createOps(deps) {
  const { stateManager, moduleRegistry, i18n, registry, getHelp, host, appVersion, instances: instancesService, instanceRun } = deps;
  const entries = deps.entries ?? createEntryResolver(registry, deps.loadModule);
  const t = (key, params) => i18n.t(key, params);

  const preparedEvents = instanceRun ? { emit: instanceRun.noteStructureEvent } : null;
  const tableInstances = instanceRun ? {
    list: instanceRun.source.list,
    withModel: async (id, fn) => fn((await instanceRun.prepare(id)).model),
  } : instancesService;

  function writeModel(instanceId, moduleId, reenter, invoke) {
    return instanceRun.write(instanceId, async (model, source) => {
      const result = invoke(model, source);
      await host.settleAgentModel?.({ instanceId, moduleId, model, source, instanceRun, reenter });
      return result;
    });
  }

  return {
    ...createTableStateOps({ stateManager, moduleRegistry, moduleResources: deps.moduleResources, instances: tableInstances, i18n, host }),

    'project.read': async () => {
      if (instanceRun) await instanceRun.readStructure();
      return {
        contract: CONTRACT_VERSION,
        appVersion,
        language: i18n.getLanguage(),
        cycle: stateManager.getProjectCycle(),
        view: host.getCurrentView(),
        instances: buildInstanceList({ stateManager, i18n }),
      };
    },

    'catalog.read': async () => ({
      contract: CONTRACT_VERSION,
      modules: buildCatalog({ moduleRegistry, i18n, registry: entries.view() }),
    }),

    'module.describe': async (action) => {
      await entries.resolve(action.module);
      return describeModule({ moduleRegistry, i18n, registry: entries.view(), getHelp }, action.module, action.sections);
    },

    'module.add': async (action, { callerPhase = null, isCurrentProject, silent = false } = {}) => {
      // Stufe 5 des Prüfers fängt ein unbekanntes Modul schon vorher ab —
      // dieser Zweig bleibt als Verteidigung, weil die Laufzeit prinzipiell
      // auch ohne Prüfer aufrufbar ist.
      const def = moduleRegistry.get(action.module);
      if (!def) {
        return axiError(ERRORS.UNKNOWN_MODULE,
          t('api.errors.unknownModule', { module: action.module }),
          { available: moduleRegistry.getAll().map(d => d.id) });
      }

      // Dieselbe Verteidigung für die PHASE. Sie fehlte (Review-Befund C1),
      // und ein referenzierter Wert kam damit bis in `createInstance` →
      // `stateManager.set('phases.<Anzeigename>')`: ein persistierter
      // Phasen-Eimer, den kein Tile und kein Zyklus kennt.
      if (action.phase !== undefined) {
        const cycle = moduleRegistry.getActiveCycle();
        const cyclePhases = getAllPhaseIds(cycle);
        if (!cyclePhases.includes(action.phase)) {
          return axiError(ERRORS.UNKNOWN_PHASE,
            t('api.errors.unknownPhaseInCycle', { phase: action.phase }), { available: cyclePhases });
        }
      }

      // Phasenzugehörigkeit, Singleton-Regel der UI (Review-Befund I1) und
      // das abgeschlossene Projekt (Befund I2) an einem Ort: `canAddInstance`.
      const cycle = moduleRegistry.getActiveCycle();
      const verdict = canAddInstance(def, action.phase ?? defaultPhaseFor(def, cycle),
        instanceWorld(stateManager, cycle, host.isCompleted()), { callerPhase });
      if (!verdict.ok) {
        if (verdict.reason === 'completed') {
          // Im abgeschlossenen Projekt verwirft `stateManager.set` jeden
          // Nicht-`settings.`-Schreibzugriff STILL; ohne diese Absage meldete
          // `module.add` Erfolg mit einer Phantom-Instanz-Id.
          // Derselbe Satz wie die Lesebalken-Meldung der Oberfläche
          // (`frame/helpers.js:28`). Zweimal zu pflegen heißt: zweimal
          // auseinanderzulaufen.
          return axiError(ERRORS.PROJECT_COMPLETED, t('app.projectReadOnly'));
        }
        if (verdict.reason === 'wrongPhase') {
          return axiError(ERRORS.UNKNOWN_PHASE,
            t('api.errors.unknownPhase', { phase: action.phase, module: action.module }),
            { available: verdict.allowedPhases });
        }
        // Singleton: der Prüfer hat gegen seine Momentaufnahme schon geprüft;
        // zwei `module.add` im SELBEN Stapel sieht nur diese Stelle.
        const existing = buildInstanceList({ stateManager, i18n }).find(it => it.module === action.module);
        return axiError(ERRORS.MODULE_SINGLETON,
          t('api.errors.moduleSingleton', { module: action.module, instance: existing?.id }));
      }

      if (instanceRun) {
        const phase = action.phase ?? defaultPhaseFor(def, cycle);
        const instanceId = await instanceRun.changeStructure(() =>
          createInstance(stateManager, moduleRegistry, preparedEvents, action.module, def, { phase, callerPhase, silent }));
        await instanceRun.prepare(instanceId);
        return { instanceId, module: action.module, phase };
      }
      const added = await host.addInstance(action.module, action.phase, { callerPhase, isCurrentProject, silent });
      if (!added) {
        // Kein Rückfall auf eine erfundene Id: findet der Host die Instanz
        // nicht wieder, hat nichts stattgefunden.
        return axiError(ERRORS.OP_FAILED,
          t('api.errors.addNotPersisted', { module: action.module }));
      }
      return added;
    },

    'module.remove': async (action, { isCurrentProject, canDispatch, onRemoveCommit, mountOptions } = {}) => {
      const instances = buildInstanceList({ stateManager, i18n });
      // Erst der ehrliche Grund: im abgeschlossenen Projekt gibt der
      // Workspace `false` zurück, und das als „Instanz unbekannt" MIT dieser
      // Id in `available` zu melden war in sich widersprüchlich
      // (Review-Befunde I2 / I3c).
      if (host.isCompleted()) {
        // Derselbe Satz wie die Lesebalken-Meldung der Oberfläche
        // (`frame/helpers.js:28`). Zweimal zu pflegen heißt: zweimal
        // auseinanderzulaufen.
        return axiError(ERRORS.PROJECT_COMPLETED, t('app.projectReadOnly'));
      }
      if (instanceRun) {
        const found = instances.find(item => item.id === action.instance);
        if (!found) return unknownInstanceError(t, instances, action.instance);
        await instanceRun.prepare(action.instance);
        await instanceRun.changeStructure(({ phases, chartEdits }) => {
          phases[found.phase] = phases[found.phase].filter(item => item.instanceId !== action.instance);
          delete chartEdits[action.instance];
          instanceRun.noteStructureEvent('module:removed', { instanceId: action.instance, moduleId: found.module, phase: found.phase });
        });
        return { instanceId: action.instance, removed: true };
      }
      const removed = await host.removeInstance(action.instance, isCurrentProject, canDispatch, onRemoveCommit, mountOptions);
      if (!removed) {
        if (canDispatch && host.isCompleted()) return axiError(ERRORS.PROJECT_COMPLETED, t('app.projectReadOnly'));
        return unknownInstanceError(t, instances, action.instance);
      }
      return { instanceId: action.instance, removed: true };
    },

    'module.duplicate': async (action, { silent = false } = {}) => {
      const instances = buildInstanceList({ stateManager, i18n });
      if (host.isCompleted()) return axiError(ERRORS.PROJECT_COMPLETED, t('app.projectReadOnly'));
      const source = instances.find(it => it.id === action.instance);
      if (!source) return unknownInstanceError(t, instances, action.instance);
      // The validator saw a snapshot; this is the run-time defence.
      if (moduleRegistry.get(source.module)?.singleton === true) {
        return axiError(ERRORS.MODULE_SINGLETON,
          t('api.errors.moduleSingleton', { module: source.module, instance: action.instance }));
      }
      if (instanceRun) {
        await instanceRun.prepare(action.instance);
        const instanceId = await instanceRun.changeStructure(() => duplicateInstance(stateManager, moduleRegistry,
          preparedEvents, action.instance, { silent, copyName: (custom, moduleId) =>
            t('workspace.tabs.copyName', { name: custom ?? t(`modules.${moduleId}.name`) }) }));
        await instanceRun.prepare(instanceId);
        return { instanceId, module: source.module, phase: source.phase, source: action.instance };
      }
      const copy = await host.duplicateInstance(action.instance);
      return copy ?? unknownInstanceError(t, instances, action.instance);
    },

    'instance.open': async (action, { mountOptions } = {}) => {
      const instances = buildInstanceList({ stateManager, i18n });
      if (instanceRun) {
        const phase = findInstancePhase(stateManager, action.instance);
        if (!phase) return unknownInstanceError(t, instances, action.instance);
        if (instanceRun.isNew(action.instance)) {
          const { module } = instances.find(item => item.id === action.instance);
          instanceRun.noteStructureEvent('module:activated', { instanceId: action.instance });
          return { instanceId: action.instance, module, phase };
        }
      }
      const opened = await host.openInstance(action.instance, mountOptions);
      if (!opened) {
        return unknownInstanceError(t, instances, action.instance);
      }
      return opened;
    },

    'instance.call': async (action, { assertDispatch, isCurrentProject, mountOptions, taskSignal, reenter, onTaskCancelled } = {}) => {
      const instances = buildInstanceList({ stateManager, i18n });
      const found = instances.find(i => i.id === action.instance);
      if (!found) {
        return unknownInstanceError(t, instances, action.instance);
      }
      // Die Freigabe wird hier ERNEUT geprüft: der Prüfer kommt an sie nur
      // heran, wenn die Modulidentität statisch bekannt war.
      const entry = await entries.resolve(found.module);
      assertDispatch?.();
      if (entry?.available !== true) {
        return axiError(ERRORS.MODULE_NOT_API_READY,
          t('api.errors.moduleNotApiReady', { module: found.module }));
      }
      // Der Katalog IST die Fläche. Zeigt `instance` auf eine Referenz, die
      // nicht aus einem `module.add` mit literalem Modulnamen stammt, kann
      // `staticTargetModule` das Zielmodul nicht bestimmen, und Prüfstufe 5
      // überspringt die Methodenprüfung (api-validate.js) — ohne diese
      // Zeilen blieb nur die Prüfung gegen das LEBENDE Viewmodel, und damit
      // war jedes öffentliche `@noagent`-Mitglied aufrufbar: ein Dialog zum
      // Öffnen, eine bewusst nicht freigegebene Umschaltung, ein
      // Zurücksetzen von Einstellungen. Geprüft wird VOR `getViewmodel`:
      // ein abgewiesener Aufruf soll die Ansicht nicht erst öffnen.
      // Nur eigene Schlüssel: geerbte Namen wie `constructor` oder `valueOf`
      // gehören nicht zum Katalog.
      const spec = Object.hasOwn(entry.actions ?? {}, action.method)
        ? entry.actions[action.method] : null;
      if (!spec) {
        // Dieselbe Fehlerform wie unten; `available` nennt aber die
        // KATALOG-Aktionen — was der API-Client statt dessen rufen darf. Die
        // Methodenliste des Viewmodels wäre hier eine Einladung zu genau dem
        // Aufruf, der gerade abgewiesen wurde.
        // Eigener Satz, nicht `unknownMethod`: hier steht nicht fest, dass es
        // die Methode nicht gibt — sie gehört nur nicht zur Fläche. Der Satz
        // „hat keine Methode" bleibt dem Zweig unten vorbehalten, wo er
        // zutrifft (Registry führt sie, die lebende Komponente nicht).
        return axiError(ERRORS.UNKNOWN_METHOD,
          t('api.errors.methodNotApiAction', { module: found.module, method: action.method }),
          { available: Object.keys(entry.actions ?? {}).sort() });
      }
      const args = action.args ?? [];
      // Was der Aufrufer als `param` zurückbekommen darf: seine eigenen Schlüssel und die erklärten.
      const context = { moduleId: found.module, i18n, names: [...Object.keys(spec.keys ?? {}), ...Object.keys(args[0] ?? {})] };
      // Ohne Ansichtswechsel: `read` und die Model-Kommandos. Nur
      // Viewmodel-Kommandos und Abläufe brauchen das lebende Viewmodel.
      if (action.method === 'read' || spec.target === 'model') {
        try {
          let value;
          if (action.method === 'read') {
            requireArity(action.method, args, spec.params ?? []);
            value = instanceRun ? await instanceRun.read(action.instance, args[0])
              : await instancesService.read(action.instance, args[0], assertDispatch);
          } else {
            requireForm('args', args, args.length <= 1, `one command object for ${action.method}`);
            const invoke = (model, source) => invokeValidatedCommand(model, action, source, assertDispatch);
            if (instanceRun) value = await writeModel(action.instance, found.module, reenter, invoke);
            else ({ result: value } = await instancesService.write(action.instance, invoke, assertDispatch));
          }
          return callResult(action, value);
        } catch (err) {
          if (err?.code === 'unknown_method') {
            // Ohne lebendes Viewmodel nennt `available` die Katalogaktionen.
            return axiError(ERRORS.UNKNOWN_METHOD,
              t('api.errors.unknownMethod', { module: found.module, method: action.method }),
              { available: Object.keys(entry.actions ?? {}).sort() });
          }
          return serviceError(t, action, action.method, err, context);
        }
      }
      assertDispatch?.();
      const invoke = async (target) => {
        if (!target) {
          return axiError(ERRORS.UNKNOWN_INSTANCE,
            t('api.errors.viewmodelNotAlive', { instance: action.instance }), { available: [] });
        }
        if (spec.target === 'asyncTask') return callAsyncTask(target, spec, action, t, context, taskSignal, onTaskCancelled);
        if (typeof target[action.method] !== 'function') return unknownMethodError(t, found.module, action.method, target);
        requireForm('args', args, args.length <= 1, `one command object for ${action.method}`);
        return callResult(action, await target[action.method](args[0]));
      };
      try {
        const scope = (model, source) => ({ model, source, instanceRun, reenter,
          instanceId: action.instance, moduleId: found.module });
        if (instanceRun?.isNew(action.instance)) {
          return await instanceRun.write(action.instance, (model, source) =>
            host.withPreparedAgentViewmodel(scope(model, source), invoke));
        }
        const viewmodel = await host.getViewmodel(action.instance, isCurrentProject, mountOptions);
        assertDispatch?.();
        if (viewmodel && instanceRun && spec.op !== 'cancel' && !(spec.readOnly && stateManager.isCompleted())) {
          return await instanceRun.write(action.instance, (model, source) =>
            host.withAgentViewmodel(viewmodel, scope(model, source), invoke));
        }
        return await invoke(viewmodel);
      } catch (err) {
        return serviceError(t, action, action.method, err, context);
      }
    },

    'instance.set': async (action, { assertDispatch, reenter } = {}) => {
      const instances = buildInstanceList({ stateManager, i18n });
      const found = instances.find(i => i.id === action.instance);
      if (!found) return unknownInstanceError(t, instances, action.instance);
      const entry = await entries.resolve(found.module);
      assertDispatch?.();
      if (entry?.available !== true) {
        return axiError(ERRORS.MODULE_NOT_API_READY,
          t('api.errors.moduleNotApiReady', { module: found.module }));
      }
      // Gesperrt sind nur echte Felder außerhalb von `settable`; unbekannte
      // Schlüssel und Ansichtsfelder prüft weiter `setFields` (unknown field).
      const closed = Object.keys(action.values ?? {})
        .filter((k) => Object.hasOwn(entry.fields ?? {}, k) && !entry.settable.includes(k));
      if (closed.length > 0) {
        return axiError(ERRORS.CALL_FAILED, t('api.errors.setNotSettable',
          { fields: closed.join(', '), settable: entry.settable.join(', ') }));
      }
      const context = { moduleId: found.module, i18n, names: Object.keys(action.values ?? {}) };
      // Alles prüfen, dann alles schreiben — ohne Ansichtswechsel, auf dem
      // lebenden Model oder dem gespeicherten Stand (Besitzer-Regel im Dienst).
      try {
        const set = (model) => {
          assertDispatch?.();
          return setFields(model, action.values);
        };
        const values = instanceRun ? await writeModel(action.instance, found.module, reenter, set)
          : (await instancesService.write(action.instance, set, assertDispatch)).result;
        return { instanceId: action.instance, values };
      } catch (err) {
        return serviceError(t, action, 'instance.set', err, context);
      }
    },
  };
}

function invokeValidatedCommand(model, action, source, assertDispatch) {
  assertDispatch?.();
  if (typeof model?.[action.method] !== 'function') {
    throw Object.assign(new Error('unknown_method'), { code: 'unknown_method' });
  }
  return model[action.method](action.args?.[0], source);
}

/**
 * Der wiederkehrende „Instanz nicht gefunden"-Fehler von `module.remove`,
 * `instance.open` und `instance.call` — nur die auslösende Host-Methode
 * unterscheidet sich, die Fehlerform ist überall dieselbe.
 * @param {(key: string, params?: object) => string} t
 * @param {Array<{ id: string }>} instances  die aktuelle flache Instanzliste
 * @param {string} instance  der nicht gefundene Bezeichner
 * @returns {{ ok: false, error: string, message: string, available: string[] }}
 */
function unknownInstanceError(t, instances, instance) {
  return axiError(ERRORS.UNKNOWN_INSTANCE,
    t('api.errors.unknownInstance', { instance }),
    { available: instances.map(i => i.id) });
}

/**
 * Die aufrufbaren, nicht-privaten Methoden eines lebenden Viewmodels.
 * Alpine-Interna (`$el`, `$watch`, …) und `_`-Präfixe bleiben draußen.
 * @param {object} viewmodel
 * @returns {string[]}
 */
function publicMethodsOf(viewmodel) {
  return Object.keys(viewmodel)
    .filter((k) => !k.startsWith('_') && !k.startsWith('$') && typeof viewmodel[k] === 'function').sort();
}

/**
 * Der Fehler für eine Methode, die das lebende Viewmodel nicht hat.
 * @param {Function} t @param {string} moduleId @param {string} method
 * @param {object} viewmodel
 * @returns {object}
 */
function unknownMethodError(t, moduleId, method, viewmodel) {
  return axiError(ERRORS.UNKNOWN_METHOD, t('api.errors.unknownMethod', { module: moduleId, method }),
    { available: publicMethodsOf(viewmodel) });
}

/**
 * Die Erfolgsform eines Methodenaufrufs.
 * @param {{ instance: string, method: string }} action @param {any} value
 * @returns {{ instanceId: string, method: string, value: any }}
 */
function callResult(action, value) {
  return { instanceId: action.instance, method: action.method, value: value ?? null };
}

/**
 * Der Fehler eines geworfenen Aufrufs. Verletzt der Aufruf eine Invariante
 * (`err.invariant`), nennt die Meldung hinter `allowed: ` den Text der Regel
 * statt des Namens, und die Antwort trägt `invariant: <name>`. `param` nennt
 * den abgelehnten Schlüssel (`err.param`, core/validate.js) — nur einen, den
 * der Aufruf kennt: ein Kommando kann auch an einem anderen Feld scheitern.
 * @param {Function} t @param {string} method @param {any} err
 * @param {{ moduleId?: string, i18n?: object, names?: string[] }} [context] Modul und i18n für den
 *   Regeltext, `names` die Schlüssel des Aufrufs
 * @returns {object}
 */
function callFailedError(t, method, err, { moduleId, i18n, names = [] } = {}) {
  let detail = err?.message ?? String(err);
  const invariant = typeof err?.invariant === 'string' ? err.invariant : null;
  if (invariant !== null && moduleId && i18n) {
    const text = invariantText(i18n, moduleId, invariant);
    const at = detail.indexOf('allowed: ');
    if (text !== null && at >= 0) detail = `${detail.slice(0, at)}allowed: ${text}`;
  }
  return axiError(ERRORS.CALL_FAILED, t('api.errors.callFailed', { method, detail }), {
    ...(names.includes(err?.param) ? { param: err.param } : {}),
    ...(invariant !== null ? { invariant } : {}),
  });
}

/**
 * Ein Fehler des Dienstes `instances` als AXI-Fehler. Was keinen Code trägt,
 * kommt aus dem Modul (Argumentprüfung, Kommando) und wird `call_failed`.
 * @param {Function} t @param {{ instance: string }} action @param {string} method @param {any} err
 * @param {{ moduleId?: string, i18n?: object }} [context] wie bei `callFailedError`
 * @returns {object}
 */
function serviceError(t, action, method, err, context) {
  if (err?.code === 'stale_revision') return axiError(ERRORS.STALE_REVISION, t('api.errors.staleRevision', { instance: action.instance }));
  if (err?.code === 'scope_changed' || err?.code === 'consent_denied') {
    return axiError(ERRORS.CONSENT_DENIED, t('api.errors.consentDenied'));
  }
  if (err?.code === 'project_completed') return axiError(ERRORS.PROJECT_COMPLETED, t('app.projectReadOnly'));
  if (err?.code === 'unknown_instance') {
    // Die Instanz stand eben noch in der Liste: ihr Einhängen hat die Frist gerissen.
    return axiError(ERRORS.UNKNOWN_INSTANCE,
      t('api.errors.viewmodelNotAlive', { instance: action.instance }), { available: [] });
  }
  return callFailedError(t, method, err, context);
}

/**
 * Ruft eine Aufgabenaktion (Start oder Abbrechen) am Ablauf-Host des Viewmodels.
 * Der Start wartet bis zum Ende: Wert, `{ cancelled: true }` oder `call_failed`.
 * @param {object} viewmodel @param {object} spec Katalogaktion @param {{ instance: string, method: string, args?: any[] }} action
 * @param {Function} t @param {{ moduleId: string, i18n: object, names: string[] }} context wie bei `callFailedError`
 * @param {AbortSignal} [taskSignal]
 * @param {() => void} [onTaskCancelled]
 * @returns {Promise<object>}
 */
async function callAsyncTask(viewmodel, spec, action, t, context, taskSignal, onTaskCancelled) {
  const host = viewmodel._asyncTaskHost;
  if (!host) {
    return unknownMethodError(t, context.moduleId, action.method, viewmodel);
  }
  const args = action.args ?? [];
  try {
    requireForm('args', args, args.length <= 1, `one command object for ${action.method}`);
    let value;
    if (spec.op === 'cancel') {
      value = { cancelled: host.cancel(spec.task) };
    } else {
      const out = await host.start(spec.task, args[0], taskSignal, viewmodel);
      if (out.status === 'done') value = out.value;
      else if (out.status === 'cancelled') {
        onTaskCancelled?.();
        value = { cancelled: true };
      }
      else if (out.status === 'failed') throw out.error;
      else throw new Error(out.status === 'rejected' ? out.reason : `unknown outcome ${String(out?.status)}`);
    }
    return callResult(action, value);
  } catch (err) {
    return callFailedError(t, action.method, err, context);
  }
}
