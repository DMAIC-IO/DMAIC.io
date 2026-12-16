/**
 * D.Mike — Settings page (settings.js)
 * Fully-Alpine conversion of the former _initSettings + _initShortcutsTab.
 * Rendered in a dialog of the dialog service via the createPage() factory
 * (`dialog` option). The data-fn owns all control state; two imperative
 * exceptions are wrapped by Alpine state:
 *   - the color picker (openColorPicker — imperative widget),
 *   - the shortcuts capture keydown listener (document-level, capture phase).
 */

import { createPage } from '../../core/create-page.js';
import { openColorPicker, hexToRGBA, rgbaToHex6 } from '../../core/color-picker.js';
import {
  shortcutRegistry, normalizeCombo, formatCombo,
} from '../../core/shortcut-registry.js';
import { CYCLES } from '../../core/cycles/cycles.js';
import { agentSettingsData } from './settings-agent.js';
import { storageSettingsData } from './settings-storage.js';
// The first entry of each list is the model's fallback for a missing or unknown value.
import { METHODS as FMEA_METHODS, FMEA_TYPES } from '../../modules/fmea/domain/rating.js';

/** Default 10-color chart series palette (identical to legacy DEFAULT_COLORS). */
export const DEFAULT_CHART_COLORS = [
  '#4e79a7', '#f28e2b', '#e15759', '#76b7b2', '#59a14f',
  '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#bab0ac',
];

/** Statistics defaults (identical to legacy STAT_DEFAULTS). */
export const STAT_DEFAULTS = { confidenceLevel: 95, power: 80 };

/** @param {*} v @param {string[]} allowed @returns {string} v when allowed, else allowed[0] */
const pick = (v, allowed) => (allowed.includes(v) ? v : allowed[0]);

/** Shortcut group display order (identical to legacy groupOrder). */
export const SHORTCUT_GROUP_ORDER = ['general', 'datagrid', 'module', 'worksheet', 'vocCtxTree'];

/** Font-slider bounds + defaults, keyed by state key (mirrors index.html). */
export const FONT_SLIDERS = [
  { key: 'chartTitleSize', min: 8, max: 28, def: 15 },
  { key: 'chartLabelSize', min: 8, max: 24, def: 12 },
  { key: 'chartTickSize',  min: 7, max: 20, def: 11 },
];

/** alpha = 100 − confidence (2-decimal, number). Legacy: +(100-conf).toFixed(2). */
export function linkedAlpha(confidence) { return Number((100 - confidence).toFixed(2)); }

/** beta = 100 − power (2-decimal, number). */
export function linkedBeta(power) { return Number((100 - power).toFixed(2)); }

/** Clamp a confidence/power value to [50, 99.99] with a fallback. */
export function clampConfPower(raw, fallback) {
  const v = parseFloat(raw);
  return Math.min(99.99, Math.max(50, Number.isFinite(v) ? v : fallback));
}

/** Clamp an alpha/beta value to [0.01, 50] with a fallback. */
export function clampRisk(raw, fallback) {
  const v = parseFloat(raw);
  return Math.min(50, Math.max(0.01, Number.isFinite(v) ? v : fallback));
}

/** Clamp export-reminder minutes to [1, 1440] integer, default 60. */
export function clampMinutes(raw) {
  return Math.min(1440, Math.max(1, parseInt(raw, 10) || 60));
}

/**
 * Group shortcut definitions by category in the configured order, with any
 * unknown categories appended. Pure — testable without the registry.
 * @param {Array<{id,category,...}>} all
 * @param {string[]} order
 * @returns {Array<{id:string, items:Array}>} ordered groups
 */
export function groupShortcuts(all, order) {
  const byGroup = new Map();
  for (const sc of all) {
    if (!byGroup.has(sc.category)) byGroup.set(sc.category, []);
    byGroup.get(sc.category).push(sc);
  }
  const orderedIds = order.filter(g => byGroup.has(g))
    .concat([...byGroup.keys()].filter(g => !order.includes(g)));
  return orderedIds.map(id => ({ id, items: byGroup.get(id) }));
}

/**
 * Build the action URL overview from the verb registry (never from a literal
 * list — a verb or scenario added later must appear here with no further
 * edits). One group per registered verb; a verb's `list()` return drives its
 * rows 1:1. `new-project`'s `list()` is intentionally empty (its arg is a
 * cycle id, not a catalog entry) — it falls back to one row per cycle. Any
 * other verb with an empty `list()` (e.g. `example`, whose arg is a
 * free-form example id with no enumerable, always-valid value) contributes
 * no group at all, rather than emitting a row that would 404.
 * @param {object} ctx  needs `actionVerbs` (Map<string, {list:function}>), `i18n`
 * @returns {{verb: string, rows: {label: string, url: string}[]}[]}
 */
export function buildActionUrlGroups(ctx) {
  const base = `${location.origin}${location.pathname}`;
  const groups = [];
  for (const [verb, def] of ctx.actionVerbs) {
    const entries = def.list();
    let rows;
    if (entries.length) {
      rows = entries.map(e => ({ label: e.label, url: `${base}#/action/${verb}/${e.arg}` }));
    } else if (verb === 'new-project') {
      rows = Object.keys(CYCLES).map(c => ({
        label: ctx.i18n.t(`cycles.${c}.name`),
        url: `${base}#/action/${verb}/${c}`,
      }));
    } else {
      rows = [];
    }
    if (rows.length) groups.push({ verb, rows });
  }
  return groups;
}

/**
 * Copy text to the clipboard, falling back to a hidden-textarea + execCommand
 * when the async Clipboard API is unavailable (insecure origin, permission
 * denied) or missing entirely.
 * @param {string} text
 * @returns {boolean} true if the fallback copy succeeded
 */
export function copyToClipboardFallback(text) {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/**
 * Data fragment for the linked confidence/power inputs. Every change is
 * stored under `settings.*` and announced as `settings:changed` with the
 * key `confidenceLevel` or `power`.
 * @param {{ stateManager: object, eventBus: object }} deps
 * @returns {object} Alpine data members (confidence, power, alpha, beta, handlers)
 */
export function statsSettingsData({ stateManager, eventBus }) {
  /** Store all values, then announce each under the key it is stored with. @param {Record<string, number>} values */
  const save = (values) => {
    for (const [key, value] of Object.entries(values)) stateManager.set(`settings.${key}`, value);
    for (const [key, value] of Object.entries(values)) eventBus.emit('settings:changed', { key, value });
  };
  return {
    confidence: stateManager.get('settings.confidenceLevel') == null
      ? STAT_DEFAULTS.confidenceLevel : stateManager.get('settings.confidenceLevel'),
    power: stateManager.get('settings.power') == null
      ? STAT_DEFAULTS.power : stateManager.get('settings.power'),
    alpha: 0, beta: 0,                         // derived in init()
    onConfidence() {
      const v = clampConfPower(this.confidence, 95);
      this.confidence = v;
      this.alpha = linkedAlpha(v);
      save({ confidenceLevel: v });
    },
    onAlpha() {
      const v = clampRisk(this.alpha, 5);
      this.confidence = Number((100 - v).toFixed(2));
      save({ confidenceLevel: this.confidence });
    },
    onPower() {
      const v = clampConfPower(this.power, 80);
      this.power = v;
      this.beta = linkedBeta(v);
      save({ power: v });
    },
    onBeta() {
      const v = clampRisk(this.beta, 20);
      this.power = Number((100 - v).toFixed(2));
      save({ power: this.power });
    },
    resetStats() {
      this.confidence = STAT_DEFAULTS.confidenceLevel;
      this.power = STAT_DEFAULTS.power;
      this.alpha = linkedAlpha(this.confidence);
      this.beta = linkedBeta(this.power);
      save({ confidenceLevel: this.confidence, power: this.power });
    },
  };
}

/**
 * Data fragment for the theme buttons. The active button shows the user's
 * choice (`themeManager.getPreference()`), not the applied theme: with
 * "System" chosen the app is light or dark, but "System" is marked.
 * @param {{ themeManager: object }} deps
 * @returns {object} Alpine data members (themeChoices, currentTheme, themeClass, setTheme)
 */
export function themeSettingsData({ themeManager }) {
  return {
    themeChoices: ['light', 'dark', 'system'],
    currentTheme: themeManager.getPreference(),
    themeClass(choice) {
      return choice === this.currentTheme
        ? 'settings-theme-btn settings-theme-btn--active'
        : 'settings-theme-btn';
    },
    setTheme(choice) {
      if (choice === 'system') themeManager.followSystem();
      else themeManager.setTheme(choice);
      this.currentTheme = choice;
    },
  };
}

export default createPage({
  id: 'settings',
  templateUrl: new URL('js/pages/settings/settings.html', document.baseURI).href,
  // The container is a hidden holder; createPage lends the template root to the dialog service.
  container: '#settings-overlay',
  button: '#settings-btn',
  overlay: 'settings',
  i18nKey: 'settings',
  dialog: { titleKey: 'title' },
  data(context, t) {
    const { stateManager, themeManager, i18n, eventBus, tipEngine } = context;

    return {
      // ── action URL overview ────────────────────────────────
      actionUrlGroups: buildActionUrlGroups(context),
      copyActionUrl(url) {
        const done = () => context.notify?.(i18n.t('actionUrls.copied'), 'success');
        const failed = () => context.notify?.(i18n.t('actionUrls.copyFailed'), 'error');
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(url).then(done, failed);
        } else if (copyToClipboardFallback(url)) {
          done();
        } else {
          failed();
        }
      },

      // ── tabs ──────────────────────────────────────────────
      tabs: [
        { id: 'appearance', labelKey: 'tabAppearance' },
        { id: 'charts',     labelKey: 'tabCharts' },
        { id: 'statistics', labelKey: 'tabStatistics' },
        { id: 'shortcuts',  labelKey: 'tabShortcuts' },
        { id: 'storage',    labelKey: 'tabStorage' },
        { id: 'devtools',   labelKey: 'tabDevtools' },
      ].map(x => ({ id: x.id, label: t(x.labelKey) })),
      activeTab: 'appearance',
      selectTab(id) {
        this.activeTab = id;
        if (id === 'storage') this.storageRefresh();
      },
      isTab(id) { return this.activeTab === id; },
      tabClass(id) {
        return id === this.activeTab
          ? 'settings-tab settings-tab--active'
          : 'settings-tab';
      },

      // ── dev-tools ─────────────────────────────────────────
      seedAllModules() { eventBus.emit('devtools:seed-all'); },

      // ── language ──────────────────────────────────────────
      currentLang: i18n.getLanguage(),
      langClass(lang) {
        return lang === this.currentLang
          ? 'lang-toggle__option lang-toggle__option--active'
          : 'lang-toggle__option';
      },
      async setLang(lang) {
        await i18n.setLanguage(lang);
        this.currentLang = lang;
      },

      // ── theme ─────────────────────────────────────────────
      ...themeSettingsData({ themeManager }),

      // ── tips ──────────────────────────────────────────────
      userName: stateManager.get('settings.userName') || '',
      onUserNameChange() {
        this.userName = this.userName.trim();
        stateManager.set('settings.userName', this.userName);
      },
      tipsEnabled: stateManager.get('settings.tipsEnabled') !== false,
      onTipsToggle() { stateManager.set('settings.tipsEnabled', this.tipsEnabled); },
      resetTips() { if (tipEngine) tipEngine.resetDismissed(); },

      // ── export reminder ───────────────────────────────────
      reminderEnabled: stateManager.get('settings.exportReminderEnabled') !== false,
      onReminderToggle() { stateManager.set('settings.exportReminderEnabled', this.reminderEnabled); },
      reminderMinutes: stateManager.get('settings.exportReminderMinutes') == null
        ? 60 : stateManager.get('settings.exportReminderMinutes'),
      onReminderMinutes() {
        const v = clampMinutes(this.reminderMinutes);
        this.reminderMinutes = v;
        stateManager.set('settings.exportReminderMinutes', v);
      },

      // ── KI-Agenten (Einwilligung sichtbar und widerrufbar) ──
      ...agentSettingsData({
        stateManager, i18n, eventBus,
        notify: (msg, kind) => context.notify?.(msg, kind),
      }),

      // ── data of older versions (storage tab) ──────────────
      ...storageSettingsData({ i18n, notify: (msg, kind) => context.notify?.(msg, kind) }),

      // ── glossary inline links ─────────────────────────────
      glossaryInline: stateManager.get('settings.glossary.inlineLinksEnabled') !== false,
      onGlossaryToggle() {
        stateManager.set('settings.glossary.inlineLinksEnabled', this.glossaryInline);
        eventBus.emit('settings:changed', {
          key: 'glossary.inlineLinksEnabled', value: this.glossaryInline,
        });
      },

      // ── FMEA defaults for new FMEAs ───────────────────────
      fmeaDefaultMethod: pick(stateManager.get('settings.fmea.defaultMethod'), FMEA_METHODS),
      fmeaDefaultType: pick(stateManager.get('settings.fmea.defaultType'), FMEA_TYPES),
      // Write the whole object: a nested set throws when settings.fmea is corrupt (string/null).
      saveFmeaDefaults() {
        stateManager.set('settings.fmea', {
          defaultMethod: this.fmeaDefaultMethod, defaultType: this.fmeaDefaultType,
        });
      },
      onFmeaDefaultMethod() { this.saveFmeaDefaults(); },
      onFmeaDefaultType() { this.saveFmeaDefaults(); },

      // ── show algo-lab links ───────────────────────────────
      showAlgoLinks: stateManager.get('settings.showAlgoLabLinks') !== false,
      onAlgoLinksToggle() {
        stateManager.set('settings.showAlgoLabLinks', this.showAlgoLinks);
        document.body.classList.toggle('hide-algo-lab-links', !this.showAlgoLinks);
      },

      // ── chart font sliders ────────────────────────────────
      fontSliders: FONT_SLIDERS.map(f => {
        const stored = stateManager.get(`settings.${f.key}`);
        return { ...f, value: stored == null ? f.def : stored };
      }),
      onFontInput(idx) {
        const f = this.fontSliders[idx];
        stateManager.set(`settings.${f.key}`, Number(f.value));
      },
      fontValue(idx) { return this.fontSliders[idx].value; },
      previewStyle(idx) { return `font-size:${  this.fontSliders[idx].value  }px`; },
      fontPreviewKey(key) {
        return {
          chartTitleSize: 'chartPreviewTitle',
          chartLabelSize: 'chartPreviewLabel',
          chartTickSize: 'chartPreviewTick',
        }[key];
      },

      // ── chart series colors (imperative picker, wrapped) ──
      colors: (() => {
        const saved = stateManager.get('settings.chartColors');
        return DEFAULT_CHART_COLORS.map((c, i) => (saved && saved[i]) || c);
      })(),
      colorStyle(i) { return `background:${  this.colors[i]}`; },
      pickColor(i, $event) {
        if (this._activePicker) this._activePicker.close();
        this._activePicker = openColorPicker($event, hexToRGBA(this.colors[i]), (rgba) => {
          const hex = rgbaToHex6(rgba);
          this.colors[i] = hex;
          document.documentElement.style.setProperty(`--color-chart-${i + 1}`, hex);
          const current = stateManager.get('settings.chartColors') || [...DEFAULT_CHART_COLORS];
          current[i] = hex;
          stateManager.set('settings.chartColors', current);
        });
      },
      resetColors() {
        this.colors = [...DEFAULT_CHART_COLORS];
        const root = document.documentElement;
        DEFAULT_CHART_COLORS.forEach((c, i) => root.style.setProperty(`--color-chart-${i + 1}`, c));
        stateManager.set('settings.chartColors', null);
      },
      _activePicker: null,

      // ── chart background color ────────────────────────────
      bgColor: stateManager.get('settings.chartBgColor') || null,
      bgIsNone() { return !this.bgColor; },
      bgStyle() { return this.bgColor ? `background:${  this.bgColor}` : ''; },
      pickBgColor($event) {
        if (this._activePicker) this._activePicker.close();
        const current = stateManager.get('settings.chartBgColor') || 'rgba(255,255,255,1)';
        this._activePicker = openColorPicker($event, current, (rgba) => {
          this.bgColor = rgba;
          stateManager.set('settings.chartBgColor', rgba);
        });
      },
      resetBgColor() {
        this.bgColor = null;
        stateManager.set('settings.chartBgColor', null);
      },

      // ── show legend default ───────────────────────────────
      showLegend: stateManager.get('settings.chartShowLegend') !== false,
      onLegendToggle() { stateManager.set('settings.chartShowLegend', this.showLegend); },

      // ── statistics (linked inputs) ────────────────────────
      ...statsSettingsData({ stateManager, eventBus }),

      // ── shortcuts list (state machine; capture is imperative) ──
      shortcutGroups: [],
      capturingId: null,
      pendingConflict: null,                     // { id, combo, conflicts }
      _onCaptureKey: null,
      _unsubShortcuts: null,

      refreshShortcuts() {
        const next = groupShortcuts(shortcutRegistry.getAll(), SHORTCUT_GROUP_ORDER)
          .map(g => ({
            id: g.id,
            title: i18n.t(`settings.shortcutsGroup.${g.id}`) || g.id,
            items: g.items.map(sc => ({
              id: sc.id,
              label: i18n.t(sc.descriptionKey) || sc.id,
              combo: sc.currentCombo,
              isCustom: sc.isCustom,
              scope: sc.scope,
              hasConflict: shortcutRegistry.findConflicts(sc.currentCombo, sc.scope, sc.id).length > 0,
            })),
          }));
        // Update existing reactive item objects in place when the structure is
        // unchanged (the common case: only a combo/isCustom/hasConflict changed).
        // Replacing the whole array does not reliably re-render the keyed nested
        // x-for `x-text`, so we patch field-by-field to drive fine-grained
        // reactivity. Fall back to a full replace if the shape differs.
        const cur = this.shortcutGroups;
        const sameShape = cur.length === next.length
          && cur.every((g, gi) => g.id === next[gi].id
            && g.items.length === next[gi].items.length
            && g.items.every((it, ii) => it.id === next[gi].items[ii].id));
        if (!sameShape) { this.shortcutGroups = next; return; }
        next.forEach((g, gi) => {
          cur[gi].title = g.title;
          g.items.forEach((it, ii) => {
            const dst = cur[gi].items[ii];
            dst.label = it.label;
            dst.combo = it.combo;
            dst.isCustom = it.isCustom;
            dst.scope = it.scope;
            dst.hasConflict = it.hasConflict;
          });
        });
      },
      groupTitle(g) { return g.title; },
      keyText(item) {
        return this.capturingId === item.id
          ? (i18n.t('settings.shortcutsCapture') || 'Tasten drücken…')
          : item.combo;
      },
      keyClass(item) {
        return this.capturingId === item.id
          ? 'settings-shortcut-key settings-shortcut-key--capturing'
          : 'settings-shortcut-key';
      },
      rowClass(item) {
        return item.hasConflict
          ? 'settings-shortcut-row settings-shortcut-row--conflict'
          : 'settings-shortcut-row';
      },
      showConflict(item) {
        return Boolean(this.pendingConflict && this.pendingConflict.id === item.id);
      },
      conflictMsg() {
        if (!this.pendingConflict) return '';
        const names = this.pendingConflict.conflicts
          .map(c => `„${i18n.t(c.descriptionKey) || c.id}"`).join(', ');
        return (i18n.t('settings.shortcutsConflict') || 'Konflikt mit {name}.').replace('{name}', names);
      },
      /** While capturing, Escape belongs to the capture, not to the dialog (null removes the mark). */
      ownsEscape(item) { return this.capturingId === item.id ? '' : null; },
      startCapture(item) {
        if (this.capturingId === item.id) { this._stopCapture(); return; }
        this.capturingId = item.id;
        this.pendingConflict = null;
        document.addEventListener('keydown', this._onCaptureKey, true);
      },
      _stopCapture() {
        this.capturingId = null;
        document.removeEventListener('keydown', this._onCaptureKey, true);
      },
      resetOne(item) { shortcutRegistry.resetBinding(item.id); },
      resetAll() { this.pendingConflict = null; shortcutRegistry.resetAll(); },
      useAnyway() {
        const { id, combo } = this.pendingConflict;
        this.pendingConflict = null;
        shortcutRegistry.setBinding(id, combo);
      },
      cancelConflict() { this.pendingConflict = null; this.refreshShortcuts(); },

      // ── lifecycle ─────────────────────────────────────────
      init() {
        this.agentInit();
        this.alpha = linkedAlpha(this.confidence);
        this.beta = linkedBeta(this.power);
        if (!this.showAlgoLinks) document.body.classList.add('hide-algo-lab-links');
        this.colors.forEach((c, i) =>
          document.documentElement.style.setProperty(`--color-chart-${i + 1}`, c));

        this._onCaptureKey = (e) => {
          if (!this.capturingId) return;
          e.preventDefault();
          e.stopPropagation();
          if (e.key === 'Escape') { this._stopCapture(); return; }
          const parsed = normalizeCombo(e);
          if (!parsed) return;                   // pure modifier
          const combo = formatCombo(parsed);
          const def = shortcutRegistry.getDefinition(this.capturingId);
          const conflicts = shortcutRegistry.findConflicts(combo, def.scope, this.capturingId);
          if (conflicts.length > 0) {
            this.pendingConflict = { id: this.capturingId, combo, conflicts };
            this._stopCapture();
            return;
          }
          const id = this.capturingId;
          this._stopCapture();
          shortcutRegistry.setBinding(id, combo);
        };

        this.refreshShortcuts();
        this._unsubShortcuts = () => this.refreshShortcuts();
        // No language:changed subscription: the createPage factory's onLang
        // already does a full Alpine destroy+init, which re-runs this data-fn
        // (currentLang, the tabs map via t(...), and refreshShortcuts() below)
        // with fresh translations. shortcuts:changed is NOT covered by that
        // re-init, so we keep it — and clean it up in destroy() to avoid
        // accumulating a stale listener on every re-init.
        eventBus.on('shortcuts:changed', this._unsubShortcuts);
        // Closing the page keeps this component alive, so a capture started
        // before ✕/Escape/overlay would keep rebinding keys in the background.
        this._onPageClosed = ({ pageId } = {}) => { if (pageId === 'settings') this._stopCapture(); };
        eventBus.on('page:closed', this._onPageClosed);
      },

      destroy() {
        this.agentDestroy();
        this._stopCapture();
        eventBus.off('shortcuts:changed', this._unsubShortcuts);
        eventBus.off('page:closed', this._onPageClosed);
      },
    };
  },
});
