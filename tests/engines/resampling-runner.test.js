/**
 * D.Mike — Resampling runners, inline and web worker: contract, specifics, and
 * the numbers of release 2.14.0. The worker is a stand-in that
 * answers like the real one (structured clone, own macrotask); the real one
 * runs in tests/modules/resampling.spec.js (E2E).
 */

import { suite, test, assertEqual, assertTrue, assertDeepEqual, assertDeepClose } from '../test-utils.js';
import { defineRunnerContract } from './resampling-runner-contract.js';
import { digest } from '../helpers/float-digest.js';
import { createInlineRunner, createWorkerRunner } from '../../js/engines/resampling-runner.js';
import { runJobSync } from '../../js/engines/resampling-engine.js';
import { serveJob } from '../../js/engines/resampling-worker.js';

const RELEASED = await (await fetch(new URL('../fixtures/resampling/results-2.14.0.json', import.meta.url))).json();

/** Stand-in for a Worker around serveJob(). */
class FakeWorker extends EventTarget {
  terminated = 0;
  postMessage(request) {
    const data = structuredClone(request);
    setTimeout(() => {
      serveJob(data, (message, transfer = []) => {
        const event = new MessageEvent('message', { data: structuredClone(message, { transfer }) });
        setTimeout(() => { if (!this.terminated) this.dispatchEvent(event); }, 0);
      });
    }, 0);
  }
  terminate() { this.terminated++; }
}
/** A worker whose script does not load. */
class BrokenWorker extends FakeWorker {
  postMessage() { setTimeout(() => this.dispatchEvent(new Event('error', { cancelable: true })), 0); }
}
/** Run `fn` without the warnings it is expected to give; returns their number. */
async function quietly(fn) {
  const original = console.warn;
  let warnings = 0;
  console.warn = () => { warnings++; };
  try { await fn(); } finally { console.warn = original; }
  return warnings;
}

defineRunnerContract('inline', (chunkSize) => createInlineRunner({ chunkSize }));
defineRunnerContract('web worker', (chunkSize) => createWorkerRunner({ openWorker: () => new FakeWorker(), chunkSize }));
defineRunnerContract('web worker, computing inline', (chunkSize) => createWorkerRunner({ openWorker: () => null, chunkSize }));

const digests = (r) => ({ replicates: digest(r.replicates), distribution: digest(r.test?.distribution) });

/**
 * What is compared bit by bit and what is not: Math.log and Math.exp give other
 * last bits in Chromium 151 than in 149, on the same machine (measured
 * 2026-12-26). BCa limits go through both (normal quantile), so they are
 * compared with assertDeepClose (relative 1e-12). Replicates, estimate, standard
 * error, bias and p-values do not and stay exact.
 *
 * Math.log may round the last bit differently in another JS engine (Node 22 and
 * Chromium do), so the permutation distribution of a ratio, a difference of
 * logs, is compared with the engine on the page; its p-value with 2.14.0.
 */
const usesLog = (job) => job.kind.startsWith('permutation') && job.options.contrast === 'ratio';

suite('resampling runners — the numbers of release 2.14.0', () => {
  const runners = { inline: createInlineRunner(), 'web worker': createWorkerRunner({ openWorker: () => new FakeWorker() }) };
  for (const [name, runner] of Object.entries(runners)) {
    for (const c of RELEASED.cases) {
      test(`${name}: ${c.id}`, async () => {
        const results = [];
        for (const job of c.jobs) results.push(await runner.run(job));
        assertDeepEqual(results.map(digests), c.jobs.map((job, i) => (usesLog(job) ? digests(runJobSync(job)) : c.digests[i])));
        const { boot, perm, k } = c.summary;
        if (boot) {
          assertDeepEqual([results[0].estimate, results[0].se, results[0].bias], [boot.estimate, boot.se, boot.bias]);
          assertDeepClose(results[0].ci.bca, boot.ci.bca);
        }
        if (perm) assertEqual(results[1].test.pValue, perm.pValue);
        if (k) {
          assertDeepEqual(results[0].posthoc.map((h) => h.pHolm), k.posthoc.map((h) => h.pHolm));
          assertDeepClose(results[0].posthoc.map((h) => h.ci.bca), k.posthoc.map((h) => h.ci.bca));
        }
      });
    }
  }
});

suite('resampling-runner — web worker specifics', () => {
  const job = {
    kind: 'bootstrapOne', data: { x: [1, 2, 3, 4, 5, 6] }, statistic: { id: 'mean' },
    options: { B: 1000, seed: 1, confidence: 0.95 },
  };
  const opened = (Class = FakeWorker) => {
    const workers = [];
    return { workers, runner: createWorkerRunner({ openWorker: () => { workers.push(new Class()); return workers.at(-1); } }) };
  };

  test('one worker per job, ended afterwards, also on an error and on abort', async () => {
    const { workers, runner } = opened();
    await runner.run(job);
    await runner.run({ ...job, data: { x: [1] } }).catch(() => {});
    const controller = new AbortController();
    const pending = runner.run(job, { signal: controller.signal }).catch((err) => err.name);
    controller.abort();
    // Settles at once: nobody waits for the worker.
    assertEqual(await pending, 'AbortError');
    assertDeepEqual(workers.map((w) => w.terminated), [1, 1, 1]);
  });

  test('reactive inputs can be posted', async () => {
    const reactive = (v) => (v && typeof v === 'object'
      ? new Proxy(v, { get: (o, k) => (typeof k === 'string' && Object.hasOwn(o, k) && k !== 'length' ? reactive(o[k]) : Reflect.get(o, k)) }) : v);
    const r = await opened().runner.run(reactive(job));
    assertEqual(digest(r.replicates), digest((await createInlineRunner().run(job)).replicates));
  });

  test('a worker that does not load or cannot be opened: the job runs inline', async () => {
    const expected = digest((await createInlineRunner().run(job)).replicates);
    const { workers, runner } = opened(BrokenWorker);
    let result;
    assertEqual(await quietly(async () => { result = await runner.run(job); }), 1);
    assertEqual(digest(result.replicates), expected);
    assertEqual(workers[0].terminated, 1);
    const refused = createWorkerRunner({ openWorker: () => { throw new TypeError('blocked'); } });
    assertEqual(await quietly(async () => { result = await refused.run(job); }), 1);
    assertEqual(digest(result.replicates), expected);
  });

  test('a worker that fails after its first answer rejects', async () => {
    class Dying extends FakeWorker {
      postMessage() {
        this.dispatchEvent(new MessageEvent('message', { data: { type: 'progress', done: 1, total: 2 } }));
        this.dispatchEvent(new Event('error', { cancelable: true }));
      }
    }
    const err = await opened(Dying).runner.run(job).catch((e) => e);
    assertTrue(err instanceof Error && /failed/.test(err.message));
  });
});

suite('resampling-runner — inline specifics', () => {
  const job = {
    kind: 'bootstrapOne', data: { x: [1, 2, 3, 4, 5, 6] }, statistic: { id: 'mean' },
    options: { B: 1000, seed: 1, confidence: 0.95 },
  };
  test('yields to the event loop once per progress tick', async () => {
    let yields = 0;
    let ticks = 0;
    const runner = createInlineRunner({ chunkSize: 250, yieldToEventLoop: async () => { yields++; } });
    await runner.run(job, { onProgress: () => { ticks++; } });
    assertEqual(ticks, 4);
    assertEqual(yields, 4);
  });
  test('default chunk size is 500', async () => {
    const done = [];
    await createInlineRunner().run(job, { onProgress: (d) => done.push(d) });
    assertEqual(done.join(','), '500,1000');
  });
  test('works without options', async () => {
    const r = await createInlineRunner().run(job);
    assertEqual(r.replicates.length, 1000);
    assertTrue(Number.isFinite(r.estimate));
  });
});
