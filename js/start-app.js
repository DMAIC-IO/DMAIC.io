/**
 * Qprovement — Shared application bootstrap.
 * Initializes the core services and wires the UI for an app entry point.
 */

import { bootKernel }     from './core/kernel.js';
import { DmaicTiles }     from './ui/dmaic-tiles.js';
import { Workspace }      from './ui/workspace.js';
import { createDialogService } from './ui/dialog/dialog.js';
import { HelpPanel }      from './ui/help-panel.js';
import { VERSION }        from './core/version.js';
import { initNightlyMode }   from './core/nightly-mode.js';
import { startDeleteConfirm } from './core/delete-confirm.js';
import { ExportReminder }    from './core/export-reminder.js';
import { notify }            from './core/notify.js';
import { reportReadOnlyErrors } from './core/write-guard.js';
import { setChunkErrorHandler, guardChunkRejections, prefetchChunks } from './core/chunks.js';
import { registerServiceWorker } from './core/service-worker.js';
import Alpine from '@alpinejs/csp';
import { buildFrame } from './frame/index.js';
import { validateExtensionIds } from './frame/extensions.js';
import { setProjectSwitcherRouter, setProjectSwitcherUi } from './frame/header/project-switcher.js';
import { initPages }  from './pages/index.js';
import { startupTasks } from './startup/index.js';
import worksheetPreload from './startup/worksheet-preload.js';
import { initRouteDirectives, initRouter, createAppActionVerbs } from './core/router/index.js';
import { setCreatePageRouter } from './core/create-page.js';
import { registerTablistDirective } from './core/tablist.js';
import { registerRovingDirective } from './core/roving.js';
import { registerFileDropDirective } from './core/file-drop-directive.js';
import { registerRichTextDirective } from './core/rich-text-directive.js';
import { registerFitDirective } from './core/fit-directive.js';
import { registerFieldDirective } from './core/field-directive.js';
import { registerCommandDirectives, commandErrorText } from './core/command-directives.js';
import { registerAsyncTaskDirectives } from './core/async-task-directives.js';
import { registerTableExportDirective } from './core/table-export/directive.js';
import { registerTableLinkDirective } from './core/table-link/link-directive.js';
import { registerWidgetDirective } from './core/widget-directive.js';
import { WIDGETS } from './widgets/registry.js';
import { installWorksheetRevisions, registerReader, createSource } from './core/source.js';
import { createInstances } from './core/instances.js';
import { createTableToWorksheetTask } from './core/table-export/to-worksheet.js';
import { createLinkTableTask } from './core/table-link/link-table-task.js';
import { createPinTableTask } from './core/table-pin/pin-table-task.js';
import { createSnapshotTableTask } from './core/table-snapshot/snapshot-table-task.js';
import { createCoreTasks } from './core/core-tasks.js';
import { CORE_TASK_NAMES } from './core/core-task-names.js';
import { provideAlpine } from './core/alpine-instance.js';

// Module definitions stay Alpine-free; their mounts read Alpine from here.
provideAlpine(Alpine);

export const supportsRegisterOfflineWorker = true;

/**
 * Start the application with optional Shell contributions.
 * @param {object} [options]
 * @param {(context: { kernel: Awaited<ReturnType<typeof bootKernel>>, notify: typeof notify,
 *   createLocalApiClient: ReturnType<typeof import('./core/api/api-runtime.js').createApiRuntime>['createLocalApiClient'] }) =>
 *   import('./frame/extensions.js').ShellExtensions |
 *   Promise<import('./frame/extensions.js').ShellExtensions>} [options.createExtensions]
 * @param {boolean} [options.registerOfflineWorker=true] Register the service worker for offline reloads.
 * @returns {Promise<void>}
 */
export async function startApp({ createExtensions, registerOfflineWorker = true } = {}) {
  // ─── Core Services ───────────────────────────────────────

  const kernel = await bootKernel();
  const {
    eventBus, stateManager, i18n, moduleRegistry, moduleResources,
    chartManager, examplesRegistry, glossaryRegistry,
  } = kernel;
  // Chunk imports (lazy libraries, the Lab) report failures as one toast.
  setChunkErrorHandler(() => notify(i18n.t('app.chunkLoadFailed'), 'error', null, {
    action: { label: i18n.t('app.reload'), onClick: () => location.reload() },
  }));
  guardChunkRejections(window);

  // ─── Alpine.js Bootstrap ─────────────────────────────────
  const routeDirectives = initRouteDirectives(Alpine);
  registerTablistDirective(Alpine);
  registerRovingDirective(Alpine);
  registerFileDropDirective(Alpine);
  registerRichTextDirective(Alpine);
  registerFitDirective(Alpine);
  registerFieldDirective(Alpine, { i18n, widgets: WIDGETS });
  registerWidgetDirective(Alpine, { i18n, widgets: WIDGETS });
  registerCommandDirectives(Alpine);
  registerAsyncTaskDirectives(Alpine, { i18n });
  registerTableExportDirective(Alpine);
  registerTableLinkDirective(Alpine);
  installWorksheetRevisions(eventBus, {
    isWorksheet: (id) => Object.values(stateManager.get('phases') || {})
      .some((list) => Array.isArray(list) && list.some((e) => e?.instanceId === id && e.moduleId === 'worksheet')),
  });
  reportReadOnlyErrors(Alpine, notify);
  Alpine.start();

  // ─── UI Components ───────────────────────────────────────

  // One dialog service for the whole app: modules get it as context.dialog.
  const dialog = createDialogService({ i18n });

  initNightlyMode({ dialog, i18n });
  startDeleteConfirm({ dialog, i18n });

  // Core tasks (ADR architecture/core-tasks): started by the core, not by a module.
  // `workspace` is created below; the facade only reaches it when a task runs.
  const taskInstances = {
    interact: (stack, from) => workspace.interactAsInstance(stack, from),
    // `instances` is created below; reached only when a task runs.
    list: (o) => instances.list(o),
    read: (id, o) => instances.read(id, o),
    withModel: (id, fn) => instances.withModel(id, fn),
  };
  const coreTasks = createCoreTasks({
    defs: {
      tableToWorksheet: createTableToWorksheetTask({ instances: taskInstances, stateManager, i18n }),
      linkTable: createLinkTableTask({ instances: taskInstances, stateManager, i18n, moduleRegistry, moduleResources }),
      pinTable: createPinTableTask({ instances: taskInstances, stateManager, i18n, moduleRegistry, moduleResources }),
      snapshotTable: createSnapshotTableTask({ instances: taskInstances, stateManager, i18n, moduleRegistry, moduleResources }),
    },
    names: CORE_TASK_NAMES,
    reactive: Alpine.reactive,
    reactivity: { effect: Alpine.effect, release: Alpine.release },
    notify: (m) => notify(m, 'error'),
    errorText: (err) => commandErrorText({ i18n, moduleId: 'core' }, err),
  });

  const dmaicTiles = new DmaicTiles(
    document.getElementById('dmaic-tiles'),
    { eventBus, stateManager, i18n, moduleRegistry }
  );
  dmaicTiles.render();

  let localApiFactory;
  const extensions = await createExtensions?.({
    kernel,
    notify,
    createLocalApiClient: (scope) => {
      if (!localApiFactory) throw new Error('Local API client is not available before startup');
      return localApiFactory(scope);
    },
  });
  if (extensions) {
    validateExtensionIds({
      headerIds: extensions.headerActions?.map(({ id }) => id),
      sidebarIds: extensions.sidebarTabs?.map(({ id }) => id),
      reservedHeaderIds: Array.from(document.querySelectorAll('.app-header__actions button[id]'), (button) => button.id),
    });
  }
  const helpPanel = new HelpPanel(
    document.getElementById('help-panel'),
    i18n,
    extensions?.sidebarTabs,
  );
  helpPanel.render();

  const workspace = new Workspace(
    document.getElementById('app-workspace'),
    { moduleRegistry, eventBus, stateManager, i18n, dialog, notify, helpPanel, chartManager, examples: examplesRegistry, glossary: glossaryRegistry, coreTasks }
  );
  // Vor render(): schon die ersten Mounts bekommen ctx.instances.
  const instances = createInstances({
    stateManager, moduleRegistry, workspace, eventBus,
    createSource: () => createSource(stateManager), i18n,
  });
  // Der Leser `Source` (derived, ctx.source, Kacheln, Altleser über worksheet-columns) liest über readSync;
  // `ensureLoaded` lädt über `load` das Modul einer Instanz nach (Kacheln, Dashboard).
  registerReader(stateManager, instances.readSync, instances.load);
  // So früh wie möglich, noch vor dem ersten Mount: bis der Arbeitsblatt-Code
  // geladen ist, liefert die Fassade `null` (`not_loaded`). Nicht abwarten —
  // der Start (und der E2E-Griff) darf nicht auf diesen Chunk warten.
  void worksheetPreload.init({ moduleRegistry, eventBus, stateManager });
  workspace.setInstances(instances);
  workspace.render();

  // Wire workspace into DMAIC tiles for cross-phase tab drag & drop
  dmaicTiles.setWorkspace(workspace);

  // ─── Header Controls ─────────────────────────────────────

  // ExportReminder must register its `project:exported` listener (which stamps
  // settings.lastExportAt) BEFORE the footer registers its own, so the footer's
  // refresh reads the freshly-stamped timestamp on export.
  const exportReminder = new ExportReminder({ stateManager, eventBus, i18n, notify });
  exportReminder.init();

  // One shared progress dialog: the router shows it for #/action/… URLs (and
  // feeds it the scenario item events), the frame chrome drives the SAME
  // instance for its own long-running actions.
  const progress = dialog.progress();

  // Verb registry (`#/action/<verb>/<arg…>`) built ahead of the Router itself
  // — settings' action-URL list (task 12) reads it via the page context, and
  // pages init before the Router does. `routerBox` is filled in by
  // initRouter() below; rehydrateProject() only reads it when a verb actually
  // runs, always after boot. See core/router/index.js.
  const routerBox = { current: null };
  const actionVerbs = createAppActionVerbs(kernel, { dmaicTiles, workspace, instances, notify }, routerBox);

  buildFrame(kernel, { dialog, dmaicTiles, helpPanel, workspace, notify, progress }, extensions);
  const pages = await initPages(kernel, { dialog, actionVerbs, notify, instances });

  const router = initRouter(
    kernel,
    { dmaicTiles, workspace, notify, progress, actionVerbs, routerBox },
    pages, Alpine,
  );
  routeDirectives.setRouter(router);
  dmaicTiles.setRouter(router);
  workspace.setRouter(router);
  setProjectSwitcherRouter(router);
  setProjectSwitcherUi({ dmaicTiles, workspace, moduleRegistry });
  setCreatePageRouter(router);

  // ─── Startup concerns (deeplink, prompts, viewport, auto-save, e2e, api) ───
  const startupCtx = {
    ...kernel, dialog, notify, workspace, exportReminder, router, instances,
    bindLocalApiClient: (factory) => { localApiFactory = factory; },
  };
  for (const task of startupTasks) await task.init(startupCtx);

  // ─── Update title ────────────────────────────────────────

  eventBus.on('state:saved', () => _updateTitle(stateManager));
  _updateTitle(stateManager);

  // App is interactive — remove the pre-JS loading overlay.
  document.getElementById('app-loading')?.remove();
  // Warm on idle, one stage after the other so the code comes first: every
  // chunk; every module's template, stylesheet, texts and handbook of the
  // active language plus its references (ModuleResources.prefetch); every
  // example file (ExamplesRegistry.prefetch); last the module texts of the
  // other languages (ModuleResources.prefetchTexts) — the core catalogs of
  // both languages are loaded at boot already (kernel.js). Once all settled,
  // the open page works offline even without a service worker, the help
  // panel and a language switch included; a handbook not loaded in the new
  // language is stood in for by the one at hand. The markers
  // data-chunks-prefetched, data-module-resources-prefetched,
  // data-examples-prefetched and data-module-texts-prefetched="1" only say
  // all settled (failures included).
  void prefetchChunks()
    .then(() => moduleResources.prefetch())
    .then(() => examplesRegistry.prefetch())
    .then(() => moduleResources.prefetchTexts(
      i18n.getLoadedLanguages().filter((lang) => lang !== i18n.getLanguage())));
  // Offline after a reload: the worker precaches every runtime file. Until its
  // install finishes — or where there is no worker (plain http on a foreign
  // host, an old browser) — the prefetches above cover the open page.
  if (registerOfflineWorker) registerServiceWorker();

  console.log(`Qprovement v${VERSION} ready.`);
}

function _updateTitle(stateManager) {
  const name = stateManager.get('projectMeta.name') ?? 'Qprovement';
  document.title = `${name} — Qprovement`;
}
