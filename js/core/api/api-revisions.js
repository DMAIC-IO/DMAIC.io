/**
 * D.Mike — Was der API-Client gesehen hat (api-revisions.js)
 *
 * Lesen vor Schreiben: ein API-Client darf nur in eine Instanz schreiben, deren
 * aktuellen Inhalt er gesehen hat — so wie `Edit` im Harness erst nach `Read`
 * gelingt. Der Merker lebt nur im Speicher der Laufzeit, der API-Client bekommt
 * nie ein Token zu sehen. Nach einem Neuladen ist er leer: nie gelesen heißt
 * veraltet.
 *
 * Die Revisionen selbst rechnet der `stateManager` aus dem Inhalt
 * (`getModuleRevision`, `getStructureRevision`) — gleicher Inhalt, gleiche
 * Revision.
 */

/** @typedef {{ revision: string|null, content: number }} StructureReading */
/** @typedef {StructureReading & { identity: symbol|null }} InstanceReading */
/**
 * Legt den Merker an.
 * @param {{ getModuleRevision: (id: string, ignorePaths?: string[]) => (number|undefined),
 *           getStructureRevision: () => number, getActiveProjectId?: () => string,
 *           getProjectEpoch?: () => number, getProjectIncarnation?: () => string|null }} stateManager
 * @param {(instanceId: string) => string[]} [ignorePathsOf] die Pfade einer Instanz, die nicht zur Revision zählen
 * @returns {{
 *   markConfirmedInstance: (instanceId: string, reading: InstanceReading) => void,
 *   markConfirmedStructure: (reading: StructureReading) => void,
 *   isConfirmedInstanceCurrent: (instanceId: string, reading: InstanceReading) => boolean,
 *   isConfirmedStructureCurrent: (reading: StructureReading) => boolean,
 *   markInstance: (instanceId: string) => void,
 *   markStructure: () => void,
 *   forgetInstance: (instanceId: string) => void,
 *   isInstanceCurrent: (instanceId: string) => boolean,
 *   isStructureCurrent: () => boolean,
 * }}
 */
export function createRevisionTracker(stateManager, ignorePathsOf = () => []) {
  /**
   * Instanz → zuletzt gesehene Revision. `undefined` ist ein gültiger Wert:
   * die Instanz hatte beim Lesen noch keinen gespeicherten Zustand.
   * @type {Map<string, number|string|undefined>}
   */
  const seen = new Map();
  /** @type {number|null} */
  let seenStructure = null;

  const scope = () => `${stateManager.getActiveProjectId?.()}:${stateManager.getProjectEpoch?.()}:${stateManager.getProjectIncarnation?.()}`;
  /** @type {(StructureReading & {scope: string})|null} */
  let confirmedStructure = null;
  /** @type {Map<string, InstanceReading & {scope: string}>} */
  const confirmed = new Map();

  return {
    markConfirmedInstance(instanceId, reading) {
      confirmed.set(instanceId, { ...reading, scope: scope() });
    },
    markConfirmedStructure(reading) {
      confirmedStructure = { ...reading, scope: scope() };
    },
    isConfirmedInstanceCurrent(instanceId, reading) {
      const was = confirmed.get(instanceId);
      // The public precondition compares what the client saw. Migration, and
      // Undo followed by Redo, can leave the same content in the same record.
      // The Store still checks the exact revision prepared for this write.
      return was?.scope === scope() && (was.revision === reading.revision
        || was.identity !== null && was.identity === reading.identity && was.content === reading.content);
    },
    isConfirmedStructureCurrent(reading) {
      return confirmedStructure?.scope === scope()
        && (confirmedStructure.revision === reading.revision || confirmedStructure.content === reading.content);
    },
    markInstance(instanceId) {
      seen.set(instanceId, stateManager.getModuleRevision(instanceId, ignorePathsOf(instanceId)));
    },
    markStructure() {
      seenStructure = stateManager.getStructureRevision();
    },
    forgetInstance(instanceId) {
      seen.delete(instanceId);
      confirmed.delete(instanceId);
    },
    isInstanceCurrent(instanceId) {
      return seen.has(instanceId)
        && seen.get(instanceId) === stateManager.getModuleRevision(instanceId, ignorePathsOf(instanceId));
    },
    isStructureCurrent() {
      return seenStructure !== null && seenStructure === stateManager.getStructureRevision();
    },
  };
}
