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
    const x = it.align === 'center' ? it.x - w / 2 : it.x - (it.align === 'right' ? w : 0);
    return { x, y: it.y - it.size / 2, w, h: it.size };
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

/** Small seeded generator, so a failure can be repeated. */
function randomChart(/** @type {number} */ seed) {
  let x = seed * 2654435761 >>> 0;
  const rnd = (/** @type {number} */ n) => { x = (x * 1664525 + 1013904223) >>> 0; return Math.floor((x / 4294967296) * n); };
  /** @type {any[]} */
  const steps = [];
  const size = 2 + rnd(9);
  for (let i = 0; i < size; i++) {
    const owners = steps.filter((s) => s.kind === 'decision');
    const branch = owners.length && rnd(10) < 6 ? `no:${owners[rnd(owners.length)].id}` : 'main';
    steps.push(rnd(10) < 4 ? dec(`s${i}`, 'end', branch, `Q${i}?`) : act(`s${i}`, branch));
  }
  for (const s of steps) {
    const target = steps[rnd(size)];
    if (s.kind === 'decision' && rnd(10) < 7 && target !== s) s.decision.noTarget = target.id;
  }
  return steps;
}

/** Lines and arrows of the flow that run through a card, a diamond or a target name. */
function crossings(/** @type {any} */ s) {
  const boxes = boxesOf(s);
  /** @type {Array<[number, number, number, number]>} */
  const segments = s.items
    .filter((/** @type {any} */ it) => it.kind === 'line' && ['exit', 'span', 'no'].includes(it.role))
    .map((/** @type {any} */ it) => [Math.min(it.x1, it.x2), Math.min(it.y1, it.y2), Math.max(it.x1, it.x2), Math.max(it.y1, it.y2)]);
  return segments.filter(([x1, y1, x2, y2]) => boxes.some((b) => (
    x1 < b.x + b.w - 1 && x2 > b.x + 1 && y1 < b.y + b.h - 1 && y2 > b.y + 1)));
}

suite('Activity-Flowchart image export — nested and tangled detours', () => {
  const name = (/** @type {any[]} */ steps) => steps.map((s) => `${s.id}[${s.branchId}${s.decision ? `→${s.decision.noTarget}` : ''}]`).join(' ');

  test('random charts: nothing overlaps and no line runs through a card', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const steps = randomChart(seed);
      const s = sceneOf(steps);
      assertNoOverlap(s, `${seed}: ${name(steps)}`);
      assertEqual(crossings(s).length, 0, `${seed}: ${name(steps)}`);
      const down = byRole(s, 'no').filter((/** @type {any} */ it) => it.x1 === it.x2);
      down.forEach((/** @type {any} */ v, /** @type {number} */ i) => down.slice(i + 1).forEach((/** @type {any} */ w) => {
        assert(v.x1 !== w.x1 || Math.min(v.y2, w.y2) - Math.max(v.y1, w.y1) <= 1, `${seed}: "no" lines on each other: ${name(steps)}`);
      }));
    }
  });

  test('rework inside rework: the inner re-entry line stays clear of the cards', () => {
    const s = sceneOf([act('p'), dec('q', 'p'), act('v'), act('n', 'no:q'), dec('g', 'n', 'no:q')]);
    assertEqual(crossings(s).length, 0);
    assert(find(s, 'Q-g').x < find(s, 'T-n').x, 'runs to the left');
  });

  test('"no" is led past the card of another detour to its own', () => {
    const s = sceneOf([dec('d'), act('a', 'no:d'), act('b', 'no:d'), dec('e'), act('i', 'no:e')]);
    const own = byRole(s, 'card').find((/** @type {any} */ c) => c.y > find(s, 'T-b').y && c.x < find(s, 'T-i').x && c.y < find(s, 'T-i').y);
    const tips = byRole(s, 'no-head').map((/** @type {any} */ it) => it.points[2]);
    assertEqual(tips.length, 2);
    assert(tips.some((/** @type {number[]} */ tip) => Math.abs(tip[1] - own.y) <= 1 && Math.abs(tip[0] - own.x - COL_W / 2) <= 1), 'arrow on its own card');
    assertEqual(crossings(s).length, 0);
  });

  test('detours that contradict each other: the target is named instead of a wrong line', () => {
    // The first card of d's detour stands under d, so none of its exits can lead back to d.
    const s = sceneOf([act('a'), dec('d'), dec('e', 'd', 'no:d'), act('b')]);
    assertEqual(byRole(s, 'rejoin').length, 0);
    assertEqual(byRole(s, 'target').map((/** @type {any} */ it) => it.text).join(' '), '02 Q-d');
    assertNoOverlap(s, 'contradiction');
  });

  test('a target inside the own detour is named behind the last card, without a line', () => {
    const s = sceneOf([act('s'), dec('q', 'f'), act('f', 'no:q'), act('v')]);
    assertEqual(byRole(s, 'rejoin').length, 0);
    assertEqual(byRole(s, 'end').length, 0);
    assertEqual(byRole(s, 'target').map((/** @type {any} */ it) => it.text).join(' '), '03 T-f');
    const [arrow] = byRole(s, 'name-arrow');
    const text = byRole(s, 'target')[0];
    assert(arrow.points[2][0] < text.x, 'arrow in front of the name');
    assertNoOverlap(s, 'own detour');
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
