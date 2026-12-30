/**
 * D.Mike — Deklaratives Model (model.js)
 *
 * `defineModel({ fields, view, commands })` baut aus einem Schema-Literal eine
 * Model-Klasse: je Feld ein prüfender Accessor am Prototyp, `toJSON` /
 * `fromJSON` mit Vorgabewerten, je Kommando eine geprüfte Methode und
 * `execute`. Das Schema bleibt als `Model.schema` lesbar; daraus entstehen die
 * API (`core/api/api-schema.js`), die erzeugten Typen
 * (`tools/build/model-types.mjs`) und die Attribute von `x-field`
 * (`core/field-directive.js`).
 *
 * `defineState(fields)` beschreibt UI-State mit denselben Feldkonstruktoren:
 * ein schlichtes Objekt je Komponente, ungeprüft beschrieben, nie gespeichert.
 *
 * `defineForm({ fields, fromParams?, toParams? })` beschreibt ein Formular,
 * dessen Felder nicht die Parameter eines Kommandos sind; `fromAttr` wandelt
 * den Text eines `data-arg-*` in den Wert einer Feldart.
 *
 * `defineSettings(fields)` beschreibt die Einstellungen einer Dashboard-Kachel
 * (`number` mit Grenzen, `oneOf`, `boolean`); `readSettings` liest
 * gespeicherte Werte und fällt still auf die Vorgabe zurück.
 *
 * Werte liegen in `this._v`, nicht in `#privaten` Feldern — die brechen mit
 * Alpines Proxy. Accessoren liegen am Prototyp: `Object.keys(model)` liefert
 * nur `['_v']`; wer ein Model kopiert, nimmt `toJSON()`.
 *
 * `version`/`migrations`: gespeicherte Stände tragen `_schema: { name, version }`;
 * `fromJSON` hebt ältere Stände über die Kette `'a→b'` auf `version` (fehlend =
 * `'0'`), neuere lehnt es ab.
 *
 * `ModelContext` (`setModelContext`): Fakten als schlichte Werte — der aktive
 * Zyklus und die Einstellungen Konfidenzniveau/Teststärke. Feldarten lesen ihn
 * über `checkValue`/`defaultOf` (auch eine `default`-Funktion), das Model über
 * `this.context`. Keine Dienste.
 *
 * Rein: kein DOM, kein Alpine.
 */
import {
  requireText, requireNumber, requireBoolean, requireEnum, requireIndex,
  requireKnownId, requireKeys, requireForm,
} from './validate.js';
import { CYCLES, DEFAULT_CYCLE, getPhaseIds } from './cycles/cycles.js';
import { isIsoDate } from './local-date.js';
import { plainLength } from './rich-text.js';
import { TableData, isCell } from './table-data.js';
import { readOnlyReason, readOnlyError, requireWritable } from './write-guard.js';
import { withRowIds } from './dataset-ids.js';
import { isCssColor, CSS_COLOR_FORMS } from './css-color.js';

// ─── Feld-Konstruktoren ─────────────────────────────────────

/** @param {string} kind @param {object} props @param {object} [opts] @returns {Readonly<object>} */
function spec(kind, props, opts = {}) {
  const { kind: _ignored, ...rest } = opts;
  return Object.freeze({ kind, ...props, ...rest });
}

/**
 * Freier Text. `trim`: der geprüfte Wert ist getrimmt; `nonEmpty`: leer
 * (nach `trim`) wird abgelehnt.
 * @param {{ trim?: boolean, nonEmpty?: boolean } & object} [opts] @returns {Readonly<object>}
 */
export const text = (opts) => spec('text', {}, opts);
/**
 * Colour of a chart setting: a text with `format: 'color'`, checked against
 * the CSS colour grammar of `core/css-color.js` (`''` = theme colour).
 * @param {object} [opts] @returns {Readonly<object>}
 */
export const color = (opts) => spec('text', { format: 'color' }, opts);
/** Zahl, Grenzen wie `requireNumber`. @param {object} [opts] @returns {Readonly<object>} */
export const number = (opts) => spec('number', {}, opts);
/** Wahrheitswert. @param {object} [opts] @returns {Readonly<object>} */
export const boolean = (opts) => spec('boolean', {}, opts);
/** Aufzählung. @param {readonly (string|number)[]} values @param {object} [opts] @returns {Readonly<object>} */
export const oneOf = (values, opts) => spec('oneOf', { values: Object.freeze([...values]) }, opts);
/**
 * Position in der Liste unter `path`. `afterRemovalFrom`: Pfad der Liste, aus der der Eintrag
 * zuvor entfernt wird; ist das dieselbe Liste wie unter `path`, gilt nur noch Länge − 1 als Obergrenze.
 * @param {string} path @param {{ afterRemovalFrom?: string, existing?: boolean } & object} [opts] @returns {Readonly<object>}
 */
export const index = (path, opts) => spec('index', { path }, opts);
/**
 * Eine vorhandene id aus der Liste unter `path`.
 * @param {string} path @param {{ key?: string } & object} [opts] @returns {Readonly<object>}
 */
export const idOf = (path, { key = 'id', ...opts } = {}) => spec('idOf', { path, key }, opts);
/**
 * Liste. `unique`: ohne Doppelte; `sorted`: Zahlen numerisch, sonst per `localeCompare`;
 * `minCount`/`maxCount`: erlaubte Länge, eine Liste außerhalb wird abgelehnt.
 * Gesetzte Werte werden in diese Normalform gebracht.
 * @param {object} item @param {{ unique?: boolean, sorted?: boolean, minCount?: number, maxCount?: number } & object} [opts] @returns {Readonly<object>}
 */
export const list = (item, opts) => spec('list', { item }, opts);
/** Objekt mit festen Schlüsseln, gleicher Werttyp. @param {readonly string[]} keys @param {object} value @param {object} [opts] @returns {Readonly<object>} */
export const record = (keys, value, opts) => spec('record', { keys: Object.freeze([...keys]), value }, opts);
/**
 * Objekt mit freien Schlüsseln, gleicher Werttyp. Schlüssel: `text()`, `idOf(path)`
 * oder `number({ integer: true })`; gespeichert werden sie immer als Text.
 * @param {object} key @param {object} value @param {object} [opts] @returns {Readonly<object>}
 */
export const map = (key, value, opts) => {
  const ok = key?.kind === 'text' || key?.kind === 'idOf' || (key?.kind === 'number' && key.integer === true);
  if (!ok) throw new Error('defineModel: map key must be text(), idOf(path) or number({ integer: true }); allowed: text, idOf, number({ integer: true })');
  return spec('map', { key, value }, opts);
};
/**
 * Objekt mit fester Form. `variantKey`: Name eines `oneOf`-Schlüssels der
 * Form; Schlüssel, die wie einer seiner Werte heißen, sind Varianten. Nur die
 * Variante des gewählten Werts darf vorkommen, Variantenschlüssel müssen
 * `optional` sein. Vorgabe: erster Wert und dessen Variante.
 * `check`: a rule over the keys of this one object, `{ test(value) → boolean,
 * allowed }`; a value that fails is rejected with `allowed` (same form as any
 * other field rule), and dropped like an invalid entry when loading with repair.
 * `fill: true` on a key: a missing key gets the default of its spec on writing
 * and loading, so the value is always complete. For a key added after a release:
 * API calls written before stay valid. Not together with `optional`.
 * @param {Record<string, object>} shape
 * @param {{ variantKey?: string, check?: { test: (value: any) => boolean, allowed: string } } & object} [opts]
 * @returns {Readonly<object>}
 */
export const object = (shape, opts) => {
  for (const [k, v] of Object.entries(shape)) {
    if (v?.fill === true && v.optional === true) throw new Error(`invalid object key ${k} with fill and optional; allowed: one of them`);
  }
  const chk = opts?.check;
  if (chk !== undefined && (typeof chk?.test !== 'function' || typeof chk.allowed !== 'string' || chk.allowed === '')) {
    throw new Error('invalid object check; allowed: { test: function, allowed: non-empty text }');
  }
  const vk = opts?.variantKey;
  if (vk !== undefined) {
    if (shape[vk]?.kind !== 'oneOf') throw new Error(`invalid object variantKey ${vk}; allowed: a key of the shape whose spec is oneOf`);
    for (const v of shape[vk].values) {
      if (Object.hasOwn(shape, v) && shape[v].optional !== true) {
        throw new Error(`invalid object variant ${v} without optional; allowed: optional variants (only the variant of the chosen ${vk} is present)`);
      }
    }
  }
  return spec('object', { shape: Object.freeze({ ...shape }) }, opts);
};

/**
 * `fill` works on the keys of an object only: elsewhere a missing value has no owner to fill it.
 * @param {string} owner @param {Record<string, any>} specs @returns {void}
 * @throws {Error} when an entry carries `fill`
 */
function rejectFill(owner, specs) {
  for (const [k, v] of Object.entries(specs)) {
    if (v?.fill === true) throw new Error(`${owner}: ${k} has fill; allowed only on a key of object()`);
  }
}

/**
 * `value` with the default of every missing key that carries `fill`; `value` itself when none is missing.
 * @param {any} s object spec @param {string} name @param {Record<string, any>} value @param {any} ctx
 * @returns {Record<string, any>}
 */
function withFilledKeys(s, name, value, ctx) {
  const missing = Object.keys(s.shape).filter((k) => s.shape[k].fill === true && !Object.hasOwn(value, k));
  if (missing.length === 0) return value;
  return { ...value, ...Object.fromEntries(missing.map((k) => [k, defaultOf(s.shape[k], ctx.context, `${name}.${k}`, ctx.root)])) };
}

/** @param {any} s spec of a key or parameter @returns {boolean} a caller may leave it out */
export const mayBeMissing = (s) => s.optional === true || s.fill === true;

/**
 * Die Varianten eines `object` mit `variantKey`: Werte des `oneOf`, zu denen
 * es einen gleichnamigen Schlüssel gibt.
 * @param {any} s @returns {string[]}
 */
function variantsOf(s) {
  const vk = s.variantKey;
  return vk === undefined ? [] : s.shape[vk].values.filter((v) => Object.hasOwn(s.shape, v)).map(String);
}

/**
 * Nur die Variante des gewählten Werts darf vorkommen (`out` ist schon geprüft).
 * @param {any} s @param {string} name @param {Record<string, any>} out
 * @throws {Error} bei einer fremden Variante
 */
function checkVariant(s, name, out) {
  if (s.variantKey === undefined) return;
  const chosen = String(out[s.variantKey]);
  const own = Object.hasOwn(s.shape, chosen) ? chosen : 'no variant';
  for (const v of variantsOf(s)) {
    if (v !== chosen && Object.hasOwn(out, v)) requireForm(`${name} key`, v, false, `${own} (${s.variantKey} ${chosen})`);
  }
}

/** Feldarten, die eine Erweiterung von `datasets` tragen darf (das Widget zeichnet genau diese). */
const EXTENSION_KINDS = Object.freeze(['object', 'oneOf', 'number', 'columnRef']);

/**
 * Feldarten einer Erweiterung prüfen, rekursiv unter `object`.
 * @param {any} s @param {string} path
 */
function checkExtensionKinds(s, path) {
  if (!EXTENSION_KINDS.includes(s?.kind)) throw new Error(`invalid datasets extension kind ${s?.kind} at ${path}; allowed: ${EXTENSION_KINDS.join(', ')}`);
  if (s.kind === 'object') for (const [k, v] of Object.entries(s.shape)) checkExtensionKinds(v, `${path}.${k}`);
}

/**
 * Kalenderdatum `JJJJ-MM-TT` (echtes Datum). `empty`: auch `''` (kein Datum).
 * @param {{ empty?: boolean } & object} [opts] @returns {Readonly<object>}
 */
export const date = (opts) => spec('date', {}, opts);

/**
 * Uhrzeit `HH:MM` (00–23, 00–59). `step`: Raster in Minuten.
 * @param {{ step?: number } & object} [opts] @returns {Readonly<object>}
 */
export const time = (opts) => spec('time', {}, opts);

/**
 * Eine Phase irgendeines Zyklus (`core/cycles/cycles.js`); Vorgabe ist die
 * erste Phase des aktiven Zyklus (`context.cycle`).
 * @param {object} [opts] @returns {Readonly<object>}
 */
export const phase = (opts) => spec('phase', {}, opts);

/**
 * Spaltenarten eines Arbeitsblatts (Schlüssel von `COLUMN_TYPES` in
 * `core/datagrid/datagrid-utils.js`; ein Test hält beide gleich — das Model
 * bleibt frei von DOM-Importen).
 */
const COLUMN_KINDS = Object.freeze(['numeric', 'text', 'date', 'time', 'currency', 'percent', 'binary']);

/**
 * Bezug auf eine Spalte eines Arbeitsblatts `{ instanceId, sheetId?, columnId }`.
 * Geprüft wird nur die Form — ob Blatt und Spalte existieren, prüft das
 * Model nicht. `types` (bekannte Spaltenarten)/`minCount`/`maxCount` sagen, welche Spalten passen (Picker,
 * API-Client). Nullbar per Vorgabe, Vorgabewert `null`; in Listen
 * `columnRef({ nullable: false })`.
 * @param {{ types?: readonly string[], minCount?: number, maxCount?: number, nullable?: boolean } & object} [opts]
 * @returns {Readonly<object>}
 */
export const columnRef = ({ types, minCount = 0, maxCount, ...opts } = {}) => {
  if (types) {
    const unknown = types.filter((t) => !COLUMN_KINDS.includes(t));
    if (unknown.length > 0) throw new Error(`invalid types ${unknown.join(', ')}; allowed: ${COLUMN_KINDS.join(', ')}`);
  }
  return spec('columnRef',
    { types: types ? Object.freeze([...types]) : null, minCount, ...(maxCount !== undefined ? { maxCount } : {}) },
    { nullable: true, ...opts });
};

/**
 * Datensätze: Liste von Zeilen `{ <slot>: Spaltenbezug|null }` (jeder Slot ist nullbar:
 * eine neue Zeile beginnt mit `null` in allen Slots, `columnRef({ nullable: false })` wird abgelehnt), mindestens
 * eine Zeile, ohne `multi` genau eine. Slots sind `columnRef`-Beschreibungen,
 * dazu `required` (Zeile ohne diesen Slot ist unvollständig — bleibt aber
 * gültig) und `group` (Platzhalter „keine Gruppierung“, jeder Spaltentyp).
 * `colors`: CSS-Farben je Zeile. Geprüft wird nur die Form.
 * `extension`: optional ein `object({ … })`, dessen Schlüssel flach neben den
 * Slots in jeder Zeile stehen (Vorgabe je Schlüssel; zugelassen sind
 * `object` auch mit `variantKey`, `oneOf`, `number`, `columnRef`).
 * @param {Record<string, object>} slots
 * @param {{ multi?: boolean, colors?: readonly string[]|null, extension?: object } & object} [opts]
 * @returns {Readonly<object>}
 */
export const datasets = (slots, { multi = false, colors = null, extension, ...opts } = {}) => {
  for (const [k, slot] of Object.entries(slots)) {
    if (slot?.nullable === false) throw new Error(`invalid datasets slot ${k} nullable:false; allowed: nullable slots (a new row starts with null in every slot)`);
  }
  if (extension !== undefined) {
    if (extension?.kind !== 'object') throw new Error('invalid datasets extension; allowed: object({ … })');
    for (const [k, v] of Object.entries(extension.shape)) {
      if (Object.hasOwn(slots, k)) throw new Error(`invalid datasets extension key ${k}; allowed: names other than the slots`);
      if (v.optional === true) throw new Error(`invalid datasets extension key ${k} optional; allowed: required keys (every row carries every extension key)`);
      checkExtensionKinds(v, k);
    }
  }
  return spec('datasets', {
    slots: Object.freeze({ ...slots }), multi, colors: colors ? Object.freeze([...colors]) : null,
    ...(extension !== undefined ? { extension } : {}),
  }, opts);
};

/**
 * Eine neue Zeile einer Datensatzliste: `null` in jedem Slot, die Vorgabe in
 * jedem Erweiterungsschlüssel.
 * @param {any} s datasets-Spec @param {ModelContext} [context] @returns {Record<string, any>}
 */
export function emptyDatasetRow(s, context = DEFAULT_CONTEXT) {
  return {
    ...Object.fromEntries(Object.keys(s.slots).map((k) => [k, null])),
    ...Object.fromEntries(Object.entries(s.extension?.shape ?? {}).map(([k, v]) => [k, defaultOf(v, context, k)])),
  };
}

/**
 * Bild als Daten-URL (`data:image/<art>;base64,…`). Trägt die Merkmale
 * `omitOnRead` (`read()` liefert dort nur `{ $omitted: true, bytes }`) und
 * `apiWrite: false` (der API-Client schreibt das Feld nicht); beide lassen sich
 * über die Optionen überschreiben. Vorgabe `''`, mit `nullable` `null`.
 * @param {object} [opts] @returns {Readonly<object>}
 */
export const image = (opts) => spec('image', {}, { omitOnRead: true, apiWrite: false, ...opts });

/**
 * Text in der Markdown-Teilmenge `**fett**`, `*kursiv*`, `\n` als Zeilenumbruch,
 * `\` maskiert. `maxLength` zählt den Klartext ohne Markierungen. Vorgabe `''`,
 * mit `nullable` `null`.
 * @param {{ maxLength?: number } & object} [opts] @returns {Readonly<object>}
 */
export const richText = (opts) => spec('richText', {}, opts);

/**
 * Ein Zellwert: endliche Zahl, Text, Wahrheitswert oder `null` (`isCell`,
 * core/table-data.js). Vorgabe `null`.
 * @param {object} [opts] @returns {Readonly<object>}
 */
export const cell = (opts) => spec('cell', {}, opts);

/**
 * Ein Parameter, den das Kommando selbst prüft (eigene, festgeschriebene
 * Meldungen). Der Wert kommt unverändert an. Nur für Kommandoparameter:
 * in `fields`/`view` wirft `defineModel`, `fromAttr` lehnt ab. `type`: Typtext für `describe`
 * und die erzeugten Typen (Vorgabe `any`). Vorgabe `null`.
 * @param {{ type?: string } & object} [opts] @returns {Readonly<object>}
 */
export const unchecked = (opts) => spec('unchecked', {}, opts);

/**
 * Zellspeicher für große Arbeitsblätter (`TableData`). Vorgabe: leere Tabelle.
 * Geprüft wird vollständig: `rowCount` ganzzahlig ≥ 0, jede Spalte ein Array der
 * Länge `rowCount`, jede Zelle Zahl, Text, Wahrheitswert oder `null`; optional
 * `rowIds`, distinct non-empty row ids, one per row (repair drops a broken list). Trägt
 * `bulk: true, bulkKind: 'table'`.
 * @param {object} [opts] @returns {Readonly<object>}
 */
export const table = (opts) => spec('table', {}, { bulk: true, bulkKind: 'table', ...opts });

/**
 * Zähler `model.$tableRev` und `table.rev` erhöhen: Widgets zeichnen neu, wenn
 * sich `rev` seit dem letzten Zeichnen geändert hat. Genau einmal am Ende eines
 * Kommandos, das Zellen ändert.
 * @param {any} model @param {TableData} tbl @returns {void}
 */
export function markTableChanged(model, tbl) {
  tbl.rev += 1;
  model.$tableRev += 1;
  model.$contentWrites += 1;
}

/**
 * Eine Umkehrung für den Verlauf sammeln: `{ type, …params }` kommt in den
 * Sammler des laufenden Top-Level-Kommandos (geschachtelte Kommandos sammeln in
 * denselben). Der Beobachter bekommt die Liste als viertes Argument; Rückgängig
 * führt sie in umgekehrter Reihenfolge über `model.execute` aus.
 * @param {any} model das Model (Wurzel) @param {{ type: string, [k: string]: any }} cmd
 * @returns {void}
 * @throws {Error} außerhalb eines Kommandos oder ohne `type`
 */
export function recordInverse(model, cmd) {
  const inv = model?._inv;
  if (!Array.isArray(inv)) throw new Error('recordInverse outside a command');
  requireForm('inverse command', cmd, isPlainObject(cmd) && typeof cmd.type === 'string', 'an object with type and the command parameters');
  inv.push(cmd);
}

/**
 * `fn` mit offenem Umkehrsammler ausführen: alle Kommandos darin gelten als
 * geschachtelt (der Beobachter bekommt kein viertes Argument), ihre
 * Umkehrungen kommen in die gelieferte Liste (Ausführungsreihenfolge).
 * Wirft `fn`, steht in `into` (falls gegeben) das bis dahin Gesammelte: damit
 * lässt sich ein halb ausgeführter Schritt zurückrollen.
 * @param {any} model @param {() => void} fn @param {object[]} [into] Sammelliste (Vorgabe: neue)
 * @returns {object[]}
 */
export function collectInverses(model, fn, into = []) {
  const prev = model._inv;
  const inv = into;
  model._inv = inv;
  try {
    fn();
  } finally {
    model._inv = prev;
  }
  return inv;
}

/**
 * Verlaufsmodus eines Models setzen. `'inverse'`: jedes Kommando, das Inhalt
 * schreibt, muss eine Umkehrung sammeln, und Inhaltsfelder sind außerhalb eines
 * Kommandos nicht beschreibbar. `null`: keine Pflicht (Vorgabe).
 * @param {any} model @param {'inverse'|null} mode @returns {void}
 */
export function setHistoryMode(model, mode) {
  model._histMode = mode;
}

const IMAGE_DATA_URL = /^data:image\/[\w.+-]+;base64,/;

const COLUMN_REF_KEYS = Object.freeze(['instanceId', 'sheetId', 'columnId']);

/** @param {unknown} v @returns {boolean} */
function isColumnRef(v) {
  if (!isPlainObject(v)) return false;
  const r = /** @type {Record<string, unknown>} */ (v);
  const id = (x) => typeof x === 'string' && x !== '';
  return id(r.instanceId) && id(r.columnId) && (r.sheetId === undefined || id(r.sheetId))
    && Object.keys(r).every((k) => COLUMN_REF_KEYS.includes(k));
}

/** Alle Phasen aller Zyklen (ohne `data`/`extras`), ohne Doppel. */
export const ALL_PHASE_IDS = Object.freeze([...new Set(Object.keys(CYCLES).flatMap((c) => getPhaseIds(c)))]);

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Ein Kommando: Parameter, Rückgabetyp und Implementierung an einer Stelle.
 * `run` bekommt die geprüften Parameter als ein Objekt; `this` ist das
 * reaktive Model (bzw. das Viewmodel bei Viewmodel-Kommandos) — darum keine
 * Pfeilfunktion.
 *
 * `current(fixed)` liefert zu festen Argumenten die übrigen Parameter zum
 * aktuellen Stand (Startwerte eines Formulars). `confirm(args)` liefert
 * `null` oder `{ key, params? }` für eine Rückfrage; `key` ist relativ zu
 * `modules.<id>.`. Beide: `this` = Model, rein, nicht beobachtet, nur von
 * der Oberfläche ausgewertet.
 *
 * `historyStep: true` kennzeichnet ein Kommando, das einen Schritt des
 * Verlaufs ausführt (Rückgängig/Wiederholen): seine Umkehr-Kommandos sammeln
 * in einen eigenen Sammler, darum entfällt im Modus inverse die Prüfung
 * „Inhalt ohne Umkehrung“; der Beobachter bekommt eine leere Liste.
 *
 * `api: false` keeps the command off the api surface: it is for the
 * interface only (`core/api/api-schema.js`).
 *
 * `reads: true` opts a model command in to reading foreign instances: `run`
 * gets the reader (`Source`, as derivations take `src`) as its second
 * argument — from the caller of the model method (`model.cmd(args, src)`;
 * the instances service passes its reader), `null` when none was given.
 * Commands without the flag never get one.
 * @param {{ params?: Record<string, object>, returns?: object|null, run: (this: any, args: any, src?: any) => any,
 *   current?: (this: any, fixed: any) => object, confirm?: (this: any, args: any) => ({ key: string, params?: object }|null),
 *   historyStep?: boolean, api?: boolean, reads?: boolean }} def
 * @returns {Readonly<{ params: Record<string, object>, returns: object|null, run: (this: any, args: any, src?: any) => any,
 *   current?: Function, confirm?: Function, historyStep?: true, api?: false, reads?: true }>}
 */
export function command(def) {
  if (typeof def?.run !== 'function') throw new Error('command: run must be a function');
  for (const hook of ['current', 'confirm']) {
    if (def[hook] !== undefined && typeof def[hook] !== 'function') throw new Error(`command: ${hook} must be a function`);
  }
  for (const flag of ['historyStep', 'api', 'reads']) {
    if (def[flag] !== undefined && typeof def[flag] !== 'boolean') throw new Error(`command: ${flag} must be a boolean`);
  }
  rejectFill('command', def.params ?? {});
  return Object.freeze({
    params: Object.freeze({ ...(def.params ?? {}) }),
    returns: def.returns ?? null,
    run: def.run,
    ...(def.current ? { current: def.current } : {}),
    ...(def.confirm ? { confirm: def.confirm } : {}),
    ...(def.historyStep === true ? { historyStep: true } : {}),
    ...(def.api === false ? { api: false } : {}),
    ...(def.reads === true ? { reads: true } : {}),
  });
}

/**
 * Parameter names a command must not declare when its commands are replayed as
 * objects: `model.execute({ type, ...params })` takes `type` as the command name,
 * so a parameter of that name never reaches `run`. History mode inverse records
 * and replays every step this way (`recordInverse`, undo/redo).
 * @type {readonly string[]}
 */
export const RESERVED_COMMAND_PARAMS = Object.freeze(['type']);

/**
 * Command parameters of a schema whose names are reserved
 * (`RESERVED_COMMAND_PARAMS`), in declaration order.
 * @param {{ commands?: Record<string, { params: object }> }|null|undefined} schema `Model.schema`
 * @returns {{ command: string, param: string }[]} empty without schema or hits
 */
export function reservedCommandParams(schema) {
  const out = [];
  for (const [name, def] of Object.entries(schema?.commands ?? {})) {
    for (const param of Object.keys(def.params ?? {})) {
      if (RESERVED_COMMAND_PARAMS.includes(param)) out.push({ command: name, param });
    }
  }
  return out;
}

/**
 * Developer message for a reserved command parameter (`reservedCommandParams`),
 * shared by `createModule` and the build gate.
 * @param {{ command: string, param: string }} hit
 * @returns {string}
 */
export function reservedParamText({ command: name, param }) {
  return `command ${name}: parameter ${param} is reserved in history mode inverse (undo/redo replays { type: <command>, ...params } through execute) — rename it`;
}

// ─── Werte ──────────────────────────────────────────────────

/** @param {any} v @returns {boolean} ein schlichtes Objekt (auch hinter Alpines Proxy) */
export function isPlainObject(v) {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/**
 * Tiefe Kopie über Listen und Objekte. Kein `structuredClone`: das scheitert
 * an Alpines Proxy.
 * @param {any} v @returns {any}
 */
export function cloneJSON(v) {
  if (v instanceof TableData) return v.toJSON();
  if (Array.isArray(v)) return v.map(cloneJSON);
  if (v !== null && typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v)) out[k] = cloneJSON(v[k]);
    return out;
  }
  return v;
}

/**
 * Wie `cloneJSON`, aber eine `TableData` wird zu `{ rowCount, rev }` statt zur
 * vollen Kopie: billig genug als Beobachtungswert (`createModule` speichert damit entprellt).
 * @param {any} v @returns {any}
 */
export function cloneJSONWithoutTables(v) {
  if (v instanceof TableData) return { rowCount: v.rowCount, rev: v.rev };
  if (Array.isArray(v)) return v.map(cloneJSONWithoutTables);
  if (v !== null && typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v)) out[k] = cloneJSONWithoutTables(v[k]);
    return out;
  }
  return v;
}

/**
 * Number of cells in every `TableData` inside `v` (rows × columns, summed).
 * Walks only the structure around the tables, not their contents.
 * @param {any} v @returns {number}
 */
export function tableCellCount(v) {
  if (v instanceof TableData) return v.rowCount * v.columns.length;
  if (Array.isArray(v)) return v.reduce((n, x) => n + tableCellCount(x), 0);
  if (v !== null && typeof v === 'object') {
    let n = 0;
    for (const k of Object.keys(v)) n += tableCellCount(v[k]);
    return n;
  }
  return 0;
}

/**
 * Wie `model.toJSON()` ohne `_schema`, aber ohne Tabelleninhalt (siehe `cloneJSONWithoutTables`).
 * Liest die Felder über das übergebene Model, damit Alpines Reaktivität sie verfolgt.
 * @param {any} model @returns {Record<string, any>}
 */
export function jsonWithoutTables(model) {
  const { fields, view } = schemaOf(model);
  const out = {};
  for (const k of [...Object.keys(fields), ...Object.keys(view ?? {})]) out[k] = cloneJSONWithoutTables(model[k]);
  return out;
}

/**
 * Enthält die Spec (rekursiv über `list`, `record`, `map`, `object`) die Feldart `kind`?
 * @param {any} s @param {string} kind @returns {boolean}
 */
function containsKind(s, kind) {
  if (!s || typeof s !== 'object') return false;
  if (s.kind === kind) return true;
  switch (s.kind) {
    case 'list': return containsKind(s.item, kind);
    case 'record': case 'map': return containsKind(s.value, kind);
    case 'object': return Object.values(s.shape ?? {}).some((x) => containsKind(x, kind));
    default: return false;
  }
}

/**
 * Enthält das Schema (rekursiv über `list`, `record`, `map`, `object`) ein `table()`-Feld?
 * @param {{ fields?: Record<string, object>, view?: Record<string, object> }|null|undefined} schema
 * @returns {boolean}
 */
export function schemaHasTable(schema) {
  const walk = (s) => {
    if (!s || typeof s !== 'object') return false;
    switch (s.kind) {
      case 'table': return true;
      case 'list': return walk(s.item);
      case 'record': return walk(s.value);
      case 'map': return walk(s.key) || walk(s.value);
      case 'object': return Object.values(s.shape ?? {}).some(walk);
      default: return false;
    }
  };
  return [...Object.values(schema?.fields ?? {}), ...Object.values(schema?.view ?? {})].some(walk);
}

/**
 * Wertkopie für Rückschreibpfade (Verlauf, Invarianten-Rückfall): wie `cloneJSON`,
 * aber eine `TableData` wird zu einer neuen `TableData` statt zur schlichten Form.
 * @param {any} v @returns {any}
 */
export function copyValue(v) {
  if (v instanceof TableData) {
    const t = new TableData(v.rowCount, v.columns.map((c) => c.slice()), v.rowIds ? v.rowIds.slice() : null);
    t.rev = v.rev;
    return t;
  }
  if (Array.isArray(v)) return v.map(copyValue);
  if (v !== null && typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v)) out[k] = copyValue(v[k]);
    return out;
  }
  return v;
}

// ─── Kontext des Models ─────────────────────────────────────

/** @typedef {{ cycle: string, confidenceLevel: number, power: number }} ModelContext */

/** Der Kontext ohne gesetzte Fakten (reine Tests, alte Pfade); Prozentwerte wie die Einstellungen. */
export const DEFAULT_CONTEXT = Object.freeze({ cycle: DEFAULT_CYCLE, confidenceLevel: 95, power: 80 });
const CONTEXT_KEYS = ['cycle', 'confidenceLevel', 'power'];
/** Bereich der Prozentwerte im Kontext. */
const PERCENT = Object.freeze({ exclusiveMin: 0, exclusiveMax: 100 });

/**
 * Einen Kontext prüfen: nur bekannte Schlüssel, nur schlichte Werte.
 * `cycle` ist Pflicht; `confidenceLevel`/`power` fallen auf `DEFAULT_CONTEXT`.
 * @param {any} ctx @returns {Readonly<ModelContext>}
 * @throws {Error} unbekannter Schlüssel, fehlender Zyklus, unbekannter Zyklus, Prozentwert außerhalb (0, 100)
 */
export function checkContext(ctx) {
  requireForm('context', ctx, isPlainObject(ctx), 'an object with cycle');
  for (const k of Object.keys(ctx)) requireKnownId('context key', k, CONTEXT_KEYS);
  requireKeys('context', ctx, [{ name: 'cycle' }], 'key');
  requireEnum('context.cycle', ctx.cycle, Object.keys(CYCLES));
  const pct = (k) => {
    if (!Object.hasOwn(ctx, k)) return DEFAULT_CONTEXT[k];
    requireNumber(`context.${k}`, ctx[k], PERCENT);
    return ctx[k];
  };
  return Object.freeze({ cycle: ctx.cycle, confidenceLevel: pct('confidenceLevel'), power: pct('power') });
}

/**
 * Den Kontext eines Models setzen (beim Anlegen und bei jeder Änderung).
 * Nicht aufzählbar: weder in `Object.keys` noch in `toJSON`.
 * @param {object} model @param {ModelContext} ctx @returns {void}
 */
export function setModelContext(model, ctx) {
  const value = checkContext(ctx);
  // Zuweisen, sobald es das Feld gibt: über Alpines Proxy löst das Effekte aus.
  if (Object.hasOwn(model, '_ctx')) { model._ctx = value; return; }
  Object.defineProperty(model, '_ctx', { value, writable: true, configurable: true, enumerable: false });
}

/**
 * Der Kontext eines Models, sonst `DEFAULT_CONTEXT`.
 * @param {any} model @returns {ModelContext}
 */
export function contextOf(model) {
  return model?._ctx ?? DEFAULT_CONTEXT;
}

/**
 * Der Kontext des offenen Projekts aus dem State-Manager: Zyklus des
 * Projekts, Konfidenzniveau und Teststärke aus den Einstellungen. Ein
 * unbekannter Zyklus gilt als Vorgabezyklus; ein Prozentwert, der keine
 * endliche Zahl in (0, 100) ist, als Vorgabe (95 bzw. 80).
 * @param {{ getProjectCycle?: () => string, get?: (path: string) => any }|undefined|null} stateManager
 * @returns {ModelContext}
 */
export function activeContext(stateManager) {
  const cycle = stateManager?.getProjectCycle?.();
  const pct = (key) => {
    const v = stateManager?.get?.(`settings.${key}`);
    return typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 100 ? v : DEFAULT_CONTEXT[key];
  };
  return {
    cycle: typeof cycle === 'string' && Object.hasOwn(CYCLES, cycle) ? cycle : DEFAULT_CYCLE,
    confidenceLevel: pct('confidenceLevel'),
    power: pct('power'),
  };
}

/**
 * Der Vorgabewert eines Feldes, jedes Mal frisch. Ist `default` eine
 * Funktion, liefert sie den Wert aus dem Kontext; er wird gegen die Feldart
 * geprüft.
 * @param {object} s Feld-Spec
 * @param {ModelContext} [context] Kontext des Models (Zyklus für `phase`, Einstellungen für `default`-Funktionen)
 * @param {string} [name] Feldname für die Meldung
 * @param {object} [root] das entstehende Model, gegen das Pfade (`index`, `idOf`) einer `default`-Funktion geprüft werden
 * @returns {any}
 * @throws {Error} wenn eine `default`-Funktion einen ungültigen Wert liefert
 */
export function defaultOf(s, context = DEFAULT_CONTEXT, name = 'default', root = undefined) {
  if (Object.hasOwn(s, 'default')) {
    if (typeof s.default !== 'function') {
      const v = copyValue(s.default);
      return s.kind === 'table' ? checkTable(name, v) : v;
    }
    return checkValue(s, name, s.default(context), { context, root });
  }
  if (s.nullable) return null;
  switch (s.kind) {
    case 'text': case 'idOf': case 'date': case 'image': case 'richText': return '';
    case 'time': return '00:00';
    case 'phase': return getPhaseIds(context.cycle)[0];
    case 'columnRef': case 'cell': case 'unchecked': return null;
    case 'table': return TableData.empty();
    case 'datasets': return [emptyDatasetRow(s, context)];
    case 'number': case 'index': return 0;
    case 'boolean': return false;
    case 'oneOf': return s.values[0];
    case 'list': return [];
    case 'record': return Object.fromEntries(s.keys.map(k => [k, defaultOf(s.value, context, `${name}.${k}`, root)]));
    case 'map': return {};
    case 'object': {
      const out = Object.fromEntries(Object.entries(s.shape)
        .filter(([, v]) => v.optional !== true).map(([k, v]) => [k, defaultOf(v, context, `${name}.${k}`, root)]));
      const chosen = s.variantKey === undefined ? undefined : String(out[s.variantKey]);
      if (chosen !== undefined && variantsOf(s).includes(chosen)) out[chosen] = defaultOf(s.shape[chosen], context, `${name}.${chosen}`, root);
      return out;
    }
    default: throw new Error(`defineModel: unknown kind ${JSON.stringify(s.kind)}`);
  }
}

const PATH_TOKEN = /([A-Za-z_$][\w$]*)|\.([A-Za-z_$][\w$]*)|\[([A-Za-z_$][\w$]*)\]/y;

/**
 * Pfad wie `columns[sourceCol]` oder `events` in Schritte zerlegen. Das
 * erste Segment ist ein Feld; `.key` ein fester Schlüssel; `[name]` der Wert
 * des Parameters `name` (ersatzweise des Feldes `name`).
 * @param {string} path @returns {{ kind: 'field'|'key'|'ref', name: string }[]}
 */
export function parsePath(path) {
  /** @type {{ kind: 'field'|'key'|'ref', name: string }[]} */
  const out = [];
  PATH_TOKEN.lastIndex = 0;
  while (PATH_TOKEN.lastIndex < path.length) {
    const at = PATH_TOKEN.lastIndex;
    const m = PATH_TOKEN.exec(path);
    if (!m || (out.length === 0 && !m[1]) || (out.length > 0 && m[1])) {
      throw new Error(`defineModel: invalid path ${JSON.stringify(path)} at ${at}`);
    }
    out.push(m[1] ? { kind: 'field', name: m[1] } : m[2] ? { kind: 'key', name: m[2] } : { kind: 'ref', name: m[3] });
  }
  if (out.length === 0) throw new Error(`defineModel: empty path`);
  return out;
}

/** @param {string} path @param {{ root?: object, params?: object }} ctx @returns {any} */
function resolvePath(path, ctx) {
  const [first, ...rest] = parsePath(path);
  let node = ctx.root?.[first.name];
  for (const t of rest) {
    if (node === null || node === undefined) return undefined;
    const key = t.kind === 'key' ? t.name
      : (ctx.params && Object.hasOwn(ctx.params, t.name) ? ctx.params[t.name] : ctx.root?.[t.name]);
    node = node[key];
  }
  return node;
}

function describeCount(s) {
  const lo = s.minCount, hi = s.maxCount;
  if (lo !== undefined && hi !== undefined) return `a list of ${lo} to ${hi} entries`;
  return lo !== undefined ? `a list of at least ${lo} entries` : `a list of at most ${hi} entries`;
}

function bounds(s) {
  const out = {};
  for (const k of ['min', 'max', 'exclusiveMin', 'exclusiveMax', 'integer']) if (s[k] !== undefined) out[k] = s[k];
  return out;
}

/**
 * Einen Wert gegen seine Spec prüfen; liefert die normalisierte Kopie.
 * @param {object} s Feld-Spec
 * @param {string} name Name in der Meldung (`columns.suppliers[1]`)
 * @param {any} value
 * @param {{ root?: object, params?: object, context?: ModelContext }} [ctx] Wurzel für Pfade; Parameter eines Kommandos; Kontext des Models
 * @throws {Error} in der Vertragsform von `core/validate.js`
 * @returns {any}
 */
export function checkValue(s, name, value, ctx = {}) {
  if (s.nullable && value === null) return null;
  switch (s.kind) {
    case 'text': {
      const v = requireText(name, value);
      const out = s.trim === true ? v.trim() : v;
      if (s.nonEmpty === true) requireForm(name, value, out !== '', 'a non-empty text');
      if (s.format === 'color') requireForm(name, value, isCssColor(out), CSS_COLOR_FORMS);
      return out;
    }
    case 'number': return requireNumber(name, value, bounds(s));
    case 'boolean': return requireBoolean(name, value);
    case 'oneOf': return requireEnum(name, value, s.values, { numeric: s.values.some(v => typeof v === 'number') });
    case 'index': {
      const target = resolvePath(s.path, ctx);
      const existing = s.existing === true
        || (s.afterRemovalFrom !== undefined && target !== undefined && resolvePath(s.afterRemovalFrom, ctx) === target);
      requireIndex(name, value, Array.isArray(target) ? target.length : 0, { existing });
      return value;
    }
    case 'idOf': {
      const target = resolvePath(s.path, ctx);
      requireKnownId(name, value, Array.isArray(target) ? target.map(e => e?.[s.key]) : []);
      return value;
    }
    case 'list':
      requireForm(name, value, Array.isArray(value), 'a list');
      if (s.minCount !== undefined) requireForm(name, value, value.length >= s.minCount, describeCount(s));
      if (s.maxCount !== undefined) requireForm(name, value, value.length <= s.maxCount, describeCount(s));
      return normalList(s, value.map((v, i) => checkValue(s.item, `${name}[${i}]`, v, ctx)));
    case 'record': {
      requireForm(name, value, isPlainObject(value), `an object with keys ${s.keys.join(', ')}`);
      for (const k of Object.keys(value)) requireKnownId(`${name} key`, k, s.keys);
      requireKeys(name, value, s.keys.map(k => ({ name: k })), 'key');
      return Object.fromEntries(s.keys.map(k => [k, checkValue(s.value, `${name}.${k}`, value[k], ctx)]));
    }
    case 'map': {
      requireForm(name, value, isPlainObject(value), 'an object');
      const out = {};
      for (const [k, v] of Object.entries(value)) {
        checkMapKey(s, name, k, ctx);
        out[k] = checkValue(s.value, `${name}[${k}]`, v, ctx);
      }
      return out;
    }
    case 'object': {
      const keys = Object.keys(s.shape);
      requireForm(name, value, isPlainObject(value), `an object with keys ${keys.join(', ')}`);
      for (const k of Object.keys(value)) requireKnownId(`${name} key`, k, keys);
      requireKeys(name, value, keys.map(k => ({ name: k, optional: mayBeMissing(s.shape[k]) })), 'key');
      value = withFilledKeys(s, name, value, ctx);
      const out = {};
      if (s.variantKey !== undefined) {
        checkValue(s.shape[s.variantKey], `${name}.${s.variantKey}`, value[s.variantKey], ctx);
        checkVariant(s, name, value);
      }
      for (const k of keys) if (Object.hasOwn(value, k)) out[k] = checkValue(s.shape[k], `${name}.${k}`, value[k], ctx);
      if (s.check !== undefined) requireForm(name, value, s.check.test(out) === true, s.check.allowed);
      return out;
    }
    case 'date': {
      const v = requireText(name, value);
      if (v === '' && s.empty === true) return v;
      return requireForm(name, value, isIsoDate(v), 'a date YYYY-MM-DD');
    }
    case 'time': {
      const v = requireText(name, value);
      const m = TIME.exec(v);
      const onGrid = m !== null && (s.step === undefined || (Number(m[1]) * 60 + Number(m[2])) % s.step === 0);
      return requireForm(name, value, onGrid, s.step === undefined ? 'a time HH:MM' : `a time HH:MM on a ${s.step}-minute grid`);
    }
    case 'phase': return requireEnum(name, value, ALL_PHASE_IDS);
    case 'image': {
      const v = requireText(name, value);
      return requireForm(name, value, IMAGE_DATA_URL.test(v), 'an image data URL data:image/<type>;base64,…');
    }
    case 'richText': {
      const v = requireText(name, value);
      if (s.maxLength !== undefined) {
        requireForm(name, value, plainLength(v) <= s.maxLength, `a text of at most ${s.maxLength} plain characters (without ** and * marks)`);
      }
      return v;
    }
    case 'table': return checkTable(name, value);
    case 'cell': return requireForm(name, value, isCell(value), 'a number, text, true/false or null');
    case 'unchecked': return value;
    case 'columnRef': {
      requireForm(name, value, isColumnRef(value), 'a column reference { instanceId, sheetId?, columnId }');
      return {
        instanceId: value.instanceId,
        ...(value.sheetId !== undefined ? { sheetId: value.sheetId } : {}),
        columnId: value.columnId,
      };
    }
    case 'datasets': {
      const slotNames = Object.keys(s.slots);
      const ext = s.extension?.shape ?? {};
      const allowed = [...slotNames, ...Object.keys(ext)];
      requireForm(name, value, Array.isArray(value), 'a list of rows');
      requireForm(name, value, value.length >= 1, 'at least one row');
      if (!s.multi) requireForm(name, value, value.length === 1, 'exactly one row');
      return value.map((row, i) => {
        const at = `${name}[${i}]`;
        requireForm(at, row, isPlainObject(row), `an object with keys ${allowed.join(', ')}`);
        for (const k of Object.keys(row)) if (k !== 'id') requireKnownId(`${at} key`, k, allowed);
        const out = Object.fromEntries(slotNames.map((k) => [k,
          row[k] === null || row[k] === undefined ? null : checkValue(s.slots[k], `${at}.${k}`, row[k], ctx)]));
        for (const [k, v] of Object.entries(ext)) {
          out[k] = row[k] === undefined ? defaultOf(v, ctx.context, `${at}.${k}`) : checkValue(v, `${at}.${k}`, row[k], ctx);
        }
        if (row.id !== undefined) {
          requireForm(`${at}.id`, row.id, typeof row.id === 'string' && row.id !== '', 'non-empty text');
          out.id = row.id;
        }
        return out;
      });
    }
    default: throw new Error(`defineModel: unknown kind ${JSON.stringify(s.kind)}`);
  }
}

/**
 * Den Schlüssel eines Map-Eintrags prüfen. Zahlschlüssel werden als Zahl
 * geprüft, aber als Text gespeichert; `__proto__` ist nie ein Schlüssel.
 * @param {object} s Map-Spec @param {string} name Name der Map in der Meldung
 * @param {string} key @param {object} [ctx]
 * @throws {Error} in der Vertragsform von `core/validate.js`
 * @returns {void}
 */
export function checkMapKey(s, name, key, ctx = {}) {
  requireForm(`${name} key`, key, key !== '__proto__', 'a key other than __proto__');
  if (s.key.kind === 'number') checkValue(s.key, `${name} key`, String(Number(key)) === key ? Number(key) : NaN, ctx);
  else if (s.key.kind === 'idOf') {
    // Schlüssel sind Text: eine Zahl-id passt über ihren Text.
    const target = resolvePath(s.key.path, ctx);
    requireKnownId(`${name} key`, key, Array.isArray(target) ? target.map(e => String(e?.[s.key.key])) : []);
  } else checkValue(s.key, `${name} key`, key, ctx);
}

/**
 * Normalform einer Liste mit `unique`/`sorted`: ohne Doppelte, Zahlen numerisch, Text per `localeCompare`.
 * @param {object} s Listen-Spec @param {any[]} items @returns {any[]}
 */
function normalList(s, items) {
  let out = s.unique === true ? [...new Set(items)] : items;
  if (s.sorted === true) {
    out = [...out].sort((a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b))));
  }
  return out;
}

/**
 * Reparatur eines gespeicherten Werts: in Listen, Maps und Objekten entfällt nur
 * der ungültige Eintrag (bei Objekten das umschließende Element), alles andere
 * wird strikt geprüft. Below an object with `repairKeys: true` (chart settings,
 * `edits()`), an invalid optional key goes alone and its valid siblings stay;
 * an invalid required key still drops the enclosing element.
 * @param {object} s @param {string} name @param {any} value @param {object} ctx
 * @param {(err: Error) => void} dropped wird mit dem ersten verworfenen Eintragsfehler gerufen
 * @param {boolean} [keyWise] inside a `repairKeys` object
 * @returns {any}
 */
function repairValue(s, name, value, ctx, dropped, keyWise = false) {
  if (s.nullable && value === null) return null;
  switch (s.kind) {
    case 'list': {
      if (!Array.isArray(value)) return checkValue(s, name, value, ctx);
      const kept = [];
      value.forEach((v, i) => {
        try { kept.push(repairValue(s.item, `${name}[${i}]`, v, ctx, dropped, keyWise)); } catch (err) { dropped(err); }
      });
      return normalList(s, kept);
    }
    case 'map': {
      if (!isPlainObject(value)) return checkValue(s, name, value, ctx);
      const out = {};
      for (const [k, v] of Object.entries(value)) {
        try {
          checkMapKey(s, name, k, ctx);
          out[k] = repairValue(s.value, `${name}[${k}]`, v, ctx, dropped, keyWise);
        } catch (err) { dropped(err); }
      }
      return out;
    }
    case 'object': {
      const keys = Object.keys(s.shape);
      if (!isPlainObject(value)) return checkValue(s, name, value, ctx);
      const byKey = keyWise || s.repairKeys === true;
      for (const k of Object.keys(value)) {
        if (keys.includes(k)) continue;
        if (!byKey) requireKnownId(`${name} key`, k, keys);
        try { requireKnownId(`${name} key`, k, keys); } catch (err) { dropped(err); }
      }
      requireKeys(name, value, keys.map(k => ({ name: k, optional: mayBeMissing(s.shape[k]) })), 'key');
      value = withFilledKeys(s, name, value, ctx);
      if (s.variantKey !== undefined) {
        checkValue(s.shape[s.variantKey], `${name}.${s.variantKey}`, value[s.variantKey], ctx);
        checkVariant(s, name, value);
      }
      const out = {};
      for (const k of keys) {
        if (!Object.hasOwn(value, k)) continue;
        if (!byKey || s.shape[k].optional !== true) { out[k] = repairValue(s.shape[k], `${name}.${k}`, value[k], ctx, dropped, byKey); continue; }
        try { out[k] = repairValue(s.shape[k], `${name}.${k}`, value[k], ctx, dropped, byKey); } catch (err) { dropped(err); }
      }
      if (s.check !== undefined) requireForm(name, value, s.check.test(out) === true, s.check.allowed);
      return out;
    }
    case 'table': return isPlainObject(value) ? checkTable(name, repairTable(value)) : checkValue(s, name, value, ctx);
    default: return checkValue(s, name, value, ctx);
  }
}

/**
 * Die schlichte Form `{ rowCount, columns }` heilen: ungültige Zellen werden
 * `null`, kurze Spalten aufgefüllt, lange gekürzt. Ungültige Form bleibt, die
 * Prüfung wirft danach.
 * @param {any} v @returns {any}
 */
function repairTable(v) {
  if (!Number.isInteger(v.rowCount) || v.rowCount < 0 || !Array.isArray(v.columns) || !v.columns.every(Array.isArray)) return v;
  const n = v.rowCount;
  const columns = v.columns.map((col) => {
    const out = new Array(n);
    for (let r = 0; r < n; r++) out[r] = r < col.length && isCell(col[r]) ? col[r] : null;
    return out;
  });
  // A broken id list is dropped, never filled with new ids: the rows fall back to position.
  return validRowIds(v.rowIds, n) ? { rowCount: n, columns, rowIds: v.rowIds } : { rowCount: n, columns };
}

/**
 * Are these row ids usable: `null`/absent, or distinct non-empty texts, one per row?
 * @param {unknown} ids @param {number} rowCount @returns {boolean}
 */
function validRowIds(ids, rowCount) {
  if (ids === undefined || ids === null) return true;
  if (!Array.isArray(ids) || ids.length !== rowCount) return false;
  const seen = new Set();
  for (const id of ids) {
    if (typeof id !== 'string' || id === '' || seen.has(id)) return false;
    seen.add(id);
  }
  return true;
}

/**
 * `table`-Wert prüfen (O(n)): eine `TableData` bleibt dieselbe Instanz, die
 * schlichte Form wird zur `TableData` mit kopierten Spaltenarrays. Die Kopie
 * hält den gespeicherten Stand frei von Schreibzugriffen: `getModuleState`
 * gibt den Cache selbst heraus, und Tabellenkommandos schreiben die Zellen an
 * Ort und Stelle (bei 100 000 × 20 Zellen rund 10–15 ms je Laden, ein
 * `structuredClone` je Lesen kostete rund 70 ms).
 * @param {string} name @param {any} value @returns {TableData}
 * @throws {Error} bei ungültiger Form oder Zelle (`<name>.columns[c][r]: invalid cell`)
 */
function checkTable(name, value) {
  const isTable = value instanceof TableData;
  requireForm(name, value, isTable || (isPlainObject(value) && Array.isArray(value.columns)),
    'a table { rowCount, columns }');
  const { rowCount, columns } = value;
  requireForm(name, value, Number.isInteger(rowCount) && rowCount >= 0, 'a table with an integer rowCount >= 0');
  columns.forEach((col, c) => {
    requireForm(`${name}.columns[${c}]`, col, Array.isArray(col) && col.length === rowCount,
      `an array of ${rowCount} cells`);
    for (let r = 0; r < rowCount; r++) {
      if (!isCell(col[r])) {
        throw Object.assign(new Error(`${name}.columns[${c}][${r}]: invalid cell`), { param: String(name).split(/[.[\s]/, 1)[0] });
      }
    }
  });
  requireForm(`${name}.rowIds`, value.rowIds, validRowIds(value.rowIds, rowCount),
    `null or ${rowCount} distinct non-empty row ids`);
  if (isTable) return value;
  return new TableData(rowCount, columns.map((col) => col.slice()), Array.isArray(value.rowIds) ? value.rowIds.slice() : null);
}

/**
 * Liest die Spec (irgendwo im Baum) einen Pfad, also `index` oder `idOf`?
 * @param {object} s @returns {boolean}
 */
function usesPath(s) {
  switch (s.kind) {
    case 'index': case 'idOf': return true;
    case 'list': return usesPath(s.item);
    case 'record': return usesPath(s.value);
    case 'map': return usesPath(s.key) || usesPath(s.value);
    case 'object': return Object.values(s.shape).some(usesPath);
    default: return false;
  }
}

/** @param {string|number} v @returns {string} */
const literal = (v) => (typeof v === 'string' ? `'${v.replace(/[\\']/g, '\\$&')}'` : String(v));

/**
 * Der Typ einer Spec als Text in JSDoc-/TypeScript-Schreibweise — für
 * `describe` und für die erzeugten Typen.
 * @param {object} s @param {string} [tableName] Typname für `table()` (Vorgabe `table`)
 * @returns {string}
 */
export function describeType(s, tableName = 'table') {
  let t;
  switch (s.kind) {
    case 'text': case 'idOf': case 'date': case 'time': case 'phase': case 'image': case 'richText': t = 'string'; break;
    case 'number': case 'index': t = 'number'; break;
    case 'boolean': t = 'boolean'; break;
    case 'oneOf': t = s.values.map(literal).join('|'); break;
    case 'list': { const item = describeType(s.item, tableName); t = item.includes('|') ? `Array<${item}>` : `${item}[]`; break; }
    case 'record': t = `Record<${s.keys.map(literal).join('|')}, ${describeType(s.value, tableName)}>`; break;
    case 'map': t = `Record<string, ${describeType(s.value, tableName)}>`; break;
    case 'object': t = s.variantKey === undefined ? describeShape(Object.entries(s.shape), tableName) : describeVariants(s, tableName); break;
    case 'table': t = tableName; break;
    case 'cell': t = 'number|string|boolean|null'; break;
    case 'unchecked': t = s.type ?? 'any'; break;
    case 'columnRef': t = '{ instanceId: string, sheetId?: string, columnId: string }'; break;
    case 'datasets': t = `Array<{ ${[...Object.entries(s.slots), ...Object.entries(s.extension?.shape ?? {})]
      .map(([k, v]) => `${k}: ${describeType(v, tableName)}`).concat('id?: string').join(', ')} }>`; break;
    default: throw new Error(`defineModel: unknown kind ${JSON.stringify(s.kind)}`);
  }
  return s.nullable ? `${t}|null` : t;
}

/**
 * Eine feste Form als Objekttyp (`{ a: …, b?: … }`).
 * @param {[string, any][]} entries @param {string} tableName @returns {string}
 */
function describeShape(entries, tableName) {
  return `{ ${entries.map(([k, v]) => `${k}${v.optional ? '?' : ''}: ${describeType(v, tableName)}`).join(', ')} }`;
}

/**
 * Ein `object` mit `variantKey` als Union: je Wert die festen Schlüssel, der
 * Wert als Literal und, falls vorhanden, seine Variante.
 * @param {any} s @param {string} tableName @returns {string}
 */
function describeVariants(s, tableName) {
  const vk = s.variantKey;
  const variants = variantsOf(s);
  const fixed = Object.entries(s.shape).filter(([k]) => k !== vk && !variants.includes(k));
  return s.shape[vk].values.map((v) => {
    /** @type {[string, any][]} */
    const own = variants.includes(String(v)) ? [[String(v), s.shape[v]]] : [];
    const rest = describeShape([...fixed, ...own], tableName);
    return rest === '{  }' ? `{ ${vk}: ${literal(v)} }` : `{ ${vk}: ${literal(v)}, ${rest.slice(2)}`;
  }).join('|');
}

/**
 * Spaltenbezüge umhängen: in allen `columnRef`-Werten des Schemas (auch in
 * `list`, `object`, `record`, `map`) wird `instanceId === from` durch `to` ersetzt.
 * Liefert eine flache Kopie; Werte, die nicht zur Spec passen, bleiben stehen.
 * @param {Function} Model Klasse aus `defineModel`
 * @param {Record<string, any>} data gespeicherter oder geladener Zustand
 * @param {string} from @param {string} to
 * @returns {Record<string, any>}
 */
export function rewriteColumnRefs(Model, data, from, to) {
  const schema = schemaOf(Model);
  if (!schema || !isPlainObject(data)) return data;
  /** @param {any} s @param {any} v @returns {any} */
  const walk = (s, v) => {
    if (v === null || v === undefined) return v;
    switch (s.kind) {
      case 'columnRef': return isPlainObject(v) && v.instanceId === from ? { ...v, instanceId: to } : v;
      case 'datasets': return Array.isArray(v) ? v.map((row) => (isPlainObject(row)
        ? Object.fromEntries(Object.entries(row).map(([k, r]) => {
          const sub = s.slots[k] ?? s.extension?.shape?.[k];
          return [k, sub ? walk(sub, r) : r];
        })) : row)) : v;
      case 'list': return Array.isArray(v) ? v.map((x) => walk(s.item, x)) : v;
      case 'record': return isPlainObject(v)
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(s.value, x)])) : v;
      case 'map': return isPlainObject(v)
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(s.value, x)])) : v;
      case 'object': return isPlainObject(v)
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, s.shape[k] ? walk(s.shape[k], x) : x])) : v;
      default: return v;
    }
  };
  const out = { ...data };
  for (const [k, s] of Object.entries({ ...schema.fields, ...schema.view })) {
    if (Object.hasOwn(out, k)) out[k] = walk(s, out[k]);
  }
  return out;
}

// ─── Kommandos ──────────────────────────────────────────────

/**
 * Die Parameter eines Kommandos prüfen, in Erklärungsreihenfolge — ein
 * Pfad wie `columns[sourceCol]` sieht so den schon geprüften `sourceCol`.
 * Auch für die Parameter asynchroner Abläufe (`core/async-task.js`).
 * @param {string} name @param {Record<string, object>} params @param {any} cmd @param {object} root
 * @returns {object} die geprüften Parameter
 */
export function checkParams(name, params, cmd, root) {
  const names = Object.keys(params);
  const given = cmd === undefined ? {} : cmd;
  requireForm(name, given, isPlainObject(given), names.length ? `an object with ${names.join(', ')}` : 'an empty object');
  for (const k of Object.keys(given)) {
    try { requireKnownId(`${name} param`, k, names); } catch (err) { err.param = k; throw err; }
  }
  requireKeys(name, given, names.map(n => ({ name: n, optional: params[n].optional === true })));
  const args = {};
  for (const n of names) {
    if (!Object.hasOwn(given, n)) continue;
    args[n] = checkValue(params[n], n, given[n], { root, params: args, context: contextOf(root) });
  }
  return args;
}

/**
 * Der Fehler einer verletzten Invariante, in der Vertragsform von `validate.js`.
 * @param {string} field @param {any} value @param {string} name
 * @returns {Error} mit `param` und `invariant`
 */
function invariantError(field, value, name) {
  try {
    requireForm(field, value, false, `a value that keeps ${name}`);
  } catch (err) {
    err.invariant = name;
    return err;
  }
  return new Error('unreachable');
}

/**
 * Den Namen der ersten verletzten Invariante aus `names`, sonst `null`.
 * @param {object} model @param {Record<string, { readonly fields: readonly string[], test: Function }>} invariants @param {string[]} names
 * @returns {string|null}
 */
function brokenInvariant(model, invariants, names) {
  for (const n of names) if (!invariants[n].test.call(model, model)) return n;
  return null;
}

/**
 * Die Namen der Invarianten, die beim Schreiben gelten (ohne `onLoad`).
 * @param {Record<string, { onLoad?: boolean }>|undefined} invariants @returns {string[]}
 */
function liveInvariants(invariants) {
  return invariants ? Object.keys(invariants).filter((n) => !invariants[n].onLoad) : [];
}

/**
 * `fn` mit ausgesetzten Invarianten ausführen und danach die betroffenen
 * prüfen; bei Verletzung die genannten Felder auf den Stand davor setzen.
 * Im Modus `inverse` (mit offenem Sammler `inv`) ohne Abzug: siehe
 * `withInverseInvariants`. Invarianten mit `onLoad` gelten nur beim Laden.
 * @param {object} root das Model @param {() => any} fn
 * @param {object[]|null} [inv] Umkehrsammler des laufenden Kommandos @param {number} [inv0] seine Länge vor `fn`
 * @returns {any}
 */
function withInvariants(root, fn, inv = null, inv0 = 0) {
  const invariants = schemaOf(root)?.invariants;
  const names = liveInvariants(invariants);
  if (names.length === 0) return fn();
  if (root._histMode === 'inverse' && Array.isArray(inv)) return withInverseInvariants(root, fn, invariants, names, inv, inv0);
  const watched = [...new Set(names.flatMap((n) => invariants[n].fields))];
  const before = Object.fromEntries(watched.map((f) => [f, copyValue(root._v[f])]));
  root._run = (root._run ?? 0) + 1;
  let result;
  try {
    result = fn();
  } finally {
    root._run -= 1;
  }
  if (root._run > 0) return result;
  const changed = new Set(watched.filter((f) => JSON.stringify(root._v[f]) !== JSON.stringify(before[f])));
  const affected = names.filter((n) => invariants[n].fields.some((f) => changed.has(f)));
  const broken = brokenInvariant(root, invariants, affected);
  if (broken !== null) {
    const field = invariants[broken].fields[0];
    const err = invariantError(field, root._v[field], broken);
    for (const f of watched) root._v[f] = before[f];
    throw err;
  }
  return result;
}

/**
 * Modus `inverse`: kein Abzug der Inhaltsfelder (eine `TableData` würde je
 * Kommando kopiert). Nach `fn` werden alle Invarianten ohne `onLoad` geprüft;
 * bei Verletzung laufen die in diesem Aufruf gesammelten Umkehrungen rückwärts
 * (ohne Meldung, ohne Sammeln), die Ansichtsfelder (klein) bekommen ihren
 * Stand von vorher, dann wird geworfen.
 * @param {any} root @param {() => any} fn @param {Record<string, any>} invariants
 * @param {string[]} names @param {object[]} inv @param {number} inv0
 * @returns {any}
 */
function withInverseInvariants(root, fn, invariants, names, inv, inv0) {
  const { view } = schemaOf(root);
  const viewBefore = Object.fromEntries(Object.keys(view ?? {}).map((f) => [f, copyValue(root._v[f])]));
  root._run = (root._run ?? 0) + 1;
  let result;
  try {
    result = fn();
  } finally {
    root._run -= 1;
  }
  if (root._run > 0) return result;
  const broken = brokenInvariant(root, invariants, names);
  if (broken === null) return result;
  const field = invariants[broken].fields[0];
  const err = invariantError(field, root._v[field], broken);
  const undo = inv.slice(inv0).reverse();
  // Die Rückrollung ist kein Kommando des Nutzers: der Beobachter sieht sie nicht.
  const observed = Object.hasOwn(root, '_obs');
  const obs = root._obs;
  if (observed) root._obs = null;
  root._run += 1;
  try {
    collectInverses(root, () => { for (const cmd of undo) root.execute(cmd); });
  } finally {
    root._run -= 1;
    if (observed) root._obs = obs;
  }
  for (const [f, v] of Object.entries(viewBefore)) root._v[f] = v;
  throw err;
}

/**
 * `fn` ausführen, das in das Inhalts- oder Ansichtsfeld `rootField` schreibt (etwa ein
 * Eintragsfeld per `x-field`), und danach die Invarianten prüfen, die dieses Feld nennen.
 * Bei Verletzung wird der Wert des Feldes von vorher wiederhergestellt und `invariantError`
 * geworfen (`param`, `invariant`). Innerhalb eines Kommandos prüft das Kommando selbst.
 * @param {object} model das Model @param {string} rootField Name des Wurzelfelds @param {() => any} fn
 * @param {() => void} [undo] takes back what `fn` wrote; without it the whole root field is replaced by a copy
 * @returns {any}
 */
export function checkInvariantsAfter(model, rootField, fn, undo) {
  if (Object.hasOwn(schemaOf(model)?.fields ?? {}, rootField)) requireWritable(model);
  const invariants = schemaOf(model)?.invariants;
  const names = liveInvariants(invariants).filter((n) => invariants[n].fields.includes(rootField));
  if (names.length === 0 || (model._run ?? 0) > 0) return fn();
  const before = undo ? null : copyValue(model._v[rootField]);
  const restore = undo ?? (() => { model._v[rootField] = before; });
  let result;
  try {
    result = fn();
  } catch (err) {
    restore();
    throw err;
  }
  const broken = brokenInvariant(model, invariants, names);
  if (broken !== null) {
    const err = invariantError(rootField, model._v[rootField], broken);
    restore();
    throw err;
  }
  return result;
}

/**
 * Ein Kommando prüfen, ausführen, melden. Der einzige Weg zu `run`.
 * @param {string} name Kommandoname
 * @param {{ params: object, run: Function, historyStep?: true, reads?: true }} def aus `command()`
 * @param {object} self `this` für `run` (Model oder Viewmodel)
 * @param {object} root das Model: Wurzel der Pfade, Träger des Beobachters
 * @param {any} [cmd] die Parameter als ein Objekt
 * @param {any} [src] reader of foreign instances; reaches `run` only for a command declared `reads: true`
 * @returns {any} das Ergebnis von `run`
 * @throws {Error} `command <name> changed content without recordInverse` im
 *   Verlauf mit Umkehrung. Die Prüfung läuft nach `run`: die Schreibzugriffe
 *   sind dann schon geschehen und bleiben im Model. Das ist ein Programmierfehler
 *   des Kommandos, keine Ablehnung einer Eingabe.
 */
export function runCommand(name, def, self, root, cmd, src = null) {
  // Ein Viewmodel-Kommando schreibt über Setter und Kommandos des Models: die prüfen selbst.
  const reason = self === root ? readOnlyReason(root) : null;
  if (reason !== null) return runReadOnly(name, def, root, cmd, reason, src);
  const args = checkParams(name, def.params, cmd, root);
  // Umkehrsammler: das Top-Level-Kommando öffnet ihn, geschachtelte hängen an.
  const outer = root ? root._inv : null;
  const top = root != null && !Array.isArray(outer);
  const inv = top ? [] : outer;
  const writes0 = root?.$contentWrites ?? 0;
  const inv0 = inv ? inv.length : 0;
  if (top) root._inv = inv;
  let result;
  try {
    result = withInvariants(root, () => {
      const r = def.reads === true ? def.run.call(self, args, src ?? null) : def.run.call(self, args);
      if (r && typeof r.then === 'function') {
        if (typeof r.catch === 'function') r.catch(() => {});
        throw new Error(`command ${name}: run must be synchronous — use asyncTask`);
      }
      return r;
    }, inv, inv0);
  } catch (err) {
    // Kommandos sind alles oder nichts: ein gescheitertes hat nichts geändert, seine Umkehrungen gelten nicht.
    if (inv) inv.length = inv0;
    throw err;
  } finally {
    if (top) root._inv = null;
  }
  // Ein Verlaufsschritt (`historyStep`) sammelt seine Umkehrungen selbst (collectInverses).
  if (root?._histMode === 'inverse' && def.historyStep !== true && root.$contentWrites > writes0 && inv.length === inv0) {
    throw new Error(`command ${name} changed content without recordInverse`);
  }
  const observer = root?._obs;
  if (typeof observer === 'function') observer(name, cloneJSON(args), result, top ? inv : null, root.$contentWrites - writes0);
  return result;
}

/**
 * A command on a model whose content is read-only: it runs on a copy. If it
 * changed content, nothing is taken over; otherwise (folding, sorting, a tab)
 * its view fields are. A copy, not a rollback: writing and restoring the live
 * model would trigger its watchers.
 * @param {string} name @param {any} def @param {any} root the live model @param {any} cmd
 * @param {string} reason
 * @param {any} [src] reader of foreign instances (see `runCommand`)
 * @returns {any}
 * @throws {Error} `readOnlyError` if the command changed content
 */
function runReadOnly(name, def, root, cmd, reason, src = null) {
  const { fields, view } = schemaOf(root);
  const trial = new root.constructor(contextOf(root));
  for (const k of [...Object.keys(fields), ...Object.keys(view)]) trial._v[k] = copyValue(root._v[k]);
  trial._histMode = root._histMode;
  const reports = [];
  setCommandObserver(trial, (...report) => { reports.push(report); });
  const result = runCommand(name, def, trial, trial, cmd, src);
  const json = (/** @type {any} */ m, /** @type {string} */ k) => JSON.stringify(cloneJSONWithoutTables(m._v[k]));
  const changed = (/** @type {string} */ k) => json(trial, k) !== json(root, k);
  if (Object.keys(fields).some(changed)) throw readOnlyError(reason);
  for (const k of Object.keys(view)) if (changed(k)) root._v[k] = trial._v[k];
  // No inverses: nothing happened that undo could take back.
  for (const [command, args, value] of reports) root._obs?.(command, args, value, null);
  return result;
}

/**
 * Die Kommando-Definition zu einem Namen aus dem Schema des Models.
 * @param {object} model Model oder Model-Klasse @param {string} name Kommandoname
 * @returns {any} die Definition aus `command()`
 * @throws {Error} unbekanntes Kommando
 */
export function commandDefOf(model, name) {
  const commands = schemaOf(model)?.commands ?? {};
  requireKnownId('command', name, Object.keys(commands));
  return commands[name];
}

/**
 * Die übrigen Parameter eines Kommandos zum aktuellen Stand (`current` der
 * Kommando-Definition), sonst `{}`.
 * @param {object} model @param {string} name Kommandoname @param {object} fixed feste Argumente
 * @returns {object}
 * @throws {Error} unbekanntes Kommando; Rückgabeschlüssel, der kein Parameter ist
 */
export function currentOf(model, name, fixed) {
  const def = commandDefOf(model, name);
  if (!def.current) return {};
  const out = def.current.call(model, fixed) ?? {};
  const names = Object.keys(def.params);
  for (const k of Object.keys(out)) requireKnownId(`${name} current key`, k, names);
  return out;
}

/**
 * Die Rückfrage eines Kommandos zu diesen Argumenten: erst prüfen (ungültige
 * Argumente werfen, bevor gefragt wird), dann `confirm`.
 * @param {object} model @param {string} name Kommandoname @param {object} args
 * @returns {{ key: string, params?: object }|null}
 * @throws {Error} unbekanntes Kommando oder ungültige Argumente
 */
export function confirmOf(model, name, args) {
  const def = commandDefOf(model, name);
  const checked = checkParams(name, def.params, args, model);
  return def.confirm ? (def.confirm.call(model, checked) ?? null) : null;
}

/**
 * Den Beobachter eines Models setzen (`createModule` macht daraus
 * `command:executed` auf dem Event-Bus — das Model kennt den Bus nicht).
 * Nicht aufzählbar: weder in `Object.keys`, noch in `Object.assign`, noch in `toJSON`.
 * `inverses`: die gesammelten Umkehrungen des Top-Level-Kommandos (Ausführungsreihenfolge),
 * `null` bei geschachtelten Kommandos und in einem offenen Sammler (`collectInverses`).
 * `writes`: how often the command wrote content, nested commands included.
 * @param {object} model @param {(command: string, args: object, result: any, inverses: object[]|null, writes?: number) => void} fn
 * @returns {void}
 */
export function setCommandObserver(model, fn) {
  Object.defineProperty(model, '_obs', { value: fn, writable: true, configurable: true, enumerable: false });
}

/**
 * Mehrere Inhaltsfelder setzen: alles prüfen, dann alles schreiben
 * (`instance.set`). Ansichtsfelder sind nicht setzbar. Die Invarianten gelten
 * für den Endstand, nicht für Zwischenstände: `{ xMin, xMax }` darf beide
 * Grenzen über die alten hinweg verschieben.
 * @param {object} model @param {any} values
 * @throws {Error} beim ersten ungültigen Namen oder Wert oder bei verletzter
 *   Invariante (mit `param` und `invariant`); dann ist nichts geschrieben
 * @returns {object} die normalisierten Werte
 */
export function setFields(model, values) {
  const { fields } = schemaOf(model);
  const names = Object.keys(fields);
  requireForm('values', values, isPlainObject(values), `an object with any of ${names.join(', ')}`);
  for (const k of Object.keys(values)) {
    try { requireKnownId('field', k, names); } catch (err) { err.param = k; throw err; }
  }
  const staged = {};
  for (const k of names) staged[k] = model[k];
  const out = {};
  for (const k of names) {
    if (!Object.hasOwn(values, k)) continue;
    out[k] = checkValue(fields[k], k, values[k], { root: staged, context: contextOf(model) });
    staged[k] = out[k];
  }
  writeAtomically(model, out);
  return cloneJSON(out);
}

/**
 * Geprüfte Werte schreiben; die Invarianten der geschriebenen Felder erst am
 * Ende prüfen. Bei Verletzung oder Fehler stehen alle Felder wieder wie vorher.
 * Innerhalb eines Kommandos prüft das Kommando selbst.
 * @param {object} model @param {Record<string, any>} out geprüfte Werte je Feld
 * @returns {void}
 */
function writeAtomically(model, out) {
  const written = Object.keys(out);
  const before = Object.fromEntries(written.map((k) => [k, model._v[k]]));
  const restore = () => { for (const k of written) model._v[k] = before[k]; };
  const outer = (model._run ?? 0) > 0;
  model._run = (model._run ?? 0) + 1;
  try {
    for (const k of written) model[k] = out[k];
  } catch (err) {
    restore();
    throw err;
  } finally {
    model._run -= 1;
  }
  if (outer) return;
  const invariants = schemaOf(model)?.invariants ?? {};
  const affected = liveInvariants(invariants).filter((n) => invariants[n].fields.some((f) => written.includes(f)));
  const broken = brokenInvariant(model, invariants, affected);
  if (broken === null) return;
  const field = invariants[broken].fields.find((f) => written.includes(f));
  const err = invariantError(field, model._v[field], broken);
  restore();
  throw err;
}

/**
 * Run `fn` as an automatic write (a follow-up, not the user's action): its
 * writes assign no ids to `datasets` rows. Nests. Module code reaches it through
 * `ctx.history.amend` (`createModule`), widgets through `value.asAuto`.
 * @template T
 * @param {object} model @param {() => T} fn
 * @returns {T} what `fn` returns
 */
export function asAutoWrite(model, fn) {
  const m = /** @type {any} */ (model);
  m._auto = (m._auto ?? 0) + 1;
  try {
    return fn();
  } finally {
    m._auto -= 1;
  }
}

/**
 * Alle Felder und Ansichtsfelder aus einem anderen Model übernehmen, ohne
 * den Beobachter zu berühren (`applyRemoteState`). `source` ist bereits geprüft.
 * @param {object} model @param {object} source
 * @returns {void}
 */
export function replaceFields(model, source) {
  const { fields, view } = schemaOf(model);
  for (const k of [...Object.keys(fields), ...Object.keys(view)]) model._v[k] = copyValue(source._v[k]);
}

// ─── defineModel ────────────────────────────────────────────

const RESERVED = new Set(['constructor', 'toJSON', 'fromJSON', 'hasContent', 'execute', '$tableRev', '_v', '_obs', '_schema', 'context', '_ctx', '_run', '$contentWrites', '_inv', '_histMode', '_guard', '_auto']);

/**
 * Das Schema eines Models oder einer Model-Klasse.
 * @param {object|Function|null|undefined} x
 * @returns {{ fields: object, view: object, commands: object, invariants?: object, derived?: Record<string, Function>, derivedBulk?: readonly string[] }|null}
 */
export function schemaOf(x) {
  const cls = typeof x === 'function' ? x : x?.constructor;
  return cls?.schema ?? null;
}

/**
 * Die Spec eines Feldes oder Ansichtsfeldes — bei einer UI-State-Instanz
 * (`defineState`) die Spec des State-Feldes.
 * @param {object} owner Model oder UI-State @param {string} name @returns {object|undefined}
 */
export function fieldSpec(owner, name) {
  const st = stateSchemaOf(owner);
  if (st) return st.fields[name];
  const s = schemaOf(owner);
  return s ? (s.fields[name] ?? s.view[name]) : undefined;
}

/**
 * Whether a content field with chart settings (`<Widget>.edits()`, or a `map` of them)
 * differs from its default. For models with their own `hasContent()`; the generated one
 * covers every content field already.
 * @param {any} model @returns {boolean}
 */
export function hasChartSettings(model) {
  return Object.entries(schemaOf(model)?.fields ?? {}).some(([k, s]) => (s.chartSettings === true || s.value?.chartSettings === true)
    && JSON.stringify(model[k]) !== JSON.stringify(defaultOf(s, contextOf(model), k)));
}

// ─── defineState ────────────────────────────────────────────

/** Die Schemata aus `defineState` — Erkennung ohne Markerfeld. */
const STATE_SCHEMAS = new WeakSet();

/**
 * Das Schema einer UI-State-Instanz aus `defineState`, sonst null. Das
 * Schema ist eingefroren; Alpines Proxy reicht es darum unverändert durch.
 * @param {any} x @returns {{ fields: Record<string, object> }|null}
 */
export function stateSchemaOf(x) {
  const s = x !== null && typeof x === 'object' ? x._schema : undefined;
  return s && STATE_SCHEMAS.has(s) ? s : null;
}

/**
 * UI-State aus einem Schema-Literal: dieselben Feldkonstruktoren wie
 * `defineModel`, ohne `index`/`idOf` (Pfade zeigen ins Model). `create()`
 * liefert ein schlichtes Objekt mit den Vorgabewerten; geprüft wird an der
 * Eingabegrenze (`x-field`), nicht beim Schreiben. Nichts wird gespeichert.
 *
 * `keep` names the fields that survive a tab or phase switch within the
 * session (`core/session-state.js`): whatever the user would have to set
 * again. `drop` names the others: previews, open menus, drafts of a dialog.
 * @param {Record<string, object>} fields
 * @param {{ keep?: string[], drop?: string[] }} [classes]
 * @returns {Readonly<{ schema: Readonly<{ fields: Readonly<Record<string, object>> }>, create: () => Record<string, any>,
 *   keep: readonly string[], unclassified: readonly string[] }>}
 */
export function defineState(fields, { keep = [], drop = [] } = {}) {
  for (const name of [...keep, ...drop]) {
    if (!Object.hasOwn(fields, name)) throw new Error(`defineState: ${name} is not a field`);
    if (keep.includes(name) && drop.includes(name)) throw new Error(`defineState: ${name} is in keep and in drop`);
  }
  for (const [name, s] of Object.entries(fields)) {
    if (typeof s.default === 'function') throw new Error(`state field ${name}: default must not be a function`);
    if (name === '_schema') throw new Error(`defineState: ${name} is a reserved name`);
    if (usesPath(s)) throw new Error(`defineState: ${name} uses index/idOf — paths refer to the model, not to the UI state`);
  }
  const schema = Object.freeze({ fields: Object.freeze({ ...fields }) });
  STATE_SCHEMAS.add(schema);
  return Object.freeze({
    schema,
    keep: Object.freeze([...keep]),
    unclassified: Object.freeze(Object.keys(fields).filter((name) => !keep.includes(name) && !drop.includes(name))),
    create() {
      const state = {};
      for (const [k, s] of Object.entries(schema.fields)) state[k] = defaultOf(s);
      return Object.defineProperty(state, '_schema', { value: schema, enumerable: false });
    },
  });
}

// ─── Formulare und Attribute ────────────────────────────────

const FROM_ATTR_FORBIDDEN = new Set(['object', 'list', 'record', 'map', 'columnRef', 'datasets', 'table', 'unchecked']);

/**
 * Den Text eines `data-arg-*`-Attributs in den Wert seiner Feldart wandeln.
 * Was sich nicht wandeln lässt, bleibt Text — die Prüfung danach lehnt mit
 * der üblichen Meldung ab. `oneOf` bleibt Text: `checkValue` ordnet
 * Zahlentexte dem Mitglied zu.
 * @param {object} s Feld-Spec @param {string} text
 * @returns {any}
 * @throws {Error} für `object`, `list`, `record`
 */
export function fromAttr(s, text) {
  if (FROM_ATTR_FORBIDDEN.has(s.kind)) throw new Error(`fromAttr: ${s.kind} cannot come from an attribute`);
  if (s.nullable && text === '') return null;
  switch (s.kind) {
    case 'index': return /^\d+$/.test(text.trim()) ? Number(text) : text;
    case 'number': try { return requireNumber('value', text); } catch { return text; }
    case 'boolean': return text === 'true' ? true : (text === 'false' ? false : text);
    default: return text;
  }
}

/**
 * Ids aus Attributen nachschärfen: ein Attribut ist immer Text, die ids einer
 * Liste sind aber oft Zahlen. Für jeden `idOf`-Parameter, dessen Wert ein
 * kanonischer Ganzzahl-Text ist (`"12"`, nicht `"012"`), wird die Liste unter
 * seinem Pfad gelesen (Pfadteile aus den übrigen Argumenten oder dem Model);
 * trägt ein Element genau diese Zahl als id und keines den Text, wird der
 * Wert zur Zahl. Text-ids bleiben unberührt.
 * @param {Record<string, object>} params Parameter-Specs des Kommandos
 * @param {Record<string, any>} args Argumente (aus `fromAttr`)
 * @param {object|null|undefined} root das Model
 * @returns {Record<string, any>} neue Argumente
 */
export function idsFromAttr(params, args, root) {
  if (!root) return args;
  const out = { ...args };
  for (const [name, value] of Object.entries(args)) {
    const s = params[name];
    if (!s || s.kind !== 'idOf' || typeof value !== 'string' || !/^(0|-?[1-9]\d*)$/.test(value)) continue;
    const list = resolvePath(s.path, { root, params: out });
    if (!Array.isArray(list)) continue;
    const ids = list.map((e) => e?.[s.key]);
    if (!ids.includes(value) && ids.includes(Number(value))) out[name] = Number(value);
  }
  return out;
}

/**
 * Formular-Schema für Formulare, deren Felder nicht die Parameter eines
 * Kommandos sind. Dieselben Feldkonstruktoren wie `defineState`, ohne
 * `index`/`idOf`. `fromParams(params)` macht aus Parametern Formularwerte,
 * `toParams(values, fixed)` aus Formularwerten Parameter; beide rein,
 * fehlend gilt 1:1. Das Kommando steht nicht im Schema, sondern am Element.
 * @param {{ fields: Record<string, object>, fromParams?: (params: any) => object,
 *   toParams?: (values: any, fixed: any) => object }} def
 * @returns {Readonly<{ schema: Readonly<{ fields: Readonly<Record<string, object>> }>,
 *   fromParams: (params: any) => object, toParams: (values: any, fixed: any) => object }>}
 */
export function defineForm({ fields, fromParams, toParams }) {
  for (const [name, s] of Object.entries(fields)) {
    if (usesPath(s)) throw new Error(`defineForm: ${name} uses index/idOf — paths refer to the model, not to the form`);
  }
  for (const [key, fn] of [['fromParams', fromParams], ['toParams', toParams]]) {
    if (fn !== undefined && typeof fn !== 'function') throw new Error(`defineForm: ${key} must be a function`);
  }
  return Object.freeze({
    schema: Object.freeze({ fields: Object.freeze({ ...fields }) }),
    fromParams: fromParams ?? ((params) => ({ ...params })),
    toParams: toParams ?? ((values) => ({ ...values })),
  });
}

// ─── Kachel-Einstellungen ───────────────────────────────────

/** Feldarten, die eine Kachel-Einstellung haben darf. */
const SETTINGS_KINDS = new Set(['number', 'oneOf', 'boolean']);
/** Die Schemata aus `defineSettings` — Erkennung ohne Markerfeld. */
const SETTINGS_SCHEMAS = new WeakSet();

/**
 * Einstellungen einer Dashboard-Kachel aus einem Schema-Literal: nur
 * `number` (mit endlichem `min` ≤ `max`), `oneOf` mit Text-Werten und
 * `boolean`; die Vorgabe muss gültig sein. Namen mit `_` am Anfang gehören
 * dem Host (`_source`).
 * @param {Record<string, object>} fields
 * @returns {Readonly<{ schema: Readonly<{ fields: Readonly<Record<string, object>> }> }>}
 */
export function defineSettings(fields) {
  for (const [name, s] of Object.entries(fields)) {
    if (name.startsWith('_')) throw new Error(`defineSettings: ${name} — names starting with "_" belong to the host`);
    if (!s || !SETTINGS_KINDS.has(s.kind)) throw new Error(`defineSettings: ${name} is ${s?.kind}; allowed: number, oneOf, boolean`);
    if (s.nullable === true || s.optional === true) throw new Error(`defineSettings: ${name} may not be nullable or optional`);
    if (s.kind === 'number' && !(Number.isFinite(s.min) && Number.isFinite(s.max) && s.min <= s.max)) {
      throw new Error(`defineSettings: ${name} needs finite min <= max`);
    }
    if (s.kind === 'oneOf' && !s.values.every((v) => typeof v === 'string')) throw new Error(`defineSettings: ${name} values must be strings`);
    try { checkValue(s, name, defaultOf(s)); } catch (err) { throw new Error(`defineSettings: ${name} default — ${err.message}`, { cause: err }); }
  }
  const schema = Object.freeze({ fields: Object.freeze({ ...fields }) });
  SETTINGS_SCHEMAS.add(schema);
  return Object.freeze({ schema });
}

/**
 * Stammt `x` aus `defineSettings`?
 * @param {unknown} x @returns {boolean}
 */
export function isSettings(x) {
  return Boolean(x && typeof x === 'object' && SETTINGS_SCHEMAS.has(/** @type {any} */ (x).schema));
}

/**
 * Gespeicherte Einstellungen lesen, ohne zu werfen: je Feld der geprüfte
 * Wert, sonst die Vorgabe. Unbekannte Schlüssel fallen weg.
 * @param {{ schema: { fields: Record<string, object> } }} Settings aus `defineSettings`
 * @param {unknown} stored
 * @returns {Record<string, any>}
 */
export function readSettings(Settings, stored) {
  /** @type {Record<string, unknown>} */
  const src = isPlainObject(stored) ? /** @type {any} */ (stored) : {};
  const out = {};
  for (const [name, s] of Object.entries(Settings.schema.fields)) {
    try {
      out[name] = Object.hasOwn(src, name) ? checkValue(/** @type {any} */ (s), name, src[name]) : defaultOf(/** @type {any} */ (s));
    } catch {
      out[name] = defaultOf(/** @type {any} */ (s));
    }
  }
  return out;
}

// ─── Widgets ────────────────────────────────────────────────

const WIDGET_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
/** Qualifizierte öffentliche ID eines Widgets aus einem Kachelpaket. */
export const TILE_WIDGET_NAME = /^[a-z0-9-]+\.[a-z0-9-]+$/;
const WIDGET = Symbol('widget');

/**
 * Ein Widget beschreiben: Eingaben (`props`, je eine Feldart; Pflicht außer
 * `optional: true`), optionale Wertbindung (`value`, eine Feldart — bei
 * Feldarten mit Parametern gilt die Art als Familie) und `forKind` (das
 * Widget ist das Bedienelement dieser Feldart für `x-field`). `events`
 * beschreiben lokale Nutzdaten, `slots` die im Host verfügbaren Werte.
 * @param {{ name: string, props?: Record<string, object>, value?: object|null, forKind?: string|null, events?: Record<string, object>, slots?: Record<string, {values?: Record<string, object>}>, api?: Record<string, any> }} def
 * @returns {Readonly<{ name: string, props: Readonly<Record<string, object>>, value: object|null, forKind: string|null, events: Readonly<Record<string, object>>, slots: Readonly<Record<string, Readonly<{values: Readonly<Record<string, object>>}>>> } & Record<string, any>>}
 */
export function defineWidget({ name, props = {}, value = null, forKind = null, events = {}, slots = {}, api = {} }) {
  if (typeof name !== 'string' || !(WIDGET_NAME.test(name) || TILE_WIDGET_NAME.test(name))) {
    throw new Error('defineWidget: name must be kebab-case or a qualified tile widget name');
  }
  for (const [p, s] of Object.entries(props)) {
    if (!s || typeof s !== 'object' || typeof s.kind !== 'string') throw new Error(`defineWidget(${name}): props.${p} is not a field kind`);
  }
  if (forKind !== null && value?.kind !== forKind) throw new Error(`defineWidget(${name}): forKind needs value of that kind`);
  for (const k of Object.keys(api)) {
    if (['name', 'props', 'value', 'forKind', 'events', 'slots'].includes(k)) throw new Error(`defineWidget(${name}): api.${k} is reserved`);
  }
  const localName = (path, key) => {
    if (!WIDGET_NAME.test(key)) throw new Error(`defineWidget(${name}): ${path}.${key} must be kebab-case`);
  };
  const field = (path, s) => {
    try {
      describeType(s);
    } catch (error) {
      throw new Error(`defineWidget(${name}): ${path} is not a field kind`, { cause: error });
    }
    return Object.freeze({ ...s });
  };
  if (!isPlainObject(events)) throw new Error(`defineWidget(${name}): events must be an object`);
  if (!isPlainObject(slots)) throw new Error(`defineWidget(${name}): slots must be an object`);
  const declaredEvents = Object.fromEntries(Object.entries(events).map(([key, s]) => {
    localName('events', key);
    return [key, field(`events.${key}`, s)];
  }));
  const declaredSlots = Object.fromEntries(Object.entries(slots).map(([key, slot]) => {
    localName('slots', key);
    if (!isPlainObject(slot) || (slot.values !== undefined && !isPlainObject(slot.values))) {
      throw new Error(`defineWidget(${name}): slots.${key} must describe slot values`);
    }
    const values = Object.fromEntries(Object.entries(slot.values ?? {}).map(([prop, s]) => {
      if (!/^[a-z][a-zA-Z0-9]*$/.test(prop) || prop === 'toJSON') {
        throw new Error(`defineWidget(${name}): slots.${key}.values.${prop} must be a usable camelCase scope name`);
      }
      return [prop, field(`slots.${key}.values.${prop}`, s)];
    }));
    return [key, Object.freeze({ values: Object.freeze(values) })];
  }));
  const w = {
    ...api, name, props: Object.freeze({ ...props }), value, forKind,
    events: Object.freeze(declaredEvents), slots: Object.freeze(declaredSlots),
  };
  Object.defineProperty(w, WIDGET, { value: true });
  return Object.freeze(w);
}

/**
 * Stammt `x` aus `defineWidget`?
 * @param {unknown} x @returns {boolean}
 */
export const isWidget = (x) => Boolean(x && /** @type {any} */ (x)[WIDGET]);

// ─── Versionen und Migrationen ──────────────────────────────

// Der Build-Gate `tools/build/module-gates.mjs` importiert beide Muster.
export const VERSION = /^\d+\.\d+$/;
export const MIGRATION_KEY = /^(0|\d+\.\d+)→(\d+\.\d+)$/;
/** Gespeicherte Version: `0` (vor dem ersten Schema) oder `MAJOR.MINOR`. */
const STORED_VERSION = /^(0|\d+\.\d+)$/;

/**
 * Versionen `MAJOR.MINOR` (oder `'0'`) numerisch vergleichen.
 * @param {string} a @param {string} b @returns {number} <0, 0, >0
 */
export function compareVersions(a, b) {
  const [a1, a2 = 0] = String(a).split('.').map(Number);
  const [b1, b2 = 0] = String(b).split('.').map(Number);
  return a1 - b1 || a2 - b2;
}

/**
 * `version` und `migrations` prüfen und als Schrittkarte liefern.
 * @param {string} version @param {Record<string, Function>} migrations
 * @returns {Map<string, { to: string, fn: Function }>} Startversion → Schritt
 * @throws {Error} bei falscher Form, Lücke, Doppel oder Rückschritt
 */
function migrationSteps(version, migrations) {
  if (!VERSION.test(version)) throw new Error(`defineModel: invalid version ${JSON.stringify(version)}; allowed: MAJOR.MINOR`);
  const steps = new Map();
  for (const [key, fn] of Object.entries(migrations)) {
    const m = MIGRATION_KEY.exec(key);
    if (!m) throw new Error(`defineModel: invalid migration key ${JSON.stringify(key)}; allowed: 'a→b' with a = 0 or MAJOR.MINOR, b = MAJOR.MINOR`);
    const [, from, to] = m;
    if (typeof fn !== 'function') throw new Error(`defineModel: migration ${key} must be a function`);
    if (compareVersions(to, from) <= 0) throw new Error(`defineModel: migration ${key} does not move forward`);
    if (compareVersions(to, version) > 0) throw new Error(`defineModel: migration ${key} goes beyond version ${version}`);
    if (steps.has(from)) throw new Error(`defineModel: two migrations start at ${from}`);
    steps.set(from, { to, fn });
  }
  for (const start of steps.keys()) {
    let v = start;
    while (steps.has(v)) v = steps.get(v).to;
    if (v !== version) throw new Error(`defineModel: migration chain from ${start} ends at ${v}, not at version ${version}`);
  }
  return steps;
}

/**
 * Gespeicherten Zustand auf `version` heben (Kopie je Schritt).
 * @param {object} json @param {string} version @param {Map<string, { to: string, fn: Function }>} steps
 * @returns {object}
 * @throws {Error} gespeicherte Version in falscher Form, neuer oder unbekannt
 */
function migrate(json, version, steps) {
  const present = json._schema !== undefined;
  if (present && !isPlainObject(json._schema)) requireForm('_schema.version', json._schema, false, '0 or MAJOR.MINOR');
  const saved = present ? json._schema.version : '0';
  if (present) requireForm('_schema.version', saved, typeof saved === 'string' && STORED_VERSION.test(saved), '0 or MAJOR.MINOR');
  requireForm('_schema.version', saved, compareVersions(saved, version) <= 0,
    `up to ${version} (saved by a newer version of this module)`);
  if (steps.size === 0 || saved === version) return json;
  if (!steps.has(saved)) requireKnownId('_schema.version', saved, [...steps.keys(), version].sort(compareVersions));
  let v = saved;
  let out = json;
  while (v !== version) {
    const { to, fn } = steps.get(v);
    out = fn(cloneJSON(out));
    requireForm(`migration ${v}→${to} result`, out, isPlainObject(out), 'a plain object');
    v = to;
  }
  return out;
}

/**
 * Den Modulnamen für `_schema.name` setzen (`createModule` mit `descriptor`).
 * Nicht aufzählbar, damit `Object.keys(Model)` unverändert bleibt.
 * @param {Function} Model Klasse aus `defineModel` @param {string} name
 * @returns {void}
 */
export function setModelName(Model, name) {
  const named = /** @type {any} */ (Model);
  if (Object.hasOwn(named, 'moduleName') && named.moduleName !== name) {
    throw new Error(`Model${Model.name === 'Model' ? '' : ` ${Model.name}`} already belongs to module ${named.moduleName}`);
  }
  Object.defineProperty(Model, 'moduleName', { value: name, writable: true, configurable: true, enumerable: false });
}

/**
 * Gespeicherten Zustand laden, ohne zu werfen: streng, sonst repariert,
 * sonst (neuere oder unlesbare Version) leer. Für Stellen, die nicht werfen
 * dürfen, etwa Dashboard-Kacheln.
 * @param {any} Model Klasse aus `defineModel`
 * @param {any} json gespeicherter Zustand
 * @param {ModelContext} [context] Kontext, aus dem fehlende Felder ihre Vorgabe bekommen
 * @returns {any} eine Instanz von `Model`
 */
export function readModel(Model, json, context) {
  try { return Model.fromJSON(json, { context }); } catch { /* reparieren */ }
  try { return Model.fromJSON(json, { repair: true, context }); } catch { return new Model(context); }
}

/**
 * Model-Klasse aus einem Schema-Literal.
 * @param {{ fields?: Record<string, object>, view?: Record<string, object>,
 *           commands?: Record<string, object>, version?: string,
 *           migrations?: Record<string, Function>,
 *           invariants?: Record<string, { fields: string[], test: (m: any) => boolean, repair?: (m: any) => void, onLoad?: boolean }>,
 *           derived?: Record<string, (src: import('./source-reader.js').Source, d: Record<string, any>, t: (key: string, params?: any) => string) => any>, derivedBulk?: string[] }} schema
 *   `derived.<name>(src, d)`: fachliche Ableitung; `this` ist das Model, `src` der Leser fremder Instanzen
 *   (`src.read(instanceId, options)`, `src.list()`, `core/source.js`), `d` liest andere
 *   Ableitungen. `derivedBulk`: Namen, die als Ganzes (nicht einzeln) abgefragt werden.
 *   `invariants.<name>.repair`: heilt beim Laden mit `repair: true` einen verletzten Zustand; läuft in
 *   Deklarationsreihenfolge, sieht den Ladezustand (inklusive der Heilung früherer Invarianten) und schreibt
 *   direkt in die Felder. Heilt es nicht (oder wirft es), fallen die Felder der Invariante auf ihre Vorgabewerte
 *   zurück. Schreiben (Setter, Kommando, `x-field`) ruft `repair` nie. Eine Invariante, die nur Ansichtsfelder
 *   nennt, wird auch beim strengen Laden damit geheilt. Wirft der Test nach `repair`, gilt die Invariante als
 *   nicht geheilt. Invarianten, die Felder teilen: die spätere muss Vorgabewerte vertragen, denn ihr Rückfall
 *   setzt gemeinsame Felder zurück, ohne die frühere erneut zu prüfen.
 *   `invariants.<name>.onLoad`: nur beim Laden prüfen (`fromJSON`), nicht beim Schreiben — für O(n)-Prüfungen über
 *   große Tabellen; die Kommandos sichern die Regel dann selbst.
 * @returns {any} die Klasse (`new`, `fromJSON`, `schema`)
 */
export function defineModel(schema) {
  const fields = Object.freeze({ ...(schema.fields ?? {}) });
  const view = Object.freeze({ ...(schema.view ?? {}) });
  const commands = Object.freeze({ ...(schema.commands ?? {}) });
  if (schema.migrations !== undefined && schema.version === undefined) {
    throw new Error('defineModel: version is required when migrations are set');
  }
  const version = schema.version ?? '1.0';
  const migrations = Object.freeze({ ...(schema.migrations ?? {}) });
  const steps = migrationSteps(version, migrations);
  for (const name of Object.keys(view)) {
    if (Object.hasOwn(fields, name)) throw new Error(`defineModel: ${name} is both a field and a view field`);
  }
  for (const name of [...Object.keys(fields), ...Object.keys(view), ...Object.keys(commands)]) {
    if (RESERVED.has(name)) throw new Error(`defineModel: ${name} is a reserved name`);
  }
  for (const name of Object.keys(commands)) {
    if (Object.hasOwn(fields, name) || Object.hasOwn(view, name)) throw new Error(`defineModel: ${name} is both a field and a command`);
  }
  for (const [name, s] of [...Object.entries(fields), ...Object.entries(view)]) {
    if (containsKind(s, 'unchecked')) throw new Error(`defineModel: ${name} uses unchecked(); allowed only as a command param`);
  }
  const derived = Object.freeze({ ...(schema.derived ?? {}) });
  const derivedBulk = Object.freeze([...(schema.derivedBulk ?? [])]);
  for (const [name, fn] of Object.entries(derived)) {
    if (RESERVED.has(name)) throw new Error(`defineModel: ${name} is a reserved name`);
    if (Object.hasOwn(fields, name)) throw new Error(`defineModel: ${name} is both a field and a derived`);
    if (Object.hasOwn(view, name)) throw new Error(`defineModel: ${name} is both a view field and a derived`);
    if (Object.hasOwn(commands, name)) throw new Error(`defineModel: ${name} is both a command and a derived`);
    if (typeof fn !== 'function') throw new Error(`defineModel: derived ${name} must be a function`);
  }
  for (const name of derivedBulk) {
    if (!Object.hasOwn(derived, name)) throw new Error(`defineModel: derivedBulk ${name} names no derived entry`);
  }
  const all = { ...fields, ...view };
  rejectFill('defineModel', all);
  const invariants = Object.freeze(Object.fromEntries(Object.entries(schema.invariants ?? {}).map(([name, inv]) => {
    if (typeof inv?.test !== 'function') throw new Error(`defineModel: invariant ${name} needs a test function`);
    const names = Array.isArray(inv.fields) ? inv.fields : [];
    if (names.length === 0) throw new Error(`defineModel: invariant ${name} needs fields`);
    for (const f of names) requireKnownId(`invariant ${name} field`, f, Object.keys(all));
    if (inv.repair !== undefined && typeof inv.repair !== 'function') throw new Error(`defineModel: invariant ${name} repair must be a function`);
    if (inv.onLoad !== undefined && typeof inv.onLoad !== 'boolean') throw new Error(`defineModel: invariant ${name} onLoad must be a boolean`);
    return [name, Object.freeze({ fields: Object.freeze([...names]), test: inv.test, repair: inv.repair, onLoad: inv.onLoad === true })];
  })));
  /** Feld → Namen der Invarianten, die es nennen. */
  const invariantsOf = {};
  for (const [name, inv] of Object.entries(invariants)) {
    if (!inv.onLoad) for (const f of inv.fields) (invariantsOf[f] ??= []).push(name);
  }

  class Model {
    /** @param {ModelContext} [context] Kontext, aus dem die Vorgaben kommen (sonst der Vorgabe-Kontext) */
    constructor(context) {
      this._v = {};
      Object.defineProperty(this, '_run', { value: 0, writable: true, configurable: true, enumerable: false });
      // Automatic writes running (`asAutoWrite`): they assign no datasets row ids.
      Object.defineProperty(this, '_auto', { value: 0, writable: true, configurable: true, enumerable: false });
      Object.defineProperty(this, '$tableRev', { value: 0, writable: true, configurable: true, enumerable: false });
      // Schreibzugriffe auf Inhaltsfelder (Setter, markTableChanged): Pflicht zur Umkehrung im Modus inverse.
      Object.defineProperty(this, '$contentWrites', { value: 0, writable: true, configurable: true, enumerable: false });
      Object.defineProperty(this, '_inv', { value: null, writable: true, configurable: true, enumerable: false });
      Object.defineProperty(this, '_histMode', { value: null, writable: true, configurable: true, enumerable: false });
      if (context !== undefined) setModelContext(this, context);
      const ctx = contextOf(this);
      // Pfadabhängige Vorgaben (index/idOf) erst, wenn die pfadfreien da sind.
      for (const k of Object.keys(all)) this._v[k] = undefined;
      for (const dependent of [false, true]) {
        for (const [k, s] of Object.entries(all)) if (usesPath(s) === dependent) this._v[k] = defaultOf(s, ctx, k, this);
      }
    }

    /**
     * @param {any} json gespeicherter Zustand
     * @param {{ repair?: boolean, context?: ModelContext, onRepair?: (name: string, err: Error) => void }} [opts]
     *   `repair`: ungültige Inhaltsfelder auf den Vorgabewert setzen statt zu werfen, in Listen nur die
     *   ungültigen Einträge verwerfen; `onRepair`: wird für jedes zurückgesetzte oder gekürzte Feld
     *   gerufen; `context`: Kontext des Models, fehlende Felder bekommen ihre Vorgabe daraus
     * @returns {any}
     */
    static fromJSON(json, { repair = false, context, onRepair } = {}) {
      const m = new this(context);
      if (!isPlainObject(json)) return m;
      json = migrate(json, version, steps);
      if (!isPlainObject(json)) return m;
      // Zwei Durchgänge: pfadabhängige Specs (index/idOf) werden erst geprüft,
      // wenn alle pfadfreien Felder und Ansichtsfelder geladen sind — die
      // Deklarationsreihenfolge im Schema spielt so keine Rolle.
      const load = (k, s, isView) => {
        if (!Object.hasOwn(json, k)) return;
        const ctx = { root: m, context: contextOf(m) };
        try {
          if (repair && !isView) {
            let first = null;
            m._v[k] = repairValue(s, k, json[k], ctx, (err) => { first ??= err; });
            if (first) onRepair?.(k, first);
          } else m._v[k] = checkValue(s, k, json[k], ctx);
        } catch (err) {
          // D11: ein ungültiger gespeicherter Ansichtswert fällt still auf den Vorgabewert.
          if (!repair && !isView) throw err;
          if (!isView) onRepair?.(k, err);
        }
      };
      for (const dependent of [false, true]) {
        for (const [k, s] of Object.entries(fields)) if (usesPath(s) === dependent) load(k, s, false);
        for (const [k, s] of Object.entries(view)) if (usesPath(s) === dependent) load(k, s, true);
      }
      for (const [name, inv] of Object.entries(invariants)) {
        if (inv.test.call(m, m)) continue;
        const onlyView = inv.fields.every((f) => Object.hasOwn(view, f));
        if (!onlyView && !repair) throw invariantError(inv.fields[0], m._v[inv.fields[0]], name);
        const broken = inv.fields.map((f) => invariantError(f, m._v[f], name));
        let healed = false;
        if (inv.repair) {
          // Ohne Invariantenprüfung beim Schreiben: repair arbeitet auf dem Ladezustand.
          const loading = /** @type {any} */ (m);
          loading._run += 1;
          loading._auto += 1;
          try { inv.repair.call(m, m); } catch { /* Rückfall auf die Vorgabewerte */ } finally { loading._run -= 1; loading._auto -= 1; }
          try { healed = inv.test.call(m, m); } catch { healed = false; }
        }
        if (!healed) inv.fields.forEach((f) => { m._v[f] = defaultOf(all[f], contextOf(m), f); });
        if (!onlyView) inv.fields.forEach((f, i) => onRepair?.(f, broken[i]));
      }
      return m;
    }

    /** @returns {object} `_schema`, dann Inhalt und Ansicht in Schema-Reihenfolge, als Kopie */
    toJSON() {
      const name = /** @type {any} */ (this.constructor).moduleName;
      const out = { _schema: typeof name === 'string' ? { name, version } : { version } };
      for (const k of Object.keys(all)) out[k] = cloneJSON(this._v[k]);
      return out;
    }

    /** @returns {boolean} true, sobald ein Inhaltsfeld vom Vorgabewert (im Kontext des Models) abweicht */
    hasContent() {
      const ctx = contextOf(this);
      return Object.entries(fields).some(([k, s]) => JSON.stringify(this._v[k]) !== JSON.stringify(defaultOf(s, ctx, k)));
    }

    /**
     * Ein Kommando als Objekt ausführen: `{ type, …params }`.
     * @param {any} cmd @returns {any}
     */
    execute(cmd) {
      requireForm('command', cmd, isPlainObject(cmd), 'an object with type and the command parameters');
      const { type, ...params } = cmd;
      requireKnownId('command', type, Object.keys(commands));
      return this[type](params);
    }
  }

  Model.schema = Object.freeze({ fields, view, commands, version, migrations, invariants, derived, derivedBulk });
  /** Fields of kind `datasets`: their rows get ids on the user's write (core/dataset-ids.js). */
  const datasetFields = Object.keys(all).filter((k) => all[k].kind === 'datasets');
  for (const [k, s] of Object.entries(all)) {
    const content = Object.hasOwn(fields, k);
    Object.defineProperty(Model.prototype, k, {
      get() { return this._v[k]; },
      set(v) {
        if (content && this._histMode === 'inverse' && !Array.isArray(this._inv)) {
          throw new Error(`field ${k} is content: write it through a command (history mode inverse)`);
        }
        const next = checkValue(s, k, v, { root: this, context: contextOf(this) });
        const before = this._v[k];
        const reason = content ? readOnlyReason(this) : null;
        if (reason !== null) {
          if (JSON.stringify(cloneJSONWithoutTables(next)) === JSON.stringify(cloneJSONWithoutTables(before))) return;
          throw readOnlyError(reason);
        }
        const filled = rowIdWrites(this, k, s, next, before);
        const stored = filled[k] ?? next;
        const prior = Object.fromEntries(Object.keys(filled).map((f) => [f, this._v[f]]));
        this._v[k] = stored;
        for (const [f, rows] of Object.entries(filled)) this._v[f] = rows;
        if (content) this.$contentWrites += 1;
        for (const f of Object.keys(filled)) if (f !== k && Object.hasOwn(fields, f)) this.$contentWrites += 1;
        if ((this._run ?? 0) > 0 || !invariantsOf[k]) return;
        const broken = brokenInvariant(this, invariants, invariantsOf[k]);
        if (broken !== null) {
          for (const [f, v] of Object.entries(prior)) this._v[f] = v;
          this._v[k] = before;
          throw invariantError(k, next, broken);
        }
      },
      enumerable: true,
      configurable: true,
    });
  }
  /**
   * Datasets rows that get ids with the write of `next` to field `k`: the field
   * itself when it is `datasets`; with `seriesEdits: true` on the spec, every id-less
   * `datasets` field that holds a stored value — one still at its default stays
   * untouched (a chart edit gives ids only to rows that exist). None for an
   * automatic write or an unchanged value.
   * @param {any} model @param {string} k @param {any} s @param {any} next @param {any} before
   * @returns {Record<string, object[]>} field → rows with ids, only fields whose rows change
   */
  function rowIdWrites(model, k, s, next, before) {
    /** @type {Record<string, object[]>} */
    const out = {};
    const targets = s.kind === 'datasets' ? [k] : s.seriesEdits === true ? datasetFields : [];
    if (targets.length === 0 || (model._auto ?? 0) > 0 || JSON.stringify(next) === JSON.stringify(before)) return out;
    for (const f of targets) {
      const rows = f === k ? next : model._v[f];
      if (f !== k && JSON.stringify(rows) === JSON.stringify(defaultOf(all[f], contextOf(model), f, model))) continue;
      const withIds = withRowIds(rows);
      if (withIds !== rows) out[f] = withIds;
    }
    return out;
  }
  for (const [name, def] of Object.entries(commands)) {
    Object.defineProperty(Model.prototype, name, {
      value(cmd, src) { return runCommand(name, def, this, this, cmd, src); },
      writable: true,
      configurable: true,
    });
  }
  Object.defineProperty(Model.prototype, 'context', {
    get() { return contextOf(this); },
    enumerable: false,
    configurable: true,
  });
  const probe = new Model();
  for (const [name, inv] of Object.entries(invariants)) {
    if (!inv.test.call(probe, probe)) throw new Error(`defineModel: invariant ${name} fails on the defaults`);
  }
  return Model;
}
