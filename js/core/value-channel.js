/**
 * D.Mike — Wertkanal (value-channel.js)
 *
 * Gemeinsamer Weg von Bindungen (`x-field`, `x-set`) und Widgets
 * (`x-widget-value`) zum Model: Pfad auflösen, Wert lesen, über den prüfenden
 * Setter schreiben, Ablehnung als Meldung halten. Programmierfehler
 * (TypeError, ReferenceError, SyntaxError) werden weitergeworfen.
 */
import { resolveTarget } from './field-path.js';
import { describeRange } from './param-input.js';
import { schemaOf, asAutoWrite } from './model.js';
import { isReadOnlyError } from './write-guard.js';

/**
 * Ablehnung: `invariant` ist der Name der verletzten Invariante (sonst `null`),
 * `fields` die Wurzelfelder, an denen sie hängt (Invariante: deren Felder,
 * Feldregel: das Wurzelfeld des Pfads).
 * @typedef {{ message: string, invariant: string|null, fields: string[] }} Rejection
 * @typedef {{ spec: object, name: string, helpKey: string, kind: 'model'|'state'|'item', get: () => any,
 *   isCurrent?: () => boolean, errorPath?: string, set: (value: any) => boolean, rawSet: (value: any) => void,
 *   rejected: Rejection, hint: (err: any) => string, asAuto: (fn: () => void) => void }} ValueChannel
 */

/** Programmierfehler, die nicht als Ablehnung einer Eingabe gelten. @param {unknown} err @returns {boolean} */
export const isBug = (err) => err instanceof TypeError || err instanceof ReferenceError || err instanceof SyntaxError;

/** Zahlenfeld (`number`, `index`)? @param {object} spec @returns {boolean} */
export const isNumeric = (spec) => spec.kind === 'number' || spec.kind === 'index';

/**
 * Der Hinweis zu einer abgelehnten Eingabe: mit Bereich bei Zahlenfeldern.
 * @param {object} spec Feldbeschreibung
 * @param {{ t: (key: string, params?: object) => string, getLanguage: () => string }} i18n
 * @returns {string}
 */
export function rejectionHint(spec, i18n) {
  const range = isNumeric(spec) ? describeRange(spec, i18n.getLanguage(), (k, p) => i18n.t(k, p)) : '';
  return range ? i18n.t('common.inputRejected', { range }) : i18n.t('common.inputRejectedPlain');
}

/**
 * Der Hinweis zu einer Ablehnung durch eine Invariante des Models.
 * @param {{ t: (key: string) => string }} i18n @param {string} moduleId @param {string} name
 * @returns {string}
 */
export function invariantHint(i18n, moduleId, name) {
  return i18n.t(`modules.${moduleId}.invariants.${name}`);
}

/**
 * Den Kanal zu einem Pfad öffnen (`model.<f>`, `state.<f>`, Listenpfade).
 * `rawSet` ist der werfende Setter des Models (für Bindungen, die selbst
 * fangen, z. B. Optionsgruppen); `set` fängt Ablehnungen und meldet `false`.
 * @param {any} Alpine
 * @param {HTMLElement} el Element im Scope der Komponente
 * @param {string} path
 * @param {{ where: string, i18n: { t: Function, getLanguage: () => string } }} opts
 * @returns {ValueChannel}
 */
export function openChannel(Alpine, el, path, { where, i18n }) {
  const target = resolveTarget(Alpine, el, path, where);
  if (target.isCurrent && (where === 'x-set' || where === 'x-widget-value')) {
    throw new Error(`${where}="${path}": dynamic object selection needs x-field on a numeric input`);
  }
  const data = Alpine.$data(el);
  // Erst anlegen, wenn ein Hinweis gezeigt wird: die meisten Kanäle erleben nie eine Ablehnung.
  let rejected = null;
  const rejection = () => (rejected ??= Alpine.reactive({ message: '', invariant: null, fields: [] }));
  const hint = (err) => {
    if (isReadOnlyError(err)) return err.message;
    return typeof err?.invariant === 'string' && data.moduleId
      ? invariantHint(i18n, data.moduleId, err.invariant) : rejectionHint(target.spec, i18n);
  };
  return {
    ...(target.isCurrent && { isCurrent: target.isCurrent, errorPath: target.errorPath }),
    spec: target.spec,
    name: target.name,
    helpKey: target.helpKey,
    kind: target.kind,
    get: target.get,
    rawSet: target.set,
    set(value) {
      try {
        target.set(value);
        if (rejected) Object.assign(rejected, { message: '', invariant: null, fields: [] });
        return true;
      } catch (err) {
        if (isBug(err)) throw err;
        const invariant = typeof err?.invariant === 'string' ? err.invariant : null;
        const fields = invariant ? [...(schemaOf(data.model)?.invariants?.[invariant]?.fields ?? [target.rootField])] : [target.rootField];
        Object.assign(rejection(), { message: hint(err), invariant, fields });
        return false;
      }
    },
    get rejected() { return rejection(); },
    hint,
    /** Run `fn` as an automatic write on the component's model (no user action: no datasets row ids). */
    asAuto(fn) {
      if (schemaOf(data.model)) asAutoWrite(data.model, fn); else fn();
    },
  };
}

/**
 * Hilfe-Anker `modules.<id>.<helpKey>` setzen, wenn das Element keinen hat.
 * @param {HTMLElement} el @param {{ moduleId?: string }} data @param {string} helpKey
 * @returns {void}
 */
export function anchorHelp(el, data, helpKey) {
  if (!el.hasAttribute('data-help-key') && data.moduleId) {
    el.setAttribute('data-help-key', `modules.${data.moduleId}.${helpKey}`);
  }
}
