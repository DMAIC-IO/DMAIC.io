/**
 * Tests for js/core/state-manager.js that need real IndexedDB (module states
 * are persisted there by LocalAdapter). Browser runner only.
 */
import { suite, test, assertDeepEqual, assertEqual } from '../test-utils.js';
import { EventBus } from '../../js/core/event-bus.js';
import { StateManager } from '../../js/core/state-manager.js';
import { LocalAdapter } from '../../js/core/storage/local-adapter.js';
import { VERSION } from '../../js/core/version.js';
import { stripPatch } from '../../js/core/version-utils.js';

const LS_PREFIX = `dmike_v${stripPatch(VERSION)}_`;

suite('StateManager — IndexedDB persistence', () => {
  test('module state survives an unload flush before the async debounce (Bug 012)', async () => {
    localStorage.removeItem(`${LS_PREFIX}projects`);
    const adapter = new LocalAdapter();
    const sm = new StateManager(new EventBus(), adapter);
    await sm.load();                              // opens IDB, activates a project
    sm.setModuleState('inst-x', { hello: 'world' }); // queued; 500ms debounce NOT fired
    // Model the page unload: the synchronous flush the unload handlers now use.
    adapter.flushSync();
    // Model the reload/restart: a fresh manager reading the same storage.
    const sm2 = new StateManager(new EventBus(), new LocalAdapter());
    await sm2.load();
    assertDeepEqual(sm2.getModuleState('inst-x'), { hello: 'world' });
  });

  test('reset clears local project metadata and IndexedDB state only for the open project', async () => {
    const sm = new StateManager(new EventBus(), new LocalAdapter());
    const first = sm.createProject('First local metadata test');
    await sm.load();
    assertEqual(sm.getActiveProjectId(), first);
    assertEqual(typeof sm.getLocalProjectMetadataKey, 'function');
    const firstKey = sm.getLocalProjectMetadataKey('rev');
    assertEqual(typeof firstKey, 'string');
    assertEqual(firstKey === `${LS_PREFIX}p_${first}_rev`, false);
    assertEqual(sm.getLocalProjectMetadataKey(''), null);
    localStorage.setItem(firstKey, 'first');
    const second = sm.createProject('Second local metadata test');
    await sm.switchProject(second);
    const secondKey = sm.getLocalProjectMetadataKey('rev');
    localStorage.setItem(secondKey, 'second');
    sm.setModuleState('reset-test-instance', { value: 1 });
    await sm.flushNow();
    await sm.reset();

    assertEqual(localStorage.getItem(firstKey), 'first');
    assertEqual(localStorage.getItem(secondKey), null);
    const reloaded = new StateManager(new EventBus(), new LocalAdapter());
    await reloaded.load();
    assertEqual(reloaded.getModuleState('reset-test-instance'), null);
  });
});
