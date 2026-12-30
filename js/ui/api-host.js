/**
 * D.Mike — Host-Port der API (api-host.js)
 *
 * Die Werkzeugschicht in `core/api/` kennt weder `window` noch das DOM.
 * Alles, was sie an der laufenden UI braucht, kommt durch dieses Objekt:
 * Anzeigen, Öffnen, Anlegen, Entfernen, der Griff auf das lebende
 * Viewmodel, und die Fragen, ob eine Instanz eingehängt oder angezeigt ist.
 *
 * Derselbe Weg wie die UI. `addInstance` ruft dieselbe
 * `createInstance`-Funktion wie der Router, `removeInstance` denselben
 * Workspace-Pfad wie das Tab-Menü (nur ohne Rückfrage), und `getViewmodel`
 * liefert `getActionData()` — genau das Objekt, auf dem die Aktionsleiste
 * ihre Knöpfe auslöst.
 *
 * Stufe 2 (App als eigener Harness) tauscht diesen Adapter NICHT aus: er
 * bleibt derselbe, nur der Aufrufer wird ein HTTP-Client statt `window`.
 */
import { beginDetachedGroup, endDetachedGroup } from '../core/detached-history.js';
import { createInstance, findInstancePhase } from '../core/router/instance-ops.js';
import { sameState } from '../core/plain-state.js';
import { EventBus } from '../core/event-bus.js';

// Zeitgrenze für laufende Abläufe, wie `MOUNT_TIMEOUT_MS` in `workspace.js`.
const SETTLE_TASKS_TIMEOUT_MS = 20000;

/**
 * @param {object} deps
 * @param {object} deps.stateManager
 * @param {object} deps.moduleRegistry
 * @param {object} deps.eventBus
 * @param {object} deps.router
 * @param {object} deps.workspace
 * @param {import('../core/instances.js').InstancesService} [deps.instances]
 * @param {{ confirm: (options: object) => Promise<boolean> }} [deps.dialog]  without it `confirmDelete` answers no
 * @param {(message: string, type?: string, icon?: string|null, options?: object) => void} deps.notify
 * @param {{ t: (key: string, params?: object) => string }} deps.i18n
 * @param {(callback: () => void) => void} deps.nextTick  `Alpine.nextTick` — von
 *   außen, weil der Host in der Node-Spur getestet wird und Alpine dort nicht
 *   geladen werden kann
 * @returns {{
 *   isCompleted: () => boolean,
 *   confirmDelete: (message: string) => Promise<boolean>,
 *   getCurrentView: () => ({ instanceId: string, module: string, phase: string }|null),
 *   openInstance: (instanceId: string, options?: { activateFallback?: boolean }) => Promise<{ instanceId: string, module: string, phase: string }|null>,
 *   getViewmodel: (instanceId: string, isCurrentProject?: () => boolean, options?: { activateFallback?: boolean }) => Promise<object|null>,
 *   isMounted: (instanceId: string) => boolean,
 *   isDisplayed: (instanceId: string) => boolean,
 *   notifyBackgroundChange: (instanceIds: string[]) => void,
 *   addInstance: (moduleId: string, phase?: string, opts?: { callerPhase?: string|null,
 *     isCurrentProject?: () => boolean, silent?: boolean }) => Promise<{ instanceId: string, module: string, phase: string }|null>,
 *   duplicateInstance: (sourceId: string) => Promise<{ instanceId: string, module: string, phase: string, source: string }|null>,
 *   removeInstance: (instanceId: string, isCurrentProject?: () => boolean, canCommit?: () => boolean,
 *     onCommit?: () => void, options?: { activateFallback?: boolean }) => Promise<boolean>,
 *   restoreInstance: (entry: { instanceId: string, module: string, phase: string, state: object|null,
 *     record?: object, index?: number }, options?: { activateFallback?: boolean }) => Promise<void>,
 *   applyLiveState: (instanceId: string, state: object|null) => void,
 *   historyBegin: (instanceId: string) => void,
 *   historyEnd: (instanceId: string, isCurrentProject?: () => boolean) => void,
 *   prepareAgentTarget: (instanceId: string, assertScope: () => void) => Promise<void>,
 *   flushAgentInput: (instanceId: string, persist?: boolean) => void,
 *   getAgentTaskStatus: (instanceId: string) => object|undefined,
 *   settleAgentModel: (scope: any) => Promise<void>,
 *   projectAgentTasks: (scope: any) => Promise<void>,
 *   withAgentViewmodel: (viewmodel: any, scope: any, invoke: (viewmodel: any) => Promise<any>) => Promise<any>,
 *   withPreparedAgentViewmodel: (scope: any, invoke: (viewmodel: any) => Promise<any>) => Promise<any>,
 *   publishAgentStructure: (events: {name: string, payload: any}[], isCurrent: () => boolean) => void,
 *   settle: (instanceId?: string, isCurrentProject?: () => boolean) => Promise<void>,
 * }}
 */
export function createApiHost({ stateManager, moduleRegistry, eventBus, router, workspace, nextTick, notify, i18n, dialog, instances }) {
  /** Der Datensatz einer Instanz samt Phase, oder null. */
  function locate(instanceId) {
    const phase = findInstancePhase(stateManager, instanceId);
    if (!phase) return null;
    const items = stateManager.get(`phases.${phase}`) ?? [];
    const record = items.find(i => i.instanceId === instanceId);
    if (!record) return null;
    return { instanceId, module: record.moduleId, phase, record };
  }

  /** `locate` ohne den Datensatz — die Form, die der Host nach außen gibt. */
  function locatePublic(instanceId) {
    const found = locate(instanceId);
    return found ? { instanceId: found.instanceId, module: found.module, phase: found.phase } : null;
  }

  async function settlePreparedTasks(invocation) {
    if (invocation && !(await invocation._asyncTaskHost.settle(SETTLE_TASKS_TIMEOUT_MS))) {
      throw new Error('Automatic task did not settle');
    }
  }

  /**
   * Legt den lebenden Zustand einer eingehängten Instanz ab, wenn er vom
   * gespeicherten abweicht — oder noch keiner gespeichert ist. Gleicher
   * Inhalt wird nicht neu geschrieben: die Revision hängt am Inhalt, und ein
   * überflüssiges `setModuleState` meldete nur `data:changed`.
   * @param {string} instanceId
   * @param {object|null} instance  das eingehängte Modul
   */
  function persistLive(instanceId, instance) {
    const state = instance?.getState?.();
    if (!state) return;
    const stored = stateManager.getModuleState(instanceId);
    if (stored && sameState(stored, state)) return;
    stateManager.setModuleState(instanceId, state);
  }

  /**
   * Verlaufsgruppen, die die Laufzeit geöffnet hat: Id → ob `historyBegin`
   * schon an der Instanz ankam. Eine noch nicht eingehängte Instanz bekommt
   * es, sobald sie eingehängt ist — vor der Op, die sie einhängen ließ.
   * @type {Map<string, boolean>}
   */
  const historyGroups = new Map();

  /**
   * Ruft einen Verlaufshaken der Instanz auf, falls sie einen hat; `historyBegin` nur eingehängt.
   * @param {string} instanceId
   * @param {'historyBegin'|'historyEnd'} hook
   * @returns {boolean} ob die Instanz eingehängt war
   */
  function callHistoryHook(instanceId, hook) {
    // The view may have left the DOM since `historyBegin`: without its end every
    // later step would join the open group.
    if (hook === 'historyBegin' && workspace.getLiveViewmodel(instanceId) === null) return false;
    try {
      const instance = workspace.getInstance(instanceId);
      if (typeof instance?.[hook] === 'function') instance[hook]();
    } catch (err) {
      // Ohne Gruppe bleibt jeder Schritt einzeln rückgängig; der Lauf geht weiter.
      console.warn(`[api-host] ${hook} failed`, err);
    }
    return true;
  }

  /**
   * Holt ein aufgeschobenes `historyBegin` nach, wenn die Instanz jetzt
   * eingehängt ist.
   * @param {string} instanceId
   */
  function applyPendingBegin(instanceId) {
    if (historyGroups.get(instanceId) !== false) return;
    if (callHistoryHook(instanceId, 'historyBegin')) historyGroups.set(instanceId, true);
  }

  return {
    // Der schreibgeschützte Projektzustand. Die Kernschicht darf
    // `stateManager` nicht selbst nach UI-Vorbedingungen fragen — sie kennt
    // ihn nur als `deps`; der Zustand gehört zur laufenden App und damit
    // hierher (Review-Befund I2).
    isCompleted() {
      return stateManager.isCompleted() === true;
    },

    /**
     * Ask the user before something is deleted for an api client, with the
     * same dialog as every delete button (core/delete-confirm.js).
     * @param {string} message
     * @returns {Promise<boolean>}
     */
    async confirmDelete(message) {
      return await dialog?.confirm({ message, danger: true, confirmLabel: i18n.t('common.delete') }) === true;
    },

    getCurrentView() {
      const info = workspace.getActiveModuleInfo();
      if (!info) return null;
      return locatePublic(info.instanceId);
    },

    async openInstance(instanceId, options) {
      const found = locatePublic(instanceId);
      if (!found) return null;
      await router.navigate({
        kind: 'module',
        projectId: stateManager.getActiveProjectId(),
        instanceId,
      }, options);
      return found;
    },

    /**
     * Ob die Instanz ein lebendes Viewmodel hat oder gerade eingehängt wird.
     * Eine Instanz eines anderen Reiters ist es nur, solange sie beschäftigt ist (workspace.getLiveViewmodel).
     * @param {string} instanceId
     * @returns {boolean}
     */
    isMounted(instanceId) {
      return workspace.getLiveViewmodel(instanceId) !== null || workspace.isPending(instanceId);
    },

    /**
     * Ob die Instanz das aktive Modul des sichtbaren Reiters ist.
     * @param {string} instanceId
     * @returns {boolean}
     */
    isDisplayed(instanceId) {
      // Sichtbar ist der Workspace, solange keine Seite darüber liegt. Die Route
      // kann nicht entscheiden, welches Modul aktiv ist: Hinzufügen und
      // Phasenwechsel schalten den Workspace um, ohne sie zu setzen.
      return router.getCurrentRoute()?.kind !== 'page' && workspace.getActiveInstanceId() === instanceId;
    },

    /**
     * Ein Toast für Instanzen, die der API-Client im Hintergrund geändert hat.
     * Der Knopf öffnet die erste.
     * @param {string[]} instanceIds
     */
    notifyBackgroundChange(instanceIds) {
      if (!instanceIds?.length) return;
      // Entfernte Instanzen gibt es nicht mehr: nichts zu melden, nichts zu öffnen.
      const present = instanceIds.map(id => locate(id)).filter(Boolean);
      if (present.length === 0) return;
      const first = present[0].instanceId;
      let message;
      const found = present.length === 1 ? present[0] : null;
      if (found) {
        const module = i18n.t(`modules.${found.module}.name`);
        message = found.record.customName
          ? i18n.t('api.backgroundChange.one', { module, name: found.record.customName })
          : i18n.t('api.backgroundChange.oneUnnamed', { module });
      } else {
        message = i18n.t('api.backgroundChange.many', { n: present.length });
      }
      notify(message, 'info', null, {
        action: { label: i18n.t('api.backgroundChange.show'), onClick: () => this.openInstance(first)
          .catch((err) => console.warn('[api-host] opening the changed instance failed', err)) },
      });
    },

    async getViewmodel(instanceId, isCurrentProject, options) {
      // Der Weg mit Ansichtswechsel: für Viewmodel-Kommandos und Abläufe, die
      // das lebende Viewmodel brauchen. Lesen und Model-Kommandos gehen ohne
      // ihn über den Dienst `instances`.
      // Eingehängt wird eine Instanz erst, wenn ihre Phase angezeigt wird
      // (workspace._instantiateModule), und nur solange ihre Phase angezeigt
      // wird, lebt ihr Viewmodel. Eine nie geöffnete Instanz hat keins. Öffnen ist daher Teil des Zugriffs, nicht eine
      // Vorbedingung, die der API-Client selbst erfüllen müsste.
      if (isCurrentProject?.() === false) return null;
      const opened = await this.openInstance(instanceId, options);
      if (!opened || isCurrentProject?.() === false) return null;
      // Und auf das Ende des Einhängens warten. `router.navigate()` kommt
      // zurück, sobald der Router seine Schicht abgearbeitet hat — das
      // Einhängen selbst hängt an fire-and-forget-Events, läuft also
      // möglicherweise noch. Ohne dieses Warten meldete ein `instance.call`
      // direkt nach `module.add` reproduzierbar `unknown_instance`
      // („Ansicht nicht geöffnet"), obwohl die Ansicht längst im DOM stand.
      const instance = await workspace.whenInstanceReady(instanceId);
      if (isCurrentProject?.() === false) return null;
      applyPendingBegin(instanceId);
      return instance?.getActionData?.() ?? null;
    },

    async prepareAgentTarget(instanceId, assertScope) {
      assertScope();
      if (!this.isMounted(instanceId)) return;
      const instance = await workspace.whenInstanceReady(instanceId);
      assertScope();
      if (!instance) return;
      const taskHost = instance.getActionData?.()?._asyncTaskHost;
      if (taskHost?.hasPersistentAuto) {
        // A pre-existing follow-up on this Model belongs to the live edit.
        // Project-wide tasks can be waiting on the API queue held by this run.
        await taskHost.settle(SETTLE_TASKS_TIMEOUT_MS, true);
        assertScope();
      }
      stateManager.captureAgentDraft(() => this.flushAgentInput(instanceId, true));
    },

    flushAgentInput(instanceId, persist = false) {
      const instance = workspace.getInstance(instanceId);
      instance?.getActionData?.()?.flushPendingWork?.();
      if (persist) instance?.flushWorkspaceState?.();
      else instance?.flushViews?.();
    },

    getAgentTaskStatus(instanceId) {
      return workspace.getLiveViewmodel(instanceId)?._asyncTaskHost?.readStatus();
    },

    async settleAgentModel(scope) {
      const viewmodel = workspace.getLiveViewmodel(scope.instanceId);
      if (viewmodel?._asyncTaskHost?.hasPersistentAuto) {
        await this.withAgentViewmodel(viewmodel, { ...scope, autoMode: 'persistent' }, settlePreparedTasks);
      }
    },

    async projectAgentTasks(scope) {
      const { instanceId, instanceRun } = scope;
      const viewmodel = workspace.getLiveViewmodel(instanceId);
      const projection = { ...scope, autoMode: 'read' };
      if (viewmodel?._asyncTaskHost?.hasReadAuto) {
        await this.withAgentViewmodel(viewmodel, projection, settlePreparedTasks);
      } else if (instanceRun.isNew(instanceId) && instanceRun.viewState(instanceId).hasReadAuto) {
        // This instance already ran a view action using transient data in
        // this stack. Its temporary view can project from the same data.
        await this.withPreparedAgentViewmodel(projection, settlePreparedTasks);
      }
    },

    async withAgentViewmodel(viewmodel, { model, source, instanceRun, reenter, instanceId, moduleId, autoMode, detached }, invoke) {
      instanceRun.assertScope();
      let active = true;
      const check = () => {
        instanceRun.assertScope();
        if (!active) throw new Error('Viewmodel action is no longer active');
      };
      const pending = [];
      const prepared = instanceRun.viewState?.(instanceId) ?? { transient: new Map(), afterCommit: new Map() };
      const taskHost = viewmodel._asyncTaskHost;
      if (taskHost?.hasReadAuto) prepared.hasReadAuto = true;
      let auto;
      const waitForWork = (promise) => {
        check();
        pending.push(Promise.resolve(promise).then(() => null, error => ({ error })));
      };
      const continueInView = instanceRun.isNew(instanceId) ? null : (action) => {
        check();
        return action(viewmodel);
      };
      const runEventBus = {
        on: (...args) => eventBus?.on(...args),
        off: (...args) => eventBus?.off(...args),
        emit(name, payload) {
          check();
          if (name === 'module:activated' && instanceRun.isNew(payload.instanceId)) {
            instanceRun.noteStructureEvent(name, payload);
          } else eventBus?.emit(name, payload);
        },
      };
      const runInstances = Object.freeze({
        list: (options) => { check(); return source.list(options); },
        read: (id, options) => { check(); return instanceRun.read(id, options); },
        readSync: (id, options) => { check(); return source.read(id, options); },
        interact: (stack, { quiet = false } = {}) => {
          check();
          return reenter(stack, { instanceId, moduleId, quiet });
        },
      });
      // Only the invocation receives this receiver. Alpine and concurrent UI
      // handlers keep the actual component and its ordinary persist watch.
      const computed = viewmodel._computedCells;
      const agentComputed = viewmodel._agentComputed;
      const invocation = new Proxy(viewmodel, {
        get(target, prop, receiver) {
          if (prop === 'model') {
            check();
            return model;
          }
          if (prop === '_ui') {
            check();
            const ui = Reflect.get(target, prop, receiver);
            return ui && { ...ui, model, source, component: invocation, waitForAgentWork: waitForWork, continueInView,
              agentTransient(key, create) {
                if (!prepared.transient.has(key)) prepared.transient.set(key, create());
                return prepared.transient.get(key);
              },
              afterAgentCommit: (key, action) => prepared.afterCommit.set(key, async isCurrent => {
                if (!detached) {
                  if (isCurrent() && !ui.isGone?.()) return action(viewmodel);
                  return;
                }
                // A new instance's temporary view is already disposed. Only
                // use the actual mount started by structural publication.
                if (workspace.isPending(instanceId) &&
                    !await workspace.whenInstanceReady(instanceId, { followRemounts: false })) return;
                const current = workspace.getLiveViewmodel(instanceId);
                if (isCurrent() && current?._ui && !current._ui.isGone?.()) return action(current);
              }),
              services: Object.freeze({ ...ui.services, instances: runInstances,
                stateManager: instanceRun.state, eventBus: runEventBus }) };
          }
          if (prop === '_asyncTasks' && auto) {
            check();
            return { ...Reflect.get(target, prop, receiver), ...prepared.auto?.slots, ...auto.slots };
          }
          if (prop === '_asyncTaskHost') {
            check();
            return taskHost && { ...taskHost,
              start: (name, args, signal) => taskHost.start(name, args, signal, invocation),
              settle: async (timeout) => {
                if (!auto) return taskHost.settle(timeout);
                const version = auto.readNames.size ? instanceRun.preparedDataVersion?.() : undefined;
                const settled = await auto.settle(timeout);
                check();
                if (settled) {
                  prepared.auto = { slots: { ...prepared.auto?.slots, ...auto.slots }, errors: auto.errors };
                  prepared.autoStatus ??= new Map();
                  for (const [name, status] of Object.entries(auto.readStatus())) {
                    prepared.autoStatus.set(name, { status, version: auto.readNames.has(name) ? version : undefined });
                  }
                  if (auto.readNames.size) prepared.readVersion = version;
                }
                return settled;
              },
            };
          }
          if (computed && agentComputed && Object.hasOwn(computed, prop)) {
            check();
            return agentComputed(prop, receiver, source);
          }
          return Reflect.get(target, prop, receiver);
        },
        set(target, prop, value) {
          check();
          if (prop === 'model') throw new Error('Cannot replace the prepared model');
          return Reflect.set(target, prop, value);
        },
      });
      try {
        auto = taskHost?.forkAuto?.(invocation, prepared.auto, autoMode);
        const result = await invoke(invocation);
        check();
        for (const work of pending) {
          const failed = await work;
          check();
          if (failed) throw failed.error;
        }
        return result;
      } finally {
        auto?.release();
        active = false;
      }
    },

    async withPreparedAgentViewmodel(scope, invoke) {
      const { instanceId, moduleId, instanceRun } = scope;
      instanceRun.assertScope();
      // This structure is private until CAS. Use the existing detached host
      // while keeping real user confirmation for any dialog the action opens.
      const instance = await workspace.instantiateDetached(instanceId, moduleId, {
        eventBus: new EventBus(), dialog: dialog?.forView?.() ?? dialog,
        stateManager: {
          get: instanceRun.state.get, getModuleState: () => scope.model.toJSON(),
          getProjectCycle: instanceRun.state.getProjectCycle,
          getActiveProjectId: instanceRun.state.getActiveProjectId,
          isCompleted: instanceRun.state.isCompleted,
          setModuleState() {},
        },
      });
      try {
        instanceRun.assertScope();
        const viewmodel = instance?.getActionData?.();
        if (!viewmodel) return invoke(null);
        return await this.withAgentViewmodel(viewmodel, { ...scope, detached: true }, invoke);
      } finally {
        await workspace.disposeDetached(instanceId, instance);
      }
    },

    publishAgentStructure(events, isCurrent) {
      for (const { name, payload } of events) {
        if (!isCurrent()) return;
        const found = locate(payload.instanceId);
        if (name === 'module:removed' ? found : !found) continue;
        if (name === 'module:removed') {
          instances?.releaseModel(stateManager.getActiveProjectId(), payload.instanceId);
        }
        eventBus.emit(name, payload);
      }
    },

    async addInstance(moduleId, phase, { callerPhase = null, isCurrentProject, silent = false } = {}) {
      // Der schreibgeschützte Zustand verwirft den Schreibzugriff still;
      // dann gibt es nichts zu melden außer: es ist nichts passiert.
      if (this.isCompleted()) return null;
      const def = moduleRegistry.get(moduleId);
      const instanceId = createInstance(stateManager, moduleRegistry, eventBus, moduleId, def, { phase, callerPhase, silent });
      // KEIN Rückfall auf ein zusammengesetztes Ergebnis: findet `locate()`
      // die Instanz nicht, existiert sie nicht, und eine erfundene Id wäre
      // die schlechteste mögliche Antwort (Review-Befund I2).
      const found = locatePublic(instanceId);
      if (!found) return null;
      // Den Ausgangszustand einmal ablegen — nach dem Einhängen, denn erst
      // `init()` des Moduls bringt sein Model in Form. Ohne ihn hätte die
      // Instanz bis zum ersten Ansichtswechsel keinen gespeicherten Zustand;
      // das spätere Neuschreiben durch `_persistAllModuleStates` wäre eine
      // Revisionsänderung, und der erste Schreibzugriff des API-Clients nach
      // `module.add` scheiterte mit `stale_revision`.
      const instance = await workspace.whenInstanceReady(instanceId);
      if (isCurrentProject?.() === false) return found;
      persistLive(instanceId, instance);
      applyPendingBegin(instanceId);
      return found;
    },

    /**
     * Duplicates an instance through the same path as the tab action
     * (`workspace.duplicateInstance`). A mounted original is settled first,
     * so an edit still in the debounce is part of the copy. Like
     * `addInstance`, the copy's initial state is stored once it is mounted.
     * @param {string} sourceId
     * @returns {Promise<{ instanceId: string, module: string, phase: string, source: string }|null>}
     *   null when refused or unknown
     */
    async duplicateInstance(sourceId) {
      if (this.isCompleted()) return null;
      if (this.isMounted(sourceId)) await this.settle(sourceId);
      const instanceId = await workspace.duplicateInstance(sourceId);
      const found = instanceId ? locatePublic(instanceId) : null;
      if (!found) return null;
      persistLive(instanceId, await workspace.whenInstanceReady(instanceId));
      applyPendingBegin(instanceId);
      return { ...found, source: sourceId };
    },

    removeInstance(instanceId, isCurrentProject, canCommit, onCommit, options) {
      if (this.isCompleted()) return Promise.resolve(false);
      return workspace.removeInstance(instanceId, isCurrentProject, canCommit, onCommit, options);
    },

    /**
     * Bringt eine im Stapel entfernte Instanz zurück: dieselbe Id, derselbe
     * Eintrag an derselben Stelle (wenn bekannt), der Zustand von vor dem
     * Entfernen. Die Ansicht springt nicht hin.
     * @param {{ instanceId: string, module: string, phase: string, state: object|null,
     *   record?: object, index?: number }} entry
     * @param {{ activateFallback?: boolean }} [options]
     * @returns {Promise<void>}
     */
    async restoreInstance(entry, options) {
      await workspace.restoreInstance(entry, options);
    },

    /**
     * Schreibt einen zurückgenommenen Stand in eine eingehängte Instanz,
     * damit sie ihn zeigt und ihr persist-Weg nicht den verworfenen
     * zurückschreibt. Der Weg ist `applyRemoteState` der Instanz — derselbe
     * wie bei einer Fernänderung: bei einem Modul in Zielform setzt er die
     * Felder des lebenden Models, ein Modul alter Form wie das Arbeitsblatt
     * bringt damit auch sein Grid auf den Stand. Eine nicht eingehängte
     * Instanz lädt beim Einhängen den gespeicherten Stand; für sie ist
     * nichts zu tun.
     * @param {string} instanceId
     * @param {object|null} state
     */
    applyLiveState(instanceId, state) {
      if (state === null || state === undefined) return;
      if (workspace.getLiveViewmodel(instanceId) === null) return;
      try {
        workspace.getInstance(instanceId)?.applyRemoteState?.(state);
      } catch (err) {
        // Der gespeicherte Stand ist schon zurück; die Rücknahme geht weiter.
        console.warn('[api-host] applying the rolled-back state failed', err);
      }
    },

    /**
     * Öffnet eine Verlaufsgruppe: alles, was bis `historyEnd` geschieht,
     * nimmt ein Rückgängig zurück. Ist die Instanz nicht eingehängt, kommt
     * der Haken an, sobald `getViewmodel` oder `addInstance` sie eingehängt
     * hat. Ein zweiter Aufruf für dieselbe Id öffnet nichts Zweites.
     * @param {string} instanceId
     */
    historyBegin(instanceId) {
      if (historyGroups.has(instanceId)) return;
      historyGroups.set(instanceId, false);
      beginDetachedGroup(instanceId);
      applyPendingBegin(instanceId);
    },

    /**
     * Schließt die Verlaufsgruppe — nur, wenn ihr `historyBegin` an der
     * Instanz ankam.
     * @param {string} instanceId
     */
    historyEnd(instanceId, isCurrentProject) {
      const applied = historyGroups.get(instanceId) === true;
      historyGroups.delete(instanceId);
      endDetachedGroup(instanceId);
      if (applied && isCurrentProject?.() !== false) callHistoryHook(instanceId, 'historyEnd');
    },

    /**
     * Wartet, bis Alpine die Effekte der letzten Änderung abgearbeitet hat —
     * darin läuft der persist-`$watch` (`core/template-module.js`). Erst
     * danach steht eine eigene Änderung des API-Clients im `stateManager`.
     *
     * Mit `instanceId` sorgt es zusätzlich dafür, dass der gespeicherte
     * Zustand der Instanz ihrem lebenden gleicht, bevor die Laufzeit die
     * Revision vermerkt. Sonst schriebe ihn ein Späterer — der nächste
     * Ansichtswechsel (`_persistAllModuleStates`) einen nie gespeicherten
     * oder beim `init()` normalisierten Zustand, ein Entpreller im Modul
     * seine aufgeschobene Arbeit —, die Revision drehte sich ohne fremde
     * Änderung, und der nächste Schreibzugriff des API-Clients scheiterte mit
     * `stale_revision`.
     *
     * Aufgeschobene Arbeit zieht das Modul selbst vor: bietet sein Viewmodel
     * `flushPendingWork()`, ruft settle es synchron auf und wartet danach
     * einen weiteren Tick ab. In Kauf genommen: eine noch nicht gespeicherte
     * Nutzereingabe, die zum Settle-Zeitpunkt im Modul steht, gilt damit als
     * gesehen.
     * @param {string} [instanceId]  die Instanz, deren Revision gleich vermerkt wird
     * @param {() => boolean} [isCurrentProject]
     * @returns {Promise<void>}
     */
    async settle(instanceId, isCurrentProject) {
      const tick = () => new Promise((resolve) => nextTick(resolve));
      await tick();
      if (instanceId === undefined || isCurrentProject?.() === false) return;
      const instance = await workspace.whenInstanceReady(instanceId);
      if (isCurrentProject?.() === false) return;
      const viewmodel = instance?.getActionData?.();
      if (typeof viewmodel?.flushPendingWork === 'function') {
        viewmodel.flushPendingWork();
        await tick();
        if (isCurrentProject?.() === false) return;
      }
      // Laufende auto-Abläufe (core/async-task.js) gehören zum Stand der Instanz.
      if (typeof viewmodel?._asyncTaskHost?.settle === 'function') {
        await viewmodel._asyncTaskHost.settle(SETTLE_TASKS_TIMEOUT_MS);
        if (isCurrentProject?.() === false) return;
      }
      // persistLive schreibt den Stand selbst: die entprellte Speicherung (Models mit table()) entfällt.
      instance?.cancelPersist?.();
      persistLive(instanceId, instance);
    },
  };
}
