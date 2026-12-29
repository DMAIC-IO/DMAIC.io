/**
 * Risk register: the shared stack of the hand-overs (viewmodel/targets.js).
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { readEntries, send } from '../../../js/modules/risk-register/viewmodel/targets.js';

const TEXTS = { failed: 'failed text', notSaved: 'not saved text' };

/** Message of the rejection, without the console warning. @param {() => Promise<any>} run @returns {Promise<string|null>} */
async function messageOf(run) {
  const { warn } = console;
  console.warn = () => {};
  try {
    await run();
    return null;
  } catch (err) {
    return err.message;
  } finally { console.warn = warn; }
}

/** @param {any} answer */
const answering = (answer) => ({
  list: () => [{ instanceId: 't1' }],
  interact: async () => { if (answer instanceof Error) throw answer; return answer; },
});

suite('Risk register — stacks to other modules', () => {
  test('a carried out stack gives its results', async () => {
    assertDeepEqual(await send(answering({ ok: true, results: [1] }), [], 'x', TEXTS), [1]);
  });

  test('only saving failed: a message of its own, not "nothing was changed"', async () => {
    const res = { ok: false, error: 'flush_failed', results: [1] };
    assertEqual(await messageOf(() => send(answering(res), [], 'x', TEXTS)), 'not saved text');
  });

  test('a rejected or throwing stack stays a failure', async () => {
    assertEqual(await messageOf(() => send(answering({ ok: false, error: 'unknown_instance' }), [], 'x', TEXTS)), 'failed text');
    assertEqual(await messageOf(() => send(answering(new Error('boom')), [], 'x', TEXTS)), 'failed text');
  });

  test('reading changes nothing: it never reports a hand-over that was not saved', async () => {
    const res = { ok: false, error: 'flush_failed', results: [] };
    assertEqual(await messageOf(() => readEntries(answering(res), 'todo', 'items', 'x', TEXTS)), 'failed text');
  });
});
