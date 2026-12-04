/** Tests for the core directive x-roving: one tab stop, arrow keys, Enter/Space. */
import { suite, test, assertEqual, assertTrue, afterEach } from '../test-utils.js';
import Alpine from '../../vendor/alpinejs/csp.js';
import { registerRovingDirective } from '../../js/core/roving.js';

let host = null;
/** @param {string} html */
function mount(html) {
  registerRovingDirective(Alpine);
  if (!Alpine.version) Alpine.start();
  host = document.createElement('div');
  host.innerHTML = `<div x-data>${html}</div>`;
  document.body.append(host);
  Alpine.initTree(host);
  return (id) => host.querySelector(`#${id}`);
}
const press = (key, init = {}) => {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  document.activeElement.dispatchEvent(e);
  return e;
};
const stops = () => [...host.querySelectorAll('[data-roving-item]')].filter((el) => el.tabIndex === 0).map((el) => el.id).join();
const TABLE = `<table x-roving>
  <tr><td><span id="a1" data-roving-item>1</span></td><td><span id="b1" data-roving-item>2</span></td></tr>
  <tr><td>-</td><td><span id="b2" data-roving-item>3</span></td></tr></table>`;

suite('core/roving', () => {
  afterEach(() => {
    if (host) Alpine.destroyTree(host);
    host?.remove();
    host = null;
  });

  test('one tab stop, the item focused last', () => {
    const $ = mount(TABLE);
    assertEqual(stops(), 'a1');
    $('b2').focus();
    assertEqual(stops(), 'b2');
  });

  test('arrow keys follow order and position, and stay at the edge', () => {
    const $ = mount(TABLE);
    $('a1').focus();
    press('ArrowRight');
    assertEqual(document.activeElement.id, 'b1');
    press('ArrowDown');
    assertEqual(document.activeElement.id, 'b2');
    assertEqual(press('ArrowDown').defaultPrevented, false, 'the page may scroll at the edge');
    press('ArrowUp');
    assertEqual(document.activeElement.id, 'b1');
    press('Home');
    assertEqual(document.activeElement.id, 'a1');
    press('ArrowRight', { altKey: true });
    assertEqual(document.activeElement.id, 'a1', 'Alt+arrow belongs to others');
  });

  test('Enter and Space click, once, and only what did not handle the key itself', () => {
    const $ = mount('<ul x-roving><li id="li" data-roving-item>x<input id="in"></li><li><button id="bt" data-roving-item>y</button></li></ul>');
    let n = 0;
    host.addEventListener('click', () => { n++; });
    $('li').focus();
    press('Enter');
    press(' ');
    assertEqual(n, 2);
    $('bt').focus();
    assertEqual(press('Enter').defaultPrevented, false, 'a native button clicks by itself');
    $('in').focus();
    press('Enter');
    assertEqual(n, 2, 'typing inside an item is not a click');
    $('li').addEventListener('keydown', (e) => e.preventDefault(), { once: true });
    $('li').focus();
    press('Enter');
    assertEqual(n, 2);
  });

  test('a removed tab stop passes to the first item', async () => {
    const $ = mount(TABLE);
    $('b2').focus();
    $('b2').remove();
    await Promise.resolve();
    assertEqual(stops(), 'a1');
  });

  test('a nested group keeps its own tab stop', () => {
    const $ = mount('<div x-roving><button id="o1" data-roving-item>1</button><div x-roving><button id="i1" data-roving-item>2</button></div></div>');
    assertEqual(stops(), 'o1,i1');
    $('o1').focus();
    press('ArrowRight');
    assertEqual(document.activeElement.id, 'o1');
  });

  test('radios: the checked one is the tab stop, arrows move the choice and wrap', async () => {
    const $ = mount(`<div x-roving role="radiogroup">
      <button id="r1" role="radio" aria-checked="false" data-roving-item>1</button>
      <button id="r2" role="radio" aria-checked="true" data-roving-item>2</button>
      <button id="r3" role="radio" aria-checked="false" data-roving-item disabled>3</button></div>`);
    const radios = ['r1', 'r2', 'r3'].map($);
    host.addEventListener('click', (e) => radios.forEach((r) => r.setAttribute('aria-checked', String(r === e.target))));
    assertEqual(stops(), 'r2');
    $('r2').focus();
    press('ArrowDown');
    await Promise.resolve();
    assertEqual(document.activeElement.id, 'r1', 'wraps and skips the disabled one');
    assertEqual($('r1').getAttribute('aria-checked'), 'true');
    assertEqual(stops(), 'r1');
    press('ArrowLeft');
    assertEqual(document.activeElement.id, 'r2');
  });

  test('a single radio does not choose itself', () => {
    const $ = mount('<div x-roving><button id="r" role="radio" data-roving-item>1</button></div>');
    let n = 0;
    $('r').addEventListener('click', () => { n++; });
    $('r').focus();
    press('ArrowRight');
    assertEqual(n, 0);
  });

  test('x-roving.menu takes the focus and gives it back', () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    mount('<div x-roving.menu><button id="m1" data-roving-item>1</button></div>');
    assertEqual(document.activeElement.id, 'm1');
    Alpine.destroyTree(host);
    assertTrue(document.activeElement === opener);
    opener.remove();
  });
});
