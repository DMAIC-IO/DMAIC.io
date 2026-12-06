/**
 * D.Mike — node-diagram chart type: the geometry helpers (contentBox,
 * straightEndpoints, viaEndpoints, linkEndpoints, linkPath, wavePath).
 * DOM-free half of node-diagram.test.js; rendering, colours and the label
 * drag need a document and stay in the browser bridge.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../../test-utils.js';
import { contentBox, linkEndpoints, linkPath, straightEndpoints, viaEndpoints, wavePath } from '../../../js/core/chart/types/node-diagram.js';

const A = { id: 'a', x: 40, y: 30, w: 100, h: 50, lines: [{ text: 'Alpha' }] };
const B = { id: 'b', x: 200, y: 120, w: 100, h: 40, lines: [{ text: 'Beta', muted: true }] };
const P = { id: 'p', x: 0, y: 0, w: 100, h: 40 };
const Q = { id: 'q', x: 200, y: 0, w: 100, h: 40 };
const R = { id: 'r', x: 200, y: 200, w: 100, h: 40 };

/** "M x y L x y …" → [[x, y], …] */
function points(d) {
  const nums = d.replace(/[ML]/g, ' ').trim().split(/\s+/).map(Number);
  const out = [];
  for (let i = 0; i < nums.length; i += 2) out.push([nums[i], nums[i + 1]]);
  return out;
}

suite('node-diagram — geometry', () => {
  test('fit: box is the bounding box plus padding', () => {
    assertDeepEqual(contentBox({ nodes: [A, B], links: [], padding: 20, origin: 'fit' }),
      { x: 20, y: 10, w: 300, h: 170 });
  });

  test('zero: box starts at (0, 0) and spans to the far edge plus padding', () => {
    assertDeepEqual(contentBox({ nodes: [A, B], links: [], padding: 20, origin: 'zero' }),
      { x: 0, y: 0, w: 320, h: 180 });
  });

  test('explicit endpoints win over the derived ones', () => {
    const link = { from: 'a', to: 'b', shape: 'curve', x1: 0, y1: 0, x2: 10, y2: 20 };
    assertDeepEqual(linkEndpoints(link, new Map([[A.id, A], [B.id, B]]), 18), { x1: 0, y1: 0, x2: 10, y2: 20 });
  });
});

suite('node-diagram — node shapes', () => {
  const E = { ...P, shape: 'ellipse' };
  const H = { ...P, shape: 'hexagon' };
  const near = (a, b) => Math.abs(a - b) < 0.02;

  test('a straight link leaves an ellipse on its outline, not the bounding box', () => {
    const p = straightEndpoints(E, R);
    assertTrue(near(p.x1, 68.57) && near(p.y1, 38.57), `got ${p.x1}, ${p.y1}`);
    assertDeepEqual([p.x2, p.y2], [230, 200]);
  });

  test('a straight link leaves a hexagon on its slanted edge', () => {
    assertDeepEqual(straightEndpoints(H, Q), { x1: 100, y1: 20, x2: 200, y2: 20 });
    const p = straightEndpoints(H, Q, 10);
    assertDeepEqual([p.x1, p.y1], [90, 30]);
  });
});

suite('node-diagram — straight links', () => {
  test('straightEndpoints clips a horizontal link to both borders', () => {
    assertDeepEqual(straightEndpoints(P, Q), { x1: 100, y1: 20, x2: 200, y2: 20 });
  });

  test('straightEndpoints clips a diagonal link at the first border hit', () => {
    assertDeepEqual(straightEndpoints(P, R), { x1: 70, y1: 40, x2: 230, y2: 200 });
  });

  test('offset shifts the link perpendicular to its direction', () => {
    assertDeepEqual(straightEndpoints(P, Q, 10), { x1: 100, y1: 30, x2: 200, y2: 30 });
    assertDeepEqual(straightEndpoints(Q, P, 10), { x1: 200, y1: 10, x2: 100, y2: 10 });
  });

  test('boxes with the same centre give a zero-length link, no NaN', () => {
    const p = straightEndpoints(P, { ...P, id: 'p2' });
    assertTrue([p.x1, p.y1, p.x2, p.y2].every(Number.isFinite), 'finite coordinates');
  });

  test('linkEndpoints derives straight endpoints with offset', () => {
    const byId = new Map([[P.id, P], [Q.id, Q]]);
    assertDeepEqual(linkEndpoints({ from: 'p', to: 'q', shape: 'straight', offset: 10 }, byId, 18),
      { x1: 100, y1: 30, x2: 200, y2: 30 });
  });

  test('explicit endpoints win; offset does not shift them again', () => {
    assertDeepEqual(linkEndpoints({ shape: 'straight', offset: 50, x1: 1, y1: 2, x2: 3, y2: 4 }, new Map(), 18),
      { x1: 1, y1: 2, x2: 3, y2: 4 });
  });

  test('linkPath draws a straight segment', () => {
    assertEqual(linkPath('straight', { x1: 1, y1: 2, x2: 3, y2: 4 }), 'M 1 2 L 3 4');
  });
});

suite('node-diagram — link decorations', () => {
  test('wavePath starts and ends exactly on the endpoints and stays within the amplitude', () => {
    const pts = points(wavePath({ x1: 0, y1: 0, x2: 100, y2: 0 }));
    assertDeepEqual(pts[0], [0, 0]);
    assertDeepEqual(pts[pts.length - 1], [100, 0]);
    assertEqual(pts.length, 47, '90 px of wave sampled every 2 px, plus the tail end');
    assertTrue(pts.every(([, y]) => Math.abs(y) <= 3), 'amplitude ≤ 3');
    assertTrue(pts.some(([, y]) => Math.abs(y) > 2), 'actually waves');
  });

  test('wavePath ends in a straight tail so an end marker points along the link', () => {
    const p = { x1: 10, y1: 20, x2: 116.4, y2: 99.8 };   // 133 px, diagonal
    const pts = points(wavePath(p));
    const [ax, ay] = pts[pts.length - 2];
    const [bx, by] = pts[pts.length - 1];
    const linkAngle = Math.atan2(p.y2 - p.y1, p.x2 - p.x1);
    const lastAngle = Math.atan2(by - ay, bx - ax);
    assertTrue(Math.abs(lastAngle - linkAngle) < 0.02, `last segment along the link (${lastAngle} vs ${linkAngle})`);
    assertTrue(Math.hypot(bx - ax, by - ay) >= 8, 'tail at least 8 px long');
  });
});

suite('node-diagram — bent links (via)', () => {
  const VIA = { x: 150, y: 100 };

  test('viaEndpoints clips each node towards the via point', () => {
    // P centre (50, 20) → (150, 100): leaves through the bottom edge y = 40 at x = 75
    // Q centre (250, 20) → (150, 100): leaves through the bottom edge y = 40 at x = 225
    assertDeepEqual(viaEndpoints(P, Q, VIA), { x1: 75, y1: 40, x2: 225, y2: 40 });
  });

  test('linkEndpoints uses the via point for straight links', () => {
    const byId = new Map([[P.id, P], [Q.id, Q]]);
    assertDeepEqual(linkEndpoints({ from: 'p', to: 'q', shape: 'straight', offset: 10, via: VIA }, byId, 18),
      { x1: 75, y1: 40, x2: 225, y2: 40 });
  });

  test('contentBox grows to include the via point', () => {
    const box = contentBox({ nodes: [P, Q], links: [{ from: 'p', to: 'q', shape: 'straight', via: { x: 150, y: 300 } }], padding: 0, origin: 'zero' });
    assertEqual(box.h, 300);
  });
});
