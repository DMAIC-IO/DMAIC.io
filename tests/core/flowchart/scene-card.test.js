/**
 * Flowchart scene: the step card as a block.
 */
import { suite, test, assert, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { cardBlock, cardColors, connector, stepNumber, CARD_VARS } from '../../../js/core/flowchart/scene-card.js';

const measure = (/** @type {string} */ s, /** @type {number} */ size) => s.length * size * 0.6;
const colors = cardColors(Object.fromEntries(Object.keys(CARD_VARS).map((k) => [k, `c-${k}`])));
const step = (extra = {}) => ({ title: 'Title', description: '', substeps: [], ...extra });
const card = (/** @type {any} */ s, extra = {}) => cardBlock(s, { number: '01', colors, measure, substepsLabel: 'Details', ...extra });
const drawn = (/** @type {any} */ b) => b.draw(100, 200, b.h);
const texts = (/** @type {any[]} */ items) => items.filter((it) => it.kind === 'text').map((it) => it.text);
const LONG = 'A rather long sentence that never fits into a single line of a card '.repeat(3).trim();

suite('Flowchart scene — card', () => {
  test('shows number and title; without a title only the number', () => {
    assertDeepEqual(texts(drawn(card(step()))), ['01', 'Title']);
    assertDeepEqual(texts(drawn(card(step({ title: '' })))), ['01']);
  });

  test('grows with title, description and each substep', () => {
    const sub = (/** @type {number} */ n) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, title: `S${i}` }));
    const h = (/** @type {any} */ e) => card(step(e)).h;
    assert(h({ title: LONG }) > h({}), 'title');
    assert(h({ description: 'x' }) > h({}), 'description');
    assert(h({ description: LONG }) > h({ description: 'x' }), 'long description');
    assert(h({ substeps: sub(1) }) > h({}), 'one substep');
    assert(h({ substeps: sub(2) }) > h({ substeps: sub(1) }), 'two substeps');
  });

  test('nothing is cut off and every text stays inside the card', () => {
    const word = 'x'.repeat(120);
    const b = card(step({ title: LONG, description: `${LONG} ${word}`, substeps: [{ id: 'a', title: LONG }] }),
      { badge: { text: 'VA', color: '#1', bg: '#2' } });
    const items = drawn(b);
    items.filter((/** @type {any} */ it) => it.kind === 'text').forEach((/** @type {any} */ it) => {
      const w = measure(it.text, it.size);
      const left = it.align === 'center' ? it.x - w / 2 : it.x;
      assert(left >= 100 && left + w <= 100 + b.w, `"${it.text}" leaves the card sideways`);
      assert(it.y - it.size / 2 >= 200 && it.y + it.size / 2 <= 200 + b.h, `"${it.text}" leaves the card vertically`);
    });
    const all = texts(items).join(' ');
    assert(!all.includes('…'), 'cut off');
    assertEqual(all.split('sentence').length - 1, 9);
    assert(texts(items).join('').includes(word), 'long word complete');
  });

  test('substeps carry label, count and numbers; without substeps there is no bar', () => {
    const items = drawn(card(step({ substeps: [{ id: 'a', title: 'X' }, { id: 'b', title: '' }] }), { number: '03' }));
    assertDeepEqual(texts(items), ['03', 'Title', 'Details (2)', '3.1', 'X', '3.2']);
    assert(!texts(drawn(card(step()))).some((s) => s.startsWith('Details')), 'no bar');
  });

  test('stripe and badge take the given colours', () => {
    const items = drawn(card(step(), { stripe: '#abc', badge: { text: 'VA', color: '#1', bg: '#2' } }));
    assert(items.some((/** @type {any} */ it) => it.role === 'stripe' && it.stroke === '#abc'), 'stripe');
    assert(items.some((/** @type {any} */ it) => it.text === 'VA' && it.fill === '#1'), 'badge');
  });

  test('a stretched card fills the given height', () => {
    const surface = card(step()).draw(0, 0, 300).find((/** @type {any} */ it) => it.role === 'card');
    assertEqual(surface?.h, 300);
  });

  test('missing colours fall back to the light theme', () => {
    assertEqual(cardColors({}).bgPrimary, '#ffffff');
    assertEqual(cardColors({ bgPrimary: '' }).bgPrimary, '#ffffff');
    assertEqual(cardColors({ bgPrimary: '#123' }).bgPrimary, '#123');
  });

  test('the connector points along the flow', () => {
    assertEqual(connector(0, 0, colors)[0].text, '»');
    assertEqual(connector(0, 0, colors, true)[0].text, '«');
  });

  test('step numbers have two digits', () => assertDeepEqual([0, 9, 99].map(stepNumber), ['01', '10', '100']));
});
