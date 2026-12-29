/**
 * Gates der asynchronen Abläufe (tools/build/async-task-gates.mjs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bindingChecks } from './widget-gates.mjs';
import { readViewmodelAsyncTasks, checkAsyncTaskRefs, asyncTaskHelpKeys, checkAsyncTaskDecls, checkAsyncTasksRef, asyncTaskAnchors } from './async-task-gates.mjs';

const CORE = ['..', '..', '..', 'core'].join('/');
const VM = `
import { asyncTask } from '${CORE}/async-task.js';
import { number } from '${CORE}/model.js';
export default createModule({
  asyncTasks: {
    compute: asyncTask({ params: { n: number() }, blocked() { return null; }, async run() {} }),
    preview: asyncTask({ auto: true, async run() {} }),
  },
});`;
const TASKS = readViewmodelAsyncTasks(VM);

test('Tasks statisch aus dem Viewmodel', () => {
  assert.deepEqual(TASKS, { compute: { params: { n: true }, auto: false }, preview: { params: {}, auto: true } });
});

test('ohne asyncTasks-Block: leer', () => {
  assert.deepEqual(readViewmodelAsyncTasks('export default createModule({ commands: {} });'), {});
});

test('asyncTasks as an identifier: resolved in the file or through the relative import', () => {
  const dir = mkdtempSync(join(tmpdir(), 'async-tasks-ref-'));
  writeFileSync(join(dir, 'runs.js'), "export const runs = {\n  send: asyncTask({ params: { id: number() }, async run() {} }),\n  sum: asyncTask({ auto: true, async run() {} }),\n};\n");
  const vmFile = join(dir, 'viewmodel.js');
  const want = { send: { params: { id: true }, auto: false }, sum: { params: {}, auto: true } };
  const named = "import { runs } from './runs.js';\nexport default createModule({ asyncTasks: runs });\n";
  const short = "import { runs as asyncTasks } from './runs.js';\nexport default createModule({ asyncTasks });\n";
  const local = 'const own = { go: asyncTask({ async run() {} }) };\nexport default createModule({ asyncTasks: own });\n';
  assert.deepEqual(readViewmodelAsyncTasks(named, vmFile), want);
  assert.deepEqual(readViewmodelAsyncTasks(short, vmFile), want);
  assert.deepEqual(readViewmodelAsyncTasks(local), { go: { params: {}, auto: false } });
  assert.deepEqual(readViewmodelAsyncTasks(named), {});
});

test('asyncTasks with spreads: runs of every spread object, also nested in the imported file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'async-tasks-spread-'));
  mkdirSync(join(dir, 'parts'));
  writeFileSync(join(dir, 'send.js'), 'export const sendTasks = { send: asyncTask({ params: { id: number() }, async run() {} }) };\n');
  writeFileSync(join(dir, 'parts', 'inner.js'), 'export const inner = { sum: asyncTask({ auto: true, async run() {} }) };\n');
  writeFileSync(join(dir, 'parts', 'open.js'), "import { inner } from './inner.js';\nexport const openTasks = { ...inner, open: asyncTask({ async run() {} }) };\n");
  const vm = "import { sendTasks } from './send.js';\nimport { openTasks as more } from './parts/open.js';\nexport default createModule({ asyncTasks: { ...sendTasks, ...more, own: asyncTask({ async run() {} }) } });\n";
  assert.deepEqual(readViewmodelAsyncTasks(vm, join(dir, 'viewmodel.js')), {
    send: { params: { id: true }, auto: false },
    sum: { params: {}, auto: true },
    open: { params: {}, auto: false },
    own: { params: {}, auto: false },
  });
});

test('checkAsyncTasksRef: a spread that cannot be resolved is reported, the others are kept', () => {
  const base = mkdtempSync(join(tmpdir(), 'async-tasks-spread-gate-'));
  mkdirSync(join(base, 'viewmodel'));
  writeFileSync(join(base, 'viewmodel', 'runs.js'), 'export const runs = { go: asyncTask({ async run() {} }) };\n');
  const text = (tasks) => `import { runs } from './runs.js';\nimport { gone } from './gone.js';\nexport default createModule({ asyncTasks: ${tasks} });\n`;
  const check = (tasks) => checkAsyncTasksRef([{ path: 'viewmodel/viewmodel.js', text: text(tasks) }], base);
  const found = (name) => `asyncTask: viewmodel/viewmodel.js: asyncTasks (${name}) nicht auflösbar — Abläufe nicht prüfbar`;
  assert.deepEqual(check('{ ...runs }'), []);
  assert.deepEqual(check('{ ...runs, ...gone, ...make() }'), [found('gone'), found('make()')]);
  assert.deepEqual(Object.keys(readViewmodelAsyncTasks(text('{ ...runs, ...gone }'), join(base, 'viewmodel', 'viewmodel.js'))), ['go']);
});

test('checkAsyncTasksRef: an identifier that cannot be resolved is reported', () => {
  const base = mkdtempSync(join(tmpdir(), 'async-tasks-gate-'));
  mkdirSync(join(base, 'viewmodel'));
  writeFileSync(join(base, 'viewmodel', 'runs.js'), 'export const runs = { go: asyncTask({ async run() {} }) };\n');
  const file = (text) => [{ path: 'viewmodel/viewmodel.js', text }];
  const found = (name) => [`asyncTask: viewmodel/viewmodel.js: asyncTasks (${name}) nicht auflösbar — Abläufe nicht prüfbar`];
  assert.deepEqual(checkAsyncTasksRef(file("import { runs } from './runs.js';\nexport default createModule({ asyncTasks: runs });\n"), base), []);
  assert.deepEqual(checkAsyncTasksRef(file(VM), base), []);
  assert.deepEqual(checkAsyncTasksRef(file("import { runs } from './gone.js';\nexport default createModule({ asyncTasks: runs });\n"), base), found('runs'));
  assert.deepEqual(checkAsyncTasksRef(file('const runs = make();\nexport default createModule({ asyncTasks: runs });\n'), base), found('runs'));
});

test('grün: richtige Elemente im Behälter', () => {
  const files = [{ path: 'resources/view.html', text: '<div x-async-task="compute"><button x-async-task-start data-arg-n="2"></button><button x-async-task-cancel></button><progress x-async-task-progress></progress><p x-async-task-error></p></div><div x-async-task="preview"><p x-async-task-error></p></div>' }];
  assert.deepEqual(checkAsyncTaskRefs(files, TASKS), []);
});

test('grün: verschachtelte Behälter, der innerste gilt', () => {
  const files = [{ path: 'resources/view.html', text: '<div x-async-task="preview"><div x-async-task="compute"><button x-async-task-start></button></div><p x-async-task-error></p></div>' }];
  assert.deepEqual(checkAsyncTaskRefs(files, TASKS), []);
});

test('rot: je Prüfung ein Befund', () => {
  const files = [{ path: 'resources/view.html', text: [
    '<button x-async-task-start></button>',
    '<div x-async-task="ghost"></div>',
    '<div x-async-task="compute"><span x-async-task-start></span><div x-async-task-progress></div><button x-async-task-start data-arg-zz="1"></button></div>',
    '<div x-async-task="preview"><button x-async-task-start></button></div>',
  ].join('') }];
  assert.deepEqual(checkAsyncTaskRefs(files, TASKS), [
    'template: resources/view.html: x-async-task-start: ohne umgebendes x-async-task',
    'template: resources/view.html: x-async-task="ghost": kein Task aus asyncTasks',
    'template: resources/view.html: x-async-task-start: gehört auf <button>, steht auf <span>',
    'template: resources/view.html: x-async-task-progress: gehört auf <progress>, steht auf <div>',
    'template: resources/view.html: data-arg-zz: kein Parameter von compute',
    'template: resources/view.html: x-async-task-start: preview ist ein auto-Task',
  ]);
});

test('Hilfeschlüssel', () => {
  assert.deepEqual(asyncTaskHelpKeys(TASKS), [
    'asyncTasks.compute.help', 'asyncTasks.compute.params.n', 'asyncTasks.compute.cancel.help',
    'asyncTasks.preview.help',
  ]);
});

test('Anker der Vorlage: Start und Abbrechen je Behälter', () => {
  assert.deepEqual(asyncTaskAnchors('<div x-async-task="compute"><button x-async-task-start></button><button x-async-task-cancel></button></div><div x-async-task="preview"><p x-async-task-error></p></div>'), [
    { name: 'compute', start: true, cancel: true },
    { name: 'preview', start: false, cancel: false },
  ]);
});

test('Deklaration grün: auto ohne params und blocked, manuell mit beiden', () => {
  assert.deepEqual(checkAsyncTaskDecls([{ path: 'viewmodel/viewmodel.js', text: VM }]), []);
});

test('Deklaration rot: auto: true mit params oder blocked', () => {
  const text = `
const later = asyncTask({ auto: true, blocked() { return null; }, async run() {} });
export default createModule({ asyncTasks: {
  preview: asyncTask({ auto: true, params: { n: number() }, async run() {} }),
  ok: asyncTask({ auto: true, params: {}, async run() {} }),
} });`;
  assert.deepEqual(checkAsyncTaskDecls([{ path: 'viewmodel/viewmodel.js', text }]), [
    'asyncTask: viewmodel/viewmodel.js: later: invalid blocked with auto: true; allowed: params and blocked only without auto',
    'asyncTask: viewmodel/viewmodel.js: preview: invalid params with auto: true; allowed: params and blocked only without auto',
  ]);
});

test('Prüfdatei: Task-Bindung ohne Widgets; ohne Bindung text null (stale Datei wird gelöscht)', () => {
  const root = mkdtempSync(join(tmpdir(), 'tasks-'));
  const mod = (id, html) => {
    const base = join(root, 'js', 'modules', id);
    mkdirSync(join(base, 'resources'), { recursive: true });
    mkdirSync(join(base, 'viewmodel'), { recursive: true });
    writeFileSync(join(base, 'resources', 'view.html'), html);
    writeFileSync(join(base, 'viewmodel', 'viewmodel.js'), 'export default {};\n');
  };
  mod('a', '<p></p>\n<div x-async-task="compute"></div>');
  mod('b', '<p></p>');
  const a = bindingChecks(root, 'a', new Map());
  assert.equal(a.length, 1);
  assert.match(a[0].text, /export const b0 = tasks\.compute; \/\/ resources\/view\.html:2 x-async-task/);
  assert.deepEqual(bindingChecks(root, 'b', new Map()).map((j) => j.text), [null]);
});
test('grün: Startknopf als eigener Behälter (closest schließt das Element ein)', () => {
  const files = [{ path: 'resources/view.html', text: '<div x-async-task="preview"><button x-async-task="compute" x-async-task-start data-arg-n="2"></button></div>' }];
  assert.deepEqual(checkAsyncTaskRefs(files, TASKS), []);
  assert.deepEqual(asyncTaskAnchors(files[0].text), [
    { name: 'preview', start: false, cancel: false }, { name: 'compute', start: true, cancel: false },
  ]);
});

test('Behälter mit Void-Tag schluckt keine späteren Knöpfe', () => {
  const files = [{ path: 'resources/view.html', text: '<INPUT x-async-task="compute"><button x-async-task-start></button>' }];
  assert.deepEqual(checkAsyncTaskRefs(files, TASKS), ['template: resources/view.html: x-async-task-start: ohne umgebendes x-async-task']);
});

test('Behälter endet an seinem Schluss-Tag in anderer Schreibweise', () => {
  const html = '<div x-async-task="compute"><button x-async-task-start></button></DIV><button x-async-task-cancel></button>';
  assert.deepEqual(asyncTaskAnchors(html), [{ name: 'compute', start: true, cancel: false }]);
});

test('Laufstatus im Template: bekannter Task grün, unbekannter und fremde Eigenschaft rot', () => {
  const tpl = (expr) => [{ path: 'resources/view.html', text: `<p x-show="${expr}"></p>` }];
  assert.deepEqual(checkAsyncTaskRefs(tpl('asyncTasks.compute.running'), TASKS), []);
  assert.deepEqual(checkAsyncTaskRefs(tpl('asyncTasks.compute.progress'), TASKS), []);
  assert.deepEqual(checkAsyncTaskRefs(tpl('asyncTasks.ghost.running'), TASKS), ['template: resources/view.html: asyncTasks.ghost.running: unknown asyncTask ghost']);
  assert.deepEqual(checkAsyncTaskRefs(tpl('asyncTasks.compute.value'), TASKS), ['template: resources/view.html: asyncTasks.compute.value: allowed running, progress, error']);
});
