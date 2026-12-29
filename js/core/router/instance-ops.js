/**
 * D.Mike — Shared module-instance helpers used by the router and
 * example-deeplink startup concern. Pure: no DOM; only touches
 * stateManager, moduleRegistry, and eventBus.
 */

import { uid } from '../uid.js';
import { CYCLES, VIRTUAL_PHASES } from '../cycles/cycles.js';

/**
 * Find the phase id whose instance array contains the given instanceId.
 * @param {object} stateManager
 * @param {string} instanceId
 * @returns {string|null}
 */
export function findInstancePhase(stateManager, instanceId) {
  for (const phaseId of Object.keys(stateManager.get('phases') || {})) {
    const insts = stateManager.get(`phases.${phaseId}`) ?? [];
    if (insts.some(i => i.instanceId === instanceId)) return phaseId;
  }
  return null;
}

/**
 * Find the first existing instance of moduleId across all phases.
 * @param {object} stateManager
 * @param {string} moduleId
 * @returns {{ instanceId: string, phaseId: string }|null}
 */
export function findExistingInstance(stateManager, moduleId) {
  for (const phaseId of Object.keys(stateManager.get('phases') || {})) {
    const insts = stateManager.get(`phases.${phaseId}`) ?? [];
    const found = insts.find(i => i.moduleId === moduleId);
    if (found) return { instanceId: found.instanceId, phaseId };
  }
  return null;
}

/**
 * Das Lese-Abbild für `canAddInstance` aus dem Projektzustand.
 * @param {object} stateManager
 * @param {string} activeCycle
 * @param {boolean} completed
 * @returns {{ activeCycle: string, instances: Map<string, { module: string, phase: string }>, completed: boolean }}
 */
export function instanceWorld(stateManager, activeCycle, completed) {
  const instances = new Map();
  for (const phase of Object.keys(stateManager.get('phases') || {})) {
    for (const item of stateManager.get(`phases.${phase}`) ?? []) {
      instances.set(item.instanceId, { module: item.moduleId, phase });
    }
  }
  return { activeCycle, instances, completed: completed === true };
}

/**
 * Create a new instance of moduleId in its default phase for the active cycle
 * (`defaultPhaseFor`), persist it,
 * and emit `module:added`. Returns the new instanceId.
 * @param {object} stateManager
 * @param {object} moduleRegistry
 * @param {object} eventBus
 * @param {string} moduleId
 * @param {object} def  Module definition (has .phase and .cycles)
 * @param {object} [options]
 * @param {boolean} [options.silent=false]  When true, emit `module:added` with
 *   `silent: true` so the workspace refreshes tabs without switching phases
 *   or replacing an existing selection.
 * @param {boolean} [options.preserveSelection=false] Also keep an empty
 *   selection when a silent add creates the first tab in the current phase.
 * @param {string} [options.phase]  Zielphase, die die Ableitung überschreibt.
 *   Genutzt von der API: dort hat der Prüfer die Phase bereits
 *   gegen `allowedPhases` geprüft, bevor irgendein Seiteneffekt passiert.
 * @param {string|null} [options.callerPhase]  Phase der aufrufenden Instanz
 *   eines Modul-Stapels (`callerPhaseAllows`)
 * @returns {string}
 * @throws {Error} bei einer Schreibsperre oder wenn `canAddInstance` ablehnt. Der Fehler trägt `reason`
 *   (`'conflict'|'completed'|'wrongPhase'|'singleton'`) und ggf. `allowedPhases`.
 */
export function createInstance(stateManager, moduleRegistry, eventBus, moduleId, def, { silent = false, preserveSelection = false, phase, callerPhase = null } = {}) {
  if (stateManager.hasProjectConflict?.()) throw projectConflict();
  // Without `phase` the main phase applies; the phase menu and the API name
  // one when a module is allowed in several.
  const cycle = moduleRegistry.getActiveCycle();
  const targetPhase = phase || defaultPhaseFor(def, cycle);

  // Dieselbe Regel wie Kachel und API. Eine Absage wirft, statt
  // still nichts zu tun: ein Aufrufer, der eine Instanz-Id erwartet, bekäme
  // sonst eine Phantom-Id. `reason` (und `allowedPhases`) hängen am Fehler.
  const verdict = canAddInstance(def, targetPhase, instanceWorld(stateManager, cycle, stateManager.isCompleted?.()), { callerPhase });
  if (!verdict.ok) {
    throw Object.assign(new Error(`createInstance: ${moduleId} abgelehnt (${verdict.reason})`), verdict);
  }

  const instanceId = uid();
  const phases = stateManager.get(`phases.${targetPhase}`) ?? [];
  stateManager.set(`phases.${targetPhase}`, [...phases, { instanceId, moduleId, order: phases.length, state: {} }]);
  eventBus.emit('module:added', {
    moduleId, phase: targetPhase, instanceId, silent,
    ...(preserveSelection ? { preserveSelection: true } : {}),
  });
  return instanceId;
}

function projectConflict() {
  return Object.assign(new Error('Project merge resolution is pending'), { ok: false, reason: 'conflict', code: 'project_conflict' });
}

/**
 * Is this a refusal by the instance rules (`createInstance`,
 * `duplicateInstance`), as opposed to an unexpected error? A refusal is a
 * domain answer the user gets told about; anything else is a bug and belongs
 * in the error log.
 * @param {unknown} err
 * @returns {boolean}
 */
export function isInstanceRefusal(err) {
  return err instanceof Error
    && /** @type {any} */ (err).ok === false
    && typeof /** @type {any} */ (err).reason === 'string';
}

/**
 * The user-facing text for a refusal, from the texts the tile menu and the
 * api surface already use for the same reasons. An unknown reason falls
 * back to the error message.
 * @param {Error & { reason?: string, allowedPhases?: string[] }} err  a refusal (`isInstanceRefusal`)
 * @param {string} moduleId
 * @param {(key: string, params?: object) => string} t  i18n lookup
 * @returns {string}
 */
export function refusalMessage(err, moduleId, t) {
  const name = () => t(`modules.${moduleId}.name`);
  switch (err.reason) {
    case 'conflict':
      return t('app.storage.draftConflict');
    case 'completed':
      return t('app.projectReadOnly');
    case 'singleton':
      return t('phases.singletonExists', { name: name() });
    case 'wrongPhase':
      return t('phases.wrongPhase', {
        name: name(),
        phases: (err.allowedPhases ?? []).map(p => t(`phases.${p}`)).join(', '),
      });
    default:
      return err.message;
  }
}

/**
 * Duplicate an instance: a new instance of the same module, inserted into the
 * same phase directly after the original, with a deep copy of its state, chart
 * edits and remembered table states. Cross-instance references inside the state stay as they are.
 * Refused in a completed project and for singleton modules; no phase check
 * (the original already sits in that phase). `unknownInstance` for an id
 * that is in no phase. The phase's `order` is renumbered to match.
 * @param {object} stateManager
 * @param {object} moduleRegistry
 * @param {object} eventBus
 * @param {string} instanceId  the original
 * @param {object} options
 * @param {object|null} [options.liveState]  state of the mounted original;
 *   wins over the stored state, so an edit still in the debounce is copied
 * @param {(customName: string|null, moduleId: string) => string} options.copyName
 *   name of the copy, built from the original's custom name (or its module)
 * @param {boolean} [options.silent=false]  passed on with `module:added`
 * @returns {string} the new instanceId
 * @throws {Error} on refusal; the error carries `reason`
 *   (`'unknownInstance'|'conflict'|'completed'|'singleton'`)
 */
export function duplicateInstance(stateManager, moduleRegistry, eventBus, instanceId, { liveState = null, copyName, silent = false }) {
  if (stateManager.hasProjectConflict?.()) throw projectConflict();
  const phase = findInstancePhase(stateManager, instanceId);
  const items = phase ? [...(stateManager.get(`phases.${phase}`) ?? [])] : [];
  const index = items.findIndex(i => i.instanceId === instanceId);
  if (!phase || index < 0) {
    throw Object.assign(new Error(`duplicateInstance: unknown instance ${instanceId}`), { ok: false, reason: 'unknownInstance' });
  }
  const original = items[index];
  // No phase check: the original's phase is legitimate because the original
  // is already there (e.g. a worksheet a module stack created in its own
  // phase, or a record from another cycle). Only the two rules that make a
  // second instance wrong apply.
  const refuse = (reason) => {
    throw Object.assign(new Error(`duplicateInstance: ${original.moduleId} refused (${reason})`), { ok: false, reason });
  };
  if (stateManager.isCompleted?.() === true) refuse('completed');
  if (moduleRegistry.get(original.moduleId)?.singleton === true) refuse('singleton');

  const newId = uid();
  const state = liveState ?? stateManager.getModuleState(instanceId);
  if (state !== null && state !== undefined) stateManager.setModuleState(newId, structuredClone(state));
  stateManager.copyChartEdits(instanceId, newId);
  items.splice(index + 1, 0, {
    instanceId: newId, moduleId: original.moduleId, order: 0, state: {},
    customName: copyName(original.customName ?? null, original.moduleId),
    ...(original.tableSnapshots ? { tableSnapshots: structuredClone(original.tableSnapshots) } : {}),
  });
  // `instances.list()` sorts by `order`: renumber so it agrees with the tabs.
  const renumbered = items.map((record, i) => (record.order === i ? record : { ...record, order: i }));
  stateManager.set(`phases.${phase}`, renumbered);
  eventBus.emit('module:added', { moduleId: original.moduleId, phase, instanceId: newId, silent });
  return newId;
}

/**
 * Die Phasen, in denen dieses Modul in diesem Zyklus angelegt werden darf.
 *
 * Die EINZIGE Quelle dieser Regel: `module-registry.js:getByCycleAndPhase`
 * füllt damit das Anlegemenü. Ein Modul ohne Zyklus-Zuordnung erscheint dort
 * unter `extras` und nirgends sonst. Jede Ableitung, die daneben auf
 * `def.phase` zurückfällt, erzeugt Instanzen in Phasen, deren Menü sie nie
 * angeboten hat.
 *
 * @param {{ phase?: string, cycles?: object }} def  die Moduldefinition
 * @param {string} activeCycle
 * @returns {string[]} erste Position ist die Vorgabe, der Rest ist Wahl
 */
export function allowedPhasesFor(def, activeCycle) {
  if (def.phase === VIRTUAL_PHASES.data.id) return [VIRTUAL_PHASES.data.id];
  const mapping = def.cycles?.[activeCycle];
  if (!mapping) return [VIRTUAL_PHASES.extras.id];
  const extra = Array.isArray(mapping.allowedPhases) ? mapping.allowedPhases : [];
  return [mapping.phase, ...extra.filter(p => p !== mapping.phase)];
}

/**
 * Module, die ein Modul-Stapel (`ctx.instances.interact`) auch in der Phase
 * der aufrufenden Instanz anlegen darf, obwohl sie sonst nur in ihrer
 * eigenen Phase leben: ein Werkzeug legt sein Arbeitsblatt neben sich an, the
 * worksheet its chart suggestion, and that one the chart it suggests.
 * Ein API-Client von außen bleibt bei `allowedPhasesFor`.
 */
export const CALLER_PHASE_MODULES = Object.freeze([
  'worksheet', 'chart-suggestion',
  // Targets of chart-suggestion (domain/prefill.js, checked by its test).
  'histogram', 'xy-plot', 'run-chart', 'control-chart', 'transformed-imr-chart', 'boxplot',
  'individual-value-plot', 'dot-plot', 'probability-plot', 'bar', 'pareto', 'mosaic', 'heatmap',
]);

/**
 * Darf ein Modul-Stapel dieses Modul in diese Phase legen, weil sie die
 * Phase der aufrufenden Instanz ist?
 * @param {string} moduleId
 * @param {string} phase  die Zielphase
 * @param {string|null|undefined} callerPhase  Phase der aufrufenden Instanz; ohne Modul-Aufrufer leer
 * @returns {boolean}
 */
export function callerPhaseAllows(moduleId, phase, callerPhase) {
  return typeof callerPhase === 'string' && phase === callerPhase && CALLER_PHASE_MODULES.includes(moduleId);
}

/**
 * Die Vorgabephase: erste Position aus `allowedPhasesFor`.
 *
 * In den meisten Modul/Zyklus-Paaren ist sie die einzige Möglichkeit und
 * niemand muss eine Phase nennen; in den übrigen ist die Phase eine fachliche
 * Entscheidung, die ein Aufrufer treffen darf.
 *
 * @param {{ phase?: string, cycles?: object }} def
 * @param {string} activeCycle
 * @returns {string}
 */
export function defaultPhaseFor(def, activeCycle) {
  return allowedPhasesFor(def, activeCycle)[0];
}

/**
 * Darf dieses Modul in diese Phase angelegt werden?
 *
 * Die drei Vorbedingungen an einem Ort: Phasenzugehörigkeit, Singleton,
 * abgeschlossenes Projekt. `reason` bleibt bei den drei Zeichenketten, die
 * `dmaic-tiles.js` heute an die Kachel-Beschriftung weitergibt
 * (`phases.wrongPhase`, `phases.singletonExists`).
 *
 * @param {{ id: string, phase?: string, cycles?: object, singleton?: boolean }} def
 * @param {string} phase  die Zielphase
 * @param {{ activeCycle: string,
 *           instances: Map<string, { module: string, phase: string }>,
 *           completed: boolean }} world
 *   das Lese-Abbild aus `buildWorld` oder `instanceWorld` — kein neuer Zustandsbegriff.
 *   `activeCycle` ist die Kennung des aktiven Zyklus und ist Pflicht.
 * @param {{ callerPhase?: string|null }} [opts]  `callerPhase`: Phase der
 *   aufrufenden Instanz eines Modul-Stapels (`callerPhaseAllows`)
 * @returns {{ ok: true } | { ok: false, reason: 'wrongPhase'|'singleton'|'completed', allowedPhases?: string[] }}
 * @throws {Error} wenn `world.activeCycle` fehlt oder keinen bekannten Zyklus nennt
 */
export function canAddInstance(def, phase, world, { callerPhase = null } = {}) {
  // Zuerst das abgeschlossene Projekt: dort ist der Modulsatz eingefroren,
  // und `wrongPhase` wäre die unwichtigere von zwei wahren Antworten.
  if (world?.completed === true) return { ok: false, reason: 'completed' };

  // Ohne gültige Zyklus-Kennung gibt es keine Antwort, nur ein Raten:
  // `allowedPhasesFor` fände für einen unbekannten Zyklus keine Zuordnung
  // und meldete `extras` — plausibel und falsch, ohne jedes Signal. Lieber
  // lautstark scheitern als eine erfundene Phasenliste ausliefern.
  const activeCycle = world?.activeCycle;
  if (typeof activeCycle !== 'string' || !CYCLES[activeCycle]) {
    throw new Error(
      `canAddInstance: world.activeCycle nennt keinen bekannten Zyklus (${String(activeCycle)})`,
    );
  }
  const allowed = allowedPhasesFor(def, activeCycle);
  if (!allowed.includes(phase) && !callerPhaseAllows(def.id, phase, callerPhase)) {
    return { ok: false, reason: 'wrongPhase', allowedPhases: allowed };
  }

  // Dieselbe Bedeutung wie `isSingleton` in api-catalog.js (das hier nicht
  // importiert werden kann: es importiert diese Datei).
  if (def.singleton === true) {
    for (const inst of world.instances.values()) {
      if (inst.module === def.id) return { ok: false, reason: 'singleton' };
    }
  }

  return { ok: true };
}
