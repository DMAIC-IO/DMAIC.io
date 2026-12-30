import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkWidgetBindings, checkWidgetOutlets, collectBindings, checkAlgoLinkLiterals, loadWidgetSchemas } from './widget-gates.mjs';
import { defineWidget, list, map, number, object, text, oneOf, columnRef, boolean, table } from '../../js/core/model.js';
import { parseDescriptor } from './module-gates.mjs';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const widgets = new Map([
  ['stats-table', defineWidget({ name: 'stats-table', props: { rows: list(object({ name: text() })), confLevel: number() } })],
  ['pick', defineWidget({ name: 'pick', value: oneOf(['a', 'b']), events: { 'row-selected': object({ id: text() }) } })],
  ['col', defineWidget({ name: 'col', value: columnRef(), forKind: 'columnRef' })],
]);
const schema = { fields: { confLevel: number(), mode: oneOf(['a', 'b']), flag: boolean(), ref: columnRef() }, view: { showStats: boolean() } };
const ctx = { widgets, schema, stateSchema: { fields: {} }, viewNames: new Set(['stats', 'helper']) };
const tpl = (html) => [{ path: 'resources/view.html', text: html }];

test('gültige Bindungen', () => {
  assert.deepEqual(checkWidgetBindings(tpl('<div x-widget="stats-table" x-widget-rows="stats" x-widget-conf-level="model.confLevel"></div>'), ctx), []);
  assert.deepEqual(checkWidgetBindings(tpl('<div x-widget="pick" x-widget-value="model.mode"></div>'), ctx), []);
  assert.deepEqual(checkWidgetBindings(tpl('<template x-for="row in items"><div x-widget="stats-table" x-widget-rows="row.rows" x-widget-conf-level="model.confLevel"></div></template>'), ctx), []);
});

test('unbekanntes Widget, unbekannte und fehlende Eingabe, Wert ohne value', () => {
  assert.deepEqual(checkWidgetBindings(tpl('<div x-widget="nope"></div>'), ctx), ['template: resources/view.html: x-widget="nope": unbekanntes Widget']);
  assert.deepEqual(checkWidgetBindings(tpl('<div x-widget="stats-table" x-widget-rows="stats" x-widget-conf-level="model.confLevel" x-widget-digits="stats"></div>'), ctx),
    ['template: resources/view.html: x-widget-digits="stats": stats-table hat keine Eingabe digits']);
  assert.deepEqual(checkWidgetBindings(tpl('<div x-widget="stats-table" x-widget-rows="stats"></div>'), ctx),
    ['template: resources/view.html: x-widget="stats-table": Pflicht-Eingabe x-widget-conf-level fehlt']);
  assert.deepEqual(checkWidgetBindings(tpl('<div x-widget="stats-table" x-widget-rows="stats" x-widget-conf-level="model.confLevel" x-widget-value="model.mode"></div>'), ctx),
    ['template: resources/view.html: x-widget-value="model.mode": stats-table hat keinen Wert']);
});

test('Widget-Schema prüft Namen und Feldarten der lokalen Schnittstellen', () => {
  assert.throws(() => defineWidget({ name: 'sipoc.summary.extra' }), /name must be kebab-case/);
  assert.throws(() => defineWidget({ name: 'sipoc.summary', events: { rowSelected: text() } }), /events.rowSelected must be kebab-case/);
  assert.throws(() => defineWidget({ name: 'sipoc.summary', events: { selected: list({ kind: 'bad' }) } }), /events.selected is not a field kind/);
  assert.throws(() => defineWidget({ name: 'sipoc.summary', slots: { rowDetails: {} } }), /slots.rowDetails must be kebab-case/);
  assert.throws(() => defineWidget({ name: 'sipoc.summary', slots: { details: { values: { row: false } } } }), /slots.details.values.row is not a field kind/);
  for (const key of ['events', 'slots']) {
    assert.throws(() => defineWidget({ name: 'sipoc.summary', api: { [key]: null } }), /is reserved/);
  }
  const widget = defineWidget({
    name: 'sipoc.summary',
    events: { 'row-selected': object({ id: text() }) },
    slots: { details: { values: { id: text() } } },
  });
  assert.ok([widget.events, widget.events['row-selected'], widget.slots, widget.slots.details,
    widget.slots.details.values].every(Object.isFrozen));
});

test('prüft deklarative Widget-Events auf dem Wirt, unabhängig von DOM-Events', () => {
  const valid = '<div x-widget="pick" @widget-row-selected="select" x-on:widget-row-selected="select" @click="toggle"></div>';
  assert.deepEqual(checkWidgetBindings(tpl(valid), ctx), []);
  const invalid = '<div x-widget="pick" x-on:widget-unknown.once="select"></div>';
  assert.deepEqual(checkWidgetBindings(tpl(invalid), ctx),
    ['template: resources/view.html: x-on:widget-unknown.once="select": pick hat kein Event unknown']);
});

test('findet Widget-Listener nach einem quotierten Größerzeichen', () => {
  const unknown = '<div x-widget="pick" title="a > b" @widget-unknown="select"></div>';
  assert.deepEqual(checkWidgetBindings(tpl(unknown), ctx),
    ['template: resources/view.html: @widget-unknown="select": pick hat kein Event unknown']);
  const nonlocal = '<div title="a > b" x-widget="pick" @widget-row-selected.capture="select"></div>';
  assert.deepEqual(checkWidgetBindings(tpl(nonlocal), ctx),
    ['template: resources/view.html: @widget-row-selected.capture="select": .capture ist bei lokalen Widget-Events unzulässig']);
});

test('Widget-Listener bleiben synchron am Event-Ziel und behalten ihren Namen', () => {
  for (const [modifier, suffix = ''] of [
    ['window'], ['document'], ['away'], ['outside'], ['debounce', '.25ms'],
    ['throttle', '.25ms'], ['camel'], ['dot'],
  ]) {
    const listener = `x-on:widget-row-selected.${modifier}${suffix}.once`;
    assert.deepEqual(checkWidgetBindings(tpl(`<div x-widget="pick" ${listener}="select"></div>`), ctx),
      [`template: resources/view.html: ${listener}="select": .${modifier} ist bei lokalen Widget-Events unzulässig`]);
  }
  assert.deepEqual(checkWidgetBindings(tpl(
    '<div x-widget="pick" @widget-row-selected.self.once.stop.prevent="select" @click.debounce.25ms.capture.window="toggle"></div>',
  ), ctx), []);
});

test('Feldart gegen Feldart', () => {
  assert.deepEqual(checkWidgetBindings(tpl('<div x-widget="pick" x-widget-value="model.flag"></div>'), ctx),
    ['template: resources/view.html: x-widget-value="model.flag": Feldart boolean passt nicht zu oneOf']);
  assert.deepEqual(checkWidgetBindings(tpl('<div x-widget="stats-table" x-widget-rows="stats" x-widget-conf-level="model.nope"></div>'), ctx),
    ['template: resources/view.html: x-widget-conf-level="model.nope": nope ist weder Feld noch Ansichtsfeld']);
  assert.deepEqual(checkWidgetBindings(tpl('<div x-widget="col" x-widget-value="model.ref"></div>'), ctx), []);
});

test('Zeichenkettenliterale nur für text/oneOf', () => {
  const lw = new Map([['lit', defineWidget({ name: 'lit', props: { m: oneOf(['a', 'b']), n: number(), t: text() } })]]);
  const lctx = { ...ctx, widgets: lw };
  const run = (m, n, t) => checkWidgetBindings(tpl(`<div x-widget="lit" x-widget-m="${m}" x-widget-n="${n}" x-widget-t="${t}"></div>`), lctx);
  assert.deepEqual(run("'a'", 'model.confLevel', "'x'"), []);
  const c = run("'c'", 'model.confLevel', "'x'");
  assert.equal(c.length, 1);
  assert.match(c[0], /oneOf/);
  const num = run("'a'", "'1'", "'x'");
  assert.equal(num.length, 1);
  assert.match(num[0], /text\/oneOf/);
});

test('Getter-Pfad unbekannt', () => {
  assert.deepEqual(checkWidgetBindings(tpl('<div x-widget="stats-table" x-widget-rows="missing" x-widget-conf-level="model.confLevel"></div>'), ctx),
    ['template: resources/view.html: x-widget-rows="missing": missing ist weder Getter noch computed des view-Blocks']);
});

test('loadWidgetSchemas: ohne Ordner js/widgets leer', async () => {
  const w = await loadWidgetSchemas(mkdtempSync(join(tmpdir(), 'wg-')));
  assert.equal(w.size, 0);
});

test('collectBindings: nur Getter/computed der obersten Ebene, Zeile des Attributs', () => {
  const text = '<template x-for="row in rows">\n<div x-widget="w" x-widget-rows="stats" x-widget-config="model.cfg" x-widget-other="row.x"></div>\n</template>\n';
  const out = collectBindings([{ path: 'resources/view.html', text }],
    { getters: ['rows'], computed: ['stats'], data: [] });
  assert.deepEqual(out, [{ widget: 'w', prop: 'rows', path: 'stats', computed: true, where: 'resources/view.html:2 x-widget-rows' }]);
});

test('collectBindings nutzt die echten Widget-Attribute für alle HTML-Quoting-Formen', () => {
  const count = defineWidget({ name: 'sipoc.summary', props: { count: number() } });
  const widgets = new Map([[count.name, count]]);
  const templates = tpl(`<div x-widget='sipoc.summary' title='x-widget-extra="wrongType"'
x-widget-count='wrongType'></div>
<div x-widget=sipoc.summary x-widget-count=wrongType></div>
<template x-for="wrongType in rows"><div x-widget=sipoc.summary x-widget-count=wrongType></div></template>`);
  assert.deepEqual(checkWidgetBindings(templates, { ...ctx, widgets, viewNames: new Set(['wrongType']) }), []);
  const bindings = collectBindings(templates, { getters: ['wrongType'], computed: [], data: [] }, widgets);
  assert.deepEqual(bindings, [2, 3].map((line) => ({
    widget: count.name, prop: 'count', path: 'wrongType', computed: false,
    where: `resources/view.html:${line} x-widget-count`,
  })));
});

test('x-for mit mehreren Aliassen: auch der Index ist bekannt', () => {
  assert.deepEqual(checkWidgetBindings(tpl('<template x-for="(row, i) in items"><div x-widget="stats-table" x-widget-rows="row.rows" x-widget-conf-level="i"></div></template>'), ctx), []);
});

test('Pfad tiefer als model.<feld>: Feld ohne Unterfelder, Objektfeld ohne den Schlüssel', () => {
  const deep = { ...ctx, schema: { ...schema, fields: { ...schema.fields, cfg: object({ level: number() }) } } };
  assert.deepEqual(checkWidgetBindings(tpl('<div x-widget="stats-table" x-widget-rows="stats" x-widget-conf-level="model.confLevel.x"></div>'), deep),
    ['template: resources/view.html: x-widget-conf-level="model.confLevel.x": number hat keine Unterfelder (x)']);
  assert.deepEqual(checkWidgetBindings(tpl('<div x-widget="stats-table" x-widget-rows="stats" x-widget-conf-level="model.cfg.nope"></div>'), deep),
    ['template: resources/view.html: x-widget-conf-level="model.cfg.nope": nope ist kein Feld von cfg']);
  assert.deepEqual(checkWidgetBindings(tpl('<div x-widget="stats-table" x-widget-rows="stats" x-widget-conf-level="model.cfg.level"></div>'), deep), []);
});

test('state.<feld> mit dem State-Schema geprüft', () => {
  const withState = { ...ctx, stateSchema: { fields: { level: number() } } };
  assert.deepEqual(checkWidgetBindings(tpl('<div x-widget="stats-table" x-widget-rows="stats" x-widget-conf-level="state.level"></div>'), withState), []);
  assert.deepEqual(checkWidgetBindings(tpl('<div x-widget="stats-table" x-widget-rows="stats" x-widget-conf-level="state.level"></div>'), ctx),
    ['template: resources/view.html: x-widget-conf-level="state.level": level ist weder Feld noch Ansichtsfeld']);
});

test('Klammerschritte: Map-Eintrag und Listeneintrag werden aufgelöst', () => {
  const edits = object({ title: text() });
  const ws = new Map([['ed', defineWidget({ name: 'ed', value: edits })]]);
  const sch = (v) => ({ fields: { items: list(edits) }, view: { stripEdits: map(number({ integer: true, min: 0 }), v) } });
  const html = (p) => tpl(`<template x-for="(s, i) in strips" :key="s.key"><div x-widget="ed" x-widget-value="${p}"></div></template>`);
  const c = (v) => ({ widgets: ws, schema: sch(v), stateSchema: { fields: {} }, viewNames: new Set(['strips']) });
  assert.deepEqual(checkWidgetBindings(html('model.stripEdits[i]'), c(edits)), []);
  assert.deepEqual(checkWidgetBindings(html('model.items[i]'), c(edits)), []);
  const bad = checkWidgetBindings(html('model.stripEdits[i]'), c(text()));
  assert.equal(bad.length, 1);
  assert.match(bad[0], /Feldart/);
  const nope = checkWidgetBindings(html('model.nope[i]'), c(edits));
  assert.equal(nope.length, 1);
  assert.match(nope[0], /weder Feld noch Ansichtsfeld/);
});

test('algo-lab-link: Literal gegen die Algorithmen-ids, Pfade ungeprüft', () => {
  const ids = new Set(['grr', 'cp']);
  const run = (v) => checkAlgoLinkLiterals(tpl(`<span x-widget="algo-lab-link" x-widget-algo-id="${v}"></span>`), ids);
  assert.deepEqual(run("'grr'"), []);
  assert.deepEqual(run("'gibtsnicht'"), ['template: resources/view.html: x-widget-algo-id="\'gibtsnicht\'": Algorithmus gibtsnicht fehlt in algorithms/index.json']);
  assert.deepEqual(run('row.algoId'), []);
  assert.deepEqual(checkAlgoLinkLiterals(tpl(`<span x-widget="other" x-widget-algo-id="'nix'"></span>`), ids), []);
});

test('on*-Eingaben: Literal mit einem Kommando des Moduls', () => {
  const gw = new Map([['grid', defineWidget({ name: 'grid', props: { config: object({ n: number() }), onCell: text({ optional: true }) } })]]);
  const gctx = { ...ctx, widgets: gw, commands: new Set(['setX']) };
  const run = (v, c = gctx) => checkWidgetBindings(tpl(`<div x-widget="grid" x-widget-config="stats" x-widget-on-cell="${v}"></div>`), c);
  assert.deepEqual(run("'setX'"), []);
  assert.deepEqual(run("'nope'"), ['template: resources/view.html: x-widget-on-cell="\'nope\'": nope ist kein Kommando des Moduls']);
  assert.deepEqual(run('helper'), ['template: resources/view.html: x-widget-on-cell="helper": Kommandoname nur als Literal']);
  assert.deepEqual(run("'setX'", { ...gctx, commands: undefined }), ['template: resources/view.html: x-widget-on-cell="\'setX\'": setX ist kein Kommando des Moduls']);
});

test('Prop table() an ein Feld table(): kein Befund, an ein anderes Feld: Befund', () => {
  const w = new Map([['grid', defineWidget({ name: 'grid', props: { data: table() } })]]);
  const c = { widgets: w, schema: { fields: { t: table(), n: number() }, view: {} }, stateSchema: { fields: {} }, viewNames: new Set() };
  assert.deepEqual(checkWidgetBindings(tpl('<div x-widget="grid" x-widget-data="model.t"></div>'), c), []);
  assert.deepEqual(checkWidgetBindings(tpl('<div x-widget="grid" x-widget-data="model.n"></div>'), c),
    ['template: resources/view.html: x-widget-data="model.n": Feldart number passt nicht zu table']);
});

test('model.$tableRev: Zahl-Eingabe bei einem Schema mit table(), sonst Befund', () => {
  const w = new Map([['grid', defineWidget({ name: 'grid', props: { rev: number({ optional: true }), label: text({ optional: true }) } })]]);
  const withTable = { widgets: w, schema: { fields: { sheets: list(object({ data: table() })) }, view: {} }, stateSchema: { fields: {} }, viewNames: new Set() };
  assert.deepEqual(checkWidgetBindings(tpl('<div x-widget="grid" x-widget-rev="model.$tableRev"></div>'), withTable), []);
  assert.deepEqual(checkWidgetBindings(tpl('<div x-widget="grid" x-widget-label="model.$tableRev"></div>'), withTable),
    ['template: resources/view.html: x-widget-label="model.$tableRev": model.$tableRev ist eine Zahl']);
  const noTable = { ...withTable, schema: { fields: { n: number() }, view: {} } };
  assert.deepEqual(checkWidgetBindings(tpl('<div x-widget="grid" x-widget-rev="model.$tableRev"></div>'), noTable),
    ['template: resources/view.html: x-widget-rev="model.$tableRev": $tableRev ist weder Feld noch Ansichtsfeld']);
});

test('x-widget-commands an einem Diagramm-Widget ist eine unbekannte Eingabe (Rollen stehen in der Konfiguration)', () => {
  const chart = new Map([['chart-w', defineWidget({ name: 'chart-w', props: { config: object({ commands: map(text(), text(), { optional: true }) }, { nullable: true }) } })]]);
  assert.deepEqual(checkWidgetBindings(tpl('<div x-widget="chart-w" x-widget-config="stats" x-widget-commands="\'a\'"></div>'), { ...ctx, widgets: chart }),
    ['template: resources/view.html: x-widget-commands="\'a\'": chart-w hat keine Eingabe commands']);
});

test('loadWidgetSchemas: lädt nur das deklarierte Schema für qualifizierte Bindungen', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'wg-qualified-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const base = join(root, 'js', 'modules', 'sipoc');
  mkdirSync(join(base, 'tile'), { recursive: true });
  writeFileSync(join(root, 'package.json'), '{"type":"module"}');
  writeFileSync(join(base, 'module.js'), "export default { tileWidgets: ['summary'], tile: () => import('./tile/tile.js') };");
  writeFileSync(join(base, 'tile', 'tile.js'), 'throw new Error("tile loaded by build");');
  writeFileSync(join(base, 'tile', 'undeclared-schema.js'), 'throw new Error("undeclared schema loaded");');

  const loadSchemas = () => loadWidgetSchemas(root, { parseModuleDescriptor: parseDescriptor });
  await assert.rejects(loadSchemas(), /sipoc.*summary-schema\.js/);

  writeFileSync(join(base, 'tile', 'summary-schema.js'), "export default { name: 'sipoc.summary', props: { count: { kind: 'number' } } };");
  const schemas = await loadSchemas();
  assert.deepEqual([...schemas.keys()], ['sipoc.summary']);
  const check = (html) => checkWidgetBindings(tpl(html), { ...ctx, widgets: schemas });
  assert.deepEqual(check('<div x-widget="sipoc.summary" x-widget-count="model.confLevel"></div>'), []);
  assert.deepEqual(check('<div x-widget="sipoc.summary" x-widget-count="model.flag"></div>'),
    ['template: resources/view.html: x-widget-count="model.flag": Feldart boolean passt nicht zu number']);
  assert.deepEqual(check('<div x-widget="sipoc.summary"></div>'),
    ['template: resources/view.html: x-widget="sipoc.summary": Pflicht-Eingabe x-widget-count fehlt']);
});

test('Slots gehören genau zur direkten Widget-Einbettung, ihre Bindungen zum Host', () => {
  const parent = defineWidget({ name: 'parent', slots: { content: { values: { row: object({ title: text() }) } } } });
  const child = defineWidget({ name: 'child', props: { title: text() }, slots: { item: {} } });
  const check = (html) => checkWidgetBindings(tpl(html), { ...ctx, widgets: new Map([['parent', parent], ['child', child]]) });
  assert.deepEqual(check(`<div x-widget='parent' title="a > b">
    <template x-slot="content">
      <div x-widget="child" x-widget-title="row.title"><template x-slot="item">
        <div x-widget="child" x-widget-title="helper"></div>
      </template></div>
    </template>
    <!-- <template x-slot="content"></template> -->
    <span title="tag-like <div> in an attribute"></span>
  </div><div x-widget="parent"><template x-slot="content"></template></div>`), []);
  assert.match(check(`<div x-widget="parent"><span title="<div>"></span></div>
    <template x-slot="content"></template>`)[0], /direktes Template/);
  const messages = check(`<div x-widget="parent">
    <div><template x-slot="content"></template></div>
    <div x-slot="content"></div>
    <template x-slot="unknown"></template>
    <template x-slot="content"><div x-widget="child" x-widget-title="row.missing"></div></template>
    <template x-slot="content"></template>
  </div><div x-widget="child" x-widget-title="row.title"></div>`);
  assert.equal(messages.length, 6);
  assert.match(messages[0], /direktes Template/);
  assert.match(messages[1], /direktes Template/);
  assert.match(messages[2], /kein Slot unknown/);
  assert.match(messages[3], /missing ist kein Feld von row/);
  assert.match(messages[4], /Slot content ist doppelt/);
  assert.match(messages[5], /row ist weder Getter noch computed/);
});

test('Widget-Outlets verlangen deklarierte Namen und lesbare Pfade für ihre Werte', () => {
  const fixture = defineWidget({ name: 'fixture', slots: { content: { values: { rowTitle: text(), value: number({ optional: true }) } } } });
  assert.deepEqual(checkWidgetOutlets(tpl(`<div x-outlet='content' title="a > b" x-outlet-row-title="current.title"></div>
    <div x-outlet="content" x-outlet-row-title="other.title" x-outlet-value="other.value"></div>`), fixture), []);
  const messages = checkWidgetOutlets(tpl(`<div x-outlet="unknown"></div>
    <div x-outlet="content" x-outlet-row-title="current.title()" x-outlet-extra="extra"></div>
    <div x-outlet="content"></div>`), fixture);
  assert.equal(messages.length, 4);
  assert.match(messages[0], /kein Slot unknown/);
  assert.match(messages[1], /x-outlet-row-title benötigt einen Pfad/);
  assert.match(messages[2], /unbekannte Bindung x-outlet-extra/);
  assert.match(messages[3], /Pflichtwert x-outlet-row-title fehlt/);
});

test('Generierte Host-Typprüfungen berücksichtigen im Slot überschriebene Namen', () => {
  const parent = defineWidget({ name: 'parent', slots: { content: { values: { row: object({ title: text() }) } } } });
  const html = `<div x-widget="parent"><template x-slot="content">
    <div x-widget="child" x-widget-title='row.title' x-widget-label=helper></div>
  </template></div>
  <div x-widget="child" x-widget-title="row.title"></div>`;
  const bindings = collectBindings(tpl(html), { getters: ['row', 'helper'], computed: [], data: [] }, new Map([['parent', parent]]));
  assert.deepEqual(bindings.map(({ path }) => path), ['helper', 'row.title']);
});

test('Innere Schleifen und Slot-Werte gelten nur in ihrem jeweiligen Teilbaum', () => {
  const parent = defineWidget({ name: 'parent', slots: { content: { values: { row: object({ title: text() }) } } } });
  const child = defineWidget({ name: 'child', props: { title: text() } });
  const html = `<template x-for="row in hostRows"><div x-widget="parent">
    <template x-slot="content">
      <div x-widget="child" x-widget-title="row.label"></div>
      <template x-for='(row, i) of innerRows'>
        <div x-widget="child" x-widget-title="row.label"></div>
      </template>
      <div x-widget="child" x-widget-title="i"></div>
      <div x-widget="child" x-widget-title="row.title"></div>
    </template>
  </div></template>
  <div x-widget="child" x-widget-title="row.label"></div>`;
  const widgets = new Map([['parent', parent], ['child', child]]);
  const findings = checkWidgetBindings(tpl(html), { ...ctx, widgets });
  assert.equal(findings.length, 3);
  assert.match(findings[0], /label ist kein Feld von row/);
  assert.match(findings[1], /i ist weder Getter noch computed/);
  assert.match(findings[2], /row ist weder Getter noch computed/);

  const bindings = collectBindings(tpl(html), { getters: ['row', 'i'], computed: [], data: [] }, widgets);
  assert.deepEqual(bindings.map(({ path }) => path), ['i', 'row.label']);
});

test('Slot-Werte können Eingaben liefern, aber keinen Widget-Wertkanal öffnen', () => {
  const shadow = object({ flag: boolean() });
  const parent = defineWidget({ name: 'parent', slots: {
    content: { values: { row: shadow } },
    shadow: { values: { model: shadow, state: shadow } },
  } });
  const child = defineWidget({ name: 'child', props: { flag: boolean({ optional: true }) }, value: boolean() });
  const check = (html) => checkWidgetBindings(tpl(html), {
    ...ctx, stateSchema: { fields: { flag: boolean() } }, widgets: new Map([['parent', parent], ['child', child]]),
  });
  assert.deepEqual(check(`<div x-widget="parent"><template x-slot="content">
    <div x-widget="child" x-widget-flag="row.flag" x-widget-value="model.flag"></div>
    <div x-widget="child" x-widget-value="state.flag"></div>
    <template x-for="row in model.items"><div x-widget="child" x-widget-value="row.flag"></div></template>
  </template><template x-slot="shadow">
    <div x-widget="child" x-widget-flag="model.flag"></div>
    <div x-widget="child" x-widget-flag="state.flag"></div>
  </template></div>
  <div x-widget="child" x-widget-value="model.flag"></div>`), []);
  const findings = check(`<div x-widget="parent"><template x-slot="content">
    <div x-widget="child" x-widget-value="row.flag"></div>
  </template><template x-slot="shadow">
    <div x-widget="child" x-widget-value="model.flag"></div>
    <div x-widget="child" x-widget-value="state.flag"></div>
  </template></div>`);
  assert.equal(findings.length, 3);
  for (const [index, root] of ['row', 'model', 'state'].entries()) {
    assert.ok(findings[index].endsWith(`Slot-Wert ${root} ist nur lesbar`));
  }
});

test('Destrukturierende Schleifen überschreiben Slot-Werte lokal wie Alpine', () => {
  const parent = defineWidget({ name: 'parent', slots: { content: { values: { row: object({ title: text() }) } } } });
  const child = defineWidget({ name: 'child', props: { title: text(), index: number({ optional: true }), rows: list(text(), { optional: true }) } });
  const widgets = new Map([['parent', parent], ['child', child]]);
  for (const [head, indexBindings] of [
    ['{ row } in items', ''],
    ['[ , row ] in items', ''],
    ['({ row, other }, i, all) of items', 'x-widget-index="i" x-widget-rows="all"'],
    ['([row, other] , i, all) in items', 'x-widget-index="i" x-widget-rows="all"'],
  ]) {
    const html = `<div x-widget="parent"><template x-slot="content">
      <template x-for="${head}"><div x-widget="child" x-widget-title="row.label" ${indexBindings}></div></template>
      <div x-widget="child" x-widget-title="row.title"></div>
    </template></div>
    <div x-widget="child" x-widget-title="row.label"></div>`;
    const findings = checkWidgetBindings(tpl(html), { ...ctx, widgets });
    assert.equal(findings.length, 1, head);
    assert.match(findings[0], /row ist weder Getter noch computed/);
    const bindings = collectBindings(tpl(html), { getters: ['row', 'i', 'all'], computed: [], data: [] }, widgets);
    assert.deepEqual(bindings.map(({ path }) => path), ['row.label'], head);
  }
});

test('Schleifenaliasen model und state fehlt der beschreibbare Host-Wertkanal', () => {
  const child = defineWidget({ name: 'child', props: { label: text({ optional: true }) }, value: boolean() });
  const widgets = new Map([['child', child]]);
  const findings = checkWidgetBindings(tpl(`<template x-for="model in hostRows">
    <div x-widget="child" x-widget-label="model.label" x-widget-value="model.flag"></div>
  </template><template x-for="state in hostRows">
    <div x-widget="child" x-widget-label="state.label" x-widget-value="state.absent"></div>
  </template>
  <div x-widget="child" x-widget-value="model.flag"></div>
  <div x-widget="child" x-widget-value="state.flag"></div>`), {
    ...ctx, stateSchema: { fields: { flag: boolean() } }, widgets,
  });
  assert.equal(findings.length, 2);
  assert.match(findings[0], /x-widget-value="model.flag": Schleifenalias model/);
  assert.match(findings[1], /x-widget-value="state.absent": Schleifenalias state/);
});
