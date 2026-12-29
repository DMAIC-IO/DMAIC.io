/** Brainwriting: the running timer reports its end, wherever the user is. */
import { suite, test, assertDeepEqual, assertEqual } from '../../test-utils.js';
import { defineModel, number } from '../../../js/core/model.js';
import { ROUND_MS } from '../../../js/modules/brainwriting/domain/timer.js';
import { timerView } from '../../../js/modules/brainwriting/viewmodel/timer.js';
import { UiState } from '../../../js/modules/brainwriting/viewmodel/state.js';
import { mountWorkspace, flush } from '../../ui/workspace-harness.js';

const ids = ['bw-timer-a', 'bw-timer-b'];
const open = () => mountWorkspace({
  modules: { round: { Model: class extends defineModel({ fields: { n: number({ default: 0 }) } }) {}, State: UiState, view: timerView } },
  phases: { define: ids.map((id) => `round:${id}`) },
});

/** Run `fn` with the clock put forward by `ms`. */
async function later(ms, fn) {
  const real = Date.now;
  Date.now = () => real() + ms;
  try { return await fn(); } finally { Date.now = real; }
}

suite('Brainwriting — timer and the tabs', () => {
  test('the end is announced while another tab is open, then the view goes', async () => {
    const w = await open();
    w.vm(ids[0]).toggleTimer();
    await w.tab(ids[1]);
    assertDeepEqual(w.shown(), [ids[1]]);
    await later(ROUND_MS, () => new Promise((r) => { setTimeout(r, 600); }));
    await flush();
    assertEqual(w.notes.length, 1);
    assertDeepEqual(w.attached(), [ids[1]]);
    await w.tab(ids[0]);
    assertDeepEqual([w.vm(ids[0]).timerText, w.notes.length], ['0:00', 1]);
    w.vm(ids[0]).resetTimer();
    await w.remove();
  });

  test('a view built after the end announces it once', async () => {
    const w = await open();
    w.vm(ids[0]).toggleTimer();
    await later(ROUND_MS, async () => { w.ws.getInstance(ids[0]).onLanguageChange(); });
    await flush();
    assertEqual(w.notes.length, 1);
    w.ws.getInstance(ids[0]).onLanguageChange();
    await flush();
    assertEqual(w.notes.length, 1);
    w.vm(ids[0]).resetTimer();
    await w.remove();
  });
});
