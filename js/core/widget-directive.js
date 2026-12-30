/**
 * D.Mike — Direktive x-widget (widget-directive.js)
 *
 * `<div x-widget="stats-table" x-widget-rows="stats" x-widget-conf-level="model.confLevel">`
 * hängt ein Widget aus der Registry ein. Jede Eingabe `x-widget-<prop>`
 * (kebab-case) ist ein Pfad im Scope des Hosts; sie wird in einem Effect
 * gelesen, gegen die Feldart des Widgets geprüft und reaktiv gespiegelt.
 * Ein Zeichenkettenliteral (`x-widget-algo-id="'grr'"`) ist ein fester Wert:
 * einmal geprüft, ohne Effect.
 * `x-widget-value` bindet einen Wert über den Wertkanal (prüfender Setter).
 * Ausgang: `command(name, args)` in den Mount-Optionen führt ein Kommando des
 * Hosts aus (Model vor Viewmodel, wie `x-command`) und liefert dessen Ergebnis;
 * einen unbekannten Namen meldet es per console.warn und gibt `{ ok: false }`.
 * Das Widget besitzt sein Element allein: eigener Daten-Stack an der
 * Wurzel, kein `x-data` — Namen des Hosts fallen nicht durch. Fehlbindungen
 * werfen nicht (Alpine initialisierte sonst die Geschwister nicht), sie
 * zeigen das Widget im Fehlerzustand und gehen per console.warn hinaus.
 */
import { checkValue, TILE_WIDGET_NAME } from './model.js';
import { TableData } from './table-data.js';
import { isBug, openChannel } from './value-channel.js';
import { cloneTemplate } from './dom.js';
import { clearRejection, markRejection } from './param-input.js';
import { isUiCommand, runUiCommand } from './command-directives.js';
import { collectWidgetSlots, provideWidgetSlots, registerWidgetOutlets } from './widget-slots.js';

const registered = new WeakMap();
/** Zeichenkettenliteral als gebundener Wert: `'text'` (ohne Apostroph im Inneren). */
export const WIDGET_LITERAL = /^'([^']*)'$/;
const PROP_ATTR = /^x-widget-([a-z][a-z0-9-]*)$/;
const EVENT_ATTR = /^(?:@|x-on:)widget-([^.]+)(.*)$/;
const LOCAL_EVENT_MODIFIERS = new Set(['self', 'once', 'stop', 'prevent']);

/**
 * Gemeinsamer Vertrag für synchrone Alpine-Listener am Widget-Wirt.
 * @param {string} name Attributname vor oder nach Alpines @-Umschreibung
 * @returns {{ event: string, modifiers: string[], unsupported: string|undefined }|null}
 */
export function widgetListener(name) {
  const match = EVENT_ATTR.exec(name);
  if (!match) return null;
  const [, event, suffix] = match;
  const modifiers = suffix.split('.').slice(1);
  return { event, modifiers, unsupported: modifiers.find((modifier) => !LOCAL_EVENT_MODIFIERS.has(modifier)) };
}

/** @param {string} kebab @returns {string} */
const camel = (kebab) => kebab.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());

/** @param {string} name @returns {string} */
const kebab = (name) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/**
 * Pfad lesen (`a.b.c`); CSP: kein Ausdruck.
 * @param {object} scope @param {string} path @returns {any}
 */
function readPath(scope, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), scope);
}

/**
 * Das Widget mit passendem `forKind` zu einer Feldbeschreibung (`list(columnRef)` zählt als `columnRef`).
 * @param {Record<string, { schema: any }>} widgets @param {object} spec @returns {string|null}
 */
export function widgetForKind(widgets, spec) {
  const kind = spec.kind === 'list' && /** @type {any} */ (spec).item?.kind === 'columnRef' ? 'columnRef' : spec.kind;
  return Object.keys(widgets).find((n) => widgets[n].schema?.forKind === kind) ?? null;
}

/**
 * Eingabewert tief kopieren. Gelesen wird durch die reaktive Hülle (jede verschachtelte Lesung wird verfolgt),
 * geschrieben in eine einfache Kopie; Schlüssel mit `undefined` fallen weg, Zahlen müssen endlich sein
 * (`NaN`/`Infinity` werden mit Feldname gemeldet statt still zu `null`). Danach `structuredClone` für Sonderwerte (Date, Map, …).
 * @param {any} Alpine @param {any} value @param {string} field @returns {any}
 */
function cloneInput(Alpine, value, field) {
  const bad = (at, v, why) => new Error(`invalid ${at} ${String(v)}; allowed: ${why}`);
  const seen = new WeakSet();
  const bare = (v, at) => {
    if (typeof v === 'number' && !Number.isFinite(v)) throw bad(at, v, 'any finite number');
    if (typeof v === 'function' || typeof v === 'symbol') throw bad(at, v, 'plain data');
    if (v === null || typeof v !== 'object') return v;
    if (seen.has(v)) throw bad(at, '[circular]', 'plain data');
    seen.add(v);
    try {
      if (Array.isArray(v)) return Array.from({ length: v.length }, (_, i) => bare(v[i], `${at}[${i}]`));
      if (Object.getPrototypeOf(v) === Object.prototype) {
        return Object.fromEntries(Object.entries(v)
          .filter(([, value]) => value !== undefined)
          .map(([key, value]) => [key, bare(value, `${at}.${key}`)]));
      }
      return Alpine.raw(v);
    } finally { seen.delete(v); }
  };
  const copy = bare(value, field);
  try { return structuredClone(copy); } catch (err) { throw bad(field, Object.prototype.toString.call(copy), `plain data (${err.message})`); }
}

/** Nur Datenobjekte und Tabellen haben ausschließlich durch Einfrieren geschützte Eingabewerte. */
function freezeProp(value, field) {
  if (value === null || typeof value !== 'object') return value;
  if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype && !(value instanceof TableData)) {
    throw new Error(`invalid ${field}; allowed: plain data`);
  }
  for (const [key, child] of Object.entries(value)) freezeProp(child, `${field}.${key}`);
  return Object.freeze(value);
}

/** Lesefassade mit Gettern, damit Alpine Änderungen im internen Objekt weiterhin verfolgt. */
function readableProps(props, schema) {
  return Object.freeze(Object.defineProperties({}, Object.fromEntries(
    Object.keys(schema).map((name) => [name, { enumerable: true, get: () => props[name] }]),
  )));
}

/**
 * Ein Widget an `el` einhängen. Auch von `x-field` für Widget-Feldarten benutzt.
 * @param {any} Alpine
 * @param {HTMLElement} el Wirtselement
 * @param {string} name
 * @param {{ schema: any, mount: Function, view?: Function, template?: string }|undefined} entry
 * @param {{ valuePath: string|null, channel?: import('./value-channel.js').ValueChannel, i18n: any, effect: Function, cleanup: Function, host?: object, hostStack?: object[], loadError?: string, lazy?: boolean }} opts `channel`: der schon geöffnete Wertkanal (von `x-field`)
 * @returns {void}
 */
export function mountWidget(Alpine, el, name, entry, { valuePath, channel, i18n, effect, cleanup, host = Alpine.$data(el), hostStack = Alpine.closestDataStack(el), loadError, lazy = false }) {
  const where = `x-widget="${name}"`;
  const root = document.createElement('div');
  root.className = 'widget-root';
  el.append(root);
  let disposeMount = () => {};
  cleanup(() => {
    try { disposeMount(); } finally { root.remove(); }
  });
  const fail = (message) => {
    root.classList.add('widget-root--error');
    root.textContent = i18n.t('common.widget.bindError', { message });
    console.warn(`${where}: ${message}`);
  };
  if (!entry) { fail(loadError ?? `unknown widget ${name}`); return; }
  if (!entry.schema) { fail(`widget ${name} has no schema`); return; }
  if (typeof entry.mount !== 'function') { fail(`widget ${name} has no mount function`); return; }
  const { schema } = entry;
  let templates;
  try {
    templates = collectWidgetSlots(el, schema);
  } catch (error) {
    fail(error.message);
    return;
  }
  const moduleWidget = TILE_WIDGET_NAME.test(name);
  const services = moduleWidget
    ? Object.freeze({ i18n: Object.freeze({ t: i18n.t.bind(i18n), getLanguage: i18n.getLanguage.bind(i18n) }) })
    : Alpine.raw(host._ui?.services ?? null);
  if (!services) { fail('no services in scope (module or tile of the new form)'); return; }

  const bound = new Map();
  for (const attr of el.getAttributeNames()) {
    const m = PROP_ATTR.exec(attr);
    if (!m || m[1] === 'value') continue;
    bound.set(camel(m[1]), el.getAttribute(attr).trim());
  }
  for (const p of bound.keys()) if (!Object.hasOwn(schema.props, p)) { fail(`unknown input x-widget-${kebab(p)}`); return; }
  for (const [p, s] of Object.entries(schema.props)) {
    if (!bound.has(p) && s.optional !== true) { fail(`missing x-widget-${kebab(p)}`); return; }
  }
  if (valuePath !== null && !schema.value) { fail(`${name} takes no x-widget-value`); return; }

  // Das Widget ist lebendig, bis sein Element abgebaut wird; das Aufräumen steht vor dem Einhängen,
  // damit ein Abbau während des Mounts nichts zurücklässt.
  let alive = true;
  let handle = null;
  const runners = new Set();
  let stopProvidingSlots = () => {};
  const dispose = () => {
    for (const runner of runners) Alpine.release(runner);
    runners.clear();
    const previous = handle;
    handle = null;
    try {
      previous?.destroy?.();
    } finally {
      stopProvidingSlots();
      Alpine.destroyTree(root);
      delete root._x_dataStack;
    }
  };
  disposeMount = () => {
    alive = false;
    dispose();
  };

  const props = Alpine.reactive({});
  const publicProps = moduleWidget ? readableProps(props, schema.props) : props;
  // Bewusst nicht reaktiv: sonst läse jeder Effekt über `showError` die Fehler der anderen Eingaben mit.
  const errors = {};
  const crashed = new Set();
  let mounted = false;
  let released = false;
  let eventError = false;
  const showError = () => root.classList.toggle('widget-root--error', eventError || Object.keys(errors).length > 0 || crashed.size > 0);
  const warnEvent = (message) => {
    eventError = true;
    showError();
    console.warn(`${where}: ${message}`);
    return false;
  };
  const emit = (event, detail) => {
    if (!alive || released) return false;
    const events = schema.events ?? {};
    if (!Object.hasOwn(events, event)) return warnEvent(`unknown event ${event}`);
    let payload;
    try {
      payload = checkValue(events[event], event, cloneInput(Alpine, detail, event));
    } catch (err) {
      return warnEvent(err.message);
    }
    if (eventError) { eventError = false; showError(); }
    el.dispatchEvent(new CustomEvent(`widget-${event}`, { detail: payload, bubbles: false, composed: false }));
    return true;
  };
  /**
   * Alle Effekte des Widgets (Eingaben und Mount) laufen hier durch: ein werfender Lauf bliebe sonst in Alpines Flush stecken
   * und hielte die ganze Reaktivität an. Nach Abbau oder Mount-Fehler tut ein Effekt nichts mehr und liest nichts mehr.
   * `key` benennt den Effekt stabil (`prop:<Eingabe>` beziehungsweise `<widget>#<laufende Nummer>` je Mount-Effekt).
   */
  const guarded = (key, fn, ...rest) => {
    const runner = effect(() => {
      if (!alive || released) return;
      try {
        fn();
        if (crashed.delete(key) && mounted) showError();
      } catch (err) {
        crashed.add(key);
        console.warn(`${where}: ${err?.message ?? err}`);
        if (mounted) showError();
        else root.classList.add('widget-root--error');
      }
    }, ...rest);
    // Alpines Direktive gibt nur ihren letzten Effect frei.
    if (alive && !released) runners.add(runner);
    else Alpine.release(runner);
    return runner;
  };
  /** Mount fehlgeschlagen: Effekte stilllegen, Fehlerzustand zeigen. */
  const abort = (message) => {
    released = true;
    try {
      dispose();
    } catch (error) {
      console.warn(`${where}: ${error?.message ?? error}`);
    } finally {
      root.replaceChildren();
      fail(message);
    }
  };

  for (const [p, path] of bound) {
    const spec = schema.props[p];
    const lit = WIDGET_LITERAL.exec(path);
    if (lit) {
      try { props[p] = checkValue(spec, `${name}.${p}`, lit[1]); } catch (err) { errors[p] = String(err.message); }
      continue;
    }
    guarded(`prop:${p}`, () => {
      try {
        const raw = readPath(host, path);
        if (spec.kind === 'table' && !moduleWidget) {
          // Nur Art und Identität (P7): kein checkValue, kein Kopieren — sonst O(n) je Effekt.
          const t = Alpine.raw(raw);
          if (t === undefined && spec.optional === true) props[p] = undefined;
          else if (t instanceof TableData) props[p] = t;
          else throw new Error(`${name}.${p}: expected a TableData`);
        } else {
          const field = `${name}.${p}`;
          const checked = raw === undefined && spec.optional === true ? undefined
            : checkValue(spec, field, cloneInput(Alpine, raw ?? null, field));
          props[p] = moduleWidget ? freezeProp(checked, field) : checked;
        }
        delete errors[p];
      } catch (err) {
        errors[p] = String(err.message);
        // Beim Einhängen meldet `fail` gesammelt; erst Wiederläufe warnen selbst.
        if (mounted) console.warn(`${where}: ${err.message}`);
      }
      if (mounted) showError();
    });
  }
  if (Object.keys(errors).length) { abort(Object.values(errors).join('; ')); return; }

  try {
    let value = null;
    if (valuePath !== null) {
      const ch = channel ?? openChannel(Alpine, el, valuePath, { where: 'x-widget-value', i18n });
      const set = (v) => {
        const ok = ch.set(v);
        if (ok) clearRejection(el);
        else markRejection(el, ch.rejected.message);
        return ok;
      };
      value = { spec: ch.spec, name: ch.name, get: ch.get, set, asAuto: ch.asAuto, get rejected() { return ch.rejected; } };
    }
    const bindings = { props: publicProps, value, services, emit };
    const view = entry.view?.(bindings) ?? {};
    // Widget-Getter laufen im reaktiven Scope, sobald ein Outlet oder eine Bindung sie liest.
    const data = Alpine.reactive(Object.defineProperties({}, {
      ...Object.getOwnPropertyDescriptors(view),
      props: { value: publicProps, enumerable: true, writable: true, configurable: true },
    }));
    Object.defineProperty(Alpine.raw(data), '_ui', { value: { services }, enumerable: false, configurable: true });
    root._x_dataStack = [data];
    stopProvidingSlots = provideWidgetSlots(root, { templates, schema, hostStack });
    if (entry.template) root.append(...cloneTemplate(entry.template));
    let mountEffects = 0;
    const guardedEffect = (fn, ...rest) => guarded(`${name}#${mountEffects++}`, fn, ...rest);
    /** Kommando des Hosts; `_ui` erst beim Aufruf gelesen. Wirft nie. */
    const command = async (cmd, args = {}) => {
      const ui = host._ui;
      if (!isUiCommand(ui, cmd)) {
        const error = new Error(`unknown command ${cmd}`);
        console.warn(`${where}: ${error.message}`);
        return { ok: false, error };
      }
      return runUiCommand(ui, cmd, args);
    };
    const mountOptions = { ...bindings, effect: guardedEffect };
    handle = entry.mount(root, moduleWidget ? mountOptions : { ...mountOptions, command });
    if (!alive) { handle?.destroy?.(); handle = null; return; }
    mounted = true;
    showError();
    Alpine.initTree(root);
  } catch (err) {
    released = true;
    if (!lazy && isBug(err)) throw err;
    if (alive) abort(String(err?.message ?? err));
  }
}

/**
 * `x-widget` registrieren; je Alpine-Instanz einmal wirksam, weitere Aufrufe ergänzen die Widgets.
 * @param {any} Alpine
 * @param {{ i18n: any, widgets: Record<string, any>, loadWidget?: import('./module-registry.js').ModuleRegistry['loadTileWidget'] }} deps
 * @returns {void}
 */
export function registerWidgetDirective(Alpine, { i18n, widgets, loadWidget }) {
  let reg = registered.get(Alpine);
  if (reg) {
    reg.i18n = i18n;
    reg.loadWidget = loadWidget;
    Object.assign(reg.widgets, widgets);
    return;
  }
  reg = { i18n, widgets: { ...widgets }, loadWidget };
  registered.set(Alpine, reg);
  registerWidgetOutlets(Alpine, { readPath, cloneInput, freeze: freezeProp });
  // Ein nicht-bubbelndes DOM-Event ist in der Capture-Phase weiterhin
  // beobachtbar. Deklarative Alpine-Handler reagieren nur am Event-Ziel.
  Alpine.directive('invalid-widget-listener', (el, { original }) => {
    console.warn(`${original}: unsupported modifier for a local widget event`, el);
  });
  Alpine.mapAttributes((attr) => {
    const listener = widgetListener(attr.name);
    if (!listener) return attr;
    if (listener.unsupported !== undefined) {
      // Alpine must never register the rejected listener or schedule a delayed callback.
      return { name: attr.name.replace(/^(?:@|x-on:)/, 'x-invalid-widget-listener:'), value: attr.value };
    }
    if (listener.modifiers.includes('self')) return attr;
    return { name: `${attr.name}.self`, value: attr.value };
  });
  Alpine.directive('widget', (el, { expression }, { effect, cleanup }) => {
    const name = String(expression).trim();
    const opts = {
      valuePath: el.hasAttribute('x-widget-value') ? el.getAttribute('x-widget-value').trim() : null,
      i18n: reg.i18n, effect, cleanup, host: Alpine.$data(el), hostStack: Alpine.closestDataStack(el),
    };
    const entry = Object.hasOwn(reg.widgets, name) ? reg.widgets[name] : undefined;
    if (entry || !reg.loadWidget || !TILE_WIDGET_NAME.test(name)) {
      mountWidget(Alpine, el, name, entry, opts);
      return;
    }
    let alive = true;
    cleanup(() => { alive = false; });
    reg.loadWidget(name).then(
      (loaded) => { if (alive) mountWidget(Alpine, el, name, loaded, { ...opts, lazy: true }); },
      (err) => { if (alive) mountWidget(Alpine, el, name, undefined, { ...opts, loadError: String(err?.message ?? err) }); },
    );
  });
}
