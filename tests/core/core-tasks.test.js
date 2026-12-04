/**
 * Core tasks (core/core-tasks.js): async tasks the core declares and starts, outside any module.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue, assertThrows } from '../test-utils.js';
import { asyncTask } from '../../js/core/async-task.js';
import { createCoreTasks } from '../../js/core/core-tasks.js';
import { CORE_TASK_NAMES } from '../../js/core/core-task-names.js';
import { createReactivity } from './fake-reactivity.js';

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

function setup(defs, extra = {}) {
  const rx = createReactivity();
  const notified = [];
  const host = createCoreTasks({ defs, reactive: rx.reactive, reactivity: rx, notify: (m) => notified.push(m), errorText: () => 'failed', ...extra });
  return { host, notified, rx };
}

suite('core-tasks', () => {
  test('start runs the task with plain args and resolves done', async () => {
    const { host } = setup({ t: asyncTask({ run: (args) => args.n * 2 }) });
    const out = await host.start('t', { n: 2 });
    assertDeepEqual(out, { status: 'done', value: 4 });
    assertEqual(host.status('t').running, false);
    assertEqual(host.status('t').value, 4);
  });

  test('args are a plain copy', async () => {
    let seen = null;
    const { host } = setup({ t: asyncTask({ run: (args) => { seen = args; return null; } }) });
    const given = { a: { b: 1 } };
    await host.start('t', given);
    assertTrue(seen !== given);
    assertDeepEqual(seen, { a: { b: 1 } });
  });

  test('second start while running is rejected', async () => {
    const gate = deferred();
    const { host } = setup({ t: asyncTask({ run: () => gate.promise }) });
    const first = host.start('t', {});
    const second = await host.start('t', {});
    assertEqual(second.status, 'rejected');
    assertEqual(host.status('t').running, true);
    gate.resolve(1);
    assertEqual((await first).status, 'done');
    assertEqual(host.status('t').running, false);
  });

  test('cancel aborts and resolves cancelled', async () => {
    const { host } = setup({
      t: asyncTask({
        run: (_a, { signal }) => new Promise((_r, reject) => {
          signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }),
      }),
    });
    const out = host.start('t', {});
    assertEqual(host.status('t').running, true);
    host.cancel('t');
    assertDeepEqual(await out, { status: 'cancelled' });
    assertEqual(host.status('t').running, false);
  });

  test('failure notifies once', async () => {
    const { host, notified } = setup({ t: asyncTask({ run: () => { throw new Error('boom'); } }) });
    const out = await host.start('t', {});
    assertEqual(out.status, 'failed');
    assertDeepEqual(notified, ['failed']);
  });

  test('unknown name throws', () => {
    const { host } = setup({ t: asyncTask({ run: () => null }) });
    assertThrows(() => host.start('nope', {}), /allowed: t/);
    assertThrows(() => host.status('nope'), /allowed: t/);
  });

  test('defs keys must equal CORE_TASK_NAMES when strict', () => {
    assertThrows(
      () => setup({ other: asyncTask({ run: () => null }) }, { names: CORE_TASK_NAMES }),
      /core task names mismatch/,
    );
    const ok = Object.fromEntries(CORE_TASK_NAMES.map((n) => [n, asyncTask({ run: () => null })]));
    setup(ok, { names: CORE_TASK_NAMES });
  });

  test('status is reactive', async () => {
    const gate = deferred();
    const { host, rx } = setup({ t: asyncTask({ run: () => gate.promise }) });
    const seen = [];
    rx.effect(() => { seen.push(host.status('t').running); });
    const out = host.start('t', {});
    await Promise.resolve();
    gate.resolve(null);
    await out;
    await new Promise((r) => setTimeout(r, 0));
    assertDeepEqual(seen, [false, true, false]);
  });
});
