/**
 * D.Mike — Katalog und Weltmomentaufnahme der API-Schicht (api-catalog.js)
 *
 * Drei Dinge, die alle aus demselben Material gebaut sind (Modulregistry,
 * stateManager, i18n, generierte Registry):
 *   • `buildCatalog`      — ALLE Module mit Name, whenToUse, Freigabestatus
 *   • `buildInstanceList` — die flache Instanzliste
 *   • `buildWorld`        — die Momentaufnahme, gegen die der Prüfer prüft
 *
 * Alle Module werden gelistet, auch nicht freigegebene — damit der
 * API-Client sagen kann „dieses Werkzeug wäre jetzt richtig, ich kann es nicht
 * bedienen — mach du."
 *
 * Kein DOM, kein `window`. Phasen sind zyklus-abhängig (Global Constraint) —
 * die Nicht-Methodik-Phasen `data`/`extras` kommen daher nie als Literal vor,
 * sondern aus `js/core/cycles/cycles.js` (`getAllPhaseIds`).
 */
import { ERRORS } from './api-contract.js';
import { axiError } from './api-errors.js';
import { getAllPhaseIds, getPhaseIds } from '../cycles/cycles.js';
import { allowedPhasesFor as phasesFor } from '../router/instance-ops.js';

/**
 * Die erlaubten Phasen eines Moduls im aktiven Zyklus.
 *
 * Nur noch ein Durchreicher: die Regel steht in
 * `core/router/instance-ops.js` und wird von Kacheln, Router und
 * API gemeinsam benutzt. Der Name bleibt, weil `api-ops.js` und
 * `buildWorld` ihn aufrufen.
 *
 * @param {object} def
 * @param {string} activeCycle
 * @returns {string[]}
 */
export function allowedPhasesFor(def, activeCycle) {
  return phasesFor(def, activeCycle);
}

/**
 * Darf dieses Modul nur EINMAL im Projekt vorkommen?
 *
 * Die EINE Stelle, an der die API-Schicht `def.singleton` liest: `buildWorld`
 * ist der einzige Nutzer. Die Regel selbst (`canAddInstance`) steht in
 * `core/router/instance-ops.js`.
 *
 * @param {object|null|undefined} def  normalisierte Moduldefinition
 * @returns {boolean}
 */
export function isSingleton(def) {
  return def?.singleton === true;
}

/**
 * `whenToUse` eines Moduls: der eigene Schlüssel, sonst die vorhandene
 * Beschreibung (72 Module, zweisprachig, existiert schon).
 * @param {object} i18n
 * @param {string} id
 * @returns {string}
 */
function whenToUse(i18n, id) {
  const own = `modules.${id}.whenToUse`;
  if (i18n.exists?.(own)) return i18n.t(own);
  return i18n.t(`modules.${id}.description`);
}

/**
 * Der vollständige Modulkatalog — nicht phasenbeschränkt.
 * @param {{ moduleRegistry: object, i18n: object, registry: Record<string, object> }} deps
 * @returns {Array<{ id: string, name: string, whenToUse: string, available: boolean, phase: string }>}
 */
export function buildCatalog({ moduleRegistry, i18n, registry }) {
  const cycle = moduleRegistry.getActiveCycle();
  return moduleRegistry.getAll().map(def => ({
    id: def.id,
    name: i18n.t(`modules.${def.id}.name`),
    whenToUse: whenToUse(i18n, def.id),
    available: registry[def.id]?.available === true,
    phase: allowedPhasesFor(def, cycle)[0],
  }));
}

/**
 * Die flache Instanzliste über alle Phasen. Der Anzeigename ist der
 * umbenannte Tab-Name, sonst der i18n-Modulname — nie die rohe UUID.
 * @param {{ stateManager: object, i18n: object }} deps
 * @returns {Array<{ id: string, module: string, name: string, phase: string }>}
 */
export function buildInstanceList({ stateManager, i18n }) {
  const out = [];
  const phases = stateManager.get('phases') || {};
  for (const phaseId of Object.keys(phases)) {
    const items = stateManager.get(`phases.${phaseId}`) || [];
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      if (!item?.instanceId) continue;
      out.push({
        id: item.instanceId,
        module: item.moduleId,
        name: item.customName || i18n.t(`modules.${item.moduleId}.name`),
        phase: phaseId,
      });
    }
  }
  return out;
}

/**
 * Die Momentaufnahme, gegen die `validateBatch` prüft. Einmal pro
 * `interact()`-Aufruf gebaut — der Prüfer darf nicht gegen einen Zustand
 * prüfen, der sich zwischen den Stufen verschiebt.
 *
 * `phases` kommt aus den Phasen-IDs des AKTIVEN ZYKLUS
 * (`getAllPhaseIds`), nicht aus den bislang befüllten Schlüsseln des
 * Projektzustands — ein frisches oder teilweise leeres Projekt kennt sonst
 * Phasen nicht, in denen noch keine Instanz liegt, und jede Aktion mit
 * dieser `phase` würde fälschlich mit `unknown_phase` abgelehnt.
 *
 * @param {{ moduleRegistry: object, stateManager: object, i18n: object,
 *           registry: Record<string, object>, completed?: boolean }} deps
 * @returns {{ t: Function, activeCycle: string, phases: string[], modules: Map,
 *            instances: Map, completed: boolean }}
 */
export function buildWorld({ moduleRegistry, stateManager, i18n, registry, completed }) {
  const cycle = moduleRegistry.getActiveCycle();
  const modules = new Map();
  for (const def of moduleRegistry.getAll()) {
    const entry = registry[def.id];
    const available = entry?.available === true;
    modules.set(def.id, {
      available,
      // null heißt „nicht freigegeben" — der Prüfer antwortet dann mit
      // module_not_api_ready statt mit einer leeren Methodenliste.
      methods: available ? Object.keys(entry.actions) : null,
      // Runs that write nothing: the only calls besides `read` in a completed project.
      readOnlyMethods: available ? Object.keys(entry.actions).filter((name) => entry.actions[name].readOnly === true) : [],
      allowedPhases: allowedPhasesFor(def, cycle),
      singleton: isSingleton(def),
    });
  }

  const instances = new Map();
  for (const item of buildInstanceList({ stateManager, i18n })) {
    instances.set(item.id, { module: item.module, phase: item.phase });
  }

  return {
    t: (key, params) => i18n.t(key, params),
    // Die Kennung des Zyklus, nicht nur seine Phasenliste: `canAddInstance`
    // braucht sie, um die Zuordnung eines Moduls nachzusehen, und soll sie
    // nicht aus der Liste zurückraten müssen.
    activeCycle: cycle,
    phases: getAllPhaseIds(cycle),
    modules,
    instances,
    // Der schreibgeschützte Projektzustand gehört in die Momentaufnahme, gegen
    // die geprüft wird — nicht erst in die Laufzeit. Sonst meldet ein Stapel
    // den Fehler an der dritten Aktion, nachdem die ersten zwei schon
    // gelaufen sind; verlangt ist aber „nichts ausgeführt".
    completed: completed === true,
  };
}

/**
 * Die Werkzeugbeschreibung eines Moduls (ein `op`, zwei Tiefen).
 * Ohne `sections` kommen Aktionen, Felder und die LISTE der
 * Handbuchabschnitte; mit `sections: ['overview']` zusätzlich die Prosa.
 *
 * Das Handbuch ist lang — es als Ganzes in jedes `module.describe` zu legen
 * wäre Verschwendung. Das `{{term:…}}`-Markup der Blöcke bleibt unangetastet.
 *
 * @param {{ moduleRegistry: object, i18n: object, registry: Record<string, object>,
 *           getHelp: (id: string) => Promise<object|null> }} deps
 * @param {string} moduleId
 * @param {string[]} [sections]
 * @returns {Promise<object>} die Beschreibung, oder ein AXI-Fehler
 */
export async function describeModule({ moduleRegistry, i18n, registry, getHelp }, moduleId, sections) {
  const def = moduleRegistry.get(moduleId);
  const cycle = moduleRegistry.getActiveCycle();
  // Ein Name, den die Modulregistry nicht kennt, bekam eine leere
  // Pseudo-Beschreibung mit `phase: 'extras'` — eine fehlerfreie Antwort für
  // ein Modul, das es nicht gibt. Erreichbar nur über eine Referenz, weil
  // Prüfstufe 5 einen wörtlichen Modulnamen abfängt (`api-validate.js`);
  // über eine Referenz aber sehr wohl.
  if (!def) {
    return axiError(ERRORS.UNKNOWN_MODULE,
      i18n.t('api.errors.unknownModule', { module: moduleId }),
      { available: moduleRegistry.getAll().map(d => d.id) });
  }
  // Der Rückfall hier BLEIBT: ein Modul, das die Modulregistry kennt, die
  // API-Registry aber nicht führt, ist beschrieben und nicht steuerbar —
  // das ist kein Fehler.
  const entry = registry[moduleId] ?? { available: false, actions: {}, fields: {} };
  const help = await getHelp(moduleId);
  const lang = i18n.getLanguage();

  const sectionIn = (id) => help.sections[id]?.[lang] ?? help.sections[id]?.en ?? help.sections[id]?.de ?? null;

  const sectionIds = help?.sections ? Object.keys(help.sections) : [];
  const sectionList = sectionIds.map(id => ({
    id,
    title: sectionIn(id)?.title ?? id,
  }));

  let prose = null;
  if (Array.isArray(sections) && sections.length > 0) {
    const unknown = sections.find(id => !sectionIds.includes(id));
    if (unknown !== undefined) {
      return axiError(ERRORS.UNKNOWN_SECTION,
        i18n.t('api.errors.unknownSection', { module: moduleId, section: unknown }),
        { available: sectionIds });
    }
    prose = {};
    for (const id of sections) {
      prose[id] = sectionIn(id);
    }
  }

  return {
    module: moduleId,
    name: i18n.t(`modules.${moduleId}.name`),
    whenToUse: whenToUse(i18n, moduleId),
    available: entry.available === true,
    phase: allowedPhasesFor(def, cycle)[0],
    actions: Object.entries(entry.actions).map(([name, action]) => ({
      name,
      // i18n hat Vorrang; die JSDoc-Prosa ist nur der Rückfall.
      // Die Schlüssel sind `…actions.<name>.help` und
      // `…actions.<name>.params.<param>` — NICHT `…actions.<name>` plus
      // `…actions.<name>.<param>`: in verschachteltem JSON kann ein String
      // keine Kinder haben, und `i18n._resolve` läuft Segment für Segment.
      help: contextHelp(i18n, moduleId, action.helpKey ?? `actions.${name}.help`, action.help),
      returns: action.returns,
      params: action.params.map(p => ({
        name: p.name,
        type: p.type,
        optional: p.optional,
        help: contextHelp(i18n, moduleId, `actions.${name}.params.${p.name}`, p.help),
      })),
      // Nur an einem generischen Setter mit erklärter Schlüsselfläche
      // (`@param {keyof Params} key`): je Schlüssel Typ und Satz.
      ...describeKeys(i18n, moduleId, action, cycle),
    })),
    fields: Object.entries(entry.fields).map(([name, field]) => ({
      name,
      type: field.type,
      bulk: field.bulk === true,
      ...(field.bulk === true && field.bulkKind ? { bulkKind: field.bulkKind } : {}),
      // `derived` sagt dem API-Client, woher die Lesefläche kommt: false heißt
      // „das ist die persistierte Model-Form", true heißt „das Modul
      // hat sie erklärt, weil seine persistierte Form als Lesefläche nutzlos
      // oder zu groß wäre" (ApiRead-Typedef, z. B. worksheet). Ohne dieses
      // Durchreichen erzeugt der Extraktor die Marke und niemand sieht sie.
      derived: field.derived === true,
      help: fieldHelp(i18n, moduleId, name, field),
      ...(Array.isArray(field.rules) ? { rules: expandRules(field.rules, cycle) } : {}),
      // Spaltenslots einer Datensatzliste: je Slot die Regeln (`types:numeric`, `required`, …).
      ...(field.slots && typeof field.slots === 'object'
        ? { slots: Object.fromEntries(Object.entries(field.slots).map(([k, v]) => [k, [...v]])) } : {}),
      // Erweiterungsschlüssel einer Datensatzliste: je Schlüssel die Regeln seiner Blätter.
      ...(field.extension && typeof field.extension === 'object'
        ? { extension: Object.fromEntries(Object.entries(field.extension).map(([k, v]) => [k, [...v]])) } : {}),
      // Nur an einem Feld vom Typ einer Typedef (`{Result|null} result`):
      // je Kennzahl Typ und Satz, verschachtelt.
      ...describeKeys(i18n, moduleId, field, cycle),
    })),
    asyncTasks: (entry.asyncTasks ?? []).map((task) => ({
      name: task.name,
      auto: task.auto === true,
      help: contextHelp(i18n, moduleId, `asyncTasks.${task.name}.help`, ''),
      params: [...task.params],
      // The value of a run, from the `@returns` of the task.
      ...describeKeys(i18n, moduleId, task, cycle),
    })),
    notes: invariantNotes(i18n, moduleId, entry.invariants),
    sections: sectionList,
    prose,
  };
}

/**
 * Die Texte der Invarianten eines Moduls (Regeln über mehrere Felder) in der
 * aktiven Sprache. Ein Name ohne Text fällt weg.
 * @param {object} i18n @param {string} moduleId @param {string[]} [names]
 * @returns {string[]}
 */
function invariantNotes(i18n, moduleId, names = []) {
  return names.map((name) => invariantText(i18n, moduleId, name)).filter((text) => text !== null);
}

/**
 * Der Text einer Invariante, `null` ohne Eintrag.
 * @param {object} i18n @param {string} moduleId @param {string} name
 * @returns {string|null}
 */
export function invariantText(i18n, moduleId, name) {
  const key = `modules.${moduleId}.invariants.${name}`;
  if (!i18n.exists?.(key)) return null;
  const text = i18n.t(key);
  return typeof text === 'string' && text.trim() !== '' ? text : null;
}

/**
 * Regeln für `describe`: das Token `phase` wird um die Phasen des aktiven
 * Zyklus ergänzt (`phases:<id>,<id>,…`). Der Katalogeintrag bleibt zyklusfrei
 * (er wird einmal gebaut und zwischengespeichert), darum geschieht es hier.
 *
 * @param {string[]} rules
 * @param {string} cycle  Id des aktiven Zyklus
 * @returns {string[]}
 */
function expandRules(rules, cycle) {
  const out = [];
  for (const r of rules) {
    out.push(r);
    if (r === 'phase') out.push(`phases:${getPhaseIds(cycle).join(',')}`);
  }
  return out;
}

/**
 * Die erklärten Schlüssel einer Typedef (Setter-Schlüssel oder Kennzahlen
 * eines Ergebnisses) als `{ keys: [{ name, type, help, keys }] }`. Ohne
 * erklärte Struktur ist die Liste leer, nie abwesend: die Vertragsform
 * (`OPS['module.describe'].result`) nennt `keys` an jeder Aktion, jedem Feld
 * und jedem Schlüssel, und der API-Client soll sich darauf verlassen können.
 *
 * Der Satz kommt aus `modules.<id>.types.<Typedef>.<property>` — EIN Satz je
 * Typedef-Property, egal wo die Typedef hängt. Derselbe Schlüssel steht in
 * der Oberfläche als `data-help-key` am Label bzw. an der Kennzahl.
 *
 * @param {object} i18n
 * @param {string} moduleId
 * @param {{ keysOf?: string, keysHelp?: string, keysHelpSuffix?: string, keys?: Record<string, object> }} node
 * @param {string} cycle  Id des aktiven Zyklus (für die Phasenregel)
 * @returns {{ keys: object[] }}
 */
function describeKeys(i18n, moduleId, node, cycle) {
  if (!node.keys || !node.keysOf) return { keys: [] };
  // `keysHelp` (Schema-Kommandos, api-schema.js) nennt den Hilfepfad der
  // Schlüssel ausdrücklich — `actions.<name>.params` statt `types.<Typedef>`.
  const prefix = node.keysHelp ?? `types.${node.keysOf}`;
  // `keysHelpSuffix` (Erweiterung von `datasets`): der Satz steht unter `<prefix>.<key>.<suffix>`.
  const suffix = node.keysHelpSuffix ? `.${node.keysHelpSuffix}` : '';
  return {
    keys: Object.entries(node.keys).map(([key, k]) => ({
      name: key,
      type: k.type,
      help: contextHelp(i18n, moduleId, `${prefix}.${key}${suffix}`, k.help),
      // Immer da, wie `keys`: die Vertragsform nennt es an jedem Schlüssel.
      optional: k.optional === true,
      ...(Array.isArray(k.rules) ? { rules: expandRules(k.rules, cycle) } : {}),
      ...describeKeys(i18n, moduleId, k, cycle),
    })),
  };
}

/**
 * Help of a field: the module's own sentence (`fields.<name>.help`) wins; else a
 * field with `helpKey` (chart settings) takes that shared sentence, after the
 * module caption under `helpLabel` (`‹caption› — ‹sentence›`); else the JSDoc prose.
 * @param {object} i18n @param {string} moduleId @param {string} name
 * @param {{ help?: string, helpKey?: string, helpLabel?: string }} field
 * @returns {string}
 */
function fieldHelp(i18n, moduleId, name, field) {
  const own = `modules.${moduleId}.fields.${name}.help`;
  if (!field.helpKey || i18n.exists?.(own)) return contextHelp(i18n, moduleId, `fields.${name}.help`, field.help);
  const text = contextHelp(i18n, moduleId, field.helpKey, field.help);
  const labelKey = field.helpLabel ? `modules.${moduleId}.${field.helpLabel}` : null;
  const label = labelKey && i18n.exists?.(labelKey) ? i18n.t(labelKey) : '';
  return label && text ? `${label} — ${text}` : label || text;
}

/**
 * Kontexthilfe: derselbe i18n-Schlüssel speist die API-Beschreibung und
 * die Detailhilfe in der UI („Single Source of Truth in beide
 * Richtungen").
 *
 * Reihenfolge: Modulschlüssel → geteilter Schlüssel → JSDoc-Prosa.
 *
 * EINE Schlüsselschablone, mit `shared` als Ersatz-Modulkennung — dieselbe
 * Kette, die `tools/build/api-report.mjs:helpKeys` zählt. Zwei
 * verschiedene Schablonen wären zwei Gelegenheiten, sie unterschiedlich
 * falsch zu schreiben.
 *
 * Der geteilte Schlüssel (`modules.shared.<suffix>`) gehört zum geteilten
 * `read()` (`api-schema.js`): der Kern zentralisiert den Code, nicht
 * den Text — ohne diesen Rückfall müsste jedes der 72 Module denselben
 * `actions.read.help` und `actions.read.params.options` in beide
 * Sprachdateien kopieren. Modulspezifische Schlüssel gewinnen weiterhin, wo
 * es sie gibt; fehlt beides, greift die JSDoc-Prosa — fehlende Kontexthilfe
 * ist erlaubt und blockiert nicht.
 *
 * @param {object} i18n
 * @param {string} moduleId
 * @param {string} suffix  z. B. `fields.problem.help`
 * @param {string} [fallback]  der Satz aus dem JSDoc, wenn kein Schlüssel greift
 * @returns {string}
 */
function contextHelp(i18n, moduleId, suffix, fallback) {
  const key = `modules.${moduleId}.${suffix}`;
  if (i18n.exists?.(key)) return i18n.t(key);
  const shared = `modules.shared.${suffix}`;
  if (i18n.exists?.(shared)) return i18n.t(shared);
  return fallback ?? '';
}
