/**
 * core/detached-history.js: undo steps of writes into an instance that is not
 * open, tied to the saved state they lead back from.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import {
  beginDetachedGroup, detachedGroupStarted, endDetachedGroup, rememberDetachedState, rememberDetachedWrite, startsFrom,
  takeDetachedStates, takeDetachedSteps,
} from '../../js/core/detached-history.js';

const cmd = (n) => ({ type: 'c', n });

suite('detached history', () => {
  test('steps oldest first; within a step the inverses run backwards', () => {
    const [a, b, c] = [{}, {}, {}];
    rememberDetachedWrite('i', a, b, [cmd(1), cmd(2)]);
    rememberDetachedWrite('i', b, c, [cmd(3)]);
    assertDeepEqual(takeDetachedSteps(c)?.undo, [[cmd(2), cmd(1)], [cmd(3)]]);
  });

  test('the steps are handed out once', () => {
    const [a, b] = [{}, {}];
    rememberDetachedWrite('i', a, b, [cmd(1)]);
    assertTrue(takeDetachedSteps(b) !== null);
    assertEqual(takeDetachedSteps(b), null);
  });

  test('startsFrom: only the state the first step started from', () => {
    const [a, b, c] = [{}, {}, {}];
    rememberDetachedWrite('i', a, b, [cmd(1)]);
    rememberDetachedWrite('i', b, c, [cmd(2)]);
    const chain = takeDetachedSteps(c);
    assertTrue(startsFrom(chain, a));
    assertEqual(startsFrom(chain, b), false);
    assertEqual(startsFrom(chain, {}), false);
    assertEqual(startsFrom(null, a), false);
  });

  test('a write without inverses for its content breaks the chain', () => {
    const [a, b, c, d] = [{}, {}, {}, {}];
    rememberDetachedWrite('i', a, b, [cmd(1)]);
    rememberDetachedWrite('i', b, c, null);
    rememberDetachedWrite('i', c, d, [cmd(3)]);
    const chain = takeDetachedSteps(d);
    assertDeepEqual(chain?.undo, [[cmd(3)]]);
    assertEqual(startsFrom(chain, a), false);
  });

  test('a write that changes no content adds no step and keeps the chain', () => {
    const [a, b, c] = [{}, {}, {}];
    rememberDetachedWrite('i', a, b, [cmd(1)]);
    rememberDetachedWrite('i', b, c, []);
    const chain = takeDetachedSteps(c);
    assertDeepEqual(chain?.undo, [[cmd(1)]]);
    assertTrue(startsFrom(chain, a));
  });

  test('an open group is one step and leaves the steps before it and other instances alone', () => {
    const [a, b, c, d, x, y, z] = [{}, {}, {}, {}, {}, {}, {}];
    rememberDetachedWrite('i', a, b, [cmd(1)]);
    beginDetachedGroup('i');
    assertEqual(detachedGroupStarted('i'), false);
    rememberDetachedWrite('i', b, c, [cmd(2)]);
    assertTrue(detachedGroupStarted('i'));
    rememberDetachedWrite('j', x, y, [cmd(7)]);
    rememberDetachedWrite('i', c, d, [cmd(3)]);
    rememberDetachedWrite('j', y, z, [cmd(8)]);
    endDetachedGroup('i');
    assertEqual(detachedGroupStarted('i'), false);
    assertDeepEqual(takeDetachedSteps(d)?.undo, [[cmd(1)], [cmd(3), cmd(2)]]);
    assertDeepEqual(takeDetachedSteps(z)?.undo, [[cmd(7)], [cmd(8)]]);
  });

  test('as many steps as the history of an open instance: 50', () => {
    let state = {};
    for (let n = 1; n <= 52; n++) { const next = {}; rememberDetachedWrite('i', state, next, [cmd(n)]); state = next; }
    const undo = takeDetachedSteps(state)?.undo ?? [];
    assertEqual(undo.length, 50);
    assertDeepEqual([undo[0], undo[49]], [[cmd(3)], [cmd(52)]]);
  });

  test('the first write into an instance without a saved state is a step', () => {
    const a = {};
    rememberDetachedWrite('i', null, a, [cmd(1)]);
    assertDeepEqual(takeDetachedSteps(a)?.undo, [[cmd(1)]]);
    assertEqual(takeDetachedSteps(null), null);
  });

  test('snapshot history: the states each step started from, handed out once', () => {
    const [a, b, c] = [{}, {}, {}];
    rememberDetachedState('i', a, b);
    rememberDetachedState('i', b, c);
    const chain = takeDetachedStates(c);
    assertTrue(chain?.states[0] === a && chain.states[1] === b && chain.states.length === 2);
    assertTrue(startsFrom(chain, a));
    assertEqual(startsFrom(chain, b), false);
    assertEqual(takeDetachedStates(c), null);
  });

  test('snapshot history: a group is one step, a write without a saved state before it none', () => {
    const [a, b, c, d] = [{}, {}, {}, {}];
    rememberDetachedState('i', null, a);
    assertEqual(takeDetachedStates(a), null);
    rememberDetachedState('i', a, b);
    beginDetachedGroup('i');
    try {
      rememberDetachedState('i', b, c);
      rememberDetachedState('i', c, d);
      const states = takeDetachedStates(d)?.states ?? [];
      assertTrue(states.length === 2 && states[0] === a && states[1] === b);
    } finally { endDetachedGroup('i'); }
  });

  test('snapshot history: at most 50 states are kept', () => {
    let state = {};
    for (let i = 0; i < 60; i++) { const next = {}; rememberDetachedState('i', state, next); state = next; }
    assertEqual(takeDetachedStates(state)?.states.length, 50);
  });
});
