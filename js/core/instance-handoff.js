/**
 * D.Mike — Übergabe an eine Instanz eines anderen Moduls (instance-handoff.js)
 *
 * Ein Werkzeug legt in der eigenen Phase eine Instanz eines anderen Moduls
 * an, schreibt deren Anfangszustand und meldet `module:added`
 * (`openInstance`) — oder übergibt einer dort schon vorhandenen Instanz den
 * Zustand und aktiviert sie (`openOrActivateInstance`).
 *
 * Rein: kein DOM, kein `window`.
 */
import { uid } from './uid.js';
import { readOnlyError } from './write-guard.js';

/**
 * Die Phase, in der eine Instanz registriert ist.
 * @param {object} stateManager der StateManager aus `module._context`
 * @param {string} instanceId die eigene Instanz-id
 * @returns {string} die Phasen-id, `'data'`, wenn die Instanz nirgends steht
 */
export function findOwnPhase(stateManager, instanceId) {
  for (const p of Object.keys(stateManager.get('phases') || {})) {
    const items = stateManager.get(`phases.${p}`) ?? [];
    if (items.some(i => i.instanceId === instanceId)) return p;
  }
  return 'data';
}

/**
 * Storage drops writes in a closed project silently; the announced instance
 * would not exist.
 * @param {{ stateManager: any, i18n?: { t: (key: string) => string } }} services
 * @returns {void} @throws {Error} `readOnlyError`
 */
function requireOpenProject({ stateManager, i18n }) {
  if (stateManager.isCompleted?.() === true) throw readOnlyError(i18n?.t('app.projectReadOnly'));
}

/**
 * Eine Instanz eines anderen Moduls in der Phase der aufrufenden Instanz
 * anlegen, ihren Zustand setzen, `module:added` melden und sie nach vorn holen
 * (`module:activated`).
 * @param {{ stateManager: object, eventBus: object, instanceId: string }} services
 *   `module._context` der aufrufenden Instanz
 * @param {{ moduleId: string, state: object }} target Zielmodul und dessen Anfangszustand
 * @returns {{ instanceId: string, moduleId: string }} die neue Instanz
 * @throws {Error} `readOnlyError` in a closed project
 */
export function openInstance(services, { moduleId, state }) {
  const sm = services.stateManager;
  requireOpenProject(services);
  const phase = findOwnPhase(sm, services.instanceId);
  const updated = (sm.get(`phases.${phase}`) || []).slice();
  const instanceId = uid();
  updated.push({ instanceId, moduleId, order: updated.length, state: {} });
  sm.set(`phases.${phase}`, updated);
  sm.setModuleState(instanceId, state);
  services.eventBus.emit('module:added', { moduleId, phase, instanceId });
  services.eventBus.emit('module:activated', { instanceId });
  return { instanceId, moduleId };
}

/**
 * Einer Instanz von `moduleId` in der Phase der aufrufenden Instanz einen
 * Zustand übergeben: gibt es dort schon eine, bekommt sie den Zustand
 * (`setModuleState`), das Ladeereignis und wird aktiviert
 * (`module:activated`); sonst legt `openInstance` eine neue an, danach folgt
 * das Ladeereignis. Das Ladeereignis trägt `{ instanceId, ...detail }`.
 * @param {{ stateManager: object, eventBus: object, instanceId: string }} services
 *   `module._context` der aufrufenden Instanz
 * @param {{ moduleId: string, state: object, loadEvent?: { name: string, detail?: object } }} target
 * @returns {string} die Instanz, die den Zustand bekommen hat
 * @throws {Error} `readOnlyError` in a closed project
 */
export function openOrActivateInstance(services, { moduleId, state, loadEvent }) {
  const { stateManager, eventBus } = services;
  requireOpenProject(services);
  const load = (instanceId) => {
    if (loadEvent) eventBus.emit(loadEvent.name, { instanceId, ...(loadEvent.detail ?? {}) });
  };
  const phase = findOwnPhase(stateManager, services.instanceId);
  const items = stateManager.get(`phases.${phase}`) || [];
  const existing = items.find((/** @type {{ moduleId: string }} */ i) => i.moduleId === moduleId)?.instanceId;
  if (existing) {
    stateManager.setModuleState(existing, state);
    load(existing);
    eventBus.emit('module:activated', { instanceId: existing });
    return existing;
  }
  const { instanceId } = openInstance(services, { moduleId, state });
  load(instanceId);
  return instanceId;
}
