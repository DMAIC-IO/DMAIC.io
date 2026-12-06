/**
 * D.Mike — node-diagram chart type
 *
 * Boxes and connecting links at positions the caller computed. Checked:
 * geometry (viewBox for fit/zero, link endpoints), links-only overlays,
 * theme colours without hex literals, highlight class, robustness. The
 * DOM-free geometry helpers run in node: node-diagram-geometry.test.js.
 */

import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../../test-utils.js';
import NodeDiagram, { contentBox, linkEndpoints, wavePath } from '../../../js/core/chart/types/node-diagram.js';
import ChartManager from '../../../js/core/chart/chart-manager.js';

const A = { id: 'a', x: 40, y: 30, w: 100, h: 50, lines: [{ text: 'Alpha' }] };
const B = { id: 'b', x: 200, y: 120, w: 100, h: 40, lines: [{ text: 'Beta', muted: true }] };

function mount(config) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const chart = new NodeDiagram(host, Object.assign({ showModebar: false }, config), { language: 'de' });
  chart.render();
  return { host, chart, svg: host.querySelector('svg'), done: () => { chart.destroy(); host.remove(); } };
}

const paths = (svg) => Array.from(svg.querySelectorAll('path[data-part="link"]'));

/** Run fn with theme tokens overridden on <html>, then restore them. */
function withTokens(tokens, fn) {
  const root = document.documentElement;
  for (const [k, v] of Object.entries(tokens)) root.style.setProperty(k, v);
  try { return fn(); } finally { for (const k of Object.keys(tokens)) root.style.removeProperty(k); }
}

suite('node-diagram — geometry', () => {
  test('empty diagram has a 0×0 box and renders without error', () => {
    assertDeepEqual(contentBox({ nodes: [], links: [], padding: 20, origin: 'fit' }), { x: 0, y: 0, w: 0, h: 0 });
    const { svg, done } = mount({ nodes: [], links: [] });
    assertEqual(svg.getAttribute('viewBox'), '0 0 0 0');
    assertEqual(svg.querySelector('.chart-render-error'), null);
    done();
  });

  test('fit renders a 0-based viewBox and translates the content', () => {
    const { svg, chart, done } = mount({ nodes: [A, B], links: [] });
    assertEqual(svg.getAttribute('viewBox'), '0 0 300 170');
    assertEqual(svg.getAttribute('width'), '300');
    assertEqual(svg.getAttribute('height'), '170');
    assertEqual(svg.querySelector('g[data-part="content"]').getAttribute('transform'), 'translate(-20 -10)');
    assertDeepEqual(chart._getSize(), { w: 300, h: 170 }, 'PNG export sizes from content');
    done();
  });

  test('fit keeps nodes at negative coordinates inside the image', () => {
    const left = { ...A, id: 'l', x: -80, y: -40 };
    const box = contentBox({ nodes: [left, B], links: [], padding: 20, origin: 'fit' });
    assertDeepEqual(box, { x: -100, y: -60, w: 420, h: 240 });
    const { svg, done } = mount({ nodes: [left, B], links: [] });
    assertEqual(svg.querySelector('g[data-part="content"]').getAttribute('transform'), 'translate(100 60)');
    done();
  });

  test('elbow endpoints: inset left of the child, parent bottom to child middle', () => {
    const byId = new Map([[A.id, A], [B.id, B]]);
    assertDeepEqual(linkEndpoints({ from: 'a', to: 'b', shape: 'elbow' }, byId, 18),
      { x1: 182, y1: 80, x2: 200, y2: 140 });
    const { svg, done } = mount({ nodes: [A, B], links: [{ from: 'a', to: 'b', shape: 'elbow' }] });
    assertEqual(paths(svg)[0].getAttribute('d'), 'M 182 80 L 182 140 L 200 140');
    done();
  });

  test('curve endpoints: parent bottom-centre to child top-centre', () => {
    const { svg, done } = mount({ nodes: [A, B], links: [{ from: 'a', to: 'b', shape: 'curve' }] });
    assertEqual(paths(svg)[0].getAttribute('d'), 'M 90 80 C 90 100, 250 100, 250 120');
    done();
  });

});

suite('node-diagram — links-only overlay', () => {
  test('renders one path per link without nodes', () => {
    const { svg, done } = mount({
      nodes: [], origin: 'zero', padding: 0,
      links: [
        { from: 'a', to: 'b', shape: 'curve', x1: 10, y1: 10, x2: 50, y2: 60 },
        { from: 'a', to: 'c', shape: 'curve', x1: 10, y1: 10, x2: 90, y2: 60 },
      ],
    });
    assertEqual(paths(svg).length, 2);
    assertEqual(svg.querySelectorAll('rect[data-part="node"]').length, 0);
    assertEqual(svg.getAttribute('viewBox'), '0 0 90 60');
    done();
  });

  test('a link without nodes and without endpoints is skipped', () => {
    const { svg, done } = mount({ nodes: [], links: [{ from: 'x', to: 'y', shape: 'elbow' }] });
    assertEqual(paths(svg).length, 0);
    assertEqual(svg.querySelector('.chart-render-error'), null);
    done();
  });

  test('links with negative endpoints render', () => {
    const { svg, done } = mount({
      nodes: [], origin: 'zero', padding: 0,
      links: [{ from: 'a', to: 'b', shape: 'curve', x1: -30, y1: 10, x2: 40, y2: 60 }],
    });
    assertEqual(paths(svg).length, 1);
    done();
  });

  test('highlighted links carry highlightClass, others do not', () => {
    const { svg, done } = mount({
      nodes: [], origin: 'zero', padding: 0, highlightClass: 'pc__org-line--hl',
      links: [
        { from: 'a', to: 'b', shape: 'curve', x1: 0, y1: 0, x2: 10, y2: 10, highlight: true },
        { from: 'a', to: 'c', shape: 'curve', x1: 0, y1: 0, x2: 20, y2: 10 },
      ],
    });
    const [hl, plain] = paths(svg);
    assertTrue(hl.classList.contains('pc__org-line--hl'), 'highlighted');
    assertTrue(!plain.classList.contains('pc__org-line--hl'), 'plain');
    done();
  });
});

suite('node-diagram — colours and text', () => {
  test('unset colours come from theme tokens; serialised SVG has no hex literal', () => {
    withTokens({
      '--color-text-primary': 'rgb(1, 2, 3)',
      '--color-text-secondary': 'rgb(4, 5, 6)',
      '--color-border-secondary': 'rgb(7, 8, 9)',
      '--color-bg-secondary': 'rgb(10, 11, 12)',
      '--color-border-primary': 'rgb(13, 14, 15)',
      '--color-text-inverse': 'rgb(16, 17, 18)',
    }, () => {
      const badged = { ...A, badge: { text: 'VOC', color: 'rgba(230,126,34,1)' } };
      const { svg, done } = mount({ nodes: [badged, B], links: [{ from: 'a', to: 'b', shape: 'elbow' }] });
      const rect = svg.querySelector('rect[data-part="node"]');
      assertEqual(rect.getAttribute('fill'), 'rgb(10, 11, 12)');
      assertEqual(rect.getAttribute('stroke'), 'rgb(7, 8, 9)');
      assertEqual(paths(svg)[0].getAttribute('stroke'), 'rgb(13, 14, 15)');
      const texts = Array.from(svg.querySelectorAll('text[data-part="line"]'));
      assertEqual(texts[0].getAttribute('fill'), 'rgb(1, 2, 3)', 'primary line');
      assertEqual(texts[1].getAttribute('fill'), 'rgb(4, 5, 6)', 'muted line');
      assertEqual(svg.querySelector('text[data-part="badge-text"]').getAttribute('fill'), 'rgb(16, 17, 18)');
      const xml = new XMLSerializer().serializeToString(svg);
      assertTrue(!/#[0-9a-fA-F]{3,8}\b/.test(xml), 'no hex literal');
      done();
    });
  });

  test('caller colours as var(--…) and hex are applied resolved', () => {
    withTokens({ '--test-node-fill': 'rgb(20, 30, 40)' }, () => {
      const n = { ...A, fill: 'var(--test-node-fill)', stroke: '#ff0000' };
      const { svg, done } = mount({ nodes: [n], links: [] });
      const rect = svg.querySelector('rect[data-part="node"]');
      assertEqual(rect.getAttribute('fill'), 'rgb(20, 30, 40)');
      assertEqual(rect.getAttribute('stroke'), '#ff0000');
      done();
    });
  });

  test('line colour overrides the text and muted tokens', () => {
    withTokens({ '--test-line-text': 'rgb(50, 60, 70)' }, () => {
      const n = { ...A, lines: [{ text: 'a', color: 'var(--test-line-text)' }, { text: 'b', muted: true, color: '#00ff00' }] };
      const { svg, done } = mount({ nodes: [n], links: [] });
      const texts = Array.from(svg.querySelectorAll('text[data-part="line"]'));
      assertEqual(texts[0].getAttribute('fill'), 'rgb(50, 60, 70)');
      assertEqual(texts[1].getAttribute('fill'), '#00ff00');
      done();
    });
  });

  test('line sizes default to labelSize / tickSize; explicit size and weight win', () => {
    const n = { ...A, lines: [{ text: 'a' }, { text: 'b', muted: true }, { text: 'c', size: 13, weight: 600 }] };
    const { svg, done } = mount({ nodes: [n], links: [], labelSize: 12, tickSize: 11 });
    const [a, b, c] = Array.from(svg.querySelectorAll('text[data-part="line"]'));
    assertEqual(a.getAttribute('font-size'), '12');
    assertEqual(b.getAttribute('font-size'), '11');
    assertEqual(c.getAttribute('font-size'), '13');
    assertEqual(c.getAttribute('font-weight'), '600');
    assertEqual(a.getAttribute('font-weight'), null);
    done();
  });

  test('text baselines: badge pushes lines down; padX/padY/lineHeight are honoured', () => {
    const badged = { ...A, badge: { text: 'VOC', color: 'rgb(0, 0, 0)' } };
    const { svg, done } = mount({ nodes: [badged], links: [] });
    // padY 6 + badge 14 + gap 4 + lineHeight 16 - 4 → y + 36
    assertEqual(svg.querySelector('text[data-part="line"]').getAttribute('y'), String(A.y + 36));
    done();
    const org = { ...A, padX: 12, padY: 8, lineHeight: 18, lines: [{ text: 't' }, { text: 'd' }] };
    const m = mount({ nodes: [org], links: [] });
    const [t, d] = Array.from(m.svg.querySelectorAll('text[data-part="line"]'));
    assertEqual(t.getAttribute('y'), String(A.y + 22));
    assertEqual(d.getAttribute('y'), String(A.y + 40));
    assertEqual(t.getAttribute('x'), String(A.x + 12));
    m.done();
  });

  test('special characters stay verbatim and the SVG stays well-formed', () => {
    const n = { ...A, lines: [{ text: 'R&D <Team>' }, { text: '„Zitat“ & "quotes"' }] };
    const { svg, done } = mount({ nodes: [n], links: [] });
    const xml = new XMLSerializer().serializeToString(svg);
    const doc = new DOMParser().parseFromString(xml, 'image/svg+xml');
    assertEqual(doc.querySelector('parsererror'), null, 'well-formed');
    const texts = Array.from(doc.querySelectorAll('text')).map((t) => t.textContent);
    assertTrue(texts.includes('R&D <Team>'), 'first line');
    assertTrue(texts.includes('„Zitat“ & "quotes"'), 'second line');
    done();
  });

  test('a theme change re-renders with the new token values', async () => {
    const handlers = {};
    const bus = { on: (e, f) => { handlers[e] = f; } };
    const manager = new ChartManager(bus, { language: 'de', t: (k) => k });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = document.documentElement;
    root.style.setProperty('--color-text-primary', 'rgb(1, 2, 3)');
    try {
      const chart = await manager.create(host, 'node-diagram', { showModebar: false, nodes: [A], links: [] });
      chart.render();
      root.style.setProperty('--color-text-primary', 'rgb(9, 9, 9)');
      handlers['theme:changed']();
      assertEqual(host.querySelector('text[data-part="line"]').getAttribute('fill'), 'rgb(9, 9, 9)');
      manager.destroy(chart);
    } finally {
      root.style.removeProperty('--color-text-primary');
      host.remove();
    }
  });
});

suite('node-diagram — lifecycle', () => {
  test('render after destroy (late rAF) is a silent no-op', () => {
    const { chart, host } = mount({ nodes: [A], links: [] });
    chart.destroy();
    host.remove();
    const original = console.error;
    let errors = 0;
    console.error = () => { errors++; };
    try { chart.render(); } finally { console.error = original; }
    assertEqual(errors, 0);
  });

  test('30-link update stays within one frame budget', () => {
    const links = Array.from({ length: 30 }, (_, i) => ({
      from: `p${i}`, to: `c${i}`, shape: 'curve', x1: i * 10, y1: 0, x2: i * 10 + 40, y2: 80, highlight: i === 3,
    }));
    const { chart, done } = mount({ nodes: [], links, origin: 'zero', padding: 0, highlightClass: 'hl' });
    const runs = 50;
    const t0 = performance.now();
    for (let i = 0; i < runs; i++) chart.update({ links });
    const avg = (performance.now() - t0) / runs;
    console.info(`[node-diagram] 30-link update: ${avg.toFixed(2)} ms`);
    assertTrue(avg < 16, `avg ${avg.toFixed(2)} ms per update`);
    done();
  });
});

const P = { id: 'p', x: 0, y: 0, w: 100, h: 40 };
const Q = { id: 'q', x: 200, y: 0, w: 100, h: 40 };

suite('node-diagram — node shapes', () => {
  test('ellipse and hexagon nodes render as <ellipse> and a six-point <polygon>', () => {
    const { svg, done } = mount({ nodes: [{ ...A, shape: 'ellipse' }, { ...B, shape: 'hexagon' }], links: [] });
    const ell = svg.querySelector('ellipse[data-part="node"]');
    assertDeepEqual(['cx', 'cy', 'rx', 'ry'].map((k) => Number(ell.getAttribute(k))), [90, 55, 50, 25]);
    const poly = svg.querySelector('polygon[data-part="node"]');
    assertEqual(poly.getAttribute('points').trim().split(/\s+/).length, 6);
    assertEqual(svg.querySelectorAll('rect[data-part="node"]').length, 0);
    done();
  });

  test('align: center centres the lines; highlight adds the highlight class to the node', () => {
    const n = { ...A, align: 'center', highlight: true };
    const { svg, done } = mount({ nodes: [n], links: [], highlightClass: 'hl' });
    const line = svg.querySelector('text[data-part="line"]');
    assertEqual(line.getAttribute('text-anchor'), 'middle');
    assertEqual(Number(line.getAttribute('x')), 90);
    assertTrue(svg.querySelector('[data-part="node"]').classList.contains('hl'));
    done();
  });
});

suite('node-diagram — straight links', () => {
  test('a straight link renders between the box borders', () => {
    const { svg, done } = mount({ nodes: [P, Q], links: [{ from: 'p', to: 'q', shape: 'straight' }] });
    assertEqual(paths(svg)[0].getAttribute('d'), 'M 100 20 L 200 20');
    done();
  });
});

/** "M x y L x y …" → [[x, y], …] */
function points(d) {
  const nums = d.replace(/[ML]/g, ' ').trim().split(/\s+/).map(Number);
  const out = [];
  for (let i = 0; i < nums.length; i += 2) out.push([nums[i], nums[i + 1]]);
  return out;
}

suite('node-diagram — link decorations', () => {
  test('regression: a link without new fields renders exactly as before', () => {
    const { svg, done } = mount({ nodes: [A, B], links: [{ from: 'a', to: 'b', shape: 'curve' }] });
    assertEqual(svg.querySelector('defs'), null, 'no <defs>');
    assertEqual(svg.querySelector('[data-part="link-label"]'), null, 'no label');
    assertDeepEqual(paths(svg)[0].getAttributeNames().sort(), ['d', 'data-part', 'fill', 'stroke', 'stroke-width']);
    done();
  });

  test('arrow: end adds a marker in the link colour', () => {
    const { svg, done } = mount({ nodes: [P, Q], links: [{ from: 'p', to: 'q', shape: 'straight', arrow: 'end', color: 'rgb(1, 2, 3)' }] });
    const path = paths(svg)[0];
    const id = path.getAttribute('marker-end').match(/^url\(#(.+)\)$/)[1];
    const marker = svg.querySelector(`defs marker[id="${id}"]`);
    assertTrue(marker !== null, 'marker exists');
    assertEqual(marker.querySelector('path').getAttribute('fill'), path.getAttribute('stroke'));
    done();
  });

  test('marker ids are unique across chart instances', () => {
    const link = { from: 'p', to: 'q', shape: 'straight', arrow: 'end' };
    const one = mount({ nodes: [P, Q], links: [link] });
    const two = mount({ nodes: [P, Q], links: [link] });
    const id1 = one.svg.querySelector('marker').id;
    const id2 = two.svg.querySelector('marker').id;
    assertTrue(id1 !== id2, `distinct ids (${id1} vs ${id2})`);
    one.done(); two.done();
  });

  test('style dashed and bold; explicit dash/width win', () => {
    const { svg, done } = mount({ nodes: [P, Q], links: [
      { from: 'p', to: 'q', shape: 'straight', style: 'dashed' },
      { from: 'p', to: 'q', shape: 'straight', style: 'dashed', dash: '2 2' },
      { from: 'p', to: 'q', shape: 'straight', style: 'bold' },
      { from: 'p', to: 'q', shape: 'straight', style: 'bold', width: 5 },
    ] });
    const [d1, d2, b1, b2] = paths(svg);
    assertEqual(d1.getAttribute('stroke-dasharray'), '6 4');
    assertEqual(d2.getAttribute('stroke-dasharray'), '2 2');
    assertEqual(b1.getAttribute('stroke-width'), '3');
    assertEqual(b2.getAttribute('stroke-width'), '5');
    done();
  });

  test('style wave draws the wave path', () => {
    const { svg, done } = mount({ nodes: [P, Q], links: [{ from: 'p', to: 'q', shape: 'straight', style: 'wave' }] });
    assertEqual(paths(svg)[0].getAttribute('d'), wavePath({ x1: 100, y1: 20, x2: 200, y2: 20 }));
    done();
  });

  test('label sits at the midpoint on a background; empty label draws nothing', () => {
    const { svg, done } = mount({ nodes: [P, Q], links: [
      { from: 'p', to: 'q', shape: 'straight', label: 'entfernt' },
      { from: 'q', to: 'p', shape: 'straight', label: '' },
    ] });
    const texts = svg.querySelectorAll('[data-part="link-label"]');
    assertEqual(texts.length, 1);
    assertEqual(texts[0].textContent, 'entfernt');
    assertEqual(texts[0].getAttribute('x'), '150');
    assertEqual(svg.querySelectorAll('[data-part="link-label-bg"]').length, 1);
    done();
  });

  test('link.id is written as data-id', () => {
    const { svg, done } = mount({ nodes: [P, Q], links: [{ id: 'f1', from: 'p', to: 'q', shape: 'straight' }] });
    assertEqual(paths(svg)[0].getAttribute('data-id'), 'f1');
    assertEqual(svg.querySelectorAll('[data-id="f1"]').length, 1, 'no label, no label data-id');
    done();
  });

  test('label background and text carry the link id', () => {
    const { svg, done } = mount({ nodes: [P, Q], links: [{ id: 'f1', from: 'p', to: 'q', shape: 'straight', label: 'hält' }] });
    assertEqual(svg.querySelector('[data-part="link-label-bg"]').getAttribute('data-id'), 'f1');
    assertEqual(svg.querySelector('[data-part="link-label"]').getAttribute('data-id'), 'f1');
    done();
  });
});

suite('node-diagram — bent links (via)', () => {
  const VIA = { x: 150, y: 100 };

  test('a bent link runs through the via point, the label sits on it', () => {
    const { svg, done } = mount({ nodes: [P, Q], links: [{ from: 'p', to: 'q', shape: 'straight', via: VIA, label: 'hält', arrow: 'end' }] });
    assertEqual(paths(svg)[0].getAttribute('d'), 'M 75 40 L 150 100 L 225 40');
    const text = svg.querySelector('[data-part="link-label"]');
    assertEqual(text.getAttribute('x'), '150');
    assertEqual(text.getAttribute('y'), '104');
    done();
  });

  test('a bent wave starts, kinks and ends on the points and keeps its end tail', () => {
    const { svg, done } = mount({ nodes: [P, Q], links: [{ from: 'p', to: 'q', shape: 'straight', via: VIA, style: 'wave' }] });
    const d = paths(svg)[0].getAttribute('d');
    assertEqual((d.match(/M/g) || []).length, 1, 'one continuous path');
    const pts = points(d);
    assertDeepEqual(pts[0], [75, 40]);
    assertTrue(pts.some(([x, y]) => x === 150 && y === 100), 'passes the via point');
    assertDeepEqual(pts[pts.length - 1], [225, 40]);
    done();
  });

});

suite('node-diagram — label drag', () => {
  const N1 = { id: 'n1', x: 20, y: 20, w: 60, h: 40 };
  const N2 = { id: 'n2', x: 220, y: 20, w: 60, h: 40 };
  const link = () => ({ id: 'f1', from: 'n1', to: 'n2', shape: 'straight', label: 'hält', x1: 80, y1: 40, x2: 220, y2: 40 });
  const pe = (type, x, y, extra = {}) => new PointerEvent(type, { bubbles: true, pointerId: 1, isPrimary: true, button: 0, clientX: x, clientY: y, ...extra });

  /** Mount with a recording onCommand; roles default to both. */
  function setup(roles = ['moveLabel', 'select'], withCommand = true) {
    const calls = [];
    const config = { nodes: [N1, N2], links: [link()], padding: 0, origin: 'zero' };
    if (withCommand) {
      config.onCommand = async (role, args) => { calls.push([role, args]); };
      config.commandRoles = roles;
    }
    const m = mount(config);
    const label = m.svg.querySelector('[data-part="link-label"][data-id="f1"]');
    const linkD = () => m.svg.querySelector('path[data-part="link"][data-id="f1"]').getAttribute('d');
    return { ...m, calls, config, label, linkD };
  }

  test('ziehen meldet geklemmt', () => {
    const t = setup();
    t.label.dispatchEvent(pe('pointerdown', 100, 100));
    window.dispatchEvent(pe('pointermove', -400, -400));
    window.dispatchEvent(pe('pointerup', -400, -400));
    assertDeepEqual(t.calls, [['moveLabel', { id: 'f1', x: 0, y: 0 }]]);
    t.done();
  });

  test('vorschau knickt, das Modell bleibt', () => {
    const t = setup();
    assertEqual((t.linkD().match(/L/g) || []).length, 1);
    t.label.dispatchEvent(pe('pointerdown', 100, 100));
    window.dispatchEvent(pe('pointermove', 100, 140));
    assertEqual((t.linkD().match(/L/g) || []).length, 2, 'drei Punkte');
    assertEqual(t.config.links[0].via, undefined);
    assertEqual(t.config.links[0].x1, 80);
    window.dispatchEvent(pe('pointerup', 100, 140));
    t.done();
  });

  test('unter Schwelle ist Klick', () => {
    const t = setup();
    t.label.dispatchEvent(pe('pointerdown', 100, 100));
    window.dispatchEvent(pe('pointermove', 103, 100));
    window.dispatchEvent(pe('pointerup', 103, 100));
    assertDeepEqual(t.calls, [['select', { id: 'f1' }]]);
    t.done();
  });

  test('escape bricht ab, ebenso pointercancel', () => {
    const t = setup();
    const straight = t.linkD();
    t.label.dispatchEvent(pe('pointerdown', 100, 100));
    window.dispatchEvent(pe('pointermove', 100, 150));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assertEqual(t.linkD(), straight);
    window.dispatchEvent(pe('pointerup', 100, 150));
    assertDeepEqual(t.calls, []);
    const label = t.svg.querySelector('[data-part="link-label"]');
    label.dispatchEvent(pe('pointerdown', 100, 100));
    window.dispatchEvent(pe('pointermove', 100, 150));
    window.dispatchEvent(pe('pointercancel', 100, 150));
    assertEqual(t.linkD(), straight);
    window.dispatchEvent(pe('pointerup', 100, 150));
    assertDeepEqual(t.calls, []);
    t.done();
  });

  test('überlebt render', () => {
    const t = setup();
    t.label.dispatchEvent(pe('pointerdown', 100, 100));
    window.dispatchEvent(pe('pointermove', 100, 150));
    t.chart.render();
    window.dispatchEvent(pe('pointerup', 100, 150));
    assertEqual(t.calls.length, 1);
    assertEqual(t.calls[0][0], 'moveLabel');
    t.done();
  });

  test('ohne onCommand nichts ziehbar', () => {
    const t = setup([], false);
    const straight = t.linkD();
    t.label.dispatchEvent(pe('pointerdown', 100, 100));
    window.dispatchEvent(pe('pointermove', 100, 150));
    assertEqual(t.linkD(), straight);
    window.dispatchEvent(pe('pointerup', 100, 150));
    assertDeepEqual(t.calls, []);
    assertEqual(t.label.getAttribute('cursor'), null);
    t.done();
  });

  test('nur select belegt: ziehen wirkungslos, Klick meldet select', () => {
    const t = setup(['select']);
    const straight = t.linkD();
    t.label.dispatchEvent(pe('pointerdown', 100, 100));
    window.dispatchEvent(pe('pointermove', 100, 150));
    assertEqual(t.linkD(), straight);
    window.dispatchEvent(pe('pointerup', 100, 150));
    assertDeepEqual(t.calls, []);
    t.label.dispatchEvent(pe('pointerdown', 100, 100));
    window.dispatchEvent(pe('pointerup', 100, 100));
    assertDeepEqual(t.calls, [['select', { id: 'f1' }]]);
    t.done();
  });
});
