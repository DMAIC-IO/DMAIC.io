import { alpine } from './alpine-instance.js';
import { cloneTemplate, templateKey } from './dom.js';
import { shouldApplyRoute } from './route-gate.js';
import { getModuleHelp, hasModuleHelp } from './help-registry.js';
import { getModuleReferences, hasModuleReferences } from './references-registry.js';
import { initialModel, loadModel } from './initial-model.js';
import { stateWithRowIds } from './dataset-ids.js';
import { detachedGroupStarted, startsFrom, takeDetachedStates, takeDetachedSteps } from './detached-history.js';
import { ModuleHistory } from './module-history.js';
import { trackFieldSteps } from './history-fields.js';
import { sameState } from './plain-state.js';
import { schemaOf, checkParams, setModelName, setCommandObserver, setFields, replaceFields, runCommand, cloneJSON, setModelContext, activeContext, setHistoryMode, collectInverses, jsonWithoutTables, schemaHasTable, tableCellCount, reservedCommandParams, reservedParamText, asAutoWrite } from './model.js';
import { schemaApiEntry, readSchemaModel } from './api/api-schema.js';
import { attachGesture } from './interaction/attach.js';
import { isGesture } from './interaction/define.js';
import { EXAMPLE_CHANNEL } from './example-channel.js';
import { requireKnownId } from './validate.js';
import { formatsOf } from './exporter.js';
import { openDialogSafely, commandErrorText } from './command-directives.js';
import { defineComputedSlots, bindComputed } from './computed.js';
import { derivedAccessor, evaluateDerived } from './derived.js';
import { checkAsyncTasks, defineAsyncTaskSlots, createAsyncTasks } from './async-task.js';
import { deferredSource } from './source-reader.js';
import { createFieldErrors } from './field-errors.js';
import { formatNumber } from './number-format.js';
import { setWriteGuard } from './write-guard.js';
import { closeColorPickersIn } from './color-picker.js';
import { createSessionEntry } from './session-state.js';
import { captureScroll, restoreScroll } from './scroll-memory.js';

/**
 * Was `view(ctx)` bekommt: die Kontextdienste und die Kennungen der Instanz.
 * `cssVars(map)` liest CSS-Variablen am Wurzelelement der Instanz.
 * `source` ist der Leser fremder Instanzen (`core/source.js`), derselbe, den
 * die `derived` des Models bekommen.
 * `session` outlives the view within the session (tab, phase and project
 * switch): for runtime objects that are neither model nor UI state. Keys with
 * `$` belong to the core.
 * `restored`: the kept UI state (`defineState(…, { keep })`) came back from
 * the view before. An `init` that fills such a field only does so without it.
 * @typedef {{ context: object,
 *   notify: (message: string, type?: string, titleKey?: string) => void,
 *   dialog: any, i18n: any, eventBus: any, instanceId: string, moduleId: string,
 *   cssVars: (map: Record<string, string>) => Record<string, string>,
 *   source: import('./source-reader.js').Source,
 *   instances?: import('./instances.js').ModuleInstances,
 *   session: import('./session-state.js').SessionEntry, readonly restored: boolean,
 *   openDialog: (ref: string, opts?: import('./command-directives.js').DialogOptions) => Promise<void>,
 *   history: { step: (dir: 'undo'|'redo') => boolean|Promise<boolean>, can: (dir: 'undo'|'redo') => boolean,
 *     amend: (fn: () => void) => void }|null }} ViewContext
 */
/**
 * `this` in den Gliedern eines `view`-Blocks. Die eigenen Glieder des Blocks
 * sind untereinander `any`. `fieldError(path)` ist die letzte Ablehnung des
 * `x-field` mit diesem Ausdruck (sonst `''`).
 * @template M, S
 * @typedef {{ model: M, state: S, t: (key: string, params?: object) => string,
 *   fieldError: (path: string, concretePath?: string) => string, moduleId: string, $refs: Record<string, HTMLElement>, $root: HTMLElement,
 *   $watch: Function, $nextTick: Function }} ViewThis
 */
/**
 * Der `view`-Block eines Moduls in der neuen Form. `computed: { name() {…} }`
 * liefert Ableitungen, als `this.<name>` lesbar.
 * @template M, S
 * @typedef {(ctx: ViewContext) => Record<string, any> & ThisType<Record<string, any> & ViewThis<M, S>>} ViewFn
 */
/**
 * Die Glieder eines view-Blocks: die Rückgabe der Funktion, bei einer Liste
 * von Teilen die Schnittmenge ihrer Rückgaben.
 * @template P
 * @typedef {P extends (ctx: any) => infer R ? R
 *   : P extends readonly ((ctx: any) => any)[] ? UnionToIntersection<ReturnType<P[number]>> : never} ViewMembersOf
 */
/**
 * @template U
 * @typedef {(U extends any ? (x: U) => void : never) extends (x: infer I) => void ? I : never} UnionToIntersection
 */
/** Zeilen eines Tabellen-Exports; die erste Zeile ist der Kopf. @typedef {(string|number|null)[][]} ExportRows */
/**
 * `this` in den Mappern eines `exports`-Blocks: die Komponente wie im
 * `view`-Block, dazu `cssVars` und `chartSVG` (Typ + Konfiguration → SVG-Text).
 * @template M, S
 * @typedef {ViewThis<M, S> & { cssVars: (map: Record<string, string>) => Record<string, string>,
 *   chartSVG: (type: string, config: object) => Promise<string> }} ExportThis
 */
/**
 * Der `exports`-Block eines Moduls: Mapper nach Datenform. Die Formate
 * folgen daraus (`core/exporter.js`).
 * @template M, S
 * @typedef {{ fileName?: string|(() => string),
 *   table?: () => ExportRows|Promise<ExportRows>,
 *   tables?: () => Record<string, ExportRows>|null|Promise<Record<string, ExportRows>|null>,
 *   tree?: () => unknown,
 *   image?: () => string|null|undefined|Promise<string|null|undefined>,
 *   document?: () => string|Promise<string> } & ThisType<Record<string, any> & ExportThis<M, S>>} ExportsDef
 */

/**
 * Eigenschaften samt Gettern/Settern übertragen. Spread und
 * `Object.assign` werten Getter einmal aus und kopieren den Wert — ein
 * berechneter Anzeigewert im Viewmodel wäre danach eingefroren.
 * @param {object} target @param {object} source @returns {object} target
 */
function copyMembers(target, source) {
  return Object.defineProperties(target, Object.getOwnPropertyDescriptors(source));
}

/** Erlaubte Schlüssel in `exports`; die Mapper darunter. */
const EXPORT_KEYS = ['fileName', 'table', 'tables', 'tree', 'image', 'document'];
const EXPORT_MAPPERS = ['table', 'tables', 'tree', 'image', 'document'];

/**
 * CSS-Variablen an `el`, getrimmt; fehlt eine, `''`.
 * @param {Element|null|undefined} el @param {Record<string, string>} map
 * @returns {Record<string, string>}
 */
function readCssVars(el, map) {
  const style = el ? getComputedStyle(el) : null;
  return Object.fromEntries(Object.entries(map).map(([key, name]) => [key, style ? style.getPropertyValue(name).trim() : '']));
}

/**
 * `exports` prüfen; wirft mit der Modul-Id.
 * @param {string} id @param {Record<string, unknown>} def @param {boolean} hasView
 */
function checkExports(id, def, hasView) {
  if (!hasView) throw new Error(`createModule(${id}): exports requires view`);
  if (def === null || typeof def !== 'object' || Array.isArray(def)) throw new Error(`createModule(${id}): exports must be an object`);
  for (const key of Object.keys(def)) {
    if (!EXPORT_KEYS.includes(key)) throw new Error(`createModule(${id}): exports.${key} is unknown (allowed: ${EXPORT_KEYS.join(', ')})`);
  }
  if (!EXPORT_MAPPERS.some((k) => def[k] !== undefined)) {
    throw new Error(`createModule(${id}): exports needs at least one of ${EXPORT_MAPPERS.join(', ')}`);
  }
  for (const key of EXPORT_MAPPERS) {
    if (def[key] !== undefined && typeof def[key] !== 'function') throw new Error(`createModule(${id}): exports.${key} must be a function`);
  }
  if (def.fileName !== undefined && typeof def.fileName !== 'string' && typeof def.fileName !== 'function') {
    throw new Error(`createModule(${id}): exports.fileName must be a string or a function`);
  }
}

/**
 * Der Lesezustand eines Schema-Models: die Felder ohne Ansichtsfelder, darüber
 * die Ableitungen und `asyncTasks`. Massenfelder kommen als Deskriptor, die
 * Zeilen nur, wenn `options.fields` sie nennt. Gemountet und ohne Mount gleich.
 * @param {object} entry aus `schemaApiEntry` @param {object} model
 * @param {object|undefined} options `{ fields?, rows? }`
 * @param {Record<string, any>} values Werte der Ableitungen nach Name
 * @param {string[]} bulk davon die Massenfelder
 * @param {object} [asyncTasks] Status der asynchronen Abläufe
 * @returns {object}
 * @throws {Error} wenn `options.rows` kaputt ist
 */
function assembleRead(entry, model, options, values, bulk, asyncTasks) {
  /** @type {Record<string, any>} */
  const extra = {};
  for (const [name, value] of Object.entries(values)) {
    if (bulk.includes(name)) {
      const rows = Array.isArray(value) ? value : [];
      const wanted = Array.isArray(options?.fields) && options.fields.includes(name);
      // Ohne angeforderte Zeilen genügt der Deskriptor: kein Klon der Zeilen.
      extra[name] = wanted ? cloneJSON(rows) : rows;
      extra[`${name}Columns`] = [...new Set(rows.flatMap((row) => Object.keys(row ?? {})))];
      continue;
    }
    extra[name] = value === undefined ? null : cloneJSON(value);
  }
  if (asyncTasks) extra.asyncTasks = asyncTasks;
  return readSchemaModel(entry, model, options, extra);
}

/**
 * Der Status der asynchronen Abläufe im Ruhezustand, wie `readStatus()` ihn vor dem ersten Lauf liefert.
 * @param {Record<string, { auto?: boolean }>} defs
 * @returns {Record<string, object>}
 */
function idleTaskStatus(defs) {
  return Object.fromEntries(Object.entries(defs).map(([name, def]) => {
    const base = { running: false, progress: null, error: null };
    return [name, def.auto ? { ...base, value: null } : base];
  }));
}

/**
 * The success message of an example whose hook also changed other instances
 * (`beforeLoadExample` writing through `interact`): one toast that names them,
 * worded like the background-change toast, and offers to open the first. It
 * replaces the background toast those changes would otherwise raise.
 * @param {{ i18n: { t: (key: string, params?: object) => string },
 *   instances?: { list: () => Array<{ instanceId: string, moduleId: string, title: string }>,
 *     interact: (stack: any) => Promise<any> },
 *   notify?: (message: string, type?: string, icon?: string|null, options?: object) => void }} ctx
 * @param {string} title the example's title
 * @param {string[]} ids the changed instances that were not displayed
 * @returns {boolean} false when none of them exists any more (the caller shows the plain message)
 */
function notifyExampleWithChanges(ctx, title, ids) {
  if (ids.length === 0 || !ctx.instances) return false;
  const records = ctx.instances.list();
  const present = ids.map((id) => records.find((r) => r.instanceId === id)).filter(Boolean);
  if (present.length === 0) return false;
  const t = (/** @type {string} */ key, /** @type {object} */ params) => ctx.i18n.t(key, params);
  let changed;
  if (present.length === 1) {
    const module = t(`modules.${present[0].moduleId}.name`);
    changed = present[0].title
      ? t('api.backgroundChange.one', { module, name: present[0].title })
      : t('api.backgroundChange.oneUnnamed', { module });
  } else {
    changed = t('api.backgroundChange.many', { n: present.length });
  }
  const first = present[0].instanceId;
  ctx.notify?.(t('moduleHelp.exampleLoadedChanged', { title, changed }), 'success', null, {
    action: {
      label: t('api.backgroundChange.show'),
      // The same navigation as the background toast (`host.openInstance`).
      onClick: () => ctx.instances?.interact([{ op: 'instance.open', instance: first }])
        .catch((/** @type {any} */ err) => console.warn('[createModule] opening the changed instance failed', err)),
    },
  });
  return true;
}

/**
 * Changes the example loader collected but does not name in a message of its
 * own: they get the background toast after all.
 * @param {import('./example-channel.js').ExampleChannel|undefined} channel
 * @param {string[]} ids
 * @returns {void}
 */
function notifyLeftover(channel, ids) {
  if (!channel || ids.length === 0) return;
  try {
    channel.notifyBackground(ids.splice(0));
  } catch (err) {
    console.warn('[createModule] background-change toast failed', err);
  }
}

/**
 * Wird die Hülle nach einem Neuaufbau wieder belebt? Ja, wenn sie im Dokument
 * hängt oder ihre Komponente noch lebt — eine Einhängung ohne Dokument (etwa
 * beim Laden von Beispielen im Hintergrund) war nie eingehängt und behält ihr
 * Model. Nein für eine gelöste Hülle (Instanz eines anderen Reiters): Alpine hat
 * ihre Komponente beim Lösen abgeräumt.
 * @param {HTMLElement} container
 * @returns {boolean}
 */
function keepsAlive(container) {
  if (container.isConnected) return true;
  const root = container.querySelector('[x-data]');
  if (!root) return false;
  try { return Boolean(alpine().$data(root)?.model); } catch { return false; }
}

/**
 * Alpine retains named factories for the session. Release the factory's view
 * and model references when the module instance is destroyed.
 * @param {string} name @param {() => object} factory
 * @returns {() => void}
 */
function registerViewFactory(name, factory) {
  const view = { create: factory };
  alpine().data(name, () => view.create?.());
  return () => { view.create = null; };
}

/**
 * The results of the `auto` tasks of a component.
 * @param {any} vm the component, null if there is none
 * @param {Record<string, { auto?: boolean }>} defs
 * @returns {Record<string, any>}
 */
function autoTaskValues(vm, defs) {
  const names = vm?._asyncTasks ? Object.keys(defs).filter((name) => defs[name].auto) : [];
  return Object.fromEntries(names.map((name) => [name, alpine().raw(vm._asyncTasks[name].value)]));
}

/**
 * The results of the finished manual tasks of a component.
 * @param {any} vm
 * @param {Record<string, { auto?: boolean }>} defs
 * @returns {Record<string, any>}
 */
function manualTaskValues(vm, defs) {
  const names = Object.keys(defs).filter((name) => !defs[name].auto && vm._asyncTasks[name].value !== null);
  return Object.fromEntries(names.map((name) => [name, alpine().raw(vm._asyncTasks[name].value)]));
}

/** @param {any} a @param {any} b @returns {boolean} the same saved state */
const sameState = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * A saved state with other view fields, in the current version of the model.
 * @param {any} Model @param {any} saved @param {object} viewFields
 * @returns {object}
 */
const withViewFields = (Model, saved, viewFields) => ({
  ...(saved?._schema?.version === Model.schema.version ? saved : loadModel(Model, saved).toJSON()),
  ...viewFields,
});

/**
 * Die Zellfunktionen der `derived`-Einträge eines Viewmodels. Jeder Eintrag
 * rechnet auf `vm.model`; `d.<name>` liest die Zelle eines anderen. Ein Zyklus
 * und der Fehler eines gelesenen Eintrags werfen wie ohne Mount (`evaluateDerived`).
 * @param {any} vm reaktive Komponente
 * @param {Record<string, Function>} defs `Model.schema.derived`
 * @param {import('./source-reader.js').Source} src Leser fremder Instanzen
 * @param {(key: string, params?: object) => string} t Übersetzung des Moduls (aktive Sprache)
 * @returns {Record<string, () => any>}
 */
function derivedCells(vm, defs, src, t) {
  const names = Object.keys(defs);
  /** @type {string[]} */
  const evaluating = [];
  const failed = new Set();
  const d = derivedAccessor(names, (name) => {
    const at = evaluating.indexOf(name);
    if (at !== -1) throw new Error(`derived cycle: ${[...evaluating.slice(at), name].join(' → ')}`);
    const value = vm[name];
    if (failed.has(name)) throw new Error(value.error);
    return value;
  });
  return Object.fromEntries(names.map((name) => [name, () => {
    evaluating.push(name);
    try {
      const value = defs[name].call(vm.model, src, d, t);
      failed.delete(name);
      return value;
    } catch (err) {
      failed.add(name);
      throw err;
    } finally {
      evaluating.pop();
    }
  }]));
}

/**
 * Die Mitglieder, die ein Schema-Modul zusätzlich bekommt: `moduleId` (für
 * `x-field`), `read()` und je Viewmodel-Kommando eine geprüfte Methode.
 * @param {string} moduleId @param {object} entry @param {Record<string, object>} vmCommands
 * @param {string[]} [readNames] die `derived` des Models — `read()` liefert jedes; die `computed` des view-Blocks bleiben Ansichtshilfen
 * @param {string[]} [bulk] davon die Massenfelder
 * @param {((model: any, options?: object) => object)} [ownRead] eigene Lesefläche (`base.read`)
 * @returns {object}
 */
function schemaMembers(moduleId, entry, vmCommands, readNames = [], bulk = [], ownRead = undefined) {
  const members = {
    moduleId,
    /** Lesefläche aus dem Schema (api-schema.js) oder aus `base.read` */
    read(options) {
      // Rohes Model: Lesen in einem Effekt legt keine Abhängigkeit je Kopf, Formel oder Zelle an.
      if (ownRead) return ownRead(alpine().raw(this.model), options);
      const values = Object.fromEntries(readNames.map((name) => [name, this[name]]));
      return assembleRead(entry, this.model, options, values, bulk,
        this._asyncTaskHost ? this._asyncTaskHost.readStatus() : undefined);
    },
  };
  for (const [name, def] of Object.entries(vmCommands)) {
    members[name] = function viewmodelCommand(cmd) { return runCommand(name, def, this, this.model, cmd); };
  }
  return members;
}

/**
 * Das Kommando einer Geste auf dem reaktiven Model ausführen — Model- oder
 * Viewmodel-Kommando, wie die API (Spec C §6).
 * @param {object} vm reaktives Viewmodel (Alpine-Zustand der Instanz)
 * @param {Record<string, object>} vmCommands
 * @param {string} name @param {object} args
 * @returns {any} Ergebnis von `run`
 * @throws {Error} unbekanntes Kommando oder Prüfung in `runCommand`
 */
function executeCommand(vm, vmCommands, name, args) {
  const commands = schemaOf(vm.model)?.commands ?? {};
  if (Object.hasOwn(commands, name)) return vm.model[name](args);
  if (Object.hasOwn(vmCommands, name)) return vm[name](args);
  return requireKnownId('command', name, [...Object.keys(commands), ...Object.keys(vmCommands)]);
}

/** Glieder, die createModule selbst setzt — kein view-Glied, computed, Feld, Kommando oder Task darf so heißen. */
const RESERVED_MEMBERS = Object.freeze(['model', 'state', 't', 'fieldError', 'moduleId', 'read', 'cssVars', 'chartSVG', 'changeRoute', '_ui', '_asyncTasks', '_asyncTaskHost', '_agentComputed', 'asyncTasks']);
/** Window of the coalesced save for models with `table()` (ms). */
const PERSIST_DEBOUNCE_MS = 150;
/**
 * Up to this many table cells the first change after a pause is saved at once
 * (leading edge), so a reload right after it cannot lose it; further changes
 * within the window end in one trailing save. A save copies every table
 * (`toJSON`, then `structuredClone` in the stateManager and again in IndexedDB):
 * 100 000 cells cost a few ms, 2 000 000 (100 000 × 20) some 50 ms in Node and more
 * in the browser. Above the limit the save stays trailing only, as before, so it
 * does not run inside the change before the paint and is never paid twice per
 * burst; the unload flush (`stateManager` → `flushPendingWork`) covers the window.
 */
const PERSIST_AT_ONCE_MAX_CELLS = 100_000;
/** Lebenszyklus des view-Blocks — als Name eines computed, Felds, Kommandos oder Tasks gesperrt. */
const LIFECYCLE = Object.freeze(['init', 'destroy']);

/**
 * Die Teile des view-Blocks als Liste: eine Funktion oder eine Liste von Funktionen.
 * @param {string} id @param {unknown} view
 * @returns {Function[]}
 * @throws {Error} leere Liste oder ein Teil, der keine Funktion ist
 */
function viewParts(id, view) {
  if (view === undefined || view === null) return [];
  if (!Array.isArray(view)) {
    if (typeof view !== 'function') throw new Error(`createModule(${id}): view must be a function or a list of functions`);
    return [view];
  }
  if (view.length === 0) throw new Error(`createModule(${id}): view must not be an empty list`);
  view.forEach((part, i) => {
    if (typeof part !== 'function') throw new Error(`createModule(${id}): view[${i}] must be a function`);
  });
  return view;
}

/**
 * Den view-Block einmal mit einem Probe-Kontext bauen, Teil für Teil, und
 * seine Glieder und `computed` lesen, ohne dass ein Getter läuft. Liest ein
 * Teil `ctx` außerhalb seiner Glieder, wirft die Probe. Jeder Name gehört
 * genau einer Herkunft: Feld, Ansichtsfeld, Kommando, `derived`, reserviertes
 * Glied oder ein Teil des Blocks; `init` und `destroy` darf jeder Teil haben.
 * @param {string} id @param {Function[]} views die Teile (`viewParts`)
 * @param {{ derived?: string[], fields?: string[], viewFields?: string[], modelCommands?: string[], vmCommands?: string[] }} [names]
 * @returns {{ members: string[], computed: Record<string, Function> }}
 * @throws {Error} reservierter Name, `computed` ohne Funktion, Kollision, Zugriff auf ctx
 */
function computedDefsOf(id, views, names = {}) {
  const { derived = [], fields = [], viewFields = [], modelCommands = [], vmCommands = [] } = names;
  const probe = new Proxy({}, {
    get: (_t, prop) => { throw new Error(`createModule(${id}): view(ctx) reads ctx.${String(prop)} while the module is created — read ctx only inside members`); },
  });
  /** @type {Map<string, string>} Name → Herkunft */
  const taken = new Map([
    ...fields.map((n) => [n, 'field']),
    ...viewFields.map((n) => [n, 'view field']),
    ...modelCommands.map((n) => [n, 'model command']),
    ...vmCommands.map((n) => [n, 'viewmodel command']),
  ]);
  /** @type {Map<string, string>} Name → Teil des Blocks, der ihn trägt */
  const own = new Map();
  /** @type {Record<string, Function>} */
  const defs = {};
  /** @param {string} msg @returns {never} */
  const fail = (msg) => { throw new Error(`createModule(${id}): ${msg}`); };
  views.forEach((view, i) => {
    // Im Text der Teil, aus dem der Name stammt: `view[1] member x`; ein einzelner Block wie bisher.
    const member = views.length > 1 ? `view[${i}] member` : 'view member';
    const computed = views.length > 1 ? `view[${i}] computed` : 'computed';
    const block = view(probe);
    if (block === null || typeof block !== 'object') fail(`${views.length > 1 ? `view[${i}]` : 'view'} must return an object`);
    const memberNames = Object.keys(block).filter((n) => n !== 'computed' && !LIFECYCLE.includes(n));
    for (const name of memberNames) {
      if (RESERVED_MEMBERS.includes(name)) fail(`${member} ${name} is reserved`);
      if (derived.includes(name)) fail(`${member} ${name} collides with derived`);
      if (taken.has(name)) fail(`${member} ${name} collides with ${taken.get(name)}`);
      if (own.has(name)) fail(`${member} ${name} collides with ${own.get(name)}`);
    }
    const desc = Object.getOwnPropertyDescriptor(block, 'computed');
    /** @type {Record<string, Function>} */
    const partDefs = desc ? (desc.value ?? {}) : {};
    for (const [name, fn] of Object.entries(partDefs)) {
      if (typeof fn !== 'function') fail(`${computed} ${name} must be a function`);
      if (derived.includes(name)) fail(`${computed} ${name} collides with derived`);
      if (Object.hasOwn(block, name) || RESERVED_MEMBERS.includes(name) || LIFECYCLE.includes(name)) {
        fail(`${computed} ${name} collides with a member of the view block`);
      }
      const origin = taken.get(name);
      if (origin === 'field' || origin === 'view field') fail(`field ${name} collides with computed`);
      if (origin) fail(`${computed} ${name} collides with ${origin}`);
      if (own.has(name)) fail(`${computed} ${name} collides with ${own.get(name)}`);
    }
    for (const name of memberNames) own.set(name, member);
    for (const name of Object.keys(partDefs)) own.set(name, computed);
    Object.assign(defs, partDefs);
  });
  const members = [...own].filter(([name]) => !Object.hasOwn(defs, name)).map(([name]) => name);
  return { members, computed: defs };
}

/**
 * Namen gegen die reservierten Glieder prüfen.
 * @param {string} id @param {string} kind `field` oder `command` @param {string[]} names
 * @returns {void}
 */
function checkReserved(id, kind, names) {
  for (const name of names) {
    if (RESERVED_MEMBERS.includes(name) || LIFECYCLE.includes(name)) throw new Error(`createModule(${id}): ${kind} ${name} is reserved`);
  }
}

/** Was in der neuen Form aus module.js kommt oder entfällt — nie in config. */
const NOT_IN_CONFIG = ['id', 'version', 'icon', 'phase', 'allowedPhases', 'engine', 'meta', 'templateUrl'];
/** Felder aus module.js, die die Instanz trägt (wie bisher aus config). */
const FROM_DESCRIPTOR = ['id', 'version', 'icon', 'phase', 'allowedPhases'];

// base.createDefault(context) — optional factory for the model of an empty instance.
// base.descriptor — module.js-Beschreibung, Pflicht: liefert
// id/version/icon/phase/allowedPhases; Template unter resources/view.html;
// immer Alpine (aus core/alpine-instance.js, erst beim Einhängen gelesen).
// base.view(ctx) — neue Form statt base.data(module, t): liefert Getter und
// Handler; `this` ist die Komponente mit model, state, t. Auch eine Liste von
// Teilen `[a, b]`: Glieder und computed werden zusammengeführt, ein Name darf
// nur einmal vorkommen; init läuft je Teil in Reihenfolge, destroy umgekehrt.
// base.State — UI-State aus defineState, nur zusammen mit view.
// Model.schema.derived — Ableitungen des Models, im Viewmodel als Zellen `this.<name>`, in read()
// als Lesefelder; derivedBulk sind ihre Massenfelder. Ohne Mount: loadDetached/readDetached.
// computed im view-Block sind Ansichtshilfen und stehen nicht in read().
// base.asyncTasks — asynchrone Abläufe (core/async-task.js), nur mit view und defineModel; Wert unter dem Namen, Status unter _asyncTasks.
// base.exports — Mapper nach Datenform (table/tables/tree/image, fileName),
// nur mit view; daraus entstehen Export-Menü und Dateien (core/exporter.js).
// base.forms — Namensraum von viewmodel/forms.js (defineForm), für
// x-command-form mit data-command-form-schema; Vorgabe {}.
// base.onCommand(name, { instanceId, eventBus }) — nach jedem Kommando des
// Models (auch geschachtelt, auch Umkehr-Kommandos beim Rückgängig), im Mount
// wie am Model aus loadDetached; nach setState/applyRemoteState mit name null.
// ctx.history im view-Block (nur mit history): step(dir)/can(dir) des Verlaufs.
// base.ownToolbar (boolean) — Verlauf und Export stehen in der eigenen
// Werkzeugleiste; die Leiste des Arbeitsbereichs zeigt sie nicht.
// base.read(model, options) — eigene Lesefläche statt der aus dem Schema:
// eingehängt `read(options)`, ohne Mount `readDetached`. Für Models, deren
// Felder Tabellen tragen und nur in Teilen gelesen werden (Arbeitsblatt).
// base.readStored(saved, options) — Lesen eines gespeicherten Stands der
// aktuellen Version ohne Model (core/instances.js); landet als `readStored` am Modul.
// base.readFields — die Felder der eigenen Lesefläche für `describe` (nur mit `read`).
/**
 * Ein Modul aus Model, Viewmodel und Template bauen.
 * @template {((ctx: any) => any) | ((ctx: any) => any)[]} P
 * @template [T={}]
 * @param {{ view?: P, asyncTasks?: T } & Record<string, any>} base
 * @returns {Record<string, any> & { readonly __view?: ViewMembersOf<P>, readonly __asyncTasks?: T }}
 */
export function createModule(base) {
  const { config = {}, descriptor, Model, State: UiState, data, view, afterMount, beforeLoadExample, fromExample, createDefault, gestures = [], forms = {}, exports: exportsDef, asyncTasks: taskDefs = {}, history, onCommand, ownToolbar = false, read: ownRead, readStored, readFields } = base;
  if (!descriptor) throw new Error('createModule: descriptor (module.js) is required');
  for (const key of NOT_IN_CONFIG) {
    if (Object.hasOwn(config, key)) {
      throw new Error(`createModule ${descriptor.id}: config.${key} gehört nicht in config — ${FROM_DESCRIPTOR.includes(key) ? 'steht in module.js' : 'entfällt in der neuen Form'}`);
    }
  }
  const id = descriptor.id;
  const views = viewParts(id, view);
  if (data && view) throw new Error(`createModule(${id}): data and view are mutually exclusive`);
  if (UiState && !view) throw new Error(`createModule(${id}): State requires view`);
  if (Object.hasOwn(base, 'readComputed')) throw new Error(`createModule(${id}): readComputed is gone — computed is not readable`);
  if (Object.hasOwn(base, 'readBulk')) throw new Error(`createModule(${id}): readBulk is gone — use derivedBulk in the Model`);
  const taskNames = Object.keys(taskDefs);
  if (taskNames.length > 0 && !view) throw new Error(`createModule(${id}): asyncTasks needs view`);
  const schema = schemaOf(Model);
  const derivedDefs = schema?.derived ?? {};
  const derivedList = Object.keys(derivedDefs);
  const derivedBulk = [...(schema?.derivedBulk ?? [])];
  if (fromExample !== undefined && typeof fromExample !== 'function') throw new Error(`createModule(${id}): fromExample must be a function`);
  if (fromExample && beforeLoadExample) throw new Error(`createModule(${id}): fromExample and beforeLoadExample are exclusive`);
  if (exportsDef !== undefined) checkExports(id, exportsDef, Boolean(view));
  if (onCommand !== undefined && typeof onCommand !== 'function') throw new Error(`createModule(${id}): onCommand must be a function`);
  if (typeof ownToolbar !== 'boolean') throw new Error(`createModule(${id}): ownToolbar must be a boolean`);
  if (ownRead !== undefined && typeof ownRead !== 'function') throw new Error(`createModule(${id}): read must be a function`);
  if (readStored !== undefined && typeof readStored !== 'function') throw new Error(`createModule(${id}): readStored must be a function`);
  if (ownRead && !schemaOf(Model)) throw new Error(`createModule(${id}): read needs a defineModel Model`);
  if (readFields !== undefined && !ownRead) throw new Error(`createModule(${id}): readFields needs read`);
  if (history !== undefined && history !== true && !(history && typeof history === 'object'
    && Number.isInteger(history.depth ?? 50) && (history.depth ?? 50) >= 1
    && (history.mode === undefined || history.mode === 'inverse'))) {
    throw new Error(`createModule(${id}): history must be true or { mode?: 'inverse', depth?: integer >= 1 }`);
  }
  // Verlauf mit Umkehrung (P4): Schritte sind Umkehr-Kommandos statt Abzüge des Models.
  const tableModel = schemaHasTable(schema);
  const inverseHistory = Boolean(history && history !== true && history.mode === 'inverse');
  const historyOptions = history ? Object.freeze({
    mode: /** @type {'snapshot'|'inverse'} */ (inverseHistory ? 'inverse' : 'snapshot'),
    depth: history === true ? undefined : history.depth,
  }) : null;

  function observeDetached(model, { instanceId, eventBus, stateManager, onInverses }) {
    if (!schema) return;
    setModelContext(model, activeContext(stateManager));
    setWriteGuard(model, () => stateManager?.isCompleted?.() ? 'the project is completed and read-only' : null);
    setCommandObserver(model, (command, args, result, inverses, writes = 0) => {
      if (inverses) onInverses?.(inverses, writes);
      eventBus?.emit?.('command:executed', { instanceId, command, args, result });
      onCommand?.(command, { instanceId, eventBus });
    });
  }

  function restoreModel(model, state, context) {
    const fresh = initialModel(Model, state, createDefault, context);
    if (schema) replaceFields(model, fresh);
    else Object.assign(model, fresh);
  }

  if (inverseHistory && !schemaOf(Model)) throw new Error(`createModule(${id}): history mode inverse needs a defineModel Model`);
  if (inverseHistory) {
    const [hit] = reservedCommandParams(schema);
    if (hit) throw new Error(`createModule(${id}): ${reservedParamText(hit)}`);
  }
  if (history && !inverseHistory && schemaHasTable(schema)) throw new Error(`createModule(${id}): a table() schema needs history mode inverse (snapshot history would serialize the tables on every change)`);
  if (history && config.manualPersist === true) throw new Error(`createModule(${id}): history cannot be combined with manualPersist (the history records through the automatic persist)`);
  // ownToolbar: Verlauf und Export stehen in der Werkzeugleiste des Moduls. Die
  // Aktionen bleiben (Strg+Z des Arbeitsbereichs sucht `history`), die Leiste
  // des Arbeitsbereichs zeigt sie nicht (`hidden`).
  const hidden = ownToolbar ? { hidden: true } : {};
  const historyActions = history ? [
    { icon: 'action.undo', title: 'history.undo', history: 'undo', ...hidden },
    { icon: 'action.redo', title: 'history.redo', history: 'redo', ...hidden },
  ] : [];
  const actions = (exportsDef === undefined && !history) ? (config.actions ?? []) : [
    ...(config.actions ?? []),
    ...historyActions,
    ...(exportsDef === undefined ? [] : [{
      icon: 'action.download',
      title: 'export.label',
      ...hidden,
      children: formatsOf(exportsDef).map((fmt) => ({ icon: `format.${fmt}`, title: `export.${fmt}`, export: fmt })),
    }]),
  ];
  gestures.forEach((g, i) => {
    if (!isGesture(g)) throw new Error(`createModule ${id}: gestures[${i}] is not a defineGesture result`);
  });
  const placement = { engine: 'alpine', ...Object.fromEntries(FROM_DESCRIPTOR.filter((k) => descriptor[k] !== undefined).map((k) => [k, descriptor[k]])) };
  if (schema) setModelName(Model, id);
  const vmCommands = base.commands ?? {};
  if (!schema && Object.keys(vmCommands).length > 0) {
    throw new Error(`createModule ${id}: commands need a defineModel Model`);
  }
  // Kollisionen des view-Blocks gelten immer, nicht erst mit Tasks: ein Glied
  // überschriebe sonst still ein gleichnamiges Viewmodel-Kommando.
  const probed = computedDefsOf(id, views, {
    derived: derivedList,
    fields: Object.keys(schema?.fields ?? {}),
    viewFields: Object.keys(schema?.view ?? {}),
    modelCommands: Object.keys(schema?.commands ?? {}),
    vmCommands: Object.keys(vmCommands),
  });
  const computedNames = Object.keys(probed.computed);
  if (schema) {
    const fieldNames = [...Object.keys(schema.fields), ...Object.keys(schema.view)];
    checkReserved(id, 'field', fieldNames);
    checkReserved(id, 'command', [...Object.keys(schema.commands), ...Object.keys(vmCommands)]);
    checkReserved(id, 'derived', derivedList);
    // Oberfläche und API lösten einen gemeinsamen Namen verschieden auf.
    for (const name of Object.keys(vmCommands)) {
      if (Object.hasOwn(schema.commands, name)) throw new Error(`createModule(${id}): command ${name} is both a model and a viewmodel command`);
      if (derivedList.includes(name)) throw new Error(`createModule(${id}): command ${name} collides with derived`);
    }
    for (const name of fieldNames) {
      const base = name.endsWith('Columns') ? name.slice(0, -'Columns'.length) : null;
      if (base !== null && derivedBulk.includes(base)) {
        throw new Error(`createModule(${id}): field ${name} collides with derivedBulk ${base}`);
      }
    }
  }
  if (taskNames.length > 0) {
    if (!schema) throw new Error(`createModule(${id}): asyncTasks need a defineModel Model`);
    checkAsyncTasks(`createModule(${id})`, taskDefs, {
      ...Object.fromEntries(Object.keys(schema.fields).map((n) => [n, 'field'])),
      ...Object.fromEntries(Object.keys(schema.view).map((n) => [n, 'field'])),
      ...Object.fromEntries(Object.keys(schema.commands).map((n) => [n, 'command'])),
      ...Object.fromEntries(Object.keys(vmCommands).map((n) => [n, 'command'])),
      ...Object.fromEntries(probed.members.map((n) => [n, 'view member'])),
      ...Object.fromEntries(computedNames.map((n) => [n, 'computed'])),
      ...Object.fromEntries(derivedList.map((n) => [n, 'derived'])),
      ...Object.fromEntries([...RESERVED_MEMBERS, ...LIFECYCLE].map((n) => [n, 'view member'])),
    });
  }
  const apiEntry = schema ? schemaApiEntry(Model, vmCommands, { asyncTasks: taskDefs }) : undefined;
  // Eigene Lesefläche: `describe` nennt ihre Felder statt der des Schemas.
  if (apiEntry && readFields) apiEntry.fields = structuredClone(readFields);
  // Zellen im Viewmodel: erst die Ableitungen des Models, dann die computed des view-Blocks.
  const cellNames = [...derivedList, ...computedNames];
  const i18nKey = `modules.${  id}`;
  // Derive the template URL from document.baseURI so the key is stable whether
  // the app runs unbundled or from app.min.js (where import.meta.url → bundle path).
  // Resolved at the first mount: the definition alone never touches the document.
  /** @type {string|null} */
  let tplKey = null;
  const templateKeyOnce = () => (tplKey ??= templateKey(new URL(`js/modules/${id}/resources/view.html`, document.baseURI).href));
  // Alpine's CSP build parses the x-data expression, so the component name must be a
  // valid JS identifier — a kebab-case id like "triz-resources" would be read as the
  // subtraction "triz - resources". Register/reference Alpine components in camelCase.
  const alpineName = id.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());

  /**
   * Clone the module template and rebind its root `x-data` from the shared,
   * module-level component name to a per-INSTANCE name.
   *
   * Every instance of the same module would otherwise register Alpine.data()
   * under the same `alpineName` (last write wins). When Alpine re-initialises a
   * re-attached instance on a phase switch, every `[x-data="<module>"]` node then
   * resolves to the LAST-registered instance's factory — so an earlier instance
   * re-inits as the wrong instance, mounting into the wrong container and
   * cross-contaminating state (the "two Datensammlung tabs" bug: first tab empty,
   * last tab renders two grids). A unique name per instanceId keeps each
   * container bound to its own factory.
   *
   * @param {string} uniqueName  per-instance Alpine component name
   * @returns {Node[]}
   */
  function cloneForInstance(uniqueName) {
    const nodes = cloneTemplate(templateKeyOnce());
    for (const node of nodes) {
      if (node.nodeType !== 1) continue; // ELEMENT_NODE
      if (node.getAttribute('x-data') === alpineName) node.setAttribute('x-data', uniqueName);
      node.querySelectorAll(`[x-data="${alpineName}"]`).forEach(el => el.setAttribute('x-data', uniqueName));
    }
    return nodes;
  }

  const m = {
    i18nKey,
    ...placement,
    ...config,
    apiEntry,
    Model,
    historyOptions,
    restoreModel,
    /**
     * Ein Model ohne Mount laden: gespeicherter Zustand oder die Vorgabe
     * (`createDefault`), im Kontext des Projekts. Kommandos melden
     * `command:executed` mit `instanceId` wie im Mount.
     * @param {object|null|undefined} json gespeicherter Zustand
     * @param {{ instanceId: string, eventBus?: any, stateManager?: any, onInverses?: (inverses: object[], writes: number) => void }} services
     *   `onInverses` gets the inverse commands of each command (`recordInverse`) and how often it wrote content
     * @returns {object} das Model
     */
    loadDetached(json, { instanceId, eventBus, stateManager, onInverses } = /** @type {any} */ ({})) {
      const model = initialModel(Model, json, createDefault, { instanceId, eventBus, stateManager });
      observeDetached(model, { instanceId, eventBus, stateManager, onInverses });
      return model;
    },
    /** Undo works on saved states, not on inverse commands (`core/instances.js` keeps those of a closed instance). */
    snapshotHistory: Boolean(history) && !inverseHistory,
    /**
     * Der Lesezustand eines Models ohne Mount, gleich dem gemounteten `read()`:
     * Felder ohne Ansichtsfelder, die Ableitungen des Models, `asyncTasks` im Ruhezustand.
     * @param {object} model aus `loadDetached`
     * @param {import('./source-reader.js').Source} src Leser fremder Instanzen (wie eingehängt)
     * @param {object} [options] `{ fields?, rows? }`
     * @param {{ tf: (prefix: string) => Function }} [i18n] Übersetzer; ohne ihn bekommen Ableitungen kein `t`
     * @param {object} [taskStatus] current public task status of an existing host
     * @returns {object}
     * @throws {Error} ohne Schema-Model oder wenn `options.rows` kaputt ist
     */
    readDetached(model, src, options, i18n, taskStatus) {
      if (!apiEntry) throw new Error(`createModule(${id}): readDetached needs a defineModel Model`);
      if (ownRead) return ownRead(model, options);
      return assembleRead(apiEntry, model, options, evaluateDerived(model, src, undefined, i18n ? i18n.tf(i18nKey) : undefined), derivedBulk,
        taskNames.length > 0 ? taskStatus ?? idleTaskStatus(taskDefs) : undefined);
    },
    // Methode, nicht Pfeil: die neue Form braucht die aktive Sprache der Instanz.
    // hasModuleHelp/hasModuleReferences: einmal beim Erzeugen ausgewertet. Das
    // genügt — der Katalog (#module-resources, HELP/REFS) ist statisch und vor
    // dem ersten createModule gesetzt.
    ...(readStored ? { readStored } : {}),
    help: hasModuleHelp(id) ? function help() { return getModuleHelp(id, this._context?.i18n?.getLanguage()); } : undefined,
    references: hasModuleReferences(id) ? () => getModuleReferences(id) : undefined,

    _container: null,
    _context: null,
    _tmpl: null,
    _gestureDetach: [],
    /** Models with table(): a remote state is being applied, saving it back is pointless. */
    _applyingRemote: false,
    /** @type {string|null} Other models: the remote state just applied, not to be saved back. */
    _remoteJson: null,
    /** `historyAmend` is running. */
    _amendingHistory: false,
    /** @type {{ state: object|null }|null} The saved state when the component was torn down. */
    _leftAt: null,
    /** @type {import('./session-state.js').SessionEntry} What the view leaves behind for its return. */
    _session: createSessionEntry(),
    /** The running component got the kept UI state of the one before. */
    _restored: false,
    /** @type {{ pending: () => boolean, cancel: () => void }|null} Scroll positions being set again. */
    _scrollRestore: null,
    /** A remote state arrived while the component was torn down. */
    _remoteMissed: false,
    /** @type {ModuleHistory|null} */
    _history: null,
    /** @type {import('./instance-models.js').InstanceModel|null} */
    _modelRecord: null,
    /** @type {{ canUndo: boolean, canRedo: boolean }|null} */
    _historyFlags: null,
    /** @type {{ split: () => void, detach: () => void }|null} */
    _fieldSteps: null,
    /** Ob `historyBegin` den offenen Schritt geöffnet hat. */
    _historyGroup: false,
    /** @type {import('./detached-history.js').Chain|null} Undo steps written while the instance was closed. */
    _detachedSteps: null,
    /** @type {{ state: object, steps: import('./detached-history.js').Chain }|null} The steps taken over by `init`, until `setState`. */
    _openedWith: null,
    /** The last of them belongs to a run that is still going on. */
    _joinDetached: false,
    /** An automatic change is running (`_asFollowUp`). */
    _followUp: false,

    async init(container, context) {
      this._container = container;
      this._context = context;
      this._persistenceDisarmed = false;
      this._session = context?.session ?? createSessionEntry();
      // Das Projekt, dem die Instanz gehört: nach einem Wechsel schreibt ihr Abbau nicht ins neue.
      this._ownProject = context?.stateManager?.getActiveProjectId?.();
      this._ownProjectEpoch = context?.stateManager?.getProjectEpoch?.();
      this._modelRecord = context.modelRecord ?? null;
      if (history) {
        this._history = this._modelRecord ? this._modelRecord.draftHistory ?? this._modelRecord.history : new ModuleHistory(historyOptions);
        this._historyFlags = alpine().reactive({ canUndo: false, canRedo: false });
      }

      // Per-instance Alpine component name — see cloneForInstance() for why the
      // shared module-level name causes multi-instance cross-contamination.
      // instanceId is a UUID; strip non-identifier chars so the CSP x-data parser
      // reads it as a single identifier (alpineName prefix guarantees a letter start).
      const uniqueName = `${alpineName}_${String(context.instanceId).replace(/[^a-zA-Z0-9]/g, '')}`;
      this._alpineName = uniqueName;

      const saved = context.stateManager.getModuleState(context.instanceId);
      const state = this._modelRecord?.model ?? initialModel(Model, saved, createDefault, context);

      if (!container.id) container.id = `${id  }-${  context.instanceId}`;

      const module = this;
      const _t = module._context.i18n.tf(i18nKey);
      /** @param {unknown} err @returns {string} its text for the user */
      const errorText = (err) => commandErrorText({ i18n: context.i18n, moduleId: id }, err);

      const dataCtxTarget = {};
      let dataResult;
      let computedDefs = null;
      // The agent can evaluate a view computation with its own synchronous
      // source while ordinary UI effects keep the mounted source and cache.
      const liveSource = view || derivedList.length > 0 ? deferredSource(context.stateManager) : null;
      let computedSource = liveSource;
      const source = liveSource && Object.freeze({
        read: (id, opts) => computedSource.read(id, opts),
        list: (opts) => computedSource.list(opts),
        ensureLoaded: (id) => computedSource.ensureLoaded(id),
      });
      /** @type {Function[]} */
      const partInits = [];
      /** @type {Function[]} */
      const partDestroys = [];
      if (view) {
        // Neue Form: kein `module`, nur die Dienste und Kennungen.
        const viewCtx = {
          context,
          notify: (...args) => context.notify(...args),
          dialog: context.dialog,
          i18n: context.i18n,
          eventBus: context.eventBus,
          instanceId: context.instanceId,
          moduleId: id,
          source,
          instances: context.instances,
          session: module._session,
          get restored() { return module._restored; },
          cssVars: (map) => readCssVars(container.querySelector('[x-data]'), map),
          openDialog: (ref, opts) => openDialogSafely(alpine(), container.querySelector('[x-data]'), ref, opts),
          history: history ? {
            step: (dir) => module.historyStep(dir),
            can: (dir) => module.historyCan(dir),
            amend: (fn) => module.historyAmend(fn),
          } : null,
        };
        // Teile nacheinander bauen und zusammenführen. `computed` ist kein
        // Glied, sondern die Liste der Ableitungen — vor dem Kopieren
        // herausnehmen (der Deskriptor, nicht der Wert: Getter des Blocks
        // dürfen hier noch nicht laufen); `init`/`destroy` je Teil sammeln.
        // Namen und Kollisionen sind beim Anlegen geprüft (computedDefsOf).
        dataResult = {};
        computedDefs = {};
        for (const part of views) {
          const block = part(viewCtx);
          const computedDesc = Object.getOwnPropertyDescriptor(block, 'computed');
          if (computedDesc) Object.assign(computedDefs, computedDesc.value ?? {});
          const init = Object.getOwnPropertyDescriptor(block, 'init')?.value;
          const destroy = Object.getOwnPropertyDescriptor(block, 'destroy')?.value;
          if (typeof init === 'function') partInits.push(init);
          if (typeof destroy === 'function') partDestroys.unshift(destroy);
          for (const key of ['computed', ...LIFECYCLE]) delete block[key];
          copyMembers(dataResult, block);
        }
      } else {
        const dataCtx = new Proxy(dataCtxTarget, {
          get: (t, prop) => t[prop],
          set: (t, prop, value) => { t[prop] = value; return true; }
        });
        dataResult = data.call(dataCtx, module, _t);
      }

      dataCtxTarget.t = _t;
      dataCtxTarget.model = state;
      copyMembers(dataCtxTarget, dataResult);

      // The data-fn may define its own init()/destroy() lifecycle hooks (e.g. async
      // data loading). The object literal below redefines init/destroy after the
      // ...dataResult spread, which would shadow them — so capture and invoke them
      // explicitly. (Mirrors the legacy engine, whose component init ran the data-fn init.)
      // In der neuen Form: init je Teil in Reihenfolge, destroy umgekehrt.
      const dataInit = view ? function initParts() { for (const fn of partInits) fn.call(this); } : dataResult.init;
      const dataDestroy = view ? function destroyParts() { for (const fn of partDestroys) fn.call(this); } : dataResult.destroy;

      this._releaseViewFactory = registerViewFactory(uniqueName, () => {
        // Nach `setState` steht das eben geladene Model bereit: nicht erneut laden.
        const preloaded = module._preloadedModel;
        module._preloadedModel = null;
        const savedState = context.stateManager.getModuleState(context.instanceId);
        const record = module._modelRecord;
        const stale = module._leftOtherState(savedState);
        const viewFields = savedState && !stale ? module._session.get('$view') : null;
        const freshState = record?.model ?? preloaded ?? initialModel(
          Model, viewFields ? withViewFields(Model, savedState, viewFields) : savedState, createDefault, context);
        if (record && viewFields && !preloaded) setFields(freshState, viewFields);
        module._detachedSteps = inverseHistory && !record && !preloaded ? takeDetachedSteps(savedState) : null;
        if (module._detachedSteps) module._openedWith = { state: savedState, steps: module._detachedSteps };

        let offCycle = null;
        let releaseComputed = null;
        let taskHost = null;
        let gone = false;
        if (schema) {
          setModelContext(freshState, activeContext(context.stateManager));
          setWriteGuard(freshState, () => {
            if (context.stateManager.hasProjectConflict?.()) return context.i18n.t('app.storage.draftConflict');
            return module._isReadOnly() && !module._followUp ? context.i18n.t('app.projectReadOnly') : null;
          });
        }

        if (schema) {
          // Das Model kennt den Bus nicht; der Beobachter übersetzt. Im Modus
          // inverse zeichnet er zudem den Verlaufsschritt aus den Umkehrungen auf.
          setCommandObserver(freshState, (command, args, result, inverses) => {
            context.eventBus?.emit?.('command:executed', { instanceId: context.instanceId, command, args, result });
            module._applyingRemote = false;
            if (inverseHistory && inverses) module._recordInverse(command, args, inverses);
            onCommand?.(command, { instanceId: context.instanceId, eventBus: context.eventBus });
          });
          if (inverseHistory) setHistoryMode(freshState, 'inverse');
        }

        const comp = {
          model: freshState,
          t: _t,
          /**
           * Zahl für die Anzeige im Format der App-Sprache (`x-text="num(model.mean, 3)"`).
           * Liest die Sprache bei jedem Aufruf; `onLanguageChange` baut den Baum neu auf.
           * @param {number|null|undefined} value
           * @param {number} [decimals]
           * @returns {string}
           */
          num(value, decimals) {
            return formatNumber(value, context.language, decimals === undefined ? {} : { decimals });
          },
          /** Navigate the active module to a sub-path. Modules may override this. */
          changeRoute(sub) { this.$route?.go(sub); },
        };
        // Neue Form: UI-State je Komponente, frisch aus dem Schema.
        // Die Ablehnungen der x-field leben ebenso je Komponente und sterben mit ihr.
        const fieldErrors = view ? createFieldErrors(alpine()) : null;
        if (view) {
          Object.assign(comp, { state: UiState ? UiState.create() : {}, moduleId: id });
          const keptState = module._session.get('$state');
          Object.assign(comp.state, keptState);
          module._restored = keptState !== undefined;
          comp.cssVars = function cssVars(map) { return readCssVars(this.$root, map); };
          comp.chartSVG = (type, config) => context.chartManager.renderSVG(type, config);
          Object.defineProperty(comp, 'fieldError', {
            enumerable: false,
            configurable: true,
            value: (path, concretePath) => fieldErrors.message(concretePath ?? path),
          });
        }
        if (schema) copyMembers(comp, schemaMembers(id, apiEntry, vmCommands, derivedList, derivedBulk, ownRead));
        if (schema || exportsDef) {
          // Griff der Kommando-Primitive (core/command-directives.js) und, für
          // exports/component, von runExport (core/exporter.js). Nicht
          // aufzählbar; `this` ist Alpines Proxy, `this.model` also reaktiv.
          // Den Dialog-Dienst gibt es erst nach Alpine.start() — beim Lesen holen.
          // A stack may open another phase and so unmount this component: its run
          // must know that it has written (core/async-task.js, `noteWrite`).
          const taskInstances = taskNames.length > 0 && context.instances ? Object.freeze({
            ...context.instances,
            interact: (/** @type {any[]} */ ...args) => {
              taskHost?.noteWrite();
              return context.instances.interact(...args);
            },
          }) : context.instances;
          Object.defineProperty(comp, '_ui', {
            enumerable: false,
            configurable: true,
            get() {
              return {
                model: this.model,
                isGone: () => gone,
                notify: (...args) => context.notify?.(...args),
                dialog: context.dialog,
                i18n: context.i18n,
                // Frozen: Alpine's reactivity leaves a non-extensible object unwrapped, so
                // `this._ui.services.stateManager` read through the component proxy is the raw
                // StateManager. Called through a reactive proxy, its storage adapter drained the
                // write queue as proxies and IndexedDB refused them (DataCloneError).
                services: Object.freeze({
                  eventBus: context.eventBus, stateManager: context.stateManager, i18n: context.i18n,
                  chartManager: context.chartManager ?? null, instances: taskInstances,
                  instanceId: context.instanceId, moduleId: id,
                  dialog: context.dialog, notify: (...args) => context.notify?.(...args),
                  coreTasks: context.coreTasks ?? null,
                  history: history ? { amend: (/** @type {() => void} */ fn, /** @type {{ everyStep?: boolean }} */ opts) => module.historyAmend(fn, opts) } : null,
                }),
                moduleId: id,
                instanceId: context.instanceId,
                forms,
                fieldErrors,
                vmCommands,
                exports: exportsDef ?? null,
                component: this,
              };
            },
          });
        }
        copyMembers(comp, dataResult);
        if (cellNames.length > 0) {
          defineComputedSlots(comp, cellNames);
          const evaluating = new Set();
          Object.defineProperty(comp, '_agentComputed', {
            value(name, receiver, runSource) {
              if (Object.hasOwn(derivedDefs, name)) return evaluateDerived(receiver.model, runSource, [name], _t)[name];
              const previous = computedSource;
              if (evaluating.has(name)) throw new Error(`computed cycle: ${name}`);
              evaluating.add(name);
              computedSource = runSource;
              try { return computedDefs[name].call(receiver); }
              catch (error) { return { error: error?.message ?? String(error) }; }
              finally {
                computedSource = previous;
                evaluating.delete(name);
              }
            },
          });
        }
        if (taskNames.length > 0) defineAsyncTaskSlots(comp, taskNames);
        const kept = module._session.get('$tasks');
        for (const [name, value] of Object.entries({ ...(stale ? {} : kept?.manual), ...kept?.auto })) comp._asyncTasks[name].value = value;
        // Der Griff gehört zur Komponente, nicht zum Alpine-Proxy: im Getter lesen, nicht nachträglich setzen.
        if (taskNames.length > 0) Object.defineProperty(comp, '_asyncTaskHost', { get: () => taskHost, enumerable: false, configurable: true });
        return copyMembers(comp, {
          init() {
            context.dialog?.viewReady?.();
            freshState.init?.();
            if (schema) {
              // Der Kontext folgt Zyklus und Einstellungen des Projekts (Phasen-Vorgaben, Invarianten, Vorgaben aus dem Kontext).
              const refresh = () => setModelContext(this.model, activeContext(context.stateManager));
              const onSettings = (p) => { if (p?.key === 'confidenceLevel' || p?.key === 'power') refresh(); };
              context.eventBus?.on?.('cycle:changed', refresh);
              context.eventBus?.on?.('settings:changed', onSettings);
              offCycle = () => {
                context.eventBus?.off?.('cycle:changed', refresh);
                context.eventBus?.off?.('settings:changed', onSettings);
              };
            }
            // UI-State ist nicht gespeichert, aber beobachtbar — wie
            // command:executed für das Model. $watch liest tief.
            if (UiState) {
              for (const key of Object.keys(UiState.schema.fields)) {
                this.$watch(() => this.state[key], (value) => context.eventBus?.emit?.(
                  'state:changed', { instanceId: context.instanceId, key, value: cloneJSON(value) }));
              }
            }
            if (cellNames.length > 0) {
              releaseComputed = bindComputed(alpine(), this, {
                ...derivedCells(this, derivedDefs, /** @type {any} */ (source), _t), ...(computedDefs ?? {}),
              });
            }
            // Der Task-Host steht vor view().init() — init darf Tasks starten und lesen.
            if (taskNames.length > 0) {
              const vm = this;
              taskHost = createAsyncTasks({
                defs: taskDefs,
                vm,
                reactivity: { effect: (fn) => alpine().effect(fn), release: (h) => alpine().release(h) },
                checkArgs: (name, params, args, receiver = vm) => checkParams(name, params, args, receiver.model),
                notify: (message) => context.notify?.(message, 'error'),
                errorText,
              });
            }
            dataInit?.call(this);
            if (stale) this.dropStaleState?.();
            if (record) {
              record.refresh = (state) => module.applyRemoteState(state, { resetHistory: false });
              record.syncHistory = () => module._syncHistoryFlags();
              record.captureHistoryInput = () => module._captureHistoryInput();
              module._syncHistoryFlags();
            } else module._resumeHistory(this.model);
            // Effects of bindEffect still watch the component before this one.
            module._mountCount = (module._mountCount ?? 0) + 1;
            if (module._mounts) module._mounts.n = module._mountCount;
            // Automatic persist-$watch: persists on every model mutation by
            // deep-cloning model.toJSON() through Alpine's reactivity proxy.
            //
            // `config.manualPersist === true` opts OUT of this watch. The module
            // MUST then call module._persist()/ctx.stateManager.setModuleState()
            // on every state-changing path itself. Use only for modules that own
            // debounced persistence over large/opaque state (e.g. worksheet, whose
            // workbook deep-clone is expensive and already flushed by its own
            // debounced persister). Default/omitted ⇒ auto-watch registered
            // (current behaviour, unchanged for all other modules).
            if (config.manualPersist !== true && tableModel) {
              // Models mit table(): toJSON() kopiert die Tabellen, das wäre je Änderung O(n).
              // Beobachtet wird [$tableRev, Felder ohne Tabelleninhalt], gespeichert entprellt.
              this.$watch(
                () => [this.model.$tableRev, jsonWithoutTables(this.model)],
                () => {
                  if (gone) return;
                  module._schedulePersist(tableCellCount(this.model));
                  module._recordHistory(this.model);
                }
              );
            } else if (config.manualPersist !== true) {
              this.$watch(
                () => this.model.toJSON(),
                () => {
                  if (gone) return;
                  module._persist(this.model);
                  module._recordHistory(this.model);
                }
              );
            }
            // Generic sub-route binding: if the module's data-fn defines
            // onRouteChanged(sub), wire it to the route store. The gate
            // `store.instanceId === context.instanceId` is the CORRECTNESS
            // KEYSTONE — only the currently-routed instance reacts; all hidden
            // sibling instances of the same module type stay silent.
            if (typeof this.onRouteChanged === 'function') {
              const applyRoute = () => {
                const store = this.$store.route;
                if (!shouldApplyRoute(store, context.instanceId)) return;
                this.onRouteChanged(Array.isArray(store.sub) ? store.sub : []);
              };
              this.$watch(() => this.$store.route?.sub, applyRoute);
              this.$watch(() => this.$store.route?.instanceId, applyRoute);
              applyRoute();
            }
            // After the first render: before it there is nothing to scroll.
            const marks = module._session.get('$scroll');
            if (marks?.length > 0) this.$nextTick(() => { if (!gone) module._scrollRestore = restoreScroll(container, marks); });
          },
          destroy() {
            // Every way out passes here: phase change, project switch, removal, language change, setState.
            const inputDropped = context.dialog?.viewGone?.();
            // After the dialogs: a form on loan is back in the container by now.
            const colorDropped = closeColorPickersIn(container);
            if (inputDropped || colorDropped) context.notify?.(context.i18n.t('common.dialogInputNotSaved'), 'info');
            gone = true;
            module._leftAt = { state: context.stateManager.getModuleState(context.instanceId) };
            module._keepSession(this);
            taskHost?.release(); taskHost = null;
            releaseComputed?.(); releaseComputed = null;
            offCycle?.(); offCycle = null;
            fieldErrors?.dispose();
            dataDestroy?.call(this);
            freshState.destroy?.();
            if (record) {
              module._fieldSteps?.split();
              module._history?.end();
              module._historyGroup = false;
              record.refresh = undefined;
              record.syncHistory = undefined;
              record.captureHistoryInput = undefined;
              observeDetached(freshState, { ...context, onInverses: undefined });
            }
          }
        });
      });

      try {
        container.replaceChildren(...cloneForInstance(uniqueName));
        alpine().initTree(container);
      } catch (error) {
        this._releaseViewFactory();
        this._releaseViewFactory = null;
        throw error;
      }
      // Gesten hängen am Container (Delegation) und überleben Sprachwechsel
      // und setState (die eine laufende Geste abbrechen); das Viewmodel wird
      // je Geste frisch aufgelöst.
      module._gestureDetach.forEach((detach) => detach());
      const currentVm = () => alpine().$data(container.querySelector('[x-data]'));
      const gestureEnv = {
        execute: (name, args) => executeCommand(currentVm(), vmCommands, name, args),
        notify: (message, type) => context.notify?.(message, type),
        t: _t,
        errorText,
      };
      module._gestureDetach = gestures.map((g) => attachGesture(container, g, currentVm, gestureEnv));
      module._tmpl = {
        _state: state,
        getState() { return { model: this._state }; }
      };
      afterMount?.(module);
      module._attachHistory();
    },

    async destroy() {
      this.flushPersist();
      const model = this.getActionData()?.model;
      if (model) this._recordHistory(model);
      this._fieldSteps?.detach();
      this._fieldSteps = null;
      this._history?.end();
      this._history = null;
      this._historyGroup = false;
      if (this._historyFlags) { this._historyFlags.canUndo = false; this._historyFlags.canRedo = false; }
      this._releaseViewFactory?.();
      this._releaseViewFactory = null;
      // Guard: a detached/aborted instance (init threw or never ran to
      // completion) can reach destroy() with no mounted container — nothing
      // to tear down.
      if (!this._container) return;
      this._gestureDetach.forEach((detach) => detach());
      this._gestureDetach = [];
      this._container.querySelectorAll('[x-data]').forEach(root => {
        alpine().destroyTree(root);
      });
      this._container.replaceChildren();
      this._modelRecord = null;
      this._tmpl = null;
      this._container = null;
    },

    /**
     * Read the scroll positions for the return. The workspace calls this while
     * the view is still attached and visible; positions that a return has not
     * set yet stay as they are.
     */
    captureScroll() {
      if (!this._container?.isConnected || this._container.getClientRects().length === 0) return;
      if (!this._scrollRestore?.pending()) this._session.set('$scroll', captureScroll(this._container));
      this._scrollRestore?.cancel();
    },

    /**
     * What the component leaves behind for the next one: kept UI state, task
     * results, unsaved view fields and the saved state they belong to.
     * @param {any} vm the component being torn down
     */
    _keepSession(vm) {
      if (UiState) {
        this._session.set('$state', Object.fromEntries(UiState.keep.map((key) => [key, cloneJSON(alpine().raw(vm.state[key]))])));
      }
      const manual = taskNames.length > 0 ? manualTaskValues(vm, taskDefs) : {};
      if (taskNames.length > 0) this._session.set('$tasks', { auto: autoTaskValues(vm, taskDefs), manual });
      // On a project switch the state manager already serves the next project.
      const own = this._ownProject === this._context.stateManager.getActiveProjectId?.();
      // A completed project does not save the view fields of the model.
      const unsaved = own && Boolean(schema) && this._isReadOnly();
      this._session.set('$view', unsaved
        ? Object.fromEntries(Object.keys(Model.schema.view).map((key) => [key, cloneJSON(alpine().raw(vm.model)[key])])) : null);
      const needed = unsaved || Object.keys(manual).length > 0 || typeof vm.dropStaleState === 'function';
      this._session.set('$leftAt', needed ? { state: own ? this._leftAt.state : cloneJSON(vm.model.toJSON()) } : null);
    },

    /** @param {object|null} saved @returns {boolean} the view was left with another saved state */
    _leftOtherState(saved) {
      const left = this._session.get('$leftAt');
      return Boolean(left) && !sameState(saved, left.state);
    },

    onLanguageChange() {
      // Eine laufende Geste verlöre mit dem DOM ihren Griff und hielte die Sperre.
      this._gestureDetach.forEach((detach) => detach.cancel());
      const revive = keepsAlive(this._container);
      this.captureScroll();
      alpine().destroyTree(this._container);
      // The new component shows the results of the `auto` tasks until its own
      // runs are done. Those of manual tasks may hold texts of the old language.
      const tasks = this._session.get('$tasks');
      if (tasks) this._session.set('$tasks', { ...tasks, manual: {} });
      this._container.replaceChildren(...cloneForInstance(this._alpineName));
      // Eine gelöste Hülle (Instanz eines anderen Reiters) bleibt unbelebt:
      // beim Wiedereinhängen baut Alpine sie aus dem gespeicherten Stand neu
      // auf. Belebt hielte sie ein altes Model, das beim nächsten Speichern
      // aller Instanzen einen inzwischen gespeicherten Stand überschriebe.
      if (revive) alpine().initTree(this._container);
    },

    onThemeChange() {},

    getState() {
      const root = this._container?.querySelector('[x-data]');
      if (root) {
        try {
          return alpine().$data(root).model?.toJSON?.() ?? null;
        } catch {
          return this._tmpl?._state?.toJSON?.() ?? null;
        }
      }
      return this._tmpl?._state?.toJSON?.() ?? null;
    },

    getActions() { return actions; },

    getActionData() {
      const root = this._container?.querySelector('[x-data]');
      return root ? alpine().$data(root) : null;
    },

    /**
     * Run `fn` now and again whenever something reactive it read changes, or
     * when the component is built anew (setState, language change): the new
     * one has a state of its own, which `fn` has not read yet.
     * @param {() => void} fn
     * @returns {() => void} releases the effect
     */
    bindEffect(fn) {
      this._mounts ??= alpine().reactive({ n: 0 });
      const mounts = this._mounts;
      const handle = alpine().effect(() => { void mounts.n; fn(); });
      return () => alpine().release(handle);
    },

    /**
     * Must the view stay in the DOM although the user has left it? Yes while a
     * manual run is going on, or while the view asks for it (`keepMounted()`).
     * Reactive.
     * @returns {boolean}
     */
    isBusy() {
      const vm = this.getActionData();
      return vm?._asyncTaskHost?.hasManualRun() === true || vm?.keepMounted?.() === true;
    },

    /**
     * Call `fn` once, as soon as the view is no longer busy. That is a task
     * later than the end of the run, so whoever waited for the run can still
     * use the view or start the next one.
     * @param {() => void} fn
     * @returns {() => void} stops waiting
     */
    onIdle(fn) {
      let timer = 0;
      let release = () => {};
      const stop = () => { clearTimeout(timer); release(); };
      release = this.bindEffect(() => {
        clearTimeout(timer);
        if (!this.isBusy()) timer = window.setTimeout(() => { stop(); fn(); }, 0);
      });
      return stop;
    },

    setState(state) {
      if (this._isReadOnly()) return;
      const opened = this._openedWith;
      this._openedWith = null;
      // The workspace sets the saved state once more after a mount; only another state ends the session state.
      const replaced = state !== this._context?.stateManager?.getModuleState?.(this._context.instanceId);
      const model = this._modelRecord?.model ?? loadModel(Model, state, schema ? activeContext(this._context?.stateManager) : undefined);
      // The tree is rebuilt below. Writing through its proxy would enqueue
      // effects from a view that is about to be destroyed.
      if (this._modelRecord) restoreModel(model, state, this._context);
      this._persist(model);
      this._resetHistory(model);
      this._notifyLoaded();
      // Guard: a detached/aborted instance (init threw or never ran to
      // completion) has no mounted container. Still persist the state —
      // it will be read fresh the next time the instance is mounted —
      // but skip the DOM remount, there is nothing to remount into.
      if (!this._container) {
        if (replaced) this._session.clear();
        if (this._tmpl) {
          this._tmpl._state = model;
        } else {
          this._tmpl = { _state: model, getState() { return { model: this._state }; } };
        }
        return;
      }
      this._gestureDetach.forEach((detach) => detach.cancel());
      const revive = keepsAlive(this._container);
      alpine().destroyTree(this._container);
      if (replaced) this._session.clear();
      this._container.replaceChildren(...cloneForInstance(this._alpineName));
      // Gelöste Hülle: gespeichert ist schon, das Wiedereinhängen lädt neu (wie onLanguageChange).
      if (!revive) {
        if (this._tmpl) this._tmpl._state = model;
        return;
      }
      this._preloadedModel = model;
      try { alpine().initTree(this._container); } finally { this._preloadedModel = null; }
      const root = this._container.querySelector('[x-data]');
      if (root) {
        const alpineData = alpine().$data(root);
        this._tmpl = {
          _state: alpineData.model,
          getState() { return { model: this._state }; }
        };
      } else {
        this._tmpl._state = model;
      }
      this._resetHistory(this._tmpl._state);
      // The workspace restores the state the instance was just opened from: its steps still fit.
      if (opened && opened.state === state) {
        this._detachedSteps = opened.steps;
        this._adoptDetachedSteps();
      }
    },

    applyRemoteState(state, { resetHistory = true } = {}) {
      const live = this._restoreState(state);
      if (!live) {
        if (this._modelRecord) this._modelRecord.restore(this._modelRecord.model, state);
        else this._remoteMissed = true;
        return;
      }
      this.cancelPersist();
      this._historyGroup = false;
      // The persist watch runs later and must not save this very state back.
      // A change the user makes in between is saved all the same.
      if (tableModel) this._applyingRemote = true;
      else this._remoteJson = JSON.stringify(live.toJSON());
      alpine().nextTick(() => { this._applyingRemote = false; this._remoteJson = null; });
      if (resetHistory) this._resetHistory(live);
      this._notifyLoaded();
    },

    /** Ein Fremdstand ist geladen: `onCommand(null, …)`. */
    _notifyLoaded() {
      onCommand?.(null, { instanceId: this._context?.instanceId, eventBus: this._context?.eventBus });
    },

    /**
     * Schreibt einen Stand in das lebende Model zurück (kein Remount: Fokus
     * und UI-State bleiben).
     * @param {object} state
     * @returns {object|null} das lebende Model, `null` ohne eines (abgebaute Hülle)
     */
    _restoreState(state) {
      const live = this.getActionData()?.model;
      if (!live) return null;
      restoreModel(live, state, this._context);
      return live;
    },

    /**
     * Ein Schritt im Verlauf zurück oder vor.
     * @param {'undo'|'redo'} dir
     * @returns {boolean|Promise<boolean>} ob ein Stand zurückgeschrieben wurde
     */
    historyStep(dir) {
      const h = this._history;
      const live = this.getActionData()?.model;
      if (!h || !live) return false;
      if (this._context?.stateManager?.isCompleted?.() === true) return false;
      if (this._modelRecord?.stepHistory && !this._modelRecord.released) {
        this._historyGroup = false;
        const context = this._context;
        return this._modelRecord.stepHistory(dir).catch(err => {
          context.notify?.(commandErrorText({ i18n: context.i18n, moduleId: id }, err), 'error');
          return false;
        });
      }
      this._recordHistory(live);
      // undo/redo schließen einen offenen Schritt, auch den von historyBegin.
      this._historyGroup = false;
      const json = dir === 'undo' ? h.undo() : h.redo();
      this._syncHistoryFlags();
      if (json === null) return false;
      if (typeof json === 'object') {
        // Umkehr-Kommandos im lebenden Model ausführen (reaktiv; der Speicher-Watch
        // persistiert). Ihre Umkehrungen ergeben die Gegenrichtung des Schritts.
        const collected = [];
        try {
          collectInverses(live, () => { for (const cmd of json.cmds) live.execute(cmd); }, collected);
        } catch (err) {
          // Halb ausgeführt: bisherige Umkehrungen rückwärts ausführen, Schritt auf seinen Stapel zurück.
          try {
            collectInverses(live, () => { for (const cmd of [...collected].reverse()) live.execute(cmd); });
            h.cancelMove();
          } catch {
            h.reset(null);
          }
          this._syncHistoryFlags();
          throw err;
        }
        h.replaceInverse(collected.reverse());
        return true;
      }
      this._restoreState(JSON.parse(json));
      // The state just written is the current one; whatever changes it from
      // here on is a new step, however soon it comes.
      h.amend(JSON.stringify(live.toJSON()));
      this._persist(live);
      return true;
    },

    /**
     * @param {'undo'|'redo'} dir
     * @returns {boolean}
     */
    historyCan(dir) {
      const f = this._historyFlags;
      return Boolean(f && (dir === 'undo' ? f.canUndo : f.canRedo));
    },

    /**
     * Öffnet einen Schritt, in den alle folgenden Änderungen laufen, bis
     * `historyEnd` ihn schließt. Was vorher in einem Feld getippt wurde, bleibt
     * ein eigener Schritt. Nur mit `history`.
     */
    historyBegin: history ? function historyBegin() {
      const h = this._history;
      if (!h || this._historyGroup) return;
      const live = this.getActionData()?.model;
      if (live) this._recordHistory(live);
      h.end();
      h.begin();
      if ((this._joinDetached || this._modelRecord?.joinDetached) && detachedGroupStarted(this._context.instanceId)) h.joinLast();
      this._joinDetached = false;
      if (this._modelRecord) this._modelRecord.joinDetached = false;
      this._historyGroup = true;
    } : undefined,

    /** Schließt den Schritt, den `historyBegin` geöffnet hat. Nur mit `history`. */
    historyEnd: history ? function historyEnd() {
      if (!this._historyGroup) return;
      const live = this.getActionData()?.model;
      if (live) this._recordHistory(live);
      this._historyGroup = false;
      this._history?.end();
      this._syncHistoryFlags();
    } : undefined,

    _syncHistoryFlags() {
      if (this._modelRecord) this._history = this._modelRecord.draftHistory ?? this._modelRecord.history;
      const h = this._history;
      if (!h || !this._historyFlags) return;
      this._historyFlags.canUndo = h.canUndo;
      this._historyFlags.canRedo = h.canRedo;
    },

    /**
     * Führt `fn` aus; was es am Model ändert, gehört zum vorigen Schritt (eine
     * Folgeänderung wie ein automatisch erzeugter Plan), statt ein eigener zu
     * werden. Eine noch nicht aufgezeichnete Änderung wird zuerst ihr eigener
     * Schritt. Schritte, die nur Ansichtsfelder ändern (ein Tab-Wechsel),
     * zählen dabei nicht als voriger Schritt.
     * Nur im Abzugsmodus; sonst läuft `fn` einfach.
     * @param {() => void} change
     * @param {{ everyStep?: boolean }} [opts] `everyStep`: the change also goes into all recorded states (undo keeps it)
     */
    historyAmend(change, { everyStep = false } = {}) {
      const fn = () => this._asFollowUp(change);
      const live = this.getActionData()?.model;
      if (!this._history || !live || inverseHistory || this._amendingHistory) { fn(); return; }
      this._recordHistory(live);
      this._amendingHistory = true;
      const before = everyStep ? live.toJSON() : null;
      try {
        fn();
      } finally {
        this._amendingHistory = false;
        if (before) this._history?.carry(before, live.toJSON());
        this._history?.amend(JSON.stringify(live.toJSON()), everyStep ? [] : Object.keys(schema?.view ?? {}));
      }
    },

    /** Is the project closed? @returns {boolean} */
    _isReadOnly() { return this._context?.stateManager?.isCompleted?.() === true; },

    /**
     * Run an automatic change (no user action): it may adjust the model in memory of a
     * closed project, and its writes assign no datasets row ids (`asAutoWrite`).
     */
    _asFollowUp(fn) {
      const outer = this._followUp;
      this._followUp = true;
      const live = schema ? this.getActionData()?.model : null;
      try { if (live) asAutoWrite(live, fn); else fn(); } finally { this._followUp = outer; }
    },

    _recordHistory(model) {
      if (inverseHistory) return;
      if (!this._history || this._amendingHistory || this._applyingRemote || this._modelRecord?.released) return;
      const json = JSON.stringify(model.toJSON());
      if (this._history.isCurrent(json) || json === this._remoteJson) return;
      this._fieldSteps?.split();
      this._history.record(json);
      this._syncHistoryFlags();
    },

    /**
     * The component is built anew (phase change) and may find another saved
     * state than it left: a write by another module is a step of its own; a
     * remote state, or under inverse commands a change without its inverse,
     * restarts the history.
     * @param {object} model
     */
    _resumeHistory(model) {
      const left = this._leftAt;
      const remote = this._remoteMissed;
      this._leftAt = null;
      this._remoteMissed = false;
      if (!this._history || !left) return;
      const saved = this._context.stateManager.getModuleState(this._context.instanceId);
      if (saved === left.state || JSON.stringify(saved) === JSON.stringify(left.state)) return;
      if (inverseHistory) {
        if (remote || !startsFrom(this._detachedSteps, left.state)) this._resetHistory(model);
        this._adoptDetachedSteps();
        this._openedWith = null;
        return;
      }
      if (remote) { this._resetHistory(model); return; }
      // Every write is a step of its own; the last one leads to the current state.
      const chain = takeDetachedStates(saved);
      const states = startsFrom(chain, left.state) ? /** @type {any} */ (chain).states : [];
      this._fieldSteps?.split();
      for (const state of states.slice(1)) this._history.record(JSON.stringify(state));
      this._recordHistory(model);
      // An API run that has written already goes on in its own step.
      this._joinDetached = states.length > 0 && JSON.stringify(states.at(-1)) !== JSON.stringify(saved)
        && detachedGroupStarted(this._context.instanceId);
    },

    /** Take over the steps written while the instance was closed (`core/detached-history.js`). */
    _adoptDetachedSteps() {
      const steps = this._detachedSteps;
      this._detachedSteps = null;
      if (!this._history || !steps) return;
      for (const undo of steps.undo) this._history.recordInverse(undo, []);
      this._joinDetached = steps.undo.length > 0 && detachedGroupStarted(this._context.instanceId);
      this._syncHistoryFlags();
    },

    /**
     * Ein Top-Level-Kommando im Modus inverse als Schritt melden: Rückgängig führt
     * die Umkehrungen in umgekehrter Reihenfolge aus, Wiederholen das Kommando selbst.
     * @param {string} command @param {object} args @param {object[]} inverses
     */
    _recordInverse(command, args, inverses) {
      if (!this._history || inverses.length === 0) return;
      this._fieldSteps?.split();
      this._joinDetached = false;
      // Wiederholen steht erst nach Rückgängig fest: `replaceInverse` setzt es dann.
      this._history.recordInverse([...inverses].reverse(), []);
      this._syncHistoryFlags();
    },

    /** The core wrote into the mounted instance outside the user's steps: start the history anew. */
    restartHistory() {
      this._resetHistory(this.getActionData()?.model);
    },

    _resetHistory(model) {
      if (!this._history || typeof model?.toJSON !== 'function') return;
      if (inverseHistory) {
        this._history.reset(null);
        this._historyGroup = false;
        this._syncHistoryFlags();
        return;
      }
      this._history.reset(JSON.stringify(model.toJSON()));
      this._historyGroup = false;
      this._syncHistoryFlags();
    },

    /**
     * Grundlage setzen und die Felder im Container beobachten
     * (`core/history-fields.js`: Tippen, Wahl und Aktion als Schritte).
     */
    _attachHistory() {
      if (!this._history) return;
      this._fieldSteps?.detach();
      if (!this._modelRecord) {
        this._resetHistory(this.getActionData()?.model ?? this._tmpl?._state);
        this._adoptDetachedSteps();
      } else this._syncHistoryFlags();
      const module = this;
      this._fieldSteps = trackFieldSteps(this._container, {
        history: {
          get isOpen() { return module._history?.isOpen ?? false; },
          begin: () => module._history?.begin(),
          end: () => module._history?.end(),
        },
        settle: () => {
          const live = this.getActionData()?.model;
          if (live) this._recordHistory(live);
        },
        held: () => this._historyGroup,
        onClose: () => this._syncHistoryFlags(),
      });
    },

    _captureHistoryInput() {
      this.flushViews();
      this.cancelPersist();
      const model = this.getActionData()?.model;
      if (!model) return;
      this._recordHistory(model);
      const snapshot = model.toJSON();
      if (!sameState(this._modelRecord.saved, snapshot)) this._persist(model, snapshot);
    },

    /** Flush widgets and save through the shared record before the workspace detaches this view. */
    flushWorkspaceState() {
      if (!this.getActionData()?.model) return;
      this.flushViews();
      this.cancelPersist();
      const model = this.getActionData()?.model;
      if (!model) return;
      this._recordHistory(model);
      this._persist(model);
    },

    _persist(model, state = null) {
      if (this._persistenceDisarmed || this._applyingRemote || this._modelRecord?.released) return;
      const stateManager = this._context.stateManager;
      if (this._ownProject !== stateManager.getActiveProjectId?.()
          || this._ownProjectEpoch !== stateManager.getProjectEpoch?.()) return;
      state ??= model.toJSON();
      if (this._remoteJson !== null && JSON.stringify(state) === this._remoteJson) return;
      this._remoteJson = null;
      stateManager.setModuleState(this._context.instanceId, state);
      if (this._modelRecord) this._modelRecord.saved = stateManager.getModuleState(this._context.instanceId);
    },

    /**
     * Save a change of a model with `table()`. The first change after a pause
     * is saved at once if the tables hold at most `PERSIST_AT_ONCE_MAX_CELLS`
     * cells; it opens a window of `PERSIST_DEBOUNCE_MS`, and every further change
     * within it ends in one save when the window closes (later changes do not
     * extend it). Larger tables save only when the window closes.
     * @param {number} [cells] table cells of the model (default: large)
     */
    _schedulePersist(cells = Infinity) {
      if (this._persistenceDisarmed || this._applyingRemote || this._modelRecord?.released) return;
      if (this._persistTimer) { this._persistPending = true; return; }
      this._persistProject = this._context?.stateManager?.getActiveProjectId?.();
      const atOnce = cells <= PERSIST_AT_ONCE_MAX_CELLS;
      this._persistPending = !atOnce;
      this._persistTimer = setTimeout(() => {
        this._persistTimer = null;
        if (!this._persistPending) return;
        this._persistPending = false;
        this._persistLive();
      }, PERSIST_DEBOUNCE_MS);
      if (atOnce) this._persistLive();
    },

    /** Verwirft eine ausstehende Speicherung (wer ohnehin gleich selbst schreibt). */
    cancelPersist() {
      this._persistPending = false;
      if (!this._persistTimer) return;
      clearTimeout(this._persistTimer);
      this._persistTimer = null;
    },

    /** Retire the model from persistence before removing its project record. */
    disarmPersistence() {
      this._persistenceDisarmed = true;
      this.cancelPersist();
    },

    /** Das lebende Model jetzt speichern (ohne Model: nichts). */
    _persistLive() {
      // Das Projekt wechselte seit dem Einplanen: der Stand gehört nicht in das neue.
      if (this._persistProject !== this._context?.stateManager?.getActiveProjectId?.()) return;
      const model = this.getActionData?.()?.model;
      if (model) this._persist(model);
    },

    /**
     * Lässt jedes Widget im Container eine entprellte Ansicht (Raster:
     * Auswahl, Spaltenbreiten) jetzt ins Model melden (`el._datagrid.flushView`).
     * Der Arbeitsbereich ruft es vor `getState` (`_persistAllModuleStates`:
     * Projektwechsel, Unload), `flushPersist` vor dem Speichern.
     * @returns {boolean} ob ein Widget etwas meldete
     */
    flushViews() {
      let flushed = false;
      this._container?.querySelectorAll('[x-widget]').forEach((el) => {
        if (/** @type {any} */ (el)._datagrid?.flushView?.() === true) flushed = true;
      });
      return flushed;
    },

    /**
     * Schreibt eine ausstehende, entprellte Speicherung sofort. Vorher meldet
     * jedes Widget im Container eine ausstehende Ansicht (`flushViews`).
     * Ohne Ausstehendes: nichts. Ist inzwischen ein anderes Projekt aktiv,
     * schreibt es nicht (der Stand gehört dem alten).
     * @returns {void}
     */
    flushPersist() {
      if (this._persistenceDisarmed) return;
      const flushed = this.flushViews();
      if (!this._persistPending && !flushed) return;
      if (!this._persistPending) {
        if (this._ownProject !== this._context?.stateManager?.getActiveProjectId?.()) return;
        const model = this.getActionData?.()?.model;
        if (model) this._persist(model);
        return;
      }
      this.cancelPersist();
      this._persistLive();
    },
  };

  if (typeof Model.prototype.hasContent === 'function') {
    m.loadExample = async function (payload) {
      if (!payload || !payload.data) return;
      if (this._isReadOnly()) {
        this._context.notify?.(this._context.i18n.t('app.projectReadOnly'), 'info');
        return;
      }
      // Read the LIVE state (engine-aware) — for the Alpine engine the reactive model
      // lives inside the Alpine component, not in _tmpl._state.
      const current = this.getState();
      const model = current ? loadModel(Model, current, schema ? activeContext(this._context?.stateManager) : undefined) : null;
      if (typeof model?.hasContent === 'function' && model.hasContent() && this._context?.dialog) {
        const ok = await this._context.dialog.confirm({
          message: this._context.i18n.t('moduleHelp.confirmOverwrite'),
          danger: true,
        });
        if (!ok) return;
      }
      let exampleData = payload.data;
      // `fromExample` übersetzt fremde Beispielformen (etwa eine CSV-Datei) in
      // die eigene, bevor ein Arbeitsblatt bereitgestellt wird.
      // Beispiele mit eigenem Arbeitsblatt: provisionieren und die Spalten-
      // bezüge aus dem Schema umhängen (examples-registry.js). Dynamisch
      // geladen — examples-registry hängt am Katalog der Module. Die Rückfrage
      // oben gilt auch hier (`confirmed`), der Lader fragt nicht noch einmal.
      const hasFromExample = typeof fromExample === 'function';
      const registry = (hasFromExample || (schema && payload.data.sourceWorksheetData))
        ? await import('./examples-registry.js') : null;
      if (hasFromExample) {
        try {
          const lang = this._context.i18n.getLanguage();
          const csvToWorksheet = (/** @type {any} */ data, /** @type {any} */ meta) => registry.csvPayloadToWorksheetState(data, meta, lang);
          exampleData = fromExample(payload.data, payload.meta ?? {}, { csvToWorksheet, lang, context: activeContext(this._context?.stateManager) });
        } catch (err) {
          console.warn(`[createModule] ${id}: fromExample failed`, err);
          this._context?.notify?.(this._context.i18n.t('moduleHelp.exampleLoadError'), 'error');
          return;
        }
      }
      const loadWorksheetExample = schema && exampleData?.sourceWorksheetData
        ? registry.loadWorksheetExample : null;
      // An example is new content: its datasets rows get their ids in the loading write.
      const withIds = (/** @type {any} */ data) => (schema ? stateWithRowIds(Model, data, activeContext(this._context?.stateManager)) : data);
      /** Instances the hook's stacks changed in the background, in order. */
      const changedElsewhere = [];
      /** @type {import('./example-channel.js').ExampleChannel|undefined} */
      const channel = this._context?.[EXAMPLE_CHANNEL];
      if (typeof beforeLoadExample === 'function') {
        // Der Hook darf ein Promise liefern (er schreibt etwa über
        // `ctx.instances.interact` in eine fremde Instanz). Wirft oder
        // verwirft er, bricht das Laden ohne `setState` ab.
        // The hook writes through the `interact` handed to it: over the
        // core-only channel the instances it changes come back here instead
        // of a background toast of their own, and the success message below
        // names them. Without the channel it is the module's own `interact`.
        const collect = (/** @type {string[]} */ ids) => {
          for (const changedId of ids) if (!changedElsewhere.includes(changedId)) changedElsewhere.push(changedId);
        };
        const interact = channel
          ? (/** @type {any} */ stack) => channel.interact(stack, collect)
          : (/** @type {any} */ stack) => this._context.instances.interact(stack, { quiet: true });
        try {
          exampleData = await beforeLoadExample.call(this, payload.data, { interact });
        } catch (err) {
          console.warn(`[createModule] ${id}: beforeLoadExample failed`, err);
          this._context?.notify?.(this._context.i18n.t('moduleHelp.exampleLoadError'), 'error');
          notifyLeftover(channel, changedElsewhere);
          return;
        }
      }
      if (loadWorksheetExample) {
        // Der Lader wartet vor setState, bis das neue Arbeitsblatt lesbar
        // ist (`instances.read`), und meldet selbst.
        // `prevId` stammt aus dem vor dem Hook geladenen Stand: der Hook ersetzt ihn nicht.
        // That path reports itself and does not name the collected changes:
        // they get the background toast after all.
        try {
          return await loadWorksheetExample(this, { ...payload, data: exampleData },
            { Model, confirmed: true, prevId: model?.exampleWorksheetId ?? null, prepare: withIds });
        } finally {
          notifyLeftover(channel, changedElsewhere);
        }
      }
      try {
        this.setState(withIds(exampleData));
      } catch (err) {
        notifyLeftover(channel, changedElsewhere);
        throw err;
      }
      const lang = this._context.i18n.getLanguage();
      const title = payload.meta?.title?.[lang] || payload.meta?.title?.en || payload.meta?.id || '';
      if (notifyExampleWithChanges(this._context, title, changedElsewhere)) return;
      this._context.notify?.(
        this._context.i18n.t('moduleHelp.exampleLoaded').replace('{title}', title),
        'success'
      );
    };
  } else {
    console.warn(`[createModule] ${id}: loadExample benötigt hasContent() im Model — wird übersprungen`);
  }

  return m;
}
