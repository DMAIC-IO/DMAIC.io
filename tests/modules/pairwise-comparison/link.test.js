/**
 * Tests for modules/pairwise-comparison/domain/link.js — the nodes of one tree
 * level as candidates, what changed in the tree since the criteria were
 * linked, and whether a selection names the same nodes. Plus the phases the
 * descriptor allows.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { candidates, linkStatus, nameHints, sameNodes } from '../../../js/modules/pairwise-comparison/domain/link.js';
import descriptor from '../../../js/modules/pairwise-comparison/module.js';
import { CYCLES } from '../../../js/core/cycles/cycles.js';

const VOCS = [
  { id: 'v1', text: 'Too slow', needs: [
    { id: 'n1', text: 'Fast', drivers: [
      { id: 'd1', text: 'Lead time', type: 'ctd', requirements: [{ id: 'r1', text: '30 min' }] },
    ] },
    { id: 'n2', text: '  ', drivers: [] },
  ] },
  { id: 'v2', text: 'Cold', needs: [{ id: 'n3', text: 'Fast', drivers: [] }] },
];
const crit = (nodeId, text, path) => ({ nodeId, text, path });

suite('pairwise-comparison link — candidates', () => {
  test('needs in tree order with the voice as path, without empty texts', () => {
    assertDeepEqual(candidates(VOCS, 'need'), [crit('n1', 'Fast', 'Too slow'), crit('n3', 'Fast', 'Cold')]);
  });
  test('drivers and requirements carry the full path', () => {
    assertDeepEqual(candidates(VOCS, 'driver'), [crit('d1', 'Lead time', 'Too slow › Fast')]);
    assertDeepEqual(candidates(VOCS, 'req'), [crit('r1', '30 min', 'Too slow › Fast › Lead time')]);
  });
  test('outer spaces of imported texts are dropped, in the name and in the path', () => {
    const vocs = [{ id: 'v', text: ' Slow ', needs: [{ id: 'n', text: ' Fast  ', drivers: [
      { id: 'd', text: '\tTime ', requirements: [] },
    ] }] }];
    assertDeepEqual(candidates(vocs, 'need'), [crit('n', 'Fast', 'Slow')]);
    assertDeepEqual(candidates(vocs, 'driver'), [crit('d', 'Time', 'Slow › Fast')]);
  });
  test('no tree, no candidates', () => {
    assertDeepEqual(candidates([], 'need'), []);
  });
});

suite('pairwise-comparison link — linkStatus', () => {
  test('unchanged nodes and typed criteria report nothing', () => {
    const c = [crit('n1', 'Fast', 'Too slow'), crit(null, 'Typed', '')];
    assertDeepEqual(linkStatus(c, VOCS, 'need'), { renamed: [], goneIds: [] });
  });
  test('another text or another path counts as renamed, with the current values', () => {
    const c = [crit('n1', 'Quick', 'Too slow'), crit('n3', 'Fast', 'Old voice')];
    assertDeepEqual(linkStatus(c, VOCS, 'need').renamed, [crit('n1', 'Fast', 'Too slow'), crit('n3', 'Fast', 'Cold')]);
  });
  test('a missing node and an emptied node are gone', () => {
    const c = [crit('nX', 'Lost', 'V'), crit('n2', 'Emptied', 'Too slow')];
    assertDeepEqual(linkStatus(c, VOCS, 'need'), { renamed: [], goneIds: ['nX', 'n2'] });
  });
});

suite('pairwise-comparison link — nameHints', () => {
  test('distinct names need no hint', () => {
    assertDeepEqual(nameHints([crit('n1', 'Fast', 'A'), crit('n2', 'Hot', 'B')]), ['', '']);
  });
  test('same names get the nearest ancestor that tells them apart', () => {
    assertDeepEqual(nameHints([crit('n1', 'Fast', 'A'), crit('n2', 'Hot', 'A'), crit('n3', 'Fast', 'B')]), ['A', '', 'B']);
    assertDeepEqual(nameHints([crit('d1', 'Time', 'A › Fast'), crit('d2', 'Time', 'B › Fast')]), ['A', 'B']);
  });
  test('no single ancestor tells all apart: the whole path', () => {
    const c = [crit('d1', 'Time', 'A › Fast'), crit('d2', 'Time', 'A › Hot'), crit('d3', 'Time', 'B › Hot')];
    assertDeepEqual(nameHints(c), ['A › Fast', 'A › Hot', 'B › Hot']);
  });
  test('a typed criterion of the same name stays bare, the node gets its hint', () => {
    assertDeepEqual(nameHints([crit(null, 'Fast', ''), crit('n1', 'Fast', 'A')]), ['', 'A']);
  });
});

suite('pairwise-comparison link — sameNodes', () => {
  const c = [crit(null, 'Typed', ''), crit('n1', 'A', ''), crit('n2', 'B', '')];
  test('order and texts do not matter, typed criteria are ignored', () => {
    assertEqual(sameNodes(c, [crit('n2', 'x', ''), crit('n1', 'y', '')]), true);
  });
  test('one node more, less or another differs', () => {
    assertEqual(sameNodes(c, [crit('n1', 'A', '')]), false);
    assertEqual(sameNodes(c, [crit('n1', 'A', ''), crit('n3', 'B', '')]), false);
    assertEqual(sameNodes(c, [crit('n1', 'A', ''), crit('n2', 'B', ''), crit('n3', 'C', '')]), false);
  });
});

suite('pairwise-comparison descriptor — phases', () => {
  test('every phase of each cycle is allowed, the default comes first', () => {
    for (const [id, def] of Object.entries(descriptor.cycles)) {
      const ids = CYCLES[id].phases.map((p) => p.id);
      assertDeepEqual([...def.allowedPhases].sort(), [...ids].sort(), id);
      assertEqual(def.allowedPhases[0], def.phase, id);
    }
  });
});
