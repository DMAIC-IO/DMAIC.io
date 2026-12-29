import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import Alpine from '../../../vendor/alpinejs/csp.js';
import { createModule } from '../../../js/core/template-module.js';
import { registerReader } from '../../../js/core/source-reader.js';
import { createApiHost } from '../../../js/ui/api-host.js';
import { Doc, makeRevisionedInstances } from '../../helpers/instances-setup.js';

async function setup() {
  const fixture = await makeRevisionedInstances();
  const { createInstanceRun } = await import('../../../js/core/api/instance-run.js');
  const run = createInstanceRun({ ...fixture, assertScope() {} });
  return { ...fixture, run };
}

suite('Agent instance run', () => {
  test('an overlapping CAS wins without publishing the prepared model or history', async () => {
    const { run, instances, stateManager, projectId, commitInOtherTab } = await setup();
    const before = await instances.ensureModel('d1');
    await run.write('d1', (model) => model.setN({ n: 9 }));
    assertEqual(before.model.n, 1);
    assertEqual(before.history.canUndo, false);
    assertEqual((await run.read('d1')).n, 9);
    const commit = stateManager.commitProject.bind(stateManager);
    let release;
    const competing = new Promise((resolve) => { release = resolve; });
    stateManager.commitProject = async (request) => {
      await competing;
      return commit(request);
    };
    const pending = run.commit();
    assertEqual((await commitInOtherTab('d1', 5)).status, 'committed');
    release();
    assertEqual((await pending).status, 'conflict');
    assertEqual(before.history.canUndo, false);
    assertEqual((await stateManager.readRevisionedProject(projectId)).instances.get('d1').value.n, 5);
  });

  test('confirmed changes publish once to both records, including a target discovered during a command', async () => {
    const { run, instances, bus, stateManager, projectId } = await setup();
    const first = await instances.ensureModel('d1');
    const second = await instances.ensureModel('d2');
    await run.write('d1', async (model) => {
      model.setN({ n: 7 });
      const value = (await run.read('d1')).n;
      await run.write('d2', target => target.setN({ n: value + 1 }));
      model.setN({ n: 9 });
    });
    assertDeepEqual([first.model.n, second.model.n], [1, 2]);
    assertEqual(bus.emitted.filter(([name]) => name === 'command:executed').length, 0);
    const receipt = await run.commit();
    assertEqual(receipt.status, 'committed');
    assertEqual((await run.commit()).operationId, receipt.operationId);
    assertDeepEqual([first.model.n, second.model.n], [9, 8]);
    assertEqual(first.history.canUndo, true);
    assertEqual(second.history.canUndo, true);
    assertEqual(bus.emitted.filter(([name]) => name === 'command:executed').length, 3);
    const stored = await stateManager.readRevisionedProject(projectId);
    assertDeepEqual([...stored.instances.values()].map(({ value }) => value.n).sort(), [8, 9]);
  });

  test('discard leaves the live model and its history unmodified', async () => {
    const { run, instances, bus, stateManager, projectId } = await setup();
    const record = await instances.ensureModel('d1');
    await run.write('d1', model => model.setN({ n: 9 }));
    run.discard();
    assertEqual(record.model.n, 1);
    assertEqual(record.history.canUndo, false);
    assertEqual(bus.emitted.filter(([name]) => name === 'command:executed').length, 0);
    assertEqual((await stateManager.readRevisionedProject(projectId)).instances.get('d1').value.n, 1);
  });

  test('net-zero writes omit the delta and the command notifications', async () => {
    const { run, instances, bus, stateManager } = await setup();
    const record = await instances.ensureModel('d1');
    await run.write('d1', model => model.setN({ n: 9 }));
    await run.write('d1', model => model.setN({ n: 1 }));
    let submitted = false;
    stateManager.commitProject = async () => { submitted = true; return { status: 'unconfirmed' }; };
    assertEqual((await run.commit()).status, 'committed');
    assertEqual(submitted, false);
    assertEqual(record.history.canUndo, false);
    assertEqual(bus.emitted.filter(([name]) => name === 'command:executed').length, 0);
  });

  test('a confirmed view-only action updates the live view without an Undo step', async () => {
    const { run, instances } = await setup();
    const record = await instances.ensureModel('d1');
    const prior = record.model.zoom;
    await run.write('d1', model => { model.zoom = 3; });
    assertEqual(record.model.zoom, prior);
    assertEqual((await run.commit()).status, 'committed');
    assertEqual(record.model.zoom, 3);
    assertEqual(record.history.canUndo, false);
  });

  test('a Viewmodel invocation computes through its prepared receiver and foreign source', async () => {
    const { run, instances, stateManager, bus } = await setup();
    registerReader(stateManager, instances.readSync, instances.load);
    const moduleId = 'agent-computed-fixture';
    const module = createModule({
      descriptor: { id: moduleId, phase: 'define' },
      Model: class extends Doc {},
      view(ctx) {
        return {
          computed: {
            total() { return this.model.n + ctx.source.read('d2').n; },
          },
          get text() { return String(this.total); },
        };
      },
    });
    const template = document.createElement('template');
    template.setAttribute('data-tpl', `js/modules/${moduleId}/resources/view.html`);
    template.innerHTML = '<div x-data="agentComputedFixture"></div>';
    const container = document.createElement('div');
    document.body.append(template, container);
    try {
      if (!Alpine.version) Alpine.start();
      await module.init(container, {
        instanceId: 'd1', stateManager, eventBus: bus,
        i18n: { t: key => key, tf: () => key => key, getLanguage: () => 'en' },
        theme: 'light', language: 'en',
      });
      const vm = module.getActionData();
      assertEqual(vm.text, '3');
      await run.write('d2', target => target.setN({ n: 8 }));
      await run.write('d1', async (model, source) => {
        model.setN({ n: 9 });
        const host = createApiHost({});
        const read = await host.withAgentViewmodel(vm, { model, source, instanceRun: run, instanceId: 'd1', moduleId },
          async invocation => {
            await Promise.resolve();
            return invocation.text;
          });
        assertEqual(read, '17');
      });
      assertEqual(vm.text, '3');
    } finally {
      run.discard();
      await module.destroy();
      template.remove();
      container.remove();
    }
  });

  test('a buffered live Model edit blocks submission before it reaches StateManager', async () => {
    const { run, instances, stateManager } = await setup();
    const record = await instances.ensureModel('d1');
    await run.write('d1', model => model.setN({ n: 9 }));
    record.model.setN({ n: 6 });
    let submitted = false;
    stateManager.commitProject = async () => { submitted = true; return { status: 'conflict' }; };
    assertEqual((await run.commit()).status, 'conflict');
    assertEqual(submitted, false);
    assertEqual(record.model.n, 6);
    assertEqual(stateManager.getModuleState('d1').n, 1);
  });

  test('a newer local draft blocks CAS before the Store sees the run', async () => {
    const { run, instances, stateManager, makeValue } = await setup();
    const record = await instances.ensureModel('d1');
    await run.write('d1', model => model.setN({ n: 9 }));
    stateManager.setModuleState('d1', makeValue(4));
    let calls = 0;
    stateManager.commitProject = async () => { calls++; return { status: 'conflict' }; };
    assertEqual((await run.commit()).status, 'conflict');
    assertEqual(calls, 0);
    assertEqual(stateManager.getModuleState('d1').n, 4);
    assertEqual(record.history.canUndo, false);
    await stateManager.flushNow();
  });
});
