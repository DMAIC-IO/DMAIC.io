/**
 * Flowchart scene: blocks in rows and columns.
 */
import { suite, test, assert, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { gridScene, onBackground, COL_W, GAP, PAD, LABEL_W } from '../../../js/core/flowchart/scene-grid.js';

const measure = (/** @type {string} */ s, /** @type {number} */ size) => s.length * size * 0.6;
const block = (/** @type {number} */ h, id = 'b') => ({
  w: COL_W, h, draw: (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ full) => [{ kind: 'rect', role: id, x, y, w: COL_W, h: full }],
});
const grid = (/** @type {any} */ opts) => gridScene({ rowGap: 10, measure, separator: '#111', ...opts });
const role = (/** @type {any} */ g, /** @type {string} */ id) => g.items.find((/** @type {any} */ it) => it.role === id);

suite('Flowchart scene — grid', () => {
  test('a row is as tall as its tallest block, the next one starts below it', () => {
    const g = grid({ columns: 2, rows: 2, cells: [
      { row: 0, col: 0, block: block(30) }, { row: 0, col: 1, block: block(50) }, { row: 1, col: 0, block: block(20) }] });
    assertDeepEqual(g.cellBox(0, 0), { x: PAD, y: PAD, w: COL_W, h: 50 });
    assertDeepEqual(g.cellBox(1, 1), { x: PAD + COL_W + GAP, y: PAD + 60, w: COL_W, h: 20 });
    assertEqual(g.width, PAD * 2 + COL_W * 2 + GAP);
    assertEqual(g.height, PAD * 2 + 50 + 10 + 20);
  });

  test('top, bottom and stretch place a block in its row', () => {
    const g = grid({ columns: 4, rows: 1, cells: [
      { row: 0, col: 0, block: block(100) },
      { row: 0, col: 1, block: block(40, 'top') },
      { row: 0, col: 2, block: block(40, 'bottom'), align: 'bottom' },
      { row: 0, col: 3, block: block(40, 'stretch'), align: 'stretch' }] });
    assertDeepEqual([role(g, 'top').y, role(g, 'top').h], [PAD, 40]);
    assertDeepEqual([role(g, 'bottom').y, role(g, 'bottom').h], [PAD + 60, 40]);
    assertDeepEqual([role(g, 'stretch').y, role(g, 'stretch').h], [PAD, 100]);
  });

  test('an empty row keeps the minimum height', () => {
    const g = grid({ columns: 1, rows: 2, minRowH: 68, cells: [{ row: 0, col: 0, block: block(100) }] });
    assertEqual(g.cellBox(1, 0).h, 68);
  });

  test('labels take a column of their own and make their row taller when they wrap', () => {
    const labels = [{ text: 'Sales', color: '#222' }, { text: 'a very long label '.repeat(12), color: '#333', indent: 1 }];
    const g = grid({ columns: 1, rows: 2, cells: [], labels });
    assertEqual(g.cellBox(0, 0).x, PAD + LABEL_W);
    const texts = g.items.filter((/** @type {any} */ it) => it.kind === 'text');
    assertEqual(texts[0].text, 'Sales');
    assertEqual(texts[0].fill, '#222');
    assert(texts[1].x > texts[0].x, 'indented');
    const box = g.cellBox(1, 0);
    texts.slice(1).forEach((/** @type {any} */ it) => {
      assert(it.y > box.y && it.y < box.y + box.h, `label line at ${it.y} outside its row`);
      assert(it.x + measure(it.text, it.size) <= box.x, 'label runs into the cards');
    });
  });

  test('labelled rows are separated by dashed lines, plain ones are not', () => {
    const lines = (/** @type {any} */ g) => g.items.filter((/** @type {any} */ it) => it.kind === 'line' && it.dash);
    const labels = [1, 2, 3].map((n) => ({ text: `L${n}`, color: '#222' }));
    const g = grid({ columns: 1, rows: 3, cells: [], labels, minRowH: 20 });
    assertEqual(lines(g).length, 2);
    assert(lines(g)[0].y1 > g.cellBox(0, 0).y + 20 && lines(g)[0].y1 < g.cellBox(1, 0).y, 'between the rows');
    assertEqual(lines(grid({ columns: 1, rows: 3, cells: [], minRowH: 20 })).length, 0);
  });

  test('the background lies behind everything and covers the picture', () => {
    const scene = onBackground({ width: 7, height: 9, items: [{ kind: 'line' }] }, '#fff');
    assertDeepEqual(scene.items[0], { kind: 'rect', x: 0, y: 0, w: 7, h: 9, fill: '#fff' });
    assertEqual(scene.items.length, 2);
  });
});
