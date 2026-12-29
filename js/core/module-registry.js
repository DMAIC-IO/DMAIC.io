/**
 * D.Mike — Module Registry (module-registry.js)
 * Central hub for all available modules.
 * Reads the module catalog (catalog.generated.js) at startup, lazy-loads module JS on demand.
 * Module in neuer Form (`form: 'module'`) lassen vor dem ersten Laden ihre
 * Bestandteile über ModuleResources nachladen.
 *
 * Cycle awareness (v0.3): each module declares per-cycle phase placement
 * via `cycles[<cycleId>] = { phase, allowedPhases? }`. Modules with
 * `phase: 'data'` are cycle-independent (Daten-Bereich) and don't carry
 * a `cycles` map. Legacy entries without `cycles` are normalized to a
 * DMAIC-only mapping by the `register()` shim.
 */

import { DEFAULT_CYCLE } from './cycles/cycles.js';
import { allowedPhasesFor } from './router/instance-ops.js';
import { h } from './dom.js';
import { icon } from './icon.js';
import { lazyChunk, loadChunk } from './chunks.js';

/**
 * @typedef {object} TileWidgetDefinition
 * @property {ReturnType<typeof import('./model.js').defineWidget>} schema
 * @property {(...args: any[]) => any} mount
 * @property {(...args: any[]) => object} [view]
 * @property {string} [template]
 */

/** Registry of all available modules: reads the module catalog at startup and loads a module's code on demand. */
export class ModuleRegistry {
  constructor() {
    /** @type {Map<string, object>} moduleId → definition */
    this._registry = new Map();
    /** @type {string} active cycle (drives `getByPhase` and `extras` filtering) */
    this._activeCycle = DEFAULT_CYCLE;
    /** @type {{ prepare(id: string): Promise<void> } | null} Lader für Module in neuer Form */
    this._resources = null;
  }

  /**
   * Den Lader für Bestandteile von Modulen in neuer Form setzen
   * (ModuleResources, js/core/module-resources.js). Der Kernel ruft das beim Start.
   * @param {{ prepare(id: string): Promise<void> }} resources
   */
  setResources(resources) {
    this._resources = resources;
  }

  /**
   * Templates, CSS und UI-Texte eines Moduls in neuer Form laden; für die
   * alte Form nichts (ihre Bestandteile stecken in index.html und den Bündeln).
   * @param {object} definition
   * @returns {Promise<void>}
   */
  _prepare(definition) {
    if (definition.form !== 'module') return Promise.resolve();
    if (!this._resources) {
      return Promise.reject(new Error(`[ModuleRegistry] ${definition.id}: Modul in neuer Form, aber kein Lader für Bestandteile`));
    }
    return this._resources.prepare(definition.id);
  }

  /**
   * Register a module definition (called at startup from manifest).
   *
   * Backwards-compat shim: entries without a `cycles` map and with a non-data
   * `phase` are normalized to `cycles: { [DEFAULT_CYCLE]: { phase, allowedPhases? } }`.
   * Data modules (`phase: 'data'`) stay phase-independent and never get a
   * `cycles` entry.
   *
   * @param {object} definition
   */
  register(definition) {
    if (this._registry.has(definition.id)) {
      console.warn(`[ModuleRegistry] Duplicate module id: "${definition.id}"`);
      return;
    }
    const normalized = { ...definition, _loaded: null, _tile: null, _redact: null, _tables: null };
    if (typeof definition.loadTile === 'function') {
      normalized._tile = lazyChunk(async () => {
        const [, mod] = await Promise.all([
          Promise.resolve().then(() => this._prepare(normalized)),
          Promise.resolve().then(() => definition.loadTile()),
        ]);
        return mod.default;
      });
    }
    if (definition.phase !== 'data' && !definition.cycles) {
      normalized.cycles = {
        [DEFAULT_CYCLE]: {
          phase: definition.phase,
          ...(definition.allowedPhases ? { allowedPhases: definition.allowedPhases } : {}),
        },
      };
    }
    this._registry.set(definition.id, normalized);
  }

  /**
   * Get a module definition by id.
   * @param {string} moduleId
   * @returns {object|undefined}
   */
  get(moduleId) {
    return this._registry.get(moduleId);
  }

  /**
   * Whether a module declares a dashboard tile (`loadTile` in the manifest).
   * Does not load anything.
   * @param {string} moduleId
   * @returns {boolean}
   */
  hasTile(moduleId) {
    return typeof this._registry.get(moduleId)?.loadTile === 'function';
  }

  /**
   * Lazily load a module's dashboard tile file and return its default export.
   * Goes through loadChunk, so a failed import shows the shared chunk-error
   * toast and rejects with ChunkLoadError; failures are not cached.
   * @param {string} moduleId
   * @returns {Promise<object|undefined>} undefined when the module has no tile
   */
  async loadTile(moduleId) {
    const definition = this._registry.get(moduleId);
    return definition?._tile?.();
  }

  /**
   * Resolve a declared widget from its module's tile package.
   * @param {string} name Qualified widget ID, e.g. `sipoc.summary`
   * @returns {Promise<TileWidgetDefinition|undefined>}
   */
  async loadTileWidget(name) {
    const match = /^([a-z0-9-]+)\.([a-z0-9-]+)$/.exec(name);
    if (!match) return undefined;
    const [, moduleId, kind] = match;
    if (!this.get(moduleId)?.tileWidgets?.includes(kind)) return undefined;
    const tile = await this.loadTile(moduleId);
    const entry = Object.hasOwn(tile?.widgets ?? {}, kind) ? tile.widgets[kind] : undefined;
    if (entry?.schema?.name !== name || typeof entry.mount !== 'function') {
      throw new Error(`invalid tile widget ${name}`);
    }
    return entry;
  }

  /**
   * Set the active cycle. Drives which cycle's mapping `getByPhase` and the
   * `extras` bucket use. Called from app bootstrap and on `switchProject`.
   * @param {string} cycleId
   */
  setActiveCycle(cycleId) {
    this._activeCycle = cycleId || DEFAULT_CYCLE;
  }

  /**
   * @returns {string}
   */
  getActiveCycle() {
    return this._activeCycle;
  }

  /**
   * Modules attached to a phase tile within a specific cycle.
   *
   * - `phaseId === 'data'`   → all modules with `phase: 'data'` (universal,
   *                            cycle-independent).
   * - `phaseId === 'extras'` → all non-data modules without a mapping for
   *                            this cycle (catch-all bucket; see Plan §3.1).
   * - other `phaseId`        → modules whose mapping for the cycle names the
   *                            phase as main or additional phase.
   *
   * The rule itself is `allowedPhasesFor`, shared with drag & drop and the API.
   *
   * @param {string} cycleId
   * @param {string} phaseId
   * @returns {object[]}
   */
  getByCycleAndPhase(cycleId, phaseId) {
    return [...this._registry.values()].filter(m => allowedPhasesFor(m, cycleId).includes(phaseId));
  }

  /**
   * Get all modules for a phase in the active cycle. Backwards-compat
   * wrapper around `getByCycleAndPhase`.
   * @param {string} phase
   * @returns {object[]}
   */
  getByPhase(phase) {
    return this.getByCycleAndPhase(this._activeCycle, phase);
  }

  /**
   * List all registered module definitions.
   * @returns {object[]}
   */
  getAll() {
    return [...this._registry.values()];
  }

  /**
   * Den Code eines Moduls laden (einmal) und seinen Default-Export liefern —
   * das `createModule`-Objekt. Hängt nichts ein; API und
   * Dashboard laden so, ohne eine Instanz zu bauen.
   * @param {string} moduleId
   * @returns {Promise<object>}
   */
  async loadModule(moduleId) {
    const definition = this._registry.get(moduleId);
    if (!definition) throw new Error(`[ModuleRegistry] Unknown module: "${moduleId}"`);
    // Lazy-load the module JS (only once).
    // Call definition.load() — a () => import(...) arrow defined in manifest.js,
    // so the path resolves relative to manifest.js, not to this file.
    if (!definition._loaded) {
      const [module] = await Promise.all([definition.load(), this._prepare(definition)]);
      definition._loaded = module.default;
    }
    return definition._loaded;
  }

  /**
   * Den Haken `redact` eines Moduls laden (Deskriptor-Feld, `core/redact.js`).
   * Einmal je Modul; ohne Haken oder für unbekannte Ids `null`.
   * @param {string} moduleId
   * @returns {Promise<((state: any) => any)|null>}
   * @throws {Error} wenn das Ziel keine Default-Funktion exportiert
   */
  async loadRedactor(moduleId) {
    const definition = this._registry.get(moduleId);
    if (typeof definition?.redact !== 'function') return null;
    if (!definition._redact) {
      const fn = (await definition.redact())?.default;
      if (typeof fn !== 'function') throw new Error(`[ModuleRegistry] ${moduleId}: redact muss eine Funktion exportieren (default)`);
      definition._redact = fn;
    }
    return definition._redact;
  }

  /**
   * Load the same redactor for file import only after an explicit opt-in.
   * @param {string} moduleId
   * @returns {Promise<((state: any) => any)|null>}
   */
  async loadImportRedactor(moduleId) {
    if (this._registry.get(moduleId)?.redactOnImport !== true) return null;
    const redact = await this.loadRedactor(moduleId);
    if (!redact) throw new Error(`[ModuleRegistry] ${moduleId}: redactOnImport requires redact`);
    return redact;
  }

  /**
   * Load a module's linkable tables (descriptor field `tables`, `core/table-link/`),
   * once per module and without its viewmodel. Failures are not cached.
   * @param {string} moduleId
   * @returns {Promise<Record<string, Function>|null>} null without the hook or for unknown ids
   */
  async loadTables(moduleId) {
    const definition = this._registry.get(moduleId);
    if (typeof definition?.tables !== 'function') return null;
    if (!definition._tables) definition._tables = (await definition.tables()).default;
    return definition._tables;
  }

  /**
   * What a module's tables can be asked for: the named export `selections` next
   * to its linkable tables. A table that depends on what the view shows lists
   * its valid `params` there.
   * @param {string} moduleId
   * @returns {Promise<Record<string, (c: import('./table-link/linkable.js').SelectionContext) => import('./table-link/linkable.js').TableSelection[]>>}
   */
  async loadTableSelections(moduleId) {
    const definition = this._registry.get(moduleId);
    return typeof definition?.tables === 'function' ? (await definition.tables()).selections ?? {} : {};
  }

  /**
   * Alle erklärten Haken `redact` laden — beim Start, damit der synchrone
   * Projekt-Export (`StateManager.exportJSON`) sie hat. Wirft nie: ein Haken,
   * der nicht lädt, wird gemeldet und bleibt ungeladen — der Start läuft
   * weiter, `redactorOf` wirft für dieses Modul (kein Klartext-Export), und
   * der nächste Aufruf versucht es erneut.
   * @returns {Promise<void>}
   */
  async loadRedactors() {
    const ids = [...this._registry.keys()];
    const results = await Promise.allSettled(ids.map((id) => this.loadRedactor(id)));
    results.forEach((r, i) => {
      if (r.status === 'rejected') console.error(`[ModuleRegistry] ${ids[i]}: redact nicht geladen`, r.reason);
    });
  }

  /**
   * Der geladene Haken `redact`, synchron. `null` ohne Haken.
   * @param {string} moduleId
   * @returns {((state: any) => any)|null}
   * @throws {Error} wenn der Haken erklärt, aber nicht geladen ist (lieber kein Export als Klartext)
   */
  redactorOf(moduleId) {
    const definition = this._registry.get(moduleId);
    if (typeof definition?.redact !== 'function') return null;
    if (!definition._redact) throw new Error(`[ModuleRegistry] ${moduleId}: redact nicht geladen`);
    return definition._redact;
  }

  /**
   * Das bereits geladene `createModule`-Objekt, synchron. `null`, solange das
   * Modul nicht geladen ist, und für unbekannte Ids.
   * @param {string} moduleId
   * @returns {object|null}
   */
  getLoaded(moduleId) {
    return this._registry.get(moduleId)?._loaded ?? null;
  }

  /**
   * Lazy-load a module, call init(), and return the instance.
   * @param {string} moduleId
   * @param {HTMLElement} container
   * @param {object} context
   * @param {() => boolean} [isCurrentMount] the originating mount still owns its container
   * @returns {Promise<object|null>} module instance, or null for a stale mount
   */
  async instantiate(moduleId, container, context, isCurrentMount) {
    let moduleExport;
    try {
      moduleExport = await this.loadModule(moduleId);
    } catch (err) {
      if (isCurrentMount?.() === false) return null;
      console.error(`[ModuleRegistry] Failed to load module "${moduleId}":`, err);
      this._renderErrorCard(container, moduleId, context.i18n);
      throw err;
    }

    if (isCurrentMount?.() === false) return null;
    // Create a fresh instance object (spread to avoid shared state)
    const instance = { ...moduleExport };

    try {
      await instance.init(container, context);
    } catch (err) {
      if (isCurrentMount?.() === false) {
        try { await instance.destroy?.(); } catch { /* ignore stale instance cleanup errors */ }
        return null;
      }
      console.error(`[ModuleRegistry] Failed to initialize module "${moduleId}":`, err);
      this._renderErrorCard(container, moduleId, context.i18n);
      throw err;
    }

    return instance;
  }

  // ─── Internal ───────────────────────────────────────────────

  _renderErrorCard(container, moduleId, i18n) {
    container.replaceChildren(
      h('div', { class: 'module-error' },
        h('div', { class: 'module-error__icon' }, icon('status.warning')),
        h('div', { class: 'module-error__title' }, i18n.t('common.moduleFailed')),
        h('div', { class: 'module-error__message' }, moduleId),
      ),
    );
  }
}
