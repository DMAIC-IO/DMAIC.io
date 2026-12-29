import { checkValue } from './model.js';

const definitions = new WeakMap();
const OUTLET_VALUE_PREFIX = 'x-outlet-';
const OUTLET_PATH = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/;
const attrFor = (name) => OUTLET_VALUE_PREFIX + name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/**
 * Collect the direct slot templates defined by this widget host.
 * A nested widget host owns its own templates.
 * @param {Element} host
 * @param {{ slots?: Record<string, {values: Record<string, any>}> }} schema
 * @returns {Map<string, HTMLTemplateElement>}
 */
export function collectWidgetSlots(host, schema) {
  const templates = new Map();
  for (const candidate of host.querySelectorAll('[x-slot]')) {
    const embedding = candidate.parentElement?.closest('[x-widget]');
    if (embedding && embedding !== host && host.contains(embedding)) continue;
    const name = candidate.getAttribute('x-slot').trim();
    if (!(candidate instanceof HTMLTemplateElement) || candidate.parentElement !== host) {
      throw new Error(`x-slot="${name}" must be a direct child template`);
    }
    if (!Object.hasOwn(schema.slots ?? {}, name)) throw new Error(`unknown slot ${name}`);
    if (templates.has(name)) throw new Error(`duplicate slot ${name}`);
    templates.set(name, candidate);
  }
  return templates;
}

/**
 * Associate one widget root with its slot contract and host scope stack.
 * @param {Element} root
 * @param {{ templates: ReturnType<typeof collectWidgetSlots>, schema: any, hostStack: object[] }} definition
 * @returns {() => void}
 */
export function provideWidgetSlots(root, definition) {
  definitions.set(root, definition);
  return () => { definitions.delete(root); };
}

/**
 * Render slot templates with validated read-only values above the host scope.
 * @param {any} Alpine
 * @param {{ readPath: (scope: object, path: string) => any, cloneInput: (Alpine: any, value: any, field: string) => any, freeze: (value: any, field: string) => any }} deps
 * @returns {void}
 */
export function registerWidgetOutlets(Alpine, { readPath, cloneInput, freeze }) {
  Alpine.directive('outlet', (outlet, { expression }, { effect, cleanup }) => {
    const owner = outlet.closest('.widget-root, .widget-slot');
    const def = definitions.get(owner);
    if (!def) return;
    const name = expression.trim();
    const where = `x-widget="${def.schema.name}" x-outlet="${name}"`;
    const fail = (message) => {
      outlet.classList.add('widget-root--error');
      console.warn(`${where}: ${message}`);
    };
    if (!Object.hasOwn(def.schema.slots ?? {}, name)) { fail(`unknown outlet ${name}`); return; }

    const bindings = Object.entries(def.schema.slots[name].values).map(([key, spec]) => {
      const attr = attrFor(key);
      return { key, spec, attr, path: outlet.getAttribute(attr)?.trim() };
    });
    const unexpected = outlet.getAttributeNames().find((attr) =>
      attr.startsWith(OUTLET_VALUE_PREFIX) && !bindings.some((b) => b.attr === attr));
    if (unexpected) { fail(`unknown binding ${unexpected}`); return; }
    for (const { spec, attr, path } of bindings) {
      if (path === undefined && spec.optional === true) continue;
      if (!OUTLET_PATH.test(path ?? '')) { fail(`${attr} requires a path`); return; }
    }
    const template = def.templates.get(name);
    if (!template) return;

    const widgetScope = Alpine.$data(outlet);
    // Ein reaktiver Snapshot veröffentlicht alle Werte gemeinsam nach erfolgreicher Prüfung.
    const values = Alpine.reactive({ current: {} });
    let wrap = null;
    cleanup(() => {
      if (!wrap) return;
      Alpine.destroyTree(wrap);
      delete wrap._x_dataStack;
      wrap.remove();
      wrap = null;
    });
    effect(() => {
      let checked;
      try {
        checked = Object.fromEntries(bindings.map(({ key, spec, path }) => {
          const field = `${name}.${key}`;
          const raw = path === undefined ? undefined : readPath(widgetScope, path);
          if (raw === undefined && spec.optional === true) return [key, undefined];
          return [key, freeze(checkValue(spec, field, cloneInput(Alpine, raw ?? null, field)), field)];
        }));
      } catch (error) {
        fail(error?.message ?? String(error));
        return;
      }
      values.current = checked;
      outlet.classList.remove('widget-root--error');
      if (wrap) return;

      const reads = Object.freeze(Object.defineProperties({}, Object.fromEntries(
        bindings.map(({ key }) => [key, { enumerable: true, get: () => values.current[key] }]),
      )));
      wrap = document.createElement('div');
      wrap.className = 'widget-slot';
      // Alpine erbt den logischen Host-Stack, unabhängig von der Position im DOM.
      wrap._x_dataStack = [reads, ...def.hostStack];
      wrap.append(template.content.cloneNode(true));
      Alpine.mutateDom(() => outlet.append(wrap));
      Alpine.initTree(wrap);
    });
  });
}
