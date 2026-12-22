/**
 * VoC → CTx tree with the real pairwise comparison and Kano, both linked to
 * it: reading any of them ends. Only the tree reads the others in a derived
 * value; a derived of pairwise comparison or Kano reading the tree would loop.
 */
import { suite, test, assertDeepEqual, assertEqual } from '../../test-utils.js';
import { createInstances } from '../../../js/core/instances.js';
import { createSource, registerReader } from '../../../js/core/source.js';
import { makeBus, makeState, makeWorkspace } from '../../helpers/instances-setup.js';
import tree from '../../../js/modules/voc-ctx-tree/viewmodel/viewmodel.js';
import pairwise from '../../../js/modules/pairwise-comparison/viewmodel/viewmodel.js';
import kano from '../../../js/modules/kano/viewmodel/viewmodel.js';

const NODES = [['n1', 'Fast'], ['n2', 'Hot'], ['n3', 'Cheap']];
const V = (version) => ({ _schema: { version } });
const STATES = {
  t1: { ...V('1.0'), vocs: [{ id: 'v1', text: 'Voice', source: '', needs: NODES.map(([id, text]) => ({ id, text, drivers: [] })) }] },
  p1: {
    ...V('2.0'),
    criteria: NODES.map(([nodeId, text]) => ({ text, nodeId, path: 'Voice' })),
    source: { instanceId: 't1', level: 'need' },
    matrix: [[0, 1, 1], [0, 0, 1], [0, 0, 0]], pairs: [[0, 1], [0, 2], [1, 2]], currentPair: 3,
  },
  k1: {
    ...V('1.0'),
    source: { instanceId: 't1', level: 'need' },
    items: [{ id: 'i1', nodeId: 'n1', label: 'Fast', path: 'Voice', missing: false }],
    respondents: [{ id: 'r1', name: 'Ada' }],
    answers: { r1: { i1: { f: 1, d: 5, w: null } } },
  },
};

suite('voc-ctx-tree: reading across modules', () => {
  test('tree, comparison and Kano linked to each other: every read ends', async () => {
    const bus = makeBus();
    const phases = {
      define: [{ instanceId: 't1', moduleId: 'voc-ctx-tree', order: 0 }, { instanceId: 'k1', moduleId: 'kano', order: 1 }],
      analyze: [{ instanceId: 'p1', moduleId: 'pairwise-comparison', order: 0 }],
    };
    const sm = makeState({ phases, states: structuredClone(STATES), bus });
    const mods = { 'voc-ctx-tree': tree, 'pairwise-comparison': pairwise, kano };
    const svc = createInstances({
      stateManager: sm, workspace: makeWorkspace(), eventBus: bus, createSource: () => createSource(sm),
      moduleRegistry: { loadModule: async (id) => mods[id], getLoaded: (id) => mods[id], loadRedactor: async () => null, redactorOf: () => null },
    });
    registerReader(sm, svc.readSync, svc.load);
    const read = await svc.read('t1', { fields: ['vocs'] });
    assertEqual(read.vocs[0].needs.length, 3);
    assertDeepEqual(read.priorities.map((p) => [p.nodeId, p.ranks[0]?.rank, p.kano[0]?.category]), [['n1', 1, 'O'], ['n2', 2, undefined], ['n3', 3, undefined]]);
    assertDeepEqual(read.unreadPriorities, []);
    assertEqual((await svc.read('p1')).result.ranking.length, 3);
    assertEqual((await svc.read('k1')).source.instanceId, 't1');
  });
});
