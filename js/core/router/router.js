/**
 * D.Mike — Central hash Router.
 * Single authority over location.hash. navigate(route) writes the canonical
 * hash and applies the route down the layer chain (kernel → frame/UI →
 * module). applyHash() handles boot + back/forward by parsing the current
 * hash and applying it without re-writing.
 */
import { parseHash, serializeRoute } from './route-path.js';
import { findInstancePhase, createInstance, isInstanceRefusal, refusalMessage } from './instance-ops.js';
import { setRouteStore } from './route-store.js';
import { getPhaseIds, getAllPhaseIds } from '../cycles/cycles.js';

/** @typedef {import('./route-path.js').Route} Route */

/** Central hash router: the only writer of `location.hash`; applies a route down the layers (kernel, frame/UI, module). */
export class Router {
  /**
   * @param {{
   *   stateManager: object,
   *   moduleRegistry: object,
   *   eventBus: object,
   *   dmaicTiles: object,
   *   workspace: object,
   *   pages: Map<string, { show(): Promise<void>, hide(): void }>,
   *   Alpine: object,
   *   rehydrateProject?: (options: { navigate: boolean }) => Promise<void>,
   *   win?: object,
   * }} deps
   */
  constructor({ stateManager, moduleRegistry, eventBus, dmaicTiles, workspace, pages, Alpine, rehydrateProject = null, win = window }) {
    this._sm = stateManager;
    this._reg = moduleRegistry;
    this._bus = eventBus;
    this._tiles = dmaicTiles;
    this._ws = workspace;
    this._pages = pages || new Map();
    this._Alpine = Alpine;
    /** Rebuilds workspace and tiles after a project switch. */
    this._rehydrateProject = rehydrateProject;
    /** Rebuilt for another project, but no phase shown yet. */
    this._blank = false;
    this._win = win;
    this._applying = false;
    /** @type {Route|null} Most recent applied route whose kind !== 'page'. */
    this._lastNonPageRoute = null;
    /** @type {Route|null} The currently applied route (any kind). */
    this._currentRoute = null;
    /** @type {Map<string, object>|null} Action verb registry (see action-verbs.js). */
    this._verbs = null;
    /** @type {object|null} Progress dialog controller (ui/dialog/progress.js). */
    this._progress = null;
    this._notify = null;
    this._i18n = null;
  }

  /**
   * Die zuletzt angewandte Route (jede Art), oder null vor der ersten.
   * @returns {Route|null}
   */
  getCurrentRoute() { return this._currentRoute; }

  /**
   * Wire the action verb registry after construction (the verbs need a router
   * reference themselves, so they cannot be built before it exists).
   * @param {Map<string, object>} verbs
   * @param {object} progress  progress dialog controller (open/update/close)
   * @param {function} notify
   * @param {object} i18n
   * @returns {void}
   */
  setActionVerbs(verbs, progress, notify, i18n) {
    this._verbs = verbs;
    this._progress = progress;
    this._notify = notify;
    this._i18n = i18n;
  }

  /** Attach hashchange listener and apply the current hash once. */
  start() {
    this._win.addEventListener('hashchange', () => { this.applyHash(); });
    // When a page is closed via Escape / overlay sibling / any hide() path,
    // revert to the last non-page route — but only if we're still on that page.
    this._bus.on('page:closed', ({ pageId }) => {
      if (this._applying) return; // avoid loops
      if (!this._currentRoute || this._currentRoute.kind !== 'page' || this._currentRoute.pageId !== pageId) return;
      this.navigateBackFromPage(pageId);
    });
    // A module (or the deep link) brings an instance to the front. The
    // workspace reports its own switches with `by`; those are no requests.
    this._bus.on('module:activated', ({ instanceId, by }) => {
      const cur = this._currentRoute;
      if (by || (cur?.kind === 'module' && cur.instanceId === instanceId)) return;
      if (!findInstancePhase(this._sm, instanceId)) return;
      this.navigate({ kind: 'module', projectId: this._sm.getActiveProjectId(), instanceId, sub: [] });
    });
    // Mirror scenario-loader progress into the progress dialog as a LIST: one row
    // per item, newest on top, so the user can read what happened instead of
    // watching a single line flash past. `index` is the row key — the loader
    // emits it on both events for the same item.
    this._bus.on('scenario:progress', ({ index, total, exampleId, title }) => {
      const name = title?.[this._i18n?.getLanguage?.()] || title?.en || exampleId || '';
      this._progress?.addItem({
        id: index,
        label: this._i18n?.t('actions.progressModule', { index, total, name }) ?? `${index}/${total} ${name}`,
      });
    });
    // The loader announces an item BEFORE it knows the outcome; this settles
    // that row. Only the boolean `ok` is used — the payload's developer-facing
    // error text (if any) never reaches the UI.
    this._bus.on('scenario:item-done', ({ index, ok }) => {
      this._progress?.markItem(index, ok !== false);
    });
    return this.applyHash();
  }

  /** Parse the live hash and apply it (no hash write). Used on boot + back/fwd. */
  async applyHash() {
    if (this._applying) return;
    const route = parseHash(this._win.location.hash);
    await this._applyRoute(route);
  }

  /**
   * Navigation entry point: write the canonical hash, then apply.
   * @param {Route} route
   * @param {{ replace?: boolean, activateFallback?: boolean }} [opts]
   */
  async navigate(route, { replace = false, activateFallback = true } = {}) {
    if (this._applying) return; // re-entrancy guard (in-app handlers)
    const hash = serializeRoute(route);
    if (replace) {
      this._win.history.replaceState(null, '', hash);
    } else {
      this._win.history.pushState(null, '', hash);
    }
    await this._applyRoute(route, activateFallback);
  }

  /**
   * Internal layer chain: kernel → frame/UI → module.
   * Sets _applying guard to prevent re-entrancy.
   * @param {Route} route
   * @param {boolean} [activateFallback] Allow phase selection before exact module activation.
   */
  async _applyRoute(route, activateFallback = true) {
    this._applying = true;
    try {
      // Track current route and remember last non-page route for revert.
      this._currentRoute = route;
      if (route.kind !== 'page') {
        this._lastNonPageRoute = route;
      }

      // ── kernel: switch project / cycle ──
      // Only when the project actually differs — switchProject() saves, flushes
      // and reloads all state, which fires data-change events. Calling it on
      // same-project navigation (every phase/module/tab change) triggers a
      // redundant project reload + module re-analysis (e.g. duplicate chart
      // renders on tab switches).
      const before = this._sm.getActiveProjectId?.();
      if (route.projectId && route.projectId !== before) {
        await this._sm.switchProject?.(route.projectId);
        const opened = this._sm.getActiveProjectId?.();
        // A deleted project (history, bookmark) leaves the open one in place.
        const missing = Boolean(opened) && opened !== route.projectId;
        if (!missing || opened !== before) {
          this._reg.setActiveCycle?.(this._sm.getProjectCycle?.() ?? undefined);
          // Otherwise the old project's modules stay mounted and save into this one.
          if (this._rehydrateProject) {
            await this._rehydrateProject({ navigate: false });
            this._blank = true;
          }
        }
        if (missing) { await this._showPhase(this._tiles.getActivePhase?.()); return; }
      }

      setRouteStore(this._Alpine, route);

      // ── frame/UI: page vs phase vs module ──
      switch (route.kind) {
        case 'page': {
          const page = this._pages.get(route.pageId);
          for (const [id, p] of this._pages) {
            if (id !== route.pageId) p.hide?.();
          }
          if (page) {
            // A page whose code is its own chunk can take seconds to load:
            // release the guard so navigation during the load is applied.
            const shown = page.show?.();
            this._applying = false;
            await shown;
            if (this._currentRoute !== route) {
              page.hide?.();                       // the user left while it loaded
            } else if (page.isOpen && !page.isOpen()) {
              await this.navigateBackFromPage(route.pageId); // load failed: do not sit on its URL
            }
          }
          break;
        }
        case 'phase': {
          this._hideAllPages();
          // Only re-select when the phase actually changed — selectPhase
          // re-renders the DMAIC tiles (and their menus), a visible flicker.
          if (this._blank || this._tiles.getActivePhase?.() !== route.phaseId) {
            this._tiles.selectPhase(route.phaseId);
          }
          this._blank = false;
          // Forward to active/first module instance if the phase is non-empty.
          const phaseInstances = this._sm.get(`phases.${route.phaseId}`) ?? [];
          // A phase with modules forwards to one; that module route is remembered.
          if (phaseInstances.length === 0) this._rememberRoute({ kind: 'phase', phaseId: route.phaseId });
          if (phaseInstances.length > 0) {
            // Prefer the module the workspace selected for this phase (it
            // reopens the one last used there). Ask for the id, not the
            // module info: that is null while the module still mounts.
            const activeId = this._ws?.getActiveInstanceId?.()
              ?? this._ws?.getActiveModuleInfo?.()?.instanceId;
            const activeInPhase = phaseInstances.some(inst => inst.instanceId === activeId);
            const targetId = activeInPhase
              ? activeId
              : phaseInstances[0].instanceId;
            this._applying = false;                  // allow the nested navigate to run
            await this.navigate(
              { kind: 'module', projectId: route.projectId, instanceId: targetId, sub: [] },
              { replace: true },
            );
            
          }
          break;
        }
        case 'module': {
          const phaseId = findInstancePhase(this._sm, route.instanceId);
          if (!phaseId) {                            // unknown instance: leave as-is
            if (this._blank) await this._showPhase();
            return;
          }
          this._blank = false;
          this._rememberRoute({ kind: 'module', instanceId: route.instanceId, phaseId });
          this._hideAllPages();
          // Only (re)activate when switching to a DIFFERENT module. If it is
          // already active, only the sub-route changed (e.g. a tab) —
          // setRouteStore() above already updated the store, so the module's
          // onRouteChanged fires. Re-activating would re-select the phase
          // (re-render tiles/menu — visible flicker) and re-emit
          // module:activated (module re-render / re-analysis).
          const active = this._ws?.getActiveModuleInfo?.();
          if (!active || active.instanceId !== route.instanceId) {
            // The workspace can select the exact module before it announces
            // the phase. Scoped navigation must not mount a different tab
            // by first selecting the phase as a separate user action.
            if (activateFallback && this._tiles.getActivePhase?.() !== phaseId) {
              this._tiles.selectPhase(phaseId);
            }
            this._bus.emit('module:activated', { instanceId: route.instanceId });
          }
          break;
        }
        case 'action': {
          // One-shot command: run the verb, then perform EXACTLY ONE
          // navigation to the route it returns. Verbs never navigate
          // themselves (see action-verbs.js).
          const verb = this._verbs?.get(route.verb);
          if (!verb) {
            this._notify?.(
              this._i18n?.t('actions.unknown', { verb: route.verb }) ?? 'Unknown action',
              'error',
            );
            this._applying = false;                // allow the nested navigate to run
            await this.navigate({ kind: 'project', projectId: this._sm.getActiveProjectId() }, { replace: true });
            return;
          }
          // The verb owns its dialog: whether one appears at all (modal), what
          // it shows while running (render) and whether it stays open for a
          // confirmation afterwards (done). The router only executes.
          const cfg = verb.modal ?? null;
          let target = null;
          // false only when a hold() was cancelled from outside (see below).
          let confirmed = true;
          try {
            if (cfg) this._progress?.open(cfg.render(route.args));
            const res = await verb.run(route.args);
            target = res?.route ?? null;
            // hold() resolves true on the user's confirm and false when the
            // dialog was closed/re-purposed by anyone else — so it can never
            // wait forever, and a cancellation is not read as "go ahead".
            if (cfg?.done) {
              const held = await this._progress?.hold(cfg.done(res?.detail ?? null, route.args));
              confirmed = held !== false;
            }
          } catch (err) {
            // A known verb that threw is NOT an unknown action — say so.
            console.warn('[Router] action failed', route.verb, err);
            this._notify?.(
              this._i18n?.t('actions.failed', { verb: route.verb }) ?? 'Action failed',
              'error',
            );
          } finally {
            // Always: a stuck dialog would leave the app unusable. Idempotent —
            // on the holding path hold() has already closed it.
            this._progress?.close();
          }
          // A cancelled hold means someone else took over the UI — navigating
          // to the verb's target now would fight them for the route.
          if (!confirmed) return;
          this._applying = false;                  // allow the nested navigate to run
          await this.navigate(
            target ?? { kind: 'project', projectId: this._sm.getActiveProjectId() },
            { replace: true },
          );
          return;
        }
        case 'module-new': {
          const def = this._reg.get(route.moduleType);
          if (!def) {
            this._applying = false;                  // allow the nested navigate to run
            await this.navigate({ kind: 'project', projectId: route.projectId }, { replace: true });
            return;
          }
          let newId;
          try {
            newId = createInstance(this._sm, this._reg, this._bus, route.moduleType, def,
              { phase: route.phaseId ?? undefined });
          } catch (err) {
            // Either way back to the project, like an unknown module type —
            // a dead `module/new/…` hash would retry on every reload.
            const refused = isInstanceRefusal(err);
            if (refused) {
              // `canAddInstance` refused (completed project, existing
              // singleton, phase not allowed): tell the user why.
              const t = this._i18n?.t?.bind(this._i18n);
              this._notify?.(t ? refusalMessage(err, route.moduleType, t) : err.message, 'info');
            } else {
              console.error('[Router] creating a module failed', route.moduleType, err);
            }
            this._applying = false;                  // allow the nested navigate to run
            await this.navigate({ kind: 'project', projectId: route.projectId }, { replace: true });
            // A bug is not a refusal: the caller's promise rejects, so the
            // error log records it instead of it vanishing here.
            if (!refused) throw err;
            return;
          }
          this._applying = false;                    // allow the nested navigate to run
          await this.navigate(
            { kind: 'module', projectId: route.projectId, instanceId: newId, sub: [] },
            { replace: true },
          );
          break;
        }
        case 'project':
          if (this._blank) await this._showLastRoute(); // otherwise no view change
          break;
        default:
          break; // root / invalid: no view change
      }
    } finally {
      this._applying = false;
    }
  }

  /**
   * Remember the phase or module just shown, for the next switch back to the
   * open project.
   * @param {import('../storage/storage-adapter.js').LastRoute} route
   */
  _rememberRoute(route) {
    this._sm.setLastRoute?.(this._sm.getActiveProjectId?.(), route);
  }

  /**
   * Show where the user last was in the open project: the remembered module,
   * else its phase, else the first phase. A module removed since, or a phase
   * no longer in the cycle, never leaves a dead route.
   */
  async _showLastRoute() {
    const last = this._sm.getLastRoute?.(this._sm.getActiveProjectId?.());
    if (last?.kind === 'module' && findInstancePhase(this._sm, last.instanceId)) {
      this._applying = false;                        // allow the nested navigate to run
      await this.navigate({
        kind: 'module',
        projectId: this._sm.getActiveProjectId(),
        instanceId: last.instanceId,
        sub: [],
      }, { replace: true });
      return;
    }
    const phases = getAllPhaseIds(this._sm.getProjectCycle());
    await this._showPhase(last && phases.includes(last.phaseId) ? last.phaseId : undefined);
  }

  /**
   * Show a phase of the open project, by default its first one.
   * @param {string|null} [phaseId]
   */
  async _showPhase(phaseId) {
    this._applying = false;                          // allow the nested navigate to run
    await this.navigate({
      kind: 'phase',
      projectId: this._sm.getActiveProjectId(),
      phaseId: phaseId ?? getPhaseIds(this._sm.getProjectCycle())[0],
    }, { replace: true });
  }

  /**
   * Navigate back from a page overlay to the last non-page route (or active phase).
   * Only routes with kind 'phase' or 'module' guarantee _hideAllPages() is called
   * inside _applyRoute, so we always fall back to a phase route when the stored
   * non-page route has a kind that would not close pages (root/project/invalid).
   * Called when the user closes a page via its toggle button, or via the
   * `page:closed` event (Escape / overlay sibling close).
   * @param {string} _pageId  (unused, kept for symmetry with the event)
   */
  async navigateBackFromPage(_pageId) {
    const phaseFallback = {
      kind: 'phase',
      projectId: this._sm.getActiveProjectId(),
      phaseId: this._tiles.getActivePhase?.() ?? 'define',
    };
    const last = this._lastNonPageRoute;
    // A module deleted since would leave the page open: its route is not applied.
    const usable = last?.kind === 'phase' || (last?.kind === 'module' && !!findInstancePhase(this._sm, last.instanceId));
    const target = usable ? last : phaseFallback;
    await this.navigate(target, { replace: true });
  }

  /** Hide every page overlay. Called before activating a phase or module route. */
  _hideAllPages() {
    for (const [, p] of this._pages) {
      p.hide?.();
    }
  }
}
