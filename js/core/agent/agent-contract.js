/**
 * D.Mike — Agentenvertrag (agent-contract.js)
 *
 * Die eine Stelle, an der die Hülle der Agentenfläche steht: Vertragsversion,
 * Fehlercodes, Aktionskatalog. Keine Logik, keine Abhängigkeiten — Stufe 2
 * (App als eigener Harness) bindet dieselbe Datei an einen HTTP-Client.
 *
 * Shape-Grammatik der Ergebnisformen (geschlossen, absichtlich armselig —
 * sie existiert nur, damit Prüfstufe 4 der Stapelprüfung statisch sein kann):
 *   'string' | 'number' | 'boolean' | 'any'
 *   { key: <shape>, … }      Objekt mit genau diesen Schlüsseln
 *   [ <shape> ]              Array; Pfadsegmente müssen Ziffernfolgen sein
 *   { $nullable: <shape> }   zur Laufzeit diese Form ODER null
 *
 * Die Nullable-Form ist keine Bequemlichkeit: ohne sie ließ Stufe 4
 * `path: 'view.module'` passieren, und der Aufruf scheiterte zur Laufzeit als
 * `unresolved_ref` — ein Fehler, den der statische Prüfer hätte fangen können.
 * Ein Abstieg DURCH die Form ist deshalb abgelehnt, die Form selbst ist ein
 * gültiges Referenzziel (`agent-shape.js`).
 */

/**
 * Version der Fläche. Bump nur bei Bruch der Hülle. 2 seit 2026-10-28:
 * `usage` fiel aus der Beschreibungsantwort (`ops` und `errors` stehen jetzt
 * oben), und `ok: true` heißt „angewandt und gespeichert". 3 seit 2026-11-11:
 * `read()` liefert keine Ansichtshilfen (`computed` des view-Blocks) mehr,
 * sondern die `derived` des Models; `readBulk` entfällt. 4: ein Stapel gilt
 * ganz oder gar nicht — nach einem Laufzeitfehler ist alles zurückgenommen,
 * die Antwort trägt `rolledBack`.
 */
export const CONTRACT_VERSION = 4;

/**
 * Alle Fehlercodes der Fläche. Werte sind Teil des Vertrags.
 *
 * Ein NEUER Code ist kein Bruch der Hülle und löst daher KEINEN
 * `CONTRACT_VERSION`-Bump aus — genauso wie ein neues `op`. Gebumpt wird nur,
 * wenn sich Aktionsform, Referenzsyntax, Fehler*form* oder Ergebnis-Hülle
 * ändern. Invariante (ein Test prüft sie): `ERRORS[k] === k.toLowerCase()`.
 */
export const ERRORS = Object.freeze({
  CONSENT_DENIED:         'consent_denied',
  UNKNOWN_OP:             'unknown_op',
  UNKNOWN_MODULE:         'unknown_module',
  UNKNOWN_PHASE:          'unknown_phase',
  UNKNOWN_INSTANCE:       'unknown_instance',
  INSTANCE_MODULE_MISMATCH: 'instance_module_mismatch',
  NOT_MODULE_SURFACE:     'not_module_surface',
  UNKNOWN_METHOD:         'unknown_method',
  UNKNOWN_SECTION:        'unknown_section',
  MISSING_PARAM:          'missing_param',
  UNKNOWN_PARAM:          'unknown_param',
  WRONG_TYPE:             'wrong_type',
  DUPLICATE_ID:           'duplicate_id',
  MISSING_OP:             'missing_op',
  BAD_SHAPE:              'bad_shape',
  FORWARD_REF:            'forward_ref',
  UNRESOLVED_REF:         'unresolved_ref',
  MODULE_NOT_AGENT_READY: 'module_not_agent_ready',
  MODULE_SINGLETON:       'module_singleton',
  PROJECT_COMPLETED:      'project_completed',
  VALIDATION_FAILED:      'validation_failed',
  CALL_FAILED:            'call_failed',
  OP_FAILED:              'op_failed',
  SURFACE_FAILED:         'surface_failed',
  FLUSH_FAILED:           'flush_failed',
  STALE_REVISION:         'stale_revision',
});

/** Ein Katalogeintrag des Modulkatalogs (catalog.read, project.read). */
const MODULE_ENTRY = { id: 'string', name: 'string', whenToUse: 'string', available: 'boolean', phase: 'string' };

/** Ein Instanzeintrag der flachen Instanzliste. */
const INSTANCE_ENTRY = { id: 'string', module: 'string', name: 'string', phase: 'string' };

/**
 * Die angezeigte Ansicht. Zur Laufzeit null, wenn kein Modul offen ist — und
 * das steht jetzt in der Grammatik, nicht nur in diesem Satz, damit Stufe 4
 * einen Abstieg nach `view.module` ablehnen kann statt ihn zur Laufzeit
 * scheitern zu lassen.
 */
const VIEW = { $nullable: { instanceId: 'string', module: 'string', phase: 'string' } };

/**
 * Deep-freeze eines Objekts rekursiv.
 * @param {any} obj
 * @returns {any} das gefrorene Objekt
 * @private
 */
function deepFreeze(obj) {
  Object.freeze(obj);
  if (obj && typeof obj === 'object') {
    Object.getOwnPropertyNames(obj).forEach(name => {
      if (obj[name] !== null && (typeof obj[name] === 'object' || typeof obj[name] === 'function')) {
        deepFreeze(obj[name]);
      }
    });
  }
  return obj;
}

/**
 * Ein erklärter Schlüssel in `module.describe`: ein Setter-Schlüssel
 * (`setParam`) oder eine Kennzahl eines Lesefelds (`result.Cg`). `keys` ist
 * die nächste Ebene (`biasTest.p`) und sonst leer; die Grammatik kennt keine
 * Rekursion, darum `any` eine Ebene tiefer.
 */
const DESCRIBED_KEY = { name: 'string', type: 'string', help: 'string', optional: 'boolean', keys: 'any' };

/**
 * Der Aktionskatalog. `params` beschreibt Pflicht- und Kürformen,
 * `result` die deklarierte Ergebnisform (Shape-Grammatik oben).
 * Unbekannte Felder in einem Aktionsobjekt sind ein Fehler — deshalb ist
 * diese Tabelle die vollständige Wahrheit über erlaubte Felder.
 */
export const OPS = deepFreeze({
  'project.read': {
    params: {},
    result: {
      contract: 'number', appVersion: 'string', language: 'string',
      view: VIEW, instances: [INSTANCE_ENTRY],
    },
  },
  'catalog.read': {
    params: {},
    result: { contract: 'number', modules: [MODULE_ENTRY] },
  },
  'module.describe': {
    params: {
      module:   { type: 'string', required: true },
      sections: { type: 'array',  required: false },
    },
    result: {
      module: 'string', name: 'string', whenToUse: 'string', available: 'boolean', phase: 'string',
      actions: [{ name: 'string', help: 'string', returns: 'string',
                  params: [{ name: 'string', type: 'string', optional: 'boolean', help: 'string' }],
                  keys: [DESCRIBED_KEY] }],
      fields:  [{ name: 'string', type: 'string', help: 'string', bulk: 'boolean', bulkKind: 'string',
                  derived: 'boolean', rules: ['string'], slots: { '*': ['string'] },
                  extension: { '*': ['string'] }, keys: [DESCRIBED_KEY] }],
      asyncTasks: [{ name: 'string', auto: 'boolean', help: 'string', params: ['string'], keys: [DESCRIBED_KEY] }],
      notes: ['string'],
      sections: [{ id: 'string', title: 'string' }],
      prose: 'any',
    },
  },
  'module.add': {
    params: {
      module: { type: 'string', required: true },
      phase:  { type: 'string', required: false },
    },
    result: { instanceId: 'string', module: 'string', phase: 'string' },
  },
  'module.remove': {
    params: { instance: { type: 'string', required: true } },
    result: { instanceId: 'string', removed: 'boolean' },
  },
  'instance.open': {
    params: { instance: { type: 'string', required: true } },
    result: { instanceId: 'string', module: 'string', phase: 'string' },
  },
  'instance.call': {
    params: {
      module:   { type: 'string', required: false },
      instance: { type: 'string', required: true },
      method:   { type: 'string', required: true },
      args:     { type: 'array',  required: false },
    },
    result: { instanceId: 'string', method: 'string', value: 'any' },
  },
  'instance.set': {
    params: {
      module:   { type: 'string', required: false },
      instance: { type: 'string', required: true },
      values:   { type: 'object', required: true },
    },
    result: { instanceId: 'string', values: 'any' },
  },
});

/**
 * Eine Property einer Typedef der Moduldatei — Setter-Schlüssel oder
 * Kennzahl eines Ergebnisses. `keysOf`/`keys` nur, wenn die Property selbst
 * vom Typ einer Typedef der Datei ist. Der i18n-Satz steht unter
 * `modules.<id>.types.<keysOf des Elternknotens>.<property>`.
 * @typedef {object} AgentTypedefKey
 * @property {string} type
 * @property {string} help
 * @property {true} [optional]  nur gesetzt, wenn die Property als `[name]` erklärt ist
 * @property {string} [keysOf]
 * @property {Record<string, AgentTypedefKey>} [keys]
 */

/**
 * Form eines Eintrags in `agent-registry.generated.js` (Task 5 erzeugt sie).
 * @typedef {object} AgentModuleEntry
 * @property {boolean} tagged         Modul-Tag `@agent` am Modulkopf vorhanden
 * @property {boolean} available      tagged && keine Verstöße
 * @property {string[]} violations    harte Verstöße (leer, wenn available)
 * @property {string[]} reported      alle Befunde, auch die ohne Modul-Tag
 * @property {Record<string, { params: Array<{name:string,type:string,optional:boolean,help:string}>,
 *                             returns: string, help: string,
 *                             keysOf?: string, keys?: Record<string, AgentTypedefKey>,
 *                             target?: 'model'|'viewmodel', keysHelp?: string }>} actions
 *   `keysOf`/`keys` stehen NUR an einem generischen Setter, dessen
 *   Schlüsselparameter `keyof <Typedef>` trägt: je Schlüssel der Wertetyp und
 *   die JSDoc-Prosa (`tools/build/agent-data.mjs:readKeySurface`).
 *   `target` und `keysHelp` nur an Schema-Kommandos: wohin `instance.call`
 *   ruft, und unter welchem Pfad die Schlüsselhilfe steht. Nicht in `describe()`.
 * @property {true} [schema]  aus dem deklarativen Model erzeugt (`agent-schema.js`);
 *   im generierten Registry steht dafür nur ein Platzhalter, den
 *   `agent-entries.js` beim ersten Bedarf durch den echten Eintrag ersetzt
 * @property {string[]} [settable]  über `instance.set` setzbare Felder (nur Schema-Module)
 * @property {string[]} [invariants]  Namen der Regeln über mehrere Felder (nur Schema-Module),
 *   in Deklarationsreihenfolge; ihr Text steht unter `modules.<id>.invariants.<name>`
 *   und erscheint in `describe()` als `notes`
 * @property {string[]} [viewFields]  gespeicherte Ansichtspfade (`static VIEW_FIELDS` am Model):
 *   zählen nicht zur Revision, erscheinen nicht in `read()`. Fehlt, wenn das Modul keine führt.
 * @property {Record<string, { type: string, help: string, bulk: boolean,
 *                             bulkKind?: 'table'|'tree', columns?: string[], omit?: string[], via?: string[], derived?: boolean,
 *                             keysOf?: string, keys?: Record<string, AgentTypedefKey> }>} fields
 *   Die Lesefläche. Ohne `derived` aus den Model-Feldern abgeleitet (die
 *   persistierte Form IST die Lesefläche); mit `derived: true` vom
 *   Modul über einen `@typedef {object} AgentRead` deklariert, weil seine
 *   Lesefläche nicht die persistierte Form ist.
 *   `bulkKind` steht NUR an einem Massenfeld und sagt, welchen
 *   Umfangs-Deskriptor es bekommt: `'table'` → `rowCount` + `columns`,
 *   `'tree'` → `nodeCount` + `depth`. Fehlt es an einem Massenfeld, gilt
 *   `'table'`. Die Menge ist durchgesetzt, nicht nur zugesichert: eine andere
 *   Art ist ein Verstoß des Moduls (`invalid_bulk_kind:<feld>:<wert>`,
 *   `tools/build/agent-data.mjs`) und das Modul damit nicht freigegeben.
 *   `describe()` nennt `bulkKind` am Massenfeld; die Deskriptorform selbst
 *   steht in der Antwort von `read()`.
 *   `omit` steht NUR an einem Feld mit Auslassung (`@agentOmit` am
 *   Model-Feld, `[omit:…]` im Typedef) und nennt Pfade relativ zum Feld;
 *   `read()` liefert dort `{ $omitted: true, bytes }` statt des Werts. Nicht
 *   in `describe()`.
 *   `via` steht NUR an einem abgeleiteten Feld ohne eigenen Setter
 *   (`[via: a, b]` im Typedef) und nennt die Katalogaktionen, die es
 *   verändern; die Feldhilfe muss sie nennen. Nicht in `describe()`.
 */
