/**
 * D.Mike — Frame · Module help button (module-help.js)
 * The #module-help-btn: shows/hides per active module, opens the help-panel with
 * help / examples / glossary tabs, syncs btn--active via a MutationObserver, and
 * announces overlay:opened='help-panel'. Moved verbatim from app.js
 * `_initModuleHelp` (no behavior change).
 */

import { h } from '../../core/dom.js';
import { renderModuleHelp } from '../../core/help-renderer.js';
import { loadScenario, describeScenario, countScenarioWorksheets } from '../../core/scenario-loader.js';
import { buildScenarioConfirmDialog } from '../../dialogs/scenario-confirm/scenario-confirm.js';
import { scenarioDoneState } from '../../ui/dialog/progress.js';

/**
 * Wire the global "Module Help" header button.
 * Opens the right-side help panel showing two tabs for the active module:
 *   - "Hilfe"        — lazy-loaded module help (via the module's `help` field)
 *   - "Beispieldaten" — catalog examples matching the active module, plus any
 *                       scenarios that reference them (load-whole-scenario)
 *
 * The button is visible whenever the active module exposes at least one
 * of these (help loader OR matching catalog examples + loadExample method).
 *
 * @param {object} kernel - { i18n, eventBus, examplesRegistry, videosRegistry, glossaryRegistry,
 *   moduleRegistry, stateManager }
 * @param {object} ui     - { workspace, helpPanel, dialog, notify, progress }
 */
export function initModuleHelp(
  { i18n, eventBus, examplesRegistry, videosRegistry, glossaryRegistry, moduleRegistry, stateManager },
  { workspace, helpPanel, dialog, notify, progress },
) {
  const btn = document.getElementById('module-help-btn');
  if (!btn || !workspace || !helpPanel) return;

  const scenarioConfirmDialog = buildScenarioConfirmDialog({ i18n, eventBus });
  scenarioConfirmDialog.prewarm?.();

  const activeScope = () => ({
    info: workspace.getActiveModuleInfo(),
    projectId: stateManager?.getActiveProjectId?.(),
  });
  const stillInScope = ({ info, projectId }) => {
    const current = activeScope();
    return current.projectId === projectId && current.info?.instance === info?.instance
      && current.info?.instanceId === info?.instanceId && current.info?.moduleId === info?.moduleId;
  };
  // Detect leaving a context and returning while an example is in flight.
  let contextRevision = 0;

  const moduleResources = async (info) => {
    const examples = examplesRegistry?.hasExamples(info.moduleId) ? await examplesRegistry.getForModule(info.moduleId) : [];
    const canLoadExample = typeof info.instance?.loadExample === 'function';
    const glossary = glossaryRegistry ? glossaryRegistry.getForModule(info.moduleId) : [];
    const videos = videosRegistry ? videosRegistry.getForModule(info.moduleId) : [];

    const scenarioMap = new Map();
    if (examplesRegistry) {
      for (const ex of examples) {
        for (const s of examplesRegistry.getScenariosForExample(ex.id)) scenarioMap.set(s.id, s);
      }
    }
    const scenarios = [...scenarioMap.values()].map(s => ({
      id: s.id,
      title: s.title?.[i18n.getLanguage()] || s.title?.en || s.id,
      description: s.description?.[i18n.getLanguage()] || s.description?.en || '',
    }));

    return { examples, canLoadExample, glossary, scenarios, videos };
  };

  // The button is ALWAYS visible: glossary (full catalog) is always available
  // via the panel, so the sidebar always has content. Toggling display per
  // module reflowed the whole header (visible flicker on navigation) — keep
  // the icon's slot stable instead.
  btn.style.display = '';

  const loadExampleAndApply = async (exampleId, scope) => {
    if (!stillInScope(scope)) return;
    const { info } = scope;
    const revision = contextRevision;
    const current = () => contextRevision === revision && stillInScope(scope);

    try {
      const payload = await examplesRegistry.load(exampleId);
      if (!current()) return;
      await info.instance.loadExample(payload);
      if (!current()) return;
      const title = payload.meta?.title?.[i18n.getLanguage()] || payload.meta?.title?.en || exampleId;
      if (typeof workspace.notify === 'function') {
        // Workspace doesn't expose notify directly; emit a simple event instead.
      }
      eventBus?.emit?.('example:loaded', { moduleId: info.moduleId, exampleId, title });
    } catch (err) {
      if (!current()) return;
      console.error('[ModuleHelp] Failed to load example', exampleId, err);
      eventBus?.emit?.('example:loadFailed', { exampleId, error: err.message });
    }
  };

  // Re-entrancy guard for loadScenarioAndApply(). countScenarioWorksheets()
  // awaits one examplesRegistry.load() per item (21 for the full pizza
  // scenario, each uncached, several fetching a second worksheet file), so the
  // row stays clickable for seconds before the confirm dialog appears. A
  // second click would open a SECOND dialog on the shared dialog host — whose
  // Alpine node borrow/restore does not survive being re-entered.
  let scenarioBusy = false;

  // Load a whole scenario into the running project: confirms with the user
  // first (naming what gets created), then delegates to the shared scenario
  // loader and reports the result via a toast. Never renders loadScenario's
  // failed[].error strings — those are untranslated developer strings; only
  // the failing example ids go to the user, the raw error to console.warn
  // (mirrors action-verbs.js reportScenarioResult()).
  const loadScenarioAndApply = async (scenarioId) => {
    if (!examplesRegistry || !moduleRegistry || !stateManager || !dialog) return;
    if (scenarioBusy) return;
    scenarioBusy = true;

    // `confirmed` alone needs an initializer: the finally below reads it on
    // every path, including a throw before the dialog resolves. The others
    // are assigned before their first read, so seeding them would be a
    // dead store (eslint no-useless-assignment).
    let confirmed = null;
    let worksheetCount;
    let summary;
    let scenario;
    let scenarioTitle;
    try {
      scenario = examplesRegistry.getScenario(scenarioId);
      if (!scenario) return;
      scenarioTitle = scenario.title?.[i18n.getLanguage()] || scenario.title?.en || scenario.id;

      // The shared progress dialog (never a second dialog.progress() — there is
      // exactly one dialog) covers the counting phase, the slow part.
      progress?.open({ title: i18n.t('actions.loadingScenario'), subtitle: scenarioTitle });
      try {
        worksheetCount = await countScenarioWorksheets({ scenario, examplesRegistry });
        summary = await describeScenario({ scenario, examplesRegistry, moduleRegistry, stateManager });
      } finally {
        progress?.close();
      }

      confirmed = await scenarioConfirmDialog.open(dialog, {
        scenarioTitle, newCount: summary.newCount, worksheetCount,
        skipped: summary.skipped.map((id) => i18n.t(`modules.${id}.name`)),
      }, {
        title: i18n.t('scenarios.confirmTitle', { title: scenarioTitle }),
        confirmLabel: i18n.t('scenarios.confirmButton'),
      });
    } finally {
      // Released here for every path that never reaches the load itself
      // (unknown id, a throw while counting, cancelled dialog); the load's own
      // finally below releases it for the confirmed path.
      if (!confirmed) scenarioBusy = false;
    }
    if (!confirmed) return;

    progress?.open({ title: i18n.t('actions.loadingScenario'), subtitle: scenarioTitle });
    try {
      const result = await loadScenario({
        scenario, examplesRegistry, moduleRegistry, stateManager, eventBus, workspace,
      });
      const total = scenario.items?.length ?? 0;
      notify?.(
        i18n.t('actions.scenarioLoaded', { loaded: result.loaded.length, total }),
        result.failed.length ? 'warning' : 'success',
      );
      if (result.failed.length) {
        console.warn('[ModuleHelp] scenario items failed:', result.failed);
        notify?.(
          i18n.t('actions.scenarioItemsFailed', {
            items: result.failed.map(f => f.exampleId).join(', '),
          }),
          'warning',
        );
      }
      // HOLD instead of closing: the dialog has just built a list of every
      // loaded item and closing here would destroy it at the exact moment it
      // becomes readable ("das geht sonst zu schnell"). Same mechanism and
      // same state builder as the `scenario` action verb — but a different
      // button word: that verb navigates into a freshly created project
      // ("Jetzt starten"), while this path adds modules to the project the
      // user is already looking at and navigates nowhere, so there is
      // nothing to start — only something to close.
      //
      // No routing obligation here: the router's rule ("whoever force-closes
      // a pending hold must navigate away from the #/action/… hash") applies
      // to the action-URL path only; this entry point never touches the hash.
      // The awaited hold() also resolves false if anything closes the dialog
      // from outside, so this can never strand the finally below.
      await progress?.hold(scenarioDoneState({
        i18n, result, total, confirmLabel: 'common.close',
      }));
    } catch (err) {
      // A total throw from loadScenario() itself (e.g. a stateManager
      // failure) is distinct from the per-item failures handled above —
      // it must still leave the user with a usable app and an honest
      // message, never silence. Same discipline as the per-item path: the
      // raw error goes to console.error only, never into the toast.
      console.error('[ModuleHelp] scenario load failed', scenarioId, err);
      notify?.(i18n.t('common.error'), 'error');
    } finally {
      // Idempotent: hold() already closed the dialog on the confirmed path.
      // This covers the throwing path and a hold cancelled from outside.
      progress?.close();
      scenarioBusy = false;
    }
  };

  const glossaryGet = glossaryRegistry ? (termId) => glossaryRegistry.get(termId) : null;

  /** Generation of the latest populatePanel call (see there). */
  let populateGen = 0;
  /** Stop a running populate: its content is no longer wanted. */
  const cancelPopulate = () => {
    populateGen++;
    helpPanel.setBusy(false);
  };
  // Populate the panel for the CURRENT active module. Shared by the button
  // click and the module-switch subscription so both render identical content.
  // `preferredTab` (optional) keeps the user on their current tab across a
  // module switch; on first open it defaults to the help tab.
  //
  // Each call takes a generation; another overlay opening or the panel being
  // closed starts a new one. After every `await` a superseded call stops —
  // otherwise the handbook, arriving late, re-opened the panel over the
  // dashboard (or after the user had closed it) and re-lit the button.
  // A background population only changes built-in content on a visible panel.
  async function populatePanel(preferredTab, { background = false } = {}) {
    const gen = ++populateGen;
    const scope = activeScope();
    const superseded = () => gen !== populateGen || !stillInScope(scope) || (background && !helpPanel.isVisible());
    helpPanel.setBusy(!background);
    try {
      await fillPanel(scope, { preferredTab, background }, superseded);
    } catch (err) {
      if (superseded()) return;
      if (!background) throw err;
      console.error('[ModuleHelp] Failed to prepare built-in tabs:', err);
      helpPanel.setHelpNode(h('p', { style: 'color:var(--color-error)' }, i18n.t('moduleHelp.loadError')));
    } finally {
      if (gen === populateGen) helpPanel.setBusy(false);
    }
  }

  /**
   * @param {ReturnType<typeof activeScope>} scope
   * @param {{preferredTab: string|undefined, background: boolean}} options
   * @param {() => boolean} superseded  whether a newer call has taken over
   */
  async function fillPanel(scope, { preferredTab, background }, superseded) {
    const { info } = scope;
    const options = { glossaryGet, preferredTab, keepExtension: background };
    if (!info) {
      // No active module: still offer the glossary tab (full catalog via
      // search), so the panel always has content.
      helpPanel.showWithTabs(i18n.t('moduleHelp.title'), {
        helpNode: h('p', { style: 'color:var(--color-text-secondary)' }, i18n.t('moduleHelp.noActiveModule')),
        ...options,
      });
      return;
    }

    // Loading placeholder for help tab.
    const hasHelp = typeof info.instance?.help === 'function';
    const helpPlaceholder = () => hasHelp
      ? h('p', null, i18n.t('moduleHelp.loading'))
      : h('p', { style: 'color:var(--color-text-secondary)' }, i18n.t('moduleHelp.notAvailable'));

    const title = i18n.t(`modules.${info.moduleId}.name`);
    // Drop old handbook/example DOM before any await. The current Help and
    // Glossary tabs are usable while this module's other resources arrive.
    if (background) helpPanel.showWithTabs(title, { ...options, helpNode: helpPlaceholder() });

    const { examples, canLoadExample, glossary, scenarios, videos } = await moduleResources(info);
    if (superseded()) return;
    const references = info.instance?.references ? await info.instance.references() : [];
    if (superseded()) return;

    helpPanel.showWithTabs(title, {
      ...options,
      helpNode: helpPlaceholder(),
      examples: canLoadExample ? examples : [],
      onLoadExample: canLoadExample && examplesRegistry ? (id) => {
        if (examples.some(example => example.id === id)) return loadExampleAndApply(id, scope);
      } : null,
      scenarios: canLoadExample ? scenarios : [],
      onLoadScenario: loadScenarioAndApply,
      glossary,
      references,
      videos,
      videosModuleId: info.moduleId,
    });

    if (!hasHelp) return;

    try {
      const mod = await info.instance.help();
      if (superseded()) return;
      const helpDef = mod?.default || mod;
      helpPanel.setHelpNode(renderModuleHelp(helpDef, i18n.getLanguage(), references, (k) => i18n.t(k)));
    } catch (err) {
      if (superseded()) return;
      console.error('[ModuleHelp] Failed to load help for', info.moduleId, err);
      helpPanel.setHelpNode(h('p', { style: 'color:var(--color-error)' }, i18n.t('moduleHelp.loadError')));
    }
  }

  const ownsPanel = () => helpPanel.isVisible() && !helpPanel.isExtensionActive();
  const prepareBuiltIns = () => populatePanel(undefined, { background: true });

  eventBus.on('overlay:opened', (id, source) => {
    if (id !== 'help-panel') cancelPopulate();
    else if (source?.fromSidebarExtension) {
      cancelPopulate();
      prepareBuiltIns();
    }
  });

  // Inline `{{ref:id}}` citations inside the handbook jump into the
  // references tab. Delegated on the panel so it survives every re-render.
  const helpPanelEl = document.getElementById('help-panel');
  helpPanelEl?.addEventListener('click', (e) => {
    const link = e.target.closest('[data-reference-id]');
    if (!link || link.tagName !== 'A') return;
    e.preventDefault();
    helpPanel.openReference?.(link.dataset.referenceId);
  });

  btn.addEventListener('click', async () => {
    // Toggle closed only when this panel is already open on one of its own
    // tabs (help / examples / glossary). The standalone glossary button has
    // been removed — all three tabs belong to this single sidebar button.
    if (ownsPanel()) {
      cancelPopulate();
      helpPanel.hide();
      btn.classList.remove('btn--active');
      return;
    }

    // Announce ourselves as the active overlay so Dashboard/AlgoLab/Training
    // close themselves — only one header icon should be blue at a time.
    eventBus.emit('overlay:opened', 'help-panel');
    btn.classList.add('btn--active');
    await populatePanel();
  });

  // When the active module changes while our panel is open on one of its own
  // tabs, re-render the panel for the new module — keeping the current tab —
  // so help / examples / glossary always reflect the active module. The same
  // while the panel is still opening: it would show the previous module.
  eventBus.on('module:activated', () => {
    contextRevision++;
    if (ownsPanel()) populatePanel(helpPanel.getActiveTab());
    else if (helpPanel.isBusy()) populatePanel();
    else if (helpPanel.isExtensionActive()) prepareBuiltIns();
  });

  // A phase with no modules has no active module either — closing the last
  // one, or stepping into an empty phase, leaves the panel with nothing to be
  // about. Repopulating it would only trade a dead module's handbook for a
  // "no active module" placeholder that nobody asked to see, so the panel
  // closes and the button gives up its active state with it.
  eventBus.on('module:deactivated', () => {
    contextRevision++;
    if (helpPanel.isExtensionActive()) {
      prepareBuiltIns();
      return;
    }
    if (!ownsPanel() && !helpPanel.isBusy()) return;
    cancelPopulate();
    helpPanel.hide();
    btn.classList.remove('btn--active');
  });
  eventBus.on('project:rehydrated', () => {
    contextRevision++;
    if (helpPanel.isExtensionActive()) prepareBuiltIns();
  });
  eventBus.on('language:changed', () => {
    if (helpPanel.isExtensionActive()) prepareBuiltIns();
  });

  // Sync button active state with the panel. The help/examples/glossary tabs
  // all belong to this single sidebar button now (the standalone glossary
  // button has been removed).
  const helpEl = document.getElementById('help-panel');
  if (helpEl) {
    const observer = new MutationObserver(() => {
      btn.classList.toggle('btn--active', ownsPanel());
      // Closed by any path (its own close button included): a populate still
      // waiting for the handbook must not open it again.
      if (!helpPanel.isVisible()) cancelPopulate();
    });
    observer.observe(helpEl, { attributes: true, attributeFilter: ['class', 'data-active-tab'] });
  }
}
