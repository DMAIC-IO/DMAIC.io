/**
 * FMEA: moving an element of the structure. The command `placeElement`
 * (domain/model.js) and the gesture (interaction/move-element.js) on
 * real DOM with pointer and keyboard events.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue, afterEach } from '../../test-utils.js';
import { attachGesture } from '../../../js/core/interaction/attach.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { State } from '../../../js/modules/fmea/domain/model.js';
import { structureRows, levelsAt, placeAt } from '../../../js/modules/fmea/domain/structure.js';
import { moveElementGesture, rowsWithout } from '../../../js/modules/fmea/interaction/move-element.js';

const plain = (v) => JSON.parse(JSON.stringify(v));
/** @param {() => unknown} fn @returns {any} the thrown error, else null */
const thrown = (fn) => { try { fn(); } catch (e) { return e; } return null; };
const EL = (id, parentId = '', functions = []) => ({ id, name: id, parentId, functions });
const FN = (id) => ({ id, text: id, requirement: '' });
const RISK = (over) => ({ id: 'r1', step: '', failureMode: '', effect: '', cause: '', prevention: '', control: '',
  specialChar: '', justification: '', sev: 8, occ: 5, det: 6, actions: [], ...over });
/** line > (mix > (pump, scale), bake); store */
const TREE = [EL('line', '', [FN('fl')]), EL('mix', 'line', [FN('fm')]), EL('pump', 'mix', [FN('fp')]), EL('scale', 'mix'), EL('bake', 'line'), EL('store')];
const load = (over = {}) => State.fromJSON({ _schema: { name: 'fmea', version: '1.1' }, method: 'ap', fmeaType: 'process', risks: [], elements: TREE, scales: {}, collapsed: [], ...over });
/** The tree as indented names. */
const outline = (elements) => structureRows(elements).map((r) => '.'.repeat(r.level) + r.element.id).join(' ');

suite('fmea placeElement: command', () => {
  test('to another parent, in front of a sibling or at the end, with everything below', () => {
    const m = load();
    assertEqual(outline(m.elements), 'line .mix ..pump ..scale .bake store');
    m.placeElement({ elementId: 'mix', parentId: 'store' });
    assertEqual(outline(m.elements), 'line .bake store .mix ..pump ..scale');
    m.placeElement({ elementId: 'mix', parentId: 'line', beforeId: 'bake' });
    assertEqual(outline(m.elements), 'line .mix ..pump ..scale .bake store');
    m.placeElement({ elementId: 'scale', parentId: '', beforeId: 'line' });
    assertEqual(outline(m.elements), 'scale line .mix ..pump .bake store');
    m.placeElement({ elementId: 'scale', parentId: '' });
    assertEqual(outline(m.elements), 'line .mix ..pump .bake store scale');
  });
  test('the place it has already changes nothing', () => {
    const m = load();
    for (const args of [{ elementId: 'mix', parentId: 'line', beforeId: 'bake' }, { elementId: 'bake', parentId: 'line' }, { elementId: 'store', parentId: '' }]) {
      const before = JSON.stringify(m.toJSON());
      m.placeElement(args);
      assertEqual(JSON.stringify(m.toJSON()), before, args.elementId);
    }
  });
  test('unknown ids, the own subtree and a foreign sibling are rejected, nothing is written', () => {
    const m = load();
    const before = plain(m.toJSON());
    for (const args of [{ elementId: 'x', parentId: '' }, { elementId: 'mix', parentId: 'x' }, { elementId: 'mix', parentId: 'mix' },
      { elementId: 'mix', parentId: 'pump' }, { elementId: 'mix', parentId: 'line', beforeId: 'store' }, { elementId: 'mix', parentId: 'line', beforeId: 'mix' },
      { elementId: 'mix' }]) assertTrue(thrown(() => m.placeElement(args)) !== null, JSON.stringify(args));
    assertDeepEqual(plain(m.toJSON()), before);
  });
  test('links of a risk stay and are reported; moving back makes them fit again', () => {
    const m = load({ risks: [RISK({ functionId: 'fm', effectFunctionId: 'fl', causeFunctionId: 'fp' })] });
    const before = plain(m.risks);
    m.placeElement({ elementId: 'mix', parentId: 'store' });
    assertDeepEqual(plain(m.risks), before);
    const net = () => plain(evaluateDerived(m, /** @type {any} */ (undefined))).failureNet;
    assertDeepEqual(net(), [{ riskId: 'r1', effectFits: false, causeFits: true }]);
    const json = plain(m.toJSON());
    assertDeepEqual(plain(State.fromJSON(plain(json)).toJSON()), json);
    m.placeElement({ elementId: 'mix', parentId: 'line', beforeId: 'bake' });
    assertEqual(outline(m.elements), outline(TREE));
    assertDeepEqual(net(), [{ riskId: 'r1', effectFits: true, causeFits: true }]);
  });
  test('every gap and level leads to exactly the place it shows', () => {
    for (const { id } of TREE) {
      const rows = rowsWithout(TREE, id);
      for (let gap = 0; gap <= rows.length; gap++) {
        const { min, max } = levelsAt(rows, gap);
        assertTrue(min <= max, `${id} ${gap}`);
        for (let level = min; level <= max; level++) {
          const m = load();
          m.placeElement({ elementId: id, ...placeAt(rows, gap, level) });
          const now = structureRows(m.elements);
          assertDeepEqual([now.findIndex((r) => r.element.id === id), now.find((r) => r.element.id === id)?.level], [gap, level], `${id} ${gap}/${level}`);
          assertEqual(now.length, TREE.length);
        }
      }
    }
  });
});

suite('fmea placeElement: gesture', () => {
  const ROW = 20;
  const INDENT = 24;
  /** @type {Array<() => void>} */
  const cleanup = [];
  afterEach(() => { while (cleanup.length) cleanup.pop()?.(); });

  function setup() {
    const model = load();
    const root = document.createElement('div');
    root.style.cssText = `position:fixed;left:0;top:0;width:300px;--spacing-lg:${INDENT}px;`;
    const table = document.createElement('div');
    table.setAttribute('data-reorder-group', 'elements');
    structureRows(model.elements).forEach((r, i) => {
      const row = document.createElement('div');
      row.style.height = `${ROW}px`;
      row.setAttribute('data-id', r.element.id);
      row.setAttribute('data-reorder-index', String(i));
      const grip = document.createElement('button');
      grip.className = 'fmea__element-grip';
      row.append(grip);
      table.append(row);
    });
    root.append(table);
    document.body.append(root);
    const host = { model, state: { elementDrag: null }, t: (k) => k };
    /** @type {any[]} */
    const calls = [];
    const detach = attachGesture(root, moveElementGesture, host, { execute: (name, args) => { calls.push([name, args]); }, notify() {},
      t: (k, p = {}) => `${k}(${Object.values(p).join('|')})` });
    cleanup.push(() => { detach(); root.remove(); });
    const grip = (id) => /** @type {HTMLElement} */ (root.querySelector(`[data-id="${id}"] button`));
    return { host, calls, grip };
  }
  const key = (el, k, init = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));
  const keys = (el, ...list) => { el.focus(); for (const k of list) key(el, k); };
  const pointer = (el, type, x, y) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true,
    pointerType: 'mouse', button: type === 'pointermove' ? -1 : 0, clientX: x, clientY: y }));
  /** Drag from row `from` to height `y`, `levels` indentations sideways. */
  const drag = (el, from, y, levels = 0) => {
    pointer(el, 'pointerdown', 100, from * ROW + 10);
    pointer(el, 'pointermove', 100, from * ROW + 16);
    pointer(el, 'pointermove', 100 + levels * INDENT, y);
  };
  const args = (calls) => calls.map(([name, a]) => [name, a.elementId, a.parentId, a.beforeId]);
  const live = () => document.getElementById('dmike-live-region')?.textContent ?? '';

  // Rows: line 0, .mix 1, ..pump 2, ..scale 3, .bake 4, store 5.
  test('pointer: down to another gap keeps the level, its subtree moves along', () => {
    const { calls, grip, host } = setup();
    drag(grip('mix'), 1, 5 * ROW - 5);
    assertDeepEqual(host.state.elementDrag, { id: 'mix', index: 2, level: 1 });
    pointer(grip('mix'), 'pointerup', 100, 5 * ROW - 5);
    assertDeepEqual(args(calls), [['placeElement', 'mix', 'line', '']]);
    assertEqual(host.state.elementDrag, null);
  });
  test('pointer: sideways changes the level within what the neighbours allow', () => {
    const right = setup();
    drag(right.grip('bake'), 4, 4 * ROW + 10, 9);
    pointer(right.grip('bake'), 'pointerup', 100 + 9 * INDENT, 4 * ROW + 10);
    assertDeepEqual(args(right.calls), [['placeElement', 'bake', 'scale', '']]);
    const left = setup();
    drag(left.grip('bake'), 4, 4 * ROW + 10, -9);
    pointer(left.grip('bake'), 'pointerup', 100 - 9 * INDENT, 4 * ROW + 10);
    assertDeepEqual(args(left.calls), [['placeElement', 'bake', '', 'store']]);
  });
  test('pointer: over the own subtree nothing moves, below the table it cancels', () => {
    const { calls, grip } = setup();
    drag(grip('mix'), 1, 3 * ROW + 10);
    pointer(grip('mix'), 'pointerup', 100, 3 * ROW + 10);
    drag(grip('mix'), 1, 900);
    pointer(grip('mix'), 'pointerup', 100, 900);
    assertDeepEqual(calls, []);
  });
  test('keyboard: up and down keep the level, left and right change it, Escape cancels', () => {
    const { calls, grip, host } = setup();
    keys(grip('scale'), 'Enter', 'ArrowUp', 'Enter');
    keys(grip('bake'), 'Enter', 'ArrowRight', 'Enter');
    keys(grip('bake'), 'Enter', 'ArrowLeft', 'ArrowDown', ' ');
    assertDeepEqual(args(calls), [['placeElement', 'scale', 'mix', 'pump'], ['placeElement', 'bake', 'mix', ''], ['placeElement', 'bake', '', '']]);
    keys(grip('bake'), 'Enter', 'ArrowUp', 'Escape');
    assertDeepEqual([calls.length, host.state.elementDrag], [3, null]);
  });
  test('Alt+arrow is one step at once; at the edge nothing happens', () => {
    const { calls, grip } = setup();
    grip('store').focus();
    key(grip('store'), 'ArrowRight', { altKey: true });
    key(grip('store'), 'ArrowDown', { altKey: true });
    key(grip('line'), 'ArrowLeft', { altKey: true });
    assertDeepEqual(args(calls), [['placeElement', 'store', 'line', '']]);
  });
  test('the announcement names the element above and the position below it', () => {
    const { grip } = setup();
    keys(grip('bake'), 'Enter', 'ArrowRight');
    assertEqual(live(), 'common.gesture.positionInGroup(mix|3|3)');
    keys(grip('bake'), 'ArrowLeft', 'ArrowLeft');
    assertEqual(live(), 'common.gesture.positionInGroup(topLevel|2|3)');
    key(grip('bake'), 'Escape');
  });
});
