/**
 * Activity-Flowchart image export: bands, decisions, flow arrows, re-entries.
 */
import { suite, test, assert, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { buildActivityScene, diamondBlock, SCENE_VARS } from '../../../js/modules/activity-flowchart/io/scene.js';
import { bandRows, layoutOf } from '../../../js/modules/activity-flowchart/domain/layout.js';
import { COL_W, GAP, PAD, LABEL_W } from '../../../js/core/flowchart/scene-grid.js';

const colors = Object.fromEntries(Object.keys(SCENE_VARS).map((k) => [k, `c-${k}`]));
const measure = (/** @type {string} */ s, /** @type {number} */ size) => s.length * size * 0.6;
const opts = { t: (/** @type {string} */ k) => k, colors, measure };
const act = (/** @type {string} */ id, branchId = 'main') => (
  { id, title: `T-${id}`, description: '', kind: /** @type {const} */ ('activity'), branchId, decision: null, substeps: [] });
const dec = (/** @type {string} */ id, noTarget = 'end', branchId = 'main', label = `Q-${id}`) => (
  { id, title: '', description: '', kind: /** @type {const} */ ('decision'), branchId, decision: { label, noTarget }, substeps: [] });
const sceneOf = (/** @type {any[]} */ steps) => buildActivityScene({
  steps, bands: bandRows(steps, (owner) => (owner ? `no ${owner.id}` : 'main path')),
}, opts);
const byRole = (/** @type {any} */ s, /** @type {string} */ role) => s.items.filter((/** @type {any} */ it) => it.role === role);
const find = (/** @type {any} */ s, /** @type {string} */ text) => s.items.find((/** @type {any} */ it) => it.kind === 'text' && it.text === text);
/** Column index of an x value; `labels` when the picture has a label column. */
const colAt = (/** @type {number} */ x, labels = true) => Math.floor((x - PAD - (labels ? LABEL_W : 0)) / (COL_W + GAP));

/** Detour that runs back to b, one that runs on to f, one without target; the first holds a nested decision. */
const FULL = [
  act('a'), act('b'), dec('d', 'b'), act('r1', 'no:d'), dec('n', 'end', 'no:d'), act('n1', 'no:n'), act('r2', 'no:d'),
  act('c'), dec('e', 'f'), act('s1', 'no:e'), act('g'), act('f'), dec('x'), act('z'),
];

/** Outline of a shape's block for overlap checks. */
const boxesOf = (/** @type {any} */ s) => [
  ...byRole(s, 'card').map((/** @type {any} */ c) => ({ x: c.x, y: c.y, w: c.w, h: c.h })),
  ...byRole(s, 'diamond').map((/** @type {any} */ d) => {
    const xs = d.points.map((/** @type {number[]} */ p) => p[0]);
    const ys = d.points.map((/** @type {number[]} */ p) => p[1]);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }),
  ...byRole(s, 'target').map((/** @type {any} */ it) => {
    const w = measure(it.text, it.size);
    return { x: it.x - w / 2, y: it.y - it.size / 2, w, h: it.size };
  }),
];

function assertNoOverlap(/** @type {any} */ s, /** @type {string} */ what) {
  const boxes = boxesOf(s);
  boxes.forEach((a, i) => {
    assert(a.x >= 0 && a.y >= 0 && a.x + a.w <= s.width && a.y + a.h <= s.height, `${what}: outside the picture`);
    boxes.slice(i + 1).forEach((b) => {
      assert(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${what}: overlap at ${a.x},${a.y}`);
    });
  });
}

suite('Activity-Flowchart image export — bands and steps', () => {
  test('only the main path: no labels', () => {
    const s = sceneOf([act('a'), act('b')]);
    assertEqual(byRole(s, 'label').length, 0);
    assertEqual(byRole(s, 'card')[0].x, PAD);
  });

  test('bands are labelled and indented by depth', () => {
    const labels = byRole(sceneOf(FULL), 'label');
    assertDeepEqual(labels.map((/** @type {any} */ it) => it.text), ['main path', 'no d', 'no n', 'no e', 'no x']);
    assert(labels[0].x < labels[1].x && labels[1].x < labels[2].x && labels[3].x === labels[1].x, 'indent');
  });

  test('every step stands in its column and in the row of its band', () => {
    const s = sceneOf(FULL);
    const { colOf } = layoutOf(FULL);
    const separators = s.items.filter((/** @type {any} */ it) => it.kind === 'line' && it.dash).map((/** @type {any} */ it) => it.y1);
    const rows = bandRows(FULL, () => '').map((b) => b.id);
    FULL.forEach((step) => {
      const text = find(s, step.kind === 'decision' ? `Q-${step.id}` : `T-${step.id}`);
      assertEqual(colAt(text.x) + 1, colOf.get(step.id), `column of ${step.id}`);
      assertEqual(separators.filter((/** @type {number} */ y) => y < text.y).length, rows.indexOf(step.branchId), `row of ${step.id}`);
    });
  });

  test('nothing overlaps', () => {
    assertNoOverlap(sceneOf(FULL), 'full');
    assertNoOverlap(sceneOf([dec('d', 'c'), dec('e', 'c'), act('c')]), 'two empty detours');
    assertNoOverlap(sceneOf([act('a'), dec('d', 'a')]), 'empty detour back');
    assertNoOverlap(sceneOf([act('a'), dec('d', 'a'), ...['1', '2', '3', '4'].map((i) => act(i, 'no:d')), act('b')]), 'long detour back');
    assertNoOverlap(sceneOf([dec('d', 'end', 'main', 'long question '.repeat(20)), act('i', 'no:d'), act('b')]), 'tall diamond');
  });
});

suite('Activity-Flowchart image export — decision', () => {
  test('the diamond has its minimum size, "yes" at the right corner and "no" below', () => {
    const s = sceneOf([dec('d'), act('b')]);
    const [top, right, bottom, left] = byRole(s, 'diamond')[0].points;
    assertDeepEqual([right[0] - left[0], bottom[1] - top[1]], [200, 120]);
    assertEqual(find(s, 'yes').y, right[1]);
    assert(find(s, 'yes').x >= right[0], 'yes beside the corner');
    assert(find(s, 'no').y > bottom[1], 'no below');
    assert(find(s, '01'), 'number');
  });

  test('a question of any length stays inside the diamond', () => {
    for (const label of ['Ok?', 'word '.repeat(12), 'x'.repeat(300)]) {
      const block = diamondBlock(dec('d', 'end', 'main', label), { number: '01', colors: /** @type {any} */ (colors), t: opts.t, measure });
      const items = block.draw(0, 0, block.h);
      const [[cx, y0], [x1, cy]] = /** @type {any} */ (items.find((it) => it.role === 'diamond')).points;
      const halfW = x1 - cx;
      const halfH = cy - y0;
      const lines = items.filter((it) => it.role === 'question');
      assertEqual(lines.map((it) => it.text).join('').replace(/\s/g, ''), label.replace(/\s/g, ''));
      lines.forEach((it) => {
        const dx = measure(it.text, it.size) / 2;
        const dy = Math.abs(it.y - cy) + it.size / 2;
        assert(dx / halfW + dy / halfH <= 1.0001, `"${it.text}" leaves the diamond`);
      });
    }
  });
});

suite('Activity-Flowchart image export — flow', () => {
  const arrows = (/** @type {any} */ s) => byRole(s, 'connector');

  test('arrows join the steps of a band; the first card of a detour has none at its side', () => {
    const s = sceneOf([act('a'), dec('d'), act('i', 'no:d'), act('k', 'no:d'), act('b')]);
    // a→d, d→b on the main path, i→k in the detour
    assertEqual(arrows(s).length, 3);
    assertEqual(arrows(s).filter((/** @type {any} */ it) => it.y > find(s, 'T-i').y - 5).length, 1);
    assert(arrows(s).every((/** @type {any} */ it) => it.text === '»'), 'forward');
  });

  test('a detour that runs back has its arrows turned around', () => {
    const steps = [act('a'), act('b'), dec('d', 'a'), act('i', 'no:d'), act('k', 'no:d')];
    const s = sceneOf(steps);
    const back = arrows(s).filter((/** @type {any} */ it) => it.text === '«');
    assertEqual(back.length, 1);
    assert(back[0].x < find(s, 'T-i').x && back[0].x > find(s, 'T-k').x, 'between k and i');
  });

  test('in a detour that runs back "yes" stands at the left corner', () => {
    const s = sceneOf([act('a'), dec('d', 'a'), dec('n', 'end', 'no:d'), act('k', 'no:d')]);
    const [outer, inner] = byRole(s, 'diamond');
    const [first, second] = s.items.filter((/** @type {any} */ it) => it.text === 'yes');
    assert(first.x >= outer.points[1][0], 'outer: right');
    assertEqual(second.align, 'right');
    assert(second.x <= inner.points[3][0], 'inner: left');
  });

  test('a line spans free columns up to the arrow', () => {
    const s = sceneOf([act('a'), dec('d', 'c'), act('i', 'no:d'), act('k', 'no:d'), act('c')]);
    const { colOf } = layoutOf([act('a'), dec('d', 'c'), act('i', 'no:d'), act('k', 'no:d'), act('c')]);
    assert(Number(colOf.get('c')) - Number(colOf.get('d')) > 1, 'the layout leaves columns free');
    const spans = byRole(s, 'span');
    assertEqual(spans.length, 1);
    assert(spans[0].x2 - spans[0].x1 > COL_W, 'spans a column');
  });

  test('a re-entry points up under its target and names it', () => {
    for (const [steps, target, number] of /** @type {Array<[any[], string, string]>} */ ([
      [[act('a'), dec('d', 'a'), act('i', 'no:d')], 'a', '01'],
      [[dec('d', 'c'), act('i', 'no:d'), act('b'), act('c')], 'c', '04'],
      [[act('a'), dec('d', 'a')], 'a', '01'],
    ])) {
      const s = sceneOf(steps);
      const heads = byRole(s, 'rejoin');
      assertEqual(heads.length, 1);
      const tip = heads[0].points[2];
      const card = byRole(s, 'card').find((/** @type {any} */ c) => c.x === tip[0] - COL_W / 2 && c.y === PAD);
      assert(card && tip[1] > card.y + card.h, `under ${target}`);
      assertEqual(byRole(s, 'target').map((/** @type {any} */ it) => it.text).join(' '), `${number} T-${target}`);
      assertEqual(byRole(s, 'end').length, 0);
    }
  });

  test('an untitled target is named like on screen', () => {
    const s = sceneOf([{ ...act('a'), title: '' }, dec('d', 'a')]);
    assertEqual(byRole(s, 'target').map((/** @type {any} */ it) => it.text).join(' '), '01 unnamedStep');
  });

  test('a detour without target ends in a dot, also when it is empty', () => {
    const s = sceneOf([dec('d'), act('i', 'no:d'), act('b')]);
    const card = byRole(s, 'card').find((/** @type {any} */ c) => c.y > PAD);
    assertEqual(byRole(s, 'end').length, 1);
    assert(byRole(s, 'end')[0].cx > card.x + card.w, 'behind the last card');
    const empty = sceneOf([dec('d'), act('b')]);
    assertEqual(byRole(empty, 'end').length, 1);
    assertEqual(byRole(empty, 'end')[0].cx, byRole(empty, 'diamond')[0].points[0][0]);
    assert(byRole(empty, 'end')[0].cy > byRole(empty, 'diamond')[0].points[2][1], 'under the diamond');
  });
});
