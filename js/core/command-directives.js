/**
 * D.Mike — Kommando-Primitive (command-directives.js)
 *
 * Bausteine, die ein Kommando des deklarativen Models (core/model.js) aus
 * der Oberfläche auslösen, ohne Handler im Viewmodel:
 *
 * - `x-command="cmd"` am Knopf: Klick führt das Kommando aus — ein Kommando
 *   des Models oder, wenn das Model keins dieses Namens hat, ein
 *   Viewmodel-Kommando aus `createModule({ commands })` (`_ui.vmCommands`).
 * - `x-command-form="cmd"` am `<form>` mit `x-param="name"` an den freien Feldern;
 *   auch hier Model- oder Viewmodel-Kommando (bei diesem läuft `current` mit
 *   der Komponente als `this`).
 *
 * `x-param` an einer Gruppe (`role="radiogroup"` mit `role="radio"`-Optionen)
 * setzt das Formularfeld wie ein Eingabefeld.
 *
 * Feste Argumente stehen als `data-arg-<kebab>` am Element und werden beim
 * Auslösen gelesen (`data-arg-from-col` → `fromCol`). Liefert `confirm` der
 * Kommando-Definition eine Rückfrage, fragt nur die Oberfläche
 * (`runUiCommand`), nie ein direkter Aufruf. Ein Löschknopf (Papierkorb-Icon
 * oder Löschmarke, siehe `isDeleteButton` in core/delete-confirm.js) mit `x-command`
 * fragt immer, und genau einmal: die Rückfrage des Kommandos oder, wenn es
 * keine hat, die allgemeine „Wirklich löschen?“. Ebenso der Löschen-Knopf
 * eines `x-dialog` mit `data-dialog-delete`.
 *
 * `data-dialog-command` und `data-dialog-delete` eines `x-dialog` nennen wie
 * `x-command` ein Model- oder Viewmodel-Kommando.
 *
 * `x-dialog.dblclick` öffnet beim Doppelklick; aus eigenem Code `openDialogAt`/
 * `ctx.openDialog` mit denselben Optionen wie die `data-dialog-*`-Attribute.
 *
 * Startwerte: `data-default-arg-<kebab>` belegt einen freien Parameter vor (im
 * Formular änderbar), an `<form x-command-form>` oder am `x-dialog`-Knopf.
 * Schichtung: Vorgabe der Parameter-Spec → `data-default-arg-*` → `current` →
 * `data-arg-*` → `fromParams`.
 *
 * Die Komponente liefert ihren Griff `_ui` (createModule): Model, notify,
 * dialog, i18n, moduleId, forms. Die Direktive merkt sich beim Einbau die
 * Daten der Komponente und liest `_ui` erst beim Auslösen — so läuft sie
 * auch weiter, wenn das Element später aus der Komponente heraus in einen
 * Dialog verschoben wird. CSP-tauglich: kein Ausdruck wird ausgewertet, der
 * Direktivenwert ist ein Name.
 */
import { commandDefOf, confirmOf, fromAttr, idsFromAttr, currentOf, defaultOf, checkValue, cloneJSON, contextOf, schemaOf, checkParams } from './model.js';
import { requireKnownId } from './validate.js';
import { applyAttributes, readElement, writeElement, rejectionHint, invariantHint } from './field-directive.js';
import { isBug } from './value-channel.js';
import { clearRejection, markRejection } from './param-input.js';
import { bindChoiceGroup, focusChoice, isChoiceGroup } from './choice-group.js';
import { isDeleteButton } from './delete-confirm.js';
import { readOnlyReason, requireWritable } from './write-guard.js';
import { setReadonlyLock } from './readonly-lock.js';
import { userTextOf } from './user-error.js';

const registered = new WeakSet();
/** Formular-Element → Steuerung. */
const FORMS = new WeakMap();
/** Inhalt eines offenen Dialogs → Abschluss bei Erfolg. */
const OPEN_DIALOGS = new WeakMap();

/** @param {string} directive @returns {Error} */
function missingUiError(directive) {
  return new Error(`${directive}: no command handle (_ui) — use it inside a createModule component with a defineModel model`);
}

/**
 * Der Griff `_ui` der umgebenden Komponente (jetzt gelesen).
 * @param {any} Alpine @param {HTMLElement} el @param {string} directive für die Meldung
 * @returns {{ model: any, notify: Function, dialog: any, i18n: any, moduleId: string, instanceId?: string, forms: Record<string, any> }}
 */
function uiOf(Alpine, el, directive) {
  const ui = Alpine.$data(el)?._ui;
  if (!ui) throw missingUiError(directive);
  return ui;
}

/** @param {{ model: any }} ui @param {string} name @returns {any} die Kommando-Definition */
function commandDef(ui, name) {
  return commandDefOf(ui.model, name);
}

/**
 * Das Viewmodel-Kommando `name` aus `createModule({ commands })`, sofern das
 * Model kein gleichnamiges hat (Model-Kommandos gehen vor); sonst `null`.
 * @param {{ model: any, vmCommands?: Record<string, any> }} ui @param {string} name
 * @returns {any|null}
 */
function vmCommandDef(ui, name) {
  const modelCommands = schemaOf(ui.model)?.commands ?? {};
  if (Object.hasOwn(modelCommands, name)) return null;
  const vm = ui.vmCommands ?? {};
  return Object.hasOwn(vm, name) ? vm[name] : null;
}

/**
 * Die Definition für `x-command`, `x-command-form` und das Formular eines
 * `x-dialog`: Model-Kommando, sonst Viewmodel-Kommando.
 * @param {{ model: any, vmCommands?: Record<string, any> }} ui @param {string} name
 * @returns {any}
 * @throws {Error} weder Model- noch Viewmodel-Kommando
 */
function buttonCommandDef(ui, name) {
  const vmDef = vmCommandDef(ui, name);
  if (vmDef) return vmDef;
  const modelCommands = Object.keys(schemaOf(ui.model)?.commands ?? {});
  requireKnownId('command', name, [...modelCommands, ...Object.keys(ui.vmCommands ?? {})]);
  return commandDef(ui, name);
}

/**
 * Der eigene Hinweis einer Ablehnung: Ein Kommando kann am Fehler
 * `hintKey` setzen, einen Schlüssel unter `modules.<id>` (wie `confirm`).
 * Das Formular zeigt dann diesen Text statt des allgemeinen Hinweises.
 * Der Kern nennt in `commonKey` einen vollständigen Schlüssel, ein `userError`
 * bringt den fertigen Text mit.
 * @param {{ i18n: { t: (key: string) => string }, moduleId: string }} ui @param {any} error
 * @returns {string|null}
 */
function ownHint(ui, error) {
  if (typeof error?.commonKey === 'string') return ui.i18n.t(error.commonKey);
  const text = userTextOf(error);
  if (text !== null) return text;
  return typeof error?.hintKey === 'string' ? ui.i18n.t(`modules.${ui.moduleId}.${error.hintKey}`) : null;
}

/**
 * Die Meldung eines Fehlers für den Nutzer: der eigene Hinweis (`ownHint`) oder
 * der Text der verletzten Invariante, sonst `fallback`, ohne ihn ein allgemeiner
 * Satz. Nie `error.message`: der Prüftext ist für API-Clients und geht beim
 * allgemeinen Satz in die Konsole.
 * @param {{ i18n: { t: (key: string) => string }, moduleId: string }} ui @param {any} error
 * @param {string} [fallback] translated text of the caller
 * @returns {string}
 */
export function commandErrorText(ui, error, fallback) {
  const own = ownHint(ui, error)
    ?? (typeof error?.invariant === 'string' ? invariantHint(ui.i18n, ui.moduleId, error.invariant) : null)
    ?? fallback;
  if (own !== undefined) return own;
  // A refusal is no fault of the app: not a warning.
  console.info(`[${ui.moduleId}]`, error);
  return ui.i18n.t('common.actionFailed');
}

/** Setzt den Hilfeanker, sofern das Element keinen trägt. @param {HTMLElement} el @param {string} key */
export function setHelpKey(el, key) {
  if (!el.hasAttribute('data-help-key')) el.setAttribute('data-help-key', key);
}

/**
 * Die festen Argumente aus den `data-arg-*` eines Elements, gewandelt nach
 * der Spec des Parameters. Ein unbekannter Name bleibt Text — das Kommando
 * lehnt ihn ab.
 * Mit `root` (Model) werden Zahl-ids aus `idOf`-Listen zu Zahlen (`idsFromAttr`).
 * @param {HTMLElement} el @param {Record<string, object>} params @param {object} [root]
 * @returns {Record<string, any>}
 * @throws {Error} für Parameter der Art object, list, record
 */
export function readFixedArgs(el, params, root) {
  const out = {};
  for (const [key, text] of Object.entries(el.dataset)) {
    if (!key.startsWith('arg') || key.length === 3) continue;
    const name = key.charAt(3).toLowerCase() + key.slice(4);
    out[name] = Object.hasOwn(params, name) ? fromAttr(params[name], text) : text;
  }
  return idsFromAttr(params, out, root);
}

/** `fromCol` → `from-col`. @param {string} name @returns {string} */
const kebab = (name) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/**
 * Die Startwerte aus den `data-default-arg-*` eines Elements, gewandelt nach
 * der Spec des Parameters (ungeprüft — geprüft wird beim Anwenden).
 * @param {HTMLElement} el @param {Record<string, object>} params
 * @returns {Record<string, any>}
 * @throws {Error} unbekannter Parametername
 */
export function readDefaultArgs(el, params) {
  const out = {};
  for (const [key, text] of Object.entries(el.dataset)) {
    if (!key.startsWith('defaultArg') || key.length === 10) continue;
    const name = key.charAt(10).toLowerCase() + key.slice(11);
    requireKnownId('default argument', name, Object.keys(params));
    out[name] = fromAttr(params[name], text);
  }
  return out;
}

/**
 * Startwerte und feste Argumente eines Elements dürfen denselben Parameter nicht nennen.
 * @param {HTMLElement} el @param {Record<string, object>} params @returns {void}
 */
function checkDefaultArgs(el, params) {
  const defaults = readDefaultArgs(el, params);
  const fixed = readFixedArgs(el, params);
  for (const name of Object.keys(defaults)) {
    if (Object.hasOwn(fixed, name)) throw new Error(`data-default-arg-${kebab(name)}: ${name} is also a fixed argument (data-arg-*)`);
  }
}

/**
 * Ist `name` ein Kommando der Komponente — des Models oder des Viewmodels?
 * Andere Glieder des Models (`toJSON`, Getter, …) zählen nicht.
 * @param {{ model?: any, vmCommands?: Record<string, any> }|null|undefined} ui @param {string} name
 * @returns {boolean}
 */
export function isUiCommand(ui, name) {
  if (!ui || typeof name !== 'string') return false;
  const modelCommands = ui.model ? schemaOf(ui.model)?.commands ?? {} : {};
  return Object.hasOwn(modelCommands, name) || Object.hasOwn(ui.vmCommands ?? {}, name);
}

/**
 * A command of a component that is gone would change a model nobody saves.
 * @param {{ isGone?: () => boolean }} ui @returns {void} @throws {Error} the component is gone
 */
function requireView(ui) {
  if (ui.isGone?.()) throw Object.assign(new Error('the component is gone'), { commonKey: 'common.dialogInputNotSaved' });
}

/**
 * Ein Kommando aus der Oberfläche: Rückfrage (`confirm` der Definition,
 * immer als `danger`), dann das Kommando. Wirft nie. Hat das Model kein
 * Kommando `name`, läuft das gleichnamige Viewmodel-Kommando aus `ui.vmCommands`
 * (als Methode von `ui.component`) — für `x-command` und ebenso für die
 * Aktionsknöpfe der Werkzeugleiste (`runActionCommand` in js/ui/workspace.js).
 * Mit `opts.confirmDelete` (ein Löschknopf) fragt es auch ohne `confirm`
 * der Definition, dann allgemein (`common.confirmDelete`).
 * @param {{ model: any, dialog: any, i18n: any, moduleId: string, vmCommands?: Record<string, any>, component?: any }} ui
 * @param {string} name @param {object} args
 * @param {{ confirmDelete?: boolean }} [opts]
 * @returns {Promise<{ ok: true, result: any } | { ok: false, error: any } | { ok: false, cancelled: true }>}
 */
export async function runUiCommand(ui, name, args, opts = {}) {
  try {
    const vmDef = vmCommandDef(ui, name);
    if (vmDef) return await runVmCommand(ui, name, vmDef, args, opts);
    const ask = confirmOf(ui.model, name, args);
    // Nur bei einer Rückfrage warten: sonst läuft das Kommando im Aufruf
    // selbst (das Raster meldet `gridView` so, und eine Aktion direkt danach
    // liest die Auswahl synchron).
    if ((ask || opts.confirmDelete) && !(await askFirst(ui, ask, opts))) return { ok: false, cancelled: true };
    requireView(ui);
    return { ok: true, result: await ui.model[name](args) };
  } catch (error) {
    return { ok: false, error };
  }
}

/**
 * Ein Viewmodel-Kommando aus der Oberfläche: Rückfrage wie bei Model-Kommandos
 * (`confirm` mit der Komponente als `this`), dann die Methode der Komponente.
 * @param {{ model: any, dialog: any, i18n: any, moduleId: string, component?: any }} ui
 * @param {string} name @param {any} def @param {object} args
 * @param {{ confirmDelete?: boolean }} opts
 * @returns {Promise<{ ok: true, result: any } | { ok: false, cancelled: true }>}
 * @throws {Error} ungültige Argumente oder Fehler aus `run`
 */
async function runVmCommand(ui, name, def, args, opts) {
  const ask = def.confirm ? def.confirm.call(ui.component, checkParams(name, def.params, args, ui.model)) ?? null : null;
  if ((ask || opts.confirmDelete) && !(await askFirst(ui, ask, opts))) return { ok: false, cancelled: true };
  requireView(ui);
  return { ok: true, result: await ui.component[name](args) };
}

/**
 * Die Rückfrage vor einem Kommando: die des Kommandos (`ask`), sonst bei
 * einem Löschknopf die allgemeine. Ohne beides wird nicht gefragt.
 * @param {{ dialog: any, i18n: any, moduleId: string }} ui
 * @param {{ key: string, params?: object }|null} ask
 * @param {{ confirmDelete?: boolean }} opts
 * @returns {Promise<boolean>} ob das Kommando laufen darf
 * @throws {Error} the project is closed: no question whose answer changes nothing
 */
async function askFirst(ui, ask, opts) {
  requireWritable(ui.model);
  if (ask) return ui.dialog.confirm({ message: ui.i18n.t(`modules.${ui.moduleId}.${ask.key}`, ask.params), danger: true });
  if (opts.confirmDelete) {
    return ui.dialog.confirm({ message: ui.i18n.t('common.confirmDelete'), danger: true, confirmLabel: ui.i18n.t('common.delete') });
  }
  return true;
}

/**
 * Startwerte aus `current` der Definition: beim Model-Kommando über
 * `currentOf`, beim Viewmodel-Kommando mit der Komponente als `this`.
 * @param {{ model: any, vmCommands?: Record<string, any>, component?: any }} ui
 * @param {string} name @param {object} fixed feste Argumente
 * @returns {object}
 * @throws {Error} Rückgabeschlüssel, der kein Parameter ist
 */
function currentFor(ui, name, fixed) {
  const vmDef = vmCommandDef(ui, name);
  if (!vmDef) return currentOf(ui.model, name, fixed);
  if (!vmDef.current) return {};
  const out = vmDef.current.call(ui.component, fixed) ?? {};
  const names = Object.keys(vmDef.params);
  if (!names.length && Object.keys(out).length) throw new Error(`${name}: current returns values, but the command takes no parameters`);
  for (const k of Object.keys(out)) requireKnownId(`${name} current key`, k, names);
  return out;
}

/**
 * Liegt `el` im Inhalt eines offenen Dialogs, diesen als erfolgreich schließen.
 * @param {HTMLElement} el
 */
function closeDialogAround(el) {
  for (let node = el; node; node = node.parentElement) {
    const finish = OPEN_DIALOGS.get(node);
    if (finish) { finish(); return; }
  }
}

/** Fokus auf ein freies Feld: bei einer Gruppe die gewählte Option. @param {HTMLElement} el */
function focusField(el) {
  if (isChoiceGroup(el)) focusChoice(el);
  else el.focus();
}

/**
 * Das Öffnen scheiterte am Stand der Daten (z. B. die Position, die `current`
 * lesen soll, gibt es nicht mehr) — eine Meldung für den Nutzer. Alles andere,
 * was beim Öffnen wirft (unbekanntes Kommando, fest/frei-Konflikt, fehlender
 * Ref, Programmierfehler), ist ein Fehler der Vorlage und geht in die Konsole.
 */
class StartStateError extends Error {
  /** @param {any} cause */
  constructor(cause) { super(cause?.message ?? String(cause), { cause }); }
}

/**
 * Die Steuerung eines `<form x-command-form>`: Werte, Startwerte, Absenden,
 * Markieren. Fest ist ein Parameter mit `data-arg-*`, frei einer mit
 * `x-param`; mit `data-command-form-schema` sind die freien Felder die des Formular-Schemas.
 * @param {any} Alpine @param {HTMLFormElement} formEl @param {string} baseCommand
 */
function createFormController(Alpine, formEl, baseCommand) {
  const ui = () => uiOf(Alpine, formEl, 'x-command-form');
  const formName = formEl.dataset.commandFormSchema ?? null;
  const forms = ui().forms ?? {};
  if (formName !== null) requireKnownId('form', formName, Object.keys(forms));
  const formDef = formName !== null ? forms[formName] : null;
  const values = Alpine.reactive({});
  /** @type {Map<string, { el: HTMLElement, spec: object }>} */
  const free = new Map();
  let command = baseCommand;
  /** @type {{ onSuccess: () => void, onUnchanged: () => void }|null} */
  let dialog = null;
  let start = {};

  const params = () => buttonCommandDef(ui(), command).params;
  const fixed = () => readFixedArgs(formEl, params(), ui().model);
  const specOf = (name) => (formDef ? formDef.schema.fields[name] : params()[name]);

  /**
   * Jeder Pflicht-Positionsparameter (index/idOf) ist fest — erst dann kann
   * `current` den Stand lesen. Ein Dialog-Formular vor dem ersten Öffnen ist
   * es nicht.
   */
  const complete = () => {
    const fx = fixed();
    return Object.entries(params()).every(([k, s]) => s.optional === true
      || (s.kind !== 'index' && s.kind !== 'idOf') || Object.hasOwn(fx, k));
  };

  /** Startwerte: Vorgaben, data-default-arg-*, current, feste Argumente; mit Schema über fromParams. */
  const startValues = (withCurrent) => {
    const fx = fixed();
    const ps = params();
    const model = ui().model;
    const context = contextOf(model);
    const p = {};
    for (const [k, s] of Object.entries(ps)) if (!Object.hasOwn(fx, k)) p[k] = defaultOf(s, context);
    const dflt = {};
    for (const [k, v] of Object.entries(readDefaultArgs(formEl, ps))) {
      if (Object.hasOwn(fx, k)) throw new Error(`data-default-arg-${kebab(k)}: ${k} is also a fixed argument (data-arg-*)`);
      dflt[k] = checkValue(ps[k], k, v, { root: model, params: fx, context });
    }
    Object.assign(p, dflt, withCurrent ? currentFor(ui(), command, fx) : {}, fx);
    if (!formDef) return Object.fromEntries(Object.keys(ps).filter((k) => !Object.hasOwn(fx, k)).map((k) => [k, p[k]]));
    const mapped = formDef.fromParams(p) ?? {};
    return Object.fromEntries(Object.entries(formDef.schema.fields)
      .map(([k, s]) => [k, Object.hasOwn(mapped, k) ? mapped[k] : defaultOf(s, context)]));
  };

  const reset = (withCurrent) => {
    const next = startValues(withCurrent);
    for (const k of Object.keys(values)) if (!Object.hasOwn(next, k)) delete values[k];
    Object.assign(values, next);
    start = cloneJSON(next);
    for (const [name, { el, spec }] of free) {
      clearRejection(el);
      if (!isChoiceGroup(el)) writeElement(el, spec, values[name], ui().i18n.getLanguage());
    }
  };

  const reject = (u, error) => {
    const hit = typeof error?.param === 'string' ? free.get(error.param) : undefined;
    const own = ownHint(u, error);
    if (!hit) {
      const hint = own ?? (typeof error?.invariant === 'string'
        ? invariantHint(u.i18n, u.moduleId, error.invariant)
        : rejectionHint({}, u.i18n));
      if (typeof error?.param !== 'string' && typeof error?.invariant !== 'string' && own === null) console.error(error);
      u.notify(hint, 'error');
      return;
    }
    markRejection(hit.el, own ?? rejectionHint(hit.spec, u.i18n));
    focusField(hit.el);
  };

  // Mit Formular-Schema zählt jedes Formularfeld, auch eines, das nur Code
  // schreibt (eine Liste im Formular); sonst nur die freien Felder.
  const isChanged = () => (formDef ? Object.keys(values) : [...free.keys()])
    .some((k) => JSON.stringify(values[k]) !== JSON.stringify(start[k]));

  const submit = async () => {
    const names = [...free.keys()];
    if (!isChanged()) {
      dialog?.onUnchanged();
      return;
    }
    const u = ui();
    const fx = fixed();
    let args;
    try {
      const current = cloneJSON(values);
      const own = formDef ? formDef.toParams(current, fx) : Object.fromEntries(names.map((k) => [k, current[k]]));
      args = { ...own, ...fx };
    } catch (error) {
      reject(u, error);
      return;
    }
    const r = await runUiCommand(u, command, args);
    if (r.ok) {
      if (dialog) dialog.onSuccess();
      else reset(complete());
    } else if ('error' in r) {
      reject(u, r.error);
    }
  };

  return {
    values,
    formName,
    get command() { return command; },
    fixed,
    specOf,
    complete,
    reset,
    isChanged,
    submit,
    /** @param {string} name @param {HTMLElement} el @param {object} spec */
    register(name, el, spec) { free.set(name, { el, spec }); },
    /** @param {string} name */
    unregister(name) { free.delete(name); },
    /** @param {string} name @param {string} moduleId @returns {string} */
    helpKeyOf(name, moduleId) {
      return formDef && !Object.hasOwn(params(), name)
        ? `modules.${moduleId}.forms.${formName}.${name}.help`
        : `modules.${moduleId}.actions.${command}.params.${name}`;
    },
    /**
     * Im Dialog öffnen: Kommando für dieses Öffnen, Startwerte mit current.
     * @param {{ command?: string, onSuccess: () => void, onUnchanged: () => void }} opts
     */
    open({ command: cmd, onSuccess, onUnchanged }) {
      command = cmd ?? baseCommand;
      buttonCommandDef(ui(), command);
      const fx = fixed();
      for (const name of free.keys()) {
        if (Object.hasOwn(fx, name)) throw new Error(`x-param="${name}": ${name} is also a fixed argument (data-arg-*)`);
      }
      dialog = { onSuccess, onUnchanged };
      try {
        reset(true);
      } catch (err) {
        throw isBug(err) ? err : new StartStateError(err);
      }
    },
    /** Nach dem Schließen: Kommando zurück, Markierungen weg. */
    close() {
      dialog = null;
      command = baseCommand;
      // Torn down while on loan to the dialog: no component left to read from.
      if (FORMS.has(formEl)) reset(complete());
    },
    /** Fokus auf das erste freie Feld, Cursor am Ende. */
    focusFirst() {
      const first = [...free.values()].map((f) => f.el)
        .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))[0];
      if (!first) return;
      focusField(first);
      if (first.tagName === 'TEXTAREA' || first.type === 'text') first.setSelectionRange(first.value.length, first.value.length);
    },
  };
}

/**
 * Das Element mit `x-ref="<ref>"` der umgebenden Komponente — registriert
 * (auch während es im Dialog ausgeliehen ist) oder noch im Template.
 * @param {any} Alpine @param {HTMLElement} el @param {string} ref
 * @returns {HTMLElement|null}
 */
function findRef(Alpine, el, ref) {
  const root = Alpine.closestRoot(el);
  // `_x_refs` ist Alpines Ablage der registrierten Refs.
  return root?._x_refs?.[ref] ?? root?.querySelector(`[x-ref="${CSS.escape(ref)}"]`) ?? null;
}

/** @param {HTMLElement} target @returns {HTMLFormElement|null} der Ref selbst oder das Formular darin */
function formIn(target) {
  return target.matches('form[x-command-form]') ? /** @type {HTMLFormElement} */ (target) : target.querySelector('form[x-command-form]');
}

/**
 * @typedef {object} DialogOptions
 * @property {Record<string, any>} [args] feste Argumente (wie `data-arg-*`)
 * @property {Record<string, any>} [defaults] Startwerte (wie `data-default-arg-*`)
 * @property {string} [command] Kommando für dieses Öffnen (wie `data-dialog-command`)
 * @property {string} [delete] Lösch-Kommando (wie `data-dialog-delete`), mit `args`
 * @property {string} [title] fertiger Titel (wie `data-dialog-title`)
 * @property {string} [confirmLabel] i18n-Schlüssel des Bestätigen-Knopfs (wie `data-dialog-confirm`)
 */

/**
 * Die Optionen eines `x-dialog`-Knopfs aus seinen Attributen.
 * @param {HTMLElement} el @returns {DialogOptions}
 */
function optionsFromButton(el) {
  const args = {};
  const defaults = {};
  for (const [key, text] of Object.entries(el.dataset)) {
    if (key.startsWith('defaultArg') && key.length > 10) defaults[key.charAt(10).toLowerCase() + key.slice(11)] = text;
    else if (key.startsWith('arg') && key.length > 3) args[key.charAt(3).toLowerCase() + key.slice(4)] = text;
  }
  return {
    args, defaults,
    command: el.dataset.dialogCommand,
    delete: el.dataset.dialogDelete,
    title: el.dataset.dialogTitle,
    confirmLabel: el.dataset.dialogConfirm,
  };
}

/**
 * Den Ref im Dialog-Dienst öffnen — aus einem `x-dialog`-Knopf oder aus
 * eigenem Code (`ctx.openDialog`). Argumente und Startwerte stehen für die
 * Dauer des Dialogs als `data-arg-*` bzw. `data-default-arg-*` am Formular.
 * `onConfirm` sendet ab und liefert `false`; geschlossen wird erst bei Erfolg
 * über den confirm-Griff. So wirft `onConfirm` nie, und eine Rückfrage aus
 * `confirm()` läuft asynchron dazwischen.
 * @param {any} Alpine @param {HTMLElement} anchor Element in der Komponente
 * @param {string} ref @param {DialogOptions} [opts]
 * @returns {Promise<void>}
 */
export async function openDialogAt(Alpine, anchor, ref, opts = {}) {
  const ui = uiOf(Alpine, anchor, 'x-dialog');
  const target = findRef(Alpine, anchor, ref);
  if (!target) throw new Error(`x-dialog="${ref}": no element with x-ref="${ref}"`);
  const formEl = formIn(target);
  const ctl = formEl ? FORMS.get(formEl) : undefined;
  /** Vorheriger Wert (oder `null`) der Formular-Attribute, die das Öffnen überschreibt. */
  const previous = new Map();
  const restoreArgs = () => {
    for (const [name, value] of previous) {
      if (value === null) formEl.removeAttribute(name); else formEl.setAttribute(name, value);
    }
  };
  if (formEl) {
    const put = (prefix, values) => {
      for (const [k, v] of Object.entries(values ?? {})) {
        const name = `${prefix}${kebab(k)}`;
        if (!previous.has(name)) previous.set(name, formEl.getAttribute(name));
        formEl.setAttribute(name, String(v));
      }
    };
    put('data-arg-', opts.args);
    put('data-default-arg-', opts.defaults);
  }
  let done = false;
  let api = null;
  const finish = () => { done = true; api?.confirm(); };
  try {
    ctl?.open({ command: opts.command, onSuccess: finish, onUnchanged: () => api?.cancel() });
  } catch (err) {
    restoreArgs();
    ctl?.close();
    throw err;
  }
  OPEN_DIALOGS.set(target, finish);
  // In a closed project the form only shows its values.
  const viewOnly = Boolean(ctl) && readOnlyReason(ui.model) !== null;
  const del = viewOnly ? undefined : opts.delete;
  const deleteArgs = () => {
    const params = buttonCommandDef(ui, del).params;
    return idsFromAttr(params, Object.fromEntries(Object.entries(opts.args ?? {})
      .map(([k, v]) => [k, typeof v === 'string' && Object.hasOwn(params, k) ? fromAttr(params[k], v) : v])), ui.model);
  };
  try {
    await ui.dialog.form({
      title: opts.title ?? '',
      content: target,
      confirmLabel: ui.i18n.t(opts.confirmLabel ?? 'common.save'),
      hideConfirm: !ctl || viewOnly,
      isChanged: () => ctl?.isChanged() === true,
      onMount: (_body, handle) => {
        api = handle;
        if (viewOnly) setReadonlyLock(target, true);
        else ctl?.focusFirst();
      },
      onConfirm: () => {
        if (done || !ctl) return true;
        ctl.submit();
        return false;
      },
      ...(del ? {
        // The delete command asks itself (runUiCommand), not the generic layer.
        deleteAsks: true,
        onDelete: () => {
          if (done) return true;
          runUiCommand(ui, del, deleteArgs(), { confirmDelete: true }).then((r) => {
            if (r.ok) finish();
            else if ('error' in r) ui.notify(commandErrorText(ui, r.error), 'error');
          });
          return false;
        },
      } : {}),
    });
  } finally {
    if (viewOnly) setReadonlyLock(target, false);
    OPEN_DIALOGS.delete(target);
    restoreArgs();
    ctl?.close();
  }
}

/**
 * Wie `openDialogAt`, wirft aber nie: ein Fehler am Stand der Daten wird
 * gemeldet, alles andere geht in die Konsole.
 * @param {any} Alpine @param {HTMLElement} anchor @param {string} ref @param {DialogOptions} [opts]
 * @returns {Promise<void>}
 */
export async function openDialogSafely(Alpine, anchor, ref, opts) {
  try {
    await openDialogAt(Alpine, anchor, ref, opts);
  } catch (err) {
    const current = Alpine.$data(anchor)?._ui;
    if (err instanceof StartStateError && current) current.notify(commandErrorText(current, err.cause), 'error');
    else console.error(err);
  }
}

/**
 * Die Direktiven registrieren. Vor `Alpine.start()` aufrufen; je Alpine-Instanz einmal.
 * @param {any} Alpine der Default-Export von csp.js
 * @returns {void}
 */
export function registerCommandDirectives(Alpine) {
  if (registered.has(Alpine)) return;
  registered.add(Alpine);

  Alpine.directive('command', (el, { expression }, { cleanup }) => {
    const name = expression.trim();
    const data = Alpine.$data(el);
    const ui = data?._ui;
    if (!ui) throw missingUiError('x-command');
    const { params } = buttonCommandDef(ui, name);
    readFixedArgs(el, params);
    setHelpKey(el, `modules.${ui.moduleId}.actions.${name}.help`);
    const onClick = async () => {
      const current = data._ui;
      const r = await runUiCommand(current, name, readFixedArgs(el, params, current.model), { confirmDelete: isDeleteButton(el) });
      if (r.ok) closeDialogAround(el);
      else if ('error' in r) current.notify(commandErrorText(current, r.error), 'error');
    };
    el.addEventListener('click', onClick);
    cleanup(() => el.removeEventListener('click', onClick));
  });

  Alpine.directive('command-form', (el, { expression }, { cleanup }) => {
    if (el.tagName !== 'FORM') throw new Error(`x-command-form must sit on a <form>, got <${el.tagName.toLowerCase()}>`);
    const name = expression.trim();
    const ui = uiOf(Alpine, el, 'x-command-form');
    checkDefaultArgs(el, buttonCommandDef(ui, name).params);
    const ctl = createFormController(Alpine, el, name);
    FORMS.set(el, ctl);
    const ownScope = Boolean(el._x_dataStack);
    const removeScope = Alpine.addScopeToNode(el, { form: ctl.values });
    setHelpKey(el, `modules.${ui.moduleId}.actions.${name}.help`);
    ctl.reset(ctl.complete());
    const onSubmit = (e) => { e.preventDefault(); ctl.submit(); };
    el.addEventListener('submit', onSubmit);
    cleanup(() => {
      el.removeEventListener('submit', onSubmit);
      FORMS.delete(el);
      // The scope stack also holds the component around the form. A module's
      // nodes outlive a phase change and get a new component afterwards; with
      // the old stack left in place the form would keep writing to the dead one.
      if (ownScope) removeScope(); else delete el._x_dataStack;
    });
  });

  Alpine.directive('param', (el, { expression }, { effect, cleanup }) => {
    const name = expression.trim();
    const formEl = el.closest('form');
    const ctl = formEl ? FORMS.get(formEl) : undefined;
    if (!ctl) throw new Error(`x-param="${name}" needs an enclosing <form x-command-form>`);
    const spec = ctl.specOf(name);
    if (!spec) {
      throw new Error(`x-param="${name}": ${ctl.formName !== null ? `not a field of ${ctl.formName}` : `not a parameter of ${ctl.command}`}`);
    }
    if (Object.hasOwn(ctl.fixed(), name)) throw new Error(`x-param="${name}": ${name} is also a fixed argument (data-arg-*)`);
    const ui = () => uiOf(Alpine, el, 'x-param');
    if (isChoiceGroup(el)) {
      setHelpKey(el, ctl.helpKeyOf(name, ui().moduleId));
      ctl.register(name, el, spec);
      bindChoiceGroup(el, {
        spec,
        name,
        radioName: `${ui().instanceId ?? ui().moduleId}-${name}`,
        read: () => ctl.values[name],
        write: (v) => {
          const model = ui().model;
          checkValue(spec, name, v, { root: model, params: { ...ctl.fixed(), ...cloneJSON(ctl.values), [name]: v }, context: contextOf(model) });
          ctl.values[name] = v;
        },
        hint: () => rejectionHint(spec, ui().i18n),
        checkCtx: () => ({ root: ui().model, params: { ...ctl.fixed(), ...cloneJSON(ctl.values) }, context: contextOf(ui().model) }),
        effect,
        cleanup,
      });
      cleanup(() => ctl.unregister(name));
      return;
    }
    applyAttributes(el, spec);
    setHelpKey(el, ctl.helpKeyOf(name, ui().moduleId));
    ctl.register(name, el, spec);

    effect(() => writeElement(el, spec, ctl.values[name], ui().i18n.getLanguage()));

    const onInput = () => {
      ctl.values[name] = readElement(el, spec);
      clearRejection(el);
    };
    const onChange = () => {
      const raw = readElement(el, spec);
      ctl.values[name] = raw;
      try {
        checkValue(spec, name, raw, { root: ui().model, params: { ...ctl.fixed(), ...cloneJSON(ctl.values) }, context: contextOf(ui().model) });
        clearRejection(el);
      } catch (err) {
        if (isBug(err)) throw err;
        markRejection(el, rejectionHint(spec, ui().i18n));
      }
    };
    // Beim Verlassen zeigt das Feld den Wert in der Sprache der App.
    const onBlur = () => writeElement(el, spec, ctl.values[name], ui().i18n.getLanguage());
    const live = el.type !== 'checkbox' && el.tagName !== 'SELECT';
    if (live) el.addEventListener('input', onInput);
    if (live) el.addEventListener('blur', onBlur);
    el.addEventListener('change', onChange);
    cleanup(() => {
      if (live) el.removeEventListener('input', onInput);
      if (live) el.removeEventListener('blur', onBlur);
      el.removeEventListener('change', onChange);
      ctl.unregister(name);
    });
  });

  Alpine.directive('dialog', (el, { expression, modifiers }, { cleanup }) => {
    const ref = expression.trim();
    const ui = uiOf(Alpine, el, 'x-dialog');
    const target = findRef(Alpine, el, ref);
    if (!target) throw new Error(`x-dialog="${ref}": no element with x-ref="${ref}"`);
    for (const cmd of [el.dataset.dialogCommand, el.dataset.dialogDelete]) if (cmd) buttonCommandDef(ui, cmd);
    const cmd = el.dataset.dialogCommand ?? formIn(target)?.getAttribute('x-command-form')?.trim();
    if (cmd) checkDefaultArgs(el, buttonCommandDef(ui, cmd).params);
    if (cmd) setHelpKey(el, `modules.${ui.moduleId}.actions.${cmd}.help`);
    const event = modifiers.includes('dblclick') ? 'dblclick' : 'click';
    const onOpen = () => { openDialogSafely(Alpine, el, ref, optionsFromButton(el)); };
    el.addEventListener(event, onOpen);
    cleanup(() => el.removeEventListener(event, onOpen));
  });
}
