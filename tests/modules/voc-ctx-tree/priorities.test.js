/**
 * VoC → CTx tree: rank and Kano category per node, read from the pairwise
 * comparisons and Kano analyses linked to a tree (domain/priorities.js).
 */
import { suite, test, assertDeepEqual, assertEqual } from '../../test-utils.js';
import { State } from '../../../js/modules/voc-ctx-tree/domain/model.js';
import { collectPriorities } from '../../../js/modules/voc-ctx-tree/domain/priorities.js';
import { evaluateDerived } from '../../../js/core/derived.js';

const VOCS = [
  {
    id: 'v1', text: 'Too slow', source: '', needs: [
      { id: 'n1', text: 'Fast', drivers: [{ id: 'd1', text: 'Time', type: 'ctq', requirements: [{ id: 'r1', text: '30 min', target: '', measure: '' }] }] },
      { id: 'n2', text: 'Same text', drivers: [] },
    ],
  },
  { id: 'v2', text: 'Cold', source: '', needs: [{ id: 'n3', text: 'Same text', drivers: [] }] },
];
const LINK = { instanceId: 't1', level: 'need' };
/** @param {Array<[string|null, number|null]>} pairs `[nodeId, rank]` */
const pairwise = (pairs, source = LINK) => ({ source, result: { ranking: pairs.map(([nodeId, rank]) => ({ nodeId, rank })) } });
/** @param {Array<[string, string|null, boolean?]>} rows `[nodeId, category, tie]` */
const kano = (rows, source = LINK) => ({
  source,
  items: rows.map(([nodeId], i) => ({ id: `i${i}`, nodeId })),
  evaluation: { rows: rows.map(([, category, tie = false], i) => ({ itemId: `i${i}`, category, tie })).reverse() },
});

/**
 * A project: instance id → `[moduleId, read form | error code]`.
 * @param {Record<string, [string, any]>} project
 */
function source(project) {
  const reads = [];
  return {
    reads,
    list: ({ modules } = {}) => Object.entries(project)
      .filter(([, [moduleId]]) => !modules || modules.includes(moduleId))
      .map(([instanceId, [moduleId]]) => ({ instanceId, moduleId, phase: 'define' })),
    read(id, options) {
      reads.push([id, options]);
      const value = project[id][1];
      if (typeof value === 'string') throw Object.assign(new Error(value), { code: value });
      return value;
    },
    ensureLoaded: async () => false,
  };
}
const TREE = { t1: ['voc-ctx-tree', {}] };
const collect = (project) => collectPriorities(VOCS, source({ ...TREE, ...project }));

suite('voc-ctx-tree priorities', () => {
  test('nothing linked: empty', () => {
    assertDeepEqual(collect({}), { priorities: [], unread: [] });
  });

  test('ranks in tree order, `of` counts all compared criteria, typed ones have no node', () => {
    const { priorities } = collect({ p1: ['pairwise-comparison', pairwise([['n3', 1], [null, 2], ['n1', 3]])] });
    assertDeepEqual(priorities, [
      { nodeId: 'n1', ranks: [{ instanceId: 'p1', rank: 3, of: 3 }], kano: [] },
      { nodeId: 'n3', ranks: [{ instanceId: 'p1', rank: 1, of: 3 }], kano: [] },
    ]);
  });

  test('two nodes with equal text get their own ranks', () => {
    const { priorities } = collect({ p1: ['pairwise-comparison', pairwise([['n2', 1], ['n3', 2]])] });
    assertDeepEqual(priorities.map((p) => [p.nodeId, p.ranks[0].rank]), [['n2', 1], ['n3', 2]]);
  });

  test('drivers and requirements carry entries too; nodes gone from the tree do not', () => {
    const { priorities } = collect({ p1: ['pairwise-comparison', pairwise([['r1', 1], ['d1', 2], ['gone', 3]])] });
    assertDeepEqual(priorities.map((p) => p.nodeId), ['d1', 'r1']);
    assertEqual(priorities[0].ranks[0].of, 3);
  });

  test('two comparisons: two entries in project order', () => {
    const { priorities } = collect({
      p2: ['pairwise-comparison', pairwise([['n1', 2]])],
      p1: ['pairwise-comparison', pairwise([['n1', 1]])],
    });
    assertDeepEqual(priorities[0].ranks.map((r) => r.instanceId), ['p2', 'p1']);
  });

  test('Kano: category and tie joined through the item; no category, no entry', () => {
    const { priorities } = collect({ k1: ['kano', kano([['n1', 'M', true], ['n2', null], ['n3', 'O']])] });
    assertDeepEqual(priorities, [
      { nodeId: 'n1', ranks: [], kano: [{ instanceId: 'k1', category: 'M', tie: true }] },
      { nodeId: 'n3', ranks: [], kano: [{ instanceId: 'k1', category: 'O', tie: false }] },
    ]);
  });

  test('unfinished comparison, null rank, no link and an unknown tree are ignored', () => {
    assertDeepEqual(collect({
      p1: ['pairwise-comparison', { source: LINK, result: null }],
      p2: ['pairwise-comparison', pairwise([['n1', null]])],
      p3: ['pairwise-comparison', pairwise([['n1', 1]], { instanceId: null, level: 'need' })],
      p4: ['pairwise-comparison', pairwise([['n1', 1]], { instanceId: 'deleted', level: 'need' })],
      k1: ['kano', kano([['n1', 'M']], { instanceId: null, level: 'need' })],
    }), { priorities: [], unread: [] });
  });

  test('not loaded: listed as unread; another read error skips only that instance', () => {
    assertDeepEqual(collect({
      p1: ['pairwise-comparison', 'not_loaded'],
      k1: ['kano', 'broken'],
      k2: ['kano', kano([['n1', 'A']])],
    }), { priorities: [{ nodeId: 'n1', ranks: [], kano: [{ instanceId: 'k2', category: 'A', tie: false }] }], unread: ['p1'] });
  });

  test('every read names its fields', () => {
    const src = source({ ...TREE, p1: ['pairwise-comparison', pairwise([])], k1: ['kano', kano([])] });
    collectPriorities(VOCS, src);
    assertDeepEqual(src.reads, [
      ['p1', { fields: ['source', 'result'] }],
      ['k1', { fields: ['source', 'items', 'evaluation'] }],
    ]);
  });

  test('the model derives both values', () => {
    const m = State.fromJSON({ _schema: { version: '1.0' }, vocs: VOCS });
    const src = source({ ...TREE, p1: ['pairwise-comparison', pairwise([['n1', 1]])], k1: ['kano', 'not_loaded'] });
    const d = evaluateDerived(m, src);
    assertDeepEqual(d.priorities, [{ nodeId: 'n1', ranks: [{ instanceId: 'p1', rank: 1, of: 1 }], kano: [] }]);
    assertDeepEqual(d.unreadPriorities, ['k1']);
  });
});
