import { renderBlockMath, renderInlineMath } from '../core/katex-loader.js';
import { h } from '../core/dom.js';
import { parseInline } from '../core/markdown-parser.js';
import { icon } from '../core/icon.js';
import { renderReferences } from '../core/references-renderer.js';
import { chapterForModule } from '../core/videos-registry.js';
import { SIDEBAR_EXTENSION_ACTIVATED, validateExtensionIds } from '../frame/extensions.js';
import { uid } from '../core/uid.js';

const BUILT_IN_TAB_LABELS = {
  help: 'moduleHelp.tabHelp',
  examples: 'moduleHelp.tabExamples',
  references: 'moduleHelp.tabReferences',
  glossary: 'moduleHelp.tabGlossary',
  videos: 'moduleHelp.tabVideos',
};

/**
 * DMAIC.io — Help Panel (help-panel.js)
 * Right-side panel for module handbooks, example data, and glossary terms.
 *
 * Five tabs:
 *   - "Hilfe"        — lazy-loaded module help (existing behaviour)
 *   - "Beispieldaten" — list of catalog examples matching the active module
 *   - "Referenzen"   — CSL-JSON references declared by the active module
 *   - "Glossar"      — terms whose `modules` field matches the active module
 *   - "Videos"       — Tutorials zum aktiven Modul; Links, die in einem NEUEN
 *                      TAB öffnen. Abgespielt wird hier nichts: das Panel ist
 *                      360 px breit, ein Player darin ist unbrauchbar.
 *
 * The original `show(title, node)` API shows the Help tab and hides other
 * built-in tabs. Optional sidebar contributions share this tablist.
 */

/**
 * Die Videos, die in `lang` tatsächlich eine Datei haben. Ein Video, das nur
 * auf Deutsch gerendert ist, hat für die englische UI keine Datei — dieselbe
 * Prüfung, die `_renderVideosList()` trifft, hier herausgezogen, damit die
 * Sichtbarkeit des Tabs (`_hasVideos`) nie am unfiltierten Spiegel hängt.
 * Spiegelt `video-section.mjs`s Filter im Handbuch.
 * @param {object[]} videos @param {string} lang @returns {object[]}
 */
function videosForLanguage(videos, lang) {
  return videos.filter(v => v.video?.[lang]);
}

/** Right-side help panel with the tabs help, example data, references, glossary and videos of the active module. */
export class HelpPanel {
  /**
   * @param {HTMLElement} container
   * @param {import('../core/i18n.js').I18n} i18n
   * @param {import('../frame/extensions.js').SidebarTab[]} [sidebarTabs]
   */
  constructor(container, i18n, sidebarTabs = []) {
    this._container = container;
    this._i18n = i18n;
    if (sidebarTabs.length) validateExtensionIds({ sidebarIds: sidebarTabs.map(({ id }) => id) });
    this._extensions = new Map(sidebarTabs.map(tab => [tab.id, tab]));
    /** @type {Map<string, import('../frame/extensions.js').SidebarContent>} */
    this._extensionContents = new Map();
    /** @type {HTMLElement|null} */
    this._extensionTrigger = null;
    this._builtInTitle = '';
    this._activeTab = 'help';
    this._hasHelp = false;
    this._hasExamples = false;
    this._hasGlossary = false;
    this._hasReferences = false;
    this._hasVideos = false;
    /** @type {object[]} Spiegeleinträge des aktiven Moduls. */
    this._videos = [];
    /** @type {?string} Modul, für das `_videos` gilt — siehe `chapterForModule`. */
    this._videosModuleId = null;
    /** @type {object[]} */
    this._references = [];
    /** @type {?(exampleId: string) => void} */
    this._onLoadExample = null;
    /** @type {?(scenarioId: string) => void} */
    this._onLoadScenario = null;
    /** @type {?(termId: string) => Promise<object|null>} */
    this._glossaryGet = null;
    /** Permanent fallback loader (set once at bootstrap) so inline
     *  `[data-glossary-term]` clicks work before any module help has been opened. */
    this._glossaryGetFallback = null;
    /** Synchronous title resolver: `(id, lang) => string`. Used to render
     *  seeAlso labels and `{{term:id}}` cross-refs with the real title
     *  instead of the kebab-case id. */
    this._glossaryTitleResolver = null;
    /** Lightweight list passed in via showWithTabs() — module-specific terms. */
    this._glossaryItems = [];
    /** Full-catalog provider `() => term[]` for non-module search results. */
    this._glossaryCatalog = null;
    /** Currently open detail term (null = list view). */
    this._glossaryOpenId = null;
    /** Search query inside the glossary tab. */
    this._glossaryQuery = '';
  }

  render() {
    const t = (k) => this._i18n.t(k);
    this._builtInTitle = t('moduleHelp.title');
    const extensionNodes = Array.from(this._extensions.values(), ({ id, label }) => {
      const tabId = uid();
      const paneId = uid();
      return {
        tab: h('button', {
          type: 'button', class: 'help-panel__tab', id: tabId, 'data-tab': id,
          role: 'tab', 'aria-selected': 'false', 'aria-controls': paneId, tabindex: -1,
        }, label()),
        pane: h('div', {
          class: 'help-panel__content', id: paneId, 'data-pane': id,
          role: 'tabpanel', 'aria-labelledby': tabId, hidden: true,
        }),
      };
    });
    this._extensionContents.clear();

    this._container.className = 'help-panel help-panel--hidden';
    this._container.replaceChildren(
      h('div', { class: 'help-panel__header' },
        h('span', { class: 'help-panel__title' }, this._builtInTitle),
        h('button', {
          class: 'btn btn--icon btn--ghost',
          id: 'help-close-btn',
          'aria-label': t('common.close'),
        }, icon('action.close', { size: 'sm' })),
      ),
      h('div', { class: 'help-panel__tabs', role: 'tablist' },
        h('button', {
          class: 'help-panel__tab help-panel__tab--active',
          'data-tab': 'help', role: 'tab', 'aria-selected': 'true',
        }, t(BUILT_IN_TAB_LABELS.help)),
        h('button', {
          class: 'help-panel__tab',
          'data-tab': 'examples', role: 'tab', 'aria-selected': 'false',
        }, t(BUILT_IN_TAB_LABELS.examples)),
        h('button', {
          class: 'help-panel__tab',
          'data-tab': 'references', role: 'tab', 'aria-selected': 'false',
        }, t(BUILT_IN_TAB_LABELS.references)),
        h('button', {
          class: 'help-panel__tab',
          'data-tab': 'glossary', role: 'tab', 'aria-selected': 'false',
        }, t(BUILT_IN_TAB_LABELS.glossary)),
        h('button', {
          class: 'help-panel__tab',
          'data-tab': 'videos', role: 'tab', 'aria-selected': 'false',
        }, t(BUILT_IN_TAB_LABELS.videos)),
        ...extensionNodes.map(({ tab }) => tab),
      ),
      h('div', { class: 'help-panel__body' },
        h('div', { class: 'help-panel__content', 'data-pane': 'help', role: 'tabpanel' }),
        h('div', { class: 'help-panel__examples', 'data-pane': 'examples', role: 'tabpanel', hidden: true }),
        h('div', { class: 'help-panel__references', 'data-pane': 'references', role: 'tabpanel', hidden: true }),
        h('div', { class: 'help-panel__glossary', 'data-pane': 'glossary', role: 'tabpanel', hidden: true }),
        h('div', { class: 'help-panel__videos', 'data-pane': 'videos', role: 'tabpanel', hidden: true }),
        ...extensionNodes.map(({ pane }) => pane),
      ),
    );

    this._content       = this._container.querySelector('[data-pane="help"]');
    this._examplesPane  = this._container.querySelector('[data-pane="examples"]');
    this._referencesPane = this._container.querySelector('[data-pane="references"]');
    this._glossaryPane  = this._container.querySelector('[data-pane="glossary"]');
    this._videosPane    = this._container.querySelector('[data-pane="videos"]');
    this._titleEl       = this._container.querySelector('.help-panel__title');

    this._container.querySelector('#help-close-btn').addEventListener('click', () => this._close());
    if (this._extensions.size) {
      this._container.onkeydown = (event) => this._handleExtensionKeys(event);
    }

    this._container.querySelectorAll('.help-panel__tab').forEach(btn => {
      btn.addEventListener('click', () => this._setActiveTab(btn.dataset.tab));
    });

    this._examplesPane.addEventListener('click', (e) => {
      const scenarioId = e.target.closest('[data-scenario-id]')?.dataset.scenarioId;
      if (scenarioId && this._onLoadScenario) { this._onLoadScenario(scenarioId); return; }
      const btn = e.target.closest('[data-example-id]');
      if (!btn) return;
      const id = btn.dataset.exampleId;
      if (this._onLoadExample) this._onLoadExample(id);
    });

    this._glossaryPane.addEventListener('click', (e) => {
      const back = e.target.closest('[data-glossary-back]');
      if (back) { this._glossaryOpenId = null; this._renderGlossary(); return; }
      const seeAlso = e.target.closest('[data-glossary-seealso]');
      if (seeAlso) { this._openGlossaryDetail(seeAlso.dataset.glossarySeealso); return; }
      const item = e.target.closest('[data-glossary-id]');
      if (!item) return;
      this._openGlossaryDetail(item.dataset.glossaryId);
    });

    this._glossaryPane.addEventListener('input', (e) => {
      const input = e.target.closest('[data-glossary-search]');
      if (!input) return;
      this._glossaryQuery = input.value;
      this._renderGlossaryList();
    });
  }

  /**
   * Backwards-compatible single-tab show: fills the Help tab and hides other built-ins.
   * @param {string} title
   * @param {Node} helpNode
   */
  show(title, helpNode) {
    this._setBuiltInTitle(title);
    this._content.replaceChildren(helpNode || document.createDocumentFragment());
    this._hasHelp = true;
    this._hasExamples = false;
    this._hasGlossary = false;
    this._hasReferences = false;
    this._updateTabVisibility();
    this._setActiveTab('help');
    this._container.classList.remove('help-panel--hidden');
  }

  /**
   * Tab-aware show. Configure panes; tabs whose content is empty/absent
   * are hidden. `preferredTab` selects the initial tab if multiple are
   * available.
   *
   * @param {string} title
   * @param {object} opts
   * @param {?Node} opts.helpNode        Node for the Help tab (null → hidden)
   * @param {object[]=} opts.examples    Catalog entries to render in the Examples tab
   * @param {(exampleId: string) => void=} opts.onLoadExample
   * @param {object[]=} opts.scenarios   Scenarios applicable to the listed examples,
   *                                     rendered as a block below the example list.
   * @param {(scenarioId: string) => void=} opts.onLoadScenario
   * @param {object[]=} opts.glossary    Lightweight term entries for the Glossary tab
   * @param {(termId: string) => Promise<object|null>=} opts.glossaryGet  Lazy loader for full term
   * @param {object[]=} opts.references  CSL-JSON reference entries for the References tab
   * @param {object[]=} opts.videos      Video mirror entries (`videos/index.json`) for the Videos tab
   * @param {string=} opts.videosModuleId  Das Modul, für das die Liste gilt — entscheidet,
   *                                     ob ein Video über ein Kapitel hereinkommt und der
   *                                     Link dorthin springen muss
   * @param {'help'|'examples'|'references'|'glossary'|'videos'=} opts.preferredTab
   * @param {boolean} [opts.keepExtension=false] Refresh built-ins without
   *   changing the title, selection or focus of a visible contribution.
   */
  showWithTabs(title, {
    helpNode, examples, onLoadExample, scenarios, onLoadScenario, glossary, glossaryGet, references, videos,
    videosModuleId, preferredTab, keepExtension = false,
  } = {}) {
    const keepSelection = keepExtension && this.isExtensionActive();
    if (keepSelection) this._builtInTitle = title;
    else this._setBuiltInTitle(title);

    this._hasHelp = Boolean(helpNode);
    if (this._hasHelp) this._content.replaceChildren(helpNode);
    else this._content.replaceChildren();

    this._hasExamples = Array.isArray(examples) && examples.length > 0;
    this._onLoadExample = onLoadExample || null;
    this._onLoadScenario = onLoadScenario || null;
    if (this._hasExamples) {
      this._renderExamplesList(examples);
      if (Array.isArray(scenarios) && scenarios.length > 0) {
        this._examplesPane.appendChild(this._buildScenarioBlock(scenarios));
      }
    } else {
      this._examplesPane.replaceChildren();
    }

    this._references = Array.isArray(references) ? references : [];
    this._hasReferences = this._references.length > 0;
    if (this._hasReferences) {
      this._referencesPane.replaceChildren(
        renderReferences(this._references, this._i18n.getLanguage(), (k) => this._i18n.t(k)),
      );
    } else {
      this._referencesPane.replaceChildren();
    }

    this._glossaryItems = Array.isArray(glossary) ? glossary : [];
    this._glossaryGet = glossaryGet || null;
    // Glossary is always available when wired (glossaryGet given): the tab
    // shows the module's terms and searching surfaces the full catalog. This
    // keeps the sidebar's content stable so the header icon never has to hide.
    this._hasGlossary = Boolean(this._glossaryGet) || this._glossaryItems.length > 0;
    // Reset detail view + search when the underlying list changes.
    this._glossaryOpenId = null;
    this._glossaryQuery = '';
    if (this._hasGlossary) this._renderGlossary();
    else this._glossaryPane.replaceChildren();

    this._videos = Array.isArray(videos) ? videos : [];
    this._videosModuleId = videosModuleId || null;
    // Muss am SPRACHGEFILTERTEN Bestand hängen, nicht am rohen Spiegel: ein
    // Video, das nur auf Deutsch gerendert ist, zeigt der englischen UI
    // keine Datei — dieselbe Prüfung wie `videosForLanguage()` unten und wie
    // `video-section.mjs`s Filter im Handbuch.
    this._hasVideos = videosForLanguage(this._videos, this._i18n.getLanguage()).length > 0;
    if (this._hasVideos) this._renderVideosList();
    else this._videosPane.replaceChildren();

    this._updateTabVisibility();
    if (keepSelection) return;

    // Tab selection priority:
    //   1. Current built-in tab is visible and still has content → keep it
    //   2. preferredTab if it has content
    //   3. First tab that has content (help → examples → references → videos → glossary)
    let target;
    if (this.isVisible() && !this._extensions.has(this._activeTab) && this._tabHasContent(this._activeTab)) {
      target = this._activeTab;
    } else if (preferredTab && this._tabHasContent(preferredTab)) {
      target = preferredTab;
    } else if (this._hasHelp) {
      target = 'help';
    } else if (this._hasExamples) {
      target = 'examples';
    } else if (this._hasReferences) {
      target = 'references';
    } else if (this._hasVideos) {
      target = 'videos';
    } else {
      target = 'glossary';
    }
    this._setActiveTab(target);

    this._container.classList.remove('help-panel--hidden');
  }

  /**
   * Replace only the content of the help tab (the handbook arrives after the
   * panel is shown). The other tabs keep their nodes: redrawing them would
   * swallow a click on a button that is being replaced.
   * @param {Node} node
   */
  setHelpNode(node) {
    this._content.replaceChildren(node);
  }

  /**
   * Whether the panel is still being filled (`aria-busy`).
   * @param {boolean} busy
   */
  setBusy(busy) {
    this._container.setAttribute('aria-busy', String(busy));
  }

  /** @returns {boolean} */
  isBusy() {
    return this._container.getAttribute('aria-busy') === 'true';
  }

  hide() {
    this._container.classList.add('help-panel--hidden');
    this._extensionTrigger = null;
  }

  isVisible() {
    return !this._container.classList.contains('help-panel--hidden');
  }

  /** Currently active tab. @returns {string} */
  getActiveTab() {
    return this._activeTab;
  }

  /** Whether a visible contribution currently owns the panel. */
  isExtensionActive() {
    return this.isVisible() && this._extensions.has(this._activeTab);
  }

  /**
   * Show an available contributed tab and focus it from its opener.
   * @param {string} id
   * @param {HTMLElement} trigger
   */
  openExtension(id, trigger) {
    if (!this._extensions.has(id) || !this._tabHasContent(id)) return;
    this._extensionTrigger = trigger;
    const reopen = !this.isVisible();
    this._container.classList.remove('help-panel--hidden');
    this._setActiveTab(id, { reopen });
    this._container.querySelector(`[data-tab="${id}"]`).focus();
  }

  /** Relabel the shared tab strip in place and refresh the visible contribution. */
  refreshExtensions() {
    if (this._extensions.size) {
      for (const [id, key] of Object.entries(BUILT_IN_TAB_LABELS)) {
        this._container.querySelector(`[data-tab="${id}"]`).textContent = this._i18n.t(key);
      }
    }
    for (const [id, extension] of this._extensions) {
      this._container.querySelector(`[data-tab="${id}"]`).textContent = extension.label();
    }
    this._updateTabVisibility();

    const active = this._extensions.get(this._activeTab);
    if (!this.isVisible() || !active) return;
    if (!this._tabHasContent(active.id)) {
      const next = this._visibleTabs()[0];
      if (next) this._setActiveTab(next.dataset.tab);
      else this._close();
      return;
    }
    this._titleEl.textContent = active.label();
    this._extensionContents.get(active.id)?.refresh();
  }

  /**
   * Open a glossary term directly in the detail view. Used by inline
   * `[data-glossary-term]` clicks anywhere in the app (stats-panel column
   * headers, module-help cross-refs, …). Force-enables the Glossar tab
   * even if the active module has no matching entries — the user clicked
   * a specific term and expects to see it.
   *
   * Requires that `_glossaryGet` was set by a prior `showWithTabs(...)`
   * call (true whenever the help button has ever been clicked in this
   * session); otherwise this is a no-op.
   *
   * @param {string} termId
   */
  /**
   * Open the full glossary catalog (modul-unabhängig). Used by the
   * header glossary button + `Strg+G` shortcut. Force-enables the Glossar
   * tab even if no module is active, replaces the modul-gefilterte Liste
   * with the full catalog, and opens the list view (not a specific term).
   *
   * @param {Array<{id:string,title?:object,short?:object,category?:string}>} items
   * @param {string} [title] — optional panel header title; defaults to the
   *                          localized "Glossar" string.
   */
  openGlossaryCatalog(items, title) {
    const t = (k) => this._i18n.t(k);
    this._setBuiltInTitle(title || t('moduleHelp.tabGlossary') || 'Glossar');
    this._glossaryItems = Array.isArray(items) ? items : [];
    this._hasGlossary = this._glossaryItems.length > 0;
    // Adopt the bootstrap fallback loader so list-item clicks resolve the
    // selected term's detail view (same path as inline `data-glossary-term` clicks).
    if (!this._glossaryGet && this._glossaryGetFallback) {
      this._glossaryGet = this._glossaryGetFallback;
    }
    // Header invocation is glossary-only — hide the other tabs for clarity.
    this._hasHelp = false;
    this._hasExamples = false;
    this._hasReferences = false;
    this._hasVideos = false;
    this._content.replaceChildren();
    this._examplesPane.replaceChildren();
    this._referencesPane.replaceChildren();
    this._videosPane.replaceChildren();
    this._glossaryOpenId = null;
    this._glossaryQuery = '';
    this._updateTabVisibility();
    if (!this._hasGlossary) return;
    this._renderGlossary();
    this._setActiveTab('glossary');
    this._container.classList.remove('help-panel--hidden');
  }

  openGlossaryTerm(termId) {
    if (!termId) return;
    const loader = this._glossaryGet || this._glossaryGetFallback;
    if (!loader) return;
    // Adopt the fallback as the active loader so the detail renderer can call it.
    if (!this._glossaryGet) this._glossaryGet = loader;
    this._hasGlossary = true;
    this._glossaryOpenId = termId;
    this._updateTabVisibility();
    this._setActiveTab('glossary');
    this._renderGlossaryDetail();
    this._container.classList.remove('help-panel--hidden');
  }

  /**
   * Switch to the references tab and highlight one entry. Called by inline
   * `{{ref:id}}` clicks in the handbook. An unknown id still switches the tab
   * — the user asked to see the references.
   * @param {string} refId
   */
  openReference(refId) {
    if (!this._hasReferences) return;
    this._setActiveTab('references');
    for (const el of this._referencesPane.querySelectorAll('.is-highlighted')) {
      el.classList.remove('is-highlighted');
    }
    const entry = this._referencesPane.querySelector(`[data-reference-id="${CSS.escape(refId)}"]`);
    if (!entry) return;
    entry.classList.add('is-highlighted');
    entry.scrollIntoView({ block: 'nearest' });
  }

  /**
   * Set a permanent fallback loader for the glossary. Used by inline
   * `[data-glossary-term]` clicks fired before any module-help open
   * has happened.
   * @param {(termId: string) => Promise<object|null>} fn
   */
  setGlossaryLoader(fn) {
    this._glossaryGetFallback = typeof fn === 'function' ? fn : null;
  }

  /**
   * Set the synchronous title resolver used by inline glossary refs in
   * the detail view (seeAlso list + `{{term:id}}` cross-refs).
   * @param {(id: string, lang: string) => string} fn
   */
  setGlossaryTitleResolver(fn) {
    this._glossaryTitleResolver = typeof fn === 'function' ? fn : null;
  }

  /**
   * Set the full-catalog provider used to surface non-module-specific terms
   * when searching the glossary tab. `() => term[]` (e.g. registry.getAllCached).
   * @param {() => Array} fn
   */
  setGlossaryCatalog(fn) {
    this._glossaryCatalog = typeof fn === 'function' ? fn : null;
  }

  // ─── Internal ─────────────────────────────────────────────

  _setBuiltInTitle(title) {
    this._builtInTitle = title;
    this._titleEl.textContent = title;
  }

  _close() {
    const trigger = this._extensionTrigger;
    this.hide();
    if (trigger?.isConnected) trigger.focus();
  }

  _visibleTabs() {
    return Array.from(this._container.querySelectorAll('.help-panel__tab')).filter(tab => tab.style.display !== 'none');
  }

  _handleExtensionKeys(event) {
    if (!this.isVisible() || event.defaultPrevented) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this._close();
      return;
    }
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const tabs = this._visibleTabs();
    const current = tabs.indexOf(event.target);
    if (current < 0) return;
    const last = tabs.length - 1;
    const index = event.key === 'Home' ? 0
      : event.key === 'End' ? last
      : event.key === 'ArrowLeft' ? (current + last) % tabs.length
      : (current + 1) % tabs.length;
    event.preventDefault();
    const next = tabs[index];
    this._setActiveTab(next.dataset.tab);
    next.focus();
  }

  _setActiveTab(tab, { reopen = false } = {}) {
    if (!this._tabHasContent(tab)) return;
    const newlyShown = reopen || this._activeTab !== tab;
    this._activeTab = tab;

    this._container.querySelectorAll('.help-panel__tab').forEach(b => {
      const active = b.dataset.tab === tab;
      b.classList.toggle('help-panel__tab--active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
      if (this._extensions.size) b.tabIndex = active ? 0 : -1;
    });

    this._container.querySelectorAll('.help-panel__body > [data-pane]').forEach(pane => {
      pane.hidden = pane.dataset.pane !== tab;
    });

    // Mirror the active tab on the container so external observers (header
    // icon-menu mutual exclusivity) can sync without listening to every
    // internal class change.
    this._container.setAttribute('data-active-tab', tab);
    if (this._extensions.size) {
      const extension = this._extensions.get(tab);
      this._titleEl.textContent = extension?.label() ?? this._builtInTitle;
      this._updateTabVisibility();
      // Announce a successful selection synchronously, including a tab click
      // or a repeated open while a built-in request could be pending.
      if (extension) this._container.dispatchEvent(new Event(SIDEBAR_EXTENSION_ACTIVATED));
      if (extension && newlyShown) {
        if (!this._extensionContents.has(tab)) {
          const pane = this._container.querySelector(`[data-pane="${tab}"]`);
          this._extensionContents.set(tab, extension.mount(pane));
        }
        this._extensionContents.get(tab).show();
      }
    }
  }

  _tabHasContent(tab) {
    if (tab === 'help')       return this._hasHelp;
    if (tab === 'examples')   return this._hasExamples;
    if (tab === 'references') return this._hasReferences;
    if (tab === 'glossary')   return this._hasGlossary;
    if (tab === 'videos')     return this._hasVideos;
    return this._extensions.has(tab) && (this._extensions.get(tab).available?.() ?? true);
  }

  _updateTabVisibility() {
    const tabs = this._container.querySelector('.help-panel__tabs');
    let visibleCount = 0;
    tabs.querySelectorAll('.help-panel__tab').forEach(button => {
      const available = this._tabHasContent(button.dataset.tab);
      button.style.display = available ? '' : 'none';
      if (available) visibleCount++;
    });
    // A contributed tab can be the sole pane, but its opener still focuses
    // the tab itself. Keep that tablist visible when the contribution is active.
    const activeExtension = this._extensions.has(this._activeTab) && this._tabHasContent(this._activeTab);
    tabs.style.display = visibleCount >= 2 || activeExtension ? '' : 'none';
  }

  _renderExamplesList(examples) {
    const lang = this._i18n.getLanguage();
    const t = (k) => this._i18n.t(k);

    const items = examples.map(ex => {
      const title = ex.title?.[lang] || ex.title?.en || ex.id;
      const desc  = ex.description?.[lang] || ex.description?.en || '';
      return h('div', { class: 'help-panel__example' },
        h('div', { class: 'help-panel__example-head' },
          h('span', { class: 'help-panel__example-title' }, title),
        ),
        desc ? h('p', { class: 'help-panel__example-desc' }, desc) : null,
        ex.source
          ? h('div', { class: 'help-panel__example-meta' }, `${t('moduleHelp.source')}: ${ex.source}`)
          : null,
        h('button', {
          class: 'btn btn--sm btn--primary help-panel__example-load',
          'data-example-id': ex.id,
        }, t('moduleHelp.loadButton')),
      );
    });
    this._examplesPane.replaceChildren(...items);
  }

  /**
   * Render the "Szenarien" block below the example list. One row per scenario
   * variant applicable to the active module's examples; the click handler is
   * delegated through _onLoadScenario.
   * @param {object[]} scenarios
   * @returns {HTMLElement}
   */
  _buildScenarioBlock(scenarios) {
    const rows = scenarios.map(s => h('div', { class: 'help-panel__scenario' },
      h('div', { class: 'help-panel__scenario-title' }, s.title),
      s.description ? h('p', { class: 'help-panel__scenario-desc' }, s.description) : null,
      h('button', {
        class: 'btn btn--sm help-panel__scenario-load', type: 'button', 'data-scenario-id': s.id,
      }, this._i18n.t('scenarios.loadWhole')),
    ));
    return h('div', { class: 'help-panel__scenarios' },
      h('div', { class: 'help-panel__scenarios-title' }, this._i18n.t('scenarios.sectionTitle')),
      ...rows);
  }

  /**
   * Die Videoliste: eine Zeile je Video — Titel als Link, Laufzeit dahinter.
   *
   * Kein Player und keine Kapitelliste. Das Panel ist 360 px breit:
   * ein Video darin wäre zu klein, um etwas zu
   * erkennen, und eine Kapitelliste erschlägt im selben Platz die übrigen
   * Einträge der Seitenleiste. Der Link öffnet einen neuen Tab, was am Link
   * selbst steht (`title`), statt in einem erklärenden Absatz darüber.
   *
   * Kommt ein Video nur über eines seiner Kapitel auf dieses Modul, zeigt der
   * Link per `#t=<sec>` direkt dorthin und sagt das auch — sonst beginnt der
   * neue Tab bei einem Video über ein fremdes Modul, und der Nutzer sucht die
   * Stelle selbst. `#t=` ist ein Media Fragment: der Browser springt dorthin,
   * ohne dass die App einen Player stellen muss.
   */
  _renderVideosList() {
    const lang = this._i18n.getLanguage();
    const t = (k) => this._i18n.t(k);

    const time = (sec) => {
      const whole = Math.floor(sec);
      return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
    };

    const items = videosForLanguage(this._videos, lang).map((v) => {
      const chapter = chapterForModule(v, this._videosModuleId);
      const at = chapter?.sec?.[lang];
      const href = at === undefined ? v.video[lang] : `${v.video[lang]}#t=${at}`;

      return h('a', {
        class: 'help-panel__video', href, target: '_blank', rel: 'noopener',
        title: t('videos.openInNewTab'),
      },
      h('span', { class: 'help-panel__video-title' }, v.title?.[lang] || v.title?.en || v.id),
      chapter ? h('span', { class: 'help-panel__video-note' }, `(${t('videos.toChapter')})`) : null,
      v.sec?.[lang] !== undefined
        ? h('span', { class: 'help-panel__video-time' }, `(${time(v.sec[lang])})`)
        : null,
      );
    });

    this._videosPane.replaceChildren(h('div', { class: 'help-panel__videos-list' }, ...items));
  }

  // ─── Glossary tab rendering ──────────────────────────────

  _renderGlossary() {
    if (this._glossaryOpenId) this._renderGlossaryDetail();
    else this._renderGlossaryList();
  }

  _renderGlossaryList() {
    const lang = this._i18n.getLanguage();
    const t = (k) => this._i18n.t(k);

    const q = this._glossaryQuery.trim().toLowerCase();
    const matches = (item) => {
      if (!q) return true;
      const hay = [item.title?.[lang], item.title?.de, item.title?.en,
                   item.short?.[lang], item.short?.de, item.short?.en]
                   .filter(Boolean).join('  ').toLowerCase();
      return hay.includes(q);
    };
    const renderItem = (item) => {
      const title = item.title?.[lang] || item.title?.en || item.id;
      const short = item.short?.[lang] || item.short?.en || '';
      return h('button', {
        type: 'button',
        class: 'help-panel__glossary-item',
        'data-glossary-id': item.id,
      },
        h('span', { class: 'help-panel__glossary-item-title' }, title),
        short ? h('span', { class: 'help-panel__glossary-item-short' }, short) : null,
      );
    };

    // Module-specific terms first.
    const moduleMatches = this._glossaryItems.filter(matches);
    // On search, surface non-module-specific terms from the full catalog after
    // a separator. Without a query only the module's own terms are listed.
    let otherMatches = [];
    if (q && typeof this._glossaryCatalog === 'function') {
      const moduleIds = new Set(this._glossaryItems.map(i => i.id));
      otherMatches = (this._glossaryCatalog() || []).filter(c => !moduleIds.has(c.id) && matches(c));
    }

    const items = moduleMatches.map(renderItem);
    if (otherMatches.length > 0) {
      // Only show the separator when there are module-specific matches above it.
      if (moduleMatches.length > 0) {
        items.push(h('div', { class: 'help-panel__glossary-separator' }, t('moduleHelp.glossaryOtherTerms')));
      }
      items.push(...otherMatches.map(renderItem));
    }
    if (items.length === 0) {
      items.push(h('p', { class: 'help-panel__glossary-empty' },
        t(q ? 'moduleHelp.glossaryNoMatch' : 'moduleHelp.glossarySearchHint')));
    }

    const placeholder = t('moduleHelp.glossarySearchPlaceholder');
    this._glossaryPane.replaceChildren(
      h('div', { class: 'help-panel__glossary-search' },
        h('input', {
          type: 'search',
          'data-glossary-search': true,
          class: 'input input--sm',
          placeholder,
          value: this._glossaryQuery,
          'aria-label': placeholder,
        }),
      ),
      h('div', { class: 'help-panel__glossary-list' }, ...items),
    );

    // Restore focus to search after re-render so live typing keeps caret.
    const input = this._glossaryPane.querySelector('[data-glossary-search]');
    if (input && this._glossaryQuery) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }

  async _renderGlossaryDetail() {
    const t = (k) => this._i18n.t(k);

    const backBtn = () => h('button', {
      type: 'button', class: 'help-panel__glossary-back', 'data-glossary-back': true,
    }, icon('nav.back', { size: 'sm' }), t('moduleHelp.glossaryBack'));

    // Show loading state immediately.
    this._glossaryPane.replaceChildren(
      h('div', { class: 'help-panel__glossary-detail' },
        backBtn(),
        h('p', { class: 'help-panel__glossary-loading' }, t('moduleHelp.loading')),
      ),
    );

    const term = this._glossaryGet ? await this._glossaryGet(this._glossaryOpenId) : null;

    // If the user navigated away while loading, drop the result.
    if (this._glossaryOpenId !== (term?.id ?? this._glossaryOpenId)) return;

    if (!term) {
      this._glossaryPane.replaceChildren(
        h('div', { class: 'help-panel__glossary-detail' },
          backBtn(),
          h('p', { class: 'help-panel__glossary-error' }, t('moduleHelp.glossaryLoadError')),
        ),
      );
      return;
    }

    const lang = this._i18n.getLanguage();
    const titleOf = this._glossaryTitleResolver
      ? (id) => this._glossaryTitleResolver(id, lang)
      : (id) => id;
    // Glossary detail body is freeform, app-authored rich content (inline
    // markdown, formulas, cross-refs) — built as DOM nodes via parseInline.
    this._glossaryPane.replaceChildren(renderGlossaryDetail(term, lang, t, titleOf));

    // KaTeX render for block formulas (`formula` blocks) and inline `$…$`
    // patterns that were marked up during text rendering.
    renderBlockMath(this._glossaryPane);
    renderInlineMath(this._glossaryPane);
  }

  _openGlossaryDetail(termId) {
    if (!termId) return;
    this._glossaryOpenId = termId;
    this._renderGlossaryDetail();
  }
}

// ─── Helpers ─────────────────────────────────────────────────

/**
 * Build the glossary term-ref node for inline parsing inside glossary text.
 * `{{term:id|label}}` keeps its explicit label; `{{term:id}}` resolves the
 * label via the title resolver. Differs from the handbook term-ref (which
 * emits a `span.glossary-term`).
 * @param {(id:string) => string} titleOf
 * @returns {(id:string, label:string|null) => Node}
 */
function glossaryTermRef(titleOf) {
  return (id, label) => h('a', {
    href: '#',
    class: 'help-panel__glossary-xref',
    'data-glossary-seealso': id,
  }, label != null ? label : titleOf(id));
}

/** Inline-parse glossary text into DOM nodes with glossary cross-refs. */
function glossaryInline(text, titleOf) {
  return parseInline(text || '', { termRef: glossaryTermRef(titleOf) });
}

/**
 * Render the glossary detail view for a term as a DOM node.
 * @param {object} term
 * @param {string} lang
 * @param {(k:string) => string} t
 * @param {(id:string) => string} [titleOf]
 * @returns {HTMLElement} `.help-panel__glossary-detail`
 */
function renderGlossaryDetail(term, lang, t, titleOf = (id) => id) {
  const title = term.title?.[lang] || term.title?.en || term.id;
  const blocks = term.definition?.[lang] || term.definition?.en || [];
  const aliases = term.aliases?.[lang] || term.aliases?.en || [];

  const aliasesNode = aliases.length
    ? h('p', { class: 'help-panel__glossary-aliases' },
        h('em', null, `${t('moduleHelp.glossaryAliases')}:`), ' ', aliases.join(', '))
    : null;

  const seeAlsoNode = Array.isArray(term.seeAlso) && term.seeAlso.length
    ? h('div', { class: 'help-panel__glossary-seealso' },
        h('h4', null, t('moduleHelp.glossarySeeAlso')),
        h('ul', null, ...term.seeAlso.map(id =>
          h('li', null, h('a', { href: '#', 'data-glossary-seealso': id }, titleOf(id))))),
      )
    : null;

  const modulesNode = Array.isArray(term.modules) && term.modules.length
    ? h('div', { class: 'help-panel__glossary-modules' },
        h('h4', null, t('moduleHelp.glossaryUsedIn')),
        h('p', null, term.modules.join(', ')),
      )
    : null;

  const sourcesNode = Array.isArray(term.sources) && term.sources.length
    ? h('div', { class: 'help-panel__glossary-sources' },
        h('h4', null, t('moduleHelp.glossarySources')),
        h('ul', null, ...term.sources.map(s => {
          const label = s.label || '';
          return h('li', null, s.url
            ? h('a', { href: s.url, target: '_blank', rel: 'noopener' }, label)
            : label);
        })),
      )
    : null;

  return h('div', { class: 'help-panel__glossary-detail' },
    h('button', { type: 'button', class: 'help-panel__glossary-back', 'data-glossary-back': true },
      icon('nav.back', { size: 'sm' }), t('moduleHelp.glossaryBack')),
    h('h3', { class: 'help-panel__glossary-title' }, title),
    aliasesNode,
    h('div', { class: 'help-panel__glossary-body' }, ...blocks.map(b => renderGlossaryBlock(b, titleOf))),
    seeAlsoNode,
    modulesNode,
    sourcesNode,
  );
}

/**
 * Render a single glossary definition block to a DOM node (or null if empty).
 * @param {object} block
 * @param {(id:string) => string} [titleOf]
 * @returns {Node|null}
 */
function renderGlossaryBlock(block, titleOf = (id) => id) {
  if (!block || typeof block !== 'object') return null;
  switch (block.type) {
    case 'paragraph':
      return h('p', null, ...glossaryInline(block.text, titleOf));
    case 'note':
      return h('div', { class: 'help-panel__glossary-note' }, ...glossaryInline(block.text, titleOf));
    case 'list':
      return h('ul', null, ...(block.items || []).map(it =>
        h('li', null, ...glossaryInline(it, titleOf))));
    case 'formula':
      // Rendered via KaTeX post-insert; fallback shows the raw LaTeX as code.
      return h('div', { class: 'help-panel__glossary-formula', 'data-katex': block.latex || '' },
        h('code', null, block.latex || ''));
    default:
      return block.text ? h('p', null, ...glossaryInline(block.text, titleOf)) : null;
  }
}
