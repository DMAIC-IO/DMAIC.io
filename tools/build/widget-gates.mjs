/**
 * Gates für `x-widget` (tools/build/widget-gates.mjs)
 *
 * Wie `module-gates.mjs` ein Regex-Scan der Templates: Befunde sind Strings
 * `template: <pfad>: <attr="wert">: <text>` ohne Zeile. Geprüft werden das
 * registrierte Widget, erklärte und gebundene Eingaben, `x-widget-value` nur
 * bei Widgets mit Wert, Feldart gegen Feldart bei `model.`/`state.` und
 * Getter/`computed` des view-Blocks bei allen übrigen Namen. Eingaben `on<Name>`
 * (Feldart text) nennen ein Kommando: nur als Literal, und der Name muss ein
 * Kommando des Moduls sein (Model oder Viewmodel).
 */
import { readdirSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { viewNamesDetailOf } from './view-names.mjs';
import ts from 'typescript';
import { TAG, bodyEnd, parseJs } from './template-scan.mjs';
import { parseFieldPath } from '../../js/core/field-path.js';
import { WIDGET_LITERAL } from '../../js/core/widget-directive.js';
import { renderBindingCheck } from './model-types.mjs';
import { asyncTaskContainers } from './async-task-gates.mjs';

const ATTR = /\bx-widget-([a-z][a-z0-9-]*)\s*=\s*"([^"]*)"/g;
const TAG_ATTR = /\s([^\s=<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const EVENT_ATTR = /^(?:@|x-on:)widget-([^.]+)(.*)$/;
const FOR_HEAD = /^([\s\S]*?)\s+(?:in|of)\s+/;
const FOR_NAMES = /^(\{[^}]*\}|\[[^\]]*\]|[^,]+)\s*(?:,([^,]+))?(?:,([^,]+))?$/;
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const NONLOCAL_EVENT_MODIFIER = new Set(['capture', 'window', 'document', 'away', 'outside']);

const tagAttributes = (source) => [...source.matchAll(TAG_ATTR)].map(([, name, dq, sq, unquoted]) => ({
  name: name.toLowerCase(), value: dq ?? sq ?? unquoted ?? '',
}));

/** Wirt und Attribute eines Widgets. Der gemeinsame Tag-Scan berücksichtigt Anführungszeichen. */
function* widgetTags(text) {
  for (const tag of text.matchAll(TAG)) {
    const attributes = tagAttributes(tag[2]);
    const widget = attributes.find(({ name }) => name === 'x-widget');
    if (widget) yield { source: tag[0], index: tag.index, name: widget.value.trim(), attributes };
  }
}

function loopNames(expression) {
  const head = FOR_HEAD.exec(expression)?.[1].trim().replace(/^\(|\)$/g, '').trim();
  return head && FOR_NAMES.exec(head);
}

/** Alpine binds the destructured names first, followed by index and collection. */
function loopAliases(expression) {
  const names = loopNames(expression);
  if (!names) return [];
  const [, item, index = '', collection = ''] = names;
  const bindings = item.trim().replace(/^[{\[]|[}\]]$/g, '').split(',');
  return [...bindings, index, collection].map((name) => name.trim()).filter((name) => IDENTIFIER.test(name));
}

/** Vorlagen bleiben Teil des Host-Templates, auch wenn sie in einem Widget gerendert werden. */
function* scopedTags(text, widgets, prefix = '', findings = [], resolveLoop) {
  const html = text.replace(/<!--[\s\S]*?-->/g, (comment) => ' '.repeat(comment.length));
  // bodyEnd counts same-name tags. Mask attributes so tag-like strings
  // inside quoted values cannot affect the nesting.
  const structure = html.replace(TAG, (source, name) => {
    const end = source.endsWith('/>') ? '/>' : '>';
    return `<${name}${' '.repeat(source.length - name.length - end.length - 1)}${end}`;
  });
  const ancestors = [];
  for (const tag of html.matchAll(TAG)) {
    while (ancestors.length && ancestors.at(-1).end <= tag.index) ancestors.pop();
    const tagName = tag[1].toLowerCase();
    const attributes = tagAttributes(tag[2]);
    const widget = attributes.find(({ name }) => name === 'x-widget')?.value.trim();
    const slot = attributes.find(({ name }) => name === 'x-slot')?.value.trim();
    const parent = ancestors.at(-1);
    let locals = parent?.locals;
    if (slot !== undefined) {
      const shown = `${prefix} x-slot="${slot}":`;
      const owner = widgets.get(parent?.widget);
      const slots = owner?.slots ?? {};
      if (tagName !== 'template' || parent?.widget === undefined) {
        findings.push(`${shown} Slot muss direktes Template eines Widgets sein`);
      } else if (owner && !Object.hasOwn(slots, slot)) {
        findings.push(`${shown} ${parent.widget} hat kein Slot ${slot}`);
      } else if (parent.slots.has(slot)) {
        findings.push(`${shown} Slot ${slot} ist doppelt`);
      } else {
        parent.slots.add(slot);
        locals = new Map([...(locals ?? []), ...Object.entries(slots[slot]?.values ?? {})]);
      }
    }
    const loop = attributes.find(({ name }) => name === 'x-for');
    const aliases = tagName === 'template' && loop ? loopAliases(loop.value) : [];
    let iterationLocals = locals;
    if (aliases.length) {
      // The loop key and its cloned children see the new bindings. Null marks an untyped alias.
      const fields = resolveLoop?.(loop.value, locals);
      iterationLocals = new Map(locals);
      for (const alias of aliases) iterationLocals.set(alias, fields?.get(alias) ?? null);
    }
    yield { name: widget, attributes, source: tag[0], index: tag.index, locals, iterationLocals };
    const start = tag.index + tag[0].length;
    ancestors.push({ widget, end: bodyEnd(structure, start, tagName), slots: new Set(), locals: iterationLocals });
  }
}

/**
 * Prüft die Outlets im eigenen Template eines Widgets gegen dessen Slot-Vertrag.
 * @param {{path: string, text: string}[]} templates
 * @param {{name: string, slots?: Record<string, {values: Record<string, any>}>}} widget
 * @returns {string[]}
 */
export function checkWidgetOutlets(templates, widget) {
  const findings = [];
  for (const { path, text } of templates) {
    for (const tag of text.replace(/<!--[\s\S]*?-->/g, '').matchAll(TAG)) {
      const attributes = tagAttributes(tag[2]);
      const name = attributes.find((attr) => attr.name === 'x-outlet')?.value.trim();
      const bindings = new Map(attributes.filter((attr) => attr.name.startsWith('x-outlet-'))
        .map((attr) => [attr.name, attr.value.trim()]));
      if (name === undefined && bindings.size === 0) continue;
      const prefix = `template: ${path}: x-outlet="${name ?? ''}":`;
      if (!Object.hasOwn(widget.slots ?? {}, name)) {
        findings.push(`${prefix} ${widget.name} hat kein Slot ${name ?? ''}`);
        continue;
      }
      const values = widget.slots[name].values;
      for (const [attr, value] of bindings) {
        if (!Object.hasOwn(values, camel(attr.slice('x-outlet-'.length)))) {
          findings.push(`${prefix} unbekannte Bindung ${attr}`);
        } else if (!/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(value)) {
          findings.push(`${prefix} ${attr} benötigt einen Pfad`);
        }
      }
      for (const [key, spec] of Object.entries(values)) {
        if (spec.optional !== true && !bindings.has(`x-outlet-${kebab(key)}`)) {
          findings.push(`${prefix} Pflichtwert x-outlet-${kebab(key)} fehlt`);
        }
      }
    }
  }
  return findings;
}

const isAccess = (node) => ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node);

/** Ein deklarierter Pfad liefert ein Feld, null markiert einen Fehler und undefined einen unbekannten Scope. */
function propPathSpec(node, props, locals) {
  if (ts.isIdentifier(node)) {
    if (locals?.has(node.text)) return locals.get(node.text) ?? undefined;
    return node.text === 'props' ? props : undefined;
  }
  if (ts.isParenthesizedExpression(node)) return propPathSpec(node.expression, props, locals);
  if (!isAccess(node)) return undefined;
  const owner = propPathSpec(node.expression, props, locals);
  if (!owner) return owner;
  const index = ts.isElementAccessExpression(node);
  const key = index
    ? (ts.isStringLiteral(node.argumentExpression) ? node.argumentExpression.text : null)
    : node.name.text;
  if (owner.kind === 'list' && index && key !== 'length') return owner.item;
  if (owner.kind === 'map' && index) return owner.value;
  if (owner.kind === 'list' && key === 'length') return { kind: 'number' };
  return owner.kind === 'object' && key !== null && Object.hasOwn(owner.shape, key) ? owner.shape[key] : null;
}

/**
 * Prüft Prop-Pfade und einfache Listen-Aliase der eigenen Widget-Vorlage.
 * @param {{path: string, text: string}} template
 * @param {{props: Record<string, any>}} widget
 * @param {Map<string, any>} widgets
 * @returns {string[]}
 */
export function checkWidgetPropPaths({ path, text }, widget, widgets) {
  const findings = [];
  const props = { kind: 'object', shape: widget.props };
  const expressionFile = (expression) => parseJs(path, `(${expression})`);
  const resolveLoop = (value, locals) => {
    const names = loopNames(value);
    if (!names) return;
    const source = expressionFile(value.replace(FOR_HEAD, '')).statements[0];
    const spec = ts.isExpressionStatement(source) ? propPathSpec(source.expression, props, locals) : undefined;
    if (spec?.kind !== 'list') return;
    const [, item, index, collection] = names.map((name) => name?.trim());
    const fields = new Map();
    if (IDENTIFIER.test(item)) fields.set(item, spec.item);
    if (index) fields.set(index, { kind: 'number' });
    if (collection) fields.set(collection, spec);
    return fields;
  };
  for (const { attributes, locals, iterationLocals } of scopedTags(text, widgets, '', [], resolveLoop)) {
    for (const { name, value } of attributes) {
      if (!/^(?:x-|:|@)/.test(name) || !value) continue;
      const expression = name === 'x-for' ? value.replace(FOR_HEAD, '') : value;
      const source = expressionFile(expression);
      const scope = name === ':key' || name === 'x-bind:key' ? iterationLocals : locals;
      const visit = (node) => {
        if (isAccess(node) && !(isAccess(node.parent) && node.parent.expression === node)
            && propPathSpec(node, props, scope) === null) {
          findings.push(`template: ${path}: ${name}="${value}": unbekannter Prop-Pfad ${node.getText(source)}`);
        }
        ts.forEachChild(node, visit);
      };
      ts.forEachChild(source, visit);
    }
  }
  return findings;
}

const rootName = (path) => /^[A-Za-z_$][\w$]*(?=\.|\[|$)/.exec(path)?.[0];
const camel = (k) => k.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());
const kebab = (c) => c.replace(/[A-Z]/g, (x) => `-${x.toLowerCase()}`);

/**
 * Gleiche Feldart (Listen rekursiv über `item`, Objekte nur über `kind`).
 * @param {object} a @param {object} b @returns {boolean}
 */
export function sameKind(a, b) {
  if (a.kind !== b.kind) return false;
  return a.kind === 'list' ? sameKind(a.item, b.item) : true;
}

/** @param {object} s @returns {string} */
const kindName = (s) => (s.kind === 'list' ? `list(${kindName(s.item)})` : s.kind);

/** Sortierte Unterordner für die Schema-Suche. @param {string} dir @returns {string[]} */
function subdirectories(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
}

/**
 * Generische Widget-Schemas und deklarierte Schemas der Kachelpakete.
 * @param {string} appDir Wurzel von app/dev
 * @param {{ parseModuleDescriptor?: (text: string) => { fields: Map<string, any> } }} [options]
 * @returns {Promise<Map<string, any>>}
 */
export async function loadWidgetSchemas(appDir, { parseModuleDescriptor } = {}) {
  const dir = join(appDir, 'js', 'widgets');
  const out = new Map();
  for (const name of subdirectories(dir)) {
    const file = join(dir, name, 'schema.js');
    if (!existsSync(file)) throw new Error(`widgets/${name}: schema.js fehlt`);
    const w = (await import(pathToFileURL(file).href)).default;
    if (w?.name !== name) throw new Error(`widgets/${name}/schema.js: name ${JSON.stringify(w?.name)} ≠ Ordner`);
    out.set(name, w);
  }
  if (!parseModuleDescriptor) return out;
  const modules = join(appDir, 'js', 'modules');
  for (const id of subdirectories(modules)) {
    const descriptor = join(modules, id, 'module.js');
    if (!existsSync(descriptor)) continue;
    const { fields } = parseModuleDescriptor(readFileSync(descriptor, 'utf8'));
    const kinds = fields.get('tileWidgets');
    if (kinds === undefined) continue;
    if (!Array.isArray(kinds) || kinds.some((kind) => typeof kind !== 'string' || !/^[a-z0-9-]+$/.test(kind))) {
      throw new Error(`modules/${id}/module.js: ungültige tileWidgets`);
    }
    for (const kind of kinds) {
      const name = `${id}.${kind}`;
      const path = `modules/${id}/tile/${kind}-schema.js`;
      const file = join(appDir, 'js', path);
      if (out.has(name)) throw new Error(`${path}: Widget ${name} ist doppelt deklariert`);
      if (!existsSync(file)) throw new Error(`${path} fehlt`);
      const w = (await import(pathToFileURL(file).href)).default;
      if (w?.name !== name) throw new Error(`${path}: name ${JSON.stringify(w?.name)} ≠ ${name}`);
      out.set(name, w);
    }
  }
  return out;
}

/** Eingabe, die ein Kommando des Moduls nennt: `on<Name>` mit Feldart text. @param {string} prop @param {object} spec @returns {boolean} */
const isCommandProp = (prop, spec) => /^on[A-Z]/.test(prop) && spec.kind === 'text';

/**
 * Gate x-widget.
 * @param {{ path: string, text: string }[]} templates
 * @param {{ widgets: Map<string, any>, schema: { fields: object, view: object }|null, stateSchema: { fields: object }|null, viewNames: Set<string>, commands?: Set<string> }} ctx
 *   `commands`: Kommandos des Moduls (Model und Viewmodel); fehlt er, nennt kein `on*`-Literal ein Kommando (Kachel)
 * @returns {string[]}
 */
export function checkWidgetBindings(templates, { widgets, schema, stateSchema, viewNames, commands }) {
  const out = [];
  for (const { path, text } of templates) {
    const P = `template: ${path}:`;
    for (const { name, attributes, locals } of scopedTags(text, widgets, P, out)) {
      if (name === undefined) continue;
      const w = widgets.get(name);
      if (!w) { out.push(`${P} x-widget="${name}": unbekanntes Widget`); continue; }
      for (const { name: attr, value } of attributes) {
        const listener = EVENT_ATTR.exec(attr);
        if (!listener) continue;
        const [, event, modifiers] = listener;
        const shown = `${P} ${attr}="${value}":`;
        if (!Object.hasOwn(w.events ?? {}, event)) out.push(`${shown} ${name} hat kein Event ${event}`);
        const nonlocal = modifiers.split('.').find((modifier) => NONLOCAL_EVENT_MODIFIER.has(modifier));
        if (nonlocal) out.push(`${shown} .${nonlocal} ist bei lokalen Widget-Events unzulässig`);
      }
      const bound = new Map(attributes.filter(({ name }) => /^x-widget-[a-z][a-z0-9-]*$/.test(name))
        .map(({ name, value }) => [name.slice('x-widget-'.length), value.trim()]));
      for (const [attr, p] of bound) {
        const shown = `x-widget-${attr}="${p}"`;
        let spec;
        if (attr === 'value') {
          if (!w.value) { out.push(`${P} ${shown}: ${name} hat keinen Wert`); continue; }
          spec = w.value;
          const root = rootName(p);
          const local = locals?.get(root);
          if (local) {
            out.push(`${P} ${shown}: Slot-Wert ${root} ist nur lesbar`);
            continue;
          }
          if (local === null && (root === 'model' || root === 'state')) {
            out.push(`${P} ${shown}: Schleifenalias ${root} verdeckt den beschreibbaren Host-Scope`);
            continue;
          }
        } else {
          spec = w.props[camel(attr)];
          if (!spec) { out.push(`${P} ${shown}: ${name} hat keine Eingabe ${camel(attr)}`); continue; }
          if (isCommandProp(camel(attr), spec)) { out.push(...checkCommandLiteral(P, shown, p, commands)); continue; }
        }
        out.push(...checkPath(P, shown, p, spec, { schema, stateSchema, viewNames, locals }));
      }
      for (const [prop, s] of Object.entries(w.props)) {
        if (s.optional !== true && !bound.has(kebab(prop))) out.push(`${P} x-widget="${name}": Pflicht-Eingabe x-widget-${kebab(prop)} fehlt`);
      }
    }
  }
  return out;
}

/** @returns {string[]} */
function checkCommandLiteral(P, shown, path, commands) {
  const lit = WIDGET_LITERAL.exec(path);
  if (!lit) return [`${P} ${shown}: Kommandoname nur als Literal`];
  return commands?.has(lit[1]) ? [] : [`${P} ${shown}: ${lit[1]} ist kein Kommando des Moduls`];
}

/**
 * Trägt das Schema irgendwo ein Feld `table()` (auch in `list`/`object`/`map`)?
 * @param {{ fields?: object, view?: object }|null} schema @returns {boolean}
 */
function schemaHasTableField(schema) {
  const has = (spec) => {
    if (!spec || typeof spec !== 'object') return false;
    if (spec.kind === 'table') return true;
    if (spec.kind === 'list') return has(spec.item);
    if (spec.kind === 'map') return has(spec.value);
    if (spec.kind === 'object') return Object.values(spec.shape ?? {}).some(has);
    return false;
  };
  return Object.values(schema?.fields ?? {}).some(has);
}

/** @returns {string[]} */
function checkPath(P, shown, path, spec, { schema, stateSchema, viewNames, locals }) {
  const lit = WIDGET_LITERAL.exec(path);
  if (lit) {
    if (spec.kind === 'text') return [];
    if (spec.kind === 'oneOf') return spec.values.includes(lit[1]) ? [] : [`${P} ${shown}: Literal '${lit[1]}' steht nicht in oneOf`];
    return [`${P} ${shown}: Literal nur für text/oneOf`];
  }
  const parts = path.split('.');
  const [, field] = parts;
  const head = rootName(path) ?? parts[0];
  const localSpec = locals?.get(head);
  if (localSpec === null) return [];
  // `model.$tableRev`: Zähler des Model-Speichers (P2, markTableChanged), kein Schemafeld; nur als Zahl lesbar.
  if (!localSpec && path === 'model.$tableRev' && schemaHasTableField(schema)) {
    return spec.kind === 'number' ? [] : [`${P} ${shown}: model.$tableRev ist eine Zahl`];
  }
  if (localSpec || head === 'model' || head === 'state') {
    const all = head === 'model' ? { ...(schema?.fields ?? {}), ...(schema?.view ?? {}) } : (stateSchema?.fields ?? {});
    /** Schritte nach der Wurzel; Klammern (`[i]`, `[0]`) nur über den Pfad-Parser. */
    let steps;
    try {
      const p = parseFieldPath(localSpec ? `model.${path}` : path);
      steps = [...p.steps, typeof p.field === 'string' ? { kind: 'name', name: p.field } : p.field];
    } catch { steps = parts.slice(localSpec ? 0 : 1).map((name) => ({ kind: 'name', name })); }
    const first = localSpec ? head : steps[0]?.kind === 'name' ? steps[0].name : field;
    let s = localSpec ?? all[first];
    if (!s) return [`${P} ${shown}: ${first} ist weder Feld noch Ansichtsfeld`];
    for (const seg of steps.slice(1)) {
      if (seg.kind === 'index') {
        if (s.kind === 'map') s = s.value;
        else if (s.kind === 'list') s = s.item;
        else return [`${P} ${shown}: ${kindName(s)} hat keine Einträge ([…])`];
        continue;
      }
      if (s.kind === 'list') return []; // Elementzugriff: Feldart des Eintrags hier nicht verfolgt
      if (s.kind !== 'object') return [`${P} ${shown}: ${kindName(s)} hat keine Unterfelder (${seg.name})`];
      if (!s.shape?.[seg.name]) return [`${P} ${shown}: ${seg.name} ist kein Feld von ${first}`];
      s = s.shape[seg.name];
    }
    if (!sameKind(s, spec)) return [`${P} ${shown}: Feldart ${kindName(s)} passt nicht zu ${kindName(spec)}`];
    return [];
  }
  if (head === 'props' || viewNames.has(head)) return [];
  return [`${P} ${shown}: ${head} ist weder Getter noch computed des view-Blocks`];
}

/**
 * Bindungen von `x-widget-*` auf Getter/`computed` der obersten Ebene eines
 * Templates, für die Prüfdatei (Zeile = Zeile des Attributs im Template).
 * @param {{ path: string, text: string }[]} templates
 * @param {{ getters: string[], computed: string[], data: string[] }} names
 * @param {Map<string, any>} [widgets]
 * @returns {{ widget: string, prop: string, path: string, computed: boolean, where: string }[]}
 */
export function collectBindings(templates, names, widgets = new Map()) {
  const known = new Set([...names.getters, ...names.computed, ...names.data]);
  const computed = new Set(names.computed);
  const out = [];
  for (const { path, text } of templates) {
    for (const { name: widget, source, index, locals } of scopedTags(text, widgets)) {
      if (widget === undefined) continue;
      for (const m of source.matchAll(ATTR)) {
        const p = m[2].trim();
        const head = rootName(p);
        if (m[1] === 'value' || !known.has(head) || locals?.has(head)) continue;
        const line = text.slice(0, index + m.index).split('\n').length;
        out.push({ widget, prop: camel(m[1]), path: p, computed: computed.has(head) && !names.getters.includes(head), where: `${path}:${line} x-widget-${m[1]}` });
      }
    }
  }
  return out;
}

/**
 * Prüfdateien der Widget-Bindungen eines Moduls: `viewmodel/view.bindings.js`
 * (view.html und *.part.html) und `tile/<n>.bindings.js` je Kachel-Template.
 * Ohne Bindungen steht `text` auf `null` (Datei soll fehlen).
 * @param {string} appDir @param {string} id @param {Map<string, any>} widgets
 * @returns {{ out: string, text: string|null }[]}
 */
export function bindingChecks(appDir, id, widgets) {
  const base = join(appDir, 'js', 'modules', id);
  const res = join(base, 'resources');
  if (!existsSync(res)) return [];
  const read = (f) => readFileSync(join(base, f), 'utf8');
  const jobs = [];
  const files = readdirSync(res).filter((f) => f.endsWith('.html')).sort();
  const views = files.filter((f) => f === 'view.html' || f.endsWith('.part.html'));
  if (existsSync(join(base, 'viewmodel', 'viewmodel.js'))) {
    jobs.push({ out: join(base, 'viewmodel', 'view.bindings.js'), vmImport: './viewmodel.js', js: 'viewmodel/viewmodel.js', templates: views });
  }
  for (const f of files) {
    const m = /^tile(?:\.([a-z0-9-]+))?\.html$/.exec(f);
    if (!m) continue;
    const n = m[1] ?? 'tile';
    if (existsSync(join(base, 'tile', `${n}.js`))) {
      jobs.push({ out: join(base, 'tile', `${n}.bindings.js`), vmImport: `./${n}.js`, js: `tile/${n}.js`, templates: [f] });
    }
  }
  return jobs.map(({ out, vmImport, js, templates }) => {
    const tpls = templates.map((f) => ({ path: `resources/${f}`, text: read(`resources/${f}`) }));
    const bindings = widgets.size === 0 ? [] : collectBindings(tpls, viewNamesDetailOf(read(js), join(base, js)), widgets);
    if (js === 'viewmodel/viewmodel.js') {
      for (const { path, text } of tpls) {
        for (const b of asyncTaskContainers(text)) {
          const line = text.slice(0, b.at).split('\n').length;
          bindings.push({ kind: 'asyncTask', name: b.name, where: `${path}:${line} x-async-task` });
        }
      }
    }
    return { out, text: bindings.length ? renderBindingCheck({ vmImport, bindings }) : null };
  });
}

/**
 * Algorithmen-ids aus js/algorithm-lab/algorithms/index.json.
 * @param {string} appDir Wurzel von app/dev
 * @returns {Set<string>|null} null, wenn der Baum kein Algorithm Lab hat (Prüf-Fixtures)
 */
export function loadAlgoIds(appDir) {
  const file = join(appDir, 'js', 'algorithm-lab', 'algorithms', 'index.json');
  if (!existsSync(file)) return null;
  return new Set(JSON.parse(readFileSync(file, 'utf8')).algorithms.map((a) => a.id));
}

/**
 * Literale in `x-widget-algo-id` am Widget `algo-lab-link` müssen eine id des
 * Algorithm Lab sein; Pfade bleiben ungeprüft.
 * @param {{ path: string, text: string }[]} templates
 * @param {Set<string>} algoIds
 * @returns {string[]}
 */
export function checkAlgoLinkLiterals(templates, algoIds) {
  const out = [];
  for (const { path, text } of templates) {
    for (const { name, source } of widgetTags(text)) {
      if (name !== 'algo-lab-link') continue;
      const attr = /\bx-widget-algo-id\s*=\s*"([^"]*)"/.exec(source);
      const lit = attr && WIDGET_LITERAL.exec(attr[1].trim());
      if (lit && !algoIds.has(lit[1])) out.push(`template: ${path}: x-widget-algo-id="${attr[1].trim()}": Algorithmus ${lit[1]} fehlt in algorithms/index.json`);
    }
  }
  return out;
}
