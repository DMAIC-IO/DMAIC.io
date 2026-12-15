// app/dev/tests/core/uid.test.js
import { suite, test, assertTrue, assertEqual } from '../test-utils.js';
import { uid, uids } from '../../js/core/uid.js';

/**
 * Run `fn` with `crypto.randomUUID` hidden, the way every insecure context
 * sees it: over plain http on a non-localhost host the browser exposes no
 * randomUUID at all (window.isSecureContext === false). An own property on
 * the crypto instance shadows Crypto.prototype's method for the duration.
 */
/**
 * Run `fn` with neither `crypto.randomUUID` nor `crypto.getRandomValues`, the
 * last-resort path (`Math.random`) of an environment without `crypto`.
 */
function withoutCrypto(fn) {
  const had = Object.prototype.hasOwnProperty.call(crypto, 'getRandomValues');
  Object.defineProperty(crypto, 'getRandomValues', { value: undefined, configurable: true, writable: true });
  try { return withoutRandomUUID(fn); } finally {
    if (had) Object.defineProperty(crypto, 'getRandomValues', { value: undefined, configurable: true, writable: true });
    else delete crypto.getRandomValues;
  }
}

function withoutRandomUUID(fn) {
  const had = Object.prototype.hasOwnProperty.call(crypto, 'randomUUID');
  Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true, writable: true });
  try { return fn(); } finally {
    if (had) Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true, writable: true });
    else delete crypto.randomUUID;
  }
}

const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

suite('core/uid', () => {
  test('returns a v4-shaped id in a secure context', () => {
    assertTrue(UUID_SHAPE.test(uid()), `not uuid-shaped: ${uid()}`);
  });

  test('still returns a v4-shaped id without crypto.randomUUID', () => {
    withoutRandomUUID(() => {
      const id = uid();
      assertTrue(UUID_SHAPE.test(id), `not uuid-shaped: ${id}`);
    });
  });

  test('ids are unique, with and without randomUUID', () => {
    const ids = new Set([uid(), uid(), uid()]);
    withoutRandomUUID(() => { ids.add(uid()); ids.add(uid()); ids.add(uid()); });
    assertEqual(ids.size, 6);
  });
});

suite('core/uids — bulk ids', () => {
  test('returns n v4-shaped, distinct ids across several random-byte batches', () => {
    // 65536 bytes per getRandomValues call = 4096 ids; 10000 spans three batches.
    const ids = uids(10000);
    assertEqual(ids.length, 10000);
    const bad = ids.find((id) => !UUID_SHAPE.test(id));
    assertTrue(bad === undefined, `not uuid-shaped: ${bad}`);
    assertEqual(new Set(ids).size, 10000);
  });

  test('sets version 4 and variant 10xx on every id', () => {
    for (const id of uids(4097)) {
      assertEqual(id[14], '4');
      assertTrue('89ab'.includes(id[19]), `variant nibble ${id[19]} in ${id}`);
    }
  });

  test('uses every hex digit at a random position (no constant formatting)', () => {
    const digits = new Set(uids(200).map((id) => id[0]));
    assertEqual(digits.size, 16);
  });

  test('zero ids: an empty array', () => {
    assertEqual(uids(0).length, 0);
  });

  test('works without randomUUID and without crypto at all', () => {
    const plain = withoutRandomUUID(() => uids(50));
    const noCrypto = withoutCrypto(() => uids(50));
    for (const id of [...plain, ...noCrypto]) assertTrue(UUID_SHAPE.test(id), `not uuid-shaped: ${id}`);
    assertEqual(new Set([...plain, ...noCrypto]).size, 100);
  });

  test('does not collide with uid()', () => {
    const ids = new Set(uids(1000));
    for (let i = 0; i < 1000; i++) ids.add(uid());
    assertEqual(ids.size, 2000);
  });
});
