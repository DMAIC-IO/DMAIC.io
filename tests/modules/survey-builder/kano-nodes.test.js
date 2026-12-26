/**
 * Survey builder: rows of a Kano question that came from the VoC tree keep
 * their node when they are handed over to Kano. The stacks run against the
 * real Kano model; what the tree shows is read by its own `collectPriorities`.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { planKanoNodes } from '../../../js/modules/survey-builder/domain/handover/kano-nodes.js';
import { kanoOwnEntries, kanoStack } from '../../../js/modules/survey-builder/domain/handover/kano.js';
import { State as KanoState } from '../../../js/modules/kano/domain/model.js';
import { evaluation } from '../../../js/modules/kano/domain/evaluate.js';
import { diff, flatten } from '../../../js/modules/kano/domain/link.js';
import { collectPriorities } from '../../../js/modules/voc-ctx-tree/domain/priorities.js';

const copy = (v) => JSON.parse(JSON.stringify(v));
const VOCS = [{
  id: 'v1', text: 'Too slow', source: '', needs: [
    { id: 'n1', text: 'Fast', drivers: [{ id: 'd1', text: 'Time', type: 'ctq', requirements: [{ id: 'q1', text: '30 min', target: '', measure: '' }] }] },
    { id: 'n2', text: 'Tidy', drivers: [] },
  ],
}];
const TREES = [{ instanceId: 'T', vocs: VOCS }];
const rowOf = (id, text) => ({ id, text });
const question = (rows, id = 'q') => ({ id, rows, importance: true });
const QUESTION = question([rowOf('a', 'Fast'), rowOf('b', 'Tidy'), rowOf('c', 'By hand')]);
const marker = (rowId, nodeId, over = {}) => ({ questionId: 'q', rowId, instanceId: 'T', nodeId, text: '', ...over });
const MARKERS = [marker('a', 'n1'), marker('b', 'n2')];
/** One response that finds every row attractive or a must. */
const answered = (q, name = 'one') => ({ id: name, recipientId: null, answers: { [q.id]: Object.fromEntries(q.rows.map((r) => [r.id, { f: 1, d: 3, w: null }])) } });

/** A Kano model with the given stored parts. */
const kanoWith = (over = {}) => KanoState.fromJSON({ ...copy(new KanoState().toJSON()), ...copy(over) });
const item = (id, nodeId, label) => ({ id, nodeId, label, path: 'Too slow', missing: false });

/** Runs a stack on the Kano model, all other steps are recorded. */
function run(kano, stack) {
  const values = new Map();
  const resolve = (v) => {
    if (Array.isArray(v)) return v.map(resolve);
    if (!v || typeof v !== 'object') return v;
    if (typeof v.$from === 'string') return values.get(v.$from);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolve(x)]));
  };
  let refs = null;
  for (const op of stack) {
    if (op.op === 'module.add') values.set(op.id, 'K');
    else if (op.op === 'instance.set') kano.options = { ...kano.options, ...op.values.options };
    else {
      const args = resolve(op.args[0]);
      if (op.module === 'kano') values.set(op.id, kano[op.method](args));
      else if (op.method === 'setKanoTransfer') refs = { itemIds: args.itemIds, respondentIds: args.respondentIds };
    }
  }
  return refs;
}

/**
 * One hand-over as the run does it.
 * @returns {{ kano: any, refs: any, unlinked: number, stack: any[] }}
 */
function handOver({ kano = null, refs = undefined, q = QUESTION, markers = MARKERS, trees = TREES, responses = null }) {
  const target = kano ?? new KanoState();
  const kanoRead = kano ? copy(kano.toJSON()) : null;
  const own = kanoRead ? kanoOwnEntries(kanoRead, refs) : { itemIds: [], respondentIds: [] };
  const nodes = planKanoNodes({ question: q, markers, trees, kanoRead, ownItemIds: own.itemIds });
  const stack = kanoStack({
    kanoId: kano ? 'K' : null, phase: 'define', kanoRead, question: q, responses: responses ?? [answered(q)], recipients: [], anonymous: true,
    respondentLabel: (n) => `R${n}`, surveyInstanceId: 'S', own, nodes,
  });
  return { kano: target, refs: run(target, stack), unlinked: nodes.unlinked, stack };
}

const nodesOf = (kano) => kano.items.map((i) => i.nodeId);
const answersOn = (kano, itemId) => Object.values(kano.answers).filter((a) => a[itemId]).length;
/** Node id → categories the tree shows. */
function shown(kano) {
  const src = {
    list: ({ modules }) => [{ instanceId: 'T', moduleId: 'voc-ctx-tree' }, { instanceId: 'K', moduleId: 'kano' }].filter((i) => modules.includes(i.moduleId)),
    read: () => ({ source: kano.source, items: kano.items, evaluation: evaluation(kano) }),
  };
  return Object.fromEntries(collectPriorities(VOCS, src).priorities.map((p) => [p.nodeId, p.kano.map((k) => k.category)]));
}

suite('survey-builder: rows from the VoC tree keep their node in Kano', () => {
  test('a new analysis is linked to the tree and shows its categories at the nodes', () => {
    const { kano, unlinked } = handOver({});
    assertDeepEqual(copy(kano.source), { instanceId: 'T', level: 'need' });
    assertDeepEqual(nodesOf(kano), ['n1', 'n2', null]);
    assertEqual(unlinked, 0);
    assertDeepEqual(shown(kano), { n1: ['A'], n2: ['A'] });
  });

  test('Kano finds nothing to rename or miss: name and path are those of its own comparison', () => {
    for (const [level, nodeId, text] of [['need', 'n1', 'Fast'], ['driver', 'd1', 'Time'], ['req', 'q1', '30 min']]) {
      const { kano } = handOver({ q: question([rowOf('a', text)]), markers: [marker('a', nodeId)] });
      assertEqual(kano.source.level, level);
      const d = diff(kano.items, flatten({ vocs: VOCS }, level));
      assertDeepEqual([d.renamed.length, d.missing.length], [0, 0], level);
    }
  });

  test('a question without rows from the tree sends no step for the tree', () => {
    const { stack, kano } = handOver({ markers: [marker('a', 'n1', { questionId: 'other' })] });
    assertDeepEqual(stack.filter((s) => /^setSource/.test(s.method)).map((s) => s.args[0]), [{ instanceId: null }]);
    assertDeepEqual(nodesOf(kano), [null, null, null]);
  });

  test('several levels: the one with most rows is linked, the others are counted', () => {
    const q = question([rowOf('a', 'Time'), rowOf('b', 'Fast'), rowOf('c', 'Tidy')]);
    const { kano, unlinked } = handOver({ q, markers: [marker('a', 'd1'), marker('b', 'n1'), marker('c', 'n2')] });
    assertEqual(kano.source.level, 'need');
    assertDeepEqual([nodesOf(kano), unlinked], [[null, 'n1', 'n2'], 1]);
  });

  test('a node or a tree that is gone gives an unlinked row', () => {
    const gone = handOver({ markers: [marker('a', 'n1'), marker('b', 'deleted')] });
    assertDeepEqual([nodesOf(gone.kano), gone.unlinked], [['n1', null, null], 1]);
    const noTree = handOver({ trees: [] });
    assertDeepEqual([noTree.kano.source.instanceId, nodesOf(noTree.kano), noTree.unlinked], [null, [null, null, null], 2]);
  });

  test('an analysis from an earlier hand-over without links gets them, its own entries replaced', () => {
    const kano = kanoWith({
      items: ['Fast', 'Tidy', 'By hand'].map((label, i) => ({ id: `i${i}`, nodeId: null, label, path: '', missing: false })),
      respondents: [{ id: 'r', name: 'R1' }], answers: { r: { i0: { f: 5, d: 1, w: null } } }, activeRespondentId: 'r',
    });
    const out = handOver({ kano, refs: { itemIds: ['i0', 'i1', 'i2'], respondentIds: ['r'] } });
    assertEqual(kano.items.length, 3);
    assertEqual(kano.respondents.length, 1);
    assertDeepEqual([kano.source.instanceId, out.unlinked], ['T', 0]);
    assertDeepEqual(shown(kano), { n1: ['A'], n2: ['A'] });
  });

  test('repeated: same features, one category per node, answers others gave to them stay', () => {
    const { kano, refs } = handOver({});
    const before = copy(kano.items);
    const other = kano.addRespondent({ name: 'Interview' });
    kano.setAnswer({ respondentId: other, itemId: before[0].id, field: 'f', value: 2 });
    const again = handOver({ kano, refs });
    assertDeepEqual(copy(kano.items).slice(0, 2), before.slice(0, 2));
    assertEqual(kano.items.length, 3);
    assertEqual(kano.respondents.length, 2);
    assertEqual(kano.answers[other][before[0].id].f, 2);
    assertEqual(answersOn(kano, before[0].id), 2);
    assertEqual(again.refs.itemIds.length, 3);
  });

  test('a renamed row renames its feature', () => {
    const { kano, refs } = handOver({});
    handOver({ kano, refs, q: question([rowOf('a', 'Faster'), ...QUESTION.rows.slice(1)]) });
    assertEqual(kano.items.find((i) => i.nodeId === 'n1').label, 'Faster');
  });

  test('a feature taken from the tree there gets the answers; it stays theirs', () => {
    const kano = kanoWith({ source: { instanceId: 'T', level: 'need' }, items: [item('k1', 'n1', 'Fast'), item('k2', 'n2', 'Tidy')] });
    const first = handOver({ kano });
    assertDeepEqual(nodesOf(kano), ['n1', 'n2', null]);
    assertEqual(first.refs.itemIds.length, 1, 'only the row without a node is an own feature');
    assertDeepEqual(shown(kano), { n1: ['A'], n2: ['A'] });
    handOver({ kano, refs: first.refs });
    assertDeepEqual([kano.items.length, kano.respondents.length, answersOn(kano, 'k1')], [3, 1, 1]);
  });

  test('two questions with the same node share its feature, in any order and again', () => {
    const { kano, refs } = handOver({});
    const q2 = question([rowOf('z', 'Fast')], 'q2');
    const second = handOver({ kano, q: q2, markers: [marker('z', 'n1', { questionId: 'q2' })] });
    assertDeepEqual(second.refs.itemIds, []);
    handOver({ kano, refs });
    const shared = kano.items.find((i) => i.nodeId === 'n1').id;
    assertEqual(answersOn(kano, shared), 2, 'the answers of the other question are still there');
    assertEqual(shown(kano).n1.length, 1);
  });

  test('features of others: another level or tree is left as it is, the rows are not linked', () => {
    for (const source of [{ instanceId: 'T', level: 'driver' }, { instanceId: 'U', level: 'need' }]) {
      const kano = kanoWith({
        source, items: [item('k1', 'x', 'Theirs')], respondents: [{ id: 'r', name: 'R' }], answers: { r: { k1: { f: 1, d: 5, w: 3 } } }, activeRespondentId: 'r',
      });
      const out = handOver({ kano, trees: [...TREES, { instanceId: 'U', vocs: [] }] });
      assertDeepEqual(copy(kano.source), source);
      assertDeepEqual([nodesOf(kano), out.unlinked], [['x', null, null, null], 2]);
      assertDeepEqual(copy(kano.answers.r.k1), { f: 1, d: 5, w: 3 });
    }
  });

  test('no tree yet, features of others without a node: linked at the same level only', () => {
    const free = (level) => kanoWith({ source: { instanceId: null, level }, items: [{ id: 'k', nodeId: null, label: 'Theirs', path: '', missing: false }] });
    const same = handOver({ kano: free('need') });
    assertDeepEqual([same.kano.source.instanceId, nodesOf(same.kano)], ['T', [null, 'n1', 'n2', null]]);
    const other = handOver({ kano: free('req') });
    assertDeepEqual([other.kano.source.instanceId, other.unlinked], [null, 2]);
  });

  test('only own features: the level follows the rows', () => {
    const { kano, refs } = handOver({});
    const q = question([rowOf('a', 'Time')]);
    const out = handOver({ kano, refs, q, markers: [marker('a', 'd1')] });
    assertDeepEqual(copy(kano.source), { instanceId: 'T', level: 'driver' });
    assertDeepEqual([nodesOf(kano), out.unlinked, kano.respondents.length], [['d1'], 0, 1]);
    assertTrue(answersOn(kano, kano.items[0].id) === 1);
  });

  test('an empty analysis the user put on another tree stays there', () => {
    const kano = kanoWith({ source: { instanceId: 'U', level: 'need' } });
    const out = handOver({ kano, trees: [...TREES, { instanceId: 'U', vocs: [] }] });
    assertDeepEqual([kano.source.instanceId, out.unlinked], ['U', 2]);
  });
});
