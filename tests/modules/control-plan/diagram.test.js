/**
 * Control plan: the flowchart of a reaction plan (domain/diagram.js) — the
 * order of the nodes, the branches of a check, wrapping of long texts, and
 * that no line of a "no" branch crosses a node or lies on another branch.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { ocapDiagram } from '../../../js/modules/control-plan/domain/diagram.js';

const LABELS = { start: 'Signal', end: 'Ende', yes: 'Ja', no: 'Nein' };
const step = (id, p = {}) => ({ id, text: id, responsible: '', kind: 'action', noTo: null, ...p });
const draw = (...steps) => ocapDiagram(steps, LABELS);
const texts = (node) => node.lines.map((l) => l.text);
/** The segments of the "no" branch of a check in drawing order. */
const branch = (d, id) => d.links.filter((l) => l.id.startsWith(`no-${id}-`));
/** The pairs of the main column. */
const flow = (d) => d.links.filter((l) => l.id.startsWith('next-')).map((l) => [l.from, l.to, l.label ?? '']);

suite('control-plan flowchart', () => {
  test('without a step there is no diagram', () => {
    assertEqual(draw(), null);
  });

  test('actions run from the signal to the end in list order, below each other', () => {
    const d = draw(step('a'), step('b', { responsible: 'Operator' }));
    assertDeepEqual(d.nodes.map((n) => n.id), ['start', 'step-a', 'step-b', 'end']);
    assertDeepEqual(d.nodes.map((n) => n.shape), ['ellipse', 'rect', 'rect', 'ellipse']);
    assertDeepEqual(flow(d), [['start', 'step-a', ''], ['step-a', 'step-b', ''], ['step-b', 'end', '']]);
    assertEqual(d.links.length, 3);
    assertDeepEqual(texts(d.nodes[1]), ['1. a']);
    assertDeepEqual(texts(d.nodes[2]), ['2. b', 'Operator']);
    d.nodes.forEach((n, i) => {
      if (i > 0) assertTrue(n.y > d.nodes[i - 1].y + d.nodes[i - 1].h, `${n.id} below`);
      assertEqual(n.x + n.w / 2, d.nodes[0].x + d.nodes[0].w / 2, `${n.id} centred`);
    });
  });

  test('a check is a hexagon: yes leads on, no to its target with one arrow and one label', () => {
    const d = draw(step('a', { kind: 'check', noTo: 'c' }), step('b'), step('c'));
    assertEqual(d.nodes[1].shape, 'hexagon');
    assertDeepEqual(flow(d)[1], ['step-a', 'step-b', 'Ja']);
    const no = branch(d, 'a');
    assertTrue(no.every((l) => l.from === 'step-a' && l.to === 'step-c'));
    assertDeepEqual(no.map((l) => l.label).filter(Boolean), ['Nein']);
    assertDeepEqual(no.map((l) => l.arrow ?? ''), [...no.slice(1).map(() => ''), 'end']);
    no.slice(1).forEach((l, i) => assertDeepEqual([l.x1, l.y1], [no[i].x2, no[i].y2], 'segments join'));
  });

  test('no without a target leads to the end, also from the only step', () => {
    const d = draw(step('a', { kind: 'check' }));
    assertDeepEqual(flow(d), [['start', 'step-a', ''], ['step-a', 'end', 'Ja']]);
    assertTrue(branch(d, 'a').every((l) => l.to === 'end'));
  });

  test('the target of an action has no effect', () => {
    assertEqual(branch(draw(step('a', { noTo: 'b' }), step('b')), 'a').length, 0);
  });

  test('missing fields draw like an action, a check without target leads to the end', () => {
    const old = { id: 'a', text: 'a', responsible: '' };
    assertDeepEqual(draw(old), draw(step('a')));
    assertDeepEqual(draw({ ...old, kind: 'check' }), draw(step('a', { kind: 'check' })));
  });

  test('branches stay beside the column and never lie on each other', () => {
    const d = draw(
      step('a', { kind: 'check', noTo: 'd' }), step('b', { kind: 'check', noTo: 'a' }),
      step('c', { kind: 'check', noTo: 'd' }), step('d', { kind: 'check', noTo: 'a' }), step('e', { kind: 'check' }),
    );
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const segments = ids.flatMap((id) => branch(d, id).map((l) => ({ ...l, id })));
    const right = Math.max(...d.nodes.map((n) => n.x + n.w));
    const vertical = segments.filter((s) => s.x1 === s.x2);
    assertEqual(vertical.length, ids.length, 'one lane per check');
    assertTrue(vertical.every((s) => s.x1 > right), 'lanes right of every node');
    assertEqual(new Set(vertical.map((s) => s.x1)).size, ids.length, 'every lane has its own place');
    const horizontal = segments.filter((s) => s.x1 !== s.x2);
    assertTrue(horizontal.every((s) => s.y1 === s.y2), 'only horizontal and vertical');
    for (const s of horizontal) {
      for (const o of horizontal) {
        if (o.id !== s.id) assertTrue(o.y1 !== s.y1, `${s.id} and ${o.id} share a height`);
      }
      for (const n of d.nodes) {
        const inside = s.y1 > n.y && s.y1 < n.y + n.h;
        if (inside) assertTrue(Math.min(s.x1, s.x2) > n.x + n.w / 2, `${s.id} runs into ${n.id}`);
      }
    }
  });

  test('a branch starts and ends on the outline of its nodes', () => {
    const d = draw(step('a', { kind: 'check', noTo: 'b' }), step('b'), step('c', { kind: 'check' }));
    const a = d.nodes[1], b = d.nodes[2], end = d.nodes[4];
    assertDeepEqual([branch(d, 'a')[0].x1, branch(d, 'a')[0].y1], [a.x + a.w, a.y + a.h / 2]);
    assertEqual(branch(d, 'a').at(-1).x2, b.x + b.w);
    const last = branch(d, 'c').at(-1);
    const dx = (last.x2 - (end.x + end.w / 2)) / (end.w / 2), dy = (last.y2 - (end.y + end.h / 2)) / (end.h / 2);
    assertTrue(Math.abs(dx * dx + dy * dy - 1) < 0.01, 'on the ellipse');
  });

  test('long texts and words wrap, nothing is cut, and the node grows', () => {
    const text = 'Stop the machine, quarantine the last parts since the signal and tell the supervisor';
    const word = 'x'.repeat(90);
    const d = draw(step('a', { text }), step('b', { text: word }));
    const [, a, b] = d.nodes;
    assertTrue(a.lines.length > 1);
    assertEqual(texts(a).join(' '), `1. ${text}`);
    assertEqual(texts(b).join('').replace(/\s/g, ''), `2.${word}`);
    assertTrue(a.h > draw(step('a')).nodes[1].h);
  });
});
