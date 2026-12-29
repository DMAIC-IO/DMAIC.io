/**
 * Tests for core/instance-handoff.js — filling an instance of another module,
 * or adding one in the phase of the calling instance.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../test-utils.js';
import { fillInstance, findInOwnPhase, findOwnPhase } from '../../js/core/instance-handoff.js';

const TEXTS = { failed: 'nothing written', notSaved: 'not saved' };

/** Services of an instance `me` in the phase `analyze`; `answer` is what the stack returns. */
function services(answer, phases = { analyze: [{ instanceId: 'me', moduleId: 'chart-suggestion' }] }) {
  const sent = [];
  return {
    sent,
    instanceId: 'me',
    stateManager: { get: (path) => (path === 'phases' ? phases : phases[path.slice(7)]) },
    instances: { interact: async (...args) => { sent.push(args); return answer(); } },
  };
}

async function failure(run) {
  const { warn } = console;
  console.warn = () => {};
  try { await run(); return null; } catch (err) { return err.message; } finally { console.warn = warn; }
}

suite('instance-handoff', () => {
  test('without an instance: one quiet stack adds it in the own phase and sets the values', async () => {
    const s = services(() => ({ ok: true, results: [{ ok: true, result: { instanceId: 'new' } }, { ok: true }] }));
    const out = await fillInstance(s, { moduleId: 'histogram', values: { datasets: [] } }, TEXTS);
    assertDeepEqual(out, { instanceId: 'new', moduleId: 'histogram' });
    assertDeepEqual(s.sent, [[[
      { op: 'module.add', id: 'target', module: 'histogram', phase: 'analyze' },
      { op: 'instance.set', module: 'histogram', instance: { $from: 'target', path: 'instanceId' }, values: { datasets: [] } },
    ], { quiet: true }]]);
  });

  test('with an instance: only its values are set', async () => {
    const s = services(() => ({ ok: true, results: [{ ok: true, result: {} }] }));
    const out = await fillInstance(s, { moduleId: 'chart-suggestion', instanceId: 'cs-1', values: { columns: [] } }, TEXTS);
    assertDeepEqual(out, { instanceId: 'cs-1', moduleId: 'chart-suggestion' });
    assertDeepEqual(s.sent[0][0], [{ op: 'instance.set', module: 'chart-suggestion', instance: 'cs-1', values: { columns: [] } }]);
  });

  test('a refused stack, a thrown error and a project that cannot be saved say what happened', async () => {
    const run = (answer) => failure(() => fillInstance(services(answer), { moduleId: 'histogram', values: {} }, TEXTS));
    assertEqual(await run(() => ({ ok: false, results: [{ ok: true, result: { instanceId: 'new' } }, { ok: false }], rolledBack: true })), 'nothing written');
    assertEqual(await run(() => { throw new Error('gone'); }), 'nothing written');
    assertEqual(await run(() => ({ ok: false, error: 'flush_failed', results: [{ ok: true, result: { instanceId: 'new' } }] })), 'not saved');
  });

  test('an instance of a module is found in the own phase only', () => {
    const s = services(() => null);
    s.instances.list = ({ modules }) => [
      { instanceId: 'far', moduleId: 'histogram', phase: 'measure' },
      { instanceId: 'near', moduleId: 'histogram', phase: 'analyze' },
      { instanceId: 'other', moduleId: 'pareto', phase: 'measure' },
    ].filter((i) => modules.includes(i.moduleId));
    assertEqual(findInOwnPhase(s, 'histogram'), 'near');
    assertEqual(findInOwnPhase(s, 'pareto'), null);
  });

  test('a caller that is in no phase belongs to data', () => {
    assertEqual(findOwnPhase(services(() => null).stateManager, 'other'), 'data');
  });
});
