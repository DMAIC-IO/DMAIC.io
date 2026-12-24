/** Risk register: measures to the task list — what a repeated hand-over does, and the stack. */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { planTasks, taskStack } from '../../../js/modules/risk-register/domain/handover.js';
import { FULL, withRisk } from './fixtures.js';

const REG = 'reg';
/** @param {string} id @param {string} text @param {string} [status] */
const task = (id, text, status = 'open') => ({ id, text, status });
/** @param {string} riskId @param {string} entryId @param {string} text @param {string} [instanceId] @returns {any} */
const marker = (riskId, entryId, text, instanceId = 'L') => ({ riskId, target: 'todo', instanceId, entryId, text });
const list = (/** @type {any[]} */ entries, instanceId = 'L') => ({ instanceId, entries });
/** Outcome per risk. @param {any[]} plan */
const outcomes = (plan) => plan.map((p) => [p.riskId, p.outcome, p.task?.id ?? null, p.mark]);
const OVEN = { risks: [FULL.risks[0]] };

suite('Risk register — plan of the hand-over', () => {
  test('only open risks with a measure are handed over', () => {
    const { risks } = withRisk('season', { measure: '  ' });
    assertDeepEqual(outcomes(planTasks({ risks, handovers: [], lists: [] })), [['oven', 'added', null, true], ['drivers', 'added', null, true]]);
  });

  test('every state of the task and of the measure has its outcome', () => {
    const cases = [
      // tasks in the list, text at the hand-over, expected
      [[task('t', 'Order now')], 'Order now', ['unchanged', 't', false]],
      [[task('t', 'edited there')], 'Order now', ['unchanged', 't', false]],
      [[task('t', 'Old text')], 'Old text', ['updated', 't', true]],
      [[task('t', 'Old text', 'done')], 'Old text', ['kept', 't', false]],
      [[task('t', 'edited there')], 'Old text', ['kept', 't', false]],
      [[task('t', 'Order now')], 'Old text', ['unchanged', 't', true]],
      [[], 'Order now', ['added', null, true]],
    ];
    for (const [entries, text, expected] of /** @type {any[]} */ (cases)) {
      const plan = planTasks({ ...OVEN, handovers: [marker('oven', 't', text)], lists: [list(entries)] });
      assertDeepEqual(outcomes(plan)[0].slice(1), expected, JSON.stringify([entries, text]));
    }
  });

  test('without a marker the task with the same text is taken, in any list', () => {
    const lists = [list([task('a', 'other')]), list([task('b', ' Order now ')], 'M')];
    const plan = planTasks({ ...OVEN, handovers: [], lists });
    assertDeepEqual(outcomes(plan), [['oven', 'unchanged', 'b', true]]);
    assertDeepEqual(plan[0].task, { instanceId: 'M', id: 'b' });
  });

  test('a task belongs to one risk: the same measure twice gives two tasks', () => {
    const risks = [FULL.risks[0], { ...FULL.risks[0], id: 'x' }];
    assertDeepEqual(outcomes(planTasks({ risks, handovers: [], lists: [list([task('t', 'Order now')])] })),
      [['oven', 'unchanged', 't', true], ['x', 'added', null, true]]);
    const claimedByX = planTasks({ risks, handovers: [marker('x', 't', 'Order now')], lists: [list([task('t', 'Order now')])] });
    assertDeepEqual(outcomes(claimedByX), [['oven', 'added', null, true], ['x', 'unchanged', 't', false]]);
  });

  test('a marker of a risk that is gone claims nothing', () => {
    const plan = planTasks({ ...OVEN, handovers: [marker('gone', 't', 'Order now')], lists: [list([task('t', 'Order now')])] });
    assertEqual(plan[0].outcome, 'unchanged');
  });
});

suite('Risk register — stack of the hand-over', () => {
  test('without a task list the stack adds one, then task, person, text and marker', () => {
    const instance = { $from: 'list', path: 'instanceId' };
    const itemId = { $from: 'task0', path: 'value' };
    assertDeepEqual(taskStack({ plan: planTasks({ ...OVEN, handovers: [], lists: [] }), todoId: null, registerId: REG }), [
      { op: 'module.add', id: 'list', module: 'todo' },
      { op: 'instance.call', id: 'task0', module: 'todo', instance, method: 'addTodo', args: [{}] },
      { op: 'instance.call', module: 'todo', instance, method: 'setTodoOwner', args: [{ itemId, owner: 'Kim' }] },
      { op: 'instance.call', module: 'todo', instance, method: 'setTodoText', args: [{ itemId, text: 'Order now' }] },
      { op: 'instance.call', module: 'risk-register', instance: REG, method: 'recordHandover',
        args: [{ riskId: 'oven', target: 'todo', instanceId: instance, entryId: itemId, text: 'Order now' }] },
    ]);
  });

  test('a changed measure writes text and marker in the list of its task; no person, no step', () => {
    const none = { risks: [{ ...FULL.risks[0], owner: ' ' }] };
    const plan = planTasks({ ...none, handovers: [marker('oven', 't', 'Old', 'M')], lists: [list([]), list([task('t', 'Old')], 'M')] });
    assertDeepEqual(taskStack({ plan, todoId: 'L', registerId: REG }), [
      { op: 'instance.call', module: 'todo', instance: 'M', method: 'setTodoText', args: [{ itemId: 't', text: 'Order now' }] },
      { op: 'instance.call', module: 'risk-register', instance: REG, method: 'recordHandover',
        args: [{ riskId: 'oven', target: 'todo', instanceId: 'M', entryId: 't', text: 'Order now' }] },
    ]);
    const added = taskStack({ plan: planTasks({ ...none, handovers: [], lists: [list([])] }), todoId: 'L', registerId: REG });
    assertDeepEqual(added.map((o) => /** @type {any} */ (o).method), ['addTodo', 'setTodoText', 'recordHandover']);
  });

  test('nothing new, nothing written', () => {
    const plan = planTasks({ ...OVEN, handovers: [marker('oven', 't', 'Order now')], lists: [list([task('t', 'x')])] });
    assertDeepEqual(taskStack({ plan, todoId: 'L', registerId: REG }), []);
  });
});
