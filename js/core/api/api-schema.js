/**
 * D.Mike — API aus dem Schema (api-schema.js)
 *
 * Für ein Modul mit deklarativem Model (`core/model.js`) entsteht der
 * Registry-Eintrag zur Laufzeit aus `Model.schema` — in DERSELBEN Form wie
 * ein Eintrag von `api-registry.generated.js`, damit Katalog, Prüfer und
 * `describe` unverändert bleiben.
 *
 * Kommandos nehmen über die Fläche genau EIN Objekt (`args: [{ … }]`). In
 * `describe` erscheint dafür ein Parameter `command` vom Typ `object`; seine
 * Schlüssel stehen in `keys`, ihre Hilfe unter
 * `modules.<id>.actions.<kommando>.params.<param>` (`keysHelp`).
 *
 * Rein: kein DOM. Importiert die generierte Registry nicht (zöge sie ins Bundle).
 */
import { describeType, mayBeMissing, schemaOf } from '../model.js';
import { projectReadState } from './api-read.js';

/** Die `read`-Aktion jedes Schema-Moduls, wortgleich zum geteilten `read()`. */
const READ_ACTION = Object.freeze({
  params: [{
    name: 'options', type: 'object', optional: true,
    help: '`{ fields?: string[], rows?: { from: number, to: number } }`',
  }],
  returns: 'ApiRead',
  help: 'Den vollständigen Lesezustand dieser Instanz liefern.',
});

/** Rückfalltext des Objektparameters, wenn i18n keinen Satz führt. */
const COMMAND_PARAM_HELP = 'Das Kommando als ein Objekt; seine Schlüssel stehen unter keys.';

/** Die `text`-Optionen, die als `rules` im Schlüssel erscheinen (feste Reihenfolge). */
const TEXT_RULES = ['trim', 'nonEmpty'];

/**
 * Regeln eines Slots in `datasets`: die des Spaltenbezugs plus `required`/`group`.
 * @param {object} slot @returns {string[]}
 */
const slotTokens = (slot) => [...ruleTokens(slot),
  ...(slot.required ? ['required'] : []), ...(slot.group ? ['group'] : [])];

/**
 * Regeln eines Erweiterungsschlüssels von `datasets`, rekursiv unter
 * `object`: je Blatt mit Regeln ein Eintrag `<pfad>: <regel>, <regel>`, ein
 * `object` mit `variantKey` nennt ihn (`variantKey:mode`).
 * @param {any} spec @param {string} [path] @returns {string[]}
 */
function extensionTokens(spec, path = '') {
  if (spec.kind !== 'object') {
    const rules = ruleTokens(spec);
    return rules.length > 0 ? [`${path}: ${rules.join(', ')}`] : [];
  }
  return [
    ...(spec.variantKey !== undefined ? [`${path ? `${path}: ` : ''}variantKey:${spec.variantKey}`] : []),
    ...Object.entries(spec.shape).flatMap(([k, v]) => extensionTokens(v, path ? `${path}.${k}` : k)),
  ];
}

/**
 * Schlüsselbaum der Erweiterung von `datasets` für `describe`: je Schlüssel
 * Typ und Satz unter `<prefix>.<schlüssel>.help` (`keysHelpSuffix`),
 * verschachtelt unter `object`.
 * @param {Record<string, any>} shape @param {string} prefix Hilfepfad relativ zu `modules.<id>.`
 * @returns {{ keysOf: string, keysHelp: string, keysHelpSuffix: string, keys: Record<string, object> }}
 */
function extensionKeys(shape, prefix) {
  const keys = {};
  for (const [k, v] of Object.entries(shape)) {
    keys[k] = {
      type: describeType(v),
      help: '',
      ...(v.optional === true ? { optional: true } : {}),
      ...(v.kind === 'columnRef' ? { rules: ruleTokens(v) } : {}),
      ...(v.kind === 'object' ? extensionKeys(v.shape, `${prefix}.${k}`) : {}),
    };
  }
  return { keysOf: prefix, keysHelp: prefix, keysHelpSuffix: 'help', keys };
}

/**
 * Schlüsselbaum einer Zeile von `datasets` mit Erweiterung: die Slots (Satz
 * unter `<prefix>.<slot>.help`, Regeln wie `slots`) und die Erweiterung. So
 * erklärt `describe` jeden Schlüssel, den `read()` je Zeile liefert.
 * @param {any} spec datasets-Spec mit `extension` @param {string} prefix
 * @returns {{ keysOf: string, keysHelp: string, keysHelpSuffix: string, keys: Record<string, object> }}
 */
function datasetsKeys(spec, prefix) {
  const ext = extensionKeys(spec.extension.shape, prefix);
  const slots = Object.fromEntries(Object.entries(spec.slots).map(([k, v]) => [k, { type: describeType(v), help: '', rules: slotTokens(v) }]));
  // The optional row `id` (set by the app on the user's write) is a key `read()` delivers too.
  return { ...ext, keys: { ...slots, ...ext.keys, id: { type: 'string', help: '', optional: true } } };
}

/**
 * Die Auslassungspfade eines Feldes, relativ zu seinem Wert: wo `read()` nur
 * `{ $omitted: true, bytes }` liefert. Gefragt wird allein das Merkmal
 * `omitOnRead`, nie die Feldart. `list` → `[]`, `object`/`record` →
 * `.<schlüssel>`, `map` → `{}`; ein Feld mit dem Merkmal zählt als Ganzes
 * (leerer Pfad), darunter wird nicht weitergesucht.
 * @param {object} spec
 * @param {string} [prefix] bereits durchlaufener Pfad
 * @returns {string[]}
 */
export function omitPathsOf(spec, prefix = '') {
  if (!spec || typeof spec !== 'object') return [];
  if (spec.omitOnRead === true) return [prefix];
  switch (spec.kind) {
    case 'list': return omitPathsOf(spec.item, `${prefix}[]`);
    case 'map': return omitPathsOf(spec.value, `${prefix}{}`);
    case 'record': return spec.keys.flatMap((k) => omitPathsOf(spec.value, `${prefix}.${k}`));
    case 'object': return Object.entries(spec.shape).flatMap(([k, v]) => omitPathsOf(v, `${prefix}.${k}`));
    default: return [];
  }
}

/**
 * Ob der API-Client ein Feld oder einen Parameter schreiben darf: `false`, wenn er
 * oder ein Teil davon `apiWrite: false` trägt. Gefragt wird allein das
 * Merkmal, nie die Feldart.
 * @param {object} spec
 * @returns {boolean}
 */
export function writableByApi(spec) {
  if (!spec || typeof spec !== 'object') return true;
  if (spec.apiWrite === false) return false;
  switch (spec.kind) {
    case 'table': return false;
    case 'list': return writableByApi(spec.item);
    case 'map': case 'record': return writableByApi(spec.value);
    case 'object': return Object.values(spec.shape).every(writableByApi);
    default: return true;
  }
}

/**
 * Die Regeln eines Parameters als Tokens: `text` mit `trim`/`nonEmpty`,
 * `date`, `time` (mit `step:<n>`), `phase`, `index` mit `afterRemovalFrom:<pfad>`, `columnRef` (mit `types:`/`minCount:`/`maxCount:`;
 * auch als Listeneintrag), `list` mit `unique`/`sorted`.
 * @param {object} spec @returns {string[]}
 */
function ruleTokens(spec) {
  switch (spec.kind) {
    case 'text': return TEXT_RULES.filter((r) => spec[r] === true);
    case 'richText': return ['richText', 'format:**fett**,*kursiv*,\\n=Zeilenumbruch,\\\\ maskiert',
      ...(spec.maxLength !== undefined ? [`maxLength:${spec.maxLength}`] : [])];
    case 'date': return ['date'];
    case 'time': return spec.step === undefined ? ['time'] : ['time', `step:${spec.step}`];
    case 'phase': return ['phase'];
    case 'columnRef': return ['columnRef',
      ...(spec.types ? [`types:${spec.types.join(',')}`] : []),
      ...(spec.minCount > 0 ? [`minCount:${spec.minCount}`] : []),
      ...(spec.maxCount !== undefined ? [`maxCount:${spec.maxCount}`] : [])];
    case 'index': return spec.afterRemovalFrom === undefined ? [] : [`afterRemovalFrom:${spec.afterRemovalFrom}`];
    case 'datasets': return ['datasets', ...(spec.multi ? ['multi'] : [])];
    case 'list': return [
      ...(spec.item?.kind === 'columnRef' ? ruleTokens(spec.item) : []),
      ...(spec.unique === true ? ['unique'] : []),
      ...(spec.sorted === true ? ['sorted'] : []),
    ];
    default: return [];
  }
}

/**
 * The keys of an `object` with `keysOf`, also inside a `list`: each key's
 * sentence is `modules.<id>.types.<keysOf>.<key>`, nested through objects that
 * name a type themselves. Without `keysOf`: `{}`.
 * @param {any} spec
 * @returns {{ keysOf?: string, keys?: Record<string, object> }}
 */
function objectKeys(spec) {
  if (spec.kind === 'list') return objectKeys(spec.item);
  if (spec.kind !== 'object' || spec.keysOf === undefined) return {};
  return { keysOf: spec.keysOf, keys: describedKeys(spec.shape) };
}

/** Help path of chart settings, relative to `modules.<id>.` (falls back to `modules.shared.`). */
const CHART_SETTINGS = 'chartSettings';

/**
 * The chart settings spec of a field: the field itself (`<Widget>.edits()`) or the
 * value of a `map` of them; `null` for any other field.
 * @param {any} spec @returns {any|null}
 */
function chartSettingsOf(spec) {
  if (spec?.chartSettings === true) return spec;
  if (spec?.kind === 'map' && spec.value?.chartSettings === true) return spec.value;
  return null;
}

/**
 * Keys of chart settings for `describe`: one sentence per key NAME at every level
 * (`chartSettings.keys.<name>.help`), so `color` reads the same under `refLines`,
 * `series` and `plotFill.stops`; nested under `object` and lists of objects.
 * @param {Record<string, any>} shape @returns {{ keysOf: string, keysHelp: string, keysHelpSuffix: string, keys: Record<string, object> }}
 */
function chartSettingsKeys(shape) {
  const keys = {};
  for (const [k, v] of Object.entries(shape)) {
    const inner = v.kind === 'object' ? v : v.kind === 'list' && v.item?.kind === 'object' ? v.item : null;
    const rules = ruleTokens(v);
    keys[k] = {
      type: describeType(v),
      help: '',
      ...(v.optional === true ? { optional: true } : {}),
      ...(rules.length ? { rules } : {}),
      ...(inner ? chartSettingsKeys(inner.shape) : {}),
    };
  }
  return { keysOf: CHART_SETTINGS, keysHelp: `${CHART_SETTINGS}.keys`, keysHelpSuffix: 'help', keys };
}

/**
 * Type, rules and nested keys of each entry, for `describe`.
 * @param {Record<string, any>} shape
 * @returns {Record<string, object>}
 */
function describedKeys(shape) {
  return Object.fromEntries(Object.entries(shape).map(([name, spec]) => {
    const rules = ruleTokens(spec);
    return [name, {
      type: describeType(spec),
      help: '',
      ...(mayBeMissing(spec) ? { optional: true } : {}),
      ...(rules.length ? { rules } : {}),
      ...objectKeys(spec),
    }];
  }));
}

/**
 * @param {string} name @param {{ params: Record<string, object>, returns: object|null }} def
 * @param {'model'|'viewmodel'} target
 * @returns {object} Aktion in Registry-Form
 */
function commandAction(name, def, target) {
  return {
    target,
    params: [{ name: 'command', type: 'object', optional: false, help: COMMAND_PARAM_HELP }],
    returns: def.returns ? describeType(def.returns) : 'void',
    help: '',
    keysOf: name,
    keysHelp: `actions.${name}.params`,
    keys: describedKeys(def.params),
  };
}

/**
 * Die Aktionen eines manuellen asynchronen Ablaufs: Start (wartet bis zum Ende) und Abbrechen.
 * A run declared `readOnly` carries the mark at its start (allowed in a completed project).
 * @param {string} name @param {{ params: Record<string, object>, readOnly?: boolean }} def
 * @returns {Record<string, object>}
 */
function taskActions(name, def) {
  const start = commandAction(name, { params: def.params, returns: null }, 'viewmodel');
  return {
    [name]: { ...start, target: 'asyncTask', task: name, op: 'start', returns: 'any',
      helpKey: `asyncTasks.${name}.help`, keysHelp: `asyncTasks.${name}.params`,
      ...(def.readOnly === true ? { readOnly: true } : {}) },
    [`${name}.cancel`]: { target: 'asyncTask', task: name, op: 'cancel', params: [], returns: '{ cancelled: boolean }',
      help: '', helpKey: `asyncTasks.${name}.cancel.help` },
  };
}

/**
 * Der Registry-Eintrag eines Schema-Moduls.
 * @param {Function} Model Klasse aus `defineModel`
 * @param {Record<string, object>} [vmCommands] Viewmodel-Kommandos aus `createModule({ commands })`
 * Die Ableitungen des Models (`Model.schema.derived`, Massenfelder aus `derivedBulk`) erscheinen
 * als Lesefelder; `computed` des view-Blocks sind Ansichtshilfen und erscheinen nicht.
 * @param {{ asyncTasks?: Record<string, object> }} [opts]
 * @returns {object} `ApiModuleEntry` mit `schema: true`, `settable`, `viewFields`, `invariants`
 */
export function schemaApiEntry(Model, vmCommands = {}, { asyncTasks = {} } = {}) {
  const schema = schemaOf(Model);
  if (!schema) throw new Error('schemaApiEntry: Model has no schema (defineModel)');
  const actions = { read: READ_ACTION };
  const callable = (def) => def.api !== false && Object.values(def.params ?? {}).every(writableByApi);
  for (const [name, def] of Object.entries(schema.commands)) {
    if (callable(def)) actions[name] = commandAction(name, def, 'model');
  }
  for (const [name, def] of Object.entries(vmCommands)) {
    if (callable(def)) actions[name] = commandAction(name, def, 'viewmodel');
  }
  for (const [name, def] of Object.entries(asyncTasks)) {
    if (!def.auto && callable(def)) Object.assign(actions, taskActions(name, def));
  }
  const fields = {};
  for (const [name, spec] of Object.entries(schema.fields)) {
    const rules = ruleTokens(spec);
    const omit = omitPathsOf(spec);
    const settings = chartSettingsOf(spec);
    fields[name] = {
      type: describeType(spec),
      help: '',
      bulk: spec.bulk === true,
      ...(spec.bulk === true && spec.bulkKind ? { bulkKind: spec.bulkKind } : {}),
      // The keys of a row, for the descriptor in `read()` — also while the list is empty.
      ...(spec.bulk === true && spec.bulkKind !== 'tree' && spec.item?.kind === 'object'
        ? { columns: Object.keys(spec.item.shape) } : {}),
      ...(rules.length > 0 ? { rules } : {}),
      ...(omit.length > 0 ? { omit } : {}),
      ...objectKeys(spec),
      // Optional row `id`: set by the app, omitted when adding rows, kept when rewriting (no help key; not a user-facing field).
      ...(spec.kind === 'datasets'
        ? { rowId: { type: 'string', optional: true, note: 'set by the app; omit when adding rows; keep id on existing rows when rewriting the list' } } : {}),
      ...(spec.kind === 'datasets'
        ? { slots: Object.fromEntries(Object.entries(spec.slots).map(([k, v]) => [k, slotTokens(v)])) } : {}),
      ...(spec.kind === 'datasets' && spec.extension
        ? {
          extension: Object.fromEntries(Object.entries(spec.extension.shape).map(([k, v]) => [k, extensionTokens(v)])),
          ...datasetsKeys(spec, `fields.${name}`),
        } : {}),
      // Chart settings: help from the widget (`chartSettings.help`), the module's caption as prefix.
      ...(settings ? {
        helpKey: `${CHART_SETTINGS}.help`,
        ...(settings.helpLabel ? { helpLabel: settings.helpLabel } : {}),
        ...chartSettingsKeys(settings.shape),
      } : {}),
    };
  }
  const derived = Object.keys(schema.derived ?? {});
  const bulkNames = schema.derivedBulk ?? [];
  for (const name of derived) {
    fields[name] = bulkNames.includes(name)
      ? { type: 'object[]', help: '', bulk: true, bulkKind: 'table', derived: true }
      : { type: 'object|null', help: '', bulk: false, derived: true };
  }
  if (Object.keys(asyncTasks).length > 0) fields.asyncTasks = { type: 'object', help: '', bulk: false, derived: true };
  return {
    available: true,
    schema: true,
    actions,
    fields,
    asyncTasks: Object.entries(asyncTasks).map(([name, def]) => ({
      name, auto: def.auto === true, params: Object.keys(def.params ?? {}),
    })),
    viewFields: Object.keys(schema.view),
    settable: Object.entries(schema.fields).filter(([, spec]) => writableByApi(spec)).map(([name]) => name),
    // Die Namen der Regeln über mehrere Felder; ihren Text liest `describe`
    // unter `modules.<id>.invariants.<name>`.
    invariants: Object.keys(schema.invariants ?? {}),
  };
}

/**
 * Der Lesezustand eines Schema-Models (Massenfelder als Deskriptor).
 * Ansichtsfelder nimmt `api-ops.js` heraus (`stripPaths` mit `viewFields`).
 * @param {object} entry aus `schemaApiEntry`
 * @param {object} model das (reaktive) Model
 * @param {object} [options] `{ fields?, rows? }`
 * @param {Record<string, any>} [extra] weitere Quellwerte (Ableitungen), über das Model-JSON gelegt
 * @throws {Error} wenn `options.rows` kaputt ist
 * @returns {object}
 */
export function readSchemaModel(entry, model, options, extra = {}) {
  const out = projectReadState({ ...(model?.toJSON?.() ?? {}), ...extra }, entry.fields, options ?? {});
  if (out && typeof out.$invalidCall === 'string') throw new Error(out.$invalidCall);
  return out;
}
