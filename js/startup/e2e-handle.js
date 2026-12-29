/**
 * D.Mike — E2E test handle startup concern.
 * Opt-in via ?e2e=1 so normal pages expose no test handle. Lets headless tests
 * force a synchronous flush instead of sleeping past the 2 s localStorage /
 * 500 ms IDB debounces, and reach into live module instances via the workspace.
 */
import { createStartup } from '../core/create-startup.js';
import { sameState } from '../core/plain-state.js';
import { stripPaths } from '../core/view-fields.js';

/** @param {import('../core/state-manager.js').StateManager} stateManager */
function installProjectCommitBarrier(stateManager) {
  /** @type {{ arrived: Promise<void>, arrive: () => void, unblock: () => void, released: Promise<void>, entered: boolean }|null} */
  let held = null;
  let unreadConfirmation = false;
  /** @type {(() => void)|null} */
  let waiting = null;

  /** @param {import('../core/storage/storage-adapter.js').CommitRequest} request */
  function changesProject(request) {
    if (request.structure) return true;
    const base = stateManager.getProjectMergeBase(request.projectId);
    // Worksheet navigation and cell selection can save view state on their own.
    return request.instances.some(({ instanceId, expectedRevision, value, view }) => {
      const prior = base?.instances.get(instanceId);
      if (!prior || prior.revision !== expectedRevision) return true;
      const keys = view?.keys ?? [];
      return !sameState(stripPaths(prior.value, keys), stripPaths(value, keys));
    });
  }

  stateManager.interceptProjectCommitForTests(async (request, commit) => {
    const activeProject = request.projectId === stateManager.getActiveProjectId();
    if (activeProject && held && !held.entered && changesProject(request)) {
      held.entered = true;
      held.arrive();
      // The Store hasn't started its transaction, so the other tab can write.
      await held.released;
    }
    const receipt = await commit();
    if (activeProject && receipt.status === 'committed') {
      const structureChanged = request.structure && receipt.structureRevision !== request.structure.expectedRevision;
      const contentChanged = request.instances.some(({ instanceId, expectedRevision }) =>
        receipt.instanceRevisions.has(instanceId) && receipt.instanceRevisions.get(instanceId) !== expectedRevision);
      if (structureChanged || contentChanged) {
        if (waiting) {
          const notify = waiting;
          waiting = null;
          notify();
        } else unreadConfirmation = true;
      }
    }
    return receipt;
  });

  return {
    holdNextProjectCommit() {
      if (held) throw new Error('Release the previous project commit barrier before arming another');
      unreadConfirmation = false;
      let arrive;
      let unblock;
      const arrived = new Promise(resolve => { arrive = () => resolve(undefined); });
      const released = new Promise(resolve => { unblock = () => resolve(undefined); });
      held = { arrived, arrive, unblock, released, entered: false };
    },
    waitForHeldProjectCommit() {
      if (!held) throw new Error('No project commit barrier is armed');
      return held.arrived;
    },
    releaseHeldProjectCommit() {
      const gate = held;
      held = null;
      gate?.unblock();
    },
    async waitForProjectCommit() {
      if (unreadConfirmation) {
        unreadConfirmation = false;
        return;
      }
      if (waiting) throw new Error('Already waiting for a project commit confirmation');
      await new Promise(resolve => { waiting = () => resolve(undefined); });
    },
  };
}

export default createStartup({
  id: 'e2e-handle',

  shouldRun() {
    return new URLSearchParams(location.search).get('e2e') === '1';
  },

  run({ stateManager, eventBus, moduleRegistry, i18n, themeManager, workspace, chartManager, exportReminder, examplesRegistry, glossaryRegistry, shortcutRegistry }) {
    // E2E runs enforce "nobody writes into the cached state" (deep-freeze.js).
    stateManager.guardModuleCache();
    window.__dmike = {
      stateManager, eventBus, moduleRegistry, i18n, themeManager, workspace, chartManager, exportReminder,
      examplesRegistry, glossaryRegistry, shortcutRegistry, ...installProjectCommitBarrier(stateManager),
    };
  },
});
