/** Brainwriting: the hand-over stacks — new and existing targets, known ideas, the limit. */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { handoverPlan, MAX_SOLUTIONS, selectedIdeas } from '../../../js/modules/brainwriting/domain/handover.js';
import { MAX_ALTERNATIVES, State as Solutions } from '../../../js/modules/solution-selection/domain/model.js';
import { State as Box } from '../../../js/modules/morphological-box/domain/model.js';
import { FULL } from './fixtures.js';

const ideas = /** @type {any[]} */ (selectedIdeas(FULL.ideas));
/** @param {object} over @returns {any} */
const plan = (over) => handoverPlan({ target: 'solution-selection', targetId: null, read: null, instanceId: 'bw', question: ' Why? ', ideas, ...over });
/** Runs the last action on a model. @param {any} m @param {any} p */
const apply = (m, p) => { const { method, args } = p.actions.at(-1); return m[method](args[0]); };

suite('Brainwriting — hand-over', () => {
  test('selected ideas with a text go over', () => {
    assertDeepEqual(ideas.map((i) => i.id), ['i1', 'i4']);
  });

  test('without a target the stack adds one; the first line is the name, the rest the note', () => {
    const p = plan({ ideas: [{ ...ideas[0], text: ' Second oven \nused, 2 m\nfrom June ' }] });
    assertDeepEqual(p.actions, [
      { op: 'module.add', id: 'target', module: 'solution-selection' },
      {
        op: 'instance.call', module: 'solution-selection', instance: { $from: 'target', path: 'instanceId' }, method: 'importConcepts',
        args: [{ concepts: [{ name: 'Second oven', note: 'used, 2 m\nfrom June', origin: { instanceId: 'bw', conceptId: 'i1' } }] }],
      },
    ]);
  });

  test('a second hand-over adds only new ideas; those of another brainwriting do not count', () => {
    const m = /** @type {any} */ (new Solutions());
    apply(m, plan({ ideas: ideas.slice(0, 1) }));
    apply(m, plan({ ideas: ideas.slice(1), instanceId: 'other' }));
    const p = plan({ targetId: 's', read: m });
    assertEqual(p.added, 1);
    apply(m, p);
    assertDeepEqual(m.alternatives.map((/** @type {any} */ a) => a.name), ['Second oven', 'Oven with two belts', 'Oven with two belts']);
    assertDeepEqual(plan({ targetId: 's', read: m }), { added: 0, free: 9, actions: [] });
    m.removeAlternative({ alternativeId: m.alternatives[0].id });
    assertEqual(plan({ targetId: 's', read: m }).added, 1);
  });

  test('ideas that do not all fit are not cut', () => {
    const read = { alternatives: Array.from({ length: 11 }, () => ({ origin: null })) };
    assertDeepEqual(plan({ targetId: 's', read }), { added: 2, free: 1, actions: [] });
    assertEqual(MAX_SOLUTIONS, MAX_ALTERNATIVES);
  });

  test('in the box all ideas share one parameter named after the question, also later ones', () => {
    const m = /** @type {any} */ (new Box());
    const box = { target: 'morphological-box', targetId: 'b', read: m };
    m.addParameter({});
    apply(m, plan({ ...box, ideas: [{ ...ideas[0], text: 'Second\n oven' }] }));
    const p = plan(box);
    assertEqual(p.added, 1);
    apply(m, p);
    assertDeepEqual(m.parameters.map((/** @type {any} */ x) => [x.name, x.options.map((/** @type {any} */ o) => o.label)]), [['', ['']], ['Why?', ['Second oven', 'Oven with two belts']]]);
    assertDeepEqual(plan(box), { added: 0, free: null, actions: [] });
  });
});
