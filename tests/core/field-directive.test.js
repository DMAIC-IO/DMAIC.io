/**
 * Tests for core/field-directive.js — x-field bindet ein Formularfeld an ein
 * Feld des deklarativen Models, mit Attributen und Prüfanzeige aus dem Schema.
 */
import { suite, test, assertEqual, assertTrue, assertThrows, assertDeepEqual } from '../test-utils.js';
import Alpine from '../../vendor/alpinejs/csp.js';
import { registerFieldDirective, applyAttributes, writeElement, holdProjectMergeField } from '../../js/core/field-directive.js';
import { createFieldErrors } from '../../js/core/field-errors.js';
import { WIDGETS } from '../../js/widgets/registry.js';
import { defineModel, defineWidget, defineState, text, number, oneOf, boolean, list, object, command, idOf, date, time, columnRef } from '../../js/core/model.js';

const M = defineModel({
  fields: {
    alpha: number({ exclusiveMin: 0, exclusiveMax: 1, default: 0.05 }),
    beta: number({ min: 0, max: 10, nullable: true, default: null }),
    count: number({ min: 1, integer: true, default: 1 }),
    title: text(),
    on: boolean(),
  },
  view: { mode: oneOf(['a', 'b']) },
});

const Ui = defineState({
  level: number({ min: 0, max: 5, integer: true, default: 2 }),
  label: text(),
});

const I18N = { t: (k, p) => (p ? `${k}|${p.range}` : k), getLanguage: () => 'de' };
const flush = () => new Promise(r => setTimeout(r, 0));

let n = 0;
async function mount(services) {
  registerFieldDirective(Alpine, { i18n: I18N });
  if (!Alpine.version) Alpine.start();
  const name = `fieldTest${++n}`;
  const model = new M();
  Alpine.data(name, () => ({ model, state: Ui.create(), moduleId: 'ft',
    ...(services && { _ui: { instanceId: services.instanceId, services: Object.freeze(services) } }) }));
  const host = document.createElement('div');
  const root = document.createElement('div');
  root.setAttribute('x-data', name);
  const add = (tag, attrs) => { const el = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); root.append(el); return el; };
  const els = {
    alpha: add('input', { 'x-field': 'model.alpha' }),
    alphaText: add('input', { type: 'text', 'x-field': 'model.alpha' }),
    beta: add('input', { 'x-field': 'model.beta' }),
    count: add('input', { 'x-field': 'model.count' }),
    title: add('input', { 'x-field': 'model.title', 'data-help-key': 'eigener.schluessel' }),
    on: add('input', { type: 'checkbox', 'x-field': 'model.on' }),
    mode: add('select', { 'x-field': 'model.mode' }),
    level: add('input', { 'x-field': 'state.level' }),
    label: add('input', { 'x-field': 'state.label' }),
  };
  for (const v of ['a', 'b']) { const o = document.createElement('option'); o.value = v; o.textContent = v; els.mode.append(o); }
  host.append(root);
  document.body.append(host);
  Alpine.initTree(host);
  await flush();
  const vm = Alpine.$data(root);
  return { model: vm.model, state: vm.state, els, host, vm };
}

const change = (el, value) => { el.value = value; el.dispatchEvent(new Event('change')); };
const type = (el, value) => { el.value = value; el.dispatchEvent(new Event('input')); };

suite('x-field — Attribute aus dem Schema', () => {
  test('Zahl: type="text" mit inputmode, ohne min/max/step', async () => {
    const { els } = await mount();
    assertEqual(els.alpha.type, 'text');
    assertEqual(els.alpha.getAttribute('inputmode'), 'decimal');
    for (const a of ['min', 'max', 'step']) assertEqual(els.alpha.getAttribute(a), null, a);
    assertEqual(els.count.getAttribute('inputmode'), 'numeric');
    assertEqual(els.alphaText.type, 'text', 'ausdrücklicher type bleibt');
  });

  test('ausdrückliches type="range" bleibt stehen', async () => {
    const el = document.createElement('input');
    el.setAttribute('type', 'range');
    applyAttributes(el, M.schema.fields.alpha);
    assertEqual(el.type, 'range');
  });

  test('type="number"/"range": min and max come from the schema, a literal stays', () => {
    const bounds = (type, spec, attrs = {}) => {
      const el = document.createElement('input');
      for (const [k, v] of Object.entries({ type, ...attrs })) el.setAttribute(k, v);
      applyAttributes(el, spec);
      return [el.getAttribute('min'), el.getAttribute('max')];
    };
    const { alpha, beta, count } = M.schema.fields;
    assertDeepEqual(bounds('number', beta), ['0', '10']);
    assertDeepEqual(bounds('range', beta), ['0', '10']);
    assertDeepEqual(bounds('number', count), ['1', null]);
    assertDeepEqual(bounds('number', alpha), [null, null], 'an exclusive bound has no attribute');
    assertDeepEqual(bounds('range', beta, { max: '5' }), ['0', '5'], 'a narrower control keeps its own end');
  });

  test('data-help-key aus dem Feldnamen, vorhandener bleibt', async () => {
    const { els } = await mount();
    assertEqual(els.alpha.getAttribute('data-help-key'), 'modules.ft.fields.alpha.help');
    assertEqual(els.title.getAttribute('data-help-key'), 'eigener.schluessel');
  });
});

suite('x-field — Bindung', () => {
  test('a merge draft belongs to the project activation and the exact field binding', async () => {
    let epoch = 0;
    const stateManager = { getActiveProjectId: () => 'project', getProjectEpoch: () => epoch,
      getProjectIncarnation: () => 'incarnation' };
    const fx = await mount({ stateManager, instanceId: 'instance' });
    const input = fx.els.alphaText;
    try {
      input.focus();
      type(input, '-');
      const staleProject = holdProjectMergeField(input, stateManager);
      input.blur();
      epoch++;
      fx.model.alpha = 0.1;
      await flush();
      staleProject.release();
      assertEqual(input.value, '0,1');

      input.focus();
      type(input, '-');
      const staleControl = holdProjectMergeField(input, stateManager);
      input.blur();
      input.setAttribute('x-field', 'model.beta');
      fx.model.alpha = 0.2;
      await flush();
      staleControl.release();
      assertEqual(input.value, '0,2');
    } finally { fx.host.remove(); }
  });

  test('Model → Feld', async () => {
    const { model, els } = await mount();
    assertEqual(els.alpha.value, '0,05');
    model.alpha = 0.1;
    await flush();
    assertEqual(els.alpha.value, '0,1');
  });

  test('gültige Eingabe mit Dezimalkomma', async () => {
    const { model, els } = await mount();
    change(els.alphaText, '0,2');
    assertEqual(model.alpha, 0.2);
  });

  test('ungültige Eingabe: Model bleibt, Feld zurück, markiert mit Bereich', async () => {
    const { model, els } = await mount();
    change(els.alphaText, '2');
    assertEqual(model.alpha, 0.05);
    assertEqual(els.alphaText.value, '0,05');
    assertEqual(els.alphaText.getAttribute('aria-invalid'), 'true');
    assertTrue(els.alphaText.title.startsWith('common.inputRejected|'), els.alphaText.title);
    change(els.alphaText, '0,3');
    assertEqual(els.alphaText.getAttribute('aria-invalid'), null, 'gültige Eingabe löscht die Marke');
  });

  test('beim Tippen: gültig übernehmen, ungültig still', async () => {
    const { model, els } = await mount();
    type(els.alphaText, '0,4');
    assertEqual(model.alpha, 0.4);
    type(els.alphaText, '0,');
    assertEqual(els.alphaText.getAttribute('aria-invalid'), null);
    assertEqual(els.alphaText.value, '0,', 'halbe Eingabe bleibt stehen');
  });

  test('beim Verlassen formatiert das Feld neu (de: 1.234 → 1,234)', async () => {
    const { model, els } = await mount();
    type(els.beta, '1.234');
    assertEqual(model.beta, 1.234);
    assertEqual(els.beta.value, '1.234', 'beim Tippen bleibt der Text stehen');
    els.beta.dispatchEvent(new Event('change'));
    els.beta.dispatchEvent(new Event('blur'));
    assertEqual(els.beta.value, '1,234');
  });

  test('beim Verlassen formatiert das Feld neu (en: 5,5 → 5.5)', async () => {
    I18N.getLanguage = () => 'en';
    try {
      const { model, els } = await mount();
      type(els.beta, '5,5');
      assertEqual(model.beta, 5.5);
      els.beta.dispatchEvent(new Event('change'));
      els.beta.dispatchEvent(new Event('blur'));
      assertEqual(els.beta.value, '5.5');
    } finally {
      I18N.getLanguage = () => 'de';
    }
  });

  test('leeres Feld bei nullable → null', async () => {
    const { model, els } = await mount();
    change(els.beta, '5');
    assertEqual(model.beta, 5);
    change(els.beta, '');
    assertEqual(model.beta, null);
  });

  test('Text, Checkbox, Auswahl', async () => {
    const { model, els } = await mount();
    type(els.title, 'Hallo');
    assertEqual(model.title, 'Hallo');
    els.on.checked = true; els.on.dispatchEvent(new Event('change'));
    assertEqual(model.on, true);
    change(els.mode, 'b');
    assertEqual(model.mode, 'b');
  });
});

suite('x-field — UI-State (state.<name>)', () => {
  test('Attribute und Anker aus der State-Spec', async () => {
    const { els } = await mount();
    assertEqual(els.level.type, 'text');
    assertEqual(els.level.getAttribute('inputmode'), 'numeric');
    assertEqual(els.level.getAttribute('data-help-key'), 'modules.ft.state.level.help');
    assertEqual(els.label.getAttribute('data-help-key'), 'modules.ft.state.label.help');
  });

  test('State → Feld', async () => {
    const { state, els } = await mount();
    assertEqual(els.level.value, '2');
    state.level = 3;
    await flush();
    assertEqual(els.level.value, '3');
  });

  test('gültige Eingabe wird geprüft geschrieben (Zahl, nicht Text)', async () => {
    const { state, els } = await mount();
    change(els.level, '4');
    assertEqual(state.level, 4);
    type(els.label, 'Hallo');
    assertEqual(state.label, 'Hallo');
  });

  test('ungültige Eingabe: State bleibt, Feld zurück, markiert', async () => {
    const { state, els } = await mount();
    change(els.level, '9');
    assertEqual(state.level, 2);
    assertEqual(els.level.value, '2');
    assertEqual(els.level.getAttribute('aria-invalid'), 'true');
    change(els.level, '1');
    assertEqual(state.level, 1);
    assertEqual(els.level.getAttribute('aria-invalid'), null);
  });
});

suite('x-field — Invarianten', () => {
  test('x-field: Ablehnung durch eine Invariante zeigt deren Text', async () => {
    registerFieldDirective(Alpine, { i18n: I18N });
    if (!Alpine.version) Alpine.start();
    const Range = defineModel({
      view: { from: number({ integer: true, min: 0, max: 23, default: 6 }), to: number({ integer: true, min: 1, max: 24, default: 22 }) },
      invariants: { order: { fields: ['from', 'to'], test(m) { return m.from < m.to; } } },
    });
    const model = new Range();
    const name = `fieldInv${Date.now()}`;
    Alpine.data(name, () => ({ model, moduleId: 'fx' }));
    const host = document.createElement('div');
    host.innerHTML = `<div x-data="${name}"><input x-field="model.from"></div>`;
    document.body.append(host);
    Alpine.initTree(host);
    await flush();
    const input = host.querySelector('input');
    input.value = '23';
    input.dispatchEvent(new Event('change'));
    assertEqual(model.from, 6);
    assertEqual(input.value, '6');
    assertEqual(input.getAttribute('aria-invalid'), 'true');
    assertEqual(input.title, 'modules.fx.invariants.order');
    host.remove();
  });
});

suite('x-field — Meldung an _ui.fieldErrors', () => {
  test('Ablehnung bei change setzt, Tippen nicht, gültige Eingabe löscht', async () => {
    registerFieldDirective(Alpine, { i18n: I18N });
    if (!Alpine.version) Alpine.start();
    const Range = defineModel({
      fields: { from: number({ min: 0, max: 23, default: 6 }), to: number({ min: 1, max: 24, default: 22 }) },
      invariants: { order: { fields: ['from', 'to'], test(m) { return m.from < m.to; } } },
    });
    const model = new Range();
    const calls = [];
    const fieldErrors = { set: (p, e) => calls.push(['set', p, e]), clear: (p) => calls.push(['clear', p]), message: () => '' };
    const name = `fieldErr${Date.now()}`;
    Alpine.data(name, () => ({ model, moduleId: 'fx', _ui: { fieldErrors } }));
    const host = document.createElement('div');
    host.innerHTML = `<div x-data="${name}"><input x-field="model.from"></div>`;
    document.body.append(host);
    Alpine.initTree(host);
    await flush();
    const input = host.querySelector('input');
    type(input, '30');
    assertEqual(calls.length, 0, 'ungültig beim Tippen: nichts');
    change(input, '23');
    const [kind, path, entry] = calls.at(-1);
    assertEqual(kind, 'set');
    assertEqual(path, 'model.from');
    assertEqual(entry.message, 'modules.fx.invariants.order');
    assertDeepEqual(entry.fields, ['from', 'to']);
    assertEqual(entry.model.from, 6);
    change(input, '50');
    assertDeepEqual(calls.at(-1)[2].fields, ['from'], 'Feldregel: das Wurzelfeld');
    type(input, '7');
    assertDeepEqual(calls.at(-1), ['clear', 'model.from']);
    host.remove();
  });
});

const Dynamic = defineModel({ fields: {
  currentDist: text({ default: 'wide' }),
  params: object({
    wide: object({ p: number({ min: 0, max: 1, default: 0.5 }) }),
    narrow: object({ p: number({ min: 0.1, max: 1, default: 0.4 }) }),
  }),
} });
const dynamicPath = 'model.params[model.currentDist][p.id]';

async function mountDynamic(bindings = [dynamicPath], ui = {}) {
  registerFieldDirective(Alpine, { i18n: I18N });
  const name = `fieldDynamic${++n}`;
  const fieldErrors = createFieldErrors(Alpine);
  Alpine.data(name, () => ({ model: new Dynamic(), p: { id: 'p' }, moduleId: 'fx', _ui: { ...ui, fieldErrors } }));
  const host = document.createElement('div');
  host.innerHTML = `<div x-data="${name}">${bindings.map(path => `<input type="text" x-field="${path}">`).join('')}</div>`;
  document.body.append(host);
  try {
    Alpine.initTree(host);
    await flush();
    return { host, vm: Alpine.$data(host.firstElementChild), inputs: [...host.querySelectorAll('input')], fieldErrors };
  } catch (error) {
    Alpine.destroyTree(host);
    host.remove();
    throw error;
  }
}

suite('x-field — dynamic object keys', () => {
  test('ignores stale input, change and blur before teardown and input after teardown', async () => {
    const { host, vm, inputs: [input] } = await mountDynamic();
    try {
      input.focus();
      type(input, '0,7');
      assertEqual(vm.model.params.wide.p, 0.7);
      type(input, '-');
      vm.model.currentDist = 'narrow';
      input.value = '0,9';
      for (const event of ['input', 'change', 'blur']) input.dispatchEvent(new Event(event));
      assertEqual(vm.model.params.wide.p, 0.7);
      assertEqual(vm.model.params.narrow.p, 0.4);
      vm.model.currentDist = 'wide';
      Alpine.destroyTree(host);
      type(input, '0,8');
      assertEqual(vm.model.params.wide.p, 0.7);
    } finally { host.remove(); }
  });

  test('teardown leaves the newest rejection from another input at the same concrete path', async () => {
    const { host, inputs: [first, second, third], fieldErrors } = await mountDynamic([
      dynamicPath, 'model.params.wide[p.id]', 'model.params.wide[p.id]',
    ]);
    try {
      const path = 'model.params.wide.p';
      change(second, '2');
      change(third, '3');
      const message = fieldErrors.message(path);
      assertTrue(message.includes('common.inputRejected'));
      Alpine.destroyTree(first);
      assertEqual(fieldErrors.message(path), message);
      Alpine.destroyTree(second);
      assertEqual(fieldErrors.message(path), message);
      Alpine.destroyTree(third);
      assertEqual(fieldErrors.message(path), '');
    } finally { host.remove(); }
  });

  test('stores and clears rejection under the concrete field path', async () => {
    const { host, inputs: [wide, narrow], fieldErrors } = await mountDynamic([
      dynamicPath, 'model.params.narrow[p.id]',
    ]);
    try {
      const paths = ['model.params.wide.p', 'model.params.narrow.p'];
      change(wide, '2');
      change(narrow, '0');
      assertTrue(fieldErrors.message(paths[0]).includes('common.inputRejected'));
      assertTrue(fieldErrors.message(paths[1]).includes('common.inputRejected'));
      assertEqual(fieldErrors.message(dynamicPath), '');
      Alpine.destroyTree(wide);
      assertEqual(fieldErrors.message(paths[0]), '');
      assertTrue(fieldErrors.message(paths[1]).includes('common.inputRejected'));
    } finally { host.remove(); }
  });
});

const Plan = defineModel({
  fields: {
    rows: list(object({ id: text(), lsl: number({ nullable: true }) })),
    items: list(object({ id: text(), text: text({ trim: true, nonEmpty: true }), due: date({ empty: true }) })),
    risks: list(object({ id: text(), actions: list(object({ id: text(), owner: text() })) })),
  },
  view: { mode: oneOf(['a', 'b']) },
  commands: { removeRow: command({ params: { id: idOf('rows') }, run() {} }), removeItem: command({ params: { id: idOf('items') }, run({ id }) { this.items = this.items.filter((x) => x.id !== id); } }) },
});

async function mountList(html, json, services) {
  registerFieldDirective(Alpine, { i18n: I18N });
  if (!Alpine.version) Alpine.start();
  const name = `fieldList${++n}`;
  const model = Plan.fromJSON(json);
  Alpine.data(name, () => ({ model, moduleId: 'fl', modes: ['a', 'b'],
    ...(services && { _ui: { instanceId: services.instanceId, services: Object.freeze(services) } }) }));
  const host = document.createElement('div');
  host.innerHTML = `<div x-data="${name}">${html}</div>`;
  document.body.append(host);
  Alpine.initTree(host);
  await flush();
  return { host, model: Alpine.$data(host.firstElementChild).model, $$: (s) => [...host.querySelectorAll(s)] };
}

const LIST = { items: [{ id: 'a', text: 'eins', due: '' }, { id: 'b', text: 'zwei', due: '2026-03-01' }], risks: [{ id: 'r', actions: [{ id: 'x', owner: 'Ana' }] }] };

suite('x-field auf Listeneinträgen', () => {
  test('a held Control Plan draft survives merge rehydration of the same keyed row', async () => {
    const stateManager = { getActiveProjectId: () => 'project', getProjectEpoch: () => 0,
      getProjectIncarnation: () => 'incarnation' };
    const { host, model, $$ } = await mountList(
      '<template x-for="row in model.rows" :key="row.id"><input x-field="row.lsl"></template>',
      { ...LIST, rows: [{ id: 'a', lsl: 1 }] }, { stateManager, instanceId: 'instance' });
    try {
      const [input] = $$('input');
      input.focus();
      type(input, '-');
      const draft = holdProjectMergeField(input, stateManager);
      assertTrue(draft.hold());
      input.blur();
      model.rows = [{ id: 'a', lsl: 2 }];
      await flush();
      draft.release();
      assertEqual($$('input')[0], input);
      assertEqual(input.value, '-');
      assertEqual(model.rows[0].lsl, 2);

      input.focus();
      type(input, '-');
      const staleRow = holdProjectMergeField(input, stateManager);
      input.blur();
      model.rows = [{ id: 'b', lsl: 3 }];
      await flush();
      staleRow.release();
      assertEqual($$('input')[0].value, '3');
    } finally { host.remove(); }
  });

  test('Form item.<feld>: lesen, schreiben, Anker', async () => {
    const { host, model, $$ } = await mountList('<template x-for="item in model.items" :key="item.id"><input class="t" x-field="item.text"></template>', LIST);
    const [a, b] = $$('input.t');
    assertEqual(a.value, 'eins');
    assertEqual(b.getAttribute('data-help-key'), 'modules.fl.fields.items.text.help');
    change(b, '  drei ');
    assertEqual(model.items[1].text, 'drei');
    host.remove();
  });

  test('Form model.<liste>[i].<feld>: Index frisch nach Umsortieren', async () => {
    const { host, model, $$ } = await mountList('<template x-for="(item, i) in model.items" :key="item.id"><input class="t" x-field="model.items[i].text"></template>', LIST);
    model.items = [model.items[1], model.items[0]];
    await flush();
    const [first] = $$('input.t');
    assertEqual(first.value, 'zwei');
    change(first, 'vier');
    assertEqual(model.items[0].text, 'vier');
    assertEqual(model.items[1].text, 'eins');
    host.remove();
  });

  test('verschachtelt: Anker ohne Index, Ablehnung setzt zurück', async () => {
    const { host, model, $$ } = await mountList(
      '<template x-for="r in model.risks" :key="r.id"><template x-for="act in r.actions" :key="act.id"><input class="o" x-field="act.owner"></template></template>', LIST);
    const [o] = $$('input.o');
    assertEqual(o.getAttribute('data-help-key'), 'modules.fl.fields.risks.actions.owner.help');
    change(o, 'Bo');
    assertEqual(model.risks[0].actions[0].owner, 'Bo');
    host.remove();
    const { host: h2, model: m2, $$: q2 } = await mountList('<template x-for="item in model.items" :key="item.id"><input class="t" x-field="item.text"></template>', LIST);
    const [t] = q2('input.t');
    change(t, '   ');
    assertEqual(m2.items[0].text, 'eins');
    assertEqual(t.value, 'eins');
    assertEqual(t.getAttribute('aria-invalid'), 'true');
    h2.remove();
  });

  test('date-Feld bekommt type=date', async () => {
    const { host, $$ } = await mountList('<template x-for="item in model.items" :key="item.id"><input class="d" x-field="item.due"></template>', LIST);
    assertEqual($$('input.d')[1].type, 'date');
    assertEqual($$('input.d')[1].value, '2026-03-01');
    host.remove();
  });

  test('Schlüsselfeld, fremder Eintrag und Schema-Fehler werfen beim Einbau', async () => {
    registerFieldDirective(Alpine, { i18n: I18N });
    const name = `fieldListErr${++n}`;
    const model = Plan.fromJSON(LIST);
    Alpine.data(name, () => ({ model, moduleId: 'fl', other: { text: 'x' } }));
    const build = (html) => { const h = document.createElement('div'); h.innerHTML = `<div x-data="${name}">${html}</div>`; return h; };
    // Direktes Element statt x-for-Klon: der Wurf kommt sicher synchron an.
    assertThrows(() => Alpine.initTree(build('<input x-field="model.items[0].id">')),
      /x-field="model\.items\[0\]\.id": id is the key of items and cannot be edited/);
    assertThrows(() => Alpine.initTree(build('<input x-field="other.text">')), /x-field="other\.text": other is not an entry of a list field of the model/);
    assertThrows(() => Alpine.initTree(build('<input x-field="model.items.text">')), /x-field="model\.items\.text": text does not match the schema/);
  });

  test('select mit Optionen aus x-for zeigt den Wert', async () => {
    const { host, $$ } = await mountList('<select class="s" x-field="model.mode"><template x-for="v in modes" :key="v"><option :value="v" x-text="v"></option></template></select>',
      { ...LIST, mode: 'b' });
    await flush();
    assertEqual($$('select.s')[0].value, 'b');
    host.remove();
  });

  test('select: sofort abgebaut, kein Fehler aus dem aufgeschobenen Abgleich', async () => {
    registerFieldDirective(Alpine, { i18n: I18N });
    if (!Alpine.version) Alpine.start();
    const name = `fieldSelectGone${++n}`;
    Alpine.data(name, () => ({ model: new M(), moduleId: 'ft' }));
    const host = document.createElement('div');
    host.innerHTML = `<div x-data="${name}"><select x-field="model.mode"><option value="a">a</option><option value="b">b</option></select></div>`;
    document.body.append(host);
    const errors = [];
    const onError = (ev) => { errors.push(ev.message); ev.preventDefault(); };
    window.addEventListener('error', onError);
    try {
      // Wie ein abgelöstes Modul: einbauen und im selben Takt wieder abbauen.
      Alpine.initTree(host);
      Alpine.destroyTree(host);
      host.replaceChildren();
      await flush();
      await flush();
    } finally {
      window.removeEventListener('error', onError);
      host.remove();
    }
    assertEqual(errors.join(' | '), '');
  });
});


/** `Alpine.reactive` zählen (der Zugriff ist ein Getter, darum über den Deskriptor). */
function countReactive(fn) {
  const desc = Object.getOwnPropertyDescriptor(Alpine, 'reactive');
  const orig = Alpine.reactive;
  const box = { n: 0 };
  Object.defineProperty(Alpine, 'reactive', { configurable: true, value: (...a) => { box.n++; return orig(...a); } });
  return Promise.resolve(fn(box)).finally(() => Object.defineProperty(Alpine, 'reactive', desc));
}

suite('x-field: Registry, Kanal, x-set', () => {
  const Cols0 = defineModel({ fields: { pick: columnRef({ types: ['numeric'], minCount: 3 }), n: number({ min: 0, max: 9, default: 1 }), mode: oneOf(['a', 'b']), day: date(), hour: time() } });
  const I18N_B = { t: (k) => `B:${k}`, getLanguage: () => 'de' };
  /** Ersatz für Test-Widgets: passt auf keine Feldart. */
  const INERT = { schema: { forKind: null }, mount() {} };

  async function mountHtml(html) {
    if (!Alpine.version) Alpine.start();
    const name = `regTest${Math.random().toString(36).slice(2)}`;
    const model = new Cols0();
    const services = { eventBus: {}, stateManager: {}, i18n: {} };
    Alpine.data(name, () => {
      const comp = { model, moduleId: 'demo' };
      Object.defineProperty(comp, '_ui', { enumerable: false, get() { return { services }; } });
      return comp;
    });
    const host = document.createElement('div');
    host.innerHTML = `<div x-data="${name}">${html}</div>`;
    document.body.append(host);
    Alpine.initTree(host);
    await flush();
    return host;
  }

  /** Fehler aus dem Einbau einsammeln (Alpine meldet sie als error-Ereignis). */
  async function caught(fn) {
    let err = null;
    const onErr = (e) => { err = e.error ?? e.reason; e.preventDefault?.(); };
    window.addEventListener('error', onErr);
    try { await fn(); } catch (e) { err = e; }
    window.removeEventListener('error', onErr);
    return err;
  }

  test('columnRef ohne registriertes Widget wirft beim Einbau', async () => {
    // Die Registry je Alpine-Instanz ist dauerhaft: ein früher registrierter Spalten-Picker wird still gelegt und danach wiederhergestellt.
    registerFieldDirective(Alpine, { i18n: I18N, widgets: { 'column-picker': INERT } });
    let err;
    try {
      err = await caught(() => mountHtml('<div x-field="model.pick"></div>'));
    } finally {
      registerFieldDirective(Alpine, { i18n: I18N, widgets: { 'column-picker': WIDGETS['column-picker'] } });
    }
    assertTrue(/x-field model\.pick: no widget registered for columnRef/.test(String(err?.message ?? err)), String(err));
  });

  test('zweite Registrierung behält die ersten Widgets und nimmt die neue i18n', async () => {
    const mk = (n, value, kind, log) => ({ schema: defineWidget({ name: n, value, forKind: kind }), mount: () => { log.push(n); return {}; } });
    const log = [];
    try {
      registerFieldDirective(Alpine, { i18n: I18N, widgets: { 'w-day': mk('w-day', date(), 'date', log) } });
      registerFieldDirective(Alpine, { i18n: I18N_B, widgets: { 'w-hour': mk('w-hour', time(), 'time', log) } });
      const host = await mountHtml('<div x-field="model.day"></div><div x-field="model.hour"></div><input x-field="model.n">');
      assertEqual(log.sort().join(','), 'w-day,w-hour');
      const input = host.querySelector('input');
      input.value = '99';
      input.dispatchEvent(new Event('change'));
      assertTrue(input.title.startsWith('B:common.inputRejected'), input.title);
      host.remove();
    } finally {
      registerFieldDirective(Alpine, { i18n: I18N, widgets: { 'w-day': INERT, 'w-hour': INERT } });
    }
  });

  test('genau ein openChannel je x-field mit Widget', async () => {
    registerFieldDirective(Alpine, { i18n: I18N, widgets: { 'w-day': { schema: defineWidget({ name: 'w-day', value: date(), forKind: 'date' }), mount: () => ({}) } } });
    const orig = Alpine.$data;
    let calls = 0;
    Alpine.$data = function (...a) { calls++; return orig.apply(this, a); };
    let widgetCalls;
    let inputCalls;
    try {
      calls = 0;
      (await mountHtml('<div x-field="model.day"></div>')).remove();
      widgetCalls = calls;
      calls = 0;
      (await mountHtml('<input x-field="model.n">')).remove();
      inputCalls = calls;
    } finally {
      Alpine.$data = orig;
      registerFieldDirective(Alpine, { i18n: I18N, widgets: { 'w-day': INERT } });
    }
    // Beide Zweige brauchen gleich viele `Alpine.$data`-Zugriffe (Handler + ein Kanal + Wirt/Anker); gemessen: Differenz 0.
    // Ein zweiter Kanal im Widget-Zweig brachte vorher +2.
    assertEqual(widgetCalls - inputCalls, 0);
  });

  test('x-set legt kein Alpine.reactive je Kanal an', async () => {
    registerFieldDirective(Alpine, { i18n: I18N });
    // Alpine ruft reactive selbst (x-data); darum den Unterschied zu einer Gruppe ohne x-set zählen.
    const base = await countReactive(async (box) => { (await mountHtml('<div><button role="radio" value="a"></button></div>')).remove(); return box.n; });
    const withSet = await countReactive(async (box) => { (await mountHtml('<div x-set="model.mode"><button role="radio" value="a"></button><button role="radio" value="b"></button></div>')).remove(); return box.n; });
    assertEqual(withSet, base);
    const host = await mountHtml('<div x-set="model.mode"><button role="radio" value="a"></button><button role="radio" value="b"></button></div>');
    const first = host.querySelector('button[value="a"]');
    assertEqual(first.getAttribute('aria-checked'), 'true');
    host.remove();
  });
});

suite('x-field auf columnRef', () => {
  const Cols = defineModel({ fields: {
    colRef1: columnRef({ types: ['numeric'], minCount: 3 }),
    colRefsK: list(columnRef({ types: ['numeric'], minCount: 3, nullable: false })),
  } });
  const ref = (c) => ({ instanceId: 'ws1', sheetId: 's1', columnId: c });
  const I18N_COLS = { t: (k) => k, getLanguage: () => 'de' };
  const TEST_WIDGETS = {};

  /** Stub-Widget: merkt sich Wert, Dienste, Effect-Läufe und den Abbau. */
  const mounted = [];
  const stubMount = (root, { value, services, effect }) => {
    const w = { root, value, services, seen: [], destroyed: false, destroy() { this.destroyed = true; } };
    effect(() => w.seen.push(JSON.parse(JSON.stringify(value.get() ?? null))));
    mounted.push(w);
    return w;
  };

  async function mountCols(html, Model = Cols) {
    mounted.length = 0;
    TEST_WIDGETS['column-picker'] = {
      schema: defineWidget({ name: 'column-picker', value: columnRef(), forKind: 'columnRef' }),
      mount: stubMount,
    };
    registerFieldDirective(Alpine, { i18n: I18N_COLS, widgets: TEST_WIDGETS });
    if (!Alpine.version) Alpine.start();
    const name = `colsTest${Math.random().toString(36).slice(2)}`;
    const model = new Model();
    const services = { eventBus: {}, stateManager: {}, i18n: {} };
    Alpine.data(name, () => {
      const comp = { model, moduleId: 'demo', box: { show: true } };
      Object.defineProperty(comp, '_ui', { enumerable: false, get() { return { services }; } });
      return comp;
    });
    const host = document.createElement('div');
    host.innerHTML = `<div x-data="${name}">${html}</div>`;
    document.body.append(host);
    Alpine.initTree(host);
    await flush();
    return { host, services, data: () => Alpine.$data(host.firstElementChild) };
  }

  test('Ablehnung durch eine Invariante im Widget-Zweig zeigt deren Hinweis', async () => {
    const Pair = defineModel({
      fields: { a: columnRef({ types: ['numeric'] }), b: columnRef({ types: ['numeric'] }) },
      invariants: { distinct: { fields: ['a', 'b'], test(m) { return !m.a || !m.b || m.a.columnId !== m.b.columnId; } } },
    });
    const { host } = await mountCols('<div class="a" x-field="model.a"></div><div class="b" x-field="model.b"></div>', Pair);
    assertTrue(mounted[0].value.set(ref('c1')));
    assertTrue(mounted[1].value.set(ref('c1')) === false);
    assertEqual(mounted[1].value.rejected.message, 'modules.demo.invariants.distinct');
    const b = host.querySelector('.b');
    assertEqual(b.getAttribute('aria-invalid'), 'true');
    assertEqual(b.title, 'modules.demo.invariants.distinct');
    host.remove();
  });

  test('Widget eingehängt, Dienste übergeben, Hilfe-Anker gesetzt, vorhandener Anker bleibt', async () => {
    const { host, services } = await mountCols('<div class="pick" x-field="model.colRef1"></div><div class="own" data-help-key="" x-field="model.colRefsK"></div>');
    assertEqual(mounted.length, 2);
    assertTrue(mounted[0].services.eventBus === services.eventBus);
    assertEqual(mounted[0].value.spec.kind, 'columnRef');
    assertEqual(mounted[1].value.spec.kind, 'list');
    assertTrue(host.querySelector('.pick > .widget-root') !== null);
    assertEqual(host.querySelector('.pick').getAttribute('data-help-key'), 'modules.demo.fields.colRef1.help');
    assertEqual(host.querySelector('.own').getAttribute('data-help-key'), '');
    host.remove();
  });

  test('Setzen landet geprüft im Model, Ablehnung markiert den Wirt', async () => {
    const { host, data } = await mountCols('<div x-field="model.colRef1"></div>');
    assertTrue(mounted[0].value.set(ref('c1')) === true);
    assertDeepEqual(data().model.colRef1, ref('c1'));
    assertTrue(mounted[0].value.set('kaputt') === false);
    assertEqual(host.querySelector('[x-field]').getAttribute('aria-invalid'), 'true');
    assertTrue(mounted[0].value.rejected.message.startsWith('common.inputRejected'), mounted[0].value.rejected.message);
    assertDeepEqual(data().model.colRef1, ref('c1'));
    mounted[0].value.set(ref('c2'));
    assertTrue(host.querySelector('[x-field]').getAttribute('aria-invalid') === null);
    host.remove();
  });

  test('Model-Änderung läuft in den Effect des Widgets', async () => {
    const { host, data } = await mountCols('<div x-field="model.colRefsK"></div>');
    data().model.colRefsK = [ref('a'), ref('b')];
    await flush();
    assertDeepEqual(mounted[0].seen.at(-1), [ref('a'), ref('b')]);
    host.remove();
  });

  test('Abbau mit dem Element', async () => {
    const { host, data } = await mountCols('<template x-if="box.show"><div x-field="model.colRef1"></div></template>');
    data().box.show = false;
    await flush();
    assertTrue(mounted[0].destroyed);
    host.remove();
  });

  test('list(columnRef) nimmt dasselbe Widget', async () => {
    const { host } = await mountCols('<div x-field="model.colRefsK"></div>');
    assertEqual(mounted.length, 1);
    assertEqual(mounted[0].value.spec.item.kind, 'columnRef');
    host.remove();
  });

  test('Listeneintrag mit columnRef in x-for: Widget, null lesen, Bezug schreiben, Anker', async () => {
    const Fac = defineModel({ fields: { factors: list(object({ id: text(), ref: columnRef() }), { default: [{ id: 'f1', ref: null }, { id: 'f2', ref: null }] }) } });
    const { host, data } = await mountCols('<template x-for="f in model.factors" :key="f.id"><div class="fac" x-field="f.ref"></div></template>', Fac);
    assertEqual(mounted.length, 2);
    assertEqual(mounted[0].value.spec.kind, 'columnRef');
    assertEqual(mounted[0].value.get(), null);
    assertTrue(mounted[1].value.set(ref('c9')) === true);
    assertDeepEqual(data().model.factors[1].ref, ref('c9'));
    assertEqual(data().model.factors[0].ref, null);
    assertEqual(host.querySelectorAll('.fac')[0].getAttribute('data-help-key'), 'modules.demo.fields.factors.ref.help');
    host.remove();
  });

  test('auf <select> wirft beim Einbau', async () => {
    let caught = null;
    const onErr = (e) => { caught = e.error ?? e.reason; e.preventDefault?.(); };
    window.addEventListener('error', onErr);
    try { await mountCols('<select x-field="model.colRef1"></select>'); } catch (err) { caught = err; }
    window.removeEventListener('error', onErr);
    assertTrue(/a columnRef field needs a host element \(div\), not <select>/.test(String(caught?.message ?? caught)), String(caught));
  });
});

suite('x-field — Zahlen nach App-Sprache', () => {
  const numField = () => {
    const el = document.createElement('input');
    el.setAttribute('type', 'text');
    document.body.append(el);
    return el;
  };
  const spec = M.schema.fields.alpha;

  test('Anzeige: de mit Komma, en mit Punkt', () => {
    const el = numField();
    writeElement(el, spec, 0.05, 'de');
    assertEqual(el.value, '0,05');
    writeElement(el, spec, 0.05, 'en');
    assertEqual(el.value, '0.05');
    el.remove();
  });

  test('Fokus: „0,“ bei Model 0 und „0,50“ bei 0.5 bleiben stehen', () => {
    const el = numField();
    el.focus();
    el.value = '0,';
    writeElement(el, spec, 0, 'de');
    assertEqual(el.value, '0,');
    el.value = '0,50';
    writeElement(el, spec, 0.5, 'de');
    assertEqual(el.value, '0,50');
    el.value = '0.50';
    writeElement(el, spec, 0.5, 'en');
    assertEqual(el.value, '0.50');
    el.remove();
  });

  test('Fokus: „24," und „24." bei Model 24 bleiben stehen (de)', () => {
    const el = numField();
    el.focus();
    for (const typed of ['24,', '24.']) {
      el.value = typed;
      writeElement(el, spec, 24, 'de');
      assertEqual(el.value, typed);
    }
    el.remove();
  });

  test('ausdrückliches type="number" zeigt auch in de String(value)', () => {
    const el = document.createElement('input');
    el.setAttribute('type', 'number');
    document.body.append(el);
    writeElement(el, spec, 0.05, 'de');
    assertEqual(el.value, '0.05');
    el.remove();
  });

  test('ohne Fokus wird neu geschrieben', () => {
    const el = numField();
    el.value = '0,50';
    writeElement(el, spec, 0.5, 'de');
    assertEqual(el.value, '0,5');
    el.remove();
  });

  test('Feld in der Direktive zeigt Model-Wert in der App-Sprache', async () => {
    const { model, els } = await mount();
    model.alpha = 0.07;
    await flush();
    assertEqual(els.alpha.value, '0,07');
    change(els.alpha, '0,3');
    assertEqual(model.alpha, 0.3);
  });
});

const Factors = defineModel({
  fields: {
    size: number({ min: 1, max: 100, default: 50 }),
    factors: list(object({ min: number(), max: number() })),
  },
  invariants: { range: { fields: ['factors'], test(m) { return m.factors.every((f) => f.min <= f.max); } } },
});

async function mountFactors(html) {
  registerFieldDirective(Alpine, { i18n: I18N });
  if (!Alpine.version) Alpine.start();
  const name = `fieldFactors${++n}`;
  const model = Factors.fromJSON({ factors: [{ min: 1, max: 200 }, { min: 5, max: 6 }] });
  Alpine.data(name, () => ({ model, moduleId: 'ff' }));
  const host = document.createElement('div');
  host.innerHTML = `<div x-data="${name}">${html}</div>`;
  document.body.append(host);
  Alpine.initTree(host);
  await flush();
  return { host, model: Alpine.$data(host.firstElementChild).model, input: host.querySelector('input') };
}

/** Type `text` character by character, like a user. */
async function typeText(el, text) {
  el.focus();
  for (let i = 1; i <= text.length; i++) { type(el, text.slice(0, i)); await flush(); }
}

const ALIAS = '<template x-for="(factor, i) in model.factors" :key="i"><input x-field="factor.min"></template>';
const PATH = '<template x-for="(factor, i) in model.factors" :key="i"><input x-field="model.factors[i].min"></template>';

suite('x-field — alias of a list entry and invariants', () => {
  test('input and change in one task: the second write is rejected too', async () => {
    const { host, model, input } = await mountFactors(ALIAS);
    type(input, '300');
    change(input, '300');
    assertEqual(input.value, '1');
    assertEqual(input.getAttribute('aria-invalid'), 'true');
    assertEqual(model.factors[0].min, 1);
    change(input, '7');
    assertEqual(model.factors[0].min, 7, 'the field still writes into the model');
    host.remove();
  });
});

suite('x-field — rejected typing restores the value before the input', () => {
  for (const [label, html, read] of [
    ['model field', '<input x-field="model.size">', (m) => m.size],
    ['alias', ALIAS, (m) => m.factors[0].min],
    ['path', PATH, (m) => m.factors[0].min],
  ]) {
    test(`${label}: partial values are live, the rejected end restores`, async () => {
      const { host, model, input } = await mountFactors(html);
      const before = read(model);
      await typeText(input, '30');
      assertEqual(read(model), 30, 'live while typing');
      type(input, '300');
      await flush();
      assertEqual(input.value, '300', 'typed text stays');
      change(input, '300');
      await flush();
      assertEqual(read(model), before);
      assertEqual(input.value, String(before));
      assertEqual(input.getAttribute('aria-invalid'), 'true');
      host.remove();
    });
  }

  test('an accepted change is the new value to return to', async () => {
    const { host, model, input } = await mountFactors('<input x-field="model.size">');
    await typeText(input, '20');
    change(input, '20');
    await typeText(input, '300');
    change(input, '300');
    assertEqual(model.size, 20);
    host.remove();
  });

  test('a value written by someone else while typing stays', async () => {
    const { host, model, input } = await mountFactors('<input x-field="model.size">');
    await typeText(input, '30');
    model.size = 77;
    await flush();
    change(input, '300');
    assertEqual(model.size, 77);
    assertEqual(input.value, '77');
    host.remove();
  });
});
