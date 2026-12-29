import { suite, test, assertDeepEqual, assertEqual } from '../../test-utils.js';
import { defineModel, list, map, number, object, oneOf, record, text } from '../../../js/core/model.js';
import { mergeContent } from '../../../js/core/project-merge/content.js';
import { validateCandidate } from '../../../js/core/project-merge/validate.js';
import { WorksheetModel } from '../../../js/modules/worksheet/domain/model.js';

const Model = defineModel({
  fields: {
    section: object({ title: text(), owner: text() }),
    labels: map(text(), text({ nullable: true })),
    counts: record(['a', 'b'], number()),
    stages: list(text()),
    positions: map(number({ integer: true }), number()),
    config: object({
      kind: oneOf(['manual', 'automatic']),
      name: text(),
      manual: text({ optional: true }),
      automatic: text({ optional: true }),
    }, { variantKey: 'kind' }),
  },
  view: { selection: text() },
});
const defaults = new Model().toJSON();

function merge(local, remote, base = defaults, options = {}) {
  return mergeContent({
    moduleId: 'fixture', Model, base, local: { ...base, ...local }, remote: { ...base, ...remote }, ...options,
  });
}

suite('project content merge', () => {
  test('merges disjoint object and record fields and new Map entries by key', () => {
    const result = merge(
      { section: { title: 'A', owner: '' }, labels: { east: null }, counts: { a: 2, b: 0 } },
      { section: { title: '', owner: 'B' }, labels: { west: 'X' }, counts: { b: 3, a: 0 } },
    );
    assertEqual(result.valid, true);
    assertDeepEqual(result.conflicts, []);
    assertDeepEqual(result.value.section, { title: 'A', owner: 'B' });
    assertDeepEqual(Object.entries(result.value.labels).sort(), [['east', null], ['west', 'X']]);
    assertDeepEqual(result.value.counts, { a: 2, b: 3 });
    assertDeepEqual(result.changes.map(({ path }) => JSON.stringify(path)).sort(), [
      ['counts', 'a'], ['counts', 'b'], ['labels', 'east'], ['labels', 'west'], ['section', 'owner'], ['section', 'title'],
    ].map(path => JSON.stringify(path)));
  });

  test('merges equal parallel values once and ignores record key order', () => {
    const result = merge(
      { counts: { a: 2, b: 3 }, labels: { east: 'E', west: 'W' } },
      { counts: { b: 3, a: 2 }, labels: { west: 'W', east: 'E' } },
    );
    assertEqual(result.valid, true);
    assertEqual(result.changes.length, 4);
    assertEqual(merge({}, { labels: { b: 'B', a: 'A' } }, { ...defaults, labels: { a: 'A', b: 'B' } }).changes.length, 0);
  });

  test('distinguishes null from absence, detects edit vs delete and actually deletes on choice', () => {
    const base = { ...defaults, labels: { east: 'E', gone: null } };
    const local = { labels: { gone: null } };
    const remote = { labels: { east: null } };
    const result = merge(local, remote, base);
    const [conflict] = result.conflicts;
    assertEqual(result.valid, false);
    assertDeepEqual(conflict.paths, [['labels', 'east']]);
    assertEqual(conflict.base, 'E');
    assertEqual(conflict.local, undefined);
    assertEqual(conflict.remote, null);
    assertEqual(result.value.labels.east, null);
    assertEqual(Object.hasOwn(result.value.labels, 'gone'), false);
    const resolved = merge(local, remote, base, { choices: new Map([[conflict.id, 'local']]) });
    assertEqual(resolved.valid, true);
    assertEqual(resolved.conflicts[0].choice, 'local');
    assertEqual(Object.hasOwn(resolved.value.labels, 'east'), false);
    assertEqual(resolved.changes.find(change => change.path[1] === 'east').value, undefined);
  });

  test('keeps ordered lists and position-keyed Maps atomic', () => {
    const base = { ...defaults, stages: ['A', 'B'] };
    const result = merge(
      { stages: ['B', 'A'], positions: { 0: 1 } },
      { stages: ['A', 'C'], positions: { 1: 2 } }, base,
    );
    assertDeepEqual(result.conflicts.map(c => c.paths[0]), [['stages'], ['positions']]);
  });

  test('keeps explicitly positional schema paths atomic even with text keys', () => {
    const Model = defineModel({ fields: { betas: map(text(), number()) } });
    const base = new Model().toJSON();
    const result = mergeContent({
      moduleId: 'model-data-generator', Model, base,
      local: { ...base, betas: { '0': 1 } }, remote: { ...base, betas: { '1': 2 } },
    });
    assertDeepEqual(result.conflicts[0].paths, [['betas']]);
  });

  for (const moduleId of ['control-chart', 'attribute-control-chart']) {
    test(`${moduleId}: keeps annotations atomic when any snapshot has positional keys`, () => {
      const Model = defineModel({ fields: { annotations: map(text(), text()) } });
      const snapshot = annotations => ({ ...new Model().toJSON(), annotations });
      const position = snapshot({ '0': 'position' });
      const rowA = snapshot({ 'row-a': 'row A' });
      const rowB = snapshot({ 'row-b': 'row B' });
      const empty = snapshot({});
      for (const [base, local, remote] of [[empty, position, rowA], [empty, rowA, position], [position, rowA, rowB]]) {
        const input = { moduleId, Model, base, local, remote };
        const merged = mergeContent(input);
        assertEqual(merged.valid, false);
        assertDeepEqual(merged.conflicts.map(c => c.paths), [[['annotations']]]);
        assertDeepEqual(merged.value, remote);
        const choices = new Map([[merged.conflicts[0].id, 'local']]);
        assertDeepEqual(mergeContent({ ...input, choices }).value, local);
      }
    });

    test(`${moduleId}: merges independent stable row annotations`, () => {
      const Model = defineModel({ fields: { annotations: map(text(), text()) } });
      const base = new Model().toJSON();
      const local = { ...base, annotations: { 'row-a': 'row A' } };
      const remote = { ...base, annotations: { 'row-b': 'row B' } };
      const result = mergeContent({ moduleId, Model, base, local, remote });
      assertEqual(result.valid, true);
      assertDeepEqual(Object.entries(result.value.annotations).sort(), [['row-a', 'row A'], ['row-b', 'row B']]);
    });
  }

  test('keeps an object together when its variant changes', () => {
    const result = merge(
      { config: { kind: 'automatic', name: '', automatic: 'A' } },
      { config: { kind: 'manual', name: 'B', manual: '' } },
    );
    assertDeepEqual(result.conflicts.map(c => c.paths), [[['config']]]);
  });

  test('keeps remote view and unrelated fields out of changes and conflicts', () => {
    const result = merge({ selection: 'local', unknown: 'local' }, { selection: 'remote', unknown: 'remote' });
    assertEqual(result.valid, true);
    assertEqual(result.value.selection, 'remote');
    assertEqual(result.value.unknown, 'remote');
    assertDeepEqual(result.changes, []);
    assertDeepEqual(result.conflicts, []);
  });

  test('uses own keys when a Map contains a property special on Object.prototype', () => {
    const labels = Object.fromEntries([['__proto__', 'own'], ['constructor', 'value']]);
    const unresolved = merge({ labels }, {});
    const result = merge({ labels }, {}, defaults, { choices: new Map([[unresolved.conflicts[0].id, 'local']]) });
    assertEqual(Object.hasOwn(result.value.labels, '__proto__'), true);
    assertEqual(result.value.labels.__proto__, 'own');
    assertEqual(Object.getPrototypeOf(result.value.labels), Object.prototype);
    assertEqual(result.valid, false); // Model rejects __proto__ during decoding.
  });
});

const SheetModel = defineModel({
  fields: { sheets: list(object({ id: text({ optional: true }), cells: list(text()) })) },
});
const sheet = (id, value) => ({ ...(id === undefined ? {} : { id }), cells: [value] });
const first = sheet('one', 'A');
const second = sheet('two', 'B');

function worksheet(base, local, remote) {
  const snapshot = sheets => ({ ...new SheetModel().toJSON(), sheets });
  return mergeContent({
    moduleId: 'worksheet', Model: SheetModel,
    base: snapshot(base), local: snapshot(local), remote: snapshot(remote),
  });
}

suite('worksheet merge', () => {
  test('merges edits to different sheets with identical ID order', () => {
    const result = worksheet([first, second], [sheet('one', 'local'), second], [first, sheet('two', 'remote')]);
    assertEqual(result.valid, true);
    assertDeepEqual(result.value.sheets, [sheet('one', 'local'), sheet('two', 'remote')]);
    assertDeepEqual(result.changes.map(c => c.path), [['sheets', 'one'], ['sheets', 'two']]);
  });

  test('uses stable sheet ID in same-sheet conflicts', () => {
    const result = worksheet([first, second], [first, sheet('two', 'local')], [first, sheet('two', 'remote')]);
    assertDeepEqual(result.conflicts[0].paths, [['sheets', 'two']]);
  });

  test('keeps collection atomic on sheet removal or reordering', () => {
    for (const local of [[second], [second, first]]) {
      const result = worksheet([first, second], local, [sheet('one', 'remote'), second]);
      assertDeepEqual(result.conflicts[0].paths, [['sheets']]);
    }
  });

  test('reserves the highest allocated ID when either valid version of a sheet collection is chosen', () => {
    const base = new WorksheetModel().toJSON();
    const local = WorksheetModel.fromJSON(base);
    local.addSheet({ name: 'Local sheet' });
    const remote = WorksheetModel.fromJSON(base);
    remote.addSheet({ name: 'First stored sheet' });
    const retired = remote.addSheet({ name: 'Second stored sheet' });
    const input = { moduleId: 'worksheet', Model: WorksheetModel, base, local: local.toJSON(), remote: remote.toJSON() };
    const conflicts = mergeContent(input).conflicts;
    const selected = mergeContent({ ...input, choices: new Map(conflicts.map(unit => [unit.id, 'local'])) });
    assertEqual(selected.valid, true);
    assertDeepEqual(selected.value.sheets, local.toJSON().sheets);
    assertEqual(selected.value.sheetCounter, remote.sheetCounter);
    assertDeepEqual(conflicts.map(unit => unit.paths), [[['sheets']]]);
    const merged = WorksheetModel.fromJSON(selected.value);
    assertEqual(merged.addSheet({ name: 'After merge' }) === retired, false);
  });

  test('reserves sheet IDs retained by legacy migration beyond its recorded counter', () => {
    const migrated = WorksheetModel.fromJSON({
      sheets: [{ id: 'sheet_1', name: 'First', state: null }, { id: 'sheet_3', name: 'Legacy', state: null }],
      activeSheetId: 'sheet_1', sheetCounter: 2,
    });
    assertEqual(migrated.sheetCounter, 2);
    assertDeepEqual(migrated.sheets.map(sheet => sheet.id), ['sheet_1', 'sheet_3']);
    const base = migrated.toJSON();
    const local = WorksheetModel.fromJSON(base);
    local.removeSheet({ id: 'sheet_3' });
    const remote = WorksheetModel.fromJSON(base);
    remote.renameSheet({ id: 'sheet_1', name: 'Stored name' });
    const input = { moduleId: 'worksheet', Model: WorksheetModel, base, local: local.toJSON(), remote: remote.toJSON() };
    const conflicts = mergeContent(input).conflicts;
    const selected = mergeContent({ ...input, choices: new Map(conflicts.map(unit => [unit.id, 'local'])) });
    assertEqual(selected.valid, true);
    assertEqual(selected.value.sheetCounter, 3);
    const merged = WorksheetModel.fromJSON(selected.value);
    assertEqual(merged.addSheet({ name: 'After merge' }), 'sheet_4');
  });

  test('keeps legacy collections with missing, empty or duplicate IDs atomic', () => {
    for (const id of [undefined, '', 'two']) {
      const result = worksheet([sheet(id, 'A'), second], [sheet(id, 'local'), second], [sheet(id, 'A'), sheet('two', 'remote')]);
      assertDeepEqual(result.conflicts[0].paths, [['sheets']]);
    }
  });
});

const RangeModel = defineModel({
  fields: { lower: number({ default: 0 }), upper: number({ default: 10 }), title: text() },
  invariants: { range: { fields: ['upper', 'lower'], test: m => m.lower <= m.upper } },
});

suite('project content validation', () => {
  test('reports a grouped invariant with stable ID and applies either group choice', () => {
    const base = new RangeModel().toJSON();
    const local = { ...base, lower: 8, title: 'local title' };
    const remote = { ...base, upper: 4 };
    const input = { moduleId: 'fixture', Model: RangeModel, base, local, remote };
    const result = mergeContent(input);
    assertEqual(result.valid, false);
    assertEqual(result.conflicts.length, 1);
    const [conflict] = result.conflicts;
    assertEqual(conflict.invariant, 'range');
    assertEqual(conflict.error.invariant, 'range');
    assertDeepEqual(conflict.paths, [['lower'], ['upper']]);
    assertEqual(conflict.id, JSON.stringify([[['lower'], ['upper']], 'range']));
    assertDeepEqual(conflict.local, { lower: 8, upper: 10 });
    assertEqual(result.value.lower, 0);
    for (const [choice, lower, upper] of [['local', 8, 10], ['remote', 0, 4]]) {
      const resolved = mergeContent({ ...input, choices: new Map([[conflict.id, choice]]) });
      assertEqual(resolved.valid, true);
      assertEqual(resolved.conflicts[0].choice, choice);
      assertEqual(resolved.value.lower, lower);
      assertEqual(resolved.value.upper, upper);
      assertEqual(resolved.value.title, 'local title');
    }
  });

  test('absorbs conflicts on invariant fields and retains unrelated conflict identities', () => {
    const base = new RangeModel().toJSON();
    const local = { ...base, lower: 8, upper: 9, title: 'L' };
    const remote = { ...base, upper: 4, title: 'R' };
    const result = mergeContent({ moduleId: 'fixture', Model: RangeModel, base, local, remote });
    assertDeepEqual(result.conflicts.map(c => c.paths), [[['title']], [['lower'], ['upper']]]);
    assertEqual(result.conflicts[1].invariant, 'range');
  });

  test('revalidates choices and joins newly violated invariants that share a field', () => {
    const Model = defineModel({
      fields: { a: number(), b: number({ default: 10 }), c: number({ default: 20 }) },
      invariants: {
        first: { fields: ['a', 'b'], test: m => m.a <= m.b },
        second: { fields: ['b', 'c'], test: m => m.b <= m.c },
      },
    });
    const base = new Model().toJSON();
    const local = { ...base, a: 8, b: 8, c: 8 };
    const remote = { ...base, b: 4, c: 5 };
    const choices = new Map();
    const input = { moduleId: 'fixture', Model, base, local, remote, choices };
    const first = mergeContent(input).conflicts.find(conflict => conflict.invariant);
    choices.set(first.id, 'local');
    const expanded = mergeContent(input);
    assertEqual(expanded.valid, false);
    assertDeepEqual(expanded.conflicts.map(c => c.paths), [[['a'], ['b'], ['c']]]);
    choices.set(expanded.conflicts[0].id, 'local');
    const resolved = mergeContent(input);
    assertEqual(resolved.valid, true);
    assertDeepEqual(resolved.value, local);
  });

  test('rejects defaults and conversions and returns the existing field validation error', () => {
    const Model = defineModel({
      fields: { item: object({ name: text({ fill: true }) }), state: oneOf([1, 2]) },
    });
    const base = new Model().toJSON();
    assertDeepEqual(validateCandidate(Model, base), { ok: true });
    assertDeepEqual(validateCandidate(Model, { ...base, item: {} }).paths, [['item']]);
    assertDeepEqual(validateCandidate(Model, { ...base, state: '1' }).paths, [['state']]);
    assertDeepEqual(validateCandidate(Model, { _schema: base._schema }).paths, [['item'], ['state']]);
    const malformed = validateCandidate(Model, { ...base, state: 'invalid' });
    assertEqual(malformed.ok, false);
    assertDeepEqual(malformed.paths, [['state']]);
    assertEqual(malformed.error instanceof Error, true);
  });
});
