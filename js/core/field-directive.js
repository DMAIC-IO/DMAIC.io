/**
 * D.Mike — Direktive x-field (field-directive.js)
 *
 * `x-field="model.alpha"` bindet ein Formularfeld an ein Feld des
 * deklarativen Models (core/model.js): setzt bei Zahlen `type="text"` und
 * `inputmode` aus dem Schema, schreibt über den prüfenden Setter, zeigt eine
 * Ablehnung
 * (`aria-invalid` + Hinweis mit Bereich) und setzt das Feld bei einer
 * abgelehnten Eingabe auf den gültigen Wert zurück. Zahlen liest `parseNumber`
 * (Komma oder Punkt) und zeigt `formatNumber` in der App-Sprache (Profil
 * `input`); ein ausdrückliches `type="number"`/`"range"` bekommt `String(value)`
 * und die Grenzen `min`/`max` aus dem Schema, sofern das Template keine nennt.
 * Fehlt ein `data-help-key`, entsteht er aus dem
 * Feldnamen. Ersetzt für Schema-Module das param-input-Mixin.
 *
 * `x-field="state.name"` bindet ebenso an ein Feld des UI-State
 * (`defineState`): der State hat keine prüfenden Setter, darum prüft die
 * Direktive mit `checkValue`, bevor sie schreibt. Der Anker heißt dann
 * `modules.<id>.state.<name>.help`.
 *
 * Pfade (`core/field-path.js`): `model.<feld>`, `state.<feld>`,
 * `model.<liste>[i].<feld>` und `<eintrag>.<feld>` aus einem `x-for`. Felder
 * in Listeneinträgen prüft `checkValue` gegen die Element-Spec; der Anker
 * heißt `modules.<id>.fields.<liste>.<feld>.help`. `type="date"`/`"time"`
 * kommt aus den Feldarten `date()`/`time()`.
 *
 * `x-set="<pfad>"` an einer Gruppe (kein `input`/`select`/`textarea`) bindet
 * deren Optionen (`core/choice-group.js`); Pfade wie `x-field`.
 *
 * `x-field` auf einer Feldart, für die ein Widget zuständig ist (z. B. `columnRef`
 * und `list(columnRef)` für den Spalten-Picker), steht auf einem Wirtselement
 * (`div`); die Direktive hängt dort das Widget aus der übergebenen Registry ein
 * (`mountWidget`). Module rufen keine Methoden des Widgets auf und stylen nur das
 * Wirtselement.
 *
 * CSP-tauglich: kein Ausdruck wird ausgewertet — der Pfad wird zerlegt und
 * über `Alpine.$data` gelesen.
 */
import { widgetForKind, mountWidget } from './widget-directive.js';
import { openChannel, anchorHelp, rejectionHint, invariantHint, isBug, isNumeric } from './value-channel.js';
import { bindChoiceGroup, isChoiceGroup } from './choice-group.js';
import { contextOf } from './model.js';
import { parseNumber, formatNumber } from './number-format.js';
import { clearRejection, markRejection } from './param-input.js';
import { keyedRowMatch, parseFieldPath } from './field-path.js';

export { rejectionHint, invariantHint };

const registered = new WeakSet();

/** Widget-Registry und i18n je Alpine-Instanz; spätere Aufrufe ergänzen die Widgets, die letzte i18n gilt. */
const stateOf = new WeakMap();
const mergeInputs = new WeakMap();

/** Hold the active control's unfinished text while the project merge dialog takes focus.
 * @param {Element|null} element
 * @param {Pick<import('./state-manager.js').StateManager, 'getActiveProjectId'>} stateManager
 * @returns {{hold: () => boolean, release: (discard?: boolean) => void}|null}
 */
export function holdProjectMergeField(element, stateManager) {
  return mergeInputs.get(element)?.(stateManager) ?? null;
}

/** Auch von `x-param` benutzt. @param {HTMLElement} el @param {object} spec */
export function applyAttributes(el, spec) {
  if (el.tagName !== 'INPUT') return;
  if (spec.kind === 'date' || spec.kind === 'time') {
    if (!el.hasAttribute('type')) el.setAttribute('type', spec.kind);
    if (spec.kind === 'time' && spec.step !== undefined && !el.hasAttribute('step')) el.setAttribute('step', String(spec.step * 60));
    return;
  }
  if (!isNumeric(spec)) return;
  // type="text": die Zahl liest und zeigt der Kern in der App-Sprache; der
  // Bereich (min/max/step) hätte bei Text keine Wirkung, ihn prüft der Setter.
  if (!el.hasAttribute('type')) {
    el.setAttribute('type', 'text');
    el.setAttribute('inputmode', spec.integer || spec.kind === 'index' ? 'numeric' : 'decimal');
  }
  // Spinner, Pfeiltasten und Regler brauchen den Bereich; ein engerer aus dem Template bleibt.
  if (el.type === 'number' || el.type === 'range') {
    for (const key of ['min', 'max']) {
      if (spec[key] !== undefined && !el.hasAttribute(key)) el.setAttribute(key, String(spec[key]));
    }
  }
}

/** Auch von `x-param` benutzt. @param {HTMLInputElement} el @param {object} spec @returns {any} der Rohwert für den Setter */
export function readElement(el, spec) {
  if (el.type === 'checkbox') return el.checked;
  const raw = el.value;
  if (!isNumeric(spec)) return raw;
  if (spec.nullable && raw.trim() === '') return null;
  const n = parseNumber(raw);
  return typeof n === 'number' && Number.isFinite(n) ? n : raw;
}

/** Auch von `x-param` benutzt. @param {HTMLInputElement} el @param {object} spec @param {any} value @param {string} [lang] App-Sprache für Zahlen */
export function writeElement(el, spec, value, lang = 'en') {
  if (el.type === 'checkbox') { el.checked = value === true; return; }
  const shown = value === null || value === undefined ? ''
    : isNumeric(spec) && typeof value === 'number' && el.type !== 'number' && el.type !== 'range' ? formatNumber(value, lang, { profile: 'input' })
      : String(value);
  // Beim Tippen nicht überschreiben, solange das Feld denselben Wert meint
  // („0,“ oder „1.“ würden sonst zu „0“ bzw. „1“ gekürzt).
  if (el.ownerDocument?.activeElement === el && isNumeric(spec) && readElement(el, spec) === value) return;
  if (el.value !== shown) el.value = shown;
}

/**
 * Die Direktive registrieren. Vor `Alpine.start()` aufrufen; je Alpine-Instanz einmal.
 * @param {object} Alpine der Default-Export von csp.js
 * @param {{ i18n: { t: (key: string, params?: object) => string, getLanguage: () => string }, widgets?: Record<string, any> }} deps `widgets`: Widget-Registry (`js/widgets/registry.js`)
 * @returns {void}
 */
export function registerFieldDirective(Alpine, { i18n, widgets }) {
  let reg = stateOf.get(Alpine);
  if (!reg) stateOf.set(Alpine, reg = { i18n, widgets: {} });
  reg.i18n = i18n;
  if (widgets) Object.assign(reg.widgets, widgets);
  if (registered.has(Alpine)) return;
  registered.add(Alpine);
  Alpine.directive('field', (el, { expression }, { effect, cleanup }) => {
    const { widgets, i18n } = reg;
    const ch = openChannel(Alpine, el, expression, { where: 'x-field', i18n });
    const { spec } = ch;
    const widgetName = widgetForKind(widgets, spec);
    if (ch.isCurrent && (widgetName || el.tagName !== 'INPUT' || !['text', 'number', 'range'].includes(el.type))) {
      throw new Error(`x-field="${expression}": dynamic object selection needs a native numeric input`);
    }
    const data = Alpine.$data(el);
    if (widgetName) {
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName)) {
        throw new Error(`x-field="${expression}": a ${spec.kind === 'list' ? spec.item.kind : spec.kind} field needs a host element (div), not <${el.tagName.toLowerCase()}>`);
      }
      anchorHelp(el, data, ch.helpKey);
      mountWidget(Alpine, el, widgetName, widgets[widgetName], { valuePath: expression, channel: ch, i18n, effect, cleanup });
      return;
    }
    if (spec.kind === 'columnRef' || (spec.kind === 'list' && spec.item?.kind === 'columnRef')) {
      throw new Error(`x-field ${expression}: no widget registered for columnRef`);
    }
    applyAttributes(el, spec);
    anchorHelp(el, data, ch.helpKey);
    // Nach einer Ablehnung beim Tippen bleibt der getippte Text stehen,
    // solange das Feld den Fokus hat: eine Invariante schreibt und stellt
    // zurück, das stößt diesen Effect an und überschriebe sonst die Eingabe.
    let liveRejected = false;
    /** @type {{ matches: () => boolean, held: boolean }|null} */
    let mergeDraft = null;
    // Typing writes partial values live. `typing` holds the value before the
    // input and the last one it wrote; a rejected change goes back to the first.
    /** @type {{ before: any, written: any }|null} */
    let typing = null;
    const stillBound = () => {
      if (!ch.isCurrent || ch.isCurrent()) return true;
      typing = null;
      mergeDraft = null;
      liveRejected = false;
      clearRejection(el);
      return false;
    };
    const show = () => {
      if (!stillBound()) return;
      const value = ch.get(); // immer lesen: der Effect bleibt so am Feld angemeldet
      if (mergeDraft?.matches()) return;
      if (mergeDraft) { mergeDraft = null; liveRejected = false; }
      if (liveRejected && el.ownerDocument?.activeElement === el) return;
      writeElement(el, spec, value, reg.i18n.getLanguage());
    };
    if (el.tagName === 'SELECT') {
      // Optionen aus x-for entstehen erst nach dieser Direktive. Der
      // aufgeschobene Abgleich darf nach dem Abbau nicht mehr laufen: dann
      // fehlen dem Element die Daten der Komponente (Alpine.$data ohne model).
      let alive = true;
      Alpine.nextTick(() => { if (alive) show(); });
      const observer = new MutationObserver(show);
      observer.observe(el, { childList: true, subtree: true });
      cleanup(() => { alive = false; observer.disconnect(); });
    }

    // Die letzte Ablehnung für `fieldError(path)` der Komponente; beim Tippen entsteht keine.
    const rejectionPath = ch.errorPath ?? expression;
    const rejectionOwner = ch.errorPath ? Symbol() : undefined;
    const fieldErrors = () => data._ui?.fieldErrors;
    // Die Markierung lebt so lange wie die Meldung: fällt sie weg, weil ein
    // Invariantenpartner den Wert gültig gemacht hat, fällt auch die Markierung.
    effect(() => {
      show();
      const errors = fieldErrors();
      if (errors && !errors.message(rejectionPath)) clearRejection(el);
    });
    const takeBack = () => {
      if (!stillBound()) return;
      // Written by someone else meanwhile (undo, command, api): that value stays.
      if (!typing || Object.is(typing.before, typing.written) || !Object.is(ch.get(), typing.written)) return;
      try {
        ch.rawSet(typing.before);
      } catch (err) {
        if (isBug(err)) throw err; // no longer valid: the last valid value stays
      }
    };
    const commit = (live) => {
      if (!stillBound()) return;
      if (live && !typing) { const value = ch.get(); typing = { before: value, written: value }; }
      if (ch.set(readElement(el, spec))) {
        if (live) typing.written = ch.get();
        else typing = null;
        liveRejected = false;
        clearRejection(el);
        fieldErrors()?.clear(rejectionPath);
      } else if (live) {
        liveRejected = true;
      } else {
        liveRejected = false;
        takeBack();
        typing = null;
        show();
        markRejection(el, ch.rejected.message);
        fieldErrors()?.set(rejectionPath, {
          message: ch.rejected.message,
          model: ch.kind === 'state' ? data.state : data.model,
          fields: ch.rejected.fields,
        }, rejectionOwner);
      }
    };
    const onInput = () => { mergeDraft = null; commit(true); };
    const onChange = () => {
      if (mergeDraft?.held) return;
      mergeDraft = null;
      commit(false);
    };
    const live = el.type !== 'checkbox' && el.tagName !== 'SELECT';
    // Beim Verlassen zeigt das Feld den Model-Wert in der Sprache der App:
    // „1.234“ in de ergibt 1,234 im Model, der Effect läuft bei gleichem Wert nicht erneut.
    const onBlur = () => {
      typing = null;
      if (!mergeDraft?.held) mergeDraft = null;
      show();
    };

    const capture = stateManager => {
      if (!stillBound()) return null;
      const { value: text } = el;
      if (!liveRejected && !(typing && isNumeric(spec) && /[.,]\s*$/.test(text))) return null;
      const services = Alpine.$data(el)._ui?.services;
      if (services?.stateManager !== stateManager || !services.instanceId) return null;
      const { root, steps, field } = parseFieldPath(expression);
      const initial = Alpine.$data(el);
      const stack = Alpine.closestDataStack(el);
      const rowMatch = ch.kind === 'item' && root !== 'model' ? keyedRowMatch(Alpine, initial.model, initial[root]) : null;
      const binding = () => {
        const scope = Alpine.$data(el);
        let parent = scope[root];
        const keyOf = step => step.ref === undefined ? step.at
          : step.ref.split('.').reduce((value, segment) => value?.[segment], scope);
        const identity = [scope._ui?.instanceId, scope.model, rowMatch ? rowMatch(parent) : parent,
          el.getAttribute('x-field'), el.type];
        for (const step of steps) {
          const key = step.kind === 'index' ? keyOf(step) : step.name;
          parent = parent?.[key];
          if (step.kind === 'index') identity.push(key, parent);
        }
        if (typeof field === 'object') identity.push(keyOf(field));
        return identity;
      };
      const identity = binding();
      if (rowMatch && !identity[2]) return null;
      const projectId = stateManager.getActiveProjectId();
      const epoch = stateManager.getProjectEpoch();
      const incarnation = stateManager.getProjectIncarnation();
      if (!projectId || !incarnation) return null;
      const draft = { held: true, matches: () => mergeInputs.get(el) === capture && el.isConnected
        && stateManager.getActiveProjectId() === projectId && stateManager.getProjectEpoch() === epoch
        && stateManager.getProjectIncarnation() === incarnation && !Alpine.$data(el)._ui?.isGone?.()
        && (ch.isCurrent?.() ?? true) && Alpine.closestDataStack(el) === stack
        && binding().every((value, index) => Object.is(value, identity[index])) };
      mergeDraft = draft;
      return {
        hold() {
          if (mergeDraft !== draft || !draft.matches()) return false;
          draft.held = true;
          return true;
        },
        release(discard = false) {
          if (mergeDraft !== draft) return;
          if (!draft.matches()) { mergeDraft = null; liveRejected = false; return; }
          draft.held = false;
          if (discard) {
            mergeDraft = null;
            liveRejected = false;
            show();
          } else if (el.value !== text) el.value = text;
        },
      };
    };
    if (live) {
      mergeInputs.set(el, capture);
      el.addEventListener('input', onInput);
      el.addEventListener('blur', onBlur);
    }
    el.addEventListener('change', onChange);
    cleanup(() => {
      if (mergeInputs.get(el) === capture) mergeInputs.delete(el);
      mergeDraft = null;
      if (live) el.removeEventListener('input', onInput);
      if (live) el.removeEventListener('blur', onBlur);
      el.removeEventListener('change', onChange);
      if (rejectionOwner) fieldErrors()?.clear(rejectionPath, rejectionOwner);
    });
  });

  Alpine.directive('set', (el, { expression }, { effect, cleanup }) => {
    if (!isChoiceGroup(el)) {
      throw new Error(`x-set="${expression}" binds a group of options; use x-field on <${el.tagName.toLowerCase()}>`);
    }
    const ch = openChannel(Alpine, el, expression, { where: 'x-set', i18n: reg.i18n });
    const data = Alpine.$data(el);
    anchorHelp(el, data, ch.helpKey);
    bindChoiceGroup(el, {
      spec: ch.spec,
      name: ch.name,
      radioName: `${data._ui?.instanceId ?? data.moduleId ?? 'group'}-${expression}`,
      read: ch.get,
      write: ch.rawSet,
      hint: ch.hint,
      checkCtx: () => ({ root: data.model, context: contextOf(data.model) }),
      effect,
      cleanup,
    });
  });
}
