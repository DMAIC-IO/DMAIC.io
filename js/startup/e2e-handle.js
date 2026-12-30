/**
 * D.Mike — E2E test handle startup concern.
 * Opt-in via ?e2e=1 so normal pages expose no test handle. Lets headless tests
 * force a synchronous flush instead of sleeping past the 2 s localStorage /
 * 500 ms IDB debounces, and reach into live module instances via the workspace.
 */
import { createStartup } from '../core/create-startup.js';
import { sameState } from '../core/plain-state.js';
import { stripPaths } from '../core/view-fields.js';
import { uid } from '../core/uid.js';
import { overrideImportProfilesForTest } from '../core/import-limit-profiles.js';

/** @typedef {import('../core/storage/storage-adapter.js').CommitRequest} CommitRequest */
/** @typedef {import('../core/storage/storage-adapter.js').CommittedProject} CommittedProject */
/** @typedef {{ token: string, projectId: string, incarnation: string, epoch: number, instanceId: string|null }} CommitScope */
/** @typedef {ReturnType<typeof commitSignal>} CommitSignal */
/** @typedef {CommitScope & { arrived: CommitSignal, release: CommitSignal, entered: boolean }} CommitBarrier */
/** @typedef {CommitScope & { done: CommitSignal, confirmed: boolean }} CommitWatch */

/** @returns {{ promise: Promise<boolean>, settle: (value: boolean) => void }} */
function commitSignal() {
  let settle;
  const promise = new Promise(resolve => { settle = resolve; });
  return { promise, settle };
}

/**
 * @param {import('../core/state-manager.js').StateManager} stateManager
 * @param {import('../core/event-bus.js').EventBus} eventBus
 * @param {import('../ui/workspace.js').Workspace} workspace
 */
function installProjectCommitBarrier(stateManager, eventBus, workspace) {
  /** @type {CommitBarrier|null} */
  let held = null;
  /** @type {CommitWatch|null} */
  let watch = null;
  /** @type {WeakMap<CommitRequest, CommitWatch|null>} */
  const watchAtSubmission = new WeakMap();

  /** @param {'instance'|'structure'} target @returns {CommitScope} */
  function captureScope(target) {
    const projectId = stateManager.getActiveProjectId();
    const incarnation = stateManager.getProjectIncarnation();
    const instanceId = target === 'instance' ? workspace.getActiveInstanceId() : null;
    if (!projectId || !incarnation || (target === 'instance' && !instanceId)) {
      throw new Error('Select the project or module whose commit should be observed');
    }
    return { token: uid(), projectId, incarnation, epoch: stateManager.getProjectEpoch(), instanceId };
  }

  /** @param {CommitScope} scope */
  function isCurrent(scope) {
    return scope.projectId === stateManager.getActiveProjectId()
      && scope.incarnation === stateManager.getProjectIncarnation()
      && scope.epoch === stateManager.getProjectEpoch();
  }

  /** @param {CommitScope} scope @param {CommitRequest} request */
  function matchesProject(scope, request) {
    return scope.projectId === request.projectId && scope.incarnation === request.incarnation && isCurrent(scope);
  }

  /** @param {CommitBarrier} gate @param {CommitRequest} request */
  function changesHeldInstance(gate, request) {
    const change = request.instances.find(({ instanceId }) => instanceId === gate.instanceId);
    if (!change) return false;
    const prior = stateManager.getConfirmedInstance(change.instanceId);
    if (!prior || prior.revision !== change.expectedRevision) return true;
    // Worksheet navigation and cell selection can save view state on their own.
    const keys = change.view?.keys ?? [];
    return !sameState(stripPaths(prior.value, keys), stripPaths(change.value, keys));
  }

  /** @param {CommitScope} scope @param {CommitRequest} request @param {CommittedProject} receipt */
  function confirmsTarget(scope, request, receipt) {
    if (scope.instanceId === null) {
      return Boolean(request.structure && receipt.structureRevision !== request.structure.expectedRevision);
    }
    const change = request.instances.find(({ instanceId }) => instanceId === scope.instanceId);
    return Boolean(change && receipt.instanceRevisions.has(change.instanceId)
      && receipt.instanceRevisions.get(change.instanceId) !== change.expectedRevision);
  }

  /** @param {string} token */
  function releaseHeldProjectCommit(token) {
    const gate = held;
    if (!gate || gate.token !== token) return;
    held = null;
    if (!gate.entered) gate.arrived.settle(false);
    gate.release.settle(true);
  }

  /** @param {string} token */
  function cancelProjectCommitWatch(token) {
    const observed = watch;
    if (!observed || observed.token !== token) return;
    watch = null;
    observed.done.settle(false);
  }

  function cancelStaleScopes() {
    if (held && !isCurrent(held)) releaseHeldProjectCommit(held.token);
    if (watch && !isCurrent(watch)) cancelProjectCommitWatch(watch.token);
  }

  eventBus.on('project:active-changed', cancelStaleScopes);
  eventBus.on('project:reopened', cancelStaleScopes);
  eventBus.on('project:deleted', cancelStaleScopes);

  stateManager.interceptProjectCommitForTests(async (request, commit) => {
    // A watch may only see requests first submitted while it was armed.
    // A retry of the same request keeps the original association.
    const firstSubmission = !watchAtSubmission.has(request);
    if (firstSubmission) watchAtSubmission.set(request, watch);
    const observed = watchAtSubmission.get(request);
    const gate = held;
    if (firstSubmission && gate && !gate.entered && matchesProject(gate, request) && changesHeldInstance(gate, request)) {
      gate.entered = true;
      gate.arrived.settle(true);
      // The Store hasn't started its transaction, so the other tab can write.
      await gate.release.promise;
    }
    const receipt = await commit();
    if (observed && watch === observed && receipt.status === 'committed'
      && matchesProject(observed, request) && confirmsTarget(observed, request, receipt)) {
      observed.confirmed = true;
      observed.done.settle(true);
    }
    return receipt;
  });

  return {
    holdNextProjectCommit() {
      if (held) throw new Error('Release the previous project commit barrier before arming another');
      const scope = captureScope('instance');
      held = { ...scope, entered: false, arrived: commitSignal(), release: commitSignal() };
      return scope.token;
    },
    waitForHeldProjectCommit(token) {
      return held && held.token === token ? held.arrived.promise : false;
    },
    releaseHeldProjectCommit,
    /** @param {'instance'|'structure'} target */
    watchProjectCommit(target) {
      if (watch) throw new Error('Consume or cancel the previous project commit watch first');
      const scope = captureScope(target);
      watch = { ...scope, confirmed: false, done: commitSignal() };
      return scope.token;
    },
    isProjectCommitConfirmed(token) {
      return Boolean(watch && watch.token === token && isCurrent(watch) && watch.confirmed);
    },
    async waitForProjectCommit(token) {
      const observed = watch;
      if (!observed || observed.token !== token) return false;
      const confirmed = await observed.done.promise;
      if (watch !== observed) return false;
      watch = null;
      return isCurrent(observed) && confirmed;
    },
    cancelProjectCommitWatch,
  };
}

/** @param {import('../core/state-manager.js').StateManager} stateManager */
function installProjectImportBarrier(stateManager) {
  /** @type {{ arrived: CommitSignal, release: CommitSignal }|null} */
  let gate = null;
  stateManager.interceptProjectImportForTests(async (replace) => {
    const waiting = gate;
    if (waiting) {
      waiting.arrived.settle(true);
      // The Store hasn't taken a transaction lock, so the second tab can save.
      await waiting.release.promise;
    }
    return replace();
  });
  return {
    holdNextProjectImport() {
      if (gate) throw new Error('Release the previous import barrier first');
      gate = { arrived: commitSignal(), release: commitSignal() };
    },
    waitForHeldProjectImport() { return gate?.arrived.promise ?? false; },
    releaseHeldProjectImport() {
      const waiting = gate;
      gate = null;
      waiting?.arrived.settle(false);
      waiting?.release.settle(true);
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
      examplesRegistry, glossaryRegistry, shortcutRegistry, overrideImportProfilesForTest, ...installProjectCommitBarrier(stateManager, eventBus, workspace),
      ...installProjectImportBarrier(stateManager),
    };
  },
});
