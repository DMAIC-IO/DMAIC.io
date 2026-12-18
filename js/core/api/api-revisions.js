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

/**
 * Legt den Merker an.
 * @param {{ getModuleRevision: (id: string, ignorePaths?: string[]) => (number|undefined),
 *           getStructureRevision: () => number }} stateManager
 * @param {(instanceId: string) => string[]} [ignorePathsOf] die Pfade einer Instanz, die nicht zur Revision zählen
 * @returns {{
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
   * @type {Map<string, number|undefined>}
   */
  const seen = new Map();
  /** @type {number|null} */
  let seenStructure = null;

  return {
    markInstance(instanceId) {
      seen.set(instanceId, stateManager.getModuleRevision(instanceId, ignorePathsOf(instanceId)));
    },
    markStructure() {
      seenStructure = stateManager.getStructureRevision();
    },
    forgetInstance(instanceId) {
      seen.delete(instanceId);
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
