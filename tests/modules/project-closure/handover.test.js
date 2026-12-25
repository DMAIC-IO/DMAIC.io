/** Project closure: open topics to the task list — what a repeated hand-over does, and the stack. */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { planTasks, taskStack } from '../../../js/modules/project-closure/domain/handover.js';
import { READY } from './fixtures.js';

const ME = 'closure';
const [ROUTE] = READY.topics;
const NOW = { text: ROUTE.text, person: ROUTE.person, due: ROUTE.due };
const OLD = { text: 'Old text', person: 'Old person', due: '' };
/** @param {string} id @param {{ text: string, person: string, due: string }} c @param {string} [status] */
const task = (id, c, status = 'open') => ({ id, text: c.text, owner: c.person, due: c.due, status });
/** @param {string} topicId @param {string} itemId @param {any} c */
const marker = (topicId, itemId, c) => ({ topicId, instanceId: 'T', itemId, ...c });
const list = (/** @type {any[]} */ items) => [{ instanceId: 'T', items }];
/** @param {any} [over] @returns {any} */
const plan = (over = {}) => planTasks({ topics: READY.topics, handovers: [], lists: [], ...over });
const outcomes = (/** @type {any[]} */ p) => p.map((x) => [x.topicId, x.outcome, x.task?.id ?? null, x.mark]);

suite('Project closure — plan of the hand-over', () => {
  test('without a task list every topic with a text is new', () => {
    assertDeepEqual(outcomes(plan()), [['route', 'added', null, true], ['card', 'added', null, true]]);
  });

  test('every state of task and topic has its outcome', () => {
    const cases = [
      // task in the list, content at the hand-over, expected
      [[task('i', NOW)], NOW, ['unchanged', 'i', false]],
      [[task('i', OLD, 'done')], NOW, ['unchanged', 'i', false]],
      [[task('i', OLD)], OLD, ['updated', 'i', true]],
      [[task('i', OLD, 'done')], OLD, ['kept', 'i', false]],
      [[task('i', { ...OLD, due: '2027-01-01' })], OLD, ['kept', 'i', false]],
      [[task('i', NOW)], OLD, ['unchanged', 'i', true]],
      [[], NOW, ['added', null, true]],
    ];
    for (const [items, handedOver, expected] of /** @type {any[]} */ (cases)) {
      const p = plan({ topics: [ROUTE], handovers: [marker('route', 'i', handedOver)], lists: list(items) });
      assertDeepEqual(outcomes(p)[0].slice(1), expected, JSON.stringify([items, handedOver]));
    }
  });

  test('without a marker a task with the same text is taken once and left as it is', () => {
    const lists = list([task('i', { ...NOW, text: ` ${NOW.text} `, person: 'Somebody' })]);
    const twice = [ROUTE, { ...ROUTE, id: 'again' }];
    assertDeepEqual(outcomes(plan({ topics: twice, lists })), [['route', 'unchanged', 'i', true], ['again', 'added', null, true]]);
    assertDeepEqual(outcomes(plan({ topics: twice, lists, handovers: [marker('again', 'i', NOW)] })), [['route', 'added', null, true], ['again', 'unchanged', 'i', false]]);
  });
});

suite('Project closure — stack of the hand-over', () => {
  test('without a task list the stack adds list, tasks and markers; empty details are not written', () => {
    const instance = { $from: 'list', path: 'instanceId' };
    const call = (/** @type {string} */ method, /** @type {object} */ args, /** @type {object} */ id = {}) => ({ op: 'instance.call', ...id, module: 'todo', instance, method, args: [args] });
    const mark = (/** @type {object} */ args) => ({ op: 'instance.call', module: 'project-closure', instance: ME, method: 'recordHandover', args: [args] });
    const [a, b] = [0, 1].map((i) => ({ $from: `task${i}`, path: 'value' }));
    assertDeepEqual(taskStack({ plan: plan(), todoId: null, selfId: ME }), [
      { op: 'module.add', id: 'list', module: 'todo' },
      call('addTodo', {}, { id: 'task0' }),
      call('setTodoText', { itemId: a, text: NOW.text }),
      call('setTodoOwner', { itemId: a, owner: NOW.person }),
      call('setTodoDue', { itemId: a, isoDate: NOW.due }),
      mark({ topicId: 'route', instanceId: instance, itemId: a, ...NOW }),
      call('addTodo', {}, { id: 'task1' }),
      call('setTodoText', { itemId: b, text: 'Card payment' }),
      mark({ topicId: 'card', instanceId: instance, itemId: b, text: 'Card payment', person: '', due: '' }),
    ]);
  });

  test('a changed topic also clears person and date in its task', () => {
    const topics = [{ id: 'route', text: 'New', person: '', due: '' }];
    const stack = /** @type {any[]} */ (taskStack({ plan: plan({ topics, handovers: [marker('route', 'i', NOW)], lists: list([task('i', NOW)]) }), todoId: 'T', selfId: ME }));
    assertDeepEqual(stack.map((op) => [op.instance, op.method, op.args[0].owner ?? op.args[0].isoDate ?? op.args[0].text]),
      [['T', 'setTodoText', 'New'], ['T', 'setTodoOwner', ''], ['T', 'setTodoDue', ''], [ME, 'recordHandover', 'New']]);
  });

  test('kept and unchanged topics write nothing', () => {
    const p = plan({ topics: [ROUTE], handovers: [marker('route', 'i', OLD)], lists: list([task('i', OLD, 'done')]) });
    assertEqual(taskStack({ plan: p, todoId: 'T', selfId: ME }).length, 0);
  });
});
