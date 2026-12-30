/**
 * D.Mike — Workspace Area (workspace.js)
 * Shows modules added to the active DMAIC phase as tabs.
 * Handles tab switching, module activation, and empty state.
 */

import { ImportError } from '../core/import-errors.js';
import { takeDetachedSteps } from '../core/detached-history.js';
import { isTextEditTarget } from '../core/edit-target.js';
import { h, isShown } from '../core/dom.js';
import { icon } from '../core/icon.js';
import { resolveActions } from './resolve-actions.js';
import { runUiCommand, commandErrorText } from '../core/command-directives.js';
import { runExport } from '../core/exporter.js';
import { describeElement } from '../core/context-help.js';
import { findInstancePhase, duplicateInstance } from '../core/router/instance-ops.js';
import { shortcutRegistry } from '../core/shortcut-registry.js';
import { EXAMPLE_CHANNEL } from '../core/example-channel.js';
import { createSessionEntry, createSessionStore } from '../core/session-state.js';

/**
 * Obergrenze für `whenInstanceReady`. Großzügig: ein Einhängen lädt einen
 * Chunk nach, und ein kaltes, langsames Netz darf nicht in den Rückfall
 * laufen. Die Grenze ist KEINE Ablaufsteuerung, sondern ein Riegel gegen den
 * Dauerhänger: `core/api/api-runtime.js` reiht Stapel über eine
 * Warteschlange auf, ein nie auflösendes `instance.call` blockierte also
 * nicht EINEN Aufruf, sondern die gesamte API. Lieber die saubere
 * Absage `unknown_instance` als ein Versprechen, das nie einlöst.
 */
const MOUNT_TIMEOUT_MS = 20000;

/**
 * Ein Werkzeugleisten-Eintrag mit `command`: Rückfrage und Kommando über
 * den Griff `_ui` der Komponente, Fehler per notify.
 * @param {{ command: string, args: object }} vm @param {{ getActionData?: () => any }} inst
 * @returns {Promise<void>}
 */
async function runActionCommand(vm, inst) {
  const ui = inst.getActionData?.()?._ui;
  if (!ui) return;
  const r = await runUiCommand(ui, vm.command, vm.args);
  if (!r.ok && 'error' in r) ui.notify(commandErrorText(ui, r.error), 'error');
}

/**
 * Einen vom Rahmen gerenderten Aktionsknopf seiner API-Aktion zuordnen und
 * ihm deren Hilfesatz anlegen. Die drei Aufrufstellen (Knopf, Dropdown-Auslöser,
 * Dropdown-Eintrag) teilen DIESE Hilfe — die Merkmale selbst setzt
 * `describeElement` (`core/context-help.js`), die eine Anwendung von `title`
 * und `aria-describedby` im Projekt. Hier wird nichts davon wiederholt.
 *
 * Kein `data-help-key`: das Fragezeichen des Kontextfensters hängte ein Kind
 * IN den Knopf, und `_buildActionButton` schreibt dessen Inhalt bei jedem
 * `dynamicText`-Effekt neu. `title` und `aria-describedby` sind dagegen
 * voraussetzungsfrei.
 *
 * Ohne `apiAction` passiert nichts: `title` ist ein Beschriftungsschlüssel
 * und nur zufällig manchmal gleich dem Methodennamen — eine geratene
 * Zuordnung wäre schlechter als keine. Ohne auflösenden Hilfeschlüssel bleibt
 * die Lücke sichtbar und blockiert nichts.
 *
 * Der RÜCKGABEWERT ist der Punkt: `vm.help` sagt nur, dass der Workspace den
 * Schlüssel kennt, nicht dass er auch angewandt wurde. Beides sind
 * verschiedene i18n-Griffe (`this._i18n` hier, `STATE.i18n` dort). Wer den
 * gewöhnlichen Tooltip unterdrücken will, muss auf das Angewandte reagieren
 * und nicht auf die Absicht — sonst verliert der Knopf bei einer Divergenz
 * BEIDES, lautlos.
 *
 * @param {HTMLElement} el  der gerenderte Knopf, samt Inhalt
 * @param {{apiAction: string|null, help: string|null, text: string}} vm
 *   Viewmodel aus `resolveActions`
 * @param {string} i18nKey  Modulpräfix, z. B. `modules.five-why`
 * @returns {string} der wirklich angewandte Satz, `''` wenn nichts ankam
 */
function describeAction(el, vm, i18nKey) {
  if (!vm.apiAction) return '';
  // Benennt den Knopf für Tests und Diagnose, parallel zu
  // `data-instance-id`/`data-module-id` am Behälter.
  el.dataset.apiAction = vm.apiAction;
  if (!vm.help) return '';
  // Ein Knopf OHNE Inhalt hat keinen Namen aus dem Inhalt — dann wird sein
  // `title` zum Namen, und der Hilfesatz nähme die Stelle der Beschriftung
  // ein. Das kann `dynamicText` jederzeit herbeiführen, indem es '' liefert.
  // Solche Knöpfe bekommen vorab ihre eigene kurze Beschriftung als Titel;
  // `describeElement` lässt einen fremden Titel stehen und hängt den Satz
  // dann nur noch an `aria-describedby` (die Titelregel aus
  // `context-help.js`). Rückgängig/Wiederholen tragen sichtbaren Text und
  // brauchen diesen Rückfall nicht.
  if (!el.textContent.trim() && vm.text) el.title = vm.text;
  return describeElement(el, `${i18nKey}.actions.${vm.apiAction}.help`);
}

/** Workspace area: shows the modules of the active phase as tabs and handles switching, activation and the empty state. */
export class Workspace {
  /**
   * @param {HTMLElement} container
   * @param {object} deps
   * @param {import('../core/module-registry.js').ModuleRegistry} deps.moduleRegistry
   * @param {import('../core/event-bus.js').EventBus} deps.eventBus
   * @param {import('../core/state-manager.js').StateManager} deps.stateManager
   * @param {import('../core/i18n.js').I18n} deps.i18n
   * @param {object} deps.dialog  dialog service (ui/dialog/dialog.js)
   */
  constructor(container, { moduleRegistry, eventBus, stateManager, i18n, dialog, ...rest }) {
    this._container = container;
    this._moduleRegistry = moduleRegistry;
    this._eventBus = eventBus;
    this._stateManager = stateManager;
    this._i18n = i18n;
    this._dialog = dialog;
    this._context = rest; // remainder of context passed to modules
    this._activePhase = 'define';
    this._activeInstanceId = null;
    /** @type {Map<string, string>} phase → last active instanceId there */
    this._lastActiveByPhase = new Map();
    /** @type {Map<string, object>} instanceId → module instance */
    this._instances = new Map();
    /** @type {Map<string, HTMLElement>} instanceId → container element */
    this._containers = new Map();
    /**
     * instanceId → laufende Einhängung. Wird SYNCHRON am Anfang von
     * `_instantiateModule` gesetzt, also noch bevor der erste `await` dort
     * die Kontrolle abgibt. Nur dadurch kann ein Aufrufer, der das Einhängen
     * über ein Event ausgelöst hat (`module:added` / `module:activated` →
     * `_activateTab`, beides fire-and-forget), überhaupt auf dessen Ende
     * warten — siehe `whenInstanceReady`.
     * @type {Map<string, Promise<void>>}
     */
    this._pending = new Map();
    /** @type {Set<string>} Instanzen, deren Stand ein Import im Speicher ersetzte (`_discardLiveStates`) */
    this._storeNewer = new Set();
    /** @type {Map<string, () => void>} hidden busy instance → stop waiting for its end (`_release`) */
    this._idleWaits = new Map();
    /** What the views leave behind for their return; outlives `reset()`, not the page. */
    this._sessions = createSessionStore();
    /** @type {object|null} router instance (set via setRouter) */
    this._router = null;
    /** @type {import('../core/instances.js').InstancesService|null} (set via setInstances) */
    this._instanceService = null;
    /** @type {((stack: object[], caller: { instanceId: string|null, moduleId: string, quiet?: boolean }) => Promise<object>)|null} (set via setModuleInteract) */
    this._moduleInteract = null;
    /** @type {((instanceIds: string[]) => void)|null} the background-change toast (set via setBackgroundNotifier) */
    this._backgroundNotifier = null;
  }

  /**
   * Wire the router so workspace tab clicks navigate through it.
   * @param {object} router
   */
  setRouter(router) { this._router = router; }

  /**
   * Den Dienst `instances` verdrahten; Module bekommen davon `list` und `read`
   * und `interact` als `ctx.instances`.
   * @param {import('../core/instances.js').InstancesService} svc
   */
  setInstances(svc) { this._instanceService = svc; }

  /**
   * Den Stapelweg der API für Module verdrahten
   * (`ctx.instances.interact`). Vor dem Setzen meldet `interact` `surface_failed`.
   * @param {(stack: object[], caller: { instanceId: string|null, moduleId: string, quiet?: boolean, onBackgroundChange?: (ids: string[]) => void }) => Promise<object>} fn
   */
  setModuleInteract(fn) { this._moduleInteract = fn; }

  /**
   * Wire the background-change toast of the api surface, for changes the
   * example loader collected but could not name (`ctx[EXAMPLE_CHANNEL]`).
   * @param {(instanceIds: string[]) => void} fn
   */
  setBackgroundNotifier(fn) { this._backgroundNotifier = fn; }

  /**
   * Einen Stapel für einen Kerndienst (etwa die ZEG-Synchronisation) über die
   * API schicken. Ohne Aufrufer-Instanz: `module.add` eines
   * Arbeitsblatts geht damit nur in die Datenphase.
   * @param {object[]} stack die Aktionen
   * @param {string} source Name des Kerndiensts, als `moduleId` des Aufrufers
   * @returns {Promise<object>} die Antwort der Fläche; `surface_failed`,
   *   solange sie nicht verdrahtet ist
   */
  interactAsKernel(stack, source) {
    return this._interactAs(stack, { instanceId: null, moduleId: source });
  }

  /**
   * Einen Stapel für einen Kerndienst im Namen einer Instanz schicken (etwa
   * den Tabellenexport): Aufrufer ist die Instanz selbst, ein neues
   * Arbeitsblatt darf also in ihrer Phase entstehen wie bei einem Modul.
   * @param {object[]} stack die Aktionen
   * @param {string} instanceId die Instanz, in deren Namen der Stapel läuft
   * @returns {Promise<object>} die Antwort der Fläche
   */
  interactAsInstance(stack, instanceId) {
    const phases = this._stateManager.get('phases') || {};
    const entry = Object.values(phases).flat().find((i) => i?.instanceId === instanceId);
    if (!entry) return Promise.resolve({ ok: false, error: 'unknown_instance', message: `Unknown instance ${instanceId}` });
    return this._interactAs(stack, { instanceId, moduleId: entry.moduleId });
  }

  /**
   * Gemeinsamer Stapelweg für Module und Kerndienste.
   * @param {object[]} stack
   * @param {{ instanceId: string|null, moduleId: string, quiet?: boolean, onBackgroundChange?: (ids: string[]) => void }} caller
   * @returns {Promise<object>}
   */
  async _interactAs(stack, caller) {
    if (!this._moduleInteract) {
      return { ok: false, error: 'surface_failed', message: 'API-Client surface not ready' };
    }
    return this._moduleInteract(stack, caller);
  }

  /**
   * Render the workspace shell.
   */
  render() {
    this._container.className = 'app-workspace';

    // Build the workspace__content shell as a child WITHOUT touching
    // sibling nodes (e.g. #help-panel) that already live inside the
    // same <main> container — using innerHTML on the container would
    // wipe them out and detach their event listeners.
    const content = h('div', { class: 'workspace__content' },
      h('div', { class: 'workspace__tabbar' },
        h('div', { class: 'workspace__tabs', role: 'tablist' }),
        h('div', { class: 'workspace__actions' }),
      ),
      h('div', { class: 'workspace__module-area' }),
    );
    // Insert before the help panel (if present) so workspace content
    // sits on the left and help panel on the right.
    const helpPanelEl = this._container.querySelector('#help-panel');
    if (helpPanelEl) {
      this._container.insertBefore(content, helpPanelEl);
    } else {
      this._container.appendChild(content);
    }

    this._tabsEl = content.querySelector('.workspace__tabs');
    this._actionsEl = content.querySelector('.workspace__actions');
    this._moduleArea = content.querySelector('.workspace__module-area');
    this._actionEffectDisposers = [];

    if (this._boundHistoryKey) document.removeEventListener('keydown', this._boundHistoryKey);
    this._boundHistoryKey = (e) => this._onHistoryKey(e);
    document.addEventListener('keydown', this._boundHistoryKey);

    // Entprellte Speicherung (Models mit table()) vor Projektwechsel und Unload schreiben:
    // der StateManager ruft den Haken vor seinem eigenen Unload-Flush.
    this._offPendingWork?.();
    this._offPendingWork = this._stateManager.registerPendingWork?.(() => this._persistAllModuleStates());

    this._builtFor = this._stateManager.getActiveProjectId?.();
    this._builtEpoch = this._stateManager.getProjectEpoch?.();
    this._subscribeEvents();
    this._showPhase('define');
  }

  /**
   * Tear down every mounted module without touching event subscriptions.
   * Used by the project rehydrate path, which rebuilds the workspace for a
   * different project. `render()` must NOT be called a second time — it calls
   * `_subscribeEvents()` and would register every listener twice.
   * @returns {Promise<void>}
   */
  async reset() {
    // Invalidate pending mounts before waiting for anything to tear down.
    this._instanceService?.pruneModels();
    this._mountGeneration = (this._mountGeneration ?? 0) + 1;
    this._resetting = true;
    for (const id of [...(this._idleWaits?.keys() ?? [])]) this._stopIdleWait(id);
    for (const [, instance] of this._instances) {
      try {
        instance?.captureScroll?.();
        await instance?.destroy?.();
      } catch { /* ignore module destroy errors */ }
    }
    // An import replaced their states: what the views left belongs to the old ones.
    for (const id of this._storeNewer ?? []) this._dropSession(id);
    this._instances.clear();
    this._containers.clear();
    this._pending.clear();
    this._storeNewer?.clear();
    for (const dispose of this._actionEffectDisposers ?? []) {
      try { dispose(); } catch { /* ignore */ }
    }
    this._actionEffectDisposers = [];
    this._activeInstanceId = null;
    // Also forget the active phase: the `module:activated` handler skips
    // rebuilding tabs (just re-activates an existing tab element) whenever
    // the target instance's phase already equals `_activePhase`. Without
    // this reset, switching back to a project whose first phase happens to
    // match the phase shown before reset() ran would hit that shortcut even
    // though the tab DOM was just wiped below — leaving the module area
    // empty despite the instance being active in state.
    this._activePhase = null;
    this._lastActiveByPhase.clear();
    this._tabsEl?.replaceChildren();
    this._actionsEl?.replaceChildren();
    this._moduleArea?.replaceChildren();
    /** The project the mounted modules belong to. */
    this._builtFor = this._stateManager.getActiveProjectId?.();
    this._builtEpoch = this._stateManager.getProjectEpoch?.();
    this._resetting = false;
  }

  // ─── Internal ───────────────────────────────────────────────

  _showPhase(phase, { activateFallback = true } = {}) {
    const instances = this._stateManager.get(`phases.${phase}`) ?? [];
    // Keep the previously active tab if it still belongs to this phase,
    // otherwise reopen the module last used in this phase, otherwise the
    // first tab.
    const ids = instances.map((i) => i.instanceId);
    const remembered = this._lastActiveByPhase.get(phase);
    const keepId = ids.includes(this._activeInstanceId) ? this._activeInstanceId
      : !activateFallback ? undefined
      : ids.includes(remembered) ? remembered
      : ids[0];
    // The view that stays is not touched: taken out and put back it would be
    // built anew and lose its scroll positions.
    this._releaseAllBut(keepId);

    this._activePhase = phase;

    this._tabsEl.replaceChildren();

    this._removeEmptyState();

    instances.forEach(({ instanceId, moduleId }) => this._renderTab(instanceId, moduleId, phase));

    if (keepId === undefined) {
      this._actionEffectDisposers.forEach((dispose) => { try { dispose(); } catch { /* noop */ } });
      this._actionEffectDisposers = [];
      this._actionsEl.replaceChildren();
      // No tab is selected, either because the phase is empty or because a
      // scoped operation must not choose a replacement. Clear the old
      // selection as well as chrome such as the module help.
      this._activeInstanceId = null;
      this._renderEmptyState();
      this._eventBus.emit('module:deactivated', { phase });
      return;
    }
    this._activateTab(keepId);
  }

  _renderActions() {
    // Dispose effects and document listeners from the previous active module.
    this._actionEffectDisposers.forEach((dispose) => { try { dispose(); } catch { /* noop */ } });
    this._actionEffectDisposers = [];
    this._actionsEl.replaceChildren();

    const inst = this._instances.get(this._activeInstanceId);
    const actions = (inst && typeof inst.getActions === 'function')
      ? (inst.getActions() ?? [])
      : [];

    if (actions.length > 0) {
      const tf = this._i18n.tf(inst.i18nKey);
      // Derselbe Schlüssel, den der API-Client über `module.describe` liest. NICHT
      // `tf`: das fällt bei fehlendem Schlüssel auf den Schlüssel selbst
      // zurück, ein Tooltip hieße dann wörtlich „actions.foo.help".
      const helpFor = (name) => {
        const key = `${inst.i18nKey}.actions.${name}.help`;
        return this._i18n.exists?.(key) ? this._i18n.t(key) : null;
      };
      const frozen = this._stateManager?.isCompleted?.() === true;
      const vms = resolveActions(actions, tf, helpFor).filter((vm) => !vm.hidden && !(vm.history && frozen));
      vms.forEach((vm) => {
        const el = vm.isDropdown
          ? this._buildActionDropdown(vm, inst)
          : this._buildActionButton(vm, inst);
        this._actionsEl.append(el);
      });
    }

    this._renderTabActions();
  }

  /**
   * Rename / remove for the ACTIVE module, appended after the module's own
   * actions so they always sit at the far right of the bar. They used to be
   * hover-revealed icons inside the tab, which made the tab grow under the
   * pointer and stole clicks meant for the label.
   *
   * A completed (read-only) project gets neither — the module set is frozen,
   * and rendering disabled buttons would only advertise what cannot be done.
   */
  _renderTabActions() {
    if (!this._activeInstanceId || this._stateManager.isCompleted()) return;

    const tab = this._tabsEl?.querySelector(
      `.workspace__tab[data-instance-id="${this._activeInstanceId}"]`);
    if (!tab) return;
    const instanceId = this._activeInstanceId;
    const { moduleId } = tab.dataset;
    const phase = this._activePhase;

    const rename = this._buildTabActionButton(
      'tab-rename', 'action.edit', this._i18n.t('workspace.tabs.rename'), () => {
        // Re-query: the tab node is rebuilt on every phase render, and the
        // name span is replaced outright by a committed rename.
        const liveName = this._tabsEl
          ?.querySelector(`.workspace__tab[data-instance-id="${instanceId}"] .workspace__tab-name`);
        if (liveName) this._startTabRename(liveName, instanceId, moduleId, phase);
      });

    // A singleton (e.g. the project charter) may exist only once — no copy.
    const duplicate = this._moduleRegistry.get(moduleId)?.singleton === true
      ? null
      : this._buildTabActionButton(
        'tab-duplicate', 'action.copy', this._i18n.t('workspace.tabs.duplicate'), () => {
          this.duplicateInstance(instanceId);
        });

    const remove = this._buildTabActionButton(
      'tab-remove', 'action.delete', this._i18n.t('workspace.tabs.remove'), () => {
        this._removeModule(instanceId, moduleId);
      });

    // `_removeModule` asks itself, naming the module — the generic delete
    // confirmation (core/delete-confirm.js) must not ask a second time.
    remove.dataset.confirmDelete = 'off';
    this._actionsEl.append(...[rename, duplicate, remove].filter(Boolean));
  }

  /**
   * @param {string} kind      modifier suffix, e.g. `tab-rename`
   * @param {string} iconId    sprite icon id
   * @param {string} label     translated, used as both caption and tooltip
   * @param {Function} onClick
   * @returns {HTMLButtonElement}
   */
  _buildTabActionButton(kind, iconId, label, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `workspace__action workspace__action--tab workspace__action--${kind}`;
    btn.title = label;
    btn.append(icon(iconId, { size: 'sm' }), h('span', { class: 'workspace__action-text' }, label));
    btn.addEventListener('click', onClick);
    return btn;
  }

  /**
   * Knopf für Rückgängig/Wiederholen: Symbol und sichtbarer Text wie die
   * übrigen Aktionen; der Name kommt aus dem Text, der Hilfesatz
   * (`history.undoHelp`/`redoHelp`) über `title` und `aria-describedby`.
   * Gesperrt, solange der Verlauf der Instanz in dieser Richtung leer ist.
   * @param {{history: 'undo'|'redo', iconId: string, text: string, variant: string}} vm
   * @param {object} inst
   * @returns {HTMLButtonElement}
   */
  _buildHistoryButton(vm, inst) {
    const dir = vm.history;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `workspace__action workspace__action--${vm.variant} workspace__action--history`;
    btn.dataset.history = dir;
    btn.append(icon(vm.iconId, { size: 'sm' }), h('span', { class: 'workspace__action-text' }, vm.text));
    describeElement(btn, `history.${dir}Help`);
    btn.addEventListener('click', () => { inst.historyStep?.(dir); });
    if (typeof inst.bindEffect === 'function') {
      const dispose = inst.bindEffect(() => { btn.disabled = !inst.historyCan?.(dir); });
      this._actionEffectDisposers.push(dispose);
    } else {
      btn.disabled = true;
    }
    return btn;
  }

  /**
   * Strg+Z / Strg+Y am Dokument: Verlauf des aktiven Tabs. Greift nicht in
   * Texteingaben und bearbeitbaren Flächen — dort gilt das Rückgängig des
   * Browsers — und nicht in Tabs ohne Verlauf. Radio, Kontrollkästchen und
   * die übrigen Felder ohne Text (`core/edit-target.js`) bekommen das
   * Kern-Rückgängig: das Browser-Rückgängig täte dort nichts.
   * @param {KeyboardEvent} e
   */
  _onHistoryKey(e) {
    if (e.defaultPrevented) return;
    const dir = shortcutRegistry.matches(e, 'module.undo') ? 'undo'
      : shortcutRegistry.matches(e, 'module.redo') ? 'redo' : null;
    if (!dir) return;
    const t = e.target;
    if (t instanceof Element && isTextEditTarget(t)) return;
    // Ein Dialog über dem Modul hat Vorrang: das Kürzel gilt nicht dahinter.
    if (t instanceof Element && t.closest('dialog[open], [role="dialog"], [aria-modal="true"]')) return;
    if (this._stateManager?.isCompleted?.() === true) return;
    const inst = this._instances?.get(this._activeInstanceId);
    // Dashboard, Lab und Training verdecken den Arbeitsbereich nur
    // (`visibility: hidden`); die aktive Instanz bleibt gesetzt.
    const el = this._containers?.get(this._activeInstanceId);
    if (el && !isShown(el)) return;
    if (!inst?.getActions?.()?.some((a) => a.history)) return;
    e.preventDefault();
    inst.historyStep?.(dir);
  }

  _buildActionButton(vm, inst) {
    if (vm.history) return this._buildHistoryButton(vm, inst);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `workspace__action workspace__action--${vm.variant}`;
    const textEl = h('span', { class: 'workspace__action-text' }, vm.dynamicText ? '' : vm.text);
    btn.append(icon(vm.iconId, { size: 'sm' }), textEl);
    // Erst beschreiben, dann der Rückfall: der Hilfesatz der API-Aktion
    // gewinnt über `description` (er beschreibt die Aktion, statt die
    // Beschriftung zu wiederholen) — aber nur, wenn er auch wirklich ankam.
    const applied = describeAction(btn, vm, inst.i18nKey);
    if (vm.tooltip && !applied) btn.title = vm.tooltip;
    if (vm.command) {
      btn.addEventListener('click', () => { runActionCommand(vm, inst); });
    } else if (vm.onClick) {
      btn.addEventListener('click', () => vm.onClick(inst.getActionData?.()));
    }
    if (vm.dynamicText && typeof inst.bindEffect === 'function') {
      const dispose = inst.bindEffect(() => {
        textEl.textContent = vm.dynamicText(inst.getActionData?.());
      });
      this._actionEffectDisposers.push(dispose);
    }
    return btn;
  }

  _buildActionDropdown(vm, inst) {
    const wrap = h('div', { class: 'workspace__action-dropdown' });
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = `workspace__action workspace__action--${vm.variant}`;
    trigger.append(icon(vm.iconId, { size: 'sm' }), h('span', { class: 'workspace__action-text' }, vm.text));
    const applied = describeAction(trigger, vm, inst.i18nKey);
    if (vm.tooltip && !applied) trigger.title = vm.tooltip;

    const menu = h('div', { class: 'workspace__action-menu' });
    vm.children.forEach((child) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'workspace__action-item';
      item.append(icon(child.iconId, { size: 'sm' }), h('span', { class: 'workspace__action-item-text' }, child.text));
      describeAction(item, child, inst.i18nKey);
      if (child.export) {
        item.addEventListener('click', () => {
          menu.classList.remove('open');
          const ui = inst.getActionData?.()?._ui;
          if (ui?.exports) runExport(ui, child.export);
        });
      } else if (child.command) {
        item.addEventListener('click', () => {
          menu.classList.remove('open');
          runActionCommand(child, inst);
        });
      } else if (child.onClick) {
        item.addEventListener('click', () => {
          menu.classList.remove('open');
          child.onClick(inst.getActionData?.());
        });
      }
      menu.append(item);
    });

    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      menu.classList.toggle('open');
    });
    const onDoc = (e) => { if (!wrap.contains(e.target)) menu.classList.remove('open'); };
    document.addEventListener('click', onDoc);
    this._actionEffectDisposers.push(() => document.removeEventListener('click', onDoc));

    wrap.append(trigger, menu);
    return wrap;
  }

  _renderTab(instanceId, moduleId, phase) {
    const tab = document.createElement('div');
    tab.className = 'workspace__tab';
    tab.dataset.instanceId = instanceId;
    tab.dataset.moduleId = moduleId;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('tabindex', '0');

    const defaultName = this._i18n.t(`modules.${moduleId}.name`);
    const customName = this._getCustomName(instanceId, phase);
    const reorderLabel = this._i18n.t('workspace.tabs.reorder');

    tab.title = this._i18n.t(`modules.${moduleId}.description`);

    let nameSpan;
    if (customName && customName !== defaultName) {
      nameSpan = h('span', { class: 'workspace__tab-name' },
        h('span', { class: 'workspace__tab-name-primary' }, customName),
        h('span', { class: 'workspace__tab-subtitle' }, defaultName),
      );
    } else {
      nameSpan = h('span', { class: 'workspace__tab-name' }, defaultName);
    }

    const gripSpan = h('span', {
      class: 'workspace__tab-grip',
      title: reorderLabel,
      'aria-label': reorderLabel,
      draggable: 'true',
    }, icon('action.drag-handle', { size: 'sm' }));

    // Rename and remove are NOT in the tab: as hover-revealed icons they grew
    // the tab out from under the pointer, so a click aimed at the label landed
    // on the pencil. They live in the action bar (`_renderTabActions`) and act
    // on the active module. The grip stays — dragging is inherently per-tab —
    // but it is always laid out, never revealed on hover.
    tab.append(gripSpan, nameSpan);

    tab.addEventListener('click', (e) => {
      if (!e.target.closest('.workspace__tab-grip') &&
          !e.target.classList.contains('workspace__tab-name-input')) {
        if (this._router) {
          this._router.navigate({
            kind: 'module',
            projectId: this._stateManager.getActiveProjectId(),
            instanceId,
            sub: [],
          });
        } else {
          this._activateTab(instanceId);
        }
      }
    });
    // Double-click on tab name → inline rename
    nameSpan.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      if (this._stateManager.isCompleted()) return;
      this._startTabRename(nameSpan, instanceId, moduleId, phase);
    });

    // ── Tab drag & drop ── (drag starts only from the grip; tab stays the drop-zone)
    gripSpan.addEventListener('dragstart', (e) => {
      this._draggedTab = { instanceId, moduleId, phase };
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('application/x-dmike-tab', JSON.stringify({ instanceId, moduleId, phase }));
      // Drag start is armed on the grip, but the drag image is the WHOLE tab
      // (grab point at the cursor within the tab), not just the little handle.
      if (e.dataTransfer.setDragImage) {
        const rect = tab.getBoundingClientRect();
        e.dataTransfer.setDragImage(tab, e.clientX - rect.left, e.clientY - rect.top);
      }
      tab.classList.add('workspace__tab--dragging');
    });
    gripSpan.addEventListener('dragend', () => {
      tab.classList.remove('workspace__tab--dragging');
      this._tabsEl.querySelectorAll('.workspace__tab').forEach(t =>
        t.classList.remove('workspace__tab--drop-before', 'workspace__tab--drop-after')
      );
      this._draggedTab = null;
    });
    tab.addEventListener('dragover', (e) => {
      if (!this._draggedTab) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const rect = tab.getBoundingClientRect();
      const mid = rect.left + rect.width / 2;
      const before = e.clientX < mid;
      tab.classList.toggle('workspace__tab--drop-before', before);
      tab.classList.toggle('workspace__tab--drop-after', !before);
    });
    tab.addEventListener('dragleave', () => {
      tab.classList.remove('workspace__tab--drop-before', 'workspace__tab--drop-after');
    });
    tab.addEventListener('drop', (e) => {
      e.preventDefault();
      tab.classList.remove('workspace__tab--drop-before', 'workspace__tab--drop-after');
      if (!this._draggedTab || this._draggedTab.instanceId === instanceId) return;

      const rect = tab.getBoundingClientRect();
      const before = e.clientX < rect.left + rect.width / 2;
      this._reorderTab(this._draggedTab, instanceId, before);
    });

    this._tabsEl.append(tab);
  }

  async _activateTab(instanceId) {
    if (!this._isProjectViewCurrent()) return;
    // Saves all live module states, so other modules can read them.
    this._releaseAllBut(instanceId);

    // Update tab active state
    this._tabsEl.querySelectorAll('.workspace__tab').forEach(tab => {
      tab.classList.toggle('workspace__tab--active', tab.dataset.instanceId === instanceId);
    });

    this._activeInstanceId = instanceId;
    this._lastActiveByPhase.set(this._activePhase, instanceId);

    // A silent add can leave the empty view in place until the first tab is
    // selected. Detach just that placeholder, not the cached module views.
    this._removeEmptyState();
    this._showContainer(instanceId);

    // Instantiate module if not yet done. Zwei konkurrierende
    // `_activateTab`-Läufe für dieselbe neue Instanz dürfen KEINE zweite
    // Hülle anlegen (add-via-router feuert module:added → phase:selected →
    // activate, danach aktiviert der Redirect erneut). Früher schützte
    // dagegen ein Blick auf `_containers` — mit der Nebenwirkung, dass der
    // zweite Lauf sofort zurückkam, obwohl das Einhängen noch lief, und
    // `getInstance()` danach `null` lieferte. Jetzt wartet er auf dieselbe
    // laufende Einhängung, statt sie zu überspringen.
    const sameView = this._captureMountScope();
    const mounting = this._ensureInstantiated(instanceId);
    const container = this._containers.get(instanceId);
    await mounting;

    // Der Nutzer kann während des Einhängens (erster Chunk-Load) einen
    // anderen Tab gewählt haben. Jetzt noch `module:activated` zu melden
    // würde den Listener zurückschalten.
    if (!sameView() || this._containers.get(instanceId) !== container || this._activeInstanceId !== instanceId) return;

    this._eventBus.emit('module:activated', { instanceId, by: 'workspace' });

    this._renderActions();
  }

  /**
   * The user leaves these views. The only place that detaches a container of a
   * living instance: an open edit ends as on any other blur, the states are
   * saved, then a busy view is hidden until it is done, one that is still
   * mounting until its mount ends (`_ensureInstantiated`), and every other one
   * leaves the DOM (Alpine tears its component down).
   * @param {string[]} instanceIds
   */
  _release(instanceIds) {
    const focused = this._moduleArea.ownerDocument?.activeElement;
    if (focused && instanceIds.some((id) => this._containers.get(id)?.contains(focused))) /** @type {HTMLElement} */ (focused).blur();
    this._persistAllModuleStates();
    for (const id of instanceIds) {
      const container = this._containers.get(id);
      const instance = this._instances.get(id);
      if (!container) continue;
      // Hidden or detached, the elements have no scroll position any more.
      instance?.captureScroll?.();
      if (this._pending.has(id)) {
        this._hideContainer(container);
        continue;
      }
      if (instance?.isBusy?.()) {
        this._hideContainer(container);
        if (!this._idleWaits.has(id)) {
          this._idleWaits.set(id, instance.onIdle(() => {
            this._idleWaits.delete(id);
            this._release([id]);
          }));
        }
        continue;
      }
      this._stopIdleWait(id);
      container.remove();
    }
  }

  /** @param {string|undefined} instanceId the one view that stays */
  _releaseAllBut(instanceId) {
    this._release([...this._containers.keys()].filter((id) => id !== instanceId));
  }

  /**
   * Show the container of an instance if it has one already. Attaching a
   * released one makes Alpine build its component from the saved state.
   * @param {string} instanceId
   */
  _showContainer(instanceId) {
    this._stopIdleWait(instanceId);
    const container = this._containers.get(instanceId);
    if (!container) return;
    container.style.display = container.dataset.displayStyle || '';
    if (container.parentElement !== this._moduleArea) this._moduleArea.append(container);
  }

  /**
   * The instance is shown again or goes for good: do not release it any more.
   * @param {string} instanceId
   */
  _stopIdleWait(instanceId) {
    this._idleWaits?.get(instanceId)?.();
    this._idleWaits?.delete(instanceId);
  }

  /** @param {HTMLElement} el hidden; its own display value comes back in `_showContainer` */
  _hideContainer(el) {
    if (el.style.display !== 'none') el.dataset.displayStyle = el.style.display;
    el.style.display = 'none';
  }

  _removeEmptyState() {
    this._moduleArea.querySelectorAll(':scope > .workspace__empty').forEach((view) => view.remove());
  }

  /**
   * Save all live module states so cross-module data access
   * (e.g. MSA reading worksheet columns) works reliably. Skips instances
   * that have already been dropped from `phases` — otherwise a freshly
   * removed module would resurrect its own state on the next tab switch.
   * Writes nothing while another project is open than the one the view shows:
   * instance ids may be the same in both (the same file imported twice).
   */
  _persistAllModuleStates() {
    if (this._builtFor !== this._stateManager.getActiveProjectId?.()
        || this._builtEpoch !== this._stateManager.getProjectEpoch?.()) return;
    const phases = this._stateManager.get('phases') || {};
    const live = new Set();
    for (const arr of Object.values(phases)) {
      if (Array.isArray(arr)) for (const i of arr) live.add(i.instanceId);
    }
    this._instances.forEach((instance, id) => {
      if (!live.has(id)) return;
      if (this._storeNewer?.has(id)) return; // ein Import ersetzte ihren Stand im Speicher
      try {
        if (instance.flushWorkspaceState) {
          instance.flushWorkspaceState();
          return;
        }
        // Entprellte Ansichten der Widgets (Raster) erst ins Model, solange das Projekt noch aktiv ist.
        instance.flushViews?.();
        instance.cancelPersist?.(); // der Schreibvorgang unten ersetzt die entprellte Speicherung
        const state = instance.getState?.();
        if (!state) return;
        this._stateManager.setModuleState(id, state);
      } catch { /* ignore */ }
    });
  }

  /**
   * Ein Import ersetzt gleich den Stand im Speicher: jede eingehängte Instanz
   * verwirft ihre ausstehende Speicherung und gilt bis zum Aushängen
   * (`reset`) als „Speicher ist neuer“ — `_persistAllModuleStates` schreibt
   * sie nicht zurück. Sonst überdeckte der Unload-Haken nach dem Import (die
   * Seite lädt danach neu) bei gleichen Instanz-ids den Import mit dem alten
   * lebenden Stand.
   */
  _discardLiveStates() {
    const storeNewer = (this._storeNewer ??= new Set());
    this._instances.forEach((instance, id) => {
      try { instance.cancelPersist?.(); } catch { /* ignore */ }
      storeNewer.add(id);
    });
    // Eine laufende Einhängung kann den Stand noch vor dem Import gelesen haben.
    for (const id of this._pending?.keys() ?? []) storeNewer.add(id);
  }

  /**
   * Hängt das Modul von `instanceId` genau EINMAL ein und löst erst auf,
   * wenn das Einhängen abgeschlossen ist — auch dann, wenn es ein anderer
   * Aufruf angestoßen hat.
   * @param {string} instanceId
   * @returns {Promise<void>}
   */
  _ensureInstantiated(instanceId) {
    if (this._instances.has(instanceId)) return Promise.resolve();
    const inFlight = this._pending.get(instanceId);
    if (inFlight) return inFlight;
    // Hülle da, nichts im Flug, keine Instanz: das Einhängen ist gelaufen und
    // gescheitert (die Fehlerkarte steht). Ein neuer Versuch gehört nicht
    // hierher — er würde eine zweite Hülle anlegen.
    if (this._containers.has(instanceId)) return Promise.resolve();
    // `_ensureInstantiated` ist bewusst NICHT async: so läuft alles bis zum
    // `_pending.set` synchron durch, und `_pending` trägt den Eintrag schon,
    // wenn der auslösende Aufrufstapel (z. B. `createInstance`) zurückkommt.
    const promise = this._instantiateModule(instanceId).finally(() => {
      if (this._pending.get(instanceId) !== promise) return;
      this._pending.delete(instanceId);
      // The user has moved on meanwhile.
      if (this._activeInstanceId !== instanceId) this._release([instanceId]);
    });
    this._pending.set(instanceId, promise);
    return promise;
  }

  /**
   * Wartet, bis das Viewmodel von `instanceId` lebt, und liefert es.
   *
   * Jeder Weg in die Einhängung läuft über fire-and-forget-Handler
   * (`module:added` / `module:activated` → `_activateTab`). Ein Aufrufer, der
   * die Navigation ausgelöst hat, kann das Ende des Einhängens daher NICHT
   * über seinen eigenen Aufrufstapel abwarten — `await router.navigate(…)`
   * kommt zurück, während `_moduleRegistry.instantiate()` noch läuft. Genau
   * das hat die API getroffen: ein `instance.call` direkt nach
   * `module.add` meldete `unknown_instance`, obwohl die Instanz existierte
   * und ihre Hülle schon im DOM stand.
   *
   * @param {string} instanceId
   * @param {{ timeoutMs?: number, followRemounts?: boolean }} [opts]
   * @returns {Promise<object|null>} das lebende Modul, oder null — auch dann,
   *   wenn das Einhängen scheiterte oder die Frist riss
   */
  async whenInstanceReady(instanceId, { timeoutMs = MOUNT_TIMEOUT_MS, followRemounts = true } = {}) {
    if (!this._isProjectViewCurrent()) return null;
    const sameView = this._captureMountScope();
    const container = this._containers.get(instanceId);
    const deadline = Date.now() + timeoutMs;
    // In einer Schleife: während des Wartens kann `_showPhase` die Hülle neu
    // einhängen, dann steht eine ZWEITE Einhängung im Flug. Die Frist gilt
    // für das Warten insgesamt, nicht je Durchlauf.
    let pending;
    while ((pending = this._pending.get(instanceId))) {
      const left = deadline - Date.now();
      if (left <= 0) return null;
      let timer;
      // Ein gescheitertes Einhängen ist hier kein Fehler, sondern ein Ende:
      // `_instantiateModule` fängt den Fehler des Moduls selbst ab und stellt
      // die Fehlerkarte; bricht es darüber hinaus, soll der Aufrufer die
      // saubere Absage sehen und keine durchgereichte Ausnahme.
      const timedOut = await Promise.race([
        pending.then(() => false, () => false),
        new Promise((resolve) => { timer = setTimeout(() => resolve(true), left); }),
      ]);
      clearTimeout(timer);
      if (timedOut || !sameView()) return null;
      if (!followRemounts && (this._containers.get(instanceId) !== container || this._pending.has(instanceId))) return null;
    }
    return this._instances.get(instanceId) ?? null;
  }

  /** Capture the lifetime of the workspace and the project it currently shows. */
  _captureMountScope() {
    const generation = this._mountGeneration;
    const project = this._stateManager?.getActiveProjectId?.();
    const epoch = this._stateManager?.getProjectEpoch?.();
    return () => this._mountGeneration === generation && this._stateManager?.getActiveProjectId?.() === project
      && this._stateManager?.getProjectEpoch?.() === epoch;
  }

  /** @returns {boolean} whether this workspace can serve the active project */
  _isProjectViewCurrent() {
    return !this._resetting && (this._builtFor === undefined || (
      this._builtFor === this._stateManager.getActiveProjectId?.()
      && this._builtEpoch === this._stateManager.getProjectEpoch?.()));
  }

  async _instantiateModule(instanceId) {
    // Idempotency guard: never mount a second container for an instance that
    // already has one (defends against concurrent activation races).
    if (!this._isProjectViewCurrent() || this._containers.has(instanceId)) return;
    const phase = this._activePhase;
    const instances = this._stateManager.get(`phases.${phase}`) ?? [];
    const record = instances.find(i => i.instanceId === instanceId);
    if (!record) return;

    const moduleContainer = document.createElement('div');
    moduleContainer.style.height = '100%';
    moduleContainer.dataset.instanceId = instanceId;
    moduleContainer.dataset.moduleId = record.moduleId;
    this._moduleArea.append(moduleContainer);
    this._containers.set(instanceId, moduleContainer);

    const context = this._buildContext(instanceId, moduleContainer, record.moduleId);
    const sameView = this._captureMountScope();
    const isCurrentMount = () => sameView() && this._containers.get(instanceId) === moduleContainer;

    try {
      if (this._instanceService?.ensureModel) {
        try {
          context.modelRecord = await this._instanceService.ensureModel(instanceId);
        } catch {
          if (isCurrentMount()) this._moduleRegistry._renderErrorCard(moduleContainer, record.moduleId, context.i18n);
          return;
        }
        if (!isCurrentMount()) return;
      }
      const instance = await this._moduleRegistry.instantiate(record.moduleId, moduleContainer, context, isCurrentMount);
      if (!isCurrentMount()) {
        await instance?.destroy?.();
        return;
      }
      if (!instance) return;
      this._instances.set(instanceId, instance);

      // Restore saved state
      const saved = this._stateManager.getModuleState(instanceId);
      if (saved && !context.modelRecord) {
        try { instance.setState?.(saved); } catch { /* ignore restore errors */ }
      }

      // Sichtbar ist nicht lebendig. `data-module-id` steht oben, VOR
      // `instantiate()` — es wird für CSS und Diagnose gebraucht, bevor das
      // Viewmodel existiert. Wer darauf wartet und sofort eine
      // Viewmodel-Methode ruft, trifft ins Leere. Dieses Merkmal erscheint
      // erst hier: Viewmodel gebaut, gespeicherter Zustand eingespielt.
      //
      // Im catch-Zweig bleibt es ABSICHTLICH aus: eine Fehlerkarte ist
      // sichtbar, aber nicht lebendig.
      moduleContainer.dataset.moduleReady = '1';
    } catch {
      // Error card already rendered by module registry
    } finally {
      if (!isCurrentMount() && this._containers.get(instanceId) === moduleContainer) {
        this._containers.delete(instanceId);
        moduleContainer.remove();
      }
    }
  }

  /**
   * Get the currently active module instance, or null if no module is active.
   * @returns {object|null}
   */
  getActiveInstance() {
    if (!this._activeInstanceId) return null;
    return this._instances.get(this._activeInstanceId) || null;
  }

  /**
   * All currently loaded instances of one module type, in insertion order.
   * Unlike getActiveInstance() this does not depend on which tile has focus —
   * test helpers and cross-module lookups need a deterministic resolution.
   * @param {string} moduleId
   * @returns {object[]}
   */
  getInstancesByModuleId(moduleId) {
    return [...this._instances.values()].filter(inst => inst?.id === moduleId);
  }

  /**
   * The instance the workspace has selected, set synchronously by a tab or
   * phase switch — also while that module is still mounting, when
   * getActiveModuleInfo() answers null.
   * @returns {string|null}
   */
  getActiveInstanceId() {
    return this._activeInstanceId;
  }

  /**
   * Get metadata for the currently active module: { instanceId, moduleId, instance }.
   * Returns null if no module is active.
   * @returns {{ instanceId: string, moduleId: string, instance: object }|null}
   */
  getActiveModuleInfo() {
    const instanceId = this._activeInstanceId;
    if (!instanceId) return null;
    const instance = this._instances.get(instanceId);
    if (!instance) return null;
    const phases = this._stateManager.get(`phases.${this._activePhase}`) ?? [];
    const record = phases.find(i => i.instanceId === instanceId);
    return {
      instanceId,
      moduleId: record?.moduleId || instance.id,
      instance,
    };
  }

  /**
   * Die lebende Modulinstanz zu einer instanceId, oder null wenn sie nicht
   * gemountet ist.
   *
   * ACHTUNG — SYNCHRONER GRIFF, OHNE WARTEN. Sie dient Diagnose und Tests
   * („lebte das Viewmodel zu diesem Zeitpunkt schon?") und der Rücknahme
   * der API (`api-host.js:applyLiveState`), die vorher mit
   * `getLiveViewmodel` prüft, dass die Instanz eingehängt ist. Die
   * API griff früher für Aufrufe so zu und meldete deshalb
   * `unknown_instance` für eine Instanz, deren Einhängen noch lief. Wer an
   * ein Viewmodel will, nimmt `whenInstanceReady()`.
   * @param {string} instanceId
   * @returns {object|null}
   */
  getInstance(instanceId) {
    return this._instances.get(instanceId) || null;
  }

  /**
   * Das lebende Viewmodel einer Instanz, oder null, wenn sie nicht gemountet
   * ist. Gemountet heißt: ihre Hülle hängt im Dokument. Eine Instanz eines
   * anderen Reiters ist es nur, solange sie beschäftigt ist — sonst löst
   * `_release` ihre Hülle, und Alpine
   * räumt die Komponente dabei ab (`$data` bliebe ein leerer Proxy). Beim
   * Wiedereinhängen lädt das Modul den gespeicherten Stand neu; bis dahin ist
   * der gespeicherte Stand der Besitzer. Synchron, ohne Warten — wer eine
   * laufende Einhängung abwarten will, fragt `isPending` und nimmt
   * `whenInstanceReady()`.
   * @param {string} instanceId
   * @returns {object|null}
   */
  getLiveViewmodel(instanceId) {
    if (!this._isProjectViewCurrent() || this._containers.get(instanceId)?.isConnected !== true) return null;
    // Wieder eingehängt, aber von Alpine noch nicht neu aufgebaut: ohne Model kein Besitzer.
    const vm = this._instances.get(instanceId)?.getActionData?.();
    return vm?.model ? vm : null;
  }

  /**
   * Restart the undo history of a mounted instance after a background update.
   * An instance that is not mounted does so itself when it is mounted again:
   * the steps noted for its saved state are dropped.
   * @param {string} instanceId
   * @returns {void}
   */
  restartHistory(instanceId) {
    if (this._instanceService?.hasModel(instanceId)) this._instanceService.restartModelHistory(instanceId);
    else this._instances.get(instanceId)?.restartHistory?.();
    takeDetachedSteps(this._stateManager.getModuleState(instanceId));
  }

  /**
   * Läuft für die Instanz gerade eine Einhängung?
   * @param {string} instanceId
   * @returns {boolean}
   */
  isPending(instanceId) {
    return this._isProjectViewCurrent() && this._pending.has(instanceId);
  }

  _canEditStructure() {
    return this._isProjectViewCurrent() && !this._stateManager.isCompleted?.() && !this._stateManager.hasProjectConflict?.();
  }

  _structureWriteScope() {
    const sm = this._stateManager;
    const sameView = this._captureMountScope();
    const incarnation = sm.getProjectIncarnation?.();
    return () => this._canEditStructure() && sameView() && sm.getProjectIncarnation?.() === incarnation;
  }

  /**
   * Eine Instanz entfernen — OHNE Rückfrage.
   *
   * Herausgezogen aus `_removeModule`, das jetzt nur noch bestätigt und
   * hierher delegiert. Der API-Client hat seine Einwilligung schon gegeben; ein
   * zweiter Bestätigungsdialog pro Aktion wäre unbedienbar. Ein Pfad, zwei
   * Aufrufer — es gibt keine zweite Entfernungslogik.
   *
   * @param {string} instanceId
   * @param {() => boolean} [isCurrentProject] guard for an operation bound to a project
   * @param {() => boolean} [canCommit] authorization check for a scoped removal
   * @param {() => void} [onCommit] records a committed removal before cleanup
   * @param {{ activateFallback?: boolean }} [options]
   * @returns {Promise<boolean>} false if the removal could not be committed
   */
  async removeInstance(instanceId, isCurrentProject, canCommit, onCommit, { activateFallback = true } = {}) {
    const inScope = this._structureWriteScope();
    const canRemove = () => inScope() && isCurrentProject?.() !== false && canCommit?.() !== false;
    if (!canRemove()) return false;
    const scoped = Boolean(isCurrentProject || canCommit);
    // Waiting for a mount keeps its Undo and live actions available if a
    // conflict, project switch or revocation cancels the removal.
    await this.whenInstanceReady(instanceId);
    if (!canRemove() || this.isPending(instanceId)) return false;

    const phase = findInstancePhase(this._stateManager, instanceId);
    if (!phase) return false;
    const items = this._stateManager.get(`phases.${phase}`) ?? [];
    const record = items.find(i => i.instanceId === instanceId);
    if (!record) return false;

    this._stopIdleWait(instanceId);
    const instance = this._instances.get(instanceId);
    const destroy = async () => {
      try { await instance?.destroy?.(); } catch { /* ignore destroy errors */ }
    };
    instance?.disarmPersistence?.();

    this._instances.delete(instanceId);
    this._pending.delete(instanceId);
    this._containers.get(instanceId)?.remove();
    this._containers.delete(instanceId);

    this._stateManager.set(`phases.${phase}`, items.filter(i => i.instanceId !== instanceId));
    this._instanceService?.releaseModel(this._stateManager.getActiveProjectId?.(), instanceId);
    this._stateManager.removeModuleState(instanceId);
    // A later destroy() writes into an entry nobody finds any more.
    this._dropSession(instanceId);
    onCommit?.();

    // At this point no cleanup may write as the owner of the old record.
    const cleanup = destroy();
    this._eventBus.emit('module:removed', { moduleId: record.moduleId, phase, instanceId });
    if (activateFallback || this._activePhase === phase) this._showPhase(phase, { activateFallback });
    if (!scoped) await cleanup;
    return true;
  }

  /**
   * Duplicate an instance into the same phase, directly after the original
   * (`duplicateInstance` in core/router/instance-ops.js). The copy takes the
   * live state of a mounted original and is named "‹name› (Kopie)". Its
   * `module:added` is not silent: the copy becomes the active tab.
   * @param {string} instanceId
   * @returns {Promise<string|null>} the new instanceId, null when refused
   *   (singleton, completed project, unknown id)
   */
  async duplicateInstance(instanceId) {
    const t = (key, params) => this._i18n.t(key, params);
    try {
      return duplicateInstance(this._stateManager, this._moduleRegistry, this._eventBus, instanceId, {
        liveState: this._instances.get(instanceId)?.getState?.() ?? null,
        copyName: (custom, moduleId) => t('workspace.tabs.copyName', { name: custom ?? t(`modules.${moduleId}.name`) }),
      });
    } catch (err) {
      if (err?.reason) return null;
      throw err;
    }
  }

  /**
   * Eine entfernte Instanz mit derselben Id wiederherstellen — die
   * Rücknahme eines gescheiterten Stapels der API. Der Eintrag
   * kommt an seine alte Stelle (`record`, `index`), sonst ans Ende; der
   * Zustand wird vor dem Eintrag abgelegt, damit ein Einhängen ihn findet.
   * `module:added` geht still hinaus: die Reiter stimmen wieder, die Ansicht
   * springt nicht.
   * @param {{ instanceId: string, module: string, phase: string, state: object|null,
   *   record?: object, index?: number }} entry
   * @param {{ activateFallback?: boolean }} [options]
   * @returns {Promise<boolean>} false, wenn es die Id schon gibt oder das
   *   Projekt abgeschlossen ist
   */
  async restoreInstance({ instanceId, module, phase, state, record, index }, { activateFallback = true } = {}) {
    if (!this._canEditStructure()) return false;
    if (findInstancePhase(this._stateManager, instanceId)) return false;
    const items = [...(this._stateManager.get(`phases.${phase}`) ?? [])];
    const entry = record ? structuredClone(record) : { instanceId, moduleId: module, order: items.length };
    const at = Number.isInteger(index) ? Math.min(Math.max(index, 0), items.length) : items.length;
    items.splice(at, 0, entry);
    if (state !== null && state !== undefined) this._stateManager.setModuleState(instanceId, state);
    this._stateManager.set(`phases.${phase}`, items);
    this._eventBus.emit('module:added', {
      moduleId: entry.moduleId, phase, instanceId, silent: true,
      ...(!activateFallback ? { preserveSelection: true } : {}),
    });
    return true;
  }

  /**
   * Forget what the views of an instance of the shown project left behind.
   * @param {string} instanceId
   */
  _dropSession(instanceId) {
    this._sessions?.drop(this._builtFor, instanceId);
  }

  _buildContext(instanceId, container, moduleId) {
    const i18n = this._i18n;
    const svc = this._instanceService;
    const revisioned = this._stateManager?.supportsRevisionedWrites;
    const isCurrent = this._captureMountScope();
    // Lesen direkt; Schreiben nur als Stapel über die API, mit
    // gebundenem Aufrufer. Das Verdrahten kann später erfolgen als der Mount.
    const interact = (stack, { quiet = false } = {}) => this._interactAs(stack, { instanceId, moduleId, ...(quiet ? { quiet } : {}) });
    // Core-only, for the example loader (`loadExample`): the changed instances
    // come back to it instead of the background toast; what it cannot name
    // goes to that toast after all.
    /** @type {import('../core/example-channel.js').ExampleChannel} */
    const exampleChannel = Object.freeze({
      interact: (stack, report) => this._interactAs(stack, { instanceId, moduleId, quiet: true, onBackgroundChange: report }),
      notifyBackground: (ids) => this._backgroundNotifier?.(ids),
    });
    return {
      [EXAMPLE_CHANNEL]: exampleChannel,
      instanceId,
      session: this._sessions?.of(this._builtFor, instanceId),
      instances: svc ? Object.freeze({ list: svc.list, read: svc.read, readSync: svc.readSync, interact }) : undefined,
      async prepareInstanceImport() {
        if (!revisioned) return null;
        if (!isCurrent()) throw new ImportError('projectChanged');
        const record = this.modelRecord;
        if (!record?.prepareImport) throw new ImportError('notStored');
        return record.prepareImport();
      },
      eventBus: this._eventBus,
      stateManager: this._stateManager,
      i18n: this._i18n,
      dialog: this._dialog?.forView?.() ?? this._dialog,
      notify: this._context.notify,
      coreTasks: this._context.coreTasks ?? null,
      chartManager: this._context.chartManager,
      examples: this._context.examples,
      theme: document.documentElement.dataset.theme || 'light',
      // Getter, not a snapshot: modules keep this context across a language
      // switch and re-render in onLanguageChange(), so they must read the
      // language active now, or numbers and dates keep the old format.
      get language() { return i18n.getLanguage(); },
    };
  }

  /**
   * Instantiate a module into a detached container (never inserted into the
   * DOM), WITHOUT touching the `_instances`/`_containers` maps. For headless
   * operations (e.g. Dev-Tools seeding) that must call `loadExample` on a live
   * instance. Keeping it out of the maps prevents a reactive persist-$watch
   * from racing a later, regularly-mounted instance with the same instanceId.
   * @param {string} instanceId
   * @param {string} moduleId
   * @param {object} [extraContext] merged into the module context after the
   *   detached-mount overrides (used for the scenario worksheet pool)
   * @returns {Promise<object|null>} the instance, or null on error
   */
  async instantiateDetached(instanceId, moduleId, extraContext = {}) {
    const container = document.createElement('div'); // NOT appended to _moduleArea
    // Detached/headless mount must not drive user-facing UI:
    //  • notify → no-op, else loadExample() fires one toast per seeded module
    //    (toast storm).
    //  • dialog.confirm → auto-confirm, else modules whose Model.hasContent() is
    //    truthy by default (e.g. contour-plot) open an overwrite
    //    modal inside loadExample() that never resolves headless and HANGS the
    //    whole seed. A freshly seeded instance holds only defaults, so there is
    //    nothing to protect — confirming the "overwrite" is always correct.
    //  • detached → a module that opens a modal on its OWN initiative (Process
    //    Map offers its SIPOC import to a fresh instance) is not covered by the
    //    two hooks above: its modal would survive the seed and block the page.
    //    Such modules check this flag and stay silent.
    // It is about to get another state: what a view of the instance left is void.
    this._dropSession(instanceId);
    const context = {
      ...this._buildContext(instanceId, container, moduleId),
      notify: () => {},
      dialog: { ...this._dialog, confirm: async () => true },
      detached: true,
      session: createSessionEntry(),
      ...extraContext,
    };
    try {
      return await this._moduleRegistry.instantiate(moduleId, container, context);
    } catch {
      return null;
    }
  }

  /**
   * Destroy an instance created via instantiateDetached. Its state was already
   * persisted through stateManager (e.g. by loadExample); the workspace loads
   * that state normally when the tab is later opened.
   * @param {string} instanceId
   * @param {object|null} instance
   * @returns {Promise<void>}
   */
  async disposeDetached(instanceId, instance) {
    try { await instance?.destroy?.(); } catch { /* ignore */ }
  }

  /**
   * Bestätigt die Entfernung mit dem Nutzer und delegiert dann an
   * `removeInstance`, das den bestätigungsfreien Pfad hält (auch für den
   * API-Client, der seine Einwilligung bereits an anderer Stelle gegeben hat).
   * @param {string} instanceId
   * @param {string} moduleId
   * @returns {Promise<void>}
   */
  async _removeModule(instanceId, moduleId) {
    const inScope = this._structureWriteScope();
    if (!inScope()) return;
    const name = this._i18n.t(`modules.${moduleId}.name`);
    const confirmed = await this._dialog.confirm({
      message: this._i18n.t('workspace.removeConfirm', { name }),
      danger: true,
    });
    if (confirmed && inScope()) await this.removeInstance(instanceId);
  }

  /**
   * Get custom name for a module instance from state.
   * @param {string} instanceId
   * @param {string} phase
   * @returns {string|undefined}
   */
  _getCustomName(instanceId, phase) {
    const instances = this._stateManager.get(`phases.${phase}`) ?? [];
    const record = instances.find(i => i.instanceId === instanceId);
    return record?.customName;
  }

  /**
   * Save custom name for a module instance to state.
   * @param {string} instanceId
   * @param {string} phase
   * @param {string|null} name — null to clear
   * @returns {boolean}
   */
  _setCustomName(instanceId, phase, name) {
    if (!this._canEditStructure()) return false;
    const path = `phases.${phase}`;
    const instances = [...(this._stateManager.get(path) ?? [])];
    const index = instances.findIndex(i => i.instanceId === instanceId);
    if (index < 0) return false;
    const record = { ...instances[index] };
    if (name) record.customName = name;
    else delete record.customName;
    instances[index] = record;
    this._stateManager.set(path, instances);
    return true;
  }

  /**
   * Replace tab-name span with an inline text input for renaming.
   */
  _startTabRename(nameSpan, instanceId, moduleId, phase) {
    const inScope = this._structureWriteScope();
    if (!inScope()) return;
    const primaryEl = nameSpan.querySelector('.workspace__tab-name-primary');
    const currentText = primaryEl ? primaryEl.textContent : nameSpan.textContent;
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'workspace__tab-name-input';
    input.value = currentText;

    nameSpan.replaceWith(input);
    input.focus();
    input.select();

    const commit = () => {
      const val = input.value.trim();
      const defaultName = this._i18n.t(`modules.${moduleId}.name`);
      const customName = val && val !== defaultName ? val : null;
      if (!inScope() || !this._setCustomName(instanceId, phase, customName)) {
        input.replaceWith(nameSpan);
        return;
      }
      let newSpan;
      if (customName) {
        newSpan = h('span', { class: 'workspace__tab-name' },
          h('span', { class: 'workspace__tab-name-primary' }, val),
          h('span', { class: 'workspace__tab-subtitle' }, defaultName),
        );
      } else {
        newSpan = h('span', { class: 'workspace__tab-name' }, defaultName);
      }

      input.replaceWith(newSpan);

      // Re-bind dblclick on the new span
      newSpan.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        if (this._stateManager.isCompleted()) return;
        this._startTabRename(newSpan, instanceId, moduleId, phase);
      });
    };

    let committed = false;
    input.addEventListener('blur', () => {
      if (!committed) { committed = true; commit(); }
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (!committed) { committed = true; commit(); }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        input.value = currentText; // restore original
        if (!committed) { committed = true; commit(); }
      }
    });
  }

  _renderEmptyState() {
    const el = h('div', { class: 'workspace__empty' },
      h('div', { class: 'workspace__empty-icon' }, icon('status.empty', { size: 'lg', variant: 'muted' })),
      h('p', { class: 'workspace__empty-text' }, this._i18n.t('workspace.emptyState')),
    );
    this._moduleArea.append(el);
  }

  /**
   * Reorder a dragged tab relative to a target tab within the same phase,
   * or move it into the current phase if it came from another one.
   */
  _reorderTab(dragged, targetInstanceId, insertBefore) {
    if (!this._canEditStructure()) return;
    const targetPhase = this._activePhase;

    // If dragged from a different phase, move it first
    if (dragged.phase !== targetPhase) {
      if (!this._isPhaseAllowed(dragged.moduleId, targetPhase)) return;
      if (!this._moveTabToPhase(dragged, targetPhase) || !this._canEditStructure()) return;
    }

    const items = [...(this._stateManager.get(`phases.${targetPhase}`) ?? [])];
    const srcIdx = items.findIndex(i => i.instanceId === dragged.instanceId);
    if (srcIdx < 0) return;

    const [item] = items.splice(srcIdx, 1);
    let tgtIdx = items.findIndex(i => i.instanceId === targetInstanceId);
    if (tgtIdx < 0) tgtIdx = items.length;
    if (!insertBefore) tgtIdx++;
    items.splice(tgtIdx, 0, item);

    this._stateManager.set(`phases.${targetPhase}`, items);
    this._activeInstanceId = dragged.instanceId;
    this._showPhase(targetPhase);
  }

  /**
   * Move a tab from its source phase to a target phase (appends at end).
   * Called when dropping a tab onto a DMAIC tile.
   */
  moveTabToPhaseAndShow(dragged, targetPhase) {
    if (dragged.phase === targetPhase) {
      this._eventBus.emit('phase:selected', { phase: targetPhase });
      return;
    }
    if (!this._canEditStructure() || !this._isPhaseAllowed(dragged.moduleId, targetPhase)) return;
    this._activeInstanceId = dragged.instanceId;
    // _moveTabToPhase emits module:removed + module:added;
    // the module:added listener already triggers phase:selected → _showPhase.
    this._moveTabToPhase(dragged, targetPhase);
  }

  /**
   * Check if a module is allowed in the given phase. Honors the cycle-specific
   * `cycles[activeCycle].allowedPhases` (Plan §3.2). Virtual tiles `data` and
   * `extras` are catch-all and accept any module.
   * @param {string} moduleId
   * @param {string} phase
   * @returns {boolean}
   */
  _isPhaseAllowed(moduleId, phase) {
    if (phase === 'data' || phase === 'extras') return true;
    const def = this._moduleRegistry.get(moduleId);
    if (!def) return true;
    const cycleId = this._stateManager.get('projectMeta.cycle') || 'dmaic';
    const allowed = def.cycles?.[cycleId]?.allowedPhases;
    if (allowed && !allowed.includes(phase)) return false;
    return true;
  }

  /**
   * Internal: remove module record from source phase and append to target phase.
   */
  _moveTabToPhase(dragged, targetPhase) {
    if (!this._canEditStructure()) return false;
    const phases = this._stateManager.get('phases') ?? {};
    const source = phases[dragged.phase] ?? [];
    const index = source.findIndex(item => item.instanceId === dragged.instanceId);
    if (index < 0) return false;
    this._stateManager.set('phases', {
      ...phases,
      [dragged.phase]: source.slice(0, index).concat(source.slice(index + 1)),
      [targetPhase]: [...(phases[targetPhase] ?? []), source[index]],
    });
    this._eventBus.emit('module:removed', { moduleId: dragged.moduleId, phase: dragged.phase, instanceId: dragged.instanceId });
    this._eventBus.emit('module:added', { moduleId: dragged.moduleId, phase: targetPhase, instanceId: dragged.instanceId });
    return true;
  }

  _subscribeEvents() {
    this._eventBus.on('phase:selected', ({ phase }) => this._showPhase(phase));
    this._eventBus.on('module:added', ({ phase, instanceId, silent, preserveSelection }) => {
      if (silent) {
        // Silent add: refresh phase tabs without switching the active module
        if (this._activePhase === phase) {
          this._showPhase(phase, { activateFallback: !preserveSelection });
          // Re-activate the tab that was active before
          if (!preserveSelection && this._activeInstanceId) {
            this._activateTab(this._activeInstanceId);
          }
        }
        return;
      }
      this._activeInstanceId = instanceId;
      if (this._activePhase === phase) {
        // Same phase — re-render phase to clear empty state, render new tab,
        // re-attach existing containers, and activate the new module.
        this._showPhase(phase);
      } else {
        this._eventBus.emit('phase:selected', { phase });
      }
    });
    this._eventBus.on('module:activated', ({ instanceId }) => {
      // Ignore if this tab is already active (avoids re-entrant loop
      // since _activateTab itself emits module:activated)
      if (instanceId === this._activeInstanceId) return;

      // Find which phase this instance belongs to and switch to it. Cycle-
      // agnostic — iterates whatever phases the current project actually has.
      const phases = Object.keys(this._stateManager.get('phases') || {});
      for (const phase of phases) {
        const instances = this._stateManager.get(`phases.${phase}`) ?? [];
        if (instances.some(i => i.instanceId === instanceId)) {
          this._activeInstanceId = instanceId;
          if (this._activePhase !== phase) {
            this._eventBus.emit('phase:selected', { phase });
          } else {
            this._activateTab(instanceId);
          }
          return;
        }
      }
    });
    this._eventBus.on('theme:changed', ({ theme }) => {
      this._instances.forEach(inst => {
        try { inst.onThemeChange?.(theme); } catch { /* ignore module hook errors */ }
      });
    });
    this._eventBus.on('language:changed', ({ lang }) => {
      this._instances.forEach(inst => {
        try { inst.onLanguageChange?.(lang); } catch { /* ignore module hook errors */ }
      });
      this._renderActions();
    });
    this._eventBus.on('project:before-export', () => {
      this._persistAllModuleStates();
    });
    this._eventBus.on('project:before-import', () => this._discardLiveStates());
    this._eventBus.on('project:deleted', ({ projectId }) => this._sessions.dropProject(projectId));
    this._eventBus.on('state:remote-changed', ({ instanceIds, metaChanged }) => {
      for (const instanceId of instanceIds) {
        if (this._instanceService?.hasModel(instanceId)) continue;
        const inst = this._instances.get(instanceId);
        if (inst) {
          try {
            inst.applyRemoteState?.(this._stateManager.getModuleState(instanceId));
          } catch { /* module not mounted or state absent — fresh on next mount */ }
        }
      }
      if (metaChanged) this._onRemoteMetaChanged();
    });
  }

  /**
   * Re-renders the active phase after remote metadata changes (e.g. added/removed/renamed instance).
   */
  _onRemoteMetaChanged() {
    const phases = this._stateManager.get('phases') ?? {};
    const members = new Map(Object.values(phases).flatMap(items => (items ?? []).map(
      ({ instanceId, moduleId }) => [instanceId, moduleId])));
    for (const [id, container] of this._containers) {
      if (members.get(id) === container.dataset.moduleId) continue;
      const instance = this._instances.get(id);
      instance?.disarmPersistence?.();
      this._instances.delete(id);
      this._pending.delete(id);
      this._containers.delete(id);
      if (instance) void instance.destroy?.().catch(() => {});
      container.remove();
    }
    this._showPhase(this._activePhase);
  }
}
