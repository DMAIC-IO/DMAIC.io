/**
 * D.Mike — Lese-/Export-Umformung je Modul (redact.js)
 *
 * Ein Modul kann im Deskriptor (`module.js`) einen Haken `redact` erklären:
 * `redact: () => import('./domain/<name>.js')`, dessen Default-Export eine
 * reine Funktion `(state) => state` ist. Der Kern wendet sie auf jeden Weg an,
 * der Modulzustände nach außen gibt (API-Client-`read()`, Projekt-Export, Bug-Report),
 * und mit `redactOnImport: true` auch auf Dateiimporte. Nie beim Laden
 * des lokalen Speichers, beim Speichern, im Verlauf oder im eigenen Viewmodel.
 * Zugangsdaten bleiben so im Model und im Browser-Speicher. Nach außen können sie
 * durch einen Platzhalter ersetzt werden. Die Funktion bekommt den gespeicherten Stand bzw. die
 * Lesefläche (dieselben Feldnamen), muss fehlende Felder hinnehmen, darf die
 * Eingabe nicht verändern und gibt eine Kopie zurück.
 *
 * Hier stehen nur die reinen Helfer; das Laden übernimmt die ModuleRegistry
 * (`loadRedactor`, `loadRedactors`, `redactorOf`).
 */

/**
 * @typedef {(state: any) => any} Redactor
 * @typedef {(moduleId: string) => Redactor|null} RedactorLookup  wirft, wenn ein erklärter Haken nicht geladen ist
 */

/**
 * Instanz → Modul aus dem Phasenbaum eines Projekts.
 * @param {Record<string, unknown>|undefined|null} phases
 * @returns {Map<string, string>}
 */
export function instanceModuleIds(phases) {
  return new Map(instanceModulePairs(phases));
}

/** @param {Record<string, unknown>|undefined|null} phases @returns {IterableIterator<[string, string]>} */
function* instanceModulePairs(phases) {
  for (const items of Object.values(phases ?? {})) {
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      if (item && typeof item.instanceId === 'string' && typeof item.moduleId === 'string') yield [item.instanceId, item.moduleId];
    }
  }
}

/**
 * Ein Zustand nach dem Haken seines Moduls; ohne Haken derselbe Wert.
 * @param {string|undefined} moduleId
 * @param {any} state
 * @param {RedactorLookup} redactorOf
 * @returns {any}
 */
export function redactState(moduleId, state, redactorOf) {
  if (!moduleId || state === null || typeof state !== 'object') return state;
  const fn = redactorOf(moduleId);
  return fn ? fn(state) : state;
}

/**
 * Alle Modulzustände eines Projekts für den Export. Das Modul einer Instanz
 * kommt aus `phases`, sonst aus `_schema.name` des Stands (Zielform).
 * Liefert ein neues Objekt; Stände ohne Haken bleiben dieselben Werte.
 * @param {Record<string, any>|undefined|null} moduleStates
 * @param {Record<string, unknown>|undefined|null} phases
 * @param {RedactorLookup} redactorOf
 * @returns {Record<string, any>}
 */
export function redactModuleStates(moduleStates, phases, redactorOf) {
  const ids = instanceModuleIds(phases);
  /** @type {Record<string, any>} */
  const out = {};
  for (const [instanceId, state] of Object.entries(moduleStates ?? {})) {
    const moduleId = ids.get(instanceId) ?? state?._schema?.name;
    out[instanceId] = redactState(moduleId, state, redactorOf);
  }
  return out;
}

/**
 * Apply opted-in redactors before any file state reaches the project store.
 * Unlike a normal project, a file can claim multiple module identities for one
 * state, so an opt-in under any matching phase entry or schema name applies.
 * @param {Record<string, any>|undefined|null} moduleStates
 * @param {Record<string, unknown>|undefined|null} phases
 * @param {(moduleId: string) => Promise<Redactor|null>} loadRedactor only loads opted-in hooks
 * @returns {Promise<Record<string, any>>}
 */
export async function redactImportedModuleStates(moduleStates, phases, loadRedactor) {
  /** @type {Map<string, Set<string>>} */
  const ids = new Map();
  for (const [instanceId, moduleId] of instanceModulePairs(phases)) {
    if (!ids.has(instanceId)) ids.set(instanceId, new Set());
    ids.get(instanceId).add(moduleId);
  }
  /** @type {Map<string, Redactor|null>} */
  const redactors = new Map();
  const states = Object.entries(moduleStates ?? {});
  for (const entry of states) {
    const [instanceId, state] = entry;
    if (state === null || typeof state !== 'object' || Array.isArray(state)) continue;
    const matches = ids.get(instanceId) ?? new Set();
    if (typeof state._schema?.name === 'string') matches.add(state._schema.name);
    for (const moduleId of matches) {
      if (!redactors.has(moduleId)) redactors.set(moduleId, await loadRedactor(moduleId));
      const redact = redactors.get(moduleId);
      if (redact) entry[1] = redact(entry[1]);
    }
  }
  return Object.fromEntries(states);
}
