/**
 * D.Mike — Laufzeit der API (api-runtime.js)
 *
 * Drei Schritte, immer in dieser Reihenfolge:
 *   1. Einwilligungstor — vor JEDEM Aufruf, auch dem
 *      parameterlosen. Ohne Zustimmung fließt keine Information.
 *   2. Prüfung des GANZEN Stapels — schlägt sie fehl, passiert
 *      kein Seiteneffekt, und die Rückgabe enthält keine Teilergebnisse.
 *   3. Ausführung, der Reihe nach, mit Referenzauflösung gegen die bereits
 *      erzielten Ergebnisse. Änderungen im revisionsgeprüften Lauf werden
 *      vorbereitet und gemeinsam bestätigt. Adapter ohne diesen Schreibweg
 *      nehmen Laufzeitfehler über das Journal zurück. `results` zeigt, wie
 *      weit der Stapel kam.
 *
 * Aufrufe werden SERIALISIERT (eine Promise-Kette, unten): die Prüfung gilt
 * gegen den Zustand zum Beginn der Ausführung, und zwei nebenläufige
 * `interact()`-Aufrufe können ihre Effekte nicht verschränken.
 *
 * Und sie liefert NIE eine rohe Ausnahme nach außen — der äußere Fang-Punkt
 * umschließt den ganzen Körper, nicht nur den Op-Aufruf.
 *
 * Eine Kette für den externen API-Client, interne API-Clients und `interactAsModule`
 * für Module (`ctx.instances.interact`). Der Modulweg fragt keine
 * Einwilligung, prüft keine gelesene Revision, verlangt an `instance.call`
 * und `instance.set` das Feld `module` und lässt an einem umgestellten Ziel
 * keine Viewmodel-Kommandos und keine `asyncTask`-Aktionen zu — die gehören
 * der Oberfläche und dem API-Client. Ruft eine laufende Aktion selbst
 * `interactAsModule` auf (die Instanz, an der sie gerade arbeitet), läuft der
 * innere Stapel im äußeren Lauf statt hinten in der Kette — dort warteten
 * beide aufeinander. Der innere Stapel verwendet dieselbe Vorbereitung
 * oder dasselbe Journal. Sein Fehler lässt die auslösende Aktion scheitern.
 *
 * `window` kommt hier nicht vor: Stufe 1 ist ein dünner `window`-Adapter
 * (`startup/api-surface.js`), Stufe 2 bindet denselben Runtime an einen
 * HTTP-Client.
 */
import { CONTRACT_VERSION, ERRORS, OPS } from './api-contract.js';
import { axiError } from './api-errors.js';
import { validateBatch, checkResolvedParamTypes, isWritingAction } from './api-validate.js';
import { resolveRefs, isRef } from './api-refs.js';
import { buildWorld, buildCatalog, buildInstanceList } from './api-catalog.js';
import { flattenBriefing } from './api-briefing.js';
import { createOps } from './api-ops.js';
import { createEntryResolver, referencedModules } from './api-entries.js';
import { createRevisionTracker } from './api-revisions.js';
import { createJournal } from './api-journal.js';
import { createInstanceRun } from './instance-run.js';

const EXACT_ACTIVATION = Object.freeze({ activateFallback: false });

/**
 * @typedef {{ projectId: string, authorized: () => boolean, signal?: AbortSignal }} LocalApiScope
 * @typedef {{ interact: (input?: object|object[]) => Promise<object> }} LocalApiClient
 * @typedef {{ isAuthorized: () => boolean, isCurrentProject: () => boolean, assertAuthorized: () => void, signal?: AbortSignal }} LocalApiGuard
 */

/**
 * Die Aktionsformen, wie der API-Client sie liest: je op `params` und `result`,
 * abgeleitet aus `OPS` und nicht nebenher aufgeschrieben.
 * @returns {Record<string, { params: object, result: object }>}
 */
function opShapes() {
  const out = {};
  for (const [name, spec] of Object.entries(OPS)) out[name] = { params: spec.params, result: spec.result };
  return out;
}

/**
 * @param {object} deps
 * @param {object} deps.stateManager
 * @param {object} deps.moduleRegistry
 * @param {object} deps.i18n
 * @param {Record<string, object>} deps.registry  API_REGISTRY
 * @param {(id: string) => Promise<object|null>} deps.getHelp  für `module.describe`
 * @param {{ ensure: () => Promise<object> }} deps.consent
 * @param {object} deps.host  siehe ui/api-host.js
 * @param {string} deps.appVersion
 * @param {object} [deps.moduleResources]  texts of the modules, for the operations `tableState.*`
 * @param {object} [deps.instances]  Dienst aus core/instances.js; ohne ihn
 *   laufen Lesen und Schreiben über den Ansichtswechsel
 * @param {object} [deps.entries]  Auflöser aus api-entries.js (Naht für Tests)
 * @param {object} [deps.revisions]  Merker aus api-revisions.js; ohne Angabe
 *   ein frischer (Naht für Unit-Tests)
 * @returns {{
 *   interact: (input?: object|object[]) => Promise<object>,
 *   createLocalApiClient: (scope: LocalApiScope) => LocalApiClient,
 *   interactAsModule: (input: object|object[], caller: { instanceId: string|null, moduleId: string, quiet?: boolean, onBackgroundChange?: (ids: string[]) => void }) => Promise<object>,
 * }}
 */
export function createApiRuntime(deps) {
  const { stateManager, moduleRegistry, i18n, registry, consent, host, appVersion } = deps;
  // Schema-Module stehen im Registry nur als Platzhalter; der Auflöser lädt
  // ihren Eintrag bei Bedarf aus dem Modulcode (api-entries.js).
  const entries = deps.entries ?? createEntryResolver(registry, (id) => moduleRegistry.loadModule?.(id));
  const ops = createOps({ ...deps, entries });

  // Ansichtsfelder zählen nicht zur Revision: ein Klick des Nutzers macht
  // nichts veraltet. Der Kern kennt nur Pfade, die Zuordnung Instanz → Modul
  // → `viewFields` steht hier.
  const ignorePathsOf = (instanceId) => {
    const instance = buildInstanceList({ stateManager, i18n }).find(i => i.id === instanceId);
    return entries.view()[instance?.module]?.viewFields ?? [];
  };

  // Lesen vor Schreiben: was der API-Client gesehen hat.
  // Nur im Speicher — nach einem Neuladen ist nichts gelesen.
  const externalRevisions = deps.revisions ?? createRevisionTracker(stateManager, ignorePathsOf);

  /**
   * Prüft eine schreibende Aktion gegen den Merker — zur Ausführungszeit und
   * je Aktion, nicht im Validator: zwischen zwei `await` kann der Nutzer
   * gearbeitet haben.
   * @param {string} op
   * @param {object} params  die Aktion mit aufgelösten Referenzen
   * @param {ReturnType<typeof createRevisionTracker>} revisions
   * @returns {object|null} ein AXI-Fehler `stale_revision` — ohne Token und
   *   ohne `available` — oder null
   */
  function staleRevision(op, params, revisions) {
    if (!isWritingAction({ op, method: params.method })) return null;
    // A remembered state changes neither revision, and it is a copy of the
    // table as it is now, not a value taken from an earlier reading.
    if (op.startsWith('tableState.')) return null;
    if (op === 'instance.call' || op === 'instance.set') {
      // Eine Instanz, die es nicht gibt, meldet die Op selbst als
      // `unknown_instance` mit den gültigen Ids — die nützlichere Antwort.
      const exists = buildInstanceList({ stateManager, i18n }).some(i => i.id === params.instance);
      if (!exists || revisions.isInstanceCurrent(params.instance)) return null;
      return axiError(ERRORS.STALE_REVISION,
        i18n.t('api.errors.staleRevision', { instance: params.instance }));
    }
    if (revisions.isStructureCurrent()) return null;
    return axiError(ERRORS.STALE_REVISION, i18n.t('api.errors.staleStructure'));
  }

  async function checkRunRevision(instanceRun, seen, op, params, revisions) {
    if (!isWritingAction({ op, method: params.method })) return null;
    if (op === 'instance.call' || op === 'instance.set') {
      const exists = buildInstanceList({ stateManager: instanceRun.state, i18n }).some(i => i.id === params.instance);
      if (!exists) return null;
      await instanceRun.prepare(params.instance);
      instanceRun.assertScope();
      const reading = instanceRun.readBase(params.instance);
      if (!revisions || seen.instances.has(params.instance) || revisions.isConfirmedInstanceCurrent(params.instance, reading)) return null;
      return axiError(ERRORS.STALE_REVISION, i18n.t('api.errors.staleRevision', { instance: params.instance }));
    }
    await instanceRun.prepareStructure();
    instanceRun.assertScope();
    if (!revisions || op.startsWith('tableState.') || seen.structure
        || revisions.isConfirmedStructureCurrent(instanceRun.structureBase())) return null;
    return axiError(ERRORS.STALE_REVISION, i18n.t('api.errors.staleStructure'));
  }

  function recordRunRead(run, op, params, outcome, revisions) {
    if (!revisions) return;
    if (op === 'project.read' || op === 'module.add' || op === 'module.remove' || op === 'module.duplicate') {
      run.seen.structure = true;
    }
    if (op === 'module.remove') run.seen.instances.set(params.instance, false);
    else if (op === 'instance.call' || op === 'instance.set') run.seen.instances.set(params.instance, true);
    else if (op === 'module.add' || op === 'module.duplicate') run.seen.instances.set(outcome.instanceId, true);
  }

  function publishRunReads(run, revisions, receipt) {
    if (!revisions) return;
    const { instanceRun, seen } = run;
    for (const [id, present] of seen.instances) {
      if (present) revisions.markConfirmedInstance(id, instanceRun.readBase(id, receipt));
      else revisions.forgetInstance(id);
    }
    if (seen.structure) revisions.markConfirmedStructure(instanceRun.structureBase(receipt));
  }

  function finishUnsuccessfulRun(outcome, results) {
    const base = { ok: false, contract: CONTRACT_VERSION, results };
    if (outcome.status === 'conflict' && !outcome.aborted) {
      return { ...base, error: ERRORS.STALE_REVISION, message: i18n.t('api.errors.staleStructure'), rolledBack: true };
    }
    if (outcome.status === 'read_only') {
      return { ...base, error: ERRORS.PROJECT_COMPLETED, message: i18n.t('app.projectReadOnly'), rolledBack: true };
    }
    if (outcome.status === 'missing' || outcome.status === 'cancelled') return { ...localDenied(), results, rolledBack: true };
    const detail = outcome.error?.message ?? i18n.t('app.storage.notSaved');
    return { ...base, error: ERRORS.FLUSH_FAILED, message: i18n.t('api.errors.flushFailed', { detail }),
      ...(outcome.status === 'unconfirmed' ? {} : { rolledBack: true }) };
  }

  /**
   * Vermerkt nach einer gelungenen Aktion, was der API-Client jetzt kennt. Vorher
   * wartet `host.settle()` bei einer eingehängten Instanz die Persistenz ab:
   * der persist-`$watch` läuft erst im nächsten Alpine-Tick, und eine eigene Änderung, die danach landet,
   * sähe beim nächsten Schreiben wie eine fremde aus. Auch nach `read`: das
   * Einhängen einer Instanz kann ihr Model im `init()` normalisieren. Mit der
   * Instanz-Id legt der Host zudem einen noch fehlenden Zustand ab — sonst
   * schriebe ihn erst der nächste Ansichtswechsel, und die Revision drehte
   * sich ohne Änderung. `catalog.read`, `module.describe` und
   * `instance.open` zeigen keinen Inhalt und vermerken nichts.
   * Ohne `track` (Modulweg) wartet die Laufzeit nur `settle` ab und vermerkt
   * nichts: ein Modul liest nicht für den API-Client, und sein Schreiben soll
   * die Instanz für den API-Client veralten lassen wie jede fremde Änderung —
   * auch eine, die erst im persist-`$watch` landet.
   * @param {string} op
   * @param {object} params
   * @param {any} outcome  das Ergebnis der Op
   * @param {ReturnType<typeof createRevisionTracker>|null} revisions
   * @param {() => boolean} [isCurrentProject]
   * @returns {Promise<void>}
   */
  async function noteSeen(op, params, outcome, revisions, isCurrentProject) {
    if (!revisions) {
      try {
        if (op === 'instance.call' || op === 'instance.set') {
          if (host.isMounted(params.instance)) await host.settle(params.instance, isCurrentProject);
        } else if (op === 'module.add' || op === 'module.duplicate') {
          await host.settle(outcome.instanceId, isCurrentProject);
        } else if (op === 'module.remove') {
          await host.settle(undefined, isCurrentProject);
        }
      } catch {
        // Wie unten: die Aktion ist gelungen, ihr Ergebnis bleibt.
      }
      return;
    }
    try {
      if (op === 'project.read') {
        revisions.markStructure();
      } else if (op === 'instance.call' || op === 'instance.set') {
        // Ohne Mount ist der gespeicherte Stand der Stand: der Dienst
        // `instances` hat synchron geschrieben, es gibt nichts abzuwarten.
        if (host.isMounted(params.instance)) await host.settle(params.instance, isCurrentProject);
        if (isCurrentProject?.() === false) return;
        revisions.markInstance(params.instance);
      } else if (op === 'module.add' || op === 'module.duplicate') {
        // `host.addInstance` hat das Einhängen schon abgewartet; erst danach
        // steht der Ausgangszustand, dessen Revision hier vermerkt wird.
        await host.settle(outcome.instanceId, isCurrentProject);
        if (isCurrentProject?.() === false) return;
        revisions.markStructure();
        revisions.markInstance(outcome.instanceId);
      } else if (op === 'module.remove') {
        await host.settle(undefined, isCurrentProject);
        if (isCurrentProject?.() === false) return;
        revisions.markStructure();
        revisions.forgetInstance(params.instance);
      }
    } catch {
      // `settle` und die Revision berühren Modulcode und dürfen werfen. Die
      // Aktion ist dann trotzdem gelungen; ihr Ergebnis und das Speichern
      // am Stapelende dürfen nicht verloren gehen. Unvermerkt ist sicher:
      // der nächste Schreibzugriff verlangt ein neues Lesen.
      const id = op === 'module.add' || op === 'module.duplicate' ? outcome?.instanceId : params.instance;
      if (typeof id === 'string') revisions.forgetInstance(id);
    }
  }

  /**
   * Das API-Briefing als Klartext in der aktiven Sprache. Dynamisch geladen:
   * er gehört nicht ins Start-Bundle, und gebraucht wird er nur beim
   * parameterlosen Aufruf.
   * @returns {Promise<string>}
   */
  async function briefingText() {
    const { default: text } = await import('./api-briefing-text.js');
    return flattenBriefing(text, i18n.getLanguage());
  }

  /** Die Antwort auf `interact()` ohne Parameter. */
  async function describeSurface(state = stateManager) {
    return {
      ok: true,
      contract: CONTRACT_VERSION,
      appVersion,
      language: i18n.getLanguage(),
      cycle: state.getProjectCycle(),
      // Der eine API-Briefing (api-briefing-text.js), nur hier ausgeliefert.
      briefing: await briefingText(),
      // Die Daten des früheren `usage`; die Prosa dazu steht nur im Briefing.
      ops: opShapes(),
      errors: Object.values(ERRORS),
      catalog: buildCatalog({ moduleRegistry, i18n, registry: entries.view() }),
      instances: buildInstanceList({ stateManager: state, i18n }),
      view: host.getCurrentView(),
    };
  }

  /**
   * Ob jede Aktion syntaktisch ein Abbruchaufruf ist (`instance.call` auf
   * eine Methode, die auf `.cancel` endet).
   * @param {object|object[]} input
   * @returns {boolean}
   */
  function looksLikeCancelBatch(input) {
    const actions = Array.isArray(input) ? input : [input];
    return actions.length > 0 && actions.every((a) => a && typeof a === 'object' && a.op === 'instance.call'
      && typeof a.instance === 'string' && typeof a.method === 'string' && a.method.endsWith('.cancel'));
  }

  /**
   * Ob jede Aktion im aufgelösten Eintrag ein Task-Abbruch ist (nicht bloß
   * eine Methode, die zufällig `cancel` heißt).
   * @param {object|object[]} input
   * @returns {boolean}
   */
  function isTaskCancelBatch(input) {
    const view = entries.view();
    const instances = buildInstanceList({ stateManager, i18n });
    return (Array.isArray(input) ? input : [input]).every((a) => {
      const module = instances.find((i) => i.id === a.instance)?.module;
      const actions = module ? view[module]?.actions : null;
      const spec = actions && Object.hasOwn(actions, a.method) ? actions[a.method] : null;
      return spec?.target === 'asyncTask' && spec.op === 'cancel';
    });
  }

  /**
   * Meldet geänderte Instanzen, die am Ende des Aufrufs nicht angezeigt
   * werden — ein Toast je Aufruf. Der Host kann fehlen (Tests, Teil-Hosts).
   * @param {string[]} ids
   * @param {((ids: string[]) => void)|null} [report]  the caller's own report instead of the toast
   */
  function notifyBackground(ids, report = null) {
    // Ein Toast darf das Ergebnis eines schon angewandten Stapels nie kippen.
    try {
      const hidden = ids.filter(id => !host.isDisplayed?.(id));
      if (hidden.length === 0) return;
      if (report) report(hidden);
      else host.notifyBackgroundChange?.(hidden);
    } catch (err) {
      console.warn('[api] background-change toast failed', err);
    }
  }

  /**
   * Ob ein Modul diese Aktion an diesem Modul aufrufen darf. Viewmodel-
   * Kommandos und `asyncTask`-Aktionen eines umgestellten Moduls sind der
   * Oberfläche und dem API-Client vorbehalten; ein Modul schreibt über
   * Model-Kommandos, `instance.set` oder die Aktionen eines Moduls alter Form.
   * @param {string} moduleId
   * @param {string} method
   * @returns {object|null} ein AXI-Fehler `not_module_surface` oder null
   */
  function moduleSurfaceError(moduleId, method) {
    const actions = entries.view()[moduleId]?.actions;
    const spec = actions && Object.hasOwn(actions, method) ? actions[method] : null;
    if (spec?.target !== 'viewmodel' && spec?.target !== 'asyncTask') return null;
    return axiError(ERRORS.NOT_MODULE_SURFACE,
      i18n.t('api.errors.notModuleSurface', { module: moduleId, method }));
  }

  /**
   * Die Prüfungen, die nur für Module gelten, in der Hülle des Prüfers:
   * `module` ist an `instance.call` und `instance.set` Pflicht, und eine
   * Aktion mit literalem `module` darf kein Viewmodel-Kommando und keine
   * `asyncTask`-Aktion sein. Läuft nach `validateBatch`, vor jedem
   * Seiteneffekt.
   * @param {object[]} actions  der geprüfte Stapel
   * @returns {object|null} `validation_failed` mit `cause` oder null
   */
  function moduleBatchError(actions) {
    for (let index = 0; index < actions.length; index++) {
      const a = actions[index];
      if (a.op !== 'instance.call' && a.op !== 'instance.set') continue;
      let cause = null;
      if (a.module === undefined) {
        cause = axiError(ERRORS.MISSING_PARAM,
          i18n.t('api.errors.missingParam', { op: a.op, param: 'module' }),
          { available: Object.keys(OPS[a.op].params) });
      } else if (a.op === 'instance.call' && typeof a.module === 'string' && typeof a.method === 'string') {
        cause = moduleSurfaceError(a.module, a.method);
      }
      if (cause) {
        const id = a.id ?? null;
        return {
          ok: false,
          contract: CONTRACT_VERSION,
          error: ERRORS.VALIDATION_FAILED,
          message: id
            ? i18n.t('api.errors.validationFailed', { index, id })
            : i18n.t('api.errors.validationFailedNoId', { index }),
          index,
          id,
          cause,
        };
      }
    }
    return null;
  }

  /**
   * Ein Lauf: was Aktionen eines Stapels — und Stapel, die im Lauf
   * wiedereintreten — gemeinsam fortschreiben.
   * @param {{ journal?: boolean, localScope?: LocalApiGuard|null }} [options]  `journal: false` für einen reinen
   *   Task-Abbruch neben der Kette: er schreibt keinen Zustand, und eine
   *   Rücknahme spielte einen alten Stand über den Lauf, der gerade schreibt
   * @returns {{ inOp: { instanceId: string|null, pending: Promise<any>[], failed: object|null }|null,
   *   wrote: boolean, changed: string[], grouped: string[], journal: ReturnType<typeof createJournal>|null,
   *   localScope: LocalApiGuard|null }}
   */
  function newRun({ journal = true, localScope = null } = {}) {
    const projectId = stateManager.getActiveProjectId?.();
    const incarnation = stateManager.getProjectIncarnation?.();
    const assertScope = () => {
      if (localScope && !localScope.isAuthorized()) {
        throw Object.assign(new Error(ERRORS.CONSENT_DENIED), { code: ERRORS.CONSENT_DENIED });
      }
    };
    const instanceRun = stateManager.supportsRevisionedWrites && deps.instances
      && projectId && incarnation
      ? createInstanceRun({ projectId, incarnation, instances: deps.instances, stateManager, assertScope, host })
      : null;
    return {
      localScope, instanceRun, seen: { structure: false, instances: new Map() },
      // Ziel der Aktion, deren Op gerade läuft; sonst null.
      // `pending`: die darin wiedereingetretenen Stapel; die Op endet erst,
      // wenn sie fertig sind — auch wenn die Op selbst sie nicht abwartet.
      // `failed`: die Antwort des ersten davon, der scheiterte.
      inOp: null,
      // Was der Lauf geschrieben hat, für die Rücknahme.
      journal: journal && !instanceRun ? createJournal({ stateManager, host, mountOptions: localScope ? EXACT_ACTIVATION : undefined }) : null,
      // Ein Stapel, der geschrieben hat, flusht EINMAL am Ende des Laufs.
      wrote: false,
      // Ids der wirksam geänderten Instanzen, in der Reihenfolge der ersten
      // Änderung; auch bei späterem Abbruch gefüllt.
      changed: [],
      // Ids der Instanzen mit offener Verlaufsgruppe, in der Reihenfolge des
      // ersten Schreibens. Ein Lauf ist je Instanz ein Rückgängig-Schritt.
      grouped: [],
    };
  }

  /**
   * Öffnet beim ersten Schreiben an einer Instanz deren Verlaufsgruppe.
   * Danach, damit eine Nutzereingabe, die `journalBefore` noch abgelegt hat,
   * ihr eigener Schritt bleibt.
   * @param {object} run  der Lauf
   * @param {string} op
   * @param {object} params  die Aktion mit aufgelösten Referenzen
   */
  function openHistory(run, op, params) {
    if (op !== 'instance.call' && op !== 'instance.set') return;
    const id = params.instance;
    if (typeof id !== 'string' || run.grouped.includes(id)) return;
    run.grouped.push(id);
    try {
      host.historyBegin?.(id);
    } catch (err) {
      console.warn('[api] historyBegin failed', err);
    }
  }

  /**
   * Schließt am Ende des Laufs jede Gruppe, die er geöffnet hat — auch nach
   * einer Rücknahme. Die hat den alten Stand per `applyLiveState` in die
   * Instanz geschrieben und dabei ihren Verlauf verworfen; die Gruppe
   * hinterlässt dann keinen Eintrag.
   * @param {object} run  der Lauf
   */
  function closeHistory(run) {
    for (const id of run.grouped.splice(0)) {
      try {
        host.historyEnd?.(id, run.localScope?.isCurrentProject);
      } catch (err) {
        console.warn('[api] historyEnd failed', err);
      }
    }
  }

  /**
   * Hält vor einer schreibenden Aktion fest, was sie ändern kann: den
   * Zustand der Zielinstanz oder die Projektstruktur. Vor `module.remove`
   * auch Modul, Phase und Zustand der Instanz, die gleich verschwindet.
   * Eine eingehängte Instanz legt vorher ab, was ihr lebendes Model schon
   * hat (`host.settle`): eine Eingabe des Nutzers, die noch im Entpreller
   * steckt, gehört zum Stand von vor dem Stapel, und eine Instanz ohne
   * gespeicherten Stand bekommt einen, auf den die Rücknahme zurück kann.
   * @param {object} journal  das Journal des Laufs
   * @param {string} op
   * @param {object} params  die Aktion mit aufgelösten Referenzen
   * @param {LocalApiGuard|null} local
   * @returns {Promise<(() => void)|undefined>} records a removal once it succeeds
   */
  async function journalBefore(journal, op, params, local) {
    const settleLive = async (id) => {
      if (!host.isMounted(id)) return;
      try {
        await host.settle(id, local?.isCurrentProject);
      } catch (err) {
        // Dann gilt der gespeicherte Stand; die Aktion selbst läuft weiter.
        console.warn('[api] settle before journaling failed', err);
      }
    };
    if (op === 'instance.call' || op === 'instance.set') {
      const id = params.instance;
      if (typeof id !== 'string' || journal.touches(id)) return;
      await settleLive(id);
      local?.assertAuthorized();
      journal.touchInstance(id);
      return;
    }
    journal.touchStructure();
    if (op !== 'module.remove') return;
    const found = buildInstanceList({ stateManager, i18n }).find((i) => i.id === params.instance);
    if (!found) return;
    await settleLive(found.id);
    local?.assertAuthorized();
    return journal.prepareRemoval({
      instanceId: found.id, module: found.module, phase: found.phase,
      state: stateManager.getModuleState(found.id),
    });
  }

  /**
   * Die Fehlerantwort einer Aktion, deren wiedereingetretener Stapel
   * scheiterte. `cause` ist dessen Fehler: der Stapelfehler selbst oder das
   * erste gescheiterte Ergebnis.
   * @param {string} op
   * @param {object} nested  die Antwort des inneren Stapels
   * @returns {object}
   */
  function nestedFailure(op, nested) {
    const failed = nested.error ? nested : nested.results?.find((r) => r?.ok === false) ?? {};
    const cause = { error: failed.error ?? ERRORS.OP_FAILED, message: failed.message ?? '' };
    return axiError(ERRORS.OP_FAILED,
      i18n.t('api.errors.opFailed', { op, detail: cause.message || cause.error }), { cause });
  }

  /** Optionen des API-Aufrufpfads. */
  const API = Object.freeze({ consent: true, revisions: externalRevisions });

  /**
   * Der eigentliche Durchlauf. Serialisiert aufgerufen, siehe unten.
   * @param {object|object[]} [input]
   * @param {object} [opts]
   * @param {{ gate: object }|null} [opts.decided]  Einwilligung und Laden hat
   *   `decideCancel` schon erledigt; der Lauf überspringt beides.
   * @param {boolean} [opts.consent]  Einwilligungstor fragen (API-Client)
   * @param {ReturnType<typeof createRevisionTracker>|null} [opts.revisions]  Lesen vor Schreiben prüfen und
   *   vermerken (API-Client)
   * @param {{ instanceId: string|null, moduleId: string, quiet?: boolean, onBackgroundChange?: (ids: string[]) => void }} [opts.caller]  das
   *   aufrufende Modul (Modulweg)
   * @param {object} [opts.run]  der Lauf aus `newRun()`; ohne Angabe ein frischer
   * @param {boolean} [opts.inline]  im laufenden Stapel wiedereingetreten:
   *   Speichern, Toast und Verlaufsgruppen übernimmt der äußere Lauf
   * @returns {Promise<object>}
   */
  async function runInteract(input, opts = API) {
    const run = opts.run ?? newRun();
    try {
      return await runStack(input, { ...opts, run });
    } catch (error) {
      if (error?.code === 'scope_changed' || error?.code === ERRORS.CONSENT_DENIED) return localDenied();
      throw error;
    } finally {
      if (!opts.inline) {
        closeHistory(run);
        if (!run.submitted) run.instanceRun?.discard();
      }
    }
  }

  /**
   * Die Phase, in der eine Instanz liegt.
   * @param {string} instanceId
   * @returns {string|null} null, wenn keine Phase sie führt
   */
  function phaseOfInstance(instanceId, state = stateManager) {
    for (const p of Object.keys(state.get('phases') || {})) {
      if ((state.get(`phases.${p}`) ?? []).some((i) => i?.instanceId === instanceId)) return p;
    }
    return null;
  }

  /**
   * Der Durchlauf ohne das Schließen der Verlaufsgruppen; Optionen wie
   * `runInteract`, `opts.run` ist gesetzt.
   * @param {object|object[]} [input]
   * @param {object} opts
   * @returns {Promise<object>}
   */
  async function runStack(input, opts) {
    const { decided = null, caller = null, inline = false, revisions = null, run } = opts;
    const { localScope: local, instanceRun } = run;
    const state = instanceRun?.state ?? stateManager;
    const runOps = instanceRun ? createOps({ ...deps, entries, stateManager: state, instanceRun }) : ops;
    const authorized = () => (!local || local.isAuthorized()) && (!instanceRun || instanceRun.isCurrent());
    const assertDispatch = instanceRun?.assertScope ?? local?.assertAuthorized;
    const isCurrentProject = instanceRun?.isCurrent ?? local?.isCurrentProject;
    if (!authorized()) return localDenied();
    if (opts.consent) {
      const gate = decided ? decided.gate : await consent.ensure();
      if (!authorized()) return localDenied();
      if (!gate.ok) return { ...gate, contract: CONTRACT_VERSION };
    }

    if (input === undefined || input === null) {
      if (instanceRun) {
        await instanceRun.readStructure();
        assertDispatch();
      }
      const surface = await describeSurface(state);
      if (!authorized()) return localDenied();
      if (instanceRun) revisions?.markConfirmedStructure(instanceRun.structureBase());
      else revisions?.markStructure();
      return surface;
    }

    // Eine Momentaufnahme für den ganzen Prüflauf: der Prüfer darf nicht
    // gegen einen Zustand prüfen, der sich zwischen den Stufen verschiebt.
    // Schema-Module, die der Stapel nennt, vorher auflösen: der Prüfer
    // (Stufe 5) kennt ihre Aktionen sonst nicht.
    if (!decided) await entries.preload(referencedModules(input, buildInstanceList({ stateManager: state, i18n })));
    if (!authorized()) return localDenied();
    // Ein Modul-Stapel darf ein Arbeitsblatt in der Phase des Aufrufers anlegen (`callerPhaseAllows`).
    const callerPhase = caller ? phaseOfInstance(caller.instanceId, state) : null;
    const world = { ...buildWorld({ stateManager: state, moduleRegistry, i18n, registry: entries.view(), completed: host.isCompleted() }), callerPhase };
    const checked = validateBatch(input, world);
    if (!checked.ok) return { ...checked, contract: CONTRACT_VERSION };
    if (caller) {
      const refused = moduleBatchError(checked.actions);
      if (refused) return refused;
    }

    const results = [];
    const byId = new Map();
    let allOk = true;
    // Ein Stapel, der geschrieben hat, flusht EINMAL am Ende — nicht je
    // Aktion: der Preis ist ein Plattenzugriff pro Stapel.
    const changed = run.changed;

    for (const action of checked.actions) {
      if (!authorized()) {
        allOk = false;
        break;
      }
      const resolved = resolveRefs(action, byId);
      if (!resolved.ok) {
        results.push({
          ok: false,
          id: action.id ?? null,
          error: ERRORS.UNRESOLVED_REF,
          // Zwei Ursachen, zwei Meldungen: eine unbekannte `$from`-Id ist
          // etwas anderes als ein Pfad, der im vorhandenen Ergebnis
          // abbricht — und `available` bedeutet in beiden Fällen etwas
          // anderes. Die Meldung sagt, welche Liste gemeint ist, und nennt
          // bei einem Pfadfehler Pfad UND schuldiges Segment (wie `badShape` in Stufe 4). Review-Befunde M2 + Ledger-Minor.
          message: resolved.reason === 'bad_path'
            ? i18n.t('api.errors.unresolvedRefPath',
              { id: resolved.from, path: resolved.path, segment: resolved.segment })
            : i18n.t('api.errors.unresolvedRefId', { id: resolved.from }),
          available: resolved.available,
        });
        allOk = false;
        break;
      }

      // Stufe 3 für die eben aufgelösten Referenzen (Review-Befund C1):
      // ohne diese Zeilen käme ein referenzierter Wert ungeprüft bei der Op
      // an, weil der Prüfer seinen Typ nicht kennen konnte.
      const typeError = checkResolvedParamTypes(action.op, resolved.value, (key, params) => i18n.t(key, params));
      if (typeError) {
        results.push({ ...typeError, id: action.id ?? null });
        allOk = false;
        break;
      }

      // Das Feld `module` einer aufgelösten Instanzreferenz: erst jetzt
      // ist die Instanz bekannt. Ein Literal hat Stufe 5 schon geprüft.
      if ((action.op === 'instance.call' || action.op === 'instance.set')
          && typeof resolved.value.module === 'string' && isRef(action.instance)) {
        const actual = buildInstanceList({ stateManager: state, i18n })
          .find((e) => e.id === resolved.value.instance)?.module;
        if (actual !== undefined && actual !== resolved.value.module) {
          results.push({
            ...axiError(ERRORS.INSTANCE_MODULE_MISMATCH,
              i18n.t('api.errors.instanceModuleMismatch',
                { instance: String(resolved.value.instance), actual, module: resolved.value.module })),
            id: action.id ?? null,
          });
          allOk = false;
          break;
        }
      }

      // Regel für Module an einer aufgelösten Instanzreferenz; ein literales
      // `module` hat `moduleBatchError` schon geprüft.
      if (caller && action.op === 'instance.call') {
        const actual = buildInstanceList({ stateManager: state, i18n })
          .find((e) => e.id === resolved.value.instance)?.module;
        const refused = actual !== undefined ? moduleSurfaceError(actual, resolved.value.method) : null;
        if (refused) {
          results.push({ ...refused, id: action.id ?? null });
          allOk = false;
          break;
        }
      }

      // Eine Op wirft im Regelfall nicht (siehe api-ops.js), aber ein
      // Host-Port (`router.navigate`, IndexedDB, …) kann es trotzdem tun —
      // und die Revisionsprüfung hasht Modulzustand. Dieser Fang-Punkt
      // übersetzt jeden solchen Wurf in einen AXI-Fehler mit der FEINEN
      // Zuordnung (`op_failed` nennt die Op); der äußere Fang-Punkt in
      // `interact` ist das Netz für alles davor und danach.
      let outcome;
      let taskCancelled = false;
      try {
        let recordRemoval;
        const isRemove = action.op === 'module.remove';
        const onRemoveCommit = isRemove ? () => { run.wrote = true; recordRemoval?.(); } : undefined;
        const stale = instanceRun
          ? await checkRunRevision(instanceRun, run.seen, action.op, resolved.value, revisions)
          : revisions ? staleRevision(action.op, resolved.value, revisions) : null;
        assertDispatch?.();
        if (stale) {
          outcome = stale;
        } else if (isWritingAction(action) && stateManager.hasProjectConflict?.()) {
          outcome = axiError(ERRORS.OP_FAILED, i18n.t('app.storage.draftConflict'));
        } else {
          if (isWritingAction(action)) {
            if (!local || !isRemove) run.wrote = true;
            // Ein Lauf ohne Journal ist ein Task-Abbruch neben der Kette: die
            // Verlaufsgruppe der Instanz gehört dem Stapel, der gerade läuft.
            if (run.journal) {
              recordRemoval = await journalBefore(run.journal, action.op, resolved.value, local);
              assertDispatch?.();
              openHistory(run, action.op, resolved.value);
            }
          }
          // Solange die Op läuft, darf ein Modul, das an dieser Instanz
          // arbeitet, wiedereintreten (siehe `interactAsModule`).
          const outer = run.inOp;
          const target = resolved.value.instance;
          const inOp = { instanceId: typeof target === 'string' ? target : null, pending: [], failed: null };
          run.inOp = inOp;
          try {
            assertDispatch?.();
            outcome = await runOps[action.op](resolved.value, {
              callerPhase, assertDispatch, isCurrentProject, canDispatch: local?.isAuthorized, onRemoveCommit,
              // Re-entered from a run an API client started: the new instance
              // must not take the view. A button's stack is never inline; with
              // `quiet` its caller shows the target itself, once all is written.
              silent: inline || caller?.quiet === true,
              mountOptions: local ? EXACT_ACTIVATION : undefined, taskSignal: local?.signal,
              reenter: instanceRun ? (stack, from) => runNested(stack, from, run, inOp) : undefined,
              onTaskCancelled: instanceRun ? () => { taskCancelled = true; } : undefined,
            });
          } finally {
            // Schleife: ein innerer Stapel kann selbst weitere anstoßen.
            while (inOp.pending.length > 0) await Promise.allSettled(inOp.pending.splice(0));
            run.inOp = outer;
          }
          // Ein gescheiterter innerer Stapel lässt die Aktion scheitern,
          // auch wenn die Op darüber hinweggeht.
          // Host implementations without a synchronous marker still report
          // a successful removal through the operation result.
          if (outcome?.removed === true) onRemoveCommit?.();
          if (inOp.failed && !(outcome && outcome.ok === false)) outcome = nestedFailure(action.op, inOp.failed);
          if ((action.op === 'module.add' || action.op === 'module.duplicate') && outcome && outcome.ok !== false && typeof outcome.instanceId === 'string') {
            run.journal?.noteAdded(outcome.instanceId);
          }
        }
      } catch (err) {
        if (err?.code === 'stale_revision') {
          outcome = axiError(ERRORS.STALE_REVISION, err.instanceId
            ? i18n.t('api.errors.staleRevision', { instance: err.instanceId }) : i18n.t('api.errors.staleStructure'));
        } else if (err?.code === 'project_conflict') {
          outcome = axiError(ERRORS.OP_FAILED, i18n.t('app.storage.draftConflict'));
        } else if (err?.code === 'project_completed') {
          outcome = axiError(ERRORS.PROJECT_COMPLETED, i18n.t('app.projectReadOnly'));
        } else if (err?.code === 'unknown_instance') {
          outcome = axiError(ERRORS.UNKNOWN_INSTANCE, i18n.t('api.errors.unknownInstance', { instance: err.instanceId }),
            { available: buildInstanceList({ stateManager: state, i18n }).map(item => item.id) });
        } else {
          outcome = axiError(ERRORS.OP_FAILED,
            i18n.t('api.errors.opFailed', { op: action.op, detail: err?.message ?? String(err) }));
        }
      }
      if (!authorized()) {
        allOk = false;
        break;
      }
      if (outcome && outcome.ok === false) {
        results.push({ ...outcome, id: action.id ?? null });
        allOk = false;
        break;                               // Abbruch; die Rücknahme folgt unten
      }
      if (isWritingAction(action) && (action.op === 'instance.set' || action.op === 'instance.call')
          && !changed.includes(resolved.value.instance)) {
        changed.push(resolved.value.instance);
      }
      results.push({ ok: true, id: action.id ?? null, result: outcome });
      if (action.id !== undefined) byId.set(action.id, outcome);
      if (taskCancelled) {
        if (results.length < checked.actions.length || instanceRun.hasPreparedDelta()) {
          return { ok: false, contract: CONTRACT_VERSION, results, rolledBack: true };
        }
        return { ok: true, contract: CONTRACT_VERSION, results };
      }
      if (instanceRun) recordRunRead(run, action.op, resolved.value, outcome, revisions);
      else await noteSeen(action.op, resolved.value, outcome, revisions, isCurrentProject);
    }

    if (!authorized()) allOk = false;
    // Wiedereingetreten: Rücknahme, Speichern und Toast macht der äußere
    // Lauf, einmal. Ein gescheiterter innerer Stapel lässt die äußere Aktion
    // scheitern (`interactAsModule`), zurückgenommen wird er also sicher.
    if (inline) {
      if (!authorized()) return instanceRun ? { ...localDenied(), results, rolledBack: true } : localDenied();
      return allOk
        ? { ok: true, contract: CONTRACT_VERSION, results }
        : { ok: false, contract: CONTRACT_VERSION, results, rolledBack: true };
    }

    // Ein Kerndienst (`interactAsKernel`, Aufrufer ohne Instanz) schreibt im
    // Auftrag des Nutzers, etwa die ZEG-Synchronisation nach einer
    // Stift-Eingabe: kein API-Client hat etwas geändert, also kein Toast.
    // Ebenso ein Modul mit `quiet`: es zeigt die Änderung selbst. With
    // `onBackgroundChange` the caller gets the hidden changed instances and
    // reports them itself (the example loader names them in its message).
    const report = typeof caller?.onBackgroundChange === 'function' ? caller.onBackgroundChange : null;
    const toast = (ids) => {
      if (report || !(caller && (caller.instanceId === null || caller.quiet))) notifyBackground(ids, report);
    };

    if (instanceRun) {
      if (!authorized()) return { ...localDenied(), results, rolledBack: true };
      if (!allOk) return { ok: false, contract: CONTRACT_VERSION, results, rolledBack: true };
      let receipt;
      try {
        receipt = await instanceRun.commit();
        run.submitted = receipt.status === 'unconfirmed' || instanceRun.hasPendingPublication();
      } catch (error) {
        if (!authorized()) return { ...localDenied(), results, rolledBack: true };
        return finishUnsuccessfulRun({ status: 'failed', error }, results);
      }
      if (!authorized()) {
        return receipt.status === 'unconfirmed' ? finishUnsuccessfulRun(receipt, results)
          : { ...localDenied(), results, ...(receipt.status === 'committed' ? {} : { rolledBack: true }) };
      }
      if (receipt.status !== 'committed') return finishUnsuccessfulRun(receipt, results);
      publishRunReads(run, revisions, receipt);
      toast([...receipt.instanceRevisions.keys()]);
      return { ok: true, contract: CONTRACT_VERSION, results };
    }

    // Ganz oder gar nicht: nach einem Laufzeitfehler alles zurück, was der
    // Stapel geschrieben hat — auch das innerer Stapel. Danach gibt es keine
    // wirksame Änderung mehr, also keinen Toast; gespeichert wird trotzdem,
    // damit der alte Stand auch auf Platte wieder steht.
    let rolledBack = false;
    // Revocation is not a transactional error. Keep applied local changes
    // in Undo instead of replacing newer user edits with a stale snapshot.
    // Recheck during an authorized rollback too, as settling can await.
    if (!allOk && run.journal && (!local || local.isAuthorized())) {
      try {
        rolledBack = await run.journal.rollback(local?.isAuthorized);
      } catch (err) {
        console.warn('[api] rollback failed', err);
      }
    }

    // `ok: true` heißt angewandt und gespeichert — der `stateManager` schreibt
    // hinter zwei Debounces (2 s localStorage, 500 ms IndexedDB); beide werden
    // hier vorgezogen. Ohne sie verliert ein API-Client, der schreibt und danach
    // neu lädt oder exportiert, seinen bestätigten Schreibzugriff. Auch im
    // Fehlerfall gibt der Stapel Teilergebnisse zurück, und was passiert ist,
    // muss auch auf Platte sein — nach einer Rücknahme der alte Stand.
    //
    // Review-Befund (Important, Fixrunde 1): ein ungeschütztes `await
    // flushNow()` hier liegt in der Serialisierungskette unter
    // `.catch(surfaceFailure)` (siehe unten). Lehnt `flushNow()` ab (z. B.
    // IndexedDB-Quota), gingen die bereits gebauten `results` verloren und
    // der API-Client sähe einen generischen `surface_failed` — und könnte
    // bereits gelandete Schreibvorgänge für nicht passiert halten und
    // wiederholen. Deshalb: eigener Fang-Punkt, eigener Fehlercode
    // (`FLUSH_FAILED`), `results` bleiben erhalten. `ok` bleibt `false` —
    // es bleibt dabei: ein fehlgeschlagener Flush IST ein
    // Misserfolg des Stapels, nur kein unspezifischer.
    if (run.wrote && isCurrentProject?.() !== false) {
      try {
        // Beide Hälften: der `save()`-Debounce (localStorage: phases,
        // models, chartEdits, …) und die IndexedDB-Warteschlange. Erst dann
        // heißt `ok: true` „angewandt und gespeichert".
        stateManager.saveNow();
        await stateManager.flushNow();
      } catch (err) {
        if (local && !local.isAuthorized()) return localDenied();
        const detail = err?.message ?? String(err);
        if (allOk) toast(changed);
        return {
          ok: false,
          contract: CONTRACT_VERSION,
          error: ERRORS.FLUSH_FAILED,
          message: i18n.t('api.errors.flushFailed', { detail }),
          results,
          ...(allOk ? {} : { rolledBack }),
        };
      }
    }
    if (local && !local.isAuthorized()) return localDenied();
    if (allOk) {
      toast(changed);
      return { ok: true, contract: CONTRACT_VERSION, results };
    }
    return { ok: false, contract: CONTRACT_VERSION, results, rolledBack };
  }

  /**
   * Der letzte Fang-Punkt. `runInteract` berührt außerhalb des Op-Aufrufs
   * noch `consent.ensure()`, `buildWorld`, `validateBatch`, `resolveRefs`
   * und `describeSurface()` — jedes davon kann werfen (ein blockierendes
   * `stateManager.set` im Einwilligungstor reicht). Eine Fläche, die ein
   * Fremdsystem bedient, darf an KEINER Stelle eine rohe Ausnahme liefern
   * (Review-Befund I8); deshalb liegt der GANZE Körper darin.
   * @param {Error|any} err
   * @returns {object} ein AXI-Fehler mit Vertragsversion
   */
  function surfaceFailure(err) {
    const detail = err?.message ?? String(err);
    let message = `api.errors.surfaceFailed|${detail}`;
    // Auch `i18n.t` ist Fremdcode und darf hier nicht das Netz zerreißen.
    try { message = i18n.t('api.errors.surfaceFailed', { detail }); } catch { /* Rückfall oben */ }
    return { ok: false, contract: CONTRACT_VERSION, error: ERRORS.SURFACE_FAILED, message };
  }

  function localDenied() {
    return { ...axiError(ERRORS.CONSENT_DENIED, i18n.t('api.errors.consentDenied')), contract: CONTRACT_VERSION };
  }

  /**
   * Serialisierungskette. Ohne sie prüft Stapel B gegen eine
   * `world`-Momentaufnahme, die die laufenden, noch nicht abgeschlossenen
   * Effekte von Stapel A nicht enthält — ein TOCTOU zwischen Prüfung und
   * Ausführung, und damit ein Bruch der Zusage „kein Seiteneffekt vor
   * vollständiger Prüfung" (Review-Befund I7). Das Einwilligungstor
   * dedupliziert nur den Dialog, nicht die Ausführung.
   * @type {Promise<any>}
   */
  let queue = Promise.resolve();

  /**
   * Ob der Stapel ein reiner Task-Abbruch ist: Einwilligung, Einträge laden,
   * dann die Prüfung am aufgelösten Eintrag. Wirft nie; ohne Entscheidung
   * (`decided: null`) läuft der Stapel in der Kette den ganzen Weg selbst.
   * @param {object|object[]} input
   * @returns {Promise<{ cancel: boolean, decided: { gate: object }|null }>}
   */
  async function decideCancel(input) {
    try {
      const gate = await consent.ensure();
      if (!gate.ok) return { cancel: false, decided: { gate } };
      await entries.preload(referencedModules(input, buildInstanceList({ stateManager, i18n })));
      return { cancel: isTaskCancelBatch(input), decided: { gate } };
    } catch {
      return { cancel: false, decided: null };
    }
  }

  /**
   * Der Lauf, der gerade an der Spitze der Kette steht; sonst null. Nur über
   * ihn erkennt `interactAsModule` einen Wiedereintritt.
   * @type {object|null}
   */
  let current = null;

  /**
   * Führt einen Stapel an der Spitze der Kette aus und hält ihn solange als
   * `current`.
   * @param {object|object[]} [input]
   * @param {object} opts  Optionen von `runInteract`
   * @returns {Promise<object>}
   */
  function runChained(input, opts) {
    const run = newRun({ localScope: opts.localScope });
    current = run;
    return runInteract(input, { ...opts, run })
      .catch(surfaceFailure)
      .finally(() => { if (current === run) current = null; });
  }

  /**
   * Reiht die Eingabe in die Kette ein.
   * @param {object|object[]} [input]
   * @param {object} [opts]  Optionen von `runInteract`
   * @returns {Promise<object>}
   */
  function enqueue(input, opts = API) {
    const run = queue.then(() => runChained(input, opts));
    // Die Kette darf nie in einen abgelehnten Zustand geraten, sonst
    // schlüge der Fehler von Stapel A auf Stapel B durch.
    queue = run.then(() => undefined, () => undefined);
    return run;
  }

  function runNested(input, caller, run, inOp) {
    const nested = runInteract(input, { consent: false, caller, run, inline: true })
      .catch(surfaceFailure)
      .then((out) => {
        if (out?.ok !== true && !inOp.failed) inOp.failed = out;
        return out;
      });
    inOp.pending.push(nested);
    return nested;
  }

  return {
    /**
     * Interner Einstieg mit einem frischen Revisionsmerker pro Client.
     * Das externe Einwilligungstor wird weder gelesen noch geöffnet.
     * @param {LocalApiScope} scope
     * @returns {LocalApiClient}
     */
    createLocalApiClient({ projectId, authorized, signal }) {
      const revisions = createRevisionTracker(stateManager, ignorePathsOf);
      const projectEpoch = stateManager.getProjectEpoch?.();
      const isCurrentProject = () => typeof projectId === 'string' && projectId !== ''
        && stateManager.getActiveProjectId() === projectId && stateManager.getProjectEpoch?.() === projectEpoch;
      let invalidated = false;
      const isAuthorized = () => {
        if (!invalidated) {
          try {
            invalidated = !isCurrentProject() || signal?.aborted === true || authorized() !== true;
          } catch {
            invalidated = true;
          }
        }
        return !invalidated;
      };
      const localScope = {
        isAuthorized,
        isCurrentProject,
        signal,
        assertAuthorized() {
          if (!isAuthorized()) throw new Error(ERRORS.CONSENT_DENIED);
        },
      };
      return Object.freeze({
        async interact(input) {
          try {
            if (!isAuthorized()) return localDenied();
            return await enqueue(input, { consent: false, revisions, localScope });
          } catch (err) {
            return surfaceFailure(err);
          }
        },
      });
    },

    interact(input) {
      if (!looksLikeCancelBatch(input)) return enqueue(input);
      // Den Platz in der Kette sofort reservieren, damit ein später abgesetzter
      // Aufruf nicht überholt; die Entscheidung läuft daneben an.
      const decision = decideCancel(input);
      const queued = queue.then(() => decision)
        .then((d) => {
          if (d.cancel) return undefined;
          // Im Platz gilt die Einwilligung von jetzt, nicht die vom Aufruf: war das
          // Tor offen, prüft `runInteract` selbst erneut (ohne Dialog, solange sie
          // gilt). Eine Verweigerung wird unverändert zurückgegeben, ohne zweiten Dialog.
          const decided = d.decided?.gate?.ok ? null : d.decided;
          return runChained(input, { ...API, decided });
        });
      queue = queued.then(() => undefined, () => undefined);
      return decision.then((d) => (d.cancel
        ? runInteract(input, { ...API, decided: d.decided, run: newRun({ journal: false }) }).catch(surfaceFailure)
        : queued));
    },

    /**
     * Der Einstieg für Module (`ctx.instances.interact`): dieselben Ops,
     * dieselbe Antwortform, dieselbe Kette — ohne Einwilligung und ohne
     * Lesen vor Schreiben. Arbeitet die laufende Aktion gerade an der
     * Instanz des Aufrufers, läuft der Stapel sofort in diesem Lauf (mit
     * eigener Prüfung, Speichern am Ende des äußeren); jeder andere
     * Aufruf reiht sich hinten ein.
     * @param {object|object[]} input
     * @param {{ instanceId: string|null, moduleId: string, quiet?: boolean, onBackgroundChange?: (ids: string[]) => void }} caller  `instanceId`
     *   null für einen Kerndienst (`Workspace#interactAsKernel`); `quiet`
     *   unterdrückt den Hintergrund-Toast (im Wiedereintritt gilt der äußere Stapel)
     *   and keeps the view when the stack adds an instance;
     *   `onBackgroundChange` gets the changed instances that are not displayed
     *   instead of the toast (set only by the workspace's example channel)
     * @returns {Promise<object>}
     */
    interactAsModule(input, caller) {
      const opts = { consent: false, caller };
      // Der Wiedereintritt hängt allein an der Ziel-Instanz der laufenden Op:
      // solange sie läuft, läuft jeder Aufruf aus dieser Instanz im Lauf mit.
      // Ein Kerndienst (`instanceId: null`) tritt nie wieder ein: eine Op ohne
      // Ziel-Instanz (`module.add`, …) trägt ebenfalls null.
      if (current?.inOp && !current.instanceRun && caller?.instanceId != null && current.inOp.instanceId === caller.instanceId) {
        return runNested(input, caller, current, current.inOp);
      }
      return enqueue(input, opts);
    },
  };
}
