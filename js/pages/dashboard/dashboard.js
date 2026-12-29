/**
 * D.Mike — Dashboard page (dashboard.js)
 * Thin host: owns the DashboardGrid, the add-tile menu, layout/title
 * persistence, PNG/SVG export and refresh wiring. Every tile comes from a tile
 * file: a module's (manifest `loadTile`) or a host tile (tiles/index.js),
 * loaded and enumerated via enumerate-tiles.js. Tile contract: the lifecycle in js/pages/dashboard/tile-render.js.
 */

import { createPage } from '../../core/create-page.js';
import { h } from '../../core/dom.js';
import { DashboardGrid } from '../../ui/dashboard-grid.js';
import { DEFAULT_DASHBOARD_LAYOUT } from './default-layout.js';
import { enumerateTiles, loadTileModules, refreshEventsOf, copyId, copyDescriptor, sourceChoices, customRefreshEvents, refreshTargets, hasStateTitle } from './enumerate-tiles.js';
import { renderTileSafely, disposeTile, tileSource } from './tile-render.js';
import { schemaOf, resolveSettings, toStored, withTileSettings, settingsToStoreOnLayoutSave, layoutToStoreOnSave, titlesToStoreOnLayoutSave, chartEditsToStoreOnLayoutSave, withCopiedChartEdits, SOURCE_KEY, sourceField, coerceValue } from './tile-settings.js';
import { buildSettingsForm } from './tile-settings-form.js';
import { deferredSource } from '../../core/source.js';
import { PINS_PATH, pinsOf } from '../../core/table-pin/pins.js';
import { neededHostTiles } from './tiles/index.js';

const page = createPage({
  id: 'dashboard',
  templateUrl: new URL('js/pages/dashboard/dashboard.html', document.baseURI).href,
  container: '#dashboard-area',
  button: '#dashboard-btn',
  overlay: 'dashboard',
  bodyClass: 'dashboard-area-open',
  i18nKey: 'dashboard',

  data(ctx, t) {
    return {
      title: () => t('title'),
      projectName: () => ctx.stateManager.get('projectMeta.name') || '',
      addLabel: () => `+ ${  t('addTile')}`,
    };
  },

  mount(containerEl, ctx) {
    const { eventBus, stateManager, i18n, chartManager, themeManager, moduleRegistry, notify } = ctx;
    const dialog = ctx.dialog?.forView?.() ?? ctx.dialog;
    const gridAnchor = containerEl.querySelector('[data-ref="grid"]');
    // Der Leser fremder Instanzen für die Kacheln (ctx.source, derived).
    const source = deferredSource(stateManager);
    const tableServices = {
      stateManager, moduleRegistry, i18n, moduleResources: ctx.moduleResources, instances: ctx.instances,
    };

    const handle = { grid: null, addMenuEl: null, _onDocClick: null, _unsubs: [], render: null, _renderGen: 0, _toolbarWired: false, _allTilesLoaded: false, _refreshUnsubs: [], _lastLayout: [], tileModules: [] };

    const theme = () => themeManager?.getTheme?.() ?? 'light';

    /** Storage drops writes of a closed project: refuse before anything changes on screen. @returns {boolean} */
    const canEdit = () => {
      if (stateManager.isCompleted?.() !== true) return true;
      notify?.(i18n.t('app.projectReadOnly'), 'info');
      return false;
    };
    /** Close an open settings dialog with the page: saved later, it would reach whichever project is active then. */
    const closeDialogs = () => {
      if (dialog?.viewGone?.()) notify?.(i18n.t('common.dialogInputNotSaved'), 'info');
    };
    handle.closeDialogs = closeDialogs;

    let descriptors = [];
    const descriptorFor = (tileId) => descriptors.find(d => d.id === tileId);
    /** Tiles the user made: removing them drops everything stored for them. */
    const goneWhenRemoved = (d) => !!(d?.isCopy || d?.isPin);
    /** Tiles whose source can be chosen and that can be duplicated. */
    const isSourceCapable = (d) => !!(d?.kind && d.moduleId && d.instanceId);

    // A full render or unmount builds/drops the whole grid without firing
    // onTileRemoved, so release every placed tile (charts, listeners) first.
    const disposePlacedTiles = () => {
      if (!handle.grid) return;
      for (const id of handle.grid.getPlacedTileIds()) {
        disposeTile(descriptorFor(id)?.tile, handle.grid.getTileBody(id), { tileId: id });
      }
    };
    handle.disposePlacedTiles = disposePlacedTiles;

    // ── Module-owned tile dispatch ───────────────────────────────────────
    /** Resolved settings of a tile: stored overrides over schema defaults. */
    const settingsFor = (tileId, tile) =>
      resolveSettings(schemaOf(tile), (stateManager.get('dashboard.tileSettings') || {})[tileId]);

    const tileArgs = ({ id, instanceId, moduleId }, settings, rerender) => ({
      tileId: id, instanceId, settings,
      state: instanceId ? stateManager.getModuleState(instanceId) : null,
      i18n, theme: theme(), stateManager,
      // Nachgeladenes Fremdmodul: dieselbe Einbettung neu zeichnen.
      source: tileSource(source, rerender),
      // Only a host tile may evaluate the table of a module (ADR architecture/tile-contract).
      ...(moduleId ? {} : { tableServices }),
    });

    const renderTile = async (tileId) => {
      const descriptor = descriptorFor(tileId);
      const body = handle.grid?.getTileBody(tileId);
      if (!descriptor?.tile || !body) return;
      const args = tileArgs(descriptor, settingsFor(tileId, descriptor.tile), () => {
        if (page.isOpen()) void renderTile(tileId);
      });
      const tileCharts = chartManager?.forTile?.(tileId) ?? chartManager;
      await renderTileSafely(descriptor.tile, body, { ...args, chartManager: tileCharts }, i18n);
    };

    // ── Tile settings dialog ─────────────────────────────────────────────
    // Source-capable tiles get the host-owned `_source` select first. For a
    // base tile it defaults to the enumerated instance (stored sparsely); a
    // copy has no enumerated instance, so its `_source` is always stored.
    const openTileSettings = async (tileId) => {
      const d = descriptorFor(tileId);
      if (!d?.tile || !dialog || !canEdit()) return;
      dialog.viewReady?.();
      const ownSchema = schemaOf(d.tile);
      const capable = isSourceCapable(d);
      const schema = capable
        ? {
          [SOURCE_KEY]: sourceField(sourceChoices(stateManager.get('phases'), d.moduleId, i18n),
            d.isCopy ? d.instanceId : d.baseInstanceId),
          ...ownSchema,
        }
        : ownSchema;
      if (Object.keys(schema).length === 0) return;
      const stored = (stateManager.get('dashboard.tileSettings') || {})[tileId];
      const form = buildSettingsForm(schema, resolveSettings(schema, stored), i18n);
      const tileTitle = (stateManager.get('dashboard.titles') || {})[tileId] || d.title;
      const preview = d.tile.previewWidgetId ? h('div', { 'data-ref': 'tile-settings-preview' }) : null;
      const previewId = `${tileId}:preview`;
      const redraw = () => {
        if (!preview?.isConnected) return;
        const values = form.read();
        const instanceId = capable ? coerceValue(schema[SOURCE_KEY], values[SOURCE_KEY]) : d.instanceId;
        const args = tileArgs({ id: previewId, instanceId, moduleId: d.moduleId }, values, redraw);
        void renderTileSafely(d.tile, preview, args, i18n);
      };
      let content = form.el;
      if (preview) {
        const label = i18n.t(`modules.${d.moduleId}.tilePreview`);
        content = h('div', null, form.el, h('section', { 'aria-label': label }, h('h3', null, label), preview));
      }
      const unsubscribe = preview ? form.onChange(redraw) : null;
      let confirmed;
      try {
        confirmed = await dialog.form({
          title: i18n.t('dashboard.tileSettings.title', { title: tileTitle }),
          content,
          footerStart: form.reset,
          ...(preview ? { size: 'wide', onMount: redraw } : {}),
        });
      } finally {
        unsubscribe?.();
        if (preview) disposeTile(d.tile, preview, { tileId: previewId });
      }
      if (confirmed !== true) return;
      const values = form.read();
      const latest = stateManager.get('dashboard.tileSettings') || {};
      const next = toStored(schema, values, latest[tileId]);
      const source = capable ? coerceValue(schema[SOURCE_KEY], values[SOURCE_KEY]) : null;
      if (d.isCopy) next[SOURCE_KEY] = source;
      stateManager.set('dashboard.tileSettings', withTileSettings(latest, tileId, next));
      // A new source changes instance and title: re-enumerate, then retitle
      // and re-render only this tile (the rest of the grid stays untouched).
      if (capable && source !== d.instanceId) {
        descriptors = enumerateTiles(handle.tileModules, ctx);
        const rebound = descriptorFor(tileId);
        if (rebound) handle.grid?.setTileTitle(tileId, rebound.title);
      }
      const body = handle.grid?.getTileBody(tileId);
      if (body) disposeTile(d.tile, body, { tileId });
      await renderTile(tileId);
    };

    // ── Duplicate ────────────────────────────────────────────────────────
    // A copy is "<kind>~<uid>" with the original's stored settings, chart
    // edits and effective source; a user-edited title is not copied. Settings and
    // descriptor exist before addTile, whose layout save prunes unknown ids.
    const duplicateTile = async (tileId) => {
      const d = descriptorFor(tileId);
      if (!isSourceCapable(d) || !handle.grid || !canEdit()) return;
      const id = copyId(d.kind);
      const copy = copyDescriptor({ moduleId: d.moduleId, tile: d.tile, kind: d.kind }, id, d.instanceId, ctx);
      if (!copy) return;
      const all = stateManager.get('dashboard.tileSettings') || {};
      stateManager.set('dashboard.tileSettings',
        withTileSettings(all, id, { ...(all[tileId] || {}), [SOURCE_KEY]: d.instanceId }));
      const copiedEdits = withCopiedChartEdits(stateManager.get('dashboard.chartEdits'), tileId, id);
      if (copiedEdits) stateManager.set('dashboard.chartEdits', copiedEdits);
      descriptors.push(copy);
      const def = buildTileDefs().find(x => x.id === id);
      if (handle.grid.addTile(def)) {
        await renderTile(id);
        return;
      }
      descriptors = descriptors.filter(x => x.id !== id);
      stateManager.set('dashboard.tileSettings',
        withTileSettings(stateManager.get('dashboard.tileSettings'), id, {}));
      if (copiedEdits) {
        const rest = { ...(stateManager.get('dashboard.chartEdits') || {}) };
        delete rest[id];
        stateManager.set('dashboard.chartEdits', rest);
      }
    };

    // ── Tile-def assembly ───────────────────────────────────────
    const buildTileDefs = () => {
      return descriptors.map(d => ({
        id: d.id, i18nTitle: d.i18nTitle,
        title: d.title || (d.i18nTitle ? i18n.t(d.i18nTitle) : d.id),
        defaultW: d.defaultW, defaultH: d.defaultH, minW: d.minW, minH: d.minH,
        removeLabel: i18n.t('dashboard.removeTile'),
        moveTitle: i18n.t('dashboard.moveTile'),
        resizeTitle: i18n.t('dashboard.resizeTile'),
        hasSettings: !!d.tile && (isSourceCapable(d) || Object.keys(schemaOf(d.tile)).length > 0),
        settingsLabel: i18n.t('dashboard.tileSettings.open'),
        canDuplicate: isSourceCapable(d),
        duplicateLabel: i18n.t('dashboard.duplicateTile'),
      }));
    };

    // ── Layout persistence ───────────────────────────────────────────────
    const loadLayout = () => {
      const saved = stateManager.get('dashboard.layout');
      return (Array.isArray(saved) ? saved : DEFAULT_DASHBOARD_LAYOUT).map(x => ({ ...x }));
    };
    // Stored tile settings whose tile no longer enumerates (instance deleted)
    // are pruned here — but only when every tile file loaded in this render,
    // so a transient chunk error never deletes settings. Likewise the layout
    // entries of tiles that are unknown due to a load error are kept.
    const saveLayout = () => {
      if (!handle.grid || stateManager.isCompleted?.() === true) return;
      const ids = descriptors.map(d => d.id);
      stateManager.set('dashboard.layout', layoutToStoreOnSave(
        handle.grid.getLayout(), stateManager.get('dashboard.layout'), ids, handle._allTilesLoaded));
      const pruned = settingsToStoreOnLayoutSave(
        stateManager.get('dashboard.tileSettings'), ids, handle._allTilesLoaded);
      if (pruned) stateManager.set('dashboard.tileSettings', pruned);
      const titles = titlesToStoreOnLayoutSave(
        stateManager.get('dashboard.titles'), ids, handle._allTilesLoaded);
      if (titles) stateManager.set('dashboard.titles', titles);
      const edits = chartEditsToStoreOnLayoutSave(
        stateManager.get('dashboard.chartEdits'), ids, handle._allTilesLoaded);
      if (edits) stateManager.set('dashboard.chartEdits', edits);
    };

    // ── Add-menu popover ─────────────────────────────────────────────────
    const closeAddMenu = () => {
      if (!handle.addMenuEl) return;
      handle.addMenuEl.remove();
      handle.addMenuEl = null;
      if (handle._onDocClick) {
        document.removeEventListener('click', handle._onDocClick, true);
        handle._onDocClick = null;
      }
    };

    const openAddMenu = (toolbar) => {
      closeAddMenu();
      const placed = new Set(handle.grid.getPlacedTileIds());
      const allDefs = buildTileDefs();
      // Copies and pins are never offered: a removed one is gone for good.
      const available = allDefs.filter(t => !placed.has(t.id) && !goneWhenRemoved(descriptorFor(t.id)));

      const menu = h('div', { class: 'dashboard-area__add-menu' });
      if (available.length === 0) {
        menu.append(h('div', { class: 'dashboard-area__add-menu-empty' }, i18n.t('dashboard.addTileEmpty')));
      } else {
        available.forEach(t => {
          const item = h('button', {
            type: 'button',
            class: 'dashboard-area__add-menu-item',
            'data-tile-id': t.id,
          }, t.title || i18n.t(t.i18nTitle));
          item.addEventListener('click', () => {
            const def = allDefs.find(x => x.id === t.id);
            if (def && handle.grid.addTile(def)) renderTile(t.id);
            closeAddMenu();
          });
          menu.append(item);
        });
      }
      toolbar.appendChild(menu);
      handle.addMenuEl = menu;

      handle._onDocClick = (e) => {
        if (!handle.addMenuEl) return;
        if (!handle.addMenuEl.contains(e.target) && !e.target.closest('[data-ref="add-btn"]')) {
          closeAddMenu();
        }
      };
      setTimeout(() => {
        if (handle._onDocClick) document.addEventListener('click', handle._onDocClick, true);
      }, 0);
    };

    // ── Toolbar wiring ───────────────────────────────────────────────────
    // The header (add / export buttons) is rendered once by createPage and
    // persists across every render() rebuild of the grid. Wire its listeners
    // exactly once — re-wiring on each render() would stack duplicate click
    // handlers on the same button, so the add-button would toggle the menu
    // open then immediately shut again ("Kachel hinzufügen" without effect).
    // Handlers read handle.grid / projectMeta lazily so they stay current.
    const wireToolbar = () => {
      if (handle._toolbarWired) return;
      handle._toolbarWired = true;
      const addBtn = containerEl.querySelector('[data-ref="add-btn"]');
      const toolbar = containerEl.querySelector('.dashboard-area__toolbar');
      addBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (handle.addMenuEl) closeAddMenu();
        else if (canEdit()) openAddMenu(toolbar);
      });
      const slug = () => (stateManager.get('projectMeta.name') || 'dashboard').replace(/[^a-zA-Z0-9äöüÄÖÜß-]/g, '_');
      containerEl.querySelector('[data-ref="export-png-btn"]')?.addEventListener('click', () => handle.grid?.exportAllAsPng(`${slug()}.png`));
      containerEl.querySelector('[data-ref="export-svg-btn"]')?.addEventListener('click', () => handle.grid?.exportAllAsSvg(`${slug()}.svg`));
    };

    // ── Full render ──────────────────────────────────────────────────────
    const render = async () => {
      // Render-generation guard: render() is invoked un-awaited from several
      // event handlers and awaits between tearing down and rebuilding the
      // shared handle.grid ref. Bump the generation and bail at every await
      // point if a newer render has superseded this one.
      const gen = ++handle._renderGen;

      disposePlacedTiles();
      if (handle.grid) { handle.grid.destroy(); handle.grid = null; }
      closeAddMenu();

      // Load the tile files of the modules used in this project.
      const { tileModules, allLoaded } = await loadTileModules(
        moduleRegistry, stateManager.get('phases'), neededHostTiles(stateManager));
      if (handle._renderGen !== gen) return;
      handle._allTilesLoaded = allLoaded;
      handle.tileModules = tileModules;
      descriptors = enumerateTiles(tileModules, ctx);

      // Refresh subscriptions (contract field `refreshOn`), rebuilt on every
      // full render so language/theme re-renders never stack handlers.
      // state:saved and resize are handled by the shared handlers below.
      // Targets are resolved when the event fires, so copies duplicated after
      // this render refresh too.
      handle._refreshUnsubs.forEach(off => off());
      handle._refreshUnsubs = [];
      for (const ev of customRefreshEvents(tileModules)) {
        const cb = () => {
          if (!page.isOpen() || !handle.grid) return;
          refreshTargets(descriptors, handle.grid.getPlacedTileIds(), ev).forEach(id => renderTile(id));
        };
        eventBus.on(ev, cb);
        handle._refreshUnsubs.push(() => eventBus.off(ev, cb));
      }

      handle.grid = new DashboardGrid(gridAnchor, { cols: 12, rowHeight: 40, gap: 12 });
      handle.grid.onLayoutChange = (layout) => {
        saveLayout();
        const prev = new Map((handle._lastLayout || []).map(l => [l.tileId, l]));
        handle._lastLayout = layout.map(x => ({ ...x }));
        for (const item of layout) {
          const before = prev.get(item.tileId);
          // A tile without a previous entry was just added (addTile renders it): not a resize.
          const resized = !!before && (before.w !== item.w || before.h !== item.h);
          const d = descriptorFor(item.tileId);
          if (d?.tile && resized && refreshEventsOf(d.tile).includes('resize')) renderTile(item.tileId);
        }
      };
      handle.grid.onTileRemoved = (tileId, body) => {
        const d = descriptorFor(tileId);
        if (body) disposeTile(d?.tile, body, { tileId });
        const allSettings = stateManager.get('dashboard.tileSettings') || {};
        if (Object.hasOwn(allSettings, tileId)) {
          stateManager.set('dashboard.tileSettings', withTileSettings(allSettings, tileId, {}));
        }
        // A removed copy or pin is gone for good, so are its user title and chart edits.
        // A base tile keeps both for when it is added back.
        const pins = pinsOf(stateManager);
        if (Object.hasOwn(pins, tileId)) {
          const rest = { ...pins };
          delete rest[tileId];
          stateManager.set(PINS_PATH, rest);
          descriptors = descriptors.filter(x => x.id !== tileId);
        }
        const titles = stateManager.get('dashboard.titles') || {};
        if (goneWhenRemoved(d) && Object.hasOwn(titles, tileId)) {
          const rest = { ...titles };
          delete rest[tileId];
          stateManager.set('dashboard.titles', rest);
        }
        const chartEdits = stateManager.get('dashboard.chartEdits') || {};
        if (goneWhenRemoved(d) && Object.hasOwn(chartEdits, tileId)) {
          const rest = { ...chartEdits };
          delete rest[tileId];
          stateManager.set('dashboard.chartEdits', rest);
        }
        // Removing a re-bound base tile dropped its `_source`; re-enumerate so
        // the add menu offers it on its own instance with its own title.
        if (d && !d.isCopy && d.instanceId !== d.baseInstanceId) {
          descriptors = enumerateTiles(handle.tileModules, ctx);
        }
      };
      handle.grid.canEdit = canEdit;
      handle.grid.onSettingsRequested = (tileId) => { openTileSettings(tileId); };
      handle.grid.onDuplicateRequested = (tileId) => { duplicateTile(tileId); };
      handle.grid.onTitleChanged = (tileId, newTitle) => {
        const titles = stateManager.get('dashboard.titles') || {};
        titles[tileId] = newTitle;
        stateManager.set('dashboard.titles', titles);
      };

      const tileDefs = buildTileDefs();
      const layout = loadLayout().filter(l => tileDefs.some(d => d.id === l.tileId));
      handle.grid.setTiles(tileDefs, layout);
      // The table menu only stores a pin; its tile gets a place here.
      const placed = new Set(handle.grid.getPlacedTileIds());
      for (const d of descriptors) if (d.isPin && !placed.has(d.id)) handle.grid.addTile(tileDefs.find(x => x.id === d.id));
      handle._lastLayout = handle.grid.getLayout().map(x => ({ ...x }));

      for (const item of handle.grid.getLayout()) {
        await renderTile(item.tileId);
        if (handle._renderGen !== gen) return;
      }

      wireToolbar();
      // Completion marker: the static grid anchor is visible before the
      // awaited tile files are placed, so observers wait for this instead.
      gridAnchor.dataset.renderedGen = String(gen);
    };

    handle.render = render;

    // ── Live-update subscriptions ────────────────────────────────────────
    const sub = (ev, cb) => { eventBus.on(ev, cb); handle._unsubs.push(() => eventBus.off(ev, cb)); };

    // Titles that follow the state (`titlePrefix` as a function) change with it.
    const refreshTitles = () => {
      if (!handle.tileModules?.some(({ tile }) => hasStateTitle(tile))) return;
      const before = new Map(descriptors.map(d => [d.id, d.title]));
      descriptors = enumerateTiles(handle.tileModules, ctx);
      for (const d of descriptors) if (before.get(d.id) !== d.title) handle.grid.setTileTitle(d.id, d.title);
    };

    sub('state:saved', () => {
      if (!page.isOpen() || !handle.grid) return;
      refreshTitles();
      // Tiles re-render only if they opt into state:saved (the default).
      for (const item of handle.grid.getLayout()) {
        const d = descriptorFor(item.tileId);
        if (d?.tile && !refreshEventsOf(d.tile).includes('state:saved')) continue;
        renderTile(item.tileId);
      }
    });
    sub('project:renamed', ({ name }) => {
      if (!page.isOpen()) return;
      const el = containerEl.querySelector('[data-ref="project-name"]');
      if (el) el.textContent = name;
    });
    // Intentional dual handling: createPage's own onLang re-translates the
    // header template (Alpine x-text via destroy/initTree on containerEl), while
    // this sub rebuilds the imperative grid (different DOM, untouched by Alpine).
    // The grid is rebuilt exactly once — here — so there is no redundancy.
    sub('language:changed', () => { if (page.isOpen()) render(); });
    sub('project:loaded', () => { if (page.isOpen()) render(); });
    sub('project:imported', () => { if (page.isOpen()) render(); });
    sub('theme:changed', () => { if (page.isOpen()) render(); });

    return handle;
  },

  onShow(_containerEl, _ctx) {
    const handle = page.mountHandle();
    if (handle?.render) handle.render();
  },

  onHide(_containerEl, _ctx) {
    const handle = page.mountHandle();
    handle?.closeDialogs?.();
    if (handle?.addMenuEl) {
      handle.addMenuEl.remove();
      handle.addMenuEl = null;
      if (handle._onDocClick) {
        document.removeEventListener('click', handle._onDocClick, true);
        handle._onDocClick = null;
      }
    }
  },

  unmount(containerEl, ctx, handle) {
    if (!handle) return;
    // Invalidate a render still awaiting loadTileModules so it cannot
    // subscribe refresh handlers or rebuild the grid after unmount.
    handle._renderGen++;
    handle.disposePlacedTiles?.();
    if (handle.grid) { handle.grid.destroy(); handle.grid = null; }
    if (handle.addMenuEl) { handle.addMenuEl.remove(); handle.addMenuEl = null; }
    if (handle._onDocClick) { document.removeEventListener('click', handle._onDocClick, true); handle._onDocClick = null; }
    handle._unsubs.forEach(off => off());
    handle._unsubs = [];
    handle._refreshUnsubs.forEach(off => off());
    handle._refreshUnsubs = [];
  },
});

export default page;
